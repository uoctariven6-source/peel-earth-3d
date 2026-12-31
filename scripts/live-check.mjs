// 라이브 배포 검증: health · no-cache · ?v=1.0.0 · 실플레이(벗기기→붙이기→수익) → Neon 저장 → Render 재시작 → 재접속 복구 → 검수 방 정리
// 사용: RENDER_API_KEY_PEEL=... PEEL_NEON_DATABASE_URL=... node scripts/live-check.mjs
import { WebSocket } from 'ws';
const BASE = process.env.LIVE_BASE || 'https://peel-earth-3d.onrender.com';
const SVC = process.env.RENDER_SVC || 'srv-dcr0bmuc6qcc7380oukg';
const KEY = process.env.RENDER_API_KEY_PEEL || '';
const DBURL = process.env.PEEL_NEON_DATABASE_URL || '';
const ROOM = 'LVCHK' + String(Date.now()).slice(-4);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const fails = [];
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  PASS', name, detail ? '— ' + detail : ''); } else { fail++; fails.push(name); console.error('  FAIL', name, detail ? '— ' + String(detail).slice(0, 300) : ''); } };

async function waitHealth(timeoutMs = 120000) {
  const t0 = Date.now();
  for (;;) {
    try { const r = await fetch(BASE + '/api/health'); if (r.ok) return await r.json(); } catch (_) {}
    if (Date.now() - t0 > timeoutMs) throw new Error('health timeout');
    await sleep(2500);
  }
}

console.log('== 1. 라이브 health · 정적 캐시 ==');
const hres = await fetch(BASE + '/api/health');
const h = await hres.json();
console.log('  health:', JSON.stringify(h));
ok('GET /api/health ok', h.ok === true);
ok('name=peel-earth-3d', h.name === 'peel-earth-3d');
ok('version=1.0.0', h.version === '1.0.0');
ok('db.connected=true', h.db && h.db.connected === true, JSON.stringify(h.db));
ok('db.driver=pg (Neon Postgres)', h.db && h.db.driver === 'pg');
const htmlRes = await fetch(BASE + '/');
const html = await htmlRes.text();
ok('HTML Cache-Control: no-cache', /no-cache/.test(htmlRes.headers.get('cache-control') || ''), htmlRes.headers.get('cache-control'));
ok('HTML ?v=1.0.0 자산', /style\.css\?v=1\.0\.0/.test(html) && /main\.js\?v=1\.0\.0/.test(html));
for (const p of ['/css/style.css', '/js/main.js', '/js/shared.js', '/js/world.js', '/js/character.js', '/vendor/three.module.min.js']) {
  const r = await fetch(BASE + p); const t = await r.text();
  ok(`${p} 200 + no-cache + 비어있지 않음`, r.ok && /no-cache/.test(r.headers.get('cache-control') || '') && t.length > 500, `${r.status} len=${t.length}`);
}
const cfg = await (await fetch(BASE + '/api/config')).json();
ok('config 도구 6종·최대 4인', cfg.tools.length === 6 && cfg.maxPlayers === 4);
console.log('  공개방:', JSON.stringify(cfg.publicRoom));

function openWs() {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(BASE.replace(/^http/, 'ws') + '/ws');
    const c = { ws, msgs: [] };
    ws.on('message', (raw) => { const m = JSON.parse(String(raw)); c.msgs.push(m); if (c._on) c._on(m); });
    ws.on('open', () => resolve(c)); ws.on('error', reject);
  });
}
const waitFor = (c, pred, ms = 15000) => new Promise((res, rej) => {
  const f = c.msgs.find(pred); if (f) return res(f);
  const t = setTimeout(() => rej(new Error('timeout')), ms);
  c._on = (m) => { if (pred(m)) { clearTimeout(t); res(m); } };
});
const send = (c, o) => c.ws.send(JSON.stringify(o));
async function join(c, room, name, cid) { send(c, { t: 'join', room, name, clientId: cid }); return waitFor(c, (m) => m.t === 'welcome' || m.t === 'error'); }

console.log('\n== 2. 라이브 실플레이: 방 ' + ROOM + ' 생성 → 벗기기 → 붙이기 → $ ==');
const c1 = await openWs();
const w1 = await join(c1, ROOM, '라이브검수', 'live-' + ROOM);
ok('새 방 입장 & 빈 잔디밭', w1.t === 'welcome' && w1.room.code === ROOM && w1.room.peeled.length === 0);
send(c1, { t: 'act', on: true });
await sleep(3000);
send(c1, { t: 'act', on: false });
await sleep(300);
const peels = c1.msgs.filter((m) => m.t === 'peel');
const carried = peels.length ? peels[peels.length - 1].carried : 0;
ok('벗기기: 잔디가 가방에 쌓임', carried >= 8, 'carried=' + carried);
send(c1, { t: 'move', x: 0, z: -8.9, yaw: Math.PI, anim: 'stick' });
send(c1, { t: 'act', on: true });
await sleep(1500);
send(c1, { t: 'act', on: false });
await sleep(300);
const st = c1.msgs.filter((m) => m.t === 'stick');
const lastSt = st[st.length - 1];
ok('세계 지도에 붙이기: $1/cm² 수익', lastSt && lastSt.balance === carried && lastSt.stuckTotal === carried, JSON.stringify(lastSt && { bal: lastSt.balance, stuck: lastSt.stuckTotal }));
const savedPeeled = lastSt ? lastSt.stuckTotal : 0, savedBal = lastSt ? lastSt.balance : 0;
c1.ws.close(); await sleep(800);

console.log('\n== 3. Neon DB 직접 확인 (HTTP 드라이버) ==');
if (DBURL) {
  const { neon } = await import('@neondatabase/serverless');
  const u = new URL(DBURL); u.searchParams.delete('channel_binding');
  const sql = neon(u.toString());
  const cells = await sql.query(`SELECT COUNT(*)::int AS n FROM peel_cells WHERE room_code = $1`, [ROOM]);
  const room = await sql.query(`SELECT code, stuck_total, completed_at FROM peel_rooms WHERE code = $1`, [ROOM]);
  const pl = await sql.query(`SELECT nickname, balance, carried, peeled_cm2, stuck_cm2, tool FROM peel_players WHERE room_code = $1`, [ROOM]);
  ok('peel_cells 행 수 = 벗긴 칸', cells[0].n === savedPeeled, JSON.stringify(cells[0]));
  ok('peel_rooms.stuck_total 저장', room[0] && room[0].stuck_total === savedPeeled, JSON.stringify(room[0]));
  ok('peel_players 저장(잔액·붙인 면적)', pl[0] && pl[0].balance === savedBal && pl[0].stuck_cm2 === savedPeeled, JSON.stringify(pl[0]));
  console.log('  DB rows:', JSON.stringify({ cells: cells[0].n, room: room[0], player: pl[0] }));
} else { ok('PEEL_NEON_DATABASE_URL 있음', false, '없음'); }

console.log('\n== 4. Render 서비스 재시작 후 DB 복구 확인 ==');
if (KEY) {
  const rr = await fetch(`https://api.render.com/v1/services/${SVC}/restart`, { method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' } });
  console.log('  restart status:', rr.status);
  ok('Render 재시작 요청 수락', rr.ok || rr.status === 202 || rr.status === 204, String(rr.status));
  await sleep(6000);
  // 재시작 중 연결 실패 → 다시 살아날 때까지 대기
  let back = null;
  for (let i = 0; i < 40; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) { const j = await r.json(); if (j.uptimeSec < 120) { back = j; break; } } } catch (_) {} await sleep(3000); }
  ok('재시작 후 서비스 복귀(새 프로세스)', !!back && back.db.connected === true, JSON.stringify(back && { uptimeSec: back.uptimeSec, db: back.db }));
  const c2 = await openWs();
  const w2 = await join(c2, ROOM, '라이브검수', 'live-' + ROOM);
  ok('재시작 후 같은 방 재접속: 잔액 유지', w2.t === 'welcome' && w2.player.balance === savedBal, JSON.stringify(w2.player && { bal: w2.player.balance }));
  ok('재시작 후 벗긴 칸 유지(DB 로드)', w2.t === 'welcome' && w2.room.peeled.length === savedPeeled && w2.room.stuckTotal === savedPeeled, JSON.stringify(w2.room && { peeled: w2.room.peeled.length, stuck: w2.room.stuckTotal }));
  const c3 = await openWs();
  const w3 = await join(c3, ROOM, '새손님', 'other-' + ROOM);
  ok('다른 새 클라이언트도 같은 진행 상태를 봄', w3.t === 'welcome' && w3.room.peeled.length === savedPeeled && w3.room.stuckTotal === savedPeeled);
  c2.ws.close(); c3.ws.close();
} else { ok('RENDER_API_KEY_PEEL 있음', false, '없음'); }

console.log('\n== 5. 검수 방 정리 (프로덕션 DB 깨끗하게) ==');
if (DBURL) {
  const { neon } = await import('@neondatabase/serverless');
  const u = new URL(DBURL); u.searchParams.delete('channel_binding');
  const sql = neon(u.toString());
  await sql.query(`DELETE FROM peel_cells WHERE room_code = $1`, [ROOM]);
  await sql.query(`DELETE FROM peel_players WHERE room_code = $1`, [ROOM]);
  await sql.query(`DELETE FROM peel_rooms WHERE code = $1`, [ROOM]);
  const left = await sql.query(`SELECT COUNT(*)::int AS n FROM peel_rooms WHERE code = $1`, [ROOM]);
  ok('검수 방 DB 행 삭제 완료', left[0].n === 0);
  const remain = await sql.query(`SELECT code, is_public, stuck_total, completed_at FROM peel_rooms ORDER BY created_at ASC LIMIT 20`);
  console.log('  남은 방 목록:', JSON.stringify(remain));
}
console.log(`\n=== 라이브 검증: ${pass} passed, ${fail} failed ===`);
if (fail) { console.log('실패:', fails); process.exit(1); }
process.exit(0);
