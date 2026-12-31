// shared.js — 《Peel the Earth 3D》 v1.0.0 공용 규칙 (서버 · 클라이언트 · 테스트가 같은 파일을 사용)
// 순수 로직만 둔다(브라우저 DOM/Node API 의존 없음).

export const VERSION = '1.0.0';
export const APP_NAME = 'peel-earth-3d';

export const GRID = 48;                       // 48×48 격자
export const TOTAL_CELLS = GRID * GRID;       // 2,304 칸 = 2,304 cm²
export const CELL_WORLD = 0.5;                // 1칸 = 0.5 m
export const YARD_SIZE = GRID * CELL_WORLD;   // 24 m
export const YARD_HALF = YARD_SIZE / 2;       // 12 m
export const PLAY_BOUND = YARD_HALF - 0.6;    // 플레이어 이동 한계
export const DEFAULT_ROOM = 'YARD';
export const MAX_PLAYERS = 4;
export const EARN_PER_CM2 = 1;                // 1 cm² 당 $1

// 세계 지도 게시판 (북쪽 = -z)
export const BOARD = {
  x: 0,
  z: -YARD_HALF + 1.15,      // -10.85
  width: 2.7,
  height: 1.5,
  boardY: 1.28,              // 게시판 중심 높이
};
// 붙이기 상호작용 영역: 게시판 앞 직사각형
export const STICK_ZONE = { xHalf: 2.0, zMin: -YARD_HALF, zMax: -YARD_HALF + 3.7 };
// 게시판 받침 충돌 박스(플레이어가 통과하지 못함)
export const BOARD_BLOCK = { xHalf: 1.35, zMax: -YARD_HALF + 1.55 };

export const SPAWN = { x: 0, z: -YARD_HALF + 5.6 };

// 플레이어 색(모자 색)
export const COLORS = [
  { hat: '#2e8f86', trim: '#1f6d66', label: '청록' },
  { hat: '#d97a35', trim: '#a9551c', label: '주황' },
  { hat: '#c4546e', trim: '#93354d', label: '분홍' },
  { hat: '#6f63c4', trim: '#4c4296', label: '보라' },
];

// 도구 6종 (가격·범위·속도)
export const TOOLS = [
  {
    id: 'bare', name: '맨손', price: 0, radius: 0.55, offset: 0.0, rate: 4,
    tag: '기본', desc: '1×1 cm²씩 손으로 조심조심 벗겨요.', speedLabel: '4 cm²/초', widthLabel: '1칸',
  },
  {
    id: 'scraper', name: '스크래퍼', price: 25, radius: 0.95, offset: 0.35, rate: 9,
    tag: '넓은 스트립', desc: '평평한 날로 3칸 폭 스트립을 한 번에 벗겨요.', speedLabel: '9 cm²/초', widthLabel: '3칸',
  },
  {
    id: 'tape', name: '접착테이프 롤러', price: 90, radius: 1.15, offset: 0.45, rate: 14,
    tag: '부드러운 롤링', desc: '끈적한 롤러가 잔디를 감아 올리며 부드럽게 벗겨요.', speedLabel: '14 cm²/초', widthLabel: '4칸',
  },
  {
    id: 'vacuum', name: '회오리 청소기', price: 240, radius: 1.55, offset: 0.5, rate: 21,
    tag: '회오리 흡입', desc: '소용돌이 흡입 콘으로 넓은 반경을 빠르게 빨아들여요.', speedLabel: '21 cm²/초', widthLabel: '6칸',
  },
  {
    id: 'blower', name: '등에 멘 송풍기', price: 550, radius: 1.95, offset: 0.75, rate: 30,
    tag: '넓고 빠르게', desc: '등에 멘 송풍기와 긴 노즐로 넓은 길을 단숨에 쓸어 벗겨요.', speedLabel: '30 cm²/초', widthLabel: '8칸',
  },
  {
    id: 'peeler', name: '대형 잔디 벗기기 기계', price: 1200, radius: 2.4, offset: 1.15, rate: 46,
    tag: '최강', desc: '밀고 다니는 노란 초록 바퀴 기계가 넓은 띠를 통째로 벗겨요.', speedLabel: '46 cm²/초', widthLabel: '9칸',
  },
];
export const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

// 강화 3종
export const BASE_BAG = 40;            // 기본 가방 용량(cm²)
export const BAG_STEP = 40;            // 레벨당 +40 cm²
export const STICK_RATE = 60;          // 세계 지도 붙이기 속도 (cm²/초)
export const UPGRADES = [
  { id: 'bag', name: '가방 용량', desc: '한 번에 더 많이 담아 나를 수 있어요.', max: 5, costs: [30, 70, 150, 260, 400], stepLabel: '+40 cm²' },
  { id: 'speed', name: '벗기기 속도', desc: '모든 도구의 벗기기 속도가 빨라져요.', max: 5, costs: [40, 90, 180, 300, 480], stepLabel: '+15%' },
  { id: 'move', name: '이동 속도', desc: '잔디밭을 더 빠르게 걸어요.', max: 4, costs: [20, 45, 90, 160], stepLabel: '+8%' },
];
export const UPGRADE_BY_ID = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

export const BASE_MOVE_SPEED = 4.2;   // m/s
export const MOVE_STEP = 0.08;

// ---------- 순수 계산 ----------

export function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }

export function bagCapacity(upgrades) {
  const lv = clamp(Number(upgrades && upgrades.bag) || 0, 0, 5);
  return BASE_BAG + BAG_STEP * lv;
}
export function speedMul(upgrades) {
  const lv = clamp(Number(upgrades && upgrades.speed) || 0, 0, 5);
  return 1 + 0.15 * lv;
}
export function moveSpeed(upgrades) {
  const lv = clamp(Number(upgrades && upgrades.move) || 0, 0, 4);
  return BASE_MOVE_SPEED * (1 + MOVE_STEP * lv);
}
export function effectivePeelRate(toolId, upgrades) {
  const t = TOOL_BY_ID[toolId] || TOOL_BY_ID.bare;
  return t.rate * speedMul(upgrades);
}

/** 1 cm² 당 $1 — 붙인 면적(cm²)의 수익(달러, 정수) */
export function calcEarn(cm2) {
  const n = Math.max(0, Math.floor(Number(cm2) || 0));
  return n * EARN_PER_CM2;
}

export function cellIndex(ix, iz) { return iz * GRID + ix; }
export function cellCenter(idx) {
  const ix = idx % GRID, iz = Math.floor(idx / GRID);
  return { ix, iz, x: (ix + 0.5) * CELL_WORLD - YARD_HALF, z: (iz + 0.5) * CELL_WORLD - YARD_HALF };
}
export function cellAtWorld(x, z) {
  const ix = Math.floor((x + YARD_HALF) / CELL_WORLD);
  const iz = Math.floor((z + YARD_HALF) / CELL_WORLD);
  if (ix < 0 || iz < 0 || ix >= GRID || iz >= GRID) return -1;
  return cellIndex(ix, iz);
}

/** 가장 가까운 순서로 반경 radius 안의(원이 칸 사각형에 닿는) 칸 인덱스 목록 */
export function peelCandidates(tx, tz, radius) {
  const r2 = radius * radius;
  const half = CELL_WORLD / 2;
  const ix0 = Math.max(0, Math.floor((tx - radius - half + YARD_HALF) / CELL_WORLD));
  const ix1 = Math.min(GRID - 1, Math.floor((tx + radius + half + YARD_HALF) / CELL_WORLD));
  const iz0 = Math.max(0, Math.floor((tz - radius - half + YARD_HALF) / CELL_WORLD));
  const iz1 = Math.min(GRID - 1, Math.floor((tz + radius + half + YARD_HALF) / CELL_WORLD));
  const out = [];
  for (let iz = iz0; iz <= iz1; iz++) {
    for (let ix = ix0; ix <= ix1; ix++) {
      const cx = (ix + 0.5) * CELL_WORLD - YARD_HALF;
      const cz = (iz + 0.5) * CELL_WORLD - YARD_HALF;
      // 원 중심에서 칸 사각형까지의 최단 거리(사각형이 원에 닿으면 포함)
      const ddx = Math.max(Math.abs(cx - tx) - half, 0);
      const ddz = Math.max(Math.abs(cz - tz) - half, 0);
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 <= r2) out.push({ idx: iz * GRID + ix, d2, cd: (cx - tx) * (cx - tx) + (cz - tz) * (cz - tz) });
    }
  }
  out.sort((a, b) => a.cd - b.cd || a.idx - b.idx);
  return out.map((o) => o.idx);
}

/** 반경 안에서 아직 안 벗긴 칸 중 가장 가까운 것 limit개 */
export function pickPeelCells(peeled, tx, tz, radius, limit) {
  if (limit <= 0) return [];
  const cand = peelCandidates(tx, tz, radius);
  const out = [];
  for (const idx of cand) {
    if (!peeled[idx]) { out.push(idx); if (out.length >= limit) break; }
  }
  return out;
}

/** 바라보는 방향(yaw)과 도구 offset으로 벗기기 중심점 계산 */
export function peelTarget(x, z, yaw, toolId) {
  const t = TOOL_BY_ID[toolId] || TOOL_BY_ID.bare;
  return { x: x + Math.sin(yaw) * t.offset, z: z + Math.cos(yaw) * t.offset, radius: t.radius };
}

export function isInStickZone(x, z) {
  return Math.abs(x - BOARD.x) <= STICK_ZONE.xHalf && z >= STICK_ZONE.zMin && z <= STICK_ZONE.zMax;
}

/** 울타리·게시판 충돌을 반영해 이동 위치 보정 */
export function resolveMove(nx, nz) {
  let x = clamp(nx, -PLAY_BOUND, PLAY_BOUND);
  let z = clamp(nz, -PLAY_BOUND, PLAY_BOUND);
  // 게시판 받침 박스
  if (Math.abs(x - BOARD.x) < BOARD_BLOCK.xHalf && z < BOARD_BLOCK.zMax) {
    // 가장 가까운 바깥쪽으로 밀어낸다
    const pushFront = BOARD_BLOCK.zMax - z;
    const pushSide = BOARD_BLOCK.xHalf - Math.abs(x - BOARD.x);
    if (pushFront <= pushSide) z = BOARD_BLOCK.zMax;
    else x = BOARD.x + Math.sign(x - BOARD.x || 1) * BOARD_BLOCK.xHalf;
    x = clamp(x, -PLAY_BOUND, PLAY_BOUND);
    z = clamp(z, -PLAY_BOUND, PLAY_BOUND);
  }
  return { x, z };
}

/** 도구 구매 가능 여부 */
export function canBuyTool(player, toolId) {
  const t = TOOL_BY_ID[toolId];
  if (!t) return { ok: false, code: 'unknown_tool', message: '없는 도구예요.' };
  if ((player.tools || ['bare']).includes(toolId)) return { ok: false, code: 'already_owned', message: '이미 가진 도구예요.' };
  if ((player.balance || 0) < t.price) return { ok: false, code: 'insufficient_funds', message: `$${t.price}이 필요해요. 잔액이 부족해요.` };
  return { ok: true, cost: t.price, tool: t };
}

/** 강화 구매 가능 여부 */
export function canBuyUpgrade(player, kind) {
  const u = UPGRADE_BY_ID[kind];
  if (!u) return { ok: false, code: 'unknown_upgrade', message: '없는 강화예요.' };
  const lv = Number(player.upgrades && player.upgrades[kind]) || 0;
  if (lv >= u.max) return { ok: false, code: 'max_level', message: '이미 최고 레벨이에요.' };
  const cost = u.costs[lv];
  if ((player.balance || 0) < cost) return { ok: false, code: 'insufficient_funds', message: `$${cost}이 필요해요. 잔액이 부족해요.` };
  return { ok: true, cost, level: lv + 1, upgrade: u };
}

export function sanitizeName(raw) {
  let s = String(raw == null ? '' : raw).replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 12);
  if (!s) s = '정원사';
  return s;
}
export function sanitizeRoomCode(raw) {
  const s = String(raw == null ? '' : raw).toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 10);
  return s;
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
export function pct(a, b) { return b > 0 ? (a / b) * 100 : 0; }
export function formatPct(a, b) { return pct(a, b).toFixed(1) + '%'; }
