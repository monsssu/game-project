// Procedural sound effects with the Web Audio API (no audio files needed).
export class Sfx {
  constructor() { this.ctx = null; }

  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(ctx.destination);
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = buf;
    this._ambient();
  }

  _env(g, t, attack, peak, dur) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  }

  noise({ dur = 0.2, freq = 800, q = 1, type = 'lowpass', gain = 0.3, at = 0 } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = c.createGain(); this._env(g, t, 0.005, gain, dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }

  tone({ freq = 440, to = null, dur = 0.3, type = 'sine', gain = 0.2, at = 0, attack = 0.01 } = {}) {
    if (!this.ctx) return;
    const c = this.ctx, t = c.currentTime + at;
    const o = c.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain(); this._env(g, t, attack, gain, dur);
    o.connect(g).connect(this.master);
    o.start(t); o.stop(t + dur + 0.05);
  }

  _ambient() {
    const c = this.ctx;
    const g = c.createGain(); g.gain.value = 0.05;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 220;
    f.connect(g).connect(this.master);
    for (const fr of [41.2, 41.7, 61.8]) {
      const o = c.createOscillator(); o.type = 'sawtooth'; o.frequency.value = fr; o.connect(f); o.start();
    }
    const lfo = c.createOscillator(); lfo.frequency.value = 0.07;
    const lg = c.createGain(); lg.gain.value = 120;
    lfo.connect(lg).connect(f.frequency); lfo.start();
    this.ambientGain = g;
  }

  setAmbient(v) { if (this.ambientGain) this.ambientGain.gain.setTargetAtTime(v, this.ctx.currentTime, 0.5); }

  step(run) { this.noise({ dur: 0.09, freq: run ? 520 : 380, q: 0.8, gain: run ? 0.22 : 0.14 }); }
  key() { [880, 1175, 1568, 2093].forEach((f, i) => this.tone({ freq: f, dur: 0.35, type: 'triangle', gain: 0.12, at: i * 0.07 })); }
  allKeys() { [523, 784, 1047, 1568].forEach((f, i) => this.tone({ freq: f, dur: 0.6, type: 'triangle', gain: 0.14, at: i * 0.12 })); }
  hit() {
    this.tone({ freq: 110, to: 35, dur: 0.5, type: 'sawtooth', gain: 0.35 });
    this.noise({ dur: 0.3, freq: 1200, gain: 0.3 });
  }
  heartbeat(v) {
    this.tone({ freq: 60, to: 40, dur: 0.14, gain: 0.2 + 0.4 * v });
    this.tone({ freq: 55, to: 38, dur: 0.12, gain: 0.15 + 0.3 * v, at: 0.2 });
  }
  rattle() {
    for (let i = 0; i < 10; i++)
      this.noise({ dur: 0.03, freq: 2500 + Math.random() * 2000, type: 'bandpass', q: 4, gain: 0.22, at: i * 0.045 + Math.random() * 0.02 });
  }
  cast() { this.tone({ freq: 300, to: 1100, dur: 0.45, type: 'triangle', gain: 0.13 }); }
  door() {
    this.noise({ dur: 1.4, freq: 180, gain: 0.35 });
    this.tone({ freq: 70, to: 50, dur: 1.2, type: 'sawtooth', gain: 0.12 });
  }
  drip() { this.tone({ freq: 1400 + Math.random() * 900, to: 600, dur: 0.15, gain: 0.05 }); }
  win() { [523, 659, 784, 1047].forEach((f, i) => this.tone({ freq: f, dur: 0.5, type: 'triangle', gain: 0.15, at: i * 0.15 })); }
  lose() { [392, 311, 233, 175].forEach((f, i) => this.tone({ freq: f, dur: 0.55, type: 'sawtooth', gain: 0.1, at: i * 0.22 })); }
}
