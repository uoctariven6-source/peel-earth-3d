// effects.js — 벗길 때 말려 나오는 잔디 스트립 · 흙먼지 · 붙일 때 초록 조각 파티클 풀
import * as THREE from '../vendor/three.module.min.js';

const STRIP_COLORS = [0x6db44f, 0x88c862, 0x579a42, 0x9ad26c];
const DIRT_COLORS = [0x6b4d33, 0x7c5a3c, 0x59402b];

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.strips = [];
    this.puffs = [];
    this.bits = [];

    const stripGeos = [0, 1, 2].map((i) => new THREE.TorusGeometry(0.075 + i * 0.02, 0.022, 5, 7, Math.PI * (1.0 + i * 0.15)));
    const stripMats = STRIP_COLORS.map((c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, side: THREE.DoubleSide }));
    for (let i = 0; i < 54; i++) {
      const m = new THREE.Mesh(stripGeos[i % 3], stripMats[i % stripMats.length]);
      m.visible = false; m.castShadow = false; scene.add(m);
      this.strips.push({ m, active: false, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, life: 0, max: 1 });
    }
    const puffGeo = new THREE.SphereGeometry(0.085, 8, 6);
    for (let i = 0; i < 36; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: DIRT_COLORS[i % 3], transparent: true, opacity: 0, depthWrite: false });
      const m = new THREE.Mesh(puffGeo, mat); m.visible = false; scene.add(m);
      this.puffs.push({ m, active: false, vx: 0, vy: 0, vz: 0, life: 0, max: 1, s0: 1 });
    }
    const bitGeo = new THREE.PlaneGeometry(0.11, 0.065);
    for (let i = 0; i < 40; i++) {
      const mat = new THREE.MeshBasicMaterial({ color: STRIP_COLORS[i % 4], side: THREE.DoubleSide, transparent: true, opacity: 1, depthWrite: false });
      const m = new THREE.Mesh(bitGeo, mat); m.visible = false; scene.add(m);
      this.bits.push({ m, active: false, vx: 0, vy: 0, vz: 0, life: 0, max: 1, spin: 0, tx: 0, ty: 0, tz: 0, homing: false });
    }
  }

  /** 잔디가 벗겨진 칸 주변: 말린 스트립 + 흙먼지 */
  spawnPeel(x, z, count = 1, heavy = false) {
    const nStrip = Math.min(5, 2 + count + (heavy ? 1 : 0));
    for (let k = 0; k < nStrip; k++) {
      const s = this.strips.find((o) => !o.active); if (!s) break;
      s.active = true; s.life = 0; s.max = 0.6 + Math.random() * 0.35;
      s.m.visible = true;
      s.m.position.set(x + (Math.random() - 0.5) * 0.4, 0.16 + Math.random() * 0.16, z + (Math.random() - 0.5) * 0.4);
      s.m.scale.setScalar(1.25 + Math.random() * 0.8);
      s.vx = (Math.random() - 0.5) * 1.6; s.vy = 1.6 + Math.random() * 1.6; s.vz = (Math.random() - 0.5) * 1.6;
      s.rx = (Math.random() - 0.5) * 12; s.ry = (Math.random() - 0.5) * 8; s.rz = (Math.random() - 0.5) * 12;
      s.m.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    }
    const nPuff = Math.min(5, 2 + Math.floor(count / 2));
    for (let k = 0; k < nPuff; k++) {
      const p = this.puffs.find((o) => !o.active); if (!p) break;
      p.active = true; p.life = 0; p.max = 0.5 + Math.random() * 0.3;
      p.m.visible = true; p.s0 = 0.7 + Math.random() * 0.9;
      p.m.position.set(x + (Math.random() - 0.5) * 0.45, 0.08 + Math.random() * 0.14, z + (Math.random() - 0.5) * 0.45);
      p.m.scale.setScalar(p.s0 * 1.25);
      p.m.material.opacity = 0.7;
      p.vx = (Math.random() - 0.5) * 0.7; p.vy = 0.35 + Math.random() * 0.5; p.vz = (Math.random() - 0.5) * 0.7;
    }
  }

  /** 세계 지도로 날아가는 초록 조각 */
  spawnStick(x, y, z, tx, ty, tz, count = 2) {
    for (let k = 0; k < count; k++) {
      const b = this.bits.find((o) => !o.active); if (!b) break;
      b.active = true; b.life = 0; b.max = 0.55 + Math.random() * 0.2; b.homing = true;
      b.m.visible = true; b.m.material.opacity = 1;
      b.m.position.set(x + (Math.random() - 0.5) * 0.5, y + Math.random() * 0.4, z + (Math.random() - 0.5) * 0.5);
      b.vx = (Math.random() - 0.5) * 2; b.vy = 2.5 + Math.random() * 2; b.vz = (Math.random() - 0.5) * 2;
      b.tx = tx + (Math.random() - 0.5) * 1.8; b.ty = ty + (Math.random() - 0.5) * 1.0; b.tz = tz + 0.08;
      b.spin = 6 + Math.random() * 6;
    }
  }

  update(dt) {
    for (const s of this.strips) {
      if (!s.active) continue;
      s.life += dt;
      if (s.life >= s.max) { s.active = false; s.m.visible = false; continue; }
      s.vy -= 7.5 * dt;
      s.m.position.x += s.vx * dt; s.m.position.y += s.vy * dt; s.m.position.z += s.vz * dt;
      if (s.m.position.y < 0.03) { s.m.position.y = 0.03; s.vy *= -0.3; s.vx *= 0.6; s.vz *= 0.6; }
      s.m.rotation.x += s.rx * dt; s.m.rotation.y += s.ry * dt; s.m.rotation.z += s.rz * dt;
      s.m.scale.setScalar(Math.max(0.05, (1 - s.life / s.max) * 1.1));
    }
    for (const p of this.puffs) {
      if (!p.active) continue;
      p.life += dt;
      if (p.life >= p.max) { p.active = false; p.m.visible = false; continue; }
      const k = p.life / p.max;
      p.m.position.x += p.vx * dt; p.m.position.y += p.vy * dt; p.m.position.z += p.vz * dt;
      p.m.scale.setScalar(p.s0 * 1.25 * (1 + k * 1.8));
      p.m.material.opacity = 0.7 * (1 - k);
    }
    for (const b of this.bits) {
      if (!b.active) continue;
      b.life += dt;
      if (b.life >= b.max) { b.active = false; b.m.visible = false; continue; }
      const k = b.life / b.max;
      // 처음엔 솟구쳤다가 게시판 쪽으로 빨려 들어간다
      const hx = b.tx - b.m.position.x, hy = b.ty - b.m.position.y, hz = b.tz - b.m.position.z;
      b.vx += hx * k * 26 * dt; b.vy += hy * k * 26 * dt; b.vz += hz * k * 26 * dt;
      b.vx *= 0.94; b.vy *= 0.94; b.vz *= 0.94;
      b.m.position.x += b.vx * dt; b.m.position.y += b.vy * dt; b.m.position.z += b.vz * dt;
      b.m.rotation.x += b.spin * dt; b.m.rotation.y += b.spin * 0.7 * dt;
      b.m.material.opacity = Math.min(1, 2.2 * (1 - k));
    }
  }
}
