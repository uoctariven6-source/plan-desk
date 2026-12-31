// ui/manage.js — 관리: 할 일 보관함 · 스마트 자동 배치 · 반복 일정 · 루틴 · D-DAY · 통계
import { getState, commit, ui, undo, emit } from '../store.js';
import { icon } from '../icons.js';
import {
  autoSchedule, computeFreeIntervals, completion, minutesByCategory, focusMinutesFor,
  routineStreak, routineLast7, routineDone,
} from '../core/scheduler.js';
import {
  toMinutes, toHHMM, formatKoreanDate, formatDuration, todayKey, weekDates, addDays, WEEKDAY_KO,
  ddayLabel, daysBetween, parseKey, daysInMonth,
} from '../core/dates.js';
import { toast, ringSVG, animateRings, esc, uid, countUp, PRIORITY_LABEL } from './widgets.js';
import { setManageTab } from './nav.js';
import { runAutoSchedule, applyRecurrenceRange, autoDateTarget } from './actions.js';
import { lectureHTML, bindLecture } from './lecture.js';

const SUBTABS = [
  { id: 'inbox', label: '할 일 보관함', ico: 'inbox' },
  { id: 'auto', label: '자동 배치', ico: 'bolt' },
  { id: 'repeat', label: '반복 일정', ico: 'repeat' },
  { id: 'lecture', label: '인강 시간표', ico: 'playCircle' },
  { id: 'routine', label: '루틴', ico: 'circleCheck' },
  { id: 'dday', label: 'D-DAY', ico: 'flag' },
  { id: 'stats', label: '통계', ico: 'chart' },
];

function catOptions(cats, selected) {
  return cats.map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
}

function catChip(c) {
  return `<span class="cat-tag"><i class="dot" style="--c:${esc(c.color)}"></i>${esc(c.name)}</span>`;
}

// ───────────────────────── 할 일 보관함 ─────────────────────────
function inboxHTML(st) {
  const tasks = st.tasks.slice().sort((a, b) => (a.deadline || '9999-99-99').localeCompare(b.deadline || '9999-99-99') || a.priority - b.priority || String(a.createdAt).localeCompare(String(b.createdAt)));
  const catMap = new Map(st.categories.map((c) => [c.id, c]));
  const fallback = st.categories[st.categories.length - 1];
  const today = todayKey();
  const totalMin = tasks.reduce((s, t) => s + (Number(t.minutes) || 0), 0);

  const list = tasks.length ? `<ul class="task-list">${tasks.map((t, i) => {
    const c = catMap.get(t.categoryId) || fallback;
    const dl = t.deadline ? daysBetween(today, t.deadline) : null;
    const dlText = dl === null ? '' : dl === 0 ? '오늘 마감' : dl > 0 ? `D-${dl}` : `마감 지남`;
    return `<li class="task-item reveal-item" style="--i:${Math.min(i, 12)}">
      <span class="prio-tag p-${t.priority}">${t.priority}</span>
      <div class="task-main">
        <span class="task-title">${esc(t.title)}</span>
        <span class="task-meta">
          <span class="tm-item">${icon('clock', 12)} ${formatDuration(t.minutes)}</span>
          <span class="tm-item">${catChip(c)}</span>
          <span class="tm-item">우선순위 ${PRIORITY_LABEL[t.priority]}</span>
          ${t.deadline ? `<span class="tm-item deadline ${dl < 0 ? 'is-over' : dl === 0 ? 'is-today' : ''}">${icon('flag', 12)} ${dlText}</span>` : ''}
        </span>
      </div>
      <button class="icon-btn icon-btn-sm" type="button" data-act="del-task" data-id="${esc(t.id)}" aria-label="할 일 삭제">${icon('trash', 15)}</button>
    </li>`;
  }).join('')}</ul>` : `<div class="empty-block">${icon('inbox', 26)}<strong>보관함이 비어 있습니다</strong><span>할 일을 추가하면 자동 배치로 빈 시간에 한 번에 배치할 수 있습니다.</span></div>`;

  return `<div class="manage-grid inbox-grid">
    <section class="panel form-card">
      <div class="panel-head"><span class="overline">NEW TASK</span><span class="panel-note">할 일 보관함</span></div>
      <form class="form" id="taskForm" novalidate>
        <label class="field">
          <span class="field-label">할 일</span>
          <input id="taskTitle" name="title" class="input input-lg" maxlength="120" placeholder="예: 영어 단어 100개 외우기" autofocus>
        </label>
        <div class="field-row cols-2">
          <label class="field"><span class="field-label">예상 시간</span>
            <div class="input-suffix"><input name="minutes" class="input" type="number" min="5" max="600" step="5" value="30"><span>분</span></div>
          </label>
          <label class="field"><span class="field-label">분류</span><select name="categoryId" class="input select">${catOptions(st.categories, st.categories[0].id)}</select></label>
        </div>
        <div class="field">
          <span class="field-label">우선순위</span>
          <div class="prio-picker">
            ${[1, 2, 3].map((p) => `<label class="prio-chip"><input type="radio" name="priority" value="${p}" ${p === 2 ? 'checked' : ''}><span class="prio-in p-${p}">${p} · ${PRIORITY_LABEL[p]}</span></label>`).join('')}
          </div>
        </div>
        <label class="field"><span class="field-label">마감일 (선택)</span><input name="deadline" class="input" type="date"></label>
        <p class="form-error" id="taskError" role="alert"></p>
        <button class="btn btn-primary btn-block" type="submit">${icon('plus', 15)} 할 일 추가</button>
      </form>
    </section>
    <section class="panel list-card">
      <div class="panel-head"><span class="overline">INBOX</span><span class="panel-note">${tasks.length}개 · 총 ${formatDuration(totalMin)}</span></div>
      ${list}
      <div class="list-foot">
        <span>보관함의 할 일은 <strong>자동 배치</strong>로 빈 시간에 한 번에 들어갑니다.</span>
        <button class="btn btn-quiet btn-sm" type="button" data-act="goto-auto">${icon('bolt', 14)} 자동 배치로 이동</button>
      </div>
    </section>
  </div>`;
}

// ───────────────────────── 자동 배치 ─────────────────────────
const SKIP_LABEL = { expired: '마감 지남', no_space: '빈 시간 부족' };

function autoResultHTML(st, last) {
  if (!last) {
    return `<div class="panel-head"><span class="overline">RESULT</span><span class="panel-note">대기 중</span></div>
      <div class="empty-block auto-empty">
        ${icon('bolt', 28)}
        <strong>아직 배치하지 않았습니다</strong>
        <span>왼쪽에서 날짜와 시간 창을 정하고 <b>계획표 자동 짜기</b>를 누르면 할 일이 빈 시간에 순서대로 배치됩니다.</span>
        <div class="auto-steps">
          <span><i>1</i> 마감·우선순위 순 정렬</span>
          <span><i>2</i> 기존 일정·휴식 제외</span>
          <span><i>3</i> 가장 이른 빈 시간부터 배치</span>
        </div>
      </div>`;
  }
  const placedMin = last.placed.reduce((s, p) => s + p.minutes, 0);
  const remainingMin = (last.remaining || []).reduce((s, r) => s + (toMinutes(r.end) - toMinutes(r.start)), 0);
  const placedSorted = last.placed.slice().sort((a, b) => a.start.localeCompare(b.start));
  const placed = placedSorted.length ? `<ul class="auto-list">${placedSorted.map((p, i) => `
      <li class="auto-item" style="--i:${i}">
        <span class="auto-time">${p.start} – ${p.end}</span>
        <span class="auto-title">${esc(p.title)}</span>
        <span class="auto-dur">${formatDuration(p.minutes)}</span>
      </li>`).join('')}</ul>` : `<div class="empty-mini"><span>배치된 일정이 없습니다</span></div>`;
  const skipped = last.skipped.length ? `<div class="auto-skipped"><div class="overline">건너뜀</div><ul>${last.skipped.map((s) => `<li><span>${esc(s.title)}</span><em>${SKIP_LABEL[s.reason] || s.reason}</em></li>`).join('')}</ul></div>` : '';
  return `<div class="panel-head"><span class="overline">RESULT</span><span class="panel-note">${formatKoreanDate(last.date, { short: true })} · ${last.window.start}–${last.window.end}</span></div>
    <div class="auto-result-head">
      <div class="auto-big"><strong>${last.placed.length}</strong><span>개 배치</span></div>
      <div class="auto-big"><strong>${formatDuration(placedMin)}</strong><span>사용</span></div>
      <div class="auto-big"><strong>${formatDuration(remainingMin)}</strong><span>남은 빈 시간</span></div>
    </div>
    ${placed}
    ${skipped}`;
}

function autoHTML(st, last) {
  const s = st.settings;
  const date = autoDateTarget();
  const window = { start: s.autoStart, end: s.autoEnd };
  const breaks = s.breakEnabled ? [{ start: s.breakStart, end: s.breakEnd }] : [];
  const blocked = st.blocks.filter((b) => b.date === date).map((b) => ({ start: b.start, end: b.end })).concat(breaks);
  const free = computeFreeIntervals(toHHMM(Math.ceil(toMinutes(window.start) / 5) * 5), window.end, blocked);
  const freeMin = free.reduce((sum, f) => sum + (f.end - f.start), 0);
  const pending = st.tasks.filter((t) => !t.done);
  const taskMin = pending.reduce((sum, t) => sum + (t.minutes || 0), 0);

  return `<div class="manage-grid auto-grid">
    <section class="panel form-card">
      <div class="panel-head"><span class="overline">SMART AUTO-SCHEDULE</span><span class="panel-note">1클릭 결정적 배치</span></div>
      <div class="form">
        <label class="field"><span class="field-label">대상 날짜</span><input id="autoDateInput" class="input" type="date" value="${esc(date)}"></label>
        <div class="field-row cols-2">
          <label class="field"><span class="field-label">배치 시작</span><input id="autoStartInput" class="input" type="time" step="300" value="${esc(s.autoStart)}"></label>
          <label class="field"><span class="field-label">배치 종료</span><input id="autoEndInput" class="input" type="time" step="300" value="${esc(s.autoEnd)}"></label>
        </div>
        <label class="check-row">
          <input type="checkbox" id="breakEnabledInput" class="visually-hidden" ${s.breakEnabled ? 'checked' : ''}>
          <span class="check-box">${icon('check', 13)}</span><span>휴식 시간 비워두기</span>
        </label>
        <div class="field-row cols-2 ${s.breakEnabled ? '' : 'is-disabled'}" id="breakRow">
          <label class="field"><span class="field-label">휴식 시작</span><input id="breakStartInput" class="input" type="time" step="300" value="${esc(s.breakStart)}"></label>
          <label class="field"><span class="field-label">휴식 종료</span><input id="breakEndInput" class="input" type="time" step="300" value="${esc(s.breakEnd)}"></label>
        </div>
        <div class="auto-summary">
          <div class="kpi"><span class="kpi-label">보관함 할 일</span><span class="kpi-val"><strong>${pending.length}</strong>개</span></div>
          <div class="kpi"><span class="kpi-label">필요 시간</span><span class="kpi-val">${formatDuration(taskMin)}</span></div>
          <div class="kpi"><span class="kpi-label">빈 시간</span><span class="kpi-val">${formatDuration(freeMin)}</span></div>
        </div>
        <p class="rule-note">${icon('bolt', 14)}<span>마감 임박 → 우선순위 높음 → 먼저 만든 순서로, 기존 일정과 휴식 시간을 피해 가장 이른 빈 시간에 차곡차곡 배치합니다.</span></p>
        <button class="btn btn-primary btn-block btn-lg" id="runAutoBtn" type="button">${icon('bolt', 17)} 계획표 자동 짜기</button>
      </div>
    </section>
    <section class="panel result-card">${autoResultHTML(st, last)}</section>
  </div>`;
}

// ───────────────────────── 반복 일정 ─────────────────────────
function recRuleText(r) {
  const n = Math.max(1, Number(r.interval) || 1);
  let base = '';
  if (r.rule === 'daily') base = n > 1 ? `${n}일마다` : '매일';
  else if (r.rule === 'weekdays') base = n > 1 ? `${n}주마다 평일` : '평일 (월~금)';
  else if (r.rule === 'weekends') base = n > 1 ? `${n}주마다 주말` : '주말 (토·일)';
  else if (r.rule === 'weekly') {
    const days = Array.isArray(r.weekdays) && r.weekdays.length ? r.weekdays : [Number(r.weekday) || 0];
    const dl = days.map((d) => WEEKDAY_KO[d]).join('·');
    base = days.length === 7 ? (n > 1 ? `${n}주마다 매일` : '매일') : n > 1 ? `${n}주마다 ${dl}요일` : `매주 ${dl}요일`;
  } else if (r.rule === 'monthly') base = n > 1 ? `${n}개월마다 ${r.dayOfMonth || 1}일` : `매월 ${r.dayOfMonth || 1}일`;
  else base = r.rule;
  const parts = [base];
  if (r.startDate) parts.push(`${r.startDate}부터`);
  if (r.endDate) parts.push(`~${r.endDate}`);
  if (r.count) parts.push(`총 ${r.count}회`);
  if (Array.isArray(r.exceptions) && r.exceptions.length) parts.push(`건너뜀 ${r.exceptions.length}일`);
  return parts.join(' · ');
}

function repeatHTML(st) {
  const catMap = new Map(st.categories.map((c) => [c.id, c]));
  const fallback = st.categories[st.categories.length - 1];
  const today = todayKey();
  const todayIdx = (parseKey(today).getDay() + 6) % 7;
  const list = st.recurrences.length ? `<ul class="rec-list">${st.recurrences.map((r) => {
    const c = catMap.get(r.categoryId) || fallback;
    const color = r.color || c.color;
    return `<li class="rec-item ${r.active ? '' : 'is-off'}">
      <span class="rec-bar" style="--c:${esc(color)}"></span>
      <div class="rec-main">
        <span class="rec-title">${esc(r.title)}</span>
        <span class="rec-meta">${esc(recRuleText(r))} · ${r.start}–${r.end} · ${esc(c.name)}</span>
      </div>
      <label class="switch" title="켜기/끄기"><input type="checkbox" data-act="toggle-rec" data-id="${esc(r.id)}" ${r.active ? 'checked' : ''}><span class="switch-track"><span class="switch-thumb"></span></span></label>
      <button class="icon-btn icon-btn-sm" type="button" data-act="del-rec" data-id="${esc(r.id)}" aria-label="규칙 삭제">${icon('trash', 15)}</button>
    </li>`;
  }).join('')}</ul>` : `<div class="empty-block">${icon('repeat', 26)}<strong>반복 규칙이 없습니다</strong><span>학원, 운동, 독서처럼 반복되는 일정을 간격 · 요일 · 종료 조건 · 예외 날짜까지 구체적으로 정해 두세요.</span></div>`;

  return `<div class="manage-grid repeat-grid">
    <section class="panel form-card">
      <div class="panel-head"><span class="overline">RECURRENCE</span><span class="panel-note">반복 일정 규칙</span></div>
      <form class="form" id="recForm" novalidate>
        <label class="field"><span class="field-label">제목</span><input name="title" class="input input-lg" maxlength="120" placeholder="예: 학원 수업" autofocus></label>
        <div class="field-row cols-2">
          <label class="field"><span class="field-label">반복 주기</span>
            <select name="rule" class="input select" id="recRule">
              <option value="weekly">매주 (요일 선택)</option>
              <option value="weekdays">평일 (월~금)</option>
              <option value="weekends">주말 (토·일)</option>
              <option value="daily">매일</option>
              <option value="monthly">매월</option>
            </select>
          </label>
          <label class="field"><span class="field-label">반복 간격</span>
            <div class="input-suffix"><input name="interval" class="input" type="number" min="1" max="99" value="1" inputmode="numeric"><span id="recIntervalUnit">주마다</span></div>
          </label>
        </div>
        <div class="field" id="recWeekdaysField">
          <span class="field-label">요일 (여러 개 선택)</span>
          <div class="day-picker" id="recWeekdays">${WEEKDAY_KO.map((w, i) => `<label class="day-chip" title="${w}요일"><input type="checkbox" name="weekdays" value="${i}" ${i === todayIdx ? 'checked' : ''}><span>${w}</span></label>`).join('')}</div>
        </div>
        <label class="field is-hidden" id="recDomField"><span class="field-label">매월 며칠</span><input name="dayOfMonth" class="input" type="number" min="1" max="31" value="1" inputmode="numeric"></label>
        <div class="field-row cols-2">
          <label class="field"><span class="field-label">시작 시간</span><input name="start" class="input" type="time" step="300" value="18:00"></label>
          <label class="field"><span class="field-label">종료 시간</span><input name="end" class="input" type="time" step="300" value="19:00"></label>
        </div>
        <div class="field-row cols-2">
          <label class="field"><span class="field-label">분류</span><select name="categoryId" class="input select">${catOptions(st.categories, st.categories[0].id)}</select></label>
          <label class="field"><span class="field-label">시작 날짜</span><input name="startDate" class="input" type="date" value="${today}"></label>
        </div>
        <div class="field-row cols-2">
          <label class="field"><span class="field-label">종료 조건</span>
            <select name="endType" class="input select" id="recEndType">
              <option value="none">계속 반복</option>
              <option value="until">종료 날짜까지</option>
              <option value="count">총 N회 반복</option>
            </select>
          </label>
          <label class="field is-hidden" id="recEndDateField"><span class="field-label">종료 날짜</span><input name="endDate" class="input" type="date"></label>
          <label class="field is-hidden" id="recCountField"><span class="field-label">총 횟수</span><div class="input-suffix"><input name="count" class="input" type="number" min="1" max="999" value="10" inputmode="numeric"><span>회</span></div></label>
        </div>
        <div class="field">
          <span class="field-label">예외 날짜 · 건너뛰기 (선택)</span>
          <div class="exc-add"><input id="recExcInput" class="input" type="date" aria-label="건너뛸 날짜"><button class="btn btn-quiet btn-sm" type="button" id="recExcAdd">${icon('plus', 13)} 추가</button></div>
          <div class="exc-list" id="recExcList"><span class="exc-empty">예: 시험 날 · 공휴일처럼 빼고 싶은 날</span></div>
        </div>
        <p class="form-error" id="recError" role="alert"></p>
        <button class="btn btn-primary btn-block" type="submit">${icon('plus', 15)} 반복 규칙 추가</button>
      </form>
    </section>
    <section class="panel list-card">
      <div class="panel-head"><span class="overline">RULES</span><span class="panel-note">${st.recurrences.length}개</span></div>
      ${list}
      <div class="apply-box">
        <div>
          <strong>반복 규칙을 계획표로 펼치기</strong>
          <p>오늘부터 규칙에 해당하는 날에 일정을 만듭니다(종료 날짜·총 횟수·예외 날짜 반영). 이미 만든 날은 건너뜁니다.</p>
        </div>
        <button class="btn btn-primary" type="button" data-act="apply-rec">${icon('repeat', 15)} 펼치기</button>
      </div>
    </section>
  </div>`;
}

// ───────────────────────── 루틴 ─────────────────────────
function routineHTML(st) {
  const today = todayKey();
  const routines = st.routines;
  const doneCount = routines.filter((r) => routineDone(r, today)).length;
  const list = routines.length ? `<ul class="routine-list">${routines.map((r, idx) => {
    const done = routineDone(r, today);
    const streak = routineStreak(r, today);
    const week = routineLast7(r, today);
    return `<li class="routine-item ${done ? 'is-done' : ''}" style="--i:${idx}">
      <div class="rt-top">
        <div class="rt-name-wrap"><strong class="rt-name">${esc(r.name)}</strong><span class="rt-streak">${icon('bolt', 12)} 연속 ${streak}일</span></div>
        <button class="rt-check check ${done ? 'is-checked' : ''}" type="button" data-act="toggle-routine" data-id="${esc(r.id)}" aria-label="오늘 달성 체크" aria-pressed="${done}">
          <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true"><path d="M3 8.4l3.2 3.2L13 4.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
      <div class="rt-matrix" aria-label="최근 7일 달성">${week.map((d) => `<span class="rt-cell ${d.done ? 'is-on' : ''}" title="${d.date}"></span>`).join('')}</div>
      <div class="rt-foot"><span class="rt-labels"><i>6일 전</i><i>오늘</i></span>
        <button class="icon-btn icon-btn-sm" type="button" data-act="del-routine" data-id="${esc(r.id)}" aria-label="루틴 삭제">${icon('trash', 14)}</button></div>
    </li>`;
  }).join('')}</ul>` : `<div class="empty-block">${icon('circleCheck', 26)}<strong>아직 루틴이 없습니다</strong><span>매일 반복하고 싶은 습관을 추가하고 7일 점판으로 이어서 달성해 보세요.</span></div>`;

  return `<div class="manage-grid routine-grid">
    <section class="panel form-card">
      <div class="panel-head"><span class="overline">NEW ROUTINE</span><span class="panel-note">오늘 ${doneCount} / ${routines.length} 달성</span></div>
      <form class="form" id="routineForm" novalidate>
        <label class="field"><span class="field-label">루틴 · 습관</span><input name="name" class="input input-lg" maxlength="60" placeholder="예: 물 2L 마시기" autofocus></label>
        <p class="form-error" id="routineError" role="alert"></p>
        <button class="btn btn-primary btn-block" type="submit">${icon('plus', 15)} 루틴 추가</button>
      </form>
      <div class="routine-summary">
        <div class="bar"><span style="width:${routines.length ? Math.round((doneCount / routines.length) * 100) : 0}%"></span></div>
        <div class="routine-summary-row"><span>오늘 달성률</span><strong>${routines.length ? Math.round((doneCount / routines.length) * 100) : 0}%</strong></div>
      </div>
    </section>
    <section class="panel list-card">
      <div class="panel-head"><span class="overline">HABIT TRACKER</span><span class="panel-note">최근 7일</span></div>
      ${list}
    </section>
  </div>`;
}

// ───────────────────────── D-DAY ─────────────────────────
function ddayHTML(st) {
  const today = todayKey();
  const list = st.ddays.slice().sort((a, b) => a.date.localeCompare(b.date));
  const cards = list.length ? `<div class="dd-grid">${list.map((d, i) => {
    const n = daysBetween(today, d.date);
    return `<div class="dd-card ${n < 0 ? 'is-past' : ''} ${n === 0 ? 'is-today' : ''} reveal-item" style="--i:${i}">
      <div class="dd-top"><span class="dd-count">${ddayLabel(d.date, today)}</span>
        <button class="icon-btn icon-btn-sm" type="button" data-act="del-dday" data-id="${esc(d.id)}" aria-label="D-DAY 삭제">${icon('trash', 14)}</button></div>
      <strong class="dd-title">${esc(d.title)}</strong>
      <span class="dd-date">${formatKoreanDate(d.date)}</span>
      ${d.note ? `<p class="dd-note">${esc(d.note)}</p>` : ''}
    </div>`;
  }).join('')}</div>` : `<div class="empty-block">${icon('flag', 26)}<strong>등록한 D-DAY가 없습니다</strong><span>시험, 생일, 여행처럼 중요한 날을 등록하면 헤더와 캘린더에 카운트다운이 표시됩니다.</span></div>`;

  return `<div class="manage-grid dday-grid">
    <section class="panel form-card">
      <div class="panel-head"><span class="overline">NEW D-DAY</span><span class="panel-note">카운트다운</span></div>
      <form class="form" id="ddayForm" novalidate>
        <label class="field"><span class="field-label">제목</span><input name="title" class="input input-lg" maxlength="60" placeholder="예: 수능" autofocus></label>
        <label class="field"><span class="field-label">날짜</span><input name="date" class="input" type="date" value="${today}"></label>
        <label class="field"><span class="field-label">메모 (선택)</span><input name="note" class="input" maxlength="160" placeholder="예: 수능 당일"></label>
        <p class="form-error" id="ddayError" role="alert"></p>
        <button class="btn btn-primary btn-block" type="submit">${icon('plus', 15)} D-DAY 추가</button>
      </form>
    </section>
    <section class="panel list-card">
      <div class="panel-head"><span class="overline">COUNTDOWN</span><span class="panel-note">${list.length}개</span></div>
      ${cards}
    </section>
  </div>`;
}

// ───────────────────────── 통계 ─────────────────────────
function statsHTML(st) {
  const today = todayKey();
  const week = weekDates(today);
  const weekComp = completion(st.blocks, week);
  const cats = minutesByCategory(st.blocks, week, st.categories);
  const maxCat = Math.max(1, ...cats.map((c) => c.minutes));
  const daily = week.map((k, i) => ({ k, wd: WEEKDAY_KO[i], ...completion(st.blocks, [k]), isToday: k === today }));
  const focus7 = Array.from({ length: 7 }, (_, i) => { const k = addDays(today, i - 6); return { k, wd: WEEKDAY_KO[(parseDayMon0(k))], minutes: focusMinutesFor(st.focusLogs, [k]), isToday: k === today }; });
  const focusWeek = focusMinutesFor(st.focusLogs, week);
  const maxFocus = Math.max(1, ...focus7.map((f) => f.minutes));
  const weekMin = st.blocks.filter((b) => week.includes(b.date)).reduce((s, b) => s + Math.max(0, toMinutes(b.end) - toMinutes(b.start)), 0);
  const bestStreak = st.routines.length ? Math.max(...st.routines.map((r) => routineStreak(r, today))) : 0;

  const hbars = cats.map((c, ci) => {
    const pct = Math.round((c.minutes / maxCat) * 100);
    return `<div class="hbar-row" style="--i:${ci}">
      <span class="hbar-label"><i class="dot" style="--c:${esc(c.color)}"></i>${esc(c.name)}</span>
      <span class="hbar-track"><span class="hbar-fill" style="--w:${pct}%;--c:${esc(c.color)}"></span></span>
      <span class="hbar-val">${c.minutes ? formatDuration(c.minutes) : '–'}</span>
    </div>`;
  }).join('');

  const vb = daily.map((d, i) => `<div class="vbar-col ${d.isToday ? 'is-today' : ''}" style="--i:${i}">
      <span class="vbar-val">${d.total ? d.pct : '–'}</span>
      <span class="vbar-track"><span class="vbar-fill" style="--h:${d.total ? d.pct : 0}%"></span></span>
      <span class="vbar-label">${d.wd}</span>
    </div>`).join('');

  const vf = focus7.map((f, i) => `<div class="vbar-col focus ${f.isToday ? 'is-today' : ''}" style="--i:${i}">
      <span class="vbar-val">${f.minutes || '–'}</span>
      <span class="vbar-track"><span class="vbar-fill" style="--h:${Math.round((f.minutes / maxFocus) * 100)}%"></span></span>
      <span class="vbar-label">${f.wd}</span>
    </div>`).join('');

  return `<div class="stats-grid">
    <section class="panel stat-card stat-hero-card">
      <div class="panel-head"><span class="overline">WEEKLY COMPLETION</span><span class="panel-note">이번 주 · ${formatKoreanDate(week[0], { short: true })} – ${formatKoreanDate(week[6], { short: true })}</span></div>
      <div class="ring-box ring-box-lg">
        ${ringSVG(weekComp.pct, { size: 132, stroke: 6, cls: 'ring-svg' })}
        <div class="ring-center"><span class="ring-num" data-count="${weekComp.pct}" data-suffix="">0</span><span class="ring-unit">%</span></div>
      </div>
      <div class="stat-hero-row">
        <div class="kpi"><span class="kpi-label">완료</span><span class="kpi-val"><strong>${weekComp.done}</strong> / ${weekComp.total}</span></div>
        <div class="kpi"><span class="kpi-label">예정 시간</span><span class="kpi-val">${formatDuration(weekMin)}</span></div>
      </div>
    </section>
    <section class="panel stat-card">
      <div class="panel-head"><span class="overline">DAILY RATE</span><span class="panel-note">월 → 일 완료율 %</span></div>
      <div class="vbars">${vb}</div>
    </section>
    <section class="panel stat-card">
      <div class="panel-head"><span class="overline">ROUTINE STREAK</span><span class="panel-note">이번 주</span></div>
      <div class="stat-mini">
        <div class="stat-mini-big"><strong>${bestStreak}</strong><span>일 연속 달성</span></div>
        <div class="kpi"><span class="kpi-label">루틴</span><span class="kpi-val">${st.routines.length}개</span></div>
        <div class="kpi"><span class="kpi-label">오늘 달성</span><span class="kpi-val">${st.routines.filter((r) => routineDone(r, today)).length} / ${st.routines.length}</span></div>
      </div>
    </section>
    <section class="panel stat-card stat-card-wide">
      <div class="panel-head"><span class="overline">CATEGORY HOURS</span><span class="panel-note">이번 주 분류별 시간</span></div>
      <div class="hbars">${hbars}</div>
    </section>
    <section class="panel stat-card">
      <div class="panel-head"><span class="overline">FOCUS MINUTES</span><span class="panel-note">최근 7일 · 이번 주 ${focusWeek}분</span></div>
      <div class="vbars focus-bars">${vf}</div>
    </section>
  </div>`;
}

function parseDayMon0(k) { const d = parseKey(k); return (d.getDay() + 6) % 7; }

// ───────────────────────── 렌더 ─────────────────────────
export function renderManage(root) {
  const st = getState();
  const tab = ['inbox', 'auto', 'repeat', 'lecture', 'routine', 'dday', 'stats'].includes(ui.manageTab) ? ui.manageTab : 'inbox';
  const badges = { inbox: st.tasks.length, lecture: st.courses.length, dday: st.ddays.length };
  const content = {
    inbox: () => inboxHTML(st),
    auto: () => autoHTML(st, ui.lastAuto),
    repeat: () => repeatHTML(st),
    lecture: () => lectureHTML(st),
    routine: () => routineHTML(st),
    dday: () => ddayHTML(st),
    stats: () => statsHTML(st),
  };

  root.innerHTML = `
  <section class="view view-manage${ui.animate ? ' animate' : ''}" data-tab="${tab}">
    <div class="page-head reveal" style="--i:0">
      <div class="page-head-left">
        <div class="overline">CONTROL ROOM</div>
        <h1 class="page-title">목표 · 루틴 · 통계</h1>
        <div class="page-sub">할 일을 모아 스마트하게 배치하고, 반복·루틴·D-DAY·통계를 한 곳에서 관리합니다.</div>
      </div>
    </div>
    <div class="subtabs-wrap reveal" style="--i:1">
      <div class="subtabs" id="manageTabs" role="tablist">
        ${SUBTABS.map((t) => `<button class="subtab ${t.id === tab ? 'is-active' : ''}" type="button" role="tab" aria-selected="${t.id === tab}" data-tab="${t.id}">${icon(t.ico, 15)}<span>${t.label}</span>${badges[t.id] ? `<em class="count-badge">${badges[t.id]}</em>` : ''}</button>`).join('')}
        <span class="subtab-indicator" id="subtabIndicator"></span>
      </div>
    </div>
    <div class="manage-body" id="manageBody">${content[tab]()}</div>
  </section>`;

  // 하위 탭 인디케이터 위치
  const ind = root.querySelector('#subtabIndicator');
  const active = root.querySelector('.subtab.is-active');
  if (ind && active) {
    requestAnimationFrame(() => {
      ind.style.width = `${active.offsetWidth}px`;
      ind.style.transform = `translateX(${active.offsetLeft}px)`;
      ind.classList.add('is-ready');
      if (active.scrollIntoView) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    });
  }

  animateRings(root);
  for (const n of root.querySelectorAll('[data-count]')) countUp(n, Number(n.dataset.count), { suffix: n.dataset.suffix || '' });
  if (tab === 'lecture') bindLecture(root);
  bindManage(root, tab);
}

function bindManage(root, tab) {
  const st = () => getState();

  root.addEventListener('click', (e) => {
    const subtab = e.target.closest('.subtab');
    if (subtab) { if (subtab.dataset.tab !== tab) setManageTab(subtab.dataset.tab); return; }

    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.dataset.act;
    const id = actEl.dataset.id;

    if (act === 'goto-auto') { setManageTab('auto'); return; }
    if (act === 'del-task') {
      commit((d) => { d.tasks = d.tasks.filter((t) => t.id !== id); }, { label: '할 일 삭제' });
      toast('할 일을 삭제했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      return;
    }
    if (act === 'apply-rec') {
      const r = applyRecurrenceRange(28);
      if (r) {
        if (r.blocks.length) toast(`${r.blocks.length}개 일정을 펼쳤습니다${r.skipped ? ` (이미 있는 ${r.skipped}개는 건너뜀)` : ''}`, { tone: 'ok', actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
        else toast(r.skipped ? `이미 모두 만들어져 있습니다 (${r.skipped}개)` : '펼칠 일정이 없습니다');
      }
      return;
    }
    if (act === 'del-rec') {
      commit((d) => { d.recurrences = d.recurrences.filter((r) => r.id !== id); }, { label: '반복 규칙 삭제' });
      toast('반복 규칙을 삭제했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      return;
    }
    if (act === 'toggle-routine') {
      const today = todayKey();
      const cur = st().routines.find((r) => r.id === id);
      if (!cur) return;
      const willDone = !routineDone(cur, today);
      commit((d) => { const r = d.routines.find((x) => x.id === id); if (r) { if (willDone) r.log[today] = true; else delete r.log[today]; } }, { label: willDone ? '루틴 달성' : '루틴 해제', delay: 200 });
      if (willDone) {
        const after = st().routines.find((r) => r.id === id);
        const streak = routineStreak(after, today);
        if (streak > 0 && streak % 5 === 0) toast(`${streak}일 연속 달성 중입니다`);
      }
      return;
    }
    if (act === 'del-routine') {
      commit((d) => { d.routines = d.routines.filter((r) => r.id !== id); }, { label: '루틴 삭제' });
      toast('루틴을 삭제했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      return;
    }
    if (act === 'del-dday') {
      commit((d) => { d.ddays = d.ddays.filter((x) => x.id !== id); }, { label: 'D-DAY 삭제' });
      toast('D-DAY를 삭제했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      return;
    }
  });

  root.addEventListener('change', (e) => {
    const t = e.target;
    // 보관함
    // 자동 배치 설정
    if (t.id === 'autoDateInput') { commit((d) => { d.settings.autoDate = t.value || null; }, { label: '자동 배치 날짜', delay: 500 }); return; }
    if (t.id === 'autoStartInput') { commit((d) => { d.settings.autoStart = t.value; }, { label: '자동 배치 시간', delay: 500 }); return; }
    if (t.id === 'autoEndInput') { commit((d) => { d.settings.autoEnd = t.value; }, { label: '자동 배치 시간', delay: 500 }); return; }
    if (t.id === 'breakEnabledInput') { commit((d) => { d.settings.breakEnabled = t.checked; }, { label: '휴식 시간 설정', delay: 200 }); return; }
    if (t.id === 'breakStartInput') { commit((d) => { d.settings.breakStart = t.value; }, { label: '휴식 시간', delay: 500 }); return; }
    if (t.id === 'breakEndInput') { commit((d) => { d.settings.breakEnd = t.value; }, { label: '휴식 시간', delay: 500 }); return; }
    // 반복 규칙 토글
    if (t.dataset && t.dataset.act === 'toggle-rec') {
      commit((d) => { const r = d.recurrences.find((x) => x.id === t.dataset.id); if (r) r.active = t.checked; }, { label: t.checked ? '반복 규칙 켜기' : '반복 규칙 끄기', delay: 200 });
      return;
    }
  });

  // 반복 규칙 폼: 주기·간격·종료 조건·예외 날짜에 따라 필드 표시 갱신
  let recExceptions = [];
  const recFormEl = root.querySelector('#recForm');
  const recExcList = root.querySelector('#recExcList');
  const syncRecFields = () => {
    if (!recFormEl) return;
    const rule = recFormEl.elements.rule.value;
    const wd = root.querySelector('#recWeekdaysField');
    const dm = root.querySelector('#recDomField');
    const unit = root.querySelector('#recIntervalUnit');
    if (wd) wd.classList.toggle('is-hidden', rule !== 'weekly');
    if (dm) dm.classList.toggle('is-hidden', rule !== 'monthly');
    if (unit) unit.textContent = rule === 'daily' ? '일마다' : rule === 'monthly' ? '개월마다' : '주마다';
    const endType = recFormEl.elements.endType.value;
    const ed = root.querySelector('#recEndDateField');
    const cf = root.querySelector('#recCountField');
    if (ed) ed.classList.toggle('is-hidden', endType !== 'until');
    if (cf) cf.classList.toggle('is-hidden', endType !== 'count');
  };
  const renderRecExceptions = () => {
    if (!recExcList) return;
    recExcList.innerHTML = recExceptions.length
      ? recExceptions.slice().sort().map((d) => `<span class="exc-chip">${icon('skip', 11)}<span>${esc(d)}</span><button type="button" data-del-exc="${esc(d)}" aria-label="${esc(d)} 빼기">${icon('x', 11)}</button></span>`).join('')
      : '<span class="exc-empty">예: 시험 날 · 공휴일처럼 빼고 싶은 날</span>';
  };
  if (recFormEl) {
    recFormEl.elements.rule.addEventListener('change', syncRecFields);
    recFormEl.elements.endType.addEventListener('change', syncRecFields);
    const excInput = root.querySelector('#recExcInput');
    const excAdd = root.querySelector('#recExcAdd');
    if (excAdd && excInput) {
      excAdd.addEventListener('click', () => {
        const d = excInput.value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
        if (!recExceptions.includes(d)) recExceptions.push(d);
        excInput.value = '';
        renderRecExceptions();
      });
    }
    if (recExcList) {
      recExcList.addEventListener('click', (e) => {
        const btn = e.target.closest('[data-del-exc]');
        if (!btn) return;
        recExceptions = recExceptions.filter((d) => d !== btn.dataset.delExc);
        renderRecExceptions();
      });
    }
    syncRecFields();
  }

  // 자동 배치 실행
  const runBtn = root.querySelector('#runAutoBtn');
  if (runBtn) {
    runBtn.addEventListener('click', () => {
      runBtn.classList.add('is-loading'); runBtn.disabled = true;
      const res = runAutoSchedule();
      // 기본 설정이 바뀌어도 ui.lastAuto 반영을 위해 다시 그림
      emit('state');
      if (res && res.placed.length) setTimeout(() => toast('오늘 타임테이블에서 배치 결과를 확인해 보세요', { actionLabel: '보기', onAction: () => import('./nav.js').then((n) => n.go('today')), duration: 4200 }), 200);
    });
  }

  // 보관함 폼
  const taskForm = root.querySelector('#taskForm');
  if (taskForm) {
    taskForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const errEl = root.querySelector('#taskError');
      const title = taskForm.elements.title.value.trim();
      if (!title) { errEl.textContent = '할 일을 입력해 주세요.'; taskForm.elements.title.focus(); return; }
      const minutes = Math.max(5, Math.min(600, Math.round(Number(taskForm.elements.minutes.value) || 30)));
      const categoryId = taskForm.elements.categoryId.value;
      const priority = Number((taskForm.querySelector('input[name="priority"]:checked') || {}).value || 2);
      const deadline = taskForm.elements.deadline.value || null;
      const task = { id: uid('tsk'), title, minutes, priority, categoryId, deadline, done: false, createdAt: new Date().toISOString() };
      commit((d) => { d.tasks.push(task); }, { label: '할 일 추가' });
      toast(`보관함에 추가 · ${formatDuration(minutes)}`, { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      setTimeout(() => { const el = root.querySelector('#taskTitle'); if (el) el.focus(); }, 60);
    });
  }

  // 반복 규칙 폼
  const recForm = root.querySelector('#recForm');
  if (recForm) {
    recForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const errEl = root.querySelector('#recError');
      const title = recForm.elements.title.value.trim();
      if (!title) { errEl.textContent = '제목을 입력해 주세요.'; recForm.elements.title.focus(); return; }
      const s = toMinutes(recForm.elements.start.value), en = toMinutes(recForm.elements.end.value);
      if (!Number.isFinite(s) || !Number.isFinite(en)) { errEl.textContent = '시작·종료 시간을 입력해 주세요.'; return; }
      if (en <= s) { errEl.textContent = '종료 시간은 시작 시간보다 늦어야 합니다.'; return; }
      const rule = recForm.elements.rule.value;
      const interval = Math.max(1, Math.min(99, Math.round(Number(recForm.elements.interval.value) || 1)));
      const startDate = recForm.elements.startDate.value;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) { errEl.textContent = '시작 날짜를 선택해 주세요.'; return; }
      const rec = {
        id: uid('rec'), title, rule, interval, startDate, start: recForm.elements.start.value, end: recForm.elements.end.value,
        categoryId: recForm.elements.categoryId.value, active: true, createdAt: new Date().toISOString(),
      };
      if (rule === 'weekly') {
        const days = [...recForm.querySelectorAll('input[name="weekdays"]:checked')].map((c) => Number(c.value)).sort((a, b) => a - b);
        if (!days.length) { errEl.textContent = '요일을 하나 이상 선택해 주세요.'; return; }
        rec.weekdays = days;
        rec.weekday = days[0];
      }
      if (rule === 'monthly') rec.dayOfMonth = Math.max(1, Math.min(31, Number(recForm.elements.dayOfMonth.value) || 1));
      const endType = recForm.elements.endType.value;
      if (endType === 'until') {
        const endDate = recForm.elements.endDate.value;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(endDate)) { errEl.textContent = '종료 날짜를 선택해 주세요.'; return; }
        if (endDate < startDate) { errEl.textContent = '종료 날짜는 시작 날짜보다 빠를 수 없습니다.'; return; }
        rec.endDate = endDate;
      } else if (endType === 'count') {
        const count = Math.max(1, Math.min(999, Math.round(Number(recForm.elements.count.value) || 0)));
        if (!count) { errEl.textContent = '총 반복 횟수를 입력해 주세요.'; return; }
        rec.count = count;
      }
      if (recExceptions.length) rec.exceptions = [...new Set(recExceptions)].sort();
      commit((d) => { d.recurrences.push(rec); }, { label: '반복 규칙 추가' });
      toast('반복 규칙을 추가했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
    });
  }

  // 루틴 폼
  const routineForm = root.querySelector('#routineForm');
  if (routineForm) {
    routineForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const errEl = root.querySelector('#routineError');
      const name = routineForm.elements.name.value.trim();
      if (!name) { errEl.textContent = '루틴 이름을 입력해 주세요.'; routineForm.elements.name.focus(); return; }
      commit((d) => { d.routines.push({ id: uid('rtn'), name, createdAt: new Date().toISOString(), log: {} }); }, { label: '루틴 추가' });
      toast('루틴을 추가했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      setTimeout(() => { const el = root.querySelector('#routineForm input[name="name"]'); if (el) el.focus(); }, 60);
    });
  }

  // D-DAY 폼
  const ddayForm = root.querySelector('#ddayForm');
  if (ddayForm) {
    ddayForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const errEl = root.querySelector('#ddayError');
      const title = ddayForm.elements.title.value.trim();
      const date = ddayForm.elements.date.value;
      if (!title) { errEl.textContent = '제목을 입력해 주세요.'; ddayForm.elements.title.focus(); return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { errEl.textContent = '날짜를 선택해 주세요.'; return; }
      const note = ddayForm.elements.note.value.trim();
      commit((d) => { d.ddays.push({ id: uid('ddy'), title, date, note }); }, { label: 'D-DAY 추가' });
      toast('D-DAY를 추가했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
    });
  }
}
