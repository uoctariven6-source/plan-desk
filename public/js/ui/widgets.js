// ui/widgets.js — 공통 UI 조각: 토스트 · 오버레이(드로어/모달) · 이스케이프 · 숫자 애니메이션
export const esc = (s) => String(s === undefined || s === null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export function h(html) {
  const t = document.createElement('template');
  t.innerHTML = html.trim();
  return t.content.firstElementChild;
}

export function uid(prefix = 'id') {
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}-${Date.now().toString(36)}${rnd}`;
}

// ───────────────────────── 토스트 ─────────────────────────
export function toast(message, opts = {}) {
  const root = document.getElementById('toast-root');
  if (!root) return;
  const { actionLabel, onAction, tone = 'default', duration = 3200 } = opts;
  const node = h(`<div class="toast tone-${tone}" role="status">
    <span class="toast-dot"></span>
    <span class="toast-msg">${esc(message)}</span>
    ${actionLabel ? `<button class="toast-action" type="button">${esc(actionLabel)}</button>` : ''}
  </div>`);
  root.appendChild(node);
  requestAnimationFrame(() => requestAnimationFrame(() => node.classList.add('is-in')));
  let timer = setTimeout(dismiss, duration);
  function dismiss() {
    clearTimeout(timer);
    node.classList.remove('is-in');
    node.classList.add('is-out');
    setTimeout(() => node.remove(), 260);
  }
  if (actionLabel && onAction) {
    node.querySelector('.toast-action').addEventListener('click', () => { try { onAction(); } finally { dismiss(); } });
  }
  return dismiss;
}

// ───────────────────────── 오버레이 ─────────────────────────
const overlayStack = [];

export function openOverlay({ kind = 'drawer', html, dismissible = true, onClose = null, className = '' }) {
  const root = document.getElementById('overlay-root');
  const wrap = document.createElement('div');
  wrap.className = `overlay overlay-${kind}${className ? ' ' + className : ''}`;
  wrap.innerHTML = `<div class="overlay-backdrop" data-overlay-close></div><div class="overlay-panel" role="dialog" aria-modal="true">${html}</div>`;
  root.appendChild(wrap);
  document.body.classList.add('has-overlay');
  const prevFocus = document.activeElement;

  let closed = false;
  const entry = { wrap, close, dismissible };
  overlayStack.push(entry);

  requestAnimationFrame(() => requestAnimationFrame(() => wrap.classList.add('is-open')));

  const panel = wrap.querySelector('.overlay-panel');
  const focusTarget = panel.querySelector('[autofocus]') || panel.querySelector('input, select, textarea, button');
  setTimeout(() => { try { focusTarget && focusTarget.focus({ preventScroll: true }); } catch (_) { /* noop */ } }, 60);

  wrap.addEventListener('click', (e) => {
    if (e.target.closest('[data-overlay-close]') && dismissible) close();
  });

  function close(silent = false) {
    if (closed) return;
    closed = true;
    const i = overlayStack.indexOf(entry);
    if (i >= 0) overlayStack.splice(i, 1);
    if (!overlayStack.length) document.body.classList.remove('has-overlay');
    wrap.classList.remove('is-open');
    wrap.classList.add('is-closing');
    setTimeout(() => wrap.remove(), 340);
    try { prevFocus && prevFocus.focus && prevFocus.focus({ preventScroll: true }); } catch (_) { /* noop */ }
    if (!silent && onClose) onClose();
  }
  return { wrap, panel, close, get closed() { return closed; } };
}

export function closeTopOverlay() {
  const top = overlayStack[overlayStack.length - 1];
  if (!top) return false;
  if (top.dismissible) top.close();
  return true;
}
export function closeAllOverlays() {
  for (const o of [...overlayStack].reverse()) o.close(true);
}
export function hasOverlay() { return overlayStack.length > 0; }

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && overlayStack.length) {
    const top = overlayStack[overlayStack.length - 1];
    if (top.dismissible) { e.preventDefault(); top.close(); }
  }
});

// ───────────────────────── 숫자 카운트업 ─────────────────────────
export function countUp(node, to, { duration = 700, suffix = '' } = {}) {
  if (!node) return;
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduce) { node.textContent = `${to}${suffix}`; return; }
  const from = 0;
  const t0 = performance.now();
  const step = (t) => {
    const p = Math.min(1, (t - t0) / duration);
    const eased = 1 - Math.pow(1 - p, 3);
    node.textContent = `${Math.round(from + (to - from) * eased)}${suffix}`;
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ───────────────────────── SVG 링 ─────────────────────────
export function ringSVG(pct, { size = 84, stroke = 5, cls = 'ring-svg', value = null } = {}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, pct));
  const offset = c * (1 - p / 100);
  return `<svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
    <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}"/>
    <circle class="ring-val" cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke-width="${stroke}" stroke-linecap="butt"
      stroke-dasharray="${c.toFixed(2)}" stroke-dashoffset="${c.toFixed(2)}" data-offset="${offset.toFixed(2)}"
      style="--ring-from:${c.toFixed(2)}; --ring-to:${offset.toFixed(2)}"/>
    ${value !== null ? `<text x="50%" y="51%" dominant-baseline="middle" text-anchor="middle" class="ring-text">${value}</text>` : ''}
  </svg>`;
}

/** 링을 화면에 나타날 때 애니메이션으로 채운다 */
export function animateRings(root = document) {
  const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  for (const el of root.querySelectorAll('.ring-val[data-offset]')) {
    const to = el.getAttribute('data-offset');
    if (reduce) { el.style.strokeDashoffset = to; continue; }
    requestAnimationFrame(() => requestAnimationFrame(() => { el.style.strokeDashoffset = to; }));
  }
}

/** 카테고리 색 점 */
export function catDot(color) {
  return `<span class="dot" style="--c:${esc(color)}"></span>`;
}

/** 범례 색상 필터: 선택한 색과 다른 항목을 부드럽게 흐리게(dim) 한다 */
export function paintColorFilter(root, filter, itemSel = '.block') {
  const f = filter ? String(filter).toLowerCase() : null;
  root.querySelectorAll(itemSel).forEach((el) => {
    const c = String(el.dataset.color || '').toLowerCase();
    const dim = !!f && c !== f;
    el.classList.toggle('is-dim', dim);
    el.classList.toggle('is-hi', !!f && !dim);
  });
  root.querySelectorAll('[data-legend]').forEach((b) => {
    const on = !!f && String(b.dataset.legend || '').toLowerCase() === f;
    b.classList.toggle('is-active', on);
    b.setAttribute('aria-pressed', on ? 'true' : 'false');
  });
}

/** 날짜 키 → 요일 인덱스 색상 등 공용 상수 */
export const PRIORITY_LABEL = { 1: '높음', 2: '보통', 3: '낮음' };
