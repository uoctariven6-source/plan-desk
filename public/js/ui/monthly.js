// ui/monthly.js — 월간 캘린더 (분류 점 · D-DAY 핀 · 밀도 막대 · 날짜 선택 → 요약 패널)
import { getState, commit, ui, undo } from '../store.js';
import { icon } from '../icons.js';
import { completion, blocksOnDate } from '../core/scheduler.js';
import { toMinutes, monthMatrix, WEEKDAY_KO, todayKey, ddayLabel, daysBetween, formatKoreanDate, formatDuration } from '../core/dates.js';
import { toast, ringSVG, animateRings, esc } from './widgets.js';
import { shiftMonth, thisMonth, setSelectedDate, goDate } from './nav.js';
import { openBlockEditor } from './editors.js';

export function renderMonthly(root) {
  const st = getState();
  const y = ui.monthY, m = ui.monthM;
  const today = todayKey();
  const cells = monthMatrix(y, m);
  const inMonth = cells.filter((k) => Number(k.slice(5, 7)) === m);
  const monthBlocks = st.blocks.filter((b) => inMonth.includes(b.date));
  const monthComp = completion(st.blocks, inMonth);
  const catMap = new Map(st.categories.map((c) => [c.id, c]));
  const fallbackCat = st.categories[st.categories.length - 1];
  const dayStart = toMinutes(st.settings.dayStart), dayEnd = toMinutes(st.settings.dayEnd);
  const daySpan = Math.max(60, dayEnd - dayStart);

  const ddayByDate = new Map();
  for (const d of st.ddays) { if (!ddayByDate.has(d.date)) ddayByDate.set(d.date, []); ddayByDate.get(d.date).push(d); }

  const sel = ui.selectedDate || today;

  const cellHTML = cells.map((k) => {
    const d = Number(k.slice(8, 10));
    const inM = Number(k.slice(5, 7)) === m;
    const blocks = blocksOnDate(st.blocks, k);
    const cats = [...new Set(blocks.map((b) => (catMap.get(b.categoryId) || fallbackCat).color))].slice(0, 5);
    const mins = blocks.reduce((s, b) => s + Math.max(0, toMinutes(b.end) - toMinutes(b.start)), 0);
    const density = Math.min(100, Math.round((mins / daySpan) * 100));
    const dd = ddayByDate.get(k);
    const ddLabel = dd ? (Math.abs(daysBetween(today, k)) <= 0 ? 'D-DAY' : ddayLabel(k, today)) : '';
    const items = blocks.slice(0, 2).map((b) => {
      const c = catMap.get(b.categoryId) || fallbackCat;
      return `<span class="mcell-item ${b.done ? 'is-done' : ''}"><i class="mi-dot" style="--c:${esc(c.color)}"></i><span class="mi-title">${esc(b.title)}</span></span>`;
    }).join('');
    return `<button class="mcell ${inM ? '' : 'is-other'} ${k === today ? 'is-today' : ''} ${k === sel ? 'is-selected' : ''}" type="button" data-date="${k}" aria-label="${formatKoreanDate(k)} 일정 ${blocks.length}개">
      <span class="mcell-top">
        <span class="mcell-num">${d}</span>
        ${dd ? `<span class="mcell-dday" title="${esc(dd[0].title)}">${ddLabel}</span>` : ''}
      </span>
      <span class="mcell-body">
        ${items}
        ${blocks.length > 2 ? `<span class="mcell-more">+${blocks.length - 2}</span>` : ''}
      </span>
      <span class="mcell-foot">
        <span class="mcell-dots">${cats.map((c) => `<i class="dot" style="--c:${esc(c)}"></i>`).join('')}</span>
        <span class="mcell-density" title="하루 밀도 ${density}%"><i style="width:${density}%"></i></span>
      </span>
    </button>`;
  }).join('');

  // 선택한 날 요약 패널
  const selObj = new Date(`${sel}T12:00:00`);
  const selBlocks = blocksOnDate(st.blocks, sel);
  const selComp = completion(st.blocks, [sel]);
  const selMin = selBlocks.reduce((s, b) => s + Math.max(0, toMinutes(b.end) - toMinutes(b.start)), 0);
  const selList = selBlocks.length ? selBlocks.map((b) => {
    const c = catMap.get(b.categoryId) || fallbackCat;
    return `<button class="mside-item ${b.done ? 'is-done' : ''}" type="button" data-edit="${esc(b.id)}" style="--c:${esc(c.color)}">
      <span class="msi-time">${b.start}</span>
      <span class="msi-main"><span class="msi-title"><span class="strike">${esc(b.title)}</span></span><span class="msi-cat">${esc(c.name)} · ${formatDuration(toMinutes(b.end) - toMinutes(b.start))}</span></span>
      <span class="msi-arrow">${icon('chevRight', 14)}</span>
    </button>`;
  }).join('') : `<div class="empty-mini">${icon('calendar', 22)}<span>이 날은 비어 있습니다</span></div>`;

  root.innerHTML = `
  <section class="view view-monthly${ui.animate ? ' animate' : ''}">
    <div class="page-head reveal" style="--i:0">
      <div class="page-head-left">
        <div class="overline">MONTHLY CALENDAR</div>
        <h1 class="page-title">${y}년 ${m}월</h1>
        <div class="page-sub">이번 달 일정 ${monthBlocks.length}개 · 완료율 ${monthComp.pct}% · D-DAY ${st.ddays.filter((d) => inMonth.includes(d.date)).length}개</div>
      </div>
      <div class="page-head-right">
        <div class="progress-mini progress-mini-wide">
          <div class="progress-mini-top"><span>월간 완료율</span><strong>${monthComp.pct}%</strong></div>
          <div class="bar bar-thin"><span style="width:${monthComp.pct}%"></span></div>
        </div>
        <div class="day-nav">
          <button class="icon-btn" type="button" data-act="prev-month" aria-label="이전 달">${icon('chevLeft', 18)}</button>
          <button class="btn btn-quiet btn-sm" type="button" data-act="this-month">이번 달</button>
          <button class="icon-btn" type="button" data-act="next-month" aria-label="다음 달">${icon('chevRight', 18)}</button>
        </div>
      </div>
    </div>
    <div class="month-layout reveal" style="--i:1">
      <div class="month-card">
        <div class="month-weekdays">${WEEKDAY_KO.map((w, i) => `<span class="${i >= 5 ? 'is-weekend' : ''}">${w}</span>`).join('')}</div>
        <div class="month-grid">${cellHTML}</div>
      </div>
      <aside class="month-side panel">
        <div class="panel-head">
          <span class="overline">DAY SUMMARY</span>
          <span class="panel-note">${sel === today ? '오늘' : ''}</span>
        </div>
        <div class="mside-head">
          <div>
            <div class="mside-date">${selObj.getMonth() + 1}월 ${selObj.getDate()}일</div>
            <div class="mside-week">${formatKoreanDate(sel)}</div>
          </div>
          <div class="ring-box ring-box-sm">
            ${ringSVG(selComp.pct, { size: 64, stroke: 4, cls: 'ring-svg' })}
            <div class="ring-center"><span class="ring-num ring-num-sm">${selComp.pct}</span><span class="ring-unit">%</span></div>
          </div>
        </div>
        <div class="mside-stats">
          <div class="kpi"><span class="kpi-label">일정</span><span class="kpi-val"><strong>${selComp.done}</strong> / ${selComp.total}</span></div>
          <div class="kpi"><span class="kpi-label">예정 시간</span><span class="kpi-val">${formatDuration(selMin)}</span></div>
        </div>
        <div class="bar bar-thin mside-bar"><span style="width:${selComp.pct}%"></span></div>
        <div class="mside-list">${selList}</div>
        <div class="mside-actions">
          <button class="btn btn-primary btn-block" type="button" data-act="add-on-day">${icon('plus', 15)} 이 날에 일정 추가</button>
          <button class="btn btn-quiet btn-block" type="button" data-act="open-day">${icon('clock', 15)} 타임테이블 열기</button>
        </div>
      </aside>
    </div>
  </section>`;

  animateRings(root);
  bindMonthly(root, sel);
}

function bindMonthly(root, sel) {
  root.addEventListener('click', (e) => {
    const actEl = e.target.closest('[data-act]');
    if (actEl) {
      const act = actEl.dataset.act;
      if (act === 'prev-month') { shiftMonth(-1); return; }
      if (act === 'next-month') { shiftMonth(1); return; }
      if (act === 'this-month') { thisMonth(); return; }
      if (act === 'add-on-day') { openBlockEditor({ date: sel, start: '09:00', end: '10:00' }); return; }
      if (act === 'open-day') { goDate('today', sel); return; }
    }
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const b = getState().blocks.find((x) => x.id === editBtn.dataset.edit);
      if (b) openBlockEditor({ block: b });
      return;
    }
    const cell = e.target.closest('.mcell');
    if (cell) {
      setSelectedDate(cell.dataset.date);
      return;
    }
  });
}

export { commit, toast, undo };
