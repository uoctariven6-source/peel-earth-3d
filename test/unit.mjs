// npm test — 《Peel the Earth 3D》 단위 + API + WebSocket 통합 테스트 (메모리 저장소로 격리 실행, 프로덕션 DB 무관)
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';
import * as SH from '../public/js/shared.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
const fails = [];
function ok(name, cond, detail = '') {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; fails.push(name + (detail ? ' — ' + detail : '')); console.error('  FAIL', name, detail ? '— ' + String(detail).slice(0, 300) : ''); }
}
function eq(name, a, b) { ok(name, JSON.stringify(a) === JSON.stringify(b), `got ${JSON.stringify(a)} expected ${JSON.stringify(b)}`); }
function section(t) { console.log('\n== ' + t + ' =='); }

// ============================================================
section('1. 순수 로직 (공용 규칙)');
eq('격자 48×48 = 2,304 cm²', SH.TOTAL_CELLS, 2304);
eq('1 cm² 당 $1 수익', SH.calcEarn(25), 25);
eq('수익은 정수 내림', SH.calcEarn(12.9), 12);
eq('음수 수익 0', SH.calcEarn(-5), 0);
eq('도구 6종', SH.TOOLS.length, 6);
eq('도구 가격표', SH.TOOLS.map((t) => t.price).join(','), '0,25,90,240,550,1200');
eq('도구 이름 순서', SH.TOOLS.map((t) => t.name).join(','), '맨손,스크래퍼,접착테이프 롤러,회오리 청소기,등에 멘 송풍기,대형 잔디 벗기기 기계');
ok('도구 속도·범위 단조 증가', SH.TOOLS.every((t, i, a) => i === 0 || (t.rate > a[i - 1].rate && t.radius > a[i - 1].radius)));
eq('기본 가방 40 cm²', SH.bagCapacity({ bag: 0 }), 40);
eq('가방 Lv.3 = 160 cm²', SH.bagCapacity({ bag: 3 }), 160);
eq('가방 Lv.5 상한 = 240 cm²', SH.bagCapacity({ bag: 9 }), 240);
eq('속도 강화 Lv.2 = ×1.30', Math.round(SH.speedMul({ speed: 2 }) * 100), 130);
eq('이동 속도 Lv.0', SH.moveSpeed({ move: 0 }), SH.BASE_MOVE_SPEED);
ok('이동 속도 Lv.4 증가', SH.moveSpeed({ move: 4 }) > SH.BASE_MOVE_SPEED * 1.3);
eq('송풍기 Lv.0 벗기기 속도 = 30/초', SH.effectivePeelRate('blower', {}), 30);
eq('송풍기 Lv.2 속도 = 39/초', Math.round(SH.effectivePeelRate('blower', { speed: 2 }) * 10) / 10, 39);

// 칸 좌표
const c0 = SH.cellCenter(0);
eq('첫 칸(북서쪽) x', c0.x, -SH.YARD_HALF + SH.CELL_WORLD / 2);
eq('첫 칸 z', c0.z, -SH.YARD_HALF + SH.CELL_WORLD / 2);
eq('마지막 칸 인덱스', SH.cellIndex(SH.GRID - 1, SH.GRID - 1), SH.TOTAL_CELLS - 1);
eq('월드 좌표 → 칸', SH.cellAtWorld(0, 0), SH.cellIndex(24, 24));
eq('울타리 밖은 -1', SH.cellAtWorld(50, 0), -1);
const cand = SH.peelCandidates(0, 0, 0.55);
ok('반경 0.55m 안에 닿는 칸 12개(3×3+가장자리)', cand.length >= 8 && cand.length <= 16, 'n=' + cand.length);
const farthest = SH.cellCenter(cand[cand.length - 1]);
const nearest = SH.cellCenter(cand[0]);
ok('가까운 순 정렬', Math.abs(nearest.x) ** 2 + Math.abs(nearest.z) ** 2 <= Math.abs(farthest.x) ** 2 + Math.abs(farthest.z) ** 2);
const peeled = new Uint8Array(SH.TOTAL_CELLS);
const pick1 = SH.pickPeelCells(peeled, 0, 0, 0.55, 2);
eq('pickPeelCells 개수 제한', pick1.length, 2);
pick1.forEach((i) => { peeled[i] = 1; });
ok('이미 벗긴 칸은 다시 안 나옴', SH.pickPeelCells(peeled, 0, 0, 0.55, 5).every((i) => !pick1.includes(i)));
eq('peelTarget 맨손은 제자리', [SH.peelTarget(1, 2, 0, 'bare').x, SH.peelTarget(1, 2, 0, 'bare').z], [1, 2]);
const pgt = SH.peelTarget(0, 0, Math.PI / 2, 'blower');
ok('송풍기 대상은 바라보는 앞쪽', pgt.x > 0.6 && Math.abs(pgt.z) < 1e-9, `${pgt.x},${pgt.z}`);

// 붙이기 영역 · 충돌
ok('게시판 앞은 붙이기 영역', SH.isInStickZone(0, -8.9));
ok('게시판에서 먼 곳은 아님', !SH.isInStickZone(0, 0));
ok('게시판 옆으로 멀면 아님', !SH.isInStickZone(3.5, -8.9));
const clamped = SH.resolveMove(100, 100);
eq('울타리 안으로 클램프', [clamped.x, clamped.z], [SH.PLAY_BOUND, SH.PLAY_BOUND]);
const blocked = SH.resolveMove(0, -SH.YARD_HALF + 0.5);
ok('게시판 받침 통과 불가', blocked.z >= SH.BOARD_BLOCK.zMax - 1e-9, JSON.stringify(blocked));

// 구매 규칙
const pl = { tools: ['bare'], balance: 100, upgrades: { bag: 0, speed: 0, move: 0 } };
ok('맨손은 재구매 불가', !SH.canBuyTool(pl, 'bare').ok);
ok('잔액 부족 구매 거부', SH.canBuyTool(pl, 'blower').code === 'insufficient_funds');
const buyScr = SH.canBuyTool(pl, 'scraper');
ok('스크래퍼 $25 구매 가능', buyScr.ok && buyScr.cost === 25);
ok('없는 도구 거부', SH.canBuyTool(pl, 'laser').code === 'unknown_tool');
ok('가방 강화 $30 가능', SH.canBuyUpgrade(pl, 'bag').ok && SH.canBuyUpgrade(pl, 'bag').level === 1);
ok('없는 강화 거부', SH.canBuyUpgrade(pl, 'fly').code === 'unknown_upgrade');
const maxed = { tools: ['bare'], balance: 99999, upgrades: { bag: 5, speed: 5, move: 4 } };
ok('최고 레벨 강화 거부', SH.canBuyUpgrade(maxed, 'bag').code === 'max_level' && SH.canBuyUpgrade(maxed, 'move').code === 'max_level');

// 정리 함수들
eq('닉네임 정리', SH.sanitizeName('  <b>철수</b>  '), 'b철수/b');
eq('빈 닉네임 기본값', SH.sanitizeName('   '), '정원사');
eq('닉네임 12자 제한', SH.sanitizeName('가나다라마바사아자차카타파하').length, 12);
eq('방 코드 정리', SH.sanitizeRoomCode(' ab-12!x '), 'AB-12X');
const code = SH.makeRoomCode(() => 0.5);
ok('방 코드 5자', /^[A-Z0-9]{5}$/.test(code), code);
eq('소요 시간 표기', SH.formatDuration(125000), '02:05');
eq('퍼센트 표기', SH.formatPct(576, 2304), '25.0%');

// ============================================================
section('2. 서버 기동 · 정적 파일 · API');
const PORT = 4500 + Math.floor(Math.random() * 300);
const BASE = `http://127.0.0.1:${PORT}`;
const srv = spawn(process.execPath, ['server.js'], {
  cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory', PEEL_TEST_HOOKS: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
});
let srvErr = '';
srv.stderr.on('data', (d) => { srvErr += d; });
for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(150); }

try {
  const healthRes = await fetch(BASE + '/api/health');
  const health = await healthRes.json();
  ok('health ok', health.ok === true);
  eq('health 이름', health.name, 'peel-earth-3d');
  eq('health 버전', health.version, '1.0.0');
  ok('health db 필드', health.db && health.db.connected === true && typeof health.db.driver === 'string', JSON.stringify(health.db));
  eq('health 격자', health.grid, 48);

  const htmlRes = await fetch(BASE + '/');
  const html = await htmlRes.text();
  ok('라이브 HTML Cache-Control: no-cache', /no-cache/.test(htmlRes.headers.get('cache-control') || ''), htmlRes.headers.get('cache-control'));
  ok('HTML 에 ?v=1.0.0 자산', /style\.css\?v=1\.0\.0/.test(html) && /main\.js\?v=1\.0\.0/.test(html));
  ok('HTML 에 유니코드 이모지 없음(버튼/본문)', !/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html));
  for (const p of ['/css/style.css', '/js/main.js', '/js/shared.js', '/js/world.js', '/js/character.js', '/vendor/three.module.min.js']) {
    const r = await fetch(BASE + p);
    const isCode = /\.(js|css)$/.test(p);
    ok(`정적 ${p} 200${isCode ? ' + no-cache' : ''}`, r.ok && (!isCode || /no-cache/.test(r.headers.get('cache-control') || '')), r.status + ' ' + r.headers.get('cache-control'));
  }
  const cfg = await (await fetch(BASE + '/api/config')).json();
  eq('config 도구 6종', cfg.tools.length, 6);
  eq('config 최대 4인', cfg.maxPlayers, 4);
  ok('config 공개방 존재', cfg.publicRoom && cfg.publicRoom.code === 'YARD', JSON.stringify(cfg.publicRoom));

  // ---------- WS 헬퍼 ----------
  function openClient() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
      const c = { ws, msgs: [], events: [], closed: false };
      ws.on('message', (raw) => { const m = JSON.parse(String(raw)); c.msgs.push(m); c.events.push(m); if (c._onMsg) c._onMsg(m); });
      ws.on('close', (code) => { c.closed = true; c.closeCode = code; });
      ws.on('open', () => resolve(c));
      ws.on('error', reject);
    });
  }
  function waitFor(c, pred, timeout = 8000, label = '') {
    return new Promise((resolve, reject) => {
      const found = c.msgs.find(pred);
      if (found) return resolve(found);
      const t0 = Date.now();
      c._onMsg = (m) => { if (pred(m)) { c._onMsg = null; resolve(m); } };
      const iv = setInterval(() => { if (Date.now() - t0 > timeout) { clearInterval(iv); c._onMsg = null; reject(new Error('timeout ' + label)); } }, 30);
      const done = (m) => { clearInterval(iv); };
      c._onMsg = (m) => { if (pred(m)) { c._onMsg = null; done(); resolve(m); } };
    });
  }
  const send = (c, o) => c.ws.send(JSON.stringify(o));
  async function joinDefault(name, cid) {
    const c = await openClient();
    send(c, { t: 'join', room: null, name, clientId: cid });
    const w = await waitFor(c, (m) => m.t === 'welcome' || m.t === 'error', 6000, 'welcome ' + name);
    return { c, w };
  }

  section('3. 실시간 협동: 입장 · 벗기기 · 붙이기 · 수익');
  const { c: c1, w: w1 } = await joinDefault('테스터1', 'e2e-client-1');
  ok('기본 공개방 YARD 입장', w1.t === 'welcome' && w1.room.code === 'YARD', JSON.stringify(w1).slice(0, 200));
  eq('새 플레이어 잔액 0', w1.player.balance, 0);
  eq('새 플레이어 도구 bare', w1.player.tool, 'bare');
  ok('시작 위치는 게시판 앞 남쪽', w1.you.z > -8.5);

  // 이동 → 상태 브로드캐스트 반영
  send(c1, { t: 'move', x: 3, z: 2, yaw: 1.2, anim: 'walk' });
  await sleep(150);
  let stMsg = await waitFor(c1, (m) => m.t === 'state' && m.players.some((p) => p.id === w1.you.id && Math.abs(p.x - 3) < 0.01 && Math.abs(p.z - 2) < 0.01), 3000, 'state move');
  ok('이동 동기화', !!stMsg);
  send(c1, { t: 'move', x: 999, z: 999, yaw: 0, anim: 'idle' });
  await sleep(130);
  stMsg = await waitFor(c1, (m) => m.t === 'state' && m.players.some((p) => p.id === w1.you.id && p.x <= SH.PLAY_BOUND && p.z <= SH.PLAY_BOUND && p.x < 50), 3000, 'clamp');
  ok('서버가 울타리 밖 이동을 막음', !!stMsg);

  // 벗기기: 2.2초 동안 누르기 → 약 8~9칸
  send(c1, { t: 'move', x: 2.5, z: 1.5, yaw: 0, anim: 'peel' });
  send(c1, { t: 'act', on: true });
  await sleep(2300);
  send(c1, { t: 'act', on: false });
  await sleep(150);
  const peelEvs = c1.msgs.filter((m) => m.t === 'peel' && m.by === w1.you.id);
  const peeledByMe = peelEvs.reduce((n, e) => n + e.cells.length, 0);
  ok('벗기기 이벤트 발생', peelEvs.length > 0 && peeledByMe >= 7 && peeledByMe <= 11, `cells=${peeledByMe} evs=${peelEvs.length}`);
  ok('벗긴 칸은 플레이어 주변(반경 0.55m 원이 닿는 칸)', peelEvs.flatMap((e) => e.cells).every((idx) => {
    const cc = SH.cellCenter(idx);
    const dx = Math.max(Math.abs(cc.x - 2.5) - 0.25, 0), dz = Math.max(Math.abs(cc.z - 1.5) - 0.25, 0);
    return Math.hypot(dx, dz) <= 0.551;
  }));
  ok('가방(carried)에 누적', peelEvs[peelEvs.length - 1].carried === peeledByMe);
  ok('잔디 벗김 진행률 갱신', peelEvs[peelEvs.length - 1].peeledCount === peeledByMe);
  eq('벗기기만으로는 $0 (붙여야 돈)', peelEvs[peelEvs.length - 1].balance ?? 0, 0);

  // 게시판으로 이동 후 붙이기
  send(c1, { t: 'move', x: 0, z: -8.9, yaw: Math.PI, anim: 'stick' });
  send(c1, { t: 'act', on: true });
  await sleep(1300);
  send(c1, { t: 'act', on: false });
  await sleep(150);
  const stickEvs = c1.msgs.filter((m) => m.t === 'stick' && m.by === w1.you.id);
  const stuckSum = stickEvs.reduce((n, e) => n + e.cm2, 0);
  eq('붙인 면적 = 벗긴 면적', stuckSum, peeledByMe);
  eq('수익 = 1 cm² 당 $1', stickEvs[stickEvs.length - 1].balance, peeledByMe * 1);
  eq('세계 지도 stuckTotal 반영', stickEvs[stickEvs.length - 1].stuckTotal, peeledByMe);
  ok('붙이기 타일 범위(fromTile→toTile) 증가', stickEvs.every((e) => e.toTile - e.fromTile === e.cm2 && e.earned === e.cm2));
  eq('붙이면 가방 비워짐', stickEvs[stickEvs.length - 1].carried, 0);

  // 잔액 부족 구매 거부
  send(c1, { t: 'buyTool', tool: 'blower' });
  const err1 = await waitFor(c1, (m) => m.t === 'error' && m.code === 'insufficient_funds', 2000, 'insufficient');
  ok('잔액 부족 도구 구매 거부', !!err1);

  // 가방 한도까지 벗겨서 스크래퍼 구매 (도를 바꿔가며 40 cm² 채우기 — 도구 반경 밖으로 벗어나지 않게 이동)
  const spots = [[4.25, 3.25], [5.75, 3.25], [4.25, 4.75], [5.75, 4.75], [7.25, 3.25], [4.25, 6.25], [7.25, 4.75], [5.75, 6.25]];
  send(c1, { t: 'act', on: true });
  for (const [x, z] of spots) {
    send(c1, { t: 'move', x, z, yaw: 0, anim: 'peel' });
    await sleep(2300);
  }
  const before = c1.msgs.filter((m) => m.t === 'peel').reduce((n, e) => n + e.cells.length, 0);
  await sleep(900);
  const after = c1.msgs.filter((m) => m.t === 'peel').reduce((n, e) => n + e.cells.length, 0);
  send(c1, { t: 'act', on: false });
  await sleep(120);
  const capHits = c1.msgs.filter((m) => m.t === 'peel' && m.carried === 40);
  ok('가방 용량(40 cm²)에서 벗기기 정지', after - peeledByMe === 40 && capHits.length > 0, `after=${after} peeledByMe=${peeledByMe}`);
  ok('가방 한도 도달 후 추가 벗김 없음', before === after, `${before} vs ${after}`);
  send(c1, { t: 'move', x: 0, z: -8.9, yaw: Math.PI, anim: 'stick' });
  send(c1, { t: 'act', on: true });
  await sleep(1300);
  send(c1, { t: 'act', on: false });
  await sleep(150);
  let lastStick = c1.msgs.filter((m) => m.t === 'stick').pop();
  eq('두 번째 붙이기 후 잔액 = 40 + 이전', lastStick.balance, 40 + peeledByMe);
  // 스크래퍼 구매
  send(c1, { t: 'buyTool', tool: 'scraper' });
  const toolMsg = await waitFor(c1, (m) => m.t === 'tool' && m.bought === 'scraper', 2000, 'buy scraper');
  eq('스크래퍼 구매 후 자동 장착', toolMsg.tool, 'scraper');
  eq('스크래퍼 가격 $25 차감', toolMsg.balance, 40 + peeledByMe - 25);
  ok('보유 도구 목록 갱신', toolMsg.tools.includes('scraper') && toolMsg.tools.includes('bare'));
  // 장착 전환 + 미보유 장착 거부
  send(c1, { t: 'equip', tool: 'bare' });
  const eqMsg = await waitFor(c1, (m) => m.t === 'tool' && !m.bought && m.tool === 'bare', 2000, 'equip');
  eq('장착 전환', eqMsg.tool, 'bare');
  send(c1, { t: 'equip', tool: 'peeler' });
  const notOwned = await waitFor(c1, (m) => m.t === 'error' && m.code === 'not_owned', 2000, 'not owned');
  ok('미보유 도구 장착 거부', !!notOwned);
  // 강화 구매 (이동 속도 $20) + 잔액 부족 확인
  const balBeforeUp = toolMsg.balance;
  send(c1, { t: 'buyUpgrade', kind: 'move' });
  const upMsg = await waitFor(c1, (m) => m.t === 'upgrade' && m.kind === 'move', 2000, 'upgrade');
  eq('이동 속도 Lv.1', upMsg.upgrades.move, 1);
  eq('강화 비용 $20 차감', upMsg.balance, balBeforeUp - 20);
  send(c1, { t: 'buyUpgrade', kind: 'bag' });
  const poor = await waitFor(c1, (m) => m.t === 'error' && m.code === 'insufficient_funds' && c1.msgs.indexOf(m) > 0, 2000, 'poor upgrade');
  ok('강화 잔액 부족 거부', !!poor);

  section('4. 새로고침(재접속) 영속성 · 방 격리 · 정원 4명');
  c1.ws.close(); await sleep(200);
  const { c: c1b, w: w1b } = await joinDefault('테스터1', 'e2e-client-1');
  eq('재접속 후 잔액 유지', w1b.player.balance, upMsg.balance);
  eq('재접속 후 도구 유지', w1b.player.tool, 'bare');
  ok('재접속 후 보유 도구 유지', w1b.player.tools.join(',') === 'bare,scraper', w1b.player.tools.join(','));
  eq('재접속 후 강화 유지', w1b.player.upgrades.move, 1);
  eq('재접속 후 벗긴 칸 유지', w1b.room.peeled.length, peeledByMe + 40);
  eq('재접속 후 세계 지도 유지', w1b.room.stuckTotal, peeledByMe + 40);

  // 두 번째 플레이어 합류 → 서로 보임
  const { c: c2, w: w2 } = await joinDefault('테스터2', 'e2e-client-2');
  ok('2번째 플레이어 합류', w2.t === 'welcome' && w2.room.code === 'YARD');
  ok('온라인 목록에 2명', w2.online.length === 2, JSON.stringify(w2.online.map((o) => o.name)));
  const st2 = await waitFor(c2, (m) => m.t === 'state' && m.players.length === 2, 2500, 'state 2 players');
  ok('두 플레이어 상태 동기화', st2.players.every((p) => p.tool === 'bare' || p.tool === 'scraper'));
  eq('두 번째 플레이어 색상 다름', w2.you.colorIdx !== w1b.you.colorIdx, true);
  // 채팅
  send(c2, { t: 'chat', text: '안녕! 같이 벗기자' });
  const chat1 = await waitFor(c1b, (m) => m.t === 'chat' && m.text === '안녕! 같이 벗기자', 2000, 'chat');
  ok('채팅 브로드캐스트', chat1.name === '테스터2');

  // 새 비공개 방 생성 API + 격리 + 정원 4
  const nr = await (await fetch(BASE + '/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: '방장' }) })).json();
  ok('POST /api/rooms 새 코드 발급', nr.ok && /^[A-Z0-9]{5}$/.test(nr.code), JSON.stringify(nr));
  const inNew = [];
  for (let i = 0; i < 4; i++) {
    const c = await openClient(); send(c, { t: 'join', room: nr.code, name: '친구' + i, clientId: 'room-new-' + i });
    const w = await waitFor(c, (m) => m.t === 'welcome' || m.t === 'error', 4000, 'join new ' + i);
    ok(`새 방 ${i + 1}번째 입장`, w.t === 'welcome' && w.room.code === nr.code);
    eq(`새 방 ${i + 1}번째는 빈 잔디밭(격리)`, w.room.peeled.length, 0);
    inNew.push({ c, w });
  }
  const c5 = await openClient(); send(c5, { t: 'join', room: nr.code, name: '5번째', clientId: 'room-new-4' });
  const w5 = await waitFor(c5, (m) => m.t === 'welcome' || m.t === 'error', 4000, '5th');
  ok('정원 4명 초과 시 입장 거부(room_full)', w5.t === 'error' && w5.code === 'room_full', JSON.stringify(w5));
  c5.ws.close();
  // 나가면 빈 자리 생김
  inNew[3].c.ws.close(); await sleep(250);
  const c5b = await openClient(); send(c5b, { t: 'join', room: nr.code, name: '5번째', clientId: 'room-new-5' });
  const w5b = await waitFor(c5b, (m) => m.t === 'welcome' || m.t === 'error', 4000, '5th after leave');
  ok('한 명 나가면 다시 입장 가능', w5b.t === 'welcome');
  // 방 요약 API
  const rsum = await (await fetch(BASE + `/api/rooms/${nr.code}`)).json();
  ok('GET /api/rooms/:code 요약', rsum.ok && rsum.room.code === nr.code && rsum.room.totalCells === 2304);
  for (const x of inNew) { try { x.c.ws.close(); } catch (_) {} }
  c5b.ws.close();

  section('5. 100% 완료 · 새 잔디밭 · 완료 기록 보존');
  // YARD 방: c1b 로 거의 다 채운 상태로 만든 뒤 게시판에서 붙여 완료
  send(c1b, { t: 'move', x: 0, z: -8.9, yaw: Math.PI, anim: 'stick' });
  send(c1b, { t: '__testNearlyDone', carried: 50 });
  const sync = await waitFor(c1b, (m) => m.t === 'sync', 3000, 'sync');
  eq('완료 직전 상태: 전 칸 벗김', sync.peeledCount, 2304);
  eq('남은 붙이기 = 50', sync.stuckTotal, 2254);
  send(c1b, { t: 'act', on: true });
  await sleep(1400);
  send(c1b, { t: 'act', on: false });
  const comp = await waitFor(c1b, (m) => m.t === 'complete', 4000, 'complete');
  ok('100% 완료 이벤트', !!comp);
  eq('완료 통계: 총 수익 $2,304', comp.stats.totalEarned, 2304);
  eq('완료 통계: 벗긴 면적 2,304 cm²', comp.stats.peeledCm2, 2304);
  ok('완료 통계: 소요 시간 기록', comp.stats.durationMs > 0);
  const contribTotal = comp.stats.contributors.reduce((n, x) => n + x.stuckCm2, 0);
  eq('플레이어 기여 합 = 전체 면적', contribTotal, 2304);
  ok('기여자에 테스터1 포함', comp.stats.contributors.some((x) => x.name === '테스터1' && x.stuckCm2 > 0));
  ok('기여 비율 합 ≈ 1', Math.abs(comp.stats.contributors.reduce((n, x) => n + x.share, 0) - 1) < 1e-6);
  // 완료된 방에는 더 붙이기 불가
  send(c1b, { t: 'act', on: true }); await sleep(400); send(c1b, { t: 'act', on: false });
  eq('완료 후 추가 수익 없음', c1b.msgs.filter((m) => m.t === 'stick').pop().stuckTotal, 2304);
  // 완료된 YARD 에 ?room=YARD 로 들어오면 완료 상태·통계가 보임
  const { c: cAfter, w: wAfter } = await joinDefault('늦은손님', 'late-guest');
  ok('완료 후 기본 공개방은 새 잔디밭(YARD2)', wAfter.t === 'welcome' && wAfter.room.code === 'YARD2' && wAfter.complete === null, JSON.stringify(wAfter.room && wAfter.room.code));
  // 기본 공개방은 다음 번호(YARD2)로 새로 열림
  const { c: cPub, w: wPub } = await joinDefault('새손님', 'new-guest');
  ok('두 번째 기본 입장도 같은 진행 중 공개방(YARD2)', wPub.t === 'welcome' && wPub.room.code === 'YARD2' && wPub.room.peeled.length === 0, JSON.stringify(wPub.room && wPub.room.code));
  // 완료 기록이 /api/stats 에 남음
  const stats = await (await fetch(BASE + '/api/stats')).json();
  ok('완료 잔디밭 기록 보존', stats.completed.some((r) => r.code === 'YARD' && r.durationMs > 0) && stats.stats.completedRooms >= 1, JSON.stringify(stats.stats));
  // 같은 코드로 명시 입장하면 완료된 방 그대로
  const cLate = await openClient(); send(cLate, { t: 'join', room: 'YARD', name: '추억', clientId: 'nostalgia' });
  const wLate = await waitFor(cLate, (m) => m.t === 'welcome' || m.t === 'error', 4000, 'explicit completed');
  ok('?room=YARD 로 들어가면 100% 완료된 잔디밭 그대로', wLate.t === 'welcome' && wLate.room.code === 'YARD' && wLate.room.stuckTotal === 2304 && wLate.complete);

  for (const x of [c1b, c2, cAfter, cPub, cLate]) { try { x.ws.close(); } catch (_) {} }
} catch (e) {
  fail++; fails.push('예외: ' + e.message); console.error('EXCEPTION', e.stack);
} finally {
  srv.kill();
}

console.log(`\n=== 결과: ${pass} passed, ${fail} failed ===`);
if (fail) { console.log('실패 목록:', fails); process.exit(1); }
if (srvErr.trim()) console.log('server stderr:', srvErr.slice(0, 400));
process.exit(0);
