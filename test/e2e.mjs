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

// ═════════════════════════ v1.1: 일과 입력 · 색상 시각화 · 월별 계획 ═════════════════════════
console.log('\n[v1.1 schedule input · colors · monthly plans 1440×900]');
{
  const { ctx, page, errors } = await newPage({ width: 1440, height: 900 });
  await step('v1.1 load', async () => {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.view-daily', { timeout: 15000 });
    await page.waitForSelector('#app.is-ready', { timeout: 8000 });
    await sleep(600);
    check(await page.$('[data-act="open-input"]') !== null, '오늘 화면에 일과 입력 버튼');
    check(await page.$('#dayTimeline .tl-bar') !== null, '오늘 화면에 24시간 타임라인 바');
  });

  await step('daily input → live color preview → apply', async () => {
    await page.click('[data-act="open-input"]');
    await page.waitForSelector('.overlay-schedule.is-open .si-textarea');
    await sleep(350);
    const tabs = await page.$$eval('.si-tab', (els) => els.map((e) => e.textContent.trim()));
    check(tabs.length === 3 && tabs.join(',') === '하루 일과,일주일 일과,월별 계획', `일과 입력 탭 3개 (${tabs.join(' / ')})`);
    await page.fill('#siText', '07:00-07:30 기상\n09:00-10:30 수학 공부\n12:00-13:00 점심\n15:00-16:00 영어 독서\n19:00-20:00 헬스 운동\n25:00-26:00 이상한 줄');
    await sleep(400);
    const segCount = await page.$$eval('#siPreview .si-seg', (e) => e.length);
    check(segCount === 5, `실시간 프리뷰 색상 타임라인 조각 ${segCount}개`);
    const itemCount = await page.$$eval('#siList .si-item', (e) => e.length);
    check(itemCount === 5, `파싱된 항목 ${itemCount}개`);
    const errCount = await page.$$eval('#siErrors .si-err', (e) => e.length);
    check(errCount === 1, `읽지 못한 줄 경고 ${errCount}개`);
    check(await page.$eval('#siApply', (e) => e.disabled === false), '계획표에 넣기 버튼 활성');
    const beforeColor = await page.$eval('.si-item .si-swatch', (e) => e.style.getPropertyValue('--c').trim().toLowerCase());
    await page.click('.si-swatch');
    await page.waitForSelector('.si-swatches .si-pick');
    const paletteOpts = await page.$$eval('.si-swatches .si-pick', (e) => e.length);
    check(paletteOpts === 8, `색상 스와치 선택지 8개 (${paletteOpts})`);
    await page.click('.si-swatches .si-pick[data-hex="#A65A48"]');
    await sleep(250);
    const afterColor = await page.$eval('.si-item .si-swatch', (e) => e.style.getPropertyValue('--c').trim().toLowerCase());
    check(beforeColor !== afterColor && afterColor === '#a65a48', `스와치로 색 덮어쓰기 (${beforeColor} → ${afterColor})`);
    await page.click('#siApply');
    await page.waitForSelector('.overlay-schedule', { state: 'detached', timeout: 6000 });
    await page.waitForSelector('.tt-blocks .block');
    await sleep(900);
    const blocks = await page.$$eval('.tt-blocks .block', (els) => els.length);
    check(blocks === 5, `하루 일과 5개 블록 배치 (${blocks})`);
    const tlSegs = await page.$$eval('#dayTlBar .tl-seg', (e) => e.length);
    check(tlSegs === 5, `오늘 24시간 타임라인 조각 ${tlSegs}개`);
    const fills = await page.$$eval('.tt-blocks .block', (els) => els.map((e) => getComputedStyle(e).backgroundColor));
    check(new Set(fills).size >= 4, `블록 배경색이 색상별로 다르게 표시됨 (${new Set(fills).size}색)`);
    const overrideBlock = await page.$('.tt-blocks .block[data-color="#a65a48"]');
    check(overrideBlock !== null, '덮어쓴 색이 블록에 반영됨');
    const legendChips = await page.$$eval('#dayLegend .legend-chip', (e) => e.length);
    check(legendChips >= 4, `색상 범례 칩 ${legendChips}개`);
    await page.click('#dayLegend .legend-chip');
    await sleep(300);
    const dim = await page.$$eval('.tt-blocks .block.is-dim', (e) => e.length);
    const hi = await page.$$eval('.tt-blocks .block.is-hi', (e) => e.length);
    check(dim > 0 && hi > 0 && dim + hi === blocks, `범례 필터 강조/흐림 (강조 ${hi} · 흐림 ${dim})`);
    await page.click('#dayLegend .legend-chip');
    await sleep(250);
    check(await page.$$eval('.tt-blocks .block.is-dim', (e) => e.length) === 0, '범례 필터 해제');
    const seg = page.locator('#dayTlBar .tl-seg').nth(1);
    await seg.hover();
    await sleep(250);
    const tip = await page.$eval('#dayTlTip', (e) => ({ hidden: e.hidden, text: e.textContent }));
    check(!tip.hidden && tip.text.includes('수학 공부'), `24시간 타임라인 호버 툴팁 (${tip.text})`);
  });

  await step('weekly input (매일 · 월수금 · 화목 · 주말) → 7-day color bars', async () => {
    await page.click('.tab[data-view="week"]');
    await page.waitForSelector('.view-weekly .week-col');
    await sleep(600);
    await page.click('.view-weekly [data-act="open-input"]');
    await page.waitForSelector('.overlay-schedule.is-open .si-textarea');
    await sleep(300);
    await page.click('.si-tab[data-si-tab="weekly"]');
    await sleep(250);
    await page.fill('#siText', '매일 07:00-07:30 기상\n월수금 19:00-20:30 헬스\n화목 18:00-20:00 학원\n주말 10:00-12:00 독서');
    await sleep(400);
    const wrows = await page.$$eval('#siWeekBars .si-wrow', (e) => e.length);
    check(wrows === 7, `일주일 미리보기 7줄 타임라인 (${wrows})`);
    const wsegs = await page.$$eval('#siWeekBars .si-seg', (e) => e.length);
    check(wsegs === 14, `주간 미리보기 색상 조각 14개 (7+3+2+2, ${wsegs})`);
    const items = await page.$$eval('#siList .si-item', (e) => e.length);
    check(items === 4, `주간 파싱 항목 ${items}개`);
    const daysTxt = await page.$$eval('#siList .si-days', (e) => e.map((x) => x.textContent.trim()));
    check(daysTxt.includes('매일') && daysTxt.includes('월·수·금') && daysTxt.includes('주말'), `요일 라벨 (${daysTxt.join(' / ')})`);
    await page.click('#siApply');
    await page.waitForSelector('.overlay-schedule', { state: 'detached', timeout: 6000 });
    await sleep(1100);
    check(await page.$('.view-weekly') !== null, '적용 후 주간 보드로 이동');
    const wblocks = await page.$$eval('.week-block', (e) => e.length);
    check(wblocks === 19, `주간 보드 블록 19개 (하루 5 + 주간 14, ${wblocks})`);
    const colsWithMini = await page.$$eval('.week-col .wc-timeline', (els) => els.filter((el) => el.querySelectorAll('.wct-seg').length > 0).length);
    check(colsWithMini === 7, `7일 모두 요일별 미니 타임라인 조각 표시 (${colsWithMini}/7)`);
    const weekLegend = await page.$$eval('#weekLegend .legend-chip', (e) => e.length);
    check(weekLegend >= 4, `주간 색상 범례 칩 ${weekLegend}개`);
    await page.click('#weekLegend .legend-chip');
    await sleep(250);
    check(await page.$$eval('.week-block.is-dim', (e) => e.length) > 0, '주간 범례 필터 흐림 적용');
    await page.click('#weekLegend .legend-chip');
  });

  await step('monthly plan tab → monthly panel → inline quick add', async () => {
    await page.click('.tab[data-view="month"]');
    await page.waitForSelector('.view-monthly .mcell');
    await sleep(650);
    check(await page.$('#monthPlanPanel') !== null, '월간 화면에 월별 계획 · 목표 패널');
    await page.click('.view-monthly [data-act="open-month-input"]');
    await page.waitForSelector('.overlay-schedule.is-open .si-textarea');
    await sleep(300);
    await page.click('.si-tab[data-si-tab="monthly"]');
    await sleep(300);
    await page.fill('#siText', '1일 시험 접수\n15일 모의고사\n10일-12일 가족 여행\n매월 1일 목표 점검\n목표: 수학 기출 1회독 끝내기');
    await sleep(450);
    const mdays = await page.$$eval('#siMiniCal .si-mday.has-plan', (e) => e.length);
    check(mdays === 5, `월별 미리보기 미니 캘린더 색칠된 날 5일 (${mdays})`);
    const mitems = await page.$$eval('#siList .si-item', (e) => e.length);
    check(mitems === 5, `월별 파싱 항목 ${mitems}개`);
    const goalRow = await page.$$eval('#siList .si-item.is-goal', (e) => e.length);
    check(goalRow === 1, '목표: 항목이 목표로 분류됨');
    check(await page.$$eval('#siErrors .si-err', (e) => e.length) === 0, '월별 계획 오류 0');
    await page.click('#siApply');
    await page.waitForSelector('.overlay-schedule', { state: 'detached', timeout: 6000 });
    await sleep(1100);
    check(await page.$('.view-monthly') !== null, '월간 캘린더로 이동');
    const chips = await page.$$eval('#monthPlanChips .plan-chip', (e) => e.length);
    check(chips === 5, `월별 계획 칩 ${chips}개`);
    const cell15 = await page.$eval('.mcell[data-date="2026-12-15"] .mcell-item.is-plan .mi-title', (e) => e.textContent.trim()).catch(() => '');
    check(cell15 === '모의고사', `캘린더 15일에 모의고사 색 배지 표시 (${cell15})`);
    const rangeDays = await page.$$eval('.mcell .mcell-item.is-plan', (els) => els.filter((e) => e.textContent.includes('가족 여행')).length);
    check(rangeDays === 3, `10-12일 가족 여행이 3일 칸에 표시 (${rangeDays})`);
    await page.fill('#monthQuickAdd', '20일 실전 모의고사');
    await page.click('#monthQuickAddBtn');
    await sleep(800);
    const chips2 = await page.$$eval('#monthPlanChips .plan-chip', (e) => e.length);
    check(chips2 === 6, `인라인 빠른 추가로 월별 계획 6개 (${chips2})`);
    const quickCell = await page.$eval('.mcell[data-date="2026-12-20"] .mcell-item.is-plan .mi-title', (e) => e.textContent.trim()).catch(() => '');
    check(quickCell === '실전 모의고사', '빠른 추가 계획이 캘린더 20일에 반영');
    await page.click('.mcell[data-date="2026-12-15"]');
    await sleep(600);
    const sidePlan = await page.$$eval('.mside-plan .msp-title', (els) => els.map((e) => e.textContent.trim()));
    check(sidePlan.includes('모의고사'), `선택한 날 요약 패널에 월별 계획 표시 (${sidePlan.join(', ')})`);
    await page.click('#monthPlanChips .plan-chip .pc-check');
    await sleep(600);
    const doneChips = await page.$$eval('#monthPlanChips .plan-chip.is-done', (e) => e.length);
    check(doneChips === 1, '월별 계획 완료 체크');
  });

  await step('v1.1 refresh persistence', async () => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.view-daily', { timeout: 12000 });
    await page.waitForSelector('#app.is-ready', { timeout: 8000 });
    await sleep(1000);
    const blocks = await page.$$eval('.tt-blocks .block', (e) => e.length);
    check(blocks === 7, `새로고침 후 오늘 블록 7개 유지 (하루 5 + 주간 매일·화목 2, ${blocks})`);
    const segs = await page.$$eval('#dayTlBar .tl-seg', (e) => e.length);
    check(segs === 7, `새로고침 후 24h 타임라인 조각 7개 유지 (${segs})`);
    await page.click('.tab[data-view="week"]');
    await page.waitForSelector('.view-weekly .week-block');
    await sleep(700);
    const wb = await page.$$eval('.week-block', (e) => e.length);
    check(wb === 19, `새로고침 후 주간 블록 19개 유지 (${wb})`);
    await page.click('.tab[data-view="month"]');
    await page.waitForSelector('.view-monthly .mcell');
    await sleep(700);
    const chips = await page.$$eval('#monthPlanChips .plan-chip', (e) => e.length);
    check(chips === 6, `새로고침 후 월별 계획 6개 유지 (${chips})`);
    const saved = await page.evaluate(async () => {
      const r = await fetch('/api/state', { headers: { Authorization: 'Bearer ' + localStorage.getItem('plandesk.token.v1') } });
      return (await r.json()).state;
    });
    check(saved.monthlyPlans.length === 6 && saved.blocks.length === 19 && saved.monthlyPlans.some((p) => p.recurring && p.day === 1) && saved.monthlyPlans.some((p) => p.kind === 'goal'), '서버 상태에 월별 계획(반복·목표 포함)과 블록 저장 확인');
  });

  await step('scope: 이 날 덮어쓰기 + 실행 취소', async () => {
    await page.click('.tab[data-view="today"]');
    await page.waitForSelector('.view-daily .tt-blocks .block');
    await sleep(700);
    await page.click('[data-act="open-input"]');
    await page.waitForSelector('.overlay-schedule.is-open .si-textarea');
    await sleep(350);
    await page.fill('#siText', '09:00-10:00 대체 일정');
    await sleep(300);
    await page.click('[data-si-scope="replace"]');
    await sleep(150);
    check(await page.$eval('[data-si-scope="replace"]', (e) => e.classList.contains('is-active')), '적용 방식: 이 날 덮어쓰기 선택');
    await page.click('#siApply');
    await page.waitForSelector('.overlay-schedule', { state: 'detached', timeout: 6000 });
    await sleep(1000);
    const nb = await page.$$eval('.tt-blocks .block', (e) => e.length);
    const nt = await page.$eval('.tt-blocks .block .block-title', (e) => e.textContent.trim()).catch(() => '');
    check(nb === 1 && nt === '대체 일정', `이 날 덮어쓰기 → 블록 1개 (${nb} · ${nt})`);
    await page.keyboard.press('Control+z');
    await sleep(1000);
    const nb2 = await page.$$eval('.tt-blocks .block', (e) => e.length);
    check(nb2 === 7, `실행 취소로 덮어쓰기 전 7개 블록 복원 (${nb2})`);
  });

  await step('Ctrl+K 팔레트에서 일과 입력 열기', async () => {
    await page.keyboard.press('Control+k');
    await page.waitForSelector('.overlay-palette.is-open #paletteInput');
    await sleep(200);
    await page.click('#paletteInput');
    await page.keyboard.type('일과 입력');
    await sleep(400);
    const labels = await page.$$eval('.palette-item .pi-label', (els) => els.map((e) => e.textContent.trim()));
    const first = labels[0] || '';
    check(first.includes('일과 입력'), `팔레트에서 일과 입력 검색 (${first})`);
    await page.keyboard.press('Enter');
    await page.waitForSelector('.overlay-schedule.is-open .si-textarea', { timeout: 5000 });
    check(await page.$('.overlay-schedule.is-open .si-tab.is-active') !== null, 'Ctrl+K → 일과 입력 모달 열림');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.overlay-schedule', { state: 'detached', timeout: 5000 }).catch(() => {});
    check(errors.length === 0, `v1.1 콘솔 오류 0 (${errors.length})` + (errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''));
  });
  await ctx.close();
}

// ═════════════════════════ v1.1: 인강 시간표 · 반복 규칙 구체화 ═════════════════════════
console.log('\n[v1.1 lecture timetable · advanced recurrence 1440×900]');
{
  const { ctx, page, errors } = await newPage({ width: 1440, height: 900 });
  const getState = () => page.evaluate(async () => {
    const r = await fetch('/api/state', { headers: { Authorization: 'Bearer ' + localStorage.getItem('plandesk.token.v1') } });
    return (await r.json()).state;
  });
  await step('lecture: add course with syllabus → auto place → progress sync', async () => {
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.view-daily', { timeout: 15000 });
    await page.waitForSelector('#app.is-ready', { timeout: 8000 });
    await sleep(600);
    await page.click('.tab[data-view="manage"]');
    await page.waitForSelector('.subtab[data-tab="lecture"]');
    await sleep(400);
    await page.click('.subtab[data-tab="lecture"]');
    await page.waitForSelector('#courseForm');
    await sleep(400);
    await page.fill('#courseForm input[name="title"]', 'E2E 수학 인강');
    await page.fill('#courseForm input[name="instructor"]', '시대인재');
    await page.fill('#courseForm input[name="totalLectures"]', '10');
    await page.fill('#courseForm input[name="minutes"]', '50');
    await page.fill('#courseForm input[name="startTime"]', '20:00');
    await page.fill('#courseForm input[name="startDate"]', '2027-01-04');
    await page.evaluate(() => { document.querySelectorAll('#courseDays input').forEach((el) => { el.checked = ['0', '2', '4'].includes(el.value); }); });
    await page.click('#syllabusBox summary');
    await page.fill('#lectureSyllabus', '1강 오리엔테이션 40분\n2강 극한의 성질 55분\n3강 미분계수 50분');
    await sleep(350);
    const preview = await page.$eval('#syllabusPreview', (e) => e.textContent);
    check(preview.includes('3강 인식됨'), `강의 목록 붙여넣기 파싱 표시 (${preview})`);
    check(await page.$eval('#courseForm input[name="totalLectures"]', (e) => e.value) === '3', '강의 목록에서 총 강수 3강 자동 반영');
    await page.click('#courseForm button[type="submit"]');
    await page.waitForSelector('.course-card', { timeout: 6000 });
    await sleep(600);
    const meta = await page.$eval('.course-card .course-meta', (e) => e.textContent);
    check(meta.includes('총 3강') && meta.includes('월·수·금') && meta.includes('20:00') && meta.includes('2027-01-04'), `강좌 카드 메타 (${meta.trim()})`);
    await page.click('.course-card [data-act="place-course"]');
    await page.waitForSelector('.cl-chip', { timeout: 6000 });
    await sleep(700);
    const chips = await page.$$eval('.cl-chip', (els) => els.length);
    check(chips === 3, `시간표에 자동 배치 → 강의 칩 ${chips}개`);
    let st = await getState();
    const lectureBlocks = st.blocks.filter((b) => b.courseId === st.courses[0].id);
    check(lectureBlocks.length === 3 && lectureBlocks.map((b) => b.date).join(',') === '2027-01-04,2027-01-06,2027-01-08', `요일·시작일 기준 강의 블록 날짜 (${lectureBlocks.map((b) => b.date).join(', ')})`);
    check(lectureBlocks[0].title === '1강 오리엔테이션' && lectureBlocks[1].start === '20:00' && lectureBlocks[1].end === '20:55', `강의별 제목·길이 반영 (${lectureBlocks[1].title} ${lectureBlocks[1].start}–${lectureBlocks[1].end})`);
    const prog0 = await page.$eval('.course-progress .cp-top strong', (e) => e.textContent.trim());
    check(prog0 === '0 / 3강', `배치 직후 진도율 0 / 3강 (${prog0})`);
    await page.click('.cl-chip');
    await sleep(600);
    const prog1 = await page.$eval('.course-progress .cp-top strong', (e) => e.textContent.trim());
    check(prog1 === '1 / 3강', `강의 칩 체크 → 진도율 1 / 3강 (${prog1})`);
    // 오늘 화면의 인강 퀵 칩 확인
    await page.click('.tab[data-view="today"]');
    await page.waitForSelector('.view-daily');
    await sleep(600);
    const quickTxt = await page.$eval('.lecture-quick', (e) => e.textContent.replace(/\s+/g, ' ').trim()).catch(() => '');
    check(quickTxt.includes('인강') && quickTxt.includes('1/3강'), `오늘 화면 인강 퀵 배지 (${quickTxt})`);
    check(await page.$('.panel-courses .side-course') !== null, '오늘 사이드 패널에 인강 진도 표시');
    // 주간 보드에서 강의 블록 완료 체크 → 진도율 증가 (양방향)
    await page.click('.tab[data-view="week"]');
    await page.waitForSelector('.view-weekly .week-col');
    await sleep(500);
    await page.click('.view-weekly [data-act="next-week"]');
    await sleep(800);
    const blk2 = page.locator('.week-block', { hasText: '2강 극한의 성질' }).first();
    await blk2.locator('.check').click();
    await sleep(700);
    st = await getState();
    const doneCount = st.blocks.filter((b) => b.courseId === st.courses[0].id && b.done).length;
    check(doneCount === 2, `주간 보드에서 강의 블록 완료 체크 → 완료 강의 2개 (${doneCount})`);
    await page.click('.tab[data-view="manage"]');
    await page.waitForSelector('.subtab[data-tab="lecture"]');
    await sleep(500);
    await page.click('.subtab[data-tab="lecture"]');
    await page.waitForSelector('.course-progress .cp-top strong');
    await sleep(400);
    const prog2 = await page.$eval('.course-progress .cp-top strong', (e) => e.textContent.trim());
    const pct2 = await page.$eval('.course-progress .cp-pct', (e) => e.textContent.trim());
    check(prog2 === '2 / 3강' && pct2 === '67%', `강의 블록 완료가 진도율에 자동 반영 (${prog2} · ${pct2})`);
  });

  await step('recurrence: 2주마다 화·목·토 + 종료 날짜 + 예외 + 전체/이 일정만 수정·삭제', async () => {
    await page.click('.subtab[data-tab="repeat"]');
    await page.waitForSelector('#recForm');
    await sleep(400);
    await page.fill('#recForm input[name="title"]', 'E2E 2주 헬스');
    await page.selectOption('#recRule', 'weekly');
    await page.fill('#recForm input[name="interval"]', '2');
    await page.evaluate(() => { document.querySelectorAll('#recWeekdays input').forEach((el) => { el.checked = ['1', '3', '5'].includes(el.value); }); });
    await page.fill('#recForm input[name="start"]', '19:00');
    await page.fill('#recForm input[name="end"]', '20:00');
    await page.fill('#recForm input[name="startDate"]', '2027-01-05');
    await page.selectOption('#recEndType', 'until');
    await sleep(200);
    check(await page.$eval('#recEndDateField', (e) => !e.classList.contains('is-hidden')), '종료 조건 → 종료 날짜 필드 표시');
    await page.fill('#recForm input[name="endDate"]', '2027-02-28');
    await page.fill('#recExcInput', '2027-01-09');
    await page.click('#recExcAdd');
    await sleep(200);
    const excChips = await page.$$eval('#recExcList .exc-chip', (e) => e.length);
    check(excChips === 1, `예외 날짜 칩 추가 (${excChips})`);
    await page.click('#recForm button[type="submit"]');
    await sleep(700);
    const recMeta = await page.$eval('.rec-item:last-child .rec-meta', (e) => e.textContent);
    check(recMeta.includes('2주마다 화·목·토요일') && recMeta.includes('~2027-02-28') && recMeta.includes('건너뜀 1일'), `반복 규칙 요약 (${recMeta.trim()})`);
    await page.click('[data-act="apply-rec"]');
    await sleep(900);
    const st = await getState();
    const rule = st.recurrences.find((r) => r.title === 'E2E 2주 헬스');
    const recBlocks = st.blocks.filter((b) => b.recurrenceId === rule.id);
    check(rule.interval === 2 && rule.weekdays.join(',') === '1,3,5' && rule.endDate === '2027-02-28' && rule.exceptions.join(',') === '2027-01-09', '반복 규칙 확장 필드 저장 확인');
    check(recBlocks.length === 11, `2주마다 화·목·토 · 종료일 · 예외 반영 → 11개 블록 (${recBlocks.length})`);
    check(!recBlocks.some((b) => b.date === '2027-01-09'), '예외 날짜(2027-01-09)는 생성되지 않음');
    // 주간 보드에서 반복 블록 편집 → 전체 반복 수정
    await page.click('.tab[data-view="week"]');
    await page.waitForSelector('.view-weekly .week-col');
    await sleep(900);
    const recBlk = page.locator('.week-block', { hasText: 'E2E 2주 헬스' }).first();
    await recBlk.click();
    await page.waitForSelector('.overlay-drawer.is-open #blockForm');
    await sleep(400);
    check(await page.$('#blockForm .scope-picker') !== null, '반복 블록 편집 드로어에 수정 범위 선택(이 일정만/전체 반복)');
    await page.fill('#blockForm input[name="title"]', 'E2E 2주 헬스 (수정)');
    await page.click('#blockForm input[name="scope"][value="all"]', { force: true });
    await page.click('#blockForm button[type="submit"]');
    await page.waitForSelector('.overlay-drawer', { state: 'detached', timeout: 5000 }).catch(() => {});
    await sleep(800);
    const st2 = await getState();
    const rule2 = st2.recurrences.find((r) => r.id === rule.id);
    const recBlocks2 = st2.blocks.filter((b) => b.recurrenceId === rule.id);
    check(rule2.title === 'E2E 2주 헬스 (수정)' && recBlocks2.every((b) => b.title === 'E2E 2주 헬스 (수정)'), '전체 반복 수정 → 규칙과 11개 회차 모두 변경');
    // 이 일정만 삭제
    const target = recBlocks2.find((b) => b.date === '2027-01-07');
    const targetEl = page.locator(`.week-block[data-id="${target.id}"]`);
    await targetEl.click();
    await page.waitForSelector('.overlay-drawer.is-open #blockForm');
    await sleep(350);
    await page.click('#deleteBlock');
    await page.waitForSelector('.overlay-drawer', { state: 'detached', timeout: 5000 }).catch(() => {});
    await sleep(800);
    const st3 = await getState();
    const rule3 = st3.recurrences.find((r) => r.id === rule.id);
    check(st3.blocks.filter((b) => b.recurrenceId === rule.id).length === 10 && (rule3.exceptions || []).includes('2027-01-07'), '이 일정만 삭제 → 회차 10개 + 예외 날짜에 추가');
    // 펼치기를 다시 눌러도 삭제한 회차는 재생성되지 않는다
    await page.click('.tab[data-view="manage"]');
    await page.waitForSelector('.subtab[data-tab="repeat"]');
    await sleep(400);
    await page.click('.subtab[data-tab="repeat"]');
    await page.waitForSelector('[data-act="apply-rec"]');
    await sleep(300);
    await page.click('[data-act="apply-rec"]');
    await sleep(700);
    const st4 = await getState();
    check(st4.blocks.filter((b) => b.recurrenceId === rule.id).length === 10, '재펼치기 후에도 삭제한 회차는 되살아나지 않음 (10개 유지)');
    check(errors.length === 0, `v1.1 인강·반복 콘솔 오류 0 (${errors.length})` + (errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''));
  });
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

  await step('mobile v1.1 schedule input', async () => {
    await page.click('.btab[data-nav="today"]');
    await page.waitForSelector('.view-daily');
    await sleep(500);
    await page.click('[data-act="open-input"]');
    await page.waitForSelector('.overlay-schedule.is-open .si-textarea');
    await sleep(450);
    const sheetW = await page.$eval('.overlay-schedule .overlay-panel', (e) => e.getBoundingClientRect().width);
    check(Math.abs(sheetW - 390) < 2, `모바일 일과 입력 시트 전체 폭 (${Math.round(sheetW)}px)`);
    await page.fill('#siText', '09:00-10:00 수학 공부\n11:00-12:00 영어\n14:00-15:00 독서');
    await sleep(400);
    const segs = await page.$$eval('#siPreview .si-seg', (e) => e.length);
    check(segs === 3, `모바일 실시간 프리뷰 조각 ${segs}개`);
    await page.click('#siApply');
    await page.waitForSelector('.overlay-schedule', { state: 'detached', timeout: 6000 });
    await sleep(1000);
    const tl = await page.$$eval('#dayTlBar .tl-seg', (e) => e.length);
    check(tl === 4, `모바일 적용 후 24h 타임라인 조각 4개 (기존 1 + 신규 3, ${tl})`);
    const blocks = await page.$$eval('.tt-blocks .block', (e) => e.length);
    check(blocks === 4, `모바일 일과 3개 블록 추가 배치 (총 ${blocks})`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check(overflow, '모바일 일과 적용 후 가로 넘침 없음');
  });

  await step('mobile monthly plan + persistence', async () => {
    await page.click('.btab[data-nav="month"]');
    await page.waitForSelector('.view-monthly .mcell');
    await sleep(600);
    await page.fill('#monthQuickAdd', '15일 모의고사');
    await page.click('#monthQuickAddBtn');
    await sleep(800);
    const chips = await page.$$eval('#monthPlanChips .plan-chip', (e) => e.length);
    check(chips === 1, `모바일 월별 계획 빠른 추가 (${chips})`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    check(overflow, '모바일 월간 가로 넘침 없음 (월별 계획 패널 포함)');
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.view-daily', { timeout: 12000 });
    await page.waitForSelector('#app.is-ready', { timeout: 8000 });
    await sleep(900);
    const blocks = await page.$$eval('.tt-blocks .block', (e) => e.length);
    check(blocks === 4, `모바일 새로고침 후 일과 블록 4개 유지 (${blocks})`);
    const tl = await page.$$eval('#dayTlBar .tl-seg', (e) => e.length);
    check(tl === 4, `모바일 새로고침 후 24h 타임라인 4조각 유지 (${tl})`);
  });

  check(errors.length === 0, `모바일 콘솔 오류 0 (${errors.length})` + (errors.length ? ' → ' + errors.slice(0, 3).join(' | ') : ''));
  await ctx.close();
}

await browser.close();
if (srv) srv.kill();
console.log(`\n${passed} passed, ${failed} failed`);
if (failed) { console.log('FAILED:', failures.join(' | ')); process.exit(1); }
process.exit(0);
