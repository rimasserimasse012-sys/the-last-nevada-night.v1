// Procedural articulated humanoid rigs (survivors + zombies).
// Honest procedural models: capsule/box limbs with pivot joints so
// idle / walk / run / attack / hurt / death read clearly at gameplay distance.
import * as THREE from 'three';

const matCache = new Map();
function mat(color, rough = 0.85, metal = 0.05) {
  const key = color + '|' + rough + '|' + metal;
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }));
  return matCache.get(key);
}
function box(w, h, d, color, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  return m;
}
function capsule(r, len, color) {
  let geo;
  try { geo = new THREE.CapsuleGeometry(r, len, 4, 8); }
  catch { geo = new THREE.CylinderGeometry(r, r, len, 8); }
  const m = new THREE.Mesh(geo, mat(color));
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

// Build a humanoid ~1.8 units tall. Returns { group, joints } where joints
// are Pivots: shoulderL/R, elbowL/R, hipL/R, kneeL/R, neck/head, spine.
export function makeHumanoid(opts = {}) {
  const {
    skin = 0xc9a284, shirt = 0x35545a, pants = 0x2b2f36, boots = 0x1c1a17,
    hair = 0x2a211a, accent = 0xc23b3b, scale = 1,
    zombie = false, bulky = 1, hunched = 0,
  } = opts;

  const g = new THREE.Group();
  const body = new THREE.Group(); // everything above ground; death rotates this
  g.add(body);

  const hipY = 0.95 * bulky_h(bulky);
  function bulky_h(b) { return 1; }

  // pelvis + torso
  const pelvis = box(0.36 * bulky, 0.22, 0.22, pants, 0, hipY, 0);
  body.add(pelvis);
  const spine = new THREE.Group(); spine.position.set(0, hipY + 0.08, 0);
  spine.rotation.x = hunched;
  body.add(spine);

  const torso = capsule(0.205 * bulky, 0.36, shirt);
  torso.position.set(0,0.30,0); spine.add(torso);
  // layered tactical vest, straps and utility pouches add readable human-scale detail.
  const vest = box(0.43 * bulky, 0.32, 0.285, accent, 0, 0.36, 0); spine.add(vest);
  const strapL=box(0.055,0.34,0.30,0x252a2d,-0.13,0.35,0.012);
  const strapR=box(0.055,0.34,0.30,0x252a2d,0.13,0.35,0.012); spine.add(strapL,strapR);
  for(const px of [-0.14,0,0.14]){const pouch=box(0.09,0.10,0.08,0x393a35,px,0.20,0.17);spine.add(pouch);}

  // head
  const neck = new THREE.Group(); neck.position.set(0, 0.60, 0); spine.add(neck);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.145,12,10),mat(skin)); head.position.set(0,0.16,0); head.castShadow=true; neck.add(head);
  const hairM = box(0.26, 0.10, 0.26, hair, 0, 0.31, -0.01);
  neck.add(hairM);
  if (!zombie) {
    const eyeMat = new THREE.MeshStandardMaterial({color:0x211b17,roughness:0.65});
    for(const ex of [-0.052,0.052]){const eye=new THREE.Mesh(new THREE.SphereGeometry(0.018,6,5),eyeMat);eye.position.set(ex,0.18,0.13);neck.add(eye);}
    const collar=box(0.25,0.07,0.26,0x34383a,0,0.025,0);neck.add(collar);
  }
  if (zombie) {
    // glowing eyes + jaw
    const eyeGeo = new THREE.BoxGeometry(0.045, 0.03, 0.01);
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffdd44 });
    const e1 = new THREE.Mesh(eyeGeo, eyeMat); e1.position.set(-0.055, 0.18, 0.125); neck.add(e1);
    const e2 = new THREE.Mesh(eyeGeo, eyeMat); e2.position.set(0.055, 0.18, 0.125); neck.add(e2);
  } else {
    const cap = box(0.26, 0.06, 0.30, accent, 0, 0.34, 0.03);
    neck.add(cap);
  }

  // arms: shoulder pivot -> upper arm (skin/shirt), elbow pivot -> forearm + hand
  function makeArm(side) {
    const sh = new THREE.Group();
    sh.position.set(0.28 * bulky * side, 0.52, 0);
    const upper = capsule(0.055 * bulky, 0.20, shirt);
    upper.position.y = -0.15; sh.add(upper);
    const el = new THREE.Group(); el.position.y = -0.32; sh.add(el);
    const fore = capsule(0.045 * bulky, 0.18, skin);
    fore.position.y = -0.13; el.add(fore);
    const hand = box(0.09, 0.10, 0.09, skin, 0, -0.30, 0);
    el.add(hand);
    spine.add(sh);
    return { sh, el, hand };
  }
  const armL = makeArm(-1), armR = makeArm(1);

  // legs: hip pivot -> thigh, knee pivot -> shin + boot
  function makeLeg(side) {
    const hip = new THREE.Group();
    hip.position.set(0.11 * side, hipY - 0.02, 0);
    const thigh = capsule(0.07 * bulky, 0.28, pants);
    thigh.position.y = -0.22; hip.add(thigh);
    const knee = new THREE.Group(); knee.position.y = -0.46; hip.add(knee);
    const shin = capsule(0.055 * bulky, 0.26, pants);
    shin.position.y = -0.20; knee.add(shin);
    const boot = box(0.10, 0.08, 0.24, boots, 0, -0.44, 0.05);
    knee.add(boot);
    body.add(hip);
    return { hip, knee };
  }
  const legL = makeLeg(-1), legR = makeLeg(1);

  g.scale.setScalar(scale);
  const rig = {
    group: g, body, spine, neck,
    shL: armL.sh, elL: armL.el, shR: armR.sh, elR: armR.el,
    hipL: legL.hip, kneeL: legL.knee, hipR: legR.hip, kneeR: legR.knee,
    handR: armR.hand, handL: armL.hand,
    phase: Math.random() * 10, hurtT: 0, attackT: 0, deadT: 0, dead: false,
    castShadowAll() { g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); },
  };
  rig.castShadowAll();
  return rig;
}

// Simple low-poly gun attached to the right hand. type: pistol|smg|shotgun|rifle|lmg
export function makeGunMesh(type = 'pistol') {
  const g = new THREE.Group();
  const dark = mat(0x1e2126, 0.5, 0.6), grip = mat(0x3a2d22, 0.9, 0);
  const sizes = {
    pistol: [0.05, 0.07, 0.22], smg: [0.05, 0.09, 0.34], shotgun: [0.06, 0.08, 0.55],
    rifle: [0.05, 0.08, 0.62], lmg: [0.07, 0.11, 0.58],
  };
  const [w, h, d] = sizes[type] || sizes.pistol;
  const bodyM = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), dark);
  bodyM.position.set(0, 0.02, d * 0.3); bodyM.castShadow = true; g.add(bodyM);
  const gripM = new THREE.Mesh(new THREE.BoxGeometry(w * 0.9, 0.12, 0.06), grip);
  gripM.position.set(0, -0.08, d * 0.12); gripM.rotation.x = 0.3; g.add(gripM);
  const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, d * 0.45, 8), dark);
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0.045, d * 0.3 + d * 0.35); g.add(barrel);
  // Distinct silhouettes and readable hardware for each weapon class.
  const rail = new THREE.Mesh(new THREE.BoxGeometry(w * 0.42, 0.025, d * 0.62), dark);
  rail.position.set(0, h * 0.58, d * 0.28); g.add(rail);
  const sight = new THREE.Mesh(new THREE.BoxGeometry(w * 0.34, 0.055, 0.045), grip);
  sight.position.set(0, h * 0.95, d * 0.12); g.add(sight);
  const muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.10, 8), dark);
  muzzle.rotation.x = Math.PI / 2; muzzle.position.set(0, 0.045, d * 0.3 + d * 0.58); g.add(muzzle);
  if (type === 'lmg' || type === 'shotgun' || type === 'smg') {
    const magDepth = type === 'lmg' ? 0.18 : type === 'shotgun' ? 0.10 : 0.13;
    const mag = new THREE.Mesh(new THREE.BoxGeometry(w * 0.82, type === 'lmg' ? 0.20 : 0.14, magDepth), grip);
    mag.position.set(0, -0.11, d * 0.32); mag.rotation.x = 0.18; g.add(mag);
  }
  if (type === 'rifle' || type === 'lmg') {
    const stock = new THREE.Mesh(new THREE.BoxGeometry(w * 1.25, h * 0.8, d * 0.28), grip);
    stock.position.set(0, -0.005, -d * 0.18); g.add(stock);
    const scope = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.16, 10), dark);
    scope.rotation.x = Math.PI / 2; scope.position.set(0, h * 1.1, d * 0.12); g.add(scope);
  }
  if (type === 'shotgun') {
    const pump = new THREE.Mesh(new THREE.BoxGeometry(w * 1.18, h * 0.82, d * 0.20), grip);
    pump.position.set(0, -0.01, d * 0.52); g.add(pump);
  }
  return g;
}

export function makeSurvivorMesh(survivor, weaponId = 'pistol') {
  const hairPalette=[0x211a16,0x4a3021,0x77706a,0x17191d,0x5b4938];
  const hairIndex=Array.from(String(survivor.id||'x')).reduce((a,c)=>a+c.charCodeAt(0),0)%hairPalette.length;
  const rig = makeHumanoid({
    skin: 0xc9a284, shirt: survivor.color, pants: 0x23262b, boots: 0x171512,
    hair: hairPalette[hairIndex], accent: survivor.accent, scale: 1,
  });
  // Head-mounted flashlight: visible on every survivor in the shared world.
  const lamp = box(0.10, 0.055, 0.075, 0x252a30, 0, 0.405, 0.12);
  rig.neck.add(lamp);
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff2c2 }));
  lens.position.set(0, 0.405, 0.163); rig.neck.add(lens);
  const headLight = new THREE.PointLight(0xffedc2, 1.45, 13, 1.8);
  headLight.position.set(0, 0.40, 0.22); rig.neck.add(headLight);
  // Character-specific silhouette details: every survivor gets a unique
  // shoulder marker and chest insignia in addition to role equipment.
  const identity = Array.from(String(survivor.id || 'x')).reduce((a,c)=>a+c.charCodeAt(0),0);
  const markerMat = mat(survivor.accent, 0.72, 0.08);
  const shoulder = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.16), markerMat);
  shoulder.position.set(identity % 2 ? -0.31 : 0.31, 0.43, 0.02); rig.spine.add(shoulder);
  const insignia = new THREE.Mesh(new THREE.BoxGeometry(0.105, 0.12, 0.025), markerMat);
  insignia.position.set(0, 0.40, 0.166); rig.spine.add(insignia);
  if (identity % 3 === 0) {
    const radio = box(0.09, 0.18, 0.07, 0x252b30, 0.25, 0.28, -0.16); rig.spine.add(radio);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.008,0.008,0.16,5), mat(0x17191c));
    antenna.position.set(0.25,0.48,-0.16); rig.spine.add(antenna);
  } else if (identity % 3 === 1) {
    const shoulderPad = new THREE.Mesh(new THREE.SphereGeometry(0.12,8,6), markerMat);
    shoulderPad.scale.set(1,0.55,1); shoulderPad.position.set(-0.29,0.48,0); rig.spine.add(shoulderPad);
  }
  const gun = makeGunMesh(weaponId);
  gun.position.set(0, -0.30, 0.06);
  gun.rotation.x = Math.PI / 2 - 0.15; // point forward when arm raised
  rig.elR.add(gun);
  rig.gun = gun;
  // backpack
  const pack = box(0.34, 0.42, 0.14, survivor.accent, 0, 0.30, -0.20);
  rig.spine.add(pack);
  const role=String(survivor.role||'').toLowerCase();
  if(role.includes('medic')||role.includes('surgeon')){const cross=box(0.10,0.14,0.025,0xf2f2e8,0,0.42,0.17);rig.spine.add(cross);}
  if(role.includes('police')||role.includes('sheriff')||role.includes('soldier')||role.includes('veteran')||role.includes('security')){
    const helmet=new THREE.Mesh(new THREE.SphereGeometry(0.16,10,7,0,Math.PI*2,0,Math.PI/2),mat(0x333a3a));helmet.position.set(0,0.30,0);rig.neck.add(helmet);
    const brim=box(0.30,0.035,0.30,0x242a2b,0,0.25,0.02);rig.neck.add(brim);
  }
  if(role.includes('engineer')||role.includes('mechanic')){const tool=box(0.09,0.24,0.08,0x9b7542,-0.25,0.22,-0.17);rig.spine.add(tool);}
  return rig;
}

export function makeZombieMesh(typeDef) {
  const rig = makeHumanoid({
    skin: 0x7d8f6a, shirt: typeDef.color, pants: 0x3a3f35, boots: 0x2a2a24,
    hair: 0x111111, accent: typeDef.color, scale: typeDef.scale || 1,
    zombie: true, bulky: typeDef === undefined ? 1 : (typeDef.scale > 1.3 ? 1.5 : 1.15),
    hunched: typeDef.scale > 1.3 ? 0.25 : 0.38,
  });
  // torn detail: darker patches
  const patch = box(0.20, 0.24, 0.02, 0x2e2a22, 0.08, 0.30, 0.145);
  rig.spine.add(patch);
  // Type-specific silhouettes: hazmat canisters, police cap, armor plates and boss shoulders.
  if (/toxic|mutant|spit/i.test(typeDef.id || typeDef.name || '')) {
    const glow=new THREE.MeshStandardMaterial({color:0x8dbb38,emissive:0x526f12,emissiveIntensity:0.8,roughness:0.7});
    for(const side of [-1,1]){const pod=new THREE.Mesh(new THREE.SphereGeometry(0.11,8,7),glow);pod.position.set(side*0.27,0.48,0);rig.spine.add(pod);}
  }
  const kind=String(typeDef.id||'').toLowerCase();
  if(kind==='police'||kind==='soldier'||kind==='armored'){
    const helmet=new THREE.Mesh(new THREE.SphereGeometry(0.16,10,7,0,Math.PI*2,0,Math.PI/2),mat(kind==='police'?0x202b3b:0x333a35));helmet.position.set(0,0.30,0);rig.neck.add(helmet);
    const vest=box(0.46,0.25,0.30,kind==='armored'?0x555b60:0x303a34,0,0.35,0.02);rig.spine.add(vest);
  }
  if(kind==='spitter'||kind==='toxic'){const sac=new THREE.Mesh(new THREE.SphereGeometry(0.12,8,7),new THREE.MeshStandardMaterial({color:0x7d9b3d,emissive:0x354b12,emissiveIntensity:0.55}));sac.position.set(0,0.28,-0.20);rig.spine.add(sac);}
  if ((typeDef.scale||1)>1.35) {
    for(const side of [-1,1]){const plate=box(0.23,0.20,0.30,0x45494b,side*0.27,0.50,0);rig.spine.add(plate);}
  }
  return rig;
}

// Animate a rig. state: 'idle'|'walk'|'run'|'attack'|'hurt'|'dead'|'shoot'
// speedMul scales gait frequency. dt seconds. t = rig.phase advanced internally.
export function animateRig(rig, state, dt, speedMul = 1) {
  const J = rig;
  J.phase += dt * (state === 'dead' ? 0 : speedMul);
  const p = J.phase;

  if (state === 'dead') {
    J.deadT = Math.min(1, J.deadT + dt * 2.2);
    const k = J.deadT * J.deadT;
    J.body.rotation.x = -Math.PI / 2 * 0.92 * k;
    J.body.position.y = -0.15 * k;
    J.shL.rotation.x = -0.6 * k; J.shR.rotation.x = 0.5 * k;
    J.hipL.rotation.x = 0.2 * k; J.hipR.rotation.x = -0.15 * k;
    return;
  }
  J.deadT = 0;

  // decay hurt / attack overlays
  J.hurtT = Math.max(0, J.hurtT - dt * 4);
  J.attackT = Math.max(0, J.attackT - dt * 2.8);

  const gait = (state === 'walk' || state === 'run') ? (state === 'run' ? 11 : 7) : 1.6;
  const amp = state === 'run' ? 0.75 : state === 'walk' ? 0.5 : 0.04;
  const swing = Math.sin(p * gait) * amp;
  const swing2 = Math.sin(p * gait + Math.PI) * amp;

  J.hipL.rotation.x = swing;
  J.hipR.rotation.x = swing2;
  J.kneeL.rotation.x = Math.max(0, -Math.sin(p * gait)) * amp * 0.9;
  J.kneeR.rotation.x = Math.max(0, -Math.sin(p * gait + Math.PI)) * amp * 0.9;

  const bob = state === 'idle' ? Math.sin(p * 1.6) * 0.015 : Math.abs(Math.sin(p * gait)) * 0.05;
  J.body.position.y = bob;

  // default arm pose: survivors aim forward (shooting pose), zombies reach
  const isZombiePose = J._zombiePose;
  if (state === 'shoot') {
    J.shR.rotation.x = -Math.PI / 2 + 0.08 + Math.sin(p * gait) * 0.03;
    J.elR.rotation.x = -0.08;
    J.shL.rotation.x = -Math.PI / 2 + 0.35;
    J.elL.rotation.x = -0.5;
    J.spine.rotation.x = 0.06;
  } else if (isZombiePose) {
    const reach = -1.15 + Math.sin(p * gait * 0.6) * 0.12;
    J.shL.rotation.x = reach + swing * 0.15;
    J.shR.rotation.x = reach + swing2 * 0.15;
    J.elL.rotation.x = -0.25 + Math.sin(p * gait) * 0.1;
    J.elR.rotation.x = -0.25 + Math.cos(p * gait) * 0.1;
    J.spine.rotation.x = 0.35 + Math.sin(p * gait * 0.6) * 0.05;
    J.neck.rotation.x = -0.18;
  } else {
    J.shL.rotation.x = swing2 * 0.8;
    J.shR.rotation.x = swing * 0.8 - 0.25;
    J.elL.rotation.x = -0.3;
    J.elR.rotation.x = -0.55;
    J.spine.rotation.x = 0.04;
    J.neck.rotation.x = 0;
  }

  if (state === 'attack') {
    const k = Math.sin(Math.min(1, J.attackT) * Math.PI);
    J.shR.rotation.x = -1.6 * k - 0.4;
    J.elR.rotation.x = -0.8 * k;
    J.spine.rotation.x += 0.30 * k;
  }
  if (J.hurtT > 0) {
    J.spine.rotation.x -= 0.35 * J.hurtT;
    J.neck.rotation.x -= 0.3 * J.hurtT;
    J.shL.rotation.z = 0.5 * J.hurtT;
    J.shR.rotation.z = -0.5 * J.hurtT;
  } else {
    J.shL.rotation.z = 0.08; J.shR.rotation.z = -0.08;
  }
}

export function triggerAttack(rig) { rig.attackT = 1; }
export function triggerHurt(rig) { rig.hurtT = 1; }

export function setZombiePose(rig) { rig._zombiePose = true; }

// Name sprite for remote players / teammates (canvas texture).
export function makeNameSprite(text, color = '#ffffff') {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const ctx = c.getContext('2d');
  ctx.font = 'bold 30px sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.shadowColor = 'black'; ctx.shadowBlur = 6;
  ctx.fillStyle = color;
  ctx.fillText(text.slice(0, 18), 128, 32);
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
  sp.scale.set(1.6, 0.4, 1); sp.position.y = 2.15;
  return sp;
}
