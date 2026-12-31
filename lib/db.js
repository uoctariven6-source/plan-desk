// lib/db.js — PLAN DESK 전용 Postgres(Neon) 저장소
// 프로덕션(Render): DATABASE_URL + pg(5432)
// 로컬 검증/테스트: DB_DRIVER=memory (또는 DATABASE_URL 없음) 또는 로컬 Postgres
// 이 프로젝트만의 pd_* 테이블만 사용한다(다른 앱 테이블 불간섭, IF NOT EXISTS 무손실).

const TABLES_SQL = [
  `CREATE TABLE IF NOT EXISTS pd_accounts (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    username_key TEXT NOT NULL UNIQUE,
    display_name TEXT,
    pass_hash TEXT NOT NULL,
    pass_salt TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pd_workspaces (
    id TEXT PRIMARY KEY,
    account_id TEXT REFERENCES pd_accounts(id) ON DELETE SET NULL,
    guest_token_hash TEXT UNIQUE,
    name TEXT NOT NULL DEFAULT '나의 계획표',
    data JSONB NOT NULL DEFAULT '{}'::jsonb,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
  )`,
  `CREATE TABLE IF NOT EXISTS pd_sessions (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES pd_accounts(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT now() + interval '90 days'
  )`,
  `CREATE INDEX IF NOT EXISTS pd_workspaces_account_idx ON pd_workspaces (account_id)`,
  `CREATE INDEX IF NOT EXISTS pd_sessions_account_idx ON pd_sessions (account_id)`,
];

function cleanUrl(raw) {
  try {
    const u = new URL(raw);
    u.searchParams.delete('sslmode');
    u.searchParams.delete('channel_binding');
    u.searchParams.delete('uselibpqcompat');
    return u.toString();
  } catch (_) {
    return raw;
  }
}

function clone(v) {
  return v === undefined ? undefined : structuredClone(v);
}

export function createMemoryStore() {
  const accounts = new Map();
  const workspaces = new Map();
  const sessions = new Map();
  let tick = 1000;
  const now = () => new Date(Date.now() + tick++);
  return {
    driver: 'memory',
    async init() {},
    async ping() { return 0; },
    async close() {},
    async resetForTests() { accounts.clear(); workspaces.clear(); sessions.clear(); },
    async counts() { return { accounts: accounts.size, workspaces: workspaces.size, sessions: sessions.size }; },
    async createAccount({ id, username, usernameKey, displayName, passHash, passSalt }) {
      if (accounts.has(usernameKey)) return null;
      for (const a of accounts.values()) if (a.username_key === usernameKey) return null;
      const row = { id, username, username_key: usernameKey, display_name: displayName || username, pass_hash: passHash, pass_salt: passSalt, created_at: now() };
      accounts.set(usernameKey, row);
      return clone(row);
    },
    async getAccount(id) {
      for (const a of accounts.values()) if (a.id === id) return clone(a);
      return null;
    },
    async findAccountByUsernameKey(key) {
      const a = accounts.get(key);
      return a ? clone(a) : null;
    },
    async createWorkspace({ id, accountId = null, guestTokenHash = null, name = '나의 계획표', data }) {
      const row = { id, account_id: accountId, guest_token_hash: guestTokenHash, name, data: clone(data || {}), version: 1, created_at: now(), updated_at: now(), last_seen_at: now() };
      workspaces.set(id, row);
      return clone(row);
    },
    async getWorkspace(id) {
      const w = workspaces.get(id);
      return w ? clone(w) : null;
    },
    async getWorkspaceByGuestTokenHash(hash) {
      for (const w of workspaces.values()) if (w.guest_token_hash === hash) return clone(w);
      return null;
    },
    async getAccountWorkspace(accountId) {
      const list = [...workspaces.values()].filter((w) => w.account_id === accountId).sort((a, b) => a.created_at - b.created_at || (a.id < b.id ? -1 : 1));
      return list[0] ? clone(list[0]) : null;
    },
    async saveWorkspace(id, data, baseVersion) {
      const w = workspaces.get(id);
      if (!w) return null;
      if (w.version !== baseVersion) return { ok: false, conflict: true, version: w.version, data: clone(w.data) };
      w.data = clone(data);
      w.version += 1;
      w.updated_at = now();
      w.last_seen_at = w.updated_at;
      return { ok: true, version: w.version };
    },
    async touchWorkspace(id) { const w = workspaces.get(id); if (w) w.last_seen_at = now(); },
    async upgradeWorkspaceToAccount(workspaceId, accountId) {
      const w = workspaces.get(workspaceId);
      if (!w) return null;
      w.account_id = accountId; w.guest_token_hash = null; w.updated_at = now();
      return clone(w);
    },
    async createSession({ tokenHash, accountId }) {
      const row = { token_hash: tokenHash, account_id: accountId, created_at: now(), expires_at: new Date(Date.now() + 90 * 86400e3) };
      sessions.set(tokenHash, row);
      return clone(row);
    },
    async getSession(tokenHash) {
      const s = sessions.get(tokenHash);
      if (!s) return null;
      if (s.expires_at.getTime() < Date.now()) { sessions.delete(tokenHash); return null; }
      return clone(s);
    },
    async deleteSession(tokenHash) { sessions.delete(tokenHash); },
    async deleteWorkspace(id) { workspaces.delete(id); },
  };
}

export function createPgStore(databaseUrl, opts = {}) {
  let pool = null;
  let pgMod = null;
  const withSsl = opts.ssl !== false;
  // opts.query 를 넘기면 외부 드라이버(예: @neondatabase/serverless HTTP)로 같은 SQL을 실행한다(검증용).
  let injectedQuery = typeof opts.query === 'function' ? opts.query : null;
  const run = (text, params = []) => (injectedQuery ? injectedQuery(text, params) : pool.query(text, params));

  const api = {
    driver: 'postgres',
    async init() {
      if (!injectedQuery) {
        if (!pool) {
          pgMod = (await import('pg')).default;
          const cfg = { connectionString: cleanUrl(databaseUrl), max: opts.max || 4, idleTimeoutMillis: 20000, connectionTimeoutMillis: 10000 };
          if (withSsl) cfg.ssl = { rejectUnauthorized: false };
          pool = new pgMod.Pool(cfg);
          pool.on('error', (e) => console.warn('[db] pool error:', e.message));
        }
      }
      for (const sql of TABLES_SQL) await run(sql);
    },
    async ping() {
      const t0 = Date.now();
      await run('SELECT 1 AS ok');
      return Date.now() - t0;
    },
    async close() { if (pool) await pool.end(); else if (typeof opts.closeFn === 'function') await opts.closeFn(); },
    async counts() {
      const r = await run(`SELECT
        (SELECT count(*)::int FROM pd_accounts) AS accounts,
        (SELECT count(*)::int FROM pd_workspaces) AS workspaces,
        (SELECT count(*)::int FROM pd_sessions) AS sessions`);
      return r.rows[0];
    },
    async createAccount({ id, username, usernameKey, displayName, passHash, passSalt }) {
      const r = await run(
        `INSERT INTO pd_accounts (id, username, username_key, display_name, pass_hash, pass_salt)
         VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (username_key) DO NOTHING RETURNING *`,
        [id, username, usernameKey, displayName || username, passHash, passSalt]);
      return r.rows[0] || null;
    },
    async getAccount(id) {
      const r = await run(`SELECT * FROM pd_accounts WHERE id = $1`, [id]);
      return r.rows[0] || null;
    },
    async findAccountByUsernameKey(key) {
      const r = await run(`SELECT * FROM pd_accounts WHERE username_key = $1`, [key]);
      return r.rows[0] || null;
    },
    async createWorkspace({ id, accountId = null, guestTokenHash = null, name = '나의 계획표', data }) {
      const r = await run(
        `INSERT INTO pd_workspaces (id, account_id, guest_token_hash, name, data)
         VALUES ($1,$2,$3,$4,$5::jsonb) RETURNING *`,
        [id, accountId, guestTokenHash, name, JSON.stringify(data || {})]);
      return r.rows[0] || null;
    },
    async getWorkspace(id) {
      const r = await run(`SELECT * FROM pd_workspaces WHERE id = $1`, [id]);
      return r.rows[0] || null;
    },
    async getWorkspaceByGuestTokenHash(hash) {
      const r = await run(`SELECT * FROM pd_workspaces WHERE guest_token_hash = $1`, [hash]);
      return r.rows[0] || null;
    },
    async getAccountWorkspace(accountId) {
      const r = await run(`SELECT * FROM pd_workspaces WHERE account_id = $1 ORDER BY created_at ASC, id ASC LIMIT 1`, [accountId]);
      return r.rows[0] || null;
    },
    async saveWorkspace(id, data, baseVersion) {
      const r = await run(
        `UPDATE pd_workspaces SET data = $2::jsonb, version = version + 1, updated_at = now(), last_seen_at = now()
         WHERE id = $1 AND version = $3 RETURNING version`,
        [id, JSON.stringify(data), baseVersion]);
      if (r.rows[0]) return { ok: true, version: r.rows[0].version };
      const cur = await run(`SELECT version, data FROM pd_workspaces WHERE id = $1`, [id]);
      if (!cur.rows[0]) return null;
      return { ok: false, conflict: true, version: cur.rows[0].version, data: cur.rows[0].data };
    },
    async touchWorkspace(id) { await run(`UPDATE pd_workspaces SET last_seen_at = now() WHERE id = $1`, [id]); },
    async upgradeWorkspaceToAccount(workspaceId, accountId) {
      const r = await run(
        `UPDATE pd_workspaces SET account_id = $2, guest_token_hash = NULL, updated_at = now()
         WHERE id = $1 RETURNING *`, [workspaceId, accountId]);
      return r.rows[0] || null;
    },
    async createSession({ tokenHash, accountId }) {
      const r = await run(
        `INSERT INTO pd_sessions (token_hash, account_id) VALUES ($1,$2) RETURNING *`, [tokenHash, accountId]);
      return r.rows[0] || null;
    },
    async getSession(tokenHash) {
      const r = await run(
        `SELECT s.*, a.username, a.display_name FROM pd_sessions s JOIN pd_accounts a ON a.id = s.account_id
         WHERE s.token_hash = $1 AND s.expires_at > now()`, [tokenHash]);
      return r.rows[0] || null;
    },
    async deleteSession(tokenHash) { await run(`DELETE FROM pd_sessions WHERE token_hash = $1`, [tokenHash]); },
    async deleteWorkspace(id) { await run(`DELETE FROM pd_workspaces WHERE id = $1`, [id]); },
  };
  return api;
}

export async function createStore(opts = {}) {
  const url = opts.databaseUrl ?? process.env.DATABASE_URL ?? '';
  const driver = opts.driver || process.env.DB_DRIVER || (url ? 'pg' : 'memory');
  if (driver === 'memory' || !url) return createMemoryStore();
  return createPgStore(url, opts);
}
