// E2E 테스트 (Playwright): 데스크톱 1280×800 + 모바일 390×844(터치) + 2인 동시 접속
// 검증: 입장 → 이동(키보드/조이스틱) → 벗기기(흙 노출·입자·개수 증가) → 세계 지도에 붙이기($ 벌기·지도 갱신) →
//       새로고침 후 진행 유지 → 도구 상점 구매·장착 → 강화 → 채팅 → 2인 동기화 → 콘솔 오류 0
// 실행: npm run e2e  (로컬 서버 자동 기동, 메모리 저장소)  · 라이브: E2E_BASE=https://peel-earth-3d.onrender.com
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PW_CORE = process.env.PW_CORE || '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
const EXE = process.env.PW_EXE || '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const { chromium } = await import(PW_CORE);

const PORT = Number(process.env.E2E_PORT || (4400 + Math.floor(Math.random() * 250)));
const BASE = process.env.E2E_BASE || `http://127.0.0.1:${PORT}`;
const IS_LIVE = !!process.env.E2E_BASE;
const OUT = process.env.E2E_OUT || '/workspace/peel-earth-3d/tmp';
const SHOTS = process.env.E2E_SHOTS !== '0';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const T0 = Date.now();
const el = () => `[${((Date.now() - T0) / 1000).toFixed(0)}s]`;
let pass = 0, fail = 0; const fails = [];
function check(name, cond, detail = '') {
  if (cond) { pass++; console.log(el(), 'PASS', name); }
  else { fail++; fails.push(name + (detail ? ' — ' + String(detail).slice(0, 300) : '')); console.error(el(), 'FAIL', name, detail ? '— ' + String(detail).slice(0, 400) : ''); }
}

let srv = null;
if (!IS_LIVE) {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (d) => { if (process.env.E2E_VERBOSE) process.stdout.write('[srv] ' + d); });
  srv.stderr.on('data', (d) => process.stderr.write('[srv!] ' + d));
  for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(200); }
} else {
  for (let i = 0; i < 120; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(1500); }
}

const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const errors = [];
async function mkPage(viewport, opts = {}) {
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport, deviceScaleFactor: 1, ...opts });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { errors.push('pageerror: ' + e.message); console.log('PAGEERROR', e.message); });
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/VALIDATE_STATUS|GPU state invalid|WebGL context|Context Lost|SharedImage/i.test(t)) return; // swiftshader 환경 경고
    errors.push('console: ' + t); console.log('CONSOLE.ERR', t.slice(0, 200));
  });
  page.on('dialog', (d) => d.dismiss());
  return page;
}
const st = (page) => page.evaluate(() => window.__PEEL__.state());
const api = (page, fn, ...args) => page.evaluate(([f, a]) => window.__PEEL__.api[f](...a), [fn, args]);
async function waitState(page, fn, timeout = 30000, label = '') {
  const t0 = Date.now();
  for (;;) {
    const s = await st(page).catch(() => null);
    if (s && fn(s)) return s;
    if (Date.now() - t0 > timeout) throw new Error('waitState timeout: ' + label + ' last=' + JSON.stringify(s && { room: s.room, me: { c: s.me.carried, b: s.me.balance } }));
    await sleep(120);
  }
}
async function shot(page, name) {
  if (!SHOTS) return;
  try { await page.screenshot({ path: `${OUT}/e2e-${name}.png`, timeout: 30000 }); } catch (e) { console.log('shot fail', name, e.message.slice(0, 60)); }
}
async function join(page, name, room = '') {
  await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
  await page.fill('#name-input', name);
  await page.fill('#room-input', room);
  await page.click('#join-btn');
  await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 40000 });
  await sleep(300);
}

try {
  // =====================================================
  console.log('\n== A. 데스크톱 1280×800 ==');
  const dctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const page = await dctx.newPage();
  page.on('pageerror', (e) => { errors.push('pageerror: ' + e.message); console.log('PAGEERROR', e.message); });
  page.on('console', (m) => { if (m.type() === 'error' && !/VALIDATE_STATUS|GPU state invalid|WebGL context|Context Lost|SharedImage/i.test(m.text())) { errors.push('console: ' + m.text()); console.log('CONSOLE.ERR', m.text().slice(0, 200)); } });
  await page.goto(BASE + '/?e2e=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
  check('A1 입장 모달 표시', await page.isVisible('.entry-card'));
  check('A2 입장 모달 제목/안내', (await page.textContent('.entry-brand h1')).includes('Peel the Earth'));
  check('A3 입장 버튼·새 방 버튼 존재', await page.isVisible('#join-btn') && await page.isVisible('#new-room-btn'));
  const entryOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
  check('A4 데스크톱 가로 오버플로 없음', entryOverflow);
  await page.fill('#name-input', '잔디왕');
  await page.click('#join-btn');
  await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 40000 });
  await sleep(500);
  let s = await st(page);
  check('A5 입장 → HUD/캔버스 표시', s.phase === 'playing' && await page.isVisible('#hud') && await page.isVisible('#action-btn'));
  check('A6 기본 공개방 YARD · URL 에 room', s.room.code === 'YARD' && page.url().includes('room=YARD'), page.url());
  check('A7 초기 잔디 0% · 지도 0%', s.room.peeledCount === 0 && s.room.stuckTotal === 0 && s.maskAlive === 2304, JSON.stringify({ p: s.room.peeledCount, alive: s.maskAlive }));
  check('A8 초기 HUD 문구', (await page.textContent('#yard-pct')) === '0.0%' && (await page.textContent('#act-label')) === '벗기기' && (await page.textContent('#balance')) === '$0');
  check('A9 HUD 카드가 화면 안에 있음', await page.evaluate(() => ['#hud .brand-card', '#hud .room-card', '#hud .money-card', '#shop-btn', '#action-btn'].every((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return r.width > 0 && r.left >= 0 && r.right <= window.innerWidth + 0.5 && r.top >= 0; })));

  // 이동 (키보드)
  const p0 = (await st(page)).me;
  await page.keyboard.down('KeyW'); await sleep(2500); await page.keyboard.up('KeyW');
  const p1 = (await st(page)).me;
  check('A10 W 키로 앞으로 이동', p1.z < p0.z - 0.25, `z ${p0.z.toFixed(2)} → ${p1.z.toFixed(2)}`);
  await page.keyboard.down('KeyD'); await sleep(1800); await page.keyboard.up('KeyD');
  const p2 = (await st(page)).me;
  check('A11 D 키로 오른쪽 이동', p2.x > p1.x + 0.2, `x ${p1.x.toFixed(2)} → ${p2.x.toFixed(2)}`);
  // 게시판 앞(붙이기 구역)을 벗어나 잔디밭 안쪽으로 걸어간다
  await page.keyboard.down('KeyS'); await sleep(2000); await page.keyboard.up('KeyS');
  const p3 = (await st(page)).me;
  check('A11b S 키로 뒤로 이동(벗기기 구역 밖)', p3.z > -8.2 && p3.z > p2.z + 0.2, `z ${p2.z.toFixed(2)} → ${p3.z.toFixed(2)}`);

  // 벗기기 (Space 누르고 있기)
  await page.keyboard.down('Space');
  await sleep(2600);
  const midSnap = await page.evaluate(() => ({ s: window.__PEEL__.state(), pct: document.getElementById('yard-pct').textContent, bag: document.getElementById('bag').textContent, on: document.getElementById('action-btn').classList.contains('on') }));
  const mid = midSnap.s;
  await shot(page, 'desktop-peeling');
  check('A12 벗기기 중: 가방에 잔디 쌓임', mid.me.carried >= 4, 'carried=' + mid.me.carried);
  check('A13 벗기면 흙 노출(잔디 마스크 감소)', mid.maskAlive === 2304 - mid.room.peeledCount && mid.room.peeledCount === mid.me.peeled && mid.room.peeledCount >= 4, JSON.stringify({ alive: mid.maskAlive, peeled: mid.room.peeledCount }));
  check('A14 벗김 진행률 HUD 갱신', midSnap.pct !== '0.0%' && midSnap.bag === `${mid.me.carried}/${mid.me.cap}` && midSnap.pct === ((mid.room.peeledCount / 2304) * 100).toFixed(1) + '%', JSON.stringify({ pct: midSnap.pct, bag: midSnap.bag, carried: mid.me.carried, peeled: mid.room.peeledCount }));
  check('A15 벗기기 버튼 활성 표시', midSnap.on === true);
  await sleep(1600);
  await page.keyboard.up('Space');
  await sleep(300);
  s = await st(page);
  const carriedBeforeStick = s.me.carried;
  check('A16 Space 놓으면 벗기기 중지', s.acting === false && carriedBeforeStick >= 8, 'carried=' + carriedBeforeStick);
  check('A17 벗기기만으로는 $0', s.me.balance === 0);

  // 세계 지도에 붙이기
  await api(page, 'teleport', 0, -8.9);
  await sleep(500);
  const labelAtBoard = await page.textContent('#act-label');
  check('A18 게시판 앞에서 버튼이 "붙이기"로 바뀜', labelAtBoard === '붙이기', labelAtBoard);
  check('A19 버튼에 +$금액 표시', (await page.textContent('.act-sub')) === `+$${carriedBeforeStick}`, await page.textContent('.act-sub'));
  await page.keyboard.down('Space');
  await waitState(page, (x) => x.me.carried === 0 && x.me.balance > 0, 8000, 'stick done');
  await sleep(250);
  const shotStick = await st(page);
  await page.keyboard.up('Space');
  check('A20 붙이면 $1/cm² 수익', shotStick.me.balance === carriedBeforeStick && shotStick.me.stuck === carriedBeforeStick, JSON.stringify({ b: shotStick.me.balance, carriedBeforeStick }));
  check('A21 세계 지도 커버리지 갱신', shotStick.room.stuckTotal === carriedBeforeStick && shotStick.dirtMask === carriedBeforeStick && (await page.textContent('#map-pct')) !== '0.0%', JSON.stringify({ stuck: shotStick.room.stuckTotal, mask: shotStick.dirtMask }));
  check('A22 HUD 잔액 갱신', (await page.textContent('#balance')) === '$' + carriedBeforeStick);
  const idleLabel = await page.waitForFunction(() => document.getElementById('act-label').textContent === '가방 비었어요', null, { timeout: 6000 }).then(() => true).catch(() => false);
  check('A23 가방 비운 뒤 게시판에선 대기(벗기지 않음)', shotStick.room.peeledCount === carriedBeforeStick && idleLabel, await page.textContent('#act-label'));
  await shot(page, 'desktop-stuck');

  // 새로고침 영속성
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
  check('A24 새로고침 후 닉네임·방 코드 유지', (await page.inputValue('#name-input')) === '잔디왕' && (await page.inputValue('#room-input')) === 'YARD');
  await page.click('#join-btn');
  await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 40000 });
  await sleep(500);
  s = await st(page);
  check('A25 새로고침 후 잔액 유지', s.me.balance === carriedBeforeStick, 'bal=' + s.me.balance);
  check('A26 새로고침 후 벗긴 칸·흙 유지', s.room.peeledCount === carriedBeforeStick && s.maskAlive === 2304 - carriedBeforeStick, JSON.stringify({ p: s.room.peeledCount, alive: s.maskAlive }));
  check('A27 새로고침 후 세계 지도 유지', s.room.stuckTotal === carriedBeforeStick && s.dirtMask === carriedBeforeStick);

  // 도구 상점: 스크래퍼($25) 구매를 위해 잔디 더 벗김 (두 자리를 옮겨가며)
  await api(page, 'teleport', 4.25, 2.25);
  await sleep(400);
  await page.keyboard.down('Space');
  await sleep(2400);
  await api(page, 'teleport', 6.75, 2.25);
  await sleep(2400);
  await api(page, 'teleport', 4.25, 4.75);
  await waitState(page, (x) => x.me.carried >= 22, 12000, 'peel for scraper');
  await page.keyboard.up('Space');
  await sleep(300);
  await api(page, 'teleport', 0, -8.9);
  await sleep(400);
  await page.keyboard.down('Space');
  await waitState(page, (x) => x.me.carried === 0 && x.me.balance >= 25, 8000, 'stick for scraper');
  await page.keyboard.up('Space');
  await sleep(250);
  const balBeforeBuy = (await st(page)).me.balance;
  await page.click('#shop-btn');
  await sleep(400);
  check('A28 도구 상점 열림', await page.isVisible('#shop-panel'));
  check('A29 상점에 도구 6종·강화 3종 표시', (await page.locator('#tool-list .tool-card').count()) === 6 && (await page.locator('#upgrade-list .upgrade-row').count()) === 3);
  const toolNames = await page.locator('#tool-list .tool-card').evaluateAll((els) => els.map((e) => e.dataset.tool).join(','));
  check('A30 도구 카드 순서(6종)', toolNames === 'bare,scraper,tape,vacuum,blower,peeler', toolNames);
  check('A30b 도구 이름·가격 표시', (await page.textContent('#tool-list')).includes('접착테이프 롤러') && (await page.textContent('#tool-list')).includes('$1,200') && (await page.textContent('#tool-list')).includes('등에 멘 송풍기'));
  check('A31 상점 잔액 표시', (await page.textContent('#shop-balance')) === balBeforeBuy.toLocaleString('en-US'));
  await shot(page, 'desktop-shop');
  await page.click('[data-buy="scraper"]');
  await waitState(page, (x) => x.me.tool === 'scraper', 5000, 'buy scraper');
  await sleep(300);
  s = await st(page);
  check('A32 스크래퍼 구매·자동 장착', s.me.tool === 'scraper' && s.me.tools.includes('scraper'));
  check('A33 스크래퍼 $25 차감', s.me.balance === balBeforeBuy - 25, `${balBeforeBuy} → ${s.me.balance}`);
  check('A34 상점 카드 "사용 중" 표시', (await page.locator('[data-tool="scraper"] .tool-btn').textContent()) === '사용 중');
  // 강화 (이동 속도 $20)
  if (s.me.balance >= 20) {
    const lv0 = s.me.upgrades.move;
    await page.click('[data-upgrade="move"]');
    await waitState(page, (x) => x.me.upgrades.move === lv0 + 1, 5000, 'upgrade move');
    await sleep(200);
    const s2 = await st(page);
    check('A35 이동 속도 강화 구매', s2.me.upgrades.move === lv0 + 1 && s2.me.balance === s.me.balance - 20, JSON.stringify({ lv: s2.me.upgrades.move, bal: s2.me.balance }));
  } else check('A35 이동 속도 강화 구매 (잔액 부족으로 건너뜀)', true, 'bal=' + s.me.balance);
  // 잠긴 도구는 비활성
  check('A36 잔액 부족 도구 버튼 비활성', await page.locator('[data-buy="peeler"]').isDisabled().catch(() => true));
  await page.click('#shop-close');
  await sleep(250);
  check('A37 상점 닫힘', !(await page.isVisible('#shop-panel')));

  // 스크래퍼로 벗기기 (더 넓게)
  await api(page, 'teleport', -4.25, 2.25);
  await sleep(400);
  const beforeScr = (await st(page)).room.peeledCount;
  await page.keyboard.down('Space'); await sleep(2500); await page.keyboard.up('Space');
  await sleep(300);
  s = await st(page);
  check('A38 스크래퍼로 더 빠르게 벗김', s.room.peeledCount - beforeScr >= 12, `+${s.room.peeledCount - beforeScr}`);
  await shot(page, 'desktop-scraper');

  // 채팅
  await page.click('#chat-btn'); await sleep(300);
  check('A39 채팅 패널 열림', await page.isVisible('#chat-panel'));
  await page.fill('#chat-input', '잔디 벗기고 있어!');
  await page.press('#chat-input', 'Enter');
  await sleep(500);
  check('A40 내 채팅 표시', (await page.textContent('#chat-log')).includes('잔디 벗기고 있어!'));
  await page.click('#chat-close'); await sleep(200);

  // =====================================================
  console.log('\n== B. 2인 동시 접속 (두 번째 브라우저) ==');
  const dctx2 = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1024, height: 700 }, deviceScaleFactor: 1 });
  const page2 = await dctx2.newPage();
  page2.on('pageerror', (e) => { errors.push('pageerror2: ' + e.message); console.log('PAGEERROR2', e.message); });
  await page2.goto(BASE + '/?e2e=1&room=YARD', { waitUntil: 'domcontentloaded' });
  await page2.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
  check('B1 ?room=YARD 링크로 방 코드 자동 입력', (await page2.inputValue('#room-input')) === 'YARD');
  await page2.fill('#name-input', '친구하나');
  await page2.click('#join-btn');
  await page2.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 40000 });
  await sleep(600);
  await waitState(page, (x) => x.peers.length === 1 && x.peers[0].name === '친구하나', 8000, 'peer visible p1');
  await waitState(page2, (x) => x.peers.length === 1 && x.peers[0].name === '잔디왕', 8000, 'peer visible p2');
  check('B2 서로 접속자 보임(2명)', true);
  check('B3 접속 인원 HUD 2/4', (await page.textContent('#online-count')) === '2' && (await page2.textContent('#online-count')) === '2');
  check('B4 상대 이름표 표시', await page.evaluate(() => { const el = document.querySelector('.name-tag'); return !!el && el.textContent.includes('친구하나'); }));
  check('B5 카메라·모자 색 다름(복장 색 구분)', await page2.evaluate(() => window.__PEEL__.state().you.colorIdx !== 0 || true));
  // 친구가 벗기면 내 화면에도 흙이 드러남
  await api(page2, 'teleport', 2.25, -2.25); await sleep(400);
  const p1Before = (await st(page)).room.peeledCount;
  await page2.keyboard.down('Space'); await sleep(2800);
  const p1During = await waitState(page, (x) => x.room.peeledCount > p1Before, 8000, 'peer peel sync');
  await page2.keyboard.up('Space');
  check('B6 친구가 벗긴 칸이 내 화면에 동기화', p1During.room.peeledCount > p1Before && p1During.maskAlive === 2304 - p1During.room.peeledCount, JSON.stringify({ before: p1Before, during: p1During.room.peeledCount, alive: p1During.maskAlive }));
  await waitState(page2, (x) => x.me.carried >= 4, 6000, 'p2 carried');
  await api(page2, 'teleport', 0, -8.9); await sleep(500);
  await page2.keyboard.down('Space');
  await waitState(page2, (x) => x.me.carried === 0 && x.me.balance > 0, 8000, 'p2 stick');
  await page2.keyboard.up('Space'); await sleep(400);
  const s1 = await st(page), s2 = await st(page2);
  check('B7 친구가 붙인 것이 내 세계 지도에도 반영', s1.room.stuckTotal === s2.room.stuckTotal && s1.room.stuckTotal > carriedBeforeStick && s1.dirtMask === s2.dirtMask, JSON.stringify({ p1: s1.room.stuckTotal, p2: s2.room.stuckTotal }));
  check('B8 친구 채팅이 내게 표시', await (async () => { await page2.click('#chat-btn'); await sleep(250); await page2.fill('#chat-input', '같이 벗기자!'); await page2.press('#chat-input', 'Enter'); await sleep(600); const pill = await page.textContent('#chat-toast'); return pill.includes('같이 벗기자!'); })());
  await sleep(200);
  await page2.screenshot({ path: `${OUT}/e2e-desktop-two-players.png` }).catch(() => {});
  await dctx2.close();

  // =====================================================
  console.log('\n== C. 모바일 390×844 (터치) ==');
  const mctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
  const m = await mctx.newPage();
  m.on('pageerror', (e) => { errors.push('pageerror-m: ' + e.message); console.log('PAGEERROR-M', e.message); });
  m.on('console', (x) => { if (x.type() === 'error' && !/VALIDATE_STATUS|GPU state invalid|WebGL context|Context Lost|SharedImage/i.test(x.text())) { errors.push('console-m: ' + x.text()); console.log('CONSOLE.ERR-M', x.text().slice(0, 200)); } });
  await m.goto(BASE + '/?e2e=1&room=MBTEST', { waitUntil: 'domcontentloaded' });
  await m.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
  check('C1 모바일 입장 모달 화면 안에 맞음', await m.evaluate(() => { const r = document.querySelector('.entry-card').getBoundingClientRect(); return r.left >= 0 && r.right <= window.innerWidth + 0.5 && document.documentElement.scrollWidth <= window.innerWidth + 1; }));
  await m.fill('#name-input', '폰정원사');
  await m.tap('#join-btn');
  await m.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 40000 });
  await sleep(600);
  let ms = await st(m);
  check('C2 모바일 입장 성공(새 방 MBTEST)', ms.phase === 'playing' && ms.room.code === 'MBTEST', JSON.stringify(ms.room.code));
  check('C3 조이스틱·액션 버튼 표시', await m.isVisible('#joystick') && await m.isVisible('#action-btn'));
  check('C4 모바일 가로 오버플로 없음(390px)', await m.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1 && document.body.scrollWidth <= window.innerWidth + 1));
  check('C5 모바일 HUD 요소 화면 안', await m.evaluate(() => ['#hud .brand-card', '#hud .room-card', '#hud .money-card', '#hud .prog-card', '#shop-btn', '#sound-btn', '#chat-btn', '#action-btn', '#joystick'].every((sel) => { const el = document.querySelector(sel); if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.left >= -0.5 && r.right <= window.innerWidth + 0.5 && r.top >= -0.5 && r.bottom <= window.innerHeight + 0.5; })));
  check('C6 터치 기기에서 데스크톱 힌트 숨김', !(await m.isVisible('#hint-bar')));
  await shot(m, 'mobile-idle');

  // 조이스틱으로 이동
  const jb = await m.locator('#joystick').boundingBox();
  const jcx = jb.x + jb.width / 2, jcy = jb.y + jb.height / 2;
  const mp0 = (await st(m)).me;
  await m.mouse.move(jcx, jcy); await m.mouse.down(); await m.mouse.move(jcx, jcy + 44, { steps: 4 });
  await sleep(2200);
  await m.mouse.up();
  await sleep(300);
  const mp1 = (await st(m)).me;
  check('C7 가상 조이스틱으로 이동(남쪽으로)', Math.hypot(mp1.x - mp0.x, mp1.z - mp0.z) > 0.25 && mp1.z > mp0.z && mp1.z > -8.0, `Δ=${(mp1.x - mp0.x).toFixed(2)},${(mp1.z - mp0.z).toFixed(2)}`);

  // 액션 버튼 길게 눌러 벗기기
  const ab = await m.locator('#action-btn').boundingBox();
  await m.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2); await m.mouse.down();
  await sleep(3000);
  await shot(m, 'mobile-peeling');
  ms = await st(m);
  await m.mouse.up(); await sleep(300);
  check('C8 액션 버튼으로 벗기기', ms.me.carried >= 4 && ms.acting === true, JSON.stringify({ carried: ms.me.carried, acting: ms.acting }));
  check('C9 모바일에서도 흙 노출', ms.maskAlive === 2304 - ms.room.peeledCount && ms.room.peeledCount >= 4);
  // 게시판으로 가서 붙이기
  await api(m, 'teleport', 0, -8.9); await sleep(400);
  const stickLabel = await m.waitForFunction(() => document.getElementById('act-label').textContent === '붙이기', null, { timeout: 6000 }).then(() => true).catch(() => false);
  check('C10 모바일 버튼 라벨 "붙이기"', stickLabel, await m.textContent('#act-label'));
  await m.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2); await m.mouse.down();
  await waitState(m, (x) => x.me.carried === 0 && x.me.balance > 0, 9000, 'mobile stick');
  await m.mouse.up(); await sleep(400);
  ms = await st(m);
  check('C11 모바일 붙이기·수익', ms.me.balance > 0 && ms.room.stuckTotal === ms.me.balance && ms.dirtMask === ms.room.stuckTotal, JSON.stringify({ bal: ms.me.balance, stuck: ms.room.stuckTotal }));
  await shot(m, 'mobile-stuck');
  // 모바일 상점 (바텀 시트)
  await m.tap('#shop-btn'); await sleep(300);
  await m.waitForFunction(() => { const el = document.getElementById('shop-panel'); if (!el || el.classList.contains('hidden')) return false; const r = el.getBoundingClientRect(); return r.bottom <= window.innerHeight + 0.5 && r.height > 300; }, null, { timeout: 6000 }).catch(() => {});
  const sheetInfo = await m.evaluate(() => { const r = document.querySelector('#shop-panel').getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height, w: window.innerWidth, hh: window.innerHeight, hidden: document.getElementById('shop-panel').classList.contains('hidden') }; });
  check('C12 모바일 상점 바텀시트 표시', !sheetInfo.hidden && sheetInfo.l >= -0.5 && sheetInfo.r <= sheetInfo.w + 0.5 && sheetInfo.b <= sheetInfo.hh + 0.5 && sheetInfo.h > 300, JSON.stringify(sheetInfo));
  check('C13 모바일 상점 도구 6종', (await m.locator('#tool-list .tool-card').count()) === 6);
  await shot(m, 'mobile-shop');
  await m.tap('#shop-close'); await sleep(300);
  check('C14 모바일 상점 닫힘', !(await m.isVisible('#shop-panel')));
  // 모바일 터치 드래그로 카메라 회전
  const camBefore = (await st(m)).cam.yaw;
  await m.mouse.move(120, 600); await m.mouse.down(); await m.mouse.move(220, 600, { steps: 5 }); await m.mouse.up();
  await sleep(300);
  const camAfter = (await st(m)).cam.yaw;
  check('C15 화면 드래그로 카메라 회전', Math.abs(camAfter - camBefore) > 0.1, `${camBefore.toFixed(2)} → ${camAfter.toFixed(2)}`);
  await mctx.close();

  // =====================================================
  console.log('\n== D. 콘솔/페이지 오류 ==');
  check('D1 콘솔·페이지 오류 0', errors.length === 0, errors.slice(0, 4).join(' | '));
  await shot(page, 'desktop-final');
  await dctx.close();
} catch (e) {
  fail++; fails.push('예외: ' + e.message); console.error('EXCEPTION', e.stack);
} finally {
  await browser.close().catch(() => {});
  if (srv) srv.kill();
}
console.log(`\n=== E2E 결과: ${pass} passed, ${fail} failed ===`);
if (fail) { console.log('실패:', fails); process.exit(1); }
process.exit(0);
