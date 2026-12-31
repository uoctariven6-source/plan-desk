// ui/timer.js — 집중 타이머(포모도로) 컨트롤러: SVG 링 · Web Audio 알림음 · 집중 기록
import { getState, commit } from '../store.js';
import { todayKey } from '../core/dates.js';
import { toast, uid } from './widgets.js';

const RING_C = 2 * Math.PI * 54; // viewBox 120, r=54 → 둘레

const T = {
  mode: 'focus',      // 'focus' | 'break'
  status: 'idle',     // 'idle' | 'running' | 'paused'
  totalSec: 25 * 60,
  remainingSec: 25 * 60,
  endAt: 0,
  blockId: '',
  custom: null,       // { focus: 25, break: 5 }
  started: false,
};

const subs = new Set();
let interval = 0;
let audioCtx = null;

export function subscribeTimer(fn) { subs.add(fn); return () => subs.delete(fn); }
function emit() { for (const fn of [...subs]) { try { fn(T); } catch (e) { console.error(e); } } }

export function getTimer() { return T; }

export function minutesFor(mode) {
  const s = getState()?.settings || {};
  if (mode === 'focus') return (T.custom && T.custom.focus) || s.pomodoroFocus || 25;
  return (T.custom && T.custom.break) || s.pomodoroBreak || 5;
}

export function fmt(sec) {
  const s = Math.max(0, Math.round(sec));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export function progress() {
  return T.totalSec > 0 ? Math.max(0, Math.min(1, T.remainingSec / T.totalSec)) : 0;
}

function syncFromSettings({ keepMode = true } = {}) {
  if (T.status === 'idle') {
    const m = minutesFor(T.mode);
    T.totalSec = m * 60;
    T.remainingSec = T.totalSec;
  }
  emit();
}

export function setMode(mode) {
  if (mode !== 'focus' && mode !== 'break') return;
  stopInterval();
  T.mode = mode;
  T.status = 'idle';
  T.totalSec = minutesFor(mode) * 60;
  T.remainingSec = T.totalSec;
  T.started = false;
  emit();
}

export function setCustomMinutes(mins) {
  const m = Math.max(1, Math.min(240, Math.round(Number(mins) || 0)));
  if (!m) return;
  T.custom = Object.assign({ focus: getState()?.settings?.pomodoroFocus || 25, break: getState()?.settings?.pomodoroBreak || 5 }, T.custom, { [T.mode]: m });
  stopInterval();
  T.status = 'idle';
  T.totalSec = m * 60;
  T.remainingSec = T.totalSec;
  emit();
}

export function attachBlock(blockId) { T.blockId = blockId || ''; emit(); }

export function reset() {
  stopInterval();
  T.status = 'idle';
  T.started = false;
  T.totalSec = minutesFor(T.mode) * 60;
  T.remainingSec = T.totalSec;
  emit();
}

function stopInterval() { if (interval) { clearInterval(interval); interval = 0; } }

function tick() {
  if (T.status !== 'running') return;
  const remainMs = T.endAt - Date.now();
  T.remainingSec = Math.max(0, remainMs / 1000);
  if (remainMs <= 0) { complete(); return; }
  emit();
}

export function start() {
  if (T.status === 'running') return;
  ensureAudio();
  T.endAt = Date.now() + T.remainingSec * 1000;
  T.status = 'running';
  T.started = true;
  stopInterval();
  interval = setInterval(tick, 200);
  emit();
}

export function pause() {
  if (T.status !== 'running') return;
  T.remainingSec = Math.max(0, (T.endAt - Date.now()) / 1000);
  T.status = 'paused';
  stopInterval();
  emit();
}

export function toggle() {
  if (T.status === 'running') pause(); else start();
}

function ensureAudio() {
  try {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audioCtx = new AC();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  } catch (_) { /* noop */ }
}

function chime() {
  try {
    ensureAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    [[880, 0], [1318.5, 0.22], [880, 0.5]].forEach(([freq, at], i) => {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + at);
      gain.gain.exponentialRampToValueAtTime(i === 1 ? 0.16 : 0.11, now + at + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + at + 0.7);
      osc.connect(gain).connect(audioCtx.destination);
      osc.start(now + at);
      osc.stop(now + at + 0.75);
    });
  } catch (_) { /* noop */ }
}

function complete() {
  stopInterval();
  const wasMode = T.mode;
  const mins = Math.round(T.totalSec / 60);
  T.status = 'idle';
  T.remainingSec = 0;
  chime();
  if (wasMode === 'focus') {
    const st = getState();
    const block = st && T.blockId ? st.blocks.find((b) => b.id === T.blockId) : null;
    const label = block ? block.title : '집중';
    commit((s) => {
      s.focusLogs.push({ id: uid('fcs'), date: todayKey(), minutes: mins, label, blockId: block ? block.id : undefined, at: new Date().toISOString() });
      if (s.focusLogs.length > 4000) s.focusLogs.splice(0, s.focusLogs.length - 4000);
    }, { label: `집중 ${mins}분 기록` });
    toast(`집중 ${mins}분 완료 · 통계에 기록했습니다`, { tone: 'ok', duration: 3800 });
    // 휴식으로 전환
    T.mode = 'break';
    T.totalSec = minutesFor('break') * 60;
    T.remainingSec = T.totalSec;
  } else {
    toast('휴식 완료 · 다시 집중해 볼까요', { tone: 'ok' });
    T.mode = 'focus';
    T.totalSec = minutesFor('focus') * 60;
    T.remainingSec = T.totalSec;
  }
  emit();
}

export function initTimerFromSettings() {
  const s = getState()?.settings;
  if (!s) return;
  if (T.status === 'idle' && !T.started) {
    T.totalSec = minutesFor(T.mode) * 60;
    T.remainingSec = T.totalSec;
  }
  emit();
}

// 설정 변경 시 링 갱신 (idle일 때만 길이 반영)
export function onSettingsChanged() {
  if (T.status === 'idle' && !T.started) {
    T.totalSec = minutesFor(T.mode) * 60;
    T.remainingSec = T.totalSec;
    emit();
  }
}

export { RING_C };
