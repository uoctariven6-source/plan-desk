// test/e2e.mjs — Playwright E2E (데스크톱 1440×900 · 모바일 390×844)
// 로컬 서버(메모리 저장소, 격리)를 띄워 실제 UI 조작 → 자동 배치 → 완료 체크 → 집중 타이머 → 4개 뷰 → 다크 모드 → 새로고침 유지 → 콘솔 오류 0
import { chromium } from '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const SYSROOT = '/workspace/.tools/pw/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tools/pw/sysroot/lib/x86_64-linux-gnu';
const PORT = 4400 + Math.floor(Math.random() * 300);
const BASE = process.env.E2E_BASE || `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let passed = 0, failed = 0;
const failures = [];
function check(cond, label) {
  if (cond) { passed++; console.log(`  ok  ${label}`); }
  else { failed++; failures.push(label); console.log(`  FAIL ${label}`); }
}
async function step(label, fn) {
  try { await fn(); } catch (e) { failed++; failures.push(`${label}: ${e.message}`); console.log(`  FAIL ${label}\n       ${e.message.split('\n')[0]}`); }
}

let srv = null;
if (!process.env.E2E_BASE) {
  srv = spawn(process.execPath, ['server.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DB_DRIVER: 'memory' }, stdio: ['ignore', 'pipe', 'pipe'] });
  srv.stdout.on('data', (d) => process.stdout.write('[srv] ' + d));
  srv.stderr.on('data', (d) => process.stderr.write('[srv:err] ' + d));
  for (let i = 0; i < 60; i++) { try { const r = await fetch(`${BASE}/api/health`); if (r.ok) break; } catch (_) { /* wait */ } await sleep(200); }
}

const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], env: { ...process.env, LD_LIBRARY_PATH: SYSROOT } });

async function newPage(viewport) {
  const ctx = await browser.newContext({ locale: 'ko-KR', viewport, deviceScaleFactor: 1, timezoneId: 'Asia/Seoul' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  return { ctx, page, errors };
}

// ═════════════════════════ 데스크톱 ═════════════════════════
console.log('\n[desktop 1440×900]');
{
  const { ctx, page, errors } = await newPage({ width: 1440, height: 900 });
  await step('load', async () => {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.view-daily', { timeout: 15000 });
    await page.waitForSelector('#app.is-ready', { timeout: 8000 });
    await sleep(600);
    check(await page.$('.topbar') !== null, '앱 셸이 렌더링됨');
    const token = await page.evaluate(() => localStorage.getItem('plandesk.token.v1'));
    check(!!token && token.length === 64, '게스트 토큰이 localStorage에 저장됨');
    check(await page.$eval('html', (e) => e.getAttribute('data-theme')) === 'light', '기본 라이트 테마');
  });

  await step('create block', async () => {
    await page.click('[data-act="add-block"]');
    await page.waitForSelector('.overlay-drawer.is-open #blockForm');
    await page.fill('#blockForm input[name="title"]', 'E2E 수학 공부');
    await page.fill('#blockForm input[name="start"]', '09:00');
    await page.fill('#blockForm input[name="end"]', '10:30');
    await page.click('#blockForm button[type="submit"]');
    await page.waitForSelector('.overlay-drawer.is-open', { state: 'detached', timeout: 5000 }).catch(() => {});
    await page.waitForFunction(() => document.querySelectorAll('.tt-blocks .block').length === 1, null, { timeout: 5000 });
    const title = await page.$eval('.tt-blocks .block .block-title', (e) => e.textContent.trim());
    check(title === 'E2E 수학 공부', '시간 블록 생성 → 타임테이블에 표시');
    const meta = await page.$eval('.tt-blocks .block .bm-time', (e) => e.textContent.replace(/\s+/g, ' ').trim());
    check(meta === '09:00 – 10:30', `블록 시간 표시 (${meta})`);
  });

  await step('undo/redo', async () => {
    await page.keyboard.press('Control+z');
    await page.waitForFunction(() => document.querySelectorAll('.tt-blocks .block').length === 0, null, { timeout: 4000 });
    check(true, '실행 취소(Ctrl+Z)로 블록이 사라짐');
    await page.keyboard.press('Control+Shift+z');
    await page.waitForFunction(() => document.querySelectorAll('.tt-blocks .block').length === 1, null, { timeout: 4000 });
    check(true, '다시 실행(Ctrl+Shift+Z)으로 블록 복원');
  });

  await step('drag move & resize', async () => {
    const firstBlock = page.locator('.tt-blocks .block').first();
    await firstBlock.scrollIntoViewIfNeeded();
    await sleep(300);
    const box = await firstBlock.boundingBox();
    const readMeta = () => page.$eval('.tt-blocks .block .bm-time', (e) => e.textContent.replace(/\s+/g, ' ').trim());
    await page.mouse.move(box.x + 160, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + 160, box.y + box.height / 2 + 54, { steps: 6 });
    await page.mouse.up();
    await sleep(500);
    const meta = await readMeta();
    check(meta === '10:00 – 11:30', `드래그로 1시간 이동 (${meta})`);
    const hb = await page.locator('.tt-blocks .block .block-resize').first().boundingBox();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
    await page.mouse.down();
    await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2 + 27, { steps: 4 });
    await page.mouse.up();
    await sleep(500);
    const meta2 = await readMeta();
    check(meta2 === '10:00 – 12:00', `아래 핸들 드래그로 30분 연장 (${meta2})`);
    await page.keyboard.press('Control+z'); await sleep(300);
    await page.keyboard.press('Control+z'); await sleep(400);
    const meta3 = await readMeta();
    check(meta3 === '09:00 – 10:30', `되돌리기 2회로 원상복구 (${meta3})`);
  });

  await step('add tasks', async () => {
    await page.click('.tab[data-view="manage"]');
    await page.waitForSelector('.view-manage .subtab[data-tab="inbox"]');
    await sleep(300);
    const tasks = [['영어 지문 분석', '60', '2'], ['물리 오답 정리', '45', '1'], ['국어 비문학 3지문', '30', '2']];
    for (const [title, mins, prio] of tasks) {
      await page.fill('#taskTitle', title);
      await page.fill('#taskForm input[name="minutes"]', mins);
      await page.click(`#taskForm input[name="priority"][value="${prio}"]`, { force: true });
      await page.click('#taskForm button[type="submit"]');
      await sleep(250);
    }
    await page.waitForFunction(() => document.querySelectorAll('.task-item').length === 3, null, { timeout: 5000 });
    check(true, '할 일 3개를 보관함에 추가');
  });

  await step('auto schedule', async () => {
    await page.click('.subtab[data-tab="auto"]');
    await page.waitForSelector('#runAutoBtn');
    await sleep(300);
    await page.click('#runAutoBtn');
    await page.waitForFunction(() => document.querySelectorAll('.auto-item').length === 3, null, { timeout: 6000 });
    const placedTimes = await page.$$eval('.auto-item .auto-time', (els) => els.map((e) => e.textContent.trim()));
    check(placedTimes.length === 3, `스마트 자동 배치 → 3개 배치 (${placedTimes.join(' / ')})`);
    const skipped = await page.$$eval('.auto-skipped li', (els) => els.length);
    check(skipped === 0, '건너뛴 할 일 없음');
    await page.click('.subtab[data-tab="inbox"]');
    await sleep(400);
    const left = await page.$$eval('.task-item', (els) => els.length);
    check(left === 0, '배치된 할 일은 보관함에서 제거됨');
    // 배치된 시간이 기존 블록(09:00–10:30)·점심(12:00–13:00)과 겹치지 않는지
    const placed = await page.evaluate(async () => {
      const r = await fetch('/api/state', { headers: { Authorization: 'Bearer ' + localStorage.getItem('plandesk.token.v1') } });
      const d = await r.json();
      return d.state.blocks.map((b) => ({ title: b.title, start: b.start, end: b.end }));
    });
    const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
    const sorted = placed.slice().sort((a, b) => mins(a.start) - mins(b.start));
    let overlap = false;
    for (let i = 1; i < sorted.length; i++) if (mins(sorted[i].start) < mins(sorted[i - 1].end)) overlap = true;
    check(placed.length === 4 && !overlap, `배치 결과 4개 블록이 서로 겹치지 않음 (${sorted.map((b) => `${b.start}-${b.end}`).join(', ')})`);
    const lunchHit = placed.some((b) => b.title !== 'E2E 수학 공부' && mins(b.start) < 13 * 60 && mins(b.end) > 12 * 60);
    check(!lunchHit, '점심 휴식 시간(12:00–13:00)을 비워 두고 배치');
  });

  await step('view today + complete task', async () => {
    await page.click('.tab[data-view="today"]');
    await page.waitForSelector('.view-daily .tt-blocks .block');
    await sleep(700);
    const n = await page.$$eval('.tt-blocks .block', (els) => els.length);
    check(n === 4, `오늘 타임테이블에 블록 ${n}개 표시`);
    // 완료 체크 (아직 완료되지 않은 블록 하나)
    await page.click('.tt-blocks .block:not(.is-done) .check');
    await page.waitForFunction(() => document.querySelectorAll('.tt-blocks .block.is-done').length === 1, null, { timeout: 4000 });
    check(true, '블록 완료 체크 → is-done 상태');
    const pct = await page.$eval('.panel-progress .ring-num', (e) => e.textContent.trim());
    check(Number(pct) === 25, `진행률 링 25%로 갱신 (${pct}%)`);
    const strike = await page.$eval('.tt-blocks .block.is-done .strike', (e) => getComputedStyle(e).backgroundSize);
    await sleep(650);
    const strikeAfter = await page.$eval('.tt-blocks .block.is-done .strike', (e) => getComputedStyle(e).backgroundSize);
    check(strikeAfter.includes('100%'), `완료 블록 취소선 애니메이션 적용 (${strike} → ${strikeAfter})`);
  });

  await step('pomodoro timer', async () => {
    const before = await page.$eval('#timerTime', (e) => e.textContent.trim());
    check(before === '25:00', '타이머 초기 25:00');
    await page.selectOption('#timerBlockSel', { index: 1 });
    await page.click('#timerToggleBtn');
    await page.waitForSelector('#timerStatus[data-state="running"]', { timeout: 3000 });
    await sleep(1400);
    const during = await page.$eval('#timerTime', (e) => e.textContent.trim());
    check(during !== '25:00', `타이머 작동 중 (${before} → ${during})`);
    const dash = await page.$eval('.timer-ring-val', (e) => Number(e.style.strokeDashoffset || '0'));
    check(dash > 0, 'SVG 링 진행 애니메이션');
    await page.click('#timerToggleBtn');
    await page.waitForSelector('#timerStatus[data-state="paused"]', { timeout: 3000 });
    check(true, '타이머 일시정지');
    await page.click('#timerResetBtn');
    await page.waitForSelector('#timerStatus[data-state="idle"]', { timeout: 3000 });
    const after = await page.$eval('#timerTime', (e) => e.textContent.trim());
    check(after === '25:00', '타이머 초기화 → 25:00');
  });

  await step('all 4 views', async () => {
    await page.click('.tab[data-view="week"]');
    await page.waitForSelector('.view-weekly .week-col');
    await sleep(700);
    const cols = await page.$$eval('.week-col', (e) => e.length);
    const wb = await page.$$eval('.week-block', (e) => e.length);
    check(cols === 7 && wb >= 4, `주간 보드 7열 · 블록 ${wb}개`);
    const activeInd = await page.$eval('#tabIndicator', (e) => ({ w: e.offsetWidth, o: e.style.opacity }));
    check(activeInd.w > 10 && activeInd.o === '1', '탭 슬라이딩 인디케이터 이동');
    // 주간 보드: 드래그로 다른 날로 이동
    const src = page.locator('.week-col[data-date="2026-12-31"] .week-block').first();
    const dst = page.locator('.week-col[data-date="2027-01-01"] .week-col-body');
    const srcTitle = await src.locator('.wb-title').innerText();
    await src.dragTo(dst);
    await sleep(600);
    const moved = await page.evaluate(async () => {
      const r = await fetch('/api/state', { headers: { Authorization: 'Bearer ' + localStorage.getItem('plandesk.token.v1') } });
      const d = await r.json();
      return d.state.blocks.filter((b) => b.date === '2027-01-01').map((b) => b.title);
    });
    check(moved.includes(srcTitle.trim()), `주간 보드 드래그로 날짜 이동 (${srcTitle.trim()} → 1/1)`);
    await page.keyboard.press('Control+z'); await sleep(450);

    await page.click('.tab[data-view="month"]');
    await page.waitForSelector('.view-monthly .mcell');
    await sleep(600);
    const cells = await page.$$eval('.mcell', (e) => e.length);
    check(cells === 35 || cells === 42, `월간 캘린더 셀 ${cells}개`);
    const selBlockCount = await page.$$eval('.mside-item', (e) => e.length);
    check(selBlockCount >= 1, '선택한 날 요약 패널에 일정 표시');

    await page.click('.tab[data-view="manage"]');
    await page.waitForSelector('.view-manage');
    await sleep(500);
    for (const tab of ['auto', 'repeat', 'routine', 'dday', 'stats']) {
      await page.click(`.subtab[data-tab="${tab}"]`);
      await sleep(450);
      const okTab = await page.$eval('.view-manage', (e, t) => e.dataset.tab === t, tab);
      check(okTab, `관리 하위 탭 전환: ${tab}`);
    }
    const bars = await page.$$eval('.stats-grid .hbar-row', (e) => e.length);
    check(bars >= 3, `통계 분류 막대 ${bars}개`);
  });

  await step('dark mode + persistence + refresh', async () => {
    await page.click('#btnTheme');
    await sleep(500);
    check(await page.$eval('html', (e) => e.getAttribute('data-theme')) === 'dark', '다크 모드 전환');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.view-daily', { timeout: 12000 });
    await page.waitForSelector('#app.is-ready', { timeout: 8000 });
    await sleep(900);
    check(await page.$eval('html', (e) => e.getAttribute('data-theme')) === 'dark', '새로고침 후에도 다크 모드 유지');
    const n = await page.$$eval('.tt-blocks .block', (els) => els.length);
    const done = await page.$$eval('.tt-blocks .block.is-done', (els) => els.length);
    check(n === 4 && done === 1, `새로고침 후 DB 상태 복원: 블록 ${n}개 · 완료 ${done}개`);
    const tasks = await page.evaluate(async () => {
      const r = await fetch('/api/state', { headers: { Authorization: 'Bearer ' + localStorage.getItem('plandesk.token.v1') } });
      return (await r.json()).state.tasks.length;
    });
    check(tasks === 0, '자동 배치로 옮긴 할 일은 새로고침 후에도 보관함에 없음');
    // 새로고침 후에도 같은 작업 공간(토큰 재사용)인지
    const same = await page.evaluate(async () => {
      const r = await fetch('/api/auth/me', { headers: { Authorization: 'Bearer ' + localStorage.getItem('plandesk.token.v1') } });
      return r.status;
    });
    check(same === 200, '저장된 토큰으로 같은 작업 공간 인증 유지');
    await page.click('#btnTheme');
    await sleep(400);
  });

  await step('palette', async () => {
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.overlay-palette.is-open #paletteInput');
    await sleep(150);
    await page.click('#paletteInput');
    await page.keyboard.type('주간');
    await sleep(400);
    const first = await page.$eval('.palette-item.is-active .pi-label', (e) => e.textContent.trim());
    check(first.includes('주간'), `명령 팔레트 검색 결과 (${first})`);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.view-weekly', { timeout: 4000 });
    check(true, '팔레트에서 주간 보드로 이동');
  });

  check(errors.length === 0, `데스크톱 콘솔 오류 0 (${errors.length})` + (errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

// ═════════════════════════ 모바일 ═════════════════════════
console.log('\n[mobile 390×844]');
{
  const { ctx, page, errors } = await newPage({ width: 390, height: 844 });
  await step('mobile load', async () => {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.view-daily', { timeout: 15000 });
    await page.waitForSelector('#app.is-ready', { timeout: 8000 });
    await sleep(600);
    const bar = await page.$eval('.bottombar', (e) => getComputedStyle(e).display);
    const tabs = await page.$eval('.tabs', (e) => getComputedStyle(e).display);
    check(bar === 'flex' && tabs === 'none', '모바일 하단 탭 바 표시 · 상단 탭 숨김');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check(overflow, '가로 넘침 없음');
  });

  await step('mobile create block', async () => {
    await page.click('[data-act="add-block"]');
    await page.waitForSelector('.overlay-drawer.is-open #blockForm');
    await sleep(450);
    await page.fill('#blockForm input[name="title"]', '모바일 일정');
    await page.fill('#blockForm input[name="start"]', '15:00');
    await page.fill('#blockForm input[name="end"]', '16:00');
    await page.click('#blockForm button[type="submit"]');
    await page.waitForFunction(() => document.querySelectorAll('.tt-blocks .block').length === 1, null, { timeout: 5000 });
    const t = await page.$eval('.tt-blocks .block .block-title', (e) => e.textContent.trim());
    check(t === '모바일 일정', '모바일: 일정 추가 (바텀 시트 드로어)');
  });

  await step('mobile tabs', async () => {
    for (const v of ['week', 'month', 'manage', 'today']) {
      await page.click(`.btab[data-nav="${v}"]`);
      await sleep(700);
      const view = await page.evaluate(() => (document.querySelector('.view') || {}).className || '');
      const want = { today: 'view-daily', week: 'view-weekly', month: 'view-monthly', manage: 'view-manage' }[v];
      check(view.includes(want), `모바일 하단 탭 → ${v}`);
    }
    const ind = await page.$eval('#btabIndicator', (e) => e.offsetWidth);
    check(ind > 10, '하단 탭 인디케이터 표시');
  });

  await step('mobile theme + refresh persistence', async () => {
    await page.click('#btnTheme');
    await sleep(400);
    check(await page.$eval('html', (e) => e.getAttribute('data-theme')) === 'dark', '모바일 다크 모드');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.view-daily', { timeout: 12000 });
    await page.waitForSelector('#app.is-ready', { timeout: 8000 });
    await sleep(800);
    const n = await page.$$eval('.tt-blocks .block', (els) => els.length);
    check(n === 1, '모바일 새로고침 후 저장된 일정 유지');
    check(await page.$eval('html', (e) => e.getAttribute('data-theme')) === 'dark', '모바일 다크 모드 유지');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check(overflow, '모바일 가로 넘침 없음 (다크)');
  });

  check(errors.length === 0, `모바일 콘솔 오류 0 (${errors.length})` + (errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

await browser.close();
if (srv) srv.kill();
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED:', failures.join(' | ')); process.exit(1); }
process.exit(0);
