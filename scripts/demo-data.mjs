// 데모 데이터 (스크린샷·미리보기용) — 2026-12-31(목) 기준 이번 주
import { defaultState } from '../lib/state.js';

const CAT = { study: 'cat-study', focus: 'cat-focus', health: 'cat-health', personal: 'cat-personal', life: 'cat-life', work: 'cat-work', other: 'cat-other' };

let seq = 0;
const blk = (date, start, end, title, categoryId, done = false, extra = {}) => ({
  id: `demo-${String(++seq).padStart(3, '0')}`, date, start, end, title, note: '', categoryId, done,
  createdAt: '2026-12-27T09:00:00.000Z', updatedAt: '2026-12-27T09:00:00.000Z', ...extra,
});

export function buildDemoState(today = '2026-12-31') {
  seq = 0;
  const st = defaultState();
  const week = ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03'];
  const [mon, tue, wed, thu, fri, sat, sun] = week;

  st.blocks = [
    // 월 12/28
    blk(mon, '07:00', '07:30', '기상 · 스트레칭', CAT.health, true),
    blk(mon, '08:00', '10:00', '수학 기출 12회 · 미적분', CAT.study, true),
    blk(mon, '10:15', '11:45', '영어 지문 분석', CAT.study, true),
    blk(mon, '13:00', '14:30', '국어 문학 정리', CAT.study, true),
    blk(mon, '16:00', '17:00', '러닝 5km', CAT.health, true),
    blk(mon, '19:30', '21:00', '오답노트 정리', CAT.focus, true),
    blk(mon, '21:30', '22:30', '독서 · 데미안', CAT.personal, false, { color: '#A65A48' }),
    // 화 12/29
    blk(tue, '07:00', '07:30', '기상 · 스트레칭', CAT.health, true),
    blk(tue, '08:00', '10:00', '수학 미적분 강의', CAT.study, true),
    blk(tue, '10:15', '11:00', '영어 단어 100개', CAT.study, true),
    blk(tue, '13:00', '15:00', '국어 모의고사', CAT.study, true),
    blk(tue, '15:15', '17:00', '물리 역학 문제 풀이', CAT.study, true),
    blk(tue, '18:00', '19:30', '학원 수업', CAT.study, false),
    blk(tue, '20:30', '21:30', '오답 정리', CAT.focus, true),
    // 수 12/30
    blk(wed, '07:00', '07:30', '기상 · 스트레칭', CAT.health, true),
    blk(wed, '08:30', '10:30', '수학 기출 13회', CAT.study, true),
    blk(wed, '11:00', '12:00', '영어 듣기 3회', CAT.study, true),
    blk(wed, '14:00', '16:00', '독서실 집중 블록', CAT.focus, true),
    blk(wed, '17:00', '18:00', '러닝 5km', CAT.health, true),
    blk(wed, '19:00', '20:30', '학원 수업', CAT.study, true),
    blk(wed, '21:00', '21:45', '내일 계획 · 정리', CAT.personal, true),
    // 목 12/31 (오늘)
    blk(thu, '07:00', '07:30', '기상 · 스트레칭', CAT.health, true),
    blk(thu, '08:00', '10:00', '수학 기출 12회 · 미적분', CAT.study, true, { note: '1~30번 시간 재기' }),
    blk(thu, '10:15', '11:45', '영어 지문 분석', CAT.study, true),
    blk(thu, '12:15', '13:00', '점심 · 산책', CAT.life, true),
    blk(thu, '13:30', '15:00', '국어 문학 정리', CAT.study, false),
    blk(thu, '15:30', '17:00', '물리 역학 문제 풀이', CAT.study, false),
    blk(thu, '18:00', '19:30', '학원 수업', CAT.study, false, { recurrenceId: 'rec-demo-1' }),
    blk(thu, '20:00', '21:00', '오늘의 오답노트', CAT.focus, false),
    blk(thu, '21:30', '22:30', '독서 · 데미안', CAT.personal, false),
    // 금 1/1
    blk(fri, '08:00', '09:00', '신년 계획 세우기', CAT.personal, false),
    blk(fri, '10:00', '12:00', '수학 기출 14회', CAT.study, false),
    blk(fri, '14:00', '15:00', '영어 듣기 2회', CAT.study, false),
    blk(fri, '17:00', '18:00', '러닝 5km', CAT.health, false),
    // 토 1/2
    blk(sat, '09:00', '11:30', '국어 모의고사', CAT.study, false),
    blk(sat, '13:00', '14:30', '물리 문제 풀이', CAT.study, false),
    blk(sat, '16:00', '17:00', '독서 · 데미안', CAT.personal, false),
    // 일 1/3
    blk(sun, '10:00', '11:30', '밀린 오답 정리', CAT.focus, false),
    blk(sun, '14:00', '15:00', '가벼운 산책', CAT.personal, false),
    blk(sun, '19:00', '19:45', '다음 주 계획', CAT.focus, false),
  ];

  st.tasks = [
    { id: 'tsk-demo-1', title: '수학 기출 15회 풀기', minutes: 60, priority: 1, categoryId: CAT.study, deadline: '2027-01-01', done: false, createdAt: '2026-12-30T10:00:00.000Z' },
    { id: 'tsk-demo-2', title: '물리 3단원 오답 정리', minutes: 40, priority: 1, categoryId: CAT.study, deadline: '2026-12-31', done: false, createdAt: '2026-12-30T10:05:00.000Z' },
    { id: 'tsk-demo-3', title: '영어 지문 5개 분석', minutes: 50, priority: 2, categoryId: CAT.study, deadline: '2027-01-02', done: false, createdAt: '2026-12-30T10:10:00.000Z' },
    { id: 'tsk-demo-4', title: '국어 비문학 3지문', minutes: 45, priority: 2, categoryId: CAT.study, deadline: '2027-01-03', done: false, createdAt: '2026-12-30T10:20:00.000Z' },
    { id: 'tsk-demo-5', title: '영어 단어 앱 100개', minutes: 25, priority: 3, categoryId: CAT.study, deadline: null, done: false, createdAt: '2026-12-30T10:30:00.000Z' },
    { id: 'tsk-demo-6', title: '생활기록부 활동 정리', minutes: 30, priority: 2, categoryId: CAT.personal, deadline: '2027-01-05', done: false, createdAt: '2026-12-30T10:40:00.000Z' },
  ];

  const logDays = (arr) => Object.fromEntries(arr.map((d) => [d, true]));
  st.routines = [
    { id: 'rtn-demo-1', name: '물 2L 마시기', createdAt: '2026-12-20T09:00:00.000Z', log: logDays(['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']) },
    { id: 'rtn-demo-2', name: '아침 스트레칭 10분', createdAt: '2026-12-20T09:00:00.000Z', log: logDays(['2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-31']) },
    { id: 'rtn-demo-3', name: '수학 오답노트 3문제', createdAt: '2026-12-22T09:00:00.000Z', log: logDays(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30']) },
    { id: 'rtn-demo-4', name: '자기 전 독서 20분', createdAt: '2026-12-23T09:00:00.000Z', log: logDays(['2026-12-26', '2026-12-27', '2026-12-28']) },
  ];

  st.recurrences = [
    { id: 'rec-demo-1', title: '학원 수업', rule: 'weekly', weekday: 3, start: '18:00', end: '19:30', categoryId: CAT.study, active: true, createdAt: '2026-12-20T09:00:00.000Z' },
    { id: 'rec-demo-2', title: '아침 스트레칭', rule: 'weekdays', start: '07:00', end: '07:30', categoryId: CAT.health, active: true, createdAt: '2026-12-20T09:00:00.000Z' },
    { id: 'rec-demo-3', title: '주간 점검 · 계획', rule: 'monthly', dayOfMonth: 16, start: '09:00', end: '10:00', categoryId: CAT.focus, active: false, createdAt: '2026-12-20T09:00:00.000Z' },
  ];

  st.ddays = [
    { id: 'ddy-demo-1', title: '1월 모의평가', date: '2027-01-08', note: '오전 8시 40분 입실' },
    { id: 'ddy-demo-2', title: '생일', date: '2027-01-16', note: '' },
    { id: 'ddy-demo-3', title: '겨울방학 특강 종강', date: '2027-02-05', note: '' },
    { id: 'ddy-demo-4', title: '수능', date: '2027-11-18', note: '2028학년도 대학수학능력시험' },
  ];

  st.focusLogs = [
    { id: 'fcs-demo-1', date: '2026-12-28', minutes: 50, label: '수학 기출 12회 · 미적분', at: '2026-12-28T09:30:00.000Z' },
    { id: 'fcs-demo-2', date: '2026-12-29', minutes: 25, label: '영어 단어 100개', at: '2026-12-29T10:30:00.000Z' },
    { id: 'fcs-demo-3', date: '2026-12-29', minutes: 25, label: '물리 역학 문제 풀이', at: '2026-12-29T16:00:00.000Z' },
    { id: 'fcs-demo-4', date: '2026-12-30', minutes: 50, label: '독서실 집중 블록', at: '2026-12-30T15:00:00.000Z' },
    { id: 'fcs-demo-5', date: '2026-12-30', minutes: 25, label: '수학 기출 13회', at: '2026-12-30T09:00:00.000Z' },
    { id: 'fcs-demo-6', date: '2026-12-31', minutes: 25, label: '수학 기출 12회 · 미적분', at: '2026-12-31T09:00:00.000Z' },
    { id: 'fcs-demo-7', date: '2026-12-31', minutes: 25, label: '영어 지문 분석', at: '2026-12-31T11:00:00.000Z' },
  ];

  const now = '2026-12-20T09:00:00.000Z';
  st.monthlyPlans = [
    { id: 'mpl-demo-1', month: '2026-12', day: 1, endDay: null, recurring: true, kind: 'event', title: '월간 목표 점검', categoryId: CAT.focus, color: '#7A4A66', done: true, createdAt: now, updatedAt: now },
    { id: 'mpl-demo-2', month: '2026-12', day: 5, endDay: null, recurring: false, kind: 'event', title: '1월 모의평가 접수', categoryId: CAT.study, color: '#4C6584', done: true, createdAt: now, updatedAt: now },
    { id: 'mpl-demo-3', month: '2026-12', day: 10, endDay: 12, recurring: false, kind: 'event', title: '겨울방학 특강 집중', categoryId: CAT.work, color: '#3F7377', done: false, createdAt: now, updatedAt: now },
    { id: 'mpl-demo-4', month: '2026-12', day: 16, endDay: null, recurring: false, kind: 'event', title: '생일 · 가족 저녁', categoryId: CAT.personal, color: '#A65A48', done: false, createdAt: now, updatedAt: now },
    { id: 'mpl-demo-5', month: '2026-12', day: 25, endDay: null, recurring: false, kind: 'event', title: '겨울방학 계획 재정비', categoryId: CAT.life, color: '#A9793B', done: false, createdAt: now, updatedAt: now },
    { id: 'mpl-demo-6', month: '2026-12', day: null, endDay: null, recurring: false, kind: 'goal', title: '수학 기출 1회독 끝내기', categoryId: CAT.study, color: '#4C6584', done: false, createdAt: now, updatedAt: now },
    { id: 'mpl-demo-7', month: '2026-12', day: null, endDay: null, recurring: false, kind: 'goal', title: '영어 단어 1000개 외우기', categoryId: CAT.focus, color: '#7A4A66', done: false, createdAt: now, updatedAt: now },
  ];

  st.courses = [
    {
      id: 'crs-demo-1', title: '수학 기출의 미학', instructor: '시대인재 · 이동준', categoryId: CAT.study, color: '#4C6584',
      totalLectures: 24, minutes: 55, url: 'https://example.com/lecture', weekdays: [0, 2, 4], startTime: '20:00',
      startDate: '2027-01-04', perDay: 1, createdAt: now, updatedAt: now,
    },
  ];

  st.settings.theme = 'light';
  st.settings.autoDate = today;
  return st;
}
