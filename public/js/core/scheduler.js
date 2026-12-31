// core/scheduler.js — 스마트 자동 배치 · 반복 일정 확장 · 통계 (순수 함수, 서버/브라우저 공용)
import { toMinutes, toHHMM, addDays, weekdayMon0, daysBetween, daysInMonth, parseKey } from './dates.js';

const round5 = (n) => Math.round(n / 5) * 5;

export function blocksOnDate(blocks, date) {
  return blocks.filter((b) => b.date === date).sort((a, b) => toMinutes(a.start) - toMinutes(b.start) || a.id.localeCompare(b.id));
}

/** window·break에서 사용 중(busy) 구간을 빼고 남는 빈 구간 목록 (분 단위) */
export function computeFreeIntervals(windowStart, windowEnd, busy = []) {
  const ws = toMinutes(windowStart), we = toMinutes(windowEnd);
  if (!Number.isFinite(ws) || !Number.isFinite(we) || we <= ws) return [];
  let free = [{ start: ws, end: we }];
  const sorted = busy
    .map((b) => ({ start: Math.max(ws, toMinutes(b.start)), end: Math.min(we, toMinutes(b.end)) }))
    .filter((b) => Number.isFinite(b.start) && Number.isFinite(b.end) && b.end > b.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);
  for (const b of sorted) {
    const next = [];
    for (const f of free) {
      if (b.end <= f.start || b.start >= f.end) { next.push(f); continue; }
      if (b.start > f.start) next.push({ start: f.start, end: b.start });
      if (b.end < f.end) next.push({ start: b.end, end: f.end });
    }
    free = next;
  }
  return free.filter((f) => f.end > f.start).sort((a, b) => a.start - b.start);
}

/** 결정적 정렬: 마감 임박 → 우선순위 높음(1) → 먼저 만든 것 → id */
export function sortTasksForSchedule(tasks) {
  const dl = (t) => (t.deadline ? t.deadline : '9999-99-99');
  return tasks.slice().sort((a, b) =>
    dl(a).localeCompare(dl(b)) ||
    (a.priority || 2) - (b.priority || 2) ||
    String(a.createdAt || '').localeCompare(String(b.createdAt || '')) ||
    String(a.id).localeCompare(String(b.id)));
}

/**
 * 스마트 자동 배치 — 결정적(1클릭) 알고리즘.
 * @param {Array} tasks 할 일 보관함 항목
 * @param {Object} options { date, window:{start,end}, breaks:[{start,end}], existingBlocks:[] }
 * @returns {{blocks:Array, placed:Array, skipped:Array}}
 */
export function autoSchedule(tasks, options = {}) {
  const date = options.date;
  const window = options.window || { start: '09:00', end: '22:00' };
  const breaks = Array.isArray(options.breaks) ? options.breaks : [];
  const existing = (options.existingBlocks || []).filter((b) => b.date === date);

  const busy = existing.map((b) => ({ start: b.start, end: b.end })).concat(breaks);
  const ws = toMinutes(window.start);
  const we = toMinutes(window.end);
  // 5분 격자에 맞춰 창 시작을 올림
  const snappedStart = Number.isFinite(ws) ? Math.min(we, Math.ceil(ws / 5) * 5) : ws;
  const intervals = computeFreeIntervals(toHHMM(snappedStart), toHHMM(we), busy).map((i) => ({ ...i }));

  const candidates = [];
  const skipped = [];
  for (const t of tasks || []) {
    if (!t || t.done) continue;
    if (t.deadline && t.deadline < date) { skipped.push({ taskId: t.id, title: t.title, reason: 'expired' }); continue; }
    candidates.push(t);
  }
  const ordered = sortTasksForSchedule(candidates);

  const blocks = [];
  const placed = [];
  const seed = String(date || '').replace(/-/g, '');
  let idx = 0;
  for (const t of ordered) {
    const dur = Math.max(5, round5(Number(t.minutes) || 30));
    const slot = intervals.find((iv) => iv.end - iv.start >= dur);
    if (!slot) { skipped.push({ taskId: t.id, title: t.title, reason: 'no_space', minutes: dur }); continue; }
    const startMin = slot.start;
    const endMin = startMin + dur;
    slot.start = endMin;
    idx += 1;
    const block = {
      id: `auto-${seed}-${idx}-${String(t.id).replace(/[^a-zA-Z0-9]/g, '').slice(-6)}`,
      date,
      start: toHHMM(startMin),
      end: toHHMM(endMin),
      title: t.title,
      note: '',
      categoryId: t.categoryId,
      done: false,
      priority: t.priority || 2,
      taskId: t.id,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    blocks.push(block);
    placed.push({ taskId: t.id, blockId: block.id, title: t.title, date, start: block.start, end: block.end, minutes: dur });
  }
  // 남은 빈 구간 정리
  for (let i = intervals.length - 1; i >= 0; i--) if (intervals[i].end <= intervals[i].start) intervals.splice(i, 1);
  return { blocks, placed, skipped, remaining: intervals.map((iv) => ({ start: toHHMM(iv.start), end: toHHMM(iv.end) })) };
}

/** 반복 규칙이 fromKey..toKey(포함) 기간의 어떤 날짜에 해당하는지 */
export function expandRecurrence(rec, fromKey, toKey) {
  const out = [];
  if (!rec || toKey < fromKey) return out;
  const total = daysBetween(fromKey, toKey);
  for (let i = 0; i <= total; i++) {
    const k = addDays(fromKey, i);
    const wd = weekdayMon0(k); // 0=월..6=일
    const d = Number(k.slice(8, 10));
    let hit = false;
    switch (rec.rule) {
      case 'daily': hit = true; break;
      case 'weekdays': hit = wd <= 4; break;
      case 'weekends': hit = wd >= 5; break;
      case 'weekly': hit = wd === (Number(rec.weekday) || 0); break;
      case 'monthly': {
        const y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7));
        const target = Math.min(Number(rec.dayOfMonth) || 1, daysInMonth(y, m));
        hit = d === target;
        break;
      }
      default: hit = false;
    }
    if (hit) out.push(k);
  }
  return out;
}

/** 반복 규칙을 기간에 적용해 아직 없는 블록만 만든다 (중복 방지: recurrenceId + date) */
export function applyRecurrences(recurrences, existingBlocks, fromKey, toKey) {
  const have = new Set();
  for (const b of existingBlocks) if (b.recurrenceId) have.add(`${b.recurrenceId}|${b.date}`);
  const newBlocks = [];
  let skipped = 0;
  for (const rec of recurrences || []) {
    if (!rec || rec.active === false) continue;
    for (const k of expandRecurrence(rec, fromKey, toKey)) {
      const key = `${rec.id}|${k}`;
      if (have.has(key)) { skipped += 1; continue; }
      have.add(key);
      newBlocks.push({
        id: `rcr-${String(rec.id).slice(-6)}-${k.replace(/-/g, '')}`,
        date: k, start: rec.start, end: rec.end, title: rec.title, note: '',
        categoryId: rec.categoryId, done: false, recurrenceId: rec.id,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      });
    }
  }
  newBlocks.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  return { blocks: newBlocks, skipped };
}

// ───────────────────────── 통계 ─────────────────────────

export function inDates(item, dates) {
  return dates.includes(item.date);
}

export function completion(blocks, dates) {
  const list = blocks.filter((b) => dates.includes(b.date));
  const done = list.filter((b) => b.done).length;
  const total = list.length;
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0 };
}

export function minutesByCategory(blocks, dates, categories) {
  const map = new Map();
  for (const c of categories) map.set(c.id, 0);
  for (const b of blocks) {
    if (!dates.includes(b.date)) continue;
    const m = Math.max(0, toMinutes(b.end) - toMinutes(b.start));
    map.set(b.categoryId, (map.get(b.categoryId) || 0) + m);
  }
  return categories.map((c) => ({ id: c.id, name: c.name, color: c.color, minutes: map.get(c.id) || 0 }))
    .sort((a, b) => b.minutes - a.minutes);
}

export function focusMinutesFor(focusLogs, dates) {
  return (focusLogs || []).filter((f) => dates.includes(f.date)).reduce((s, f) => s + (Number(f.minutes) || 0), 0);
}

export function routineDone(routine, date) {
  return !!(routine && routine.log && routine.log[date]);
}

/** 오늘(또는 오늘 전날까지) 연속 달성 일수 */
export function routineStreak(routine, today) {
  if (!routine || !routine.log) return 0;
  let cur = routineDone(routine, today) ? today : addDays(today, -1);
  let count = 0;
  // 무한 루프 방지 상한 400일
  while (count < 400 && routineDone(routine, cur)) { count += 1; cur = addDays(cur, -1); }
  return count;
}

export function routineLast7(routine, today) {
  return Array.from({ length: 7 }, (_, i) => {
    const k = addDays(today, i - 6);
    return { date: k, done: routineDone(routine, k) };
  });
}

export function upsertBlock(blocks, block) {
  const i = blocks.findIndex((b) => b.id === block.id);
  if (i >= 0) blocks[i] = block; else blocks.push(block);
  return block;
}

export function nextMonthlyOccurrence(dayOfMonth, today) {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  const t = Math.min(dayOfMonth, daysInMonth(y, m));
  const thisMonth = `${y}-${String(m).padStart(2, '0')}-${String(t).padStart(2, '0')}`;
  if (thisMonth >= today) return thisMonth;
  const ny = m === 12 ? y + 1 : y, nm = m === 12 ? 1 : m + 1;
  const nt = Math.min(dayOfMonth, daysInMonth(ny, nm));
  return `${ny}-${String(nm).padStart(2, '0')}-${String(nt).padStart(2, '0')}`;
}

export { parseKey };
