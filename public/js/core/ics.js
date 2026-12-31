// core/ics.js — .ics 캘린더 파일 생성 (RFC 5545 부분집합, Asia/Seoul)
import { toMinutes, addDays } from './dates.js';

function esc(text) {
  return String(text || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

function fold(line) {
  // 75 옥텟 근사: 74자마다 접기
  if (line.length <= 74) return line;
  let out = line.slice(0, 74);
  let rest = line.slice(74);
  while (rest.length > 0) { out += '\r\n ' + rest.slice(0, 73); rest = rest.slice(73); }
  return out;
}

function stampUTC(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}Z`;
}

function localStamp(date, minutes) {
  if (minutes >= 1440) {
    const d = addDays(date, 1);
    return `${d.replace(/-/g, '')}T000000`;
  }
  const p = (n) => String(n).padStart(2, '0');
  return `${date.replace(/-/g, '')}T${p(Math.floor(minutes / 60))}${p(minutes % 60)}00`;
}

export function buildICS(blocks, categories = [], opts = {}) {
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const now = opts.now || new Date();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//PLAN DESK//plan-desk 1.0.0//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${esc(opts.calendarName || 'PLAN DESK')}`,
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Seoul',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0900',
    'TZOFFSETTO:+0900',
    'TZNAME:KST',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];
  const sorted = blocks.slice().sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  for (const b of sorted) {
    const s = toMinutes(b.start), e = toMinutes(b.end);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    lines.push('BEGIN:VEVENT');
    lines.push(fold(`UID:${b.id}@plandesk`));
    lines.push(`DTSTAMP:${stampUTC(now)}`);
    lines.push(`DTSTART;TZID=Asia/Seoul:${localStamp(b.date, s)}`);
    lines.push(`DTEND;TZID=Asia/Seoul:${localStamp(b.date, e)}`);
    lines.push(fold(`SUMMARY:${esc(b.title)}${b.done ? ' (완료)' : ''}`));
    const desc = [b.note, catName.get(b.categoryId) ? `분류: ${catName.get(b.categoryId)}` : ''].filter(Boolean).join('\n');
    if (desc) lines.push(fold(`DESCRIPTION:${esc(desc)}`));
    if (catName.get(b.categoryId)) lines.push(fold(`CATEGORIES:${esc(catName.get(b.categoryId))}`));
    lines.push(`STATUS:${b.done ? 'CONFIRMED' : 'TENTATIVE'}`);
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
