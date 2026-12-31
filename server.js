// 《Peel the Earth 3D》 v1.0.0 — Express + ws 실시간 협동 서버
// 권위형 게임 상태: 잔디 벗기기(peel) → 가방에 싣기 → 세계 지도에 붙이기(stick) → 1 cm²당 $1
// 모든 벗긴 칸·플레이어 진행·완료 기록은 Neon Postgres(peel_* 테이블)에 영구 저장된다.
import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import {
  VERSION, APP_NAME, GRID, TOTAL_CELLS, YARD_HALF, DEFAULT_ROOM, MAX_PLAYERS, EARN_PER_CM2, COLORS, TOOLS, TOOL_BY_ID, UPGRADES,
  STICK_RATE, SPAWN, BASE_BAG,
  clamp, bagCapacity, effectivePeelRate, calcEarn, peelTarget, pickPeelCells, isInStickZone, resolveMove,
  canBuyTool, canBuyUpgrade, sanitizeName, sanitizeRoomCode, sanitizeChat, sanitizeClientId, makeRoomCode, formatDuration,
} from './public/js/shared.js';
import { createStore } from './lib/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4190;
const TICK_MS = 50;
const STATE_EVERY = 2; // 100ms 마다 상태 스냅샷

const store = await createStore();
await store.init();

// ---------------- 방 런타임 ----------------
const rooms = new Map(); // code -> room runtime

function buildRoomRuntime(loaded) {
  const peeled = new Uint8Array(TOTAL_CELLS);
  for (const c of loaded.cells) if (Number.isInteger(c.cell_idx) && c.cell_idx >= 0 && c.cell_idx < TOTAL_CELLS) peeled[c.cell_idx] = 1;
  let peeledCount = 0;
  for (let i = 0; i < TOTAL_CELLS; i++) if (peeled[i]) peeledCount++;
  const players = new Map();
  for (const p of loaded.players) players.set(p.clientId, p);
  return {
    code: loaded.room.code,
    isPublic: !!loaded.room.is_public,
    yardNo: loaded.room.yard_no || 1,
    createdAtMs: new Date(loaded.room.created_at).getTime() || Date.now(),
    completedAt: loaded.room.completed_at ? new Date(loaded.room.completed_at).getTime() : null,
    durationMs: loaded.room.duration_ms == null ? null : Number(loaded.room.duration_ms),
    stuckTotal: Math.max(0, Number(loaded.room.stuck_total) || 0),
    peeled, peeledCount, players,
    sessions: new Map(), // ws -> session
    nextId: 1,
    dirtyPlayers: new Set(),
    flushTimer: null,
    chain: Promise.resolve(),
  };
}

function enqueue(room, fn) {
  room.chain = room.chain.then(fn).catch((e) => console.warn('[persist]', e.message));
  return room.chain;
}

function roomSummary(room) {
  return {
    code: room.code, isPublic: room.isPublic, yardNo: room.yardNo,
    peeledCount: room.peeledCount, stuckTotal: room.stuckTotal, totalCells: TOTAL_CELLS,
    completed: room.completedAt != null, completedAt: room.completedAt, durationMs: room.durationMs,
    startedAt: room.createdAtMs,
    online: room.sessions.size,
  };
}

function completionStats(room) {
  const contributors = [...room.players.values()].map((p) => ({
    name: p.name, colorIdx: p.colorIdx, stuckCm2: p.stuck, peeledCm2: p.peeled, share: TOTAL_CELLS > 0 ? p.stuck / TOTAL_CELLS : 0,
  })).sort((a, b) => b.stuckCm2 - a.stuckCm2);
  return {
    totalEarned: calcEarn(TOTAL_CELLS), peeledCm2: TOTAL_CELLS, stuckCm2: room.stuckTotal,
    durationMs: room.durationMs || (Date.now() - room.createdAtMs), contributors,
  };
}

async function ensureRoom(code, { isPublic = false, creatorName = null } = {}) {
  const up = sanitizeRoomCode(code);
  if (!up) return null;
  if (rooms.has(up)) return rooms.get(up);
  let loaded = await store.loadRoom(up);
  if (!loaded) {
    let yardNo = 1;
    if (isPublic) {
      // 같은 번호의 공개 잔디밭이 이미 있으면 다음 번호
      for (let n = 1; n < 500; n++) {
        const c = n === 1 ? DEFAULT_ROOM : `${DEFAULT_ROOM}${n}`;
        const ex = await store.getRoom(c);
        if (!ex) { yardNo = n; break; }
      }
    }
    const createdCode = isPublic ? (yardNo === 1 ? DEFAULT_ROOM : `${DEFAULT_ROOM}${yardNo}`) : up;
    if (isPublic && createdCode !== up) {
      // 공개 기본방 코드가 다르면 그 코드로 다시 확인
      if (rooms.has(createdCode)) return rooms.get(createdCode);
      loaded = await store.loadRoom(createdCode);
      if (!loaded) {
        await store.createRoom({ code: createdCode, isPublic: true, creatorName, yardNo, totalCells: TOTAL_CELLS });
        loaded = await store.loadRoom(createdCode);
      }
    } else {
      await store.createRoom({ code: up, isPublic, creatorName, yardNo: 1, totalCells: TOTAL_CELLS });
      loaded = await store.loadRoom(up);
    }
  }
  if (!loaded) return null;
  let rt = rooms.get(loaded.room.code);
  if (!rt) { rt = buildRoomRuntime(loaded); rooms.set(rt.code, rt); }
  return rt;
}

/** 기본 공개 잔디밭: 진행 중인 공개 방이 있으면 그 방, 없으면 새 공개 방 */
async function resolveDefaultPublic() {
  for (let n = 1; n < 500; n++) {
    const c = n === 1 ? DEFAULT_ROOM : `${DEFAULT_ROOM}${n}`;
    let rt = rooms.get(c);
    if (!rt) {
      const ex = await store.getRoom(c);
      if (!ex) {
        await store.createRoom({ code: c, isPublic: true, yardNo: n, totalCells: TOTAL_CELLS });
        rt = await ensureRoom(c, { isPublic: true });
        return rt;
      }
      if (ex.is_public && !ex.completed_at) rt = await ensureRoom(c);
    }
    if (rt && rt.isPublic && rt.completedAt == null) return rt;
  }
  return ensureRoom(DEFAULT_ROOM, { isPublic: true });
}

// ---------------- 저장(디바운스) ----------------
function markDirty(room, clientId) {
  if (clientId) room.dirtyPlayers.add(clientId);
  if (room.flushTimer) return;
  room.flushTimer = setTimeout(() => { room.flushTimer = null; flushRoom(room); }, 220);
}
function flushRoom(room) {
  const code = room.code;
  const stuckTotal = room.stuckTotal;
  const pls = [...room.dirtyPlayers].map((id) => room.players.get(id)).filter(Boolean).map((p) => ({ ...p, tools: [...p.tools], upgrades: { ...p.upgrades } }));
  room.dirtyPlayers.clear();
  return enqueue(room, async () => {
    await store.saveRoom(code, { stuck_total: stuckTotal });
    for (const p of pls) await store.savePlayer(code, p);
  });
}
function savePlayerNow(room, p) {
  const snap = { ...p, tools: [...p.tools], upgrades: { ...p.upgrades } };
  return enqueue(room, () => store.savePlayer(room.code, snap));
}

// ---------------- WebSocket ----------------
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
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8 * 1024 });

function send(ws, obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); }
function broadcast(room, obj, except = null) {
  const text = JSON.stringify(obj);
  for (const s of room.sessions.values()) {
    if (s.ws !== except && s.ws.readyState === 1) s.ws.send(text);
  }
}
function peeledList(room) {
  const out = [];
  for (let i = 0; i < TOTAL_CELLS; i++) if (room.peeled[i]) out.push(i);
  return out;
}
function onlineList(room) {
  return [...room.sessions.values()].map((s) => ({
    id: s.id, clientId: s.clientId, name: s.name, colorIdx: s.colorIdx, tool: s.player.tool,
    x: s.x, z: s.z, yaw: s.yaw, anim: s.anim, acting: s.acting,
  }));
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
        const room = wantCode ? await ensureRoom(wantCode, { isPublic: false }) : await resolveDefaultPublic();
        if (!room) { send(ws, { t: 'error', code: 'bad_room', message: '방 코드가 올바르지 않아요.' }); return; }
        if (room.sessions.size >= MAX_PLAYERS) {
          send(ws, { t: 'error', code: 'room_full', message: `이 방은 정원(${MAX_PLAYERS}명)이 가득 찼어요. 다른 방을 만들거나 입장해 주세요.`, room: room.code });
          return;
        }
        const name = sanitizeName(msg.name);
        let clientId = sanitizeClientId(msg.clientId) || ('c' + Math.random().toString(36).slice(2, 10));
        // 같은 clientId가 이미 접속 중이면 이전 세션 정리(새로고침 중복)
        for (const s of room.sessions.values()) {
          if (s.clientId === clientId) { try { s.ws.close(4002, 'replaced'); } catch (_) {} room.sessions.delete(s.ws); }
        }
        let player = room.players.get(clientId);
        if (!player) {
          const usedColors = new Set([...room.players.values()].map((p) => p.colorIdx));
          let colorIdx = 0; while (usedColors.has(colorIdx) && colorIdx < COLORS.length - 1) colorIdx++;
          player = {
            clientId, name, colorIdx, tool: 'bare', tools: ['bare'], balance: 0, carried: 0, peeled: 0, stuck: 0,
            upgrades: { bag: 0, speed: 0, move: 0 },
          };
          room.players.set(clientId, player);
          savePlayerNow(room, player);
        } else {
          if (name && !player.renamed) player.name = name;
          if (msg.name) player.name = name;
        }
        session = {
          id: room.nextId++, ws, room, clientId, player, name: player.name, colorIdx: player.colorIdx,
          x: SPAWN.x + (Math.random() - 0.5) * 1.6, z: SPAWN.z + (Math.random() - 0.5) * 1.2, yaw: Math.PI, anim: 'idle',
          acting: false, acc: 0, lastAct: 0,
        };
        ws._session = session;
        room.sessions.set(ws, session);
        send(ws, {
          t: 'welcome', you: { id: session.id, clientId, name: player.name, colorIdx: player.colorIdx, x: session.x, z: session.z, yaw: session.yaw },
          player: { tool: player.tool, tools: player.tools, balance: player.balance, carried: player.carried, peeled: player.peeled, stuck: player.stuck, upgrades: player.upgrades },
          room: { ...roomSummary(room), peeled: peeledList(room), players: [...room.players.values()].map((p) => ({ name: p.name, colorIdx: p.colorIdx, stuck: p.stuck, peeled: p.peeled })) },
          online: onlineList(room),
          complete: room.completedAt ? completionStats(room) : null,
          serverNow: Date.now(),
        });
        broadcast(room, { t: 'peer', peer: onlineList(room).find((o) => o.id === session.id) }, ws);
      } catch (e) { console.warn('[join]', e.message); send(ws, { t: 'error', code: 'join_failed', message: '입장에 실패했어요.' }); }
      return;
    }

    if (!session) { send(ws, { t: 'error', code: 'not_joined', message: '먼저 입장해 주세요.' }); return; }
    const room = session.room, player = session.player;

    // 테스트 전용 훅(PEEL_TEST_HOOKS=1 일 때만 존재): 100% 완료 경로를 빠르게 검증
    if (process.env.PEEL_TEST_HOOKS === '1' && msg.t === '__testNearlyDone') {
      const keep = Math.max(0, Math.min(TOTAL_CELLS - room.stuckTotal, Number(msg.carried) || 1));
      for (let i = 0; i < TOTAL_CELLS; i++) if (!room.peeled[i]) { room.peeled[i] = 1; room.peeledCount++; }
      const skipped = (TOTAL_CELLS - keep) - room.stuckTotal;
      if (skipped > 0) { player.stuck += skipped; player.balance += calcEarn(skipped); }
      room.stuckTotal = TOTAL_CELLS - keep;
      player.carried = keep;
      enqueue(room, async () => {
        await store.saveRoom(room.code, { stuck_total: room.stuckTotal });
        await store.addCells(room.code, peeledList(room).map((idx) => ({ idx, by: player.name })));
        await store.savePlayer(room.code, { ...player, tools: [...player.tools], upgrades: { ...player.upgrades } });
      });
      send(ws, { t: 'sync', peeledCount: room.peeledCount, stuckTotal: room.stuckTotal, carried: player.carried, peeled: peeledList(room) });
      return;
    }

    // 테스트/검수 전용 훅(PEEL_TEST_HOOKS=1 일 때만 존재): 도구·잔액 지급
    if (process.env.PEEL_TEST_HOOKS === '1' && msg.t === '__testGrant') {
      if (msg.tool && TOOL_BY_ID[msg.tool] && !player.tools.includes(msg.tool)) player.tools.push(msg.tool);
      if (msg.tool) player.tool = msg.tool;
      if (Number.isFinite(Number(msg.balance))) player.balance = Math.max(0, Math.floor(Number(msg.balance)));
      if (msg.upgrades && typeof msg.upgrades === 'object') {
        for (const k of ['bag', 'speed', 'move']) if (Number.isFinite(Number(msg.upgrades[k]))) player.upgrades[k] = Math.max(0, Math.min(5, Math.floor(Number(msg.upgrades[k]))));
      }
      savePlayerNow(room, player);
      send(ws, { t: 'tool', id: session.id, tool: player.tool, tools: [...player.tools], balance: player.balance });
      send(ws, { t: 'upgrade', id: session.id, upgrades: { ...player.upgrades }, balance: player.balance, kind: 'grant', level: 0 });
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
      if (session.acting) session.lastAct = Date.now();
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
      savePlayerNow(room, player);
      send(ws, { t: 'tool', id: session.id, tool: player.tool, tools: [...player.tools], balance: player.balance, bought: chk.tool.id });
      return;
    }
    if (msg.t === 'equip') {
      const id = String(msg.tool || '');
      if (!TOOL_BY_ID[id]) return;
      if (!player.tools.includes(id)) { send(ws, { t: 'error', code: 'not_owned', message: '아직 가진 도구가 아니에요.' }); return; }
      player.tool = id; savePlayerNow(room, player);
      send(ws, { t: 'tool', id: session.id, tool: player.tool, tools: [...player.tools], balance: player.balance });
      return;
    }
    if (msg.t === 'buyUpgrade') {
      const chk = canBuyUpgrade(player, msg.kind);
      if (!chk.ok) { send(ws, { t: 'error', code: chk.code, message: chk.message }); return; }
      player.balance -= chk.cost; player.upgrades[chk.upgrade.id] = chk.level;
      savePlayerNow(room, player);
      send(ws, { t: 'upgrade', id: session.id, upgrades: { ...player.upgrades }, balance: player.balance, kind: chk.upgrade.id, level: chk.level });
      return;
    }
    if (msg.t === 'rename') {
      const name = sanitizeName(msg.name);
      session.name = name; player.name = name; savePlayerNow(room, player);
      broadcast(room, { t: 'peer', peer: onlineList(room).find((o) => o.id === session.id) });
      return;
    }
  });

  ws.on('close', () => {
    const s = ws._session; if (!s) return;
    const room = s.room;
    if (room.sessions.get(ws) === s) room.sessions.delete(ws);
    if (s.acting) s.acting = false;
    markDirty(room, s.clientId);
    broadcast(room, { t: 'leave', id: s.id });
  });
  ws.on('error', () => {});
});

// ---------------- 게임 틱 ----------------
let tickCount = 0;
function completeRoom(room) {
  if (room.completedAt != null) return;
  room.completedAt = Date.now();
  room.durationMs = Math.max(1000, room.completedAt - room.createdAtMs);
  enqueue(room, () => store.saveRoom(room.code, { completed_at: new Date(room.completedAt), duration_ms: room.durationMs, stuck_total: room.stuckTotal }));
  flushRoom(room);
  broadcast(room, { t: 'complete', stats: completionStats(room) });
  console.log(`[room ${room.code}] 100% 완료 — ${TOTAL_CELLS} cm², ${formatDuration(room.durationMs)}`);
}

function gameTick() {
  const dt = TICK_MS / 1000;
  tickCount++;
  for (const room of rooms.values()) {
    if (!room.sessions.size) continue;
    for (const s of room.sessions.values()) {
      const player = s.player;
      if (!s.acting || room.completedAt != null) { s.acc = Math.max(0, s.acc - dt * 4); continue; }
      const nearBoard = isInStickZone(s.x, s.z);
      if (nearBoard) {
        // ---- 세계 지도에 붙이기 (가방이 비면 게시판 앞에서는 벗기지 않고 대기) ----
        if (player.carried <= 0) { s.acc = 0; continue; }
        s.acc = Math.min(s.acc + STICK_RATE * dt, STICK_RATE * 0.5 + 1);
        let n = Math.min(Math.floor(s.acc), player.carried, TOTAL_CELLS - room.stuckTotal);
        if (n > 0) {
          s.acc -= n;
          const fromTile = room.stuckTotal;
          player.carried -= n; player.stuck += n; player.balance += calcEarn(n);
          room.stuckTotal += n;
          broadcast(room, {
            t: 'stick', by: s.id, cm2: n, fromTile, toTile: room.stuckTotal, earned: calcEarn(n),
            balance: player.balance, carried: player.carried, stuckTotal: room.stuckTotal, stuck: player.stuck,
          });
          markDirty(room, s.clientId);
          if (room.stuckTotal >= TOTAL_CELLS) { completeRoom(room); }
        }
      } else {
        // ---- 잔디 벗기기 ----
        const cap = bagCapacity(player.upgrades);
        if (player.carried >= cap) { s.acc = 0; continue; }
        const rate = effectivePeelRate(player.tool, player.upgrades);
        s.acc = Math.min(s.acc + rate * dt, rate * 0.5 + 1);
        const want = Math.min(Math.floor(s.acc), cap - player.carried);
        if (want > 0) {
          const tgt = peelTarget(s.x, s.z, s.yaw, player.tool);
          const cells = pickPeelCells(room.peeled, tgt.x, tgt.z, tgt.radius, want);
          if (cells.length) {
            s.acc -= cells.length;
            for (const idx of cells) { room.peeled[idx] = 1; room.peeledCount++; }
            player.carried += cells.length; player.peeled += cells.length;
            broadcast(room, {
              t: 'peel', by: s.id, cells, carried: player.carried, peeledCount: room.peeledCount, peeled: player.peeled,
              cap, x: Math.round(s.x * 100) / 100, z: Math.round(s.z * 100) / 100,
            });
            enqueue(room, () => store.addCells(room.code, cells.map((idx) => ({ idx, by: s.name }))));
            markDirty(room, s.clientId);
          } else {
            s.acc = Math.min(s.acc, 0.99);
          }
        }
      }
    }
    if (tickCount % STATE_EVERY === 0) {
      broadcast(room, {
        t: 'state', peeledCount: room.peeledCount, stuckTotal: room.stuckTotal,
        players: [...room.sessions.values()].map((s) => ({
          id: s.id, clientId: s.clientId, name: s.name, colorIdx: s.colorIdx, tool: s.player.tool,
          x: Math.round(s.x * 1000) / 1000, z: Math.round(s.z * 1000) / 1000, yaw: Math.round(s.yaw * 1000) / 1000,
          anim: s.anim, acting: s.acting, carried: s.player.carried, cap: bagCapacity(s.player.upgrades),
          balance: s.player.balance, peeled: s.player.peeled, stuck: s.player.stuck,
        })),
      });
    }
  }
}
const tickTimer = setInterval(gameTick, TICK_MS);

// dead 연결 정리
const aliveTimer = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) { try { ws.terminate(); } catch (_) {} continue; }
    ws.isAlive = false; try { ws.ping(); } catch (_) {}
  }
}, 30000);

// ---------------- HTTP API ----------------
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
    grid: GRID, totalCells: TOTAL_CELLS,
  });
});

app.get('/api/config', async (_req, res) => {
  let pub = null;
  try { const rt = await resolveDefaultPublic(); pub = roomSummary(rt); } catch (_) {}
  res.setHeader('Cache-Control', 'no-cache');
  res.json({
    version: VERSION, grid: GRID, totalCells: TOTAL_CELLS, maxPlayers: MAX_PLAYERS, earnPerCm2: EARN_PER_CM2,
    tools: TOOLS, upgrades: UPGRADES, colors: COLORS, baseBag: BASE_BAG, defaultRoom: DEFAULT_ROOM, publicRoom: pub,
  });
});

app.get('/api/rooms/:code', async (req, res) => {
  const code = sanitizeRoomCode(req.params.code);
  if (!code) return res.status(400).json({ ok: false, error: 'bad_code' });
  try {
    const rt = await ensureRoom(code, { isPublic: false });
    if (!rt) return res.status(404).json({ ok: false, error: 'not_found' });
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ ok: true, room: roomSummary(rt), contributors: [...rt.players.values()].map((p) => ({ name: p.name, colorIdx: p.colorIdx, stuck: p.stuck, peeled: p.peeled })).sort((a, b) => b.stuck - a.stuck) });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.post('/api/rooms', async (req, res) => {
  try {
    const body = req.body || {};
    const creator = body.name ? sanitizeName(body.name) : null;
    if (body.isPublic) {
      // 새 공개 잔디밭(다음 번호) 강제 생성
      let n = 1; for (; n < 500; n++) { const c = n === 1 ? DEFAULT_ROOM : `${DEFAULT_ROOM}${n}`; if (!(await store.getRoom(c))) break; }
      const code = n === 1 ? DEFAULT_ROOM : `${DEFAULT_ROOM}${n}`;
      await store.createRoom({ code, isPublic: true, yardNo: n, totalCells: TOTAL_CELLS, creatorName: creator });
      const rt = await ensureRoom(code, { isPublic: true });
      return res.status(201).json({ ok: true, code: rt.code, url: `/?room=${rt.code}` });
    }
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
    await store.createRoom({ code, isPublic: false, creatorName: creator, yardNo: 1, totalCells: TOTAL_CELLS });
    const rt = await ensureRoom(code);
    res.status(201).json({ ok: true, code: rt.code, url: `/?room=${rt.code}` });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

app.get('/api/stats', async (_req, res) => {
  try {
    const [stats, completed] = await Promise.all([store.stats(), store.listCompleted(12)]);
    res.setHeader('Cache-Control', 'no-cache');
    res.json({ ok: true, stats, completed });
  } catch (e) { res.status(500).json({ ok: false, error: e.message }); }
});

server.listen(PORT, () => console.log(`[${APP_NAME}] v${VERSION} listening on :${PORT} (db=${store.driver})`));

// 테스트용 종료 훅
export async function shutdown() {
  clearInterval(tickTimer); clearInterval(aliveTimer);
  for (const room of rooms.values()) { if (room.flushTimer) { clearTimeout(room.flushTimer); room.flushTimer = null; } await flushRoom(room); await room.chain; }
  wss.close(); server.close(); await store.close();
}
process.on('SIGTERM', async () => { await shutdown(); process.exit(0); });
