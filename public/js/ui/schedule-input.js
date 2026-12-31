// ui/schedule-input.js — 일과 입력 · 자동 시각화 모달 (하루 일과 / 일주일 일과 / 월별 계획)
// 자연어 텍스트를 실시간 파싱 → 24시간 색상 타임라인 · 주간 7줄 바 · 월간 미니 캘린더 미리보기 → 계획표에 넣기
import { getState, commit, ui, undo } from '../store.js';
import { icon } from '../icons.js';
import { openOverlay, toast, esc, uid } from './widgets.js';
import {
  PALETTE, DEFAULT_CATEGORIES, parseScheduleText, parseMonthlyText, planBadgeText,
  monthlyPlanDates, paletteName, categoryName,
} from '../schedule-parser.js';
import {
  toMinutes, weekDates, weekStart, monthMatrix, WEEKDAY_KO, formatKoreanDate, formatDuration,
  pad2, parseKey,
} from '../core/dates.js';
import { go, goDate } from './nav.js';

const TEMPLATES = {
  daily: [
    { name: '수험생 하루', text: '07:00-07:30 기상 · 스트레칭\n08:00-10:00 수학 기출\n10:15-11:45 영어 지문 분석\n12:15-13:00 점심\n13:30-15:00 국어 문학 정리\n15:30-17:00 물리 역학 문제 풀이\n18:00-19:30 학원 수업\n20:00-21:00 오답노트 정리\n21:30-22:30 독서' },
    { name: '평일 직장인', text: '06:30-07:00 기상 · 스트레칭\n07:30-08:30 출근 준비\n09:00-12:00 업무\n12:00-13:00 점심\n13:00-18:00 업무 · 회의\n18:30-19:30 저녁\n20:00-21:00 러닝\n21:30-22:30 독서' },
    { name: '주말 균형', text: '08:00-08:30 기상\n09:00-10:30 수학 기출\n11:00-12:00 영어 듣기\n12:30-13:30 점심\n14:00-15:30 독서\n16:00-17:00 산책\n18:00-19:00 가족과 저녁\n20:00-21:00 주간 계획' },
  ],
  weekly: [
    { name: '수험생 주간', text: '매일 07:00-07:30 기상 · 스트레칭\n평일 08:00-10:00 수학 기출\n평일 10:15-11:45 영어 지문 분석\n평일 18:00-19:30 학원 수업\n월수금 20:00-21:00 러닝\n화목 20:00-21:30 오답노트 정리\n토 09:00-11:30 국어 모의고사\n일 10:00-11:30 밀린 오답 정리\n주말 14:00-15:00 독서' },
    { name: '직장인 주간', text: '매일 06:30-07:00 기상 · 스트레칭\n월~금 09:00-18:00 업무\n월~금 12:00-13:00 점심\n월수금 19:30-20:30 헬스\n화목 09:00-10:00 회의\n토 10:00-12:00 독서\n일 11:00-12:00 가족 약속' },
    { name: '주말 루틴', text: '평일 08:00-09:00 공부\n평일 19:00-20:00 운동\n토 09:00-11:00 수학 모의고사\n토 14:00-16:00 취미\n일 10:00-12:00 독서\n일 17:00-18:00 산책\n매일 07:00-07:30 기상' },
  ],
  monthly: [
    { name: '시험 달', text: '5일 시험 접수\n10일-12일 모의고사\n15일 학원 상담\n20일 목표 점검\n매월 1일 목표 점검\n목표: 수학 기출 1회독 끝내기' },
    { name: '여행 · 휴식 달', text: '10일-12일 가족 여행\n18일 친구 약속\n25일 생일\n매월 1일 목표 정리\n목표: 영어 단어 1000개 외우기' },
  ],
};

const PLACEHOLDERS = {
  daily: '예)\n07:00-07:30 기상\n09:00~11:30 수학 공부\n오후 2시-3시 반 독서\n19시-20시 30분 운동',
  weekly: '예)\n매일 07:00-07:30 기상\n월수금 19:00-20:30 헬스\n화목 18:00-20:00 학원\n월~금 09:00-18:00 업무\n주말 10:00-12:00 독서',
  monthly: '예)\n1일 시험 접수\n10일-12일 가족 여행\n15일 모의고사\n매월 1일 목표 점검\n목표: 수학 기출 1회독 끝내기',
};

const HINTS = {
  daily: '시간 범위 뒤에 할 일을 적으면 분류와 색을 자동으로 골라 24시간 타임라인에 그립니다.',
  weekly: '줄 앞에 요일을 붙이면 그 요일에만 배치됩니다 · 매일 · 평일 · 주말 · 월수금 · 화목 · 월~금',
  monthly: '날짜는 15일 · 10일-12일 · 매월 1일, 날짜 없는 목표는 목표: 로 시작하세요.',
};

const TAB_IDS = ['daily', 'weekly', 'monthly'];

function ensureCats(draft, items) {
  const have = new Set(draft.categories.map((c) => c.id));
  for (const it of items) {
    if (have.has(it.categoryId)) continue;
    const def = DEFAULT_CATEGORIES.find((c) => c.id === it.categoryId);
    if (def) { draft.categories.push({ ...def }); have.add(def.id); }
  }
}

function undoToast() {
  const l = undo();
  if (l) toast(`되돌림 · ${l}`);
}

export function openScheduleInput({ mode = 'daily', date = ui.date } = {}) {
  const st0 = getState();
  if (!st0) return null;
  const targetDate = date;
  let tab = TAB_IDS.includes(mode) ? mode : 'daily';
  let monthY, monthM;
  if (ui.view === 'month' && mode === 'monthly') { monthY = ui.monthY; monthM = ui.monthM; }
  else { const d = parseKey(date); monthY = d.getFullYear(); monthM = d.getMonth() + 1; }

  const textByTab = { daily: '', weekly: '', monthly: '' };
  const overrides = { daily: new Map(), weekly: new Map(), monthly: new Map() };
  const scopeByTab = { daily: 'add', weekly: 'add', monthly: 'add' };
  let swatchIdx = null;

  const ov = openOverlay({
    kind: 'modal',
    className: 'overlay-schedule',
    html: `
    <div class="si-modal" id="siModal">
      <header class="si-head">
        <div class="si-head-left">
          <div class="overline">SCHEDULE INPUT</div>
          <h2 class="si-title">일과 입력 <span class="si-title-sub">쓰면 바로 색깔 계획표로</span></h2>
        </div>
        <button class="icon-btn" type="button" data-overlay-close aria-label="닫기">${icon('x', 18)}</button>
      </header>
      <div class="si-tabs" role="tablist" aria-label="입력 종류">
        <button class="si-tab" type="button" role="tab" data-si-tab="daily">${icon('clock', 14)}<span>하루 일과</span></button>
        <button class="si-tab" type="button" role="tab" data-si-tab="weekly">${icon('columns', 14)}<span>일주일 일과</span></button>
        <button class="si-tab" type="button" role="tab" data-si-tab="monthly">${icon('calendar', 14)}<span>월별 계획</span></button>
        <span class="si-tab-ind" id="siTabInd" aria-hidden="true"></span>
      </div>
      <div class="si-body">
        <div class="si-left">
          <div class="si-context" id="siContext"></div>
          <div class="si-templates" id="siTemplates"></div>
          <textarea id="siText" class="si-textarea" spellcheck="false" autocomplete="off" autofocus></textarea>
          <p class="si-hint" id="siHint"></p>
          <div class="si-errors" id="siErrors" role="alert"></div>
        </div>
        <div class="si-right">
          <div class="si-preview" id="siPreview"></div>
          <div class="si-list" id="siList"></div>
        </div>
      </div>
      <footer class="si-foot">
        <div class="si-scope" id="siScope" role="group" aria-label="적용 방식"></div>
        <div class="si-foot-right">
          <span class="si-summary" id="siSummary"></span>
          <button class="btn btn-quiet" type="button" data-overlay-close>취소</button>
          <button class="btn btn-primary" type="button" id="siApply">${icon('check', 15)} 계획표에 넣기</button>
        </div>
      </footer>
    </div>`,
  });

  const panel = ov.panel;
  const textarea = panel.querySelector('#siText');
  const ctxEl = panel.querySelector('#siContext');
  const tplEl = panel.querySelector('#siTemplates');
  const hintEl = panel.querySelector('#siHint');
  const errorsEl = panel.querySelector('#siErrors');
  const previewEl = panel.querySelector('#siPreview');
  const listEl = panel.querySelector('#siList');
  const summaryEl = panel.querySelector('#siSummary');
  const scopeEl = panel.querySelector('#siScope');
  const applyBtn = panel.querySelector('#siApply');
  const tabInd = panel.querySelector('#siTabInd');

  const week = weekDates(targetDate);

  function contextHTML() {
    if (tab === 'daily') {
      return `${icon('calendar', 13)}<span><strong>${esc(formatKoreanDate(targetDate))}</strong> 타임테이블에 넣습니다</span>`;
    }
    if (tab === 'weekly') {
      const a = parseKey(week[0]), b = parseKey(week[6]);
      return `${icon('columns', 13)}<span><strong>${a.getMonth() + 1}월 ${a.getDate()}일 – ${b.getMonth() + 1}월 ${b.getDate()}일</strong> 이번 주 보드에 넣습니다</span>`;
    }
    return `${icon('calendar', 13)}<button class="icon-btn icon-btn-sm" type="button" data-si-month="-1" aria-label="이전 달">${icon('chevLeft', 14)}</button><strong>${monthY}년 ${monthM}월</strong><button class="icon-btn icon-btn-sm" type="button" data-si-month="1" aria-label="다음 달">${icon('chevRight', 14)}</button><span>월간 캘린더에 넣습니다</span>`;
  }

  function templatesHTML() {
    return `<span class="si-tpl-label">예시</span>${TEMPLATES[tab].map((t, i) => `<button class="chip-btn" type="button" data-si-tpl="${i}">${esc(t.name)}</button>`).join('')}`;
  }

  function updateTabs() {
    panel.querySelectorAll('.si-tab').forEach((b) => {
      const on = b.dataset.siTab === tab;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const active = panel.querySelector('.si-tab.is-active');
    if (active && tabInd) {
      tabInd.style.width = `${active.offsetWidth}px`;
      tabInd.style.transform = `translateX(${active.offsetLeft}px)`;
    }
  }

  function scopeHTML() {
    const labels = tab === 'daily'
      ? [['add', '기존 일정에 추가'], ['replace', '이 날 덮어쓰기']]
      : tab === 'weekly'
        ? [['add', '기존 일정에 추가'], ['replace', '이 주 덮어쓰기']]
        : [['add', '기존 계획에 추가'], ['replace', '이 달 덮어쓰기']];
    const cur = scopeByTab[tab];
    scopeEl.innerHTML = labels.map(([id, label]) => `<button class="scope-btn ${cur === id ? 'is-active' : ''}" type="button" data-si-scope="${id}" aria-pressed="${cur === id}">${esc(label)}</button>`).join('');
  }

  function parseCurrent() {
    const text = textarea.value;
    const raw = tab === 'monthly'
      ? parseMonthlyText(text, { year: monthY, month: monthM })
      : parseScheduleText(text, { mode: tab });
    const ovMap = overrides[tab];
    const items = raw.items.map((it) => (ovMap.has(it.line) ? { ...it, color: ovMap.get(it.line) } : it));
    return { items, errors: raw.errors };
  }

  function timelineBarHTML(segs, cls = '') {
    return `<div class="tl-bar ${cls}">
      ${segs.map((s) => `<span class="si-seg ${s.cls || ''}" style="left:${s.left.toFixed(3)}%;width:${Math.max(0.15, s.width).toFixed(3)}%;--c:${esc(s.color)}" title="${esc(s.tip || '')}"></span>`).join('')}
    </div>
    <div class="tl-ticks"><span style="left:0">00</span><span style="left:25%">06</span><span style="left:50%">12</span><span style="left:75%">18</span><span style="left:100%">24</span></div>`;
  }

  function previewHTML(items) {
    if (tab === 'daily') {
      const segs = items.map((it) => {
        const s = toMinutes(it.start), e = toMinutes(it.end);
        return { left: (s / 1440) * 100, width: ((e - s) / 1440) * 100, color: it.color, tip: `${it.start}–${it.end} ${it.title}`, cls: 'si-seg-anim' };
      });
      return `<div class="si-prev-head"><span class="overline">LIVE PREVIEW</span><span class="si-prev-note">24시간 타임라인</span></div>
        <div class="si-prev-box"><div class="si-tlwrap">${segs.length ? timelineBarHTML(segs, 'tl-bar-lg') : '<div class="tl-bar tl-bar-lg"></div><div class="tl-ticks"><span style="left:0">00</span><span style="left:25%">06</span><span style="left:50%">12</span><span style="left:75%">18</span><span style="left:100%">24</span></div>'}</div>
        ${items.length ? '' : '<p class="si-empty">텍스트를 입력하면 색깔 블록이 여기에 바로 그려집니다.</p>'}</div>`;
    }
    if (tab === 'weekly') {
      const rows = WEEKDAY_KO.map((w, di) => {
        const segs = items.filter((it) => it.days && it.days.includes(di)).map((it) => {
          const s = toMinutes(it.start), e = toMinutes(it.end);
          return { left: (s / 1440) * 100, width: ((e - s) / 1440) * 100, color: it.color, tip: `${it.start}–${it.end} ${it.title}`, cls: 'si-seg-anim' };
        });
        return `<div class="si-wrow"><span class="si-wlabel">${w}</span><div class="si-wbar">${segs.map((s) => `<span class="si-seg si-seg-anim" style="left:${s.left.toFixed(3)}%;width:${Math.max(0.15, s.width).toFixed(3)}%;--c:${esc(s.color)}" title="${esc(s.tip)}"></span>`).join('')}</div></div>`;
      }).join('');
      return `<div class="si-prev-head"><span class="overline">LIVE PREVIEW</span><span class="si-prev-note">요일별 24시간 타임라인</span></div>
        <div class="si-prev-box si-wbars" id="siWeekBars">${rows}</div>
        ${items.length ? '' : '<p class="si-empty">요일을 붙여 입력하면 7일 타임라인에 색깔 블록이 그려집니다.</p>'}`;
    }
    // monthly
    const ym = `${monthY}-${pad2(monthM)}`;
    const map = new Map();
    for (const it of items) {
      const temp = { ...it, month: ym };
      for (const k of monthlyPlanDates(temp, monthY, monthM)) {
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(it);
      }
    }
    const cells = monthMatrix(monthY, monthM);
    const cellHTML = cells.map((k) => {
      const d = Number(k.slice(8, 10));
      const inM = Number(k.slice(5, 7)) === monthM;
      const ps = map.get(k) || [];
      const c = ps.length ? ps[0].color : '';
      const chips = ps.slice(0, 2).map((p) => `<span class="si-mseg" style="--c:${esc(p.color)}">${esc(p.title)}</span>`).join('');
      return `<div class="si-mday ${inM ? '' : 'is-other'} ${ps.length ? 'has-plan' : ''}" ${ps.length ? `style="--c:${esc(c)}"` : ''}>
        <span class="si-mday-num">${d}</span>${chips}${ps.length > 2 ? `<span class="si-mmore">+${ps.length - 2}</span>` : ''}</div>`;
    }).join('');
    return `<div class="si-prev-head"><span class="overline">LIVE PREVIEW</span><span class="si-prev-note">${monthY}년 ${monthM}월 미니 캘린더</span></div>
      <div class="si-prev-box">
        <div class="si-mhead">${WEEKDAY_KO.map((w, i) => `<span class="${i >= 5 ? 'is-weekend' : ''}">${w}</span>`).join('')}</div>
        <div class="si-mcal" id="siMiniCal">${cellHTML}</div>
        ${items.length ? '' : '<p class="si-empty">월별 계획을 입력하면 미니 캘린더에 색이 칠해집니다.</p>'}
      </div>`;
  }

  function swatchRowHTML(hex, idx) {
    return `<div class="si-swatches" role="group" aria-label="색상 선택">${PALETTE.map((p) => `<button class="si-pick ${p.hex.toLowerCase() === String(hex).toLowerCase() ? 'is-active' : ''}" type="button" data-si-pick="${idx}" data-hex="${p.hex}" style="--c:${p.hex}" title="${esc(p.name)}" aria-label="${esc(p.name)}"></button>`).join('')}</div>`;
  }

  function listHTML(items) {
    if (!items.length) return '';
    if (tab === 'monthly') {
      return `<div class="si-list-head"><span class="overline">PARSED</span><span class="si-list-note">${items.length}개</span></div>${items.map((it, i) => {
        const cat = categoryName(it.categoryId);
        const badge = it.kind === 'goal' ? '목표' : (planBadgeText({ ...it, month: `${monthY}-${pad2(monthM)}` }));
        return `<div class="si-item-wrap">
          <div class="si-item ${it.kind === 'goal' ? 'is-goal' : ''}" data-si-item="${i}">
            <button class="si-swatch" type="button" data-si-color="${i}" style="--c:${esc(it.color)}" aria-label="색상 변경" title="${esc(paletteName(it.color))}"></button>
            <div class="si-item-main">
              <div class="si-item-top"><span class="si-badge" style="--c:${esc(it.color)}">${esc(badge)}</span><span class="si-title">${esc(it.title)}</span></div>
              <div class="si-item-meta"><span class="si-cat"><i class="dot" style="--c:${esc(it.color)}"></i>${esc(cat)}</span>${it.recurring ? '<span class="si-days">매월 반복</span>' : ''}</div>
            </div>
          </div>
          ${swatchIdx === i ? swatchRowHTML(it.color, i) : ''}
        </div>`;
      }).join('')}`;
    }
    return `<div class="si-list-head"><span class="overline">PARSED</span><span class="si-list-note">${items.length}개</span></div>${items.map((it, i) => {
      const cat = categoryName(it.categoryId);
      return `<div class="si-item-wrap">
        <div class="si-item" data-si-item="${i}">
          <button class="si-swatch" type="button" data-si-color="${i}" style="--c:${esc(it.color)}" aria-label="색상 변경" title="${esc(paletteName(it.color))}"></button>
          <div class="si-item-main">
            <div class="si-item-top"><span class="si-time">${it.start} – ${it.end}</span><span class="si-title">${esc(it.title)}</span></div>
            <div class="si-item-meta">${tab === 'weekly' ? `<span class="si-days">${esc(it.daysText || '')}</span>` : ''}<span class="si-cat"><i class="dot" style="--c:${esc(it.color)}"></i>${esc(cat)}</span></div>
          </div>
        </div>
        ${swatchIdx === i ? swatchRowHTML(it.color, i) : ''}
      </div>`;
    }).join('')}`;
  }

  function errorsHTML(errors) {
    if (!errors.length) return '';
    return `<div class="si-err-head">${icon('alert', 14)}<span>읽지 못한 줄 ${errors.length}개는 제외됩니다</span></div>${errors.map((e) => `<div class="si-err"><span class="si-err-line">${e.line}번째 줄</span><span class="si-err-raw">${esc(e.raw)}</span><em>${esc(e.message)}</em></div>`).join('')}`;
  }

  function renderAll() {
    const { items, errors } = parseCurrent();
    ctxEl.innerHTML = contextHTML();
    tplEl.innerHTML = templatesHTML();
    hintEl.textContent = HINTS[tab];
    previewEl.innerHTML = previewHTML(items);
    listEl.innerHTML = listHTML(items);
    errorsEl.innerHTML = errorsHTML(errors);
    scopeHTML();
    if (tab === 'monthly') {
      const goals = items.filter((it) => it.kind === 'goal').length;
      summaryEl.textContent = items.length ? `계획 ${items.length}개${goals ? ` · 목표 ${goals}개` : ''}` : '입력된 계획이 없습니다';
    } else if (tab === 'weekly') {
      const blocks = items.reduce((s, it) => s + (it.days ? it.days.length : 0), 0);
      const mins = items.reduce((s, it) => s + (toMinutes(it.end) - toMinutes(it.start)) * (it.days ? it.days.length : 1), 0);
      summaryEl.textContent = items.length ? `${items.length}개 항목 · ${blocks}개 블록 · ${formatDuration(mins)}` : '입력된 일과가 없습니다';
    } else {
      const mins = items.reduce((s, it) => s + (toMinutes(it.end) - toMinutes(it.start)), 0);
      summaryEl.textContent = items.length ? `${items.length}개 일정 · ${formatDuration(mins)}` : '입력된 일과가 없습니다';
    }
    applyBtn.disabled = items.length === 0;
  }

  function switchTab(next) {
    if (!TAB_IDS.includes(next) || next === tab) return;
    textByTab[tab] = textarea.value;
    tab = next;
    textarea.value = textByTab[tab];
    textarea.placeholder = PLACEHOLDERS[tab];
    swatchIdx = null;
    updateTabs();
    renderAll();
    try { textarea.focus({ preventScroll: true }); } catch (_) { /* noop */ }
  }

  function applyNow() {
    const { items } = parseCurrent();
    if (!items.length) {
      applyBtn.classList.remove('shake'); void applyBtn.offsetWidth; applyBtn.classList.add('shake');
      return;
    }
    const scope = scopeByTab[tab];
    const now = new Date().toISOString();
    const ids = [];

    if (tab === 'daily') {
      commit((d) => {
        ensureCats(d, items);
        if (scope === 'replace') d.blocks = d.blocks.filter((b) => b.date !== targetDate);
        for (const it of items) {
          const id = uid('blk'); ids.push(id);
          d.blocks.push({ id, date: targetDate, start: it.start, end: it.end, title: it.title, note: '', categoryId: it.categoryId, color: it.color, done: false, createdAt: now, updatedAt: now });
        }
      }, { label: '일과 입력' });
      ui.freshIds = new Set(ids);
      ui.colorFilter = null;
      ov.close();
      toast(`일과 ${items.length}개를 ${formatKoreanDate(targetDate, { short: true })} 계획표에 넣었습니다`, { tone: 'ok', actionLabel: '되돌리기', onAction: undoToast });
      goDate('today', targetDate);
      return;
    }

    if (tab === 'weekly') {
      commit((d) => {
        ensureCats(d, items);
        if (scope === 'replace') { const set = new Set(week); d.blocks = d.blocks.filter((b) => !set.has(b.date)); }
        for (const it of items) {
          for (const di of it.days) {
            const id = uid('blk'); ids.push(id);
            d.blocks.push({ id, date: week[di], start: it.start, end: it.end, title: it.title, note: '', categoryId: it.categoryId, color: it.color, done: false, createdAt: now, updatedAt: now });
          }
        }
      }, { label: '일주일 일과 입력' });
      ui.freshIds = new Set(ids);
      ui.colorFilter = null;
      ov.close();
      toast(`${items.length}개 일과를 이번 주 계획표에 넣었습니다 (블록 ${ids.length}개)`, { tone: 'ok', actionLabel: '되돌리기', onAction: undoToast });
      go('week', { date: targetDate, force: true });
      return;
    }

    // monthly
    const ym = `${monthY}-${pad2(monthM)}`;
    commit((d) => {
      ensureCats(d, items);
      if (scope === 'replace') d.monthlyPlans = d.monthlyPlans.filter((p) => p.month !== ym);
      for (const it of items) {
        const id = uid('mpl'); ids.push(id);
        d.monthlyPlans.push({ id, month: ym, day: it.day, endDay: it.endDay, recurring: it.recurring, kind: it.kind, title: it.title, categoryId: it.categoryId, color: it.color, done: false, createdAt: now, updatedAt: now });
      }
    }, { label: '월별 계획 입력' });
    ov.close();
    toast(`${monthY}년 ${monthM}월 계획 ${items.length}개를 넣었습니다`, { tone: 'ok', actionLabel: '되돌리기', onAction: undoToast });
    goDate('month', `${ym}-01`);
  }

  // ───────── 이벤트 ─────────
  panel.addEventListener('click', (e) => {
    const tabBtn = e.target.closest('.si-tab');
    if (tabBtn) { switchTab(tabBtn.dataset.siTab); return; }

    const tplBtn = e.target.closest('[data-si-tpl]');
    if (tplBtn) {
      const t = TEMPLATES[tab][Number(tplBtn.dataset.siTpl)];
      if (t) {
        textarea.value = t.text;
        textByTab[tab] = t.text;
        overrides[tab].clear();
        swatchIdx = null;
        renderAll();
      }
      return;
    }

    const monthBtn = e.target.closest('[data-si-month]');
    if (monthBtn) {
      const delta = Number(monthBtn.dataset.siMonth) || 0;
      let m = monthM + delta, y = monthY;
      while (m < 1) { m += 12; y -= 1; }
      while (m > 12) { m -= 12; y += 1; }
      monthY = y; monthM = m;
      renderAll();
      return;
    }

    const sw = e.target.closest('[data-si-color]');
    if (sw) {
      const idx = Number(sw.dataset.siColor);
      swatchIdx = swatchIdx === idx ? null : idx;
      const { items } = parseCurrent();
      listEl.innerHTML = listHTML(items);
      const row = listEl.querySelector('.si-swatches');
      if (row) row.scrollIntoView({ block: 'nearest' });
      return;
    }

    const pick = e.target.closest('[data-si-pick]');
    if (pick) {
      const idx = Number(pick.dataset.siPick);
      const { items } = parseCurrent();
      const it = items[idx];
      if (it) overrides[tab].set(it.line, pick.dataset.hex);
      swatchIdx = null;
      renderAll();
      return;
    }

    const sc = e.target.closest('[data-si-scope]');
    if (sc) {
      scopeByTab[tab] = sc.dataset.siScope === 'replace' ? 'replace' : 'add';
      scopeHTML();
      return;
    }

    if (e.target.closest('#siApply')) { applyNow(); return; }
  });

  textarea.addEventListener('input', () => {
    textByTab[tab] = textarea.value;
    overrides[tab].clear();
    swatchIdx = null;
    renderAll();
  });

  // 초기 상태
  textarea.placeholder = PLACEHOLDERS[tab];
  updateTabs();
  requestAnimationFrame(() => updateTabs());
  window.addEventListener('resize', updateTabs);
  ov.wrap.addEventListener('transitionend', () => {}, { once: true });
  renderAll();
  return ov;
}
