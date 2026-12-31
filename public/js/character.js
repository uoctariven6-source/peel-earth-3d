// character.js — 빈티지 비닐 토이 스타일 캐릭터 + 6종 도구 3D 모델 + 절차적 애니메이션
import * as THREE from '../vendor/three.module.min.js';

const SKIN = 0xf3d2ae;
const SKIN_DARK = 0xe0b98f;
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
    const x0 = 16, y0 = 16, cx = 12, cy = 12, gap = 6;
    for (let j = 0; j < 4; j++) for (let i = 0; i < 8; i++) g.fillRect(x0 + i * (cx + gap), y0 + j * (cy + gap), cx, cy);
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

export function createCharacter(colorSet) {
  const hatHex = new THREE.Color(colorSet.hat).getHex();
  const trimHex = new THREE.Color(colorSet.trim).getHex();
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);

  const mShirt = new THREE.MeshStandardMaterial({ map: shirtTexture(), roughness: 0.62, metalness: 0.02 });
  const mTeal = mat(trimHex, { rough: 0.55 });
  const mCream = mat(0xf1e3bd, { rough: 0.6 });
  const mSkin = mat(SKIN, { rough: 0.58 });
  const mBoot = mat(BOOT, { rough: 0.7 });
  const mBlack = mat(0x1d1a18, { rough: 0.3 });
  const mWhite = mat(0xffffff, { rough: 0.3, extra: { emissive: 0x555555 } });
  const mBrass = mat(0xd7a94a, { rough: 0.35, metal: 0.65 });
  const mOrange = mat(0xd97a35, { rough: 0.5 });
  const mCreamTank = mat(0xf3ead2, { rough: 0.45 });
  const mYellow = mat(0xe8c95a, { rough: 0.5 });
  const mMetal = mat(0xbfc6cc, { rough: 0.32, metal: 0.7 });
  const mDark = mat(0x3c3a38, { rough: 0.7 });
  const mGreen = mat(0x5da046, { rough: 0.7 });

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
  // 멜빵 옷 (앞쪽)
  const bib = add(torso, new THREE.BoxGeometry(0.27, 0.24, 0.05), mTeal, 0, 0.68, 0.195);
  add(torso, new THREE.BoxGeometry(0.05, 0.26, 0.04), mTeal, -0.1, 0.9, 0.17, -0.16, 0, 0);
  add(torso, new THREE.BoxGeometry(0.05, 0.26, 0.04), mTeal, 0.1, 0.9, 0.17, -0.16, 0, 0);
  add(torso, new THREE.SphereGeometry(0.026, 10, 8), mBrass, -0.09, 0.79, 0.225);
  add(torso, new THREE.SphereGeometry(0.026, 10, 8), mBrass, 0.09, 0.79, 0.225);
  // 뒷면 멜빵
  add(torso, new THREE.BoxGeometry(0.24, 0.2, 0.05), mTeal, 0, 0.72, -0.19);
  void bib;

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
  // 귀
  add(head, new THREE.SphereGeometry(0.055, 12, 10), mSkin, -0.265, -0.02, 0).scale.set(0.55, 1, 0.8);
  add(head, new THREE.SphereGeometry(0.055, 12, 10), mSkin, 0.265, -0.02, 0).scale.set(0.55, 1, 0.8);
  // 눈
  for (const sx of [-1, 1]) {
    const eye = add(head, new THREE.SphereGeometry(0.052, 18, 14), mBlack, 0.095 * sx, 0.025, 0.228, 0, 0, 0);
    eye.scale.set(0.95, 1.12, 0.55);
    add(head, new THREE.SphereGeometry(0.017, 10, 8), mWhite, 0.095 * sx + 0.016, 0.048, 0.262);
    // 볼
    const cheek = add(head, new THREE.SphereGeometry(0.05, 12, 10), mat(0xf0a48c, { rough: 0.8, extra: { transparent: true, opacity: 0.55 } }), 0.17 * sx, -0.065, 0.198);
    cheek.scale.set(1, 0.72, 0.28); cheek.castShadow = false;
  }
  // 입 (작게 웃는 곡선)
  const mouth = add(head, new THREE.TorusGeometry(0.036, 0.0085, 6, 14, Math.PI), mat(0x7a3f36, { rough: 0.6 }), 0, -0.082, 0.25, -0.18, 0, Math.PI);
  mouth.castShadow = false;

  // 모자 (돔 + 챙)
  const hat = new THREE.Group(); hat.position.set(0, 0.1, 0); head.add(hat);
  const dome = add(hat, new THREE.SphereGeometry(0.322, 30, 16, 0, Math.PI * 2, 0, Math.PI * 0.4), mat(hatHex, { rough: 0.42 }), 0, 0, 0);
  dome.scale.set(1, 0.92, 1);
  const brim = add(hat, new THREE.TorusGeometry(0.3, 0.048, 10, 32), mat(trimHex, { rough: 0.45 }), 0, 0.005, 0, Math.PI / 2, 0, 0);
  brim.castShadow = true;
  add(hat, new THREE.TorusGeometry(0.319, 0.016, 8, 32), mat(0xf6eed9, { rough: 0.6 }), 0, 0.045, 0, Math.PI / 2, 0, 0).castShadow = false;
  add(hat, new THREE.SphereGeometry(0.04, 12, 10), mat(trimHex, { rough: 0.45 }), 0, 0.295, 0);

  // ---------- 등에 멘 가방(기본) ----------
  const bag = new THREE.Group(); bag.position.set(0, 0.78, -0.25); body.add(bag);
  const sackMat = mat(0xc3a874, { rough: 0.95 });
  const sack = add(bag, new THREE.SphereGeometry(0.18, 20, 16), sackMat, 0, 0, -0.02);
  sack.scale.set(0.82, 0.98, 0.55);
  add(bag, new THREE.CylinderGeometry(0.055, 0.07, 0.075, 12), mat(0xa58652, { rough: 0.8 }), 0, 0.195, -0.02);
  add(bag, new THREE.TorusGeometry(0.065, 0.015, 8, 18), mat(0x8a6a3c, { rough: 0.7 }), 0, 0.178, -0.02, Math.PI / 2, 0, 0);
  // 멜빵 끈
  add(bag, new THREE.BoxGeometry(0.055, 0.36, 0.035), mDark, -0.13, 0.06, 0.225, 0.35, 0, 0);
  add(bag, new THREE.BoxGeometry(0.055, 0.36, 0.035), mDark, 0.13, 0.06, 0.225, 0.35, 0, 0);
  // 가방에 실린 잔디 뭉치 (carried > 0 일 때)
  const bagTuft = new THREE.Group(); bagTuft.position.set(0, 0.22, -0.02); bag.add(bagTuft);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(bagTuft, new THREE.ConeGeometry(0.05, 0.22, 8), mGreen, Math.cos(a) * 0.05, 0.06, Math.sin(a) * 0.05, Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
  }

  // ---------- 도구 모델들 ----------
  const held = new THREE.Group(); held.position.set(0, -0.35, 0.03); armR.add(held);
  const tools = {};

  // 1) 스크래퍼
  {
    const g = new THREE.Group(); held.add(g); g.visible = false;
    add(g, new THREE.CylinderGeometry(0.028, 0.034, 0.26, 12), mat(0x9b6a3e, { rough: 0.7 }), 0, 0, 0.08, Math.PI / 2, 0, 0);
    add(g, new THREE.BoxGeometry(0.27, 0.022, 0.2), mMetal, 0, -0.025, 0.29, 0.42, 0, 0);
    add(g, new THREE.BoxGeometry(0.29, 0.03, 0.035), mDark, 0, 0.0, 0.19, 0.42, 0, 0);
    tools.scraper = g;
  }
  // 2) 접착테이프 롤러
  let tapeDrum = null;
  {
    const g = new THREE.Group(); held.add(g); g.visible = false;
    add(g, new THREE.CylinderGeometry(0.03, 0.034, 0.24, 12), mCream, 0, 0, 0.07, Math.PI / 2, 0, 0);
    add(g, new THREE.BoxGeometry(0.035, 0.03, 0.26), mTeal, -0.085, 0, 0.24);
    add(g, new THREE.BoxGeometry(0.035, 0.03, 0.26), mTeal, 0.085, 0, 0.24);
    const drumGeo = new THREE.CylinderGeometry(0.105, 0.105, 0.3, 22); drumGeo.rotateZ(Math.PI / 2);
    tapeDrum = add(g, drumGeo, new THREE.MeshStandardMaterial({ map: drumTexture(), roughness: 0.75 }), 0, 0, 0.34);
    add(g, new THREE.CylinderGeometry(0.03, 0.03, 0.34, 10).rotateZ(Math.PI / 2), mCream, 0, 0, 0.34);
    tools.tape = g;
  }
  // 3) 회오리 청소기 (등 뒷면 탱크 + 손 노즐 + 회오리 링)
  let swirl = null;
  {
    const g = new THREE.Group(); body.add(g); g.visible = false;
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
    swirl = new THREE.Group(); swirl.position.set(0, -0.02, 0.4); swirl.rotation.x = Math.PI / 2 + 0.25; ng.add(swirl);
    for (let i = 0; i < 3; i++) {
      const t = new THREE.Mesh(new THREE.TorusGeometry(0.2 + i * 0.07, 0.014, 6, 26, Math.PI * 1.3), ringMat.clone());
      t.rotation.z = i * 2.1; swirl.add(t);
    }
    tools.vacuumNozzle = ng;
  }
  // 4) 등에 멘 송풍기 (오렌지 엔진 + 크림 탱크 + 긴 노즐) — 릴스 레퍼런스
  {
    const g = new THREE.Group(); body.add(g); g.visible = false;
    const box = add(g, new THREE.BoxGeometry(0.37, 0.31, 0.21), mOrange, 0, 0.95, -0.35);
    box.geometry = box.geometry.clone();
    const ventMat = new THREE.MeshStandardMaterial({ map: ventTexture(), roughness: 0.55 });
    const vent = add(g, new THREE.PlaneGeometry(0.3, 0.24), ventMat, 0, 0.95, -0.458, 0, Math.PI, 0); vent.castShadow = false;
    add(g, new THREE.BoxGeometry(0.39, 0.04, 0.23), mat(0xb55a1d, { rough: 0.5 }), 0, 1.115, -0.35);
    add(g, new THREE.BoxGeometry(0.2, 0.045, 0.07), mDark, 0, 1.16, -0.35);
    // 크림색 연료 탱크
    add(g, new THREE.CylinderGeometry(0.1, 0.1, 0.28, 18).rotateZ(Math.PI / 2), mCreamTank, 0, 0.735, -0.36);
    add(g, new THREE.SphereGeometry(0.1, 16, 12), mCreamTank, -0.14, 0.735, -0.36);
    add(g, new THREE.SphereGeometry(0.1, 16, 12), mCreamTank, 0.14, 0.735, -0.36);
    add(g, new THREE.CylinderGeometry(0.03, 0.03, 0.05, 10), mBrass, 0.14, 0.81, -0.3, 0, 0, Math.PI / 2);
    // 멜빵 끈
    add(g, new THREE.BoxGeometry(0.06, 0.38, 0.035), mDark, -0.14, 0.92, 0.15, 0.32, 0, 0);
    add(g, new THREE.BoxGeometry(0.06, 0.38, 0.035), mDark, 0.14, 0.92, 0.15, 0.32, 0, 0);
    // 주름 호스 → 손으로
    tube(g, [[0.19, 0.84, -0.35], [0.42, 0.78, -0.2], [0.46, 0.6, 0.05], [0.34, 0.58, 0.14]], 0.042, mDark);
    tools.blower = g;
    const ng = new THREE.Group(); held.add(ng); ng.visible = false;
    add(ng, new THREE.CylinderGeometry(0.032, 0.04, 0.62, 14).rotateX(Math.PI / 2), mYellow, 0.02, 0, 0.36);
    add(ng, new THREE.CylinderGeometry(0.052, 0.036, 0.14, 14).rotateX(Math.PI / 2), mDark, 0.02, 0, 0.72);
    add(ng, new THREE.CylinderGeometry(0.045, 0.045, 0.1, 12).rotateX(Math.PI / 2), mDark, -0.02, 0, 0.08);
    add(ng, new THREE.TorusGeometry(0.05, 0.012, 6, 14), mBrass, -0.02, 0, 0.03, Math.PI / 2, 0, 0);
    tools.blowerNozzle = ng;
  }
  // 5) 대형 잔디 벗기기 기계 (앞에서 밀고 다니는 노란-초록 바퀴 기계)
  let peelerWheels = [];
  let peelerDrum = null;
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
    add(g, new THREE.SphereGeometry(0.05, 12, 10), mat(0xff6b4a, { rough: 0.4, extra: { emissive: 0x772211 } }), -0.38, 0.73, -0.2).castShadow = false;
    // 바퀴 4개
    const wheelGeo = new THREE.CylinderGeometry(0.19, 0.19, 0.1, 22); wheelGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.11, 14); hubGeo.rotateZ(Math.PI / 2);
    peelerWheels = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const w = add(g, wheelGeo, mat(0xe2c24e, { rough: 0.6 }), 0.58 * sx, 0.19, 0.23 * sz);
      add(w, hubGeo, mMetal, 0, 0, 0);
      peelerWheels.push(w);
    }
    // 앞쪽 회전 드럼 블레이드
    const drumGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.98, 26); drumGeo.rotateZ(Math.PI / 2);
    peelerDrum = add(g, drumGeo, mMetal, 0, 0.23, 0.41);
    add(peelerDrum, new THREE.CylinderGeometry(0.11, 0.11, 1.0, 16).rotateZ(Math.PI / 2), mBand);
    // 호스
    tube(g, [[-0.3, 0.62, -0.32], [-0.52, 0.5, -0.1], [-0.5, 0.27, 0.28], [-0.3, 0.25, 0.4]], 0.05, mDark);
    // 밀대 손잡이 (캐릭터 손 쪽으로)
    add(g, new THREE.CylinderGeometry(0.028, 0.028, 0.5, 10), mDark, -0.24, 0.76, -0.5, 1.0, 0, 0);
    add(g, new THREE.CylinderGeometry(0.028, 0.028, 0.5, 10), mDark, 0.24, 0.76, -0.5, 1.0, 0, 0);
    add(g, new THREE.CylinderGeometry(0.035, 0.035, 0.56, 10).rotateZ(Math.PI / 2), mDark, 0, 0.95, -0.71);
    tools.peeler = g;
  }

  function setTool(id) {
    for (const k of ['scraper', 'tape', 'vacuum', 'vacuumNozzle', 'blower', 'blowerNozzle', 'peeler']) {
      if (tools[k]) tools[k].visible = (k === id || k === id + 'Nozzle');
    }
    const heavyBack = id === 'blower' || id === 'vacuum';
    bag.visible = !heavyBack;
    if (swirl) swirl.visible = false;
  }

  let t = 0, phase = 0;
  function update(dt, s) {
    t += dt;
    const mv = s.moving ? Math.min(1.25, s.speedRatio || 1) : 0;
    phase += dt * 9.2 * mv;
    const sw = Math.sin(phase), sw2 = Math.sin(phase * 2);
    legL.rotation.x = sw * 0.62 * mv; legR.rotation.x = -sw * 0.62 * mv;
    armL.rotation.x = -sw * 0.5 * mv; armR.rotation.x = sw * 0.5 * mv;
    armL.rotation.z = 0.14; armR.rotation.z = -0.14;
    body.rotation.x = mv * 0.05; body.rotation.z = sw * 0.025 * mv;
    body.position.y = Math.abs(sw2) * 0.032 * mv;
    head.rotation.x = -mv * 0.03; head.rotation.z = -sw * 0.02 * mv;

    if (s.acting && s.mode === 'peel') {
      const tk = s.tool;
      if (tk === 'peeler') {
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
    } else if (s.acting && s.mode === 'stick') {
      body.rotation.x = 0.06;
      armR.rotation.x = -2.0 + Math.sin(t * 11) * 0.3; armR.rotation.z = -0.12;
      armL.rotation.x = -1.7 + Math.sin(t * 11 + 0.7) * 0.2; armL.rotation.z = 0.1;
    }
    // 바퀴 / 드럼 / 회오리
    const peelerOn = s.tool === 'peeler';
    for (const w of peelerWheels) w.rotation.x += dt * (s.acting && peelerOn ? 16 : mv * 7.5);
    if (peelerDrum) peelerDrum.rotation.x += dt * (s.acting && peelerOn ? 14 : 0);
    if (tapeDrum) tapeDrum.rotation.x += dt * (s.acting && s.tool === 'tape' ? 9 : 0);
    if (swirl) {
      swirl.visible = !!(s.acting && s.tool === 'vacuum');
      swirl.rotation.z += dt * 10; swirl.scale.setScalar(1 + Math.sin(t * 12) * 0.07);
    }
    // 가방 잔디 뭉치
    const fill = s.cap > 0 ? Math.max(0, Math.min(1, s.carried / s.cap)) : 0;
    bagTuft.visible = fill > 0.001 && bag.visible;
    bagTuft.scale.set(0.55 + fill * 0.7, 0.25 + fill * 1.15, 0.55 + fill * 0.7);
    bag.scale.set(1, 0.94 + fill * 0.14, 1);
  }

  setTool('bare');
  return { root, body, head, armL, armR, legL, legR, bag, bagTuft, tools, setTool, update, hatHex };
}

export function refreshCharacterTextures() {
  for (const t of [shirtTexCache, ventTexCache, drumTexCache]) if (t) { if (t.userData && t.userData.redraw) t.userData.redraw(); else t.needsUpdate = true; }
}
