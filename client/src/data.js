// THE LAST NIGHT: NEVADA ZOMBIE — shared game data.
// Single source of truth for character roster, weapons, waves, loot and
// shop items. The server imports its own copy (server/logic.js keeps the
// same constants in sync); the values below are the client mirror.

export const SURVIVORS = [
  { id:'ghost', name:'Ghost Rider', role:'Drifter', hp:100, speed:1.00, stamina:100, color:0x2b2f36, accent:0xc23b3b, desc:'Ex-highway patrol. Calm under fire.' },
  { id:'mara', name:'Mara Cole', role:'Mechanic', hp:110, speed:0.96, stamina:110, color:0x5a4632, accent:0xe0a33e, desc:'Fixes anything, including people, badly.' },
  { id:'diaz', name:'Rios Diaz', role:'Medic', hp:95, speed:1.02, stamina:105, color:0x35545a, accent:0xf2f2f2, desc:'Field medic. Keeps the squad breathing.' },
  { id:'vex', name:'Vex Marlowe', role:'Scout', hp:90, speed:1.12, stamina:120, color:0x3a2d4d, accent:0x9b7bd4, desc:'Fastest boots in Sector 7. Never stops moving.' },
  { id:'kodiak', name:'Kodiak', role:'Bruiser', hp:140, speed:0.88, stamina:90, color:0x4a3b2c, accent:0xd97b3e, desc:'Six-foot-six wall of spite and muscle.' },
  { id:'sable', name:'Sable Quinn', role:'Marksman', hp:95, speed:1.04, stamina:100, color:0x1f2a24, accent:0x7bd4a8, desc:'One bullet, one problem. Perfectionist.' },
  { id:'otto', name:'Otto Brenner', role:'Engineer', hp:105, speed:0.94, stamina:115, color:0x2e3a4a, accent:0x4da3ff, desc:'Builds barricades out of pure stubbornness.' },
  { id:'luna', name:'Luna Reyes', role:'Runner', hp:92, speed:1.10, stamina:125, color:0x54303a, accent:0xff6b81, desc:'Marathoner. The horde has never caught her yet.' },
  { id:'hollis', name:'Hollis Beck', role:'Sheriff', hp:115, speed:0.97, stamina:100, color:0x3d3222, accent:0xe8c547, desc:'Last badge in Nevada County. Still on duty.' },
  { id:'jinx', name:'Jinx Park', role:'Hacker', hp:88, speed:1.08, stamina:105, color:0x24333d, accent:0x3ee6d8, desc:'Turns dead terminals into live intel.' },
  { id:'bruno', name:'Bruno Tash', role:'Cook', hp:120, speed:0.90, stamina:100, color:0x4d3a28, accent:0xff9f43, desc:'Feeds the squad. Frightens the horde.' },
  { id:'ivy', name:'Ivy Sutherland', role:'Botanist', hp:98, speed:1.00, stamina:110, color:0x2d4530, accent:0xa8d47b, desc:'Knows which desert plants still kill zombies.' },
  { id:'doc', name:'Doc Alvarez', role:'Surgeon', hp:100, speed:0.98, stamina:100, color:0x3a3a3a, accent:0xf5f5f5, desc:'Steady hands. Dark humor. No mercy.' },
  { id:'rhea', name:'Rhea Stone', role:'Brawler', hp:125, speed:0.95, stamina:110, color:0x4a2d2d, accent:0xff5252, desc:'Prefers fists. Uses a gun when insulted insultingly.' },
  { id:'cato', name:'Cato Lindqvist', role:'Driver', hp:102, speed:1.06, stamina:108, color:0x2b3a44, accent:0xffd166, desc:'Drove ambulances through the evacuation. Twice.' },
  { id:'mira', name:'Mira Holt', role:'Spotter', hp:90, speed:1.09, stamina:118, color:0x333d2b, accent:0xb8e356, desc:'Sees the wave three streets before it arrives.' },
  { id:'sarge', name:'Sarge Whitaker', role:'Veteran', hp:118, speed:0.93, stamina:102, color:0x2f3628, accent:0xd4c47b, desc:'Served 20 years. Nevada is year 21.' },
  { id:'nola', name:'Nola Finch', role:'Scavenger', hp:94, speed:1.05, stamina:112, color:0x453227, accent:0xf0a35e, desc:'Finds loot where others find only dust.' },
  { id:'ezekiel', name:'Ezekiel Vane', role:'Preacher', hp:108, speed:0.99, stamina:106, color:0x242424, accent:0xc9a227, desc:'Preaches to the dead. They listen better now.' },
  { id:'zero', name:'Zero', role:'Unknown', hp:100, speed:1.11, stamina:115, color:0x1c1c22, accent:0x8be9fd, desc:'No files. No past. Just results.' },
];

export const survivorById = (id) => SURVIVORS.find(s => s.id === id) || SURVIVORS[0];

// slot order is the 1-5 weapon keys. Slot 0 (pistol) is owned from the start.
export const WEAPONS = [
  { id:'pistol', name:'PT-9 Ranger Pistol', slot:0, price:0, damage:18, headMul:2.2, rpm:300, mag:12, reserveMax:120, reload:1.1, spread:0.012, auto:false, range:55, pellets:1, coinReward: 6, desc:'Reliable sidearm. Always owned.' },
  { id:'smg', name:'Scorpion SMG', slot:1, price:350, damage:11, headMul:2.0, rpm:750, mag:32, reserveMax:320, reload:1.5, spread:0.05, auto:true, range:48, pellets:1, coinReward: 8, desc:'Bullet hose for close rooms.' },
  { id:'shotgun', name:'Mossback 590 Shotgun', slot:2, price:750, damage:13, headMul:1.8, rpm:70, mag:6, reserveMax:60, reload:2.2, spread:0.07, auto:false, range:26, pellets:8, coinReward: 14, desc:'Eight pellets of door-removal.' },
  { id:'rifle', name:'Longshot DMR', slot:3, price:1400, damage:42, headMul:2.5, rpm:180, mag:16, reserveMax:160, reload:1.8, spread:0.008, auto:false, range:95, pellets:1, coinReward: 20, desc:'Precision instrument. Respects range.' },
  { id:'lmg', name:'Maelstrom LMG', slot:4, price:2400, damage:16, headMul:2.0, rpm:600, mag:80, reserveMax:400, reload:3.0, spread:0.045, auto:true, range:70, pellets:1, coinReward: 18, desc:'Sustained-fire argument ender.' },
];
export const weaponById = (id) => WEAPONS.find(w => w.id === id) || WEAPONS[0];

export const UPGRADES = [
  { id:'dmg', name:'Hollow-Point Rounds', desc:'+15% damage per level', max:5, baseCost:300, costMul:1.6, apply:(p)=>{ p.dmgMul = 1 + 0.15*p.upg.dmg; } },
  { id:'mag', name:'Extended Magazines', desc:'+20% magazine size per level', max:4, baseCost:250, costMul:1.6, apply:(p)=>{ p.magMul = 1 + 0.20*p.upg.mag; } },
  { id:'hp', name:'Combat Plating', desc:'+25 max health per level', max:5, baseCost:300, costMul:1.6, apply:(p)=>{ p.maxHp = p.baseHp + 25*p.upg.hp; } },
  { id:'speed', name:'Light Boots', desc:'+6% move speed per level', max:4, baseCost:220, costMul:1.6, apply:(p)=>{ p.speedMul = 1 + 0.06*p.upg.speed; } },
  { id:'regen', name:'Field Dressings', desc:'Slow health regeneration per level', max:4, baseCost:280, costMul:1.6, apply:(p)=>{ p.regen = 0.8*p.upg.regen; } },
  { id:'stamina', name:'Endurance Training', desc:'+25 stamina per level', max:4, baseCost:200, costMul:1.6, apply:(p)=>{ p.maxStam = p.baseStam + 25*p.upg.stamina; } },
];
export const upgradeById = (id) => UPGRADES.find(u => u.id === id);
export const upgradeCost = (u, level) => Math.round(u.baseCost * Math.pow(u.costMul, level));

export const ZOMBIE_TYPES = {
  walker:  { hp:45,  speed:1.7, damage:10, attackRange:1.7, attackCd:1.1, scale:1.0,  color:0x6b7a5e, coin:10, height:1.8 },
  runner:  { hp:38,  speed:4.6, damage:12, attackRange:1.7, attackCd:0.8, scale:0.95, color:0x7a6a4e, coin:15, height:1.75 },
  crawler: { hp:30,  speed:2.6, damage:8,  attackRange:1.6, attackCd:0.9, scale:0.7,  color:0x5e6b6b, coin:12, height:1.1 },
  tank:    { hp:320, speed:1.6, damage:26, attackRange:2.2, attackCd:1.6, scale:1.45, color:0x5a4a3a, coin:60, height:2.6 },
  mutant:  { hp:150, speed:3.2, damage:18, attackRange:2.0, attackCd:1.2, scale:1.2,  color:0x6e3d4d, coin:35, height:2.1 },
  toxic:   { hp:125, speed:2.4, damage:14, attackRange:1.8, attackCd:1.15, scale:1.08, color:0x78933d, coin:28, height:1.95 },
  police:  { hp:105, speed:2.0, damage:16, attackRange:1.8, attackCd:1.05, scale:1.05, color:0x273d55, coin:24, height:1.9 },
  soldier: { hp:190, speed:2.1, damage:20, attackRange:1.9, attackCd:1.2, scale:1.12, color:0x46503a, coin:42, height:2.0 },
  armored: { hp:280, speed:1.45, damage:24, attackRange:2.0, attackCd:1.4, scale:1.32, color:0x55585a, coin:55, height:2.25 },
  spitter: { hp:115, speed:2.0, damage:17, attackRange:2.0, attackCd:1.3, scale:1.0, color:0x597a48, coin:32, height:1.85 },
  explosive:{hp:100, speed:2.8, damage:22, attackRange:1.8, attackCd:1.0, scale:1.05, color:0x754333, coin:38, height:1.9 },
};

export const BOSSES = {
  10: { name:'THE WARDEN', hp:1800, speed:2.4, damage:32, scale:2.0, color:0x7a3b2e, coin:500, height:3.4 },
  20: { name:'MOTHER DESERT', hp:3400, speed:2.8, damage:40, scale:2.3, color:0x5e2d4d, coin:900, height:3.9 },
  30: { name:'THE LAST WARDEN', hp:6000, speed:3.1, damage:50, scale:2.6, color:0x3d2d5e, coin:2000, height:4.4 },
};

// Wave composition for waves 1..30. Boss waves add the boss on top.
export function waveComp(wave, playerCount = 1) {
  const w = Math.max(1, Math.min(30, wave|0));
  const mul = 1 + (playerCount - 1) * 0.55;
  const count = Math.round((5 + w * 1.7) * mul);
  const comp = { walker:0, runner:0, crawler:0, tank:0, mutant:0, toxic:0, police:0, soldier:0, armored:0, spitter:0, explosive:0 };
  for (let i = 0; i < count; i++) {
    const r = Math.random();
    if (w >= 22 && r < 0.035) comp.armored++;
    else if (w >= 18 && r < 0.075) comp.explosive++;
    else if (w >= 15 && r < 0.12) comp.tank++;
    else if (w >= 13 && r < 0.19) comp.soldier++;
    else if (w >= 11 && r < 0.26) comp.spitter++;
    else if (w >= 9 && r < 0.33) comp.toxic++;
    else if (w >= 8 && r < 0.40) comp.police++;
    else if (w >= 8 && r < 0.48) comp.mutant++;
    else if (w >= 5 && r < 0.68) comp.runner++;
    else if (w >= 3 && r < 0.78) comp.crawler++;
    else comp.walker++;
  }
  if (w === 1) { comp.walker = 6; comp.runner = 0; comp.crawler = 0; comp.mutant = 0; comp.tank = 0; }
  if (w === 2) { comp.walker = 8; comp.runner = 2; comp.crawler = 0; comp.mutant = 0; comp.tank = 0; }
  const hpMul = 1 + (w - 1) * 0.09 + (playerCount - 1) * 0.45;
  return { comp, total: Object.values(comp).reduce((a,b)=>a+b,0), hpMul, boss: BOSSES[w] || null };
}

// 15 loot locations: id, display name, world position (matches world.js placement).
export const LOOT_SPOTS = [
  { id:'loot-01', name:'Gas Station Pump', x:6,   z:-14, type:'ammo' },
  { id:'loot-02', name:'Diner Counter', x:-18, z:-22, type:'health' },
  { id:'loot-03', name:'Motel Door', x:24,  z:10,  type:'coins' },
  { id:'loot-04', name:'Bus Wreck', x:-8,  z:16,  type:'ammo' },
  { id:'loot-05', name:'Pharmacy Shelf', x:30,  z:-28, type:'health' },
  { id:'loot-06', name:'Truck Bed', x:-26, z:6,   type:'coins' },
  { id:'loot-07', name:'Arcade Cabinet', x:12,  z:26,  type:'stamina' },
  { id:'loot-08', name:'Sheriff Office', x:-30, z:-30, type:'ammo' },
  { id:'loot-09', name:'Parking Meter', x:16,  z:-4,  type:'coins' },
  { id:'loot-10', name:'Clinic Cabinet', x:-14, z:30,  type:'health' },
  { id:'loot-11', name:'Sport Shop Rack', x:34,  z:22,  type:'stamina' },
  { id:'loot-12', name:'Barrel Cache', x:-34, z:18,  type:'ammo' },
  { id:'loot-13', name:'Cash Register', x:4,   z:36,  type:'coins' },
  { id:'loot-14', name:'Water Tower Base', x:-38, z:-12, type:'stamina' },
  { id:'loot-15', name:'Rooftop Crate', x:28,  z:-38, type:'health' },
];
export const LOOT_RESPAWN_MS = 30000;
export const LOOT_REWARDS = {
  ammo:    { label:'Ammo Cache', detail:'+ reserve ammo for current weapon', amount: 48 },
  health:  { label:'Med Kit', detail:'+40 health', amount: 40 },
  coins:   { label:'Coin Stash', detail:'+120 coins', amount: 120 },
  stamina: { label:'Energy Drink', detail:'+ stamina boost', amount: 40 },
};

export const SETTINGS_DEFAULTS = {
  masterVolume: 0.8, sfxVolume: 0.9, musicVolume: 0.35, muted: false,
  sensitivity: 1.0, invertY: false,
  quality: 'high', // low | medium | high
  fogDensity: 0.016, cameraShake: 1.0, fov: 75,
  showDamageNumbers: true,
};

export const freshProfile = (survivorId) => {
  const s = survivorById(survivorId);
  return {
    survivorId: s.id, coins: 0, kills: 0, wave: 1,
    weapons: ['pistol'], current: 'pistol',
    ammo: { pistol: { mag: 12, reserve: 96 } },
    upg: { dmg:0, mag:0, hp:0, speed:0, regen:0, stamina:0 },
    baseHp: s.hp, maxHp: s.hp, hp: s.hp,
    baseStam: s.stamina, maxStam: s.stamina, stamina: s.stamina,
    speedMul: 1, dmgMul: 1, magMul: 1, regen: 0, downed: false, dead: false,
  };
};

export function recomputeDerived(p) {
  p.dmgMul = 1 + 0.15 * (p.upg.dmg||0);
  p.magMul = 1 + 0.20 * (p.upg.mag||0);
  const s = survivorById(p.survivorId);
  p.maxHp = s.hp + 25 * (p.upg.hp||0);
  p.maxStam = s.stamina + 25 * (p.upg.stamina||0);
  p.speedMul = 1 + 0.06 * (p.upg.speed||0);
  p.regen = 0.8 * (p.upg.regen||0);
  if (p.hp > p.maxHp) p.hp = p.maxHp;
  if (p.stamina > p.maxStam) p.stamina = p.maxStam;
  return p;
}

export function magSize(p, weapon) {
  return Math.round(weapon.mag * (p.magMul || 1));
}
