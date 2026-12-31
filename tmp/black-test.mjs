import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PW_CORE = '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const { chromium } = await import(PW_CORE);
const PORT = 4415;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory' }, stdio: ['ignore', 'ignore', 'inherit'] });
for (let i = 0; i < 60; i++) { try { const r = await fetch(BASE + '/api/health'); if (r.ok) break; } catch (_) {} await sleep(200); }
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--disable-gpu-watchdog', '--ignore-gpu-blocklist', '--disable-background-timer-throttling', '--disable-renderer-backgrounding'] });
const logs = [];
async function mk(viewport, extra = {}) {
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport, deviceScaleFactor: 1, ...extra });
  const page = await ctx.newPage();
  page.on('console', (m) => { const t = m.text(); if (/context|Context|GPU|WebGL|lost|lost/i.test(t)) logs.push(m.type() + ': ' + t.slice(0, 160)); });
  page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
  return { ctx, page };
}
async function join(page, name, room = '') {
  await page.goto(BASE + '/?e2e=1', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
  await page.fill('#name-input', name); await page.fill('#room-input', room);
  await page.click('#join-btn');
  await page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 40000 });
  await sleep(600);
}
async function brightness(page) {
  const buf = await page.screenshot({ type: 'png' });
  // 대략적 평균 밝기 (상단 들판 영역) — PNG 디코딩 대신 canvas 대신: 페이지 안에서 gl readPixels? 간단히 버퍼 길이로 판단 어려우니 파일로 저장
  return buf.length;
}
const out = '/workspace/peel-earth-3d/tmp';
const a = await mk({ width: 1280, height: 800 });
await join(a.page, 'A');
await a.page.screenshot({ path: out + '/blk-1-first.png' });
console.log('1 first done');
await a.page.reload({ waitUntil: 'domcontentloaded' });
await a.page.waitForSelector('#entry-modal', { state: 'visible', timeout: 60000 });
await a.page.click('#join-btn');
await a.page.waitForFunction(() => window.__PEEL_READY__ === true, null, { timeout: 40000 });
await sleep(600);
await a.page.screenshot({ path: out + '/blk-2-reload.png' });
console.log('2 reload done');
const b = await mk({ width: 1024, height: 700 });
await join(b.page, 'B', 'YARD');
await b.page.screenshot({ path: out + '/blk-3-second.png' });
await a.page.screenshot({ path: out + '/blk-3b-firstpage.png' });
console.log('3 second page done');
await b.ctx.close();
await sleep(400);
await a.page.screenshot({ path: out + '/blk-4-after-close.png' });
console.log('4 closed second done');
// 모바일 컨텍스트
const c = await mk({ width: 390, height: 844 }, { hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await join(c.page, 'C', 'MBTEST');
await c.page.screenshot({ path: out + '/blk-5-mobile.png' });
await c.page.evaluate(() => window.__PEEL__.api.teleport(0, 2.0));
await sleep(600);
await c.page.screenshot({ path: out + '/blk-6-mobile-moved.png' });
console.log('5/6 mobile done');
await c.page.evaluate(() => window.__PEEL__.api.teleport(0, -8.9));
await sleep(600);
await c.page.screenshot({ path: out + '/blk-7-mobile-board.png' });
console.log('7 mobile board done');
console.log('LOGS:', logs.slice(0, 12));
await browser.close(); srv.kill(); process.exit(0);
