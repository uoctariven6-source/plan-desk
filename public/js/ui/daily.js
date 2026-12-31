// ui/daily.js — 일간 타임테이블 (05:00–24:00 타임 그리드 · 드래그 이동/크기조절 · 현재 시간선 · 사이드 패널)
import { getState, commit, ui, undo } from '../store.js';
import { icon } from '../icons.js';
import { blocksOnDate, completion, courseProgress } from '../core/scheduler.js';
import { toMinutes, toHHMM, formatKoreanDate, formatDuration, todayKey, ddayLabel, daysBetween } from '../core/dates.js';
import { toast, ringSVG, animateRings, esc, paintColorFilter } from './widgets.js';
import { shiftDate, goToday, go } from './nav.js';
import { openBlockEditor } from './editors.js';
import { openScheduleInput } from './schedule-input.js';
import { blockColor, timelineSegments, paletteName } from '../schedule-parser.js';
import {
  subscribeTimer, getTimer, RING_C, toggle as timerToggle, reset as timerReset,
  setMode as timerSetMode, setCustomMinutes, attachBlock, minutesFor, fmt as fmtTimer, progress as timerProgress,
} from './timer.js';

export const HOUR_H = 54;
let justDragged = false;

// 타이머 DOM 참조 (단일 구독으로 제자리 갱신)
const timerRefs = {
  time: null, ring: null, modeLabel: null, status: null, toggleBtn: null, segs: null, thumb: null,
  custom: null, blockSel: null,
};

function updateTimerDom(T) {
  if (!timerRefs.time) return;
  const st = getState();
  timerRefs.time.textContent = fmtTimer(T.remainingSec);
  const p = timerProgress();
  if (timerRefs.ring) timerRefs.ring.style.strokeDashoffset = String(RING_C * (1 - p));
  timerRefs.modeLabel.textContent = T.mode === 'focus' ? '집중' : '휴식';
  if (timerRefs.status) {
    timerRefs.status.textContent = T.status === 'running' ? (T.mode === 'focus' ? '집중 중' : '휴식 중') : T.status === 'paused' ? '일시정지' : '준비됨';
    timerRefs.status.dataset.state = T.status;
  }
  if (timerRefs.toggleBtn) {
    const running = T.status === 'running';
    timerRefs.toggleBtn.innerHTML = running ? `${icon('pause', 15)} 일시정지` : `${T.status === 'paused' ? icon('play', 15) + ' 계속' : icon('play', 15) + ' 시작'}`;
    timerRefs.toggleBtn.classList.toggle('is-running', running);
  }
  if (timerRefs.segs) {
    timerRefs.segs.querySelectorAll('.seg').forEach((b) => b.classList.toggle('is-active', b.dataset.mode === T.mode));
    if (timerRefs.thumb) timerRefs.thumb.style.transform = `translateX(${T.mode === 'focus' ? '0%' : '100%'})`;
  }
  if (timerRefs.custom && document.activeElement !== timerRefs.custom) {
    timerRefs.custom.value = String(minutesFor(T.mode));
  }
}

subscribeTimer((T) => updateTimerDom(T));

function decorateBlocks(blocks, dayStart, dayEnd) {
  const items = blocks.map((b) => ({ b, s: toMinutes(b.start), e: toMinutes(b.end), lane: 0, lanes: 1 }));
  items.sort((a, b) => a.s - b.s || a.e - b.e);
  for (let i = 0; i < items.length; i++) {
    let clusterEnd = items[i].e;
    const lanes = [];
    const cluster = [];
    let j = i;
    while (j < items.length && items[j].s < clusterEnd) {
      clusterEnd = Math.max(clusterEnd, items[j].e);
      let placed = false;
      for (let l = 0; l < lanes.length; l++) {
        if (lanes[l] <= items[j].s) { lanes[l] = items[j].e; items[j].lane = l; placed = true; break; }
      }
      if (!placed) { items[j].lane = lanes.length; lanes.push(items[j].e); }
      cluster.push(items[j]);
      j++;
    }
    for (const c of cluster) c.lanes = lanes.length;
    i = j - 1;
  }
  return items;
}

function blockHTML(item, idx, dayStart, dayEnd, catMap, fallbackCat) {
  const b = item.b;
  const cat = catMap.get(b.categoryId) || fallbackCat;
  const color = blockColor(b, cat);
  const s = item.s, e = item.e;
  const top = ((Math.max(s, dayStart) - dayStart) / 60) * HOUR_H;
  const bottom = ((Math.min(e, dayEnd) - dayStart) / 60) * HOUR_H;
  const height = Math.max(20, bottom - top - 2);
  const dur = e - s;
  const sizeCls = height < 34 ? 'is-xs' : height < 56 ? 'is-sm' : '';
  const laneW = 100 / item.lanes;
  const left = item.lane * laneW;
  const fresh = ui.freshIds && ui.freshIds.has(b.id) ? 'is-fresh' : '';
  return `<div class="block ${b.done ? 'is-done' : ''} ${sizeCls} ${fresh}" data-id="${esc(b.id)}" data-color="${esc(color.toLowerCase())}" tabindex="0" role="button"
    style="top:${(top + 1).toFixed(1)}px;height:${height.toFixed(1)}px;--c:${esc(color)};left:${left}%;width:calc(${laneW}% - 6px);--i:${idx}"
    aria-label="${esc(b.title)} ${b.start}에서 ${b.end}까지">
    <span class="block-bar"></span>
    <div class="block-main">
      <div class="block-line1">
        <span class="block-title"><span class="strike">${esc(b.title)}</span></span>
        <button class="check ${b.done ? 'is-checked' : ''}" data-act="toggle" type="button" aria-label="완료 전환" aria-pressed="${b.done ? 'true' : 'false'}">
          <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M3 8.4l3.2 3.2L13 4.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>
      <div class="block-meta">
        <span class="bm-time">${b.start} – ${b.end}</span><span class="bm-dot"></span><span class="bm-cat">${esc(cat.name)}</span>
        ${height >= 56 ? `<span class="bm-dot"></span><span class="bm-dur">${formatDuration(dur)}</span>` : ''}
      </div>
    </div>
    ${height >= 34 ? '<span class="block-resize" data-resize aria-hidden="true"></span>' : ''}
  </div>`;
}

function dayVisualHTML(st, blocks, catMap, fallbackCat, isToday) {
  const segs = timelineSegments(blocks, catMap, fallbackCat);
  const segHTML = segs.map((s) => `<span class="tl-seg" role="button" tabindex="0" data-tl-id="${esc(s.id)}" data-tip="${esc(`${s.start} – ${s.end} · ${s.title}`)}" style="left:${s.left.toFixed(3)}%;width:${Math.max(0.25, s.width).toFixed(3)}%;--c:${esc(s.color)}" aria-label="${esc(`${s.start} ${s.title}`)}"></span>`).join('');
  let nowHTML = '';
  if (isToday) {
    const now = new Date();
    const p = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
    nowHTML = `<span class="tl-now" style="left:${p.toFixed(3)}%" aria-hidden="true"></span>`;
  }

  const legend = new Map();
  for (const b of blocks) {
    const c = blockColor(b, catMap.get(b.categoryId) || fallbackCat).toLowerCase();
    if (!legend.has(c)) legend.set(c, { color: c, count: 0, label: '' });
    const e = legend.get(c);
    e.count += 1;
    if (!e.label) {
      const cat = st.categories.find((x) => String(x.color).toLowerCase() === c);
      e.label = cat ? cat.name : paletteName(c);
    }
  }
  const legendHTML = legend.size
    ? `<div class="legend-strip" id="dayLegend" aria-label="색상 범례 · 클릭해 강조">${[...legend.values()].map((e) => `<button class="legend-chip" type="button" data-legend="${esc(e.color)}" style="--c:${esc(e.color)}" aria-pressed="false"><i></i><span>${esc(e.label)}</span><em>${e.count}</em></button>`).join('')}</div>`
    : '<span class="legend-empty">색깔 블록이 생기면 여기에 범례가 표시됩니다</span>';

  let lectureChip = '';
  if (st.courses.length) {
    let done = 0, total = 0;
    for (const c of st.courses) { const p = courseProgress(c, st.blocks); done += p.done; total += p.total; }
    lectureChip = `<button class="lecture-quick" type="button" data-act="go-lecture" title="인강 시간표 관리">${icon('playCircle', 14)}<span>인강</span><strong>${done}/${total}강</strong></button>`;
  }

  return `<div class="day-visual reveal" style="--i:1">
    <div class="tl-wrap" id="dayTimeline">
      <div class="tl-bar tl-bar-lg" id="dayTlBar">${segHTML}${nowHTML}</div>
      <div class="tl-ticks" aria-hidden="true"><span style="left:0">00</span><span style="left:25%">06</span><span style="left:50%">12</span><span style="left:75%">18</span><span style="left:100%">24</span></div>
      <div class="tl-tip" id="dayTlTip" hidden></div>
    </div>
    <div class="day-visual-foot">${legendHTML}<span class="spacer"></span>${lectureChip}</div>
  </div>`;
}

function panelCourses(st) {
  if (!st.courses.length) return '';
  const items = st.courses.slice(0, 4).map((c) => {
    const p = courseProgress(c, st.blocks);
    const color = c.color || '#4C6584';
    return `<button class="side-course" type="button" data-act="go-lecture" style="--c:${esc(color)}">
      <span class="sc-bar"></span>
      <span class="sc-main"><span class="sc-title">${esc(c.title)}</span><span class="sc-meta">${p.done} / ${p.total}강 · ${p.pct}%</span></span>
      <span class="sc-track"><i style="width:${p.pct}%"></i></span>
    </button>`;
  }).join('');
  return `<section class="panel panel-courses reveal" style="--i:4">
    <div class="panel-head"><span class="overline">LECTURES</span><button class="link-btn" type="button" data-act="go-lecture">인강 시간표 ${icon('arrowRight', 12)}</button></div>
    <div class="side-course-list">${items}</div>
  </section>`;
}

function panelProgress(st, date, comp, totalMin, focusMin) {
  const today = todayKey();
  return `<section class="panel panel-progress reveal" style="--i:2">
    <div class="panel-head"><span class="overline">PROGRESS</span><span class="panel-note">${date === today ? '오늘' : formatKoreanDate(date, { short: true })}</span></div>
    <div class="progress-body">
      <div class="ring-box ring-box-lg">
        ${ringSVG(comp.pct, { size: 116, stroke: 6, cls: 'ring-svg' })}
        <div class="ring-center"><span class="ring-num">${comp.pct}</span><span class="ring-unit">%</span></div>
      </div>
      <div class="kpi-list">
        <div class="kpi"><span class="kpi-label">완료한 일정</span><span class="kpi-val"><strong>${comp.done}</strong> / ${comp.total}</span></div>
        <div class="kpi"><span class="kpi-label">예정 시간</span><span class="kpi-val">${formatDuration(totalMin)}</span></div>
        <div class="kpi"><span class="kpi-label">집중 기록</span><span class="kpi-val">${focusMin}분</span></div>
      </div>
    </div>
  </section>`;
}

function panelTimer(st, date) {
  const s = st.settings;
  const T = getTimer();
  const blocks = blocksOnDate(st.blocks, date);
  const options = ['<option value="">연결 안 함</option>']
    .concat(blocks.map((b) => `<option value="${esc(b.id)}" ${T.blockId === b.id ? 'selected' : ''}>${b.start} ${esc(b.title)}</option>`)).join('');
  return `<section class="panel panel-timer reveal" style="--i:3">
    <div class="panel-head"><span class="overline">FOCUS TIMER</span><span class="panel-note timer-status" id="timerStatus" data-state="idle">준비됨</span></div>
    <div class="timer-card">
      <div class="timer-ring">
        <svg viewBox="0 0 120 120" class="ring-svg timer-svg" aria-hidden="true">
          <circle class="ring-track" cx="60" cy="60" r="54" fill="none" stroke-width="3"/>
          <circle class="ring-val timer-ring-val" cx="60" cy="60" r="54" fill="none" stroke-width="3" stroke-dasharray="${RING_C.toFixed(2)}" stroke-dashoffset="0"/>
        </svg>
        <div class="timer-center"><span class="timer-time" id="timerTime">${fmtTimer(T.remainingSec)}</span><span class="timer-mode-label" id="timerModeLabel">${T.mode === 'focus' ? '집중' : '휴식'}</span></div>
      </div>
      <div class="seg-control" id="timerModes">
        <span class="seg-thumb" style="transform:translateX(${T.mode === 'focus' ? '0%' : '100%'})"></span>
        <button type="button" class="seg ${T.mode === 'focus' ? 'is-active' : ''}" data-mode="focus">집중 ${s.pomodoroFocus}분</button>
        <button type="button" class="seg ${T.mode === 'break' ? 'is-active' : ''}" data-mode="break">휴식 ${s.pomodoroBreak}분</button>
      </div>
      <div class="timer-custom-row">
        <label class="mini-label" for="timerCustom">직접 설정</label>
        <div class="stepper"><input id="timerCustom" class="input input-sm" type="number" min="1" max="240" inputmode="numeric" value="${minutesFor(T.mode)}" aria-label="타이머 분"><span>분</span></div>
      </div>
      <label class="field field-compact">
        <span class="field-label">연결할 일정</span>
        <select class="input select" id="timerBlockSel">${options}</select>
      </label>
      <div class="timer-actions">
        <button class="btn btn-primary btn-block" type="button" id="timerToggleBtn">${T.status === 'running' ? `${icon('pause', 15)} 일시정지` : `${icon('play', 15)} 시작`}</button>
        <button class="icon-btn icon-btn-lg" type="button" id="timerResetBtn" aria-label="타이머 초기화" title="초기화">${icon('reset', 18)}</button>
      </div>
    </div>
  </section>`;
}

function panelDday(st) {
  const today = todayKey();
  const upcoming = st.ddays.slice().sort((a, b) => a.date.localeCompare(b.date)).filter((d) => daysBetween(today, d.date) >= 0).slice(0, 2);
  const list = upcoming.length
    ? `<ul class="dday-list">${upcoming.map((d) => {
      const n = daysBetween(today, d.date);
      return `<li class="dday-item">
        <span class="dday-badge ${n === 0 ? 'is-today' : ''}">${ddayLabel(d.date, today)}</span>
        <div class="dday-info"><strong>${esc(d.title)}</strong><span>${formatKoreanDate(d.date, { short: true })}${d.note ? ` · ${esc(d.note)}` : ''}</span></div>
      </li>`;
    }).join('')}</ul>`
    : `<div class="empty-mini">${icon('flag', 22)}<span>다가오는 D-DAY가 없습니다</span></div>`;
  return `<section class="panel panel-dday reveal" style="--i:4">
    <div class="panel-head"><span class="overline">D-DAY</span><button class="link-btn" type="button" data-act="manage-dday">관리 ${icon('arrowRight', 12)}</button></div>
    ${list}
    ${upcoming.length ? '' : '<button class="btn btn-quiet btn-sm btn-block" type="button" data-act="manage-dday">D-DAY 추가하기</button>'}
  </section>`;
}

export function renderDaily(root) {
  const st = getState();
  const date = ui.date;
  const today = todayKey();
  const isToday = date === today;
  const s = st.settings;
  const dayStart = toMinutes(s.dayStart);
  const dayEnd = toMinutes(s.dayEnd);
  const hours = Math.max(1, Math.round((dayEnd - dayStart) / 60));
  const blocks = blocksOnDate(st.blocks, date);
  const comp = completion(st.blocks, [date]);
  const totalMin = blocks.reduce((sum, b) => sum + Math.max(0, toMinutes(b.end) - toMinutes(b.start)), 0);
  const focusMin = st.focusLogs.filter((f) => f.date === date).reduce((sum, f) => sum + (Number(f.minutes) || 0), 0);
  const catMap = new Map(st.categories.map((c) => [c.id, c]));
  const fallbackCat = st.categories[st.categories.length - 1];

  const items = decorateBlocks(blocks, dayStart, dayEnd);
  const blocksHTML = items.map((it, i) => blockHTML(it, i, dayStart, dayEnd, catMap, fallbackCat)).join('');

  let nowHTML = '';
  if (isToday) {
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    if (mins >= dayStart && mins <= dayEnd) {
      const top = ((mins - dayStart) / 60) * HOUR_H;
      nowHTML = `<div class="now-line" id="nowLine" style="top:${top.toFixed(1)}px"><span class="now-time">${toHHMM(mins)}</span><span class="now-dot"></span></div>`;
    }
  }

  let lines = '';
  for (let i = 0; i < hours; i++) {
    const label = toHHMM(dayStart + i * 60);
    lines += `<div class="tt-line" style="top:${i * HOUR_H}px">
      <span class="tt-label">${label}</span>
      <button class="tt-add" type="button" data-add="${dayStart + i * 60}" aria-label="${label}에 일정 추가" title="${label}에 추가">${icon('plus', 12)}</button>
    </div>`;
  }
  lines += `<div class="tt-line tt-line-last" style="top:${hours * HOUR_H}px"><span class="tt-label">${toHHMM(dayEnd)}</span></div>`;

  const dateObj = new Date(`${date}T12:00:00`);
  const monthDay = `${dateObj.getMonth() + 1}월 ${dateObj.getDate()}일`;
  const weekday = ['일요일', '월요일', '화요일', '수요일', '목요일', '금요일', '토요일'][dateObj.getDay()];

  root.innerHTML = `
  <section class="view view-daily${ui.animate ? ' animate' : ''}">
    <div class="daily-layout">
      <div class="daily-main">
        <div class="day-head reveal" style="--i:0">
          <div class="day-head-left">
            <div class="overline">DAILY TIMETABLE</div>
            <h1 class="day-title">${monthDay} <span class="day-weekday">${weekday}</span>${isToday ? '<span class="today-tag">오늘</span>' : ''}</h1>
            <div class="day-sub">${dateObj.getFullYear()}년 · 일정 ${blocks.length}개 · ${formatDuration(totalMin)} 예정</div>
          </div>
          <div class="day-head-right">
            <div class="progress-mini">
              <div class="progress-mini-top"><span>완료율</span><strong>${comp.pct}%</strong></div>
              <div class="bar bar-thin"><span style="width:${comp.pct}%"></span></div>
            </div>
            <button class="btn btn-input" type="button" data-act="open-input">${icon('wand', 15)} 일과 입력</button>
            <button class="btn btn-primary btn-sm" type="button" data-act="add-block">${icon('plus', 15)} 새 일정</button>
            <div class="day-nav">
              <button class="icon-btn" type="button" data-act="prev-day" aria-label="이전 날">${icon('chevLeft', 18)}</button>
              <button class="btn btn-quiet btn-sm" type="button" data-act="today">오늘</button>
              <button class="icon-btn" type="button" data-act="next-day" aria-label="다음 날">${icon('chevRight', 18)}</button>
            </div>
          </div>
        </div>
        ${dayVisualHTML(st, blocks, catMap, fallbackCat, isToday)}
        <div class="timetable-wrap reveal" style="--i:2" id="ttWrap">
          <div class="timetable" id="timetable" style="height:${hours * HOUR_H + 1}px">
            <div class="tt-lines">${lines}</div>
            <div class="tt-blocks" id="ttBlocks">${blocksHTML || '<div class="tt-empty-hint"><span>비어 있는 하루입니다</span><span>시간을 눌러 첫 일정을 추가해 보세요</span></div>'}${nowHTML}</div>
          </div>
        </div>
      </div>
      <aside class="daily-side">
        ${panelProgress(st, date, comp, totalMin, focusMin)}
        ${panelCourses(st)}
        ${panelTimer(st, date)}
        ${panelDday(st)}
      </aside>
    </div>
  </section>`;

  // 타이머 DOM 참조 연결 + 현재 상태 반영
  timerRefs.time = root.querySelector('#timerTime');
  timerRefs.ring = root.querySelector('.timer-ring-val');
  timerRefs.modeLabel = root.querySelector('#timerModeLabel');
  timerRefs.status = root.querySelector('#timerStatus');
  timerRefs.toggleBtn = root.querySelector('#timerToggleBtn');
  timerRefs.segs = root.querySelector('#timerModes');
  timerRefs.thumb = root.querySelector('#timerModes .seg-thumb');
  timerRefs.custom = root.querySelector('#timerCustom');
  timerRefs.blockSel = root.querySelector('#timerBlockSel');
  if (timerRefs.blockSel) timerRefs.blockSel.value = getTimer().blockId || '';
  updateTimerDom(getTimer());

  animateRings(root);
  paintColorFilter(root, ui.colorFilter, '.block');

  if (ui.freshIds) {
    setTimeout(() => { ui.freshIds = null; }, 2200);
  }

  // 타임테이블 스크롤: 같은 날짜의 상태 변경이면 이전 스크롤 위치 유지, 아니면 현재 시각 근처(또는 07시)로
  const wrap = root.querySelector('#ttWrap');
  if (wrap) {
    const saved = ui.ttScroll;
    if (saved && saved.date === date) {
      wrap.scrollTop = saved.top;
    } else {
      const now = new Date();
      let focusMinute = dayStart + 120;
      if (isToday) focusMinute = now.getHours() * 60 + now.getMinutes() - 150;
      const top = Math.max(0, ((focusMinute - dayStart) / 60) * HOUR_H);
      wrap.scrollTop = Math.min(top, Math.max(0, wrap.scrollHeight - wrap.clientHeight));
    }
    let raf = 0;
    wrap.addEventListener('scroll', () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; ui.ttScroll = { date, top: wrap.scrollTop }; });
    }, { passive: true });
  }

  bindDaily(root, { date, dayStart, dayEnd });
}

function bindDaily(root, { date, dayStart, dayEnd }) {
  const st = () => getState();

  root.addEventListener('click', (e) => {
    const actEl = e.target.closest('[data-act]');
    if (actEl) {
      const act = actEl.dataset.act;
      if (act === 'prev-day') { shiftDate(-1); return; }
      if (act === 'next-day') { shiftDate(1); return; }
      if (act === 'today') { goToday(); return; }
      if (act === 'open-input') { openScheduleInput({ mode: 'daily', date }); return; }
      if (act === 'go-lecture') { go('manage', { manageTab: 'lecture' }); return; }
      if (act === 'add-block') { openBlockEditor({ date, start: '09:00', end: '10:00' }); return; }
      if (act === 'manage-dday') { go('manage', { manageTab: 'dday' }); return; }
      if (act === 'toggle') {
        const blk = actEl.closest('.block');
        if (!blk) return;
        const id = blk.dataset.id;
        const cur = st().blocks.find((b) => b.id === id);
        if (!cur) return;
        commit((d) => { const t = d.blocks.find((b) => b.id === id); if (t) { t.done = !t.done; t.updatedAt = new Date().toISOString(); } }, { label: tDoneLabel(!cur.done), delay: 200 });
        return;
      }
    }
    // 색상 범례 필터
    const lg = e.target.closest('[data-legend]');
    if (lg) {
      const c = lg.dataset.legend;
      ui.colorFilter = String(ui.colorFilter || '').toLowerCase() === String(c).toLowerCase() ? null : c;
      paintColorFilter(root, ui.colorFilter, '.block');
      return;
    }
    // 24시간 타임라인 조각 클릭 → 해당 블록으로 스크롤 + 강조
    const tlSeg = e.target.closest('.tl-seg');
    if (tlSeg) {
      const id = tlSeg.dataset.tlId;
      const blkEl = root.querySelector(`.block[data-id="${CSS.escape(id)}"]`);
      if (blkEl) {
        blkEl.scrollIntoView({ block: 'center', behavior: 'smooth' });
        blkEl.classList.remove('is-flash'); void blkEl.offsetWidth; blkEl.classList.add('is-flash');
        setTimeout(() => blkEl.classList.remove('is-flash'), 1300);
      }
      return;
    }
    const addBtn = e.target.closest('[data-add]');
    if (addBtn) {
      const start = Number(addBtn.dataset.add);
      const end = Math.min(dayEnd, start + 60);
      openBlockEditor({ date, start: toHHMM(start), end: toHHMM(end) });
      return;
    }
    // 타이머 버튼
    if (e.target.closest('#timerToggleBtn')) { timerToggle(); return; }
    if (e.target.closest('#timerResetBtn')) { timerReset(); return; }
    const seg = e.target.closest('#timerModes .seg');
    if (seg) { timerSetMode(seg.dataset.mode); return; }
    // 블록 클릭 → 편집 (드래그 직후는 무시)
    const blk = e.target.closest('.block');
    if (blk) {
      if (justDragged) { justDragged = false; return; }
      if (e.target.closest('[data-act]') || e.target.closest('[data-resize]')) return;
      const b = st().blocks.find((x) => x.id === blk.dataset.id);
      if (b) openBlockEditor({ block: b });
      return;
    }
    // 빈 타임라인 클릭 → 그 시간에 새 일정
    if (e.target.closest('#ttBlocks') || e.target.closest('#timetable')) {
      if (e.target.closest('.block') || e.target.closest('.tt-add')) return;
      const tt = root.querySelector('#timetable');
      const rect = tt.getBoundingClientRect();
      const y = e.clientY - rect.top;
      let mins = dayStart + Math.floor((y / HOUR_H) * 60 / 15) * 15;
      mins = Math.max(dayStart, Math.min(dayEnd - 15, mins));
      const end = Math.min(dayEnd, mins + 60);
      openBlockEditor({ date, start: toHHMM(mins), end: toHHMM(end) });
    }
  });

  // 타이머 컨트롤
  const custom = root.querySelector('#timerCustom');
  if (custom) custom.addEventListener('change', () => { setCustomMinutes(custom.value); });

  // 24시간 타임라인 호버 · 탭 툴팁
  const tlWrap = root.querySelector('#dayTimeline');
  if (tlWrap) {
    const tip = tlWrap.querySelector('#dayTlTip');
    const showTip = (seg) => {
      if (!tip || !seg) return;
      const wrapRect = tlWrap.getBoundingClientRect();
      const segRect = seg.getBoundingClientRect();
      const x = segRect.left + segRect.width / 2 - wrapRect.left;
      tip.textContent = seg.dataset.tip || '';
      tip.hidden = false;
      const half = (tip.offsetWidth || 120) / 2;
      tip.style.left = `${Math.max(half, Math.min(wrapRect.width - half, x))}px`;
    };
    const hideTip = () => { if (tip) tip.hidden = true; };
    tlWrap.addEventListener('pointermove', (e) => {
      const seg = e.target.closest('.tl-seg');
      if (seg) showTip(seg); else hideTip();
    });
    tlWrap.addEventListener('pointerleave', hideTip);
    tlWrap.addEventListener('focusin', (e) => {
      const seg = e.target.closest('.tl-seg');
      if (seg) { showTip(seg); seg.classList.add('is-active'); }
    });
    tlWrap.addEventListener('focusout', (e) => {
      const seg = e.target.closest('.tl-seg');
      if (seg) seg.classList.remove('is-active');
      hideTip();
    });
    tlWrap.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('.tl-seg')) { e.preventDefault(); e.target.closest('.tl-seg').click(); }
    });
  }

  const sel = root.querySelector('#timerBlockSel');
  if (sel) sel.addEventListener('change', () => { attachBlock(sel.value); });

  // 블록 드래그(이동) · 리사이즈
  root.addEventListener('pointerdown', (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const blkEl = e.target.closest('.block');
    if (!blkEl) return;
    if (e.target.closest('[data-act]') || e.target.closest('button')) return;
    const b = st().blocks.find((x) => x.id === blkEl.dataset.id);
    if (!b) return;
    const mode = e.target.closest('[data-resize]') ? 'resize' : 'move';
    beginBlockDrag(e, blkEl, b, mode, root);
  });

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const blkEl = e.target.closest('.block');
    if (blkEl && e.target === blkEl) {
      e.preventDefault();
      const b = st().blocks.find((x) => x.id === blkEl.dataset.id);
      if (b) openBlockEditor({ block: b });
    }
  });
}

function tDoneLabel(done) { return done ? '일정 완료' : '완료 해제'; }

function beginBlockDrag(e, blkEl, block, mode, root) {
  const dayStart = toMinutes(getState().settings.dayStart);
  const dayEnd = toMinutes(getState().settings.dayEnd);
  const startY = e.clientY;
  const origStart = toMinutes(block.start);
  const origEnd = toMinutes(block.end);
  const dur = origEnd - origStart;
  const pxPerMin = HOUR_H / 60;
  let moved = false;
  let newStart = origStart;
  let newEnd = origEnd;

  e.preventDefault();

  const onMove = (ev) => {
    const dy = ev.clientY - startY;
    if (!moved && Math.abs(dy) < 4) return;
    if (!moved) { moved = true; blkEl.classList.add(mode === 'move' ? 'is-dragging' : 'is-resizing'); document.body.classList.add('is-dragging-block'); }
    const deltaMin = Math.round(dy / pxPerMin / 15) * 15;
    if (mode === 'move') {
      newStart = Math.max(dayStart, Math.min(dayEnd - dur, origStart + deltaMin));
      blkEl.style.top = `${(((newStart - dayStart) / 60) * HOUR_H + 1).toFixed(1)}px`;
      const meta = blkEl.querySelector('.bm-time');
      if (meta) meta.textContent = `${toHHMM(newStart)} – ${toHHMM(newStart + dur)}`;
    } else {
      newEnd = Math.max(origStart + 15, Math.min(dayEnd, origEnd + deltaMin));
      blkEl.style.height = `${(((newEnd - origStart) / 60) * HOUR_H - 2).toFixed(1)}px`;
      const meta = blkEl.querySelector('.bm-time');
      if (meta) meta.textContent = `${toHHMM(origStart)} – ${toHHMM(newEnd)}`;
      const durEl = blkEl.querySelector('.bm-dur');
      if (durEl) durEl.textContent = formatDuration(newEnd - origStart);
    }
  };

  const onUp = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onUp);
    blkEl.classList.remove('is-dragging', 'is-resizing');
    document.body.classList.remove('is-dragging-block');
    if (!moved) return;
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 120);
    const now = new Date().toISOString();
    if (mode === 'move' && newStart !== origStart) {
      commit((d) => {
        const t = d.blocks.find((x) => x.id === block.id);
        if (t) { t.start = toHHMM(newStart); t.end = toHHMM(newStart + dur); t.date = block.date; t.updatedAt = now; }
      }, { label: '일정 이동', delay: 120 });
      toast(`${toHHMM(newStart)}로 옮겼습니다`, { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
    } else if (mode === 'resize' && newEnd !== origEnd) {
      commit((d) => {
        const t = d.blocks.find((x) => x.id === block.id);
        if (t) { t.end = toHHMM(newEnd); t.updatedAt = now; }
      }, { label: '일정 시간 변경', delay: 120 });
      toast(`${formatDuration(newEnd - origStart)}로 조정했습니다`, { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
    }
  };

  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}
