// 개발 확인: 자동 배치 결과 · 편집 드로어 · 팔레트 · 계정 · 다크 · 모바일
import { chromium } from '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
import { startServer } from './dev-preview.mjs';
import { buildDemoState } from './demo-data.mjs';

const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const PORT = 4312;
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const OUT = '/workspace/plan-desk/tmp';

const srv = await startServer(PORT);
try {
  const g = await (await fetch(`${BASE}/api/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
  await fetch(`${BASE}/api/state`, { method: 'PUT', headers: { Authorization: `Bearer ${g.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ state: buildDemoState('2026-12-31'), baseVersion: g.version }) });

  const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
  const mk = async (vp) => {
    const ctx = await browser.newContext({ locale: 'ko-KR', viewport: vp, deviceScaleFactor: 1 });
    await ctx.addInitScript((token) => { try { localStorage.setItem('plandesk.token.v1', token); localStorage.setItem('plandesk.theme.v1', 'light'); } catch (_) {} }, g.token);
    const page = await ctx.newPage();
    page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text()); });
    page.on('pageerror', (e) => console.log('[pageerror]', e.message));
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.view');
    await sleep(1300);
    return { ctx, page };
  };

  // 데스크톱
  const { page } = await mk({ width: 1440, height: 900 });
  await page.click('.tab[data-view="manage"]'); await sleep(900);
  await page.click('.subtab[data-tab="auto"]'); await sleep(800);
  await page.click('#runAutoBtn'); await sleep(1300);
  await page.screenshot({ path: `${OUT}/x-auto-result.png` });
  console.log('auto items:', await page.$$eval('.auto-item', (n) => n.length), 'tasks left:', await page.evaluate(async () => { return (await fetch('/api/state', { headers: { Authorization: 'Bearer ' + localStorage.getItem('plandesk.token.v1') } }).then((r) => r.json())).state.tasks.length; }));

  await page.click('.subtab[data-tab="stats"]'); await sleep(1500);
  await page.screenshot({ path: `${OUT}/x-stats.png` });

  // 오늘로 이동 → 블록 클릭 → 편집 드로어
  await page.click('.tab[data-view="today"]'); await sleep(1200);
  await page.evaluate(() => { const w = document.getElementById('ttWrap'); if (w) w.scrollTop = 28; });
  await sleep(300);
  const blocks = await page.$$('.tt-blocks .block');
  console.log('today blocks:', blocks.length);
  await blocks[3].click(); await sleep(800);
  await page.screenshot({ path: `${OUT}/x-editor.png` });
  await page.keyboard.press('Escape'); await sleep(500);

  // 팔레트
  await page.click('#btnSearch'); await sleep(600);
  await page.keyboard.type('수학'); await sleep(500);
  await page.screenshot({ path: `${OUT}/x-palette.png` });
  await page.keyboard.press('Escape'); await sleep(500);

  // 계정 드로어
  await page.click('#btnAccount'); await sleep(700);
  await page.screenshot({ path: `${OUT}/x-account.png` });
  await page.keyboard.press('Escape'); await sleep(500);

  // 다크
  await page.click('#btnTheme'); await sleep(900);
  await page.evaluate(() => { const w = document.getElementById('ttWrap'); if (w) w.scrollTop = 28; });
  await sleep(500);
  await page.screenshot({ path: `${OUT}/x-dark-daily.png` });
  await page.click('.tab[data-view="week"]'); await sleep(1000);
  await page.screenshot({ path: `${OUT}/x-dark-week.png` });
  await page.click('#btnTheme'); await sleep(500);

  // 모바일
  const { page: mp } = await mk({ width: 390, height: 844 });
  await sleep(600);
  await mp.screenshot({ path: `${OUT}/x-mobile-daily.png` });
  await mp.evaluate(() => { const el = document.querySelector('.view-root'); if (el) el.scrollTop = 260; });
  await sleep(400);
  await mp.screenshot({ path: `${OUT}/x-mobile-daily2.png` });
  await mp.click('.btab[data-nav="week"]'); await sleep(1100);
  await mp.screenshot({ path: `${OUT}/x-mobile-week.png` });
  await mp.click('.btab[data-nav="manage"]'); await sleep(1000);
  await mp.screenshot({ path: `${OUT}/x-mobile-manage.png` });

  await browser.close();
} finally { srv.kill(); }
process.exit(0);
