// store.js — 앱 상태 · 실행 취소/다시 실행 기록 · 서버 자동 저장 · 테마 · 계정
import { api } from './api.js';
import { todayKey } from './core/dates.js';

const TOKEN_KEY = 'plandesk.token.v1';
const THEME_KEY = 'plandesk.theme.v1';

let state = null;
let version = 0;
let account = null;
let guest = true;
let workspace = null;

const past = [];
const future = [];
const listeners = new Set();
let saveListeners = new Set();
let saveStatus = 'saved';
let saveTimer = 0;
let inFlight = false;
let queued = false;
let conflictHandler = null;

export const ui = {
  view: 'today',
  date: todayKey(),
  monthY: 0,
  monthM: 0,
  manageTab: 'inbox',
  selectedDate: todayKey(),
  lastAuto: null,
  ttScroll: null,
  animate: true,
  ready: false,
  online: true,
  colorFilter: null,
  freshIds: null,
};

export function initUiFromDate() {
  const d = new Date();
  ui.monthY = d.getFullYear();
  ui.monthM = d.getMonth() + 1;
}

// ───────────────────────── 구독 / 알림 ─────────────────────────
export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export function onSaveStatus(fn) { saveListeners.add(fn); return () => saveListeners.delete(fn); }
export function emit(reason = 'state') { for (const fn of [...listeners]) { try { fn(reason); } catch (e) { console.error(e); } } }

// ───────────────────────── 접근자 ─────────────────────────
export const getState = () => state;
export const getVersion = () => version;
export function setVersion(v) { version = Number(v) || version; }
export const getAccount = () => account;
export const isGuest = () => guest;
export const getWorkspace = () => workspace;
export const getSaveStatus = () => saveStatus;
export const canUndo = () => past.length > 0;
export const canRedo = () => future.length > 0;
export const undoLabel = () => (past.length ? past[past.length - 1].label : null);
export const redoLabel = () => (future.length ? future[future.length - 1].label : null);
export function setConflictHandler(fn) { conflictHandler = fn; }

function setSave(s) {
  saveStatus = s;
  for (const fn of saveListeners) { try { fn(s); } catch (_) { /* noop */ } }
}

function applyThemeAttr(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', t);
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', t === 'dark' ? '#0F0F10' : '#F7F7F5');
}
export function applyTheme(theme) {
  const t = theme === 'dark' ? 'dark' : 'light';
  applyThemeAttr(t);
  try { localStorage.setItem(THEME_KEY, t); } catch (_) { /* noop */ }
}

function adopt(r) {
  state = r.state;
  version = r.version || 1;
  account = r.account || null;
  guest = r.account ? false : (r.guest !== undefined ? !!r.guest : true);
  workspace = r.workspace || null;
  past.length = 0;
  future.length = 0;
  if (state && state.settings) applyTheme(state.settings.theme);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────── 시작 ─────────────────────────
export async function init() {
  initUiFromDate();
  let storedTheme = 'light';
  try { storedTheme = localStorage.getItem(THEME_KEY) || 'light'; } catch (_) { /* noop */ }
  applyThemeAttr(storedTheme);

  let token = null;
  try { token = localStorage.getItem(TOKEN_KEY); } catch (_) { /* noop */ }
  if (token) {
    api.setToken(token);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await api.req('GET', '/api/state');
        adopt(r);
        if (!storedTheme || storedTheme === 'light') applyTheme(state.settings.theme);
        setSave('saved');
        ui.ready = true;
        return;
      } catch (e) {
        if (e.status === 401) break;
        if (attempt < 2) await sleep(1200);
      }
    }
    try { localStorage.removeItem(TOKEN_KEY); } catch (_) { /* noop */ }
    api.setToken(null);
  }
  const r = await api.req('POST', '/api/auth/guest', {});
  try { localStorage.setItem(TOKEN_KEY, r.token); } catch (_) { /* noop */ }
  api.setToken(r.token);
  adopt(r);
  if (!storedTheme || storedTheme === 'light') {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches && state.settings.theme === 'light' && !token) {
      // 첫 방문: 시스템 설정을 따르되, 상태를 바꾸지 않고 화면 테마만 맞춘다
      applyThemeAttr('dark');
      document.documentElement.setAttribute('data-theme', 'dark');
      state.settings.theme = 'dark';
      queueSave(10);
    }
  }
  setSave('saved');
  ui.ready = true;
}

// ───────────────────────── 변경 · 기록 ─────────────────────────
export function commit(mutator, { label = '변경', delay = 350 } = {}) {
  if (!state) return false;
  const draft = structuredClone(state);
  mutator(draft);
  if (JSON.stringify(draft) === JSON.stringify(state)) return false;
  past.push({ state, label });
  if (past.length > 80) past.shift();
  future.length = 0;
  state = draft;
  emit('state');
  queueSave(delay);
  return true;
}

export function replaceState(next, { label = '가져오기', keepHistory = true } = {}) {
  if (!state) return;
  if (keepHistory) { past.push({ state, label }); if (past.length > 80) past.shift(); }
  else past.length = 0;
  future.length = 0;
  state = next;
  applyTheme(state.settings.theme);
  emit('state');
  queueSave(50);
}

export function undo() {
  if (!past.length) return null;
  const entry = past.pop();
  future.push({ state, label: entry.label });
  state = entry.state;
  emit('state');
  queueSave(80);
  return entry.label;
}

export function redo() {
  if (!future.length) return null;
  const entry = future.pop();
  past.push({ state, label: entry.label });
  state = entry.state;
  emit('state');
  queueSave(80);
  return entry.label;
}

export function toggleTheme() {
  const next = state.settings.theme === 'dark' ? 'light' : 'dark';
  applyTheme(next);
  commit((s) => { s.settings.theme = next; }, { label: next === 'dark' ? '다크 모드' : '라이트 모드', delay: 80 });
  return next;
}

// ───────────────────────── 서버 저장 ─────────────────────────
export function queueSave(delay = 350) {
  if (!api.token) return;
  setSave('saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, delay);
}

export async function flushSave() {
  clearTimeout(saveTimer);
  if (!api.token || !state) return;
  if (inFlight) { queued = true; return; }
  inFlight = true;
  const snapState = state;
  const snapVersion = version;
  try {
    const r = await api.req('PUT', '/api/state', { state: snapState, baseVersion: snapVersion });
    version = r.version;
    if (!inFlight || !queued) setSave('saved');
  } catch (e) {
    if (e.status === 409 && e.data && e.data.state) {
      state = e.data.state;
      version = e.data.version;
      past.length = 0;
      future.length = 0;
      emit('state');
      setSave('saved');
      if (conflictHandler) conflictHandler();
    } else {
      setSave('error');
      saveTimer = setTimeout(flushSave, 2500);
    }
  } finally {
    inFlight = false;
    if (queued) { queued = false; queueSave(60); }
  }
}

// ───────────────────────── 계정 ─────────────────────────
export async function signup(username, password) {
  await flushSave();
  const r = await api.req('POST', '/api/auth/signup', { username, password });
  try { localStorage.setItem(TOKEN_KEY, r.token); } catch (_) { /* noop */ }
  api.setToken(r.token);
  adopt(r);
  guest = false;
  emit('auth');
  emit('state');
  return r;
}

export async function login(username, password) {
  await flushSave();
  const r = await api.req('POST', '/api/auth/login', { username, password });
  try { localStorage.setItem(TOKEN_KEY, r.token); } catch (_) { /* noop */ }
  api.setToken(r.token);
  adopt(r);
  guest = false;
  emit('auth');
  emit('state');
  return r;
}

export async function logout() {
  try { await api.req('POST', '/api/auth/logout'); } catch (_) { /* noop */ }
  try { localStorage.removeItem(TOKEN_KEY); } catch (_) { /* noop */ }
  api.setToken(null);
  const r = await api.req('POST', '/api/auth/guest', {});
  try { localStorage.setItem(TOKEN_KEY, r.token); } catch (_) { /* noop */ }
  api.setToken(r.token);
  adopt(r);
  emit('auth');
  emit('state');
}

// 내보내기/가져오기 도우미
export function exportEnvelope() {
  return { app: 'plan-desk', version: '1.1.0', exportedAt: new Date().toISOString(), state };
}
