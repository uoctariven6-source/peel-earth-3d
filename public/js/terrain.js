// terrain.js — 행성 로컬 월드의 결정적 지형 생성 (서버·클라이언트·테스트 공용, 순수 JS)
// 나라(국가 코드)마다 고정된 씨앗으로 언덕·호수·강·바다(해안선)·숲을 만든다.
// 좌표: 로컬 미터(wx, wz). 타일 1칸 = 1 m. 원점 근처(캠프·지도 테이블)는 평평한 잔디 언덕.
import {
  COUNTRY_BY_CODE, BIOMES, TILE_WORLD, WATER_LEVEL, CAMP, CAMP_PROTECT_RADIUS,
  WORLD_LIMIT, isProtectedTile, tileCenter,
} from './shared.js';

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function hash2(ix, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) + Math.imul(iz | 0, 668265263) + Math.imul(seed | 0, 144665);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function smooth(t) { return t * t * (3 - 2 * t); }
export function valueNoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  const u = smooth(fx), v = smooth(fz);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
export function fbm(x, z, seed, oct = 3) {
  let amp = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) { sum += valueNoise(x * f, z * f, seed + i * 101) * amp; norm += amp; amp *= 0.5; f *= 2.03; }
  return sum / norm;
}

const featureCache = new Map();
/** 나라별 고정 지형 특징 (호수·숲 군락·해안선 방향) */
export function countryFeatures(code) {
  let f = featureCache.get(code);
  if (f) return f;
  const c = COUNTRY_BY_CODE[code] || COUNTRY_BY_CODE.KR;
  const biome = BIOMES[c.biome] || BIOMES.plains;
  const seed = hashStr(c.code) & 0x7fffffff;
  const rnd = (k) => hash2(k, seed & 0xffff, seed >> 8);
  // 호수: 캠프에서 30~44m 떨어진 방향, 반지름 9~15m
  const lakeAng = rnd(1) * Math.PI * 2;
  const lakeDist = 30 + rnd(2) * 12;
  const lake = { x: CAMP.x + Math.cos(lakeAng) * lakeDist, z: CAMP.z + Math.sin(lakeAng) * lakeDist, r: 9 + rnd(3) * 6 };
  // 숲 군락: 호수 반대편 26~40m, 반지름 14~20m
  const forestAng = lakeAng + Math.PI * (0.75 + rnd(4) * 0.5);
  const forestDist = 27 + rnd(5) * 12;
  const forestPatch = { x: CAMP.x + Math.cos(forestAng) * forestDist, z: CAMP.z + Math.sin(forestAng) * forestDist, r: 14 + rnd(6) * 6 };
  // 해안선: 캠프에서 shoreDist(m) 방향으로 바다
  const shoreAng = rnd(7) * Math.PI * 2;
  const shore = { dx: Math.cos(shoreAng), dz: Math.sin(shoreAng), dist: 120 + rnd(8) * 70 };
  // 숲 임계값: 생태계 밀도(treeDensity)에 맞춤 (0.03 → 거의 없음, 0.45 → 많음)
  const forestThr = 0.70 - biome.treeDensity * 0.85;
  f = { code: c.code, seed, biomeId: c.biome, biome, lake, forestPatch, shore, forestThr, lakeAng, forestAng };
  featureCache.set(code, f);
  return f;
}

/** 원시 높이(캠프 평탄화 전) */
function rawHeight(f, x, z) {
  const seed = f.seed;
  let h = 1.4 + (fbm(x * 0.0075, z * 0.0075, seed) - 0.5) * 10.0;          // 완만한 구릉
  h += (fbm(x * 0.028 + 13.1, z * 0.028 - 7.3, seed + 5) - 0.5) * 2.0;     // 잔물결
  // 강: fbm 등고선 띠 (구불구불한 강줄기)
  const rv = Math.abs(fbm(x * 0.0042 + 37.7, z * 0.0042 - 12.3, seed + 9, 2) - 0.5);
  if (rv < 0.045) h -= (0.045 - rv) * 68;
  // 생태계별 기복 보정: 사막은 모래언덕, 툰드라/고산은 더 험하게 (호수 강제 전에 적용)
  const b = f.biomeId;
  if (b === 'desert') h += Math.sin(x * 0.05 + z * 0.013 + seed * 0.01) * 0.55;
  if (b === 'mountains') h += Math.abs(fbm(x * 0.012 + 3.3, z * 0.012 - 8.8, seed + 13)) * 7.0;
  if (b === 'tundra') h += (fbm(x * 0.016, z * 0.016, seed + 17) - 0.5) * 2.6;
  // 호수 분지 — 어떤 생태계에서도 반드시 물이 고이도록 지형을 호수 바닥으로 강제 블렌딩
  const dl = Math.hypot(x - f.lake.x, z - f.lake.z);
  if (dl < f.lake.r * 1.55) {
    const k = 1 - smooth(dl / (f.lake.r * 1.55));
    h = h * (1 - k) + (-2.4) * k;
  }
  // 숲 군락은 물에 잠기지 않는 마른 언덕 위에
  const dfp = Math.hypot(x - f.forestPatch.x, z - f.forestPatch.z);
  if (dfp < f.forestPatch.r * 1.35) {
    const k = 1 - smooth(dfp / (f.forestPatch.r * 1.35));
    h = h * (1 - k) + Math.max(h, 1.6) * k;
  }
  // 바다(해안선): 해안선 방향으로 일정 거리 이상
  const along = (x - CAMP.x) * f.shore.dx + (z - CAMP.z) * f.shore.dz;
  const side = -(x - CAMP.x) * f.shore.dz + (z - CAMP.z) * f.shore.dx;
  const wave = 16 * Math.sin(side * 0.026 + seed * 0.001) + 7 * Math.sin(side * 0.071 + 1.7);
  const seaD = along - (f.shore.dist + wave);
  if (seaD > 0) {
    const k = Math.min(1, seaD / 22);
    h = h * (1 - k) + (-3.2) * k;
  }
  return h;
}

/** 지형 높이(m) — 캠프 주변은 1.25m 평탄지로 부드럽게 섞는다 */
export function heightAt(code, x, z) {
  const f = typeof code === 'string' ? countryFeatures(code) : code;
  // 캠프 평탄화: CAMP 반경 10m 안은 1.25, 26m 밖은 원시 지형
  const cd = Math.hypot(x - CAMP.x, z - CAMP.z);
  if (cd <= 8) return 1.25;
  const raw = rawHeight(f, x, z);
  if (cd >= 22) return raw;
  const k = smooth((cd - 8) / 14);
  return 1.25 * (1 - k) + raw * k;
}

/** 물 여부: 0 = 땅, 1 = 호수·강(내수), 2 = 바다 */
export function waterKindAt(code, x, z) {
  const f = typeof code === 'string' ? countryFeatures(code) : code;
  const cd = Math.hypot(x - CAMP.x, z - CAMP.z);
  if (cd <= 11) return 0; // 캠프는 항상 땅
  const h = heightAt(f, x, z);
  if (h >= WATER_LEVEL) return 0;
  const along = (x - CAMP.x) * f.shore.dx + (z - CAMP.z) * f.shore.dz;
  const side = -(x - CAMP.x) * f.shore.dz + (z - CAMP.z) * f.shore.dx;
  const wave = 16 * Math.sin(side * 0.026 + f.seed * 0.001) + 7 * Math.sin(side * 0.071 + 1.7);
  return (along - (f.shore.dist + wave)) > -4 ? 2 : 1;
}

/** 타일 하나의 정보 (중심점 기준) — 서버 벗기기 규칙과 클라이언트 렌더링이 같은 값을 쓴다 */
export function tileInfo(countryOrCode, ix, iz) {
  const f = typeof countryOrCode === 'string' ? countryFeatures(countryOrCode) : countryFeatures(countryOrCode.code);
  const x = (ix + 0.5) * TILE_WORLD, z = (iz + 0.5) * TILE_WORLD;
  const h = heightAt(f, x, z);
  let water = 0;
  if (h < WATER_LEVEL && Math.hypot(x - CAMP.x, z - CAMP.z) > 11) {
    const along = (x - CAMP.x) * f.shore.dx + (z - CAMP.z) * f.shore.dz;
    const side = -(x - CAMP.x) * f.shore.dz + (z - CAMP.z) * f.shore.dx;
    const wave = 16 * Math.sin(side * 0.026 + f.seed * 0.001) + 7 * Math.sin(side * 0.071 + 1.7);
    water = (along - (f.shore.dist + wave)) > -4 ? 2 : 1;
  }
  let forest = false;
  if (!water) {
    const df = Math.hypot(x - f.forestPatch.x, z - f.forestPatch.z);
    if (df < f.forestPatch.r * (0.82 + 0.18 * valueNoise(x * 0.08, z * 0.08, f.seed + 31))) forest = true;
    else {
      const fn = fbm(x * 0.022 + 5.5, z * 0.022 - 9.1, f.seed + 27, 3);
      forest = fn > f.forestThr;
    }
    // 캠프 가까운 12m 안은 잔디밭으로 유지
    if (Math.hypot(x - CAMP.x, z - CAMP.z) < 12.5) forest = false;
  }
  return {
    ix, iz, x, z, h, water, forest,
    protected: isProtectedTile(ix, iz),
    treeKind: f.biomeId === 'desert' ? 'cactus' : f.biome.tree,
  };
}

/** 값싼 사전 필터: 이 타일에 나무가 있을 후보인가 (물 여부는 tileInfo 로 확인) */
export function forestCandidate(countryOrCode, ix, iz) {
  const f = typeof countryOrCode === 'string' ? countryFeatures(countryOrCode) : countryFeatures(countryOrCode.code);
  const x = (ix + 0.5) * TILE_WORLD, z = (iz + 0.5) * TILE_WORLD;
  if (Math.hypot(x - CAMP.x, z - CAMP.z) < 12.5) return false;
  const df = Math.hypot(x - f.forestPatch.x, z - f.forestPatch.z);
  if (df < f.forestPatch.r * 1.05) return true;
  return fbm(x * 0.022 + 5.5, z * 0.022 - 9.1, f.seed + 27, 3) > f.forestThr - 0.015;
}
export function scatterCandidate(countryOrCode, ix, iz) {
  const f = typeof countryOrCode === 'string' ? countryFeatures(countryOrCode) : countryFeatures(countryOrCode.code);
  const x = (ix + 0.5) * TILE_WORLD, z = (iz + 0.5) * TILE_WORLD;
  if (Math.hypot(x - CAMP.x, z - CAMP.z) < 15) return false;
  return hash2(ix, iz, f.seed + 41) < f.biome.treeDensity * 0.16;
}

/** 높낮이 기반 지표 색상 힌트: 0..1 (0 = 모래·물가, 1 = 마른 땅) */
export function beachness(h) {
  if (h <= WATER_LEVEL) return 0;
  return Math.min(1, Math.max(0, (h - WATER_LEVEL) / 0.55));
}

/** 나라 로컬 좌표 → 지구본 위 대략적 위경도 (핀 표시용) */
export function localToLatLon(code, x, z) {
  const c = COUNTRY_BY_CODE[code] || COUNTRY_BY_CODE.KR;
  const span = Math.max(0.15, Math.min(2.5, Math.sqrt(c.areaKm2) / 1200));
  const cl = Math.cos((c.lat * Math.PI) / 180) || 0.5;
  const lat = Math.max(-85, Math.min(85, c.lat - (z / WORLD_LIMIT) * span));
  const lon = c.lon + (x / (WORLD_LIMIT * cl)) * span;
  return { lat, lon: ((lon + 540) % 360) - 180 };
}
