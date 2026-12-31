// core/scheduler.js — 스마트 자동 배치 · 반복 일정 확장 · 통계 (순수 함수, 서버/브라우저 공용)
import { toMinutes, toHHMM, addDays, weekdayMon0, daysBetween, daysInMonth, parseKey, weekStart } from './dates.js';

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

/**
 * 반복 규칙이 fromKey..toKey(포함) 기간의 어떤 날짜에 해당하는지 (v1.1 확장).
 * 지원: interval(간격) · weekdays(요일 다중) · startDate(기준일) · endDate(종료 날짜) · count(총 횟수) · exceptions(건너뛰기)
 */
export function expandRecurrence(rec, fromKey, toKey) {
  const out = [];
  if (!rec || toKey < fromKey) return out;
  const interval = Math.max(1, Math.min(99, Math.round(Number(rec.interval) || 1)));
  const anchor = (typeof rec.startDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.startDate))
    ? rec.startDate
    : (typeof rec.createdAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rec.createdAt) ? rec.createdAt.slice(0, 10) : fromKey);
  if (anchor > toKey) return out;
  const endDate = typeof rec.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(rec.endDate) ? rec.endDate : null;
  const count = Number.isFinite(Number(rec.count)) && Number(rec.count) > 0 ? Math.round(Number(rec.count)) : null;
  const exceptions = new Set(Array.isArray(rec.exceptions) ? rec.exceptions : []);
  const anchorWeek = weekStart(anchor);
  const anchorY = Number(anchor.slice(0, 4)), anchorM = Number(anchor.slice(5, 7));
  const weeklyDays = Array.isArray(rec.weekdays) && rec.weekdays.length
    ? rec.weekdays.map(Number)
    : [Number.isFinite(Number(rec.weekday)) ? Number(rec.weekday) : 0];
  const total = Math.min(daysBetween(anchor, toKey), 3660);
  let occurrences = 0;
  for (let i = 0; i <= total; i++) {
    const k = addDays(anchor, i);
    if (endDate && k > endDate) break;
    const wd = weekdayMon0(k); // 0=월..6=일
    let hit = false;
    switch (rec.rule) {
      case 'daily':
        hit = i % interval === 0;
        break;
      case 'weekdays':
      case 'weekends':
      case 'weekly': {
        const weekIdx = Math.floor(daysBetween(anchorWeek, weekStart(k)) / 7);
        if (weekIdx >= 0 && weekIdx % interval === 0) {
          if (rec.rule === 'weekdays') hit = wd <= 4;
          else if (rec.rule === 'weekends') hit = wd >= 5;
          else hit = weeklyDays.includes(wd);
        }
        break;
      }
      case 'monthly': {
        const y = Number(k.slice(0, 4)), m = Number(k.slice(5, 7));
        const mdiff = (y - anchorY) * 12 + (m - anchorM);
        if (mdiff >= 0 && mdiff % interval === 0) {
          const target = Math.min(Math.max(1, Number(rec.dayOfMonth) || 1), daysInMonth(y, m));
          hit = Number(k.slice(8, 10)) === target;
        }
        break;
      }
      default: hit = false;
    }
    if (!hit) continue;
    if (exceptions.has(k)) continue;
    if (count !== null) {
      if (occurrences >= count) break;
      occurrences += 1;
    }
    if (k >= fromKey) out.push(k);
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
      const nb = {
        id: `rcr-${String(rec.id).slice(-6)}-${k.replace(/-/g, '')}`,
        date: k, start: rec.start, end: rec.end, title: rec.title, note: '',
        categoryId: rec.categoryId, done: false, recurrenceId: rec.id,
        createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      };
      if (typeof rec.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(rec.color)) nb.color = rec.color;
      newBlocks.push(nb);
    }
  }
  newBlocks.sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  return { blocks: newBlocks, skipped };
}

// ───────────────────────── 인강 시간표 (강좌 → 강의 블록) ─────────────────────────

/** 강좌의 블록 목록 (강의 번호 순) */
export function courseBlocks(course, blocks) {
  return (blocks || []).filter((b) => b.courseId === course.id && b.lectureNo)
    .sort((a, b) => (a.lectureNo || 0) - (b.lectureNo || 0) || a.date.localeCompare(b.date));
}

/** 진도율: 완료(done) 표시된 고유 강의 수 / 총 강수 */
export function courseProgress(course, blocks) {
  const doneSet = new Set();
  for (const b of blocks || []) {
    if (b.courseId === course.id && b.done && b.lectureNo) doneSet.add(b.lectureNo);
  }
  const total = Math.max(0, Number(course.totalLectures) || 0);
  const done = Math.min(total, doneSet.size);
  const pct = total ? Math.round((done / total) * 100) : 0;
  return { done, total, pct };
}

/**
 * 강좌의 1..N강을 수강 요일 · 시작 시간 · 시작 날짜 · 하루 1/2강 전략에 따라 블록으로 만든다.
 * 이미 배치된 회차(같은 courseId + lectureNo)는 다시 만들지 않는다(완료 상태 보존).
 * @returns {{blocks:Array, placed:number, remaining:number, lastDate:string|null}}
 */
export function scheduleCourse(course, existingBlocks = [], options = {}) {
  const maxDays = Math.max(1, Math.min(2000, Number(options.maxDays) || 400));
  const total = Math.max(0, Number(course.totalLectures) || 0);
  const have = new Set();
  for (const b of existingBlocks) {
    if (b && b.courseId === course.id && b.lectureNo) have.add(Number(b.lectureNo));
  }
  const lectureInfo = new Map();
  for (const l of course.lectures || []) lectureInfo.set(Number(l.no), l);
  const weekdays = new Set(Array.isArray(course.weekdays) && course.weekdays.length ? course.weekdays.map(Number) : [0, 1, 2, 3, 4, 5, 6]);
  const perDay = Number(course.perDay) === 2 ? 2 : 1;
  const startMin = toMinutes(course.startTime);
  if (!Number.isFinite(startMin) || startMin >= 1440) return { blocks: [], placed: 0, remaining: total, lastDate: null };
  const startDate = /^\d{4}-\d{2}-\d{2}$/.test(String(course.startDate || '')) ? course.startDate : new Date().toISOString().slice(0, 10);
  const baseDur = Math.max(5, Math.round(Number(course.minutes) || 50));
  const idBase = `crs-${String(course.id).replace(/[^a-zA-Z0-9]/g, '').slice(-10)}`;
  const blocks = [];
  let n = 1;
  let day = startDate;
  let lastDate = null;
  const now = new Date().toISOString();
  for (let guard = 0; guard < maxDays && n <= total; guard++) {
    if (weekdays.has(weekdayMon0(day))) {
      let cursor = startMin;
      for (let slot = 0; slot < perDay && n <= total; slot++) {
        const info = lectureInfo.get(n);
        const dur = Math.max(5, Math.round(Number(info && info.minutes) || baseDur));
        const s = cursor;
        const e = s + dur;
        if (e > 1440) break; // 이 날은 자리가 부족해 다음 수강일로
        cursor = e;
        if (!have.has(n)) {
          const title = info && info.title ? `${n}강 ${info.title}` : `${course.title} ${n}강`;
          const nb = {
            id: `${idBase}-${String(n).padStart(3, '0')}`,
            date: day, start: toHHMM(s), end: toHHMM(e), title: title.slice(0, 120), note: '',
            categoryId: course.categoryId, color: course.color, done: false,
            courseId: course.id, lectureNo: n, createdAt: now, updatedAt: now,
          };
          blocks.push(nb);
          lastDate = day;
        }
        n += 1;
      }
    }
    day = addDays(day, 1);
  }
  return { blocks, placed: blocks.length, remaining: Math.max(0, total - (n - 1)), lastDate };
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
