// THE LAST NIGHT: NEVADA ZOMBIE — game server.
// Zero required dependencies: serves the client over HTTP and speaks the
// multiplayer protocol over a built-in raw WebSocket implementation.
// If `socket.io` is installed (optionalDependency), it is loaded and used
// too — with identical event names — and served at /socket.io/socket.io.js.
// Run: node server/server.js   (PORT env, default 3000)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { GameServerLogic, publicProfile, BOSSES } from './logic.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const CLIENT_DIR = path.join(ROOT, 'client');
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';

const logic = new GameServerLogic();
const chatLastSent = new Map();

// ---------------- static file serving ----------------
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.ico': 'image/x-icon', '.md': 'text/plain; charset=utf-8',
};
function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=60',
  });
  fs.createReadStream(filePath).pipe(res);
}

const httpServer = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        ok: true, service: 'nevada-zombie', rooms: logic.rooms.size,
        players: logic.byPlayer.size, socketio: !!socketIOServer,
      }));
    }
    // Socket.IO client script (when installed) is served by Socket.IO itself
    // on its own path; if not installed, return 404 so the client shim falls back.
    if (url.pathname.startsWith('/socket.io/') && !socketIOServer) {
      res.writeHead(404); return res.end('socket.io not installed (optional)');
    }
    if (url.pathname === '/ws') { res.writeHead(426); return res.end('WebSocket upgrade required'); }

    let rel = decodeURIComponent(url.pathname);
    if (rel === '/') rel = '/index.html';
    const filePath = path.join(CLIENT_DIR, rel);
    // path traversal guard
    if (!filePath.startsWith(CLIENT_DIR)) { res.writeHead(403); return res.end('Forbidden'); }
    fs.stat(filePath, (err, st) => {
      if (err || !st.isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('Not found: ' + rel); }
      sendFile(res, filePath);
    });
  } catch (e) {
    res.writeHead(500); res.end('Server error: ' + e.message);
  }
});

// ---------------- raw WebSocket (RFC 6455, minimal) ----------------
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
class WSConn {
  constructor(socket) { this.socket = socket; this.buf = Buffer.alloc(0); this.onMessage = null; this.onClose = null; this.closed = false; }
  feed(chunk) {
    this.buf = Buffer.concat([this.buf, chunk]);
    for (;;) {
      const frame = this._readFrame();
      if (!frame) break;
      if (frame.opcode === 0x8) { this.close(); break; }
      if (frame.opcode === 0x9) { this._sendFrame(frame.payload, 0xA); continue; }
      if (frame.opcode === 0x1 || frame.opcode === 0x2 || frame.opcode === 0x0) {
        this._frags = (this._frags || []); this._frags.push(frame.payload);
        if (frame.fin) {
          const full = Buffer.concat(this._frags); this._frags = [];
          try { this.onMessage?.(full.toString('utf8')); } catch {}
        }
      }
    }
  }
  _readFrame() {
    const b = this.buf;
    if (b.length < 2) return null;
    const fin = (b[0] & 0x80) !== 0;
    const opcode = b[0] & 0x0f;
    const masked = (b[1] & 0x80) !== 0;
    let len = b[1] & 0x7f, off = 2;
    if (len === 126) { if (b.length < 4) return null; len = b.readUInt16BE(2); off = 4; }
    else if (len === 127) { if (b.length < 10) return null; len = Number(b.readBigUInt64BE(2)); off = 10; }
    let mask = null;
    if (masked) { if (b.length < off + 4) return null; mask = b.subarray(off, off + 4); off += 4; }
    if (b.length < off + len) return null;
    let payload = Buffer.from(b.subarray(off, off + len));
    if (mask) for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
    this.buf = this.buf.subarray(off + len);
    return { fin, opcode, payload };
  }
  _sendFrame(payload, opcode = 0x1) {
    if (this.closed) return;
    const data = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
    let header;
    if (data.length < 126) { header = Buffer.from([0x80 | opcode, data.length]); }
    else if (data.length < 65536) { header = Buffer.alloc(4); header[0] = 0x80 | opcode; header[1] = 126; header.writeUInt16BE(data.length, 2); }
    else { header = Buffer.alloc(10); header[0] = 0x80 | opcode; header[1] = 127; header.writeBigUInt64BE(BigInt(data.length), 2); }
    try { this.socket.write(Buffer.concat([header, data])); } catch {}
  }
  send(obj) { this._sendFrame(JSON.stringify(obj)); }
  close() {
    if (this.closed) return; this.closed = true;
    try { this._sendFrame(Buffer.alloc(0), 0x8); } catch {}
    try { this.socket.end(); } catch {}
    this.onClose?.();
  }
}

httpServer.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/ws') { socket.destroy(); return; }
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return; }
  const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
    'Upgrade: websocket\r\nConnection: Upgrade\r\n' +
    'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
  );
  const conn = new WSConn(socket);
  const playerId = 'ws-' + crypto.randomUUID().slice(0, 12);
  registerConnection(playerId, {
    send: (event, data) => conn.send({ event, data }),
    close: () => conn.close(),
  });
  conn.onMessage = (text) => {
    try {
      const { event, data } = JSON.parse(text);
      if (event) handleEvent(playerId, event, data || {});
    } catch {}
  };
  conn.onClose = () => handleDisconnect(playerId);
  socket.on('data', (chunk) => conn.feed(chunk));
  socket.on('close', () => conn.onClose?.());
  socket.on('error', () => conn.onClose?.());
  conn.send({ event: 'welcome', data: { id: playerId, transport: 'websocket' } });
});

// ---------------- connection registry (shared by WS + Socket.IO) ----------------
// playerId -> {send(event,data)}
const connections = new Map();
function registerConnection(playerId, conn) {
  connections.set(playerId, conn);
}
function sendTo(playerId) {
  return connections.get(playerId) || { send: () => {} };
}
function broadcastToRoom(room, event, data, exceptPlayerId = null) {
  for (const pid of room.players.keys()) {
    if (pid === exceptPlayerId) continue;
    sendTo(pid).send(event, data);
  }
}
function sendLobby(room) {
  broadcastToRoom(room, 'lobby', { code: room.code, players: room.lobbyList(), state: room.state });
}
function sendProfile(room, playerId) {
  const p = room.players.get(playerId); if (!p) return;
  sendTo(playerId).send('shopResult', { ok: true, profile: publicProfile(p.profile) });
  sendTo(playerId).send('playerState', { id: playerId, profile: publicProfile(p.profile), players: room.lobbyList() });
}
function sendError(playerId, message) {
  sendTo(playerId).send('errorMessage', { message });
}

function handleDisconnect(playerId) {
  if (!connections.has(playerId)) return;
  chatLastSent.delete(playerId);
  connections.delete(playerId);
  const preRoom = logic.roomOf(playerId);
  const leftNick = preRoom?.players.get(playerId)?.nick || '';
  const res = logic.leave(playerId);
  if (res.destroyed) return;
  if (res.room) {
    sendLobby(res.room);
    broadcastToRoom(res.room, 'playerLeft', { id: playerId, nick: leftNick });
    if (res.hostChanged) broadcastToRoom(res.room, 'hostChanged', res.hostChanged);
  }
}

function handleEvent(playerId, event, data) {
  const d = data || {};
  try {
    switch (event) {
      case 'createRoom': {
        const r = logic.createRoom(playerId, d.nick, d.survivorId);
        if (r.error) return sendError(playerId, r.error);
        connections.get(playerId)?.send('roomCreated', { code: r.code, isHost: true });
        sendLobby(r.room);
        break;
      }
      case 'joinRoom': {
        const r = logic.joinRoom(playerId, d.code, d.nick, d.survivorId);
        if (r.error) return sendError(playerId, r.error);
        connections.get(playerId)?.send('roomJoined', { code: r.room.code, isHost: r.isHost });
        sendLobby(r.room);
        broadcastToRoom(r.room, 'playerJoined', { id: playerId, nick: (r.room.players.get(playerId)?.nick || '') }, playerId);
        break;
      }
      case 'setSurvivor': {
        const r = logic.setSurvivor(playerId, d.survivorId);
        if (r.error) return sendError(playerId, r.error);
        sendLobby(r.room);
        break;
      }
      case 'startGame': {
        const r = logic.startGame(playerId);
        if (r.error) return sendError(playerId, r.error);
        broadcastToRoom(r.room, 'gameStarted', { code: r.room.code, startedAt: Date.now(), players: r.room.lobbyList() });
        for (const pid of r.room.players.keys()) sendProfile(r.room, pid);
        break;
      }
      case 'leaveRoom': {
        const preRoom = logic.roomOf(playerId);
        const leftNick = preRoom?.players.get(playerId)?.nick || '';
        const res = logic.leave(playerId);
        // Leaving a party is not a transport disconnect. Keep the WebSocket/
        // Socket.IO connection alive so this client can create or join another room.
        if (res.room) {
          sendLobby(res.room);
          broadcastToRoom(res.room, 'playerLeft', { id: playerId, nick: leftNick });
          if (res.hostChanged) broadcastToRoom(res.room, 'hostChanged', res.hostChanged);
        }
        break;
      }
      case 'kickPlayer': {
        const targetId = String(d.targetId || '');
        const target = logic.roomOf(playerId)?.players.get(targetId);
        const result = logic.kickPlayer(playerId, targetId);
        if (result.error) return sendError(playerId, result.error);
        sendTo(targetId).send('kickedFromParty', { nick: result.kickedNick, by: playerId });
        if (result.room) {
          sendLobby(result.room);
          broadcastToRoom(result.room, 'playerLeft', { id: targetId, nick: result.kickedNick });
          if (result.hostChanged) broadcastToRoom(result.room, 'hostChanged', result.hostChanged);
        }
        break;
      }
      case 'reviveStart': {
        const r = logic.beginRevive(playerId, String(d.targetId || ''));
        if (r.error) sendError(playerId, r.error);
        break;
      }
      case 'reviveCancel': {
        logic.cancelRevive(playerId);
        break;
      }
      case 'playerMove': {
        const r = logic.move(playerId, d);
        if (r) broadcastToRoom(r.room, 'playerMoved', { id: playerId, ...d, nick: r.player.nick, survivorId: r.player.profile.survivorId, currentWeapon: r.player.profile.current }, playerId);
        break;
      }
      case 'playerShoot': {
        const room = logic.roomOf(playerId);
        if (room && room.state === 'playing') broadcastToRoom(room, 'playerShot', { id: playerId, ...d }, playerId);
        break;
      }
      case 'zombieSpawned': {
        const r = logic.registerZombie(playerId, d);
        if (r.error) return sendError(playerId, r.error);
        broadcastToRoom(r.room, 'zombieSpawned', { ...d }, playerId);
        break;
      }
      case 'zombieHit': {
        const r = logic.damageZombie(playerId, d);
        if (r.error) { if (r.room) sendError(playerId, r.error); break; }
        broadcastToRoom(r.room, 'zombieHit', {
          zombieId: r.zombieId, damage: r.applied, hp: r.hp,
          headshot: r.headshot, weaponId: r.weaponId, byId: playerId, killed: r.killed,
        });
        if (r.killed) {
          broadcastToRoom(r.room, 'zombieDied', { zombieId: r.zombieId, weaponId: r.weaponId, coin: r.coin, killerId: playerId });
          const p = r.room.players.get(playerId);
          if (p) sendTo(playerId).send('playerState', { id: playerId, profile: publicProfile(p.profile), players: r.room.lobbyList() });
        }
        break;
      }
      case 'zombieDied': {
        // Informational from host/other client; server already awarded coins on zombieHit kill.
        // If a client reports a death the server missed, register damage to authority:
        const room = logic.roomOf(playerId);
        if (room && room.zombies.has(String(d.zombieId))) {
          const z = room.zombies.get(String(d.zombieId));
          const r = logic.damageZombie(playerId, { zombieId: z.id, damage: z.hp, headshot: false, weaponId: d.weaponId || 'pistol' });
          if (r && r.killed) broadcastToRoom(room, 'zombieDied', { zombieId: r.zombieId, weaponId: r.weaponId, coin: r.coin, killerId: playerId });
        }
        break;
      }
      case 'zombieAttack': {
        const room = logic.roomOf(playerId);
        if (!room) break;
        const z = room.zombies.get(String(d.zombieId));
        if (!z) break;
        const r = logic.damagePlayer(playerId, { zombieId: z.id, zombieX: Number(d.zombieX), zombieZ: Number(d.zombieZ) }, d.targetId === '__local' ? playerId : d.targetId);
        if (r && r.room && !r.ignored && r.targetId) {
          const target = r.room.players.get(r.targetId);
          broadcastToRoom(r.room, 'playerState', { id: r.targetId, profile: target ? publicProfile(target.profile) : null, players: r.room.lobbyList(), downed: r.downed });
          if (r.downed) broadcastToRoom(r.room, 'playerDowned', { id: r.targetId, nick: target?.nick || '' });
          if (r.died) broadcastToRoom(r.room, 'playerDied', { id: r.targetId });
        }
        break;
      }
      case 'revive': {
        const r = logic.revive(playerId, d.targetId);
        if (r.error) return sendError(playerId, r.error);
        broadcastToRoom(r.room, 'playerRevived', { id: r.targetId, hp: r.hp });
        const t = r.room.players.get(r.targetId);
        if (t) sendTo(r.targetId).send('playerState', { id: r.targetId, profile: publicProfile(t.profile) });
        break;
      }
      case 'buyWeapon': {
        const r = logic.buyWeapon(playerId, d.weaponId);
        if (r.error) { sendTo(playerId).send('shopResult', { ok: false, error: r.error, profile: r.profile }); return; }
        sendTo(playerId).send('shopResult', { ok: true, profile: r.profile, message: r.message });
        break;
      }
      case 'buyUpgrade': {
        const r = logic.buyUpgrade(playerId, d.upgradeId);
        if (r.error) { sendTo(playerId).send('shopResult', { ok: false, error: r.error, profile: r.profile }); return; }
        sendTo(playerId).send('shopResult', { ok: true, profile: r.profile, message: r.message });
        break;
      }
      case 'equipWeapon': {
        const r = logic.equipWeapon(playerId, d.weaponId);
        if (r.error) return sendError(playerId, r.error);
        sendTo(playerId).send('shopResult', { ok: true, profile: r.profile });
        break;
      }
      case 'loot': {
        const r = logic.takeLoot(playerId, d.lootId);
        if (r.error) { sendTo(playerId).send('errorMessage', { message: r.error }); if (r.profile) sendTo(playerId).send('shopResult', { ok: false, error: r.error, profile: r.profile }); return; }
        broadcastToRoom(r.room, 'lootTaken', { lootId: r.lootId, playerId, nick: r.nick, reward: r.reward });
        sendTo(playerId).send('shopResult', { ok: true, profile: r.profile, message: 'Looted: ' + r.reward.label });
        sendTo(playerId).send('playerState', { id: playerId, profile: publicProfile(r.profile), players: logic.roomOf(playerId)?.lobbyList() ?? [] });
        break;
      }
      case 'lootRespawned': {
        const room = logic.roomOf(playerId);
        if (room) broadcastToRoom(room, 'lootRespawned', { lootId: d.lootId }, playerId);
        break;
      }
      case 'setWave': {
        const r = logic.setWave(playerId, d.wave);
        if (r.room) broadcastToRoom(r.room, 'waveUpdate', { wave: r.room.wave, remaining: r.room.zombies.size });
        break;
      }
      case 'chatMessage': {
        const room = logic.roomOf(playerId);
        if (!room || room.state !== 'playing') return sendError(playerId, 'Party chat is only available while playing together.');
        const now = Date.now(), last = chatLastSent.get(playerId) || 0;
        if (now - last < 850) return sendError(playerId, 'Please wait before sending another message.');
        const message = String(d.message || '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 180);
        if (!message) return;
        chatLastSent.set(playerId, now);
        const player = room.players.get(playerId);
        broadcastToRoom(room, 'chatMessage', { id: playerId, nick: player?.nick || 'Survivor', message, timestamp: now });
        break;
      }
      case 'ping': sendTo(playerId).send('pong', { t: d.t || 0 }); break;
      default: break;
    }
  } catch (e) {
    console.error('handleEvent', event, e);
    sendError(playerId, 'Server error handling ' + event + ': ' + e.message);
  }
}

// periodic: loot respawns + empty-room cleanup
setInterval(() => {
  for (const ev of logic.tickRespawns()) {
    broadcastToRoom(ev.room, 'lootRespawned', { lootId: ev.lootId });
  }
  logic.cleanup();
}, 1000).unref?.();

// ---------------- optional Socket.IO ----------------
let socketIOServer = null;
async function tryInitSocketIO() {
  try {
    const mod = await import('socket.io');
    const { Server } = mod;
    socketIOServer = new Server(httpServer, { cors: { origin: '*' }, transports: ['websocket', 'polling'] });
    socketIOServer.on('connection', (socket) => {
      const playerId = socket.id;
      registerConnection(playerId, { send: (event, data) => socket.emit(event, data), close: () => socket.disconnect() });
      socket.emit('welcome', { id: playerId, transport: 'socketio' });
      const events = ['chatMessage','createRoom','joinRoom','setSurvivor','startGame','leaveRoom','playerMove','playerShoot','zombieSpawned','zombieHit','zombieDied','zombieAttack','reviveStart','reviveCancel','revive','kickPlayer','buyWeapon','buyUpgrade','equipWeapon','loot','lootRespawned','setWave','ping'];
      for (const ev of events) socket.on(ev, (data) => handleEvent(playerId, ev, data || {}));
      socket.on('disconnect', () => handleDisconnect(playerId));
    });
    console.log('[server] Socket.IO attached (preferred transport).');
  } catch (e) {
    socketIOServer = null;
    console.log('[server] Socket.IO not installed — raw WebSocket transport active. (npm i socket.io to enable Socket.IO)');
  }
}

httpServer.listen(PORT, HOST, async () => {
  await tryInitSocketIO();
  console.log('[server] THE LAST NIGHT: NEVADA ZOMBIE listening on http://' + HOST + ':' + PORT);
  console.log('[server] Open the URL above in a browser. Multiplayer: share the 6-char party code.');
  if (!socketIOServer) console.log('[server] Tip: `npm start` works with zero installs (raw WS). `npm run start:socketio` after `npm install` enables Socket.IO.');
});

// export for tests
export { logic, connections, handleEvent, httpServer };
export { BOSSES };
