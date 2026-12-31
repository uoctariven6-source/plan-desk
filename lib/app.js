// lib/app.js — PLAN DESK Express 앱 (라우팅·인증·상태 API·정적 파일)
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeState, defaultState, APP_NAME, APP_VERSION } from './state.js';
import { hashPassword, verifyPassword, sha256, newToken, newId, normalizeUsername, validateUsername, validatePassword } from './auth.js';
import { autoSchedule, applyRecurrences } from '../public/js/core/scheduler.js';
import { buildICS } from '../public/js/core/ics.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const DUMMY_SALT = '00000000000000000000000000000000';
const DUMMY_HASH = '0'.repeat(128);

function publicAccount(a) {
  return a ? { id: a.id, username: a.username, displayName: a.display_name || a.username } : null;
}

export function createApp(store, opts = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '3mb' }));

  app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

  const bearer = (req) => {
    const h = req.headers.authorization || '';
    const m = /^Bearer\s+([a-f0-9]{16,128})$/i.exec(h.trim());
    return m ? m[1].toLowerCase() : null;
  };

  async function resolveAuth(req) {
    const token = bearer(req);
    if (!token) return null;
    const tokenHash = sha256(token);
    const sess = await store.getSession(tokenHash);
    if (sess) {
      const account = await store.getAccount(sess.account_id);
      if (!account) return null;
      let ws = await store.getAccountWorkspace(account.id);
      if (!ws) {
        ws = await store.createWorkspace({ id: newId('ws'), accountId: account.id, name: '나의 계획표', data: defaultState() });
      }
      return { kind: 'account', tokenHash, account, workspace: ws };
    }
    const ws = await store.getWorkspaceByGuestTokenHash(tokenHash);
    if (ws) return { kind: 'guest', tokenHash, account: null, workspace: ws };
    return null;
  }

  app.use(async (req, res, next) => {
    try { req.auth = await resolveAuth(req); next(); } catch (e) { next(e); }
  });

  const requireAuth = (req, res, next) => {
    if (!req.auth) return res.status(401).json({ ok: false, code: 'unauthorized', message: '작업 공간 인증이 필요합니다.' });
    next();
  };

  const stateOf = (ws) => normalizeState(ws && ws.data);

  // ───────────────────────── 기본 상태 ─────────────────────────
  app.get('/api/health', async (req, res) => {
    let db = { connected: false, driver: store.driver, latencyMs: null };
    try {
      const ms = await store.ping();
      db = { connected: ms >= 0, driver: store.driver, latencyMs: ms };
    } catch (e) {
      db.error = 'ping_failed';
    }
    res.json({
      ok: true, name: APP_NAME, version: APP_VERSION,
      time: new Date().toISOString(), uptimeSec: Math.round(process.uptime()), db,
    });
  });

  // ───────────────────────── 계정/인증 ─────────────────────────
  app.post('/api/auth/guest', async (req, res, next) => {
    try {
      if (req.auth) {
        const state = stateOf(req.auth.workspace);
        return res.json({ ok: true, created: false, workspace: { id: req.auth.workspace.id, name: req.auth.workspace.name }, account: publicAccount(req.auth.account), guest: req.auth.kind === 'guest', state, version: req.auth.workspace.version });
      }
      const token = newToken(32);
      const id = newId('ws');
      const data = defaultState();
      const ws = await store.createWorkspace({ id, guestTokenHash: sha256(token), name: '나의 계획표', data });
      res.status(201).json({ ok: true, created: true, token, workspace: { id: ws.id, name: ws.name }, account: null, guest: true, state: normalizeState(ws.data), version: ws.version });
    } catch (e) { next(e); }
  });

  app.get('/api/auth/me', requireAuth, (req, res) => {
    res.json({
      ok: true, guest: req.auth.kind === 'guest', account: publicAccount(req.auth.account),
      workspace: { id: req.auth.workspace.id, name: req.auth.workspace.name }, version: req.auth.workspace.version,
    });
  });

  app.post('/api/auth/signup', async (req, res, next) => {
    try {
      if (req.auth && req.auth.kind === 'account') {
        return res.status(400).json({ ok: false, code: 'already_logged_in', message: '이미 로그인되어 있습니다.' });
      }
      const u = validateUsername(req.body && req.body.username);
      if (!u.ok) return res.status(400).json({ ok: false, code: 'invalid_username', message: u.message });
      const p = validatePassword(req.body && req.body.password);
      if (!p.ok) return res.status(400).json({ ok: false, code: 'invalid_password', message: p.message });
      const existing = await store.findAccountByUsernameKey(u.key);
      if (existing) return res.status(409).json({ ok: false, code: 'username_taken', message: '이미 사용 중인 아이디입니다.' });

      const { hash, salt } = hashPassword(String(req.body.password));
      const account = await store.createAccount({
        id: newId('acc'), username: String(req.body.username).trim(), usernameKey: u.key,
        displayName: String((req.body.displayName || req.body.username || '').trim()).slice(0, 30) || u.key,
        passHash: hash, passSalt: salt,
      });
      if (!account) return res.status(409).json({ ok: false, code: 'username_taken', message: '이미 사용 중인 아이디입니다.' });

      let ws, upgraded = false;
      if (req.auth && req.auth.kind === 'guest' && req.auth.workspace && !req.auth.workspace.account_id) {
        ws = await store.upgradeWorkspaceToAccount(req.auth.workspace.id, account.id);
        upgraded = true;
      } else {
        ws = await store.createWorkspace({ id: newId('ws'), accountId: account.id, name: '나의 계획표', data: defaultState() });
      }
      const token = newToken(32);
      await store.createSession({ tokenHash: sha256(token), accountId: account.id });
      res.status(201).json({
        ok: true, token, upgraded, account: publicAccount(account),
        workspace: { id: ws.id, name: ws.name }, state: stateOf(ws), version: ws.version,
      });
    } catch (e) { next(e); }
  });

  app.post('/api/auth/login', async (req, res, next) => {
    try {
      const key = normalizeUsername(req.body && req.body.username);
      const pw = String((req.body && req.body.password) || '');
      const account = key ? await store.findAccountByUsernameKey(key) : null;
      // 계정이 없어도 같은 비용의 비교를 해 응답 시간으로 계정 존재를 알 수 없게 한다
      const ok = account ? verifyPassword(pw, account.pass_salt, account.pass_hash) : (verifyPassword(pw, DUMMY_SALT, DUMMY_HASH), false);
      if (!account || !ok) return res.status(401).json({ ok: false, code: 'invalid_credentials', message: '아이디 또는 비밀번호가 맞지 않습니다.' });
      const token = newToken(32);
      await store.createSession({ tokenHash: sha256(token), accountId: account.id });
      let ws = await store.getAccountWorkspace(account.id);
      if (!ws) ws = await store.createWorkspace({ id: newId('ws'), accountId: account.id, name: '나의 계획표', data: defaultState() });
      res.json({ ok: true, token, account: publicAccount(account), workspace: { id: ws.id, name: ws.name }, state: stateOf(ws), version: ws.version });
    } catch (e) { next(e); }
  });

  app.post('/api/auth/logout', requireAuth, async (req, res, next) => {
    try {
      if (req.auth.kind === 'account') await store.deleteSession(req.auth.tokenHash);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

  // ───────────────────────── 상태 문서 ─────────────────────────
  app.get('/api/state', requireAuth, async (req, res, next) => {
    try {
      await store.touchWorkspace(req.auth.workspace.id).catch(() => {});
      res.json({
        ok: true, guest: req.auth.kind === 'guest', account: publicAccount(req.auth.account),
        workspace: { id: req.auth.workspace.id, name: req.auth.workspace.name },
        state: stateOf(req.auth.workspace), version: req.auth.workspace.version,
      });
    } catch (e) { next(e); }
  });

  async function saveState(res, ws, nextState, baseVersion) {
    const normalized = normalizeState(nextState);
    const r = await store.saveWorkspace(ws.id, normalized, Number(baseVersion));
    if (r === null) { res.status(404).json({ ok: false, code: 'workspace_missing' }); return null; }
    if (r.conflict) {
      res.status(409).json({ ok: false, code: 'conflict', message: '다른 기기에서 먼저 저장되었습니다.', version: r.version, state: normalizeState(r.data) });
      return null;
    }
    return { version: r.version, state: normalized };
  }

  app.put('/api/state', requireAuth, async (req, res, next) => {
    try {
      const body = req.body || {};
      const baseVersion = body.baseVersion === undefined ? req.auth.workspace.version : body.baseVersion;
      const saved = await saveState(res, req.auth.workspace, body.state, baseVersion);
      if (saved) res.json({ ok: true, version: saved.version, state: saved.state });
    } catch (e) { next(e); }
  });

  // ───────────────────────── 세부 CRUD (블록·할 일) ─────────────────────────
  app.post('/api/blocks', requireAuth, async (req, res, next) => {
    try {
      const state = stateOf(req.auth.workspace);
      const input = Object.assign({}, req.body || {}, { id: newId('blk') });
      state.blocks.push(input);
      const normalized = normalizeState(state);
      const block = normalized.blocks.find((b) => b.id === input.id);
      if (!block) return res.status(400).json({ ok: false, code: 'invalid_block', message: '날짜·시간·제목을 확인해 주세요.' });
      const r = await store.saveWorkspace(req.auth.workspace.id, normalized, req.auth.workspace.version);
      if (!r || r.conflict) return res.status(409).json({ ok: false, code: 'conflict' });
      res.status(201).json({ ok: true, block, version: r.version });
    } catch (e) { next(e); }
  });

  app.patch('/api/blocks/:id', requireAuth, async (req, res, next) => {
    try {
      const state = stateOf(req.auth.workspace);
      const cur = state.blocks.find((b) => b.id === req.params.id);
      if (!cur) return res.status(404).json({ ok: false, code: 'not_found' });
      const allowed = ['date', 'start', 'end', 'title', 'note', 'categoryId', 'color', 'done', 'priority', 'taskId', 'recurrenceId'];
      for (const k of allowed) if (req.body && k in req.body) cur[k] = req.body[k];
      cur.updatedAt = new Date().toISOString();
      const normalized = normalizeState(state);
      const block = normalized.blocks.find((b) => b.id === cur.id);
      if (!block) return res.status(400).json({ ok: false, code: 'invalid_block' });
      const r = await store.saveWorkspace(req.auth.workspace.id, normalized, req.auth.workspace.version);
      if (!r || r.conflict) return res.status(409).json({ ok: false, code: 'conflict' });
      res.json({ ok: true, block, version: r.version });
    } catch (e) { next(e); }
  });

  app.delete('/api/blocks/:id', requireAuth, async (req, res, next) => {
    try {
      const state = stateOf(req.auth.workspace);
      const before = state.blocks.length;
      state.blocks = state.blocks.filter((b) => b.id !== req.params.id);
      if (state.blocks.length === before) return res.status(404).json({ ok: false, code: 'not_found' });
      const normalized = normalizeState(state);
      const r = await store.saveWorkspace(req.auth.workspace.id, normalized, req.auth.workspace.version);
      if (!r || r.conflict) return res.status(409).json({ ok: false, code: 'conflict' });
      res.json({ ok: true, removed: req.params.id, version: r.version });
    } catch (e) { next(e); }
  });

  app.post('/api/tasks', requireAuth, async (req, res, next) => {
    try {
      const state = stateOf(req.auth.workspace);
      const input = Object.assign({}, req.body || {}, { id: newId('tsk') });
      state.tasks.push(input);
      const normalized = normalizeState(state);
      const task = normalized.tasks.find((t) => t.id === input.id);
      if (!task) return res.status(400).json({ ok: false, code: 'invalid_task' });
      const r = await store.saveWorkspace(req.auth.workspace.id, normalized, req.auth.workspace.version);
      if (!r || r.conflict) return res.status(409).json({ ok: false, code: 'conflict' });
      res.status(201).json({ ok: true, task, version: r.version });
    } catch (e) { next(e); }
  });

  app.patch('/api/tasks/:id', requireAuth, async (req, res, next) => {
    try {
      const state = stateOf(req.auth.workspace);
      const cur = state.tasks.find((t) => t.id === req.params.id);
      if (!cur) return res.status(404).json({ ok: false, code: 'not_found' });
      const allowed = ['title', 'minutes', 'priority', 'categoryId', 'deadline', 'done'];
      for (const k of allowed) if (req.body && k in req.body) cur[k] = req.body[k];
      const normalized = normalizeState(state);
      const task = normalized.tasks.find((t) => t.id === cur.id);
      const r = await store.saveWorkspace(req.auth.workspace.id, normalized, req.auth.workspace.version);
      if (!r || r.conflict) return res.status(409).json({ ok: false, code: 'conflict' });
      res.json({ ok: true, task, version: r.version });
    } catch (e) { next(e); }
  });

  app.delete('/api/tasks/:id', requireAuth, async (req, res, next) => {
    try {
      const state = stateOf(req.auth.workspace);
      const before = state.tasks.length;
      state.tasks = state.tasks.filter((t) => t.id !== req.params.id);
      if (state.tasks.length === before) return res.status(404).json({ ok: false, code: 'not_found' });
      const normalized = normalizeState(state);
      const r = await store.saveWorkspace(req.auth.workspace.id, normalized, req.auth.workspace.version);
      if (!r || r.conflict) return res.status(409).json({ ok: false, code: 'conflict' });
      res.json({ ok: true, removed: req.params.id, version: r.version });
    } catch (e) { next(e); }
  });

  // ───────────────────────── 자동 배치 / 반복 ─────────────────────────
  app.post('/api/auto-schedule', requireAuth, async (req, res, next) => {
    try {
      const state = stateOf(req.auth.workspace);
      const body = req.body || {};
      const s = state.settings;
      const date = body.date || body.autoDate || s.autoDate || new Date().toISOString().slice(0, 10);
      const window = body.window || { start: body.start || s.autoStart, end: body.end || s.autoEnd };
      const breaks = Array.isArray(body.breaks) ? body.breaks
        : (body.breakEnabled === false || (body.breakEnabled === undefined && !s.breakEnabled) ? [] : [{ start: s.breakStart, end: s.breakEnd }]);
      const result = autoSchedule(state.tasks, { date, window, breaks, existingBlocks: state.blocks });
      const placedIds = new Set(result.placed.map((p) => p.taskId));
      state.blocks.push(...result.blocks);
      if (body.removeScheduled !== false) state.tasks = state.tasks.filter((t) => !placedIds.has(t.id));
      const normalized = normalizeState(state);
      const r = await store.saveWorkspace(req.auth.workspace.id, normalized, req.auth.workspace.version);
      if (!r || r.conflict) return res.status(409).json({ ok: false, code: 'conflict' });
      res.json({ ok: true, date, placed: result.placed, skipped: result.skipped, blocks: result.blocks, state: normalized, version: r.version });
    } catch (e) { next(e); }
  });

  app.post('/api/recurrences/apply', requireAuth, async (req, res, next) => {
    try {
      const state = stateOf(req.auth.workspace);
      const { from, to } = req.body || {};
      if (!from || !to) return res.status(400).json({ ok: false, code: 'missing_range' });
      const result = applyRecurrences(state.recurrences, state.blocks, from, to);
      state.blocks.push(...result.blocks);
      const normalized = normalizeState(state);
      const r = await store.saveWorkspace(req.auth.workspace.id, normalized, req.auth.workspace.version);
      if (!r || r.conflict) return res.status(409).json({ ok: false, code: 'conflict' });
      res.json({ ok: true, created: result.blocks.length, skipped: result.skipped, blocks: result.blocks, state: normalized, version: r.version });
    } catch (e) { next(e); }
  });

  // ───────────────────────── 내보내기 / 가져오기 ─────────────────────────
  app.get('/api/export/json', requireAuth, (req, res) => {
    const state = stateOf(req.auth.workspace);
    const payload = { app: APP_NAME, version: APP_VERSION, exportedAt: new Date().toISOString(), state };
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="plan-desk-backup.json"`);
    res.send(JSON.stringify(payload, null, 2));
  });

  app.get('/api/export/ics', requireAuth, (req, res) => {
    const state = stateOf(req.auth.workspace);
    const ics = buildICS(state.blocks, state.categories);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="plan-desk.ics"`);
    res.send(ics);
  });

  app.post('/api/import', requireAuth, async (req, res, next) => {
    try {
      const body = req.body || {};
      const incoming = Object.prototype.hasOwnProperty.call(body, 'state') ? body.state : body;
      if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) return res.status(400).json({ ok: false, code: 'invalid_backup' });
      const normalized = normalizeState(incoming);
      const r = await store.saveWorkspace(req.auth.workspace.id, normalized, req.auth.workspace.version);
      if (!r || r.conflict) return res.status(409).json({ ok: false, code: 'conflict' });
      res.json({ ok: true, version: r.version, state: normalized });
    } catch (e) { next(e); }
  });

  app.use('/api', (req, res) => res.status(404).json({ ok: false, code: 'not_found' }));

  // ───────────────────────── 정적 파일 ─────────────────────────
  app.get(['/', '/index.html'], (req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  app.use(express.static(PUBLIC_DIR, {
    index: false,
    etag: true,
    setHeaders(res, filePath) {
      const p = filePath.replace(/\\/g, '/');
      if (/\.(html|js|css)$/i.test(p)) res.setHeader('Cache-Control', 'no-cache');
      else if (/\.webmanifest$/i.test(p)) res.setHeader('Cache-Control', 'no-cache');
      else res.setHeader('Cache-Control', 'public, max-age=86400');
    },
  }));

  // 오류 처리
  app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
    if (err && err.type === 'entity.too.large') return res.status(413).json({ ok: false, code: 'too_large', message: '요청이 너무 큽니다.' });
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ ok: false, code: 'bad_json', message: '잘못된 요청 형식입니다.' });
    console.error('[plan-desk] error:', err && err.message ? err.message : err);
    if (res.headersSent) return;
    res.status(500).json({ ok: false, code: 'server_error', message: '서버 오류가 발생했습니다.' });
  });

  return app;
}
