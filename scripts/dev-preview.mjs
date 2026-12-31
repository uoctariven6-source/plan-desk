// 개발 미리보기: 로컬 서버(memory) + Playwright 스크린샷 + 콘솔 오류 출력
import { chromium } from '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';

const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const PORT = 4310;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function startServer(port = PORT, env = {}) {
  const srv = spawn(process.execPath, ['server.js'], {
    cwd: '/workspace/plan-desk',
    env: { ...process.env, PORT: String(port), DB_DRIVER: 'memory', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  srv.stdout.on('data', (d) => process.stdout.write('[srv] ' + d));
  srv.stderr.on('data', (d) => process.stderr.write('[srv:err] ' + d));
  for (let i = 0; i < 60; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/api/health`); if (r.ok) break; } catch (_) { /* wait */ }
    await sleep(200);
  }
  return srv;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const srv = await startServer();
  const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('[console.error]', m.text()); } else if (m.type() === 'warning') console.log('[console.warn]', m.text()); });
  page.on('pageerror', (e) => { errors.push(String(e)); console.log('[pageerror]', e.message); });
  await page.goto(BASE, { waitUntil: 'networkidle' }).catch(() => {});
  await sleep(1800);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/dev-daily.png' });
  console.log('title:', await page.title());
  console.log('body class:', await page.evaluate(() => document.getElementById('app').className));
  console.log('view:', await page.evaluate(() => (document.querySelector('.view') || {}).className));
  console.log('errors:', errors.length);
  await browser.close();
  srv.kill();
  process.exit(0);
}
