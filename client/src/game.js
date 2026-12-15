// Core game engine: renderer, FPS controller, zombies, waves, combat,
// coins/shop/loot economy (solo authoritative locally; multiplayer defers
// purchases/loot to the server), HUD updates.
import * as THREE from 'three';
import {
  SURVIVORS, survivorById, WEAPONS, weaponById, ZOMBIE_TYPES, BOSSES,
  waveComp, LOOT_SPOTS, LOOT_REWARDS, LOOT_RESPAWN_MS,
  freshProfile, recomputeDerived, magSize, UPGRADES, upgradeById, upgradeCost,
} from './data.js';
import { buildWorld, collide, setLootMarkerState, animateLootMarkers, spawnPoints, updateWorldLighting } from './world.js';
import {
  makeSurvivorMesh, makeZombieMesh, makeGunMesh, animateRig,
  triggerAttack, triggerHurt, setZombiePose, makeNameSprite,
} from './models.js';
import { audio } from './audio.js';

const EYE = 1.66;
const GRAV = 22;

export class GameEngine {
  constructor(opts) {
    this.wrap = opts.wrap;
    this.onHUD = opts.onHUD || (() => {});
    this.onMessage = opts.onMessage || (() => {});
    this.onEnd = opts.onEnd || (() => {});
    this.onLootPrompt = opts.onLootPrompt || (() => {});
    this.net = opts.net || null;          // NetClient or null (solo)
    this.isMulti = !!opts.isMulti;
    this.isHost = !!opts.isHost; // only the party host is allowed to author zombie attacks
    this.settings = opts.settings || {};
    this.renderer = null; this.scene = null; this.camera = null;
    this.world = null;
    this.keys = {};
    this.pointerLocked = false;
    this.running = false;
    this.paused = false;
    this.clock = new THREE.Clock();
    this.yaw = 0; this.pitch = 0;
    this.cameraMode = 'first';
    this.dayCycleSeconds = 180; // complete daylight-to-night cycle
    this.velY = 0; this.onGround = true;
    this.player = null;          // profile
    this.playerMesh = null;      // third-person visible only to others; local uses view gun
    this.viewGun = null;
    this.zombies = new Map();    // id -> entity
    this.remotes = new Map();    // net id -> {profile-ish, rig, name}
    this.lootState = new Map();  // id -> {available, respawnAt}
    this.wave = 1; this.waveState = 'idle'; // idle|active|intermission|done
    this.toSpawn = []; this.spawnTimer = 0;
    this.boss = null;
    this.stats = { kills: 0, shots: 0, hits: 0, coinsEarned: 0 };
    this.lastShot = 0; this.reloading = 0;
    this.recoil = 0; this.shake = 0;
    this.mouseDown = false;
    this.touchMove = { x: 0, y: 0 }; this.touchLook = { dx: 0, dy: 0 };
    this.touchFire = false; this.touchSprint = false;
    this.networkTick = 0;
    this._zid = 0;
    this.onPauseRequest = opts.onPauseRequest || (() => {});
    this.lootPromptId = null;
    this.hurtFlashT = 0;
    this.reviveHold = null;
    this.reviveProgress = 0;
    this._bindInput();
  }

  // ---------------- init ----------------
  async init(onProgress) {
    const step = async (pct, msg) => { onProgress?.(pct, msg); await new Promise(r => setTimeout(r, 0)); };
    await step(8, 'Checking WebGL…');
    const test = document.createElement('canvas');
    if (!test.getContext('webgl2') && !test.getContext('webgl')) {
      throw new Error('WebGL is not available in this browser. Try a recent Chrome/Edge/Firefox with hardware acceleration enabled.');
    }
    await step(22, 'Creating renderer…');
    this.renderer = new THREE.WebGLRenderer({ antialias: this.settings.quality !== 'low', powerPreference: 'high-performance' });
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = this.settings.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.wrap.appendChild(this.renderer.domElement);

    await step(45, 'Building Nevada City…');
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(this.settings.fov || 75, innerWidth / innerHeight, 0.08, 420);
    this.camera.position.set(0, EYE, 8);
    this.world = buildWorld(this.scene, this.settings.quality || 'high');

    await step(68, 'Arming survivors…');
    // local view gun
    this.viewGun = new THREE.Group();
    this.camera.add(this.viewGun);
    // First-person headlamp; teammate headlamps are attached to their character rigs.
    this._headLamp = new THREE.PointLight(0xffedc2, 1.25, 14, 1.7);
    this._headLamp.position.set(0, 0.02, 0.05);
    this.camera.add(this._headLamp);
    this.scene.add(this.camera);
    this._rebuildViewGun('pistol');

    await step(84, 'Wiring controls…');
    for (const s of LOOT_SPOTS) this.lootState.set(s.id, { available: true, respawnAt: 0 });
    addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(innerWidth, innerHeight);
    });

    await step(96, 'Ready.');
    this._loopBound = this._loop.bind(this);
  }

  _rebuildViewGun(weaponId) {
    while (this.viewGun.children.length) {
      const c = this.viewGun.children.pop();
      this.viewGun.remove(c);
    }
    const gun = makeGunMesh(weaponId);
    gun.position.set(0.24, -0.22, -0.48);
    gun.rotation.y = Math.PI; // gun geometry points +Z; camera looks -Z
    // makeGunMesh barrels extend +Z from body; rotate so it points away from camera
    gun.rotation.set(0, Math.PI, 0);
    this.viewGun.add(gun);
    this._viewGunMesh = gun;
  }

  // ---------------- run control ----------------
  startRun({ survivorId, nick, spawn = null, startAt = null }) {
    this.stopRun(true);
    this.player = freshProfile(survivorId);
    this.playerNick = nick;
    this.keys = {}; this.mouseDown = false; this.touchFire = false;
    this.sharedStartAt = Number.isFinite(startAt) ? startAt : null;
    this.stats = { kills: 0, shots: 0, hits: 0, coinsEarned: 0 };
    this.wave = 1;
    this._clearZombies();
    this._clearRemotes();
    // survivor mesh (visible in reflections/shadow; hidden from own camera by near clip + offset)
    if (this.playerMesh) { this.scene.remove(this.playerMesh.group); }
    this.playerMesh = makeSurvivorMesh(survivorById(survivorId), 'pistol');
    this.playerMesh.group.visible = false; // first person: own body hidden
    this.scene.add(this.playerMesh.group);
    const s = survivorById(survivorId);
    this.player.baseHp = s.hp; this.player.maxHp = s.hp; this.player.hp = s.hp;
    // Spawn on the clear central avenue; the old z=10 spawn faced a parked truck collider.
    const spawnX = Number.isFinite(spawn?.x) ? spawn.x : 0;
    const spawnZ = Number.isFinite(spawn?.z) ? spawn.z : 0;
    this.playerPosition.set(spawnX, EYE, spawnZ);
    this.camera.position.copy(this.playerPosition);
    this.player.x = spawnX; this.player.y = 0; this.player.z = spawnZ;
    this.yaw = Number.isFinite(spawn?.yaw) ? spawn.yaw : 0; this.pitch = 0; this.velY = 0;
    this.running = true; this.paused = false;
    this.clock.start();
    this._startWave(1);
    this._emitHUD();
    if (!this._loopStarted) { this._loopStarted = true; requestAnimationFrame(this._loopBound); }
    audio.ensure(); audio.startMusic();
  }

  stopRun(silent = false) {
    this.running = false;
    this._clearZombies();
    if (this.playerMesh) { this.scene.remove(this.playerMesh.group); this.playerMesh = null; }
    this.boss = null;
    this.waveState = 'idle';
    if (!silent) audio.stopMusic();
  }

  setPaused(p) {
    this.paused = p;
    if (p) { document.exitPointerLock?.(); this.clock.getDelta(); }
  }

  // ---------------- waves / zombies ----------------
  _zidNext() { return 'z' + (++this._zid) + '-' + Math.random().toString(36).slice(2, 7); }

  _startWave(w) {
    this.wave = w; this.waveState = 'active';
    const players = 1 + this.remotes.size;
    const { comp, total, hpMul, boss } = waveComp(w, players);
    this.toSpawn = [];
    const queue = [];
    for (const [type, n] of Object.entries(comp)) for (let i = 0; i < n; i++) queue.push(type);
    // shuffle
    for (let i = queue.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [queue[i], queue[j]] = [queue[j], queue[i]]; }
    this.toSpawn = queue;
    this.spawnTimer = 0.5;
    this.waveTotal = total + (boss ? 1 : 0);
    this.waveHpMul = hpMul;
    if (boss) {
      this.pendingBoss = boss;
      this.onMessage('boss', boss.name + ' approaches…');
      audio.bossRoar();
    } else this.pendingBoss = null;
    this.onMessage('announce', w === 30 ? 'FINAL WAVE' : 'WAVE ' + w);
    audio.waveHorn();
    this._emitHUD();
  }

  _spawnZombie(type, atPos) {
    const bossDef = type === 'boss' ? this.pendingBoss : null;
    const def = bossDef || ZOMBIE_TYPES[type];
    if (!def) return null;
    const id = this._zidNext();
    const pts = spawnPoints(10);
    const base = atPos || pts[(Math.random() * pts.length) | 0];
    const pos = base.clone();
    pos.x += (Math.random() - 0.5) * 5; pos.z += (Math.random() - 0.5) * 5;
    collide(pos, 0.6);
    const rig = makeZombieMesh({ ...def, id: type });
    setZombiePose(rig);
    rig.group.position.copy(pos);
    this.scene.add(rig.group);
    const hp = Math.round((bossDef ? def.hp : def.hp) * (bossDef ? 1 : (this.waveHpMul || 1)));
    const ent = {
      id, type: bossDef ? 'boss' : type, def, rig, hp, maxHp: hp,
      pos, speed: def.speed * (0.9 + Math.random() * 0.2),
      attackCd: 0, dead: false, deathT: 0, hitFlash: 0,
      targetX: null, targetZ: null, strafeSeed: Math.random() * 10,
    };
    rig.group.userData.zombieId = id;
    rig.group.traverse(o => { o.userData.zombieId = id; });
    this.zombies.set(id, ent);
    if (bossDef) {
      this.boss = ent;
      this.onMessage('bossActive', bossDef);
    }
    if (this.isMulti && this.net) {
      // host shares spawns; joining clients also create locally from server events
      this.net.emit('zombieSpawned', { id, type: ent.type, x: pos.x, z: pos.z, hp, bossName: bossDef?.name || null });
    }
    return ent;
  }

  // Remote-created zombie (from server event) — no double coin logic here.
  remoteSpawnZombie(p) {
    if (this.zombies.has(p.id)) return;
    const def = p.type === 'boss' ? (BOSSES[this.wave] || ZOMBIE_TYPES.tank) : ZOMBIE_TYPES[p.type];
    if (!def) return;
    const rig = makeZombieMesh({ ...def, id: p.type, scale: def.scale });
    setZombiePose(rig);
    const pos = new THREE.Vector3(p.x || 0, 0, p.z || 0);
    rig.group.position.copy(pos);
    this.scene.add(rig.group);
    this.zombies.set(p.id, {
      id: p.id, type: p.type, def, rig, hp: p.hp || def.hp, maxHp: p.hp || def.hp,
      pos, speed: def.speed, attackCd: 0, dead: false, deathT: 0, hitFlash: 0, remote: true,
    });
    rig.group.traverse(o => { o.userData.zombieId = p.id; });
  }

  hurtZombie(id, damage, headshot = false, weaponId = 'pistol', byRemote = false) {
    const z = this.zombies.get(id);
    if (!z || z.dead) return false;
    const w = weaponById(weaponId);
    let dmg = damage;
    if (!byRemote && this.player && !this.isMulti) dmg = damage; // damage already includes multipliers from caller
    z.hp -= dmg;
    triggerHurt(z.rig);
    z.hitFlash = 0.12;
    if (this.isMulti && this.net && !byRemote) {
      this.net.emit('zombieHit', { zombieId: id, damage: dmg, headshot, weaponId });
    }
    if (z.hp <= 0) { this._killZombie(z, weaponId); return true; }
    if (!byRemote) audio.zombieHit();
    return false;
  }

  _killZombie(z, weaponId) {
    if (z.dead) return;
    z.dead = true; z.deathT = 0;
    audio.zombieDie();
    const coin = z.def.coin || 10;
    if (!this.isMulti) {
      this.player.coins += coin;
      this.stats.kills++; this.stats.coinsEarned += coin;
      audio.coin();
    }
    if (this.isMulti && this.net) this.net.emit('zombieDied', { zombieId: z.id, weaponId, coin });
    if (z.type === 'boss') {
      this.onMessage('bossDown', z.def.name);
      this.boss = null;
    }
    this._emitHUD();
    this._checkWaveEnd();
  }

  _checkWaveEnd() {
    if (this.waveState !== 'active') return;
    const alive = [...this.zombies.values()].some(z => !z.dead);
    if (this.toSpawn.length === 0 && !this.pendingBoss && !alive) {
      this.waveState = 'intermission';
      setTimeout(() => {
        if (!this.running) return;
        if (this.wave >= 30) {
          this.waveState = 'done';
          audio.victory();
          this.onEnd(true, this._endStats());
        } else {
          this._startWave(this.wave + 1);
        }
      }, 3500);
      this.onMessage('announce', 'WAVE CLEARED');
    }
  }

  _endStats() {
    return {
      ...this.stats, wave: this.wave, coins: this.player?.coins || 0,
      accuracy: this.stats.shots ? Math.round(this.stats.hits / this.stats.shots * 100) : 0,
    };
  }

  _clearZombies() {
    for (const z of this.zombies.values()) this.scene?.remove(z.rig.group);
    this.zombies.clear();
    this.toSpawn = []; this.pendingBoss = null; this.boss = null;
  }

  // ---------------- input ----------------
  _bindInput() {
    addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable)) return;
      this.keys[e.code] = true;
      if (!this.running || this.paused) return;
      if (e.code === 'KeyR') this.startReload();
      if (e.code === 'KeyV' && !e.repeat) this.toggleCameraMode();
      if (e.code === 'KeyM' && !e.repeat) document.getElementById('map-overlay')?.classList.toggle('hidden');
      if (e.code.startsWith('Digit')) {
        const n = +e.code.slice(5) - 1;
        const w = WEAPONS[n];
        if (w) this.equipWeapon(w.id);
      }
      if (e.code === 'KeyE') this.tryLoot();
      if (e.code === 'KeyN' && this.isMulti && !e.repeat) this._beginReviveHold();
      if (e.code === 'Space') { e.preventDefault(); this.jump(); }
    });
    addEventListener('keyup', (e) => { this.keys[e.code] = false; if (e.code === 'KeyN') this._cancelReviveHold(); });
    addEventListener('blur', () => { this.keys = {}; this.mouseDown = false; this._cancelReviveHold(); });

    document.addEventListener('pointerlockchange', () => {
      this.pointerLocked = document.pointerLockElement === this.renderer?.domElement;
      if (!this.pointerLocked) this.mouseDown = false;
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.pointerLocked || !this.running || this.paused) return;
      const sens = 0.0021 * (this.settings.sensitivity || 1);
      this.yaw -= e.movementX * sens;
      this.pitch -= e.movementY * sens * (this.settings.invertY ? -1 : 1);
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.45, 1.45);
    });
    document.addEventListener('mousedown', (e) => {
      if (e.button === 0 && this.running && !this.paused) {
        if (!this.pointerLocked && !this._touchMode) { this.lockPointer(); return; }
        this.mouseDown = true;
      }
    });
    document.addEventListener('mouseup', (e) => { if (e.button === 0) this.mouseDown = false; });
    document.addEventListener('contextmenu', (e) => { if (this.running) e.preventDefault(); });
  }

  lockPointer() {
    try { this.renderer?.domElement?.requestPointerLock(); } catch {}
  }

  jump() {
    if (!this.running || this.paused || !this.onGround || this.player?.downed) return;
    this.velY = 7.4; this.onGround = false;
    audio.jump();
  }

  // ---------------- weapons / combat ----------------
  currentWeaponDef() { return weaponById(this.player.current); }
  ammoOf(weaponId) {
    if (!this.player.ammo[weaponId]) this.player.ammo[weaponId] = { mag: magSize(this.player, weaponById(weaponId)), reserve: weaponById(weaponId).reserveMax };
    return this.player.ammo[weaponId];
  }

  equipWeapon(weaponId) {
    if (!this.player || !this.player.weapons.includes(weaponId)) return;
    if (this.player.current === weaponId) return;
    this.player.current = weaponId;
    this.reloading = 0;
    this._rebuildViewGun(weaponId);
    if (this.playerMesh) {
      // swap gun on remote-visible mesh
      const old = this.playerMesh.gun;
      if (old) this.playerMesh.elR.remove(old);
      const gun = makeGunMesh(weaponId);
      gun.position.set(0, -0.30, 0.06); gun.rotation.x = Math.PI / 2 - 0.15;
      this.playerMesh.elR.add(gun); this.playerMesh.gun = gun;
    }
    audio.uiClick();
    this._emitHUD();
  }

  startReload() {
    if (!this.player || this.player.downed || this.reloading > 0) return;
    const w = this.currentWeaponDef();
    const slot = this.ammoOf(w.id);
    const cap = magSize(this.player, w);
    if (slot.mag >= cap || slot.reserve <= 0) return;
    this.reloading = w.reload;
    audio.reload();
    this._emitHUD();
  }

  _finishReload() {
    const w = this.currentWeaponDef();
    const slot = this.ammoOf(w.id);
    const cap = magSize(this.player, w);
    const need = cap - slot.mag;
    const take = Math.min(need, slot.reserve);
    slot.mag += take; slot.reserve -= take;
    this.reloading = 0;
    this._emitHUD();
  }

  tryFire(now) {
    if (!this.player || this.player.downed || this.player.dead) return;
    const w = this.currentWeaponDef();
    const interval = 60 / w.rpm;
    if (now - this.lastShot < interval) return;
    if (this.reloading > 0) return;
    const slot = this.ammoOf(w.id);
    if (slot.mag <= 0) { audio.dryFire(); this.lastShot = now; this.startReload(); return; }
    this.lastShot = now;
    slot.mag--;
    this.stats.shots++;
    audio.shoot(w.id);
    this.recoil = Math.min(0.09, this.recoil + (w.id === 'shotgun' ? 0.05 : 0.018));
    this.shake += w.id === 'shotgun' ? 0.10 : 0.03;

    const dir = new THREE.Vector3();
    this.camera.getWorldDirection(dir);
    const origin = this.camera.position.clone();

    for (let p = 0; p < w.pellets; p++) {
      const d = dir.clone();
      d.x += (Math.random() - 0.5) * 2 * w.spread;
      d.y += (Math.random() - 0.5) * 2 * w.spread;
      d.z += (Math.random() - 0.5) * 2 * w.spread;
      d.normalize();
      this._raycastShot(origin, d, w);
    }

    if (this.isMulti && this.net) {
      this.net.emit('playerShoot', {
        weaponId: w.id,
        origin: { x: origin.x, y: origin.y, z: origin.z },
        dir: { x: dir.x, y: dir.y, z: dir.z },
      });
    }
    if (slot.mag === 0) this.startReload();
    this._emitHUD();
  }

  _raycastShot(origin, dir, weapon) {
    const ray = new THREE.Raycaster(origin, dir, 0.1, weapon.range);
    // zombie hitboxes: use invisible cylinders? simpler: test rig groups as meshes list.
    const meshes = [];
    for (const z of this.zombies.values()) {
      if (z.dead) continue;
      // cheap sphere test first for speed
      z.rig.group.traverse(o => { if (o.isMesh) meshes.push(o); });
    }
    const hits = meshes.length ? ray.intersectObjects(meshes, false) : [];
    // ground/wall max distance cap by weapon range already; apply damage to first zombie hit
    let best = null;
    for (const h of hits) {
      let obj = h.object;
      let zid = obj.userData.zombieId;
      if (!zid) { let n = obj; while (n) { if (n.userData.zombieId) { zid = n.userData.zombieId; break; } n = n.parent; } }
      if (zid && this.zombies.has(zid)) { best = { zid, point: h.point, dist: h.distance }; break; }
    }
    if (!best) return;
    const z = this.zombies.get(best.zid);
    // distance falloff for shotgun
    let fall = 1;
    if (weapon.id === 'shotgun') fall = THREE.MathUtils.clamp(1.15 - best.dist / weapon.range, 0.35, 1);
    const headshot = best.point.y > (z.pos.y + z.def.height * 0.82);
    const dmg = Math.round(weapon.damage * (headshot ? weapon.headMul : 1) * (this.player.dmgMul || 1) * fall);
    this.stats.hits++;
    this.onHUD({ hitmarker: headshot ? 'headshot' : 'hit' });
    const killed = this.hurtZombie(z.id, dmg, headshot, weapon.id);
    if (killed && this.isMulti) { /* server awards coins via zombieDied broadcast */ }
    this._spawnHitSpark(best.point, headshot);
  }

  _spawnHitSpark(point, headshot) {
    const geo = new THREE.SphereGeometry(headshot ? 0.09 : 0.06, 6, 6);
    const m = new THREE.MeshBasicMaterial({ color: headshot ? 0xffdd44 : 0xff8844, transparent: true });
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.copy(point);
    this.scene.add(mesh);
    this._sparks = this._sparks || [];
    this._sparks.push({ mesh, t: 0 });
  }

  // ---------------- loot / shop ----------------
  nearestLoot(maxDist = 3.2) {
    if (!this.player || !this.camera) return null;
    const p = this.playerPosition || this.camera.position;
    let best = null, bestD = maxDist;
    for (const spot of LOOT_SPOTS) {
      const st = this.lootState.get(spot.id);
      if (!st?.available) continue;
      const d = Math.hypot(p.x - spot.x, p.z - spot.z);
      if (d < bestD) { bestD = d; best = spot; }
    }
    return best;
  }

  tryLoot() {
    const spot = this.lootPromptId ? LOOT_SPOTS.find(s => s.id === this.lootPromptId) : this.nearestLoot();
    if (!spot) return;
    if (this.isMulti && this.net) {
      this.net.emit('loot', { lootId: spot.id });
      return;
    }
    this.applyLootLocal(spot.id);
  }

  applyLootLocal(lootId) {
    const spot = LOOT_SPOTS.find(s => s.id === lootId);
    const st = this.lootState.get(lootId);
    if (!spot || !st || !st.available || !this.player) return false;
    st.available = false; st.respawnAt = performance.now() + LOOT_RESPAWN_MS;
    setLootMarkerState(this.world.lootMarkers, lootId, false);
    const rw = LOOT_REWARDS[spot.type];
    if (spot.type === 'health') this.player.hp = Math.min(this.player.maxHp, this.player.hp + rw.amount);
    else if (spot.type === 'coins') { this.player.coins += rw.amount; this.stats.coinsEarned += rw.amount; }
    else if (spot.type === 'stamina') this.player.stamina = Math.min(this.player.maxStam, this.player.stamina + rw.amount);
    else if (spot.type === 'ammo') {
      const w = this.currentWeaponDef();
      const slot = this.ammoOf(w.id);
      slot.reserve = Math.min(w.reserveMax * 2, slot.reserve + rw.amount);
    }
    audio.loot();
    if (spot.type === 'coins') audio.coin();
    this.onMessage('toast', rw.label + ': ' + rw.detail);
    this._emitHUD();
    return true;
  }

  // Returns {ok, error} — solo applies immediately; multi asks server.
  buyWeapon(weaponId) {
    const w = weaponById(weaponId);
    if (!w) return { ok: false, error: 'Unknown weapon.' };
    if (this.player.weapons.includes(weaponId)) { this.equipWeapon(weaponId); return { ok: true, equipped: true }; }
    if (this.isMulti && this.net) { this.net.emit('buyWeapon', { weaponId }); return { ok: true, pending: true }; }
    if (this.player.coins < w.price) { audio.error(); return { ok: false, error: `Not enough coins — need ${w.price}, have ${this.player.coins}.` }; }
    this.player.coins -= w.price;
    this.player.weapons.push(weaponId);
    const cap = magSize(this.player, w);
    this.player.ammo[weaponId] = { mag: cap, reserve: Math.floor(w.reserveMax / 2) };
    this.equipWeapon(weaponId);
    audio.buy();
    this._emitHUD();
    return { ok: true };
  }

  buyUpgrade(upgradeId) {
    const u = upgradeById(upgradeId);
    if (!u) return { ok: false, error: 'Unknown upgrade.' };
    const lvl = this.player.upg[upgradeId] || 0;
    if (lvl >= u.max) return { ok: false, error: 'Already at maximum level.' };
    const cost = upgradeCost(u, lvl);
    if (this.isMulti && this.net) { this.net.emit('buyUpgrade', { upgradeId }); return { ok: true, pending: true }; }
    if (this.player.coins < cost) { audio.error(); return { ok: false, error: `Not enough coins — need ${cost}, have ${this.player.coins}.` }; }
    this.player.coins -= cost;
    this.player.upg[upgradeId] = lvl + 1;
    recomputeDerived(this.player);
    // keep current mags consistent with new cap (only increase headroom, no free refill beyond cap)
    audio.buy();
    this._emitHUD();
    return { ok: true };
  }

  // Server-authoritative results (multiplayer)
  applyServerProfile(p) {
    if (!this.player) return;
    // p contains coins/weapons/ammo/upg/hp etc. Merge carefully.
    Object.assign(this.player, p);
    recomputeDerived(this.player);
    if (p.current) this._rebuildViewGun(p.current);
    this._emitHUD();
  }

  damagePlayer(amount, fromPos) {
    if (!this.player || this.player.downed || this.player.dead || !this.running) return;
    if (this.isMulti) return; // server owns player HP in multiplayer
    this.player.hp -= amount;
    this.hurtFlashT = 0.35;
    audio.playerHurt();
    this.shake += 0.12;
    if (this.player.hp <= 0) {
      this.player.hp = 0;
      if (this.isMulti) { /* handled by server downed state */ }
      else {
        this.player.downed = true;
        this.onHUD({ downed: true });
        this.onEnd(false, this._endStats());
        audio.defeat();
        this.running = false;
        document.exitPointerLock?.();
      }
    }
    this._emitHUD();
  }

  _isLookingAtRemote(remote, minDot = 0.82) {
    if (!remote || !this.camera) return false;
    const look = new THREE.Vector3();
    this.camera.getWorldDirection(look);
    const target = new THREE.Vector3(remote.rig.group.position.x, 1.15, remote.rig.group.position.z)
      .sub(this.playerPosition || this.camera.position).normalize();
    return look.dot(target) >= minDot;
  }

  _nearestDownedTeammate(maxDist = 4) {
    if (!this.camera) return null;
    let best = null, bestD = maxDist;
    for (const [id, r] of this.remotes) {
      if (!r.downed || !this._isLookingAtRemote(r)) continue;
      const d = Math.hypot((this.playerPosition || this.camera.position).x - r.rig.group.position.x, (this.playerPosition || this.camera.position).z - r.rig.group.position.z);
      if (d <= bestD) { bestD = d; best = { id, distance: d }; }
    }
    return best;
  }

  _beginReviveHold() {
    if (!this.isMulti || !this.net || this.player?.downed || this.reviveHold) return;
    const target = this._nearestDownedTeammate(4);
    if (!target) return;
    this.reviveHold = { targetId: target.id, elapsed: 0, sent: false };
    this.net.emit('reviveStart', { targetId: target.id });
    this.onMessage('toast', 'Hold N for 5 seconds to revive your teammate.');
  }

  _cancelReviveHold() {
    if (this.reviveHold && this.net) this.net.emit('reviveCancel', { targetId: this.reviveHold.targetId });
    this.reviveHold = null;
    this.reviveProgress = 0;
  }

  _updateReviveHold(dt) {
    const h = this.reviveHold;
    if (!h || h.sent) return;
    const r = this.remotes.get(h.targetId);
    if (!r || !r.downed) { this._cancelReviveHold(); return; }
    const d = Math.hypot((this.playerPosition || this.camera.position).x - r.rig.group.position.x, (this.playerPosition || this.camera.position).z - r.rig.group.position.z);
    if (d > 4.25 || !this.keys.KeyN || !this._isLookingAtRemote(r)) { this._cancelReviveHold(); return; }
    h.elapsed += dt;
    if (h.elapsed >= 5) {
      h.sent = true;
      this.net.emit('revive', { targetId: h.targetId });
      this.reviveHold = null;
      this.onMessage('toast', 'Revive request sent.');
    }
  }

  healPlayer(amount) {
    if (!this.player) return;
    this.player.hp = Math.min(this.player.maxHp, this.player.hp + amount);
    this._emitHUD();
  }

  reviveLocal() {
    if (!this.player) return;
    this.player.downed = false; this.player.dead = false;
    this.player.hp = Math.max(30, Math.round(this.player.maxHp * 0.4));
    this.onHUD({ downed: false });
    this._emitHUD();
  }

  // ---------------- remotes ----------------
  _setRemoteWeapon(remote, weaponId) {
    if (!remote || !weaponId || remote.weaponId === weaponId) return;
    if (remote.rig.gun) remote.rig.elR.remove(remote.rig.gun);
    const gun = makeGunMesh(weaponId);
    gun.position.set(0, -0.30, 0.06);
    gun.rotation.x = Math.PI / 2 - 0.15;
    remote.rig.elR.add(gun);
    remote.rig.gun = gun;
    remote.weaponId = weaponId;
  }

  upsertRemote(id, data) {
    let r = this.remotes.get(id);
    const surv = survivorById(data.survivorId || 'ghost');
    if (!r) {
      const rig = makeSurvivorMesh(surv, data.currentWeapon || 'pistol');
      const sprite = makeNameSprite(data.nick || 'Survivor');
      rig.group.add(sprite);
      this.scene.add(rig.group);
      r = { rig, sprite, nick: data.nick || 'Survivor', survivorId: surv.id, target: new THREE.Vector3(), yaw: 0, moving: false, sprinting: false, weaponId: data.currentWeapon || data.profile?.current || 'pistol', shooting: false, shotT: 0, downed: !!data.downed };
      this._setRemoteWeapon(r, data.currentWeapon || data.profile?.current || 'pistol');
      this.remotes.set(id, r);
    }
    if (data.x !== undefined) r.target.set(data.x, data.y || 0, data.z);
    if (data.yaw !== undefined) r.yaw = data.yaw;
    if (data.moving !== undefined) r.moving = data.moving;
    if (data.sprinting !== undefined) r.sprinting = data.sprinting;
    if (data.downed !== undefined) r.downed = !!data.downed;
    this._setRemoteWeapon(r, data.currentWeapon || data.profile?.current);
    if (data.nick && data.nick !== r.nick) { r.nick = data.nick; }
    r.rig.group.visible = true;
  }

  removeRemote(id) {
    const r = this.remotes.get(id);
    if (r) { this.scene.remove(r.rig.group); this.remotes.delete(id); }
  }

  _clearRemotes() {
    for (const r of this.remotes.values()) this.scene.remove(r.rig.group);
    this.remotes.clear();
  }

  // ---------------- main loop ----------------
  _loop() {
    requestAnimationFrame(this._loopBound);
    if (!this.renderer || !this.scene) return;
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;

    if (this.running && !this.paused) {
      this._updatePlayer(dt);
      this._updateWaves(dt);
      this._updateZombies(dt);
      this._updateRemotes(dt);
      this._updateReviveHold(dt);
      this._updateLoot(dt);
    }
    // always animate ambience a little (menu backdrop uses same scene)
    animateLootMarkers(this.world.lootMarkers, t);
    updateWorldLighting(this.world, this.sharedStartAt ? Math.max(0,(Date.now()-this.sharedStartAt)/1000) : t, this.dayCycleSeconds);
    this._drawMinimap();
    this._updateSparks(dt);

    // muzzle flash light decay
    if (this._muzzleT > 0) { this._muzzleT -= dt; if (this._muzzleT <= 0 && this._muzzleLight) this._muzzleLight.intensity = 0; }

    this.renderer.render(this.scene, this.camera);
  }

  _updatePlayer(dt) {
    const p = this.player;
    if (!p) return;
    const now = performance.now() / 1000;

    // look
    if (this.touchLook.dx || this.touchLook.dy) {
      const sens = 0.0032 * (this.settings.sensitivity || 1);
      this.yaw -= this.touchLook.dx * sens;
      this.pitch -= this.touchLook.dy * sens * (this.settings.invertY ? -1 : 1);
      this.pitch = THREE.MathUtils.clamp(this.pitch, -1.45, 1.45);
      this.touchLook.dx = 0; this.touchLook.dy = 0;
    }

    // move input
    const sprintKey = this.keys['ShiftLeft'] || this.keys['ShiftRight'] || this.touchSprint;
    const wantSprint = sprintKey && p.stamina > 1;
    let mx = 0, mz = 0;
    if (this.keys['KeyW']) mz -= 1;
    if (this.keys['KeyS']) mz += 1;
    if (this.keys['KeyA']) mx -= 1;
    if (this.keys['KeyD']) mx += 1;
    if (this.touchMove.x || this.touchMove.y) { mx += this.touchMove.x; mz += this.touchMove.y; }
    const len = Math.hypot(mx, mz);
    const moving = len > 0.05;
    if (moving) { mx /= (len || 1); mz /= (len || 1); }

    const surv = survivorById(p.survivorId);
    let speed = 5.2 * surv.speed * (p.speedMul || 1);
    if (wantSprint && moving) {
      speed *= 1.45;
      p.stamina = Math.max(0, p.stamina - dt * 16);
    } else {
      p.stamina = Math.min(p.maxStam, p.stamina + dt * 9);
    }

    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    // forward (-Z local) rotated by yaw
    const wx = (-mz * cos + mx * sin) * speed; // careful below: use direct basis
    // Recompute with explicit forward/right vectors:
    const fwd = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const move = new THREE.Vector3()
      .addScaledVector(fwd, -mz)
      .addScaledVector(right, mx);
    if (move.lengthSq() > 0) move.normalize().multiplyScalar(speed * (moving ? Math.min(1, len) : 0));

    if (!p.downed && !p.dead && moving) {
      // Resolve each axis separately. The old combined collision resolution
      // could pin the player against a nearby vehicle/building while moving
      // diagonally, making the survivor appear frozen at game start.
      const nextX = this.playerPosition.clone();
      nextX.x += move.x * dt;
      collide(nextX, 0.45);
      this.playerPosition.x = nextX.x;

      const nextZ = this.playerPosition.clone();
      nextZ.z += move.z * dt;
      collide(nextZ, 0.45);
      this.playerPosition.z = nextZ.z;
    } else {
      collide(this.playerPosition, 0.45);
    }

    // vertical
    if (!this.onGround) {
      this.velY -= GRAV * dt;
      this.playerPosition.y += this.velY * dt;
      if (this.playerPosition.y <= EYE) {
        this.playerPosition.y = EYE; this.velY = 0; this.onGround = true;
      }
    } else {
      this.playerPosition.y = EYE + (moving ? Math.abs(Math.sin(performance.now() * 0.012)) * 0.035 : Math.sin(performance.now() * 0.0016) * 0.008);
    }
    if (this.playerPosition.y <= EYE && this.velY <= 0) { this.playerPosition.y = EYE; this.onGround = true; this.velY = 0; }

    // camera rotation + recoil/shake
    this.recoil = Math.max(0, this.recoil - dt * 0.55);
    this.shake = Math.max(0, this.shake - dt * 1.8);
    const shX = (Math.random() - 0.5) * this.shake * 0.05 * (this.settings.cameraShake ?? 1);
    const shY = (Math.random() - 0.5) * this.shake * 0.05 * (this.settings.cameraShake ?? 1);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw + shX;
    this.camera.rotation.x = this.pitch + this.recoil + shY;
    this.camera.rotation.z = 0;
    if (this.cameraMode === 'third') {
      const back = new THREE.Vector3(Math.sin(this.yaw) * 4.2, 1.15, Math.cos(this.yaw) * 4.2);
      const desiredCamera = this.playerPosition.clone().add(back);
      collide(desiredCamera, 0.22);
      desiredCamera.y = Math.max(this.playerPosition.y + 0.35, desiredCamera.y);
      this.camera.position.copy(desiredCamera);
      this.viewGun.visible = false;
    } else { this.camera.position.copy(this.playerPosition); this.viewGun.visible = true; }

    // view gun bob / recoil kick
    if (this._viewGunMesh) {
      const kick = this.recoil * 1.4;
      this._viewGunMesh.position.z = -0.48 + kick;
      this._viewGunMesh.position.y = -0.22 + (moving ? Math.sin(performance.now() * 0.012) * 0.008 : 0) - this.recoil * 0.3;
      this._viewGunMesh.rotation.x = this.recoil * 2.2;
    }

    // firing
    const firing = this.mouseDown || this.touchFire;
    if (firing && !p.downed) {
      const w = this.currentWeaponDef();
      if (w.auto || !this._fireHeld) this.tryFire(now);
      this._fireHeld = true;
    } else this._fireHeld = false;

    // reload timer
    if (this.reloading > 0) {
      this.reloading -= dt;
      if (this.reloading <= 0) this._finishReload();
      this.onHUD({ reloading: true });
    }

    // regen
    if (p.regen > 0 && p.hp > 0 && !p.downed) p.hp = Math.min(p.maxHp, p.hp + p.regen * dt);

    // own mesh follows (hidden in FP, kept for shadow correctness if toggled)
    if (this.playerMesh) {
      this.playerMesh.group.position.set(this.playerPosition.x, this.playerPosition.y - EYE, this.playerPosition.z);
      this.playerMesh.group.visible = this.cameraMode === 'third';
      this.playerMesh.group.rotation.y = this.yaw + Math.PI;
      const state = p.downed ? 'dead' : moving ? (wantSprint ? 'run' : 'walk') : 'idle';
      animateRig(this.playerMesh, state === 'idle' ? 'shoot' : state, dt, moving ? (wantSprint ? 1.4 : 1) : 1);
    }

    // hurt vignette decay handled by HUD caller via onHUD tick below

    // network move sync (throttled ~15Hz + on big turns)
    this.networkTick -= dt;
    if (this.isMulti && this.net && this.networkTick <= 0) {
      this.networkTick = 0.066;
      this.net.emit('playerMove', {
        x: this.playerPosition.x, y: this.playerPosition.y - EYE, z: this.playerPosition.z,
        yaw: this.yaw, pitch: this.pitch, moving, sprinting: !!wantSprint,
      });
    }

    // loot prompt
    const near = p.downed ? null : this.nearestLoot();
    this.lootPromptId = near?.id || null;
    this.onLootPrompt(near ? { spot: near } : null);

    // periodic HUD refresh (health regen / stamina bars)
    this._hudTick = (this._hudTick || 0) + dt;
    if (this._hudTick > 0.12) { this._hudTick = 0; this._emitHUD(); }
  }

  _updateWaves(dt) {
    if (this.waveState !== 'active') return;
    this.spawnTimer -= dt;
    // trickle spawns
    if (this.toSpawn.length > 0 && this.spawnTimer <= 0) {
      const aliveCount = [...this.zombies.values()].filter(z => !z.dead).length;
      const cap = 14 + this.wave;
      if (aliveCount < cap) {
        const type = this.toSpawn.shift();
        this._spawnZombie(type);
        this.spawnTimer = Math.max(0.35, 1.4 - this.wave * 0.03);
      } else this.spawnTimer = 0.4;
    }
    if (this.pendingBoss && this.toSpawn.length <= 2) {
      const bossDef = this.pendingBoss;
      this.pendingBoss = null;
      this._spawnZombie('boss');
      this.onMessage('announce', bossDef.name);
    }
    // HUD remaining
    const alive = [...this.zombies.values()].filter(z => !z.dead).length;
    const remain = alive + this.toSpawn.length + (this.pendingBoss ? 1 : 0);
    this.onHUD({ remaining: remain, wave: this.wave, boss: this.boss && !this.boss.dead ? { name: this.boss.def.name, frac: Math.max(0, this.boss.hp / this.boss.maxHp) } : null });
    this._checkWaveEnd();
  }

  _updateZombies(dt) {
    const playerPos = this.playerPosition || this.camera.position;
    // targets: local player + remotes (positions)
    for (const z of this.zombies.values()) {
      if (z.dead) {
        z.deathT += dt;
        animateRig(z.rig, 'dead', dt, 1);
        if (z.deathT > 2.2) {
          this.scene.remove(z.rig.group);
          this.zombies.delete(z.id);
          this._checkWaveEnd();
        }
        continue;
      }
      z.attackCd -= dt;
      z.hitFlash = Math.max(0, z.hitFlash - dt);

      // pick nearest living target
      let tx = playerPos.x, tz = playerPos.z, tid = '__local', tDist = Infinity;
      const consider = (x, zz, id, downed) => {
        if (downed) return;
        const d = Math.hypot(x - z.pos.x, zz - z.pos.z);
        if (d < tDist) { tDist = d; tx = x; tz = zz; tid = id; }
      };
      consider(playerPos.x, playerPos.z, '__local', this.player?.downed || this.player?.dead);
      for (const [rid, r] of this.remotes.entries()) {
        consider(r.rig.group.position.x, r.rig.group.position.z, rid, r.downed);
      }

      const dx = tx - z.pos.x, dz = tz - z.pos.z;
      const dist = Math.hypot(dx, dz);
      const yawTo = Math.atan2(dx, dz);
      const speedFactor = this.isMulti && z.remote ? 1 : 1; // remotes also walk locally for smoothness; server corrects on hit events
      let state = 'walk';

      if (dist > z.def.attackRange) {
        // separation from other zombies (cheap)
        let sx = 0, sz = 0;
        for (const o of this.zombies.values()) {
          if (o === z || o.dead) continue;
          const ox = z.pos.x - o.pos.x, oz = z.pos.z - o.pos.z;
          const od = Math.hypot(ox, oz);
          if (od > 0.01 && od < 1.1) { sx += (ox / od) * (1.1 - od) * 1.6; sz += (oz / od) * (1.1 - od) * 1.6; }
        }
        const weave = Math.sin(performance.now() * 0.001 + z.strafeSeed) * 0.35;
        const nx = (dx / (dist || 1)) + (-dz / (dist || 1)) * weave * 0.3 + sx;
        const nz = (dz / (dist || 1)) + (dx / (dist || 1)) * weave * 0.3 + sz;
        const nl = Math.hypot(nx, nz) || 1;
        z.pos.x += (nx / nl) * z.speed * dt;
        z.pos.z += (nz / nl) * z.speed * dt;
        collide(z.pos, 0.55);
        state = z.speed > 3.4 ? 'run' : 'walk';
        z.rig.group.rotation.y = yawTo;
      } else {
        z.rig.group.rotation.y = yawTo;
        state = 'walk';
        if (z.attackCd <= 0) {
          z.attackCd = z.def.attackCd;
          triggerAttack(z.rig);
          state = 'attack';
          if (tid === '__local') {
            if (this.isMulti) {
              if (this.net && this.isHost) this.net.emit('zombieAttack', { zombieId: z.id, targetId: '__local', zombieX: z.pos.x, zombieZ: z.pos.z });
            } else {
              this.damagePlayer(z.def.damage, z.pos);
            }
          } else if (this.isMulti && this.net && this.isHost) {
            // Only the host simulates authoritative zombie damage for the whole party.
            this.net.emit('zombieAttack', { zombieId: z.id, targetId: tid, zombieX: z.pos.x, zombieZ: z.pos.z });
          }
        }
      }
      z.rig.group.position.set(z.pos.x, 0, z.pos.z);
      // crawler low pose
      if (z.type === 'crawler') z.rig.body.rotation.x = 0.55;
      animateRig(z.rig, state, dt, state === 'run' ? 1.5 : 1);
      if (z.hitFlash > 0) z.rig.group.scale.setScalar((z.def.scale || 1) * (1 + z.hitFlash * 0.6));
      else z.rig.group.scale.setScalar(z.def.scale || (z.type === 'boss' ? 2 : 1));
    }
  }

  _updateRemotes(dt) {
    for (const r of this.remotes.values()) {
      const pos = r.rig.group.position;
      pos.lerp(r.target, Math.min(1, dt * 10));
      // shortest-arc yaw
      let dy = r.yaw - r.rig.group.rotation.y;
      while (dy > Math.PI) dy -= Math.PI * 2;
      while (dy < -Math.PI) dy += Math.PI * 2;
      r.rig.group.rotation.y += dy * Math.min(1, dt * 12);
      const state = r.downed ? 'dead' : r.moving ? (r.sprinting ? 'run' : 'walk') : 'idle';
      if (r.shotT > 0) { r.shotT = Math.max(0, r.shotT - dt); }
      animateRig(r.rig, r.shotT > 0 ? 'shoot' : state, dt, r.sprinting ? 1.4 : 1);
      if (r.downed) r.rig.group.rotation.x = 0; // death fall handled by animateRig body
    }
  }

  _updateLoot(dt) {
    const now = performance.now();
    for (const spot of LOOT_SPOTS) {
      const st = this.lootState.get(spot.id);
      if (st && !st.available && st.respawnAt && now >= st.respawnAt) {
        st.available = true; st.respawnAt = 0;
        setLootMarkerState(this.world.lootMarkers, spot.id, true);
        if (this.isMulti && this.net) this.net.emit('lootRespawned', { lootId: spot.id });
      }
    }
  }

  _updateSparks(dt) {
    if (!this._sparks) return;
    for (let i = this._sparks.length - 1; i >= 0; i--) {
      const s = this._sparks[i];
      s.t += dt * 6;
      s.mesh.material.opacity = 1 - s.t;
      s.mesh.scale.setScalar(1 + s.t * 2);
      if (s.t >= 1) { this.scene.remove(s.mesh); s.mesh.geometry.dispose(); s.mesh.material.dispose(); this._sparks.splice(i, 1); }
    }
  }

  _emitHUD() {
    if (!this.player) return;
    const w = this.currentWeaponDef();
    const slot = this.ammoOf(w.id);
    this.onHUD({
      hp: Math.ceil(this.player.hp), maxHp: this.player.maxHp,
      stamina: Math.round(this.player.stamina), maxStam: this.player.maxStam,
      coins: this.player.coins, wave: this.wave,
      weaponName: w.name, ammo: slot.mag, reserve: slot.reserve,
      reloading: this.reloading > 0,
      slots: WEAPONS.map(wp => ({
        id: wp.id, name: wp.name, owned: this.player.weapons.includes(wp.id),
        active: this.player.current === wp.id, price: wp.price,
      })),
      downed: !!this.player.downed, dead: !!this.player.dead,
      hurt: this.hurtFlashT > 0,
    });
    this.hurtFlashT = Math.max(0, this.hurtFlashT - 0.12);
  }

  toggleCameraMode() {
    this.cameraMode = this.cameraMode === 'first' ? 'third' : 'first';
    if (this.playerMesh) this.playerMesh.group.visible = this.cameraMode === 'third';
    if (this.viewGun) this.viewGun.visible = this.cameraMode === 'first';
    this.onMessage('toast', this.cameraMode === 'third' ? 'Third-person view · V to switch' : 'First-person view · V to switch');
  }

  _drawMinimap() {
    const stamp = performance.now();
    if (stamp < (this._nextMapDraw || 0)) return;
    this._nextMapDraw = stamp + 120; // map canvases update at ~8 Hz to protect browser frame time
    const canvas = document.getElementById('minimap-canvas');
    if (!canvas || !this.playerPosition) return;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    const w = canvas.width, h = canvas.height, scale = w / 110;
    ctx.clearRect(0,0,w,h); ctx.fillStyle = 'rgba(8,12,16,.82)'; ctx.fillRect(0,0,w,h);
    ctx.strokeStyle = 'rgba(220,205,170,.18)'; ctx.lineWidth = 1;
    for (let i=1;i<5;i++){ctx.beginPath();ctx.moveTo(i*w/5,0);ctx.lineTo(i*w/5,h);ctx.moveTo(0,i*h/5);ctx.lineTo(w,i*h/5);ctx.stroke();}
    ctx.fillStyle = 'rgba(150,155,160,.35)'; ctx.fillRect(w/2-7,0,14,h); ctx.fillRect(0,h/2-7,w,14);
    const dot=(x,z,color,r)=>{const px=w/2+x*scale,pz=h/2+z*scale;ctx.fillStyle=color;ctx.beginPath();ctx.arc(px,pz,r,0,Math.PI*2);ctx.fill();};
    for(const r of this.remotes.values()) dot(r.rig.group.position.x-this.playerPosition.x+0,r.rig.group.position.z-this.playerPosition.z+0,'#65c8ff',3);
    dot(0,0,'#f3c46b',4);
    ctx.strokeStyle='#f3c46b';ctx.beginPath();ctx.moveTo(w/2,h/2);ctx.lineTo(w/2-Math.sin(this.yaw)*10,h/2-Math.cos(this.yaw)*10);ctx.stroke();
    const mapOverlay=document.getElementById('map-overlay');
    const full=mapOverlay && !mapOverlay.classList.contains('hidden') ? document.getElementById('world-map-canvas') : null;
    if(full){const f=full.getContext('2d'),fw=full.width,fh=full.height,sc=fw/110;f.clearRect(0,0,fw,fh);f.fillStyle='#252b2c';f.fillRect(0,0,fw,fh);
      f.strokeStyle='#596064';f.lineWidth=38;f.beginPath();f.moveTo(fw/2,0);f.lineTo(fw/2,fh);f.moveTo(0,fh/2);f.lineTo(fw,fh/2);f.stroke();
      f.strokeStyle='#b9a77a';f.lineWidth=2;f.setLineDash([12,12]);f.beginPath();f.moveTo(fw/2,0);f.lineTo(fw/2,fh);f.moveTo(0,fh/2);f.lineTo(fw,fh/2);f.stroke();f.setLineDash([]);
      const blocks=[[-20,-22,16,14], [24,-34,18,14],[-36,-30,16,16],[36,24,16,14],[-30,32,18,12],[18,38,14,12],[-42,8,14,18],[44,-10,14,18],[-14,-40,20,12],[8,-26,12,12],[40,40,16,14],[-44,-38,16,14]];
      f.fillStyle='#73736b';for(const [bx,bz,bw,bd] of blocks)f.fillRect(fw/2+(bx-bw/2)*sc,fh/2+(bz-bd/2)*sc,bw*sc,bd*sc);
      const marker=(x,z,c,r)=>{f.fillStyle=c;f.beginPath();f.arc(fw/2+x*sc,fh/2+z*sc,r,0,Math.PI*2);f.fill();};
      for(const r of this.remotes.values())marker(r.rig.group.position.x,r.rig.group.position.z,'#65c8ff',6);marker(this.playerPosition.x,this.playerPosition.z,'#f3c46b',8);
      f.fillStyle='#e9dfc7';f.font='bold 15px sans-serif';f.fillText('NEVADA CITY',18,28);f.font='12px sans-serif';f.fillText('N',fw/2-5,18);
    }
  }

  // Menu backdrop idle camera (slow orbit over city before run starts)
  menuBackdrop(dt, t) {
    if (!this.camera || this.running) return;
    const a = t * 0.05;
    this.camera.position.set(Math.cos(a) * 26, 9 + Math.sin(t * 0.13) * 1.5, Math.sin(a) * 26);
    this.camera.lookAt(0, 2, 0);
  }

  setTouchMove(x, y) { this.touchMove = { x, y }; }
  addTouchLook(dx, dy) { this.touchLook.dx += dx; this.touchLook.dy += dy; }
  setTouchFire(v) { this.touchFire = v; }
  setTouchSprint(v) { this.touchSprint = v; }

  dispose() {
    this.stopRun(true);
    try { this.renderer?.dispose(); } catch {}
  }
}

export { SURVIVORS };
