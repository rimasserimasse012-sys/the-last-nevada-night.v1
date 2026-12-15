// Server-authoritative multiplayer logic (no transport code here).
// Pure + testable: rooms, lobby, host transfer, economy/loot validation,
// zombie damage clamping, wave state. server.js wires this to both
// Socket.IO (when installed) and the built-in raw WebSocket transport.
//
// Mirrors client/src/data.js constants intentionally (single-file server
// must not depend on the browser bundle). Keep prices/weapons in sync.

export const SURVIVOR_IDS = ['ghost','mara','diaz','vex','kodiak','sable','otto','luna','hollis','jinx','bruno','ivy','doc','rhea','cato','mira','sarge','nola','ezekiel','zero'];
export const SURVIVOR_STATS = {
  ghost:{hp:100,speed:1.0,stamina:100}, mara:{hp:110,speed:0.96,stamina:110}, diaz:{hp:95,speed:1.02,stamina:105},
  vex:{hp:90,speed:1.12,stamina:120}, kodiak:{hp:140,speed:0.88,stamina:90}, sable:{hp:95,speed:1.04,stamina:100},
  otto:{hp:105,speed:0.94,stamina:115}, luna:{hp:92,speed:1.1,stamina:125}, hollis:{hp:115,speed:0.97,stamina:100},
  jinx:{hp:88,speed:1.08,stamina:105}, bruno:{hp:120,speed:0.9,stamina:100}, ivy:{hp:98,speed:1.0,stamina:110},
  doc:{hp:100,speed:0.98,stamina:100}, rhea:{hp:125,speed:0.95,stamina:110}, cato:{hp:102,speed:1.06,stamina:108},
  mira:{hp:90,speed:1.09,stamina:118}, sarge:{hp:118,speed:0.93,stamina:102}, nola:{hp:94,speed:1.05,stamina:112},
  ezekiel:{hp:108,speed:0.99,stamina:106}, zero:{hp:100,speed:1.11,stamina:115},
};
export const WEAPONS = [
  { id:'pistol', name:'PT-9 Ranger Pistol', price:0, damage:18, headMul:2.2, mag:12, reserveMax:120 },
  { id:'smg', name:'Scorpion SMG', price:350, damage:11, headMul:2.0, mag:32, reserveMax:320 },
  { id:'shotgun', name:'Mossback 590 Shotgun', price:750, damage:13, headMul:1.8, mag:6, reserveMax:60 },
  { id:'rifle', name:'Longshot DMR', price:1400, damage:42, headMul:2.5, mag:16, reserveMax:160 },
  { id:'lmg', name:'Maelstrom LMG', price:2400, damage:16, headMul:2.0, mag:80, reserveMax:400 },
];
export const weaponById = (id) => WEAPONS.find(w => w.id === id) || null;

export const UPGRADES = [
  { id:'dmg', max:5, baseCost:300, costMul:1.6 },
  { id:'mag', max:4, baseCost:250, costMul:1.6 },
  { id:'hp', max:5, baseCost:300, costMul:1.6 },
  { id:'speed', max:4, baseCost:220, costMul:1.6 },
  { id:'regen', max:4, baseCost:280, costMul:1.6 },
  { id:'stamina', max:4, baseCost:200, costMul:1.6 },
];
export const upgradeById = (id) => UPGRADES.find(u => u.id === id) || null;
export const upgradeCost = (u, level) => Math.round(u.baseCost * Math.pow(u.costMul, level));

export const ZOMBIE_TYPES = {
  walker:{hp:45,coin:10}, runner:{hp:38,coin:15}, crawler:{hp:30,coin:12},
  tank:{hp:320,coin:60}, mutant:{hp:150,coin:35}, toxic:{hp:125,coin:28},
  police:{hp:105,coin:24}, soldier:{hp:190,coin:42}, armored:{hp:280,coin:55},
  spitter:{hp:115,coin:32}, explosive:{hp:100,coin:38}, boss:{hp:1800,coin:500},
};
export const BOSSES = {
  10:{name:'THE WARDEN',hp:1800,coin:500},
  20:{name:'MOTHER DESERT',hp:3400,coin:900},
  30:{name:'THE LAST WARDEN',hp:6000,coin:2000},
};

export const LOOT_SPOTS = [
  { id:'loot-01', name:'Gas Station Pump', x:6, z:-14, type:'ammo' },
  { id:'loot-02', name:'Diner Counter', x:-18, z:-22, type:'health' },
  { id:'loot-03', name:'Motel Door', x:24, z:10, type:'coins' },
  { id:'loot-04', name:'Bus Wreck', x:-8, z:16, type:'ammo' },
  { id:'loot-05', name:'Pharmacy Shelf', x:30, z:-28, type:'health' },
  { id:'loot-06', name:'Truck Bed', x:-26, z:6, type:'coins' },
  { id:'loot-07', name:'Arcade Cabinet', x:12, z:26, type:'stamina' },
  { id:'loot-08', name:'Sheriff Office', x:-30, z:-30, type:'ammo' },
  { id:'loot-09', name:'Parking Meter', x:16, z:-4, type:'coins' },
  { id:'loot-10', name:'Clinic Cabinet', x:-14, z:30, type:'health' },
  { id:'loot-11', name:'Sport Shop Rack', x:34, z:22, type:'stamina' },
  { id:'loot-12', name:'Barrel Cache', x:-34, z:18, type:'ammo' },
  { id:'loot-13', name:'Cash Register', x:4, z:36, type:'coins' },
  { id:'loot-14', name:'Water Tower Base', x:-38, z:-12, type:'stamina' },
  { id:'loot-15', name:'Rooftop Crate', x:28, z:-38, type:'health' },
];
export const LOOT_RESPAWN_MS = 30000;
export const LOOT_REWARDS = {
  ammo:    { label:'Ammo Cache', detail:'+ reserve ammo for current weapon', amount:48 },
  health:  { label:'Med Kit', detail:'+40 health', amount:40 },
  coins:   { label:'Coin Stash', detail:'+120 coins', amount:120 },
  stamina: { label:'Energy Drink', detail:'+ stamina boost', amount:40 },
};

export const MAX_PARTY = 4;
export const WORLD_BOUNDS = 55;
export const LOOT_RANGE = 4.5; // server tolerance (client prompt is 3.2)

export function genCode(rng = Math.random) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) code += chars[Math.floor(rng() * chars.length)];
  return code;
}

export function cleanNick(nick) {
  const n = String(nick || '').trim().slice(0, 16);
  return /^[A-Za-z0-9 _-]+$/.test(n) && n.length >= 2 ? n : null;
}

export function freshProfile(survivorId) {
  const s = SURVIVOR_STATS[survivorId] ? survivorId : 'ghost';
  const st = SURVIVOR_STATS[s];
  return {
    survivorId: s, coins: 0, kills: 0,
    weapons: ['pistol'], current: 'pistol',
    ammo: { pistol: { mag: 12, reserve: 96 } },
    upg: { dmg:0, mag:0, hp:0, speed:0, regen:0, stamina:0 },
    hp: st.hp, maxHp: st.hp, stamina: st.stamina, maxStam: st.stamina,
    downed: false, dead: false, x: 0, y: 0, z: 0, yaw: 0, moving: false, sprinting: false,
  };
}

// Re-derive maxes from upgrades (mirrors client recomputeDerived).
export function recompute(p) {
  const st = SURVIVOR_STATS[p.survivorId] || SURVIVOR_STATS.ghost;
  p.maxHp = st.hp + 25 * (p.upg.hp || 0);
  p.maxStam = st.stamina + 25 * (p.upg.stamina || 0);
  if (p.hp > p.maxHp) p.hp = p.maxHp;
  if (p.stamina > p.maxStam) p.stamina = p.maxStam;
  return p;
}
export function magSizeFor(p, weapon) {
  return Math.round(weapon.mag * (1 + 0.20 * (p.upg.mag || 0)));
}
export function dmgMulFor(p) { return 1 + 0.15 * (p.upg.dmg || 0); }

// Max plausible damage for a claimed hit (anti-cheat clamp).
export function maxDamage(p, weapon, headshot) {
  const pellets = weapon.id === 'shotgun' ? 8 : 1;
  return Math.ceil(weapon.damage * pellets * (headshot ? weapon.headMul : 1) * dmgMulFor(p));
}

export class Room {
  constructor(code, hostId) {
    this.code = code;
    this.hostId = hostId;
    this.players = new Map(); // id -> {id, nick, profile, connected}
    this.state = 'lobby'; // lobby | playing | ended
    this.wave = 1;
    this.zombies = new Map(); // id -> {id,type,hp,maxHp,coin,x,z,bossName}
    this.loot = new Map(LOOT_SPOTS.map(s => [s.id, { spot: s, available: true, respawnAt: 0 }]));
    this.createdAt = Date.now();
    this.reviveAttempts = new Map();
  }
  lobbyList() {
    return [...this.players.values()].map(p => ({
      id: p.id, nick: p.nick, survivorId: p.profile.survivorId,
      isHost: p.id === this.hostId, coins: p.profile.coins, downed: p.profile.downed,
      hp: p.profile.hp, maxHp: p.profile.maxHp,
      x: p.profile.x, y: p.profile.y, z: p.profile.z, yaw: p.profile.yaw,
      moving: p.profile.moving, sprinting: p.profile.sprinting, currentWeapon: p.profile.current,
    }));
  }
  alivePlayers() { return [...this.players.values()].filter(p => !p.profile.dead); }
}

export class GameServerLogic {
  constructor(opts = {}) {
    this.rooms = new Map(); // code -> Room
    this.byPlayer = new Map(); // playerId -> code
    this.rng = opts.rng || Math.random;
    this.now = opts.now || (() => Date.now());
  }

  createRoom(playerId, nick, survivorId) {
    const clean = cleanNick(nick);
    if (!clean) return { error: 'Invalid nickname (2–16 chars, letters/numbers/_/-/space).' };
    if (this.byPlayer.has(playerId)) this.leave(playerId);
    let code, tries = 0;
    do { code = genCode(this.rng); tries++; } while (this.rooms.has(code) && tries < 50);
    const room = new Room(code, playerId);
    room.players.set(playerId, { id: playerId, nick: clean, profile: freshProfile(survivorId), connected: true });
    this.rooms.set(code, room);
    this.byPlayer.set(playerId, code);
    return { room, code };
  }

  joinRoom(playerId, codeRaw, nick, survivorId) {
    const code = String(codeRaw || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) return { error: 'Room codes are 6 characters (A–Z, 0–9).' };
    const room = this.rooms.get(code);
    if (!room) return { error: 'No party found with code ' + code + '. Check the code and try again.' };
    if (room.players.size >= MAX_PARTY) return { error: 'This party is full (max ' + MAX_PARTY + ').' };
    const clean = cleanNick(nick);
    if (!clean) return { error: 'Invalid nickname (2–16 chars, letters/numbers/_/-/space).' };
    if (room.players.has(playerId)) return { room, isHost: room.hostId === playerId, rejoined: true };
    if (this.byPlayer.has(playerId)) this.leave(playerId);
    room.players.set(playerId, { id: playerId, nick: clean, profile: freshProfile(survivorId), connected: true });
    this.byPlayer.set(playerId, code);
    return { room, isHost: room.hostId === playerId };
  }

  setSurvivor(playerId, survivorId) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    if (!SURVIVOR_STATS[survivorId]) return { error: 'Unknown survivor.' };
    const p = room.players.get(playerId);
    const hpFrac = p.profile.maxHp ? p.profile.hp / p.profile.maxHp : 1;
    p.profile.survivorId = survivorId;
    recompute(p.profile);
    p.profile.hp = Math.round(p.profile.maxHp * Math.min(1, hpFrac));
    p.profile.stamina = p.profile.maxStam;
    return { room };
  }

  roomOf(playerId) {
    const code = this.byPlayer.get(playerId);
    return code ? this.rooms.get(code) : null;
  }

  leave(playerId) {
    const code = this.byPlayer.get(playerId);
    if (!code) return { destroyed: false };
    const room = this.rooms.get(code);
    this.byPlayer.delete(playerId);
    if (!room) return { destroyed: false };
    room.players.delete(playerId);
    let hostChanged = null;
    if (room.players.size === 0) {
      this.rooms.delete(code);
      return { destroyed: true, code };
    }
    if (room.hostId === playerId) {
      const next = room.players.keys().next().value;
      room.hostId = next;
      const np = room.players.get(next);
      hostChanged = { newHostId: next, newHostNick: np ? np.nick : null };
    }
    return { destroyed: false, room, hostChanged, code };
  }

  startGame(playerId) {
    const room = this.roomOf(playerId);
    if (!room) return { error: 'Not in a party.' };
    if (room.hostId !== playerId) return { error: 'Only the host can start the game.' };
    room.state = 'playing';
    room.wave = 1;
    for (const p of room.players.values()) {
      p.profile = freshProfile(p.profile.survivorId);
      // Spawn each teammate on the clear central avenue, away from parked vehicles.
      const i = [...room.players.keys()].indexOf(p.id);
      const spawns = [
        { x: -2.5, z: 0 }, { x: 2.5, z: 0 },
        { x: 0, z: -3 }, { x: 0, z: 3 },
      ];
      const spawn = spawns[i % spawns.length];
      p.profile.x = spawn.x; p.profile.y = 0; p.profile.z = spawn.z;
      p.profile.yaw = 0; p.profile.moving = false; p.profile.sprinting = false;
    }
    return { room };
  }

  move(playerId, m) {
    const room = this.roomOf(playerId); if (!room) return null;
    const p = room.players.get(playerId); if (!p) return null;
    const num = (v, fb) => (Number.isFinite(v) ? v : fb);
    p.profile.x = Math.max(-WORLD_BOUNDS, Math.min(WORLD_BOUNDS, num(m.x, p.profile.x)));
    p.profile.y = num(m.y, 0);
    p.profile.z = Math.max(-WORLD_BOUNDS, Math.min(WORLD_BOUNDS, num(m.z, p.profile.z)));
    p.profile.yaw = num(m.yaw, 0);
    p.profile.moving = !!m.moving;
    p.profile.sprinting = !!m.sprinting;
    return { room, player: p };
  }

  registerZombie(playerId, z) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    if (!z || !z.id || !ZOMBIE_TYPES[z.type]) return { error: 'Invalid zombie spawn.' };
    if (room.zombies.has(z.id)) return { room, duplicate: true };
    room.zombies.set(z.id, {
      id: String(z.id), type: z.type,
      hp: Math.max(1, Math.round(z.hp || ZOMBIE_TYPES[z.type].hp)),
      maxHp: Math.max(1, Math.round(z.hp || ZOMBIE_TYPES[z.type].hp)),
      coin: ZOMBIE_TYPES[z.type].coin,
      x: Number(z.x) || 0, z: Number(z.z) || 0,
      bossName: z.bossName || (z.type === 'boss' ? (BOSSES[room.wave]?.name || 'BOSS') : null),
      lastAttackAt: new Map(),
    });
    return { room };
  }

  // Returns clamped damage actually applied + kill info. Awards coins to the killer.
  damageZombie(playerId, payload) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    const p = room.players.get(playerId); if (!p) return { error: 'Unknown player.' };
    const z = room.zombies.get(String(payload.zombieId));
    if (!z) return { error: 'Unknown zombie (already dead or never spawned).', room };
    const weapon = weaponById(payload.weaponId) || WEAPONS[0];
    const claimed = Number(payload.damage);
    if (!Number.isFinite(claimed) || claimed <= 0) return { error: 'Invalid damage value.', room };
    const cap = maxDamage(p.profile, weapon, !!payload.headshot);
    const applied = Math.min(claimed, cap);
    z.hp -= applied;
    let killed = false, coin = 0;
    if (z.hp <= 0) {
      killed = true;
      coin = z.coin;
      p.profile.coins += coin;
      p.profile.kills++;
      room.zombies.delete(z.id);
    }
    return { room, zombieId: z.id, applied, hp: Math.max(0, z.hp), killed, coin, weaponId: weapon.id, headshot: !!payload.headshot, killerId: playerId };
  }

  damagePlayer(playerId, amount, targetId) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    // Only the host simulates the shared zombie AI and may report its attacks.
    if (room.hostId !== playerId || room.state !== 'playing') return { room, ignored: true };
    const target = room.players.get(targetId === '__local' ? playerId : targetId);
    if (!target) return { room, ignored: true };
    const zid = String(amount?.zombieId || '');
    const z = room.zombies.get(zid);
    if (!z) return { room, ignored: true };
    const zx = Number(amount?.zombieX), zz = Number(amount?.zombieZ);
    if (!Number.isFinite(zx) || !Number.isFinite(zz)) return { room, ignored: true };
    // Reject ghost hits: host must report a zombie position close to the target's
    // latest server-synced position. This prevents host HP draining from stale AI.
    const distance = Math.hypot(target.profile.x - zx, target.profile.z - zz);
    if (distance > 4.9) return { room, ignored: true };
    const now = this.now();
    if (now - (z.lastAttackAt.get(target.id) || 0) < 650) return { room, targetId: target.id, ignored: true };
    z.lastAttackAt.set(target.id, now);
    if (target.profile.downed || target.profile.dead) return { room, targetId: target.id, ignored: true };
    const dmg = Math.max(1, Math.min(zombieDamage(z.type, room.wave), 40));
    target.profile.hp = Math.max(0, target.profile.hp - dmg);
    let downed = false;
    if (target.profile.hp <= 0) {
      target.profile.downed = true;
      downed = true;
    }
    return { room, targetId: target.id, damage: dmg, hp: target.profile.hp, downed, died: false, zombieId: zid };
  }

  beginRevive(playerId, targetId) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    const reviver = room.players.get(playerId), target = room.players.get(targetId);
    if (!reviver || !target || playerId === targetId) return { error: 'Invalid revive target.' };
    if (reviver.profile.downed || reviver.profile.dead) return { error: 'You cannot revive while down.' };
    if (!target.profile.downed || target.profile.dead) return { error: 'That teammate is not down.' };
    const d = Math.hypot(reviver.profile.x - target.profile.x, reviver.profile.z - target.profile.z);
    if (d > 4.25) return { error: 'Move closer to your teammate.' };
    room.reviveAttempts.set(playerId, { targetId, startedAt: this.now() });
    return { room, targetId };
  }

  cancelRevive(playerId) {
    const room = this.roomOf(playerId);
    if (room) room.reviveAttempts.delete(playerId);
    return { room };
  }

  revive(playerId, targetId) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    const reviver = room.players.get(playerId);
    const target = room.players.get(targetId);
    const attempt = room.reviveAttempts.get(playerId);
    if (!reviver || !target || !attempt || attempt.targetId !== targetId) return { error: 'Hold N near your teammate for 5 seconds.' };
    if (this.now() - attempt.startedAt < 5000) return { error: 'Keep holding N for 5 seconds.' };
    if (reviver.profile.downed || reviver.profile.dead || !target.profile.downed || target.profile.dead) return { error: 'Revive is no longer available.' };
    const d = Math.hypot(reviver.profile.x - target.profile.x, reviver.profile.z - target.profile.z);
    if (d > 4.25) return { error: 'Too far to revive. Move closer.' };
    room.reviveAttempts.delete(playerId);
    target.profile.downed = false;
    target.profile.hp = Math.max(30, Math.round(target.profile.maxHp * 0.4));
    return { room, targetId, hp: target.profile.hp };
  }

  kickPlayer(playerId, targetId) {
    const room = this.roomOf(playerId);
    if (!room) return { error: 'Not in a party.' };
    if (room.hostId !== playerId) return { error: 'Only the party host can kick players.' };
    if (!targetId || targetId === playerId || !room.players.has(targetId)) return { error: 'Invalid player to kick.' };
    const target = room.players.get(targetId);
    const nick = target.nick;
    room.reviveAttempts.delete(targetId);
    const result = this.leave(targetId);
    return { ...result, kickedId: targetId, kickedNick: nick };
  }

  buyWeapon(playerId, weaponId) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    const p = room.players.get(playerId); if (!p) return { error: 'Unknown player.' };
    const w = weaponById(weaponId);
    if (!w) return { error: 'Unknown weapon.', room, profile: publicProfile(p.profile) };
    if (p.profile.weapons.includes(w.id)) {
      p.profile.current = w.id;
      return { ok: true, room, profile: publicProfile(p.profile), message: w.name + ' equipped.' };
    }
    if (p.profile.coins < w.price) return { error: 'Not enough coins — need ' + w.price + ', have ' + p.profile.coins + '.', room, profile: publicProfile(p.profile) };
    p.profile.coins -= w.price;
    p.profile.weapons.push(w.id);
    p.profile.current = w.id;
    p.profile.ammo[w.id] = { mag: magSizeFor(p.profile, w), reserve: Math.floor(w.reserveMax / 2) };
    return { ok: true, room, profile: publicProfile(p.profile), message: w.name + ' purchased and equipped.' };
  }

  buyUpgrade(playerId, upgradeId) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    const p = room.players.get(playerId); if (!p) return { error: 'Unknown player.' };
    const u = upgradeById(upgradeId);
    if (!u) return { error: 'Unknown upgrade.', room, profile: publicProfile(p.profile) };
    const lvl = p.profile.upg[upgradeId] || 0;
    if (lvl >= u.max) return { error: 'Already at maximum level.', room, profile: publicProfile(p.profile) };
    const cost = upgradeCost(u, lvl);
    if (p.profile.coins < cost) return { error: 'Not enough coins — need ' + cost + ', have ' + p.profile.coins + '.', room, profile: publicProfile(p.profile) };
    p.profile.coins -= cost;
    p.profile.upg[upgradeId] = lvl + 1;
    recompute(p.profile);
    return { ok: true, room, profile: publicProfile(p.profile), message: 'Upgrade purchased.' };
  }

  equipWeapon(playerId, weaponId) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    const p = room.players.get(playerId); if (!p) return { error: 'Unknown player.' };
    if (!p.profile.weapons.includes(weaponId)) return { error: 'Weapon not owned.', room, profile: publicProfile(p.profile) };
    p.profile.current = weaponId;
    return { ok: true, room, profile: publicProfile(p.profile) };
  }

  // Loot: validates spot exists, is available, and player is in range. Awards.
  takeLoot(playerId, lootId) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    const p = room.players.get(playerId); if (!p) return { error: 'Unknown player.' };
    const entry = room.loot.get(String(lootId));
    if (!entry) return { error: 'Unknown loot location.', room };
    if (!entry.available) return { error: 'Already looted — respawn in ' + Math.max(0, Math.ceil((entry.respawnAt - this.now()) / 1000)) + 's.', room, profile: publicProfile(p.profile) };
    const d = Math.hypot(p.profile.x - entry.spot.x, p.profile.z - entry.spot.z);
    if (d > LOOT_RANGE) return { error: 'Too far from ' + entry.spot.name + ' (' + d.toFixed(1) + 'm). Move closer.', room, profile: publicProfile(p.profile) };
    entry.available = false;
    entry.respawnAt = this.now() + LOOT_RESPAWN_MS;
    const reward = LOOT_REWARDS[entry.spot.type];
    const prof = p.profile;
    if (entry.spot.type === 'health') prof.hp = Math.min(prof.maxHp, prof.hp + reward.amount);
    else if (entry.spot.type === 'coins') prof.coins += reward.amount;
    else if (entry.spot.type === 'stamina') prof.stamina = Math.min(prof.maxStam, prof.stamina + reward.amount);
    else if (entry.spot.type === 'ammo') {
      const w = weaponById(prof.current) || WEAPONS[0];
      if (!prof.ammo[w.id]) prof.ammo[w.id] = { mag: magSizeFor(prof, w), reserve: 0 };
      prof.ammo[w.id].reserve = Math.min(w.reserveMax * 2, prof.ammo[w.id].reserve + reward.amount);
    }
    return { ok: true, room, lootId: entry.spot.id, reward, profile: publicProfile(prof), nick: p.nick, playerId };
  }

  tickRespawns() {
    const events = [];
    const now = this.now();
    for (const room of this.rooms.values()) {
      for (const [id, entry] of room.loot.entries()) {
        if (!entry.available && entry.respawnAt && now >= entry.respawnAt) {
          entry.available = true; entry.respawnAt = 0;
          events.push({ room, lootId: id });
        }
      }
    }
    return events;
  }

  setWave(playerId, wave) {
    const room = this.roomOf(playerId); if (!room) return { error: 'Not in a party.' };
    room.wave = Math.max(1, Math.min(30, wave | 0));
    return { room };
  }

  cleanup(maxAgeMs = 2 * 60 * 60 * 1000) {
    const now = this.now();
    let removed = 0;
    for (const [code, room] of this.rooms) {
      if (now - room.createdAt > maxAgeMs) {
        for (const pid of room.players.keys()) this.byPlayer.delete(pid);
        this.rooms.delete(code); removed++;
      }
    }
    return removed;
  }
}

export function zombieDamage(type, wave = 1) {
  const base = { walker: 10, runner: 12, crawler: 8, tank: 26, mutant: 18, boss: 32 };
  return base[type] || 10;
}

export function publicProfile(p) {
  return {
    survivorId: p.survivorId, coins: p.coins, kills: p.kills,
    weapons: [...p.weapons], current: p.current,
    ammo: JSON.parse(JSON.stringify(p.ammo)),
    upg: { ...p.upg }, hp: p.hp, maxHp: p.maxHp, stamina: p.stamina, maxStam: p.maxStam,
    downed: p.downed, dead: p.dead, x: p.x, y: p.y, z: p.z, yaw: p.yaw,
  };
}
