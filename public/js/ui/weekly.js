// ui/weekly.js — 주간 보드 (월~일 7열 · 일별 완료율 막대 · 드래그로 다른 날로 이동 · 날짜 눌러 일간 보기)
import { getState, commit, ui, undo } from '../store.js';
import { icon } from '../icons.js';
import { completion, blocksOnDate, courseProgress } from '../core/scheduler.js';
import { toMinutes, weekDates, WEEKDAY_KO, todayKey, addDays, formatKoreanDate, formatDuration, parseKey } from '../core/dates.js';
import { toast, animateRings, esc, paintColorFilter } from './widgets.js';
import { goDate, goToday, shiftDate, go } from './nav.js';
import { openBlockEditor } from './editors.js';
import { openScheduleInput } from './schedule-input.js';
import { blockColor, timelineSegments, paletteName } from '../schedule-parser.js';

export function renderWeekly(root) {
  const st = getState();
  const dates = weekDates(ui.date);
  const today = todayKey();
  const catMap = new Map(st.categories.map((c) => [c.id, c]));
  const fallbackCat = st.categories[st.categories.length - 1];
  const week = completion(st.blocks, dates);
  const weekMin = st.blocks.filter((b) => dates.includes(b.date)).reduce((s, b) => s + Math.max(0, toMinutes(b.end) - toMinutes(b.start)), 0);

  const first = parseKey(dates[0]), last = parseKey(dates[6]);
  const rangeLabel = `${first.getFullYear()}년 ${first.getMonth() + 1}월 ${first.getDate()}일 – ${last.getMonth() + 1}월 ${last.getDate()}일`;
  const weekNo = (() => { const d = parseKey(dates[3]); const t = new Date(d.getFullYear(), 0, 1); return Math.ceil((((d - t) / 86400000) + t.getDay() + 1) / 7); })();

  const legend = new Map();
  for (const b of st.blocks) {
    if (!dates.includes(b.date)) continue;
    const c = blockColor(b, catMap.get(b.categoryId) || fallbackCat).toLowerCase();
    if (!legend.has(c)) legend.set(c, { color: c, count: 0, label: '' });
    const e = legend.get(c); e.count += 1;
    if (!e.label) {
      const cat = st.categories.find((x) => String(x.color).toLowerCase() === c);
      e.label = cat ? cat.name : paletteName(c);
    }
  }
  const legendHTML = legend.size
    ? `<div class="legend-strip week-legend reveal" style="--i:1" id="weekLegend" aria-label="색상 범례 · 클릭해 강조">${[...legend.values()].map((e) => `<button class="legend-chip" type="button" data-legend="${esc(e.color)}" style="--c:${esc(e.color)}" aria-pressed="false"><i></i><span>${esc(e.label)}</span><em>${e.count}</em></button>`).join('')}</div>`
    : '';

  let lectureChip = '';
  if (st.courses.length) {
    let done = 0, total = 0;
    for (const c of st.courses) { const p = courseProgress(c, st.blocks); done += p.done; total += p.total; }
    lectureChip = `<button class="lecture-quick" type="button" data-act="go-lecture" title="인강 시간표 관리">${icon('playCircle', 14)}<span>인강</span><strong>${done}/${total}강</strong></button>`;
  }

  const cols = dates.map((k, di) => {
    const d = parseKey(k);
    const isToday = k === today;
    const blocks = blocksOnDate(st.blocks, k);
    const c = completion(st.blocks, [k]);
    const mins = blocks.reduce((s, b) => s + Math.max(0, toMinutes(b.end) - toMinutes(b.start)), 0);
    const segs = timelineSegments(blocks, catMap, fallbackCat);
    const miniBar = `<div class="wc-timeline" aria-hidden="true">${segs.map((s) => `<span class="wct-seg" style="left:${s.left.toFixed(3)}%;width:${Math.max(0.6, s.width).toFixed(3)}%;--c:${esc(s.color)}"></span>`).join('')}</div>`;
    const items = blocks.length ? blocks.map((b, bi) => {
      const cat = catMap.get(b.categoryId) || fallbackCat;
      const color = blockColor(b, cat);
      const fresh = ui.freshIds && ui.freshIds.has(b.id) ? 'is-fresh' : '';
      return `<div class="week-block ${b.done ? 'is-done' : ''} ${fresh}" draggable="true" data-id="${esc(b.id)}" data-color="${esc(color.toLowerCase())}" style="--c:${esc(color)};--i2:${bi}" tabindex="0" role="button" aria-label="${esc(b.title)} ${b.start}">
        <span class="wb-bar"></span>
        <div class="wb-main">
          <span class="wb-time">${b.start} – ${b.end}</span>
          <span class="wb-title"><span class="strike">${esc(b.title)}</span></span>
        </div>
        <button class="check ${b.done ? 'is-checked' : ''}" type="button" data-act="toggle" aria-label="완료 전환" aria-pressed="${b.done}">
          <svg viewBox="0 0 16 16" width="11" height="11" aria-hidden="true"><path d="M3 8.4l3.2 3.2L13 4.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      </div>`;
    }).join('') : '<div class="week-empty">비어 있음</div>';

    return `<div class="week-col ${isToday ? 'is-today' : ''} ${di >= 5 ? 'is-weekend' : ''}" data-date="${k}">
      <button class="week-col-head" type="button" data-act="open-day" data-date="${k}" title="${formatKoreanDate(k)} 타임테이블 열기">
        <div class="wc-top"><span class="wc-day">${WEEKDAY_KO[di]}</span><span class="wc-date">${d.getDate()}</span></div>
        <div class="wc-meta"><span class="wc-pct">${c.pct}%</span><span class="wc-count">${c.done}/${c.total}</span></div>
        ${miniBar}
        <div class="bar bar-thin"><span style="width:${c.pct}%"></span></div>
      </button>
      <div class="week-col-body" data-drop="${k}">
        ${items}
        <button class="week-add" type="button" data-act="add-day" data-date="${k}">${icon('plus', 13)} 추가</button>
      </div>
      <div class="week-col-foot">${mins ? formatDuration(mins) : '&nbsp;'}</div>
    </div>`;
  }).join('');

  root.innerHTML = `
  <section class="view view-weekly${ui.animate ? ' animate' : ''}">
    <div class="page-head reveal" style="--i:0">
      <div class="page-head-left">
        <div class="overline">WEEKLY BOARD</div>
        <h1 class="page-title">${rangeLabel}</h1>
        <div class="page-sub">${first.getFullYear()}년 ${weekNo}주차 · 일정 ${week.total}개 · 완료 ${week.done}개 · ${formatDuration(weekMin)} 예정</div>
      </div>
      <div class="page-head-right">
        <button class="btn btn-input" type="button" data-act="open-input">${icon('wand', 15)} 일과 입력</button>
        ${lectureChip}
        <div class="progress-mini progress-mini-wide">
          <div class="progress-mini-top"><span>주간 완료율</span><strong>${week.pct}%</strong></div>
          <div class="bar bar-thin"><span style="width:${week.pct}%"></span></div>
        </div>
        <div class="day-nav">
          <button class="icon-btn" type="button" data-act="prev-week" aria-label="이전 주">${icon('chevLeft', 18)}</button>
          <button class="btn btn-quiet btn-sm" type="button" data-act="this-week">이번 주</button>
          <button class="icon-btn" type="button" data-act="next-week" aria-label="다음 주">${icon('chevRight', 18)}</button>
        </div>
      </div>
    </div>
    ${legendHTML}
    <div class="week-grid reveal" style="--i:2" id="weekGrid">${cols}</div>
  </section>`;

  animateRings(root);
  paintColorFilter(root, ui.colorFilter, '.week-block');
  if (ui.freshIds) {
    setTimeout(() => { ui.freshIds = null; }, 2200);
  }
  bindWeekly(root);
}

function bindWeekly(root) {
  let dragId = null;

  root.addEventListener('click', (e) => {
    const actEl = e.target.closest('[data-act]');
    if (actEl) {
      const act = actEl.dataset.act;
      if (act === 'prev-week') { shiftDate(-7); return; }
      if (act === 'next-week') { shiftDate(7); return; }
      if (act === 'this-week') { goToday(); return; }
      if (act === 'open-input') { openScheduleInput({ mode: 'weekly', date: ui.date }); return; }
      if (act === 'go-lecture') { go('manage', { manageTab: 'lecture' }); return; }
      if (act === 'open-day') { goDate('today', actEl.dataset.date); return; }
      if (act === 'add-day') { openBlockEditor({ date: actEl.dataset.date, start: '09:00', end: '10:00' }); return; }
      if (act === 'toggle') {
        const el = actEl.closest('.week-block');
        if (!el) return;
        const id = el.dataset.id;
        const cur = getState().blocks.find((b) => b.id === id);
        if (!cur) return;
        commit((d) => { const t = d.blocks.find((b) => b.id === id); if (t) { t.done = !t.done; t.updatedAt = new Date().toISOString(); } }, { label: cur.done ? '완료 해제' : '일정 완료', delay: 200 });
        return;
      }
    }
    const lg = e.target.closest('[data-legend]');
    if (lg) {
      const c = lg.dataset.legend;
      ui.colorFilter = String(ui.colorFilter || '').toLowerCase() === String(c).toLowerCase() ? null : c;
      paintColorFilter(root, ui.colorFilter, '.week-block');
      return;
    }
    const wb = e.target.closest('.week-block');
    if (wb && !e.target.closest('[data-act]')) {
      const b = getState().blocks.find((x) => x.id === wb.dataset.id);
      if (b) openBlockEditor({ block: b });
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const wb = e.target.closest('.week-block');
    if (wb && e.target === wb) {
      e.preventDefault();
      const b = getState().blocks.find((x) => x.id === wb.dataset.id);
      if (b) openBlockEditor({ block: b });
    }
  });

  // 드래그로 다른 날로 이동
  root.addEventListener('dragstart', (e) => {
    const wb = e.target.closest('.week-block');
    if (!wb) return;
    dragId = wb.dataset.id;
    wb.classList.add('is-dragging');
    try { e.dataTransfer.setData('text/plain', dragId); e.dataTransfer.effectAllowed = 'move'; } catch (_) { /* noop */ }
  });
  root.addEventListener('dragend', (e) => {
    const wb = e.target.closest('.week-block');
    if (wb) wb.classList.remove('is-dragging');
    root.querySelectorAll('.week-col-body.is-over').forEach((n) => n.classList.remove('is-over'));
    dragId = null;
  });
  root.addEventListener('dragover', (e) => {
    const zone = e.target.closest('.week-col-body');
    if (!zone || !dragId) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch (_) { /* noop */ }
    root.querySelectorAll('.week-col-body.is-over').forEach((n) => { if (n !== zone) n.classList.remove('is-over'); });
    zone.classList.add('is-over');
  });
  root.addEventListener('dragleave', (e) => {
    const zone = e.target.closest('.week-col-body');
    if (zone && !zone.contains(e.relatedTarget)) zone.classList.remove('is-over');
  });
  root.addEventListener('drop', (e) => {
    const zone = e.target.closest('.week-col-body');
    if (!zone) return;
    e.preventDefault();
    zone.classList.remove('is-over');
    const id = dragId || (() => { try { return e.dataTransfer.getData('text/plain'); } catch (_) { return ''; } })();
    const target = zone.dataset.drop;
    const cur = getState().blocks.find((b) => b.id === id);
    if (!cur || !target || cur.date === target) return;
    const from = cur.date;
    commit((d) => { const t = d.blocks.find((b) => b.id === id); if (t) { t.date = target; t.updatedAt = new Date().toISOString(); } }, { label: '일정 날짜 이동', delay: 150 });
    toast(`${formatKoreanDate(from, { short: true })}에서 ${formatKoreanDate(target, { short: true })}로 옮겼습니다`, {
      actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); },
    });
  });
}
