// app.js — PLAN DESK 셸: 상단바 · 탭 인디케이터 · 뷰 라우팅 · 명령 팔레트 · 실행 취소 · 테마 · 떠 있는 타이머
import {
  init, subscribe, getState, ui, getAccount, isGuest, toggleTheme, undo, redo, canUndo, canRedo,
  onSaveStatus, flushSave, getSaveStatus,
} from './store.js';
import { icon, brandMark } from './icons.js';
import { renderDaily } from './ui/daily.js';
import { renderWeekly } from './ui/weekly.js';
import { renderMonthly } from './ui/monthly.js';
import { renderManage } from './ui/manage.js';
import { go } from './ui/nav.js';
import { openAccountDrawer, openPalette } from './ui/editors.js';
import { subscribeTimer, getTimer, fmt as fmtTimer, progress as timerProgress, RING_C, toggle as timerToggle } from './ui/timer.js';
import { toast, esc, hasOverlay } from './ui/widgets.js';
import { todayKey, ddayLabel, daysBetween } from './core/dates.js';

const TABS = [
  { id: 'today', label: '오늘', ico: 'clock' },
  { id: 'week', label: '주간', ico: 'columns' },
  { id: 'month', label: '월간', ico: 'calendar' },
  { id: 'manage', label: '관리', ico: 'sliders' },
];

const appEl = document.getElementById('app');

function buildShell() {
  appEl.innerHTML = `
  <div class="shell">
    <header class="topbar">
      <div class="topbar-inner">
        <a class="brand" href="#" data-nav="today" aria-label="PLAN DESK — 오늘로 이동">
          <span class="brand-mark">${brandMark(22)}</span>
          <span class="brand-text"><span class="brand-name">PLAN DESK</span><span class="brand-sub">플랜데스크</span></span>
        </a>
        <nav class="tabs" id="tabs" role="tablist" aria-label="화면 전환">
          ${TABS.map((t) => `<button class="tab" type="button" role="tab" data-nav="${t.id}" data-view="${t.id}">${t.label}</button>`).join('')}
          <span class="tab-indicator" id="tabIndicator" aria-hidden="true"></span>
        </nav>
        <div class="top-actions">
          <div class="dday-strip" id="ddayStrip"></div>
          <span class="save-state" id="saveState" data-state="saved" title="자동 저장 상태"><i></i><span>저장됨</span></span>
          <button class="icon-btn" id="btnSearch" type="button" aria-label="검색과 명령 (Ctrl+K)" title="검색 · 명령 (Ctrl+K)">${icon('search', 18)}</button>
          <div class="hist-group">
            <button class="icon-btn" id="btnUndo" type="button" aria-label="실행 취소" title="실행 취소 (Ctrl+Z)">${icon('undo', 18)}</button>
            <button class="icon-btn" id="btnRedo" type="button" aria-label="다시 실행" title="다시 실행 (Ctrl+Shift+Z)">${icon('redo', 18)}</button>
          </div>
          <button class="icon-btn" id="btnTheme" type="button" aria-label="테마 전환" title="다크 · 라이트 전환">${icon('moon', 18)}</button>
          <button class="btn btn-account" id="btnAccount" type="button">${icon('user', 16)}<span id="accountLabel">로그인</span></button>
        </div>
      </div>
    </header>
    <main class="view-root" id="viewRoot" tabindex="-1"></main>
    <nav class="bottombar" id="bottomBar" aria-label="주요 화면">
      ${TABS.map((t) => `<button class="btab" type="button" data-nav="${t.id}">${icon(t.ico, 20)}<span>${t.label}</span></button>`).join('')}
      <span class="btab-indicator" id="btabIndicator" aria-hidden="true"></span>
    </nav>
    <div class="float-timer" id="floatTimer" hidden>
      <svg viewBox="0 0 44 44" class="float-ring" aria-hidden="true">
        <circle class="ring-track" cx="22" cy="22" r="19" fill="none" stroke-width="2.5"/>
        <circle class="ring-val float-ring-val" id="floatRing" cx="22" cy="22" r="19" fill="none" stroke-width="2.5" stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="0"/>
      </svg>
      <div class="float-info"><span class="float-time" id="floatTime">25:00</span><span class="float-mode" id="floatMode">집중</span></div>
      <button class="icon-btn icon-btn-sm" id="floatToggle" type="button" aria-label="타이머 시작/일시정지">${icon('play', 15)}</button>
    </div>
  </div>`;
}

function updateIndicators() {
  for (const [indId, sel] of [['tabIndicator', '.tab'], ['btabIndicator', '.btab']]) {
    const ind = document.getElementById(indId);
    const active = document.querySelector(`${sel}.is-active`);
    if (!ind || !active) { if (ind) ind.style.opacity = '0'; continue; }
    ind.style.opacity = '1';
    ind.style.width = `${active.offsetWidth}px`;
    ind.style.transform = `translateX(${active.offsetLeft}px)`;
  }
}

function updateChrome() {
  const st = getState();
  if (!st) return;
  // 활성 탭
  document.querySelectorAll('.tab[data-nav]').forEach((t) => {
    const on = t.dataset.nav === ui.view;
    t.classList.toggle('is-active', on);
    t.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.querySelectorAll('.btab[data-nav]').forEach((t) => {
    const on = t.dataset.nav === ui.view;
    t.classList.toggle('is-active', on);
    t.setAttribute('aria-current', on ? 'page' : 'false');
  });
  updateIndicators();

  // D-DAY 스트립
  const strip = document.getElementById('ddayStrip');
  if (strip) {
    const today = todayKey();
    const ups = st.ddays.slice().sort((a, b) => a.date.localeCompare(b.date)).filter((d) => daysBetween(today, d.date) >= 0).slice(0, 2);
    strip.innerHTML = ups.map((d) => `<button class="dday-chip ${d.date === today ? 'is-today' : ''}" type="button" data-dday-goto="1" title="${esc(d.title)}"><strong>${ddayLabel(d.date, today)}</strong><span>${esc(d.title)}</span></button>`).join('');
  }

  // 테마 아이콘
  const btnTheme = document.getElementById('btnTheme');
  if (btnTheme) btnTheme.innerHTML = icon(st.settings.theme === 'dark' ? 'sun' : 'moon', 18);

  // 계정 버튼
  const acc = getAccount();
  const label = document.getElementById('accountLabel');
  const accBtn = document.getElementById('btnAccount');
  if (label) label.textContent = acc ? (acc.displayName || acc.username) : '로그인';
  if (accBtn) accBtn.classList.toggle('is-authed', !!acc);

  // undo / redo
  const bu = document.getElementById('btnUndo'), br = document.getElementById('btnRedo');
  if (bu) bu.disabled = !canUndo();
  if (br) br.disabled = !canRedo();
}

function updateSaveState(s) {
  const el = document.getElementById('saveState');
  if (!el) return;
  el.dataset.state = s;
  const txt = el.querySelector('span');
  if (txt) txt.textContent = s === 'saved' ? '저장됨' : s === 'saving' ? '저장 중' : '오프라인 · 재시도';
}

function updateFloatingTimer(T) {
  const el = document.getElementById('floatTimer');
  if (!el) return;
  const show = T.status !== 'idle' && ui.view !== 'today';
  el.hidden = !show;
  el.classList.toggle('is-visible', show);
  if (!show) return;
  const time = document.getElementById('floatTime');
  const mode = document.getElementById('floatMode');
  const ring = document.getElementById('floatRing');
  const tg = document.getElementById('floatToggle');
  if (time) time.textContent = fmtTimer(T.remainingSec);
  if (mode) mode.textContent = T.mode === 'focus' ? '집중' : '휴식';
  if (ring) ring.style.strokeDashoffset = String(RING_C * (1 - timerProgress()));
  if (tg) tg.innerHTML = T.status === 'running' ? icon('pause', 15) : icon('play', 15);
}

let renderQueued = false;
function render() {
  if (!getState()) return;
  const hostEl = document.getElementById('viewRoot');
  if (!hostEl) return;
  hostEl.innerHTML = '';
  const root = document.createElement('div');
  root.className = 'view-host';
  hostEl.appendChild(root);
  const fn = { today: renderDaily, week: renderWeekly, month: renderMonthly, manage: renderManage }[ui.view] || renderDaily;
  fn(root);
  ui.animate = false;
  updateChrome();
  updateFloatingTimer(getTimer());
}

function onStoreChange(reason) {
  if (!getState()) return;
  if (reason === 'view' || reason === 'date' || reason === 'tab' || reason === 'state') {
    if (renderQueued) return;
    renderQueued = true;
    requestAnimationFrame(() => { renderQueued = false; render(); });
  } else if (reason === 'auth') {
    updateChrome();
  }
}

function doUndo() {
  const label = undo();
  if (!label) { toast('되돌릴 작업이 없습니다'); return; }
  toast(`되돌림 · ${label}`, { actionLabel: '다시 실행', onAction: () => doRedo() });
}
function doRedo() {
  const label = redo();
  if (!label) { toast('다시 실행할 작업이 없습니다'); return; }
  toast(`다시 실행 · ${label}`, { actionLabel: '되돌리기', onAction: () => doUndo() });
}

function spawnRipple(e) {
  const el = e.target.closest('.btn, .icon-btn, .tab, .btab, .subtab, .seg, .chip-btn, .week-add, .tt-add, .data-btn, .palette-item, .link-btn, .btn-account, .dday-chip, .mcell, .week-col-head');
  if (!el || el.disabled) return;
  const rect = el.getBoundingClientRect();
  if (!rect.width || !rect.height) return;
  const size = Math.max(rect.width, rect.height) * 1.6;
  const span = document.createElement('span');
  span.className = 'ripple';
  span.style.width = `${size}px`;
  span.style.height = `${size}px`;
  span.style.left = `${e.clientX - rect.left - size / 2}px`;
  span.style.top = `${e.clientY - rect.top - size / 2}px`;
  el.appendChild(span);
  setTimeout(() => span.remove(), 620);
}

function bindGlobal() {
  document.addEventListener('click', (e) => {
    spawnRipple(e);
    const navEl = e.target.closest('[data-nav]');
    if (navEl) {
      e.preventDefault();
      go(navEl.dataset.nav, { force: true });
      return;
    }
    if (e.target.closest('#btnSearch')) { openPalette(); return; }
    if (e.target.closest('#btnUndo')) { doUndo(); return; }
    if (e.target.closest('#btnRedo')) { doRedo(); return; }
    if (e.target.closest('#btnTheme')) { toggleTheme(); return; }
    if (e.target.closest('#btnAccount')) { openAccountDrawer('login'); return; }
    if (e.target.closest('[data-dday-goto]')) { go('manage', { manageTab: 'dday' }); return; }
    if (e.target.closest('#floatToggle')) { timerToggle(); return; }
    if (e.target.closest('#floatTimer')) { go('today', { force: true }); return; }
  });

  document.addEventListener('keydown', (e) => {
    const tag = (e.target && e.target.tagName ? e.target.tagName : '').toLowerCase();
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || (e.target && e.target.isContentEditable);
    const mod = e.ctrlKey || e.metaKey;

    if (mod && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      if (!hasOverlay()) openPalette();
      return;
    }
    if (mod && e.key.toLowerCase() === 'z' && !typing) {
      e.preventDefault();
      if (e.shiftKey) doRedo(); else doUndo();
      return;
    }
    if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); doRedo(); return; }
    if (!typing && !mod && (e.key === '/' )) { e.preventDefault(); if (!hasOverlay()) openPalette(); }
  });

  window.addEventListener('resize', () => updateIndicators());
  window.addEventListener('beforeunload', () => { flushSave(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
}

async function boot() {
  try {
    await init();
  } catch (e) {
    appEl.innerHTML = `<div class="boot-error">
      <div class="overline">CONNECTION ERROR</div>
      <h1>PLAN DESK에 연결하지 못했습니다</h1>
      <p>${esc(e && e.message ? e.message : '잠시 후 다시 시도해 주세요.')}</p>
      <button class="btn btn-primary" type="button" onclick="location.reload()">다시 시도</button>
    </div>`;
    return;
  }
  buildShell();
  bindGlobal();
  subscribe(onStoreChange);
  onSaveStatus(updateSaveState);
  subscribeTimer(updateFloatingTimer);
  updateSaveState(getSaveStatus());
  ui.animate = true;
  render();
  requestAnimationFrame(() => requestAnimationFrame(() => appEl.classList.add('is-ready')));

  if ('serviceWorker' in navigator) {
    try { navigator.serviceWorker.register('/sw.js').catch(() => {}); } catch (_) { /* noop */ }
  }
}

boot();
