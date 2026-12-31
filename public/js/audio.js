// audio.js — Web Audio 합성 효과음 (외부 파일 없음). 첫 사용자 제스처 뒤 AudioContext 활성화.
export class GameAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.noiseBuf = null;
    this.lastPeel = 0;
    this.lastStick = 0;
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
  _noise(dur, freq, q, gain, sweep = 1.6) {
    if (!this.ctx || this.muted) return;
    const t = this.ctx.currentTime;
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = q; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur);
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
  // 잔디가 뜯겨 나가는 '찌지직' 소리 (도구별 음색)
  peel(tool) {
    const now = performance.now();
    const gap = tool === 'peeler' ? 90 : tool === 'blower' || tool === 'vacuum' ? 120 : 150;
    if (now - this.lastPeel < gap) return;
    this.lastPeel = now;
    if (tool === 'blower') { this._noise(0.28, 240, 0.7, 0.22, 1.5); this._tone(120, 0.2, 0.05, 'sawtooth', 0, 90); }
    else if (tool === 'vacuum') { this._noise(0.24, 520, 1.2, 0.16, 2.2); }
    else if (tool === 'peeler') { this._noise(0.24, 320, 0.9, 0.2, 1.3); this._tone(70, 0.16, 0.07, 'square', 0, 55); }
    else if (tool === 'tape') { this._noise(0.14, 1400, 2.2, 0.12, 0.7); }
    else { this._noise(0.11, 1100, 2.6, 0.16, 1.9); }
  }
  // 세계 지도에 붙이는 '톡' + 작은 차임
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
  chat() { this._tone(660, 0.06, 0.07, 'sine', 0, 880); }
  complete() {
    [523, 659, 784, 1046, 1318].forEach((f, i) => { this._tone(f, 0.32, 0.12, 'triangle', i * 0.11); this._tone(f * 2, 0.2, 0.04, 'sine', i * 0.11); });
  }
}
