// ui/lecture.js — 관리 > 인강 시간표: 강좌 등록 · 강의 목록 붙여넣기(CSV) · 1클릭 시간표 자동 배치 · 진도율
import { getState, commit, ui, undo } from '../store.js';
import { icon } from '../icons.js';
import { courseProgress, courseBlocks, scheduleCourse } from '../core/scheduler.js';
import { WEEKDAY_KO, todayKey, formatDuration } from '../core/dates.js';
import { toast, esc, uid } from './widgets.js';
import { go } from './nav.js';
import { PALETTE, parseSyllabusText } from '../schedule-parser.js';

const DAY_CHARS = '월화수목금토일';

function catOptions(cats, selected) {
  return cats.map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
}

function colorSwatches(selected) {
  const cur = String(selected || '').toLowerCase();
  return `<div class="color-picker" id="courseColorPicker" role="group" aria-label="강좌 색상">
    ${PALETTE.map((p) => `<label class="sw-radio" title="${esc(p.name)}">
      <input type="radio" name="color" value="${p.hex}" class="visually-hidden" ${cur === p.hex.toLowerCase() ? 'checked' : ''}>
      <span class="swatch" style="--c:${p.hex}" aria-label="${esc(p.name)}"></span>
    </label>`).join('')}
  </div>`;
}

function daysText(c) {
  if (c.weekdays.length === 7) return '매일';
  if (c.weekdays.length === 5 && c.weekdays.every((d) => d <= 4)) return '평일';
  if (c.weekdays.length === 2 && c.weekdays[0] === 5 && c.weekdays[1] === 6) return '주말';
  return c.weekdays.map((d) => DAY_CHARS[d]).join('·');
}

function courseCardHTML(c, st) {
  const p = courseProgress(c, st.blocks);
  const placed = courseBlocks(c, st.blocks);
  const color = c.color || PALETTE[0].hex;
  const complete = p.total > 0 && p.done >= p.total;
  const lectureChips = placed.length
    ? `<div class="course-lectures" aria-label="배치된 강의 · 클릭하면 완료 전환">${placed.map((b) => `<button class="cl-chip ${b.done ? 'is-done' : ''}" type="button" data-act="toggle-lecture" data-id="${esc(b.id)}" title="${esc(`${b.date} ${b.start}–${b.end} ${b.title}`)}" aria-pressed="${b.done ? 'true' : 'false'}">${b.lectureNo}강</button>`).join('')}</div>`
    : '';
  return `<article class="course-card ${complete ? 'is-complete' : ''}" style="--c:${esc(color)}" data-course-id="${esc(c.id)}">
    <span class="course-bar"></span>
    <div class="course-main">
      <div class="course-top">
        <div class="course-name"><strong class="course-title">${esc(c.title)}</strong>${c.instructor ? `<span class="course-inst">${esc(c.instructor)}</span>` : ''}</div>
        <div class="course-actions">
          <button class="btn btn-primary btn-sm" type="button" data-act="place-course" data-id="${esc(c.id)}">${icon('bolt', 14)} ${placed.length ? '남은 강의 배치' : '시간표에 자동 배치'}</button>
          ${c.url ? `<a class="icon-btn icon-btn-sm" href="${esc(c.url)}" target="_blank" rel="noopener noreferrer" title="강의 링크 열기" aria-label="강의 링크 열기">${icon('external', 15)}</a>` : ''}
          <button class="icon-btn icon-btn-sm" type="button" data-act="del-course" data-id="${esc(c.id)}" title="강좌 삭제" aria-label="강좌 삭제">${icon('trash', 15)}</button>
        </div>
      </div>
      <div class="course-meta">총 ${c.totalLectures}강 · 강당 약 ${c.minutes}분 · ${daysText(c)} ${c.startTime} · ${c.startDate} 시작 · ${c.perDay === 2 ? '하루 2강' : '하루 1강'}${c.lectures && c.lectures.length ? ' · 강의 목록 반영됨' : ''}</div>
      <div class="course-progress">
        <div class="cp-top"><span>진도율</span><strong>${p.done} / ${p.total}강</strong><span class="cp-pct">${p.pct}%</span></div>
        <div class="bar"><span style="width:${p.pct}%"></span></div>
      </div>
      ${lectureChips}
      <div class="course-cta">${placed.length ? `${placed.length}강이 타임테이블에 배치됨 · 강의 칩이나 일정 블록을 체크하면 진도율이 함께 올라갑니다` : '아직 배치되지 않았습니다 · 시간표에 자동 배치를 누르면 수강 요일에 맞춰 N강 블록이 생깁니다'}</div>
    </div>
  </article>`;
}

export function lectureHTML(st) {
  const today = todayKey();
  const totalDone = st.courses.reduce((s, c) => s + courseProgress(c, st.blocks).done, 0);
  const totalLec = st.courses.reduce((s, c) => s + courseProgress(c, st.blocks).total, 0);
  const cards = st.courses.length
    ? `<div class="course-list">${st.courses.map((c) => courseCardHTML(c, st)).join('')}</div>`
    : `<div class="empty-block">${icon('playCircle', 28)}<strong>등록한 인강이 없습니다</strong><span>강의명 · 강사/플랫폼 · 총 강수 · 수강 요일과 시작 시간을 넣고 <b>시간표에 자동 배치</b>를 누르면 N강 블록이 한 번에 계획표에 들어갑니다. 강의 목록을 붙여넣으면 회차별 제목과 길이도 반영됩니다.</span></div>`;

  return `<div class="manage-grid lecture-grid">
    <section class="panel form-card">
      <div class="panel-head"><span class="overline">ONLINE LECTURE</span><span class="panel-note">인강 시간표 등록</span></div>
      <form class="form" id="courseForm" novalidate>
        <label class="field"><span class="field-label">강의명</span><input name="title" class="input input-lg" maxlength="100" placeholder="예: 수학 기출의 미학" autofocus></label>
        <label class="field"><span class="field-label">강사 · 플랫폼</span><input name="instructor" class="input" maxlength="60" placeholder="예: 메가스터디 · 시대인재"></label>
        <div class="field-row cols-2">
          <label class="field"><span class="field-label">과목</span><select name="categoryId" class="input select">${catOptions(st.categories, st.categories[0].id)}</select></label>
          <div class="field"><span class="field-label">색상</span>${colorSwatches(PALETTE[0].hex)}</div>
        </div>
        <div class="field-row cols-2">
          <label class="field"><span class="field-label">총 강수</span><div class="input-suffix"><input name="totalLectures" class="input" type="number" min="1" max="300" value="24" inputmode="numeric"><span>강</span></div></label>
          <label class="field"><span class="field-label">1강 평균 길이</span><div class="input-suffix"><input name="minutes" class="input" type="number" min="5" max="300" step="5" value="55" inputmode="numeric"><span>분</span></div></label>
        </div>
        <label class="field"><span class="field-label">강의 링크 (선택)</span><input name="url" class="input" type="url" maxlength="500" placeholder="https://..."></label>
        <div class="field">
          <span class="field-label">수강 요일</span>
          <div class="day-picker" id="courseDays">${WEEKDAY_KO.map((w, i) => `<label class="day-chip" title="${w}요일"><input type="checkbox" name="weekdays" value="${i}" checked><span>${w}</span></label>`).join('')}</div>
        </div>
        <div class="field-row cols-2">
          <label class="field"><span class="field-label">시작 시간</span><input name="startTime" class="input" type="time" step="300" value="20:00"></label>
          <label class="field"><span class="field-label">시작 날짜</span><input name="startDate" class="input" type="date" value="${today}"></label>
        </div>
        <label class="field"><span class="field-label">배치 전략</span><select name="perDay" class="input select"><option value="1">하루 1강 · 수강 요일에 한 강씩</option><option value="2">하루 2강 · 시작 시간부터 이어서</option></select></label>
        <details class="syllabus-box" id="syllabusBox">
          <summary>${icon('list', 14)} <span>강의 목록 · CSV 붙여넣기 (선택)</span></summary>
          <textarea name="syllabus" id="lectureSyllabus" class="input textarea" rows="4" spellcheck="false" placeholder="1강 오리엔테이션 40분&#10;2강 극한의 성질 55분&#10;3강 미분계수 50분&#10;(또는 CSV: 3,미분계수,50)"></textarea>
          <span class="syllabus-preview" id="syllabusPreview">붙여넣으면 강수와 강당 길이를 자동으로 읽습니다.</span>
        </details>
        <p class="form-error" id="courseError" role="alert"></p>
        <button class="btn btn-primary btn-block" type="submit">${icon('plus', 15)} 강의 추가</button>
      </form>
    </section>
    <section class="panel list-card">
      <div class="panel-head"><span class="overline">COURSES</span><span class="panel-note">${st.courses.length}과목 · 진도 ${totalDone} / ${totalLec}강${totalLec ? ` · ${Math.round((totalDone / totalLec) * 100)}%` : ''}</span></div>
      ${cards}
    </section>
  </div>`;
}

export function bindLecture(root) {
  const st = () => getState();

  root.addEventListener('click', (e) => {
    const actEl = e.target.closest('[data-act]');
    if (!actEl) return;
    const act = actEl.dataset.act;
    const id = actEl.dataset.id;

    if (act === 'place-course') {
      const course = st().courses.find((c) => c.id === id);
      if (!course) return;
      const res = scheduleCourse(course, st().blocks);
      if (!res.blocks.length) {
        toast(res.remaining ? '이미 모든 강의가 시간표에 배치되어 있습니다' : '배치할 강의가 없습니다');
        return;
      }
      commit((d) => { for (const b of res.blocks) d.blocks.push(b); }, { label: '인강 시간표 배치' });
      ui.freshIds = new Set(res.blocks.map((b) => b.id));
      toast(`「${course.title}」 ${res.blocks.length}강을 시간표에 배치했습니다${res.remaining ? ` · ${res.remaining}강은 기간 제한으로 남음` : ''}`, {
        tone: 'ok', actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); }, duration: 4200,
      });
      return;
    }

    if (act === 'del-course') {
      const course = st().courses.find((c) => c.id === id);
      if (!course) return;
      commit((d) => {
        d.courses = d.courses.filter((c) => c.id !== id);
        d.blocks = d.blocks.filter((b) => b.courseId !== id);
      }, { label: '강좌 삭제' });
      toast(`「${course.title}」 강좌와 배치된 강의를 삭제했습니다`, { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      return;
    }

    if (act === 'toggle-lecture') {
      const cur = st().blocks.find((b) => b.id === id);
      if (!cur) return;
      commit((d) => { const b = d.blocks.find((x) => x.id === id); if (b) { b.done = !b.done; b.updatedAt = new Date().toISOString(); } }, { label: !cur.done ? '강의 완료' : '강의 완료 해제', delay: 180 });
      return;
    }
  });

  const form = root.querySelector('#courseForm');
  if (!form) return;
  const syllabusEl = root.querySelector('#lectureSyllabus');
  const previewEl = root.querySelector('#syllabusPreview');
  const totalEl = form.elements.totalLectures;
  const minutesEl = form.elements.minutes;

  const updateSyllabusPreview = () => {
    const text = syllabusEl.value.trim();
    if (!text) { previewEl.textContent = '붙여넣으면 강수와 강당 길이를 자동으로 읽습니다.'; previewEl.classList.remove('is-ok', 'is-warn'); return null; }
    const parsed = parseSyllabusText(text);
    if (!parsed.lectures.length) {
      previewEl.textContent = parsed.errors.length ? `강의를 읽지 못했습니다 · ${parsed.errors[0].message}` : '강의를 찾지 못했습니다';
      previewEl.classList.remove('is-ok'); previewEl.classList.add('is-warn');
      return parsed;
    }
    const withMin = parsed.lectures.filter((l) => l.minutes);
    const avg = withMin.length ? Math.round(parsed.totalMinutes / withMin.length) : null;
    previewEl.textContent = `${parsed.lectures.length}강 인식됨${withMin.length ? ` · 총 ${formatDuration(parsed.totalMinutes)} · 평균 ${avg}분` : ''}${parsed.errors.length ? ` · ${parsed.errors.length}줄은 건너뜀` : ''}`;
    previewEl.classList.remove('is-warn'); previewEl.classList.add('is-ok');
    totalEl.value = String(parsed.lectures.length);
    if (avg && !minutesEl.dataset.touched) minutesEl.value = String(avg);
    return parsed;
  };

  if (syllabusEl) syllabusEl.addEventListener('input', () => { totalEl.dataset.fromSyllabus = '1'; updateSyllabusPreview(); });
  if (minutesEl) minutesEl.addEventListener('input', () => { minutesEl.dataset.touched = '1'; });
  if (totalEl) totalEl.addEventListener('input', () => { delete totalEl.dataset.fromSyllabus; });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const errEl = root.querySelector('#courseError');
    const title = form.elements.title.value.trim();
    if (!title) { errEl.textContent = '강의명을 입력해 주세요.'; form.elements.title.focus(); return; }
    const weekdays = [...form.querySelectorAll('input[name="weekdays"]:checked')].map((c) => Number(c.value)).sort((a, b) => a - b);
    if (!weekdays.length) { errEl.textContent = '수강 요일을 하나 이상 선택해 주세요.'; return; }
    const startTime = form.elements.startTime.value;
    if (!/^\d{2}:\d{2}$/.test(startTime)) { errEl.textContent = '시작 시간을 선택해 주세요.'; return; }
    const startDate = form.elements.startDate.value;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) { errEl.textContent = '시작 날짜를 선택해 주세요.'; return; }
    const color = (form.querySelector('input[name="color"]:checked') || {}).value || PALETTE[0].hex;
    let totalLectures = Math.max(1, Math.min(300, Math.round(Number(totalEl.value) || 0)));
    let minutes = Math.max(5, Math.min(600, Math.round(Number(minutesEl.value) || 50)));
    let lectures = null;
    const sylText = syllabusEl ? syllabusEl.value.trim() : '';
    if (sylText) {
      const parsed = parseSyllabusText(sylText);
      if (!parsed.lectures.length) { errEl.textContent = '강의 목록에서 강의를 찾지 못했습니다 (예: 1강 오리엔테이션 40분)'; return; }
      lectures = parsed.lectures.map((l) => ({ no: l.no, title: l.title, ...(l.minutes ? { minutes: l.minutes } : {}) }));
      totalLectures = lectures.length;
      const mins = parsed.lectures.map((l) => l.minutes).filter(Boolean);
      if (mins.length) minutes = Math.round(mins.reduce((s, v) => s + v, 0) / mins.length);
    }
    const url = form.elements.url.value.trim();
    if (url && !/^https?:\/\//i.test(url)) { errEl.textContent = '강의 링크는 http:// 또는 https:// 로 시작해야 합니다.'; return; }
    const perDay = Number(form.elements.perDay.value) === 2 ? 2 : 1;
    const now = new Date().toISOString();
    const course = {
      id: uid('crs'), title, instructor: form.elements.instructor.value.trim(), categoryId: form.elements.categoryId.value,
      color, totalLectures, minutes, url, weekdays, startTime, startDate, perDay,
      createdAt: now, updatedAt: now,
    };
    if (lectures) course.lectures = lectures;
    commit((d) => { d.courses.push(course); }, { label: '강좌 추가' });
    toast(`「${title}」 ${totalLectures}강 강좌를 추가했습니다 · 시간표에 자동 배치를 눌러 보세요`, { tone: 'ok', actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
    setTimeout(() => { const el = root.querySelector('#courseForm input[name="title"]'); if (el) el.focus(); }, 80);
  });
}

export { go };
