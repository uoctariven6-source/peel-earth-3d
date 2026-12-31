// test/e2e.mjs — 《Peel the Earth 3D》 v2.0.0 브라우저 E2E (데스크톱 1440×900 · 모바일 390×844) + 대표 스크린샷 캡처
// 실행: node test/e2e.mjs  (환경: PW_CORE, PW_EXE, E2E_PORT, SHOT_DIR)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PW_CORE = process.env.PW_CORE || '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
const EXE = process.env.PW_EXE || '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const SHOT_DIR = process.env.SHOT_DIR || '/workspace/downloads';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { chromium } = await import(PW_CORE);

const PORT = Number(process.env.E2E_PORT || 4791);
const BASE = process.env.E2E_BASE || `http://127.0.0.1:${PORT}`;
let srv = null;
if (!process.env.E2E_BASE) {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory', PEEL_TEST_HOOKS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stderr.on('data', (d) => process.stderr.write('[srv!] ' + d));
  let up = false;
  for (let i = 0; i < 80; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) { up = true; break; } } catch (_) {} await sleep(150); }
  if (!up) { console.error('서버 기동 실패'); process.exit(1); }
}
fs.mkdirSync(SHOT_DIR, { recursive: true });

let passed = 0, failed = 0; const fails = [];
function ok(name, cond, extra = '') {
  if (cond) { passed++; console.log('  PASS ' + name + (extra ? ' — ' + extra : '')); }
  else { failed++; fails.push(name + (extra ? ' — ' + extra : '')); console.log('  FAIL ' + name + (extra ? ' — ' + extra : '')); }
}
function section(t) { console.log('\n== ' + t + ' =='); }
const BENIGN = /VALIDATE_STATUS|GPU state invalid|WebGL context|Context Lost|SharedImage|Automatic fallback to software WebGL|GroupMarkerNotSet|GL Driver Message|WebGL: INVALID|WebGLRenderer/i;
function watch(page, errs, tag = '') {
  page.on('pageerror', (e) => { errs.push(tag + 'pageerror: ' + e.message); });
  page.on('console', (m) => { if (m.type() === 'error') { const t = m.text(); if (!BENIGN.test(t)) errs.push(tag + 'console: ' + t.slice(0, 200)); } });
  page.on('crash', () => errs.push(tag + 'page crashed'));
}

const LAUNCH_ARGS = ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'];
let browser = await chromium.launch({ executablePath: EXE, headless: true, args: LAUNCH_ARGS });

const helpers = (page) => ({
  st: () => page.evaluate(() => window.__PEEL__.state()),
  api: (fn, ...args) => page.evaluate(([f, a]) => window.__PEEL__.api[f](...a), [fn, args]),
  send: (o) => page.evaluate((x) => window.__PEEL__.api.rawSend(x), o),
  waitFor: async (fn, timeout = 15000, label = '') => {
    const t0 = Date.now();
    while (Date.now() - t0 < timeout) { try { if (await page.evaluate(fn)) return true; } catch (_) {} await sleep(120); }
    throw new Error('timeout ' + label);
  },
});
async function joinDesktop(name, extraCtx = {}) {
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, ...extraCtx });
  const page = await ctx.newPage();
  await page.goto(BASE + '/?e2e=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 30000 });
  await page.fill('#name-input', name);
  await page.click('#join-btn');
  await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 30000 });
  await sleep(900);
  return { ctx, page, ...helpers(page) };
}

try {
  // ============================================================
  section('1. 데스크톱 입장 · 국가 선택 (1440×900)');
  {
    const errs = [];
    const { ctx, page, st, api, send, waitFor } = await joinDesktop('E2E_잔디');
    watch(page, errs);
    // 이미 입장한 상태 → entry 로 새로 열어 국가 선택 확인
    await page.goto(BASE + '/?e2e=1&country=KR', { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 30000 });
    const itemCount = await page.locator('#country-list .country-item').count();
    ok('입장 국가 목록 120개국 이상', itemCount >= 120, `${itemCount}개`);
    ok('국가 목록에 대한민국·일본·미국·브라질·이집트 포함',
      await page.evaluate(() => ['KR', 'JP', 'US', 'BR', 'EG'].every((c) => !!document.querySelector(`#country-list .country-item[data-code="${c}"]`))));
    await page.fill('#country-search', '일본');
    await sleep(120);
    const jpCount = await page.locator('#country-list .country-item').count();
    ok('국가 검색(한글) 동작', jpCount >= 1 && jpCount < itemCount, `${jpCount}개`);
    await page.click('#country-list .country-item[data-code="JP"]');
    ok('국가 선택 시 선택 카드 갱신', (await page.textContent('#sel-name')) === '일본' && (await page.textContent('#sel-en')) === 'Japan', await page.textContent('#sel-meta'));
    await page.fill('#country-search', 'Brazil');
    await sleep(120);
    ok('국가 검색(영문) 동작', (await page.locator('#country-list .country-item[data-code="BR"]').count()) === 1);
    await page.fill('#country-search', '대한');
    await sleep(120);
    await page.click('#country-list .country-item[data-code="KR"]');
    ok('대한민국 다시 선택', (await page.textContent('#sel-name')) === '대한민국' && /98,983 km²/.test(await page.textContent('#sel-meta')));
    await page.fill('#name-input', '잔디왕');
    await page.click('#join-btn');
    await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 30000 });
    await sleep(1000);
    let s = await st();
    ok('입장 후 playing · 3인칭', s.phase === 'playing' && s.camMode === 'tp', s.camMode);
    ok('선택한 나라(대한민국)에서 시작', s.country === 'KR' && s.me.country === 'KR');
    ok('HUD 국가명 표시', (await page.textContent('#country-name')) === '대한민국');
    ok('위경도 표시', /°[NS] .*°[EW]/.test(await page.textContent('#latlon')), await page.textContent('#latlon'));
    ok('생태계(평원) 표시', (await page.textContent('#biome-chip')) === '평원');
    ok('초기 잔액 $0 · 저장고 표시', (await page.textContent('#balance')) === '$0' && /\/ 40 cm²/.test(await page.textContent('#bag')), await page.textContent('#bag'));

    // ============================================================
    section('2. 전지구 스케일 오픈 월드 (울타리 없음 · 구릉·숲·물·랜드마크)');
    ok('작은 울타리 없음(fence:false) · 대형 구릉 지형', s.world.fence === false && s.world.terrain === true);
    ok('잔디 블레이드 수천 개', s.world.grassCount > 1500, String(s.world.grassCount));
    ok('나무 수백 그루', s.world.treeCount > 150, String(s.world.treeCount));
    ok('랜드마크 4곳 이상', s.world.landmarks >= 4, String(s.world.landmarks));
    await waitFor(() => window.__PEEL__.state().chunks.known >= 20 && window.__PEEL__.state().chunks.requested === 0, 12000, 'chunk sync');
    s = await st();
    ok('청크 스트리밍 요청/응답 동작', s.chunks.known >= 20 && s.chunks.requested === 0, JSON.stringify(s.chunks));
    // 이동 → 지면 재중심화(청크 스트리밍)
    await api('teleport', 4, 8); await sleep(200);
    await send({ t: 'move', x: 4, z: 8, yaw: Math.PI, anim: 'idle' }); await sleep(350);
    s = await st();
    const p0 = { x: s.me.x, z: s.me.z }; const gc0 = { ...s.world.groundCenter }; const gr0 = { ...s.world.grassCenter };
    await api('setCam', 0, 0.42, 10); await sleep(200);
    await page.keyboard.down('KeyW');
    await waitFor(() => { const m = window.__PEEL__.state().me; return Math.hypot(m.x - 4, m.z - 8) > 3.2; }, 12000, 'walk').catch(() => {});
    await sleep(300);
    await page.keyboard.up('KeyW'); await sleep(350);
    s = await st();
    const moved = Math.hypot(s.me.x - p0.x, s.me.z - p0.z);
    ok('W 이동 동작(자유 이동)', moved > 3, moved.toFixed(2) + 'm');
    ok('이동에 따라 지면·잔디 중심이 따라옴(무한 스트리밍)', (s.world.groundCenter.x !== gc0.x || s.world.groundCenter.z !== gc0.z || s.world.grassCenter.x !== gr0.x || s.world.grassCenter.z !== gr0.z) && s.world.terrain === true, JSON.stringify(s.world.groundCenter) + ' / ' + JSON.stringify(s.world.grassCenter));
    ok('이동 후에도 지구본 좌표(위경도) 갱신', (await page.textContent('#latlon')) !== '' && /°[NS]/.test(await page.textContent('#latlon')));

    // ============================================================
    section('3. 박피 → 가방 → (이동)');
    await send({ t: 'move', x: 10, z: 16, yaw: Math.PI, anim: 'idle' });
    await api('teleport', 10, 16); await sleep(500);
    await page.keyboard.down('Space'); await sleep(1300); await page.keyboard.up('Space'); await sleep(500);
    s = await st();
    ok('맨손으로 잔디 박피 → 국가 진행 증가', s.countryProgress.peeled > 0, 'peeled=' + s.countryProgress.peeled);
    ok('가방에 잔디 적재', s.me.carried > 0, String(s.me.carried));
    ok('박피만으로는 돈 0', s.me.balance === 0);
    ok('국가 박피율 HUD 갱신(0% 아님)', (await page.textContent('#country-pct')) !== '0%', await page.textContent('#country-pct'));

    // ============================================================
    section('4. 시점 3종 전환: 1인칭 / 3인칭 / 지구본');
    await page.click('#cam-fp'); await sleep(500);
    s = await st();
    ok('[1인칭] 버튼 → FP 모드 · FP 도구 보임 · 캐릭터 숨김', s.camMode === 'fp' && s.fp.visible === true && s.dbg.charVisible === false, JSON.stringify(s.fp));
    ok('[1인칭] 세그먼트 활성 표시', await page.evaluate(() => document.querySelector('#cam-fp').classList.contains('active')));
    await page.click('#cam-tp'); await sleep(400);
    s = await st();
    ok('[3인칭] 버튼 → TP 모드 · 캐릭터 보임', s.camMode === 'tp' && s.dbg.charVisible === true && s.fp.visible === false);
    await page.click('#cam-globe'); await sleep(900);
    s = await st();
    ok('[지구본] 버튼 → 지구본 렌더 · 지구본 UI 표시', s.camMode === 'globe' && s.globe.visible === true && await page.isVisible('#globe-ui'));
    ok('[지구본] 국가 검색·카드·이동 버튼 표시', await page.isVisible('#globe-search') && await page.isVisible('#globe-card') && await page.isVisible('#globe-travel-btn'));
    ok('[지구본] 현재 나라(대한민국) 카드 표시', (await page.textContent('#gc-name')) === '대한민국');
    ok('[지구본] 박피율 카드에 표시', (await page.textContent('#gc-status')).includes('박피 진행 중'), await page.textContent('#gc-status'));
    ok('[지구본] 지구 피복 통계 카드', /%/.test(await page.textContent('#gs-earth-pct')));
    await page.keyboard.press('KeyV'); await sleep(700);
    s = await st();
    ok('V 키로 시점 순환(지구본 → 3인칭)', s.camMode === 'tp' && s.globe.visible === false, s.camMode);
    await page.keyboard.press('KeyV'); await sleep(400);
    ok('V 키 → 1인칭', (await st()).camMode === 'fp');
    await page.keyboard.press('KeyV'); await sleep(600);
    s = await st();
    ok('V 키 → 지구본', s.camMode === 'globe' && s.globe.visible === true);
    await page.keyboard.press('KeyV'); await sleep(500);
    s = await st();
    ok('V 키 → 다시 3인칭(기본)', s.camMode === 'tp' && s.globe.visible === false);

    // ============================================================
    section('5. 지구본에서 나라 고르기 · 다른 대륙으로 이동(브라질)');
    await page.click('#cam-tp'); await sleep(300);
    await page.click('#cam-globe'); await sleep(800);
    await page.fill('#globe-search', '브라질'); await sleep(200);
    ok('지구본 나라 검색 결과', await page.isVisible('#globe-results button[data-code="BR"]'));
    await page.click('#globe-results button[data-code="BR"]'); await sleep(500);
    s = await st();
    ok('지구본에서 브라질 선택', s.globe.selected === 'BR' && (await page.textContent('#gc-name')) === '브라질', await page.textContent('#gc-name'));
    ok('선택한 나라 카드 정보(대륙·면적·생태계)', (await page.textContent('#gc-cont')) === '남아메리카' && /8,540,526 km²/.test(await page.textContent('#gc-area')) && (await page.textContent('#gc-biome')) === '열대우림', (await page.textContent('#gc-cont')) + ' · ' + (await page.textContent('#gc-area')) + ' · ' + (await page.textContent('#gc-biome')));
    await page.click('#globe-travel-btn');
    await waitFor(() => { const s = window.__PEEL__.state(); return s.country === 'BR' && s.camMode !== 'globe'; }, 10000, 'travel BR');
    await sleep(900);
    s = await st();
    ok('지구본 이동 → 브라질 상륙 · 직전 로컬 시점(3인칭) 복귀', s.country === 'BR' && s.world.country === 'BR' && s.camMode === 'tp', `${s.country}/${s.world.country}/${s.camMode}`);
    ok('브라질 HUD 갱신(국가명·생태계)', (await page.textContent('#country-name')) === '브라질' && (await page.textContent('#biome-chip')).length > 0, await page.textContent('#biome-chip'));
    ok('브라질 지형으로 월드 재구축(나무·잔디 새로 채움)', s.world.grassCount > 500 && s.world.treeCount > 40, `grass=${s.world.grassCount} tree=${s.world.treeCount}`);
    ok('지구본 닫힘', s.globe.visible === false && !(await page.isVisible('#globe-ui')));
    // 브라질에서 한 번 벗겨보기 (숲 아닌 타일: 10,-2)
    await api('teleport', 10, -2); await sleep(300);
    await send({ t: 'move', x: 10, z: -2, yaw: Math.PI, anim: 'idle' }); await sleep(250);
    await page.keyboard.down('Space'); await sleep(900); await page.keyboard.up('Space'); await sleep(400);
    s = await st();
    ok('브라질에서도 박피 가능', s.countryProgress.code === 'BR' && s.countryProgress.peeled > 0, 'peeled=' + s.countryProgress.peeled);

    // ============================================================
    section('6. 지도 테이블 귀환(H) · 붙이기 → $1/cm²');
    await page.keyboard.press('KeyH');
    await waitFor(() => { const s = window.__PEEL__.state(); return Math.abs(s.me.x) < 1.2 && Math.abs(s.me.z + 5.4) < 1.6; }, 6000, 'home');
    await sleep(500);
    ok('H 키 → 지도 테이블 앞으로 귀환', true);
    ok('나침반 버튼이 붙이기 구역(near) 표시', await page.evaluate(() => document.querySelector('#wayhome').classList.contains('near')));
    const carriedBefore = (await st()).me.carried;
    await page.keyboard.down('Space'); await sleep(2200); await page.keyboard.up('Space'); await sleep(500);
    s = await st();
    ok('지도 테이블에서 붙이기 → 잔액 증가', s.me.balance > 0, '$' + s.me.balance + ' (carried ' + carriedBefore + '→' + s.me.carried + ')');
    ok('붙인 뒤 가방 비움', s.me.carried === 0);
    ok('HUD 잔액·국가 박피율·지구 피복 갱신', (await page.textContent('#balance')) === '$' + s.me.balance.toLocaleString('en-US') && (await page.textContent('#country-pct')) !== '0%' && (await page.textContent('#earth-pct')) !== '0%', await page.textContent('#country-pct') + ' / ' + await page.textContent('#earth-pct'));

    // ============================================================
    section('7. 도구 상점: 11종 · 업그레이드 · 구매/장착');
    await send({ t: '__testGrant', addBalance: 120000 }); await sleep(350);
    await page.click('#shop-btn'); await sleep(400);
    ok('상점 패널 열림 · 도구 11종', await page.isVisible('#shop-panel') && (await page.locator('#tool-list .tool-card').count()) === 11, String(await page.locator('#tool-list .tool-card').count()));
    const names = await page.locator('#tool-list .tool-name').allTextContents();
    ok('도구 11종 이름이 기획과 일치', ['맨손', '스크래퍼', '접착테이프 롤러', '회오리 청소기', '등에 멘 송풍기', '대형 잔디 벗기기 기계', '트랙터 박피기', '산림 벌목·지표 박피기', '해수 펌프 트럭', '대륙 커터', '행성 박피기'].every((n, i) => names[i].includes(n)), names.map((t) => t.replace(/\d+단계|\s+/g, '')).join(','));
    ok('업그레이드 3종', (await page.locator('#upgrade-list .upgrade-row').count()) === 3);
    const balA = (await st()).me.balance;
    await page.click('#upgrade-list [data-upgrade="bag"]'); await sleep(500);
    s = await st();
    ok('저장고 업그레이드 구매 ($30)', s.me.upgrades.bag === 1 && s.me.balance === balA - 30, `bal ${balA}→${s.me.balance}, bag ${s.me.upgrades.bag}, cap ${s.me.cap}`);
    for (let i = 0; i < 2; i++) { await page.click('#upgrade-list [data-upgrade="bag"]'); await sleep(450); }
    s = await st();
    ok('저장고 Lv.3 → 용량 지수 증가', s.me.upgrades.bag === 3 && s.me.cap >= 600000, 'cap=' + s.me.cap);
    await page.click('#tool-list [data-buy="mower"]'); await sleep(600);
    s = await st();
    ok('대형 잔디 벗기기 기계 구매($6,000) · 자동 장착', s.me.tool === 'mower' && s.me.tools.includes('mower') && s.me.balance === balA - 30 - 750 - 18750 - 6000, 'bal=' + s.me.balance);
    ok('상점 카드가 "사용 중"으로 갱신', await page.evaluate(() => document.querySelector('#tool-list .tool-card[data-tool="mower"]').classList.contains('equipped')));
    await page.click('#shop-close'); await sleep(250);
    ok('상점 닫힘', !(await page.isVisible('#shop-panel')));

    // ============================================================
    section('8. 기계 박피: 롤링 잔디 스트립 · 숲 벌목 · 호수 펌핑');
    // 검증된 대한민국 지형(평원·숲·호수)으로 귀환 후 시험
    await send({ t: 'travel', country: 'KR' });
    await waitFor(() => window.__PEEL__.state().country === 'KR' && window.__PEEL__.state().world.country === 'KR', 10000, 'travel back KR');
    await sleep(900);
    await api('teleport', 4, 24); await sleep(300);
    await send({ t: 'move', x: 4, z: 24, yaw: Math.PI, anim: 'idle' }); await sleep(250);
    await api('setCam', 0.42, 0.36, 12); await sleep(500);
    const peeled0 = (await st()).countryProgress.peeled;
    await page.keyboard.down('KeyW'); await sleep(200);
    await page.keyboard.down('Space');
    await waitFor(() => window.__PEEL__.state().ribbon.pts >= 4 && window.__PEEL__.state().ribbon.visible === true, 15000, 'ribbon').catch(() => {});
    s = await st();
    ok('롤링 도구: 잔디 롤 스트립이 뒤따라 쌓임', s.ribbon.pts >= 4 && s.ribbon.visible === true, `pts=${s.ribbon.pts} dia=${s.ribbon.diameter}`);
    ok('기계 박피로 국가 진행 급증(타일 2,000 cm²)', s.countryProgress.peeled - peeled0 >= 8000, '+' + (s.countryProgress.peeled - peeled0));
    await page.keyboard.up('Space'); await page.keyboard.up('KeyW'); await sleep(300);

    // 숲 벌목
    await send({ t: '__testGrant', tool: 'forest' }); await sleep(400);
    await send({ t: 'move', x: 20, z: 1.5, yaw: Math.PI / 2, anim: 'idle' });
    await api('teleport', 20, 1.5); await sleep(300);
    await send({ t: 'move', x: 20, z: 1.5, yaw: Math.PI / 2, anim: 'idle' }); await sleep(200);
    await api('setCam', -Math.PI / 2, 0.42, 16); await sleep(500);
    const beforeForest = await st();
    await page.evaluate((v) => { window.__PEEL_PEELED0__ = v; }, beforeForest.countryProgress.peeled);
    await page.keyboard.down('KeyW'); await sleep(200);
    await page.keyboard.down('Space');
    await waitFor(() => window.__PEEL__.state().countryProgress.peeled - window.__PEEL_PEELED0__ > 600000, 15000, 'forest cut').catch(() => {});
    await sleep(400);
    await page.keyboard.up('Space'); await page.keyboard.up('KeyW'); await sleep(300);
    s = await st();
    ok('산림 벌목·지표 박피기 장착', s.me.tool === 'forest');
    ok('숲을 뚫고 박피(타일 150,000 cm² 단위)', s.countryProgress.peeled - beforeForest.countryProgress.peeled >= 450000, '+' + (s.countryProgress.peeled - beforeForest.countryProgress.peeled));
    const forestStats = await page.evaluate(() => window.__PEEL__.api.countTiles(24, 1, 9));
    ok('숲 타일이 실제로 벌목되어 지면에서 사라짐(마스크 반영)', forestStats.forestPeeled >= 3, JSON.stringify(forestStats));

    // 호수 펌핑 (저장고 여유 확보)
    await send({ t: '__testGrant', tool: 'pump', upgrades: { bag: 6 } }); await sleep(400);
    await api('teleport', -35, 10); await sleep(300);
    await send({ t: 'move', x: -35, z: 10, yaw: Math.PI, anim: 'idle' }); await sleep(200);
    await api('setCam', 0.3, 0.42, 20); await sleep(600);
    const pumpedBefore = (await st()).countryProgress.pumped;
    await page.evaluate((v) => { window.__PEEL_PUMPED0__ = v; }, pumpedBefore);
    await page.keyboard.down('Space');
    await waitFor(() => window.__PEEL__.state().countryProgress.pumped > window.__PEEL_PUMPED0__, 15000, 'pump').catch(() => {});
    await sleep(300);
    await page.keyboard.up('Space'); await sleep(400);
    s = await st();
    ok('해수 펌프 트럭 장착 · 호수 물 펌핑', s.me.tool === 'pump' && s.countryProgress.pumped > pumpedBefore, `pumped ${pumpedBefore}→${s.countryProgress.pumped}`);
    ok('펌핑된 물 자리가 흙 패치로 렌더됨', s.world.pumpedCount > 0, String(s.world.pumpedCount));
    ok('지구 피복(earth) 계속 증가', s.earth.covered > 0);

    // ============================================================
    section('9. 새로고침 후 영구 저장 복원 · 콘솔 오류 0');
    const before = await st();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 30000 });
    await sleep(400);
    ok('새로고침 후 입장 화면: 닉네임·국가(대한민국) 복원', (await page.inputValue('#name-input')) === '잔디왕' && (await page.textContent('#sel-name')) === '대한민국', (await page.inputValue('#name-input')) + ' / ' + (await page.textContent('#sel-name')));
    await page.click('#join-btn');
    await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 30000 });
    await sleep(600);
    await waitFor(() => window.__PEEL__.state().world.chunks >= 1, 12000, 'chunk restore').catch(() => {});
    s = await st();
    ok('재접속 후 나라(대한민국) 유지', s.country === 'KR' && s.world.country === 'KR');
    ok('재접속 후 잔액 유지', s.me.balance === before.me.balance, `${before.me.balance} → ${s.me.balance}`);
    ok('재접속 후 보유 도구 유지(mower·forest·pump)', ['mower', 'forest', 'pump'].every((t) => s.me.tools.includes(t)), s.me.tools.join(','));
    ok('재접속 후 국가 진행 유지', s.countryProgress.peeled === before.countryProgress.peeled && s.countryProgress.pumped === before.countryProgress.pumped, JSON.stringify({ peeled: s.countryProgress.peeled, pumped: s.countryProgress.pumped }));
    ok('재접속 후 박피 청크(마스크) 유지', s.world.chunks >= 1, 'chunks=' + s.world.chunks);
    ok('재접속 후 장착 도구(pump) 유지', s.me.tool === 'pump');
    ok('데스크톱 콘솔/페이지 오류 0', errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // ============================================================
  section('10. 모바일 390×844: 입장 · 조이스틱 · 액션 · 시점 전환');
  {
    const errs = [];
    const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    watch(page, errs, 'mobile ');
    await page.goto(BASE + '/?e2e=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 30000 });
    await sleep(500);
    const jb = await page.locator('#join-btn').boundingBox();
    ok('모바일 입장 카드: 시작 버튼이 화면 안에 있음', jb && jb.y >= 0 && jb.y + jb.height <= 844, JSON.stringify(jb && { y: Math.round(jb.y), h: Math.round(jb.height) }));
    ok('모바일 국가 목록 표시(≥120)', (await page.locator('#country-list .country-item').count()) >= 120);
    await page.fill('#name-input', '모바일잔디');
    await page.click('#join-btn');
    await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 30000 });
    await sleep(1400);
    const h = helpers(page);
    let s = await h.st();
    ok('모바일 입장 · 3인칭', s.phase === 'playing' && s.camMode === 'tp');
    ok('HUD·시점 세그먼트(3개)·조이스틱·액션 버튼 표시', await page.isVisible('#hud') && (await page.locator('#cam-modes .seg-btn').count()) === 3 && await page.isVisible('#joystick') && await page.isVisible('#action-btn'));
    const ab = await page.locator('#action-btn').boundingBox(); const joy = await page.locator('#joystick').boundingBox();
    ok('터치 타깃 크기 충분(액션 ≥ 90px, 조이스틱 ≥ 110px)', ab.width >= 90 && joy.width >= 110, `${Math.round(ab.width)} / ${Math.round(joy.width)}`);
    ok('가로 오버플로 없음', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    // 벗기기: 액션 버튼 길게 누르기
    await h.api('teleport', 6, 9); await sleep(300);
    await h.send({ t: 'move', x: 6, z: 9, yaw: Math.PI, anim: 'idle' }); await sleep(250);
    await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
    await page.mouse.down(); await sleep(1100);
    s = await h.st();
    ok('액션 버튼 누르는 동안 acting', s.acting === true);
    await page.mouse.up(); await sleep(400);
    s = await h.st();
    ok('모바일에서 잔디 박피 성공', s.countryProgress.peeled > 0, 'peeled=' + s.countryProgress.peeled);
    // 1인칭 전환
    await page.tap('#cam-fp'); await sleep(500);
    s = await h.st();
    ok('모바일 1인칭 전환', s.camMode === 'fp' && s.fp.visible === true);
    // 지구본 전환
    await page.tap('#cam-globe'); await sleep(900);
    s = await h.st();
    ok('모바일 지구본 전환 · 지구본 UI 표시', s.camMode === 'globe' && s.globe.visible === true && await page.isVisible('#globe-ui') && await page.isVisible('#globe-travel-btn'));
    ok('모바일 지구본: 가로 오버플로 없음', await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    const tb = await page.locator('#globe-travel-btn').boundingBox();
    ok('모바일 지구본 이동 버튼 화면 안', tb && tb.y + tb.height <= 844 && tb.x >= 0 && tb.x + tb.width <= 390, JSON.stringify(tb && { y: Math.round(tb.y), w: Math.round(tb.width) }));
    await page.tap('#cam-tp'); await sleep(500);
    s = await h.st();
    ok('모바일 3인칭 복귀', s.camMode === 'tp' && s.globe.visible === false);
    ok('모바일 콘솔/페이지 오류 0', errs.length === 0, errs.slice(0, 3).join(' | '));
    await ctx.close();
  }

  // ============================================================
  section('11. 대표 스크린샷 캡처 → ' + SHOT_DIR);
  // 스크린샷은 깨끗한 새 브라우저 프로세스에서 캡처(앞선 다중 컨텍스트로 인한 소프트웨어 GPU 컨텍스트 손실 방지)
  await browser.close();
  browser = await chromium.launch({ executablePath: EXE, headless: true, args: LAUNCH_ARGS });
  const shotFiles = {};
  {
    // ---- 11-1. 지구본 (176개국 + 박피 커버리지) ----
    const { ctx, page, api, send, st } = await joinDesktop('잔디왕');
    const seed = [['KR', 0.62, 0.06], ['JP', 0.4, 0], ['CN', 0.24, 0], ['IN', 0.16, 0], ['AU', 0.34, 0.08], ['EG', 0.5, 0], ['FR', 0.22, 0], ['BR', 0.36, 0.05], ['US', 0.2, 0], ['CA', 0.14, 0], ['RU', 0.17, 0], ['SA', 0.32, 0], ['DZ', 0.28, 0], ['CD', 0.22, 0], ['NO', 0.3, 0.06], ['ID', 0.26, 0], ['MX', 0.18, 0], ['AR', 0.2, 0], ['GB', 0.25, 0], ['TR', 0.2, 0], ['ZA', 0.18, 0], ['SE', 0.3, 0]];
    for (const [c, f, p] of seed) { await send({ t: '__testSetCountry', country: c, frac: f, pumpedFrac: p }); await sleep(50); }
    await sleep(600);
    await api('setMode', 'globe'); await sleep(400);
    await api('globeSelect', 'KR'); await sleep(2400);
    await page.screenshot({ path: path.join(SHOT_DIR, 'peel-earth-v2-globe.png'), timeout: 30000 });
    shotFiles.globe = path.join(SHOT_DIR, 'peel-earth-v2-globe.png');
    const s = await st();
    console.log('    지구본 피복:', (s.earth.covered / s.earth.total * 100).toFixed(2) + '% · 지구본 자세 quat=' + s.globe.quat.map((v) => v.toFixed(2)).join(',') + ' · restored=' + (await page.evaluate(() => window.__PEEL_RESTORED__ || 0)));
    await ctx.close();
  }
  {
    // ---- 11-2. 오픈 월드(3인칭 · 기계 롤링 스트립 · 지평선) + 11-3. 1인칭 ----
    const { ctx, page, api, send } = await joinDesktop('잔디왕');
    await send({ t: '__testGrant', tool: 'mower', upgrades: { bag: 6, speed: 6, move: 5 } }); await sleep(500);
    await api('teleport', 4, 20); await sleep(300);
    await send({ t: 'move', x: 4, z: 20, yaw: Math.PI, anim: 'idle' }); await sleep(250);
    await api('setCam', 0.5, 0.36, 12); await sleep(900);
    await page.keyboard.down('KeyW'); await sleep(200);
    await page.keyboard.down('Space');
    {
      const t0 = Date.now();
      while (Date.now() - t0 < 16000) {
        const q = await page.evaluate(() => { const st = window.__PEEL__.state(); return { z: st.me.z, pts: st.ribbon.pts }; });
        if (q.z <= 12.5 && q.pts >= 8) break;
        await sleep(150);
      }
    }
    await page.screenshot({ path: path.join(SHOT_DIR, 'peel-earth-v2-openworld.png'), timeout: 30000 });
    shotFiles.openworld = path.join(SHOT_DIR, 'peel-earth-v2-openworld.png');
    await page.keyboard.up('Space'); await page.keyboard.up('KeyW'); await sleep(300);

    // 1인칭: 테이프 롤러 + 롤링 스트립
    await send({ t: '__testGrant', tool: 'tape', upgrades: { bag: 6, speed: 5, move: 4 } }); await sleep(500);
    await api('setMode', 'fp'); await sleep(500);
    await api('teleport', 9, 19); await sleep(300);
    await send({ t: 'move', x: 9, z: 19, yaw: Math.PI, anim: 'idle' }); await sleep(250);
    await api('setFpPitch', -0.24); await sleep(400);
    await page.keyboard.down('KeyW'); await sleep(250);
    await page.keyboard.down('Space');
    {
      const t0 = Date.now();
      while (Date.now() - t0 < 16000) {
        const q = await page.evaluate(() => { const st = window.__PEEL__.state(); return { z: st.me.z, pts: st.ribbon.pts }; });
        if (q.z <= 15.2 && q.pts >= 5) break;
        await sleep(150);
      }
    }
    await page.screenshot({ path: path.join(SHOT_DIR, 'peel-earth-v2-fp.png'), timeout: 30000 });
    console.log('    FP 캡처 restored=' + (await page.evaluate(() => window.__PEEL_RESTORED__ || 0)) + ' tool=' + (await page.evaluate(() => window.__PEEL__.state().fp && window.__PEEL__.state().fp.current)));
    shotFiles.fp = path.join(SHOT_DIR, 'peel-earth-v2-fp.png');
    await page.keyboard.up('Space'); await page.keyboard.up('KeyW'); await sleep(200);
    await ctx.close();
  }
  {
    // ---- 11-4. 모바일 390×844 게임플레이 ----
    const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    const h = helpers(page);
    await page.goto(BASE + '/?e2e=1', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 30000 });
    await page.fill('#name-input', '잔디왕');
    await page.click('#join-btn');
    await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 30000 });
    await sleep(1300);
    await h.api('teleport', 8, 11); await sleep(300);
    await h.send({ t: 'move', x: 8, z: 11, yaw: Math.PI, anim: 'idle' }); await sleep(250);
    const ab = await page.locator('#action-btn').boundingBox();
    await page.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
    await page.mouse.down(); await sleep(1300);
    await page.screenshot({ path: path.join(SHOT_DIR, 'peel-earth-v2-mobile.png'), timeout: 30000 });
    shotFiles.mobile = path.join(SHOT_DIR, 'peel-earth-v2-mobile.png');
    await page.mouse.up();
    await ctx.close();
  }
  for (const [k, f] of Object.entries(shotFiles)) {
    const sz = fs.existsSync(f) ? fs.statSync(f).size : 0;
    ok(`스크린샷 ${k} 저장`, sz > 30000, `${f} (${Math.round(sz / 1024)} KB)`);
  }
} catch (e) {
  failed++; fails.push('예외: ' + e.message);
  console.log('EXCEPTION', e.stack || e.message);
}

await browser.close();
if (srv) srv.kill();
console.log(`\n=== 결과: ${passed} passed, ${failed} failed ===`);
if (fails.length) console.log('실패 목록:', fails);
process.exit(failed ? 1 : 0);
