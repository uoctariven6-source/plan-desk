// core/dates.js — 날짜·시간 순수 유틸 (서버 테스트와 브라우저가 함께 사용)

export const WEEKDAY_KO = ['월', '화', '수', '목', '금', '토', '일'];
export const WEEKDAY_EN = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export const pad2 = (n) => String(n).padStart(2, '0');

export function dateKey(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseKey(k) {
  const [y, m, d] = String(k).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function isValidKey(k) {
  return /^\d{4}-\d{2}-\d{2}$/.test(String(k));
}

export function todayKey(now = new Date()) {
  return dateKey(now);
}

export function addDays(k, n) {
  const d = parseKey(k);
  d.setDate(d.getDate() + n);
  return dateKey(d);
}

/** 0 = 월요일 ... 6 = 일요일 */
export function weekdayMon0(k) {
  return (parseKey(k).getDay() + 6) % 7;
}

export function weekStart(k) {
  return addDays(k, -weekdayMon0(k));
}

export function weekDates(k) {
  const s = weekStart(k);
  return Array.from({ length: 7 }, (_, i) => addDays(s, i));
}

export function daysInMonth(year, month) {
  return new Date(year, month, 0).getDate();
}

/** 월간 캘린더 행렬: 월요일 시작, 5~6주 */
export function monthMatrix(year, month) {
  const first = `${year}-${pad2(month)}-01`;
  const start = weekStart(first);
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const lastRow = cells.slice(35);
  if (lastRow.every((k) => Number(k.slice(5, 7)) !== month)) cells.length = 35;
  return cells;
}

export function daysBetween(a, b) {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
}

export function ddayLabel(target, today) {
  const n = daysBetween(today, target);
  if (n === 0) return 'D-DAY';
  return n > 0 ? `D-${n}` : `D+${-n}`;
}

export function toMinutes(hhmm) {
  if (hhmm === '24:00') return 1440;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || ''));
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

export function toHHMM(min) {
  const m = Math.max(0, Math.min(1440, Math.round(min)));
  return `${pad2(Math.floor(m / 60))}:${pad2(m % 60)}`;
}

export function formatAmPm(hhmm) {
  const m = toMinutes(hhmm);
  if (!Number.isFinite(m)) return hhmm;
  const h24 = Math.floor(m / 60), mm = m % 60;
  const am = h24 < 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${am ? '오전' : '오후'} ${h12}:${pad2(mm)}`;
}

export function formatKoreanDate(k, opts = {}) {
  const d = parseKey(k);
  const w = WEEKDAY_KO[weekdayMon0(k)];
  if (opts.short) return `${d.getMonth() + 1}월 ${d.getDate()}일 (${w})`;
  return `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일 ${w}요일`;
}

export function formatDuration(min) {
  const m = Math.round(Number(min) || 0);
  if (m < 60) return `${m}분`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h}시간 ${r}분` : `${h}시간`;
}

export function relativeDayLabel(k, today) {
  const n = daysBetween(today, k);
  if (n === 0) return '오늘';
  if (n === 1) return '내일';
  if (n === -1) return '어제';
  return formatKoreanDate(k, { short: true });
}

export function monthLabel(year, month) {
  return `${year}년 ${month}월`;
}

export function timeRangeLabel(start, end) {
  return `${start} – ${end}`;
}
