// character.js — 빈티지 비닐 토이 스타일 3인칭 캐릭터 + 11종 도구/메가머신 3D 모델 + 1인칭(FP) 손·시점 리그
import * as THREE from '../vendor/three.module.min.js';

const SKIN = 0xf3d2ae;
const BOOT = 0x5a4330;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.userData.redraw = () => { const g2 = c.getContext('2d'); g2.clearRect(0, 0, w, h); draw(g2, w, h); t.needsUpdate = true; };
  return t;
}

let shirtTexCache = null;
function shirtTexture() {
  if (shirtTexCache) return shirtTexCache;
  shirtTexCache = canvasTex(64, 128, (g, w, h) => {
    g.fillStyle = '#2e8f86'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#f2d774';
    for (const y of [30, 62, 94]) g.fillRect(0, y, w, 13);
    g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(0, 0, w, 10);
  });
  return shirtTexCache;
}
let ventTexCache = null;
function ventTexture() {
  if (ventTexCache) return ventTexCache;
  ventTexCache = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#d97a35'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#b55a1d'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
    g.fillStyle = '#3b2a22';
    for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) g.fillRect(16 + i * 18, 16 + j * 18, 12, 12);
    g.strokeStyle = '#8a4516'; g.lineWidth = 3; g.strokeRect(10, 10, w - 20, h - 20);
  });
  return ventTexCache;
}
let drumTexCache = null;
function drumTexture() {
  if (drumTexCache) return drumTexCache;
  drumTexCache = canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#4e8f3b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3d7630'; for (let x = 0; x < w; x += 8) g.fillRect(x, 0, 3, h);
    g.fillStyle = '#73b458'; for (let x = 4; x < w; x += 16) g.fillRect(x, 0, 2, h);
  });
  return drumTexCache;
}
let turfRollTexCache = null;
function turfRollTexture() {
  if (turfRollTexCache) return turfRollTexCache;
  turfRollTexCache = canvasTex(128, 64, (g, w, h) => {
    g.fillStyle = '#548f3c'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3f7730';
    for (let x = -10; x < w; x += 14) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + 14, h); g.lineTo(x + 18, h); g.lineTo(x + 4, 0); g.fill(); }
    g.fillStyle = 'rgba(255,255,255,0.08)';
    for (let x = 4; x < w; x += 14) g.fillRect(x, 0, 2, h);
  }, 128, 64);
  return turfRollTexCache;
}
let hazardTexCache = null;
function hazardTexture() {
  if (hazardTexCache) return hazardTexCache;
  hazardTexCache = canvasTex(128, 32, (g, w, h) => {
    g.fillStyle = '#e8b93a'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2b2b2b';
    for (let x = -h; x < w + h; x += 26) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 13, h); g.lineTo(x + 13 + h, 0); g.lineTo(x + h, 0); g.fill(); }
  });
  return hazardTexCache;
}

function mat(color, opts = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.55, metalness: opts.metal ?? 0.05, ...opts.extra });
}
function add(parent, geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m); return m;
}
function tube(parent, pts, radius, material, seg = 28) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const geo = new THREE.TubeGeometry(curve, seg, radius, 8, false);
  const m = new THREE.Mesh(geo, material); m.castShadow = true; parent.add(m); return m;
}
/** 두 점 사이를 잇는 막대(스트럿) */
function strut(parent, a, b, thick, material) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const geo = new THREE.BoxGeometry(thick, thick, len);
  const m = new THREE.Mesh(geo, material);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.lookAt(vb);
  m.castShadow = true; m.receiveShadow = true;
  parent.add(m); return m;
}
function wheel(parent, radius, width, x, y, z, matTire, matHub) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  const tireGeo = new THREE.CylinderGeometry(radius, radius, width, 22); tireGeo.rotateZ(Math.PI / 2);
  add(g, tireGeo, matTire, 0, 0, 0);
  const hubGeo = new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, width + 0.02, 14); hubGeo.rotateZ(Math.PI / 2);
  add(g, hubGeo, matHub, 0, 0, 0);
  // 타이어 홈 (블록 무늬)
  const lug = new THREE.BoxGeometry(width + 0.02, radius * 0.22, radius * 0.3);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    add(g, lug, matTire, 0, Math.cos(a) * radius * 0.86, Math.sin(a) * radius * 0.86, a, 0, 0);
  }
  return g;
}
function sawDisc(radius, thick, bodyMat, toothMat, teeth = 16) {
  const g = new THREE.Group();
  const discGeo = new THREE.CylinderGeometry(radius, radius, thick, 36); discGeo.rotateX(Math.PI / 2);
  add(g, discGeo, bodyMat, 0, 0, 0);
  const hubGeo = new THREE.CylinderGeometry(radius * 0.28, radius * 0.28, thick + 0.06, 16); hubGeo.rotateX(Math.PI / 2);
  add(g, hubGeo, toothMat, 0, 0, 0);
  const toothGeo = new THREE.ConeGeometry(radius * 0.13, radius * 0.26, 4);
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2;
    const t = add(g, toothGeo, toothMat, Math.cos(a) * radius * 1.04, Math.sin(a) * radius * 1.04, 0, 0, 0, a - Math.PI / 2);
    t.scale.z = 0.7;
  }
  return g;
}

// ============================================================
// 3인칭 캐릭터 + 도구/메가머신
// ============================================================
export function createCharacter(colorSet) {
  const hatHex = new THREE.Color(colorSet.hat).getHex();
  const trimHex = new THREE.Color(colorSet.trim).getHex();
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const seatCenter = new THREE.Vector3(0, 0, 0);

  const mShirt = new THREE.MeshStandardMaterial({ map: shirtTexture(), roughness: 0.62, metalness: 0.02 });
  const mTeal = mat(trimHex, { rough: 0.55 });
  const mCream = mat(0xf1e3bd, { rough: 0.6 });
  const mSkin = mat(SKIN, { rough: 0.58 });
  const mBoot = mat(BOOT, { rough: 0.7 });
  const mBlack = mat(0x1d1a18, { rough: 0.3 });
  const mWhite = mat(0xffffff, { rough: 0.3, extra: { emissive: 0x555555 } });
  const mBrass = mat(0xd0a64a, { rough: 0.35, metal: 0.65 });
  const mOrange = mat(0xd97a35, { rough: 0.5 });
  const mCreamTank = mat(0xf3ead2, { rough: 0.45 });
  const mYellow = mat(0xe8c95a, { rough: 0.5 });
  const mYellowGreen = mat(0xcdd44f, { rough: 0.5 });
  const mMetal = mat(0xbfc6cc, { rough: 0.3, metal: 0.72 });
  const mDarkSteel = mat(0x555b62, { rough: 0.42, metal: 0.6 });
  const mCharcoal = mat(0x30343a, { rough: 0.7 });
  const mRubber = mat(0x232528, { rough: 0.85 });
  const mDark = mat(0x3c3a38, { rough: 0.7 });
  const mGreen = mat(0x5da046, { rough: 0.7 });
  const mGreenDark = mat(0x376b3d, { rough: 0.6 });
  const mGlass = new THREE.MeshStandardMaterial({ color: 0xcfe6f2, roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.34 });
  const mAmber = new THREE.MeshStandardMaterial({ color: 0xf2b632, roughness: 0.4, emissive: 0x8a5a00, emissiveIntensity: 0.9 });
  const mHazard = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.6 });
  const mTurfRoll = new THREE.MeshStandardMaterial({ map: turfRollTexture(), roughness: 0.85 });
  const mBlueGrey = mat(0x4a7d9e, { rough: 0.45, metal: 0.25 });

  // ---------- 다리 ----------
  const legGeo = new THREE.CapsuleGeometry(0.095, 0.2, 6, 14);
  const bootGeo = new THREE.BoxGeometry(0.19, 0.14, 0.28);
  const bootToe = new THREE.SphereGeometry(0.095, 14, 10);
  function makeLeg(side) {
    const g = new THREE.Group(); g.position.set(0.13 * side, 0.54, 0); body.add(g);
    add(g, legGeo, mTeal, 0, -0.14, 0);
    add(g, bootGeo, mBoot, 0, -0.37, 0.045);
    add(g, bootToe, mBoot, 0, -0.37, 0.16).scale.set(1, 0.72, 1);
    return g;
  }
  const legL = makeLeg(-1), legR = makeLeg(1);

  // ---------- 몸통 ----------
  const torso = new THREE.Group(); body.add(torso);
  const torsoMesh = add(torso, new THREE.CapsuleGeometry(0.235, 0.2, 10, 24), mShirt, 0, 0.82, 0);
  torsoMesh.scale.set(1, 1, 0.84);
  add(torso, new THREE.BoxGeometry(0.27, 0.24, 0.05), mTeal, 0, 0.68, 0.195);
  add(torso, new THREE.BoxGeometry(0.05, 0.26, 0.04), mTeal, -0.1, 0.9, 0.17, -0.16, 0, 0);
  add(torso, new THREE.BoxGeometry(0.05, 0.26, 0.04), mTeal, 0.1, 0.9, 0.17, -0.16, 0, 0);
  add(torso, new THREE.SphereGeometry(0.026, 10, 8), mBrass, -0.09, 0.79, 0.225);
  add(torso, new THREE.SphereGeometry(0.026, 10, 8), mBrass, 0.09, 0.79, 0.225);
  add(torso, new THREE.BoxGeometry(0.24, 0.2, 0.05), mTeal, 0, 0.72, -0.19);

  // ---------- 팔 ----------
  const armGeo = new THREE.CapsuleGeometry(0.072, 0.2, 6, 14);
  const handGeo = new THREE.SphereGeometry(0.082, 14, 12);
  function makeArm(side) {
    const g = new THREE.Group(); g.position.set(0.295 * side, 0.99, 0); body.add(g);
    add(g, armGeo, mShirt, 0, -0.15, 0);
    add(g, handGeo, mSkin, 0, -0.35, 0.01);
    return g;
  }
  const armL = makeArm(-1), armR = makeArm(1);

  // ---------- 머리 ----------
  const head = new THREE.Group(); head.position.set(0, 1.2, 0); body.add(head);
  const skull = add(head, new THREE.SphereGeometry(0.27, 32, 24), mSkin, 0, 0, 0);
  skull.scale.set(1, 0.95, 0.96);
  add(head, new THREE.SphereGeometry(0.055, 12, 10), mSkin, -0.265, -0.02, 0).scale.set(0.55, 1, 0.8);
  add(head, new THREE.SphereGeometry(0.055, 12, 10), mSkin, 0.265, -0.02, 0).scale.set(0.55, 1, 0.8);
  for (const sx of [-1, 1]) {
    const eye = add(head, new THREE.SphereGeometry(0.052, 18, 14), mBlack, 0.095 * sx, 0.025, 0.228);
    eye.scale.set(0.95, 1.12, 0.55);
    add(head, new THREE.SphereGeometry(0.017, 10, 8), mWhite, 0.095 * sx + 0.016, 0.048, 0.262);
    const cheek = add(head, new THREE.SphereGeometry(0.05, 12, 10), mat(0xf0a48c, { rough: 0.8, extra: { transparent: true, opacity: 0.55 } }), 0.17 * sx, -0.065, 0.198);
    cheek.scale.set(1, 0.72, 0.28); cheek.castShadow = false;
  }
  const mouth = add(head, new THREE.TorusGeometry(0.036, 0.0085, 6, 14, Math.PI), mat(0x7a3f36, { rough: 0.6 }), 0, -0.082, 0.25, -0.18, 0, Math.PI);
  mouth.castShadow = false;
  // 파란 돔 모자 (비닐 토이 느낌)
  const hat = new THREE.Group(); hat.position.set(0, 0.1, 0); head.add(hat);
  const dome = add(hat, new THREE.SphereGeometry(0.322, 30, 16, 0, Math.PI * 2, 0, Math.PI * 0.4), mat(hatHex, { rough: 0.36 }), 0, 0, 0);
  dome.scale.set(1, 0.92, 1);
  add(hat, new THREE.TorusGeometry(0.3, 0.048, 10, 32), mat(trimHex, { rough: 0.42 }), 0, 0.005, 0, Math.PI / 2, 0, 0);
  add(hat, new THREE.TorusGeometry(0.319, 0.016, 8, 32), mat(0xf6eed9, { rough: 0.6 }), 0, 0.045, 0, Math.PI / 2, 0, 0).castShadow = false;
  add(hat, new THREE.SphereGeometry(0.04, 12, 10), mat(trimHex, { rough: 0.45 }), 0, 0.295, 0);

  // ---------- 등에 멘 잔디 자루(기본) ----------
  const bag = new THREE.Group(); bag.position.set(0, 0.78, -0.25); body.add(bag);
  const sackMat = mat(0xc3a874, { rough: 0.95 });
  const sack = add(bag, new THREE.SphereGeometry(0.18, 20, 16), sackMat, 0, 0, -0.02);
  sack.scale.set(0.82, 0.98, 0.55);
  add(bag, new THREE.CylinderGeometry(0.055, 0.07, 0.075, 12), mat(0xa58652, { rough: 0.8 }), 0, 0.195, -0.02);
  add(bag, new THREE.TorusGeometry(0.065, 0.015, 8, 18), mat(0x8a6a3c, { rough: 0.7 }), 0, 0.178, -0.02, Math.PI / 2, 0, 0);
  add(bag, new THREE.BoxGeometry(0.055, 0.36, 0.035), mDark, -0.13, 0.06, 0.225, 0.35, 0, 0);
  add(bag, new THREE.BoxGeometry(0.055, 0.36, 0.035), mDark, 0.13, 0.06, 0.225, 0.35, 0, 0);
  const bagTuft = new THREE.Group(); bagTuft.position.set(0, 0.22, -0.02); bag.add(bagTuft);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(bagTuft, new THREE.ConeGeometry(0.05, 0.22, 8), mGreen, Math.cos(a) * 0.05, 0.06, Math.sin(a) * 0.05, Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
  }

  // ---------- 도구 그룹 ----------
  const held = new THREE.Group(); held.position.set(0, -0.35, 0.03); armR.add(held);
  const back = new THREE.Group(); body.add(back);
  const tools = {};
  let spin = {}; // 회전 부품들

  // 1) 맨손: 장갑 (작은 손수건) — 손에 아무것도 없음
  {
    const g = new THREE.Group(); held.add(g); g.visible = false; tools.bare = g;
  }
  // 2) 스크래퍼
  {
    const g = new THREE.Group(); held.add(g); g.visible = false;
    add(g, new THREE.CylinderGeometry(0.028, 0.034, 0.26, 12), mat(0x9b6a3e, { rough: 0.7 }), 0, 0, 0.08, Math.PI / 2, 0, 0);
    add(g, new THREE.BoxGeometry(0.27, 0.022, 0.2), mMetal, 0, -0.025, 0.29, 0.42, 0, 0);
    add(g, new THREE.BoxGeometry(0.29, 0.03, 0.035), mDark, 0, 0.0, 0.19, 0.42, 0, 0);
    tools.scraper = g;
  }
  // 3) 접착테이프 롤러
  {
    const g = new THREE.Group(); held.add(g); g.visible = false;
    add(g, new THREE.CylinderGeometry(0.03, 0.034, 0.24, 12), mCream, 0, 0, 0.07, Math.PI / 2, 0, 0);
    add(g, new THREE.BoxGeometry(0.035, 0.03, 0.26), mTeal, -0.085, 0, 0.24);
    add(g, new THREE.BoxGeometry(0.035, 0.03, 0.26), mTeal, 0.085, 0, 0.24);
    const drumGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.3, 22); drumGeo.rotateZ(Math.PI / 2);
    spin.tape = add(g, drumGeo, new THREE.MeshStandardMaterial({ map: drumTexture(), roughness: 0.75 }), 0, 0, 0.34);
    add(g, new THREE.CylinderGeometry(0.03, 0.03, 0.34, 10).rotateZ(Math.PI / 2), mCream, 0, 0, 0.34);
    tools.tape = g;
  }
  // 4) 회오리 청소기
  {
    const g = new THREE.Group(); back.add(g); g.visible = false;
    const tank = add(g, new THREE.CapsuleGeometry(0.155, 0.22, 8, 18), mat(0x7f9fb8, { rough: 0.36, metal: 0.35 }), 0, 0.86, -0.34);
    tank.scale.set(1, 1, 0.86);
    add(g, new THREE.CylinderGeometry(0.11, 0.12, 0.07, 18), mat(0xe7edf0, { rough: 0.4, metal: 0.3 }), 0, 1.09, -0.34);
    add(g, new THREE.TorusGeometry(0.065, 0.014, 8, 18), mYellow, 0, 1.125, -0.34, Math.PI / 2, 0, 0);
    add(g, new THREE.CylinderGeometry(0.045, 0.045, 0.02, 14), mBrass, 0.07, 0.95, -0.19, Math.PI / 2, 0, 0);
    add(g, new THREE.BoxGeometry(0.055, 0.34, 0.035), mDark, -0.13, 0.9, 0.15, 0.3, 0, 0);
    add(g, new THREE.BoxGeometry(0.055, 0.34, 0.035), mDark, 0.13, 0.9, 0.15, 0.3, 0, 0);
    tube(g, [[0.14, 1.05, -0.33], [0.38, 1.02, -0.12], [0.42, 0.78, 0.16], [0.3, 0.62, 0.06]], 0.045, mDark);
    tools.vacuum = g;
    const ng = new THREE.Group(); held.add(ng); ng.visible = false;
    add(ng, new THREE.ConeGeometry(0.13, 0.36, 20, 1, true), mat(0x55606a, { rough: 0.4, metal: 0.4, extra: { side: THREE.DoubleSide } }), 0, -0.02, 0.32, Math.PI / 2 + 0.25, 0, 0);
    add(ng, new THREE.CylinderGeometry(0.04, 0.045, 0.2, 12), mDark, 0, 0, 0.06, Math.PI / 2, 0, 0);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.6, depthWrite: false });
    const sw = new THREE.Group(); sw.position.set(0, -0.02, 0.4); sw.rotation.x = Math.PI / 2 + 0.25; ng.add(sw);
    for (let i = 0; i < 3; i++) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(0.2 + i * 0.07, 0.014, 6, 26, Math.PI * 1.3), ringMat.clone());
      t.rotation.z = i * 2.1; sw.add(t);
    }
    spin.vacuumSwirl = sw;
    tools.vacuumNozzle = ng;
  }
  // 5) 등에 멘 송풍기
  {
    const g = new THREE.Group(); back.add(g); g.visible = false;
    add(g, new THREE.BoxGeometry(0.37, 0.31, 0.21), mOrange, 0, 0.95, -0.35);
    const ventMat = new THREE.MeshStandardMaterial({ map: ventTexture(), roughness: 0.55 });
    const vent = add(g, new THREE.PlaneGeometry(0.3, 0.24), ventMat, 0, 0.95, -0.458, 0, Math.PI, 0); vent.castShadow = false;
    add(g, new THREE.BoxGeometry(0.39, 0.04, 0.23), mat(0xb55a1d, { rough: 0.5 }), 0, 1.115, -0.35);
    add(g, new THREE.BoxGeometry(0.2, 0.045, 0.07), mDark, 0, 1.16, -0.35);
    add(g, new THREE.CylinderGeometry(0.1, 0.1, 0.28, 18).rotateZ(Math.PI / 2), mCreamTank, 0, 0.735, -0.36);
    add(g, new THREE.SphereGeometry(0.1, 16, 12), mCreamTank, -0.14, 0.735, -0.36);
    add(g, new THREE.SphereGeometry(0.1, 16, 12), mCreamTank, 0.14, 0.735, -0.36);
    add(g, new THREE.CylinderGeometry(0.03, 0.03, 0.05, 10), mBrass, 0.14, 0.81, -0.3, 0, 0, Math.PI / 2);
    add(g, new THREE.BoxGeometry(0.06, 0.38, 0.035), mDark, -0.14, 0.92, 0.15, 0.32, 0, 0);
    add(g, new THREE.BoxGeometry(0.06, 0.38, 0.035), mDark, 0.14, 0.92, 0.15, 0.32, 0, 0);
    tube(g, [[0.19, 0.84, -0.35], [0.42, 0.78, -0.2], [0.46, 0.6, 0.05], [0.34, 0.58, 0.14]], 0.042, mDark);
    tools.blower = g;
    const ng = new THREE.Group(); held.add(ng); ng.visible = false;
    add(ng, new THREE.CylinderGeometry(0.032, 0.04, 0.62, 14).rotateX(Math.PI / 2), mYellow, 0.02, 0, 0.36);
    add(ng, new THREE.CylinderGeometry(0.052, 0.036, 0.14, 14).rotateX(Math.PI / 2), mDark, 0.02, 0, 0.72);
    add(ng, new THREE.CylinderGeometry(0.045, 0.045, 0.1, 12).rotateX(Math.PI / 2), mDark, -0.02, 0, 0.08);
    add(ng, new THREE.TorusGeometry(0.05, 0.012, 6, 14), mBrass, -0.02, 0, 0.03, Math.PI / 2, 0, 0);
    tools.blowerNozzle = ng;
  }
  // 6) 대형 잔디 벗기기 기계 (밀고 다니는 바퀴형)
  {
    const g = new THREE.Group(); g.position.set(0, 0, 1.04); g.scale.setScalar(1.16); root.add(g); g.visible = false;
    const mBody = mat(0xefe2b4, { rough: 0.5 });
    const mBand = mat(hatHex, { rough: 0.5 });
    add(g, new THREE.BoxGeometry(1.12, 0.32, 0.66), mBody, 0, 0.44, 0);
    add(g, new THREE.BoxGeometry(1.14, 0.1, 0.68), mBand, 0, 0.5, 0);
    add(g, new THREE.BoxGeometry(1.15, 0.035, 0.69), mYellow, 0, 0.585, 0);
    add(g, new THREE.BoxGeometry(1.05, 0.05, 0.6), mat(0x3f7d4a, { rough: 0.6 }), 0, 0.275, 0);
    const hump = add(g, new THREE.SphereGeometry(0.3, 20, 14), mBand, 0, 0.63, -0.1); hump.scale.set(1.3, 0.62, 1.25);
    add(g, new THREE.CylinderGeometry(0.05, 0.055, 0.16, 12), mDark, 0.42, 0.74, -0.24);
    add(g, new THREE.SphereGeometry(0.05, 12, 10), mAmber, -0.38, 0.73, -0.2).castShadow = false;
    wheel(g, 0.19, 0.1, 0.58, 0.19, 0.23, mYellow, mMetal);
    wheel(g, 0.19, 0.1, -0.58, 0.19, 0.23, mYellow, mMetal);
    wheel(g, 0.19, 0.1, 0.58, 0.19, -0.23, mYellow, mMetal);
    wheel(g, 0.19, 0.1, -0.58, 0.19, -0.23, mYellow, mMetal);
    const drumGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.98, 26); drumGeo.rotateZ(Math.PI / 2);
    spin.mowerDrum = add(g, drumGeo, mMetal, 0, 0.23, 0.41);
    add(spin.mowerDrum, new THREE.CylinderGeometry(0.11, 0.11, 1.0, 16).rotateZ(Math.PI / 2), mBand);
    tube(g, [[-0.3, 0.62, -0.32], [-0.52, 0.5, -0.1], [-0.5, 0.27, 0.28], [-0.3, 0.25, 0.4]], 0.05, mDark);
    add(g, new THREE.CylinderGeometry(0.028, 0.028, 0.5, 10), mDark, -0.24, 0.76, -0.5, 1.0, 0, 0);
    add(g, new THREE.CylinderGeometry(0.028, 0.028, 0.5, 10), mDark, 0.24, 0.76, -0.5, 1.0, 0, 0);
    add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.56, 10).rotateZ(Math.PI / 2), mDark, 0, 0.95, -0.71);
    // 뒤로 말려 나온 잔디 롤 (기계 뒤쪽에 살짝 보이게)
    const rollGeo = new THREE.CylinderGeometry(0.17, 0.17, 1.05, 18); rollGeo.rotateZ(Math.PI / 2);
    tools.mowerRoll = add(g, rollGeo, mTurfRoll, 0, 0.18, 0.72);
    tools.mower = g;
  }
  // 7) 트랙터 박피기 (탑승)
  {
    const g = new THREE.Group(); root.add(g); g.visible = false;
    add(g, new THREE.BoxGeometry(1.0, 0.36, 2.3), mGreenDark, 0, 0.66, 0.1);
    add(g, new THREE.BoxGeometry(0.86, 0.5, 1.0), mGreen, 0, 0.98, 0.92);
    add(g, new THREE.BoxGeometry(0.88, 0.12, 1.02), mYellow, 0, 1.0, 0.93);
    add(g, new THREE.BoxGeometry(0.72, 0.34, 0.06), mCharcoal, 0, 0.96, 1.44);
    for (let i = 0; i < 5; i++) add(g, new THREE.BoxGeometry(0.06, 0.26, 0.02), mMetal, -0.26 + i * 0.13, 0.96, 1.475);
    add(g, new THREE.SphereGeometry(0.085, 14, 10), mAmber, 0.3, 1.26, 1.3).castShadow = false;
    add(g, new THREE.SphereGeometry(0.085, 14, 10), mAmber, -0.3, 1.26, 1.3).castShadow = false;
    // 배기통
    add(g, new THREE.CylinderGeometry(0.035, 0.045, 1.0, 12), mCharcoal, 0.36, 1.5, 0.82);
    add(g, new THREE.CylinderGeometry(0.055, 0.045, 0.1, 12), mMetal, 0.36, 2.02, 0.82);
    // 좌석 & 핸들
    add(g, new THREE.BoxGeometry(0.52, 0.12, 0.46), mCharcoal, 0, 0.98, -0.42);
    add(g, new THREE.BoxGeometry(0.52, 0.44, 0.1), mCharcoal, 0, 1.24, -0.66);
    add(g, new THREE.CylinderGeometry(0.035, 0.04, 0.42, 10), mCharcoal, 0, 1.12, 0.06, 0.5, 0, 0);
    add(g, new THREE.TorusGeometry(0.17, 0.028, 8, 22), mCharcoal, 0, 1.32, 0.16, 0.35, 0, 0);
    // 흙받이 & 배기구
    add(g, new THREE.BoxGeometry(0.26, 0.1, 0.95), mGreen, -0.78, 1.1, -0.32);
    add(g, new THREE.BoxGeometry(0.26, 0.1, 0.95), mGreen, 0.78, 1.1, -0.32);
    // 바퀴
    const wl = [wheel(g, 0.48, 0.32, -0.74, 0.48, -0.36, mRubber, mYellow), wheel(g, 0.48, 0.32, 0.74, 0.48, -0.36, mRubber, mYellow)];
    const wf = [wheel(g, 0.31, 0.24, -0.64, 0.31, 1.02, mRubber, mYellow), wheel(g, 0.31, 0.24, 0.64, 0.31, 1.02, mRubber, mYellow)];
    spin.tractorWheels = [...wl, ...wf];
    // 앞쪽 박피 헤더 (넓은 회전 드럼)
    const dr = new THREE.CylinderGeometry(0.27, 0.27, 2.35, 22); dr.rotateZ(Math.PI / 2);
    spin.tractorDrum = add(g, dr, mTurfRoll, 0, 0.3, 1.62);
    add(g, new THREE.CylinderGeometry(0.08, 0.08, 2.4, 12).rotateZ(Math.PI / 2), mMetal, 0, 0.3, 1.62);
    strut(g, [-0.42, 0.55, 1.25], [-1.02, 0.34, 1.5], 0.09, mCharcoal);
    strut(g, [0.42, 0.55, 1.25], [1.02, 0.34, 1.5], 0.09, mCharcoal);
    add(g, new THREE.BoxGeometry(2.45, 0.06, 0.34), mGreen, 0, 0.62, 1.6);
    tools.tractor = g;
    tools.tractorSeat = { y: 0.99, z: -0.42 };
  }
  // 8) 산림 벌목·지표 박피기 (탑승 · 대형 회전 톱)
  {
    const g = new THREE.Group(); root.add(g); g.visible = false;
    for (const sx of [-1, 1]) {
      add(g, new THREE.BoxGeometry(0.56, 0.58, 2.7), mCharcoal, sx * 0.95, 0.34, 0.1);
      add(g, new THREE.BoxGeometry(0.6, 0.08, 2.76), mRubber, sx * 0.95, 0.61, 0.1);
      for (let i = 0; i < 4; i++) add(g, new THREE.CylinderGeometry(0.2, 0.2, 0.6, 14).rotateZ(Math.PI / 2), mMetal, sx * 0.95, 0.3, -0.85 + i * 0.62);
    }
    add(g, new THREE.BoxGeometry(1.75, 0.38, 2.2), mGreenDark, 0, 0.78, 0.1);
    add(g, new THREE.BoxGeometry(1.7, 0.16, 2.25), mHazard, 0, 0.62, 0.1);
    // 캡 (프레임 + 유리 + 지붕)
    for (const sx of [-1, 1]) for (const sz of [-0.62, 0.42]) add(g, new THREE.BoxGeometry(0.09, 1.05, 0.09), mCharcoal, sx * 0.62, 1.48, sz);
    add(g, new THREE.BoxGeometry(1.5, 0.12, 1.25), mGreen, 0, 2.06, -0.1);
    add(g, new THREE.BoxGeometry(0.06, 0.92, 1.05), mGlass, 0, 1.5, 0.42, 0, 0, 0);
    for (const sx of [-1, 1]) add(g, new THREE.BoxGeometry(0.04, 0.8, 0.95), mGlass, sx * 0.62, 1.5, -0.1);
    add(g, new THREE.BoxGeometry(0.6, 0.1, 0.5), mCharcoal, 0, 1.06, -0.25);
    add(g, new THREE.BoxGeometry(0.6, 0.42, 0.1), mCharcoal, 0, 1.32, -0.56);
    add(g, new THREE.SphereGeometry(0.09, 12, 10), mAmber, 0, 2.18, 0.38).castShadow = false;
    // 엔진룸
    add(g, new THREE.BoxGeometry(1.32, 0.62, 0.86), mYellowGreen, 0, 1.12, 0.82);
    add(g, new THREE.BoxGeometry(1.36, 0.1, 0.9), mCharcoal, 0, 1.42, 0.82);
    add(g, new THREE.CylinderGeometry(0.05, 0.06, 0.7, 12), mCharcoal, -0.5, 1.75, 0.72);
    // 붐 + 대형 원형 톱
    strut(g, [-0.72, 1.2, 0.55], [-0.55, 1.05, 2.1], 0.16, mCharcoal);
    strut(g, [0.72, 1.2, 0.55], [0.55, 1.05, 2.1], 0.16, mCharcoal);
    strut(g, [-0.5, 1.9, 0.4], [-0.55, 1.25, 2.0], 0.12, mMetal);
    strut(g, [0.5, 1.9, 0.4], [0.55, 1.25, 2.0], 0.12, mMetal);
    const saw = sawDisc(0.9, 0.09, mMetal, mCharcoal, 18);
    saw.position.set(0, 0.95, 2.18); g.add(saw); spin.forestSaw = saw;
    add(g, new THREE.BoxGeometry(0.5, 0.5, 0.4), mCharcoal, 0, 0.95, 2.0);
    // 집게 발톱
    strut(g, [-0.95, 1.3, 1.35], [-1.25, 0.85, 2.25], 0.12, mOrange);
    strut(g, [0.95, 1.3, 1.35], [1.25, 0.85, 2.25], 0.12, mOrange);
    add(g, new THREE.ConeGeometry(0.13, 0.4, 8), mDarkSteel, -1.28, 0.78, 2.4, 1.2, 0, 0.3);
    add(g, new THREE.ConeGeometry(0.13, 0.4, 8), mDarkSteel, 1.28, 0.78, 2.4, 1.2, 0, -0.3);
    tools.forest = g;
    tools.forestSeat = { y: 1.02, z: -0.25 };
  }
  // 9) 해수 펌프 트럭 (탑승 · 물대포)
  {
    const g = new THREE.Group(); root.add(g); g.visible = false;
    add(g, new THREE.BoxGeometry(1.5, 0.4, 3.6), mCharcoal, 0, 0.72, 0.1);
    add(g, new THREE.BoxGeometry(1.54, 0.18, 3.5), mBlueGrey, 0, 0.92, 0.1);
    // 탱크 (가로 원통)
    const tankGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.9, 24); tankGeo.rotateX(Math.PI / 2);
    add(g, tankGeo, mCreamTank, 0, 1.52, -0.62);
    for (const z of [-1.05, -0.62, -0.18]) {
      const bandGeo = new THREE.CylinderGeometry(0.64, 0.64, 0.1, 24); bandGeo.rotateX(Math.PI / 2);
      add(g, bandGeo, mBlueGrey, 0, 1.52, z);
    }
    add(g, new THREE.CylinderGeometry(0.16, 0.16, 0.1, 14), mBlueGrey, 0, 2.17, -0.62);
    add(g, new THREE.CylinderGeometry(0.04, 0.04, 0.9, 8), mMetal, 0.6, 1.7, -0.8, 0.2, 0, -0.35);
    // 운전석 캡 (프레임+유리) — 캐릭터가 보이게
    for (const sx of [-1, 1]) for (const sz of [0.52, 1.42]) add(g, new THREE.BoxGeometry(0.09, 1.05, 0.09), mBlueGrey, sx * 0.72, 1.44, sz);
    add(g, new THREE.BoxGeometry(1.6, 0.12, 1.1), mBlueGrey, 0, 2.02, 0.97);
    add(g, new THREE.BoxGeometry(1.4, 0.9, 0.05), mGlass, 0, 1.48, 1.44);
    for (const sx of [-1, 1]) add(g, new THREE.BoxGeometry(0.04, 0.85, 0.85), mGlass, sx * 0.72, 1.48, 0.97);
    add(g, new THREE.BoxGeometry(0.55, 0.1, 0.5), mCharcoal, 0, 1.08, 0.82);
    add(g, new THREE.BoxGeometry(0.55, 0.42, 0.1), mCharcoal, 0, 1.34, 0.56);
    add(g, new THREE.CylinderGeometry(0.15, 0.15, 0.05, 16).rotateX(1.1), mCharcoal, 0, 1.42, 1.22);
    add(g, new THREE.SphereGeometry(0.08, 12, 10), mAmber, 0, 2.14, 1.15).castShadow = false;
    // 앞 범퍼 & 헤드라이트
    add(g, new THREE.BoxGeometry(1.58, 0.24, 0.14), mMetal, 0, 0.74, 1.86);
    add(g, new THREE.SphereGeometry(0.09, 12, 10), mAmber, -0.5, 0.95, 1.84).castShadow = false;
    add(g, new THREE.SphereGeometry(0.09, 12, 10), mAmber, 0.5, 0.95, 1.84).castShadow = false;
    // 물대포 (캡 위)
    add(g, new THREE.CylinderGeometry(0.14, 0.2, 0.8, 18).rotateX(Math.PI / 2), mMetal, 0, 2.34, 1.2);
    add(g, new THREE.CylinderGeometry(0.26, 0.16, 0.3, 18).rotateX(Math.PI / 2), mBlueGrey, 0, 2.34, 1.72);
    add(g, new THREE.TorusGeometry(0.27, 0.035, 8, 22), mYellow, 0, 2.34, 1.87);
    tube(g, [[0.2, 2.0, -0.5], [0.3, 2.35, 0.1], [0.12, 2.38, 0.9]], 0.07, mDarkSteel);
    // 바퀴 6개
    spin.pumpWheels = [
      wheel(g, 0.42, 0.3, -0.74, 0.42, 1.15, mRubber, mBlueGrey), wheel(g, 0.42, 0.3, 0.74, 0.42, 1.15, mRubber, mBlueGrey),
      wheel(g, 0.42, 0.3, -0.74, 0.42, -0.35, mRubber, mBlueGrey), wheel(g, 0.42, 0.3, 0.74, 0.42, -0.35, mRubber, mBlueGrey),
      wheel(g, 0.42, 0.3, -0.74, 0.42, -1.15, mRubber, mBlueGrey), wheel(g, 0.42, 0.3, 0.74, 0.42, -1.15, mRubber, mBlueGrey),
    ];
    tools.pump = g;
    tools.pumpSeat = { y: 1.04, z: 0.72 };
  }
  // 10) 대륙 커터 (초대형 메가 머신)
  {
    const g = new THREE.Group(); root.add(g); g.visible = false;
    // 중앙 기둥 + 플랫폼
    add(g, new THREE.CylinderGeometry(0.6, 0.85, 2.4, 20), mDarkSteel, 0, 1.2, 0);
    add(g, new THREE.CylinderGeometry(1.5, 1.7, 0.22, 28), mBlueGrey, 0, 2.42, 0);
    add(g, new THREE.TorusGeometry(1.5, 0.08, 8, 36), mYellow, 0, 2.55, 0, Math.PI / 2, 0, 0);
    // 4개 다리
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      strut(g, [sx * 0.7, 2.2, sz * 0.7], [sx * 2.4, 1.3, sz * 1.8], 0.36, mCharcoal);
      strut(g, [sx * 2.4, 1.3, sz * 1.8], [sx * 3.2, 0.25, sz * 2.6], 0.3, mDarkSteel);
      add(g, new THREE.CylinderGeometry(0.7, 0.85, 0.26, 18), mCharcoal, sx * 3.25, 0.13, sz * 2.65);
      strut(g, [sx * 0.9, 1.2, sz * 0.9], [sx * 2.2, 0.9, sz * 1.7], 0.12, mMetal);
    }
    // 바깥 링 프레임
    add(g, new THREE.TorusGeometry(4.2, 0.24, 12, 56), mDarkSteel, 0, 1.9, 0.4, Math.PI / 2, 0, 0);
    add(g, new THREE.TorusGeometry(4.2, 0.1, 8, 56), mHazard, 0, 2.16, 0.4, Math.PI / 2, 0, 0).scale.set(1, 1, 1);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      strut(g, [Math.cos(a) * 0.8, 2.5, Math.sin(a) * 0.8], [Math.cos(a) * 4.2, 1.95, 0.4 + Math.sin(a) * 4.2], 0.16, mBlueGrey);
    }
    // 3개의 거대 회전 커터 디스크 (앞쪽)
    spin.continentSaws = [];
    for (const [x, z, r] of [[-2.4, 3.3, 1.15], [2.4, 3.3, 1.15], [0, 4.0, 1.4]]) {
      strut(g, [x * 0.4, 1.9, 1.2], [x, 0.95, z], 0.22, mCharcoal);
      const saw = sawDisc(r, 0.14, mMetal, mCharcoal, 20);
      saw.position.set(x, 0.95 + r * 0.85, z); g.add(saw); spin.continentSaws.push(saw);
      add(g, new THREE.BoxGeometry(r * 1.1, r * 1.1, 0.3), mBlueGrey, x, 0.95 + r * 0.85, z - 0.3);
    }
    // 경고등 · 콘솔
    for (const x of [-1.4, 1.4]) add(g, new THREE.SphereGeometry(0.14, 12, 10), mAmber, x, 2.68, 0.9).castShadow = false;
    add(g, new THREE.BoxGeometry(0.9, 0.45, 0.5), mCharcoal, 0, 2.78, 1.05);
    add(g, new THREE.BoxGeometry(0.7, 0.25, 0.06), mAmber, 0, 2.85, 1.32);
    add(g, new THREE.TorusGeometry(0.55, 0.05, 8, 24, Math.PI), mBlueGrey, 0, 2.55, -0.6);
    tools.continent = g;
    tools.continentSeat = { y: 2.55, z: 0.0 };
  }
  // 11) 행성 박피기 (행성급 초대형 메가 머신)
  {
    const g = new THREE.Group(); root.add(g); g.visible = false;
    // 거대한 앞 롤러 드럼 (폭 9m)
    const rollGeo = new THREE.CylinderGeometry(1.5, 1.5, 9.0, 30); rollGeo.rotateZ(Math.PI / 2);
    spin.planetRoller = add(g, rollGeo, mTurfRoll, 0, 1.55, 4.6);
    add(g, new THREE.CylinderGeometry(0.4, 0.4, 9.3, 16).rotateZ(Math.PI / 2), mMetal, 0, 1.55, 4.6);
    for (let i = 0; i < 6; i++) {
      const ring = add(g, new THREE.TorusGeometry(1.56, 0.08, 8, 30), mDarkSteel, -3.75 + i * 1.5, 1.55, 4.6, 0, Math.PI / 2, 0);
      void ring;
    }
    // 대형 회전 링 + 궤도 톱날 아치
    const orbit = new THREE.Group(); g.add(orbit); spin.planetOrbit = orbit;
    add(orbit, new THREE.TorusGeometry(6.6, 0.34, 12, 72), mDarkSteel, 0, 2.6, 0, Math.PI / 2, 0, 0);
    add(orbit, new THREE.TorusGeometry(6.6, 0.12, 8, 72), mYellow, 0, 2.98, 0, Math.PI / 2, 0, 0);
    for (let i = 0; i < 3; i++) {
      const arc = new THREE.Group(); arc.rotation.y = (i / 3) * Math.PI * 2 + 0.5; orbit.add(arc);
      const blade = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.55, 8, 22, Math.PI * 0.42), i === 0 ? mDarkSteel : mBlueGrey);
      blade.rotation.x = Math.PI / 2; blade.position.y = 1.35; blade.castShadow = true; arc.add(blade);
      const edge = new THREE.Mesh(new THREE.TorusGeometry(5.6, 0.16, 6, 22, Math.PI * 0.42), mHazard);
      edge.rotation.x = Math.PI / 2; edge.position.y = 1.86; arc.add(edge);
      strut(arc, [5.1, 2.6, 0], [5.6, 1.5, 0], 0.2, mCharcoal);
    }
    // 중앙 타워 + 돔 캡
    add(g, new THREE.CylinderGeometry(0.9, 1.6, 2.8, 22), mDarkSteel, 0, 4.0, 0);
    add(g, new THREE.CylinderGeometry(1.6, 1.9, 0.3, 26), mBlueGrey, 0, 5.5, 0);
    add(g, new THREE.TorusGeometry(1.6, 0.09, 8, 32), mYellow, 0, 5.66, 0, Math.PI / 2, 0, 0);
    // 반투명 돔 리브
    const domeGeo = new THREE.SphereGeometry(1.75, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.42);
    add(g, domeGeo, mGlass, 0, 5.62, 0);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const rib = new THREE.Mesh(new THREE.TorusGeometry(1.76, 0.045, 6, 16, Math.PI * 0.42), mBlueGrey);
      rib.position.set(0, 5.62, 0); rib.rotation.y = a; rib.castShadow = true; g.add(rib);
    }
    // 회전하는 부유 링 2개
    spin.planetRings = [];
    for (const [r, y, c] of [[2.6, 7.2, mYellow], [3.4, 8.2, mBlueGrey]]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.09, 8, 44), c);
      ring.position.y = y; ring.rotation.x = Math.PI / 2; g.add(ring); spin.planetRings.push(ring);
    }
    add(g, new THREE.CylinderGeometry(0.1, 0.14, 1.2, 10), mCharcoal, 0, 6.9, 0);
    add(g, new THREE.SphereGeometry(0.22, 14, 10), mAmber, 0, 7.6, 0).castShadow = false;
    // 4개 안정화 다리 + 유압 스트럿
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      strut(g, [sx * 1.2, 3.2, sz * 1.2], [sx * 4.0, 1.6, sz * 3.6], 0.42, mCharcoal);
      strut(g, [sx * 4.0, 1.6, sz * 3.6], [sx * 4.8, 0.25, sz * 4.4], 0.36, mDarkSteel);
      add(g, new THREE.CylinderGeometry(0.95, 1.15, 0.3, 18), mCharcoal, sx * 4.85, 0.15, sz * 4.45);
      strut(g, [sx * 1.4, 2.0, sz * 1.4], [sx * 3.8, 1.0, sz * 3.4], 0.14, mMetal);
    }
    // 롤러 연결 암 + 케이블
    strut(g, [-1.1, 2.2, 1.4], [-3.6, 1.6, 4.4], 0.3, mBlueGrey);
    strut(g, [1.1, 2.2, 1.4], [3.6, 1.6, 4.4], 0.3, mBlueGrey);
    tube(g, [[-0.9, 5.3, 0.4], [-2.4, 4.6, 2.0], [-3.8, 2.6, 4.3]], 0.09, mCharcoal);
    tube(g, [[0.9, 5.3, 0.4], [2.4, 4.6, 2.0], [3.8, 2.6, 4.3]], 0.09, mCharcoal);
    // 조종 콘솔 & 레버
    add(g, new THREE.BoxGeometry(1.3, 0.45, 0.45), mCharcoal, 0, 5.85, 0.92);
    add(g, new THREE.BoxGeometry(1.0, 0.26, 0.06), mAmber, 0, 5.95, 1.16);
    for (const x of [-0.4, 0.4]) { add(g, new THREE.CylinderGeometry(0.035, 0.045, 0.4, 8), mDark, x, 6.15, 0.86); add(g, new THREE.SphereGeometry(0.07, 10, 8), mYellow, x, 6.36, 0.86); }
    tools.planet = g;
    tools.planetSeat = { y: 5.62, z: 0.0 };
  }

  // ---------- 도구 전환 ----------
  let currentTool = 'bare';
  function setTool(id) {
    currentTool = id;
    const t = TOOL_LIST_SETTER(id);
    for (const k of ['scraper', 'tape', 'vacuum', 'vacuumNozzle', 'blower', 'blowerNozzle', 'mower', 'tractor', 'forest', 'pump', 'continent', 'planet']) {
      if (tools[k]) tools[k].visible = (k === t.key || k === t.key + 'Nozzle');
    }
    const heavyBack = id === 'blower' || id === 'vacuum';
    bag.visible = !heavyBack && !t.seated && id !== 'mower';
    if (spin.vacuumSwirl) spin.vacuumSwirl.visible = false;
    return t;
  }
  function TOOL_LIST_SETTER(id) {
    const keys = ['bare', 'scraper', 'tape', 'vacuum', 'blower', 'mower', 'tractor', 'forest', 'pump', 'continent', 'planet'];
    const key = keys.includes(id) ? id : 'bare';
    const seat = key === 'tractor' ? tools.tractorSeat : key === 'forest' ? tools.forestSeat : key === 'pump' ? tools.pumpSeat
      : key === 'continent' ? tools.continentSeat : key === 'planet' ? tools.planetSeat : null;
    return { key, seated: !!seat, seat };
  }

  let t = 0, phase = 0;
  function update(dt, s) {
    t += dt;
    const ts = TOOL_LIST_SETTER(s.tool || currentTool);
    const seated = ts.seated;
    const mv = s.moving ? Math.min(1.3, s.speedRatio || 1) : 0;
    phase += dt * 9.2 * mv;
    const sw = Math.sin(phase), sw2 = Math.sin(phase * 2);
    if (seated) {
      body.position.set(0, ts.seat.y, ts.seat.z);
      legL.rotation.x = -1.25; legR.rotation.x = -1.25;
      legL.rotation.z = 0.15; legR.rotation.z = -0.15;
      legL.position.set(-0.15, 0.62, 0.08); legR.position.set(0.15, 0.62, 0.08);
      body.rotation.x = 0.04; body.rotation.z = 0;
      armL.rotation.x = -1.05; armR.rotation.x = -1.05; armL.rotation.z = 0.28; armR.rotation.z = -0.28;
      head.rotation.set(0, 0, 0);
    } else {
      body.position.set(0, Math.abs(sw2) * 0.032 * mv, 0);
      legL.position.set(-0.13, 0.54, 0); legR.position.set(0.13, 0.54, 0);
      legL.rotation.set(sw * 0.62 * mv, 0, 0); legR.rotation.set(-sw * 0.62 * mv, 0, 0);
      armL.rotation.set(-sw * 0.5 * mv, 0, 0.14); armR.rotation.set(sw * 0.5 * mv, 0, -0.14);
      body.rotation.x = mv * 0.05; body.rotation.z = sw * 0.025 * mv;
      head.rotation.x = -mv * 0.03; head.rotation.z = -sw * 0.02 * mv;
    }
    const acting = s.acting && s.mode === 'peel';
    if (acting) {
      const tk = s.tool;
      if (!seated) {
        if (tk === 'mower') {
          body.rotation.x = 0.15; armL.rotation.x = armR.rotation.x = -1.02; armL.rotation.z = 0.3; armR.rotation.z = -0.3;
        } else if (tk === 'blower') {
          body.rotation.x = 0.17 + Math.sin(t * 26) * 0.01;
          armR.rotation.x = -0.78 + Math.sin(t * 9) * 0.26; armR.rotation.z = -0.2 + Math.sin(t * 9) * 0.24; armL.rotation.x = -0.35;
        } else if (tk === 'vacuum') {
          body.rotation.x = 0.2; armR.rotation.x = -0.92 + Math.sin(t * 7) * 0.18; armR.rotation.z = -0.15 + Math.sin(t * 7) * 0.2; armL.rotation.x = -0.3;
        } else if (tk === 'tape') {
          body.rotation.x = 0.24; armR.rotation.x = -0.85 + Math.sin(t * 14) * 0.22; armL.rotation.x = -0.5;
        } else {
          body.rotation.x = 0.26; armR.rotation.x = -0.8 + Math.sin(t * 15) * 0.42; armR.rotation.z = -0.1; armL.rotation.x = -0.32 + Math.sin(t * 15 + 1) * 0.14;
        }
      } else {
        // 탑승 장비: 핸들 조작 + 몸 흔들림
        const shake = Math.sin(t * 22) * 0.02 * (tk === 'planet' || tk === 'continent' ? 1.6 : 1);
        armL.rotation.x = -1.0 + Math.sin(t * 8) * 0.12; armR.rotation.x = -1.0 - Math.sin(t * 8) * 0.12;
        body.rotation.z = shake;
      }
    } else if (s.acting && s.mode === 'stick') {
      body.rotation.x = 0.06;
      armR.rotation.x = -2.0 + Math.sin(t * 11) * 0.3; armR.rotation.z = -0.12;
      armL.rotation.x = -1.7 + Math.sin(t * 11 + 0.7) * 0.2; armL.rotation.z = 0.1;
    }
    // 회전 부품
    const on = !!acting;
    if (spin.tape) spin.tape.rotation.x += dt * (on && s.tool === 'tape' ? 9 : 0);
    if (spin.vacuumSwirl) { spin.vacuumSwirl.visible = !!(on && s.tool === 'vacuum'); spin.vacuumSwirl.rotation.z += dt * 10; }
    if (spin.mowerDrum) spin.mowerDrum.rotation.x += dt * (on && s.tool === 'mower' ? 14 : mv * 6);
    for (const w of (spin.tractorWheels || [])) w.rotation.x += dt * mv * 9;
    if (spin.tractorDrum) spin.tractorDrum.rotation.x += dt * (on && s.tool === 'tractor' ? 16 : mv * 5);
    if (spin.forestSaw) spin.forestSaw.rotation.z -= dt * (on && s.tool === 'forest' ? 22 : mv * 3);
    for (const w of (spin.pumpWheels || [])) w.rotation.x += dt * mv * 8;
    for (const sw2g of (spin.continentSaws || [])) sw2g.rotation.z += dt * (on && s.tool === 'continent' ? 9 : 0);
    if (spin.planetRoller) spin.planetRoller.rotation.x += dt * (on && s.tool === 'planet' ? 5.5 : mv * 2);
    if (spin.planetOrbit) spin.planetOrbit.rotation.y += dt * (on && s.tool === 'planet' ? 0.8 : 0.12);
    for (let i = 0; i < (spin.planetRings || []).length; i++) spin.planetRings[i].rotation.z += dt * (i ? -0.7 : 0.9) * (on ? 2.2 : 1);
    // 가방 잔디 뭉치
    const fill = s.cap > 0 ? Math.max(0, Math.min(1, s.carried / s.cap)) : 0;
    bagTuft.visible = fill > 0.001 && bag.visible;
    bagTuft.scale.set(0.55 + fill * 0.7, 0.25 + fill * 1.15, 0.55 + fill * 0.7);
    bag.scale.set(1, 0.94 + fill * 0.14, 1);
  }

  setTool('bare');
  return { root, body, head, armL, armR, legL, legR, bag, bagTuft, tools, spin, setTool, update, hatHex };
}

// ============================================================
// 1인칭(FP) 리그 — 카메라에 붙는 손·도구·콕핏 뷰 (카메라 로컬: 앞 = -Z)
// ============================================================
function fpMat(color, opts = {}) { return new THREE.MeshStandardMaterial({ color, roughness: opts.rough ?? 0.55, metalness: opts.metal ?? 0.05, ...(opts.extra || {}) }); }
function fpAdd(parent, geo, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = false; m.receiveShadow = false;
  parent.add(m); return m;
}
function fpStrut(parent, a, b, thick, material, round = false) {
  const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const geo = round ? new THREE.CylinderGeometry(thick, thick, len, 18) : new THREE.BoxGeometry(thick, thick, len);
  const m = new THREE.Mesh(geo, material);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.lookAt(vb);
  parent.add(m); return m;
}

export function createFirstPersonRig(colorSet) {
  const hatHex = new THREE.Color(colorSet.hat).getHex();
  const trimHex = new THREE.Color(colorSet.trim).getHex();
  const group = new THREE.Group();
  group.scale.setScalar(0.74); group.position.set(0, 0.045, -0.04);
  const rigs = {};
  const spin = {};
  const mSleeve = fpMat(trimHex, { rough: 0.7 });
  const mSleeveStripe = fpMat(0xf2d774, { rough: 0.6 });
  const mSkin = fpMat(SKIN, { rough: 0.58 });
  const mGlove = fpMat(0xe8dcc0, { rough: 0.75 });
  const mWood = fpMat(0x9b6a3e, { rough: 0.75 });
  const mMetal = fpMat(0xbfc6cc, { rough: 0.3, metal: 0.72 });
  const mDarkSteel = fpMat(0x555b62, { rough: 0.42, metal: 0.6 });
  const mDark = fpMat(0x3c3a38, { rough: 0.7 });
  const mCharcoal = fpMat(0x30343a, { rough: 0.7 });
  const mYellow = fpMat(0xe8c95a, { rough: 0.5 });
  const mYellowGreen = fpMat(0xcdd44f, { rough: 0.5 });
  const mGreen = fpMat(0x4f8f4a, { rough: 0.6 });
  const mGreenDark = fpMat(0x376b3d, { rough: 0.6 });
  const mOrange = fpMat(0xd97a35, { rough: 0.5 });
  const mCream = fpMat(0xf3ead2, { rough: 0.5 });
  const mBlueGrey = fpMat(0x4a7d9e, { rough: 0.45, metal: 0.25 });
  const mAmber = fpMat(0xf2b632, { rough: 0.4, extra: { emissive: 0x8a5a00, emissiveIntensity: 0.9 } });
  const mGlass = fpMat(0xcfe6f2, { rough: 0.1, metal: 0.05, extra: { transparent: true, opacity: 0.22 } });
  const mTurfRoll = new THREE.MeshStandardMaterial({ map: turfRollTexture(), roughness: 0.85 });
  const mDrum = new THREE.MeshStandardMaterial({ map: drumTexture(), roughness: 0.75 });
  const mDrumSafe = fpMat(0x55a03e, { rough: 0.72 });
  const mHazard = new THREE.MeshStandardMaterial({ map: hazardTexture(), roughness: 0.6 });
  const mWaterJet = new THREE.MeshBasicMaterial({ color: 0xcfeaf5, transparent: true, opacity: 0.55, depthWrite: false });

  // 팔 하나 만들기: 화면 아래 모서리에서 손(hand)까지 소매·손목커프·손·손가락
  function arm(parent, hand, side, opts = {}) {
    const g = new THREE.Group(); parent.add(g);
    const shoulder = [side * 0.3, -0.7, -0.42];
    const wrist = [hand[0] - side * 0.03, hand[1] - 0.085, hand[2] + 0.15];
    fpStrut(g, shoulder, wrist, 0.06, mSleeve, true);
    // 소매 끝 줄무늬 밴드
    const dir = [wrist[0] - shoulder[0], wrist[1] - shoulder[1], wrist[2] - shoulder[2]];
    const dl = Math.hypot(...dir) || 1;
    const bandA = [wrist[0] - dir[0] / dl * 0.055, wrist[1] - dir[1] / dl * 0.055, wrist[2] - dir[2] / dl * 0.055];
    fpStrut(g, bandA, wrist, 0.064, mCream, true);
    // 손목 커프(장갑) — 짧게
    fpStrut(g, wrist, [hand[0] - side * 0.006, hand[1] - 0.02, hand[2] + 0.055], 0.052, mGlove, true);
    // 손 (살짝 납작한 오리발 느낌)
    const handMesh = fpAdd(g, new THREE.SphereGeometry(0.078, 14, 12), mSkin, hand[0], hand[1], hand[2]);
    handMesh.scale.set(1.08, 0.74, 1.16);
    // 손등 장갑 패치 (작고 둥글게)
    const patch = fpAdd(g, new THREE.SphereGeometry(0.05, 10, 8), mGlove, hand[0], hand[1] + 0.04, hand[2] + 0.012, 0.1, 0, 0);
    patch.scale.set(1.05, 0.36, 1.15);
    // 손가락 4개 (앞-아래로)
    for (let i = 0; i < 4; i++) {
      const fx = (i - 1.5) * 0.034;
      fpAdd(g, new THREE.CapsuleGeometry(0.018, 0.05, 4, 8), mSkin, hand[0] + fx, hand[1] - 0.012, hand[2] - 0.084, 0.72, 0, 0);
    }
    // 엄지
    fpAdd(g, new THREE.CapsuleGeometry(0.02, 0.046, 4, 8), mSkin, hand[0] - side * 0.07, hand[1] - 0.008, hand[2] - 0.03, 0.3, side * 0.7, 0);
    return g;
  }
  function rigGroup(id, sc = 1) { const g = new THREE.Group(); if (sc !== 1) g.scale.setScalar(sc); g.visible = false; group.add(g); rigs[id] = g; return g; }

  // 1) 맨손: 두 손이 잔디를 긁어 벗김
  {
    const g = rigGroup('bare');
    arm(g, [-0.22, -0.24, -0.66], -1);
    arm(g, [0.22, -0.24, -0.66], 1);
  }
  // 2) 스크래퍼: 오른손에 긴 날, 왼손으로 잔디 누름
  {
    const g = rigGroup('scraper');
    arm(g, [-0.25, -0.42, -0.66], -1);
    arm(g, [0.3, -0.32, -0.6], 1);
    const t = new THREE.Group(); t.position.set(0.3, -0.33, -0.68); g.add(t);
    fpAdd(t, new THREE.CylinderGeometry(0.03, 0.035, 0.32, 12).rotateX(Math.PI / 2), mWood, 0, 0, 0.05);
    fpAdd(t, new THREE.BoxGeometry(0.42, 0.03, 0.36), mMetal, 0, -0.03, -0.26, 0.28, 0, 0);
    fpAdd(t, new THREE.BoxGeometry(0.44, 0.045, 0.06), mDark, 0, 0.02, -0.08, 0.28, 0, 0);
    spin.scraper = t;
  }
  // 3) 접착테이프 롤러: 양손으로 프레임 잡고 앞 드럼이 돌며 잔디를 감음
  {
    const g = rigGroup('tape');
    arm(g, [-0.32, -0.28, -0.55], -1);
    arm(g, [0.32, -0.28, -0.55], 1);
    fpStrut(g, [-0.32, -0.28, -0.55], [-0.14, -0.4, -0.95], 0.045, mTeal(), false);
    fpStrut(g, [0.32, -0.28, -0.55], [0.14, -0.4, -0.95], 0.045, mTeal(), false);
    const drum = new THREE.Group(); drum.position.set(0, -0.42, -1.0); g.add(drum);
    fpAdd(drum, new THREE.CylinderGeometry(0.18, 0.18, 0.62, 24).rotateZ(Math.PI / 2), mDrumSafe, 0, 0, 0);
    fpAdd(drum, new THREE.CylinderGeometry(0.05, 0.05, 0.7, 12).rotateZ(Math.PI / 2), mCream, 0, 0, 0);
    for (const sx of [-1, 1]) fpAdd(drum, new THREE.CylinderGeometry(0.2, 0.2, 0.04, 24).rotateZ(Math.PI / 2), mYellow, sx * 0.31, 0, 0);
    spin.tapeDrum = drum;
    fpAdd(g, new THREE.BoxGeometry(0.78, 0.05, 0.06), mYellow, 0, -0.26, -0.6);
  }
  function mTeal() { return fpMat(trimHex, { rough: 0.55 }); }
  // 4) 회오리 청소기: 흡입 콘 + 회오리 링, 왼쪽 아래 탱크
  {
    const g = rigGroup('vacuum');
    arm(g, [0.34, -0.3, -0.56], 1);
    fpAdd(g, new THREE.CapsuleGeometry(0.22, 0.3, 8, 16), fpMat(0x7f9fb8, { rough: 0.36, metal: 0.35 }), -0.52, -0.62, -0.5).rotation.x = -0.3;
    fpAdd(g, new THREE.CylinderGeometry(0.12, 0.14, 0.1, 16), mCream, -0.5, -0.42, -0.68);
    // 손잡이 파이프 → 콘
    const pipe = fpStrut(g, [0.34, -0.3, -0.56], [0.06, -0.4, -0.95], 0.04, mDark, true);
    void pipe;
    const cone = fpAdd(g, new THREE.ConeGeometry(0.2, 0.42, 22, 1, true), fpMat(0x55606a, { rough: 0.4, metal: 0.4, extra: { side: THREE.DoubleSide } }), 0.02, -0.46, -1.12, -Math.PI / 2 - 0.2, 0, 0);
    void cone;
    const swirl = new THREE.Group(); swirl.position.set(0.02, -0.5, -1.38); g.add(swirl);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xbfe4ff, transparent: true, opacity: 0.6, depthWrite: false });
    for (let i = 0; i < 4; i++) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.14 + i * 0.055, 0.012, 6, 24, Math.PI * 1.35), ringMat.clone()); r.rotation.z = i * 1.7; swirl.add(r); }
    swirl.rotation.x = 0.25; spin.vacuumSwirl = swirl;
  }
  // 5) 등에 멘 송풍기: 오른손 긴 노즐 + 왼쪽 아래 엔진/탱크
  {
    const g = rigGroup('blower');
    arm(g, [0.3, -0.3, -0.55], 1);
    arm(g, [-0.3, -0.42, -0.6], -1);
    fpAdd(g, new THREE.BoxGeometry(0.5, 0.34, 0.3), mOrange, -0.5, -0.74, -0.52, 0.1, 0.4, 0);
    fpAdd(g, new THREE.PlaneGeometry(0.42, 0.28), new THREE.MeshStandardMaterial({ map: ventTexture(), roughness: 0.55 }), -0.5, -0.74, -0.68, 0.1, 0.4 + Math.PI, 0);
    fpAdd(g, new THREE.CylinderGeometry(0.13, 0.13, 0.4, 18).rotateZ(Math.PI / 2), mCream, -0.56, -0.5, -0.44);
    // 노즐: 오른손에서 앞쪽으로 길게
    const noz = new THREE.Group(); noz.position.set(0.2, -0.34, -0.72); g.add(noz);
    fpAdd(noz, new THREE.CylinderGeometry(0.045, 0.05, 0.9, 14).rotateX(Math.PI / 2), mYellow, 0, 0, -0.32);
    fpAdd(noz, new THREE.CylinderGeometry(0.07, 0.05, 0.2, 14).rotateX(Math.PI / 2), mDark, 0, 0, -0.82);
    fpAdd(noz, new THREE.TorusGeometry(0.065, 0.016, 8, 16), mMetal, 0, 0, -0.93);
    fpAdd(noz, new THREE.CylinderGeometry(0.055, 0.055, 0.14, 12).rotateX(Math.PI / 2), mDark, 0, 0, 0.1);
    spin.blowerNoz = noz;
    // 바람 줄기 (반투명 콘)
    const wind = fpAdd(g, new THREE.ConeGeometry(0.34, 1.1, 14, 1, true), new THREE.MeshBasicMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide }), 0.2, -0.34, -1.65, -Math.PI / 2, 0, 0);
    spin.blowerWind = wind;
  }
  // 6) 대형 잔디 벗기기 기계: 핸들바 + 앞쪽 엔진 덮개와 회전 드럼
  {
    const g = rigGroup('mower', 0.86);
    arm(g, [-0.34, -0.2, -0.52], -1);
    arm(g, [0.34, -0.2, -0.52], 1);
    // 핸들 U바
    fpStrut(g, [-0.36, -0.2, -0.5], [-0.3, -0.36, -0.78], 0.04, mDark, true);
    fpStrut(g, [0.36, -0.2, -0.5], [0.3, -0.36, -0.78], 0.04, mDark, true);
    fpStrut(g, [-0.32, -0.34, -0.8], [0.32, -0.34, -0.8], 0.045, mDark, true);
    // 엔진 덮개 (노란-초록)
    const bodyG = new THREE.Group(); bodyG.position.set(0, -0.72, -1.05); g.add(bodyG);
    fpAdd(bodyG, new THREE.BoxGeometry(0.86, 0.32, 0.72), mYellowGreen, 0, 0, 0);
    fpAdd(bodyG, new THREE.BoxGeometry(0.88, 0.1, 0.74), hatMat(hatHex), 0, 0.1, 0);
    fpAdd(bodyG, new THREE.BoxGeometry(0.9, 0.05, 0.76), mYellow, 0, 0.17, 0);
    fpAdd(bodyG, new THREE.SphereGeometry(0.2, 16, 10), hatMat(hatHex), 0, 0.2, -0.1).scale.set(1.4, 0.55, 1.2);
    fpAdd(bodyG, new THREE.CylinderGeometry(0.04, 0.045, 0.16, 10), mDark, 0.3, 0.3, -0.15);
    fpAdd(bodyG, new THREE.SphereGeometry(0.055, 10, 8), mAmber, -0.28, 0.3, -0.12);
    // 앞 회전 드럼
    const drum = fpAdd(bodyG, new THREE.CylinderGeometry(0.24, 0.24, 0.98, 24).rotateZ(Math.PI / 2), mTurfRoll, 0, -0.22, -0.42);
    spin.mowerDrum = drum;
    fpAdd(drum, new THREE.CylinderGeometry(0.1, 0.1, 1.02, 14).rotateZ(Math.PI / 2), hatMat(hatHex), 0, 0, 0);
    // 앞바퀴 두 개 (화면 아래 양쪽 모서리)
    for (const sx of [-1, 1]) {
      const wg = new THREE.CylinderGeometry(0.2, 0.2, 0.12, 20).rotateZ(Math.PI / 2);
      fpAdd(g, wg, mYellow, sx * 0.56, -0.56, -1.18);
      fpAdd(g, new THREE.CylinderGeometry(0.09, 0.09, 0.14, 12).rotateZ(Math.PI / 2), mMetal, sx * 0.56, -0.56, -1.18);
      spin['mowerWheel' + (sx < 0 ? 'L' : 'R')] = fpAdd(g, new THREE.BoxGeometry(0.13, 0.06, 0.3), mDark, sx * 0.56, -0.56, -1.18);
    }
  }
  function hatMat(hex) { return fpMat(hex, { rough: 0.45 }); }
  // 7) 트랙터: 운전대 + 계기판 + 앞 긴 보닛
  {
    const g = rigGroup('tractor', 0.8);
    // 운전대
    const wheelG = new THREE.Group(); wheelG.position.set(0, -0.26, -0.58); wheelG.rotation.x = -0.9; g.add(wheelG);
    fpAdd(wheelG, new THREE.TorusGeometry(0.19, 0.026, 10, 28), mCharcoal, 0, 0, 0);
    fpAdd(wheelG, new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8).rotateZ(Math.PI / 2), mCharcoal, -0.09, 0, 0);
    fpAdd(wheelG, new THREE.CylinderGeometry(0.03, 0.03, 0.3, 8).rotateZ(Math.PI / 2), mCharcoal, 0.09, 0, 0);
    fpAdd(wheelG, new THREE.CylinderGeometry(0.045, 0.045, 0.06, 12).rotateX(Math.PI / 2), mYellow, 0, 0, 0.02);
    spin.tractorWheel = wheelG;
    arm(g, [-0.17, -0.27, -0.55], -1);
    arm(g, [0.17, -0.27, -0.55], 1);
    // 계기판
    fpAdd(g, new THREE.BoxGeometry(0.7, 0.24, 0.1), mCharcoal, 0, -0.42, -0.72, -0.25, 0, 0);
    for (const sx of [-0.18, 0.18]) {
      fpAdd(g, new THREE.CylinderGeometry(0.07, 0.07, 0.03, 18).rotateX(Math.PI / 2 - 0.25), mCream, sx, -0.42, -0.76);
      fpAdd(g, new THREE.CylinderGeometry(0.05, 0.05, 0.035, 18).rotateX(Math.PI / 2 - 0.25), mDark, sx, -0.42, -0.765);
    }
    fpAdd(g, new THREE.BoxGeometry(0.16, 0.07, 0.03), mAmber, 0, -0.38, -0.76);
    // 보닛
    const hood = new THREE.Group(); hood.position.set(0, -0.62, -1.25); g.add(hood);
    fpAdd(hood, new THREE.BoxGeometry(0.8, 0.4, 1.15), mGreen, 0, 0, 0);
    fpAdd(hood, new THREE.BoxGeometry(0.82, 0.1, 1.17), mYellow, 0, 0.08, 0);
    fpAdd(hood, new THREE.BoxGeometry(0.62, 0.26, 0.06), mCharcoal, 0, -0.02, -0.6);
    for (let i = 0; i < 4; i++) fpAdd(hood, new THREE.BoxGeometry(0.05, 0.2, 0.02), mMetal, -0.2 + i * 0.13, -0.02, -0.635);
    for (const sx of [-0.31, 0.31]) fpAdd(hood, new THREE.SphereGeometry(0.07, 12, 10), mAmber, sx, 0.12, -0.55);
    fpAdd(g, new THREE.CylinderGeometry(0.035, 0.045, 1.15, 12), mCharcoal, 0.42, -0.3, -1.05);
    fpAdd(g, new THREE.CylinderGeometry(0.055, 0.045, 0.12, 12), mMetal, 0.42, 0.3, -1.05);
    // 흙받이 상단 (좌우 모서리)
    for (const sx of [-1, 1]) fpAdd(g, new THREE.BoxGeometry(0.16, 0.1, 0.9), mGreen, sx * 0.62, -0.52, -0.82);
  }
  // 8) 산림 벌목·지표 박피기: 캡 프레임 + 거대 회전 톱 + 집게 발톱
  {
    const g = rigGroup('forest', 0.7);
    // 캡 기둥
    for (const sx of [-1, 1]) fpStrut(g, [sx * 0.62, -0.25, -0.5], [sx * 0.66, -0.95, -0.62], 0.08, mCharcoal);
    fpStrut(g, [-0.66, -0.22, -0.9], [0.66, -0.22, -0.9], 0.1, mGreenDark);
    // 조작 레버 잡은 두 손
    arm(g, [-0.28, -0.3, -0.55], -1);
    arm(g, [0.28, -0.3, -0.55], 1);
    for (const sx of [-1, 1]) {
      fpAdd(g, new THREE.CylinderGeometry(0.03, 0.035, 0.4, 10), mDark, sx * 0.28, -0.42, -0.68, 0.35, 0, 0);
      fpAdd(g, new THREE.SphereGeometry(0.055, 12, 10), mYellow, sx * 0.28, -0.24, -0.74);
    }
    // 계기 패널
    fpAdd(g, new THREE.BoxGeometry(0.6, 0.2, 0.08), mCharcoal, 0, -0.46, -0.78, -0.3, 0, 0);
    fpAdd(g, new THREE.BoxGeometry(0.4, 0.08, 0.02), mAmber, 0, -0.44, -0.83, -0.3, 0, 0);
    // 앞쪽 거대 회전 톱
    const saw = sawDisc(0.56, 0.07, mMetal, mCharcoal, 16);
    saw.position.set(0.22, -0.52, -1.55); g.add(saw); spin.forestSaw = saw;
    fpAdd(g, new THREE.BoxGeometry(0.6, 0.5, 0.36), mYellowGreen, -0.22, -0.72, -1.28);
    fpAdd(g, new THREE.BoxGeometry(0.64, 0.1, 0.4), mHazard, -0.22, -0.52, -1.28);
    // 집게 발톱 (왼쪽 앞)
    fpStrut(g, [-0.5, -0.7, -1.1], [-0.5, -0.55, -1.65], 0.1, mOrange);
    for (const sx of [-1, 1]) fpStrut(g, [-0.5 + sx * 0.16, -0.55, -1.65], [-0.5 + sx * 0.24, -0.42, -2.0], 0.07, mDarkSteel);
    // 경고등
    fpAdd(g, new THREE.SphereGeometry(0.05, 10, 8), mAmber, 0, -0.18, -0.86);
  }
  // 9) 해수 펌프 트럭: 대시보드 + 운전대 + 물대포와 물줄기
  {
    const g = rigGroup('pump', 0.68);
    // 실내 프레임
    for (const sx of [-1, 1]) fpStrut(g, [sx * 0.72, -0.2, -0.5], [sx * 0.7, -1.0, -0.85], 0.09, mBlueGrey);
    fpStrut(g, [-0.74, -0.2, -0.86], [0.74, -0.2, -0.86], 0.1, mBlueGrey);
    fpAdd(g, new THREE.BoxGeometry(1.4, 0.9, 0.04), mGlass, 0, -0.62, -0.88);
    // 대시보드
    fpAdd(g, new THREE.BoxGeometry(1.3, 0.24, 0.24), mCharcoal, 0, -0.48, -0.72, -0.25, 0, 0);
    for (const sx of [-0.34, -0.14, 0.3]) {
      fpAdd(g, new THREE.CylinderGeometry(0.06, 0.06, 0.03, 16).rotateX(Math.PI / 2 - 0.25), mCream, sx, -0.47, -0.77);
      fpAdd(g, new THREE.CylinderGeometry(0.042, 0.042, 0.035, 16).rotateX(Math.PI / 2 - 0.25), sx === 0.3 ? mAmber : mDark, sx, -0.47, -0.765);
    }
    // 운전대
    const wg = new THREE.Group(); wg.position.set(0.05, -0.3, -0.6); wg.rotation.x = -0.8; g.add(wg);
    fpAdd(wg, new THREE.TorusGeometry(0.17, 0.024, 10, 26), mCharcoal, 0, 0, 0);
    fpAdd(wg, new THREE.CylinderGeometry(0.025, 0.025, 0.28, 8).rotateZ(Math.PI / 2), mCharcoal, 0, 0, 0);
    arm(g, [-0.12, -0.3, -0.57], -1);
    arm(g, [0.22, -0.3, -0.57], 1);
    // 앞 물대포 (캡 위 노즐)
    const cannon = new THREE.Group(); cannon.position.set(0.34, -0.32, -1.05); g.add(cannon);
    fpAdd(cannon, new THREE.CylinderGeometry(0.1, 0.13, 0.5, 18).rotateX(Math.PI / 2), mMetal, 0, 0, -0.2);
    fpAdd(cannon, new THREE.CylinderGeometry(0.2, 0.11, 0.24, 18).rotateX(Math.PI / 2), mBlueGrey, 0, 0, -0.55);
    fpAdd(cannon, new THREE.TorusGeometry(0.205, 0.03, 8, 22), mYellow, 0, 0, -0.65);
    // 물줄기 (반투명 확산 콘)
    const jet = fpAdd(cannon, new THREE.ConeGeometry(0.5, 2.2, 16, 1, true), mWaterJet, 0, 0, -1.85, -Math.PI / 2, 0, 0);
    spin.pumpJet = jet;
    // 호스
    fpStrut(g, [-0.5, -0.9, -0.7], [0.3, -0.55, -1.1], 0.06, mDarkSteel, true);
  }
  // 10) 대륙 커터: 메가 콕핏 + 유압 암 + 거대 회전 커터
  {
    const g = rigGroup('continent', 0.62);
    // 콕핏 프레임 빔 (위쪽 좌우)
    fpStrut(g, [-0.8, 0.34, -0.4], [-0.55, 0.18, -1.1], 0.1, mCharcoal);
    fpStrut(g, [0.8, 0.34, -0.4], [0.55, 0.18, -1.1], 0.1, mCharcoal);
    fpStrut(g, [-0.72, 0.36, -0.4], [0.72, 0.36, -0.4], 0.12, mBlueGrey);
    fpStrut(g, [-0.55, 0.18, -1.1], [0.55, 0.18, -1.1], 0.1, mCharcoal);
    // 경고등
    for (const sx of [-1, 1]) fpAdd(g, new THREE.SphereGeometry(0.055, 12, 10), mAmber, sx * 0.62, 0.24, -0.72);
    // 조종 콘솔 + 두 손
    fpAdd(g, new THREE.BoxGeometry(1.0, 0.22, 0.34), mCharcoal, 0, -0.46, -0.62, -0.2, 0, 0);
    fpAdd(g, new THREE.BoxGeometry(0.66, 0.1, 0.04), mAmber, 0, -0.44, -0.7, -0.2, 0, 0);
    arm(g, [-0.3, -0.28, -0.52], -1);
    arm(g, [0.3, -0.28, -0.52], 1);
    for (const sx of [-1, 1]) { fpAdd(g, new THREE.CylinderGeometry(0.032, 0.04, 0.32, 10), mDark, sx * 0.3, -0.32, -0.66, 0.3, 0, 0); fpAdd(g, new THREE.SphereGeometry(0.06, 12, 10), mYellow, sx * 0.3, -0.16, -0.72); }
    // 좌우 유압 암 → 중앙 거대 커터
    for (const sx of [-1, 1]) {
      fpStrut(g, [sx * 0.62, -0.3, -0.95], [sx * 0.5, -0.46, -1.6], 0.14, mCharcoal);
      fpStrut(g, [sx * 0.5, -0.46, -1.6], [sx * 0.16, -0.54, -1.98], 0.11, mDarkSteel);
      fpStrut(g, [sx * 0.66, -0.16, -0.98], [sx * 0.52, -0.34, -1.55], 0.06, mMetal, true);
    }
    const saw = sawDisc(0.78, 0.1, mMetal, mCharcoal, 22);
    saw.position.set(0, -0.58, -2.08); g.add(saw); spin.continentSaw = saw;
    fpAdd(g, new THREE.TorusGeometry(0.86, 0.07, 8, 30), mHazard, 0, -0.58, -2.1);
    // 좌우 곁 커터
    for (const sx of [-1, 1]) {
      const s2 = sawDisc(0.42, 0.08, mMetal, mCharcoal, 14);
      s2.position.set(sx * 0.95, -0.62, -1.78); g.add(s2); spin['continentSaw' + (sx < 0 ? 'L' : 'R')] = s2;
    }
    // 하단 앞 범퍼
    fpAdd(g, new THREE.BoxGeometry(1.5, 0.16, 0.3), mBlueGrey, 0, -0.86, -1.25);
    fpAdd(g, new THREE.BoxGeometry(1.52, 0.08, 0.32), mHazard, 0, -0.82, -1.25);
  }
  // 11) 행성 박피기: 궤도 돔 콕핏 + 거대한 양팔 블레이드 + 앞 롤러
  {
    const g = rigGroup('planet', 0.56);
    // 돔 리브 아치
    for (const sx of [-1, 1]) {
      fpStrut(g, [sx * 0.85, -0.75, -0.5], [sx * 0.62, 0.34, -0.62], 0.09, mBlueGrey);
      fpStrut(g, [sx * 0.62, 0.34, -0.62], [sx * 0.2, 0.44, -1.5], 0.08, mBlueGrey);
    }
    fpAdd(g, new THREE.TorusGeometry(1.0, 0.06, 8, 30, Math.PI), mDarkSteel, 0, -0.05, -0.75, 0, 0, 0);
    for (const sx of [-1, 1]) fpAdd(g, new THREE.SphereGeometry(0.06, 12, 10), mAmber, sx * 0.5, 0.3, -1.05);
    // 조종 콘솔 + 손
    fpAdd(g, new THREE.BoxGeometry(1.1, 0.22, 0.36), mCharcoal, 0, -0.48, -0.64, -0.2, 0, 0);
    fpAdd(g, new THREE.BoxGeometry(0.72, 0.1, 0.04), mAmber, 0, -0.46, -0.72, -0.2, 0, 0);
    arm(g, [-0.32, -0.3, -0.54], -1);
    arm(g, [0.32, -0.3, -0.54], 1);
    for (const sx of [-1, 1]) { fpAdd(g, new THREE.SphereGeometry(0.065, 12, 10), mYellow, sx * 0.32, -0.18, -0.7); fpAdd(g, new THREE.CylinderGeometry(0.03, 0.035, 0.26, 8), mDark, sx * 0.32, -0.34, -0.68, 0.3, 0, 0); }
    // 양팔 거대 블레이드 (좌우에서 앞으로 휘어짐)
    for (const sx of [-1, 1]) {
      const blade = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.14, 8, 20, Math.PI * 0.55), sx < 0 ? mDarkSteel : mBlueGrey);
      blade.position.set(sx * 1.15, -0.42, -1.35); blade.rotation.set(0.25, sx * 0.9, sx < 0 ? 1.9 : -0.5); g.add(blade);
      const edge = new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.05, 6, 20, Math.PI * 0.55), mHazard);
      edge.position.copy(blade.position); edge.rotation.copy(blade.rotation); g.add(edge);
      fpStrut(g, [sx * 0.9, -0.5, -0.9], [sx * 1.25, -0.45, -1.5], 0.16, mCharcoal);
    }
    // 앞 거대 롤러 (회전)
    const roll = fpAdd(g, new THREE.CylinderGeometry(0.34, 0.34, 2.7, 26).rotateZ(Math.PI / 2), mTurfRoll, 0, -0.72, -1.72);
    spin.planetRoller = roll;
    fpAdd(g, new THREE.CylinderGeometry(0.12, 0.12, 2.85, 14).rotateZ(Math.PI / 2), mMetal, 0, -0.72, -1.72);
    for (const sx of [-1, 1]) fpAdd(g, new THREE.TorusGeometry(0.36, 0.05, 8, 26), mYellow, sx * 1.32, -0.72, -1.72, 0, Math.PI / 2, 0);
    // 부유 회전 링 (시야 양 끝)
    const r1 = fpAdd(g, new THREE.TorusGeometry(0.5, 0.03, 6, 30), mYellow, 0, 0, -0.9);
    const r2 = fpAdd(g, new THREE.TorusGeometry(0.72, 0.025, 6, 34), mBlueGrey, 0, 0, -0.95);
    spin.planetRingA = r1; spin.planetRingB = r2;
    void r1; void r2;
    // 하단 범퍼
    fpAdd(g, new THREE.BoxGeometry(1.9, 0.14, 0.34), mBlueGrey, 0, -0.9, -1.15);
    fpAdd(g, new THREE.BoxGeometry(1.94, 0.07, 0.36), mHazard, 0, -0.86, -1.15);
  }

  let current = 'bare';
  function setTool(id) {
    current = rigs[id] ? id : 'bare';
    for (const k of Object.keys(rigs)) rigs[k].visible = (k === current);
  }
  let t = 0;
  const basePos = new THREE.Vector3();
  function update(dt, s) {
    t += dt;
    const g = rigs[current]; if (!g) return;
    const rr = rigs[current];
    rr.visible = true;
    const mv = s.moving ? 1 : 0;
    const bob = Math.sin(t * 10) * 0.012 * mv + Math.sin(t * 20) * 0.004 * (s.acting ? 1 : 0);
    const sway = Math.sin(t * 5) * 0.012 * mv;
    g.position.set(sway, bob + (s.fpPitch || 0) * 0.04, 0);
    const act = s.acting && s.mode === 'peel';
    if (current === 'bare') {
      const sw = Math.sin(t * 14);
      g.position.z += act ? -0.06 + Math.sin(t * 12) * 0.07 : 0;
      g.position.y += act ? -0.05 + Math.abs(sw) * 0.05 : 0;
      g.rotation.x = act ? 0.12 + Math.sin(t * 12) * 0.08 : 0.04;
    } else if (current === 'scraper') {
      g.position.z += act ? Math.sin(t * 10) * 0.12 - 0.04 : 0;
      g.rotation.x = act ? 0.08 + Math.sin(t * 10) * 0.06 : 0;
    } else if (current === 'tape') {
      if (spin.tapeDrum) spin.tapeDrum.rotation.x -= dt * (act ? 10 : 1.5);
      g.rotation.x = act ? 0.05 : 0;
    } else if (current === 'vacuum') {
      if (spin.vacuumSwirl) { spin.vacuumSwirl.rotation.z += dt * (act ? 14 : 3); spin.vacuumSwirl.scale.setScalar(act ? 1 + Math.sin(t * 12) * 0.08 : 0.7); }
      g.rotation.x = act ? 0.04 + Math.sin(t * 7) * 0.03 : 0;
    } else if (current === 'blower') {
      if (spin.blowerWind) { spin.blowerWind.visible = act; spin.blowerWind.scale.set(1 + Math.sin(t * 24) * 0.1, 1 + Math.sin(t * 18) * 0.14, 1); }
      g.rotation.x = act ? 0.05 + Math.sin(t * 24) * 0.012 : 0;
    } else if (current === 'mower') {
      if (spin.mowerDrum) spin.mowerDrum.rotation.x += dt * (act ? 16 : 3);
      g.rotation.x = act ? 0.05 : 0;
      g.position.y += act ? Math.sin(t * 22) * 0.012 : 0;
    } else if (current === 'tractor') {
      if (spin.tractorWheel) spin.tractorWheel.rotation.z = Math.sin(t * 8) * (act ? 0.25 : 0.08);
      g.position.y += Math.sin(t * 12) * 0.012 * (mv || (act ? 1 : 0));
      g.rotation.x = act ? 0.03 : 0;
    } else if (current === 'forest') {
      if (spin.forestSaw) spin.forestSaw.rotation.z -= dt * (act ? 26 : 4);
      g.position.x += act ? Math.sin(t * 26) * 0.008 : 0;
      g.position.y += act ? Math.sin(t * 19) * 0.014 : 0;
    } else if (current === 'pump') {
      if (spin.pumpJet) { spin.pumpJet.visible = act; spin.pumpJet.scale.set(1 + Math.sin(t * 20) * 0.12, 1 + Math.sin(t * 15) * 0.12, 1); }
      g.position.y += act ? Math.sin(t * 15) * 0.014 : 0;
      g.rotation.x = act ? 0.04 : 0;
    } else if (current === 'continent') {
      const sp = act ? 9 : 1.6;
      if (spin.continentSaw) spin.continentSaw.rotation.z += dt * sp;
      if (spin.continentSawL) spin.continentSawL.rotation.z -= dt * sp * 1.3;
      if (spin.continentSawR) spin.continentSawR.rotation.z -= dt * sp * 1.3;
      g.position.x += act ? Math.sin(t * 21) * 0.01 : 0;
      g.position.y += act ? Math.sin(t * 13) * 0.016 : 0;
      g.rotation.x = act ? 0.03 : 0;
    } else if (current === 'planet') {
      if (spin.planetRoller) spin.planetRoller.rotation.x += dt * (act ? 6 : 1);
      if (spin.planetRingA) spin.planetRingA.rotation.z += dt * (act ? 1.6 : 0.4);
      if (spin.planetRingB) spin.planetRingB.rotation.z -= dt * (act ? 1.2 : 0.3);
      g.position.x += act ? Math.sin(t * 18) * 0.01 : 0;
      g.position.y += act ? Math.sin(t * 11) * 0.018 : 0;
      g.rotation.x = act ? 0.03 : 0;
    }
  }
  setTool('bare');
  return { group, rigs, setTool, update, get current() { return current; } };
}

export function refreshCharacterTextures() {
  for (const t of [shirtTexCache, ventTexCache, drumTexCache, turfRollTexCache, hazardTexCache]) if (t) { if (t.userData && t.userData.redraw) t.userData.redraw(); else t.needsUpdate = true; }
}
