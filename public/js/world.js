// world.js — v2.0.0 행성 스케일 오픈 월드: 청크 스트리밍 지면 · 구릉 · 호수/강/바다 · 생태계별 숲 · 먼 지평선 산맥 · 랜드마크 · 지도 테이블
import * as THREE from '../vendor/three.module.min.js';
import {
  COUNTRY_BY_CODE, BIOMES, TILE_WORLD, WATER_LEVEL, CAMP, BOARD, STICK_ZONE, SPAWN, CAMP_PROTECT_RADIUS, CHUNK_TILES,
} from './shared.js';
import {
  countryFeatures, heightAt, waterKindAt, tileInfo, forestCandidate, scatterCandidate, hash2, valueNoise,
} from './terrain.js';
import { WorldMapCanvas, MAP_W, MAP_H } from './map3d.js';

const MASK_MOD = 256;
const GROUND_SIZE = 290;
const GROUND_SEG = 145;
const TREE_RADIUS = 46;
const TREE_RADIUS_MOBILE = 32;
const BLADE_MAX = 9200;
const BLADE_MAX_MOBILE = 2400;
const TREE_MAX = 3200;
const TREE_MAX_MOBILE = 1300;
const PUMPED_MAX = 3000;

const FOG_BY_BIOME = {
  plains: 0xd6e8f2, forest: 0xd4e7e8, taiga: 0xd0e0e8, tundra: 0xdce7ee,
  tropical: 0xd0ebe2, savanna: 0xe9e2c6, desert: 0xf0e2c2, mountains: 0xdde2ea,
};

function cTex(w, h, draw, { repeat = null } = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  t.anisotropy = 4;
  t.userData.redraw = () => { const g2 = c.getContext('2d'); g2.clearRect(0, 0, w, h); draw(g2, w, h); t.needsUpdate = true; };
  return t;
}
function soilPatchTexture() {
  return cTex(128, 128, (g, w, h) => {
    g.fillStyle = '#6d4d32'; g.fillRect(0, 0, w, h);
    let s = 7331;
    const rnd = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
    for (let i = 0; i < 260; i++) {
      const x = rnd() * w, y = rnd() * h, r = 1 + rnd() * 3;
      g.fillStyle = rnd() < 0.5 ? 'rgba(44,30,18,0.5)' : 'rgba(140,106,72,0.5)';
      g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    g.strokeStyle = 'rgba(40,26,14,0.5)'; g.lineWidth = 2; g.strokeRect(1, 1, w - 2, h - 2);
  });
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
  });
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

// 잔디 블레이드 기하 (y 0..1)
function makeBladeGeometry() {
  const ys = [0, 0.3, 0.58, 0.82, 1.0];
  const ws = [0.04, 0.034, 0.026, 0.016, 0.0];
  const cs = [0, 0.03, 0.09, 0.17, 0.27];
  const pos = [], idx = [];
  for (let i = 0; i < ys.length; i++) pos.push(-ws[i], ys[i], cs[i], ws[i], ys[i], cs[i]);
  for (let i = 0; i < ys.length - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

const GRASS_VERT = /* glsl */`
attribute vec2 aTile;
attribute vec3 aColor;
uniform float uTime;
uniform sampler2D uPeelMask;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vColor;
varying float vFog;
void main() {
  vec3 p = position;
  vec4 ip = instanceMatrix[3];
  ivec2 tc = ivec2(int(aTile.x) & 255, int(aTile.y) & 255);
  float peeled = texelFetch(uPeelMask, tc, 0).r;
  vec4 world = modelMatrix * instanceMatrix * vec4(p, 1.0);
  if (peeled > 0.5) {
    world = vec4(ip.x, -60.0, ip.z, 1.0);
  } else {
    float ph = ip.x * 0.55 + ip.z * 0.8;
    float sway = (sin(uTime * 1.7 + ph) + 0.45 * sin(uTime * 3.2 + ph * 1.9)) * 0.11;
    world.x += sway * p.y * p.y * instanceMatrix[1][1];
    world.z += sway * 0.35 * p.y * p.y * instanceMatrix[1][1];
  }
  vec4 mv = viewMatrix * world;
  gl_Position = projectionMatrix * mv;
  vec3 c = aColor;
  vec3 tip = c * vec3(1.18, 1.13, 0.82) + vec3(0.03, 0.03, 0.0);
  vColor = mix(c * 0.48, tip, smoothstep(0.0, 1.0, p.y));
  vColor *= 0.72 + 0.32 * clamp(instanceMatrix[1][1] * 1.3, 0.0, 1.0);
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

// 지면 셰이더 (버텍스 컬러 + 박피 마스크 + 절차적 흙)
const GROUND_VERT = /* glsl */`
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
attribute vec3 color;
void main() {
  vWorld = position;
  vNormal = normal;
  vColor = color;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
const GROUND_FRAG = /* glsl */`
uniform sampler2D uPeelMask;
uniform vec3 uFogColor;
uniform vec3 uSunDir;
uniform vec3 uSoil;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uCamPos;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
void main() {
  vec3 col = vColor;
  float n1 = vnoise(vWorld.xz * 0.22);
  float n2 = vnoise(vWorld.xz * 0.85 + 13.0);
  float n3 = vnoise(vWorld.xz * 3.1 - 4.0);
  float n4 = vnoise(vec2(vWorld.x * 8.5 + vWorld.z * 2.1, vWorld.z * 3.4 - vWorld.x * 2.6));
  float n5 = vnoise(vec2(vWorld.x * 1.9 - vWorld.z * 3.3, vWorld.z * 7.2 + vWorld.x * 1.2));
  col *= 0.8 + 0.2 * n1 + 0.12 * n2 + 0.12 * (n3 - 0.5) + 0.16 * (n4 - 0.5) + 0.14 * (n5 - 0.5);
  ivec2 tc = ivec2(int(floor(vWorld.x)) & 255, int(floor(vWorld.z)) & 255);
  float peeled = texelFetch(uPeelMask, tc, 0).r;
  if (peeled > 0.5) {
    float d1 = vnoise(vWorld.xz * 1.4);
    float d2 = vnoise(vWorld.xz * 5.2 + 3.0);
    float d3 = vnoise(vWorld.xz * 17.0);
    vec3 soil = uSoil * (0.62 + 0.42 * d1 + 0.2 * d2) + vec3(0.05, 0.032, 0.018) * (d3 - 0.5);
    // 흙 고랑 결
    soil *= 0.9 + 0.12 * sin(vWorld.x * 7.0 + d1 * 5.0) * sin(vWorld.z * 6.2 + d2 * 4.0);
    col = soil;
  }
  vec3 N = normalize(vNormal);
  float ndl = max(dot(N, uSunDir), 0.0);
  float hemi = 0.64 + 0.36 * N.y;
  col *= (0.5 + 0.66 * ndl) * hemi;
  float dist = length(vWorld - uCamPos);
  float fogF = smoothstep(uFogNear, uFogFar, dist);
  col = mix(col, uFogColor, fogF);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const WATER_VERT = /* glsl */`
varying vec3 vWorld;
uniform float uTime;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  wp.y += sin(wp.x * 0.35 + uTime * 1.3) * 0.035 + sin(wp.z * 0.42 + uTime * 1.07) * 0.03;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
const WATER_FRAG = /* glsl */`
uniform float uTime;
uniform vec3 uFogColor;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform float uFogNear;
uniform float uFogFar;
varying vec3 vWorld;
void main() {
  vec2 p = vWorld.xz;
  float w1 = sin(p.x * 0.8 + uTime * 1.9) * 0.5 + sin(p.y * 1.07 - uTime * 1.5) * 0.5;
  float w2 = sin(p.x * 2.3 - p.y * 1.9 + uTime * 2.6);
  vec3 V = normalize(uCamPos - vWorld);
  float fres = pow(1.0 - max(V.y, 0.0), 2.2);
  vec3 col = mix(uDeep, uShallow, 0.35 + 0.3 * w1 * 0.5 + 0.2 * fres);
  // 반짝임 (태양 반사)
  vec3 N = normalize(vec3(w2 * 0.18, 1.0, w1 * 0.18));
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 140.0) * 1.6 + pow(max(dot(N, H), 0.0), 24.0) * 0.12;
  col += vec3(1.0, 0.96, 0.86) * spec;
  // 잔물결 하이라이트
  col += vec3(0.05, 0.06, 0.05) * smoothstep(0.82, 1.0, w2 * 0.5 + 0.5);
  float dist = length(vWorld - uCamPos);
  float fogF = smoothstep(uFogNear, uFogFar + 30.0, dist);
  col = mix(col, uFogColor, fogF);
  gl_FragColor = vec4(col, 0.86);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const SKY_VERT = `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const SKY_FRAG = `uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uBottom; uniform vec3 uSunDir; varying vec3 vDir;
  void main(){
    float h = clamp(vDir.y, -0.1, 1.0);
    vec3 col = mix(uBottom, uMid, smoothstep(0.0, 0.2, h));
    col = mix(col, uTop, smoothstep(0.18, 0.78, h));
    float sd = max(dot(normalize(vDir), uSunDir), 0.0);
    col += vec3(1.0, 0.9, 0.7) * pow(sd, 260.0) * 1.5;
    col += vec3(1.0, 0.93, 0.8) * pow(sd, 12.0) * 0.24;
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

export function createWorld(scene, { isMobile = false } = {}) {
  const SUN_DIR = new THREE.Vector3(0.42, 0.72, 0.55).normalize();
  const state = {
    country: 'KR', biomeId: 'plains', biome: BIOMES.plains, f: countryFeatures('KR'),
    fogColor: new THREE.Color(0xd6e8f2),
    chunks: new Map(),          // chunkKey -> Uint8Array(256)  (박피된 청크만)
    pumped: new Set(),          // 'ix,iz'
    tileCache: new Map(),       // 'ix,iz' -> tileInfo
    groundCenter: { x: 1e9, z: 1e9 },
    grassCenter: { x: 1e9, z: 1e9 },
    treeCenter: { x: 1e9, z: 1e9 },
    progressDirty: true,
    progressMap: new Map(),
    grassCount: 0, treeCount: 0, landmarkCount: 0,
  };

  // ---------- 하늘 · 조명 ----------
  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      uTop: { value: new THREE.Color(0x3f7fd0) }, uMid: { value: new THREE.Color(0x9ac9ee) }, uBottom: { value: new THREE.Color(0xe9f2ee) },
      uSunDir: { value: SUN_DIR.clone() },
    },
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 20), skyMat);
  sky.frustumCulled = false; scene.add(sky);

  const hemi = new THREE.HemisphereLight(0xd4ebff, 0x6f7f46, 1.02); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1d6, 2.5);
  sun.position.set(42, 72, 55); sun.castShadow = true;
  const sm = isMobile ? 1024 : 2048;
  sun.shadow.mapSize.set(sm, sm);
  sun.shadow.camera.left = -30; sun.shadow.camera.right = 30; sun.shadow.camera.top = 30; sun.shadow.camera.bottom = -30;
  sun.shadow.camera.near = 5; sun.shadow.camera.far = 220;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun); scene.add(sun.target);
  const fill = new THREE.DirectionalLight(0xbcd8ff, 0.42); fill.position.set(-30, 26, -34); scene.add(fill);

  // ---------- 박피 마스크 텍스처 (256×256, 타일 좌표 & 255) ----------
  const maskData = new Uint8Array(MASK_MOD * MASK_MOD);
  const maskTex = new THREE.DataTexture(maskData, MASK_MOD, MASK_MOD, THREE.RedFormat, THREE.UnsignedByteType);
  maskTex.minFilter = maskTex.magFilter = THREE.NearestFilter; maskTex.generateMipmaps = false; maskTex.needsUpdate = true;

  // ---------- 지면 (단일 대형 구릉 메시) ----------
  const groundGeo = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, GROUND_SEG, GROUND_SEG);
  groundGeo.rotateX(-Math.PI / 2);
  groundGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(groundGeo.attributes.position.count * 3), 3));
  const groundMat = new THREE.ShaderMaterial({
    vertexShader: GROUND_VERT, fragmentShader: GROUND_FRAG,
    uniforms: {
      uPeelMask: { value: maskTex }, uFogColor: { value: state.fogColor }, uSunDir: { value: SUN_DIR.clone() },
      uSoil: { value: new THREE.Color(0x7a5634) }, uFogNear: { value: 72 }, uFogFar: { value: 158 },
      uCamPos: { value: new THREE.Vector3() },
    },
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.frustumCulled = false; ground.receiveShadow = false; scene.add(ground);

  // ---------- 물 평면 (호수·강·바다를 지형 아래로 자동으로 채움) ----------
  const waterMat = new THREE.ShaderMaterial({
    vertexShader: WATER_VERT, fragmentShader: WATER_FRAG, transparent: true, depthWrite: false,
    uniforms: {
      uTime: { value: 0 }, uFogColor: { value: state.fogColor }, uCamPos: { value: new THREE.Vector3() }, uSunDir: { value: SUN_DIR.clone() },
      uDeep: { value: new THREE.Color(0x2a6f95) }, uShallow: { value: new THREE.Color(0x66b3c9) }, uFogNear: { value: 72 }, uFogFar: { value: 158 },
    },
  });
  const water = new THREE.Mesh(new THREE.PlaneGeometry(560, 560), waterMat);
  water.rotation.x = -Math.PI / 2; water.position.y = WATER_LEVEL; water.renderOrder = 2; water.frustumCulled = false;
  scene.add(water);

  // ---------- 펌핑된 물 자리 (흙 패치 인스턴싱) ----------
  const patchGeo = new THREE.PlaneGeometry(1.06, 1.06); patchGeo.rotateX(-Math.PI / 2);
  const patchMat = new THREE.MeshStandardMaterial({ map: soilPatchTexture(), roughness: 0.95, metalness: 0 });
  const pumpedMesh = new THREE.InstancedMesh(patchGeo, patchMat, PUMPED_MAX);
  pumpedMesh.count = 0; pumpedMesh.receiveShadow = true; pumpedMesh.frustumCulled = false; scene.add(pumpedMesh);
  const dummy = new THREE.Object3D();

  // ---------- 잔디 블레이드 (인스턴싱) ----------
  const bladeGeo = makeBladeGeometry();
  const bladeTileAttr = new THREE.InstancedBufferAttribute(new Float32Array(BLADE_MAX * 2), 2);
  const bladeColorAttr = new THREE.InstancedBufferAttribute(new Float32Array(BLADE_MAX * 3), 3);
  bladeGeo.setAttribute('aTile', bladeTileAttr);
  bladeGeo.setAttribute('aColor', bladeColorAttr);
  const grassMat = new THREE.ShaderMaterial({
    vertexShader: GRASS_VERT, fragmentShader: GRASS_FRAG,
    uniforms: {
      uTime: { value: 0 }, uPeelMask: { value: maskTex }, uFogColor: { value: state.fogColor },
      uFogNear: { value: 72 }, uFogFar: { value: 158 },
    },
  });
  const grass = new THREE.InstancedMesh(bladeGeo, grassMat, isMobile ? BLADE_MAX_MOBILE : BLADE_MAX);
  bladeTileAttr.setUsage(THREE.DynamicDrawUsage); bladeColorAttr.setUsage(THREE.DynamicDrawUsage);
  grass.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  grass.frustumCulled = false; grass.count = 0; scene.add(grass);

  // ---------- 나무 (생태계별 스타일 · 인스턴싱 · 박피 마스크로 벌목) ----------
  const treeGroup = new THREE.Group(); scene.add(treeGroup);
  let treeMeshes = [];
  function disposeTreeMeshes() {
    for (const m of treeMeshes) { treeGroup.remove(m); if (m.geometry) m.geometry.dispose(); if (m.material) m.material.dispose(); }
    treeMeshes = [];
  }
  function makeMaskedMaterial(mat) {
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uPeelMask = { value: maskTex };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 aTile;\nuniform sampler2D uPeelMask;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          ivec2 _tc = ivec2(int(aTile.x) & 255, int(aTile.y) & 255);
          float _peeled = texelFetch(uPeelMask, _tc, 0).r;
          if (_peeled > 0.5) { transformed = vec3(0.0); }`);
    };
    mat.customProgramCacheKey = () => 'peelTreeMask';
    return mat;
  }
  function buildTreeStyles() {
    disposeTreeMeshes();
    const kind = state.biome.tree;
    const cap = isMobile ? TREE_MAX_MOBILE : TREE_MAX;
    const trunkMat = makeMaskedMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }));
    const canopyMat = makeMaskedMaterial(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88 }));
    const mk = (geo, mat, capN) => {
      const g = geo;
      g.setAttribute('aTile', new THREE.InstancedBufferAttribute(new Float32Array(capN * 2), 2));
      g.attributes.aTile.setUsage(THREE.DynamicDrawUsage);
      const mesh = new THREE.InstancedMesh(g, mat, capN);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = !isMobile; mesh.receiveShadow = false; mesh.frustumCulled = false; mesh.count = 0;
      mesh.userData.cap = capN;
      treeGroup.add(mesh); treeMeshes.push(mesh);
      return mesh;
    };
    if (kind === 'cactus') {
      const bodyGeo = new THREE.CapsuleGeometry(0.26, 1.0, 6, 12);
      bodyGeo.translate(0, 0.78, 0);
      const armGeo = new THREE.CapsuleGeometry(0.13, 0.4, 5, 8);
      armGeo.translate(0, 0, 0);
      treeMeshes.push(mk(bodyGeo, trunkMat, cap));
      treeMeshes[0].userData.role = 'trunk';
      treeMeshes.push(mk(armGeo, canopyMat, cap));
      treeMeshes[1].userData.role = 'canopy';
    } else if (kind === 'pine' || kind === 'snowpine') {
      const trunkGeo = new THREE.CylinderGeometry(0.1, 0.18, 1.6, 7); trunkGeo.translate(0, 0.8, 0);
      const cone1 = new THREE.ConeGeometry(0.95, 1.9, 9); cone1.translate(0, 1.75, 0);
      const cone2 = new THREE.ConeGeometry(0.68, 1.6, 9); cone2.translate(0, 2.75, 0);
      treeMeshes.push(mk(trunkGeo, trunkMat, cap)); treeMeshes[0].userData.role = 'trunk';
      treeMeshes.push(mk(cone1, canopyMat, cap)); treeMeshes[1].userData.role = 'canopy';
      if (!isMobile) { treeMeshes.push(mk(cone2, canopyMat, cap)); treeMeshes[2].userData.role = 'canopy'; }
    } else if (kind === 'palm') {
      const trunkGeo = new THREE.CylinderGeometry(0.1, 0.2, 2.6, 8); trunkGeo.translate(0, 1.3, 0);
      const crown = new THREE.IcosahedronGeometry(0.95, 1); crown.scale(1.55, 0.55, 1.55); crown.translate(0, 2.65, 0);
      treeMeshes.push(mk(trunkGeo, trunkMat, cap)); treeMeshes[0].userData.role = 'trunk';
      treeMeshes.push(mk(crown, canopyMat, cap)); treeMeshes[1].userData.role = 'canopy';
    } else if (kind === 'acacia') {
      const trunkGeo = new THREE.CylinderGeometry(0.12, 0.22, 1.5, 7); trunkGeo.translate(0, 0.75, 0);
      const crown = new THREE.IcosahedronGeometry(1.0, 1); crown.scale(1.9, 0.5, 1.9); crown.translate(0, 1.95, 0);
      treeMeshes.push(mk(trunkGeo, trunkMat, cap)); treeMeshes[0].userData.role = 'trunk';
      treeMeshes.push(mk(crown, canopyMat, cap)); treeMeshes[1].userData.role = 'canopy';
    } else {
      // broadleaf (평원·숲·고산)
      const trunkGeo = new THREE.CylinderGeometry(0.12, 0.2, 1.5, 8); trunkGeo.translate(0, 0.75, 0);
      const crown = new THREE.IcosahedronGeometry(1.0, 1); crown.scale(1.28, 0.98, 1.28); crown.translate(0, 2.05, 0);
      treeMeshes.push(mk(trunkGeo, trunkMat, cap)); treeMeshes[0].userData.role = 'trunk';
      treeMeshes.push(mk(crown, canopyMat, cap)); treeMeshes[1].userData.role = 'canopy';
      if (!isMobile) {
        const crown2 = new THREE.IcosahedronGeometry(0.62, 1); crown2.scale(1.1, 0.9, 1.1); crown2.translate(0.32, 2.75, 0.18);
        treeMeshes.push(mk(crown2, canopyMat, cap)); treeMeshes[2].userData.role = 'canopy';
      }
    }
    // 역할별 기본 색 팔레트
    const pal = {
      broadleaf: { canopy: [0x4a8642, 0x5c9a4a, 0x3f7a3c, 0x6aa653], trunk: [0x6b4c30, 0x77543a] },
      pine: { canopy: [0x35694a, 0x2e5e44, 0x3d7350], trunk: [0x5c432e, 0x4f3826] },
      snowpine: { canopy: [0x9fb3ae, 0x8ea8a2, 0xb6c7c4], trunk: [0x5a4532, 0x4d3a2b] },
      palm: { canopy: [0x3f9655, 0x52ab63, 0x358548], trunk: [0x7a5a3a, 0x8a6844] },
      acacia: { canopy: [0x8f9a44, 0xa3ab54, 0x7f8c3e], trunk: [0x5f4630, 0x6d5038] },
      cactus: { canopy: [0x5d9257, 0x4f8250], trunk: [0x5a8f55, 0x4f8250, 0x66995c] },
    }[kind] || { canopy: [0x4a8642], trunk: [0x6b4c30] };
    for (const m of treeMeshes) m.userData.pal = m.userData.role === 'trunk' ? pal.trunk : pal.canopy;
  }

  // ---------- 멀리 지평선 산맥 (안개 너머 실루엣 · 플레이어를 따라옴) ----------
  const backdrop = new THREE.Group(); scene.add(backdrop);
  let backdropMeshes = [];
  function buildBackdrop() {
    for (const m of backdropMeshes) { backdrop.remove(m); m.geometry.dispose(); m.material.dispose(); }
    backdropMeshes = [];
    const f = state.f;
    const fogC = state.fogColor;
    const rock = new THREE.Color(state.biomeId === 'desert' ? 0xc9a574 : state.biomeId === 'tundra' ? 0xa8bcc8 : state.biomeId === 'savanna' ? 0xb0a05e : 0x76898e);
    // 3겹 능선: 가까운 산(진함) → 먼 산(옅음) 순으로 겹쳐 깊이감
    const layers = [
      { n: 16, r0: 290, r1: 420, h0: 42, h1: 92, lerp: 0.42, snow: false, op: 1 },
      { n: 18, r0: 400, r1: 560, h0: 70, h1: 150, lerp: 0.58, snow: true, op: 0.95 },
      { n: 20, r0: 560, r1: 780, h0: 110, h1: 210, lerp: 0.74, snow: true, op: 0.9 },
    ];
    let idx = 0;
    for (const L of layers) {
      const base = rock.clone().lerp(fogC, L.lerp);
      const snow = new THREE.Color(0xf4f8fb).lerp(fogC, Math.min(0.86, L.lerp + 0.18));
      const mBase = new THREE.MeshBasicMaterial({ color: base, fog: false, transparent: true, opacity: L.op });
      const mSnow = new THREE.MeshBasicMaterial({ color: snow, fog: false, transparent: true, opacity: L.op });
      for (let i = 0; i < L.n; i++) {
        idx++;
        const a = (i / L.n) * Math.PI * 2 + hash2(idx, 3, f.seed) * 0.3;
        const r = L.r0 + hash2(idx, 7, f.seed) * (L.r1 - L.r0);
        const h = L.h0 + hash2(idx, 13, f.seed) * (L.h1 - L.h0);
        const w = 65 + hash2(idx, 17, f.seed) * 115;
        const d = 55 + hash2(idx, 19, f.seed) * 70;
        const sides = 5 + (idx % 3);
        // 산등성이: 밑동이 넓고 뾰족한 능선 (원뿔 2개를 겹쳐 비대칭 실루엣)
        const peak = new THREE.Mesh(new THREE.ConeGeometry(1, 1, sides, 1), mBase);
        peak.position.set(Math.cos(a) * r, h * 0.5 - 8, Math.sin(a) * r);
        peak.scale.set(w, h, d); peak.rotation.y = hash2(idx, 23, f.seed) * 6;
        backdrop.add(peak); backdropMeshes.push(peak);
        const shoulder = new THREE.Mesh(new THREE.ConeGeometry(1, 1, sides, 1), mBase);
        shoulder.position.set(Math.cos(a + 0.045) * r, h * 0.33 - 8, Math.sin(a + 0.045) * r);
        shoulder.scale.set(w * 0.72, h * 0.66, d * 0.7); shoulder.rotation.y = peak.rotation.y + 0.4;
        backdrop.add(shoulder); backdropMeshes.push(shoulder);
        if (L.snow && h > L.h0 + (L.h1 - L.h0) * 0.35) {
          const cap = new THREE.Mesh(new THREE.ConeGeometry(1, 1, sides, 1), mSnow);
          cap.position.set(Math.cos(a) * r, h * 0.83 - 8, Math.sin(a) * r);
          cap.scale.set(w * 0.34, h * 0.3, d * 0.34); cap.rotation.y = peak.rotation.y;
          backdrop.add(cap); backdropMeshes.push(cap);
        }
      }
    }
  }

  // ---------- 구름 ----------
  const cloudGroup = new THREE.Group(); scene.add(cloudGroup);
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0, emissive: 0xc4d8ea, emissiveIntensity: 0.5, fog: false });
  const cloudGeo = new THREE.SphereGeometry(1, 12, 9);
  const clouds = [];
  {
    const f = countryFeatures('KR');
    for (let i = 0; i < 16; i++) {
      const g = new THREE.Group();
      const puffs = 4 + Math.floor(hash2(i, 3, 99) * 4);
      for (let k = 0; k < puffs; k++) {
        const m = new THREE.Mesh(cloudGeo, cloudMat);
        const pr = 7 + hash2(i, k, 55) * 9;
        m.position.set((k - puffs / 2) * 11 + (hash2(i, k, 71) - 0.5) * 8, (hash2(i, k, 73) - 0.5) * 5, (hash2(i, k, 79) - 0.5) * 10);
        m.scale.set(pr, pr * 0.5, pr * 0.82);
        g.add(m);
      }
      g.position.set((hash2(i, 11, f.seed) - 0.5) * 900, 78 + hash2(i, 13, f.seed) * 70, (hash2(i, 17, f.seed) - 0.5) * 900);
      g.scale.setScalar(1.0); cloudGroup.add(g);
      clouds.push({ g, v: 1.4 + hash2(i, 19, f.seed) * 1.8 });
    }
  }

  // ---------- 지도 테이블 게시판 ----------
  const boardGroup = new THREE.Group(); boardGroup.position.set(BOARD.x, 0, BOARD.z); boardGroup.scale.setScalar(1.2); scene.add(boardGroup);
  const mapCanvas = new WorldMapCanvas(MAP_W, MAP_H);
  const mapTexture = new THREE.CanvasTexture(mapCanvas.canvas);
  mapTexture.colorSpace = THREE.SRGBColorSpace; mapTexture.anisotropy = 8;
  let plaqueTex = null, boardParts = null;
  function buildBoard() {
    if (boardParts) { boardGroup.remove(boardParts); }
    boardParts = new THREE.Group(); boardGroup.add(boardParts);
    const woodMap = woodTexture();
    const darkWood = new THREE.MeshStandardMaterial({ map: woodMap, color: 0x9a7a55, roughness: 0.85 });
    const frameMat = new THREE.MeshStandardMaterial({ map: woodMap, color: 0xc59a66, roughness: 0.8 });
    const boardW = 3.3, boardH = 1.65, by = BOARD.boardY;
    const panel = new THREE.Mesh(new THREE.BoxGeometry(boardW + 0.16, boardH + 0.16, 0.1), darkWood);
    panel.position.set(0, by, -0.02); panel.castShadow = true; panel.receiveShadow = true; boardParts.add(panel);
    const mapMesh = new THREE.Mesh(new THREE.PlaneGeometry(boardW, boardH), new THREE.MeshStandardMaterial({ map: mapTexture, roughness: 0.7, metalness: 0 }));
    mapMesh.position.set(0, by, 0.04); boardParts.add(mapMesh);
    const fT = 0.12;
    const fTop = new THREE.Mesh(new THREE.BoxGeometry(boardW + fT * 2 + 0.1, fT, 0.15), frameMat); fTop.position.set(0, by + boardH / 2 + fT / 2, 0.01); boardParts.add(fTop);
    const fBot = fTop.clone(); fBot.position.y = by - boardH / 2 - fT / 2; boardParts.add(fBot);
    const fL = new THREE.Mesh(new THREE.BoxGeometry(fT, boardH + fT * 2, 0.15), frameMat); fL.position.set(-boardW / 2 - fT / 2, by, 0.01); boardParts.add(fL);
    const fR = fL.clone(); fR.position.x = boardW / 2 + fT / 2; boardParts.add(fR);
    [fTop, fBot, fL, fR].forEach((m) => { m.castShadow = true; m.receiveShadow = true; });
    const legGeo = new THREE.BoxGeometry(0.15, 2.7, 0.15);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, frameMat);
      leg.position.set(sx * (boardW / 2 - 0.05), 1.24, sz * 0.34); leg.rotation.x = sz * 0.2; leg.rotation.z = -sx * 0.03;
      leg.castShadow = true; boardParts.add(leg);
    }
    const barGeo = new THREE.BoxGeometry(boardW - 0.05, 0.11, 0.11);
    for (const [y, z] of [[0.55, 0.38], [0.55, -0.38], [2.08, 0.1], [2.08, -0.1]]) {
      const bar = new THREE.Mesh(barGeo, frameMat); bar.position.set(0, y, z); bar.castShadow = true; boardParts.add(bar);
    }
    plaqueTex = plaqueTexture('세계 지도');
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.36, 0.09), new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.8 }));
    plaque.position.set(0, by + boardH / 2 + 0.38, 0.02); plaque.castShadow = true; boardParts.add(plaque);
    // 잔디 롤 바구니
    const crate = new THREE.Group(); crate.position.set(-2.25, 0, 0.6); boardParts.add(crate);
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.52, 0.64), new THREE.MeshStandardMaterial({ map: woodMap, color: 0xb08a5c, roughness: 0.9 }));
    box.position.y = 0.26; box.castShadow = true; box.receiveShadow = true; crate.add(box);
    for (let i = 0; i < 4; i++) {
      const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.7, 12), new THREE.MeshStandardMaterial({ color: i % 2 ? 0x5da046 : 0x4c8c3a, roughness: 0.85 }));
      roll.rotation.z = Math.PI / 2; roll.position.set(0, 0.6 + (i % 2) * 0.14, -0.18 + i * 0.12); roll.castShadow = true; crate.add(roll);
    }
    // 깃발 장식
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 2.2, 8), new THREE.MeshStandardMaterial({ color: 0x6b4c30, roughness: 0.8 }));
    pole.position.set(boardW / 2 + 0.25, by + boardH / 2 + 0.2, 0); boardParts.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.36), new THREE.MeshStandardMaterial({ color: 0x3f7d4a, roughness: 0.8, side: THREE.DoubleSide }));
    flag.position.set(boardW / 2 + 0.25 + 0.34, by + boardH / 2 + 1.1, 0); boardParts.add(flag);
  }
  buildBoard();
  const zoneMat = new THREE.MeshBasicMaterial({ color: 0xffdf7a, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const zoneRing = new THREE.Mesh(new THREE.RingGeometry(1.9, 2.15, 40, 1, -0.9, 1.8), zoneMat);
  zoneRing.rotation.x = -Math.PI / 2; zoneRing.rotation.z = Math.PI / 2; zoneRing.position.set(BOARD.x, 0.05, BOARD.z + 1.6);
  scene.add(zoneRing);
  const boardAnchor = new THREE.Vector3(BOARD.x, BOARD.boardY * 1.2, BOARD.z + 0.12);

  // ---------- 홈 캠프 소품 ----------
  const campGroup = new THREE.Group(); scene.add(campGroup);
  let campBuilt = false;
  function buildCamp() {
    if (campBuilt) return; campBuilt = true;
    const woodMap = woodTexture();
    const mWood = new THREE.MeshStandardMaterial({ map: woodMap, color: 0xba8f5e, roughness: 0.85 });
    const mDarkWood = new THREE.MeshStandardMaterial({ map: woodMap, color: 0x7a5a3a, roughness: 0.85 });
    const y0 = 1.25;
    // 짐수레 & 상자들
    const crate1 = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.6, 0.8), mWood); crate1.position.set(-3.0, y0 + 0.3, -2.2); crate1.rotation.y = 0.3; crate1.castShadow = true; crate1.receiveShadow = true; campGroup.add(crate1);
    const crate2 = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.5, 0.55), mWood); crate2.position.set(-3.35, y0 + 0.85, -2.05); crate2.rotation.y = -0.2; crate2.castShadow = true; campGroup.add(crate2);
    const crate3 = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.55, 0.7), mWood); crate3.position.set(3.2, y0 + 0.27, -1.6); crate3.rotation.y = 0.5; crate3.castShadow = true; campGroup.add(crate3);
    // 횃불 기둥 2개 (길 안내)
    for (const [lx, lz] of [[-2.7, -4.4], [2.7, -4.4]]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.7, 8), mDarkWood); post.position.set(lx, y0 + 0.85, lz); post.castShadow = true; campGroup.add(post);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 10), new THREE.MeshStandardMaterial({ color: 0xffe9a8, emissive: 0xffc14a, emissiveIntensity: 0.9, roughness: 0.4 }));
      lamp.position.set(lx, y0 + 1.78, lz); campGroup.add(lamp);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.16, 8), mDarkWood); cap.position.set(lx, y0 + 1.95, lz); campGroup.add(cap);
    }
    // 작은 꽃밭 (디테일)
    const flowerCols = [0xe8a7b8, 0xf2d774, 0xd9a0e8, 0xf4f0e6];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const fx = Math.cos(a) * 4.3 + 0.3, fz = Math.sin(a) * 3.2 - 4.0;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.28, 5), new THREE.MeshStandardMaterial({ color: 0x4f8a42, roughness: 0.8 }));
      stem.position.set(fx, y0 + 0.14, fz); campGroup.add(stem);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.07, 8, 6), new THREE.MeshStandardMaterial({ color: flowerCols[i % 4], roughness: 0.6 }));
      head.position.set(fx, y0 + 0.3, fz); campGroup.add(head);
    }
  }

  // ---------- 랜드마크 (먼 곳의 거대 지형물) ----------
  const landmarkGroup = new THREE.Group(); scene.add(landmarkGroup);
  function clearLandmarks() {
    while (landmarkGroup.children.length) { const c = landmarkGroup.children.pop(); landmarkGroup.remove(c); }
  }
  function buildLandmarks() {
    clearLandmarks();
    const f = state.f, seed = f.seed;
    const rnd = (k) => hash2(k, 71, seed);
    const yAt = (x, z) => heightAt(state.country, x, z);
    const mRock = new THREE.MeshStandardMaterial({ color: state.biomeId === 'desert' ? 0xc89c66 : state.biomeId === 'tundra' ? 0x97a7b3 : 0x8a8b86, roughness: 0.95, flatShading: true });
    const mSnow = new THREE.MeshStandardMaterial({ color: 0xf0f5f8, roughness: 0.8, flatShading: true });
    const mWood = new THREE.MeshStandardMaterial({ color: 0x8a6238, roughness: 0.85 });
    const mWoodL = new THREE.MeshStandardMaterial({ color: 0xc6a06a, roughness: 0.8 });
    const mLeaf = new THREE.MeshStandardMaterial({ color: state.biomeId === 'desert' ? 0x5d9257 : 0x3f8545, roughness: 0.9, flatShading: true });
    const mLeafDark = new THREE.MeshStandardMaterial({ color: 0x2f6e42, roughness: 0.9, flatShading: true });
    const mRoof = new THREE.MeshStandardMaterial({ color: 0xa84a34, roughness: 0.8 });
    const addL = (m, x, y, z) => { m.position.set(x, y, z); m.castShadow = false; landmarkGroup.add(m); return m; };
    const ang0 = rnd(1) * Math.PI * 2;
    // 1) 안내 탑 (등대/망루) — 78m
    {
      const a = ang0; const d = 82; const x = CAMP.x + Math.cos(a) * d, z = CAMP.z + Math.sin(a) * d; const y = yAt(x, z);
      const g = new THREE.Group(); g.position.set(x, y, z); landmarkGroup.add(g);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, 13, 0.35), mWood); leg.position.set(sx * 1.7, 6.5, sz * 1.7); leg.rotation.set(sz * 0.08, 0, -sx * 0.08); g.add(leg);
      }
      for (const yy of [4, 8, 11.5]) { const p = new THREE.Mesh(new THREE.BoxGeometry(3.8 - yy * 0.12, 0.3, 3.8 - yy * 0.12), mWoodL); p.position.y = yy; g.add(p); }
      const house = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.2, 2.6), mWoodL); house.position.y = 12.4; g.add(house);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.4, 1.8, 4), mRoof); roof.position.y = 14.4; roof.rotation.y = Math.PI / 4; g.add(roof);
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 1.6, 6), mWood); beacon.position.y = 16.1; g.add(beacon);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 1.0), new THREE.MeshStandardMaterial({ color: 0xd97a35, roughness: 0.8, side: THREE.DoubleSide })); flag.position.set(0.95, 16.4, 0); g.add(flag);
      state.landmarkCount++;
    }
    // 2) 생태계 대표 거대 랜드마크 — 110~150m
    {
      const a = ang0 + Math.PI * 0.68; const d = 118; const x = CAMP.x + Math.cos(a) * d, z = CAMP.z + Math.sin(a) * d; const y = yAt(x, z);
      const g = new THREE.Group(); g.position.set(x, y, z); landmarkGroup.add(g);
      if (state.biomeId === 'desert' || state.biomeId === 'savanna') {
        // 거대 메사 바위
        const base = new THREE.Mesh(new THREE.CylinderGeometry(13, 20, 26, 9), mRock); base.position.y = 13; g.add(base);
        const top = new THREE.Mesh(new THREE.CylinderGeometry(9, 12, 7, 9), mRock); top.position.y = 29; g.add(top);
        const arch = new THREE.Mesh(new THREE.TorusGeometry(11, 3.6, 8, 14, Math.PI), mRock); arch.position.set(26, 0, 8); arch.rotation.y = 0.6; g.add(arch);
      } else if (state.biomeId === 'mountains' || state.biomeId === 'tundra') {
        // 거대 설산 봉우리 2개
        const p1 = new THREE.Mesh(new THREE.ConeGeometry(26, 54, 7), mRock); p1.position.y = 27; g.add(p1);
        const c1 = new THREE.Mesh(new THREE.ConeGeometry(10.5, 17, 7), mSnow); c1.position.y = 45.5; g.add(c1);
        const p2 = new THREE.Mesh(new THREE.ConeGeometry(18, 36, 6), mRock); p2.position.set(32, 18, -14); g.add(p2);
        const c2 = new THREE.Mesh(new THREE.ConeGeometry(7, 12, 6), mSnow); c2.position.set(32, 30, -14); g.add(c2);
      } else if (state.biomeId === 'tropical') {
        // 거대 열대 나무
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 4.2, 26, 10), mWood); trunk.position.y = 13; g.add(trunk);
        for (let i = 0; i < 5; i++) {
          const a2 = (i / 5) * Math.PI * 2;
          const blob = new THREE.Mesh(new THREE.IcosahedronGeometry(9.5 - (i % 2) * 2, 1), i % 2 ? mLeaf : mLeafDark);
          blob.position.set(Math.cos(a2) * 8.5, 30 + (i % 3) * 3, Math.sin(a2) * 8.5); blob.scale.y = 0.72; g.add(blob);
        }
        const top = new THREE.Mesh(new THREE.IcosahedronGeometry(8, 1), mLeaf); top.position.y = 35; top.scale.y = 0.8; g.add(top);
      } else maybe_giant_pine: {
        // 거대 침엽수 (숲·평원·침엽수림)
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 2.6, 24, 10), mWood); trunk.position.y = 12; g.add(trunk);
        for (const [yy, r, hh] of [[20, 10, 14], [29, 8, 12], [37, 5.5, 11]]) {
          const cone = new THREE.Mesh(new THREE.ConeGeometry(r, hh, 10), mLeafDark); cone.position.y = yy; g.add(cone);
        }
      }
      state.landmarkCount++;
    }
    // 3) 바위/고인돌 군락 — 반대편 96m
    {
      const a = ang0 + Math.PI * 1.32; const d = 96; const x = CAMP.x + Math.cos(a) * d, z = CAMP.z + Math.sin(a) * d; const y = yAt(x, z);
      const g = new THREE.Group(); g.position.set(x, y, z); landmarkGroup.add(g);
      for (let i = 0; i < 5; i++) {
        const a2 = i * 1.37;
        const stone = new THREE.Mesh(new THREE.BoxGeometry(1.8 + (i % 2) * 1.4, 5 + (i % 3) * 2.2, 1.4), mRock);
        stone.position.set(Math.cos(a2) * 5.5, 2.6 + (i % 3) * 0.9, Math.sin(a2) * 5.5); stone.rotation.set(0.08 * (i % 3) - 0.08, a2, 0.1 * ((i + 1) % 3) - 0.1); g.add(stone);
      }
      const lintel = new THREE.Mesh(new THREE.BoxGeometry(7, 0.9, 2.0), mRock); lintel.position.set(0, 6.6, -1.2); lintel.rotation.y = 0.5; g.add(lintel);
      state.landmarkCount++;
    }
    // 4) 작은 오두막 — 64m (방향 감각용)
    {
      const a = ang0 + Math.PI * 0.38; const d = 66; const x = CAMP.x + Math.cos(a) * d, z = CAMP.z + Math.sin(a) * d; const y = yAt(x, z);
      const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = a + 1.2; landmarkGroup.add(g);
      const walls = new THREE.Mesh(new THREE.BoxGeometry(5.2, 3.2, 4.2), mWoodL); walls.position.y = 1.6; g.add(walls);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(4.6, 2.6, 4), mRoof); roof.position.y = 4.5; roof.rotation.y = Math.PI / 4; g.add(roof);
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.2, 2.0, 0.15), mWood); door.position.set(0, 1.0, 2.12); g.add(door);
      const chim = new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.9, 0.8), mRock); chim.position.set(1.6, 4.8, -0.8); g.add(chim);
      state.landmarkCount++;
    }
  }

  // ---------- 타일 캐시 & 청크 상태 ----------
  function getTile(ix, iz) {
    const k = ix + ',' + iz;
    let ti = state.tileCache.get(k);
    if (!ti) { ti = tileInfo(state.country, ix, iz); state.tileCache.set(k, ti); }
    return ti;
  }
  function rememberTile(ix, iz, ti) { state.tileCache.set(ix + ',' + iz, ti); }
  function chunkOf(cx, cz) { return state.chunks.get(cx + ',' + cz) || null; }
  function isTilePeeled(ix, iz) {
    const cx = Math.floor(ix / CHUNK_TILES), cz = Math.floor(iz / CHUNK_TILES);
    const m = chunkOf(cx, cz); if (!m) return false;
    const li = (iz - cz * CHUNK_TILES) * CHUNK_TILES + (ix - cx * CHUNK_TILES);
    return m[li] === 1;
  }
  function setTexel(ix, iz, on = true) {
    const idx = ((iz & 255) + 256) % 256 * MASK_MOD + (((ix & 255) + 256) % 256);
    const v = on ? 255 : 0;
    if (maskData[idx] !== v) { maskData[idx] = v; maskTex.needsUpdate = true; }
  }
  function pumpedKey(ix, iz) { return ix + ',' + iz; }
  function addPumpedPatch(ix, iz) {
    const k = pumpedKey(ix, iz);
    if (state.pumped.has(k)) return;
    if (state.pumped.size >= PUMPED_MAX) return;
    state.pumped.add(k);
    dummy.position.set(ix + 0.5, WATER_LEVEL + 0.24, iz + 0.5);
    dummy.rotation.set(0, 0, 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
    pumpedMesh.setMatrixAt(state.pumped.size - 1, dummy.matrix);
    pumpedMesh.count = state.pumped.size;
    pumpedMesh.instanceMatrix.needsUpdate = true;
  }
  function markTilePeeled(ix, iz, emit = true) {
    const cx = Math.floor(ix / CHUNK_TILES), cz = Math.floor(iz / CHUNK_TILES);
    const key = cx + ',' + cz;
    let m = state.chunks.get(key);
    if (!m) { m = new Uint8Array(256); state.chunks.set(key, m); }
    const li = (iz - cz * CHUNK_TILES) * CHUNK_TILES + (ix - cx * CHUNK_TILES);
    m[li] = 1;
    setTexel(ix, iz, true);
    if (emit) {
      const ti = getTile(ix, iz);
      if (ti.water) addPumpedPatch(ix, iz);
    }
    return { cx, cz, li };
  }
  function applyChunkMask(cx, cz, maskU8) {
    const key = cx + ',' + cz;
    state.chunks.set(key, maskU8);
    for (let li = 0; li < 256; li++) {
      if (!maskU8[li]) continue;
      const ix = cx * CHUNK_TILES + (li % CHUNK_TILES), iz = cz * CHUNK_TILES + Math.floor(li / CHUNK_TILES);
      setTexel(ix, iz, true);
      const ti = getTile(ix, iz);
      if (ti.water) addPumpedPatch(ix, iz);
    }
  }

  // ---------- 지면 빌드 ----------
  const grassCol = new THREE.Color();
  const cGrass = new THREE.Color(), cGrass2 = new THREE.Color(), cSand = new THREE.Color(0xdccb9c), cUnder = new THREE.Color(0x3d5d5e), cRock = new THREE.Color(0x8f8d86), cSoilHint = new THREE.Color();
  function rebuildGround(px, pz, force = false) {
    const snap = 8;
    const gx = Math.round(px / snap) * snap, gz = Math.round(pz / snap) * snap;
    if (!force && Math.abs(gx - state.groundCenter.x) < 1 && Math.abs(gz - state.groundCenter.z) < 1) return;
    state.groundCenter.x = gx; state.groundCenter.z = gz;
    const pos = groundGeo.attributes.position;
    const col = groundGeo.attributes.color;
    const count = pos.count;
    const country = state.country, f = state.f;
    const b = state.biome;
    cGrass.set(b.grass); cGrass2.set(b.grass2); cSoilHint.set(b.soil);
    const half = GROUND_SIZE / 2;
    for (let i = 0; i < count; i++) {
      const lx = pos.getX(i), lz = pos.getZ(i);
      const wx = gx + lx, wz = gz + lz;
      const h = heightAt(country, wx, wz);
      pos.setY(i, h);
      // 버텍스 색
      const n = valueNoise(wx * 0.06, wz * 0.06, f.seed + 5);
      const n2 = valueNoise(wx * 0.21, wz * 0.21, f.seed + 9);
      grassCol.copy(cGrass).lerp(cGrass2, Math.min(1, Math.max(0, n * 0.8 + n2 * 0.35 - 0.1)));
      if (h < 0.55) {
        const k = Math.min(1, Math.max(0, h / 0.55));
        grassCol.lerp(cSand, (1 - k) * 0.8);
      }
      if (h < WATER_LEVEL) grassCol.lerp(cUnder, Math.min(1, (WATER_LEVEL - h) / 1.0));
      if (h > 5.2) grassCol.lerp(cRock, Math.min(0.7, (h - 5.2) / 3.5));
      // 지도 테이블 주변은 진한 잔디색으로 살짝 구분
      const dc = Math.hypot(wx - CAMP.x, wz - CAMP.z);
      if (dc < 11) grassCol.lerp(cGrass2, 0.18);
      col.setXYZ(i, grassCol.r, grassCol.g, grassCol.b);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
    groundGeo.computeVertexNormals();
    groundGeo.attributes.normal.needsUpdate = true;
  }

  // ---------- 잔디 블레이드 빌드 ----------
  const cBaseA = new THREE.Color(), cBaseB = new THREE.Color(), cBaseC = new THREE.Color(), tmpC = new THREE.Color();
  function rebuildGrass(px, pz, force = false) {
    const snap = 2;
    const gx = Math.round(px / snap) * snap, gz = Math.round(pz / snap) * snap;
    if (!force && Math.abs(gx - state.grassCenter.x) < 0.5 && Math.abs(gz - state.grassCenter.z) < 0.5) return;
    state.grassCenter.x = gx; state.grassCenter.z = gz;
    const cap = isMobile ? BLADE_MAX_MOBILE : BLADE_MAX;
    const half = isMobile ? 14 : 22;
    const b = state.biome;
    cBaseA.set(b.grass).multiplyScalar(0.8); cBaseB.set(b.grass2); cBaseC.set(b.grass).lerp(new THREE.Color(0xc9c47a), state.biomeId === 'desert' ? 0.35 : 0.12);
    let n = 0;
    const seed = state.f.seed;
    for (let iz = Math.floor(gz - half); iz <= gz + half && n < cap; iz++) {
      for (let ix = Math.floor(gx - half); ix <= gx + half && n < cap; ix++) {
        const d = Math.hypot(ix + 0.5 - px, iz + 0.5 - pz);
        if (d > half) continue;
        const ti = getTile(ix, iz);
        if (ti.water || ti.h < WATER_LEVEL) continue;
        if (isTilePeeled(ix, iz)) continue;
        const perTile = isMobile ? (d < 7 ? 3 : d < 14 ? 1 : 0) : (d < 9 ? 8 : d < 16 ? 4 : d < 26 ? 2 : 0);
        if (perTile === 0) continue;
        for (let k = 0; k < perTile && n < cap; k++) {
          const h1 = hash2(ix * 3 + k, iz * 5 + k, seed + 60), h2 = hash2(ix * 7 + k, iz * 3 + k, seed + 61);
          const wx = ix + 0.08 + h1 * 0.84, wz = iz + 0.08 + h2 * 0.84;
          const h = heightAt(state.country, wx, wz);
          if (h < WATER_LEVEL + 0.34) continue; // 물·모래톱에는 잔디가 자라지 않게
          const sy = 0.22 + hash2(ix + k, iz - k, seed + 63) * 0.3;
          const sxz = 0.7 + h1 * 0.55;
          dummy.position.set(wx, h - 0.02, wz);
          dummy.rotation.set((h2 - 0.5) * 0.16, h1 * 6.283, (h1 - 0.5) * 0.16);
          dummy.scale.set(sxz, sy, sxz);
          dummy.updateMatrix();
          grass.setMatrixAt(n, dummy.matrix);
          bladeTileAttr.setXY(n, ix, iz);
          const t = hash2(ix * 11 + k, iz * 13 + k, seed + 67);
          if (t < 0.45) tmpC.copy(cBaseA).lerp(cBaseB, h2 * 0.6);
          else if (t < 0.85) tmpC.copy(cBaseB).lerp(cBaseC, h1 * 0.55);
          else tmpC.copy(cBaseA).multiplyScalar(0.84);
          tmpC.multiplyScalar(0.82 + h2 * 0.3);
          bladeColorAttr.setXYZ(n, tmpC.r, tmpC.g, tmpC.b);
          n++;
        }
      }
    }
    grass.count = n; state.grassCount = n;
    grass.instanceMatrix.needsUpdate = true; bladeTileAttr.needsUpdate = true; bladeColorAttr.needsUpdate = true;
  }

  // ---------- 나무 빌드 ----------
  function rebuildTrees(px, pz, force = false) {
    const snap = 10;
    const gx = Math.round(px / snap) * snap, gz = Math.round(pz / snap) * snap;
    if (!force && Math.abs(gx - state.treeCenter.x) < 1 && Math.abs(gz - state.treeCenter.z) < 1 && treeMeshes.length) return;
    state.treeCenter.x = gx; state.treeCenter.z = gz;
    if (!treeMeshes.length) buildTreeStyles();
    const cap = isMobile ? TREE_MAX_MOBILE : TREE_MAX;
    const rad = isMobile ? TREE_RADIUS_MOBILE : TREE_RADIUS;
    const counts = treeMeshes.map(() => 0);
    const seed = state.f.seed;
    const kind = state.biome.tree;
    let total = 0;
    const forMeshes = (ix, iz, x, y, z, scale, rot, colIdx, lift) => {
      for (let mi = 0; mi < treeMeshes.length; mi++) {
        const mesh = treeMeshes[mi];
        const idx = counts[mi];
        if (idx >= mesh.userData.cap) continue;
        const isCanopy = mesh.userData.role === 'canopy';
        if (kind === 'cactus' && mi === 1) {
          // 선인장 팔: 본체 옆으로 살짝
          dummy.position.set(x + 0.34 * (colIdx % 2 ? 1 : -1) * scale, y + 0.9 * scale, z);
          dummy.rotation.set(0, rot, colIdx % 2 ? 0.5 : -0.5);
          dummy.scale.set(scale * 0.9, scale * 0.9, scale * 0.9);
        } else {
          dummy.position.set(x, y + (lift || 0), z);
          dummy.rotation.set(0, rot, 0);
          dummy.scale.set(scale * (isCanopy ? 1 : 0.95), scale * (isCanopy && (kind === 'pine' || kind === 'snowpine') ? 1.05 : 1), scale * (isCanopy ? 1 : 0.95));
        }
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
        const attr = mesh.geometry.attributes.aTile;
        // 모든 메시의 aTile 은 geometry(공유 아님) 단위 — buildTreeStyles 에서 메시별 geo 를 따로 만들었음
        attr.setXY(idx, ix, iz);
        const pal = mesh.userData.pal || [0x4a8642];
        tmpC.setHex(pal[(colIdx + mi) % pal.length]).multiplyScalar(0.86 + hash2(ix + mi, iz, seed + 83) * 0.3);
        mesh.setColorAt(idx, tmpC);
        counts[mi] = idx + 1;
      }
      total++;
    };
    outer: for (let iz = Math.floor(gz - rad); iz <= gz + rad; iz++) {
      for (let ix = Math.floor(gx - rad); ix <= gx + rad; ix++) {
        const d = Math.hypot(ix + 0.5 - px, iz + 0.5 - pz);
        if (d > rad) continue;
        if (total >= cap) break outer;
        const fc = forestCandidate(state.country, ix, iz);
        const sc = !fc && scatterCandidate(state.country, ix, iz);
        if (!fc && !sc) continue;
        const ti = getTile(ix, iz);
        if (ti.water || ti.h < WATER_LEVEL + 0.1) continue;
        if (isTilePeeled(ix, iz)) continue;
        if (fc && ti.forest) {
          const n = 1 + (hash2(ix, iz, seed + 71) > 0.55 ? 1 : 0);
          for (let k = 0; k < n; k++) {
            const h1 = hash2(ix * 5 + k, iz * 7 + k, seed + 73), h2 = hash2(ix * 3 + k, iz * 9 + k, seed + 75);
            const x = ix + 0.18 + h1 * 0.64, z = iz + 0.18 + h2 * 0.64;
            const y = heightAt(state.country, x, z);
            const scale = 0.72 + hash2(ix + k, iz - k, seed + 77) * 0.62;
            forMeshes(ix, iz, x, y, z, scale, h1 * 6.283, (ix + iz + k) % 3, 0);
          }
        } else if (sc) {
          const h1 = hash2(ix * 5, iz * 7, seed + 73), h2 = hash2(ix * 3, iz * 9, seed + 75);
          const x = ix + 0.3 + h1 * 0.4, z = iz + 0.3 + h2 * 0.4;
          const y = heightAt(state.country, x, z);
          forMeshes(ix, iz, x, y, z, 0.55 + h2 * 0.35, h1 * 6.283, ix % 3, 0);
        }
      }
    }
    for (let mi = 0; mi < treeMeshes.length; mi++) {
      const mesh = treeMeshes[mi];
      mesh.count = counts[mi];
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.geometry.attributes.aTile) mesh.geometry.attributes.aTile.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    state.treeCount = total;
  }

  // ---------- 국가 전환 ----------
  function setCountry(code) {
    const c = COUNTRY_BY_CODE[code] || COUNTRY_BY_CODE.KR;
    state.country = c.code; state.biomeId = c.biome; state.biome = BIOMES[c.biome] || BIOMES.plains;
    state.f = countryFeatures(c.code);
    state.fogColor.set(FOG_BY_BIOME[c.biome] || 0xd6e8f2);
    // 하늘·물·지면 색
    const desert = c.biome === 'desert', tundra = c.biome === 'tundra', trop = c.biome === 'tropical', sav = c.biome === 'savanna', mtn = c.biome === 'mountains', taiga = c.biome === 'taiga' || c.biome === 'forest';
    skyMat.uniforms.uTop.value.set(desert ? 0x4b86c9 : 0x3f7fd0);
    skyMat.uniforms.uMid.value.set(desert ? 0xbcd1e2 : trop ? 0x9ed5ea : 0x9ac9ee);
    skyMat.uniforms.uBottom.value.set(desert ? 0xf3e3c4 : tundra ? 0xe6edf2 : 0xe9f2ee);
    groundMat.uniforms.uSoil.value.set(new THREE.Color(state.biome.soil).multiplyScalar(0.95));
    waterMat.uniforms.uDeep.value.set(desert ? 0x2a6c8f : trop ? 0x25858f : tundra ? 0x2f6f8f : 0x2a6f95);
    waterMat.uniforms.uShallow.value.set(desert ? 0x6fb8c4 : trop ? 0x62c9bd : tundra ? 0x8fbdd4 : 0x66b3c9);
    // 청크/마스크 초기화
    state.chunks.clear(); state.pumped.clear(); state.tileCache.clear();
    maskData.fill(0); maskTex.needsUpdate = true;
    pumpedMesh.count = 0; pumpedMesh.instanceMatrix.needsUpdate = true;
    state.groundCenter.x = 1e9; state.grassCenter.x = 1e9; state.treeCenter.x = 1e9;
    buildTreeStyles();
    buildBackdrop();
    buildLandmarks();
    buildCamp();
    buildBoard();
    state.progressDirty = true;
  }

  // ---------- 지도 테이블 캔버스 갱신 ----------
  let lastProgressUpdate = 0;
  function setProgressMap(map) { state.progressMap = map; state.progressDirty = true; }
  function updateBoardTexture(force = false) {
    const now = performance.now();
    if (!force && (!state.progressDirty || now - lastProgressUpdate < 450)) return;
    lastProgressUpdate = now; state.progressDirty = false;
    const changed = mapCanvas.setProgress(state.progressMap, force);
    if (changed || force) mapTexture.needsUpdate = true;
  }

  // ---------- 이동 충돌 · 높이 ----------
  function isWaterBlocked(x, z) {
    const ix = Math.floor(x / TILE_WORLD), iz = Math.floor(z / TILE_WORLD);
    const ti = getTile(ix, iz);
    if (!ti.water) return false;
    return !isTilePeeled(ix, iz); // 펌핑된 물 자리는 걸어갈 수 있음
  }
  function groundHeightAt(x, z) {
    const ix = Math.floor(x / TILE_WORLD), iz = Math.floor(z / TILE_WORLD);
    if (isTilePeeled(ix, iz)) {
      const ti = getTile(ix, iz);
      if (ti.water) return WATER_LEVEL + 0.24;
    }
    return heightAt(state.country, x, z);
  }

  // ---------- 매 프레임 갱신 ----------
  let zoneNear = 0;
  function update(dt, t, { player = null, camera = null, nearBoard = 0 } = {}) {
    grassMat.uniforms.uTime.value = t;
    waterMat.uniforms.uTime.value = t;
    if (camera) { groundMat.uniforms.uCamPos.value.copy(camera.position); waterMat.uniforms.uCamPos.value.copy(camera.position); }
    if (player) {
      rebuildGround(player.x, player.z);
      rebuildGrass(player.x, player.z);
      rebuildTrees(player.x, player.z);
      sky.position.set(player.x, 0, player.z);
      backdrop.position.set(player.x, 0, player.z);
      cloudGroup.position.set(player.x, 0, player.z);
      water.position.x = Math.round(player.x / 16) * 16; water.position.z = Math.round(player.z / 16) * 16;
      sun.position.set(player.x + SUN_DIR.x * 90, SUN_DIR.y * 90, player.z + SUN_DIR.z * 90);
      sun.target.position.set(player.x, 0, player.z);
      sun.target.updateMatrixWorld();
    }
    for (const c of clouds) { c.g.position.x += c.v * dt; if (c.g.position.x > 520) c.g.position.x = -520; }
    zoneNear += (nearBoard - zoneNear) * Math.min(1, dt * 8);
    zoneMat.opacity = zoneNear * (0.45 + Math.sin(t * 4) * 0.16);
    zoneRing.scale.setScalar(1 + Math.sin(t * 3) * 0.02);
    updateBoardTexture();
  }

  function stats() {
    return {
      country: state.country, biome: state.biomeId, fence: false, terrain: true,
      grassCount: state.grassCount, treeCount: state.treeCount, pumpedCount: state.pumped.size,
      chunks: state.chunks.size, landmarks: state.landmarkCount,
      groundCenter: { ...state.groundCenter }, grassCenter: { ...state.grassCenter }, treeCenter: { ...state.treeCenter },
    };
  }
  function refreshTextures() {
    maskTex.needsUpdate = true; mapTexture.needsUpdate = true;
  }

  setCountry('KR');

  return {
    mapCanvas, mapTexture, boardGroup, boardAnchor,
    setCountry, setProgressMap, updateBoardTexture, markTilePeeled, applyChunkMask,
    isTilePeeled, isWaterBlocked, groundHeightAt, getTile, stats, refreshTextures, update,
    state,
  };
}
