// v1.1.0 스크린샷: 일과 입력 모달 · 오늘(24h 타임라인+색 블록) · 주간(미니 바) · 월간(월별 계획) · 인강 시간표 · 반복 규칙 · 모바일
import { chromium } from '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
import { startServer } from './dev-preview.mjs';
import { buildDemoState } from './demo-data.mjs';

const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const PORT = 4331;
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = '/workspace/downloads';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srv = await startServer(PORT);
const SYSROOT = '/workspace/.tools/pw/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tools/pw/sysroot/lib/x86_64-linux-gnu';
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--force-device-scale-factor=1'], env: { ...process.env, LD_LIBRARY_PATH: SYSROOT } });

async function seedWorkspace(state = buildDemoState('2026-12-31')) {
  const g = await (await fetch(`${BASE}/api/auth/guest`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json();
  const r = await fetch(`${BASE}/api/state`, { method: 'PUT', headers: { Authorization: `Bearer ${g.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ state, baseVersion: g.version }) });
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
  await sleep(1300);
  return { ctx, page };
}

const DAILY_TEXT = `07:00-07:30 기상 · 스트레칭
08:00-10:00 수학 기출 12회
10:15-11:45 영어 지문 분석
12:15-13:00 점심 · 산책
13:30-15:00 국어 문학 정리
15:30-17:00 물리 역학 문제 풀이
18:00-19:30 학원 수업
20:00-21:00 오답노트 정리
21:30-22:30 독서`;

const MONTHLY_TEXT = `1일 시험 접수
10일-12일 가족 여행
15일 모의고사
매월 1일 목표 점검
목표: 수학 기출 1회독 끝내기`;

try {
  // 1) 일과 입력 모달 (하루 일과 + 실시간 색상 타임라인)
  {
    const token = await seedWorkspace(buildDemoState('2026-12-31'));
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.click('[data-act="open-input"]');
    await page.waitForSelector('.overlay-schedule.is-open .si-textarea');
    await sleep(420);
    await page.fill('#siText', DAILY_TEXT);
    await sleep(520);
    // 첫 항목 색상 선택기 열어 팔레트를 보여 준다
    await page.click('.si-swatch');
    await sleep(380);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-input.png` });
    console.log('saved plan-desk-v1.1-input.png');
    // 2) 같은 모달에서 월별 계획 탭
    await page.click('.si-tab[data-si-tab="monthly"]');
    await sleep(260);
    await page.fill('#siText', MONTHLY_TEXT);
    await sleep(520);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-input-monthly.png` });
    console.log('saved plan-desk-v1.1-input-monthly.png');
    await ctx.close();
  }
  // 3) 오늘 (색 블록 + 24h 타임라인 + 범례)
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.evaluate(() => { const w = document.getElementById('ttWrap'); if (w) w.scrollTop = 88; });
    await sleep(700);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-daily.png` });
    console.log('saved plan-desk-v1.1-daily.png');
    await ctx.close();
  }
  // 3b) 다크 모드 오늘 (팔레트 가독성 확인용)
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.click('#btnTheme');
    await sleep(700);
    await page.evaluate(() => { const w = document.getElementById('ttWrap'); if (w) w.scrollTop = 88; });
    await sleep(700);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-dark.png` });
    console.log('saved plan-desk-v1.1-dark.png');
    await ctx.close();
  }
  // 4) 주간 (7일 색 블록 + 요일별 미니 타임라인)
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.click('.tab[data-view="week"]');
    await page.waitForSelector('.view-weekly .week-col');
    await sleep(1500);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-weekly.png` });
    console.log('saved plan-desk-v1.1-weekly.png');
    await ctx.close();
  }
  // 5) 월간 (월별 계획 · 목표 스트립 + 캘린더 색 배지)
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.click('.tab[data-view="month"]');
    await page.waitForSelector('.view-monthly .mcell');
    await sleep(1300);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-monthly.png` });
    console.log('saved plan-desk-v1.1-monthly.png');
    await ctx.close();
  }
  // 6) 관리 > 인강 시간표 (강좌 등록 → 자동 배치 → 강의 완료 2개)
  {
    const st = buildDemoState('2026-12-31');
    st.courses = [];
    const token = await seedWorkspace(st);
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.click('.tab[data-view="manage"]');
    await page.waitForSelector('.subtab[data-tab="lecture"]');
    await sleep(500);
    await page.click('.subtab[data-tab="lecture"]');
    await page.waitForSelector('#courseForm');
    await sleep(500);
    await page.fill('#courseForm input[name="title"]', '수학 기출의 미학');
    await page.fill('#courseForm input[name="instructor"]', '시대인재 · 이동준');
    await page.fill('#courseForm input[name="totalLectures"]', '12');
    await page.fill('#courseForm input[name="minutes"]', '50');
    await page.fill('#courseForm input[name="startTime"]', '20:00');
    await page.fill('#courseForm input[name="startDate"]', '2027-01-04');
    await page.click('#syllabusBox summary');
    await page.fill('#lectureSyllabus', '1강 오리엔테이션 40분\n2강 극한의 성질 55분\n3강 미분계수 50분\n4강 도함수의 활용 52분\n5강 접선의 방정식 48분\n6강 평균값 정리 50분\n7강 함수의 극대와 극소 55분\n8강 그래프의 개형 50분\n9강 정적분의 뜻 48분\n10강 정적분의 활용 52분\n11강 기출 12회 1~15번 55분\n12강 기출 12회 16~30번 55분');
    await sleep(300);
    await page.click('#courseForm button[type="submit"]');
    await page.waitForSelector('.course-card', { timeout: 6000 });
    await sleep(600);
    await page.click('.course-card [data-act="place-course"]');
    await page.waitForSelector('.cl-chip', { timeout: 6000 });
    await sleep(700);
    const chips = page.locator('.cl-chip');
    await chips.nth(0).click();
    await sleep(350);
    await chips.nth(1).click();
    await sleep(3600);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-lecture.png` });
    console.log('saved plan-desk-v1.1-lecture.png');
    await ctx.close();
  }
  // 7) 관리 > 반복 일정 (간격 · 요일 다중 · 종료 조건 · 예외 날짜)
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 1440, height: 900 });
    await page.click('.tab[data-view="manage"]');
    await page.waitForSelector('.subtab[data-tab="repeat"]');
    await sleep(500);
    await page.click('.subtab[data-tab="repeat"]');
    await page.waitForSelector('#recForm');
    await sleep(400);
    await page.fill('#recForm input[name="title"]', '수학 학원');
    await page.fill('#recForm input[name="interval"]', '2');
    await page.evaluate(() => { document.querySelectorAll('#recWeekdays input').forEach((el) => { el.checked = ['1', '3', '5'].includes(el.value); }); });
    await page.selectOption('#recForm select[name="endType"]', 'until');
    await page.fill('#recForm input[name="endDate"]', '2027-03-01');
    await page.fill('#recExcInput', '2027-01-09');
    await page.click('#recExcAdd');
    await sleep(300);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-repeat.png` });
    console.log('saved plan-desk-v1.1-repeat.png');
    await ctx.close();
  }
  // 8) 모바일 390×844
  {
    const token = await seedWorkspace();
    const { ctx, page } = await openPage(token, { width: 390, height: 844 });
    await sleep(400);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-mobile.png` });
    console.log('saved plan-desk-v1.1-mobile.png');
    await page.click('[data-act="open-input"]');
    await page.waitForSelector('.overlay-schedule.is-open .si-textarea');
    await sleep(500);
    await page.fill('#siText', DAILY_TEXT);
    await sleep(600);
    await page.screenshot({ path: `${OUT}/plan-desk-v1.1-mobile-input.png` });
    console.log('saved plan-desk-v1.1-mobile-input.png');
    await ctx.close();
  }
} finally {
  await browser.close();
  srv.kill();
}
process.exit(0);
