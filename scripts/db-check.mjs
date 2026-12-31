// Neon HTTP 드라이버(443)로 연결 확인 및 프로덕션 DB 정리용 헬퍼 (비밀값 출력 없음)
import { neon } from '@neondatabase/serverless';
const url = process.env.PLAN_NEON_DATABASE_URL;
if (!url) { console.error('no PLAN_NEON_DATABASE_URL'); process.exit(1); }
const u = new URL(url); u.searchParams.delete('channel_binding');
const sql = neon(u.toString());
const r = await sql.query('SELECT 1 AS ok, current_database() AS db, version() AS v', []);
console.log(JSON.stringify({ ok: r[0].ok, db: r[0].db, version: String(r[0].v).slice(0, 40) }));
