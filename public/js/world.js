// world.js — 햇살 가득한 잔디밭 환경: 하늘·구름·언덕·사이프러스 나무·나무 울타리·흙·잔디 블레이드(인스턴싱)·세계 지도 게시판
import * as THREE from '../vendor/three.module.min.js';
import {
  GRID, TOTAL_CELLS, CELL_WORLD, YARD_SIZE, YARD_HALF, BOARD, DEFAULT_ROOM,
} from './shared.js';
import { WorldMapCanvas, MAP_W, MAP_H } from './map3d.js';

function cTex(w, h, draw, { repeat = null } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = 4;
  // GPU 컨텍스트가 끊겼다 돌아오면 2D 캔버스 내용이 비워질 수 있어 다시 그릴 수 있게 보관
  t.userData.redraw = () => { const g2 = c.getContext('2d'); g2.clearRect(0, 0, w, h); draw(g2, w, h); t.needsUpdate = true; };
  return t;
}

function soilTexture() {
  return cTex(256, 256, (g, w, h) => {
    g.fillStyle = '#4c3826'; g.fillRect(0, 0, w, h);
    let s = 1337;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 900; i++) {
      const x = rnd() * w, y = rnd() * h, r = 1 + rnd() * 2.6;
      const v = rnd();
      g.fillStyle = v < 0.45 ? 'rgba(38,26,16,0.55)' : v < 0.8 ? 'rgba(112,84,56,0.5)' : 'rgba(146,116,84,0.5)';
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    for (let i = 0; i < 46; i++) {
      const x = rnd() * w, y = rnd() * h, r = 2 + rnd() * 3.4;
      g.fillStyle = 'rgba(160,146,126,0.75)'; g.beginPath(); g.ellipse(x, y, r, r * 0.7, rnd() * 3, 0, 7); g.fill();
      g.fillStyle = 'rgba(90,72,52,0.6)'; g.beginPath(); g.ellipse(x + 1, y + 1.4, r * 0.8, r * 0.5, 0, 0, 7); g.fill();
    }
    for (let i = 0; i < 22; i++) {
      const x = rnd() * w, y = rnd() * h;
      g.strokeStyle = 'rgba(120,96,64,0.45)'; g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + rnd() * 26 - 13, y + rnd() * 26 - 13); g.stroke();
    }
  }, { repeat: [5, 5] });
}

function woodTexture() {
  return cTex(256, 64, (g, w, h) => {
    g.fillStyle = '#b98d5c'; g.fillRect(0, 0, w, h);
    let s = 99;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 26; i++) {
      g.strokeStyle = rnd() < 0.5 ? 'rgba(122,88,52,0.55)' : 'rgba(214,178,130,0.5)';
      g.lineWidth = 1 + rnd() * 1.4;
      const y = rnd() * h;
      g.beginPath();
      for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.05 + i) * 2.2);
      g.stroke();
    }
    g.fillStyle = 'rgba(90,62,34,0.5)';
    for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(30 + rnd() * 200, 12 + rnd() * 40, 5, 3, 0, 0, 7); g.fill(); }
  });
}

function meadowTexture() {
  return cTex(256, 256, (g, w, h) => {
    g.fillStyle = '#67974c'; g.fillRect(0, 0, w, h);
    let s = 4242;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 1700; i++) {
      const x = rnd() * w, y = rnd() * h;
      g.fillStyle = rnd() < 0.5 ? 'rgba(92,138,68,0.6)' : 'rgba(128,170,92,0.55)';
      g.fillRect(x, y, 2 + rnd() * 3, 5 + rnd() * 6);
    }
    for (let i = 0; i < 26; i++) {
      g.fillStyle = 'rgba(84,124,62,0.35)';
      g.beginPath(); g.ellipse(rnd() * w, rnd() * h, 14 + rnd() * 24, 8 + rnd() * 14, rnd() * 3, 0, 7); g.fill();
    }
  }, { repeat: [26, 26] });
}

function plaqueTexture(text) {
  return cTex(512, 112, (g, w, h) => {
    g.fillStyle = '#8a6238'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#a5794a'; g.fillRect(8, 8, w - 16, h - 16);
    g.strokeStyle = '#5f3f20'; g.lineWidth = 6; g.strokeRect(6, 6, w - 12, h - 12);
    g.fillStyle = '#3c2612'; g.font = '800 58px "Pretendard","Apple SD Gothic Neo","Noto Sans KR",sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 4);
  });
}

// 말린 잔디 한 장(블레이드) 기하: y 0..1, 살짝 휘어짐
function makeBladeGeometry() {
  const ys = [0, 0.28, 0.54, 0.78, 1.0];
  const ws = [0.05, 0.044, 0.034, 0.021, 0.0];
  const cs = [0, 0.025, 0.075, 0.15, 0.24];
  const pos = [], idx = [];
  for (let i = 0; i < ys.length; i++) {
    pos.push(-ws[i], ys[i], cs[i], ws[i], ys[i], cs[i]);
  }
  for (let i = 0; i < ys.length - 1; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    idx.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

const GRASS_VERT = /* glsl */`
attribute float aCell;
attribute vec3 aColor;
uniform float uTime;
uniform sampler2D uMask;
uniform float uGrid;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vColor;
varying float vFog;
void main() {
  vec3 p = position;
  float alive = 1.0;
  if (aCell > -0.5) {
    float ix = floor(mod(aCell, uGrid) + 0.5);
    float iz = floor(aCell / uGrid + 0.5);
    alive = texelFetch(uMask, ivec2(int(ix), int(iz)), 0).r;
  }
  vec3 ip = instanceMatrix[3].xyz;
  float ph = ip.x * 0.75 + ip.z * 0.95;
  float sway = (sin(uTime * 1.7 + ph) + 0.45 * sin(uTime * 3.1 + ph * 1.9)) * 0.10;
  vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
  if (aCell > -0.5 && alive < 0.5) {
    world = vec4(ip.x, -8.0, ip.z, 1.0);
  } else {
    world.x += sway * p.y * p.y * instanceMatrix[1][1];
    world.z += sway * 0.35 * p.y * p.y * instanceMatrix[1][1];
  }
  vec4 mv = viewMatrix * world;
  gl_Position = projectionMatrix * mv;
  vec3 c = aColor;
  vec3 tip = c * vec3(1.16, 1.12, 0.84) + vec3(0.025, 0.025, 0.0);
  vColor = mix(c * 0.50, tip, smoothstep(0.0, 1.0, p.y));
  vFog = smoothstep(uFogNear, uFogFar, -mv.z);
}`;

const GRASS_FRAG = /* glsl */`
uniform vec3 uFogColor;
varying vec3 vColor;
varying float vFog;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb = mix(gl_FragColor.rgb, uFogColor, vFog);
}`;

export function createWorld(scene, { isMobile = false } = {}) {
  const FOG_COLOR = new THREE.Color(0xd6e8f2);
  scene.fog = new THREE.Fog(FOG_COLOR, 46, 130);

  // ---------- 하늘 돔 ----------
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { uTop: { value: new THREE.Color(0x3f7fd0) }, uMid: { value: new THREE.Color(0x9ac9ee) }, uBottom: { value: new THREE.Color(0xe9f2ee) }, uSunDir: { value: new THREE.Vector3(22, 34, 16).normalize() } },
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uBottom; uniform vec3 uSunDir; varying vec3 vDir;
      void main(){
        float h = clamp(vDir.y, -0.1, 1.0);
        vec3 col = mix(uBottom, uMid, smoothstep(0.0, 0.18, h));
        col = mix(col, uTop, smoothstep(0.16, 0.75, h));
        float sd = max(dot(normalize(vDir), uSunDir), 0.0);
        col += vec3(1.0, 0.9, 0.7) * pow(sd, 220.0) * 1.4;
        col += vec3(1.0, 0.92, 0.78) * pow(sd, 14.0) * 0.22;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(230, 32, 20), skyMat);
  scene.add(sky);

  // ---------- 조명 ----------
  const hemi = new THREE.HemisphereLight(0xcfe7ff, 0x6f7f46, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.5);
  sun.position.set(22, 34, 16);
  sun.castShadow = true;
  const sm = isMobile ? 1024 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  sun.shadow.camera.left = -20; sun.shadow.camera.right = 20; sun.shadow.camera.top = 20; sun.shadow.camera.bottom = -20;
  sun.shadow.camera.near = 2; sun.shadow.camera.far = 95;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.035;
  scene.add(sun); scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0xbcd8ff, 0.45);
  fill.position.set(-18, 16, -20);
  scene.add(fill);

  // ---------- 바깥 들판 ----------
  const meadowMap = meadowTexture();
  const meadow = new THREE.Mesh(
    new THREE.CircleGeometry(200, 48),
    new THREE.MeshStandardMaterial({ map: meadowMap, roughness: 1, metalness: 0 }),
  );
  meadow.rotation.x = -Math.PI / 2; meadow.position.y = -0.04; meadow.receiveShadow = true;
  scene.add(meadow);

  // ---------- 멀리 둥근 언덕 ----------
  const hillMat = new THREE.MeshStandardMaterial({ color: 0x6f9d58, roughness: 1 });
  const hillMat2 = new THREE.MeshStandardMaterial({ color: 0x5f8f4d, roughness: 1 });
  const hillGeos = [new THREE.SphereGeometry(1, 20, 12)];
  const hills = [
    [-72, 62, 44, 12, 26], [-30, 78, 56, 9, 22], [22, 84, 60, 11, 26], [70, 70, 46, 13, 24], [100, 20, 40, 10, 26],
    [96, -40, 46, 12, 22], [60, -86, 54, 10, 30], [8, -96, 60, 13, 28], [-48, -86, 52, 9, 26], [-92, -40, 44, 12, 26], [-100, 10, 42, 11, 24],
  ];
  for (let i = 0; i < hills.length; i++) {
    const [x, z, rx, ry, rz] = hills[i];
    const m = new THREE.Mesh(hillGeos[0], i % 2 ? hillMat : hillMat2);
    m.position.set(x, -1.5, z); m.scale.set(rx, ry, rz); m.receiveShadow = false;
    scene.add(m);
  }

  // ---------- 사이프러스(잣나무) 숲 ----------
  // 가늘고 긴 불꽃 모양 라테 프로파일
  const cypPts = [];
  const prof = [[0.0, 0], [0.22, 0.35], [0.42, 1.0], [0.52, 1.9], [0.55, 2.8], [0.5, 3.7], [0.42, 4.5], [0.3, 5.3], [0.16, 5.95], [0.0, 6.3]];
  for (const [r, y] of prof) cypPts.push(new THREE.Vector2(r, y));
  const cypGeo = new THREE.LatheGeometry(cypPts, 10);
  // 유기적인 울퉁불퉁함
  {
    const p = cypGeo.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = 1 + 0.1 * Math.sin(y * 2.6 + Math.atan2(z, x) * 2.0) + 0.06 * Math.sin(y * 5.9 + x * 3.0);
      p.setXYZ(i, x * n, y, z * n);
    }
    cypGeo.computeVertexNormals();
  }
  const cypMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, flatShading: false });
  const cypCount = isMobile ? 86 : 108;
  const cyp = new THREE.InstancedMesh(cypGeo, cypMat, cypCount);
  cyp.castShadow = true; cyp.receiveShadow = false;
  const dummy = new THREE.Object3D();
  const cypColA = new THREE.Color(0x3f7044), cypColB = new THREE.Color(0x528a52), cypColC = new THREE.Color(0x36653c);
  let seed = 20261231;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const cIdx = new THREE.Color();
  // 북쪽(뒤)에 빽빽한 줄, 사방 둘레
  const spots = [];
  for (let i = 0; i < 34; i++) spots.push([-46 + i * 2.8 + (rnd() - 0.5) * 1.6, -16.5 - rnd() * 5 - (i % 3) * 2.0]); // 북쪽 줄들
  for (let i = 0; i < 30; i++) spots.push([-44 + i * 3.1 + (rnd() - 0.5) * 2, -25 - rnd() * 8]);
  for (let i = 0; i < 10; i++) spots.push([-19 - rnd() * 6, -8 + i * 3.4 + (rnd() - 0.5) * 2]); // 서쪽
  for (let i = 0; i < 10; i++) spots.push([19 + rnd() * 6, -8 + i * 3.4 + (rnd() - 0.5) * 2]); // 동쪽
  for (let i = 0; i < 12; i++) spots.push([-26 + i * 4.6 + (rnd() - 0.5) * 2, 18 + rnd() * 6]); // 남쪽
  for (let i = 0; i < 10; i++) spots.push([-40 + i * 9 + (rnd() - 0.5) * 3, 27 + rnd() * 8]);
  for (let i = cypCount; i < spots.length; i++) spots.splice(Math.floor(rnd() * spots.length), 1);
  for (let i = 0; i < cypCount; i++) {
    const [x, z] = spots[i % spots.length];
    const s = 1.0 + rnd() * 0.7;
    dummy.position.set(x, 0, z);
    dummy.scale.set(s * (0.62 + rnd() * 0.22), s * (1.15 + rnd() * 0.45), s * (0.62 + rnd() * 0.22));
    dummy.rotation.y = rnd() * 6.28;
    dummy.updateMatrix(); cyp.setMatrixAt(i, dummy.matrix);
    const t = rnd();
    cIdx.copy(t < 0.5 ? cypColA : t < 0.8 ? cypColB : cypColC).multiplyScalar(0.85 + rnd() * 0.3);
    cyp.setColorAt(i, cIdx);
  }
  cyp.instanceMatrix.needsUpdate = true; if (cyp.instanceColor) cyp.instanceColor.needsUpdate = true;
  scene.add(cyp);

  // 둥근 활엽수/덤불 (울타리 밖 군데군데)
  const bushGeo = new THREE.IcosahedronGeometry(1.5, 1);
  const bushMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true });
  const bushCount = 16;
  const bush = new THREE.InstancedMesh(bushGeo, bushMat, bushCount);
  bush.castShadow = true;
  for (let i = 0; i < bushCount; i++) {
    const a = (i / bushCount) * Math.PI * 2 + rnd() * 0.35;
    const r = 19.5 + rnd() * 6.5;
    dummy.position.set(Math.cos(a) * r, 0.7 + rnd() * 0.5, Math.sin(a) * r * 0.92);
    const s = 0.55 + rnd() * 0.5;
    dummy.scale.set(s * 1.15, s * 0.9, s * 1.05); dummy.rotation.set(rnd(), rnd() * 6, rnd() * 0.5);
    dummy.updateMatrix(); bush.setMatrixAt(i, dummy.matrix);
    cIdx.setHex(i % 3 === 0 ? 0x6a9a4c : i % 3 === 1 ? 0x5b8a44 : 0x78a656);
    bush.setColorAt(i, cIdx);
  }
  bush.instanceMatrix.needsUpdate = true; if (bush.instanceColor) bush.instanceColor.needsUpdate = true;
  scene.add(bush);

  // ---------- 구름 ----------
  const cloudGroup = new THREE.Group(); scene.add(cloudGroup);
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, emissive: 0xbfd4e6, emissiveIntensity: 0.45, fog: false });
  const cloudGeo = new THREE.SphereGeometry(1, 12, 9);
  const clouds = [];
  for (let i = 0; i < 13; i++) {
    const g = new THREE.Group();
    const puffs = 4 + Math.floor(rnd() * 4);
    for (let k = 0; k < puffs; k++) {
      const m = new THREE.Mesh(cloudGeo, cloudMat);
      const px = (k - puffs / 2) * 2.1 + (rnd() - 0.5) * 1.4;
      const pr = 2.0 + rnd() * 1.8;
      m.position.set(px, (rnd() - 0.5) * 1.1 + (k % 2) * 0.8, (rnd() - 0.5) * 2.4);
      m.scale.set(pr, pr * 0.55, pr * 0.85);
      g.add(m);
    }
    const ang = (i / 13) * Math.PI * 2 + rnd();
    const dist = 58 + rnd() * 72;
    g.position.set(Math.cos(ang) * dist, 19 + rnd() * 15, Math.sin(ang) * dist);
    g.scale.setScalar(1.25 + rnd() * 1.65);
    cloudGroup.add(g);
    clouds.push({ g, v: 0.55 + rnd() * 0.7 });
  }

  // ---------- 잔디밭 흙 바닥 ----------
  const soilMap = soilTexture();
  const soil = new THREE.Mesh(
    new THREE.PlaneGeometry(YARD_SIZE, YARD_SIZE),
    new THREE.MeshStandardMaterial({ map: soilMap, bumpMap: soilMap, bumpScale: 0.045, roughness: 0.96, metalness: 0 }),
  );
  soil.rotation.x = -Math.PI / 2; soil.position.y = 0.012; soil.receiveShadow = true;
  scene.add(soil);
  // 게시판 앞 흙 둔덕
  const pad = new THREE.Mesh(new THREE.CircleGeometry(2.4, 36), new THREE.MeshStandardMaterial({ map: soilMap.clone(), roughness: 0.96 }));
  pad.material.map.repeat.set(1.4, 1.4); pad.material.map.needsUpdate = true;
  pad.rotation.x = -Math.PI / 2; pad.position.set(BOARD.x, 0.018, BOARD.z + 0.55); pad.scale.set(1.15, 0.8, 1); pad.receiveShadow = true;
  scene.add(pad);

  // ---------- 나무 울타리 ----------
  const woodMap = woodTexture();
  const woodMat = new THREE.MeshStandardMaterial({ map: woodMap, roughness: 0.82, metalness: 0 });
  const F = YARD_HALF + 0.34;          // 울타리 반폭
  const segLen = 2.06;
  const nSeg = 12;                      // 한 변 12구간 (약 24.7m)
  const postGeo = new THREE.BoxGeometry(0.17, 1.28, 0.17);
  const capGeo = new THREE.BoxGeometry(0.23, 0.06, 0.23);
  const railGeo = new THREE.BoxGeometry(segLen, 0.115, 0.05);
  const postCount = 4 * nSeg + 4;
  const railCount = 4 * nSeg * 3;
  const posts = new THREE.InstancedMesh(postGeo, woodMat, postCount);
  const caps = new THREE.InstancedMesh(capGeo, woodMat, postCount);
  const rails = new THREE.InstancedMesh(railGeo, woodMat, railCount);
  posts.castShadow = caps.castShadow = rails.castShadow = true;
  posts.receiveShadow = rails.receiveShadow = true;
  let pi = 0, ri = 0;
  const sideLen = (2 * F) / nSeg;
  const woodTint = new THREE.Color();
  function addPost(x, z) {
    dummy.position.set(x, 0.64, z); dummy.rotation.set(0, rnd() * 0.12 - 0.06, 0); dummy.scale.set(1, 1, 1);
    dummy.updateMatrix(); posts.setMatrixAt(pi, dummy.matrix);
    dummy.position.set(x, 1.3, z); dummy.updateMatrix(); caps.setMatrixAt(pi, dummy.matrix);
    woodTint.setScalar(0.86 + rnd() * 0.26); posts.setColorAt(pi, woodTint); caps.setColorAt(pi, woodTint);
    pi++;
  }
  function addRail(x, z, y, rotY) {
    dummy.position.set(x, y, z); dummy.rotation.set(0, rotY, (rnd() - 0.5) * 0.02); dummy.scale.set(sideLen / segLen, 1, 1);
    dummy.updateMatrix(); rails.setMatrixAt(ri, dummy.matrix);
    woodTint.setScalar(0.84 + rnd() * 0.28); rails.setColorAt(ri, woodTint);
    ri++;
  }
  for (const side of [0, 1, 2, 3]) {
    const rotY = side % 2 === 0 ? 0 : Math.PI / 2;
    for (let s = 0; s < nSeg; s++) {
      const t0 = -F + s * sideLen, tm = t0 + sideLen / 2, t1 = t0 + sideLen;
      let px0, pz0, px1, pz1, mx, mz;
      if (side === 0) { px0 = t0; pz0 = -F; mx = tm; mz = -F; px1 = t1; pz1 = -F; }
      else if (side === 1) { px0 = F; pz0 = t0; mx = F; mz = tm; px1 = F; pz1 = t1; }
      else if (side === 2) { px0 = t1; pz0 = F; mx = tm; mz = F; px1 = t0; pz1 = F; }
      else { px0 = -F; pz0 = t1; mx = -F; mz = tm; px1 = -F; pz1 = t0; }
      if (s === 0) addPost(px0, pz0);
      addPost(px1, pz1);
      for (const y of [0.36, 0.68, 1.0]) addRail(mx, mz, y, rotY);
    }
  }
  posts.instanceMatrix.needsUpdate = true; caps.instanceMatrix.needsUpdate = true; rails.instanceMatrix.needsUpdate = true;
  if (posts.instanceColor) posts.instanceColor.needsUpdate = true;
  if (caps.instanceColor) caps.instanceColor.needsUpdate = true;
  if (rails.instanceColor) rails.instanceColor.needsUpdate = true;
  scene.add(posts, caps, rails);

  // ---------- 잔디 (인스턴싱 + 마스크 + 바람) ----------
  const perCell = isMobile ? 8 : 10;
  const yardBlades = TOTAL_CELLS * perCell;
  const skirtCount = isMobile ? 900 : 1500;
  const totalBlades = yardBlades + skirtCount;
  const bladeGeo = makeBladeGeometry();
  const cellAttr = new Float32Array(totalBlades);
  const colorAttr = new Float32Array(totalBlades * 3);
  const maskData = new Uint8Array(GRID * GRID).fill(255);
  const maskTex = new THREE.DataTexture(maskData, GRID, GRID, THREE.RedFormat);
  maskTex.minFilter = maskTex.magFilter = THREE.NearestFilter; maskTex.needsUpdate = true;

  const grassMat = new THREE.ShaderMaterial({
    vertexShader: GRASS_VERT, fragmentShader: GRASS_FRAG,
    uniforms: {
      uTime: { value: 0 }, uMask: { value: maskTex }, uGrid: { value: GRID },
      uFogColor: { value: FOG_COLOR }, uFogNear: { value: 46 }, uFogFar: { value: 130 },
    },
  });
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, totalBlades);
  grass.frustumCulled = false;
  grass.castShadow = false; grass.receiveShadow = false;
  const cBaseA = new THREE.Color(0x2f6327), cBaseB = new THREE.Color(0x5a8a35), cBaseC = new THREE.Color(0x8fa647), tmpC = new THREE.Color();

  let bi = 0;
  for (let iz = 0; iz < GRID; iz++) {
    for (let ix = 0; ix < GRID; ix++) {
      const cell = iz * GRID + ix;
      for (let b = 0; b < perCell; b++) {
        const sub = perCell === 10 ? (b === 9 ? 4 : b) : Math.floor((b * 9) / perCell); // 9칸 배치(+가운데 보강)에 고르게 배치
        const sx = sub % 3, sz = Math.floor(sub / 3);
        const u = (sx + 0.5 + (rnd() - 0.5) * 0.75) / 3;
        const v = (sz + 0.5 + (rnd() - 0.5) * 0.75) / 3;
        const wx = (ix + u) * CELL_WORLD - YARD_HALF;
        const wz = (iz + v) * CELL_WORLD - YARD_HALF;
        const sy = 0.62 + rnd() * 0.5;
        const sxz = 0.85 + rnd() * 0.4;
        dummy.position.set(wx, 0, wz);
        dummy.rotation.set((rnd() - 0.5) * 0.12, rnd() * 6.283, (rnd() - 0.5) * 0.12);
        dummy.scale.set(sxz, sy, sxz);
        dummy.updateMatrix(); grass.setMatrixAt(bi, dummy.matrix);
        cellAttr[bi] = cell;
        const t = rnd();
        if (t < 0.45) tmpC.copy(cBaseA).lerp(cBaseB, rnd() * 0.5);
        else if (t < 0.85) tmpC.copy(cBaseB).lerp(cBaseC, rnd() * 0.55);
        else tmpC.copy(cBaseA).multiplyScalar(0.85);
        colorAttr[bi * 3] = tmpC.r; colorAttr[bi * 3 + 1] = tmpC.g; colorAttr[bi * 3 + 2] = tmpC.b;
        bi++;
      }
    }
  }
  // 울타리 바깥 잔디 띠 (항상 살아 있음: aCell = -1)
  for (let k = 0; k < skirtCount; k++) {
    const t = rnd() * 4;
    const side = Math.floor(t), f = t - side;
    const pos = (f * 2 - 1) * (F + 1.9) + (rnd() - 0.5) * 0.4;
    const off = F + 0.7 + rnd() * 1.7;
    let wx, wz;
    if (side === 0) { wx = pos; wz = -off; } else if (side === 1) { wx = off; wz = pos; }
    else if (side === 2) { wx = pos; wz = off; } else { wx = -off; wz = pos; }
    dummy.position.set(wx, 0, wz);
    dummy.rotation.set((rnd() - 0.5) * 0.16, rnd() * 6.283, (rnd() - 0.5) * 0.16);
    const sy = 0.72 + rnd() * 0.65; const sxz = 0.9 + rnd() * 0.5;
    dummy.scale.set(sxz, sy, sxz);
    dummy.updateMatrix(); grass.setMatrixAt(bi, dummy.matrix);
    cellAttr[bi] = -1;
    tmpC.copy(cBaseA).lerp(cBaseB, rnd() * 0.7);
    colorAttr[bi * 3] = tmpC.r; colorAttr[bi * 3 + 1] = tmpC.g; colorAttr[bi * 3 + 2] = tmpC.b;
    bi++;
  }
  grass.instanceMatrix.needsUpdate = true;
  bladeGeo.setAttribute('aCell', new THREE.InstancedBufferAttribute(cellAttr, 1));
  bladeGeo.setAttribute('aColor', new THREE.InstancedBufferAttribute(colorAttr, 3));
  scene.add(grass);

  const plaqueTexRef = [];
  // ---------- 잔디 카펫(뿌리층): 안 벗긴 칸은 초록 잔디 바닥, 벗긴 칸은 투명 → 흙 노출 ----------
  const turfMat = new THREE.ShaderMaterial({
    uniforms: { uMask: { value: maskTex }, uGrid: { value: GRID }, uHalf: { value: YARD_HALF }, uCell: { value: CELL_WORLD } },
    vertexShader: `varying vec3 vWp; void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vWp = wp.xyz; gl_Position = projectionMatrix * viewMatrix * wp; }`,
    fragmentShader: `uniform sampler2D uMask; uniform float uGrid; uniform float uHalf; uniform float uCell; varying vec3 vWp;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void main(){
        vec2 c = floor((vWp.xz + uHalf) / uCell);
        if (c.x < 0.0 || c.y < 0.0 || c.x >= uGrid || c.y >= uGrid) discard;
        float alive = texelFetch(uMask, ivec2(int(c.x), int(c.y)), 0).r;
        if (alive < 0.5) discard;
        float n = hash(floor(vWp.xz * 9.0));
        float n2 = hash(c);
        vec3 col = mix(vec3(0.085, 0.20, 0.075), vec3(0.19, 0.34, 0.12), n * 0.65 + n2 * 0.35);
        col *= 0.85 + 0.3 * hash(floor(vWp.xz * 23.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const turf = new THREE.Mesh(new THREE.PlaneGeometry(YARD_SIZE, YARD_SIZE), turfMat);
  turf.rotation.x = -Math.PI / 2; turf.position.y = 0.022; turf.renderOrder = 1;
  scene.add(turf);

  // ---------- 세계 지도 게시판 ----------
  const boardGroup = new THREE.Group();
  boardGroup.position.set(BOARD.x, 0, BOARD.z);
  boardGroup.scale.setScalar(1.12);
  scene.add(boardGroup);

  const mapCanvas = new WorldMapCanvas(TOTAL_CELLS);
  mapCanvas.setStuck(0, true);
  const mapTexture = new THREE.CanvasTexture(mapCanvas.canvas);
  mapTexture.colorSpace = THREE.SRGBColorSpace;
  mapTexture.anisotropy = 8;

  const darkWood = new THREE.MeshStandardMaterial({ map: woodMap, color: 0x9a7a55, roughness: 0.85 });
  const frameMat = new THREE.MeshStandardMaterial({ map: woodMap, color: 0xc59a66, roughness: 0.8 });
  {
    const boardW = 2.44, boardH = 1.22, by = BOARD.boardY;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.14, boardH + 0.14, 0.08), darkWood);
    panel.position.set(0, by, -0.01); panel.castShadow = true; panel.receiveShadow = true; boardGroup.add(panel);
    const mapMesh = new THREE.Mesh(new THREE.PlaneGeometry(boardW, boardH), new THREE.MeshStandardMaterial({ map: mapTexture, roughness: 0.72, metalness: 0 }));
    mapMesh.position.set(0, by, 0.035); boardGroup.add(mapMesh);
    // 나무 테두리
    const fT = 0.1;
    const fTop = new THREE.Mesh(new THREE.BoxGeometry(boardW + fT * 2 + 0.1, fT, 0.13), frameMat); fTop.position.set(0, by + boardH / 2 + fT / 2, 0.01); boardGroup.add(fTop);
    const fBot = fTop.clone(); fBot.position.y = by - boardH / 2 - fT / 2; boardGroup.add(fBot);
    const fL = new THREE.Mesh(new THREE.BoxGeometry(fT, boardH + fT * 2, 0.13), frameMat); fL.position.set(-boardW / 2 - fT / 2, by, 0.01); boardGroup.add(fL);
    const fR = fL.clone(); fR.position.x = boardW / 2 + fT / 2; boardGroup.add(fR);
    [fTop, fBot, fL, fR].forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
    // A자 받침 다리
    const legGeo = new THREE.BoxGeometry(0.13, 2.35, 0.13);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, frameMat);
      leg.position.set(sx * (boardW / 2 - 0.05), 1.08, sz * 0.27);
      leg.rotation.x = sz * 0.2; leg.rotation.z = -sx * 0.03;
      leg.castShadow = true; boardGroup.add(leg);
    }
    const barGeo = new THREE.BoxGeometry(boardW - 0.05, 0.1, 0.1);
    for (const [y, z] of [[0.5, 0.3], [0.5, -0.3], [1.85, 0.1], [1.85, -0.1]]) {
      const bar = new THREE.Mesh(barGeo, frameMat); bar.position.set(0, y, z); bar.castShadow = true; boardGroup.add(bar);
    }
    // 현판 "세계 지도"
    const plaqueMap = plaqueTexture('세계 지도');
    plaqueTexRef.push(plaqueMap);
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.34, 0.32, 0.08), new THREE.MeshStandardMaterial({ map: plaqueMap, roughness: 0.8 }));
    plaque.position.set(0, by + boardH / 2 + 0.33, 0.02); plaque.castShadow = true; boardGroup.add(plaque);
    // 옆의 잔디 자루 바구니
    const crate = new THREE.Group(); crate.position.set(-1.95, 0, 0.55); boardGroup.add(crate);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.46, 0.56), new THREE.MeshStandardMaterial({ map: woodMap, color: 0xb08a5c, roughness: 0.9 }));
    box.position.y = 0.23; box.castShadow = true; box.receiveShadow = true; crate.add(box);
    for (let i = 0; i < 4; i++) {
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.6, 12), new THREE.MeshStandardMaterial({ color: i % 2 ? 0x5da046 : 0x4c8c3a, roughness: 0.85 }));
      roll.rotation.z = Math.PI / 2; roll.position.set(0, 0.52 + (i % 2) * 0.12, -0.16 + i * 0.11); roll.castShadow = true; crate.add(roll);
    }
  }
  // 상호작용 영역 표시 링 (게시판 앞)
  const zoneMat = new THREE.MeshBasicMaterial({ color: 0xffdf7a, transparent: true, opacity: 0.0, depthWrite: false, side: THREE.DoubleSide });
  const zoneRing = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.72, 44), zoneMat);
  zoneRing.rotation.x = -Math.PI / 2; zoneRing.position.set(BOARD.x, 0.035, BOARD.z + 1.15);
  scene.add(zoneRing);

  // ---------- 상태 갱신 함수들 ----------
  function setCellPeeled(idx) {
    if (idx < 0 || idx >= TOTAL_CELLS) return;
    if (maskData[idx] !== 0) { maskData[idx] = 0; maskTex.needsUpdate = true; }
  }
  function setAllPeeled(list) {
    maskData.fill(255);
    for (const idx of list) if (idx >= 0 && idx < TOTAL_CELLS) maskData[idx] = 0;
    maskTex.needsUpdate = true;
  }
  let lastMapStuck = -1;
  function setMapStuck(n, force = false) {
    const v = Math.max(0, Math.min(TOTAL_CELLS, Math.floor(n)));
    if (!force && v === lastMapStuck) return;
    lastMapStuck = v;
    mapCanvas.setStuck(v, force);
    mapTexture.needsUpdate = true;
  }
  function update(dt, t, { nearBoard = 0 } = {}) {
    grassMat.uniforms.uTime.value = t;
    // 구름 이동
    for (const c of clouds) {
      c.g.position.x += c.v * dt;
      if (c.g.position.x > 170) c.g.position.x = -170;
    }
    // 게시판 링 펄스
    zoneMat.opacity = nearBoard * (0.42 + Math.sin(t * 4) * 0.16);
    zoneRing.scale.setScalar(1 + Math.sin(t * 3) * 0.025);
    // 바람에 나무 살짝 흔들림
    cyp.rotation.y = Math.sin(t * 0.4) * 0.003;
  }

  function maskAliveCount() { let n = 0; for (let i = 0; i < TOTAL_CELLS; i++) if (maskData[i]) n++; return n; }
  // WebGL 컨텍스트 복구 후 캔버스 텍스처 재업로드
  const refreshableTextures = [soilMap, pad.material.map, woodMap, meadowMap, plaqueTexRef[0], mapTexture];
  function refreshTextures() {
    for (const t of refreshableTextures) {
      if (!t) continue;
      if (t === mapTexture) { mapCanvas.setStuck(lastMapStuck < 0 ? 0 : lastMapStuck, true); t.needsUpdate = true; continue; }
      if (t.userData && t.userData.redraw) t.userData.redraw(); else t.needsUpdate = true;
    }
    maskTex.needsUpdate = true;
  }

  return {
    mapCanvas, mapTexture, boardGroup,
    boardAnchor: new THREE.Vector3(BOARD.x, BOARD.boardY * 1.12, BOARD.z + 0.11),
    setCellPeeled, setAllPeeled, setMapStuck, update, maskAliveCount, refreshTextures,
    get mapStuck() { return lastMapStuck; },
  };
}
