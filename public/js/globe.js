// globe.js — 3D 지구본(행성 뷰): 실제 국가 경계 · 생태계 색 · 벗겨진 만큼 흙빛으로 변하는 라이브 오버레이 · 대기 림 글로우
import * as THREE from '../vendor/three.module.min.js';
import { COUNTRIES, COUNTRY_BY_CODE, BIOMES, countryAreaCm2, formatPctSmart } from './shared.js';
import { drawOcean, buildCountryPaths, projectLonLat } from './map3d.js';

const TEX_W = 2048, TEX_H = 1024;
const LOOK_W = 1440, LOOK_H = 720;

function shadeHex(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.max(0, Math.min(255, Math.round(r * f))); g = Math.max(0, Math.min(255, Math.round(g * f))); b = Math.max(0, Math.min(255, Math.round(b * f)));
  return `rgb(${r},${g},${b})`;
}

function makeSphereGeometry(radius, lonSeg = 96, latSeg = 56) {
  const pos = [], norm = [], uv = [], idx = [];
  for (let iy = 0; iy <= latSeg; iy++) {
    const v = iy / latSeg;
    const lat = (v - 0.5) * Math.PI; // -π/2..π/2
    const cl = Math.cos(lat), sl = Math.sin(lat);
    for (let ix = 0; ix <= lonSeg; ix++) {
      const u = ix / lonSeg;
      const lon = (u - 0.5) * Math.PI * 2; // -π..π
      const x = cl * Math.sin(lon), y = sl, z = cl * Math.cos(lon);
      pos.push(x * radius, y * radius, z * radius);
      norm.push(x, y, z);
      uv.push(u, v);
    }
  }
  for (let iy = 0; iy < latSeg; iy++) {
    for (let ix = 0; ix < lonSeg; ix++) {
      const a = iy * (lonSeg + 1) + ix, b = a + 1, c = a + (lonSeg + 1), d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

export function createGlobe(renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 300);
  let dist = 3.35;
  camera.position.set(0, 0.35, dist);
  camera.lookAt(0, 0, 0);

  // ---------- 조명 ----------
  scene.add(new THREE.AmbientLight(0xbfd4e8, 0.85));
  const sun = new THREE.DirectionalLight(0xfff4dc, 2.4); sun.position.set(5.5, 3.2, 4.5); scene.add(sun);
  const rimL = new THREE.DirectionalLight(0x5c86c4, 0.7); rimL.position.set(-5, -1.5, -4); scene.add(rimL);

  // ---------- 별 ----------
  {
    const n = 1500; const p = new Float32Array(n * 3); const col = new Float32Array(n * 3);
    let s = 4242; const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < n; i++) {
      const th = rnd() * Math.PI * 2, ph = Math.acos(rnd() * 2 - 1), r = 90;
      p[i * 3] = Math.sin(ph) * Math.cos(th) * r; p[i * 3 + 1] = Math.cos(ph) * r; p[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
      const t = 0.55 + rnd() * 0.45; col[i * 3] = t; col[i * 3 + 1] = t * (0.9 + rnd() * 0.1); col[i * 3 + 2] = 1.0;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.55, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false }));
    scene.add(stars);
  }

  // ---------- 지구본 그룹 ----------
  const earthGroup = new THREE.Group(); scene.add(earthGroup);

  // 베이스 텍스처 (해양 + 국가 경계 + 생태계 색 + 큰 나라 이름)
  const baseCanvas = document.createElement('canvas'); baseCanvas.width = TEX_W; baseCanvas.height = TEX_H;
  const paths = buildCountryPaths(TEX_W, TEX_H, -85, 85);
  {
    const g = baseCanvas.getContext('2d');
    drawOcean(g, TEX_W, TEX_H);
    // 위경도선
    g.strokeStyle = 'rgba(255,255,255,0.07)'; g.lineWidth = 1.4;
    for (let lon = -150; lon <= 150; lon += 30) { const [x] = projectLonLat(lon, 0, TEX_W, TEX_H); g.beginPath(); g.moveTo(x, 0); g.lineTo(x, TEX_H); g.stroke(); }
    for (let lat = -60; lat <= 60; lat += 30) { const [, y] = projectLonLat(0, lat, TEX_W, TEX_H); g.beginPath(); g.moveTo(0, y); g.lineTo(TEX_W, y); g.stroke(); }
    // 국가 채우기 (생태계 색 + 미묘한 명암)
    for (const c of COUNTRIES) {
      const info = paths.get(c.code);
      const b = BIOMES[c.biome] || BIOMES.plains;
      const seed = (c.code.charCodeAt(0) * 31 + c.code.charCodeAt(1) * 7) % 10;
      g.fillStyle = shadeHex(b.globe, 0.92 + seed * 0.014);
      g.fill(info.path);
    }
    // 국가 내부 살짝 결 (글로브 질감)
    g.save();
    for (const c of COUNTRIES) {
      const info = paths.get(c.code);
      g.save(); g.clip(info.path);
      const b = BIOMES[c.biome] || BIOMES.plains;
      const grd = g.createLinearGradient(info.cx - info.r, info.cy - info.r, info.cx + info.r, info.cy + info.r);
      grd.addColorStop(0, 'rgba(255,255,255,0.10)'); grd.addColorStop(0.5, 'rgba(255,255,255,0)'); grd.addColorStop(1, 'rgba(0,0,0,0.12)');
      g.fillStyle = grd; g.fillRect(info.cx - info.r, info.cy - info.r, info.r * 2, info.r * 2);
      g.restore();
      void b;
    }
    g.restore();
    // 국경 (또렷하게)
    for (const c of COUNTRIES) {
      const info = paths.get(c.code);
      g.strokeStyle = 'rgba(255,252,240,0.62)'; g.lineWidth = 1.5; g.stroke(info.path);
    }
    // 큰 나라 이름
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const c of COUNTRIES) {
      if (c.areaKm2 < 2500000) continue;
      const [x, y] = projectLonLat(c.lon, c.lat, TEX_W, TEX_H);
      g.font = `700 ${Math.min(34, 18 + Math.floor(c.areaKm2 / 2500000) * 4)}px "Pretendard","Apple SD Gothic Neo","Noto Sans KR",sans-serif`;
      g.lineWidth = 5; g.strokeStyle = 'rgba(18,34,40,0.28)'; g.strokeText(c.nameKo, x, y);
      g.fillStyle = 'rgba(255,252,240,0.62)'; g.fillText(c.nameKo, x, y);
    }
  }
  const baseTex = new THREE.CanvasTexture(baseCanvas);
  baseTex.colorSpace = THREE.SRGBColorSpace; baseTex.anisotropy = 8; baseTex.wrapS = THREE.RepeatWrapping;

  // 오버레이 텍스처 (벗긴 만큼 흙빛 · 퍼낸 물 자리)
  const overCanvas = document.createElement('canvas'); overCanvas.width = TEX_W; overCanvas.height = TEX_H;
  const overCtx = overCanvas.getContext('2d');
  const overTex = new THREE.CanvasTexture(overCanvas);
  overTex.colorSpace = THREE.SRGBColorSpace; overTex.anisotropy = 8; overTex.wrapS = THREE.RepeatWrapping;

  const sphereGeo = makeSphereGeometry(1.0, 110, 64);
  const earth = new THREE.Mesh(sphereGeo, new THREE.MeshStandardMaterial({ map: baseTex, roughness: 0.78, metalness: 0.04 }));
  earthGroup.add(earth);
  const overlay = new THREE.Mesh(makeSphereGeometry(1.002, 110, 64), new THREE.MeshBasicMaterial({ map: overTex, transparent: true, depthWrite: false }));
  earthGroup.add(overlay);

  // 대기 림 글로우 (뒤쪽 헤일로 + 앞쪽 프레넬)
  const haloMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(0x4f8fe0) } },
    vertexShader: `varying vec3 vNormal; void main(){ vNormal = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec3 uColor; varying vec3 vNormal;
      void main(){ float i = pow(0.68 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 2.6); gl_FragColor = vec4(uColor, 1.0) * clamp(i, 0.0, 1.4); }`,
  });
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1.16, 48, 32), haloMat); scene.add(halo);
  const rimMat = new THREE.ShaderMaterial({
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    uniforms: { uColor: { value: new THREE.Color(0x8ec4ff) } },
    vertexShader: `varying vec3 vNormal; varying vec3 vView; void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); vNormal = normalize(normalMatrix * normal); vView = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; varying vec3 vNormal; varying vec3 vView;
      void main(){ float f = pow(1.0 - max(dot(vNormal, vView), 0.0), 3.2); gl_FragColor = vec4(uColor, 1.0) * f * 0.85; }`,
  });
  const rimShell = new THREE.Mesh(new THREE.SphereGeometry(1.012, 64, 40), rimMat); earthGroup.add(rimShell);

  // ---------- 나라 판별 래스터 (위경도 → 나라 인덱스) ----------
  const lookup = new Uint16Array(LOOK_W * LOOK_H);
  {
    const lc = document.createElement('canvas'); lc.width = LOOK_W; lc.height = LOOK_H;
    const g = lc.getContext('2d');
    g.fillStyle = '#000000'; g.fillRect(0, 0, LOOK_W, LOOK_H);
    const lp = buildCountryPaths(LOOK_W, LOOK_H, -85, 85);
    COUNTRIES.forEach((c, i) => {
      const id = i + 1;
      g.fillStyle = `rgb(${id & 255}, ${(id >> 8) & 255}, 1)`;
      g.fill(lp.get(c.code).path);
    });
    const d = g.getImageData(0, 0, LOOK_W, LOOK_H).data;
    for (let i = 0; i < lookup.length; i++) lookup[i] = d[i * 4 + 2] > 128 ? (d[i * 4] | (d[i * 4 + 1] << 8)) : 0;
  }
  function countryAtLatLon(lat, lon) {
    const px = Math.min(LOOK_W - 1, Math.max(0, Math.floor(((lon + 180) / 360) * LOOK_W)));
    const py = Math.min(LOOK_H - 1, Math.max(0, Math.floor(((90 - lat) / 180) * LOOK_H)));
    const id = lookup[py * LOOK_W + px];
    return id > 0 && id <= COUNTRIES.length ? COUNTRIES[id - 1].code : null;
  }

  // ---------- 상태 & 상호작용 ----------
  const G = {
    quat: new THREE.Quaternion(), targetQuat: null, velX: 0, velY: 0,
    dragging: false, lastX: 0, lastY: 0, moved: 0,
    idleTime: 0, dist,
    progress: new Map(), selected: 'KR', hover: null,
    overlayDirty: true, lastOverlayDraw: 0, earthCovered: 0,
    visible: false,
  };
  const qTmp = new THREE.Quaternion(), qTmp2 = new THREE.Quaternion();
  const AXIS_X = new THREE.Vector3(1, 0, 0), AXIS_Y = new THREE.Vector3(0, 1, 0);
  function premulRotate(axis, angle) { qTmp.setFromAxisAngle(axis, angle); G.quat.premultiply(qTmp); }
  /** 나라(lat, lon)가 정면 중앙에 똑바로 서도록 하는 목표 쿼터니언 */
  function quatForCountry(code) {
    const c = COUNTRY_BY_CODE[code]; if (!c) return new THREE.Quaternion();
    const B = (c.lat * Math.PI) / 180, L = (c.lon * Math.PI) / 180;
    const p = new THREE.Vector3(Math.cos(B) * Math.sin(L), Math.sin(B), Math.cos(B) * Math.cos(L));
    const up = new THREE.Vector3(-Math.sin(B) * Math.sin(L), Math.cos(B), -Math.sin(B) * Math.cos(L));
    const right = new THREE.Vector3().crossVectors(up, p).normalize();
    // R * [right, up, p] = I  →  R = B^T (열: right, up, p)
    const m = new THREE.Matrix4().makeBasis(right, up, p); // columns = local basis
    m.transpose();
    return new THREE.Quaternion().setFromRotationMatrix(m);
  }
  // 초기 자세: 대한민국이 정면에 오도록
  G.quat.copy(quatForCountry('KR'));

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function pickAt(clientX, clientY, rect) {
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(earth, false);
    if (!hits.length) return null;
    const p = earthGroup.worldToLocal(hits[0].point.clone()).normalize();
    const lat = Math.asin(Math.max(-1, Math.min(1, p.y))) * 180 / Math.PI;
    const lon = Math.atan2(p.x, p.z) * 180 / Math.PI;
    return countryAtLatLon(lat, lon);
  }

  function redrawOverlay(force = false) {
    const now = performance.now();
    if (!force && (!G.overlayDirty || now - G.lastOverlayDraw < 140)) return;
    G.lastOverlayDraw = now; G.overlayDirty = false;
    const g = overCtx;
    g.clearRect(0, 0, TEX_W, TEX_H);
    for (const c of COUNTRIES) {
      const p = G.progress.get(c.code);
      if (!p) continue;
      const covered = Number(p.covered) || 0, pumped = Number(p.pumped) || 0;
      if (covered <= 0 && pumped <= 0) continue;
      const area = countryAreaCm2(c.code);
      const covF = Math.max(0, Math.min(1, covered / area));
      const pumpF = Math.max(0, Math.min(1, pumped / area));
      const peelF = Math.max(0, covF - pumpF);
      const info = paths.get(c.code);
      if (!info) continue;
      g.save();
      g.clip(info.path);
      if (peelF > 0.0000001) {
        const rp = Math.max(1.5, info.r * Math.sqrt(peelF));
        const grd = g.createRadialGradient(info.cx, info.cy, 0, info.cx, info.cy, rp);
        grd.addColorStop(0, 'rgba(150, 100, 58, 0.96)'); grd.addColorStop(0.7, 'rgba(126, 84, 48, 0.94)'); grd.addColorStop(1, 'rgba(104, 68, 38, 0.9)');
        g.fillStyle = grd;
        g.beginPath(); g.arc(info.cx, info.cy, rp, 0, Math.PI * 2); g.fill();
        // 흙 알갱이
        g.fillStyle = 'rgba(46, 30, 16, 0.35)';
        const dots = Math.min(90, Math.floor(rp * 0.42));
        for (let i = 0; i < dots; i++) {
          const a = i * 2.399, rr = rp * Math.sqrt((i * 0.618) % 1);
          g.fillRect(info.cx + Math.cos(a) * rr, info.cy + Math.sin(a) * rr, 2.2, 1.6);
        }
      }
      if (pumpF > 0.0000001) {
        const rq = Math.max(1.5, info.r * Math.sqrt(Math.min(1, pumpF)));
        g.fillStyle = 'rgba(205, 190, 148, 0.9)';
        g.beginPath(); g.arc(info.cx, info.cy, rq, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(120, 180, 196, 0.55)'; g.lineWidth = 2;
        g.beginPath(); g.arc(info.cx, info.cy, rq + 1.5, 0, Math.PI * 2); g.stroke();
      }
      g.restore();
    }
    // 선택/호버 나라 테두리 강조
    for (const [code, color] of [[G.selected, 'rgba(255, 224, 130, 0.95)'], [G.hover, 'rgba(255, 250, 220, 0.8)']]) {
      if (!code || !paths.get(code)) continue;
      g.strokeStyle = color; g.lineWidth = code === G.selected ? 4 : 2.5;
      g.stroke(paths.get(code).path);
    }
    overTex.needsUpdate = true;
  }

  function setProgress(map) { G.progress = map; G.overlayDirty = true; }
  function setSelected(code) { if (code && COUNTRY_BY_CODE[code]) { G.selected = code; G.overlayDirty = true; } }
  function setHover(code) { if (G.hover !== code) { G.hover = code; G.overlayDirty = true; } }
  function focusCountry(code, instant = false) {
    if (!COUNTRY_BY_CODE[code]) return;
    const q = quatForCountry(code);
    if (instant) { G.quat.copy(q); G.targetQuat = null; G.velX = 0; G.velY = 0; }
    else G.targetQuat = q;
    G.idleTime = 0;
  }

  // 포인터 (main 에서 위임)
  function pointerDown(x, y) { G.dragging = true; G.lastX = x; G.lastY = y; G.moved = 0; G.velX = 0; G.velY = 0; G.idleTime = 0; G.targetQuat = null; }
  function pointerMove(x, y) {
    if (!G.dragging) return;
    const dx = x - G.lastX, dy = y - G.lastY;
    G.lastX = x; G.lastY = y; G.moved += Math.abs(dx) + Math.abs(dy);
    premulRotate(AXIS_Y, dx * 0.0062);
    premulRotate(AXIS_X, dy * 0.0052);
    G.velY = dx * 0.0062; G.velX = dy * 0.0052;
  }
  function pointerUp() { const wasDrag = G.dragging && G.moved > 6; G.dragging = false; G.idleTime = 0; return !wasDrag; }
  function wheel(deltaY) { G.dist = Math.max(2.15, Math.min(5.4, G.dist * Math.exp(deltaY * 0.0012))); }

  const v3 = new THREE.Vector3();
  function project(lat, lon, rect) {
    const latR = (lat * Math.PI) / 180, lonR = (lon * Math.PI) / 180;
    v3.set(Math.cos(latR) * Math.sin(lonR), Math.sin(latR), Math.cos(latR) * Math.cos(lonR));
    earthGroup.localToWorld(v3);
    const worldP = v3.clone();
    v3.project(camera);
    const front = worldP.dot(camera.position.clone().sub(worldP)) > 0.02;
    return { x: rect.left + (v3.x * 0.5 + 0.5) * rect.width, y: rect.top + (-v3.y * 0.5 + 0.5) * rect.height, visible: v3.z < 1 && front };
  }

  function resize(aspect) { camera.aspect = aspect; camera.updateProjectionMatrix(); }

  function render(dt) {
    G.idleTime += dt;
    if (G.targetQuat) {
      G.quat.slerp(G.targetQuat, Math.min(1, dt * 4.2));
      if (G.quat.angleTo(G.targetQuat) < 0.004) { G.quat.copy(G.targetQuat); G.targetQuat = null; }
    } else if (!G.dragging) {
      // 관성 + 천천히 자전
      if (Math.abs(G.velY) > 1e-5 || Math.abs(G.velX) > 1e-5) {
        premulRotate(AXIS_Y, G.velY); premulRotate(AXIS_X, G.velX);
        const decay = Math.pow(0.03, dt); G.velY *= decay; G.velX *= decay;
      }
      if (G.idleTime > 2.4) premulRotate(AXIS_Y, dt * 0.05);
    }
    earthGroup.quaternion.copy(G.quat);
    earthGroup.updateMatrixWorld(true);
    camera.position.set(0, 0.35, G.dist); camera.lookAt(0, 0, 0);
    redrawOverlay();
    renderer.render(scene, camera);
  }

  return {
    scene, camera, earthGroup, earth,
    state: G,
    setProgress, setSelected, setHover, focusCountry, pickAt, project, quatForCountry,
    pointerDown, pointerMove, pointerUp, wheel, resize, render,
    redrawOverlay, countryAtLatLon,
    setVisible(v) { G.visible = v; if (v) { G.overlayDirty = true; G.idleTime = 0; G.targetQuat = null; } },
    exportQuat() { return [G.quat.x, G.quat.y, G.quat.z, G.quat.w]; },
  };
}
