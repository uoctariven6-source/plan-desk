// ui/monthly.js — 월간 캘린더 (분류 점 · D-DAY 핀 · 밀도 막대 · 월별 계획/목표 스트립 · 날짜 선택 → 요약 패널)
import { getState, commit, ui, undo } from '../store.js';
import { icon } from '../icons.js';
import { completion, blocksOnDate } from '../core/scheduler.js';
import { toMinutes, monthMatrix, WEEKDAY_KO, todayKey, ddayLabel, daysBetween, formatKoreanDate, formatDuration, pad2, daysInMonth } from '../core/dates.js';
import { toast, ringSVG, animateRings, esc, uid } from './widgets.js';
import { shiftMonth, thisMonth, setSelectedDate, goDate } from './nav.js';
import { openBlockEditor } from './editors.js';
import { openScheduleInput } from './schedule-input.js';
import {
  parseMonthlyText, plansForMonth, monthlyPlanMap, planBadgeText,
  blockColor, DEFAULT_CATEGORIES,
} from '../schedule-parser.js';

const CHECK_SVG = '<svg viewBox="0 0 16 16" width="10" height="10" aria-hidden="true"><path d="M3 8.4l3.2 3.2L13 4.6" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function ensureCats(draft, items) {
  const have = new Set(draft.categories.map((c) => c.id));
  for (const it of items) {
    if (have.has(it.categoryId)) continue;
    const def = DEFAULT_CATEGORIES.find((c) => c.id === it.categoryId);
    if (def) { draft.categories.push({ ...def }); have.add(def.id); }
  }
}

function planColorOf(p, catMap, fallback) {
  if (p.color) return p.color;
  const c = catMap.get(p.categoryId) || fallback;
  return c ? c.color : '#8C7F6B';
}

function planChipHTML(p, catMap, fallback) {
  const color = planColorOf(p, catMap, fallback);
  return `<div class="plan-chip ${p.done ? 'is-done' : ''}" style="--c:${esc(color)}" data-plan-id="${esc(p.id)}" data-day="${p.day === null || p.day === undefined ? '' : p.day}" tabindex="0" role="button" title="${esc(p.title)}">
    <button class="pc-check check ${p.done ? 'is-checked' : ''}" type="button" data-act="toggle-plan" data-id="${esc(p.id)}" aria-label="완료 전환" aria-pressed="${p.done}">${CHECK_SVG}</button>
    <span class="pc-day">${esc(planBadgeText(p))}</span>
    <span class="pc-title">${esc(p.title)}</span>
    <button class="pc-del" type="button" data-act="del-plan" data-id="${esc(p.id)}" aria-label="계획 삭제">${icon('x', 11)}</button>
  </div>`;
}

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
  const ym = `${y}-${pad2(m)}`;

  const planMap = monthlyPlanMap(st.monthlyPlans, y, m);
  const monthPlans = plansForMonth(st.monthlyPlans, y, m)
    .slice()
    .sort((a, b) => (a.day === null ? -1 : a.day) - (b.day === null ? -1 : b.day) || String(a.createdAt).localeCompare(String(b.createdAt)));

  const ddayByDate = new Map();
  for (const d of st.ddays) { if (!ddayByDate.has(d.date)) ddayByDate.set(d.date, []); ddayByDate.get(d.date).push(d); }

  const sel = ui.selectedDate || today;

  const cellHTML = cells.map((k) => {
    const d = Number(k.slice(8, 10));
    const inM = Number(k.slice(5, 7)) === m;
    const blocks = blocksOnDate(st.blocks, k);
    const plans = planMap.get(k) || [];
    const dd = ddayByDate.get(k);
    const ddLabel = dd ? (Math.abs(daysBetween(today, k)) <= 0 ? 'D-DAY' : ddayLabel(k, today)) : '';
    const all = [
      ...plans.map((p) => ({ type: 'plan', p, color: planColorOf(p, catMap, fallbackCat) })),
      ...blocks.map((b) => ({ type: 'block', b, color: blockColor(b, catMap.get(b.categoryId) || fallbackCat) })),
    ];
    const shown = all.slice(0, 2).map((it) => {
      if (it.type === 'plan') {
        const p = it.p;
        return `<span class="mcell-item is-plan ${p.done ? 'is-done' : ''}" style="--c:${esc(it.color)}" title="${esc(planBadgeText(p))} ${esc(p.title)}"><i class="mi-dot"></i><span class="mi-title">${esc(p.title)}</span></span>`;
      }
      const b = it.b;
      return `<span class="mcell-item ${b.done ? 'is-done' : ''}" style="--c:${esc(it.color)}"><i class="mi-dot"></i><span class="mi-title">${esc(b.title)}</span></span>`;
    }).join('');
    const colorDots = [...new Set(all.map((it) => it.color))].slice(0, 5);
    const mins = blocks.reduce((s, b) => s + Math.max(0, toMinutes(b.end) - toMinutes(b.start)), 0);
    const density = Math.min(100, Math.round((mins / daySpan) * 100));
    const firstPlanColor = plans.length ? planColorOf(plans[0], catMap, fallbackCat) : '';
    return `<button class="mcell ${inM ? '' : 'is-other'} ${k === today ? 'is-today' : ''} ${k === sel ? 'is-selected' : ''} ${plans.length ? 'has-plan' : ''}" type="button" data-date="${k}" aria-label="${formatKoreanDate(k)} 일정 ${blocks.length}개 계획 ${plans.length}개">
      <span class="mcell-top">
        <span class="mcell-num">${d}</span>
        ${dd ? `<span class="mcell-dday" title="${esc(dd[0].title)}">${ddLabel}</span>` : ''}
      </span>
      <span class="mcell-body">
        ${shown}
        ${all.length > 2 ? `<span class="mcell-more">+${all.length - 2}</span>` : ''}
      </span>
      <span class="mcell-foot">
        ${plans.length ? `<span class="mcell-planbar" style="--c:${esc(firstPlanColor)}"></span>` : ''}
        <span class="mcell-dots">${colorDots.map((c) => `<i class="dot" style="--c:${esc(c)}"></i>`).join('')}</span>
        <span class="mcell-density" title="하루 밀도 ${density}%"><i style="width:${density}%"></i></span>
      </span>
    </button>`;
  }).join('');

  // 선택한 날 요약 패널
  const selObj = new Date(`${sel}T12:00:00`);
  const selBlocks = blocksOnDate(st.blocks, sel);
  const selPlans = planMap.get(sel) || [];
  const selComp = completion(st.blocks, [sel]);
  const selMin = selBlocks.reduce((s, b) => s + Math.max(0, toMinutes(b.end) - toMinutes(b.start)), 0);
  const selPlanList = selPlans.length ? `<div class="mside-plans">${selPlans.map((p) => {
    const color = planColorOf(p, catMap, fallbackCat);
    return `<div class="mside-plan ${p.done ? 'is-done' : ''}" style="--c:${esc(color)}">
      <button class="pc-check check ${p.done ? 'is-checked' : ''}" type="button" data-act="toggle-plan" data-id="${esc(p.id)}" aria-label="완료 전환" aria-pressed="${p.done}">${CHECK_SVG}</button>
      <div class="msp-main"><span class="msp-title"><span class="strike">${esc(p.title)}</span></span><span class="msp-meta">${esc(planBadgeText(p))} · 월별 ${p.kind === 'goal' ? '목표' : '계획'}</span></div>
    </div>`;
  }).join('')}</div>` : '';
  const selList = selBlocks.length ? selBlocks.map((b) => {
    const c = catMap.get(b.categoryId) || fallbackCat;
    const color = blockColor(b, c);
    return `<button class="mside-item ${b.done ? 'is-done' : ''}" type="button" data-edit="${esc(b.id)}" style="--c:${esc(color)}">
      <span class="msi-time">${b.start}</span>
      <span class="msi-main"><span class="msi-title"><span class="strike">${esc(b.title)}</span></span><span class="msi-cat">${esc(c.name)} · ${formatDuration(toMinutes(b.end) - toMinutes(b.start))}</span></span>
      <span class="msi-arrow">${icon('chevRight', 14)}</span>
    </button>`;
  }).join('') : (!selPlans.length ? `<div class="empty-mini">${icon('calendar', 22)}<span>이 날은 비어 있습니다</span></div>` : '');

  const chips = monthPlans.length ? monthPlans.map((p) => planChipHTML(p, catMap, fallbackCat)).join('') : '';

  root.innerHTML = `
  <section class="view view-monthly${ui.animate ? ' animate' : ''}">
    <div class="page-head reveal" style="--i:0">
      <div class="page-head-left">
        <div class="overline">MONTHLY CALENDAR</div>
        <h1 class="page-title">${y}년 ${m}월</h1>
        <div class="page-sub">이번 달 일정 ${monthBlocks.length}개 · 완료율 ${monthComp.pct}% · 월별 계획 ${monthPlans.length}개 · D-DAY ${st.ddays.filter((d) => inMonth.includes(d.date)).length}개</div>
      </div>
      <div class="page-head-right">
        <button class="btn btn-input" type="button" data-act="open-month-input">${icon('wand', 15)} 일과 입력</button>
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
    <div class="month-plan-panel reveal" style="--i:1" id="monthPlanPanel">
      <div class="mpp-head">
        <div class="mpp-title"><span class="overline">MONTHLY PLAN</span><strong>월별 계획 · 목표</strong><em>${monthPlans.length}</em></div>
        <form class="mpp-add" id="monthQuickForm" novalidate>
          <input id="monthQuickAdd" class="input" maxlength="120" autocomplete="off" placeholder="빠른 추가 · 예: 15일 모의고사 / 목표: 수학 기출 1회독" aria-label="월별 계획 빠른 추가">
          <button class="btn btn-primary btn-sm" id="monthQuickAddBtn" type="submit">${icon('plus', 13)} 추가</button>
        </form>
        <button class="btn btn-quiet btn-sm" type="button" data-act="open-month-input">${icon('list', 14)} 월별 계획 입력</button>
      </div>
      <div class="mpp-chips" id="monthPlanChips">${chips || '<span class="mpp-empty">이 달의 계획이나 목표를 적어 보세요 · 15일 모의고사 · 10일-12일 가족 여행 · 매월 1일 목표 점검 · 목표: 수학 기출 1회독</span>'}</div>
    </div>
    <div class="month-layout reveal" style="--i:2">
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
        ${selPlanList}
        <div class="mside-list">${selList}</div>
        <div class="mside-actions">
          <button class="btn btn-primary btn-block" type="button" data-act="add-on-day">${icon('plus', 15)} 이 날에 일정 추가</button>
          <button class="btn btn-quiet btn-block" type="button" data-act="open-day">${icon('clock', 15)} 타임테이블 열기</button>
        </div>
      </aside>
    </div>
  </section>`;

  animateRings(root);
  bindMonthly(root, sel, y, m);
}

function bindMonthly(root, sel, y, m) {
  const ym = `${y}-${pad2(m)}`;
  const maxDay = daysInMonth(y, m);

  root.addEventListener('click', (e) => {
    const actEl = e.target.closest('[data-act]');
    if (actEl) {
      const act = actEl.dataset.act;
      if (act === 'prev-month') { shiftMonth(-1); return; }
      if (act === 'next-month') { shiftMonth(1); return; }
      if (act === 'this-month') { thisMonth(); return; }
      if (act === 'add-on-day') { openBlockEditor({ date: sel, start: '09:00', end: '10:00' }); return; }
      if (act === 'open-day') { goDate('today', sel); return; }
      if (act === 'open-month-input') { openScheduleInput({ mode: 'monthly', date: sel }); return; }
      if (act === 'del-plan') {
        const id = actEl.dataset.id;
        commit((d) => { d.monthlyPlans = d.monthlyPlans.filter((p) => p.id !== id); }, { label: '월별 계획 삭제' });
        toast('월별 계획을 삭제했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
        return;
      }
      if (act === 'toggle-plan') {
        const id = actEl.dataset.id;
        const cur = getState().monthlyPlans.find((p) => p.id === id);
        if (!cur) return;
        commit((d) => { const p = d.monthlyPlans.find((x) => x.id === id); if (p) { p.done = !p.done; p.updatedAt = new Date().toISOString(); } }, { label: !cur.done ? '월별 계획 완료' : '월별 계획 완료 해제', delay: 200 });
        return;
      }
    }
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const b = getState().blocks.find((x) => x.id === editBtn.dataset.edit);
      if (b) openBlockEditor({ block: b });
      return;
    }
    const chip = e.target.closest('.plan-chip');
    if (chip) {
      if (e.target.closest('button')) return;
      const day = chip.dataset.day;
      if (day) {
        const d = Math.max(1, Math.min(maxDay, Number(day)));
        setSelectedDate(`${ym}-${pad2(d)}`);
      }
      return;
    }
    const cell = e.target.closest('.mcell');
    if (cell) {
      setSelectedDate(cell.dataset.date);
      return;
    }
  });

  root.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const chip = e.target.closest('.plan-chip');
    if (chip && e.target === chip) {
      e.preventDefault();
      const day = chip.dataset.day;
      if (day) setSelectedDate(`${ym}-${pad2(Math.max(1, Math.min(maxDay, Number(day))))}`);
    }
  });

  // 월별 계획 인라인 빠른 추가
  const form = root.querySelector('#monthQuickForm');
  const input = root.querySelector('#monthQuickAdd');
  if (form && input) {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) { input.focus(); return; }
      const parsed = parseMonthlyText(text, { year: y, month: m });
      if (parsed.errors.length || !parsed.items.length) {
        const msg = parsed.errors.length ? parsed.errors[0].message : '형식에 맞지 않습니다 (예: 15일 모의고사)';
        toast(msg, { tone: 'warn' });
        input.classList.remove('shake'); void input.offsetWidth; input.classList.add('shake');
        input.focus();
        return;
      }
      const item = parsed.items[0];
      const now = new Date().toISOString();
      const plan = {
        id: uid('mpl'), month: ym, day: item.day, endDay: item.endDay, recurring: item.recurring, kind: item.kind,
        title: item.title, categoryId: item.categoryId, color: item.color, done: false, createdAt: now, updatedAt: now,
      };
      commit((d) => { ensureCats(d, [item]); d.monthlyPlans.push(plan); }, { label: '월별 계획 추가' });
      toast(`월별 계획 추가 · ${item.kind === 'goal' ? '목표' : planBadgeText(plan)} ${item.title}`, { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
    });
  }
}

export { commit, toast, undo };
