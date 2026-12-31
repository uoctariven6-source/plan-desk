// schedule-parser.js — 자연어 일과 · 월별 계획 · 인강 목록 파서 + 색상 팔레트 (순수 모듈, 서버 테스트/브라우저 공용)
import { toMinutes, toHHMM, daysInMonth, pad2, weekdayMon0 } from './core/dates.js';

// ───────────────────────── 8색 건축적 팔레트 (저채도 럭셔리 · 네온 없음) ─────────────────────────
export const PALETTE = [
  { key: 'slate', name: '슬레이트 블루', hex: '#4C6584' },
  { key: 'sage', name: '세이지 올리브', hex: '#6E7B52' },
  { key: 'ochre', name: '웜 오커', hex: '#A9793B' },
  { key: 'terracotta', name: '테라코타', hex: '#A65A48' },
  { key: 'plum', name: '딥 플럼', hex: '#7A4A66' },
  { key: 'teal', name: '스틸 틸', hex: '#3F7377' },
  { key: 'charcoal', name: '차콜', hex: '#4A4A46' },
  { key: 'stone', name: '웜 스톤', hex: '#8C7F6B' },
];

export const PALETTE_HEX = PALETTE.map((p) => p.hex);
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function paletteByKey(key) { return PALETTE.find((p) => p.key === key) || null; }
export function paletteByHex(hex) {
  const h = String(hex || '').toLowerCase();
  return PALETTE.find((p) => p.hex.toLowerCase() === h) || null;
}
export function paletteName(hex) {
  const p = paletteByHex(hex);
  return p ? p.name : '직접 색';
}
/** 블록의 실제 표시 색: 블록 개별 색 → 분류 색 → 스톤 */
export function blockColor(block, cat) {
  if (block && typeof block.color === 'string' && HEX_RE.test(block.color)) return block.color;
  if (cat && typeof cat.color === 'string' && HEX_RE.test(cat.color)) return cat.color;
  return PALETTE[7].hex;
}

// ───────────────────────── 기본 분류 (팔레트와 1:1) ─────────────────────────
export const DEFAULT_CATEGORIES = [
  { id: 'cat-study', name: '학업', color: '#4C6584' },       // 슬레이트 블루
  { id: 'cat-focus', name: '집중', color: '#7A4A66' },       // 딥 플럼
  { id: 'cat-health', name: '건강', color: '#6E7B52' },      // 세이지 올리브
  { id: 'cat-personal', name: '개인', color: '#A65A48' },    // 테라코타
  { id: 'cat-life', name: '일상 · 휴식', color: '#A9793B' }, // 웜 오커
  { id: 'cat-work', name: '업무', color: '#3F7377' },        // 스틸 틸
  { id: 'cat-other', name: '기타', color: '#8C7F6B' },       // 웜 스톤
];

export function defaultCategoryById(id) {
  return DEFAULT_CATEGORIES.find((c) => c.id === id) || null;
}
export function categoryName(id) {
  const c = defaultCategoryById(id);
  return c ? c.name : '기타';
}
export function categoryColor(id) {
  const c = defaultCategoryById(id);
  return c ? c.color : PALETTE[7].hex;
}

// ───────────────────────── 키워드 → 분류 자동 매칭 ─────────────────────────
export const CATEGORY_KEYWORDS = [
  ['cat-focus', ['집중', '딥워크', '몰입', '포모도로', '오답', '복습', '점검', '회고', '주간 계획', '주간계획', '계획 세우기', '다음 주 계획', '마무리 정리', '정리 노트', '실전 연습']],
  ['cat-health', ['운동', '헬스', '러닝', '조깅', '산책', '스트레칭', '요가', '필라테스', '수영', '자전거', '등산', '축구', '농구', '배드민턴', '클라이밍', '근력', '유산소', '웨이트', '테니스', '골프', '복싱', '산책']],
  ['cat-study', ['공부', '수학', '영어', '국어', '과학', '물리', '화학', '생물', '지구과학', '사회', '역사', '한국사', '학원', '강의', '인강', '기출', '모의고사', '모의평가', '시험', '단어', '독해', '듣기', '문법', '과외', '숙제', '수업', '학교', '탐구', '문제', '기하', '미적분', '확률', '통계', '논술', '면접', '수능', '내신', '중간고사', '기말고사', '오리엔테이션', '접수', '상담', '특강']],
  ['cat-work', ['업무', '회의', '미팅', '개발', '작업', '프로젝트', '보고서', '발표', '이메일', '메일', '출근', '퇴근', '야근', '클라이언트', '디자인', '기획', '리서치', '코드', '배포', '마케팅', '영업', '계약', '문서']],
  ['cat-personal', ['독서', '취미', '약속', '가족', '친구', '데이트', '영화', '음악', '게임', '그림', '드로잉', '여행', '쇼핑', '외출', '카페', '일기', '편지', '반려견', '베이킹', '요리', '사진', '전시', '공연', '모임', '생일', '선물']],
  ['cat-life', ['식사', '아침', '점심', '저녁', '밥', '기상', '취침', '수면', '잠', '휴식', '쉬기', '낮잠', '정리', '청소', '빨래', '설거지', '샤워', '양치', '준비', '등교', '하원', '장보기', '마트', '커피', '브런치', '간식', '유튜브', '휴게', '출근 준비']],
];

/** 제목에서 가장 잘 맞는 분류 id를 고른다 (키워드 우선순위 순) */
export function detectCategory(title) {
  const t = String(title || '').toLowerCase();
  for (const [catId, keys] of CATEGORY_KEYWORDS) {
    for (const k of keys) if (t.includes(k)) return catId;
  }
  return 'cat-other';
}

// ───────────────────────── 시간 토큰 파서 ─────────────────────────
const MER_RE = /^(오전|오후|am|pm)\s*/i;
const HM_RE = /^(\d{1,2})\s*:\s*(\d{2})$/;
const HSI_RE = /^(\d{1,2})\s*시(?:\s*(\d{1,2})\s*분|\s*(반))?$/;

/**
 * "07:00", "9시", "오후 2시", "3시 반", "20시 30분" 같은 시간 토큰 하나를 분으로 바꾼다.
 * @returns {{mins:number, meridiem:'am'|'pm'|null, hadMeridiem:boolean, hour:number}|null}
 */
export function parseTimeToken(raw) {
  let s = String(raw || '').trim();
  if (!s) return null;
  let meridiem = null;
  const mer = MER_RE.exec(s);
  if (mer) {
    const m = mer[1].toLowerCase();
    meridiem = (m === '오전' || m === 'am') ? 'am' : 'pm';
    s = s.slice(mer[0].length).trim();
  }
  let h = NaN, mm = NaN;
  let m = HM_RE.exec(s);
  if (m) { h = Number(m[1]); mm = Number(m[2]); }
  else {
    m = HSI_RE.exec(s);
    if (!m) return null;
    h = Number(m[1]);
    mm = m[2] !== undefined ? Number(m[2]) : m[3] === '반' ? 30 : 0;
  }
  if (!Number.isFinite(h) || !Number.isFinite(mm)) return null;
  if (mm < 0 || mm > 59) return null;
  if (h > 24) return null;
  const hour = h;
  if (meridiem === 'am') h = h === 12 ? 0 : h;
  else if (meridiem === 'pm') h = h < 12 ? h + 12 : h;
  if (h === 24 && mm > 0) return null;
  if (h > 24) return null;
  return { mins: h * 60 + mm, meridiem, hadMeridiem: !!meridiem, hour };
}

// 시간 범위 토큰 정규식 (오전/오후 포함)
const TIME_SRC = '(?:(?:오전|오후)\\s*)?(?:\\d{1,2}\\s*:\\s*\\d{2}|\\d{1,2}\\s*시(?:\\s*\\d{1,2}\\s*분|\\s*반)?)';
const RANGE_RE = new RegExp(`^\\s*(${TIME_SRC})\\s*(?:~|～|-|–|—|부터)\\s*(${TIME_SRC})\\s*[:：]?\\s*(.+?)\\s*$`);

/** "오전 9시-11시 수학" 같은 한 줄에서 시간 범위 + 제목을 뽑는다 */
export function parseTimeRange(text) {
  const r = RANGE_RE.exec(String(text || ''));
  if (!r) return null;
  const a = parseTimeToken(r[1]);
  const b = parseTimeToken(r[2]);
  if (!a || !b) return null;
  let start = a.mins;
  let end = b.mins;
  // 끝 시간이 오전/오후 표시가 없고 시작 시간의 표기를 물려받는 경우 (예: 오전 9시-11시, 오후 2시~3시 반)
  if (!b.hadMeridiem && a.hadMeridiem) {
    let h = b.hour;
    if (a.meridiem === 'am') h = h === 12 ? 0 : h;
    else h = h < 12 ? h + 12 : h;
    end = h * 60 + (b.mins % 60);
    if (end <= start && a.meridiem === 'am' && b.hour < 12) end += 720;
  }
  if (start >= 1440) return { error: '시작 시간은 24:00보다 빨라야 합니다' };
  if (end > 1440) return { error: '종료 시간은 24:00을 넘을 수 없습니다' };
  if (end <= start) return { error: '종료 시간이 시작 시간보다 빨라요' };
  const title = r[3].replace(/\s+/g, ' ').trim();
  if (!title) return { error: '할 일 이름을 시간 뒤에 적어 주세요' };
  return { start: toHHMM(start), end: toHHMM(end), startMin: start, endMin: end, title };
}

// ───────────────────────── 요일 접두어 ─────────────────────────
const DAY_CHARS = '월화수목금토일';
const DAY_INDEX = { 월: 0, 화: 1, 수: 2, 목: 3, 금: 4, 토: 5, 일: 6 };

/**
 * 줄 앞의 요일 지정(매일 · 평일 · 주말 · 월수금 · 화목 · 월~금 · 매주 월수금 …)을 떼어 낸다.
 * 남은 문자열이 시간으로 시작할 때만 접두어로 인정한다.
 */
export function splitDayPrefix(line) {
  let s = String(line || '').trim();
  let matched = false;
  let days = null;

  // "매주" 는 뒤의 요일 지정과 함께 쓴다
  let weeklyWord = false;
  if (/^매주\s+/.test(s)) { weeklyWord = true; s = s.replace(/^매주\s+/, ''); }

  let m = /^(매일)\s+/.exec(s);
  if (m) {
    days = [0, 1, 2, 3, 4, 5, 6]; matched = true; s = s.slice(m[0].length);
  }
  if (!matched) {
    m = /^(평일)\s+/.exec(s);
    if (m) { days = [0, 1, 2, 3, 4]; matched = true; s = s.slice(m[0].length); }
  }
  if (!matched) {
    m = /^(주말)\s+/.exec(s);
    if (m) { days = [5, 6]; matched = true; s = s.slice(m[0].length); }
  }
  if (!matched) {
    // 범위: 월~금, 월-금, 월~토
    m = new RegExp(`^([${DAY_CHARS}])\\s*(?:~|～|-|–|—)\\s*([${DAY_CHARS}])\\s+`).exec(s);
    if (m) {
      const a = DAY_INDEX[m[1]], b = DAY_INDEX[m[2]];
      if (b >= a) { days = Array.from({ length: b - a + 1 }, (_, i) => a + i); matched = true; s = s.slice(m[0].length); }
    }
  }
  if (!matched) {
    // 나열: 월수금, 월,수,금, 월·수·금
    m = new RegExp(`^([${DAY_CHARS}](?:\\s*[,·/]?\\s*[${DAY_CHARS}])*)\\s+`).exec(s);
    if (m) {
      const chars = m[1].replace(/[^월화수목금토일]/g, '');
      const uniq = [...new Set([...chars].map((c) => DAY_INDEX[c]))].sort((a, b) => a - b);
      if (uniq.length) { days = uniq; matched = true; s = s.slice(m[0].length); }
    }
  }
  if (matched || weeklyWord) {
    // 남은 부분이 시간으로 시작하지 않으면 요일 접두어가 아니라고 본다
    const rest = s.trim();
    if (!/^(오전|오후)?\s*\d/.test(rest)) return { days: null, rest: String(line || '').trim() };
    return { days: matched ? days : [0, 1, 2, 3, 4, 5, 6], rest };
  }
  return { days: null, rest: s };
}

export function daysLabel(days) {
  if (!days || !days.length) return '';
  if (days.length === 7) return '매일';
  if (days.length === 5 && days.every((d) => d <= 4)) return '평일';
  if (days.length === 2 && days[0] === 5 && days[1] === 6) return '주말';
  // 연속 구간이면 "월~금"
  const sorted = [...days].sort((a, b) => a - b);
  const consecutive = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
  if (consecutive && sorted.length >= 3) return `${'월화수목금토일'[sorted[0]]}~${'월화수목금토일'[sorted[sorted.length - 1]]}`;
  return sorted.map((d) => '월화수목금토일'[d]).join('·');
}

// ───────────────────────── 일과 텍스트 파서 ─────────────────────────
/**
 * 여러 줄의 한국어 일과 텍스트를 일정 목록으로 바꾼다.
 * @param {string} text
 * @param {{mode?:'daily'|'weekly'}} options
 * @returns {{items:Array, errors:Array}}
 */
export function parseScheduleText(text, options = {}) {
  const mode = options.mode === 'weekly' ? 'weekly' : 'daily';
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const items = [];
  const errors = [];

  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) return; // 주석 줄

    const { days, rest } = splitDayPrefix(trimmed);
    const range = parseTimeRange(rest);
    if (!range) {
      errors.push({ line: lineNo, raw: trimmed, message: '시간 형식을 찾지 못했습니다 (예: 09:00-10:30 수학)' });
      return;
    }
    if (range.error) {
      errors.push({ line: lineNo, raw: trimmed, message: range.error });
      return;
    }
    const categoryId = detectCategory(range.title);
    const itemDays = mode === 'weekly'
      ? (days && days.length ? days : [0, 1, 2, 3, 4, 5, 6])
      : null;
    items.push({
      line: lineNo,
      raw: trimmed,
      start: range.start,
      end: range.end,
      minutes: range.endMin - range.startMin,
      title: range.title,
      categoryId,
      color: categoryColor(categoryId),
      days: itemDays,
      daysText: mode === 'weekly' ? daysLabel(itemDays) : '',
    });
  });

  return { items, errors };
}

// ───────────────────────── 월별 계획 파서 ─────────────────────────
const GOAL_RE = /^목표\s*[:：\-–]\s*(.*)$/;
const RECUR_MONTH_RE = /^(?:매월|매달)\s*(\d{1,2})\s*일(?:\s*[:：\-]\s*|\s+)(.+)$/;
const RANGE_DAY_RE = /^(\d{1,2})\s*일?\s*(?:~|～|-|–|—)\s*(\d{1,2})\s*일(?:\s*[:：]\s*|\s+)(.+)$/;
const SINGLE_DAY_RE = /^(\d{1,2})\s*일(?:\s*[:：]\s*|\s+)(.+)$/;

/**
 * 월별 계획 한 줄을 해석한다.
 * - `15일 모의고사` / `10일-12일 가족 여행` / `매월 1일 목표 점검` / `목표: 수학 기출 1회독 끝내기`
 */
export function parseMonthlyLine(rawLine, options = {}) {
  const trimmed = String(rawLine || '').trim();
  if (!trimmed) return null;
  const y = Number(options.year), mo = Number(options.month);
  const maxDay = Number.isFinite(y) && Number.isFinite(mo) && mo >= 1 && mo <= 12 ? daysInMonth(y, mo) : 31;

  let m = GOAL_RE.exec(trimmed);
  if (m) {
    const title = m[1].replace(/\s+/g, ' ').trim();
    if (!title) return { error: '목표 내용을 적어 주세요' };
    const categoryId = detectCategory(title);
    return { kind: 'goal', title, day: null, endDay: null, recurring: false, categoryId, color: categoryColor(categoryId) };
  }

  let recurring = false;
  m = RECUR_MONTH_RE.exec(trimmed);
  if (m) recurring = true;
  if (!m) m = RANGE_DAY_RE.exec(trimmed);
  if (!m) m = SINGLE_DAY_RE.exec(trimmed);

  if (!m) return { error: '날짜(예: 15일 모의고사) 또는 목표: 로 시작해 주세요' };

  let day, endDay, title;
  if (recurring) {
    day = Number(m[1]); endDay = null; title = m[2];
  } else if (RANGE_DAY_RE.test(trimmed)) {
    day = Number(m[1]); endDay = Number(m[2]); title = m[3];
  } else {
    day = Number(m[1]); endDay = null; title = m[2];
  }
  title = String(title || '').replace(/\s+/g, ' ').trim();
  if (!title) return { error: '계획 내용을 날짜 뒤에 적어 주세요' };
  if (!Number.isFinite(day) || day < 1 || day > maxDay) return { error: `날짜는 1일부터 ${maxDay}일 사이여야 합니다` };
  if (endDay !== null) {
    if (!Number.isFinite(endDay) || endDay < 1 || endDay > maxDay) return { error: `날짜는 1일부터 ${maxDay}일 사이여야 합니다` };
    if (endDay < day) return { error: '끝나는 날이 시작하는 날보다 빨라요' };
    if (endDay === day) endDay = null;
  }
  const categoryId = detectCategory(title);
  return {
    kind: 'event', title, day, endDay, recurring,
    categoryId, color: categoryColor(categoryId),
  };
}

export function parseMonthlyText(text, options = {}) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const items = [];
  const errors = [];
  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return;
    const res = parseMonthlyLine(trimmed, options);
    if (!res) return;
    if (res.error) { errors.push({ line: lineNo, raw: trimmed, message: res.error }); return; }
    items.push({ line: lineNo, raw: trimmed, ...res, days: null, daysText: res.recurring ? `매월 ${res.day}일` : res.day === null ? '목표' : res.endDay ? `${res.day}~${res.endDay}일` : `${res.day}일` });
  });
  return { items, errors };
}

/** 월별 계획이 해당 연·월에 차지하는 날짜 키 목록 (반복 포함) */
export function monthlyPlanDates(plan, year, month) {
  if (!plan || plan.day === null || plan.day === undefined) return [];
  const ym = `${year}-${pad2(month)}`;
  if (!plan.recurring && plan.month !== ym) return [];
  const maxDay = daysInMonth(year, month);
  const d1 = Math.max(1, Math.min(maxDay, Number(plan.day) || 1));
  const d2raw = plan.endDay === null || plan.endDay === undefined ? d1 : Number(plan.endDay);
  const d2 = Math.max(d1, Math.min(maxDay, Number.isFinite(d2raw) ? d2raw : d1));
  const out = [];
  for (let d = d1; d <= d2; d++) out.push(`${ym}-${pad2(d)}`);
  return out;
}

/** 해당 연·월에 보여 줄 월별 계획 (반복 계획 포함) */
export function plansForMonth(plans, year, month) {
  const ym = `${year}-${pad2(month)}`;
  return (plans || []).filter((p) => p && (p.recurring || p.month === ym));
}

/** 월별 계획 id → 해당 날짜가 속한 계획 목록 (날짜별 맵) */
export function monthlyPlanMap(plans, year, month) {
  const map = new Map();
  for (const p of plans || []) {
    for (const k of monthlyPlanDates(p, year, month)) {
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(p);
    }
  }
  return map;
}

export function planBadgeText(plan) {
  if (plan.day === null || plan.day === undefined) return '목표';
  if (plan.recurring) return `매월 ${plan.day}일`;
  if (plan.endDay && plan.endDay !== plan.day) return `${plan.day}–${plan.endDay}일`;
  return `${plan.day}일`;
}

// ───────────────────────── 인강 목록(강의계획서) 파서 ─────────────────────────
/**
 * 붙여넣기/CSV 강의 목록을 해석한다.
 *  - `1강 오리엔테이션 40분`
 *  - `2강 극한의 성질 55분`
 *  - `3강, 미분계수, 50분` / `3,미분계수,50`
 */
export function parseSyllabusText(text) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const lectures = [];
  const errors = [];
  lines.forEach((raw, i) => {
    const lineNo = i + 1;
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#')) return;
    let no = null, title = '', minutes = null;
    if (trimmed.includes(',') || trimmed.includes('\t')) {
      const cells = trimmed.split(/[,\t]/).map((c) => c.trim()).filter((c) => c !== '');
      if (cells.length >= 2) {
        const n = /^(\d+)\s*강?$/.exec(cells[0]);
        if (n) {
          no = Number(n[1]);
          let end = cells.length;
          const lastCell = cells[cells.length - 1];
          const mm = /^(\d{1,3})\s*분?$/.exec(lastCell);
          if (cells.length >= 3 && mm) { minutes = Number(mm[1]); end = cells.length - 1; }
          title = cells.slice(1, end).join(' ').trim();
        }
      }
    } else {
      const m = /^(\d{1,3})\s*강?[\s.:)\-]+(.+)$/.exec(trimmed);
      if (m) {
        no = Number(m[1]);
        let rest = m[2].trim();
        const mm = /^(.*?)[\s,]*(\d{1,3})\s*분\s*$/.exec(rest);
        if (mm && mm[1].trim()) { title = mm[1].trim(); minutes = Number(mm[2]); }
        else title = rest;
      }
    }
    if (!no || no < 1 || !title) { errors.push({ line: lineNo, raw: trimmed, message: '강의 번호와 이름을 찾지 못했습니다 (예: 1강 오리엔테이션 40분)' }); return; }
    if (minutes !== null && (minutes < 5 || minutes > 600)) minutes = null;
    lectures.push({ no, title: title.slice(0, 80), minutes });
  });
  lectures.sort((a, b) => a.no - b.no);
  // 같은 번호는 마지막 것 유지
  const dedup = [];
  const seen = new Set();
  for (let i = lectures.length - 1; i >= 0; i--) {
    if (seen.has(lectures[i].no)) continue;
    seen.add(lectures[i].no); dedup.unshift(lectures[i]);
  }
  const totalMinutes = dedup.reduce((s, l) => s + (l.minutes || 0), 0);
  return { lectures: dedup, errors, totalMinutes };
}

// ───────────────────────── 24시간 타임라인 조각 계산 ─────────────────────────
/** 블록 배열 → 24시간(00:00~24:00) 타임라인 조각 [{id,left,width,color,start,end,title}] */
export function timelineSegments(blocks, catMap, fallbackCat) {
  const out = [];
  for (const b of blocks || []) {
    const s = toMinutes(b.start), e = toMinutes(b.end);
    if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) continue;
    const cat = catMap && catMap.get ? catMap.get(b.categoryId) : null;
    out.push({
      id: b.id, title: b.title, start: b.start, end: b.end,
      color: blockColor(b, cat || fallbackCat),
      left: (Math.max(0, s) / 1440) * 100,
      width: (Math.min(1440, e) - Math.max(0, s)) / 1440 * 100,
    });
  }
  return out.sort((a, b) => a.left - b.left);
}

export { weekdayMon0 };
