// effects.js — 잔디·흙·나무칩·물보라 파티클 + 도구 뒤를 따라 말려 나오는 입체 잔디 롤 스트립(TurfRibbon)
import * as THREE from '../vendor/three.module.min.js';

const STRIP_COLORS = [0x6db44f, 0x88c862, 0x579a42, 0x9ad26c];
const DIRT_COLORS = [0x6b4d33, 0x7c5a3c, 0x59402b];
const WOOD_COLORS = [0x8a6238, 0x6e4c2a, 0xa87a4a];
const WATER_COLORS = [0xbfe6f5, 0x8fcfe8, 0xd9f2fb];

function turfStripTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#5a9a41'; g.fillRect(0, 0, 128, 64);
  // 잔디 결
  for (let i = 0; i < 160; i++) {
    const x = (i * 37) % 128, y = (i * 53) % 64;
    g.fillStyle = i % 3 === 0 ? 'rgba(126,190,90,0.85)' : i % 3 === 1 ? 'rgba(62,118,48,0.8)' : 'rgba(44,86,36,0.5)';
    g.fillRect(x, y, 2 + (i % 3), 5 + (i % 5));
  }
  // 말린 자국 줄무늬
  g.strokeStyle = 'rgba(38,74,30,0.55)'; g.lineWidth = 3;
  for (let x = -20; x < 160; x += 22) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 12, 64); g.stroke(); }
  // 흙 터치
  g.fillStyle = 'rgba(92,66,42,0.55)';
  for (let i = 0; i < 18; i++) g.fillRect((i * 71) % 128, (i * 29) % 64, 4, 3);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.userData.redraw = () => { t.needsUpdate = true; };
  return t;
}

/** 따라오는 입체 잔디 롤 스트립: 경로를 따라 소용돌이 단면의 롤 튜브가 꼬리를 이룬다 */
export class TurfRibbon {
  constructor(scene, maxPts = 120, segs = 8) {
    this.maxPts = maxPts; this.segs = segs;
    this.pts = [];
    this.pos = new Float32Array(maxPts * segs * 3);
    this.uv = new Float32Array(maxPts * segs * 2);
    const idx = [];
    for (let i = 0; i < maxPts - 1; i++) {
      for (let s = 0; s < segs - 1; s++) {
        const a = i * segs + s, b = a + 1, c = a + segs, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(idx);
    geo.setDrawRange(0, 0);
    this.tex = turfStripTexture();
    const mat = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false; this.mesh.visible = false; this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    scene.add(this.mesh);
    this.geo = geo;
    this.trailLen = 12; this.diameter = 0.5;
    this.lastX = null; this.lastZ = null;
  }
  reset() { this.pts.length = 0; this.mesh.visible = false; this.geo.setDrawRange(0, 0); this.lastX = this.lastZ = null; }
  /** 머신 뒤에 롤 스트립 점 추가 (연속점 간 최소 0.12m) */
  add(x, y, z, diameter, trailLen) {
    this.diameter = diameter; this.trailLen = trailLen;
    if (this.lastX != null && Math.hypot(x - this.lastX, z - this.lastZ) < 0.14) return;
    let dx = 0, dz = 1;
    if (this.lastX != null) { const l = Math.hypot(x - this.lastX, z - this.lastZ) || 1; dx = (x - this.lastX) / l; dz = (z - this.lastZ) / l; }
    else if (this.pts.length) { dx = this.pts[this.pts.length - 1].dx; dz = this.pts[this.pts.length - 1].dz; }
    this.pts.push({ x, y, z, dx, dz, d: diameter, age: 0, seed: (this.pts.length * 0.37) % 6.28 });
    this.lastX = x; this.lastZ = z;
    if (this.pts.length > this.maxPts) this.pts.shift();
    this._rebuild();
  }
  _rebuild() {
    const n = this.pts.length;
    if (n < 2) { this.mesh.visible = false; this.geo.setDrawRange(0, 0); return; }
    this.mesh.visible = true;
    const segs = this.segs;
    let dist = 0;
    for (let i = 0; i < n; i++) {
      const p = this.pts[i];
      // 경로 방향 평활화(이웃과 평균)
      const pPrev = this.pts[Math.max(0, i - 1)], pNext = this.pts[Math.min(n - 1, i + 1)];
      let ddx = pNext.x - pPrev.x, ddz = pNext.z - pPrev.z; const dl = Math.hypot(ddx, ddz) || 1; ddx /= dl; ddz /= dl;
      // 수직(좌우) 벡터
      const px = -ddz, pz = ddx;
      const R = p.d * 0.5;             // 롤 반지름
      const turns = p.d > 1.1 ? 2.6 : 2.1;
      for (let s = 0; s < segs; s++) {
        const t = s / (segs - 1);
        // 소용돌이 단면: 폭은 롤 지름에 맞춰 감고, 바깥으로 갈수록 살짝 두꺼워짐
        const ang = t * Math.PI * 2 * turns + p.seed * 0.15 + i * 0.05;
        const r = R * (0.72 + 0.34 * t);
        const ax = Math.sin(ang) * r;
        const ay = R + (1 - Math.cos(ang)) * r * 0.55;   // 아치형 롤
        const o = (i * segs + s) * 3;
        this.pos[o] = p.x + px * ax;
        this.pos[o + 1] = p.y + ay;
        this.pos[o + 2] = p.z + pz * ax;
        const uo = (i * segs + s) * 2;
        this.uv[uo] = dist * 0.45;
        this.uv[uo + 1] = t * 1.4;
      }
      if (i < n - 1) dist += Math.hypot(this.pts[i + 1].x - p.x, this.pts[i + 1].z - p.z);
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.uv.needsUpdate = true;
    this.geo.setDrawRange(0, (n - 1) * (segs - 1) * 6);
    this.geo.computeVertexNormals();
  }
  update(dt) {
    if (!this.pts.length) return;
    for (const p of this.pts) p.age += dt;
    let trimmed = false;
    // 길이 제한: 최신 점에서 trailLen 이상 떨어진 꼬리는 자른다
    let acc = 0;
    for (let i = this.pts.length - 1; i > 0; i--) {
      acc += Math.hypot(this.pts[i].x - this.pts[i - 1].x, this.pts[i].z - this.pts[i - 1].z);
      if (acc > this.trailLen && i > 2) { this.pts.splice(0, i); trimmed = true; break; }
    }
    // 오래된 점 자연 소멸
    while (this.pts.length && this.pts[0].age > 14) { this.pts.shift(); trimmed = true; }
    if (trimmed) {
      if (this.pts.length >= 2) { this.lastX = this.pts[this.pts.length - 1].x; this.lastZ = this.pts[this.pts.length - 1].z; this._rebuild(); }
      else { this.mesh.visible = false; this.geo.setDrawRange(0, 0); this.lastX = this.lastZ = null; }
    }
  }
}

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.strips = []; this.puffs = []; this.bits = []; this.chips = []; this.drops = [];
    this.ribbon = new TurfRibbon(scene);

    const stripGeos = [0, 1, 2].map((i) => new THREE.TorusGeometry(0.09 + i * 0.025, 0.026, 5, 8, Math.PI * (1.0 + i * 0.15)));
    const stripMats = STRIP_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide }));
    for (let i = 0; i < 70; i++) {
      const m = new THREE.Mesh(stripGeos[i % 3], stripMats[i % stripMats.length]);
      m.visible = false; m.castShadow = false; scene.add(m);
      this.strips.push({ m, active: false, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, life: 0, max: 1, size: 1 });
    }
    const puffGeo = new THREE.SphereGeometry(0.095, 8, 6);
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: DIRT_COLORS[i % 3], transparent: true, opacity: 0, depthWrite: false });
      const m = new THREE.Mesh(puffGeo, mat); m.visible = false; scene.add(m);
      this.puffs.push({ m, active: false, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s0: 1 });
    }
    const bitGeo = new THREE.PlaneGeometry(0.12, 0.07);
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: STRIP_COLORS[i % 4], side: THREE.DoubleSide, transparent: true, opacity: 1, depthWrite: false });
      const m = new THREE.Mesh(bitGeo, mat); m.visible = false; scene.add(m);
      this.bits.push({ m, active: false, vx: 0, vy: 0, vz: 0, life: 0, max: 1, spin: 0, tx: 0, ty: 0, tz: 0 });
    }
    const chipGeo = new THREE.BoxGeometry(0.12, 0.05, 0.08);
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.MeshStandardMaterial({ color: WOOD_COLORS[i % 3], roughness: 0.85 });
      const m = new THREE.Mesh(chipGeo, mat); m.visible = false; scene.add(m);
      this.chips.push({ m, active: false, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, life: 0, max: 1, size: 1 });
    }
    const dropGeo = new THREE.SphereGeometry(0.07, 7, 6);
    for (let i = 0; i < 48; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: WATER_COLORS[i % 3], transparent: true, opacity: 0.85, depthWrite: false });
      const m = new THREE.Mesh(dropGeo, mat); m.visible = false; scene.add(m);
      this.drops.push({ m, active: false, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s0: 1 });
    }
  }

  reset() { this.ribbon.reset(); }

  /** 박피 지점: 흙먼지 + 잔디 조각 (+ 숲이면 나무칩 / 물이면 물보라) */
  spawnPeel(x, y, z, { kind = 'land', tier = 1, heavy = false, scale = 1 } = {}) {
    const big = Math.min(3, 0.7 + tier * 0.18) * scale;
    const nStrip = Math.min(6, 2 + (heavy ? 2 : 1) + Math.floor(tier / 3));
    if (kind !== 'water') {
      for (let k = 0; k < nStrip; k++) {
        const s = this.strips.find((o) => !o.active); if (!s) break;
        s.active = true; s.life = 0; s.max = 0.55 + Math.random() * 0.35; s.size = big * (0.8 + Math.random() * 0.5);
        s.m.visible = true;
        s.m.position.set(x + (Math.random() - 0.5) * 0.5 * scale, y + 0.18 + Math.random() * 0.2, z + (Math.random() - 0.5) * 0.5 * scale);
        s.m.scale.setScalar(s.size);
        s.vx = (Math.random() - 0.5) * 2.2; s.vy = 1.8 + Math.random() * 2.0; s.vz = (Math.random() - 0.5) * 2.2;
        s.rx = (Math.random() - 0.5) * 12; s.ry = (Math.random() - 0.5) * 8; s.rz = (Math.random() - 0.5) * 12;
        s.m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
      }
    }
    if (kind === 'forest') {
      for (let k = 0; k < 5; k++) {
        const c = this.chips.find((o) => !o.active); if (!c) break;
        c.active = true; c.life = 0; c.max = 0.7 + Math.random() * 0.4; c.size = 0.8 + Math.random() * 1.4;
        c.m.visible = true;
        c.m.position.set(x + (Math.random() - 0.5) * 0.7, y + 0.5 + Math.random() * 0.9, z + (Math.random() - 0.5) * 0.7);
        c.m.scale.setScalar(c.size);
        c.vx = (Math.random() - 0.5) * 3.2; c.vy = 2.4 + Math.random() * 2.4; c.vz = (Math.random() - 0.5) * 3.2;
        c.rx = (Math.random() - 0.5) * 14; c.ry = (Math.random() - 0.5) * 12; c.rz = (Math.random() - 0.5) * 14;
      }
    }
    const nPuff = kind === 'water' ? 2 : Math.min(5, 2 + Math.floor(tier / 4));
    for (let k = 0; k < nPuff; k++) {
      const p = this.puffs.find((o) => !o.active); if (!p) break;
      p.active = true; p.life = 0; p.max = 0.5 + Math.random() * 0.35; p.s0 = (0.7 + Math.random() * 0.9) * Math.min(2.2, big);
      p.m.visible = true;
      p.m.material.color.setHex(kind === 'water' ? WATER_COLORS[k % 3] : DIRT_COLORS[k % 3]);
      p.m.position.set(x + (Math.random() - 0.5) * 0.5 * scale, y + 0.1 + Math.random() * 0.16, z + (Math.random() - 0.5) * 0.5 * scale);
      p.m.scale.setScalar(p.s0 * 1.2);
      p.m.material.opacity = kind === 'water' ? 0.55 : 0.65;
      p.vx = (Math.random() - 0.5) * 0.9; p.vy = 0.4 + Math.random() * 0.6; p.vz = (Math.random() - 0.5) * 0.9;
    }
    if (kind === 'water') {
      for (let k = 0; k < 6; k++) {
        const d = this.drops.find((o) => !o.active); if (!d) break;
        d.active = true; d.life = 0; d.max = 0.6 + Math.random() * 0.3; d.s0 = 0.8 + Math.random() * 1.3;
        d.m.visible = true;
        d.m.position.set(x + (Math.random() - 0.5) * 0.7, y + 0.2 + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.7);
        d.m.scale.setScalar(d.s0);
        d.m.material.opacity = 0.85;
        d.vx = (Math.random() - 0.5) * 2.6; d.vy = 2.8 + Math.random() * 2.4; d.vz = (Math.random() - 0.5) * 2.6;
      }
    }
  }

  /** 세계 지도 테이블로 날아가는 초록 조각 */
  spawnStick(x, y, z, tx, ty, tz, count = 3) {
    for (let k = 0; k < count; k++) {
      const b = this.bits.find((o) => !o.active); if (!b) break;
      b.active = true; b.life = 0; b.max = 0.5 + Math.random() * 0.2;
      b.m.visible = true; b.m.material.opacity = 1;
      b.m.position.set(x + (Math.random() - 0.5) * 0.5, y + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.5);
      b.vx = (Math.random() - 0.5) * 2; b.vy = 2.5 + Math.random() * 2; b.vz = (Math.random() - 0.5) * 2;
      b.tx = tx + (Math.random() - 0.5) * 1.8; b.ty = ty + (Math.random() - 0.5) * 1.0; b.tz = tz + 0.08;
      b.spin = 6 + Math.random() * 6;
      b.m.scale.setScalar(1);
    }
  }

  update(dt) {
    for (const s of this.strips) {
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.max) { s.active = false; s.m.visible = false; continue; }
      s.vy -= 8.5 * dt;
      s.m.position.x += s.vx * dt; s.m.position.y += s.vy * dt; s.m.position.z += s.vz * dt;
      if (s.m.position.y < 0.05) { s.m.position.y = 0.05; s.vy *= -0.3; s.vx *= 0.6; s.vz *= 0.6; }
      s.m.rotation.x += s.rx * dt; s.m.rotation.y += s.ry * dt; s.m.rotation.z += s.rz * dt;
      s.m.scale.setScalar(Math.max(0.05, (1 - s.life / s.max) * s.size));
    }
    for (const c of this.chips) {
      if (!c.active) continue;
      c.life += dt;
      if (c.life >= c.max) { c.active = false; c.m.visible = false; continue; }
      c.vy -= 9.5 * dt;
      c.m.position.x += c.vx * dt; c.m.position.y += c.vy * dt; c.m.position.z += c.vz * dt;
      if (c.m.position.y < 0.06) { c.m.position.y = 0.06; c.vy *= -0.25; c.vx *= 0.5; c.vz *= 0.5; }
      c.m.rotation.x += c.rx * dt; c.m.rotation.y += c.ry * dt; c.m.rotation.z += c.rz * dt;
      c.m.scale.setScalar(Math.max(0.05, (1 - c.life / c.max) * c.size));
    }
    for (const p of this.puffs) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.max) { p.active = false; p.m.visible = false; continue; }
      const k = p.life / p.max;
      p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
      p.m.scale.setScalar(p.s0 * 1.2 * (1 + k * 2.0));
      p.m.material.opacity = 0.65 * (1 - k);
    }
    for (const d of this.drops) {
      if (!d.active) continue;
      d.life += dt;
      if (d.life >= d.max) { d.active = false; d.m.visible = false; continue; }
      d.vy -= 9.5 * dt;
      d.m.position.x += d.vx * dt; d.m.position.y += d.vy * dt; d.m.position.z += d.vz * dt;
      d.m.material.opacity = 0.85 * (1 - d.life / d.max);
      d.m.scale.setScalar(d.s0 * (1 - 0.4 * d.life / d.max));
    }
    for (const b of this.bits) {
      if (!b.active) continue;
      b.life += dt;
      if (b.life >= b.max) { b.active = false; b.m.visible = false; continue; }
      const k = b.life / b.max;
      const hx = b.tx - b.m.position.x, hy = b.ty - b.m.position.y, hz = b.tz - b.m.position.z;
      b.vx += hx * k * 26 * dt; b.vy += hy * k * 26 * dt; b.vz += hz * k * 26 * dt;
      b.vx *= 0.94; b.vy *= 0.94; b.vz *= 0.94;
      b.m.position.x += b.vx * dt; b.m.position.y += b.vy * dt; b.m.position.z += b.vz * dt;
      b.m.rotation.x += b.spin * dt; b.m.rotation.y += b.spin * 0.7 * dt;
      b.m.material.opacity = Math.min(1, 2.2 * (1 - k));
    }
    this.ribbon.update(dt);
  }
}
