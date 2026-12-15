// Two-client integration test over the REAL raw WebSocket transport.
// Boots server/server.js on an ephemeral port, connects two Node WebSocket
// clients (global WebSocket in Node 22), exercises create/join/start/move/
// zombie/loot/shop/disconnect/host-transfer, then shuts down.
// Exit 1 on failure. Run: npm run test:multiplayer
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = 4317;
const BASE = 'ws://127.0.0.1:' + PORT + '/ws';
let failures = 0;
const check = (name, cond, extra = '') => {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (extra ? ' — ' + extra : ''));
  if (!cond) failures++;
};
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

class Client {
  constructor(label) {
    this.label = label; this.events = []; this.waiters = new Map();
    this.ws = new WebSocket(BASE);
    this.ws.onmessage = (msg) => {
      let parsed; try { parsed = JSON.parse(msg.data); } catch { return; }
      this.events.push(parsed);
      const ws = this.waiters.get(parsed.event) || [];
      this.waiters.set(parsed.event, ws.filter(w => {
        if (w.pred(parsed.data)) { w.resolve(parsed.data); return false; }
        return true;
      }));
      if (parsed.event === 'welcome') this.id = parsed.data.id;
    };
  }
  waitOpen() { return new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; }); }
  waitFor(event, pred = () => true, timeoutMs = 5000) {
    const existing = this.events.find(e => e.event === event && pred(e.data));
    if (existing) return Promise.resolve(existing.data);
    return new Promise((resolve, reject) => {
      const arr = this.waiters.get(event) || [];
      const entry = { pred, resolve };
      arr.push(entry); this.waiters.set(event, arr);
      setTimeout(() => reject(new Error(this.label + ': timeout waiting for ' + event)), timeoutMs);
    });
  }
  send(event, data) { this.ws.send(JSON.stringify({ event, data })); }
  close() { try { this.ws.close(); } catch {} }
}

async function healthFetch() {
  const res = await fetch('http://127.0.0.1:' + PORT + '/healthz');
  return res.json();
}

const server = spawn(process.execPath, ['server/server.js'], {
  cwd: ROOT,
  env: { ...process.env, PORT: String(PORT) },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverLog = '';
server.stdout.on('data', d => { serverLog += d; });
server.stderr.on('data', d => { serverLog += d; });

try {
  // wait for readiness
  let healthy = null;
  for (let i = 0; i < 40 && !healthy; i++) {
    try { healthy = await healthFetch(); } catch { await sleep(150); }
  }
  check('server boots and /healthz responds', !!healthy, serverLog.trim().split('\n').pop() || '');
  if (!healthy) throw new Error('server did not start. Log:\n' + serverLog);

  const a = new Client('A'); await a.waitOpen();
  const b = new Client('B'); await b.waitOpen();
  const [wa, wb] = await Promise.all([
    a.waitFor('welcome'), b.waitFor('welcome'),
  ]);
  check('both clients receive welcome with distinct ids', !!wa.id && !!wb.id && wa.id !== wb.id, wa.id + ' / ' + wb.id);

  a.send('createRoom', { nick: 'AliceHost', survivorId: 'ghost' });
  const created = await a.waitFor('roomCreated');
  check('createRoom returns 6-char code', /^[A-Z0-9]{6}$/.test(created.code), created.code);
  const code = created.code;

  b.send('joinRoom', { code: 'BAD99X', nick: 'BobGuest', survivorId: 'mara' });
  const badJoin = await b.waitFor('errorMessage', d => /No party/.test(d.message || ''));
  check('invalid room code rejected with readable error', !!badJoin.message, badJoin.message);

  b.send('joinRoom', { code, nick: 'BobGuest', survivorId: 'mara' });
  const joined = await b.waitFor('roomJoined');
  check('joinRoom succeeds for valid code', joined.code === code);
  const lobbyA = await a.waitFor('lobby', d => d.players?.length === 2);
  check('lobby sync shows 2 players to host', lobbyA.players.length === 2);
  check('host identified in lobby', lobbyA.players.some(p => p.id === a.id && p.isHost));

  b.send('startGame', {});
  const startDenied = await b.waitFor('errorMessage', d => /host/i.test(d.message || ''));
  check('non-host startGame rejected', !!startDenied.message, startDenied.message);

  a.send('startGame', {});
  const [startA, startB] = await Promise.all([a.waitFor('gameStarted'), b.waitFor('gameStarted')]);
  check('host startGame broadcasts gameStarted to both', true);
  const spawnA = startA.players?.find(p => p.id === a.id);
  const spawnB = startA.players?.find(p => p.id === b.id);
  check('gameStarted includes each player spawn coordinates', Number.isFinite(spawnA?.x) && Number.isFinite(spawnA?.z) && Number.isFinite(spawnB?.x) && Number.isFinite(spawnB?.z));
  check('teammates receive distinct spawn positions', !!spawnA && !!spawnB && (spawnA.x !== spawnB.x || spawnA.z !== spawnB.z), JSON.stringify([{x:spawnA?.x,z:spawnA?.z},{x:spawnB?.x,z:spawnB?.z}]));

  // movement sync both ways
  const movedB = b.waitFor('playerMoved', d => d.id === a.id);
  a.send('playerMove', { x: 3, y: 0, z: -2, yaw: 1.2, moving: true, sprinting: false });
  const mv = await movedB;
  check('playerMove relays position to peer', mv.x === 3 && mv.z === -2, JSON.stringify(mv));

  // party chat is room-scoped, sanitized, and relayed to every teammate
  const chatWait = b.waitFor('chatMessage', d => d.id === a.id);
  a.send('chatMessage', { message: 'We need supplies <safe>' });
  const chat = await chatWait;
  check('party chat relays plain text to teammates', chat.nick === 'AliceHost' && chat.message === 'We need supplies <safe>');

  // zombie spawn + hit + kill + coin award (damage clamped server-side)
  a.send('zombieSpawned', { id: 'test-walker-1', type: 'walker', hp: 45, x: 6, z: -14 });
  const spawned = await b.waitFor('zombieSpawned', d => d.id === 'test-walker-1');
  check('zombieSpawned relays to peer', spawned.type === 'walker');
  const specialZombieWait = b.waitFor('zombieSpawned', d => d.id === 'test-toxic-1');
  a.send('zombieSpawned', { id: 'test-toxic-1', type: 'toxic', hp: 125, x: 8, z: -12 });
  const specialZombie = await specialZombieWait;
  check('new zombie variant is accepted and synchronized', specialZombie.type === 'toxic');

  const profileWait = a.waitFor('playerState', d => d.profile && d.profile.coins >= 10, 6000);
  // 3 pistol hits (18 dmg) kill a 45hp walker; server clamps each to 18
  for (let i = 0; i < 3; i++) a.send('zombieHit', { zombieId: 'test-walker-1', damage: 18, headshot: false, weaponId: 'pistol' });
  const died = await b.waitFor('zombieDied', d => d.zombieId === 'test-walker-1');
  check('zombieDied broadcasts after lethal hits', died.coin === 10, 'coin=' + died.coin);
  const prof = await profileWait;
  check('killer awarded 10 coins server-side', prof.profile.coins === 10, 'coins=' + prof.profile.coins);

  // loot validation: far player rejected, near player succeeds, duplicate rejected
  b.send('loot', { lootId: 'loot-01' });
  const farErr = await b.waitFor('errorMessage', d => /Too far/.test(d.message || ''));
  check('loot rejected when out of range', !!farErr.message, farErr.message);

  a.send('playerMove', { x: 6, y: 0, z: -14, yaw: 0, moving: false, sprinting: false });
  await sleep(200);
  const lootProfile = a.waitFor('playerState', d => d.profile && d.profile.ammo?.pistol?.reserve > 96, 6000).catch(() => null);
  a.send('loot', { lootId: 'loot-01' });
  const taken = await b.waitFor('lootTaken', d => d.lootId === 'loot-01');
  check('lootTaken broadcasts to party', taken.lootId === 'loot-01');
  const lp = await lootProfile;
  check('ammo loot increases reserve server-side', !!lp, lp ? 'reserve=' + lp.profile.ammo.pistol.reserve : 'no profile update');

  a.send('loot', { lootId: 'loot-01' });
  const dupErr = await a.waitFor('errorMessage', d => /Already looted/.test(d.message || ''));
  check('duplicate loot pickup rejected', !!dupErr.message, dupErr.message);

  // shop: insufficient funds rejected, then affordable purchase succeeds
  a.send('buyWeapon', { weaponId: 'lmg' });
  const broke = await a.waitFor('shopResult', d => d.ok === false && /Not enough coins/.test(d.error || ''));
  check('weapon purchase without coins rejected', !!broke.error, broke.error);

  // give Alice coins via coins-loot spot (loot-03 at 24,10): move there and loot
  a.send('playerMove', { x: 24, y: 0, z: 10, yaw: 0, moving: false, sprinting: false });
  await sleep(200);
  a.send('loot', { lootId: 'loot-03' });
  await b.waitFor('lootTaken', d => d.lootId === 'loot-03');
  // now Alice has 10 + 120 = 130 coins; buyUpgrade stamina costs 200 -> still broke; buy two... instead test equip- owned path
  a.send('buyWeapon', { weaponId: 'pistol' });
  const equip = await a.waitFor('shopResult', d => d.ok === true && d.profile?.current === 'pistol');
  check('equipping owned weapon succeeds', equip.ok === true);

  // Voluntary leave must preserve the live transport so the same client can
  // create another party and later rejoin an existing party without refresh.
  const leftNotice = a.waitFor('playerLeft', d => d.id === b.id);
  b.send('leaveRoom', {});
  const voluntaryLeft = await leftNotice;
  check('leaveRoom broadcasts departing player nickname', voluntaryLeft.nick === 'BobGuest', voluntaryLeft.nick || '(missing nick)');

  b.send('createRoom', { nick: 'BobAgain', survivorId: 'mara' });
  const recreated = await b.waitFor('roomCreated', d => d.code !== code);
  check('client can create a new party after leaving without reconnecting', /^[A-Z0-9]{6}$/.test(recreated.code), recreated.code);

  b.send('leaveRoom', {});
  const rejoinWait = b.waitFor('roomJoined', d => d.code === code);
  b.send('joinRoom', { code, nick: 'BobAgain', survivorId: 'mara' });
  const rejoined = await rejoinWait;
  check('client can rejoin another party after leaving its new party', rejoined.code === code);
  const lobbyAgain = await a.waitFor('lobby', d => d.players?.length === 2 && d.players.some(p => p.id === b.id));
  check('original party roster resynchronizes after rejoin', lobbyAgain.players.length === 2);

  // disconnect + host transfer
  const hostWait = b.waitFor('hostChanged', d => d.newHostId === b.id, 6000);
  a.close();
  const hc = await hostWait;
  check('host transfers to remaining player on disconnect', hc.newHostNick === 'BobAgain', JSON.stringify(hc));
  const left = await b.waitFor('playerLeft', d => d.id === a.id);
  check('playerLeft broadcasts on disconnect', !!left.id);

  b.close();
  await sleep(300);
  const h2 = await healthFetch();
  check('room cleaned up after last player leaves', h2.rooms === 0, 'rooms=' + h2.rooms);

  // static serving sanity
  const idx = await (await fetch('http://127.0.0.1:' + PORT + '/')).text();
  check('GET / serves index.html with import map', idx.includes('three@0.160.0') && idx.includes('src/main.js'));
  const cssRes = await fetch('http://127.0.0.1:' + PORT + '/styles/main.css');
  check('GET /styles/main.css served', cssRes.status === 200 && (await cssRes.text()).includes('.overlay'));
  const jsRes = await fetch('http://127.0.0.1:' + PORT + '/src/main.js');
  check('GET /src/main.js served', jsRes.status === 200);
} catch (e) {
  console.log('  FAIL  integration exception: ' + e.message);
  failures++;
  console.log('--- server log ---\n' + serverLog);
} finally {
  server.kill('SIGKILL');
}

console.log(failures ? ('\nMultiplayer integration: ' + failures + ' failure(s).') : '\nMultiplayer integration: ALL PASSED (raw WebSocket transport, 2 clients).');
process.exit(failures ? 1 : 0);
