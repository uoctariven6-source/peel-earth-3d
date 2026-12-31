// shared.js — 《Peel the Earth 3D》 v2.0.0 공용 규칙 (서버 · 클라이언트 · 테스트가 같은 파일을 사용)
// 순수 로직만 둔다(브라우저 DOM/Node API 의존 없음).
import { BIOMES, COUNTRIES, COUNTRY_BY_CODE, COUNTRY_COUNT, EARTH_LAND_CM2, EARTH_LAND_KM2, KM2_TO_CM2, countryAreaCm2 } from './countries.js';

export { BIOMES, COUNTRIES, COUNTRY_BY_CODE, COUNTRY_COUNT, EARTH_LAND_CM2, EARTH_LAND_KM2, KM2_TO_CM2, countryAreaCm2 };

export const VERSION = '2.0.0';
export const APP_NAME = 'peel-earth-3d';
export const MAX_PLAYERS = 4;
export const EARN_PER_CM2 = 1;                 // 1 cm² 당 $1 (핵심 루프는 언제나 그대로)

// ---------- 행성 스케일 월드 ----------
export const TILE_WORLD = 1;                   // 로컬 타일 1변 = 1 m (시각 좌표계)
export const CHUNK_TILES = 16;                 // 청크 = 16×16 타일 (256칸)
export const CHUNK_CELLS = CHUNK_TILES * CHUNK_TILES;
export const CHUNK_WORLD = CHUNK_TILES * TILE_WORLD;
export const MASK_HEX_LEN = CHUNK_CELLS / 4;   // 256비트 = 64 hex 글자
export const WORLD_LIMIT = 2000;               // 로컬 이동 한계(m) — 행성은 이보다 훨씬 크다
export const DEFAULT_COUNTRY = 'KR';
export const DEFAULT_ROOM = 'YARD';
export const DEFAULT_TOOL = 'bare';

// 홈 캠프 · 지도 테이블 (모든 나라의 원점 근처에 있음, 북쪽 = -z)
export const BOARD = { x: 0, z: -9, width: 3.4, height: 1.7, boardY: 1.45 };
export const STICK_ZONE = { xHalf: 2.9, zMin: -10.6, zMax: -5.0 };
export const BOARD_BLOCK = { xHalf: 1.75, zMax: -7.6 };
export const CAMP = { x: 0, z: -4 };
export const CAMP_PROTECT_RADIUS = 6.5;        // 캠프·지도 테이블 주변은 벗겨지지 않음
export const SPAWN = { x: 0, z: -5.4, yaw: Math.PI };
export const WATER_LEVEL = 0.0;

// 플레이어 색 (모자 색)
export const COLORS = [
  { hat: '#3b82c4', trim: '#255f96', label: '파랑' },
  { hat: '#d97a35', trim: '#a9551c', label: '주황' },
  { hat: '#c4546e', trim: '#93354d', label: '분홍' },
  { hat: '#6f63c4', trim: '#4c4296', label: '보라' },
];

// ---------- 도구 11종 (지수적 성장: 손끝 cm² → 나라 전체 km²) ----------
// rate: 초당 벗기는 타일 수, tileCm2: 타일 1칸이 나타내는 면적(cm²)
// rolls: 지면에 말린 잔디 스트립이 롤러처럼 따라붙는 도구
// canFellForest: 숲(나무) 타일 벌목 가능, canPumpWater: 물(호수·강·바다) 타일 펌핑 가능
export const TOOLS = [
  {
    id: 'bare', tier: 1, name: '맨손', price: 0, radius: 1.2, offset: 0.0, rate: 4, tileCm2: 1,
    rolls: false, canFellForest: false, canPumpWater: false, vehicle: false, camDist: 7.5, fp: 'hands',
    tag: '기본', desc: '손바닥만 한 잔디를 조심조심 1 cm²씩 벗겨요.', speedLabel: '4 cm²/초', widthLabel: '손바닥',
  },
  {
    id: 'scraper', tier: 2, name: '스크래퍼', price: 25, radius: 1.8, offset: 0.5, rate: 8, tileCm2: 4,
    rolls: false, canFellForest: false, canPumpWater: false, vehicle: false, camDist: 8.5, fp: 'scraper',
    tag: '스트립', desc: '평평한 날로 잔디를 길게 스트립째 밀어 벗겨요.', speedLabel: '32 cm²/초', widthLabel: '3타일',
  },
  {
    id: 'tape', tier: 3, name: '접착테이프 롤러', price: 120, radius: 2.4, offset: 0.6, rate: 12, tileCm2: 16,
    rolls: true, canFellForest: false, canPumpWater: false, vehicle: false, camDist: 9.5, fp: 'tape',
    tag: '롤링', desc: '끈적한 롤러 드럼에 잔디가 감기며 뒤로 말린 띠가 따라와요.', speedLabel: '192 cm²/초', widthLabel: '4타일',
  },
  {
    id: 'vacuum', tier: 4, name: '회오리 청소기', price: 450, radius: 3.1, offset: 0.7, rate: 18, tileCm2: 64,
    rolls: false, canFellForest: false, canPumpWater: false, vehicle: false, camDist: 10.5, fp: 'vacuum',
    tag: '회오리 흡입', desc: '소용돌이 흡입 콘이 넓은 반경의 잔디를 빨아들여요.', speedLabel: '1.2K cm²/초', widthLabel: '6타일',
  },
  {
    id: 'blower', tier: 5, name: '등에 멘 송풍기', price: 1600, radius: 3.9, offset: 1.0, rate: 26, tileCm2: 256,
    rolls: false, canFellForest: false, canPumpWater: false, vehicle: false, camDist: 11.5, fp: 'blower',
    tag: '넓고 빠르게', desc: '등에 멘 송풍기와 긴 노즐이 넓은 길을 단숨에 쓸어 벗겨요.', speedLabel: '6.7K cm²/초', widthLabel: '9타일',
  },
  {
    id: 'mower', tier: 6, name: '대형 잔디 벗기기 기계', price: 6000, radius: 4.9, offset: 1.5, rate: 34, tileCm2: 2000,
    rolls: true, canFellForest: false, canPumpWater: false, vehicle: true, camDist: 13, fp: 'mower',
    tag: '바퀴형', desc: '밀고 다니는 노란-초록 바퀴 기계가 잔디를 통째로 말아 뒤로 롤로 남겨요.', speedLabel: '68K cm²/초', widthLabel: '12타일',
  },
  {
    id: 'tractor', tier: 7, name: '트랙터 박피기', price: 28000, radius: 6.6, offset: 2.0, rate: 46, tileCm2: 20000,
    rolls: true, canFellForest: false, canPumpWater: false, vehicle: true, camDist: 15, fp: 'tractor',
    tag: '탑승', desc: '직접 몰고 달리며 빠르게 밭 전체를 박피해요.', speedLabel: '920K cm²/초', widthLabel: '18타일',
  },
  {
    id: 'forest', tier: 8, name: '산림 벌목·지표 박피기', price: 140000, radius: 9.2, offset: 2.6, rate: 60, tileCm2: 150000,
    rolls: true, canFellForest: true, canPumpWater: false, vehicle: true, camDist: 17, fp: 'forest',
    tag: '숲 개간', desc: '거대한 회전 톱으로 나무를 베어내고 숲 바닥까지 박피해요.', speedLabel: '9M cm²/초', widthLabel: '24타일',
  },
  {
    id: 'pump', tier: 9, name: '해수 펌프 트럭', price: 800000, radius: 12.5, offset: 3.2, rate: 80, tileCm2: 1000000,
    rolls: true, canFellForest: true, canPumpWater: true, vehicle: true, camDist: 19, fp: 'pump',
    tag: '물 펌핑', desc: '거대한 물대포로 호수·강·바다를 통째로 퍼내 메마른 땅으로 바꿔요.', speedLabel: '80M cm²/초', widthLabel: '30타일',
  },
  {
    id: 'continent', tier: 10, name: '대륙 커터', price: 6000000, radius: 18, offset: 4.0, rate: 110, tileCm2: 10000000000,
    rolls: true, canFellForest: true, canPumpWater: true, vehicle: true, camDist: 26, fp: 'continent',
    tag: '메가', desc: '초대형 회전 커터가 1 km² 단위로 대륙을 밀어내듯 박피해요.', speedLabel: '1.1T cm²/초', widthLabel: '45타일',
  },
  {
    id: 'planet', tier: 11, name: '행성 박피기', price: 60000000, radius: 28, offset: 5.0, rate: 200, tileCm2: 500000000000,
    rolls: true, canFellForest: true, canPumpWater: true, vehicle: true, camDist: 34, fp: 'planet',
    tag: '행성급', desc: '수십 km²를 한 번에 밀어내 나라 하나를 단 몇 초 만에 벗겨내요.', speedLabel: '100T cm²/초', widthLabel: '72타일',
  },
];
export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

// ---------- 강화 3종 (지수 가격·지수 효과) ----------
export const BASE_BAG = 40;                // Lv.0 기본 저장고 (cm²)
export const BAG_MUL = 25;                 // 저장고 용량 ×25 / 레벨
export const BAG_MAX = 10;
export const SPEED_MUL_PER_LV = 0.25;      // 박피 속도 ×1.25 / 레벨
export const SPEED_MAX = 10;
export const MOVE_STEP = 0.10;             // 이동 속도 +10% / 레벨
export const MOVE_MAX = 8;
const costs = (base, mul, n) => Array.from({ length: n }, (_, i) => Math.round(base * Math.pow(mul, i)));
export const UPGRADES = [
  { id: 'bag', name: '가방/저장고 용량', desc: '한 번에 더 많이 담아 나를 수 있어요. (용량 ×25 / 레벨)', max: BAG_MAX, costs: costs(30, 25, BAG_MAX), stepLabel: '×25' },
  { id: 'speed', name: '박피 속도', desc: '모든 도구의 박피 속도가 빨라져요. (×1.25 / 레벨)', max: SPEED_MAX, costs: costs(40, 20, SPEED_MAX), stepLabel: '+25%' },
  { id: 'move', name: '이동 속도', desc: '거대한 대륙을 더 빠르게 달려요. (+10% / 레벨)', max: MOVE_MAX, costs: costs(20, 18, MOVE_MAX), stepLabel: '+10%' },
];
export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

export const BASE_MOVE_SPEED = 5.6;         // m/s (넓어진 세상이라 기본 이동도 경쾌하게)

// ---------- 순수 계산 ----------
export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

export function bagCapacity(upgrades, toolId = null) {
  const lv = clamp(Math.floor(Number(upgrades && upgrades.bag) || 0), 0, BAG_MAX);
  let cap = BASE_BAG * Math.pow(BAG_MUL, lv);
  const t = toolId ? TOOL_BY_ID[toolId] : null;
  if (t) cap = Math.max(cap, t.tileCm2 * 4); // 어떤 도구든 최소 4타일은 담을 수 있게
  return cap;
}
export function speedMul(upgrades) {
  const lv = clamp(Math.floor(Number(upgrades && upgrades.speed) || 0), 0, SPEED_MAX);
  return Math.pow(1 + SPEED_MUL_PER_LV, lv);
}
export function moveSpeed(upgrades) {
  const lv = clamp(Math.floor(Number(upgrades && upgrades.move) || 0), 0, MOVE_MAX);
  return BASE_MOVE_SPEED * (1 + MOVE_STEP * lv);
}
/** 초당 벗기는 타일 수 */
export function effectivePeelRate(toolId, upgrades) {
  const t = TOOL_BY_ID[toolId] || TOOL_BY_ID.bare;
  return t.rate * speedMul(upgrades);
}
/** 세계 지도 테이블에 붙이는 속도(cm²/초) — 가방 한 개를 약 1.2초에 비우도록 */
export function stickRate(cap) { return Math.max(60, cap / 1.2); }
export function canFellForest(toolId) { return !!(TOOL_BY_ID[toolId] && TOOL_BY_ID[toolId].canFellForest); }
export function canPumpWater(toolId) { return !!(TOOL_BY_ID[toolId] && TOOL_BY_ID[toolId].canPumpWater); }

/** 1 cm² 당 $1 — 붙인 면적(cm²)의 수익(달러) */
export function calcEarn(cm2) {
  return Math.max(0, Math.floor(Number(cm2) || 0)) * EARN_PER_CM2;
}

// ---------- 스마트 숫자 포맷 ----------
const SUFFIX = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc', 'Ud', 'Dd'];
export function formatNum(v) {
  const n = Number(v) || 0;
  const neg = n < 0 ? '-' : '';
  const a = Math.abs(n);
  if (a < 1000) return neg + (Number.isInteger(a) ? String(a) : (Math.round(a * 10) / 10).toString());
  let i = 0; let x = a;
  while (x >= 1000 && i < SUFFIX.length - 1) { x /= 1000; i++; }
  const dec = x < 10 ? 1 : x < 100 ? 1 : 0;
  let s = x.toFixed(dec);
  if (s.includes('.')) s = s.replace(/\.?0+$/, '');
  return neg + s + SUFFIX[i];
}
export function formatMoney(v) { return '$' + formatNum(v); }
export function formatArea(cm2) {
  const n = Math.max(0, Number(cm2) || 0);
  if (n < 1e4) return Math.round(n).toLocaleString('en-US') + ' cm²';
  if (n < 1e10) return formatNum(n / 1e4) + ' m²';
  return formatNum(n / 1e10) + ' km²';
}
/** 적응형 퍼센트: 행성 스케일에서 0.000001%도 보이도록 */
export function formatPctSmart(a, b) {
  const p = b > 0 ? (Math.max(0, a) / b) * 100 : 0;
  if (p <= 0) return '0%';
  if (p >= 10) return p.toFixed(1) + '%';
  if (p >= 1) return p.toFixed(2) + '%';
  if (p >= 0.001) return p.toFixed(4) + '%';
  return '<0.001%';
}
const CONTINENT_KO = {
  'Asia': '아시아', 'Europe': '유럽', 'Africa': '아프리카', 'North America': '북아메리카', 'South America': '남아메리카',
  'Oceania': '오세아니아', 'Antarctica': '남극', 'Seven seas (open ocean)': '대양',
};
export function continentKo(name) { return CONTINENT_KO[name] || name || '—'; }
export function pct(a, b) { return b > 0 ? (Math.max(0, a) / b) * 100 : 0; }

// ---------- 타일 · 청크 좌표 ----------
export function tileFloor(v) { return Math.floor(v); }
export function chunkOfTile(t) { return Math.floor(t / CHUNK_TILES); }
export function chunkKey(cx, cz) { return cx + ',' + cz; }
export function parseChunkKey(key) { const [cx, cz] = String(key).split(',').map(Number); return { cx, cz }; }
export function tileLocalIndex(ix, iz, cx, cz) {
  const lx = ix - cx * CHUNK_TILES, lz = iz - cz * CHUNK_TILES;
  if (lx < 0 || lz < 0 || lx >= CHUNK_TILES || lz >= CHUNK_TILES) return -1;
  return lz * CHUNK_TILES + lx;
}
export function localIndexToTile(cx, cz, idx) {
  return [cx * CHUNK_TILES + (idx % CHUNK_TILES), cz * CHUNK_TILES + Math.floor(idx / CHUNK_TILES)];
}
export function worldToTile(wx, wz) { return [Math.floor(wx / TILE_WORLD), Math.floor(wz / TILE_WORLD)]; }
export function tileCenter(ix, iz) { return [(ix + 0.5) * TILE_WORLD, (iz + 0.5) * TILE_WORLD]; }

// 청크 마스크(256칸) — Uint8Array(256) 0/1
export function newMask() { return new Uint8Array(CHUNK_CELLS); }
export function maskToHex(mask) {
  let s = '';
  for (let i = 0; i < CHUNK_CELLS; i += 4) {
    let v = 0;
    for (let k = 0; k < 4; k++) if (mask[i + k]) v |= (1 << k);
    s += v.toString(16);
  }
  return s;
}
export function hexToMask(hex) {
  const m = new Uint8Array(CHUNK_CELLS);
  const s = String(hex || '');
  for (let i = 0; i < CHUNK_CELLS; i += 4) {
    const v = parseInt(s[i >> 2] || '0', 16) || 0;
    for (let k = 0; k < 4; k++) if (v & (1 << k)) m[i + k] = 1;
  }
  return m;
}
export function maskCount(mask) { let n = 0; for (let i = 0; i < mask.length; i++) if (mask[i]) n++; return n; }

/** (tx,tz) 반경 radius 안의 타일들을 가까운 순으로 (타일 중심 거리 기준) */
export function tilesInRadius(tx, tz, radius) {
  const out = [];
  const r2 = radius * radius;
  const ix0 = Math.floor(tx - radius), ix1 = Math.floor(tx + radius);
  const iz0 = Math.floor(tz - radius), iz1 = Math.floor(tz + radius);
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      const cx = ix + 0.5, cz = iz + 0.5;
      const d2 = (cx - tx) * (cx - tx) + (cz - tz) * (cz - tz);
      if (d2 <= r2) out.push({ ix, iz, d2, d: Math.sqrt(d2) });
    }
  }
  out.sort((a, b) => a.d2 - b.d2 || a.iz - b.iz || a.ix - b.ix);
  return out;
}

// ---------- 홈 캠프 · 게시판 ----------
export function isInStickZone(x, z) {
  return Math.abs(x - BOARD.x) <= STICK_ZONE.xHalf && z >= STICK_ZONE.zMin && z <= STICK_ZONE.zMax;
}
export function isProtectedTile(ix, iz) {
  const [cx, cz] = tileCenter(ix, iz);
  return Math.hypot(cx - CAMP.x, cz - CAMP.z) <= CAMP_PROTECT_RADIUS;
}
/** 이동 보정: 월드 한계 클램프 + 지도 테이블 받침 충돌 */
export function resolveMove(nx, nz) {
  let x = clamp(Number.isFinite(nx) ? nx : 0, -WORLD_LIMIT, WORLD_LIMIT);
  let z = clamp(Number.isFinite(nz) ? nz : 0, -WORLD_LIMIT, WORLD_LIMIT);
  if (Math.abs(x - BOARD.x) < BOARD_BLOCK.xHalf && z < BOARD_BLOCK.zMax) {
    const pushFront = BOARD_BLOCK.zMax - z;
    const pushSide = BOARD_BLOCK.xHalf - Math.abs(x - BOARD.x);
    if (pushFront <= pushSide) z = BOARD_BLOCK.zMax;
    else x = BOARD.x + Math.sign(x - BOARD.x || 1) * BOARD_BLOCK.xHalf;
    x = clamp(x, -WORLD_LIMIT, WORLD_LIMIT);
    z = clamp(z, -WORLD_LIMIT, WORLD_LIMIT);
  }
  return { x, z };
}

/** 바라보는 방향(yaw)·도구 offset 으로 벗기기 중심점(타일 단위 좌표) 계산 */
export function peelTarget(x, z, yaw, toolId) {
  const t = TOOL_BY_ID[toolId] || TOOL_BY_ID.bare;
  return { x: x + Math.sin(yaw) * t.offset, z: z + Math.cos(yaw) * t.offset, radius: t.radius };
}

// ---------- 구매 규칙 ----------
export function canBuyTool(player, toolId) {
  const t = TOOL_BY_ID[toolId];
  if (!t) return { ok: false, code: 'unknown_tool', message: '없는 도구예요.' };
  if ((player.tools || [DEFAULT_TOOL]).includes(toolId)) return { ok: false, code: 'already_owned', message: '이미 가진 도구예요.' };
  if ((player.balance || 0) < t.price) return { ok: false, code: 'insufficient_funds', message: `${formatMoney(t.price)}이 필요해요. 잔액이 부족해요.` };
  return { ok: true, cost: t.price, tool: t };
}
export function canBuyUpgrade(player, kind) {
  const u = UPGRADE_BY_ID[kind];
  if (!u) return { ok: false, code: 'unknown_upgrade', message: '없는 강화예요.' };
  const lv = Number(player.upgrades && player.upgrades[kind]) || 0;
  if (lv >= u.max) return { ok: false, code: 'max_level', message: '이미 최고 레벨이에요.' };
  const cost = u.costs[lv];
  if ((player.balance || 0) < cost) return { ok: false, code: 'insufficient_funds', message: `${formatMoney(cost)}이 필요해요. 잔액이 부족해요.` };
  return { ok: true, cost, level: lv + 1, upgrade: u };
}

// ---------- 정리 함수 ----------
export function sanitizeName(raw) {
  let s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 12);
  if (!s) s = '정원사';
  return s;
}
export function sanitizeRoomCode(raw) {
  return String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 10);
}
export function sanitizeCountry(raw) {
  const c = String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return COUNTRY_BY_CODE[c] ? c : null;
}
export function sanitizeChat(raw) {
  return String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80);
}
export function sanitizeClientId(raw) {
  const s = String(raw == null ? '' : raw).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40);
  return s || null;
}

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function makeRoomCode(rng = Math.random) {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_ALPHABET[Math.floor(rng() * CODE_ALPHABET.length)];
  return s;
}
export function formatDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60), r = s % 60;
  if (m >= 60) return `${Math.floor(m / 60)}시간 ${m % 60}분`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

// ---------- 국가 요약 ----------
/** 초기 빈 국가 요약 배열 (서버 welcome 등) */
export function emptyCountrySummaries() {
  return COUNTRIES.map((c) => ({ code: c.code, peeled: 0, pumped: 0, stuck: 0, covered: 0, done: false }));
}
