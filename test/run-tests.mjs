// test/run-tests.mjs — PLAN DESK 단위·API 테스트 (격리된 메모리 저장소 사용, 프로덕션 DB 무접촉)
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  autoSchedule, computeFreeIntervals, expandRecurrence, applyRecurrences, sortTasksForSchedule,
  completion, minutesByCategory, focusMinutesFor, routineStreak, routineLast7,
  courseProgress, courseBlocks, scheduleCourse,
} from '../public/js/core/scheduler.js';
import {
  PALETTE, DEFAULT_CATEGORIES, paletteByKey, paletteByHex, paletteName, blockColor, detectCategory, categoryColor,
  parseTimeToken, parseTimeRange, splitDayPrefix, daysLabel, parseScheduleText,
  parseMonthlyText, parseMonthlyLine, monthlyPlanDates, plansForMonth, planBadgeText, parseSyllabusText,
} from '../public/js/schedule-parser.js';
import { buildICS } from '../public/js/core/ics.js';
import { ddayLabel, weekDates, monthMatrix, toMinutes, addDays, daysBetween } from '../public/js/core/dates.js';
import { normalizeState, defaultState, APP_VERSION } from '../lib/state.js';
import { createMemoryStore } from '../lib/db.js';
import { createApp } from '../lib/app.js';
import { hashPassword, verifyPassword, sha256 } from '../lib/auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

let passed = 0, failed = 0;
const failures = [];
async function test(name, fn) {
  try { await fn(); passed++; console.log(`  ok  ${name}`); }
  catch (e) { failed++; failures.push({ name, e }); console.log(`  FAIL ${name}\n       ${e && e.message}`); }
}
function group(title) { console.log(`\n[${title}]`); }

// ───────────────────────── 자동 배치 ─────────────────────────
group('auto-schedule');
const D = '2026-12-31';
const task = (id, minutes, priority = 2, deadline = null, createdAt = '2026-12-30T00:00:00.000Z') =>
  ({ id, title: id, minutes, priority, categoryId: 'cat-study', deadline, done: false, createdAt });

await test('고정 일정과 휴식 시간을 피해 빈 구간에 순서대로 배치한다', () => {
  const tasks = [task('a', 60), task('b', 60), task('c', 30)];
  const res = autoSchedule(tasks, {
    date: D, window: { start: '09:00', end: '14:00' },
    breaks: [{ start: '12:00', end: '13:00' }],
    existingBlocks: [{ id: 'x', date: D, start: '10:00', end: '11:00' }],
  });
  assert.equal(res.blocks.length, 3);
  assert.deepEqual(res.placed.map((p) => [p.start, p.end]), [['09:00', '10:00'], ['11:00', '12:00'], ['13:00', '13:30']]);
  // 어떤 블록도 고정 일정/휴식과 겹치지 않는다
  const busy = [{ s: 600, e: 660 }, { s: 720, e: 780 }];
  for (const b of res.blocks) {
    const s = toMinutes(b.start), e = toMinutes(b.end);
    for (const iv of busy) assert.ok(e <= iv.s || s >= iv.e, `overlap ${b.start}-${b.end}`);
    assert.ok(s >= 540 && e <= 840);
  }
});

await test('마감 임박 → 우선순위 → 먼저 만든 순으로 정렬해 배치한다', () => {
  const tasks = [
    task('late', 60, 3, '2027-01-05', '2026-12-30T01:00:00.000Z'),
    task('urgent-low', 60, 2, '2026-12-31', '2026-12-30T03:00:00.000Z'),
    task('urgent-high', 60, 1, '2026-12-31', '2026-12-30T04:00:00.000Z'),
    task('nodl', 60, 1, null, '2026-12-29T00:00:00.000Z'),
  ];
  const order = sortTasksForSchedule(tasks).map((t) => t.id);
  assert.deepEqual(order, ['urgent-high', 'urgent-low', 'late', 'nodl']);
  const res = autoSchedule(tasks, { date: D, window: { start: '09:00', end: '13:00' } });
  assert.deepEqual(res.placed.map((p) => p.taskId), ['urgent-high', 'urgent-low', 'late', 'nodl']);
  assert.deepEqual(res.placed.map((p) => p.start), ['09:00', '10:00', '11:00', '12:00']);
});

await test('입력 순서가 달라도 결과가 같다 (결정적)', () => {
  const tasks = [task('a', 45, 2), task('b', 30, 1), task('c', 60, 3, '2027-01-02')];
  const r1 = autoSchedule(tasks, { date: D, window: { start: '09:00', end: '12:00' } });
  const r2 = autoSchedule(tasks.slice().reverse(), { date: D, window: { start: '09:00', end: '12:00' } });
  assert.deepEqual(r1.blocks, r2.blocks);
  assert.deepEqual(r1.placed, r2.placed);
});

await test('마감이 지난 할 일은 expired로 건너뛰고, 공간이 없으면 no_space', () => {
  const tasks = [task('old', 30, 1, '2026-12-30'), task('big', 120, 1), task('small', 30, 2)];
  const res = autoSchedule(tasks, { date: D, window: { start: '09:00', end: '10:00' } });
  assert.equal(res.skipped.find((s) => s.taskId === 'old').reason, 'expired');
  assert.equal(res.skipped.find((s) => s.taskId === 'big').reason, 'no_space');
  assert.deepEqual(res.placed.map((p) => [p.taskId, p.start, p.end]), [['small', '09:00', '09:30']]);
});

await test('분 단위는 5분 격자로 반올림하고 완료된 할 일은 건너뛴다', () => {
  const tasks = [task('odd', 37), { ...task('done', 30), done: true }];
  const res = autoSchedule(tasks, { date: D, window: { start: '09:00', end: '11:00' } });
  assert.equal(res.blocks.length, 1);
  assert.equal(res.blocks[0].end, '09:35');
  assert.equal(res.blocks[0].priority, 2);
  assert.equal(res.blocks[0].taskId, 'odd');
});

await test('다른 날짜의 일정은 그 날의 장애물로 보지 않는다', () => {
  const res = autoSchedule([task('a', 60)], {
    date: D, window: { start: '09:00', end: '10:00' },
    existingBlocks: [{ id: 'o', date: '2026-12-30', start: '09:00', end: '10:00' }],
  });
  assert.equal(res.placed.length, 1);
  assert.equal(res.placed[0].start, '09:00');
});

await test('computeFreeIntervals: 겹치는 장애물을 병합해 뺀다', () => {
  const free = computeFreeIntervals('09:00', '15:00', [
    { start: '10:00', end: '11:30' }, { start: '11:00', end: '12:00' }, { start: '08:00', end: '09:30' },
  ]);
  assert.deepEqual(free, [{ start: 570, end: 600 }, { start: 720, end: 900 }]);
});

// ───────────────────────── 반복 일정 ─────────────────────────
group('recurrence');
await test('expandRecurrence: daily / weekdays / weekends / weekly / monthly', () => {
  assert.equal(expandRecurrence({ rule: 'daily' }, '2026-12-28', '2027-01-03').length, 7);
  assert.deepEqual(expandRecurrence({ rule: 'weekdays' }, '2026-12-28', '2027-01-03'), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01']);
  assert.deepEqual(expandRecurrence({ rule: 'weekends' }, '2026-12-28', '2027-01-03'), ['2027-01-02', '2027-01-03']);
  assert.deepEqual(expandRecurrence({ rule: 'weekly', weekday: 3 }, '2026-12-28', '2027-01-24'), ['2026-12-31', '2027-01-07', '2027-01-14', '2027-01-21']);
  assert.deepEqual(expandRecurrence({ rule: 'monthly', dayOfMonth: 16 }, '2026-12-01', '2027-03-31'), ['2026-12-16', '2027-01-16', '2027-02-16', '2027-03-16']);
});

await test('매월 31일 규칙은 짧은 달에서 말일로 보정된다', () => {
  assert.deepEqual(expandRecurrence({ rule: 'monthly', dayOfMonth: 31 }, '2027-01-01', '2027-04-30'), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
});

await test('applyRecurrences: 중복 생성 방지 + 꺼진 규칙 제외', () => {
  const recs = [
    { id: 'r1', title: '학원', rule: 'weekly', weekday: 3, start: '18:00', end: '19:30', categoryId: 'cat-study', active: true },
    { id: 'r2', title: '아침', rule: 'weekdays', start: '07:00', end: '07:30', categoryId: 'cat-health', active: true },
    { id: 'r3', title: '꺼짐', rule: 'daily', start: '08:00', end: '08:30', categoryId: 'cat-study', active: false },
  ];
  const first = applyRecurrences(recs, [], '2026-12-28', '2027-01-03');
  assert.equal(first.blocks.filter((b) => b.recurrenceId === 'r1').length, 1);
  assert.equal(first.blocks.filter((b) => b.recurrenceId === 'r2').length, 5);
  assert.equal(first.blocks.filter((b) => b.recurrenceId === 'r3').length, 0);
  const second = applyRecurrences(recs, first.blocks, '2026-12-28', '2027-01-03');
  assert.equal(second.blocks.length, 0);
  assert.equal(second.skipped, 6);
});

// ───────────────────────── 통계 · 날짜 ─────────────────────────
group('stats & dates');
const blocksSample = [
  { id: '1', date: '2026-12-31', start: '09:00', end: '10:30', categoryId: 'cat-study', done: true },
  { id: '2', date: '2026-12-31', start: '11:00', end: '12:00', categoryId: 'cat-study', done: false },
  { id: '3', date: '2026-12-30', start: '18:00', end: '19:00', categoryId: 'cat-health', done: true },
  { id: '4', date: '2027-01-05', start: '09:00', end: '10:00', categoryId: 'cat-study', done: false },
];
await test('completion / minutesByCategory / focusMinutesFor', () => {
  assert.deepEqual(completion(blocksSample, ['2026-12-31']), { total: 2, done: 1, pct: 50 });
  assert.deepEqual(completion(blocksSample, ['2026-12-29']), { total: 0, done: 0, pct: 0 });
  const cats = minutesByCategory(blocksSample, ['2026-12-30', '2026-12-31'], defaultState().categories);
  assert.equal(cats[0].id, 'cat-study'); assert.equal(cats[0].minutes, 150);
  assert.equal(cats.find((c) => c.id === 'cat-health').minutes, 60);
  const logs = [{ date: '2026-12-31', minutes: 25 }, { date: '2026-12-31', minutes: 25 }, { date: '2026-12-30', minutes: 50 }];
  assert.equal(focusMinutesFor(logs, ['2026-12-31']), 50);
  assert.equal(focusMinutesFor(logs, ['2026-12-30', '2026-12-31']), 100);
});
await test('routineStreak: 오늘 달성/어제까지 연속/끊김', () => {
  const r = { log: { '2026-12-29': true, '2026-12-30': true, '2026-12-31': true } };
  assert.equal(routineStreak(r, '2026-12-31'), 3);
  const r2 = { log: { '2026-12-29': true, '2026-12-30': true } };
  assert.equal(routineStreak(r2, '2026-12-31'), 2);
  assert.equal(routineStreak({ log: { '2026-12-29': true } }, '2026-12-31'), 0);
  assert.equal(routineLast7(r, '2026-12-31').filter((d) => d.done).length, 3);
  assert.equal(routineLast7(r, '2026-12-31')[6].date, '2026-12-31');
});
await test('날짜 유틸: 주간 · 월간 행렬 · D-DAY', () => {
  assert.deepEqual(weekDates('2026-12-31'), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
  const dec = monthMatrix(2026, 12);
  assert.equal(dec[0], '2026-11-30'); // 월요일 시작
  assert.ok(dec.includes('2026-12-31'));
  assert.ok(dec.length === 35 || dec.length === 42);
  assert.equal(ddayLabel('2027-01-16', '2026-12-31'), 'D-16');
  assert.equal(ddayLabel('2026-12-31', '2026-12-31'), 'D-DAY');
  assert.equal(ddayLabel('2026-12-28', '2026-12-31'), 'D+3');
  assert.equal(daysBetween('2026-12-31', '2027-01-01'), 1);
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
});

// ───────────────────────── 일과 파서 (v1.1) ─────────────────────────
group('schedule parser (자연어 일과)');
await test('하루 일과: 07:00-07:30 · 9:00~11:30 · 13:30 - 15:00 · 19시-20시 30분', () => {
  const r = parseScheduleText('07:00-07:30 기상\n9:00~11:30 수학 공부\n13:30 - 15:00 영어\n19시-20시 30분 운동', { mode: 'daily' });
  assert.equal(r.errors.length, 0);
  assert.equal(r.items.length, 4);
  assert.deepEqual(r.items.map((i) => [i.start, i.end]), [['07:00', '07:30'], ['09:00', '11:30'], ['13:30', '15:00'], ['19:00', '20:30']]);
  assert.deepEqual(r.items.map((i) => i.title), ['기상', '수학 공부', '영어', '운동']);
  assert.equal(r.items[0].days, null);
  assert.equal(r.items[1].categoryId, 'cat-study');
  assert.equal(r.items[1].color, categoryColor('cat-study'));
  assert.equal(r.items[0].categoryId, 'cat-life');
  assert.equal(r.items[3].categoryId, 'cat-health');
  assert.equal(r.items[1].minutes, 150);
});
await test('오전/오후 · 시/분/반 표기', () => {
  const r = parseScheduleText('오전 9시-11시 수학\n오후 2시~3시 반 독서\n오전 11시 30분-오후 1시 점심', { mode: 'daily' });
  assert.equal(r.errors.length, 0);
  assert.deepEqual(r.items.map((i) => [i.start, i.end]), [['09:00', '11:00'], ['14:00', '15:30'], ['11:30', '13:00']]);
  assert.equal(parseTimeToken('오전 12시').mins, 0);
  assert.equal(parseTimeToken('오후 12시').mins, 720);
  assert.equal(parseTimeToken('24:00').mins, 1440);
  assert.equal(parseTimeToken('25:00'), null);
  assert.equal(parseTimeRange('오후 3시-2시 독서').error, '종료 시간이 시작 시간보다 빨라요');
});
await test('키워드 → 분류 · 8색 팔레트 자동 배정', () => {
  assert.equal(PALETTE.length, 8);
  assert.equal(DEFAULT_CATEGORIES.length, 7);
  assert.deepEqual(PALETTE.map((p) => p.name), ['슬레이트 블루', '세이지 올리브', '웜 오커', '테라코타', '딥 플럼', '스틸 틸', '차콜', '웜 스톤']);
  assert.equal(paletteByKey('slate').name, '슬레이트 블루');
  assert.equal(paletteByHex('#4c6584').key, 'slate');
  assert.equal(paletteName('#4C6584'), '슬레이트 블루');
  assert.equal(detectCategory('수학 기출 12회'), 'cat-study');
  assert.equal(detectCategory('영어 지문 분석'), 'cat-study');
  assert.equal(detectCategory('헬스 운동'), 'cat-health');
  assert.equal(detectCategory('점심 식사'), 'cat-life');
  assert.equal(detectCategory('기상'), 'cat-life');
  assert.equal(detectCategory('취침'), 'cat-life');
  assert.equal(detectCategory('업무 회의'), 'cat-work');
  assert.equal(detectCategory('개발 작업'), 'cat-work');
  assert.equal(detectCategory('독서'), 'cat-personal');
  assert.equal(detectCategory('가족 약속'), 'cat-personal');
  assert.equal(detectCategory('오답노트 정리'), 'cat-focus');
  assert.equal(detectCategory('알 수 없는 것'), 'cat-other');
});
await test('주간 접두어: 매일 · 평일 · 주말 · 월수금 · 화목 · 월~금', () => {
  const text = [
    '매일 07:00-07:30 기상',
    '평일 09:00-18:00 업무',
    '주말 10:00-12:00 독서',
    '월수금 19:00-20:30 헬스',
    '화목 18:00-20:00 학원',
    '월~금 09:00-18:00 업무',
  ].join('\n');
  const r = parseScheduleText(text, { mode: 'weekly' });
  assert.equal(r.errors.length, 0);
  assert.equal(r.items.length, 6);
  assert.deepEqual(r.items.map((i) => i.days), [[0, 1, 2, 3, 4, 5, 6], [0, 1, 2, 3, 4], [5, 6], [0, 2, 4], [1, 3], [0, 1, 2, 3, 4]]);
  assert.deepEqual(r.items.map((i) => i.title), ['기상', '업무', '독서', '헬스', '학원', '업무']);
  assert.equal(r.items[3].daysText, '월·수·금');
  assert.equal(r.items[0].daysText, '매일');
  assert.equal(r.items[2].daysText, '주말');
  assert.deepEqual(splitDayPrefix('월수금 19:00-20:30 헬스').days, [0, 2, 4]);
  // 접두어 없는 주간 줄은 매일로
  const r2 = parseScheduleText('07:00-08:00 기상', { mode: 'weekly' });
  assert.deepEqual(r2.items[0].days, [0, 1, 2, 3, 4, 5, 6]);
  // 요일 글자로 시작하는 제목은 접두어로 오인하지 않는다
  assert.equal(splitDayPrefix('수학 09:00-10:00').days, null);
  assert.equal(daysLabel([0, 1, 2, 3, 4, 5, 6]), '매일');
});
await test('읽지 못한 줄은 errors로 분리하고 나머지는 살린다', () => {
  const r = parseScheduleText('그냥 텍스트\n25:00-26:00 이상한 시간\n10:00-09:00 거꾸로\n09:00-10:00 정상 공부\n\n', { mode: 'daily' });
  assert.equal(r.items.length, 1);
  assert.equal(r.items[0].title, '정상 공부');
  assert.equal(r.errors.length, 3);
  assert.deepEqual(r.errors.map((e) => e.line), [1, 2, 3]);
  assert.ok(r.errors[2].message.includes('빨라요'));
});
await test('블록 색상 덮어쓰기: blockColor 우선순위와 normalizeState 보존', () => {
  assert.equal(blockColor({ color: '#A65A48' }, { color: '#4C6584' }), '#A65A48');
  assert.equal(blockColor({}, { color: '#4C6584' }), '#4C6584');
  assert.equal(blockColor({ color: 'bad' }, null), '#8C7F6B');
  const s = normalizeState({ blocks: [
    { id: 'c1', date: D, start: '09:00', end: '10:00', title: '색 덮어쓰기', color: '#A65A48' },
    { id: 'c2', date: D, start: '10:00', end: '11:00', title: '잘못된 색', color: 'neon' },
  ] });
  assert.equal(s.blocks[0].color, '#A65A48');
  assert.equal('color' in s.blocks[1], false);
  assert.deepEqual(normalizeState(s), s);
});
await test('인강 강의 목록(텍스트 · CSV) 파서', () => {
  const s = parseSyllabusText('1강 오리엔테이션 40분\n2강 극한의 성질 55분\n3,미분계수,50\n4강 판서 정리\n잘못된 줄');
  assert.equal(s.lectures.length, 4);
  assert.deepEqual(s.lectures[0], { no: 1, title: '오리엔테이션', minutes: 40 });
  assert.deepEqual(s.lectures[1], { no: 2, title: '극한의 성질', minutes: 55 });
  assert.deepEqual(s.lectures[2], { no: 3, title: '미분계수', minutes: 50 });
  assert.deepEqual(s.lectures[3], { no: 4, title: '판서 정리', minutes: null });
  assert.equal(s.errors.length, 1);
  assert.equal(s.totalMinutes, 145);
});

// ───────────────────────── 월별 계획 파서 (v1.1) ─────────────────────────
group('monthly plan parser');
await test('월별 계획: 1일 · 15일 · 10일-12일 · 매월 1일 · 목표:', () => {
  const opts = { year: 2026, month: 12 };
  const pr = parseMonthlyText('1일 시험 접수\n15일 모의고사\n10일-12일 가족 여행\n매월 1일 목표 점검\n목표: 수학 기출 1회독 끝내기', opts);
  assert.equal(pr.errors.length, 0);
  assert.equal(pr.items.length, 5);
  const [a, b, c, d, e] = pr.items;
  assert.deepEqual([a.day, a.endDay, a.kind, a.categoryId], [1, null, 'event', 'cat-study']);
  assert.deepEqual([b.day, b.endDay, b.categoryId], [15, null, 'cat-study']);
  assert.deepEqual([c.day, c.endDay, c.categoryId, c.title], [10, 12, 'cat-personal', '가족 여행']);
  assert.equal(d.recurring, true);
  assert.equal(d.day, 1);
  assert.equal(e.kind, 'goal');
  assert.equal(e.day, null);
  assert.equal(e.categoryId, 'cat-study');
  assert.equal(planBadgeText({ ...c, month: '2026-12' }), '10–12일');
  assert.equal(planBadgeText({ ...d, month: '2026-12' }), '매월 1일');
  assert.equal(planBadgeText({ ...e, month: '2026-12' }), '목표');
  assert.equal(c.color, categoryColor('cat-personal'));
});
await test('monthlyPlanDates · plansForMonth: 범위 · 반복 · 월 경계 · 말일 보정', () => {
  const range = { id: 'r', month: '2026-12', day: 10, endDay: 12, recurring: false, kind: 'event', title: '여행' };
  assert.deepEqual(monthlyPlanDates(range, 2026, 12), ['2026-12-10', '2026-12-11', '2026-12-12']);
  assert.deepEqual(monthlyPlanDates(range, 2027, 1), []);
  const rec = { id: 'm', month: '2026-12', day: 1, endDay: null, recurring: true, kind: 'event', title: '점검' };
  assert.deepEqual(monthlyPlanDates(rec, 2027, 2), ['2027-02-01']);
  assert.deepEqual(monthlyPlanDates({ month: '2026-12', day: 31, endDay: null, recurring: true }, 2027, 2), ['2027-02-28']);
  const plans = [
    { id: 'p1', month: '2026-12', day: 15, endDay: null, recurring: false, kind: 'event', title: 'x' },
    { id: 'p2', month: '2026-11', day: 2, endDay: null, recurring: false, kind: 'event', title: 'y' },
    { id: 'p3', month: '2026-12', day: 1, endDay: null, recurring: true, kind: 'event', title: 'z' },
    { id: 'p4', month: '2026-12', day: null, endDay: null, recurring: false, kind: 'goal', title: 'g' },
  ];
  assert.deepEqual(plansForMonth(plans, 2026, 12).map((p) => p.id), ['p1', 'p3', 'p4']);
  assert.deepEqual(plansForMonth(plans, 2027, 1).map((p) => p.id), ['p3']);
});
await test('월별 계획 오류 줄: 날짜 없음 · 범위 초과 · 역전 · 짧은 달', () => {
  const bad = parseMonthlyText('모레 시험\n32일 시험\n12일-10일 역전\n15일', { year: 2026, month: 12 });
  assert.equal(bad.items.length, 0);
  assert.equal(bad.errors.length, 4);
  const feb = parseMonthlyText('30일 시험', { year: 2027, month: 2 });
  assert.equal(feb.errors.length, 1);
  assert.ok(feb.errors[0].message.includes('28'));
  assert.equal(parseMonthlyLine('목표: ', { year: 2026, month: 12 }).error, '목표 내용을 적어 주세요');
});

// ───────────────────────── 반복 규칙 확장 (v1.1) ─────────────────────────
group('recurrence v2 (간격 · 요일 다중 · 종료 조건 · 예외)');
await test('2주마다 화·목·토 (간격 + 요일 다중 선택)', () => {
  const rec = { rule: 'weekly', interval: 2, weekdays: [1, 3, 5], startDate: '2026-12-28' };
  assert.deepEqual(expandRecurrence(rec, '2026-12-28', '2027-01-24'), ['2026-12-29', '2026-12-31', '2027-01-02', '2027-01-12', '2027-01-14', '2027-01-16']);
});
await test('3일마다 · 2개월마다 간격', () => {
  assert.deepEqual(expandRecurrence({ rule: 'daily', interval: 3, startDate: '2027-01-01' }, '2027-01-01', '2027-01-10'), ['2027-01-01', '2027-01-04', '2027-01-07', '2027-01-10']);
  assert.deepEqual(expandRecurrence({ rule: 'monthly', interval: 2, dayOfMonth: 15, startDate: '2027-01-01' }, '2027-01-01', '2027-06-30'), ['2027-01-15', '2027-03-15', '2027-05-15']);
  assert.deepEqual(expandRecurrence({ rule: 'daily', interval: 2, startDate: '2027-01-01' }, '2027-01-02', '2027-01-06'), ['2027-01-03', '2027-01-05']);
});
await test('종료 날짜까지 · 총 N회 반복 · 예외 날짜(건너뛰기)', () => {
  assert.deepEqual(
    expandRecurrence({ rule: 'weekly', weekdays: [0, 3], startDate: '2027-01-04', endDate: '2027-01-31' }, '2027-01-01', '2027-03-01'),
    ['2027-01-04', '2027-01-07', '2027-01-11', '2027-01-14', '2027-01-18', '2027-01-21', '2027-01-25', '2027-01-28']);
  assert.deepEqual(expandRecurrence({ rule: 'daily', startDate: '2027-01-01', count: 3 }, '2027-01-01', '2027-01-31'), ['2027-01-01', '2027-01-02', '2027-01-03']);
  assert.deepEqual(expandRecurrence({ rule: 'daily', startDate: '2027-01-01', count: 4, exceptions: ['2027-01-02'] }, '2027-01-01', '2027-01-31'), ['2027-01-01', '2027-01-03', '2027-01-04', '2027-01-05']);
  assert.deepEqual(expandRecurrence({ rule: 'daily', startDate: '2027-01-01', exceptions: ['2027-01-02'] }, '2027-01-01', '2027-01-04'), ['2027-01-01', '2027-01-03', '2027-01-04']);
});
await test('applyRecurrences: 확장 필드 반영 · 예외 제외 · 중복 방지', () => {
  const rec = { id: 'r9', title: '헬스', rule: 'weekly', interval: 2, weekdays: [0, 2, 4], startDate: '2027-01-04', endDate: '2027-01-24', exceptions: ['2027-01-08'], start: '19:00', end: '20:00', categoryId: 'cat-health', color: '#6E7B52', active: true };
  const r = applyRecurrences([rec], [], '2027-01-01', '2027-01-31');
  assert.deepEqual(r.blocks.map((b) => b.date), ['2027-01-04', '2027-01-06', '2027-01-18', '2027-01-20', '2027-01-22']);
  assert.equal(r.blocks[0].color, '#6E7B52');
  assert.equal(r.blocks[0].recurrenceId, 'r9');
  const again = applyRecurrences([rec], r.blocks, '2027-01-01', '2027-01-31');
  assert.equal(again.blocks.length, 0);
});
await test('반복 규칙 확장 필드 정규화 · v1.0 규칙 호환 · 멱등', () => {
  const s = normalizeState({ recurrences: [
    { id: 'r1', title: '헬스', rule: 'weekly', interval: 2, weekdays: [1, 3, 5], startDate: '2027-01-05', endDate: '2027-03-01', exceptions: ['2027-01-09', 'bad'], start: '19:00', end: '20:00', categoryId: 'cat-health', active: true },
    { id: 'r2', title: '매월', rule: 'monthly', interval: 2, dayOfMonth: 15, count: 4, start: '09:00', end: '10:00', categoryId: 'cat-focus' },
    { id: 'legacy', title: '옛 규칙', rule: 'weekly', weekday: 4, start: '18:00', end: '19:00', categoryId: 'cat-study' },
  ] });
  const r1 = s.recurrences.find((r) => r.id === 'r1');
  assert.equal(r1.interval, 2);
  assert.deepEqual(r1.weekdays, [1, 3, 5]);
  assert.equal(r1.weekday, 1);
  assert.equal(r1.startDate, '2027-01-05');
  assert.equal(r1.endDate, '2027-03-01');
  assert.deepEqual(r1.exceptions, ['2027-01-09']);
  const r2 = s.recurrences.find((r) => r.id === 'r2');
  assert.equal(r2.count, 4);
  assert.equal(r2.interval, 2);
  const legacy = s.recurrences.find((r) => r.id === 'legacy');
  assert.deepEqual(legacy.weekdays, [4]);
  assert.equal(legacy.interval, 1);
  assert.deepEqual(normalizeState(s), s);
});

// ───────────────────────── 인강 시간표 (v1.1) ─────────────────────────
group('lecture courses (인강 시간표)');
const course = { id: 'crs-math', title: '수학 기출의 미학', categoryId: 'cat-study', color: '#4C6584', totalLectures: 5, minutes: 60, weekdays: [0, 2, 4], startTime: '20:00', startDate: '2027-01-04', perDay: 1 };
await test('scheduleCourse: 수강 요일 · 시작 시간 · 시작 날짜에 맞춰 N강 블록 생성', () => {
  const res = scheduleCourse(course, []);
  assert.equal(res.blocks.length, 5);
  assert.equal(res.remaining, 0);
  assert.deepEqual(res.blocks.map((b) => [b.date, b.start, b.end, b.lectureNo]), [
    ['2027-01-04', '20:00', '21:00', 1], ['2027-01-06', '20:00', '21:00', 2], ['2027-01-08', '20:00', '21:00', 3],
    ['2027-01-11', '20:00', '21:00', 4], ['2027-01-13', '20:00', '21:00', 5],
  ]);
  assert.equal(res.blocks[0].title, '수학 기출의 미학 1강');
  assert.equal(res.blocks[0].color, '#4C6584');
  assert.equal(res.blocks[0].courseId, 'crs-math');
});
await test('scheduleCourse: 하루 2강 + 강의 목록별 제목/길이 + 24시 초과 회피', () => {
  const c2 = { ...course, id: 'crs-two', title: '수학', totalLectures: 4, perDay: 2, weekdays: [1], startTime: '22:00', startDate: '2027-01-05', minutes: 40, lectures: [{ no: 1, title: '오리엔테이션', minutes: 40 }, { no: 2, title: '극한의 성질', minutes: 55 }] };
  const r2 = scheduleCourse(c2, []);
  assert.deepEqual(r2.blocks.map((b) => [b.date, b.start, b.end, b.title]), [
    ['2027-01-05', '22:00', '22:40', '1강 오리엔테이션'],
    ['2027-01-05', '22:40', '23:35', '2강 극한의 성질'],
    ['2027-01-12', '22:00', '22:40', '수학 3강'],
    ['2027-01-12', '22:40', '23:20', '수학 4강'],
  ]);
  // 23:20 시작 + 60분은 24:00을 넘어 배치할 수 없다
  const c4 = { ...course, id: 'crs-late', totalLectures: 3, startTime: '23:20', minutes: 60, weekdays: [1], startDate: '2027-01-05' };
  const r4 = scheduleCourse(c4, []);
  assert.equal(r4.blocks.length, 0);
  assert.equal(r4.remaining, 3);
});
await test('courseProgress: 완료 블록 수로 진도율 계산 · 중복 배치 방지', () => {
  const first = scheduleCourse(course, []);
  const doneBlock = { ...first.blocks[0], done: true };
  const p = courseProgress(course, [doneBlock, ...first.blocks.slice(1)]);
  assert.deepEqual(p, { done: 1, total: 5, pct: 20 });
  assert.equal(courseBlocks(course, [doneBlock, ...first.blocks.slice(1)]).length, 5);
  const again = scheduleCourse(course, [doneBlock, ...first.blocks.slice(1)]);
  assert.equal(again.blocks.length, 0);
  const partial = scheduleCourse(course, first.blocks.slice(0, 2));
  assert.equal(partial.blocks.length, 3);
  assert.deepEqual(partial.blocks.map((b) => b.lectureNo), [3, 4, 5]);
});

// ───────────────────────── 정규화 ─────────────────────────
group('normalizeState');
await test('기본 분류는 중복 없이 7개(8색 팔레트)이며 재정규화해도 같다 (멱등)', () => {
  const s = normalizeState(defaultState());
  assert.equal(s.categories.length, 7);
  assert.equal(new Set(s.categories.map((c) => c.id)).size, 7);
  for (const c of s.categories) assert.ok(PALETTE.some((p) => p.hex === c.color), `palette color for ${c.id}`);
  assert.deepEqual(s.monthlyPlans, []);
  assert.deepEqual(s.courses, []);
  const again = normalizeState(s);
  assert.deepEqual(again, s);
  const s3 = normalizeState({ categories: [{ id: 'cat-study', name: '학업', color: '#566880' }, { id: 'c2', name: '운동', color: 'bad' }] });
  assert.equal(s3.categories.length, 2);
  assert.equal(s3.categories[1].color, '#8A8A85');
});
await test('잘못된 항목은 버리고 기본값을 채운다', () => {
  const s = normalizeState({
    blocks: [
      { id: 'b1', date: '2026-12-31', start: '09:00', end: '10:00', title: '좋은 일정', categoryId: 'nope' },
      { id: 'b2', date: '2026-13-40', start: '09:00', end: '10:00', title: '날짜 오류' },
      { id: 'b3', date: '2026-12-31', start: '11:00', end: '10:00', title: '종료<시작' },
      { id: 'b4', date: '2026-12-31', start: '23:00', end: '24:00', title: 'x'.repeat(300) },
    ],
    tasks: [{ id: 't1', title: '할 일', minutes: 9999, priority: 9, deadline: 'bad' }],
    settings: { theme: 'neon', pomodoroFocus: 999, dayStart: '25:00' },
    garbage: { a: 1 },
  });
  assert.equal(s.blocks.length, 2);
  assert.equal(s.blocks[0].categoryId, s.categories[s.categories.length - 1].id);
  assert.equal(s.blocks[1].title.length, 120);
  assert.equal(s.blocks[1].end, '24:00');
  assert.equal(s.tasks[0].minutes, 600);
  assert.equal(s.tasks[0].priority, 3);
  assert.equal(s.tasks[0].deadline, null);
  assert.equal(s.settings.theme, 'light');
  assert.equal(s.settings.pomodoroFocus, 180);
  assert.equal(s.settings.dayStart, '05:00'); // 잘못된 값은 기본값
  assert.equal(s.garbage, undefined);
});

// ───────────────────────── .ics ─────────────────────────
group('ics export');
await test('VCALENDAR/VEVENT · 시간대 · 이스케이프 · 24:00 처리', () => {
  const ics = buildICS([
    { id: 'b1', date: '2026-12-31', start: '09:00', end: '10:30', title: '수학, 기출; 12회', note: '메모\n둘째 줄', categoryId: 'cat-study', done: false },
    { id: 'b2', date: '2026-12-31', start: '23:00', end: '24:00', title: '마무리', categoryId: 'cat-study', done: true },
  ], defaultState().categories, { now: new Date('2026-12-31T00:00:00Z') });
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.equal((ics.match(/BEGIN:VEVENT/g) || []).length, 2);
  assert.ok(ics.includes('DTSTART;TZID=Asia/Seoul:20261231T090000'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Seoul:20261231T103000'));
  assert.ok(ics.includes('DTEND;TZID=Asia/Seoul:20270101T000000'));
  assert.ok(ics.includes('SUMMARY:수학\\, 기출\\; 12회'));
  assert.ok(ics.includes('DESCRIPTION:메모\\n둘째 줄'));
  assert.ok(ics.trimEnd().endsWith('END:VCALENDAR'));
});

await test('scrypt 해시는 salt로 검증되고 timingSafeEqual 비교를 쓴다', () => {
  const { hash, salt } = hashPassword('1234');
  assert.equal(hash.length, 128);
  assert.notEqual(hash, '1234');
  assert.equal(verifyPassword('1234', salt, hash), true);
  assert.equal(verifyPassword('12345', salt, hash), false);
  assert.equal(verifyPassword('1234', 'other', hash), false);
});

// ───────────────────────── API ─────────────────────────
group('API (memory store)');
const mem = createMemoryStore();
await mem.init();
const app = createApp(mem);
const server = http.createServer(app);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const PORT = server.address().port;
const BASE = `http://127.0.0.1:${PORT}`;

async function req(method, pathName, { token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(BASE + pathName, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data = null; try { data = JSON.parse(text); } catch (_) { data = text; }
  return { status: res.status, data, headers: res.headers };
}
const newGuest = async () => (await req('POST', '/api/auth/guest', { body: {} })).data;
async function putState(token, baseVersion, mutate) {
  const cur = await req('GET', '/api/state', { token });
  const st = cur.data.state;
  if (mutate) mutate(st);
  return req('PUT', '/api/state', { token, body: { state: st, baseVersion } });
}

await test('GET /api/health → ok/name/version/db.connected', async () => {
  const r = await req('GET', '/api/health');
  assert.equal(r.status, 200);
  assert.equal(r.data.ok, true);
  assert.equal(r.data.name, 'plan-desk');
  assert.equal(r.data.version, APP_VERSION);
  assert.equal(r.data.version, '1.1.0');
  assert.equal(r.data.db.connected, true);
  assert.equal(r.headers.get('cache-control'), 'no-store');
});

await test('게스트 시작: 토큰 발급 + 기본 상태 + 인증 없는 접근 차단', async () => {
  const g = await newGuest();
  assert.match(g.token, /^[a-f0-9]{64}$/);
  assert.equal(g.guest, true);
  assert.equal(g.state.categories.length, 7);
  assert.equal(g.version, 1);
  assert.equal((await req('GET', '/api/state')).status, 401);
  assert.equal((await req('GET', '/api/state', { token: 'f'.repeat(64) })).status, 401);
  const me = await req('GET', '/api/auth/me', { token: g.token });
  assert.equal(me.data.guest, true);
});

await test('PUT /api/state: 버전 증가 · 오래된 baseVersion은 409', async () => {
  const g = await newGuest();
  const st = g.state;
  st.blocks.push({ id: 'b1', date: D, start: '09:00', end: '10:00', title: '첫 일정', categoryId: 'cat-study', done: false });
  const put = await req('PUT', '/api/state', { token: g.token, body: { state: st, baseVersion: 1 } });
  assert.equal(put.status, 200);
  assert.equal(put.data.version, 2);
  const stale = await req('PUT', '/api/state', { token: g.token, body: { state: st, baseVersion: 1 } });
  assert.equal(stale.status, 409);
  assert.equal(stale.data.code, 'conflict');
  assert.equal(stale.data.version, 2);
  const cur = await req('GET', '/api/state', { token: g.token });
  assert.equal(cur.data.version, 2);
  assert.equal(cur.data.state.blocks[0].title, '첫 일정');
});

await test('블록 CRUD: 추가 → 수정 → 삭제가 유지된다', async () => {
  const g = await newGuest();
  const created = await req('POST', '/api/blocks', { token: g.token, body: { date: D, start: '14:00', end: '15:00', title: '영어', categoryId: 'cat-study' } });
  assert.equal(created.status, 201);
  const id = created.data.block.id;
  const patched = await req('PATCH', `/api/blocks/${id}`, { token: g.token, body: { title: '영어 듣기', done: true, end: '15:30' } });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.block.title, '영어 듣기');
  assert.equal(patched.data.block.done, true);
  let cur = await req('GET', '/api/state', { token: g.token });
  assert.equal(cur.data.state.blocks[0].end, '15:30');
  const del = await req('DELETE', `/api/blocks/${id}`, { token: g.token });
  assert.equal(del.status, 200);
  cur = await req('GET', '/api/state', { token: g.token });
  assert.equal(cur.data.state.blocks.length, 0);
  assert.equal((await req('DELETE', `/api/blocks/${id}`, { token: g.token })).status, 404);
  assert.equal((await req('POST', '/api/blocks', { token: g.token, body: { date: 'bad', start: '09:00', end: '10:00', title: 'x' } })).status, 400);
});

await test('할 일 CRUD', async () => {
  const g = await newGuest();
  const c = await req('POST', '/api/tasks', { token: g.token, body: { title: '단어 100개', minutes: 25, priority: 1, categoryId: 'cat-study', deadline: '2027-01-02' } });
  assert.equal(c.status, 201);
  const id = c.data.task.id;
  const p = await req('PATCH', `/api/tasks/${id}`, { token: g.token, body: { done: true, minutes: 40 } });
  assert.equal(p.data.task.done, true);
  assert.equal(p.data.task.minutes, 40);
  const d = await req('DELETE', `/api/tasks/${id}`, { token: g.token });
  assert.equal(d.status, 200);
  const cur = await req('GET', '/api/state', { token: g.token });
  assert.equal(cur.data.state.tasks.length, 0);
});

await test('POST /api/auto-schedule: 서버에서 배치 → 블록 생성 · 보관함에서 제거 · 충돌 없음', async () => {
  const g = await newGuest();
  const seed = await putState(g.token, 1, (s) => {
    s.settings.autoStart = '09:00'; s.settings.autoEnd = '12:00'; s.settings.breakEnabled = true; s.settings.breakStart = '10:00'; s.settings.breakEnd = '10:30';
    s.blocks.push({ id: 'fixed', date: D, start: '09:30', end: '10:00', title: '고정 수업', categoryId: 'cat-study', done: false });
    s.tasks.push(
      { id: 't1', title: '물리 오답', minutes: 30, priority: 1, categoryId: 'cat-study', deadline: D, done: false, createdAt: '2026-12-30T01:00:00.000Z' },
      { id: 't2', title: '영어 지문', minutes: 45, priority: 2, categoryId: 'cat-study', deadline: '2027-01-02', done: false, createdAt: '2026-12-30T02:00:00.000Z' },
      { id: 't3', title: '국어 비문학', minutes: 40, priority: 2, categoryId: 'cat-study', deadline: null, done: false, createdAt: '2026-12-30T03:00:00.000Z' },
    );
  });
  assert.equal(seed.status, 200);
  const r = await req('POST', '/api/auto-schedule', { token: g.token, body: { date: D } });
  assert.equal(r.status, 200);
  assert.equal(r.data.placed.length, 3);
  assert.deepEqual(r.data.placed.map((p) => [p.taskId, p.start, p.end]), [
    ['t1', '09:00', '09:30'], ['t2', '10:30', '11:15'], ['t3', '11:15', '11:55'],
  ]);
  // 검증: 겹침 없음, 창(09:00–12:00) 안, 휴식(10:00–10:30)과 고정 일정(09:30–10:00) 회피
  const all = r.data.state.blocks.map((b) => [toMinutes(b.start), toMinutes(b.end), b.id]);
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    assert.ok(all[i][1] <= all[j][0] || all[j][1] <= all[i][0], `겹침 ${all[i][2]} / ${all[j][2]}`);
  }
  for (const b of r.data.blocks) {
    assert.ok(toMinutes(b.start) >= 540 && toMinutes(b.end) <= 720);
    assert.ok(toMinutes(b.end) <= 600 || toMinutes(b.start) >= 630, '휴식 침범');
  }
  assert.equal(r.data.state.tasks.length, 0);
  assert.equal(r.data.state.blocks.filter((b) => b.taskId).length, 3);
  const saved = await req('GET', '/api/state', { token: g.token });
  assert.equal(saved.data.state.blocks.filter((b) => b.taskId).length, 3);
});

await test('POST /api/recurrences/apply: 펼치기 + 두 번째는 중복 없음', async () => {
  const g = await newGuest();
  await putState(g.token, 1, (s) => {
    s.recurrences.push({ id: 'r1', title: '학원', rule: 'weekly', weekday: 3, start: '18:00', end: '19:30', categoryId: 'cat-study', active: true });
  });
  const r1 = await req('POST', '/api/recurrences/apply', { token: g.token, body: { from: '2026-12-28', to: '2027-01-17' } });
  assert.equal(r1.status, 200);
  assert.equal(r1.data.created, 3);
  const r2 = await req('POST', '/api/recurrences/apply', { token: g.token, body: { from: '2026-12-28', to: '2027-01-17' } });
  assert.equal(r2.data.created, 0);
  assert.equal(r2.data.skipped, 3);
});

await test('월별 계획 · 인강 · 블록 색상이 상태 API로 저장·복원된다 (무손실)', async () => {
  const g = await newGuest();
  const st = g.state;
  st.blocks.push({ id: 'b-color', date: D, start: '09:00', end: '10:00', title: '색 블록', categoryId: 'cat-study', color: '#A65A48', done: false });
  st.monthlyPlans.push(
    { id: 'm1', month: '2026-12', day: 15, endDay: null, recurring: false, kind: 'event', title: '모의고사', categoryId: 'cat-study', color: '#4C6584' },
    { id: 'm2', month: '2026-12', day: null, endDay: null, recurring: false, kind: 'goal', title: '수학 1회독', categoryId: 'cat-study' },
    { id: 'm3', month: '2026-12', day: 1, endDay: null, recurring: true, kind: 'event', title: '목표 점검', categoryId: 'cat-focus' },
    { id: 'bad', month: 'nope', day: 1, title: '버려질 항목' },
  );
  st.courses.push({ id: 'c1', title: '수학 인강', instructor: '시대인재', categoryId: 'cat-study', color: '#4C6584', totalLectures: 3, minutes: 50, weekdays: [0, 2, 4], startTime: '20:00', startDate: '2027-01-04', perDay: 1, lectures: [{ no: 1, title: '오리엔테이션', minutes: 40 }] });
  const put = await req('PUT', '/api/state', { token: g.token, body: { state: st, baseVersion: 1 } });
  assert.equal(put.status, 200);
  const cur = await req('GET', '/api/state', { token: g.token });
  const saved = cur.data.state;
  assert.equal(saved.blocks[0].color, '#A65A48');
  assert.equal(saved.monthlyPlans.length, 3);
  assert.equal(saved.monthlyPlans.find((p) => p.id === 'm2').kind, 'goal');
  assert.equal(saved.monthlyPlans.find((p) => p.id === 'm2').day, null);
  assert.equal(saved.monthlyPlans.find((p) => p.id === 'm3').recurring, true);
  assert.equal(saved.courses.length, 1);
  assert.equal(saved.courses[0].totalLectures, 3);
  assert.deepEqual(saved.courses[0].weekdays, [0, 2, 4]);
  assert.equal(saved.courses[0].lectures[0].title, '오리엔테이션');
  const patched = await req('PATCH', '/api/blocks/b-color', { token: g.token, body: { color: '#3F7377' } });
  assert.equal(patched.status, 200);
  assert.equal(patched.data.block.color, '#3F7377');
  // 인강 블록은 courseId · lectureNo 가 보존된다
  const cb = await req('POST', '/api/blocks', { token: g.token, body: { date: D, start: '20:00', end: '20:50', title: '1강 오리엔테이션', categoryId: 'cat-study', color: '#4C6584', courseId: 'c1', lectureNo: 1 } });
  assert.equal(cb.status, 201);
  assert.equal(cb.data.block.courseId, 'c1');
  assert.equal(cb.data.block.lectureNo, 1);
});

await test('v1.0.0 문서(확장 필드 없음)도 손실 없이 1.1.0 상태로 정규화된다', () => {
  const old = {
    schema: 1,
    categories: defaultState().categories.slice(0, 5).map((c) => ({ ...c, color: '#566880' })),
    blocks: [{ id: 'b1', date: D, start: '09:00', end: '10:00', title: '옛 일정', categoryId: 'cat-study', done: true }],
    tasks: [], routines: [],
    recurrences: [{ id: 'r1', title: '학원', rule: 'weekly', weekday: 3, start: '18:00', end: '19:30', categoryId: 'cat-study', active: true }],
    ddays: [], focusLogs: [], settings: { theme: 'light' },
  };
  const s = normalizeState(old);
  assert.equal(s.blocks[0].title, '옛 일정');
  assert.equal(s.blocks[0].done, true);
  assert.equal(s.blocks[0].color, undefined);
  assert.equal(s.recurrences[0].weekdays[0], 3);
  assert.equal(s.recurrences[0].interval, 1);
  assert.deepEqual(s.monthlyPlans, []);
  assert.deepEqual(s.courses, []);
  assert.equal(s.categories.length, 5);
  assert.deepEqual(normalizeState(s), s);
});

await test('내보내기(JSON · ICS)와 가져오기', async () => {
  const g = await newGuest();
  await req('POST', '/api/blocks', { token: g.token, body: { date: D, start: '09:00', end: '10:00', title: '수학', categoryId: 'cat-study' } });
  const j = await req('GET', '/api/export/json', { token: g.token });
  assert.equal(j.status, 200);
  assert.equal(j.data.app, 'plan-desk');
  assert.equal(j.data.state.blocks.length, 1);
  assert.match(j.headers.get('content-disposition'), /attachment/);
  const ics = await req('GET', '/api/export/ics', { token: g.token });
  assert.equal(ics.status, 200);
  assert.match(ics.headers.get('content-type'), /text\/calendar/);
  assert.equal((String(ics.data).match(/BEGIN:VEVENT/g) || []).length, 1);

  const imp = await req('POST', '/api/import', { token: g.token, body: { state: { blocks: [{ id: 'imp1', date: '2027-01-01', start: '08:00', end: '09:00', title: '가져온 일정', categoryId: 'cat-study' }] } } });
  assert.equal(imp.status, 200);
  assert.equal(imp.data.state.blocks.length, 1);
  assert.equal(imp.data.state.blocks[0].title, '가져온 일정');
  assert.equal(imp.data.state.categories.length, 7); // 가져온 문서에 분류가 없으면 기본 분류로
  assert.equal((await req('POST', '/api/import', { token: g.token, body: { state: 'nope' } })).status, 400);
});

await test('계정: 게스트 작업 공간 업그레이드 회원가입 → 비밀번호(scrypt) 로그인', async () => {
  const g = await newGuest();
  await req('POST', '/api/blocks', { token: g.token, body: { date: D, start: '09:00', end: '10:00', title: '업그레이드 전 일정', categoryId: 'cat-study' } });

  const su = await req('POST', '/api/auth/signup', { token: g.token, body: { username: 'Seunghun_01', password: 'pass-1234' } });
  assert.equal(su.status, 201);
  assert.equal(su.data.upgraded, true);
  assert.equal(su.data.account.username, 'Seunghun_01');
  assert.equal(su.data.workspace.id, g.workspace.id);
  assert.equal(su.data.state.blocks[0].title, '업그레이드 전 일정'); // 기존 데이터 그대로
  assert.notEqual(su.data.token, g.token);

  // 저장소에 비밀번호 원문이 없다
  const acc = await mem.findAccountByUsernameKey('seunghun_01');
  assert.ok(acc); assert.notEqual(acc.pass_hash, 'pass-1234'); assert.equal(acc.pass_hash.length, 128); assert.equal(acc.pass_salt.length, 32);
  assert.equal(verifyPassword('pass-1234', acc.pass_salt, acc.pass_hash), true);
  assert.equal((await mem.getWorkspace(g.workspace.id)).guest_token_hash, null);

  // 세션 토큰으로 상태 조회
  const st = await req('GET', '/api/state', { token: su.data.token });
  assert.equal(st.status, 200);
  assert.equal(st.data.account.username, 'Seunghun_01');
  assert.equal(st.data.guest, false);
  assert.equal(st.data.state.blocks.length, 1);

  // 이전 게스트 토큰은 더 이상 통하지 않는다
  assert.equal((await req('GET', '/api/state', { token: g.token })).status, 401);

  // 중복 아이디
  assert.equal((await req('POST', '/api/auth/signup', { body: { username: 'seunghun_01', password: 'zzzz' } })).status, 409);
  // 잘못된 입력
  assert.equal((await req('POST', '/api/auth/signup', { body: { username: 'ab', password: 'zzzz' } })).status, 400);
  assert.equal((await req('POST', '/api/auth/signup', { body: { username: 'okname', password: '12' } })).status, 400);

  // 로그인 (대소문자 무시)
  const bad = await req('POST', '/api/auth/login', { body: { username: 'seunghun_01', password: 'wrong!' } });
  assert.equal(bad.status, 401);
  assert.equal(bad.data.code, 'invalid_credentials');
  const noUser = await req('POST', '/api/auth/login', { body: { username: 'nobody', password: 'pass-1234' } });
  assert.equal(noUser.status, 401);
  const login = await req('POST', '/api/auth/login', { body: { username: 'seunghun_01', password: 'pass-1234' } });
  assert.equal(login.status, 200);
  assert.equal(login.data.workspace.id, g.workspace.id);
  assert.equal(login.data.state.blocks[0].title, '업그레이드 전 일정');

  // 다른 기기(새 세션)에서 수정 → 원래 세션도 같은 상태
  const add = await req('POST', '/api/blocks', { token: login.data.token, body: { date: D, start: '11:00', end: '12:00', title: 'PC에서 추가', categoryId: 'cat-study' } });
  assert.equal(add.status, 201);
  const fromPhone = await req('GET', '/api/state', { token: su.data.token });
  assert.equal(fromPhone.data.state.blocks.length, 2);

  // 로그아웃하면 세션 토큰 무효
  const out = await req('POST', '/api/auth/logout', { token: login.data.token });
  assert.equal(out.status, 200);
  assert.equal((await req('GET', '/api/state', { token: login.data.token })).status, 401);
  assert.equal((await req('GET', '/api/state', { token: su.data.token })).status, 200); // 다른 기기 세션은 유지
  assert.equal((await mem.getSession(sha256(login.data.token))), null);
});

await test('로그인한 계정으로 새 회원가입은 거절된다', async () => {
  const g = await newGuest();
  const su = await req('POST', '/api/auth/signup', { body: { username: 'other_user', password: 'abcd' } });
  assert.equal(su.status, 201);
  assert.equal(su.data.upgraded, false);
  assert.equal(su.data.state.blocks.length, 0);
  const again = await req('POST', '/api/auth/signup', { token: su.data.token, body: { username: 'another', password: 'abcd' } });
  assert.equal(again.status, 400);
  assert.equal(again.data.code, 'already_logged_in');
});

// ───────────────────────── 정적 파일 · 캐시 · 이모지 ─────────────────────────
group('static & policy');
await test('HTML·JS·CSS는 Cache-Control: no-cache, 버전 쿼리 ?v=1.1.0 포함', async () => {
  const html = await fetch(BASE + '/');
  assert.equal(html.status, 200);
  assert.equal(html.headers.get('cache-control'), 'no-cache');
  const body = await html.text();
  assert.ok(body.includes('/css/style.css?v=1.1.0'));
  assert.ok(body.includes('/js/app.js?v=1.1.0'));
  assert.ok(body.includes('/manifest.webmanifest?v=1.1.0'));
  assert.ok(body.includes('rel="manifest"'));
  for (const p of ['/js/app.js', '/js/ui/daily.js', '/js/core/scheduler.js', '/css/style.css', '/js/schedule-parser.js', '/js/ui/schedule-input.js', '/js/ui/lecture.js']) {
    const r = await fetch(BASE + p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers.get('cache-control'), 'no-cache', p);
  }
  const icon = await fetch(BASE + '/icons/icon-192.png');
  assert.equal(icon.status, 200);
  assert.match(icon.headers.get('cache-control'), /max-age/);
  const manifest = await (await fetch(BASE + '/manifest.webmanifest')).json();
  assert.equal(manifest.display, 'standalone');
  assert.ok(manifest.icons.length >= 3);
  assert.equal((await fetch(BASE + '/api/nope')).status, 404);
});

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name === 'tmp') continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

await test('UI 파일 어디에도 유니코드 이모지가 없다 (SVG 아이콘만 사용)', () => {
  const files = [
    ...walk(path.join(ROOT, 'public')),
  ].filter((f) => /\.(html|css|js|webmanifest|svg)$/.test(f) && !f.endsWith('sw.js'));
  const emoji = /\p{Extended_Pictographic}/u;
  const offenders = [];
  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8');
    if (emoji.test(txt)) offenders.push(path.relative(ROOT, f));
  }
  assert.deepEqual(offenders, [], `emoji found: ${offenders.join(', ')}`);
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert.ok(html.includes('<svg'), 'index.html must use inline svg');
});

await test('저장소에 비밀값(DATABASE_URL 등)을 커밋하지 않는다', () => {
  const files = walk(ROOT).filter((f) => !f.includes('/node_modules/') && !f.includes('/tmp/') && !f.endsWith('package-lock.json'));
  for (const f of files) {
    const txt = fs.readFileSync(f, 'utf8');
    assert.ok(!/postgres(ql)?:\/\/[^\s'"]*:[^\s'"]*@/.test(txt), `connection string in ${path.relative(ROOT, f)}`);
    assert.ok(!/rnd_[A-Za-z0-9]{20,}/.test(txt), `render key in ${path.relative(ROOT, f)}`);
  }
});

server.close();
await mem.close();

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) {
  for (const f of failures) console.log(`\n--- ${f.name}\n${f.e && f.e.stack}`);
  process.exit(1);
}
process.exit(0);
