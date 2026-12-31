// audio.js — Web Audio 합성 효과음 (외부 파일 없음). 첫 사용자 제스처 뒤 AudioContext 활성화.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.noiseBuf = null;
    this.lastPeel = 0;
    this.lastStick = 0;
    this.lastBlocked = 0;
  }
  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 1.2;
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
      return true;
    } catch (_) { return false; }
  }
  setMuted(m) { this.muted = !!m; if (this.master) this.master.gain.value = m ? 0 : 0.55; }
  _noise(dur, freq, q, gain, sweep = 1.6, type = 'bandpass') {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, freq * sweep), t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + dur * 0.18); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master); src.start(t); src.stop(t + dur + 0.02);
  }
  _tone(freq, dur, gain, type = 'sine', when = 0, slideTo = null) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  // 도구별 박피 소리 — 손끝 '찌지직'부터 행성급 '웅—'까지
  peel(tool) {
    const now = performance.now();
    const big = ['continent', 'planet'].includes(tool);
    const gap = big ? 220 : tool === 'mower' || tool === 'tractor' ? 140 : tool === 'blower' || tool === 'vacuum' || tool === 'tape' ? 150 : 160;
    if (now - this.lastPeel < gap) return;
    this.lastPeel = now;
    switch (tool) {
      case 'scraper': this._noise(0.12, 900, 2.2, 0.16, 1.8); break;
      case 'tape': this._noise(0.15, 1400, 2.4, 0.12, 0.65); break;
      case 'vacuum': this._noise(0.24, 520, 1.2, 0.16, 2.2); break;
      case 'blower': this._noise(0.28, 240, 0.7, 0.22, 1.5); this._tone(120, 0.2, 0.05, 'sawtooth', 0, 90); break;
      case 'mower': this._noise(0.22, 180, 0.6, 0.2, 1.2, 'lowpass'); this._tone(64, 0.18, 0.09, 'sawtooth', 0, 58); break;
      case 'tractor': this._noise(0.22, 140, 0.5, 0.22, 1.15, 'lowpass'); this._tone(52, 0.2, 0.11, 'square', 0, 46); break;
      case 'forest': this._noise(0.2, 2600, 3.2, 0.16, 0.55); this._tone(90, 0.18, 0.07, 'sawtooth', 0, 70); break;
      case 'pump': this._noise(0.34, 700, 0.5, 0.22, 0.45, 'lowpass'); this._tone(110, 0.22, 0.06, 'sine', 0, 80); break;
      case 'continent': this._noise(0.4, 90, 0.4, 0.26, 1.6, 'lowpass'); this._tone(42, 0.35, 0.12, 'sawtooth', 0, 34); this._tone(210, 0.3, 0.04, 'triangle', 0, 120); break;
      case 'planet': this._noise(0.45, 70, 0.3, 0.28, 1.9, 'lowpass'); this._tone(34, 0.42, 0.14, 'sawtooth', 0, 26); this._tone(320, 0.36, 0.05, 'sine', 0, 60); this._tone(640, 0.28, 0.03, 'triangle', 0.05, 180); break;
      default: this._noise(0.11, 1100, 2.6, 0.16, 1.9);
    }
  }
  fell() { this._noise(0.16, 420, 1.0, 0.22, 0.4, 'lowpass'); this._tone(150, 0.12, 0.1, 'square', 0, 80); }
  splash() { this._noise(0.32, 1000, 0.8, 0.2, 0.35, 'lowpass'); this._tone(520, 0.2, 0.05, 'sine', 0, 240); }
  bigboom() { this._tone(60, 0.5, 0.16, 'sawtooth', 0, 30); this._noise(0.5, 200, 0.4, 0.2, 0.4, 'lowpass'); }
  stick() {
    const now = performance.now();
    if (now - this.lastStick < 110) return;
    this.lastStick = now;
    this._tone(520, 0.08, 0.12, 'triangle', 0, 760);
    this._noise(0.06, 900, 1.5, 0.06, 0.7);
  }
  money() { this._tone(1046, 0.09, 0.08, 'triangle'); this._tone(1568, 0.12, 0.07, 'triangle', 0.07); }
  buy() { this._tone(880, 0.08, 0.11, 'square'); this._tone(1318, 0.14, 0.1, 'triangle', 0.07); this._noise(0.05, 3200, 3, 0.05, 0.8); }
  denied() { this._tone(220, 0.12, 0.1, 'square', 0, 160); }
  blocked() { const now = performance.now(); if (now - this.lastBlocked < 700) return; this.lastBlocked = now; this._tone(180, 0.14, 0.08, 'square', 0, 130); }
  travel() { this._tone(392, 0.12, 0.1, 'triangle', 0, 587); this._tone(587, 0.16, 0.08, 'triangle', 0.1, 880); this._noise(0.3, 600, 0.8, 0.06, 2.2); }
  chat() { this._tone(660, 0.06, 0.07, 'sine', 0, 880); }
  complete() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => { this._tone(f, 0.32, 0.12, 'triangle', i * 0.11); this._tone(f * 2, 0.2, 0.04, 'sine', i * 0.11); });
  }
}
