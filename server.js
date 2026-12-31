// 《Peel the Earth 3D》 v2.0.0 — 행성 스케일 Express + ws 실시간 협동 서버
// 핵심 루프: 박피(peel) → 가방에 싣기 → 지도 테이블에 붙이기(stick) → 1 cm²당 $1
// 세계 상태(벗긴 타일 청크·국가별 진행·플레이어 글로벌 진행)는 Neon Postgres(peel_* 테이블)에 영구 저장된다.
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import * as SH from './public/js/shared.js';
import { tileInfo } from './public/js/terrain.js';
import { createStore } from './lib/db.js';

const {
  VERSION, APP_NAME, MAX_PLAYERS, EARN_PER_CM2, COLORS, TOOLS, TOOL_BY_ID, UPGRADES, COUNTRY_BY_CODE, COUNTRIES, COUNTRY_COUNT,
  EARTH_LAND_CM2, EARTH_LAND_KM2, DEFAULT_COUNTRY, DEFAULT_ROOM, DEFAULT_TOOL, SPAWN,
  TILE_WORLD, CHUNK_TILES, CHUNK_CELLS, CHUNK_WORLD, WORLD_LIMIT, CAMP_PROTECT_RADIUS,
  clamp, bagCapacity, effectivePeelRate, stickRate, calcEarn, peelTarget, tilesInRadius,
  isInStickZone, isProtectedTile, resolveMove, canBuyTool, canBuyUpgrade,
  sanitizeName, sanitizeRoomCode, sanitizeCountry, sanitizeChat, sanitizeClientId, makeRoomCode, formatDuration, formatMoney,
  chunkOfTile, tileLocalIndex, chunkKey, maskToHex, hexToMask, newMask, maskCount, countryAreaCm2, formatPctSmart,
} = SH;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4190;
const TICK_MS = 50;
const STATE_EVERY = 2;        // 100ms 마다 상태 스냅샷
const WORLD_FLUSH_MS = 600;   // 희소 청크·국가 진행 디바운스 저장

const store = await createStore();
await store.init();

// ============================================================
// 월드 상태 (전 지구 공유 · 희소 청크)
// ============================================================
const world = {
  countries: new Map(),   // code -> { code, area, peeled, pumped, stuck, covered, done, chunks: Map(key -> {mask, peeledCount, dirty}), dirty, loaded }
  earthCovered: 0,
  earthTotal: EARTH_LAND_CM2,
  dirtyCountries: new Set(),
  dirtyChunks: new Set(), // `${code}|${cx}|${cz}`
  pendingCountryBc: new Set(),
};

function makeCountryRt(code) {
  const c = COUNTRY_BY_CODE[code];
  return {
    code, area: countryAreaCm2(code), peeled: 0, pumped: 0, stuck: 0, covered: 0, done: false,
    chunks: new Map(), dirty: false, loaded: false, loading: null, biome: c.biome, lat: c.lat, lon: c.lon,
  };
}
function countrySummary(c) {
  return { code: c.code, peeled: c.peeled, pumped: c.pumped, stuck: c.stuck, covered: c.covered, done: c.done };
}
function recomputeCovered(c) {
  const before = c.covered;
  c.covered = Math.min(c.area, c.peeled + c.pumped);
  c.done = c.area > 0 && c.covered >= c.area - 0.5;
  world.earthCovered = Math.max(0, world.earthCovered + (c.covered - before));
}
async function ensureCountry(code) {
  let c = world.countries.get(code);
  if (!c) { c = makeCountryRt(code); world.countries.set(code, c); }
  if (c.loaded) return c;
  if (c.loading) { await c.loading; return c; }
  c.loading = (async () => {
    const [prog, rows] = await Promise.all([store.getCountryProgress(code), store.loadCountryChunks(code)]);
    if (prog) { c.peeled = prog.peeled || 0; c.pumped = prog.pumped || 0; c.stuck = prog.stuck || 0; }
    for (const r of rows) {
      const mask = hexToMask(r.mask);
      c.chunks.set(chunkKey(r.cx, r.cz), { cx: r.cx, cz: r.cz, mask, peeledCount: maskCount(mask), dirty: false });
    }
    recomputeCovered(c);
    c.loaded = true;
    c.loading = null;
  })();
  await c.loading;
  return c;
}
function getChunk(c, cx, cz) { return c.chunks.get(chunkKey(cx, cz)); }
function getOrCreateChunk(c, cx, cz) {
  const key = chunkKey(cx, cz);
  let ch = c.chunks.get(key);
  if (!ch) { ch = { cx, cz, mask: newMask(), peeledCount: 0, dirty: true }; c.chunks.set(key, ch); }
  ch.dirty = true;
  world.dirtyChunks.add(`${c.code}|${cx}|${cz}`);
  return ch;
}
function markCountryDirty(c) {
  c.dirty = true;
  world.dirtyCountries.add(c.code);
  world.pendingCountryBc.add(c.code);
}
async function flushWorld() {
  if (world.dirtyCountries.size === 0 && world.dirtyChunks.size === 0 && world.pendingCountryBc.size === 0) return;
  const dc = [...world.dirtyCountries]; world.dirtyCountries.clear();
  for (const code of dc) {
    const c = world.countries.get(code); if (!c) continue; c.dirty = false;
    await store.saveCountryProgress(code, { peeled: Math.round(c.peeled), pumped: Math.round(c.pumped), stuck: Math.round(c.stuck) });
  }
  const dch = [...world.dirtyChunks]; world.dirtyChunks.clear();
  for (const k of dch) {
    const [code, cx, cz] = k.split('|');
    const c = world.countries.get(code); if (!c) continue;
    const ch = getChunk(c, Number(cx), Number(cz)); if (!ch || !ch.dirty) continue;
    ch.dirty = false;
    await store.saveChunk(code, Number(cx), Number(cz), maskToHex(ch.mask), ch.peeledCount, ch.peeledCount * 0 /* 면적은 국가 진행에 별도 집계 */);
  }
  const bc = [...world.pendingCountryBc]; world.pendingCountryBc.clear();
  for (const code of bc) {
    const c = world.countries.get(code); if (!c) continue;
    broadcastAll({ t: 'country', country: countrySummary(c), earthCovered: world.earthCovered });
  }
}
const flushTimer = setInterval(() => { flushWorld().catch((e) => console.warn('[flush]', e.message)); }, WORLD_FLUSH_MS);

// ============================================================
// 방 런타임 (실시간 협동 세션 · 최대 4명 · ?room=CODE)
// ============================================================
const rooms = new Map();
const playerCache = new Map();    // clientId -> 글로벌 플레이어(메모리 권위 · 재접속 즉시 반영)
const playersDirty = new Set();   // 글로벌 플레이어 저장 대기
let flushPlayersTimer = null;
function markPlayerDirty(p) {
  playersDirty.add(p);
  if (flushPlayersTimer) return;
  flushPlayersTimer = setTimeout(async () => {
    flushPlayersTimer = null;
    const list = [...playersDirty]; playersDirty.clear();
    for (const pl of list) await store.saveWorldPlayer(pl);
  }, 500);
}
async function flushPlayersNow() {
  if (flushPlayersTimer) { clearTimeout(flushPlayersTimer); flushPlayersTimer = null; }
  const list = [...playersDirty]; playersDirty.clear();
  for (const pl of list) await store.saveWorldPlayer(pl);
}

function buildRoomRt(code, isPublic = false) {
  return {
    code, isPublic: !!isPublic, createdAtMs: Date.now(),
    sessions: new Map(), nextId: 1, chain: Promise.resolve(),
  };
}
async function ensureRoom(code, { isPublic = false } = {}) {
  const up = sanitizeRoomCode(code);
  if (!up) return null;
  if (rooms.has(up)) return rooms.get(up);
  // v1 호환: 방 기록도 무손실로 남겨둔다(peel_rooms).
  let ex = await store.getRoom(up);
  if (!ex) {
    try { ex = await store.createRoom({ code: up, isPublic, creatorName: null, yardNo: 1, totalCells: 0 }); } catch (_) {}
    if (ex && ex.code && ex.code !== up) {
      ex = await store.getRoom(ex.code) || ex;
    }
  }
  const finalCode = ex && ex.code && rooms.has(ex.code) ? ex.code : up;
  if (rooms.has(finalCode)) return rooms.get(finalCode);
  const rt = buildRoomRt(finalCode, isPublic || !!(ex && ex.is_public));
  rooms.set(finalCode, rt);
  return rt;
}
function roomSummary(room) {
  return { code: room.code, isPublic: room.isPublic, online: room.sessions.size, startedAt: room.createdAtMs };
}
function onlineList(room) {
  return [...room.sessions.values()].map((s) => ({
    id: s.id, clientId: s.clientId, name: s.name, colorIdx: s.colorIdx, tool: s.player.tool, country: s.country,
    x: s.x, z: s.z, yaw: s.yaw, anim: s.anim, acting: s.acting,
  }));
}

// ============================================================
// HTTP · WebSocket
// ============================================================
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));
const PUBLIC_DIR = path.join(__dirname, 'public');
app.use(express.static(PUBLIC_DIR, {
  maxAge: 0, etag: true,
  setHeaders(res, filePath) {
    if (/\.(html|js|css)$/i.test(filePath)) res.setHeader('Cache-Control', 'no-cache');
  },
}));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 16 * 1024 });

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast(room, obj, except = null) {
  const text = JSON.stringify(obj);
  for (const s of room.sessions.values()) if (s.ws !== except && s.ws.readyState === 1) s.ws.send(text);
}
function broadcastAll(obj, pred = null) {
  const text = JSON.stringify(obj);
  for (const room of rooms.values()) for (const s of room.sessions.values()) {
    if (pred && !pred(s)) continue;
    if (s.ws.readyState === 1) s.ws.send(text);
  }
}
function touchedCountries() {
  const out = [];
  for (const c of world.countries.values()) if (c.loaded && (c.peeled > 0 || c.pumped > 0 || c.stuck > 0)) out.push(countrySummary(c));
  return out;
}
function worldSnapshot() {
  return { earthCovered: world.earthCovered, earthTotal: world.earthTotal, earthPct: formatPctSmart(world.earthCovered, world.earthTotal), countries: touchedCountries() };
}

function sessionBlocked(s, reason) {
  const now = Date.now();
  if (s.lastBlockedReason === reason && now - s.lastBlockedAt < 900) return;
  s.lastBlockedReason = reason; s.lastBlockedAt = now;
  send(s.ws, { t: 'blocked', reason, country: s.country, tool: s.player.tool });
}

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  let session = null;

  ws.on('message', async (raw) => {
    let msg; try { msg = JSON.parse(String(raw)); } catch (_) { return; }
    if (!msg || typeof msg.t !== 'string') return;
    if (msg.t === 'ping') { send(ws, { t: 'pong', ts: msg.ts }); return; }

    if (msg.t === 'join') {
      if (session) { send(ws, { t: 'error', code: 'already_joined', message: '이미 입장했어요.' }); return; }
      try {
        const wantCode = sanitizeRoomCode(msg.room);
        const room = wantCode ? await ensureRoom(wantCode, { isPublic: false }) : await ensureRoom(DEFAULT_ROOM, { isPublic: true });
        if (!room) { send(ws, { t: 'error', code: 'bad_room', message: '방 코드가 올바르지 않아요.' }); return; }
        if (room.sessions.size >= MAX_PLAYERS) {
          send(ws, { t: 'error', code: 'room_full', message: `이 방은 정원(${MAX_PLAYERS}명)이 가득 찼어요. 다른 방을 만들거나 입장해 주세요.`, room: room.code });
          return;
        }
        const name = sanitizeName(msg.name);
        const clientId = sanitizeClientId(msg.clientId) || ('c' + Math.random().toString(36).slice(2, 10));
        for (const s of room.sessions.values()) {
          if (s.clientId === clientId) { try { s.ws.close(4002, 'replaced'); } catch (_) {} room.sessions.delete(s.ws); }
        }
        // 글로벌 플레이어 불러오기(메모리 캐시 우선 → 없으면 DB에서)
        let player = playerCache.get(clientId);
        if (!player) {
          player = await store.loadWorldPlayer(clientId);
          if (!player) {
            const usedColors = new Set();
            for (const s of room.sessions.values()) usedColors.add(s.colorIdx);
            let colorIdx = 0; while (usedColors.has(colorIdx) && colorIdx < COLORS.length - 1) colorIdx++;
            player = {
              clientId, name, colorIdx, tool: DEFAULT_TOOL, tools: [DEFAULT_TOOL], balance: 0, carried: 0, peeled: 0, stuck: 0,
              upgrades: { bag: 0, speed: 0, move: 0 }, country: DEFAULT_COUNTRY,
            };
          }
          playerCache.set(clientId, player);
        }
        if (msg.name) player.name = name;
        const wantCountry = sanitizeCountry(msg.country) || sanitizeCountry(player.country) || DEFAULT_COUNTRY;
        player.country = wantCountry;
        // 도구/업그레이드 정합성 보정
        if (!TOOL_BY_ID[player.tool]) player.tool = DEFAULT_TOOL;
        if (!Array.isArray(player.tools) || !player.tools.includes(DEFAULT_TOOL)) player.tools = [DEFAULT_TOOL, ...(player.tools || []).filter((t) => TOOL_BY_ID[t])];
        player.upgrades = Object.assign({ bag: 0, speed: 0, move: 0 }, player.upgrades || {});
        await ensureCountry(wantCountry);
        session = {
          id: room.nextId++, ws, room, clientId, player, name: player.name, colorIdx: player.colorIdx, country: wantCountry,
          x: SPAWN.x + (Math.random() - 0.5) * 1.2, z: SPAWN.z + (Math.random() - 0.5) * 0.8, yaw: SPAWN.yaw,
          anim: 'idle', acting: false, acc: 0, lastMode: null, lastBlockedReason: null, lastBlockedAt: 0,
        };
        ws._session = session;
        room.sessions.set(ws, session);
        markPlayerDirty(player);
        const c = world.countries.get(wantCountry);
        send(ws, {
          t: 'welcome',
          you: { id: session.id, clientId, name: player.name, colorIdx: player.colorIdx, country: wantCountry, x: session.x, z: session.z, yaw: session.yaw },
          player: {
            tool: player.tool, tools: player.tools.slice(), balance: player.balance, carried: player.carried,
            peeled: player.peeled, stuck: player.stuck, upgrades: { ...player.upgrades }, country: player.country,
            cap: bagCapacity(player.upgrades, player.tool),
          },
          room: { ...roomSummary(room), players: [...room.sessions.values()].map((s) => ({ name: s.name, colorIdx: s.colorIdx, stuck: s.player.stuck, peeled: s.player.peeled })) },
          online: onlineList(room),
          world: worldSnapshot(),
          country: countrySummary(c),
          serverNow: Date.now(),
        });
        broadcast(room, { t: 'peer', peer: onlineList(room).find((o) => o.id === session.id) }, ws);
      } catch (e) { console.warn('[join]', e.message); send(ws, { t: 'error', code: 'join_failed', message: '입장에 실패했어요.' }); }
      return;
    }

    if (!session) { send(ws, { t: 'error', code: 'not_joined', message: '먼저 입장해 주세요.' }); return; }
    const room = session.room, player = session.player;

    // ---------- 테스트 전용 훅(PEEL_TEST_HOOKS=1 일 때만 존재) ----------
    if (process.env.PEEL_TEST_HOOKS === '1' && msg.t === '__testGrant') {
      if (msg.tool && TOOL_BY_ID[msg.tool] && !player.tools.includes(msg.tool)) player.tools.push(msg.tool);
      if (msg.tool && TOOL_BY_ID[msg.tool]) player.tool = msg.tool;
      if (msg.balance != null && Number.isFinite(Number(msg.balance))) player.balance = Math.max(0, Math.floor(Number(msg.balance)));
      if (msg.addBalance != null && Number.isFinite(Number(msg.addBalance))) player.balance = Math.max(0, Math.floor(player.balance + Number(msg.addBalance)));
      if (msg.upgrades && typeof msg.upgrades === 'object') {
        for (const k of ['bag', 'speed', 'move']) if (Number.isFinite(Number(msg.upgrades[k]))) player.upgrades[k] = Math.max(0, Math.floor(Number(msg.upgrades[k])));
      }
      markPlayerDirty(player);
      send(ws, { t: 'tool', id: session.id, tool: player.tool, tools: [...player.tools], balance: player.balance, cap: bagCapacity(player.upgrades, player.tool) });
      send(ws, { t: 'upgrade', id: session.id, upgrades: { ...player.upgrades }, balance: player.balance, kind: 'grant', level: 0, cap: bagCapacity(player.upgrades, player.tool) });
      return;
    }
    if (process.env.PEEL_TEST_HOOKS === '1' && msg.t === '__testSetCountry') {
      const code = sanitizeCountry(msg.country);
      if (!code) return;
      const c = await ensureCountry(code);
      const frac = clamp(Number(msg.frac) || 0, 0, 1);
      const target = c.area * frac;
      const pumped = target * clamp(Number(msg.pumpedFrac) || 0, 0, 1);
      c.peeled = Math.max(0, target - pumped); c.pumped = pumped;
      if (msg.stuck != null) c.stuck = Number(msg.stuck) || 0;
      recomputeCovered(c);
      markCountryDirty(c);
      await flushWorld();
      broadcastAll({ t: 'country', country: countrySummary(c), earthCovered: world.earthCovered });
      return;
    }

    if (msg.t === 'move') {
      const mv = resolveMove(Number(msg.x) || 0, Number(msg.z) || 0);
      session.x = mv.x; session.z = mv.z;
      if (Number.isFinite(Number(msg.yaw))) session.yaw = Number(msg.yaw);
      session.anim = ['idle', 'walk', 'peel', 'stick'].includes(msg.anim) ? msg.anim : 'idle';
      return;
    }
    if (msg.t === 'act') {
      session.acting = !!msg.on;
      if (!session.acting) session.acc = 0;
      return;
    }
    if (msg.t === 'home') {
      session.x = SPAWN.x; session.z = SPAWN.z; session.yaw = SPAWN.yaw; session.anim = 'idle';
      send(ws, { t: 'home', x: session.x, z: session.z, yaw: session.yaw });
      return;
    }
    if (msg.t === 'travel') {
      const code = sanitizeCountry(msg.country);
      if (!code) { send(ws, { t: 'error', code: 'bad_country', message: '없는 나라예요.' }); return; }
      const c = await ensureCountry(code);
      session.country = code; player.country = code; session.acting = false; session.acc = 0; session.lastMode = null;
      session.x = SPAWN.x; session.z = SPAWN.z; session.yaw = SPAWN.yaw; session.anim = 'idle';
      markPlayerDirty(player);
      send(ws, { t: 'traveled', country: code, x: session.x, z: session.z, yaw: session.yaw, countrySummary: countrySummary(c), earthCovered: world.earthCovered });
      broadcast(room, { t: 'peer', peer: onlineList(room).find((o) => o.id === session.id) });
      return;
    }
    if (msg.t === 'reqChunks') {
      const list = Array.isArray(msg.list) ? msg.list.slice(0, 64) : [];
      const c = await ensureCountry(session.country);
      const out = [];
      for (const item of list) {
        if (!Array.isArray(item)) continue;
        const cx = Math.trunc(Number(item[0])), cz = Math.trunc(Number(item[1]));
        if (!Number.isFinite(cx) || !Number.isFinite(cz)) continue;
        const ch = getChunk(c, cx, cz);
        if (ch && ch.peeledCount > 0) out.push({ cx, cz, mask: maskToHex(ch.mask), peeledCount: ch.peeledCount });
      }
      send(ws, { t: 'chunks', country: session.country, list: out });
      return;
    }
    if (msg.t === 'chat') {
      const text = sanitizeChat(msg.text);
      if (!text) return;
      broadcast(room, { t: 'chat', id: session.id, name: session.name, colorIdx: session.colorIdx, text, at: Date.now() });
      return;
    }
    if (msg.t === 'buyTool') {
      const chk = canBuyTool(player, msg.tool);
      if (!chk.ok) { send(ws, { t: 'error', code: chk.code, message: chk.message }); return; }
      player.balance -= chk.cost; player.tools.push(chk.tool.id); player.tool = chk.tool.id;
      markPlayerDirty(player);
      send(ws, { t: 'tool', id: session.id, tool: player.tool, tools: [...player.tools], balance: player.balance, bought: chk.tool.id, cap: bagCapacity(player.upgrades, player.tool) });
      return;
    }
    if (msg.t === 'equip') {
      const id = String(msg.tool || '');
      if (!TOOL_BY_ID[id]) return;
      if (!player.tools.includes(id)) { send(ws, { t: 'error', code: 'not_owned', message: '아직 가진 도구가 아니에요.' }); return; }
      player.tool = id; markPlayerDirty(player);
      send(ws, { t: 'tool', id: session.id, tool: player.tool, tools: [...player.tools], balance: player.balance, cap: bagCapacity(player.upgrades, player.tool) });
      return;
    }
    if (msg.t === 'buyUpgrade') {
      const chk = canBuyUpgrade(player, msg.kind);
      if (!chk.ok) { send(ws, { t: 'error', code: chk.code, message: chk.message }); return; }
      player.balance -= chk.cost; player.upgrades[chk.upgrade.id] = chk.level;
      markPlayerDirty(player);
      send(ws, { t: 'upgrade', id: session.id, upgrades: { ...player.upgrades }, balance: player.balance, kind: chk.upgrade.id, level: chk.level, cap: bagCapacity(player.upgrades, player.tool) });
      return;
    }
    if (msg.t === 'rename') {
      const name = sanitizeName(msg.name);
      session.name = name; player.name = name; markPlayerDirty(player);
      broadcast(room, { t: 'peer', peer: onlineList(room).find((o) => o.id === session.id) });
      return;
    }
  });

  ws.on('close', () => {
    const s = ws._session; if (!s) return;
    const room = s.room;
    if (room.sessions.get(ws) === s) room.sessions.delete(ws);
    if (s.acting) s.acting = false;
    markPlayerDirty(s.player);
    broadcast(room, { t: 'leave', id: s.id });
  });
  ws.on('error', () => {});
});

// ============================================================
// 게임 틱 (20Hz) — 박피/붙이기 시뮬레이션
// ============================================================
let tickCount = 0;
function gameTick() {
  const dt = TICK_MS / 1000;
  tickCount++;
  for (const room of rooms.values()) {
    if (!room.sessions.size) continue;
    for (const s of room.sessions.values()) {
      const player = s.player;
      const c = world.countries.get(s.country);
      if (!s.acting || !c) { s.acc = Math.max(0, s.acc - dt * 4); s.lastMode = null; continue; }
      const nearBoard = isInStickZone(s.x, s.z);
      const mode = nearBoard ? 'stick' : 'peel';
      if (s.lastMode !== mode) { s.lastMode = mode; s.acc = 0; }

      if (mode === 'stick') {
        // ---------- 세계 지도 테이블에 붙이기 ----------
        if (player.carried <= 0) { s.acc = 0; continue; }
        const cap = bagCapacity(player.upgrades, player.tool);
        const sr = stickRate(cap);
        s.acc = Math.min(s.acc + sr * dt, sr * 0.25 + 1);
        let n = Math.floor(s.acc);
        if (n <= 0) continue;
        n = Math.min(n, Math.floor(player.carried));
        if (n <= 0) { s.acc = 0; continue; }
        s.acc -= n;
        player.carried -= n; player.stuck += n; player.balance += calcEarn(n); c.stuck += n;
        markCountryDirty(c); markPlayerDirty(player);
        broadcastAll({
          t: 'stick', by: s.id, country: s.country, cm2: n, earned: calcEarn(n),
          balance: player.balance, carried: player.carried, stuck: player.stuck, ctry: countrySummary(c),
        });
        continue;
      }

      // ---------- 잔디·숲·물 박피 ----------
      const tool = TOOL_BY_ID[player.tool] || TOOL_BY_ID.bare;
      const cap = bagCapacity(player.upgrades, player.tool);
      if (c.done) { sessionBlocked(s, 'done'); s.acc = 0; continue; }
      if (player.carried + tool.tileCm2 > cap) { sessionBlocked(s, 'bag'); s.acc = 0; continue; }
      const rate = effectivePeelRate(player.tool, player.upgrades); // 타일/초
      s.acc = Math.min(s.acc + rate * dt, rate * 0.25 + 1);
      let want = Math.floor(s.acc);
      if (want <= 0) continue;
      const tgt = peelTarget(s.x, s.z, s.yaw, player.tool);
      const cands = tilesInRadius(tgt.x, tgt.z, tgt.radius);
      let remaining = Math.max(0, c.area - c.covered);
      if (remaining <= 0) { sessionBlocked(s, 'done'); s.acc = 0; continue; }

      const peeledTiles = [];
      let yielded = 0, pumpedCount = 0, forestFelled = 0, blockReason = null;
      let space = cap - player.carried;
      for (const cand of cands) {
        if (want <= 0 || space < 1) break;
        const cx = chunkOfTile(cand.ix), cz = chunkOfTile(cand.iz);
        const ch = getChunk(c, cx, cz);
        const li = tileLocalIndex(cand.ix, cand.iz, cx, cz);
        if (ch && ch.mask[li]) continue;
        if (isProtectedTile(cand.ix, cand.iz)) continue;
        const info = tileInfo(s.country, cand.ix, cand.iz);
        if (info.water && !tool.canPumpWater) { if (!blockReason) blockReason = 'water'; continue; }
        if (info.forest && !tool.canFellForest) { if (!blockReason) blockReason = 'forest'; continue; }
        const fullYield = tool.tileCm2;
        if (space < fullYield && remaining > space) break; // 가방에 한 타일도 안 들어감
        const yieldCm2 = Math.min(fullYield, remaining, space);
        if (yieldCm2 <= 0) break;
        const chunk = getOrCreateChunk(c, cx, cz);
        chunk.mask[li] = 1; chunk.peeledCount++;
        if (info.water) { c.pumped += yieldCm2; pumpedCount++; } else c.peeled += yieldCm2;
        if (info.forest) forestFelled++;
        recomputeCovered(c);
        remaining = Math.max(0, c.area - c.covered);
        yielded += yieldCm2; space -= yieldCm2; want--;
        peeledTiles.push(cx, cz, li);
        if (remaining <= 0.5) break;
      }

      if (peeledTiles.length) {
        s.acc = Math.max(0, s.acc - peeledTiles.length);
        player.carried += yielded; player.peeled += yielded;
        markCountryDirty(c); markPlayerDirty(player);
        const tiles = [];
        for (let i = 0; i < peeledTiles.length; i += 3) tiles.push([peeledTiles[i], peeledTiles[i + 1], peeledTiles[i + 2]]);
        broadcastAll({
          t: 'peel', by: s.id, country: s.country, tiles, yielded, pumped: pumpedCount, forestFelled, tool: player.tool,
          carried: player.carried, cap, peeled: player.peeled, ctry: countrySummary(c), earthCovered: world.earthCovered,
        }, (x) => x.country === s.country);
        if (c.done) sessionBlocked(s, 'done');
      } else {
        s.acc = Math.min(s.acc, 0.99);
        if (blockReason) sessionBlocked(s, blockReason);
      }
    }

    if (tickCount % STATE_EVERY === 0) {
      broadcast(room, {
        t: 'state',
        earthCovered: world.earthCovered,
        players: [...room.sessions.values()].map((s) => ({
          id: s.id, clientId: s.clientId, name: s.name, colorIdx: s.colorIdx, tool: s.player.tool, country: s.country,
          x: Math.round(s.x * 1000) / 1000, z: Math.round(s.z * 1000) / 1000, yaw: Math.round(s.yaw * 1000) / 1000,
          anim: s.anim, acting: s.acting, carried: s.player.carried, cap: bagCapacity(s.player.upgrades, s.player.tool),
          balance: s.player.balance, peeled: s.player.peeled, stuck: s.player.stuck,
        })),
      });
    }
  }
}
const tickTimer = setInterval(gameTick, TICK_MS);

const aliveTimer = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { try { ws.terminate(); } catch (_) {} continue; }
    ws.isAlive = false; try { ws.ping(); } catch (_) {}
  }
}, 30000);

// ============================================================
// HTTP API
// ============================================================
app.get('/', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.get('/api/health', async (_req, res) => {
  const t0 = Date.now();
  let dbConnected = false;
  try { const lat = await store.ping(); dbConnected = lat >= 0; } catch (_) {}
  let online = 0; for (const r of rooms.values()) online += r.sessions.size;
  res.setHeader('Cache-Control', 'no-cache');
  res.json({
    ok: true, name: APP_NAME, version: VERSION,
    db: { connected: dbConnected, driver: store.driver, latencyMs: Date.now() - t0 },
    uptimeSec: Math.round(process.uptime()), rooms: rooms.size, online,
    countryCount: COUNTRY_COUNT, chunkTiles: CHUNK_TILES, maxPlayers: MAX_PLAYERS,
    earth: { coveredCm2: world.earthCovered, totalCm2: world.earthTotal, pct: formatPctSmart(world.earthCovered, world.earthTotal) },
  });
});

app.get('/api/config', async (_req, res) => {
  let pub = null;
  try { const rt = await ensureRoom(DEFAULT_ROOM, { isPublic: true }); pub = roomSummary(rt); } catch (_) {}
  res.setHeader('Cache-Control', 'no-cache');
  res.json({
    version: VERSION, maxPlayers: MAX_PLAYERS, earnPerCm2: EARN_PER_CM2,
    tools: TOOLS, upgrades: UPGRADES, colors: COLORS,
    tileWorld: TILE_WORLD, chunkTiles: CHUNK_TILES, chunkWorld: CHUNK_WORLD, worldLimit: WORLD_LIMIT,
    defaultCountry: DEFAULT_COUNTRY, defaultRoom: DEFAULT_ROOM, publicRoom: pub,
    countryCount: COUNTRY_COUNT, earth: { landKm2: EARTH_LAND_KM2, landCm2: EARTH_LAND_CM2 },
    countries: COUNTRIES.map((c) => ({ code: c.code, nameKo: c.nameKo, nameEn: c.nameEn, continent: c.continent, biome: c.biome, lat: c.lat, lon: c.lon, areaKm2: c.areaKm2 })),
  });
});

app.get('/api/countries', (_req, res) => {
  res.setHeader('Cache-Control', 'no-cache');
  res.json({ ok: true, count: COUNTRY_COUNT, earthLandKm2: EARTH_LAND_KM2, countries: COUNTRIES.map((c) => ({ code: c.code, nameKo: c.nameKo, nameEn: c.nameEn, continent: c.continent, biome: c.biome, lat: c.lat, lon: c.lon, areaKm2: c.areaKm2 })) });
});

app.get('/api/countries/:code', async (req, res) => {
  const code = sanitizeCountry(req.params.code);
  if (!code) return res.status(404).json({ ok: false, error: 'not_found' });
  const c = await ensureCountry(code);
  res.setHeader('Cache-Control', 'no-cache');
  res.json({ ok: true, country: COUNTRY_BY_CODE[code], progress: countrySummary(c) });
});

app.get('/api/rooms/:code', async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!code) return res.status(400).json({ ok: false, error: 'bad_code' });
  const rt = await ensureRoom(code, { isPublic: false });
  if (!rt) return res.status(404).json({ ok: false, error: 'not_found' });
  res.setHeader('Cache-Control', 'no-cache');
  res.json({ ok: true, room: roomSummary(rt), contributors: [...rt.sessions.values()].map((s) => ({ name: s.name, colorIdx: s.colorIdx, stuck: s.player.stuck, peeled: s.player.peeled, country: s.country })).sort((a, b) => b.stuck - a.stuck) });
});

app.post('/api/rooms', async (req, res) => {
  try {
    const body = req.body || {};
    const creator = body.name ? sanitizeName(body.name) : null;
    let code = sanitizeRoomCode(body.code);
    if (code) {
      const existing = await store.getRoom(code);
      if (existing) return res.status(409).json({ ok: false, error: 'code_taken' });
    } else {
      for (let i = 0; i < 8; i++) {
        const cand = makeRoomCode();
        if (!(await store.getRoom(cand))) { code = cand; break; }
      }
    }
    if (!code) return res.status(500).json({ ok: false, error: 'code_gen_failed' });
    await store.createRoom({ code, isPublic: false, creatorName: creator, yardNo: 1, totalCells: 0 });
    const rt = await ensureRoom(code);
    res.status(201).json({ ok: true, code: rt.code, url: `/?room=${rt.code}` });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.get('/api/stats', async (_req, res) => {
  try {
    const [stats, completed] = await Promise.all([store.stats(), store.listCompleted(12)]);
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ ok: true, stats, completed, world: worldSnapshot() });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

server.listen(PORT, () => console.log(`[${APP_NAME}] v${VERSION} listening on :${PORT} (db=${store.driver}, countries=${COUNTRY_COUNT})`));

// 테스트/종료 훅
export async function shutdown() {
  clearInterval(tickTimer); clearInterval(aliveTimer); clearInterval(flushTimer);
  await flushWorld();
  await flushPlayersNow();
  wss.close(); server.close(); await store.close();
}
process.on('SIGTERM', async () => { await shutdown(); process.exit(0); });

// 테스트에서 내부 접근용 (프로덕션에서는 사용 안 함)
export { world, rooms, store };
