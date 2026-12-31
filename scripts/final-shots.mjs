// 최종 스크린샷 5종을 /workspace/downloads/ 에 저장 (데모 데이터, 로컬 서버 메모리 저장소)
import { chromium } from '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
import { startServer } from './dev-preview.mjs';
import { buildDemoState } from './demo-data.mjs';

const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const PORT = 4320;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = '/workspace/downloads';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srv = await startServer(PORT);
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-device-scale-factor=1'] });

async function seedWorkspace() {
  const g = await (await fetch(`${BASE}/api/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
  const r = await fetch(`${BASE}/api/state`, { method: 'PUT', headers: { Authorization: `Bearer ${g.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ state: buildDemoState('2026-12-31'), baseVersion: g.version }) });
  const d = await r.json();
  if (!d.ok) throw new Error('seed failed ' + JSON.stringify(d));
  return g.token;
}

async function openPage(token, viewport) {
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport, deviceScaleFactor: 1, timezoneId: 'Asia/Seoul' });
  await ctx.addInitScript((tk) => { try { localStorage.setItem('plandesk.token.v1', tk); localStorage.setItem('plandesk.theme.v1', 'light'); } catch (_) {} }, token);
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') console.log('[console.error]', m.text()); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.view', { timeout: 15000 });
  await page.waitForSelector('#app.is-ready', { timeout: 10000 });
  await sleep(1400);
  return { ctx, page };
}

try {
  // 1) 일간 타임테이블 (라이트)
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.evaluate(() => { const w = document.getElementById('ttWrap'); if (w) w.scrollTop = 27; });
    await sleep(700);
    await page.screenshot({ path: `${OUT}/plan-desk-daily.png` });
    console.log('saved plan-desk-daily.png');
    await ctx.close();
  }
  // 2) 주간 보드
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.click('.tab[data-view="week"]');
    await page.waitForSelector('.view-weekly .week-col');
    await sleep(1500);
    await page.screenshot({ path: `${OUT}/plan-desk-weekly.png` });
    console.log('saved plan-desk-weekly.png');
    await ctx.close();
  }
  // 3) 스마트 자동 배치 결과
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.click('.tab[data-view="manage"]');
    await page.waitForSelector('.subtab[data-tab="auto"]');
    await sleep(800);
    await page.click('.subtab[data-tab="auto"]');
    await sleep(900);
    await page.click('#runAutoBtn');
    await page.waitForFunction(() => document.querySelectorAll('.auto-item').length > 0, null, { timeout: 6000 });
    await page.waitForFunction(() => document.querySelectorAll('.toast').length === 0, null, { timeout: 8000 }).catch(() => {});
    await sleep(600);
    await page.screenshot({ path: `${OUT}/plan-desk-auto.png` });
    console.log('saved plan-desk-auto.png');
    await ctx.close();
  }
  // 4) 다크 모드
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.click('#btnTheme');
    await sleep(700);
    await page.evaluate(() => { const w = document.getElementById('ttWrap'); if (w) w.scrollTop = 27; });
    await sleep(700);
    await page.screenshot({ path: `${OUT}/plan-desk-dark.png` });
    console.log('saved plan-desk-dark.png');
    await ctx.close();
  }
  // 5) 모바일
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 390, height: 844 });
    await sleep(500);
    await page.evaluate(() => { const el = document.querySelector('.view-root'); if (el) el.scrollTop = 262; });
    await sleep(800);
    await page.screenshot({ path: `${OUT}/plan-desk-mobile.png` });
    console.log('saved plan-desk-mobile.png');
    await ctx.close();
  }
} finally {
  await browser.close();
  srv.kill();
}
process.exit(0);
