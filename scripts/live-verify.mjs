// 라이브 배포 검증: health · 캐시 헤더 · 실제 DB 영속화 · UI 로드/다크모드/새로고침 · 콘솔 오류 0
import { chromium } from '/workspace/.tools/pw/node_modules/playwright-core/index.mjs';

const BASE = process.env.LIVE_BASE || 'https://plan-desk.onrender.com';
const EXE = '/workspace/.tools/pw/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell';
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
check(h.data.ok === true && h.data.name === 'plan-desk' && h.data.version === '1.0.0' && h.data.db && h.data.db.connected === true && h.data.db.driver === 'postgres', 'GET /api/health', JSON.stringify(h.data.db));
check(h.headers.get('cache-control') === 'no-store', 'health no-store');

// 2) 캐시 헤더
const html = await fetch(BASE + '/');
const htmlBody = await html.text();
check(html.headers.get('cache-control') === 'no-cache', '/ Cache-Control: no-cache', html.headers.get('cache-control'));
check(htmlBody.includes('/js/app.js?v=1.0.0') && htmlBody.includes('/css/style.css?v=1.0.0'), 'HTML에 ?v=1.0.0 버전 쿼리');
for (const p of ['/js/app.js', '/js/ui/daily.js?v=1.0.0', '/css/style.css', '/manifest.webmanifest']) {
  const r = await fetch(BASE + p);
  check(r.status === 200 && r.headers.get('cache-control') === 'no-cache', `${p} → no-cache`, `${r.status} ${r.headers.get('cache-control')}`);
}
const icon = await fetch(BASE + '/icons/icon-192.png');
check(icon.status === 200 && /max-age/.test(icon.headers.get('cache-control') || ''), '아이콘 캐시 헤더', icon.headers.get('cache-control'));

// 3) API 영속화 (실제 Neon Postgres)
const g = (await req('POST', '/api/auth/guest', { body: {} })).data;
check(/^[a-f0-9]{64}$/.test(g.token || ''), '게스트 작업 공간 생성');
const st = g.state;
st.blocks.push({ id: 'live-b1', date: '2026-12-31', start: '09:00', end: '10:00', title: '라이브 영속화 검증', categoryId: 'cat-study', done: false, note: '' });
st.tasks.push({ id: 'live-t1', title: '라이브 자동배치', minutes: 30, priority: 1, categoryId: 'cat-study', deadline: '2026-12-31', done: false, createdAt: '2026-12-31T00:00:00.000Z' });
const put = await req('PUT', '/api/state', { token: g.token, body: { state: st, baseVersion: 1 } });
check(put.status === 200 && put.data.version === 2, 'PUT /api/state 저장', `v${put.data.version}`);
const get = await req('GET', '/api/state', { token: g.token });
check(get.data.state.blocks.length === 1 && get.data.state.blocks[0].title === '라이브 영속화 검증', 'GET /api/state 재조회 (Neon JSONB 왕복)');
const auto = await req('POST', '/api/auto-schedule', { token: g.token, body: { date: '2026-12-31' } });
check(auto.status === 200 && auto.data.placed.length === 1, 'POST /api/auto-schedule', JSON.stringify(auto.data.placed && auto.data.placed[0]));
const su = await req('POST', '/api/auth/signup', { token: g.token, body: { username: 'livecheck', password: 'live-check-1234' } });
check(su.status === 201 && su.data.upgraded === true, '게스트 → 회원가입 업그레이드');
const login = await req('POST', '/api/auth/login', { body: { username: 'LIVECHECK', password: 'live-check-1234' } });
check(login.status === 200 && login.data.state.blocks.length === 2, '로그인 후 같은 작업 공간 상태');
const bad = await req('POST', '/api/auth/login', { body: { username: 'livecheck', password: 'nope' } });
check(bad.status === 401, '틀린 비밀번호 401');

// 4) UI (Playwright) — 로그인 토큰으로 라이브 접속
const browser = await chromium.launch({ executablePath: EXE, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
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
const nBlocks = await page.$$eval('.tt-blocks .block', (e) => e.length);
check(nBlocks === 2, '라이브 UI: 로그인 계정으로 블록 2개 렌더링', String(nBlocks));
const accLabel = await page.$eval('#accountLabel', (e) => e.textContent.trim());
check(accLabel.length > 0 && accLabel !== '로그인', '헤더 계정 표시', accLabel);
// 블록 완료 체크 → 서버 저장 대기 → 새로고침으로 영속 확인
await page.click('.tt-blocks .block:not(.is-done) .check');
await sleep(1200);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.view-daily', { timeout: 30000 });
await page.waitForSelector('#app.is-ready', { timeout: 15000 });
await sleep(1200);
const doneCount = await page.$$eval('.tt-blocks .block.is-done', (e) => e.length);
check(doneCount === 1, '라이브 UI: 완료 체크가 새로고침 후에도 유지 (Neon 저장)', String(doneCount));
// 다크 모드 → 새로고침 유지
await page.click('#btnTheme'); await sleep(700);
await page.reload({ waitUntil: 'domcontentloaded' });
await page.waitForSelector('.view-daily', { timeout: 30000 });
await sleep(1000);
check(await page.$eval('html', (e) => e.getAttribute('data-theme')) === 'dark', '라이브 UI: 다크 모드 새로고침 유지');
// 뷰 전환
for (const v of ['week', 'month', 'manage', 'today']) { await page.click(`.tab[data-view="${v}"]`); await sleep(500); }
check(true, '라이브 UI: 4개 뷰 전환');
check(errors.length === 0, '라이브 콘솔 오류 0', errors.slice(0, 3).join(' | '));
await browser.close();

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
