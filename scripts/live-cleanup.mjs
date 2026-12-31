// 라이브 검증으로 이번에 새로 만든 작업 공간·계정·세션만 정리한다 (기존 데이터는 건드리지 않음, 무손실).
// 사용: PLAN_NEON_DATABASE_URL=... node scripts/live-cleanup.mjs tmp/live-verify-ids.json
import { neon } from '@neondatabase/serverless';
import fs from 'node:fs';

const url = process.env.PLAN_NEON_DATABASE_URL;
if (!url) { console.error('no PLAN_NEON_DATABASE_URL'); process.exit(1); }
const idsPath = process.argv[2] || 'tmp/live-verify-ids.json';
if (!fs.existsSync(idsPath)) { console.error('no ids file', idsPath); process.exit(1); }
const ids = JSON.parse(fs.readFileSync(idsPath, 'utf8'));
const u = new URL(url); u.searchParams.delete('channel_binding'); u.searchParams.delete('sslmode');
const sql = neon(u.toString());

const removed = { sessions: 0, workspaces: 0, accounts: 0 };
for (const username of ids.usernames || []) {
  const key = String(username).toLowerCase();
  const s = await sql.query(`DELETE FROM pd_sessions WHERE account_id IN (SELECT id FROM pd_accounts WHERE username_key = $1) RETURNING token_hash`, [key]);
  removed.sessions += s.length;
  const a = await sql.query(`DELETE FROM pd_accounts WHERE username_key = $1 RETURNING id`, [key]);
  removed.accounts += a.length;
}
for (const id of ids.workspaceIds || []) {
  const w = await sql.query(`DELETE FROM pd_workspaces WHERE id = $1 RETURNING id`, [id]);
  removed.workspaces += w.length;
}
const after = await sql.query(`SELECT
  (SELECT count(*)::int FROM pd_accounts) AS accounts,
  (SELECT count(*)::int FROM pd_workspaces) AS workspaces,
  (SELECT count(*)::int FROM pd_sessions) AS sessions`, []);
console.log(JSON.stringify({ removed, remaining: after[0] }));
