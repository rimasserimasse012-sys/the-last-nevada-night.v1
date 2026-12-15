// Multiplayer client. Two transports behind one tiny API:
//  1) Socket.IO (preferred when the server serves /socket.io/socket.io.js)
//  2) Raw WebSocket fallback speaking the same JSON protocol to /ws
// API: connect(), on(event, cb), emit(event, data), socketId, disconnect().
// Events mirror the server (see server/logic.js + server/server.js).
import { WEAPONS } from './data.js';

export class NetClient {
  constructor() {
    this.transport = null; // 'socketio' | 'websocket' | null
    this.sock = null;
    this.ws = null;
    this.handlers = new Map();
    this.id = null;
    this.connected = false;
    this._queue = [];
    this.connectPromise = null;
  }

  on(event, cb) {
    if (!this.handlers.has(event)) this.handlers.set(event, []);
    this.handlers.get(event).push(cb);
    return this;
  }

  _fire(event, data) {
    const list = this.handlers.get(event) || [];
    for (const cb of list) { try { cb(data); } catch (e) { console.error('net handler', event, e); } }
  }

  emit(event, data) {
    if (!this.connected) { this._queue.push([event, data]); return; }
    try {
      if (this.transport === 'socketio' && this.sock) this.sock.emit(event, data);
      else if (this.transport === 'websocket' && this.ws && this.ws.readyState === 1)
        this.ws.send(JSON.stringify({ event, data }));
    } catch (e) { console.warn('net emit failed', event, e); }
  }

  _flush() {
    const q = this._queue; this._queue = [];
    for (const [ev, d] of q) this.emit(ev, d);
  }

  connect() {
    if (this.connected) return Promise.resolve(this.transport);
    if (this.connectPromise) return this.connectPromise;
    this.connectPromise = this._connectWS().finally(() => { this.connectPromise = null; });
    return this.connectPromise;
  }

  _connectWS() {
    return new Promise((resolve) => {
      let settled = false;
      let opened = false;
      let timer = null;
      const finish = (value) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        if (!value) {
          this.connected = false;
          this.transport = null;
          this.ws = null;
        }
        resolve(value);
      };
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = proto + '//' + location.host + '/ws';
      let socket;
      try {
        socket = new WebSocket(url);
        this.ws = socket;
        this.transport = 'websocket';
      } catch (e) {
        console.warn('WebSocket init failed:', e);
        this._fire('disconnect', { error: true, message: e?.message || 'WebSocket unavailable' });
        finish(null);
        return;
      }
      timer = setTimeout(() => {
        if (!opened) {
          this._fire('disconnect', { timeout: true, message: 'Multiplayer server did not respond.' });
          try { socket.close(); } catch {}
          finish(null);
        }
      }, 10000);
      socket.onopen = () => {
        opened = true;
        this.connected = true;
        this._fire('connect', { transport: 'websocket' });
        this._flush();
        finish('websocket');
      };
      socket.onmessage = (msg) => {
        try {
          const { event, data } = JSON.parse(msg.data);
          if (event === 'welcome' && data && data.id) this.id = data.id;
          this._fire(event, data);
        } catch (e) { console.warn('Invalid multiplayer message:', e); }
      };
      socket.onerror = () => {
        if (!opened) {
          this._fire('disconnect', { error: true, message: 'Could not connect to the multiplayer server.' });
          finish(null);
        }
      };
      socket.onclose = () => {
        this.connected = false;
        if (!opened) finish(null);
        this._fire('disconnect', { message: 'Multiplayer connection closed.' });
      };
    });
  }

  disconnect() {
    this.connected = false;
    try { this.sock?.disconnect(); } catch {}
    try { this.ws?.close(); } catch {}
    this.sock = null; this.ws = null; this.transport = null;
    this._queue = [];
  }
}

// Convenience payloads used by main/game.
export const NetEvents = {
  createRoom: (nick, survivorId) => ['createRoom', { nick, survivorId }],
  joinRoom: (code, nick, survivorId) => ['joinRoom', { code, nick, survivorId }],
  setSurvivor: (survivorId) => ['setSurvivor', { survivorId }],
  startGame: () => ['startGame', {}],
  leaveRoom: () => ['leaveRoom', {}],
  move: (x, y, z, yaw, moving, sprinting) => ['playerMove', { x, y, z, yaw, moving, sprinting }],
  shoot: (payload) => ['playerShoot', payload],
  hitZombie: (zombieId, damage, headshot, weaponId) => ['zombieHit', { zombieId, damage, headshot, weaponId }],
  buyWeapon: (weaponId) => ['buyWeapon', { weaponId }],
  buyUpgrade: (upgradeId) => ['buyUpgrade', { upgradeId }],
  equipWeapon: (weaponId) => ['equipWeapon', { weaponId }],
  loot: (lootId) => ['loot', { lootId }],
  revive: (targetId) => ['revive', { targetId }],
};

export { WEAPONS };
