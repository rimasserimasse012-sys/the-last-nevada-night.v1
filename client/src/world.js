// Nevada city world: desert ground, roads, abandoned buildings with lit
// windows, vehicles, street props, loot markers, fog + moonlight.
// Procedural only — no external GLB/textures (see README honesty note).
import * as THREE from 'three';
import { LOOT_SPOTS } from './data.js';

export const WORLD_BOUNDS = 55; // playable half-extent
const ROAD_HALF = 7;

const colliders = []; // {minX,maxX,minZ,maxZ}
export function addCollider(cx, cz, w, d) {
  colliders.push({ minX: cx - w / 2, maxX: cx + w / 2, minZ: cz - d / 2, maxZ: cz + d / 2 });
}
export function getColliders() { return colliders; }

// Resolve a horizontal move against AABB colliders (axis-separated by caller
// via two calls, or combined here). Radius keeps player off walls.
export function collide(pos, radius = 0.45) {
  for (const c of colliders) {
    if (pos.x > c.minX - radius && pos.x < c.maxX + radius &&
        pos.z > c.minZ - radius && pos.z < c.maxZ + radius) {
      const dxl = pos.x - (c.minX - radius), dxr = (c.maxX + radius) - pos.x;
      const dzl = pos.z - (c.minZ - radius), dzr = (c.maxZ + radius) - pos.z;
      const m = Math.min(dxl, dxr, dzl, dzr);
      if (m === dxl) pos.x = c.minX - radius;
      else if (m === dxr) pos.x = c.maxX + radius;
      else if (m === dzl) pos.z = c.minZ - radius;
      else pos.z = c.maxZ + radius;
    }
  }
  pos.x = THREE.MathUtils.clamp(pos.x, -WORLD_BOUNDS, WORLD_BOUNDS);
  pos.z = THREE.MathUtils.clamp(pos.z, -WORLD_BOUNDS, WORLD_BOUNDS);
  return pos;
}

function canvasTexture(draw, w = 256, h = 256) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function buildWorld(scene, quality = 'high') {
  colliders.length = 0;
  const group = new THREE.Group();
  scene.add(group);
  scene.fog = new THREE.FogExp2(0x0d0f14, quality === 'low' ? 0.022 : 0.015);
  scene.background = new THREE.Color(0x0d0f14);

  // Lights: moon directional + ambient + warm street accents
  const moon = new THREE.DirectionalLight(0xbfd0ff, 1.35);
  moon.position.set(-30, 55, -20);
  moon.castShadow = quality !== 'low';
  moon.shadow.mapSize.set(quality === 'high' ? 2048 : 1024, quality === 'high' ? 2048 : 1024);
  moon.shadow.camera.left = -70; moon.shadow.camera.right = 70;
  moon.shadow.camera.top = 70; moon.shadow.camera.bottom = -70;
  moon.shadow.camera.far = 160; moon.shadow.bias = -0.0004;
  scene.add(moon);
  const hemi = new THREE.HemisphereLight(0x3a4358, 0x1a140e, 0.85); scene.add(hemi);
  const amb = new THREE.AmbientLight(0x404858, 0.5); scene.add(amb);
  const streetLights = [];
  for (const [lx, lz] of [[-7,-24],[7,-24],[-7,24],[7,24],[-24,-7],[24,-7],[-24,7],[24,7]]) {
    const lamp = new THREE.PointLight(0xffc36b, 0, 19, 2); lamp.position.set(lx, 5.2, lz); scene.add(lamp); streetLights.push(lamp);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09,0.13,5.2,8), new THREE.MeshStandardMaterial({color:0x30343a,roughness:0.8})); pole.position.set(lx,2.6,lz); group.add(pole);
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.55,0.16,0.35), new THREE.MeshStandardMaterial({color:0x343941,roughness:0.65,metalness:0.35})); head.position.set(lx,5.18,lz); group.add(head);
  }

  // --- ground: cracked desert asphalt look (procedural canvas) ---
  const groundTex = canvasTexture((ctx, w, h) => {
    ctx.fillStyle = '#241d16'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 2600; i++) {
      ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,220,170,0.05)' : 'rgba(0,0,0,0.16)';
      ctx.fillRect(Math.random() * w, Math.random() * h, 2 + Math.random() * 5, 2 + Math.random() * 5);
    }
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      let x = Math.random() * w, y = Math.random() * h;
      ctx.moveTo(x, y);
      for (let s = 0; s < 5; s++) { x += (Math.random() - 0.5) * 60; y += (Math.random() - 0.5) * 60; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  });
  groundTex.repeat.set(24, 24);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(260, 260),
    new THREE.MeshStandardMaterial({ map: groundTex, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  group.add(ground);

  // --- roads: cross through center ---
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x1c1e22, roughness: 0.95 });
  const lineMat = new THREE.MeshBasicMaterial({ color: 0xc9a227 });
  function road(w, d, x, z) {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(w, d), roadMat);
    r.rotation.x = -Math.PI / 2; r.position.set(x, 0.02, z); r.receiveShadow = true;
    group.add(r);
    const lines = Math.floor((w > d ? w : d) / 6);
    for (let i = 0; i < lines; i++) {
      const lm = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 0.28), lineMat);
      lm.rotation.x = -Math.PI / 2; lm.rotation.z = w > d ? 0 : Math.PI / 2;
      const t = -((lines - 1) * 3) + i * 6;
      lm.position.set(w > d ? x + t : x, 0.035, w > d ? z : z + t);
      group.add(lm);
    }
  }
  road(150, ROAD_HALF * 2, 0, 0);
  road(ROAD_HALF * 2, 150, 0, 0);

  // --- building facade texture (windows, some lit) ---
  function facadeTexture(base, litRatio, cols, rows) {
    return canvasTexture((ctx, w, h) => {
      ctx.fillStyle = base; ctx.fillRect(0, 0, w, h);
      // grime streaks
      for (let i = 0; i < 40; i++) {
        ctx.fillStyle = 'rgba(0,0,0,0.14)';
        ctx.fillRect(Math.random() * w, 0, 3 + Math.random() * 8, h);
      }
      const cw = w / cols, ch = h / rows;
      for (let ix = 0; ix < cols; ix++) for (let iy = 0; iy < rows; iy++) {
        const lit = Math.random() < litRatio;
        ctx.fillStyle = lit ? (Math.random() > 0.5 ? '#ffb84d' : '#ffd98a') : '#12151c';
        ctx.fillRect(ix * cw + cw * 0.25, iy * ch + ch * 0.22, cw * 0.5, ch * 0.55);
      }
    }, 256, 256);
  }

  const buildingSpecs = [
    // [x, z, w, d, floors, tint, name-ish]
    [-20, -22, 16, 14, 5, '#3a3230'], [24, -34, 18, 14, 6, '#33302e'],
    [-36, -30, 16, 16, 4, '#3d3630'], [36, 24, 16, 14, 5, '#38322c'],
    [-30, 32, 18, 12, 4, '#352f2b'], [18, 38, 14, 12, 3, '#3a3330'],
    [-42, 8, 14, 18, 5, '#322d29'], [44, -10, 14, 18, 6, '#3b342f'],
    [-14, -40, 20, 12, 7, '#37312d'], [8, -26, 12, 12, 3, '#403730'],
    [40, 40, 16, 14, 4, '#36302b'], [-44, -38, 16, 14, 5, '#393330'],
  ];
  const litWindows = [];
  for (const [x, z, w, d, floors, tint] of buildingSpecs) {
    const hgt = floors * 3.1;
    const cols = Math.max(3, Math.round(w / 2.4)), rows = floors * 2;
    const tex = facadeTexture(tint, 0.22, cols, rows);
    const side = facadeTexture(tint, 0.16, Math.max(3, Math.round(d / 2.4)), rows);
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x1e1c1a, roughness: 1 });
    const mats = [
      new THREE.MeshStandardMaterial({ map: side, roughness: 0.95 }),
      new THREE.MeshStandardMaterial({ map: side, roughness: 0.95 }),
      roofMat, roofMat,
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }),
      new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }),
    ];
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, hgt, d), mats);
    b.position.set(x, hgt / 2, z);
    b.castShadow = true; b.receiveShadow = true;
    group.add(b);
    addCollider(x, z, w, d);
    // rooftop AC units / water details
    const ac = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 2),
      new THREE.MeshStandardMaterial({ color: 0x4a4d52, roughness: 0.8, metalness: 0.3 }));
    ac.position.set(x + w * 0.25, hgt + 0.5, z - d * 0.2); ac.castShadow = true;
    group.add(ac);
    litWindows.push(b);
  }

  // --- low storefronts (single story, interiors hinted by doorway glow) ---
  function storefront(x, z, w, d, color, sign) {
    const hgt = 3.4, thick = 0.34, doorW = 2.25;
    const wallMat = new THREE.MeshStandardMaterial({ color, roughness: 0.94 });
    const insideMat = new THREE.MeshStandardMaterial({ color: 0x292a29, roughness: 0.98 });
    const faceZ = z < 0 ? z + d / 2 : z - d / 2;
    const dir = z < 0 ? 1 : -1;
    const backZ = z - dir * (d / 2 - thick / 2);
    const addWall = (ww, hh, dd, px, py, pz, collider = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(ww,hh,dd), wallMat);
      m.position.set(px,py,pz); m.castShadow=true; m.receiveShadow=true; group.add(m);
      if (collider) addCollider(px,pz,ww,dd);
      return m;
    };
    // A real walkable interior: side and rear walls plus a split front wall leave a doorway.
    addWall(w, hgt, thick, x, hgt/2, backZ);
    addWall(thick, hgt, d, x-w/2+thick/2, hgt/2, z);
    addWall(thick, hgt, d, x+w/2-thick/2, hgt/2, z);
    const wing=(w-doorW)/2;
    addWall(wing, hgt, thick, x-(doorW+wing)/2, hgt/2, faceZ);
    addWall(wing, hgt, thick, x+(doorW+wing)/2, hgt/2, faceZ);
    // roof is intentionally omitted from collision so the camera and lighting stay inexpensive.
    const floor = new THREE.Mesh(new THREE.BoxGeometry(w-thick*2,0.16,d-thick*2), insideMat);
    floor.position.set(x,0.02,z); floor.receiveShadow=true; group.add(floor);
    // doorway frame and permanently open door leaf.
    for (const dx of [-doorW/2,doorW/2]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.16,2.45,0.2), insideMat);
      post.position.set(x+dx,1.22,faceZ+dir*0.08); group.add(post);
    }
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW+0.25,0.22,0.22), insideMat);
    lintel.position.set(x,2.62,faceZ+dir*0.08); group.add(lintel);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(w,0.22,d), new THREE.MeshStandardMaterial({color:0x242526,roughness:0.96}));
    roof.position.set(x,hgt,z); roof.receiveShadow=true; group.add(roof);
    // Interior furniture and shelves make the building explorable, not a hollow shell.
    const shelfMat = new THREE.MeshStandardMaterial({color:0x57432f,roughness:0.9});
    for (let row=0; row<2; row++) {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.32,1.8,d*0.45),shelfMat);
      shelf.position.set(x-w*0.32+row*0.45,0.95,z-dir*0.1); shelf.castShadow=true; group.add(shelf);
      for(let level=0;level<3;level++){const item=new THREE.Mesh(new THREE.BoxGeometry(0.22,0.18,0.28),new THREE.MeshStandardMaterial({color:[0x8a5940,0x697b55,0xb59a62][level],roughness:0.8}));item.position.set(shelf.position.x+0.18,0.38+level*0.48,shelf.position.z);group.add(item);}
    }
    const counter = new THREE.Mesh(new THREE.BoxGeometry(w*0.48,0.95,0.65),shelfMat);
    counter.position.set(x+w*0.19,0.48,z+dir*0.35); counter.castShadow=true; group.add(counter);
    const signTex = canvasTexture((ctx, cw, ch) => {
      ctx.fillStyle = '#14161a'; ctx.fillRect(0, 0, cw, ch);
      ctx.font = 'bold 52px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#e8b23e'; ctx.fillText(sign, cw / 2, ch / 2);
    }, 512, 96);
    const signM = new THREE.Mesh(new THREE.PlaneGeometry(w * 0.8, 0.8),new THREE.MeshBasicMaterial({ map: signTex }));
    signM.position.set(x,3.15,faceZ+dir*0.22); if(dir<0) signM.rotation.y=Math.PI; group.add(signM);
    const interiorLamp = new THREE.PointLight(0xffc477,0.55,8,2); interiorLamp.position.set(x,2.8,z); group.add(interiorLamp);
  }
  storefront(-18, -16, 12, 8, '#4a3b30', 'DINER 24H');
  storefront(16, 20, 12, 8, '#33424c', 'ARCADE');
  storefront(28, -18, 10, 8, '#3d4438', 'PHARMACY');
  storefront(-26, 16, 12, 8, '#443a33', 'MOTEL');
  storefront(10, 30, 10, 8, '#3a3f4a', 'GENERAL STORE');
  storefront(-34, -20, 10, 8, '#403830', 'SHERIFF');

  // --- vehicles (abandoned, some on roads) ---
  function vehicle(x, z, rotY, color, kind = 'car') {
    const v = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.5 });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x141a22, roughness: 0.2, metalness: 0.6 });
    const L = kind === 'truck' ? 4.6 : 3.6, W = 1.7, H = kind === 'truck' ? 0.95 : 0.62;
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, L), bodyMat);
    body.position.y = 0.55; body.castShadow = true; v.add(body);
    const cab = new THREE.Mesh(new THREE.BoxGeometry(W * 0.9, 0.5, L * 0.42), glassMat);
    cab.position.set(0, 0.55 + H / 2 + 0.22, kind === 'truck' ? L * 0.18 : -0.1);
    cab.castShadow = true; v.add(cab);
    if (kind === 'truck') {
      const bed = new THREE.Mesh(new THREE.BoxGeometry(W * 0.95, 0.55, L * 0.45),
        new THREE.MeshStandardMaterial({ color: 0x2e3236, roughness: 0.9 }));
      bed.position.set(0, 1.0, -L * 0.22); bed.castShadow = true; v.add(bed);
    }
    const wheelGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 12);
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.95 });
    for (const [wx, wz] of [[-W / 2, L * 0.32], [W / 2, L * 0.32], [-W / 2, -L * 0.32], [W / 2, -L * 0.32]]) {
      const wh = new THREE.Mesh(wheelGeo, wheelMat);
      wh.rotation.z = Math.PI / 2; wh.position.set(wx, 0.32, wz); wh.castShadow = true;
      v.add(wh);
    }
    v.position.set(x, 0, z); v.rotation.y = rotY;
    group.add(v);
    // oriented collider approx (axis aligned bounding box over rotated extent)
    const rad = Math.abs(Math.sin(rotY)) * L / 2 + Math.abs(Math.cos(rotY)) * W / 2;
    const rad2 = Math.abs(Math.cos(rotY)) * L / 2 + Math.abs(Math.sin(rotY)) * W / 2;
    addCollider(x, z, rad * 2 * 0.8, rad2 * 2 * 0.8);
    return v;
  }
  vehicle(8, -2.5, Math.PI / 2 + 0.12, 0x6e2b23, 'car');      // gas station area
  vehicle(-10, 3, Math.PI / 2 - 0.06, 0x33424c, 'car');     // road west
  vehicle(2.5, 14, 0.08, 0x5a5d3a, 'truck');                 // road south, truck bed loot
  vehicle(-24, 4, 0.4, 0x74542a, 'car');
  vehicle(20, 8, -0.9, 0x3d3d44, 'car');
  vehicle(-4, -18, 1.7, 0x5e3a2e, 'car');
  vehicle(30, -4, 0.2, 0x2e4a44, 'truck');
  vehicle(-16, -8, Math.PI / 2 + 0.3, 0x6b6535, 'car');

  // bus wreck
  function bus(x, z, rotY) {
    const b = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 9),
      new THREE.MeshStandardMaterial({ color: 0x8a7a2e, roughness: 0.8, metalness: 0.3 }));
    body.position.y = 1.5; body.castShadow = true; b.add(body);
    const win = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.8, 8.2),
      new THREE.MeshStandardMaterial({ color: 0x10151c, roughness: 0.25, metalness: 0.5 }));
    win.position.y = 2.0; b.add(win);
    b.position.set(x, 0, z); b.rotation.y = rotY; b.rotation.z = 0.06;
    group.add(b);
    addCollider(x, z, 3.2, 9.4);
  }
  bus(-8, 16, 0.25);

  // --- props: streetlights (emissive heads, few real point lights), barriers, debris, cacti ---
  const lampHeads = [];
  function streetlight(x, z, withLight) {
    const g = new THREE.Group();
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 5.2, 8),
      new THREE.MeshStandardMaterial({ color: 0x2c2f33, roughness: 0.7, metalness: 0.6 }));
    pole.position.y = 2.6; pole.castShadow = true; g.add(pole);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.08), pole.material);
    arm.position.set(0.7, 5.15, 0); g.add(arm);
    const headMat = new THREE.MeshBasicMaterial({ color: 0xffc46b });
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.22), headMat);
    head.position.set(1.4, 5.08, 0); g.add(head);
    lampHeads.push(headMat);
    if (withLight) {
      const pl = new THREE.PointLight(0xffb84d, 18, 22, 1.8);
      pl.position.set(x + 1.4, 4.9, z); scene.add(pl);
    }
    g.position.set(x, 0, z);
    group.add(g);
    addCollider(x, z, 0.4, 0.4);
  }
  streetlight(-12, -8, true); streetlight(12, 8, true);
  streetlight(-8, 12, false); streetlight(8, -12, false);
  streetlight(-20, 0, false); streetlight(20, 0, true);
  streetlight(0, -20, false); streetlight(0, 20, false);

  function barrier(x, z, rotY) {
    const b = new THREE.Group();
    const plank = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.5, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xb8622a, roughness: 0.9 }));
    plank.position.y = 0.85; plank.castShadow = true; b.add(plank);
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.9, 0.5),
        new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.8 }));
      leg.position.set(sx * 1.0, 0.45, 0); b.add(leg);
    }
    b.position.set(x, 0, z); b.rotation.y = rotY;
    group.add(b);
    addCollider(x, z, 2.4, 0.6);
  }
  barrier(6, -8, 0.2); barrier(-14, 10, -0.4); barrier(18, -16, 1.2); barrier(-6, -26, 0.7);

  function crate(x, z, s = 0.9, stackY = 0) {
    const c = new THREE.Mesh(new THREE.BoxGeometry(s, s, s),
      new THREE.MeshStandardMaterial({ color: 0x6b5233, roughness: 0.95 }));
    c.position.set(x, s / 2 + stackY, z); c.rotation.y = Math.random() * 0.6;
    c.castShadow = true; c.receiveShadow = true;
    group.add(c);
    if (!stackY) addCollider(x, z, s * 1.1, s * 1.1);
  }
  crate(6, -14); crate(7.1, -13.4); crate(6.4, -14.2, 0.7, 0.9);
  crate(-18, -22, 1.0); crate(24, 10); crate(-26, 6);
  crate(28, -38, 1.1); crate(29.2, -37.2, 0.8, 1.05);
  crate(-38, -12); crate(12, 26); crate(-34, 18); crate(34, 22);
  crate(-14, 30); crate(4, 36); crate(-30, -30); crate(30, -28);

  // debris piles & rubble
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x3d3833, roughness: 1 });
  for (let i = 0; i < 40; i++) {
    const s = 0.3 + Math.random() * 0.9;
    const r = new THREE.Mesh(new THREE.BoxGeometry(s, s * 0.6, s), rubbleMat);
    const a = Math.random() * Math.PI * 2, rad = 12 + Math.random() * 38;
    r.position.set(Math.cos(a) * rad, s * 0.25, Math.sin(a) * rad);
    r.rotation.set(Math.random() * 0.4, Math.random() * 3, Math.random() * 0.4);
    r.castShadow = true; r.receiveShadow = true;
    group.add(r);
  }

  // cacti + dead shrubs at edges
  const cactusMat = new THREE.MeshStandardMaterial({ color: 0x2e4a34, roughness: 0.95 });
  function cactus(x, z) {
    const c = new THREE.Group();
    const trunk = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 1.6, 4, 8), cactusMat);
    trunk.position.y = 1.1; trunk.castShadow = true; c.add(trunk);
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.6, 4, 8), cactusMat);
      arm.position.set(s * 0.42, 1.15, 0); arm.castShadow = true; c.add(arm);
    }
    c.position.set(x, 0, z);
    group.add(c);
  }
  cactus(-48, -18); cactus(48, 14); cactus(-20, 48); cactus(38, -46); cactus(-46, 34);

  // water tower silhouette (NW)
  const tower = new THREE.Group();
  const tank = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.2, 4.5, 12),
    new THREE.MeshStandardMaterial({ color: 0x4a4238, roughness: 0.9, metalness: 0.3 }));
  tank.position.y = 11; tank.castShadow = true; tower.add(tank);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(3.6, 1.8, 12),
    new THREE.MeshStandardMaterial({ color: 0x33291f, roughness: 1 }));
  roof.position.y = 14.1; tower.add(roof);
  for (const [lx, lz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 9, 6),
      new THREE.MeshStandardMaterial({ color: 0x3a3630, roughness: 0.8, metalness: 0.5 }));
    leg.position.set(lx, 4.5, lz); tower.add(leg);
  }
  tower.position.set(-38, 0, -12);
  group.add(tower);
  addCollider(-38, -12, 5, 5);

  // moon sprite in sky
  const moonTex = canvasTexture((ctx, w, h) => {
    const grad = ctx.createRadialGradient(128, 128, 10, 128, 128, 120);
    grad.addColorStop(0, 'rgba(230,238,255,1)');
    grad.addColorStop(0.35, 'rgba(190,205,240,0.95)');
    grad.addColorStop(0.5, 'rgba(150,170,220,0.25)');
    grad.addColorStop(1, 'rgba(150,170,220,0)');
    ctx.fillStyle = grad; ctx.fillRect(0, 0, w, h);
  });
  const moonSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: moonTex, transparent: true, depthWrite: false }));
  moonSprite.position.set(-120, 130, -160); moonSprite.scale.set(70, 70, 1);
  scene.add(moonSprite);

  // stars
  const starGeo = new THREE.BufferGeometry();
  const starPos = [];
  for (let i = 0; i < (quality === 'low' ? 300 : 900); i++) {
    const th = Math.random() * Math.PI * 2, ph = Math.random() * Math.PI * 0.42;
    const r = 320;
    starPos.push(Math.cos(th) * Math.cos(ph) * r, Math.sin(ph) * r + 20, Math.sin(th) * Math.cos(ph) * r);
  }
  starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
  const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0xaFC4e8, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.85 }));
  scene.add(stars);

  // --- loot markers: glowing crates + beacons at the 15 spots ---
  const lootMarkers = new Map();
  const lootColors = { ammo: 0xffb84d, health: 0x5ee08a, coins: 0xffd94d, stamina: 0x4dc3ff };
  for (const spot of LOOT_SPOTS) {
    const col = lootColors[spot.type] || 0xffd94d;
    const g = new THREE.Group();
    const crateM = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.55, 0.85),
      new THREE.MeshStandardMaterial({ color: 0x4a3a26, roughness: 0.9, emissive: col, emissiveIntensity: 0.25 }));
    crateM.position.y = 0.28; crateM.castShadow = true; g.add(crateM);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.9),
      new THREE.MeshStandardMaterial({ color: col, roughness: 0.5, emissive: col, emissiveIntensity: 0.7 }));
    lid.position.y = 0.59; g.add(lid);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 7, 12, 1, true),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
    beacon.position.y = 3.8; g.add(beacon);
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.1, 1.35, 24),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.55, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.04; g.add(ring);
    g.position.set(spot.x, 0, spot.z);
    group.add(g);
    lootMarkers.set(spot.id, { group: g, crate: crateM, lid, beacon, ring, spot, available: true });
  }

  // perimeter fence hint at bounds (posts + wire suggestion)
  const fenceMat = new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.8, metalness: 0.5 });
  for (let i = -WORLD_BOUNDS; i <= WORLD_BOUNDS; i += 5) {
    for (const [fx, fz] of [[i, -WORLD_BOUNDS], [i, WORLD_BOUNDS], [-WORLD_BOUNDS, i], [WORLD_BOUNDS, i]]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 6), fenceMat);
      post.position.set(fx, 1.1, fz); group.add(post);
    }
  }

  return { group, lootMarkers, lampHeads, colliders, moon, hemi, ambient: amb, streetLights, scene };
}

export function setLootMarkerState(markers, id, available) {
  const m = markers.get(id);
  if (!m) return;
  m.available = available;
  m.crate.visible = available;
  m.lid.visible = available;
  m.beacon.visible = available;
  m.ring.visible = available;
}

export function animateLootMarkers(markers, t) {
  for (const m of markers.values()) {
    if (!m.available) continue;
    m.beacon.rotation.y = t * 0.6;
    m.beacon.material.opacity = 0.12 + Math.sin(t * 2.2) * 0.05;
    const s = 1 + Math.sin(t * 3) * 0.05;
    m.ring.scale.set(s, s, 1);
    m.lid.position.y = 0.59 + Math.sin(t * 2) * 0.02;
  }
}

export function spawnPoints(count = 8) {
  const pts = [];
  const spots = [[-46, -46], [46, -46], [-46, 46], [46, 46], [0, -50], [0, 50], [-50, 0], [50, 0], [-32, -46], [32, 46]];
  for (let i = 0; i < count; i++) {
    const base = spots[i % spots.length];
    pts.push(new THREE.Vector3(base[0] + (Math.random() - 0.5) * 6, 0, base[1] + (Math.random() - 0.5) * 6));
  }
  return pts;
}

// Smooth synchronized lighting cycle. phase is normalized [0,1), one full day per cycleSeconds.
export function updateWorldLighting(world, elapsedSeconds, cycleSeconds = 240) {
  if (!world) return;
  const phase = ((elapsedSeconds / cycleSeconds) % 1 + 1) % 1;
  const daylight = THREE.MathUtils.clamp((Math.sin(phase * Math.PI * 2 - Math.PI / 2) + 0.12) / 1.12, 0, 1);
  const dusk = 1 - Math.abs(daylight * 2 - 1);
  world.moon.intensity = 0.18 + daylight * 1.55;
  world.moon.color.setRGB(0.72 + daylight * 0.25, 0.78 + daylight * 0.18, 1.0 - daylight * 0.12);
  world.hemi.intensity = 0.22 + daylight * 0.95;
  world.ambient.intensity = 0.16 + daylight * 0.58;
  const night = 1 - daylight;
  for (const lamp of world.streetLights) lamp.intensity = night * 2.1;
  const fogNight = new THREE.Color(0x101522), fogDay = new THREE.Color(0x9aa5a7);
  world.scene.fog.color.copy(fogNight).lerp(fogDay, daylight);
  world.scene.background.copy(fogNight).lerp(new THREE.Color(0x9aa5a7), daylight);
  world.scene.fog.density = 0.009 + night * 0.009;
}
