// Quick smoke: load, join, screenshot desktop; log console errors
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PW_CORE = '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const { chromium } = await import(PW_CORE);
const PORT = 4411;
const BASE = process.env.SMOKE_BASE || `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let srv = null;
if (!process.env.SMOKE_BASE) {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (d) => process.stdout.write('[srv] ' + d));
  srv.stderr.on('data', (d) => process.stderr.write('[srv!] ' + d));
  for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(200); }
}
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE.' + m.type(), m.text().slice(0, 300)); });
page.on('crash', () => console.log('CRASHED'));
const t0 = Date.now();
await page.goto(BASE + '/?e2e=1', { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
console.log('entry visible after', Date.now() - t0, 'ms');
await page.screenshot({ path: '/workspace/peel-earth-3d/tmp/shot-entry-b.png' });
await page.fill('#name-input', '테스터');
await page.click('#join-btn');
try {
  await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 30000 });
} catch (e) { console.log('NOT READY', e.message); console.log(await page.evaluate(() => ({ st: window.__PEEL__ && window.__PEEL__.state() })).catch((x) => x.message)); }
await sleep(1200);
console.log('state', JSON.stringify(await page.evaluate(() => { const s = window.__PEEL__.state(); return { phase: s.phase, me: { x: s.me.x, z: s.me.z, tool: s.me.tool }, room: s.room, cam: s.cam }; })));
await page.screenshot({ path: '/workspace/peel-earth-3d/tmp/shot-play-b.png' });
console.log('total', Date.now() - t0, 'ms');
if (process.env.SMOKE_HOLD) { await sleep(Number(process.env.SMOKE_HOLD)); }
await browser.close();
if (srv) srv.kill();
process.exit(0);
