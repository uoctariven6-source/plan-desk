// ui/nav.js — 화면 이동 (뷰 · 날짜 · 월 · 관리 하위 탭)
import { ui, emit } from '../store.js';
import { todayKey, parseKey } from '../core/dates.js';

export function go(view, opts = {}) {
  if (opts.manageTab) ui.manageTab = opts.manageTab;
  if (opts.date) { ui.date = opts.date; ui.selectedDate = opts.date; ui.ttScroll = null; }
  ui.colorFilter = null;
  const changed = ui.view !== view || !!opts.force;
  ui.view = view;
  ui.animate = true;
  emit(changed ? 'view' : 'date');
}

export function goDate(view, date) {
  ui.date = date;
  ui.selectedDate = date;
  ui.ttScroll = null;
  ui.colorFilter = null;
  const d = parseKey(date);
  ui.monthY = d.getFullYear();
  ui.monthM = d.getMonth() + 1;
  ui.view = view;
  ui.animate = true;
  emit('view');
}

export function shiftDate(delta) {
  const d = parseKey(ui.date);
  d.setDate(d.getDate() + delta);
  ui.date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  ui.selectedDate = ui.date;
  ui.ttScroll = null;
  ui.colorFilter = null;
  emit('date');
}

export function goToday() {
  const k = todayKey();
  ui.date = k; ui.selectedDate = k;
  ui.ttScroll = null;
  ui.colorFilter = null;
  const d = parseKey(k); ui.monthY = d.getFullYear(); ui.monthM = d.getMonth() + 1;
  ui.animate = true;
  emit('date');
}

export function shiftMonth(delta) {
  let m = ui.monthM + delta, y = ui.monthY;
  while (m < 1) { m += 12; y -= 1; }
  while (m > 12) { m -= 12; y += 1; }
  ui.monthY = y; ui.monthM = m;
  emit('date');
}

export function thisMonth() {
  const d = new Date();
  ui.monthY = d.getFullYear(); ui.monthM = d.getMonth() + 1;
  emit('date');
}

export function setManageTab(tab) {
  ui.manageTab = tab;
  emit('tab');
}

export function setSelectedDate(date) {
  ui.selectedDate = date;
  emit('date');
}
