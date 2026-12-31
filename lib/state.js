// lib/state.js — PLAN DESK 작업공간 상태 문서(JSONB) 기본값·정규화·검증
// 모든 계획 데이터(블록·할 일·루틴·반복·D-DAY·집중기록·월별계획·인강)는 하나의 JSON 문서로 저장된다.
import { DEFAULT_CATEGORIES, HEX_RE, PALETTE, PALETTE_HEX } from '../public/js/schedule-parser.js';

export const APP_NAME = 'plan-desk';
export const APP_VERSION = '1.1.0';
export { DEFAULT_CATEGORIES };

export const DEFAULT_SETTINGS = {
  theme: 'light',
  dayStart: '05:00',
  dayEnd: '24:00',
  autoDate: null,
  autoStart: '09:00',
  autoEnd: '22:00',
  breakEnabled: true,
  breakStart: '12:00',
  breakEnd: '13:00',
  pomodoroFocus: 25,
  pomodoroBreak: 5,
};

export function defaultState() {
  return {
    schema: 2,
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    blocks: [],
    tasks: [],
    routines: [],
    recurrences: [],
    ddays: [],
    focusLogs: [],
    monthlyPlans: [],
    courses: [],
    settings: { ...DEFAULT_SETTINGS },
  };
}

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;
const YM_RE = /^(\d{4})-(\d{2})$/;

export function isValidDateKey(k) {
  if (typeof k !== 'string') return false;
  const m = DATE_RE.exec(k);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function isValidMonthKey(k) {
  return typeof k === 'string' && YM_RE.test(k) && Number(k.slice(5, 7)) >= 1 && Number(k.slice(5, 7)) <= 12;
}

export function toMinutes(t) {
  if (t === '24:00') return 1440;
  if (typeof t !== 'string') return NaN;
  const m = TIME_RE.exec(t);
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function fromMinutes(min) {
  const m = Math.max(0, Math.min(1440, Math.round(min)));
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

function clampInt(v, lo, hi, dflt) {
  const n = Number(v);
  if (!Number.isFinite(n)) return dflt;
  return Math.max(lo, Math.min(hi, Math.round(n)));
}

function str(v, max = 120) {
  if (typeof v !== 'string') return '';
  return v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max);
}

function idOf(v, prefix, seen) {
  let id = typeof v === 'string' ? v.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) : '';
  if (!id || seen.has(id)) id = `${prefix}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-3)}`;
  seen.add(id);
  return id;
}

function timeOf(v, dflt) {
  if (v === '24:00') return '24:00';
  return TIME_RE.test(v) ? v : dflt;
}

function colorOf(v) {
  return typeof v === 'string' && HEX_RE.test(v) ? v : null;
}

function dayList(v) {
  const src = Array.isArray(v) ? v : [];
  const set = new Set();
  for (const d of src) {
    const n = Number(d);
    if (Number.isInteger(n) && n >= 0 && n <= 6) set.add(n);
  }
  return [...set].sort((a, b) => a - b);
}

const LIMITS = {
  blocks: 6000, tasks: 1500, routines: 300, recurrences: 300, ddays: 300,
  focusLogs: 8000, categories: 40, monthlyPlans: 800, courses: 200,
};

/**
 * 어떤 입력이 와도 앱이 안전하게 다룰 수 있는 상태 문서로 정규화한다.
 * 잘못된 항목은 조용히 버리고, 기본값을 채운 뒤, 정규화된 복사본을 돌려준다.
 * v1.0.0 문서(월별계획·인강·반복 확장 필드 없음)도 그대로 손실 없이 받아들인다.
 */
export function normalizeState(input) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out = defaultState();

  // 분류
  const catSeen = new Set();
  const parsedCats = [];
  if (Array.isArray(src.categories)) {
    for (const c of src.categories) {
      if (!c || typeof c !== 'object') continue;
      if (parsedCats.length >= LIMITS.categories) break;
      const id = idOf(c.id, 'cat', catSeen);
      const color = HEX_RE.test(c.color || '') ? c.color : '#8A8A85';
      parsedCats.push({ id, name: str(c.name, 24) || '분류', color });
    }
  }
  out.categories = parsedCats.length ? parsedCats : DEFAULT_CATEGORIES.map((c) => ({ ...c }));
  const catIds = new Set(out.categories.map((c) => c.id));
  const catFill = (v) => (catIds.has(v) ? v : out.categories[out.categories.length - 1].id);

  // 블록
  const blockSeen = new Set();
  if (Array.isArray(src.blocks)) {
    for (const b of src.blocks) {
      if (!b || typeof b !== 'object') continue;
      if (out.blocks.length >= LIMITS.blocks) break;
      if (!isValidDateKey(b.date)) continue;
      const start = timeOf(b.start, null);
      if (!start || start === '24:00') continue;
      const end = timeOf(b.end, null);
      if (!end) continue;
      const s = toMinutes(start), e = toMinutes(end);
      if (!(e > s)) continue;
      const id = idOf(b.id, 'blk', blockSeen);
      const block = {
        id,
        date: b.date,
        start: fromMinutes(s),
        end: fromMinutes(e),
        title: str(b.title, 120) || '제목 없는 일정',
        note: str(b.note, 400),
        categoryId: catFill(b.categoryId),
        done: !!b.done,
        createdAt: str(b.createdAt, 40) || new Date().toISOString(),
        updatedAt: str(b.updatedAt, 40) || new Date().toISOString(),
      };
      const color = colorOf(b.color);
      if (color) block.color = color;
      if (typeof b.recurrenceId === 'string' && b.recurrenceId) block.recurrenceId = str(b.recurrenceId, 48);
      if (typeof b.taskId === 'string' && b.taskId) block.taskId = str(b.taskId, 48);
      if (typeof b.courseId === 'string' && b.courseId) {
        block.courseId = str(b.courseId, 48);
        if (b.lectureNo !== undefined) {
          const n = clampInt(b.lectureNo, 1, 999, 0);
          if (n) block.lectureNo = n;
        }
      }
      if (b.priority === 1 || b.priority === 2 || b.priority === 3) block.priority = b.priority;
      out.blocks.push(block);
    }
  }

  // 할 일 보관함
  const taskSeen = new Set();
  if (Array.isArray(src.tasks)) {
    for (const t of src.tasks) {
      if (!t || typeof t !== 'object') continue;
      if (out.tasks.length >= LIMITS.tasks) break;
      out.tasks.push({
        id: idOf(t.id, 'tsk', taskSeen),
        title: str(t.title, 120) || '할 일',
        minutes: clampInt(t.minutes, 5, 600, 30),
        priority: clampInt(t.priority, 1, 3, 2),
        categoryId: catFill(t.categoryId),
        deadline: isValidDateKey(t.deadline) ? t.deadline : null,
        done: !!t.done,
        createdAt: str(t.createdAt, 40) || new Date().toISOString(),
      });
    }
  }

  // 루틴 · 습관
  const routineSeen = new Set();
  if (Array.isArray(src.routines)) {
    for (const r of src.routines) {
      if (!r || typeof r !== 'object') continue;
      if (out.routines.length >= LIMITS.routines) break;
      const log = {};
      if (r.log && typeof r.log === 'object') {
        for (const k of Object.keys(r.log)) if (isValidDateKey(k) && r.log[k]) log[k] = true;
      }
      out.routines.push({
        id: idOf(r.id, 'rtn', routineSeen),
        name: str(r.name, 60) || '루틴',
        createdAt: str(r.createdAt, 40) || new Date().toISOString(),
        log,
      });
    }
  }

  // 반복 일정 규칙 (v1.1: 간격 · 요일 다중 · 종료 조건 · 예외 날짜)
  const recSeen = new Set();
  const RULES = new Set(['daily', 'weekdays', 'weekends', 'weekly', 'monthly']);
  if (Array.isArray(src.recurrences)) {
    for (const r of src.recurrences) {
      if (!r || typeof r !== 'object') continue;
      if (out.recurrences.length >= LIMITS.recurrences) break;
      if (!RULES.has(r.rule)) continue;
      const start = timeOf(r.start, null);
      const end = timeOf(r.end, null);
      if (!start || start === '24:00' || !end) continue;
      if (!(toMinutes(end) > toMinutes(start))) continue;
      const rec = {
        id: idOf(r.id, 'rec', recSeen),
        title: str(r.title, 120) || '반복 일정',
        rule: r.rule,
        interval: clampInt(r.interval, 1, 99, 1),
        start: fromMinutes(toMinutes(start)),
        end: fromMinutes(toMinutes(end)),
        categoryId: catFill(r.categoryId),
        active: r.active !== false,
        createdAt: str(r.createdAt, 40) || new Date().toISOString(),
      };
      const color = colorOf(r.color);
      if (color) rec.color = color;
      if (r.rule === 'weekly') {
        let days = dayList(r.weekdays);
        if (!days.length) days = [clampInt(r.weekday, 0, 6, 0)];
        rec.weekdays = days;
        rec.weekday = days[0];
      }
      if (r.rule === 'monthly') rec.dayOfMonth = clampInt(r.dayOfMonth, 1, 31, 1);
      if (isValidDateKey(r.startDate)) rec.startDate = r.startDate;
      if (isValidDateKey(r.endDate)) rec.endDate = r.endDate;
      if (r.count !== undefined && r.count !== null) {
        const c = clampInt(r.count, 1, 999, 0);
        if (c) rec.count = c;
      }
      if (Array.isArray(r.exceptions)) {
        let ex = r.exceptions.filter((k) => isValidDateKey(k));
        ex = [...new Set(ex)].sort().slice(0, 400);
        if (ex.length) rec.exceptions = ex;
      }
      out.recurrences.push(rec);
    }
  }

  // D-DAY
  const ddaySeen = new Set();
  if (Array.isArray(src.ddays)) {
    for (const d of src.ddays) {
      if (!d || typeof d !== 'object') continue;
      if (out.ddays.length >= LIMITS.ddays) break;
      if (!isValidDateKey(d.date)) continue;
      out.ddays.push({
        id: idOf(d.id, 'ddy', ddaySeen),
        title: str(d.title, 60) || 'D-DAY',
        date: d.date,
        note: str(d.note, 160),
      });
    }
  }

  // 집중 기록
  const focusSeen = new Set();
  if (Array.isArray(src.focusLogs)) {
    for (const f of src.focusLogs.slice(-LIMITS.focusLogs)) {
      if (!f || typeof f !== 'object') continue;
      if (!isValidDateKey(f.date)) continue;
      const item = {
        id: idOf(f.id, 'fcs', focusSeen),
        date: f.date,
        minutes: clampInt(f.minutes, 1, 600, 25),
        label: str(f.label, 80) || '집중',
        at: str(f.at, 40) || new Date().toISOString(),
      };
      if (typeof f.blockId === 'string' && f.blockId) item.blockId = str(f.blockId, 48);
      out.focusLogs.push(item);
    }
  }

  // 월별 계획 · 목표
  const planSeen = new Set();
  if (Array.isArray(src.monthlyPlans)) {
    for (const p of src.monthlyPlans) {
      if (!p || typeof p !== 'object') continue;
      if (out.monthlyPlans.length >= LIMITS.monthlyPlans) break;
      const isGoal = p.kind === 'goal' || p.day === null || p.day === undefined || p.day === '';
      let day = null, endDay = null;
      if (!isGoal) {
        day = clampInt(p.day, 1, 31, 0);
        if (!day) continue;
        if (p.endDay !== null && p.endDay !== undefined && p.endDay !== '') {
          const e = clampInt(p.endDay, 1, 31, 0);
          if (e && e > day) endDay = e;
        }
      }
      let month = isValidMonthKey(p.month) ? p.month : null;
      if (!month) {
        if (p.recurring) month = '2000-01';
        else continue;
      }
      const plan = {
        id: idOf(p.id, 'mpl', planSeen),
        month,
        day,
        endDay,
        recurring: !!p.recurring && !isGoal,
        kind: isGoal ? 'goal' : 'event',
        title: str(p.title, 140) || '월별 계획',
        categoryId: catFill(p.categoryId),
        done: !!p.done,
        createdAt: str(p.createdAt, 40) || new Date().toISOString(),
        updatedAt: str(p.updatedAt, 40) || new Date().toISOString(),
      };
      const color = colorOf(p.color);
      if (color) plan.color = color;
      out.monthlyPlans.push(plan);
    }
  }

  // 인강 시간표 (강좌)
  const courseSeen = new Set();
  if (Array.isArray(src.courses)) {
    for (const c of src.courses) {
      if (!c || typeof c !== 'object') continue;
      if (out.courses.length >= LIMITS.courses) break;
      const totalLectures = clampInt(c.totalLectures, 1, 300, 0);
      if (!totalLectures) continue;
      const startDate = isValidDateKey(c.startDate) ? c.startDate : new Date().toISOString().slice(0, 10);
      const startTime = timeOf(c.startTime, null);
      const course = {
        id: idOf(c.id, 'crs', courseSeen),
        title: str(c.title, 100) || '인강',
        instructor: str(c.instructor, 60),
        categoryId: catFill(c.categoryId),
        color: colorOf(c.color) || PALETTE[0].hex,
        totalLectures,
        minutes: clampInt(c.minutes, 5, 600, 50),
        url: str(c.url, 500),
        weekdays: dayList(c.weekdays).length ? dayList(c.weekdays) : [0, 1, 2, 3, 4, 5, 6],
        startTime: startTime && startTime !== '24:00' ? startTime : '20:00',
        startDate,
        perDay: Number(c.perDay) === 2 ? 2 : 1,
        createdAt: str(c.createdAt, 40) || new Date().toISOString(),
        updatedAt: str(c.updatedAt, 40) || new Date().toISOString(),
      };
      if (Array.isArray(c.lectures)) {
        const seenNo = new Set();
        const list = [];
        for (const l of c.lectures) {
          if (!l || typeof l !== 'object') continue;
          const no = clampInt(l.no, 1, 300, 0);
          if (!no || no > totalLectures || seenNo.has(no)) continue;
          seenNo.add(no);
          const item = { no, title: str(l.title, 80) };
          if (l.minutes !== undefined && l.minutes !== null) {
            const m = clampInt(l.minutes, 5, 600, 0);
            if (m) item.minutes = m;
          }
          list.push(item);
        }
        list.sort((a, b) => a.no - b.no);
        if (list.length) course.lectures = list.slice(0, 300);
      }
      out.courses.push(course);
    }
  }

  // 설정
  const s = src.settings && typeof src.settings === 'object' ? src.settings : {};
  out.settings = {
    theme: s.theme === 'dark' ? 'dark' : 'light',
    dayStart: timeOf(s.dayStart, DEFAULT_SETTINGS.dayStart) === '24:00' ? DEFAULT_SETTINGS.dayStart : timeOf(s.dayStart, DEFAULT_SETTINGS.dayStart),
    dayEnd: timeOf(s.dayEnd, DEFAULT_SETTINGS.dayEnd),
    autoDate: isValidDateKey(s.autoDate) ? s.autoDate : null,
    autoStart: timeOf(s.autoStart, DEFAULT_SETTINGS.autoStart) === '24:00' ? DEFAULT_SETTINGS.autoStart : timeOf(s.autoStart, DEFAULT_SETTINGS.autoStart),
    autoEnd: timeOf(s.autoEnd, DEFAULT_SETTINGS.autoEnd),
    breakEnabled: s.breakEnabled !== false,
    breakStart: timeOf(s.breakStart, DEFAULT_SETTINGS.breakStart) === '24:00' ? DEFAULT_SETTINGS.breakStart : timeOf(s.breakStart, DEFAULT_SETTINGS.breakStart),
    breakEnd: timeOf(s.breakEnd, DEFAULT_SETTINGS.breakEnd),
    pomodoroFocus: clampInt(s.pomodoroFocus, 5, 180, 25),
    pomodoroBreak: clampInt(s.pomodoroBreak, 1, 60, 5),
  };
  if (toMinutes(out.settings.dayEnd) <= toMinutes(out.settings.dayStart)) out.settings.dayEnd = '24:00';
  if (toMinutes(out.settings.autoEnd) <= toMinutes(out.settings.autoStart)) out.settings.autoEnd = '22:00';
  if (toMinutes(out.settings.breakEnd) <= toMinutes(out.settings.breakStart)) { out.settings.breakStart = '12:00'; out.settings.breakEnd = '13:00'; }

  return out;
}

export { PALETTE, PALETTE_HEX };
