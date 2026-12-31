// 라이브 v1.1.0 검증: health · 캐시 헤더 · Neon 영속화(월별계획·인강·색) · UI 일과 입력/타임라인/월별 패널 · 새로고침 유지 · 콘솔 오류 0
import { chromium } from '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';

const BASE = process.env.LIVE_BASE || 'https://plan-desk.onrender.com';
const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
const SYSROOT = '/workspace/.tools/pw/sysroot/usr/lib/x86_64-linux-gnu:/workspace/.tools/pw/sysroot/lib/x86_64-linux-gnu';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
const check = (c, label, extra = '') => { if (c) { pass++; console.log('ok:', label, extra); } else { fail++; console.log('FAIL:', label, extra); } };

const req = async (method, p, { token, body } = {}) => {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: res.status, data, headers: res.headers };
};

// 1) health
const h = await req('GET', '/api/health');
check(h.data.ok === true && h.data.name === 'plan-desk' && h.data.version === '1.1.0' && h.data.db && h.data.db.connected === true && h.data.db.driver === 'postgres', 'GET /api/health v1.1.0', JSON.stringify(h.data.db));
check(h.headers.get('cache-control') === 'no-store', 'health no-store');

// 2) 캐시 헤더 · 버전 쿼리
const html = await fetch(BASE + '/');
const htmlBody = await html.text();
check(html.headers.get('cache-control') === 'no-cache', '/ Cache-Control: no-cache', html.headers.get('cache-control'));
check(htmlBody.includes('/js/app.js?v=1.1.0') && htmlBody.includes('/css/style.css?v=1.1.0') && htmlBody.includes('/manifest.webmanifest?v=1.1.0'), 'HTML에 ?v=1.1.0 버전 쿼리');
for (const p of ['/js/app.js', '/js/schedule-parser.js', '/js/ui/schedule-input.js', '/js/ui/lecture.js', '/js/ui/monthly.js', '/css/style.css', '/manifest.webmanifest']) {
  const r = await fetch(BASE + p);
  check(r.status === 200 && r.headers.get('cache-control') === 'no-cache', `${p} → no-cache`, `${r.status} ${r.headers.get('cache-control')}`);
}
const iconPng = await fetch(BASE + '/icons/icon-192.png');
check(iconPng.status === 200 && /max-age/.test(iconPng.headers.get('cache-control') || ''), '아이콘 캐시 헤더', iconPng.headers.get('cache-control'));

// 3) API 영속화 (실제 Neon Postgres) — 무손실 추가 필드
const g = (await req('POST', '/api/auth/guest', { body: {} })).data;
check(/^[a-f0-9]{64}$/.test(g.token || ''), '게스트 작업 공간 생성');
const createdWorkspaceIds = [g.workspace.id];
const suffix = Date.now().toString(36).slice(-6);
const username = `lv${suffix}`;
let cleanup = { workspaceIds: createdWorkspaceIds, usernames: [username] };
fs.mkdirSync('tmp', { recursive: true });
fs.writeFileSync('tmp/live-verify-ids.json', JSON.stringify(cleanup));

const st = g.state;
st.blocks.push({ id: 'live-b1', date: '2026-12-31', start: '09:00', end: '10:00', title: '라이브 색상 검증', categoryId: 'cat-study', color: '#A65A48', done: false, note: '' });
st.monthlyPlans.push(
  { id: 'live-m1', month: '2026-12', day: 15, endDay: null, recurring: false, kind: 'event', title: '라이브 모의고사', categoryId: 'cat-study', color: '#4C6584' },
  { id: 'live-m2', month: '2026-12', day: 1, endDay: null, recurring: true, kind: 'event', title: '매월 점검', categoryId: 'cat-focus', color: '#7A4A66' },
  { id: 'live-m3', month: '2026-12', day: null, endDay: null, recurring: false, kind: 'goal', title: '라이브 목표', categoryId: 'cat-study', color: '#4C6584' },
);
st.courses.push({ id: 'live-c1', title: '라이브 인강', instructor: '시대인재', categoryId: 'cat-study', color: '#3F7377', totalLectures: 3, minutes: 50, weekdays: [0, 2, 4], startTime: '20:00', startDate: '2027-01-04', perDay: 1, lectures: [{ no: 1, title: '오리엔테이션', minutes: 40 }] });
st.tasks.push({ id: 'live-t1', title: '라이브 자동배치', minutes: 30, priority: 1, categoryId: 'cat-study', deadline: '2026-12-31', done: false, createdAt: '2026-12-31T00:00:00.000Z' });
const put = await req('PUT', '/api/state', { token: g.token, body: { state: st, baseVersion: 1 } });
check(put.status === 200 && put.data.version === 2, 'PUT /api/state 저장', `v${put.data.version}`);
const get = await req('GET', '/api/state', { token: g.token });
const saved = get.data.state;
check(saved.blocks[0].color === '#A65A48' && saved.blocks[0].title === '라이브 색상 검증', '체크: 블록 color 포함 Neon JSONB 왕복');
check(saved.monthlyPlans.length === 3 && saved.monthlyPlans.some((p) => p.recurring && p.day === 1) && saved.monthlyPlans.some((p) => p.kind === 'goal'), '체크: monthlyPlans(범위·반복·목표) 왕복');
check(saved.courses.length === 1 && saved.courses[0].totalLectures === 3 && saved.courses[0].lectures[0].title === '오리엔테이션' && saved.courses[0].weekdays.join(',') === '0,2,4', '체크: courses(강의목록·요일) 왕복');
const patched = await req('PATCH', '/api/blocks/live-b1', { token: g.token, body: { color: '#3F7377' } });
check(patched.status === 200 && patched.data.block.color === '#3F7377', 'PATCH 블록 색상', patched.data.block && patched.data.block.color);
const auto = await req('POST', '/api/auto-schedule', { token: g.token, body: { date: '2026-12-31' } });
check(auto.status === 200 && auto.data.placed.length === 1, 'POST /api/auto-schedule', JSON.stringify(auto.data.placed && auto.data.placed[0]));
const su = await req('POST', '/api/auth/signup', { token: g.token, body: { username, password: 'live-check-1234' } });
check(su.status === 201 && su.data.upgraded === true && su.data.state.monthlyPlans.length === 3, '게스트 → 회원가입 업그레이드(데이터 유지)');
const login = await req('POST', '/api/auth/login', { body: { username: username.toUpperCase(), password: 'live-check-1234' } });
check(login.status === 200 && login.data.state.blocks.length === 2 && login.data.state.monthlyPlans.length === 3, '로그인 후 같은 작업 공간 상태');
const bad = await req('POST', '/api/auth/login', { body: { username, password: 'nope' } });
check(bad.status === 401, '틀린 비밀번호 401');

// 4) UI (Playwright) — 라이브 접속
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'], env: { ...process.env, LD_LIBRARY_PATH: SYSROOT } });
const ctx = await browser.newContext({ locale: 'ko-KR', viewport: { width: 1440, height: 900 }, timezoneId: 'Asia/Seoul' });
await ctx.addInitScript((tk) => { try { localStorage.setItem('plandesk.token.v1', tk); localStorage.setItem('plandesk.theme.v1', 'light'); } catch (_) {} }, login.data.token);
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(e.message));
await page.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('.view-daily', { timeout: 30000 });
await page.waitForSelector('#app.is-ready', { timeout: 15000 });
await sleep(1200);
const nBlocks0 = await page.$$eval('.tt-blocks .block', (e) => e.length);
check(nBlocks0 === 2, '라이브 UI: 로그인 계정으로 블록 2개 렌더링', String(nBlocks0));
check(await page.$('#dayTimeline .tl-bar') !== null && await page.$$eval('#dayTlBar .tl-seg', (e) => e.length) === 2, '라이브 UI: 24시간 타임라인 조각 2개');
check(await page.$('.panel-courses .side-course') !== null && await page.$('.lecture-quick') !== null, '라이브 UI: 인강 진도 패널·퀵 배지 표시');

// 일과 입력 모달 → 실시간 프리뷰 → 적용
await page.click('[data-act="open-input"]');
await page.waitForSelector('.overlay-schedule.is-open .si-textarea', { timeout: 10000 });
await sleep(400);
await page.fill('#siText', '07:00-07:30 기상\n09:00-10:30 수학 공부\n12:00-13:00 점심\n19:00-20:00 헬스 운동');
await sleep(450);
const segs = await page.$$eval('#siPreview .si-seg', (e) => e.length);
check(segs === 4, '라이브 UI: 일과 입력 실시간 프리뷰 색상 조각 4개', String(segs));
const items = await page.$$eval('#siList .si-item', (e) => e.length);
check(items === 4, '라이브 UI: 파싱된 항목 4개', String(items));
await page.click('#siApply');
await page.waitForSelector('.overlay-schedule', { state: 'detached', timeout: 8000 });
await sleep(1000);
const nBlocks1 = await page.$$eval('.tt-blocks .block', (e) => e.length);
check(nBlocks1 === 6, '라이브 UI: 일과 4개 적용 → 블록 6개(기존 2 + 신규 4)', String(nBlocks1));
const tl1 = await page.$$eval('#dayTlBar .tl-seg', (e) => e.length);
check(tl1 === 6, '라이브 UI: 24시간 타임라인 조각 6개', String(tl1));
const legend = await page.$$eval('#dayLegend .legend-chip', (e) => e.length);
check(legend >= 4, '라이브 UI: 색상 범례 칩 표시', String(legend));
await page.click('#dayLegend .legend-chip');
await sleep(300);
check(await page.$$eval('.tt-blocks .block.is-dim', (e) => e.length) > 0, '라이브 UI: 범례 클릭 → 색상 필터 흐림');
await page.click('#dayLegend .legend-chip');

// 새로고침 영속
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.view-daily', { timeout: 30000 });
await page.waitForSelector('#app.is-ready', { timeout: 15000 });
await sleep(1100);
const nBlocks2 = await page.$$eval('.tt-blocks .block', (e) => e.length);
check(nBlocks2 === 6, '라이브 UI: 새로고침 후 일과 블록 6개 유지 (Neon 저장)', String(nBlocks2));
const tl2 = await page.$$eval('#dayTlBar .tl-seg', (e) => e.length);
check(tl2 === 6, '라이브 UI: 새로고침 후 타임라인 6조각 유지', String(tl2));

// 주간 · 월간
await page.click('.tab[data-view="week"]');
await page.waitForSelector('.view-weekly .week-col');
await sleep(700);
const mini = await page.$$eval('.week-col .wc-timeline', (els) => els.filter((el) => el.querySelectorAll('.wct-seg').length > 0).length);
check(mini >= 1, '라이브 UI: 주간 요일별 미니 타임라인 표시', `${mini}열`);
await page.click('.tab[data-view="month"]');
await page.waitForSelector('.view-monthly .mcell');
await sleep(700);
const chips0 = await page.$$eval('#monthPlanChips .plan-chip', (e) => e.length);
check(await page.$('#monthPlanPanel') !== null && chips0 === 3, '라이브 UI: 월별 계획 · 목표 패널 (기존 3개)', String(chips0));
await page.fill('#monthQuickAdd', '20일 라이브 실전 모의고사');
await page.click('#monthQuickAddBtn');
await sleep(900);
const chips1 = await page.$$eval('#monthPlanChips .plan-chip', (e) => e.length);
check(chips1 === 4, '라이브 UI: 월별 계획 인라인 빠른 추가 → 4개', String(chips1));
const cell20 = await page.$eval('.mcell[data-date="2026-12-20"] .mcell-item.is-plan .mi-title', (e) => e.textContent.trim()).catch(() => '');
check(cell20 === '라이브 실전 모의고사', '라이브 UI: 캘린더 20일에 계획 색 배지 표시', cell20);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.view-daily', { timeout: 30000 });
await page.waitForSelector('#app.is-ready', { timeout: 15000 });
await sleep(1000);
const finalState = (await req('GET', '/api/state', { token: login.data.token })).data.state;
check(finalState.monthlyPlans.length === 4 && finalState.blocks.length === 6, '라이브 DB 최종 확인: 월별계획 4 · 블록 6 (새로고침 후)', `${finalState.monthlyPlans.length} / ${finalState.blocks.length}`);
check(errors.length === 0, '라이브 콘솔 오류 0', errors.slice(0, 3).join(' | '));
await browser.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
