// ui/actions.js — 자동 배치 실행 · 반복 일정 펼치기 · 백업/내보내기/인쇄
import { getState, commit, replaceState, setVersion, exportEnvelope, ui } from '../store.js';
import { autoSchedule, applyRecurrences } from '../core/scheduler.js';
import { buildICS } from '../core/ics.js';
import { addDays, todayKey, daysBetween } from '../core/dates.js';
import { api } from '../api.js';
import { toast, uid } from './widgets.js';

export function download(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function autoDateTarget() {
  const s = getState().settings;
  return s.autoDate || todayKey();
}

export function runAutoSchedule({ silent = false } = {}) {
  const st = getState();
  const s = st.settings;
  const date = autoDateTarget();
  const window = { start: s.autoStart, end: s.autoEnd };
  const breaks = s.breakEnabled ? [{ start: s.breakStart, end: s.breakEnd }] : [];
  const result = autoSchedule(st.tasks, { date, window, breaks, existingBlocks: st.blocks });

  if (!result.placed.length && !result.skipped.length) {
    ui.lastAuto = { date, window, breaks, placed: [], skipped: [], remaining: result.remaining, at: Date.now() };
    if (!silent) toast('보관함에 배치할 할 일이 없습니다. 먼저 할 일을 추가해 주세요.');
    return result;
  }
  if (result.placed.length) {
    // 결정적 ID 충돌 방지: 새 블록마다 고유 id 부여
    const used = new Set(st.blocks.map((b) => b.id));
    result.blocks.forEach((b, i) => {
      let id = b.id;
      if (used.has(id)) id = uid('auto');
      used.add(id);
      result.placed[i].blockId = id;
      b.id = id;
    });
    const placedIds = new Set(result.placed.map((p) => p.taskId));
    commit((d) => {
      const now = new Date().toISOString();
      for (const b of result.blocks) d.blocks.push({ ...b, createdAt: now, updatedAt: now });
      d.tasks = d.tasks.filter((t) => !placedIds.has(t.id));
    }, { label: '스마트 자동 배치' });
  }
  ui.lastAuto = { date, window, breaks, placed: result.placed, skipped: result.skipped, remaining: result.remaining, at: Date.now() };
  if (!silent) {
    const mins = result.placed.reduce((s2, p) => s2 + p.minutes, 0);
    toast(`자동 배치 완료 · ${result.placed.length}개 일정을 ${date.slice(5).replace('-', '/')}에 배치했습니다 (${Math.round(mins / 5) * 5}분)`, { tone: 'ok', actionLabel: '되돌리기', onAction: () => undoAuto() });
  }
  return result;
}

function undoAuto() {
  import('../store.js').then((m) => { const label = m.undo(); if (label) toast(`되돌림 · ${label}`); });
}

export function applyRecurrenceRange(days = 28) {
  const st = getState();
  if (!st.recurrences.length) { toast('먼저 반복 일정 규칙을 추가해 주세요.'); return null; }
  const from = todayKey();
  // 종료 날짜 · 총 횟수(간격 반영)를 고려해 펼칠 범위를 정한다 (기본 28일)
  let horizon = days;
  for (const r of st.recurrences) {
    if (!r || r.active === false) continue;
    if (r.endDate) horizon = Math.max(horizon, daysBetween(from, r.endDate) + 1);
    if (r.count) {
      const interval = Math.max(1, Number(r.interval) || 1);
      const per = r.rule === 'daily' ? 1 : r.rule === 'monthly' ? 31 : 7;
      horizon = Math.max(horizon, Math.min(400, r.count * interval * per));
    }
  }
  horizon = Math.max(days, Math.min(400, horizon));
  const to = addDays(from, horizon - 1);
  const result = applyRecurrences(st.recurrences, st.blocks, from, to);
  if (result.blocks.length) {
    const used = new Set(st.blocks.map((b) => b.id));
    const now = new Date().toISOString();
    commit((d) => {
      for (const b of result.blocks) {
        let id = b.id;
        if (used.has(b.id)) id = uid('rcr');
        used.add(id);
        d.blocks.push({ ...b, id, createdAt: now, updatedAt: now });
      }
    }, { label: '반복 일정 펼치기' });
  }
  return result;
}

export function exportJSON() {
  download(`plan-desk-backup-${todayKey()}.json`, JSON.stringify(exportEnvelope(), null, 2), 'application/json');
}

export function exportICS() {
  const st = getState();
  download(`plan-desk-${todayKey()}.ics`, buildICS(st.blocks, st.categories, { calendarName: 'PLAN DESK' }), 'text/calendar');
}

export async function importJSONFile(file) {
  const text = await file.text();
  let parsed;
  try { parsed = JSON.parse(text); } catch (_) { toast('JSON 파일을 읽을 수 없습니다.', { tone: 'warn' }); return false; }
  const incoming = parsed && parsed.state && typeof parsed.state === 'object' ? parsed.state : parsed;
  if (!incoming || typeof incoming !== 'object' || Array.isArray(incoming)) { toast('백업 파일 형식이 아닙니다.', { tone: 'warn' }); return false; }
  try {
    const r = await api.req('POST', '/api/import', { state: incoming });
    setVersion(r.version);
    replaceState(r.state, { label: '백업 가져오기' });
    toast('백업을 가져왔습니다', { tone: 'ok', actionLabel: '되돌리기', onAction: () => { import('../store.js').then((m) => m.undo()); } });
    return true;
  } catch (e) {
    toast(e.message || '가져오기에 실패했습니다.', { tone: 'warn' });
    return false;
  }
}

export function printView() {
  setTimeout(() => window.print(), 380);
}
