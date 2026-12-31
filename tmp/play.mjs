// Dev interactive check: move, peel, stick, shop, tool buy, screenshots
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PW_CORE = '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const { chromium } = await import(PW_CORE);
const PORT = 4412;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory' }, stdio: ['ignore', 'pipe', 'pipe'] });
srv.stdout.on('data', (d) => process.stdout.write('[srv] ' + d));
srv.stderr.on('data', (d) => process.stderr.write('[srv!] ' + d));
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(200); }
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => { errors.push(e.message); console.log('PAGEERROR', e.message); });
page.on('console', (m) => { if (m.type() === 'error') { const t = m.text(); if (/VALIDATE_STATUS|GPU state invalid|WebGL context|Context Lost|SharedImage/i.test(t)) return; errors.push(t); console.log('CONSOLE.ERR', t.slice(0, 240)); } });
const st = () => page.evaluate(() => window.__PEEL__.state());
const shot = async (name) => { await page.screenshot({ path: `/workspace/peel-earth-3d/tmp/${name}.png` }); console.log('shot', name); };
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);
await page.goto(BASE + '/?e2e=1', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
await page.fill('#name-input', '테스터');
await page.click('#join-btn');
await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 30000 });
await sleep(500);
log('joined', JSON.stringify((await st()).room));

// move with W for 1.2s
const a = await st();
await page.keyboard.down('KeyW'); await sleep(1200); await page.keyboard.up('KeyW');
const b = await st();
log('moved dz=', (b.me.z - a.me.z).toFixed(2), 'dx=', (b.me.x - a.me.x).toFixed(2));

// peel while holding Space 5s
await page.keyboard.down('Space'); await sleep(5000);
log('peeling...', JSON.stringify((await st()).me.carried));
await shot('play-peel1');
await sleep(4000);
await page.keyboard.up('Space');
let s = await st();
log('after peel', JSON.stringify({ carried: s.me.carried, peeled: s.me.peeled, roomPeeled: s.room.peeledCount }));
await page.evaluate(() => window.__PEEL__.api.setCam(0.5, 0.42, 8.5));
await sleep(300);
await shot('play-peel2');

// teleport to board and stick
await page.evaluate(() => window.__PEEL__.api.teleport(0, -8.9));
await sleep(300);
await page.keyboard.down('Space'); await sleep(2000); await page.keyboard.up('Space');
s = await st();
log('after stick', JSON.stringify({ bal: s.me.balance, carried: s.me.carried, stuck: s.me.stuck, roomStuck: s.room.stuckTotal }));
await shot('play-stick');

// buy scraper via UI
await page.click('#shop-btn'); await sleep(400);
await shot('play-shop');
if (s.me.balance >= 25) {
  await page.click('[data-buy="scraper"]'); await sleep(600);
  s = await st();
  log('bought scraper?', JSON.stringify({ tool: s.me.tool, bal: s.me.balance }));
  await page.click('#shop-close'); await sleep(200);
  await page.evaluate(() => window.__PEEL__.api.teleport(2.5, -4.0));
  await page.keyboard.down('Space'); await sleep(2500);
  await shot('play-scraper');
  await page.keyboard.up('Space');
}
log('errors', errors.length, errors.slice(0, 3));
await browser.close(); srv.kill(); process.exit(0);
