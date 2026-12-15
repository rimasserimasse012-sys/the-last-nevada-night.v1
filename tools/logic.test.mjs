// Unit tests for server-authoritative logic (node --test). No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GameServerLogic, genCode, cleanNick, freshProfile, publicProfile,
  weaponById, upgradeById, upgradeCost, LOOT_SPOTS,
} from '../server/logic.js';

function roomWithHost(survivorId = 'ghost') {
  const logic = new GameServerLogic();
  const r = logic.createRoom('p1', 'HostNick', survivorId);
  assert.ok(r.room, 'room created');
  return { logic, room: r.room, code: r.code };
}

test('genCode produces 6-char codes from the allowed alphabet', () => {
  for (let i = 0; i < 200; i++) {
    const c = genCode();
    assert.match(c, /^[A-Z0-9]{6}$/);
    assert.ok(!/[IO01]/.test(c), 'no ambiguous chars in ' + c);
  }
});

test('cleanNick accepts valid and rejects invalid nicknames', () => {
  assert.equal(cleanNick('GhostRider'), 'GhostRider');
  assert.equal(cleanNick('x'), null);
  assert.equal(cleanNick('bad!!name'), null);
  assert.equal(cleanNick('a'.repeat(17)), 'a'.repeat(16)); // server clamps to 16 (client enforces 2-16)
});

test('create + join flows, invalid code handling', () => {
  const { logic, code } = roomWithHost();
  assert.equal(code.length, 6);
  const bad = logic.joinRoom('p2', 'NOPE99', 'Guest', 'mara');
  assert.ok(bad.error && /No party/.test(bad.error));
  const badFmt = logic.joinRoom('p2', 'abc', 'Guest', 'mara');
  assert.ok(badFmt.error);
  const good = logic.joinRoom('p2', code.toLowerCase(), 'GuestTwo', 'mara');
  assert.ok(good.room);
  assert.equal(good.room.players.size, 2);
  const badNick = logic.joinRoom('p3', code, 'x', 'mara');
  assert.ok(badNick.error);
});

test('party rejects joins beyond 4 players', () => {
  const { logic, code } = roomWithHost();
  logic.joinRoom('p2', code, 'Two', 'ghost');
  logic.joinRoom('p3', code, 'Three', 'ghost');
  logic.joinRoom('p4', code, 'Four', 'ghost');
  const fifth = logic.joinRoom('p5', code, 'Five', 'ghost');
  assert.ok(fifth.error && /full/.test(fifth.error));
});

test('host transfer on leave; room destroyed when empty', () => {
  const { logic, code } = roomWithHost();
  logic.joinRoom('p2', code, 'Second', 'ghost');
  const res = logic.leave('p1');
  assert.equal(res.destroyed, false);
  assert.ok(res.hostChanged);
  assert.equal(res.hostChanged.newHostId, 'p2');
  const res2 = logic.leave('p2');
  assert.equal(res2.destroyed, true);
  assert.equal(logic.rooms.has(code), false);
});

test('only host can start; start resets profiles', () => {
  const { logic, room, code } = roomWithHost();
  logic.joinRoom('p2', code, 'Guest', 'vex');
  const denied = logic.startGame('p2');
  assert.ok(denied.error);
  const started = logic.startGame('p1');
  assert.ok(started.room);
  assert.equal(started.room.state, 'playing');
  assert.equal(started.room.players.get('p2').profile.hp, 90); // vex hp
});

test('weapon purchase validates coins and equips', () => {
  const { logic, room } = roomWithHost();
  logic.startGame('p1');
  const p = room.players.get('p1').profile;
  const broke = logic.buyWeapon('p1', 'smg');
  assert.ok(broke.error && /Not enough coins/.test(broke.error));
  p.coins = 1000;
  const bought = logic.buyWeapon('p1', 'smg');
  assert.ok(bought.ok);
  assert.equal(p.current, 'smg');
  assert.equal(p.coins, 650);
  assert.ok(p.ammo.smg.mag > 0);
  // re-buy of owned weapon equips pistol back without charging
  const equip = logic.buyWeapon('p1', 'pistol');
  assert.ok(equip.ok);
  assert.equal(p.current, 'pistol');
  assert.equal(p.coins, 650);
  const unknown = logic.buyWeapon('p1', 'bfg9000');
  assert.ok(unknown.error);
});

test('upgrade purchase validates coins, level cap and derived stats', () => {
  const { logic, room } = roomWithHost();
  logic.startGame('p1');
  const p = room.players.get('p1').profile;
  p.coins = 100000;
  const u = upgradeById('hp');
  for (let i = 0; i < u.max; i++) {
    const r = logic.buyUpgrade('p1', 'hp');
    assert.ok(r.ok, 'upgrade level ' + i);
  }
  assert.equal(p.maxHp, 100 + 25 * u.max);
  const capped = logic.buyUpgrade('p1', 'hp');
  assert.ok(capped.error && /maximum/.test(capped.error));
  assert.ok(upgradeCost(u, 0) < upgradeCost(u, 1), 'cost escalates');
});

test('loot: range validation, single pickup, rewards, respawn', () => {
  let now = 1000000;
  const logic = new GameServerLogic({ now: () => now });
  const r = logic.createRoom('p1', 'Host', 'ghost');
  logic.startGame('p1');
  const room = r.room;
  const p = room.players.get('p1').profile;
  const spot = LOOT_SPOTS[0]; // ammo at 6,-14
  p.x = 0; p.z = 0; // far away
  const tooFar = logic.takeLoot('p1', spot.id);
  assert.ok(tooFar.error && /Too far/.test(tooFar.error));
  p.x = spot.x; p.z = spot.z;
  p.current = 'pistol'; p.ammo.pistol.reserve = 10;
  const got = logic.takeLoot('p1', spot.id);
  assert.ok(got.ok, JSON.stringify(got));
  assert.equal(got.reward.label, 'Ammo Cache');
  assert.ok(p.ammo.pistol.reserve > 10);
  const dup = logic.takeLoot('p1', spot.id);
  assert.ok(dup.error && /Already looted/.test(dup.error));
  now += 31000;
  const events = logic.tickRespawns();
  assert.ok(events.some(e => e.lootId === spot.id), 'respawn event emitted');
  const again = logic.takeLoot('p1', spot.id);
  assert.ok(again.ok, 'loot available again after respawn');
  const unknown = logic.takeLoot('p1', 'loot-99');
  assert.ok(unknown.error);
});

test('coins loot and health loot apply correctly', () => {
  const logic = new GameServerLogic();
  const r = logic.createRoom('p1', 'Host', 'ghost');
  logic.startGame('p1');
  const p = r.room.players.get('p1').profile;
  const coinSpot = LOOT_SPOTS.find(s => s.type === 'coins');
  p.x = coinSpot.x; p.z = coinSpot.z;
  const before = p.coins;
  assert.ok(logic.takeLoot('p1', coinSpot.id).ok);
  assert.equal(p.coins, before + 120);
  const hpSpot = LOOT_SPOTS.find(s => s.type === 'health');
  p.hp = 10; p.x = hpSpot.x; p.z = hpSpot.z;
  assert.ok(logic.takeLoot('p1', hpSpot.id).ok);
  assert.equal(p.hp, 50);
});

test('zombie damage is clamped to weapon maximum; kills award killer coins', () => {
  const { logic, room } = roomWithHost();
  logic.startGame('p1');
  const p = room.players.get('p1').profile;
  assert.ok(logic.registerZombie('p1', { id: 'z1', type: 'walker', hp: 45, x: 5, z: 5 }).room);
  // cheat claim: 9999 damage with pistol body shot -> clamped to 18
  const hit = logic.damageZombie('p1', { zombieId: 'z1', damage: 9999, headshot: false, weaponId: 'pistol' });
  assert.equal(hit.applied, 18);
  assert.equal(hit.killed, false);
  const hit2 = logic.damageZombie('p1', { zombieId: 'z1', damage: 9999, headshot: false, weaponId: 'pistol' });
  assert.equal(hit2.killed, false); // 45-18-18=9 left
  const coinsBefore = p.coins;
  const hit3 = logic.damageZombie('p1', { zombieId: 'z1', damage: 9999, headshot: false, weaponId: 'pistol' });
  assert.equal(hit3.killed, true);
  assert.equal(p.coins, coinsBefore + 10); // walker coin
  const ghostHit = logic.damageZombie('p1', { zombieId: 'z1', damage: 10, weaponId: 'pistol' });
  assert.ok(ghostHit.error, 'dead zombie cannot be hit again');
  const badDmg = logic.damageZombie('p1', { zombieId: 'nope', damage: -5, weaponId: 'pistol' });
  assert.ok(badDmg.error);
});

test('headshot multiplier respects cap', () => {
  const { logic, room } = roomWithHost();
  logic.startGame('p1');
  logic.registerZombie('p1', { id: 'zb', type: 'boss', hp: 1800, x: 0, z: 0 });
  const r = logic.damageZombie('p1', { zombieId: 'zb', damage: 99999, headshot: true, weaponId: 'rifle' });
  // rifle not owned yet — server clamps by weapon stats regardless of ownership cap:
  // 42 * 2.5 = 105
  assert.equal(r.applied, 105);
});

test('zombie attacks require proximity and revive requires a 5-second hold', () => {
  let now = 1000;
  const logic = new GameServerLogic({ now: () => now });
  const created = logic.createRoom('p1', 'HostNick', 'ghost');
  const room = created.room;
  logic.joinRoom('p2', created.code, 'Medic', 'diaz');
  logic.startGame('p1');
  const a = room.players.get('p1').profile;
  const b = room.players.get('p2').profile;
  a.x = 0; a.z = 0; b.x = 30; b.z = 30;
  logic.registerZombie('p1', { id: 'z9', type: 'tank', hp: 320, x: 0, z: 0 });
  const fakeHit = logic.damagePlayer('p1', { zombieId: 'z9', zombieX: 30, zombieZ: 30 }, 'p1');
  assert.equal(fakeHit.ignored, true, 'stale/out-of-range zombie hit is ignored');
  let downed = false;
  for (let i = 0; i < 6 && !downed; i++) {
    now += 700;
    const r = logic.damagePlayer('p1', { zombieId: 'z9', zombieX: 0, zombieZ: 0 }, 'p1');
    if (r.downed) downed = true;
  }
  assert.ok(a.downed, 'nearby zombie can down the player');
  assert.equal(a.hp, 0);
  assert.ok(logic.beginRevive('p2', 'p1').error, 'cannot start revive from far away');
  b.x = 1; b.z = 1;
  assert.ok(logic.beginRevive('p2', 'p1').room, 'nearby teammate can start revive');
  assert.ok(logic.revive('p2', 'p1').error, 'revive is rejected before five seconds');
  now += 5000;
  const revived = logic.revive('p2', 'p1');
  assert.ok(!revived.error, JSON.stringify(revived));
  assert.equal(a.downed, false);
  assert.ok(a.hp >= 30);
});

test('only the party host can kick a teammate', () => {
  const { logic, room, code } = roomWithHost();
  logic.joinRoom('p2', code, 'Guest', 'vex');
  assert.ok(logic.kickPlayer('p2', 'p1').error);
  const kicked = logic.kickPlayer('p1', 'p2');
  assert.equal(kicked.kickedId, 'p2');
  assert.equal(room.players.has('p2'), false);
  assert.equal(logic.roomOf('p2'), null);
});


test('non-host clients cannot authorize zombie damage to party members', () => {
  const { logic, room, code } = roomWithHost('ghost');
  logic.joinRoom('p2', code, 'Guest', 'diaz');
  logic.startGame('p1');
  logic.registerZombie('p1', { id: 'z-host', type: 'walker', hp: 45, x: 0, z: 0 });
  const before = room.players.get('p2').profile.hp;
  const result = logic.damagePlayer('p2', { zombieId: 'z-host' }, 'p2');
  assert.equal(result.ignored, true);
  assert.equal(room.players.get('p2').profile.hp, before);
});

test('freshProfile matches survivor table (20 survivors incl. extremes)', () => {
  assert.equal(freshProfile('kodiak').maxHp, 140);
  assert.equal(freshProfile('jinx').maxHp, 88);
  assert.equal(freshProfile('nope').survivorId, 'ghost');
  const pub = publicProfile(freshProfile('ghost'));
  assert.equal(pub.current, 'pistol');
  assert.deepEqual(pub.weapons, ['pistol']);
});
