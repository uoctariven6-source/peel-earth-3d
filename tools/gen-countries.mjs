// tools/gen-countries.mjs — 실제 세계 국가 경계(Natural Earth 1:110m, public domain)를 읽어
// public/js/countries.js 를 생성한다. 입력 파일은 읽기만 하고 절대 수정하지 않는다.
// 사용: node tools/gen-countries.mjs [원본 world_regions.json 경로]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC = process.argv[2] || '/workspace/clay-earth-war/public/data/world_regions.json';
const OUT = path.resolve(__dirname, '../public/js/countries.js');

const data = JSON.parse(fs.readFileSync(SRC, 'utf8'));
const R = 6371.0088;
const rad = Math.PI / 180;

function ringSigned(ring) {
  let n = ring.length / 2, total = 0;
  for (let i = 0; i < n; i++) {
    const lon1 = ring[i * 2] * rad, lat1 = ring[i * 2 + 1] * rad;
    const j = (i + 1) % n;
    const lon2 = ring[j * 2] * rad, lat2 = ring[j * 2 + 1] * rad;
    total += (lon2 - lon1) * (2 + Math.sin(lat1) + Math.sin(lat2));
  }
  return total * R * R / 2;
}
function countryArea(c) {
  let a = 0;
  for (const r of c.r) a += ringSigned(r);
  return Math.abs(a);
}
function largestRing(c) {
  let best = null, ba = 0;
  for (const r of c.r) { const a = Math.abs(ringSigned(r)); if (a > ba) { ba = a; best = r; } }
  return best;
}
function centroid(ring) {
  const n = ring.length / 2;
  const lon0 = ring[0];
  const pts = [];
  for (let i = 0; i < n; i++) {
    let lo = ring[i * 2];
    while (lo - lon0 > 180) lo -= 360;
    while (lo - lon0 < -180) lo += 360;
    pts.push([lo, ring[i * 2 + 1]]);
  }
  let A = 0, cx = 0, cy = 0;
  for (let i = 0; i < n; i++) {
    const [x1, y1] = pts[i], [x2, y2] = pts[(i + 1) % n];
    const f = x1 * y2 - x2 * y1;
    A += f; cx += (x1 + x2) * f; cy += (y1 + y2) * f;
  }
  if (Math.abs(A) < 1e-9) return [lon0, ring[1]];
  A /= 2; cx /= (6 * A); cy /= (6 * A);
  let lon = cx;
  while (lon > 180) lon -= 360;
  while (lon < -180) lon += 360;
  return [lon, cy];
}

// ---- 생태계(biome) 배정: 대표 국가는 직접 지정, 나머지는 위도·대륙 규칙 ----
const BIOME_OVERRIDE = {
  KR: 'plains', JP: 'forest', CN: 'plains', MN: 'savanna', TW: 'forest',
  KP: 'forest', IN: 'savanna', PK: 'desert', BD: 'tropical', LK: 'tropical', NP: 'mountains', BT: 'mountains', AF: 'mountains',
  TH: 'tropical', VN: 'tropical', LA: 'tropical', KH: 'tropical', MM: 'tropical', MY: 'tropical', ID: 'tropical', PH: 'tropical', BN: 'tropical', TL: 'tropical', SG: 'tropical',
  KZ: 'savanna', UZ: 'desert', TM: 'desert', TJ: 'mountains', KG: 'mountains', AZ: 'mountains', GE: 'mountains', AM: 'mountains',
  IR: 'desert', IQ: 'desert', SA: 'desert', AE: 'desert', QA: 'desert', KW: 'desert', OM: 'desert', YE: 'desert', JO: 'desert', IL: 'desert', SY: 'desert', LB: 'forest', CY: 'plains',
  TR: 'plains', RU: 'taiga', NO: 'tundra', SE: 'taiga', FI: 'taiga', IS: 'tundra', GL: 'tundra',
  GB: 'plains', IE: 'plains', FR: 'plains', DE: 'forest', NL: 'plains', BE: 'plains', LU: 'forest', CH: 'mountains', AT: 'mountains', IT: 'plains', ES: 'savanna', PT: 'savanna',
  PL: 'forest', CZ: 'forest', SK: 'forest', HU: 'plains', RO: 'forest', BG: 'forest', GR: 'savanna', HR: 'forest', SI: 'forest', BA: 'mountains', RS: 'forest', ME: 'mountains', MK: 'mountains', AL: 'mountains',
  UA: 'plains', BY: 'forest', MD: 'plains', LT: 'forest', LV: 'forest', EE: 'forest', DK: 'plains',
  US: 'plains', CA: 'taiga', MX: 'desert', GT: 'tropical', BZ: 'tropical', HN: 'tropical', SV: 'tropical', NI: 'tropical', CR: 'tropical', PA: 'tropical', CU: 'tropical', JM: 'tropical', HT: 'tropical', DO: 'tropical', PR: 'tropical', TT: 'tropical', BS: 'tropical',
  BR: 'tropical', AR: 'savanna', CL: 'mountains', PE: 'mountains', BO: 'mountains', CO: 'tropical', VE: 'tropical', EC: 'tropical', GY: 'tropical', SR: 'tropical', PY: 'savanna', UY: 'savanna', FK: 'tundra',
  EG: 'desert', LY: 'desert', DZ: 'desert', MA: 'savanna', TN: 'savanna', EH: 'desert', MR: 'desert', ML: 'desert', NE: 'desert', TD: 'desert', SD: 'desert', SS: 'savanna', ET: 'savanna', ER: 'desert', DJ: 'desert', SO: 'desert',
  NG: 'tropical', GH: 'tropical', CI: 'tropical', LR: 'tropical', SL: 'tropical', GN: 'tropical', GW: 'tropical', GM: 'savanna', SN: 'savanna', BF: 'savanna', TG: 'savanna', BJ: 'savanna', CM: 'tropical', CF: 'savanna', GQ: 'tropical', GA: 'tropical', CG: 'tropical', CD: 'tropical',
  UG: 'savanna', KE: 'savanna', TZ: 'savanna', RW: 'mountains', BI: 'savanna', AO: 'savanna', ZM: 'savanna', MW: 'savanna', MZ: 'savanna', ZW: 'savanna', BW: 'desert', NA: 'desert', ZA: 'savanna', LS: 'mountains', SZ: 'savanna', MG: 'tropical',
  AU: 'desert', NZ: 'plains', PG: 'tropical', FJ: 'tropical', VU: 'tropical', SB: 'tropical', NC: 'tropical', AQ: 'tundra',
  TF: 'tundra', XNC: 'plains', XSO: 'desert', XK: 'mountains', PS: 'desert',
};

function autoBiome(c, lat) {
  const a = Math.abs(lat);
  const cont = c.c || '';
  if (a > 66) return 'tundra';
  if (a > 55) return 'taiga';
  if (a < 23.5) {
    if (cont === 'Africa' || cont === 'Oceania') return 'savanna';
    return 'tropical';
  }
  if (a < 34) {
    if (cont === 'Africa' || cont === 'Asia' || cont === 'Oceania') return 'desert';
    if (cont === 'North America') return 'savanna';
    return 'savanna';
  }
  return 'plains';
}

const out = [];
const usedCodes = new Set();
for (const c of data.countries) {
  if (!c.r || !c.r.length) continue;
  if ((c.iso || '').toUpperCase() === 'AQ') continue; // 남극은 제외(지구 육지 집계와 일치)
  const areaKm2 = Math.round(countryArea(c));
  if (!(areaKm2 > 0)) continue;
  const lr = largestRing(c);
  if (!lr || lr.length < 6) continue;
  const [lon, lat] = centroid(lr);
  let code = (c.iso || '').toUpperCase();
  if (!code) {
    if (/북키프로스/.test(c.n)) code = 'XNC';
    else if (/소말릴란드/.test(c.n)) code = 'XSO';
    else code = 'X' + String(Math.abs([...c.e].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) | 0, 7)) % 900 + 100);
  }
  while (usedCodes.has(code)) code = code + 'X';
  usedCodes.add(code);
  const biome = BIOME_OVERRIDE[code] || autoBiome(c, lat);
  // 폴리곤은 0.01도(약 1km) 반올림으로 경량화 (10,654점 -> 약 120KB)
  const rings = c.r.map((r) => r.map((v) => Math.round(v * 100) / 100));
  out.push({
    code, nameKo: c.n, nameEn: c.e, continent: c.c || '', subregion: c.s || '',
    biome, lat: Math.round(lat * 100) / 100, lon: Math.round(lon * 100) / 100,
    areaKm2, bbox: c.b.map((v) => Math.round(v * 10) / 10), rings,
  });
}
out.sort((a, b) => b.areaKm2 - a.areaKm2);

const biomes = {
  plains: { nameKo: '평원', globe: '#7aa05a', grass: '#6f9a4e', grass2: '#8cb35f', soil: '#8a6845', tree: 'broadleaf', treeDensity: 0.05, wet: 0.35 },
  forest: { nameKo: '숲', globe: '#4f8a4a', grass: '#5d9048', grass2: '#7cab5a', soil: '#7d5d3e', tree: 'broadleaf', treeDensity: 0.38, wet: 0.45 },
  taiga: { nameKo: '침엽수림', globe: '#4a7b6a', grass: '#5a8a69', grass2: '#78a37f', soil: '#6f5a44', tree: 'pine', treeDensity: 0.42, wet: 0.4 },
  tundra: { nameKo: '툰드라', globe: '#a3b3b8', grass: '#93a595', grass2: '#b4c2b0', soil: '#7b6f63', tree: 'snowpine', treeDensity: 0.06, wet: 0.5 },
  tropical: { nameKo: '열대우림', globe: '#2f9a5e', grass: '#4aa55a', grass2: '#6ec271', soil: '#7c5b3b', tree: 'palm', treeDensity: 0.45, wet: 0.75 },
  savanna: { nameKo: '사바나', globe: '#b8a94f', grass: '#a8a24f', grass2: '#c6bd63', soil: '#93724a', tree: 'acacia', treeDensity: 0.12, wet: 0.3 },
  desert: { nameKo: '사막', globe: '#dbb972', grass: '#cdb472', grass2: '#e2c987', soil: '#b08a5b', tree: 'cactus', treeDensity: 0.03, wet: 0.08 },
  mountains: { nameKo: '고산', globe: '#98958d', grass: '#8f9a7a', grass2: '#aab390', soil: '#7d6a58', tree: 'pine', treeDensity: 0.16, wet: 0.35 },
};

const src = `// countries.js — 실제 세계 국가 데이터 (Natural Earth 1:110m Admin 0, public domain)
// tools/gen-countries.mjs 가 생성한다. 브라우저·서버·테스트가 같은 파일을 쓴다.
// ${out.length}개 국가/지역: code(ISO), nameKo, nameEn, continent, biome, lat/lon(대표점), areaKm2(구면 다각형 넓이), rings(경계 다각형).
export const EARTH_RADIUS_KM = 6371.0088;
export const KM2_TO_CM2 = 1e10;

export const BIOMES = ${JSON.stringify(biomes, null, 2)};

export const COUNTRIES = ${JSON.stringify(out)};

export const COUNTRY_BY_CODE = Object.fromEntries(COUNTRIES.map((c) => [c.code, c]));
export const COUNTRY_COUNT = COUNTRIES.length;

// 지구 전체(남극 제외) 육지 면적 (km², cm²)
export const EARTH_LAND_KM2 = Math.round(COUNTRIES.filter((c) => c.code !== 'AQ').reduce((s, c) => s + c.areaKm2, 0));
export const EARTH_LAND_CM2 = EARTH_LAND_KM2 * KM2_TO_CM2;

/** 국가의 전체 면적(cm²) */
export function countryAreaCm2(code) {
  const c = COUNTRY_BY_CODE[code];
  return c ? c.areaKm2 * KM2_TO_CM2 : 0;
}
`;
fs.writeFileSync(OUT, src);
console.log('wrote', OUT, 'countries', out.length, 'bytes', src.length, 'EARTH_LAND_KM2', Math.round(out.filter((c) => c.code !== 'AQ').reduce((s, c) => s + c.areaKm2, 0)));
console.log('biomes', [...new Set(out.map((c) => c.biome))].join(','));
