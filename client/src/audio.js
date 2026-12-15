// Fully synthesized audio (Web Audio API). No samples, no licenses.
// AudioContext is created lazily on first user gesture; failures degrade
// to silence instead of breaking the game.
import { SETTINGS_DEFAULTS } from './data.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null; this.sfxGain = null; this.musicGain = null;
    this.settings = { ...SETTINGS_DEFAULTS };
    this.musicTimer = null;
    this.musicStep = 0;
    this.started = false;
  }

  setSettings(s) {
    this.settings = { ...this.settings, ...s };
    this.applyVolumes();
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.connect(this.ctx.destination);
      this.sfxGain = this.ctx.createGain(); this.sfxGain.connect(this.master);
      this.musicGain = this.ctx.createGain(); this.musicGain.connect(this.master);
      this.applyVolumes();
      return true;
    } catch (e) {
      console.warn('Audio unavailable:', e);
      this.ctx = null;
      return false;
    }
  }

  applyVolumes() {
    if (!this.ctx) return;
    const s = this.settings;
    this.master.gain.value = s.muted ? 0 : (s.masterVolume ?? 0.8);
    this.sfxGain.gain.value = (s.sfxVolume ?? 0.9) * 0.5; // music/SFX sit under VO master; SFX at half master intent
    this.musicGain.gain.value = (s.musicVolume ?? 0.35);
  }

  tone(freq, dur, type = 'sine', vol = 0.3, slideTo = null, dest = 'sfx', delay = 0) {
    if (!this.ensure() || !this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t0);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
      g.gain.setValueAtTime(vol, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      o.connect(g); g.connect(dest === 'music' ? this.musicGain : this.sfxGain);
      o.start(t0); o.stop(t0 + dur + 0.02);
    } catch {}
  }

  noise(dur, vol = 0.4, filterFreq = 1800, delay = 0) {
    if (!this.ensure() || !this.ctx) return;
    try {
      const t0 = this.ctx.currentTime + delay;
      const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource(); src.buffer = buf;
      const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = filterFreq;
      const g = this.ctx.createGain(); g.gain.value = vol;
      src.connect(f); f.connect(g); g.connect(this.sfxGain);
      src.start(t0);
    } catch {}
  }

  shoot(weaponId) {
    if (weaponId === 'shotgun') { this.noise(0.28, 0.9, 900); this.tone(120, 0.22, 'square', 0.35, 40); }
    else if (weaponId === 'pistol') { this.noise(0.12, 0.55, 2600); this.tone(220, 0.08, 'square', 0.18, 90); }
    else if (weaponId === 'rifle') { this.noise(0.2, 0.7, 2000); this.tone(160, 0.14, 'sawtooth', 0.28, 55); }
    else { this.noise(0.1, 0.5, 2200); this.tone(190, 0.07, 'square', 0.16, 80); }
  }
  reload() { this.noise(0.08, 0.3, 1200); this.noise(0.08, 0.35, 900, 0.35); this.tone(700, 0.05, 'square', 0.12); }
  dryFire() { this.tone(900, 0.05, 'square', 0.12, 500); }
  hit() { this.tone(1400, 0.06, 'square', 0.14, 900); }
  zombieDie() { this.tone(180, 0.4, 'sawtooth', 0.3, 40); this.noise(0.3, 0.3, 500); }
  zombieHit() { this.tone(320, 0.12, 'sawtooth', 0.2, 140); }
  playerHurt() { this.tone(140, 0.2, 'square', 0.35, 70); this.noise(0.15, 0.3, 700); }
  coin() { this.tone(1320, 0.08, 'sine', 0.25); this.tone(1760, 0.12, 'sine', 0.22, null, 'sfx', 0.07); }
  buy() { this.tone(880, 0.1, 'sine', 0.25); this.tone(1174, 0.16, 'sine', 0.25, null, 'sfx', 0.09); }
  error() { this.tone(220, 0.18, 'square', 0.2, 160); }
  loot() { this.tone(660, 0.1, 'sine', 0.22); this.tone(990, 0.14, 'sine', 0.2, null, 'sfx', 0.08); }
  waveHorn() { this.tone(98, 0.9, 'sawtooth', 0.4, 98); this.tone(147, 0.9, 'sawtooth', 0.25, 147); }
  bossRoar() { this.tone(70, 1.4, 'sawtooth', 0.5, 45); this.noise(1.0, 0.4, 400); }
  victory() { [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0.35, 'triangle', 0.3, null, 'sfx', i * 0.14)); }
  defeat() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.4, 'triangle', 0.3, null, 'sfx', i * 0.16)); }
  jump() { this.tone(300, 0.12, 'sine', 0.12, 520); }
  uiClick() { this.tone(750, 0.05, 'sine', 0.15, 600); }

  startMusic() {
    if (!this.ensure() || this.musicTimer) return;
    this.started = true;
    const bassLine = [55, 55, 65.4, 55, 49, 49, 73.4, 82.4]; // A1 C2 G1 D2 sparse desert pulse
    const stepDur = 0.52;
    const tick = () => {
      if (!this.ctx) return;
      const s = this.musicStep % 32;
      const f = bassLine[Math.floor(s / 4) % bassLine.length];
      if (s % 2 === 0) this.tone(f * (s % 8 === 6 ? 2 : 1), stepDur * 1.8, 'triangle', 0.16, null, 'music');
      if (s % 4 === 2) this.noise(0.06, 0.05, 6000); // faint hat-ish tick (sfx bus, very quiet)
      if (s === 0) this.tone(f * 4, 1.6, 'sine', 0.05, f * 3.9, 'music'); // pad swell
      this.musicStep++;
    };
    tick();
    this.musicTimer = setInterval(tick, stepDur * 1000);
  }
  stopMusic() {
    if (this.musicTimer) { clearInterval(this.musicTimer); this.musicTimer = null; }
    this.started = false;
  }
}

export const audio = new AudioEngine();
