// 최종 스크린샷 생성: downloads/peel-earth-3d-{hero,peeling,shop,mobile}.png (+ 추가 검수 컷)
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
const LOG = '/workspace/peel-earth-3d/tmp/shots.log';
const plog = (...a) => { const line = `[${new Date().toISOString().slice(11,19)}] ` + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' '); fs.appendFileSync(LOG, line + '\n'); console.log(line); };
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PW_CORE = '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const { chromium } = await import(PW_CORE);
const PORT = 4419;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = process.env.SHOT_OUT || '/workspace/downloads';
const EXTRA = '/workspace/peel-earth-3d/tmp';
const ONLY = process.env.SHOT_ONLY || ''; // 'desktop' | 'mobile' | 'extras' | ''
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory', PEEL_TEST_HOOKS: '1' }, stdio: ['ignore', 'ignore', 'inherit'] });
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(200); }
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const errors = [];
const st = (p) => p.evaluate(() => window.__PEEL__.state());
const api = (p, fn, ...a) => p.evaluate(([f, args]) => window.__PEEL__.api[f](...args), [fn, a]);
const hook = (p, o) => p.evaluate((g) => window.__PEEL__.api.rawSend(g), o);
function wire(page, tag = '') {
  page.on('pageerror', (e) => { errors.push(tag + e.message); plog('PAGEERROR', tag, e.message); });
  page.on('console', (m) => {
    const t = m.text();
    if (m.type() === 'error' && !/VALIDATE_STATUS|GPU state invalid|WebGL context|Context Lost|SharedImage|CONTEXT_LOST/i.test(t)) { errors.push(tag + t); plog('CONSOLE.ERR', t.slice(0, 200)); }
    if (/Context Lost|Context Restored|restore refresh/i.test(t)) plog('[con]', t.slice(0, 120));
  });
}
async function join(page, name, room = '') {
  await page.goto(BASE + '/?e2e=1' + (room ? '&room=' + room : ''), { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
  await page.fill('#name-input', name);
  await page.click('#join-btn');
  await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 40000 });
  await sleep(700);
}
const shotTo = async (p, file) => { await p.screenshot({ path: file, timeout: 30000 }); plog('shot', file.split('/').pop(), (await st(p)).me.tool, 'carried', (await st(p)).me.carried); };

// ============ 1) 데스크톱 필수 컷 (hero · peeling · shop) ============
if (!ONLY || ONLY === 'desktop') {
  const dctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await dctx.newPage(); wire(page, 'd:');
  await join(page, '정원사', 'SHOTD');
  await shotTo(page, `${EXTRA}/entry-extra.png`).catch(() => {});

  // HERO: 햇살 가득한 잔디밭
  await api(page, 'teleport', 1.0, 0.2);
  await api(page, 'setCam', 0.42, 0.27, 11.6);
  await sleep(1500);
  await shotTo(page, `${OUT}/peel-earth-3d-hero.png`);

  // 스크래퍼 지급 → 벗기기 액션 컷
  await hook(page, { t: '__testGrant', tool: 'scraper', balance: 0 });
  await sleep(700);
  await api(page, 'teleport', -1.25, 2.25);
  await api(page, 'setCam', 0.62, 0.4, 7.6);
  await sleep(900);
  await api(page, 'setActing', true);
  await sleep(2900);
  await shotTo(page, `${OUT}/peel-earth-3d-peeling.png`);
  await sleep(1100);
  await api(page, 'setActing', false);
  await sleep(250);
  plog('peel done', JSON.stringify(await st(page).then((s) => ({ carried: s.me.carried, peeled: s.room.peeledCount }))));

  // 세계 지도에 붙이기 → 지도 초록 타일
  await api(page, 'teleport', 0.3, -8.9);
  await api(page, 'setCam', 0.15, 0.33, 7.6);
  await sleep(600);
  await api(page, 'setActing', true);
  await page.waitForFunction(() => { const s = window.__PEEL__.state(); return s.me.carried === 0 && s.me.balance > 0; }, null, { timeout: 8000 }).catch(() => {});
  await sleep(250);
  await shotTo(page, `${EXTRA}/stick-extra.png`);
  await api(page, 'setActing', false);

  // 송풍기 지급 → 넓게 벗겨 지도 커버리지 확보
  await hook(page, { t: '__testGrant', tool: 'blower', balance: 1400, upgrades: { bag: 2, speed: 1, move: 1 } });
  await sleep(800);
  const spots = [[-4.25, 0.25], [-1.75, 1.75], [3.75, 2.25], [6.25, 0.25], [-6.25, 3.25], [0.75, 3.75]];
  await api(page, 'setActing', true);
  for (const [x, z] of spots) { await api(page, 'teleport', x, z); await sleep(1800); }
  await api(page, 'setActing', false);
  await sleep(300);
  await api(page, 'teleport', 0.3, -8.9);
  await sleep(400);
  await api(page, 'setActing', true);
  await page.waitForFunction(() => window.__PEEL__.state().me.carried === 0, null, { timeout: 12000 }).catch(() => {});
  await sleep(300);
  await api(page, 'setActing', false);
  await sleep(500);
  await api(page, 'setCam', 0.16, 0.3, 7.0);
  await sleep(700);
  await shotTo(page, `${EXTRA}/map-after-extra.png`);

  // SHOP: 도구 상점 + 송풍기 장착
  await api(page, 'teleport', 1.2, -4.5);
  await api(page, 'setCam', 0.55, 0.34, 8.2);
  await sleep(900);
  await page.evaluate(() => document.getElementById('shop-btn').click());
  await sleep(800);
  await shotTo(page, `${OUT}/peel-earth-3d-shop.png`);

  // 추가: 벗기기 기계 장착 + 상점
  await page.evaluate(() => document.getElementById('shop-close').click());
  await sleep(250);
  await hook(page, { t: '__testGrant', tool: 'peeler', balance: 900 });
  await sleep(800);
  await api(page, 'teleport', 2.0, 2.0);
  await api(page, 'setCam', 0.85, 0.34, 9.2);
  await sleep(800);
  await api(page, 'setActing', true);
  await sleep(1700);
  await shotTo(page, `${OUT}/peel-earth-3d-shop-peeler.png`);
  await api(page, 'setActing', false);
  await sleep(200);
  await page.evaluate(() => document.getElementById('shop-btn').click());
  await sleep(700);
  await shotTo(page, `${EXTRA}/shop-peeler-panel-extra.png`);
  await page.evaluate(() => document.getElementById('shop-close').click());
  await dctx.close();
  await sleep(500);
}

// ============ 2) 모바일 390×844 ============
if (!ONLY || ONLY === 'mobile') {
  const mctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' });
  const m = await mctx.newPage(); wire(m, 'm:');
  await join(m, '폰정원사', 'MOB1');
  await api(m, 'teleport', 0.6, -2.4);
  await api(m, 'setCam', 0.3, 0.36, 7.4);
  await sleep(900);
  const ab = await m.locator('#action-btn').boundingBox();
  await m.mouse.move(ab.x + ab.width / 2, ab.y + ab.height / 2);
  await m.mouse.down();
  await sleep(2600);
  await shotTo(m, `${OUT}/peel-earth-3d-mobile.png`);
  await m.mouse.up();
  plog('mobile', JSON.stringify(await st(m).then((s) => ({ carried: s.me.carried, peeled: s.room.peeledCount, maskAlive: s.maskAlive }))));
  await mctx.close();
  await sleep(500);
}

// ============ 3) 추가 검수 컷 (도구별) ============
if (!ONLY || ONLY === 'extras') {
  const dctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await dctx.newPage(); wire(page, 'x:');
  await join(page, '검수', 'SHOTX');
  await hook(page, { t: '__testGrant', tool: 'blower', balance: 300, upgrades: { bag: 2, speed: 1, move: 1 } });
  await sleep(700);

  await api(page, 'teleport', 0.0, 1.0);
  await api(page, 'setCam', Math.PI + 0.28, 0.3, 5.8);
  await sleep(700);
  await api(page, 'setActing', true); await sleep(1400);
  await shotTo(page, `${EXTRA}/blower-front-extra.png`);
  await api(page, 'setActing', false); await sleep(200);
  await api(page, 'setCam', 2.75, 0.28, 5.0);
  await sleep(600);
  await shotTo(page, `${EXTRA}/blower-back-extra.png`);

  await hook(page, { t: '__testGrant', tool: 'vacuum' }); await sleep(600);
  await api(page, 'teleport', -2.0, 2.0);
  await api(page, 'setCam', 2.5, 0.3, 5.6); await sleep(500);
  await api(page, 'setActing', true); await sleep(1100);
  await shotTo(page, `${EXTRA}/vacuum-extra.png`);
  await api(page, 'setActing', false); await sleep(200);

  await hook(page, { t: '__testGrant', tool: 'tape' }); await sleep(500);
  await api(page, 'teleport', 2.0, 3.0);
  await api(page, 'setCam', 2.9, 0.3, 5.2); await sleep(400);
  await api(page, 'setActing', true); await sleep(900);
  await shotTo(page, `${EXTRA}/tape-extra.png`);
  await api(page, 'setActing', false); await sleep(200);

  await hook(page, { t: '__testGrant', tool: 'scraper' }); await sleep(500);
  await api(page, 'teleport', -2.0, -1.0);
  await api(page, 'setCam', 2.9, 0.3, 5.2); await sleep(400);
  await api(page, 'setActing', true); await sleep(900);
  await shotTo(page, `${EXTRA}/scraper-extra.png`);
  await api(page, 'setActing', false); await sleep(200);

  await hook(page, { t: '__testGrant', tool: 'bare' }); await sleep(500);
  await api(page, 'teleport', 0.0, -2.0);
  await api(page, 'setCam', Math.PI - 0.4, 0.3, 5.4); await sleep(500);
  await shotTo(page, `${EXTRA}/idle-front-extra.png`);
  await dctx.close();
}

plog('errors:', errors.length, errors.slice(0, 5));
await browser.close(); srv.kill(); process.exit(0);
