// 프로덕션 Neon(pd_* 테이블) 상태 확인 · 정리 헬퍼 (HTTP 드라이버 443, 비밀값 출력 없음)
// 사용: PLAN_NEON_DATABASE_URL=... node scripts/db-clean.mjs [status|truncate]
import { neon } from '@neondatabase/serverless';

const url = process.env.PLAN_NEON_DATABASE_URL;
if (!url) { console.error('no PLAN_NEON_DATABASE_URL'); process.exit(1); }
const u = new URL(url); u.searchParams.delete('channel_binding'); u.searchParams.delete('sslmode');
const sql = neon(u.toString());
const mode = process.argv[2] || 'status';

async function counts() {
  const r = await sql.query(`SELECT
    (SELECT count(*)::int FROM pd_accounts) AS accounts,
    (SELECT count(*)::int FROM pd_workspaces) AS workspaces,
    (SELECT count(*)::int FROM pd_sessions) AS sessions, now() AS at`, []);
  return r[0];
}

if (mode === 'truncate') {
  await sql.query('TRUNCATE TABLE pd_sessions, pd_workspaces, pd_accounts RESTART IDENTITY', []);
}
console.log(JSON.stringify(await counts()));
