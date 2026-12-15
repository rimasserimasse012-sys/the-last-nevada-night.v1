// Boot + UI flow. The original bug: a static `import` of a module that
// failed made the page stick on INITIALIZING forever. Here the expensive
// Three.js-dependent modules load via dynamic import() with per-stage
// progress, a watchdog, and a readable error panel with retry. The menu
// is only shown after the engine actually initializes.
import { SURVIVORS, survivorById, WEAPONS, UPGRADES, upgradeCost, SETTINGS_DEFAULTS } from './data.js';

const $ = (id) => document.getElementById(id);
const diagnostics = [];
function logDiag(msg, detail) {
  diagnostics.push('[' + new Date().toISOString() + '] ' + msg + (detail ? ' — ' + detail : ''));
  console.log('[Nevada]', msg, detail || '');
}

function setProgress(pct, msg) {
  const bar = $('load-bar'), st = $('load-status');
  if (bar) bar.style.width = Math.round(pct) + '%';
  if (st && msg) st.textContent = msg;
  logDiag('progress ' + pct + '%', msg);
}

function showLoadError(title, detail) {
  const screen = $('loading-screen');
  const old = $('load-error'); if (old) old.remove();
  const box = document.createElement('div');
  box.id = 'load-error';
  box.innerHTML = '<b></b><div class="diag"></div>';
  box.querySelector('b').textContent = title;
  box.querySelector('.diag').textContent = (detail || '') + '\n\nDiagnostics:\n' + diagnostics.slice(-14).join('\n');
  const spin = screen.querySelector('.spinner'); if (spin) spin.style.display = 'none';
  const retry = document.createElement('button');
  retry.className = 'btn primary';
  retry.style.maxWidth = '320px'; retry.style.margin = '14px auto 0';
  retry.textContent = '↻ RETRY LOADING';
  retry.onclick = () => location.reload();
  box.appendChild(retry);
  const hint = document.createElement('p');
  hint.className = 'hint-text'; hint.style.textAlign = 'center'; hint.style.marginTop = '10px';
  hint.textContent = 'Tip: serve the game with the included server (npm start) or any static server — opening via file:// can block ES modules in some browsers.';
  box.appendChild(hint);
  screen.querySelector(':scope > div').appendChild(box);
  setProgress(100, 'FAILED TO INITIALIZE');
  const bar = $('load-bar'); if (bar) bar.style.background = '#d93a2b';
}

addEventListener('error', (e) => {
  if ($('loading-screen')?.classList.contains('hidden')) return;
  logDiag('window error', e.message || 'unknown');
});
addEventListener('unhandledrejection', (e) => {
  logDiag('unhandled rejection', String(e.reason?.message || e.reason));
});

// Watchdog: if boot exceeds the budget, fail loudly instead of spinning.
const BOOT_BUDGET_MS = 30000;
const bootTimer = setTimeout(() => {
  if (!$('loading-screen')?.classList.contains('hidden')) {
    showLoadError(
      'Initialization timed out after 30s.',
      'The game did not finish starting. This usually means a CDN (Three.js), a missing module, or a WebGL failure blocked startup. Check your connection, disable blockers for cdn.jsdelivr.net, then retry.'
    );
  }
}, BOOT_BUDGET_MS);

let settings = { ...SETTINGS_DEFAULTS };
try {
  const saved = JSON.parse(localStorage.getItem('nevada-settings') || 'null');
  if (saved) settings = { ...settings, ...saved };
} catch {}

function saveSettings() {
  try { localStorage.setItem('nevada-settings', JSON.stringify(settings)); } catch {}
}

async function boot() {
  setProgress(4, 'LOADING MODULES…');

  let THREE_names;
  try {
    THREE_names = await import('three');
  } catch (e) {
    throw new Error('Could not load Three.js from the CDN (https://cdn.jsdelivr.net/npm/three@0.160.0). Check your internet connection / ad-blocker, then retry. Detail: ' + (e?.message || e));
  }
  if (!THREE_names || !THREE_names.WebGLRenderer) throw new Error('Three.js loaded but WebGLRenderer is missing — the CDN response may be blocked or corrupted.');
  setProgress(14, 'THREE.JS READY…');

  let GameEngine, NetClient, audio;
  try {
    ({ GameEngine } = await import('./game.js'));
    ({ NetClient } = await import('./net.js'));
    ({ audio } = await import('./audio.js'));
  } catch (e) {
    throw new Error('A game module failed to load (missing file or syntax error). Detail: ' + (e?.message || e));
  }
  setProgress(22, 'MODULES LOADED…');
  audio.setSettings(settings);

  const engine = new GameEngine({
    wrap: $('gl-wrap'),
    settings,
    isMulti: false,
    net: null,
    onHUD: (h) => updateHUD(h),
    onMessage: (kind, payload) => handleGameMessage(kind, payload),
    onLootPrompt: (info) => updateLootPrompt(info),
    onEnd: (won, stats) => showEnd(won, stats),
  });
  window.__nevadaEngine = engine; // diagnostic handle (used by smoke tests)

  try {
    await engine.init((pct, msg) => setProgress(22 + pct * 0.68, msg));
  } catch (e) {
    throw new Error('3D initialization failed: ' + (e?.message || e));
  }
  setProgress(94, 'FINALIZING…');

  // ---- UI state ----
  const ui = {
    engine, audio, net: null, isMulti: false,
    nick: '', survivorId: SURVIVORS[0].id, pendingMode: null,
    roomCode: null, isHost: false, lobbyPlayers: [],
    hud: {}, paused: false, inGame: false, shopTab: 'weapons', settingsReturn: 'menu',
  };

  wireMenus(ui);
  buildCharacterGrid(ui);
  buildSettingsRows(ui);
  wireShop(ui);
  wireTouch(ui);
  wireNet(ui, NetClient);
  setProgress(100, 'READY');

  clearTimeout(bootTimer);
  $('loading-screen').classList.add('hidden');
  showScreen('menu-screen');
  menuToast('Welcome to Nevada. Choose SOLO or MULTIPLAYER when ready.');
  logDiag('boot complete — menu shown');

  // menu backdrop loop piggybacks on engine renderer
  let last = performance.now();
  const backdrop = (now) => {
    const dt = (now - last) / 1000; last = now;
    if (!ui.inGame && !$('loading-screen').classList.contains('hidden') === false) {}
    if (!ui.inGame) engine.menuBackdrop(dt, now / 1000);
    if (ui.inGame && engine.renderer && !engine.paused) { /* engine loop already RAFs */ }
    else if (engine.renderer && engine.scene && engine.camera) {
      try { engine.renderer.render(engine.scene, engine.camera); } catch {}
    }
    requestAnimationFrame(backdrop);
  };
  requestAnimationFrame(backdrop);
}

boot().catch((e) => {
  clearTimeout(bootTimer);
  console.error(e);
  showLoadError('THE LAST NIGHT could not start.', e?.message || String(e));
});

// ---------------- screens ----------------
const SCREENS = ['menu-screen', 'nick-screen', 'char-screen', 'mode-screen', 'join-screen', 'lobby-screen', 'settings-screen', 'credits-screen'];
function showScreen(id) {
  for (const s of SCREENS) $(s)?.classList.toggle('hidden', s !== id);
  if (id) $(id)?.classList.remove('hidden');
}
function hideAllScreens() { for (const s of SCREENS) $(s)?.classList.add('hidden'); }

let toastTimer = null;
function menuToast(msg, bad = false) {
  const el = $('menu-toast');
  el.textContent = msg;
  el.classList.toggle('bad', bad);
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 4200);
}
function announce(text) {
  const el = $('announce');
  el.textContent = text;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
}
function toast(msg, bad = false) {
  if (!window.__inGameUi) { menuToast(msg, bad); return; }
  const wrap = $('toasts');
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : '');
  t.textContent = msg;
  wrap.appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity 0.4s'; setTimeout(() => t.remove(), 420); }, 3400);
  while (wrap.children.length > 5) wrap.firstChild.remove();
}

function handleGameMessage(kind, payload) {
  if (kind === 'announce') announce(String(payload));
  else if (kind === 'toast') toast(String(payload));
  else if (kind === 'boss') { toast('⚠ ' + payload, true); }
  else if (kind === 'bossActive') { /* boss bar driven by HUD ticks */ }
  else if (kind === 'bossDown') { announce('BOSS DOWN'); toast('💀 ' + payload + ' eliminated.'); }
}

// ---------------- HUD ----------------
let lastHud = {};
function updateHUD(h) {
  if (!h) return;
  Object.assign(lastHud, h);
  const H = lastHud;
  if (H.hp !== undefined) {
    const frac = Math.max(0, Math.min(1, H.hp / (H.maxHp || 100)));
    $('hp-fill').style.width = (frac * 100) + '%';
    $('hp-fill').classList.toggle('low', frac < 0.3);
    $('hp-text').textContent = Math.max(0, H.hp) + ' HP';
  }
  if (H.stamina !== undefined) {
    const frac = Math.max(0, Math.min(1, H.stamina / (H.maxStam || 100)));
    $('stam-fill').style.width = (frac * 100) + '%';
    $('stam-text').textContent = 'STAMINA ' + Math.round(frac * 100) + '%';
  }
  if (H.coins !== undefined) $('hud-coins').textContent = H.coins;
  if (H.wave !== undefined) $('hud-wave').textContent = 'WAVE ' + H.wave;
  if (H.remaining !== undefined) $('hud-remaining').textContent = 'HOSTILES REMAINING: ' + H.remaining;
  if (H.weaponName) $('hud-weapon-name').textContent = H.weaponName;
  if (H.ammo !== undefined) $('hud-ammo').textContent = H.ammo;
  if (H.reserve !== undefined) $('hud-mag').textContent = H.reserve;
  $('hud-reload').classList.toggle('hidden', !H.reloading);
  $('downed-banner').classList.toggle('hidden', !H.downed);
  if (H.hurt) $('damage-vignette').classList.add('on'); else $('damage-vignette').classList.remove('on');
  if (H.downed) $('damage-vignette').classList.add('on');
  if (H.slots) {
    const wrap = $('hud-slots');
    wrap.innerHTML = '';
    for (const s of H.slots) {
      const d = document.createElement('div');
      d.className = 'wslot' + (s.owned ? ' owned' : '') + (s.active ? ' active' : '');
      d.textContent = s.owned ? (WEAPONS.findIndex(w => w.id === s.id) + 1) : '🔒';
      d.title = s.name + (s.owned ? '' : ' — ' + s.price + ' coins (B)');
      wrap.appendChild(d);
    }
  }
  if (H.boss) {
    $('boss-bar-wrap').classList.remove('hidden');
    $('boss-name').textContent = H.boss.name;
    $('boss-fill').style.width = (Math.max(0, Math.min(1, H.boss.frac)) * 100) + '%';
  } else $('boss-bar-wrap').classList.add('hidden');
  if (H.hitmarker && window.__nevadaEngine) {
    const hm = $('hitmarker');
    hm.className = H.hitmarker === 'headshot' ? 'headshot show' : 'show';
    clearTimeout(hm._t);
    hm._t = setTimeout(() => hm.classList.remove('show', 'headshot'), 140);
  }
  // teammates chips (multiplayer)
  if (H.teammates) renderTeammates(H.teammates, !!H.partyHost);
  // shop coin mirrors
  const sc = $('shop-coins'); if (sc && H.coins !== undefined) sc.textContent = H.coins;
}

function renderTeammates(list, canKick = false) {
  const wrap = $('teammates');
  wrap.innerHTML = '';
  for (const t of list) {
    const d = document.createElement('div');
    d.className = 'teammate-chip' + (t.downed ? ' downed' : '');
    const frac = Math.max(0, Math.min(1, (t.hp || 0) / (t.maxHp || 100)));
    d.innerHTML = '<div class="teammate-line"><span class="teammate-name"></span></div><div class="tbar"><div></div></div>';
    d.querySelector('.teammate-name').textContent = t.nick + (t.downed ? ' — DOWN' : ' · ' + Math.ceil(t.hp || 0) + ' HP');
    d.children[1].firstChild.style.width = (frac * 100) + '%';
    if (canKick && t.id) {
      const kick = document.createElement('button');
      kick.className = 'teammate-kick'; kick.type = 'button'; kick.textContent = 'KICK'; kick.title = 'Remove this player from the party';
      kick.addEventListener('click', () => { if (window.__nevadaNet) window.__nevadaNet.emit('kickPlayer', { targetId: t.id }); });
      d.querySelector('.teammate-line').appendChild(kick);
    }
    wrap.appendChild(d);
  }
}

function updateLootPrompt(info) {
  const el = $('loot-prompt');
  const tLoot = $('t-loot');
  if (!info) { el.classList.add('hidden'); return; }
  const spot = info.spot;
  const isTouch = document.body.classList.contains('touch-mode');
  el.innerHTML = (isTouch ? 'Tap LOOT' : 'Press <span class="kbd">E</span>') + ' — ' + spot.name;
  el.classList.remove('hidden');
}

function showEnd(won, stats) {
  window.__inGameUi = false;
  $('hud').classList.add('hidden');
  $('touch-ui').classList.add('hidden');
  document.body.classList.remove('in-game');
  document.exitPointerLock?.();
  const eng = window.__nevadaEngine;
  eng?.stopRun(false);
  $('end-title').innerHTML = won ? 'YOU <span class="accent">SURVIVED</span>' : 'YOU <span class="accent">DIED</span>';
  $('end-sub').textContent = won ? 'Dawn breaks over Nevada. You held the line through all 30 waves.' : 'Nevada claims another survivor on wave ' + stats.wave + '.';
  const rows = [
    ['Waves reached', stats.wave],
    ['Zombies killed', stats.kills],
    ['Coins earned', stats.coinsEarned],
    ['Coins held', stats.coins],
    ['Shots fired', stats.shots],
    ['Hits', stats.hits],
    ['Accuracy', (stats.accuracy ?? 0) + '%'],
  ];
  $('end-stats').innerHTML = rows.map(([k, v]) => '<tr><td>' + k + '</td><td>' + v + '</td></tr>').join('');
  $('end-screen').classList.remove('hidden');
}

// ---------------- character select ----------------
function buildCharacterGrid(ui) {
  const grid = $('char-grid');
  grid.innerHTML = '';
  for (const s of SURVIVORS) {
    const card = document.createElement('div');
    card.className = 'char-card' + (s.id === ui.survivorId ? ' selected' : '');
    card.innerHTML = '<div class="char-avatar"></div><div class="char-name"></div><div class="char-role"></div>';
    const av = card.children[0];
    av.style.background = '#' + s.color.toString(16).padStart(6, '0');
    av.style.borderColor = '#' + s.accent.toString(16).padStart(6, '0');
    av.textContent = s.name.split(/\s+/).map(part => part[0]).join('').slice(0,2).toUpperCase();
    av.style.color = '#f5eee1';
    av.style.boxShadow = 'inset 0 0 18px #' + s.accent.toString(16).padStart(6, '0');
    card.children[1].textContent = s.name;
    card.children[2].textContent = s.role;
    card.onclick = () => {
      ui.survivorId = s.id;
      ui.audio.uiClick();
      document.querySelectorAll('.char-card').forEach(c => c.classList.remove('selected'));
      card.classList.add('selected');
      renderCharDetail(ui);
    };
    grid.appendChild(card);
  }
  renderCharDetail(ui);
}

function renderCharDetail(ui) {
  const s = survivorById(ui.survivorId);
  const bar = (label, val, max) => {
    const pct = Math.min(100, Math.round(val / max * 100));
    return '<div class="stat-row"><span style="width:74px">' + label + '</span><div class="stat-bar"><div style="width:' + pct + '%"></div></div><b style="color:#e8e4da">' + val + '</b></div>';
  };
  $('char-detail').innerHTML =
    '<b style="font-size:16px">' + s.name + '</b> <span style="color:#9aa3ad">· ' + s.role + '</span><br>' +
    '<span style="color:#cfc9ba">' + s.desc + '</span>' +
    bar('Health', s.hp, 160) + bar('Speed', Math.round(s.speed * 100), 130) + bar('Stamina', s.stamina, 140);
}

// ---------------- settings ----------------
function buildSettingsRows(ui) {
  const wrap = $('settings-rows');
  wrap.innerHTML = '';
  const rows = [
    { key: 'masterVolume', label: 'Master Volume', type: 'range', min: 0, max: 1, step: 0.05 },
    { key: 'sfxVolume', label: 'Effects Volume', type: 'range', min: 0, max: 1, step: 0.05 },
    { key: 'musicVolume', label: 'Music Volume', type: 'range', min: 0, max: 1, step: 0.05 },
    { key: 'muted', label: 'Mute All Audio', type: 'checkbox' },
    { key: 'sensitivity', label: 'Mouse Sensitivity', type: 'range', min: 0.4, max: 2.2, step: 0.05 },
    { key: 'invertY', label: 'Invert Y Axis', type: 'checkbox' },
    { key: 'cameraShake', label: 'Camera Shake', type: 'range', min: 0, max: 2, step: 0.1 },
    { key: 'fov', label: 'Field of View', type: 'range', min: 60, max: 100, step: 1 },
    { key: 'quality', label: 'Graphics Quality', type: 'select', options: ['low', 'medium', 'high'], hint: 'Applies on next launch.' },
    { key: 'showDamageNumbers', label: 'Hitmarkers', type: 'checkbox' },
  ];
  for (const r of rows) {
    const div = document.createElement('div');
    div.className = 'setting-row';
    const left = document.createElement('label');
    left.innerHTML = r.label + (r.hint ? '<small>' + r.hint + '</small>' : '');
    div.appendChild(left);
    const holder = document.createElement('div');
    holder.style.display = 'flex'; holder.style.alignItems = 'center'; holder.style.gap = '8px';
    let input;
    if (r.type === 'range') {
      input = document.createElement('input');
      input.type = 'range'; input.min = r.min; input.max = r.max; input.step = r.step; input.value = settings[r.key];
      const val = document.createElement('span');
      val.className = 'setting-val';
      val.textContent = r.step < 1 ? Math.round(Number(input.value) * 100) + '%' : input.value;
      input.oninput = () => {
        settings[r.key] = Number(input.value);
        val.textContent = r.step < 1 ? Math.round(Number(input.value) * 100) + '%' : input.value;
        applySettingsLive(ui);
      };
      holder.appendChild(input); holder.appendChild(val);
    } else if (r.type === 'checkbox') {
      input = document.createElement('input');
      input.type = 'checkbox'; input.checked = !!settings[r.key];
      input.onchange = () => { settings[r.key] = input.checked; applySettingsLive(ui); };
      holder.appendChild(input);
    } else if (r.type === 'select') {
      input = document.createElement('select');
      for (const o of r.options) {
        const opt = document.createElement('option');
        opt.value = o; opt.textContent = o.toUpperCase();
        if (settings[r.key] === o) opt.selected = true;
        input.appendChild(opt);
      }
      input.onchange = () => { settings[r.key] = input.value; saveSettings(); renderSettingsNote(); };
      holder.appendChild(input);
    }
    div.appendChild(holder);
    wrap.appendChild(div);
  }
}
function renderSettingsNote() { /* quality needs reload; rows already say so */ }
function applySettingsLive(ui) {
  saveSettings();
  ui.audio.setSettings(settings);
  const eng = ui.engine;
  eng.settings = settings;
  if (eng.camera) {
    eng.camera.fov = settings.fov || 75;
    eng.camera.updateProjectionMatrix();
  }
}

// ---------------- shop ----------------
function wireShop(ui) {
  const render = () => {
    $('shop-title').textContent = ui.shopTab === 'weapons' ? 'WEAPON SHOP' : 'UPGRADES';
    $('tab-weapons').classList.toggle('active', ui.shopTab === 'weapons');
    $('tab-upgrades').classList.toggle('active', ui.shopTab === 'upgrades');
    const list = $('shop-list');
    list.innerHTML = '';
    $('shop-error').textContent = '';
    $('shop-coins').textContent = ui.engine.player?.coins ?? lastHud.coins ?? 0;
    const p = ui.engine.player;
    if (ui.shopTab === 'weapons') {
      for (const w of WEAPONS) {
        const owned = p?.weapons.includes(w.id);
        const active = p?.current === w.id;
        const item = document.createElement('div');
        item.className = 'shop-item' + (owned ? ' owned' : '');
        item.innerHTML = '<h4></h4><p></p><button class="btn"></button>';
        item.querySelector('h4').textContent = (WEAPONS.indexOf(w) + 1) + ' · ' + w.name;
        item.querySelector('p').textContent = w.desc + ' · Damage ' + w.damage + (w.pellets > 1 ? '×' + w.pellets : '') + ' · Mag ' + w.mag;
        const btn = item.querySelector('button');
        if (owned) { btn.textContent = active ? 'EQUIPPED ✓' : 'EQUIP'; btn.className = 'btn gold'; }
        else { btn.textContent = 'BUY — ' + w.price + ' COINS'; btn.className = 'btn primary'; btn.disabled = ((p?.coins ?? 0) < w.price) && !ui.isMulti; }
        btn.onclick = () => {
          const res = ui.engine.buyWeapon(w.id);
          if (!res.ok) { $('shop-error').textContent = res.error; ui.audio.error(); }
          else { if (res.pending) toast('Purchase sent to server…'); else toast('🔫 ' + w.name + ' acquired.'); render(); }
        };
        list.appendChild(item);
      }
    } else {
      for (const u of UPGRADES) {
        const lvl = p?.upg[u.id] || 0;
        const maxed = lvl >= u.max;
        const cost = maxed ? 0 : upgradeCost(u, lvl);
        const item = document.createElement('div');
        item.className = 'shop-item' + (maxed ? ' owned' : '');
        item.innerHTML = '<h4></h4><p></p><div class="lvl-pips"></div><button class="btn"></button>';
        item.querySelector('h4').textContent = u.name;
        item.querySelector('p').textContent = u.desc;
        item.querySelector('.lvl-pips').textContent = '●'.repeat(lvl) + '○'.repeat(u.max - lvl) + '  Lv ' + lvl + '/' + u.max;
        const btn = item.querySelector('button');
        if (maxed) { btn.textContent = 'MAX LEVEL ✓'; btn.className = 'btn gold'; btn.disabled = true; }
        else { btn.textContent = 'UPGRADE — ' + cost + ' COINS'; btn.className = 'btn primary'; btn.disabled = ((p?.coins ?? 0) < cost) && !ui.isMulti; }
        btn.onclick = () => {
          const res = ui.engine.buyUpgrade(u.id);
          if (!res.ok) { $('shop-error').textContent = res.error; ui.audio.error(); }
          else { if (res.pending) toast('Upgrade sent to server…'); else toast('🛠️ ' + u.name + ' upgraded.'); render(); }
        };
        list.appendChild(item);
      }
    }
  };
  ui.renderShop = render;
  $('tab-weapons').onclick = () => { ui.shopTab = 'weapons'; ui.audio.uiClick(); render(); };
  $('tab-upgrades').onclick = () => { ui.shopTab = 'upgrades'; ui.audio.uiClick(); render(); };
  $('btn-shop-close').onclick = () => closeShop(ui);
}

function openShop(ui, tab) {
  if (!ui.inGame) return;
  ui.shopTab = tab || 'weapons';
  ui.engine.setPaused(true);
  document.exitPointerLock?.();
  $('shop-screen').classList.remove('hidden');
  ui.renderShop?.();
}
function closeShop(ui) {
  $('shop-screen').classList.add('hidden');
  if (ui.inGame && !ui.pausedByPause) { ui.engine.setPaused(false); ui.engine.lockPointer(); }
}

// ---------------- touch ----------------
function wireTouch(ui) {
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (isTouch) document.body.classList.add('touch-mode');
  const eng = ui.engine;
  eng._touchMode = isTouch;

  // joystick
  const base = $('joy-base'), knob = $('joy-knob');
  let joyId = null;
  const joyCenter = () => { const r = base.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, rad: r.width / 2 }; };
  base.addEventListener('touchstart', (e) => { e.preventDefault(); joyId = e.changedTouches[0].identifier; }, { passive: false });
  addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        const c = joyCenter();
        let dx = (t.clientX - c.x) / c.rad, dy = (t.clientY - c.y) / c.rad;
        const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
        knob.style.transform = `translate(calc(-50% + ${dx * 34}px), calc(-50% + ${dy * 34}px))`;
        eng.setTouchMove(dx, dy);
      } else if (lookId === t.identifier) {
        eng.addTouchLook(t.clientX - lookLast.x, t.clientY - lookLast.y);
        lookLast = { x: t.clientX, y: t.clientY };
      }
    }
  }, { passive: true });
  addEventListener('touchend', (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        joyId = null; knob.style.transform = 'translate(-50%, -50%)'; eng.setTouchMove(0, 0);
      }
      if (t.identifier === lookId) lookId = null;
    }
  });

  // look area (right side, excluding buttons)
  const look = $('touch-look');
  let lookId = null, lookLast = { x: 0, y: 0 };
  look.addEventListener('touchstart', (e) => {
    const t = e.changedTouches[0];
    lookId = t.identifier; lookLast = { x: t.clientX, y: t.clientY };
  }, { passive: true });

  const bindHold = (id, down, up) => {
    const el = $(id);
    el.addEventListener('touchstart', (e) => { e.preventDefault(); down(); }, { passive: false });
    el.addEventListener('touchend', (e) => { e.preventDefault(); up?.(); }, { passive: false });
  };
  bindHold('t-fire', () => eng.setTouchFire(true), () => eng.setTouchFire(false));
  bindHold('t-jump', () => eng.jump());
  bindHold('t-reload', () => eng.startReload());
  bindHold('t-loot', () => eng.tryLoot());
  $('t-camera').addEventListener('click', () => eng.toggleCameraMode());
  bindHold('t-sprint', () => { eng.setTouchSprint(true); $('t-sprint').classList.add('on'); }, () => { eng.setTouchSprint(false); $('t-sprint').classList.remove('on'); });

  // touch weapon shortcuts
  const tw = $('touch-weapons');
  for (let i = 0; i < 5; i++) {
    const b = document.createElement('button');
    b.textContent = String(i + 1);
    b.onclick = () => eng.equipWeapon(WEAPONS[i].id);
    tw.appendChild(b);
  }
}

function syncTouchWeapons(ui) {
  const btns = $('touch-weapons').children;
  const owned = ui.engine.player?.weapons || [];
  const cur = ui.engine.player?.current;
  for (let i = 0; i < btns.length; i++) {
    btns[i].classList.toggle('owned', owned.includes(WEAPONS[i].id));
    btns[i].classList.toggle('active', cur === WEAPONS[i].id);
  }
}

// Safe text-only party chat rendering.
function appendChatMessage(nick, message, own = false, system = false) {
  const log = $('chat-log'); if (!log) return;
  const row = document.createElement('div'); row.className = 'chat-line' + (system ? ' system' : '');
  if (!system) { const name = document.createElement('span'); name.className = 'chat-name'; name.textContent = (own ? 'YOU' : nick) + ':'; row.appendChild(name); }
  const body = document.createElement('span'); body.textContent = message; row.appendChild(body);
  log.appendChild(row); while (log.children.length > 7) log.firstElementChild.remove();
}

// ---------------- net ----------------
function wireNet(ui, NetClient) {
  ui.net = new NetClient();
  const net = ui.net;
  window.__nevadaNet = net;
  net.on('connect', (d) => { logDiag('net connected', d.transport); });
  net.on('disconnect', () => {
    if (ui.inGame && ui.isMulti) menuToast('Connection lost. Reconnecting is not automatic — quit to menu and rejoin.', true);
  });
  net.on('welcome', (d) => { net.id = d.id; });
  net.on('errorMessage', (d) => {
    clearTimeout(ui.partyCreateTimer);
    const msg = d.message || 'Server error';
    if (!$('join-screen').classList.contains('hidden')) $('join-error').textContent = msg;
    else if (!$('lobby-screen').classList.contains('hidden')) $('lobby-error').textContent = msg;
    else if (!$('shop-screen').classList.contains('hidden')) $('shop-error').textContent = msg;
    else toast(msg, true);
    ui.audio.error();
  });
  net.on('roomCreated', (d) => {
    clearTimeout(ui.partyCreateTimer);
    ui.roomCode = d.code; ui.isHost = true;
    $('lobby-code').textContent = d.code;
    $('lobby-note').textContent = 'You are the HOST. Press START when your squad is ready.';
    $('btn-lobby-start').disabled = false;
    toast('Party created: ' + d.code);
  });
  net.on('roomJoined', (d) => {
    ui.roomCode = d.code; ui.isHost = !!d.isHost;
    $('lobby-code').textContent = d.code;
    $('lobby-note').textContent = d.isHost ? 'You are the HOST.' : 'Waiting for the host to start the game.';
    $('btn-lobby-start').disabled = !d.isHost;
  });
  net.on('lobby', (d) => {
    clearTimeout(ui.partyCreateTimer);
    ui.lobbyPlayers = d.players || [];
    $('lobby-code').textContent = d.code || ui.roomCode || '······';
    ui.isHost = d.players?.some(p => p.id === net.id && p.isHost);
    $('btn-lobby-start').disabled = !ui.isHost;
    $('lobby-note').textContent = ui.isHost ? 'You are the HOST. Press START when ready.' : 'Waiting for the host to start…';
    renderLobbyPlayers(ui);
    showScreen('lobby-screen');
  });
  net.on('gameStarted', (d) => {
    ui.isMulti = true;
    startGameEntered(ui, { multiplayer: true, roomCode: d.code, players: d.players || [], startedAt: d.startedAt || null });
  });
  net.on('playerJoined', (d) => { toast((d.nick || 'Survivor') + ' joined the party.'); });
  net.on('chatMessage', (d) => appendChatMessage(d.nick || 'Survivor', d.message || '', d.id === net.id));
  net.on('playerLeft', (d) => {
    ui.engine.removeRemote(d.id);
    toast((d.nick || 'A survivor') + ' left the party.');
  });
  net.on('hostChanged', (d) => {
    ui.isHost = d.newHostId === net.id;
    if (ui.engine) ui.engine.isHost = ui.isHost;
    if (ui.engine?.remotes) updateHUD({ teammates: [...ui.engine.remotes.entries()].map(([id, r]) => ({ id, nick: r.nick, downed: r.downed, hp: r.hp || 0, maxHp: r.maxHp || 100 })), partyHost: ui.isHost });
    $('btn-lobby-start').disabled = !ui.isHost;
    toast(ui.isHost ? '👑 You are now the host.' : 'Host transferred to ' + (d.newHostNick || 'another survivor') + '.');
  });
  net.on('partyClosed', () => {
    toast('The party was closed.', true);
    quitToMenu(ui);
  });
  net.on('playerMoved', (d) => {
    if (!d.id || d.id === net.id) return;
    ui.engine.upsertRemote(d.id, d);
  });
  net.on('playerState', (d) => {
    // authoritative profile-ish state for HUD teammates + remote downed flags
    if (d.id === net.id) {
      if (d.profile) ui.engine.applyServerProfile(d.profile);
    } else {
      ui.engine.upsertRemote(d.id, d);
      const r = ui.engine.remotes.get(d.id);
      if (r) r.downed = !!d.downed;
    }
    if (d.players) updateHUD({ teammates: d.players.filter(p => p.id !== net.id), partyHost: ui.isHost });
  });
  net.on('playerShot', (d) => {
    if (d.id === net.id) return;
    // tracer flash: brief remote attack pose
    const r = ui.engine.remotes.get(d.id);
    if (r) { r.shotT = 0.24; ui.engine._setRemoteWeapon(r, d.weaponId || r.weaponId); }
  });
  net.on('playerDowned', (d) => {
    if (d.id === net.id) { updateHUD({ downed: true }); announce('YOU ARE DOWN — WAIT FOR REVIVE'); }
    else { const r = ui.engine.remotes.get(d.id); if (r) r.downed = true; toast((d.nick || 'Teammate') + ' is down! Get close and hold N for 5 seconds.'); }
  });
  net.on('kickedFromParty', (d) => {
    toast('You were removed from the party by the host.', true);
    quitToMenu(ui);
  });
  net.on('playerRevived', (d) => {
    if (d.id === net.id) { ui.engine.reviveLocal(); toast('💚 You were revived!'); }
    else { const r = ui.engine.remotes.get(d.id); if (r) r.downed = false; toast((d.nick || 'Teammate') + ' was revived.'); }
  });
  net.on('playerDied', (d) => {
    if (d.id === net.id) { showEnd(false, ui.engine._endStats()); }
  });
  net.on('zombieSpawned', (d) => ui.engine.remoteSpawnZombie(d));
  net.on('zombieHit', (d) => {
    // another player's confirmed hit — mirror damage locally (host clamps)
    const z = ui.engine.zombies.get(d.zombieId);
    if (z && !z.dead) {
      z.hp = d.hp !== undefined ? d.hp : z.hp - d.damage;
      if (z.hp <= 0) ui.engine._killZombie(z, d.weaponId || 'pistol');
      else { const { triggerHurt } = window.__zombieHurt || {}; }
    }
  });
  net.on('zombieDied', (d) => {
    const z = ui.engine.zombies.get(d.zombieId);
    if (z && !z.dead) ui.engine._killZombie(z, d.weaponId || 'pistol');
  });
  net.on('lootTaken', (d) => {
    const st = ui.engine.lootState.get(d.lootId);
    if (st) { st.available = false; }
    const { setLootMarkerState } = window.__lootApi || {};
    // engine respawn handled locally for solo; for multi server drives respawn events
    import('./world.js').then(m => m.setLootMarkerState(ui.engine.world.lootMarkers, d.lootId, false)).catch(() => {});
    if (d.playerId === net.id) {
      if (d.reward) toast('Looted: ' + d.reward.label + ' — ' + d.reward.detail);
      if (d.profile) ui.engine.applyServerProfile(d.profile);
    } else if (d.nick) toast(d.nick + ' looted a cache.');
  });
  net.on('lootRespawned', (d) => {
    const st = ui.engine.lootState.get(d.lootId);
    if (st) st.available = true;
    import('./world.js').then(m => m.setLootMarkerState(ui.engine.world.lootMarkers, d.lootId, true)).catch(() => {});
  });
  net.on('shopResult', (d) => {
    if (d.profile) ui.engine.applyServerProfile(d.profile);
    if (d.ok) { ui.audio.buy(); toast(d.message || 'Purchase complete.'); }
    else { $('shop-error').textContent = d.error || 'Purchase failed.'; ui.audio.error(); }
    ui.renderShop?.();
  });
  net.on('waveUpdate', (d) => {
    announce('WAVE ' + d.wave);
    updateHUD({ wave: d.wave, remaining: d.remaining });
    toast('Hostiles remaining: ' + d.remaining);
  });
  net.on('bossUpdate', (d) => {
    updateHUD({ boss: d.name ? { name: d.name, frac: d.frac } : null });
  });
}

function renderLobbyPlayers(ui) {
  const wrap = $('lobby-players');
  wrap.innerHTML = '';
  for (const p of ui.lobbyPlayers) {
    const s = survivorById(p.survivorId);
    const d = document.createElement('div');
    d.className = 'lobby-player';
    d.innerHTML = '<span></span><span class="char-tag"></span>';
    d.children[0].textContent = (p.isHost ? '👑 ' : '') + p.nick + (p.id === ui.net.id ? ' (you)' : '');
    d.children[1].textContent = s.name + (p.isHost ? ' · HOST' : '');
    wrap.appendChild(d);
  }
}

// ---------------- menu wiring ----------------
function wireMenus(ui) {
  $('btn-solo').onclick = () => { ui.audio.ensure(); ui.audio.uiClick(); ui.pendingMode = 'solo'; enterNick(ui); };
  $('btn-multi').onclick = () => { ui.audio.ensure(); ui.audio.uiClick(); ui.pendingMode = 'multi'; if (!ui.nick) enterNick(ui); else showScreen('char-screen'); };
  $('btn-join-direct').onclick = () => { ui.audio.ensure(); ui.audio.uiClick(); ui.pendingMode = 'join'; if (!ui.nick) enterNick(ui); else showScreen('char-screen'); };
  $('btn-settings').onclick = () => { ui.audio.ensure(); ui.audio.uiClick(); ui.settingsReturn = ui.inGame && ui.paused ? 'pause' : 'menu'; showScreen('settings-screen'); };
  $('btn-credits-back').onclick = () => { ui.audio.uiClick(); showScreen('menu-screen'); };

  $('btn-nick-back').onclick = () => { ui.audio.uiClick(); showScreen(ui.pendingMode === 'multi' ? 'mode-screen' : 'menu-screen'); };
  $('btn-nick-next').onclick = () => {
    const nick = $('nick-input').value.trim();
    if (nick.length < 2 || nick.length > 16) { $('nick-error').textContent = 'Nickname must be 2–16 characters.'; ui.audio.error(); return; }
    if (!/^[A-Za-z0-9 _-]+$/.test(nick)) { $('nick-error').textContent = 'Letters, numbers, spaces, _ and - only.'; ui.audio.error(); return; }
    $('nick-error').textContent = '';
    ui.nick = nick;
    ui.settingsReturn = 'menu';
    showScreen('char-screen');
  };
  $('nick-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-nick-next').click(); });

  $('btn-char-back').onclick = () => { ui.audio.uiClick(); if (ui.inGame === false && ui.roomCode) showScreen('lobby-screen'); else if (ui.nick) showScreen(ui.pendingMode === 'multi' ? 'mode-screen' : 'nick-screen'); else showScreen('menu-screen'); };
  $('btn-char-confirm').onclick = () => {
    ui.audio.uiClick();
    if (ui.roomCode && !ui.inGame) {
      ui.net.emit('setSurvivor', { survivorId: ui.survivorId });
      showScreen('lobby-screen');
      toast('Survivor updated in lobby.');
      return;
    }
    if (ui.pendingMode === 'multi') { showScreen('mode-screen'); return; }
    if (ui.pendingMode === 'join') { showScreen('join-screen'); return; }
    if (!ui.nick) { enterNick(ui); return; }
    startSolo(ui);
  };

  $('btn-mode-back').onclick = () => { ui.audio.uiClick(); showScreen('menu-screen'); };
  $('btn-mode-solo').onclick = () => { ui.audio.uiClick(); ui.pendingMode = 'solo'; enterNick(ui); };
  $('btn-mode-create').onclick = async () => {
    ui.audio.uiClick();
    if (!ui.nick) { enterNick(ui); return; }
    $('lobby-error').textContent = '';
    $('lobby-note').textContent = 'Connecting to party server…';
    showScreen('lobby-screen');
    const transport = await ensureNetConnected(ui);
    if (!transport || !ui.net.connected) {
      $('lobby-code').textContent = '------';
      $('lobby-note').textContent = 'Party server unavailable.';
      $('lobby-error').textContent = 'Could not connect. Check that the game server is running, then try again.';
      return;
    }
    $('lobby-code').textContent = '······';
    $('lobby-note').textContent = 'Creating party…';
    ui.net.emit('createRoom', { nick: ui.nick, survivorId: ui.survivorId });
    clearTimeout(ui.partyCreateTimer);
    ui.partyCreateTimer = setTimeout(() => {
      if (!ui.roomCode && !$('lobby-screen').classList.contains('hidden')) {
        $('lobby-note').textContent = 'The server did not confirm party creation.';
        $('lobby-error').textContent = 'No response from the server. Refresh the game and check the server logs.';
      }
    }, 10000);
  };
  $('btn-mode-join').onclick = () => { ui.audio.uiClick(); if (!ui.nick) { enterNick(ui); return; } showScreen('join-screen'); };

  $('btn-join-back').onclick = () => { ui.audio.uiClick(); showScreen('mode-screen'); };
  $('btn-join-go').onclick = async () => {
    const code = $('join-code').value.trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) { $('join-error').textContent = 'Enter a 6-character room code.'; ui.audio.error(); return; }
    $('join-error').textContent = '';
    await ensureNetConnected(ui);
    ui.net.emit('joinRoom', { code, nick: ui.nick || 'Survivor', survivorId: ui.survivorId });
  };
  $('join-code').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('btn-join-go').click(); });
  $('join-code').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

  $('btn-copy-code').onclick = async () => {
    const code = $('lobby-code').textContent;
    try { await navigator.clipboard.writeText(code); toast('Code copied: ' + code); }
    catch { toast('Room code: ' + code); }
  };
  $('btn-lobby-leave').onclick = () => { ui.audio.uiClick(); ui.net.emit('leaveRoom', {}); quitToMenu(ui); };
  $('btn-lobby-char').onclick = () => { ui.audio.uiClick(); showScreen('char-screen'); };
  $('btn-lobby-start').onclick = () => {
    if (!ui.isHost) { $('lobby-error').textContent = 'Only the host can start.'; return; }
    ui.net.emit('startGame', {});
  };

  $('btn-settings-close').onclick = () => { ui.audio.uiClick(); if (ui.settingsReturn === 'pause' && ui.paused) { showScreen(null); $('pause-screen').classList.remove('hidden'); } else showScreen('menu-screen'); };
  $('btn-settings-defaults').onclick = () => {
    settings = { ...SETTINGS_DEFAULTS };
    saveSettings(); ui.audio.setSettings(settings);
    buildSettingsRows(ui);
    toast('Settings restored to defaults. (Quality applies on next launch.)');
  };

  $('btn-resume').onclick = () => resumeGame(ui);
  $('btn-pause-settings').onclick = () => { ui.settingsReturn = 'pause'; ui.audio.uiClick(); showScreen('settings-screen'); };
  $('btn-pause-shop').onclick = () => { $('pause-screen').classList.add('hidden'); openShop(ui, 'weapons'); };
  $('btn-quit').onclick = () => { ui.audio.uiClick(); if (ui.isMulti) ui.net.emit('leaveRoom', {}); quitToMenu(ui); };
  $('btn-end-menu').onclick = () => { ui.audio.uiClick(); quitToMenu(ui); };

  const chatInput = $('chat-input');
  if (chatInput) {
    chatInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const message = chatInput.value.trim(); chatInput.value = '';
        if (!message) return;
        if (!ui.isMulti || !ui.net?.connected) { appendChatMessage('SYSTEM', 'Party chat requires an active multiplayer party.', false, true); return; }
        ui.net.emit('chatMessage', { message });
      }
      if (e.key === 'Escape') { chatInput.blur(); ui.engine.lockPointer(); }
    });
    chatInput.addEventListener('focus', () => document.exitPointerLock?.());
    chatInput.addEventListener('blur', () => { if (ui.inGame && !ui.paused && !document.body.classList.contains('touch-mode')) setTimeout(() => ui.engine.lockPointer(), 120); });
  }

  // in-game keys: Esc pause, B shop, U upgrades (shop close handled by buttons)
  let escArmedAt = 0;
  addEventListener('keydown', (e) => {
    if (!ui.inGame) return;
    syncTouchWeapons(ui);
    if (e.code === 'Escape') {
      // pointer lock exit also fires Escape-ish; use pointerlockchange too. Delay to avoid double-toggle.
      const now = performance.now();
      if (now - escArmedAt < 250 || ui.justResumedAt && now - ui.justResumedAt < 400) return;
      escArmedAt = now;
      if (ui.paused) resumeGame(ui);
      else pauseGame(ui);
    }
    if (e.code === 'KeyB' && !ui.paused) { if ($('shop-screen').classList.contains('hidden')) openShop(ui, 'weapons'); else closeShop(ui); }
    if (e.code === 'KeyU' && !ui.paused) { if ($('shop-screen').classList.contains('hidden')) openShop(ui, 'upgrades'); else closeShop(ui); }
  });

  document.addEventListener('pointerlockchange', () => {
    if (!ui.inGame || ui.paused) return;
    if (document.activeElement === $('chat-input')) return;
    if (!document.pointerLockElement && !document.body.classList.contains('touch-mode') && !$('shop-screen').classList.contains('hidden') === false) return;
    if (!document.pointerLockElement && !document.body.classList.contains('touch-mode')) {
      // Esc pressed to exit lock while playing = pause (unless shop just opened)
      if ($('shop-screen').classList.contains('hidden') && !$('end-screen').classList.contains('hidden') === false) {}
      if ($('shop-screen').classList.contains('hidden')) pauseGame(ui);
    }
  });

  // click canvas to re-lock when playing & unlocked & not paused
  $('gl-wrap').addEventListener('click', () => {
    if (ui.inGame && !ui.paused && !document.body.classList.contains('touch-mode')) ui.engine.lockPointer();
  });
}

function enterNick(ui) {
  $('nick-input').value = ui.nick || '';
  $('nick-error').textContent = '';
  showScreen('nick-screen');
  setTimeout(() => $('nick-input').focus(), 50);
}

async function ensureNetConnected(ui) {
  if (ui.net.connected) return ui.net.transport;
  toast('Connecting to lobby server…');
  const t = await ui.net.connect();
  if (!t || !ui.net.connected) {
    toast('⚠ Multiplayer server unavailable. Solo play still works.', true);
    return null;
  }
  return t;
}

function startSolo(ui) {
  ui.isMulti = false;
  ui.engine.net = null; ui.engine.isMulti = false;
  startGameEntered(ui, { multiplayer: false });
}

function startGameEntered(ui, opts) {
  ui.inGame = true; ui.paused = false; ui.pausedByPause = false;
  window.__inGameUi = true;
  hideAllScreens();
  $('pause-screen').classList.add('hidden');
  $('end-screen').classList.add('hidden');
  $('shop-screen').classList.add('hidden');
  $('hud').classList.remove('hidden');
  $('chat-panel')?.classList.toggle('hidden', !opts.multiplayer);
  document.body.classList.add('in-game');
  const isTouch = document.body.classList.contains('touch-mode');
  $('touch-ui').classList.toggle('hidden', !isTouch);
  if (opts.multiplayer) { ui.engine.net = ui.net; ui.engine.isMulti = true; ui.engine.isHost = !!ui.isHost; }
  const roster = opts.multiplayer ? (opts.players || []) : [];
  const self = roster.find(p => p.id === ui.net?.id);
  ui.engine.startRun({
    survivorId: ui.survivorId, nick: ui.nick || 'Survivor',
    spawn: self ? { x: self.x, z: self.z, yaw: self.yaw } : null,
    startAt: opts.startedAt || null,
  });
  // Create teammate meshes immediately from the authoritative start roster.
  // Do not wait for the first movement packet to make teammates visible.
  for (const teammate of roster) {
    if (!teammate.id || teammate.id === ui.net?.id) continue;
    ui.engine.upsertRemote(teammate.id, teammate);
  }
  if (opts.multiplayer) updateHUD({ teammates: roster.filter(p => p.id !== ui.net?.id), partyHost: !!ui.isHost });
  if (!isTouch) ui.engine.lockPointer();
  announce('WAVE 1');
  syncTouchWeapons(ui);
}

function pauseGame(ui) {
  if (!ui.inGame || ui.paused) return;
  ui.paused = true; ui.pausedByPause = true;
  ui.engine.setPaused(true);
  $('pause-sub').textContent = 'Wave ' + (ui.engine.wave || 1) + ' · ' + (ui.engine.player?.coins ?? 0) + ' coins · kills ' + (ui.engine.stats.kills || 0);
  $('pause-screen').classList.remove('hidden');
}
function resumeGame(ui) {
  ui.paused = false; ui.pausedByPause = false;
  ui.justResumedAt = performance.now();
  $('pause-screen').classList.add('hidden');
  $('settings-screen').classList.add('hidden');
  ui.engine.setPaused(false);
  if (!document.body.classList.contains('touch-mode')) ui.engine.lockPointer();
}

function quitToMenu(ui) {
  ui.paused = false; ui.pausedByPause = false; ui.inGame = false; ui.isMulti = false;
  ui.roomCode = null; ui.isHost = false;
  window.__inGameUi = false;
  ui.engine.stopRun(false);
  ui.engine.net = null; ui.engine.isMulti = false;
  $('hud').classList.add('hidden');
  $('touch-ui').classList.add('hidden');
  $('pause-screen').classList.add('hidden');
  $('end-screen').classList.add('hidden');
  $('shop-screen').classList.add('hidden');
  document.body.classList.remove('in-game');
  document.exitPointerLock?.();
  showScreen('menu-screen');
  ui.audio.stopMusic();
}
