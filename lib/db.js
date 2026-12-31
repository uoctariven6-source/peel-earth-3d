// lib/db.js — 《Peel the Earth 3D》 v2.0.0 전용 Postgres(Neon) 저장소
// 프로덕션(Render): DATABASE_URL + pg(5432)
// 로컬 검증: DB_DRIVER=neon (@neondatabase/serverless, 443) 또는 DB_DRIVER=memory
// 이 프로젝트만의 peel_* 테이블만 사용한다. v1 테이블(peel_rooms·peel_cells·peel_players)은
// 지우지 않고 그대로 보존(무손실 IF NOT EXISTS)하며, v2 는 행성 스케일용 희소 계층 저장 테이블을 추가한다:
//   peel_world_chunks     — (국가, 청크) 단위 256비트 타일 마스크 (벗긴 청크만 희소하게 저장)
//   peel_country_progress — 국가별 벗긴/펌핑/붙인 면적(cm²) 집계
//   peel_world_players    — 클라이언트별 글로벌 진행(잔액·도구·강화·현재 국가)

export const V1_TABLES = ['peel_rooms', 'peel_cells', 'peel_players'];
export const V2_TABLES = ['peel_world_chunks', 'peel_country_progress', 'peel_world_players'];
export const ALL_TABLES = [...V1_TABLES, ...V2_TABLES];

export const TABLES_SQL = [
  // ---------- v1 (보존: 무손실 마이그레이션) ----------
  `CREATE TABLE IF NOT EXISTS peel_rooms (
    code TEXT PRIMARY KEY,
    is_public BOOLEAN NOT NULL DEFAULT false,
    yard_no INT NOT NULL DEFAULT 1,
    total_cells INT NOT NULL DEFAULT 2304,
    stuck_total INT NOT NULL DEFAULT 0,
    creator_name TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at TIMESTAMPTZ,
    duration_ms BIGINT
  )`,
  `CREATE TABLE IF NOT EXISTS peel_cells (
    room_code TEXT NOT NULL,
    cell_idx INT NOT NULL,
    peeled_by TEXT,
    peeled_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (room_code, cell_idx)
  )`,
  `CREATE TABLE IF NOT EXISTS peel_players (
    room_code TEXT NOT NULL,
    client_id TEXT NOT NULL,
    nickname TEXT NOT NULL,
    color_idx INT NOT NULL DEFAULT 0,
    tool TEXT NOT NULL DEFAULT 'bare',
    tools JSONB DEFAULT '["bare"]'::jsonb,
    balance BIGINT NOT NULL DEFAULT 0,
    carried INT NOT NULL DEFAULT 0,
    peeled_cm2 INT NOT NULL DEFAULT 0,
    stuck_cm2 INT NOT NULL DEFAULT 0,
    upgrades JSONB NOT NULL DEFAULT '{"bag":0,"speed":0,"move":0}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (room_code, client_id)
  )`,
  `CREATE INDEX IF NOT EXISTS peel_rooms_public_idx ON peel_rooms (is_public, completed_at, created_at)`,
  // ---------- v2 (행성 스케일 희소 계층 저장) ----------
  `CREATE TABLE IF NOT EXISTS peel_world_chunks (
    country_code TEXT NOT NULL,
    cx INT NOT NULL,
    cz INT NOT NULL,
    mask TEXT NOT NULL DEFAULT '',
    peeled_count INT NOT NULL DEFAULT 0,
    area_cm2 NUMERIC NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (country_code, cx, cz)
  )`,
  `CREATE TABLE IF NOT EXISTS peel_country_progress (
    country_code TEXT PRIMARY KEY,
    peeled_cm2 NUMERIC NOT NULL DEFAULT 0,
    pumped_cm2 NUMERIC NOT NULL DEFAULT 0,
    stuck_cm2 NUMERIC NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS peel_world_players (
    client_id TEXT PRIMARY KEY,
    nickname TEXT NOT NULL,
    color_idx INT NOT NULL DEFAULT 0,
    tool TEXT NOT NULL DEFAULT 'bare',
    tools JSONB NOT NULL DEFAULT '["bare"]'::jsonb,
    balance NUMERIC NOT NULL DEFAULT 0,
    carried NUMERIC NOT NULL DEFAULT 0,
    peeled_cm2 NUMERIC NOT NULL DEFAULT 0,
    stuck_cm2 NUMERIC NOT NULL DEFAULT 0,
    upgrades JSONB NOT NULL DEFAULT '{"bag":0,"speed":0,"move":0}'::jsonb,
    country_code TEXT NOT NULL DEFAULT 'KR',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE INDEX IF NOT EXISTS peel_world_chunks_country_idx ON peel_world_chunks (country_code)`,
];

function cleanUrl(raw) {
  try {
    const u = new URL(raw);
    u.searchParams.delete('channel_binding');
    return u.toString();
  } catch (_) {
    return raw;
  }
}

function clonePlayerRow(r) {
  return {
    clientId: r.client_id, name: r.nickname, colorIdx: Number(r.color_idx) || 0, tool: r.tool || 'bare',
    tools: Array.isArray(r.tools) ? r.tools.slice() : ['bare'],
    balance: Number(r.balance) || 0, carried: Number(r.carried) || 0,
    peeled: Number(r.peeled_cm2) || 0, stuck: Number(r.stuck_cm2) || 0,
    upgrades: Object.assign({ bag: 0, speed: 0, move: 0 }, r.upgrades || {}),
  };
}

function cloneWorldPlayer(r) {
  const p = clonePlayerRow(r);
  p.country = r.country_code || 'KR';
  return p;
}

function createMemoryStore() {
  // v1
  const rooms = new Map();
  const cells = new Map();
  const players = new Map();
  // v2
  const chunks = new Map();       // `${code}|${cx},${cz}` -> row
  const progress = new Map();     // code -> {peeled, pumped, stuck}
  const worldPlayers = new Map(); // clientId -> player
  let clock = Date.now();
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

  return {
    driver: 'memory',
    async init() {},
    async ping() { return 1; },
    async close() {},
    async resetForTests() { rooms.clear(); cells.clear(); players.clear(); await this.resetWorldForTests(); },
    async resetWorldForTests() { chunks.clear(); progress.clear(); worldPlayers.clear(); },
    // ---------- v1 (보존) ----------
    async getOpenPublicRoom() {
      const list = [...rooms.values()].filter((r) => r.is_public && !r.completed_at).sort((a, b) => b.created_at - a.created_at);
      return list[0] ? { ...list[0] } : null;
    },
    async getRoom(code) { const r = rooms.get(code); return r ? { ...r } : null; },
    async createRoom({ code, isPublic, creatorName, yardNo, totalCells }) {
      if (rooms.has(code)) return { ...rooms.get(code) };
      const row = {
        code, is_public: !!isPublic, yard_no: yardNo || 1, total_cells: totalCells || 2304, stuck_total: 0,
        creator_name: creatorName || null, created_at: new Date(clock++), updated_at: new Date(clock++),
        completed_at: null, duration_ms: null,
      };
      rooms.set(code, row); cells.set(code, new Map()); players.set(code, new Map());
      return { ...row };
    },
    async loadRoom(code) {
      const r = rooms.get(code); if (!r) return null;
      return {
        room: { ...r },
        cells: [...(cells.get(code) || new Map()).entries()].map(([idx, v]) => ({ cell_idx: idx, peeled_by: v.by, peeled_at: v.at })),
        players: [...(players.get(code) || new Map()).values()].map(clonePlayerRow),
      };
    },
    async addCells(code, items) {
      const m = cells.get(code); if (!m) return;
      for (const it of items) if (!m.has(it.idx)) m.set(it.idx, { by: it.by, at: new Date() });
    },
    async saveRoom(code, patch) { const r = rooms.get(code); if (!r) return; Object.assign(r, patch, { updated_at: new Date(clock++) }); },
    async savePlayer(code, p) {
      if (!players.has(code)) return;
      players.get(code).set(p.clientId, {
        clientId: p.clientId, name: p.name, colorIdx: p.colorIdx, tool: p.tool, tools: p.tools,
        balance: p.balance, carried: p.carried, peeled: p.peeled, stuck: p.stuck, upgrades: p.upgrades,
      });
    },
    // ---------- v2: 희소 청크 ----------
    async loadCountryChunks(code) {
      const out = [];
      for (const row of chunks.values()) if (row.country_code === code) out.push({ cx: row.cx, cz: row.cz, mask: row.mask, peeledCount: row.peeled_count, areaCm2: Number(row.area_cm2) });
      return out;
    },
    async saveChunk(code, cx, cz, maskHex, peeledCount, areaCm2) {
      chunks.set(`${code}|${cx},${cz}`, {
        country_code: code, cx, cz, mask: maskHex, peeled_count: peeledCount, area_cm2: num(areaCm2), updated_at: new Date(clock++),
      });
    },
    async countChunks(code = null) {
      if (code == null) return chunks.size;
      let n = 0; for (const row of chunks.values()) if (row.country_code === code) n++;
      return n;
    },
    // ---------- v2: 국가 진행 ----------
    async getCountryProgress(code) {
      const r = progress.get(code);
      return r ? { code, peeled: r.peeled, pumped: r.pumped, stuck: r.stuck } : null;
    },
    async listCountryProgress() {
      return [...progress.entries()].map(([code, r]) => ({ code, peeled: r.peeled, pumped: r.pumped, stuck: r.stuck }));
    },
    async saveCountryProgress(code, p) {
      progress.set(code, { peeled: num(p.peeled), pumped: num(p.pumped), stuck: num(p.stuck) });
    },
    // ---------- v2: 글로벌 플레이어 ----------
    async loadWorldPlayer(clientId) {
      const p = worldPlayers.get(clientId);
      return p ? { ...p, tools: p.tools.slice(), upgrades: { ...p.upgrades } } : null;
    },
    async saveWorldPlayer(p) {
      worldPlayers.set(p.clientId, {
        clientId: p.clientId, name: p.name, colorIdx: p.colorIdx, tool: p.tool, tools: p.tools.slice(),
        balance: num(p.balance), carried: num(p.carried), peeled: num(p.peeled), stuck: num(p.stuck),
        upgrades: { ...p.upgrades }, country: p.country || 'KR',
      });
    },
    // ---------- 통계 ----------
    async listCompleted(limit = 20) {
      return [...rooms.values()].filter((r) => r.completed_at).sort((a, b) => b.completed_at - a.completed_at).slice(0, limit)
        .map((r) => ({ code: r.code, yardNo: r.yard_no, durationMs: Number(r.duration_ms) || 0, completedAt: r.completed_at }));
    },
    async stats() {
      const all = [...rooms.values()];
      const done = all.filter((r) => r.completed_at);
      let peeled = 0, stuck = 0;
      for (const m of cells.values()) peeled += m.size;
      for (const r of all) stuck += r.stuck_total;
      let wPeeled = 0, wPumped = 0, wStuck = 0;
      for (const r of progress.values()) { wPeeled += r.peeled; wPumped += r.pumped; wStuck += r.stuck; }
      return {
        rooms: all.length, completedRooms: done.length, totalPeeledCm2: peeled, totalStuckCm2: stuck,
        earthPeeledCm2: wPeeled, earthPumpedCm2: wPumped, earthStuckCm2: wStuck,
        countriesTouched: progress.size, chunks: chunks.size, players: worldPlayers.size,
      };
    },
  };
}

export async function createStore(opts = {}) {
  const url = opts.databaseUrl || process.env.DATABASE_URL || '';
  const driver = opts.driver || process.env.DB_DRIVER || (url ? 'pg' : 'memory');
  if (driver === 'memory' || !url) return createMemoryStore();

  let query, closeFn = async () => {}, driverName = driver;
  if (driver === 'neon') {
    const { neon } = await import('@neondatabase/serverless');
    const sql = neon(cleanUrl(url));
    query = async (text, params = []) => {
      const rows = await sql.query(text, params);
      return { rows: Array.isArray(rows) ? rows : [], rowCount: Array.isArray(rows) ? rows.length : 0 };
    };
  } else {
    const pg = (await import('pg')).default;
    const pool = new pg.Pool({ connectionString: cleanUrl(url), max: 4, idleTimeoutMillis: 20000, connectionTimeoutMillis: 10000 });
    pool.on('error', (e) => console.warn('[db] pool error:', e.message));
    query = (text, params = []) => pool.query(text, params);
    closeFn = () => pool.end();
  }

  let warnOnce = false;
  async function safeRun(label, text, params) {
    try { return await query(text, params); }
    catch (e) { if (!warnOnce) { warnOnce = true; console.warn(`[db] ${label} 실패:`, e.message); } return null; }
  }

  const rowToRoom = (r) => r ? {
    code: r.code, is_public: r.is_public, yard_no: r.yard_no, total_cells: r.total_cells, stuck_total: r.stuck_total,
    creator_name: r.creator_name, created_at: r.created_at, updated_at: r.updated_at,
    completed_at: r.completed_at, duration_ms: r.duration_ms == null ? null : Number(r.duration_ms),
  } : null;

  return {
    driver: driverName,
    async init() {
      for (const sql of TABLES_SQL) { const r = await safeRun('init', sql); if (r === null) break; }
    },
    async ping() {
      const t0 = Date.now();
      const r = await safeRun('ping', 'SELECT 1 AS ok');
      return r ? Date.now() - t0 : -1;
    },
    async close() { await closeFn(); },
    async resetForTests() {
      for (const t of ['peel_cells', 'peel_players', 'peel_rooms']) await safeRun('reset', `TRUNCATE TABLE ${t}`);
      await this.resetWorldForTests();
    },
    async resetWorldForTests() {
      for (const t of V2_TABLES) await safeRun('resetWorld', `TRUNCATE TABLE ${t}`);
    },
    // ---------- v1 (보존) ----------
    async getOpenPublicRoom() {
      const r = await safeRun('getOpenPublicRoom', `SELECT * FROM peel_rooms WHERE is_public = true AND completed_at IS NULL ORDER BY created_at DESC LIMIT 1`);
      return r && r.rows[0] ? rowToRoom(r.rows[0]) : null;
    },
    async getRoom(code) {
      const r = await safeRun('getRoom', `SELECT * FROM peel_rooms WHERE code = $1`, [code]);
      return r && r.rows[0] ? rowToRoom(r.rows[0]) : null;
    },
    async createRoom({ code, isPublic, creatorName, yardNo, totalCells }) {
      const r = await safeRun('createRoom',
        `INSERT INTO peel_rooms (code, is_public, yard_no, total_cells, creator_name) VALUES ($1,$2,$3,$4,$5)
         ON CONFLICT (code) DO NOTHING RETURNING *`,
        [code, !!isPublic, yardNo || 1, totalCells || 2304, creatorName || null]);
      if (r && r.rows[0]) return rowToRoom(r.rows[0]);
      return this.getRoom(code);
    },
    async loadRoom(code) {
      const room = await this.getRoom(code); if (!room) return null;
      const c = await safeRun('loadCells', `SELECT cell_idx, peeled_by, peeled_at FROM peel_cells WHERE room_code = $1`, [code]);
      const p = await safeRun('loadPlayers', `SELECT * FROM peel_players WHERE room_code = $1 ORDER BY created_at ASC`, [code]);
      return {
        room,
        cells: c ? c.rows.map((x) => ({ cell_idx: x.cell_idx, peeled_by: x.peeled_by, peeled_at: x.peeled_at })) : [],
        players: p ? p.rows.map(clonePlayerRow) : [],
      };
    },
    async addCells(code, items) {
      if (!items.length) return;
      await safeRun('addCells',
        `INSERT INTO peel_cells (room_code, cell_idx, peeled_by)
         SELECT $1, u.idx, u.by FROM unnest($2::int[], $3::text[]) AS u(idx, by)
         ON CONFLICT (room_code, cell_idx) DO NOTHING`,
        [code, items.map((i) => i.idx), items.map((i) => i.by || null)]);
    },
    async saveRoom(code, patch) {
      const keys = Object.keys(patch); if (!keys.length) return;
      const sets = keys.map((k, i) => `${k} = $${i + 2}`).concat(['updated_at = now()']).join(', ');
      await safeRun('saveRoom', `UPDATE peel_rooms SET ${sets} WHERE code = $1`, [code, ...keys.map((k) => patch[k])]);
    },
    async savePlayer(code, p) {
      await safeRun('savePlayer',
        `INSERT INTO peel_players (room_code, client_id, nickname, color_idx, tool, tools, balance, carried, peeled_cm2, stuck_cm2, upgrades, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11::jsonb, now())
         ON CONFLICT (room_code, client_id) DO UPDATE SET
           nickname = EXCLUDED.nickname, color_idx = EXCLUDED.color_idx, tool = EXCLUDED.tool, tools = EXCLUDED.tools,
           balance = EXCLUDED.balance, carried = EXCLUDED.carried, peeled_cm2 = EXCLUDED.peeled_cm2,
           stuck_cm2 = EXCLUDED.stuck_cm2, upgrades = EXCLUDED.upgrades, updated_at = now()`,
        [code, p.clientId, p.name, p.colorIdx, p.tool, JSON.stringify(p.tools || ['bare']), p.balance, p.carried,
          p.peeled, p.stuck, JSON.stringify(p.upgrades || {})]);
    },
    // ---------- v2: 희소 청크 ----------
    async loadCountryChunks(code) {
      const r = await safeRun('loadCountryChunks',
        `SELECT cx, cz, mask, peeled_count, area_cm2 FROM peel_world_chunks WHERE country_code = $1`, [code]);
      return r ? r.rows.map((x) => ({ cx: x.cx, cz: x.cz, mask: x.mask, peeledCount: Number(x.peeled_count) || 0, areaCm2: Number(x.area_cm2) || 0 })) : [];
    },
    async saveChunk(code, cx, cz, maskHex, peeledCount, areaCm2) {
      await safeRun('saveChunk',
        `INSERT INTO peel_world_chunks (country_code, cx, cz, mask, peeled_count, area_cm2, updated_at)
         VALUES ($1,$2,$3,$4,$5,$6, now())
         ON CONFLICT (country_code, cx, cz) DO UPDATE SET
           mask = EXCLUDED.mask, peeled_count = EXCLUDED.peeled_count, area_cm2 = EXCLUDED.area_cm2, updated_at = now()`,
        [code, cx, cz, maskHex, peeledCount, areaCm2]);
    },
    async countChunks(code = null) {
      const r = code == null
        ? await safeRun('countChunks', `SELECT COUNT(*)::int AS n FROM peel_world_chunks`)
        : await safeRun('countChunks', `SELECT COUNT(*)::int AS n FROM peel_world_chunks WHERE country_code = $1`, [code]);
      return r && r.rows[0] ? Number(r.rows[0].n) : 0;
    },
    // ---------- v2: 국가 진행 ----------
    async getCountryProgress(code) {
      const r = await safeRun('getCountryProgress', `SELECT * FROM peel_country_progress WHERE country_code = $1`, [code]);
      if (!r || !r.rows[0]) return null;
      const x = r.rows[0];
      return { code: x.country_code, peeled: Number(x.peeled_cm2) || 0, pumped: Number(x.pumped_cm2) || 0, stuck: Number(x.stuck_cm2) || 0 };
    },
    async listCountryProgress() {
      const r = await safeRun('listCountryProgress', `SELECT * FROM peel_country_progress`);
      return r ? r.rows.map((x) => ({ code: x.country_code, peeled: Number(x.peeled_cm2) || 0, pumped: Number(x.pumped_cm2) || 0, stuck: Number(x.stuck_cm2) || 0 })) : [];
    },
    async saveCountryProgress(code, p) {
      await safeRun('saveCountryProgress',
        `INSERT INTO peel_country_progress (country_code, peeled_cm2, pumped_cm2, stuck_cm2, updated_at)
         VALUES ($1,$2,$3,$4, now())
         ON CONFLICT (country_code) DO UPDATE SET
           peeled_cm2 = EXCLUDED.peeled_cm2, pumped_cm2 = EXCLUDED.pumped_cm2, stuck_cm2 = EXCLUDED.stuck_cm2, updated_at = now()`,
        [code, Math.round(p.peeled || 0), Math.round(p.pumped || 0), Math.round(p.stuck || 0)]);
    },
    // ---------- v2: 글로벌 플레이어 ----------
    async loadWorldPlayer(clientId) {
      const r = await safeRun('loadWorldPlayer', `SELECT * FROM peel_world_players WHERE client_id = $1`, [clientId]);
      return r && r.rows[0] ? cloneWorldPlayer(r.rows[0]) : null;
    },
    async saveWorldPlayer(p) {
      await safeRun('saveWorldPlayer',
        `INSERT INTO peel_world_players (client_id, nickname, color_idx, tool, tools, balance, carried, peeled_cm2, stuck_cm2, upgrades, country_code, updated_at)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10::jsonb,$11, now())
         ON CONFLICT (client_id) DO UPDATE SET
           nickname = EXCLUDED.nickname, color_idx = EXCLUDED.color_idx, tool = EXCLUDED.tool, tools = EXCLUDED.tools,
           balance = EXCLUDED.balance, carried = EXCLUDED.carried, peeled_cm2 = EXCLUDED.peeled_cm2,
           stuck_cm2 = EXCLUDED.stuck_cm2, upgrades = EXCLUDED.upgrades, country_code = EXCLUDED.country_code, updated_at = now()`,
        [p.clientId, p.name, p.colorIdx, p.tool, JSON.stringify(p.tools || ['bare']), Math.round(p.balance || 0), Math.round(p.carried || 0),
          Math.round(p.peeled || 0), Math.round(p.stuck || 0), JSON.stringify(p.upgrades || {}), p.country || 'KR']);
    },
    async listCompleted(limit = 20) {
      const r = await safeRun('listCompleted',
        `SELECT code, yard_no, duration_ms, completed_at FROM peel_rooms WHERE completed_at IS NOT NULL ORDER BY completed_at DESC LIMIT $1`, [limit]);
      return r ? r.rows.map((x) => ({ code: x.code, yardNo: x.yard_no, durationMs: Number(x.duration_ms) || 0, completedAt: x.completed_at })) : [];
    },
    async stats() {
      const out = {
        rooms: 0, completedRooms: 0, totalPeeledCm2: 0, totalStuckCm2: 0,
        earthPeeledCm2: 0, earthPumpedCm2: 0, earthStuckCm2: 0, countriesTouched: 0, chunks: 0, players: 0,
      };
      const a = await safeRun('stats.rooms', `SELECT COUNT(*)::int AS rooms, COUNT(*) FILTER (WHERE completed_at IS NOT NULL)::int AS done, COALESCE(SUM(stuck_total),0)::int AS stuck FROM peel_rooms`);
      if (a && a.rows[0]) { out.rooms = a.rows[0].rooms; out.completedRooms = a.rows[0].done; out.totalStuckCm2 = a.rows[0].stuck; }
      const b = await safeRun('stats.cells', `SELECT COUNT(*)::int AS peeled FROM peel_cells`);
      if (b && b.rows[0]) out.totalPeeledCm2 = b.rows[0].peeled;
      const c = await safeRun('stats.world', `SELECT COALESCE(SUM(peeled_cm2),0) AS peeled, COALESCE(SUM(pumped_cm2),0) AS pumped, COALESCE(SUM(stuck_cm2),0) AS stuck, COUNT(*)::int AS touched FROM peel_country_progress`);
      if (c && c.rows[0]) {
        out.earthPeeledCm2 = Number(c.rows[0].peeled) || 0; out.earthPumpedCm2 = Number(c.rows[0].pumped) || 0;
        out.earthStuckCm2 = Number(c.rows[0].stuck) || 0; out.countriesTouched = c.rows[0].touched || 0;
      }
      const d = await safeRun('stats.chunks', `SELECT COUNT(*)::int AS n FROM peel_world_chunks`);
      if (d && d.rows[0]) out.chunks = d.rows[0].n;
      const e = await safeRun('stats.players', `SELECT COUNT(*)::int AS n FROM peel_world_players`);
      if (e && e.rows[0]) out.players = e.rows[0].n;
      return out;
    },
  };
}

export { createMemoryStore };
