// 데모 데이터로 각 화면을 찍어 확인 (개발용)
import { chromium } from '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
import { startServer } from './dev-preview.mjs';
import { buildDemoState } from './demo-data.mjs';

const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const PORT = 4311;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srv = await startServer(PORT);
try {
  const state = buildDemoState('2026-12-31');
  const g = await (await fetch(`${BASE}/api/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
  const put = await (await fetch(`${BASE}/api/state`, { method: 'PUT', headers: { Authorization: `Bearer ${g.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ state, baseVersion: g.version }) })).json();
  console.log('seeded blocks:', put.state ? put.state.blocks.length : put);

  const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await ctx.addInitScript((token) => { try { localStorage.setItem('plandesk.token.v1', token); localStorage.setItem('plandesk.theme.v1', 'light'); } catch (_) {} }, g.token);
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('[console.error]', m.text()); } });
  page.on('pageerror', (e) => { errors.push(String(e)); console.log('[pageerror]', e.message); });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.view-daily', { timeout: 8000 });
  await sleep(1500);
  // 타임테이블을 오전 7시 근처로 스크롤해 오늘 일정이 보이게
  await page.evaluate(() => { const w = document.getElementById('ttWrap'); if (w) w.scrollTop = 28; });
  await sleep(400);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/demo-daily.png' });

  await page.click('.tab[data-view="week"]'); await sleep(1300);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/demo-week.png' });

  await page.click('.tab[data-view="month"]'); await sleep(1200);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/demo-month.png' });

  await page.click('.tab[data-view="manage"]'); await sleep(1200);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/demo-inbox.png' });
  await page.click('.subtab[data-tab="auto"]'); await sleep(900);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/demo-auto.png' });
  await page.click('.subtab[data-tab="repeat"]'); await sleep(900);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/demo-repeat.png' });
  await page.click('.subtab[data-tab="routine"]'); await sleep(900);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/demo-routine.png' });
  await page.click('.subtab[data-tab="dday"]'); await sleep(900);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/demo-dday.png' });
  await page.click('.subtab[data-tab="stats"]'); await sleep(1400);
  await page.screenshot({ path: '/workspace/plan-desk/tmp/demo-stats.png' });

  console.log('errors:', errors.length, errors.slice(0, 5));
  await browser.close();
} finally {
  srv.kill();
}
process.exit(0);
