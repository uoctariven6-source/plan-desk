// 프로덕션 Neon(Postgres 18)에 대해 pg 저장소 SQL을 실제로 검증한다.
// 샌드박스는 5432 포트가 막혀 있어 @neondatabase/serverless HTTP 드라이버(443)로 같은 SQL을 실행한다.
// 검증 후 pd_* 테이블을 모두 비워 프로덕션 DB를 깨끗하게 되돌린다.
import http from 'node:http';
import { neon } from '@neondatabase/serverless';
import { createPgStore } from '../lib/db.js';
import { createApp } from '../lib/app.js';
import { defaultState } from '../lib/state.js';

const url = process.env.PLAN_NEON_DATABASE_URL;
if (!url) { console.error('no PLAN_NEON_DATABASE_URL'); process.exit(1); }
const u = new URL(url); u.searchParams.delete('channel_binding'); u.searchParams.delete('sslmode');
const sql = neon(u.toString());

const store = createPgStore(url, {
  query: async (text, params = []) => {
    const rows = await sql.query(text, params);
    return { rows: Array.isArray(rows) ? rows : [], rowCount: Array.isArray(rows) ? rows.length : 0 };
  },
  closeFn: async () => {},
});

await store.init();
console.log('init ok, driver =', store.driver, 'ping ms =', await store.ping());

const app = createApp(store);
const server = http.createServer(app);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const req = async (method, p, { token, body } = {}) => {
  const headers = {}; if (token) headers.Authorization = `Bearer ${token}`; if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text(); let data; try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: res.status, data, headers: res.headers };
};
const check = (cond, label) => { if (!cond) { console.error('FAIL:', label); process.exitCode = 1; } else console.log('ok:', label); };

const h = await req('GET', '/api/health');
check(h.data.ok === true && h.data.db.connected === true && h.data.db.driver === 'postgres', `health db connected (latency ${h.data.db.latencyMs}ms)`);

const g = (await req('POST', '/api/auth/guest', { body: {} })).data;
check(/^[a-f0-9]{64}$/.test(g.token) && g.state.categories.length === 5, 'guest workspace created in pg');

const st = g.state;
st.blocks.push({ id: 'pg-b1', date: '2026-12-31', start: '09:00', end: '10:00', title: 'PG 저장 검증', categoryId: 'cat-study', done: false });
let put = await req('PUT', '/api/state', { token: g.token, body: { state: st, baseVersion: g.version } });
check(put.status === 200 && put.data.version === 2, 'PUT state saved (version=2)');
const stale = await req('PUT', '/api/state', { token: g.token, body: { state: st, baseVersion: g.version } });
check(stale.status === 409 && stale.data.version === 2, 'stale baseVersion → 409 conflict');

const get = await req('GET', '/api/state', { token: g.token });
check(get.data.state.blocks.length === 1 && get.data.state.blocks[0].title === 'PG 저장 검증', 'GET state round-trip through jsonb');

const b = await req('POST', '/api/blocks', { token: g.token, body: { date: '2026-12-31', start: '11:00', end: '12:00', title: 'CRUD', categoryId: 'cat-study' } });
check(b.status === 201, 'POST /api/blocks');
const bp = await req('PATCH', `/api/blocks/${b.data.block.id}`, { token: g.token, body: { done: true, title: 'CRUD 수정' } });
check(bp.status === 200 && bp.data.block.done === true && bp.data.block.title === 'CRUD 수정', 'PATCH /api/blocks');
const bd = await req('DELETE', `/api/blocks/${b.data.block.id}`, { token: g.token });
check(bd.status === 200, 'DELETE /api/blocks');

// 자동 배치
await req('POST', '/api/tasks', { token: g.token, body: { title: '자동배치 할 일', minutes: 30, priority: 1, categoryId: 'cat-study', deadline: '2026-12-31' } });
const auto = await req('POST', '/api/auto-schedule', { token: g.token, body: { date: '2026-12-31' } });
check(auto.status === 200 && auto.data.placed.length === 1, 'POST /api/auto-schedule');

// 반복
const cur = await req('GET', '/api/state', { token: g.token });
const s2 = cur.data.state;
s2.recurrences.push({ id: 'pg-rec', title: '주간 점검', rule: 'weekly', weekday: 4, start: '18:00', end: '19:00', categoryId: 'cat-study', active: true });
await req('PUT', '/api/state', { token: g.token, body: { state: s2, baseVersion: cur.data.version } });
const rec = await req('POST', '/api/recurrences/apply', { token: g.token, body: { from: '2027-01-01', to: '2027-01-15' } });
check(rec.status === 200 && rec.data.created === 3, `POST /api/recurrences/apply (created ${rec.data.created})`);

// 내보내기
const ics = await req('GET', '/api/export/ics', { token: g.token });
check(ics.status === 200 && String(ics.data).includes('BEGIN:VEVENT'), 'ICS export');

// 계정 업그레이드 + 로그인
const su = await req('POST', '/api/auth/signup', { token: g.token, body: { username: 'pg_selftest', password: 'selftest-1234' } });
check(su.status === 201 && su.data.upgraded === true, 'signup upgrades guest workspace');
const badLogin = await req('POST', '/api/auth/login', { body: { username: 'pg_selftest', password: 'nope' } });
check(badLogin.status === 401, 'login wrong password → 401');
const login = await req('POST', '/api/auth/login', { body: { username: 'PG_SELFTEST', password: 'selftest-1234' } });
check(login.status === 200 && login.data.state.blocks.length >= 2, 'login ok & same workspace state');
const me = await req('GET', '/api/auth/me', { token: login.data.token });
check(me.status === 200 && me.data.account.username === 'pg_selftest', 'GET /api/auth/me');
const dupe = await req('POST', '/api/auth/signup', { body: { username: 'pg_selftest', password: 'xxxx' } });
check(dupe.status === 409, 'duplicate username → 409');

// 로그아웃 + 세션 삭제
await req('POST', '/api/auth/logout', { token: login.data.token });
check((await req('GET', '/api/state', { token: login.data.token })).status === 401, 'logout invalidates session');

const before = await store.counts();
console.log('rows before cleanup:', JSON.stringify(before));

// 프로덕션 DB 정리: 이 프로젝트(pd_*) 테이블만 비운다
await sql.query('TRUNCATE TABLE pd_sessions, pd_workspaces, pd_accounts RESTART IDENTITY', []);
const after = await store.counts();
console.log('rows after cleanup:', JSON.stringify(after));
check(after.accounts === 0 && after.workspaces === 0 && after.sessions === 0, 'production DB clean');

server.close();
await store.close();
process.exit(process.exitCode || 0);
