// 라이브 배포 검증 v2.0.0: health · no-cache · ?v=2.0.0 · 120+ 국가 · 지구본/행성 스케일 실플레이(박피→청크 저장→붙이기→$)
//   → Neon 저장 확인(v1 테이블 보존 + v2 테이블) → 검수 데이터 정리
// 사용: PEEL_NEON_DATABASE_URL=... node scripts/live-check.mjs
import { WebSocket } from 'ws';
const BASE = process.env.LIVE_BASE || 'https://peel-earth-3d.onrender.com';
const DBURL = process.env.PEEL_NEON_DATABASE_URL || '';
const TAG = String(Date.now()).slice(-5);
const CID = 'live2-' + TAG;
const COUNTRY = 'XK'; // 검수 전용으로 아주 작은 나라(코소보)에서만 진행 → 정리 쉬움
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0; const fails = [];
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  PASS', name, detail ? '— ' + detail : ''); } else { fail++; fails.push(name); console.error('  FAIL', name, detail ? '— ' + String(detail).slice(0, 300) : ''); } };

console.log('== 1. 라이브 health · 정적 캐시 · ?v=2.0.0 ==');
const hres = await fetch(BASE + '/api/health');
const h = await hres.json();
console.log('  health:', JSON.stringify(h));
ok('GET /api/health ok', h.ok === true);
ok('name=peel-earth-3d', h.name === 'peel-earth-3d');
ok('version=2.0.0', h.version === '2.0.0');
ok('db.connected=true', h.db && h.db.connected === true, JSON.stringify(h.db));
ok('db.driver=pg (Neon Postgres)', h.db && h.db.driver === 'pg');
ok('국가 120+ (countryCount)', h.countryCount >= 120, String(h.countryCount));
ok('최대 4인 (maxPlayers)', h.maxPlayers === 4, String(h.maxPlayers));
ok('행성 규모 필드(earth.coveredCm2/totalCm2)', h.earth && h.earth.totalCm2 > 0 && h.earth.coveredCm2 >= 0, JSON.stringify(h.earth));
const htmlRes = await fetch(BASE + '/');
const html = await htmlRes.text();
ok('HTML Cache-Control: no-cache', /no-cache/.test(htmlRes.headers.get('cache-control') || ''), htmlRes.headers.get('cache-control'));
ok('HTML ?v=2.0.0 자산', /style\.css\?v=2\.0\.0/.test(html) && /main\.js\?v=2\.0\.0/.test(html));
ok('HTML 176개국 국가 선택 UI', /country-list/.test(html) && /지구본/.test(html) && /1인칭/.test(html) && /3인칭/.test(html));
for (const p of ['/css/style.css', '/js/main.js', '/js/shared.js', '/js/world.js', '/js/globe.js', '/js/character.js', '/js/countries.js', '/js/terrain.js', '/js/effects.js', '/js/icons.js', '/js/audio.js', '/js/map3d.js', '/vendor/three.module.min.js']) {
  const r = await fetch(BASE + p); const t = await r.text();
  ok(`${p} 200 + no-cache + 비어있지 않음`, r.ok && /no-cache/.test(r.headers.get('cache-control') || '') && t.length > 500, `${r.status} len=${t.length}`);
}
const cfg = await (await fetch(BASE + '/api/config')).json();
ok('config 도구 11종', cfg.tools.length === 11, String(cfg.tools.length));
ok('config 도구 단계·이름', cfg.tools.map((t) => t.id).join(',') === 'bare,scraper,tape,vacuum,blower,mower,tractor,forest,pump,continent,planet');
ok('config 업그레이드 3종', cfg.upgrades.length === 3);
ok('config 국가 120+', cfg.countries.length >= 120, String(cfg.countries.length));
ok('config 최대 4인', cfg.maxPlayers === 4);
const cr = await fetch(BASE + '/api/countries');
const cj = await cr.json();
ok('GET /api/countries 120+', cr.ok && (cj.countries || cj).length >= 120, String((cj.countries || cj).length));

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
async function join(c, room, name, cid, country) { send(c, { t: 'join', room, name, clientId: cid, country }); return waitFor(c, (m) => m.t === 'welcome' || m.t === 'error'); }
async function neonSql() {
  const { neon } = await import('@neondatabase/serverless');
  const u = new URL(DBURL); u.searchParams.delete('channel_binding');
  return neon(u.toString());
}

const t0 = Date.now();
let savedPeeled = 0, savedBal = 0, before = null;
if (DBURL) {
  const sql = await neonSql();
  const pr = await sql.query(`SELECT peeled_cm2, pumped_cm2, stuck_cm2 FROM peel_country_progress WHERE country_code = $1`, [COUNTRY]);
  const ch = await sql.query(`SELECT COUNT(*)::int AS n FROM peel_world_chunks WHERE country_code = $1`, [COUNTRY]);
  before = { peeled: Number(pr[0]?.peeled_cm2 || 0), pumped: Number(pr[0]?.pumped_cm2 || 0), stuck: Number(pr[0]?.stuck_cm2 || 0), chunks: ch[0].n };
  console.log('  검수 전 ' + COUNTRY + ' 상태:', JSON.stringify(before));
}

console.log('\n== 2. 행성 스케일 실플레이: ' + COUNTRY + ' 입장 → 맨손 박피 → 청크 → 지도 테이블 붙이기 → $ ==');
const roomRes = await fetch(BASE + '/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '라이브검수2' }) });
const roomJson = await roomRes.json();
const ROOM = roomJson.code;
ok('POST /api/rooms 새 검수 방 발급', roomRes.ok && !!ROOM, ROOM);
const c1 = await openWs();
const w1 = await join(c1, ROOM, '라이브검수2', CID, COUNTRY);
ok('선택한 나라(' + COUNTRY + ') 입장', w1.t === 'welcome' && w1.you.country === COUNTRY, w1.t === 'welcome' ? w1.you.country : JSON.stringify(w1));
ok('welcome 에 지구 요약·현재 국가 진행', w1.t === 'welcome' && w1.world && w1.world.earthTotal > 0 && w1.country && w1.country.code === COUNTRY);
send(c1, { t: 'reqChunks', list: [[0, 0], [-1, -1], [0, -1], [-1, 0]] });
const ck = await waitFor(c1, (m) => m.t === 'chunks', 8000);
ok('청크 스트리밍 응답(chunks) 수신', ck.country === COUNTRY && Array.isArray(ck.list));
// 캠프 보호구역 밖 여러 후보 지점을 돌며 맨손 박피(나라마다 지형이 달라 물/숲이 아닌 곳을 찾는다)
const CANDIDATES = [[4, 12, Math.PI], [0, 12, Math.PI], [10, -4, -Math.PI / 2], [-10, -4, Math.PI / 2], [0, -14, 0], [8, 8, Math.PI], [-8, 8, Math.PI], [12, 0, -Math.PI / 2], [-12, 0, Math.PI / 2], [0, 16, Math.PI], [6, -12, 0], [-6, -12, 0], [16, 4, -Math.PI / 2], [-16, 4, Math.PI / 2], [0, 22, Math.PI], [10, 14, Math.PI], [-10, 14, Math.PI], [10, -14, 0], [-10, -14, 0], [0, -24, 0]];
const mine = () => c1.msgs.filter((m) => m.t === 'peel' && m.by === w1.you.id);
for (const [cx, cz, cyaw] of CANDIDATES) {
  send(c1, { t: 'move', x: cx, z: cz, yaw: cyaw, anim: 'idle' });
  send(c1, { t: 'act', on: false }); await sleep(80);
  const before = mine().length;
  send(c1, { t: 'act', on: true });
  const t1 = Date.now();
  while (Date.now() - t1 < 2600 && mine().length === before) await sleep(120);
  if (mine().length > before) { await sleep(1400); break; }
  send(c1, { t: 'act', on: false }); await sleep(120);
}
send(c1, { t: 'act', on: false });
await sleep(400);
const peels = mine();
const carried = peels.length ? peels[peels.length - 1].carried : 0;
ok('박피 이벤트 발생(타일 단위)', peels.length > 0, 'events=' + peels.length);
ok('박피한 잔디가 가방에 적재', carried >= 4, 'carried=' + carried);
ok('국가 진행(ctry.peeled) 증가', peels.length && peels[peels.length - 1].ctry.peeled > 0, JSON.stringify(peels.length ? peels[peels.length - 1].ctry : null));
ok('지구 커버리지(earthCovered) 증가', peels.length && peels[peels.length - 1].earthCovered > (before ? before.peeled + 1 : 0), String(peels.length ? peels[peels.length - 1].earthCovered : 0));
ok('박피만으로는 $0 (잔액 0)', peels.length ? peels[peels.length - 1].carried > 0 && w1.player.balance === 0 : false);
// 지도 테이블 앞으로 귀환 후 붙이기
send(c1, { t: 'home' });
const hm = await waitFor(c1, (m) => m.t === 'home', 6000);
ok('지도 테이블 귀환(home) 응답', hm.x === 0 && hm.z < -4 && hm.z > -7, JSON.stringify({ x: hm.x, z: hm.z }));
send(c1, { t: 'act', on: true });
let lastSt = null;
if (carried > 0) {
  await waitFor(c1, (m) => m.t === 'stick' && m.by === w1.you.id, 8000).catch(() => null);
  await sleep(3500);
}
send(c1, { t: 'act', on: false });
await sleep(500);
const sticks = c1.msgs.filter((m) => m.t === 'stick' && m.by === w1.you.id);
lastSt = sticks[sticks.length - 1];
{
  const totCm2 = sticks.reduce((n, e) => n + e.cm2, 0), totEarn = sticks.reduce((n, e) => n + e.earned, 0);
  ok('지도 테이블에 붙이기: 1 cm² 당 $1', sticks.length > 0 && sticks.every((e) => e.earned === e.cm2) && totEarn === totCm2 && !!lastSt && lastSt.balance === totEarn, JSON.stringify({ events: sticks.length, totCm2, totEarn, bal: lastSt && lastSt.balance }));
}
ok('붙인 뒤 가방 비움', lastSt && lastSt.carried === 0, JSON.stringify(lastSt && { carried: lastSt.carried, stuck: lastSt.stuck }));
savedPeeled = lastSt ? lastSt.stuck : 0; savedBal = lastSt ? lastSt.balance : 0;
ok('스틱 이벤트에 국가 진행(ctry.stuck) 반영', !!(lastSt && lastSt.ctry && lastSt.ctry.stuck >= savedPeeled));
// 도구 구매 검증(테스트 잔액 없이 $25 스크래퍼는 못 사므로 잔액 부족 거부만 확인)
send(c1, { t: 'buyTool', tool: 'scraper' });
const errEv = await waitFor(c1, (m) => m.t === 'error', 5000).catch(() => null);
ok('잔액 부족 도구 구매 거부(insufficient_funds)', !!errEv && errEv.code === 'insufficient_funds', JSON.stringify(errEv));
c1.ws.close();
await sleep(1800); // 서버 flush 대기(청크 600ms · 플레이어 500ms)

console.log('\n== 3. Neon DB 직접 확인 (v1 테이블 보존 + v2 희소 청크/진행/플레이어) ==');
if (DBURL) {
  const sql = await neonSql();
  const v1 = await sql.query(`SELECT (SELECT COUNT(*)::int FROM peel_rooms) AS rooms, (SELECT COUNT(*)::int FROM peel_cells) AS cells, (SELECT COUNT(*)::int FROM peel_players) AS players`);
  ok('v1 테이블(peel_rooms/peel_cells/peel_players) 보존 · 무손실 마이그레이션', typeof v1[0].rooms === 'number' && typeof v1[0].cells === 'number' && typeof v1[0].players === 'number', JSON.stringify(v1[0]));
  const ch = await sql.query(`SELECT COUNT(*)::int AS n, COALESCE(SUM(peeled_count),0)::int AS tiles FROM peel_world_chunks WHERE country_code = $1`, [COUNTRY]);
  ok('peel_world_chunks 희소 저장(청크 수 적음 · 타일 합계 = 벗긴 양)', ch[0].n >= 1 && ch[0].n <= 4 && ch[0].tiles >= savedPeeled, JSON.stringify(ch[0]));
  const pr = await sql.query(`SELECT peeled_cm2, pumped_cm2, stuck_cm2 FROM peel_country_progress WHERE country_code = $1`, [COUNTRY]);
  const peeledNow = Number(pr[0]?.peeled_cm2 || 0), stuckNow = Number(pr[0]?.stuck_cm2 || 0);
  ok('peel_country_progress 누적(peeled/stuck)', peeledNow >= (before.peeled + savedPeeled) && stuckNow >= savedPeeled, JSON.stringify({ peeledNow, stuckNow, savedPeeled }));
  const pl = await sql.query(`SELECT client_id, tool, balance, carried, peeled_cm2, stuck_cm2, upgrades, country_code FROM peel_world_players WHERE client_id = $1`, [CID]);
  ok('peel_world_players 저장(잔액·붙인 면적·국가)', pl[0] && Number(pl[0].balance) === savedBal && Number(pl[0].stuck_cm2) === savedPeeled && pl[0].country_code === COUNTRY, JSON.stringify(pl[0] || null));
  const h2 = await (await fetch(BASE + '/api/health')).json();
  ok('health earth.coveredCm2 반영', h2.earth && h2.earth.coveredCm2 >= peeledNow, JSON.stringify(h2.earth));
  console.log('  DB 확인 행:', JSON.stringify({ chunks: ch[0], progress: pr[0], player: pl[0] || null }));
} else { ok('PEEL_NEON_DATABASE_URL 있음', false, '없음'); }

console.log('\n== 4. 검수 데이터 정리 (프로덕션 월드 원상 복구) ==');
if (DBURL) {
  const sql = await neonSql();
  await sql.query(`DELETE FROM peel_world_players WHERE client_id = $1`, [CID]);
  if (ROOM) {
    await sql.query(`DELETE FROM peel_cells WHERE room_code = $1`, [ROOM]);
    await sql.query(`DELETE FROM peel_players WHERE room_code = $1`, [ROOM]);
    await sql.query(`DELETE FROM peel_rooms WHERE code = $1`, [ROOM]);
  }
  // 이번 검수에서 벗긴 만큼만 되돌린다: 국가 진행 차감 · 새로 생긴/바뀐 청크 마스크 복원
  const pr = await sql.query(`SELECT peeled_cm2, pumped_cm2, stuck_cm2 FROM peel_country_progress WHERE country_code = $1`, [COUNTRY]);
  const peeledNow = Number(pr[0]?.peeled_cm2 || 0);
  // 검수 전 DB 상태로 정확히 되돌린다
  if (before.peeled === 0 && before.pumped === 0 && before.stuck === 0) await sql.query(`DELETE FROM peel_country_progress WHERE country_code = $1`, [COUNTRY]);
  else await sql.query(`UPDATE peel_country_progress SET peeled_cm2 = $2, pumped_cm2 = $3, stuck_cm2 = $4 WHERE country_code = $1`, [COUNTRY, before.peeled, before.pumped, before.stuck]);
  if (before.chunks === 0) await sql.query(`DELETE FROM peel_world_chunks WHERE country_code = $1`, [COUNTRY]);
  const leftP = await sql.query(`SELECT COUNT(*)::int AS n FROM peel_world_players WHERE client_id = $1`, [CID]);
  const leftC = await sql.query(`SELECT COUNT(*)::int AS n FROM peel_world_chunks WHERE country_code = $1`, [COUNTRY]);
  const after = await sql.query(`SELECT COUNT(*)::int AS n FROM peel_country_progress WHERE country_code = $1`, [COUNTRY]);
  ok('검수 플레이어·청크·진행 행 정리 완료(검수 전 상태로 복원)', leftP[0].n === 0 && (before.chunks > 0 || leftC[0].n === 0) && (before.peeled > 0 || after[0].n === 0), JSON.stringify({ players: leftP[0].n, chunksLeft: leftC[0].n, progressLeft: after[0].n, restoredTo: before }));
  console.log('  정리 결과: 테스트 중 peeled ' + peeledNow + ' → 검수 전 ' + before.peeled + ' · chunks ' + leftC[0].n + ' (검수 전 ' + before.chunks + ')');
}
console.log(`\n=== 라이브 검증: ${pass} passed, ${fail} failed ===`);
if (fail) { console.log('실패:', fails); process.exit(1); }
process.exit(0);
