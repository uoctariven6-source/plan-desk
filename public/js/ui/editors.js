// ui/editors.js — 일정 편집 드로어 · 계정 드로어 · 명령 팔레트
import { getState, commit, undo, login, signup, logout, subscribe, isGuest, getAccount, ui } from '../store.js';
import { icon } from '../icons.js';
import { openOverlay, toast, esc, uid, PRIORITY_LABEL } from './widgets.js';
import { toMinutes, formatKoreanDate, formatDuration } from '../core/dates.js';
import { go, goDate, setManageTab } from './nav.js';
import { exportJSON, exportICS, importJSONFile, printView, runAutoSchedule } from './actions.js';
import { toggle as timerToggle, reset as timerReset, getTimer } from './timer.js';
import { PALETTE } from '../schedule-parser.js';
import { openScheduleInput } from './schedule-input.js';

function colorPickerHTML(selected) {
  const cur = String(selected || '').toLowerCase();
  return `<div class="color-picker" id="colorPicker" role="group" aria-label="색상">
    <label class="sw-radio" title="분류 색 따르기">
      <input type="radio" name="color" value="" class="visually-hidden" ${cur ? '' : 'checked'}>
      <span class="swatch swatch-auto">자동</span>
    </label>
    ${PALETTE.map((p) => `<label class="sw-radio" title="${esc(p.name)}">
      <input type="radio" name="color" value="${p.hex}" class="visually-hidden" ${cur === p.hex.toLowerCase() ? 'checked' : ''}>
      <span class="swatch" style="--c:${p.hex}" aria-label="${esc(p.name)}"></span>
    </label>`).join('')}
  </div>`;
}

function scopePickerHTML(block) {
  return `<div class="field scope-field">
    <span class="field-label">반복 일정 수정 · 삭제 범위</span>
    <div class="scope-picker" role="radiogroup" aria-label="반복 일정 범위">
      <label class="scope-opt"><input type="radio" name="scope" value="one" checked><span>이 일정만</span></label>
      <label class="scope-opt"><input type="radio" name="scope" value="all"><span>전체 반복</span></label>
    </div>
    <p class="form-hint">이 일정만: 이 회차만 바꾸거나 건너뜁니다. 전체 반복: 같은 반복 규칙의 모든 회차에 적용합니다.</p>
  </div>`;
}

// ───────────────────────── 일정 편집 드로어 ─────────────────────────
export function openBlockEditor({ block = null, date = ui.date, start = '09:00', end = '10:00' } = {}) {
  const st = getState();
  const editing = !!block;
  const hasRec = editing && !!block.recurrenceId;
  const b = block || { id: null, title: '', date, start, end, note: '', categoryId: st.categories[0].id, done: false };
  const bColor = block ? (block.color || '') : '';

  const catChips = st.categories.map((c) => `
    <label class="cat-chip">
      <input type="radio" name="categoryId" value="${esc(c.id)}" ${c.id === b.categoryId ? 'checked' : ''}>
      <span class="cat-chip-in"><span class="dot" style="--c:${esc(c.color)}"></span>${esc(c.name)}</span>
    </label>`).join('');

  const html = `
  <div class="drawer-inner">
    <header class="drawer-head">
      <div>
        <div class="overline">${editing ? 'EDIT BLOCK' : 'NEW BLOCK'}</div>
        <h2 class="drawer-title">${editing ? '일정 편집' : '새 일정'}</h2>
      </div>
      <button class="icon-btn" type="button" data-overlay-close aria-label="닫기">${icon('x', 18)}</button>
    </header>
    <form class="form" id="blockForm" novalidate>
      <label class="field">
        <span class="field-label">제목</span>
        <input name="title" class="input input-lg" maxlength="120" placeholder="예: 수학 기출 12회" value="${esc(b.title)}" autofocus>
      </label>
      <div class="field-row">
        <label class="field">
          <span class="field-label">날짜</span>
          <input type="date" name="date" class="input" value="${esc(b.date)}" required>
        </label>
      </div>
      <div class="field-row cols-2">
        <label class="field">
          <span class="field-label">시작</span>
          <input type="time" name="start" class="input" step="300" value="${esc(b.start)}" required>
        </label>
        <label class="field">
          <span class="field-label">종료</span>
          <input type="time" name="end" class="input" step="300" value="${esc(b.end)}" required>
        </label>
      </div>
      <div class="chips" id="durChips" aria-label="빠른 길이">
        <button type="button" class="chip-btn" data-dur="30">30분</button>
        <button type="button" class="chip-btn" data-dur="60">1시간</button>
        <button type="button" class="chip-btn" data-dur="90">1시간 30분</button>
        <button type="button" class="chip-btn" data-dur="120">2시간</button>
      </div>
      <div class="field">
        <span class="field-label">분류</span>
        <div class="cat-picker" id="catPicker">${catChips}</div>
      </div>
      <div class="field">
        <span class="field-label">색상</span>
        ${colorPickerHTML(block ? bColor : '')}
      </div>
      ${hasRec ? scopePickerHTML(block) : ''}
      <label class="field">
        <span class="field-label">메모</span>
        <textarea name="note" class="input textarea" rows="3" maxlength="400" placeholder="선택 사항">${esc(b.note || '')}</textarea>
      </label>
      <label class="check-row">
        <input type="checkbox" name="done" class="visually-hidden" ${b.done ? 'checked' : ''}>
        <span class="check-box">${icon('check', 13)}</span>
        <span>완료한 일정으로 표시</span>
      </label>
      <p class="form-error" id="blockError" role="alert"></p>
      <footer class="drawer-foot">
        ${editing ? `<button type="button" class="btn btn-danger-quiet" id="deleteBlock">${icon('trash', 15)} <span id="deleteBlockLabel">${hasRec ? '이 일정만 삭제' : '삭제'}</span></button>` : ''}
        <span class="spacer"></span>
        <button type="button" class="btn btn-quiet" data-overlay-close>취소</button>
        <button type="submit" class="btn btn-primary">${editing ? '변경 저장' : '일정 추가'}</button>
      </footer>
    </form>
  </div>`;

  const ov = openOverlay({ kind: 'drawer', html });
  const form = ov.panel.querySelector('#blockForm');
  const errEl = ov.panel.querySelector('#blockError');
  const startEl = form.elements.start, endEl = form.elements.end;

  ov.panel.querySelector('#durChips').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dur]');
    if (!btn) return;
    const s = toMinutes(startEl.value);
    if (!Number.isFinite(s)) return;
    const e2 = Math.min(1440, s + Number(btn.dataset.dur));
    endEl.value = `${String(Math.floor(e2 / 60)).padStart(2, '0')}:${String(e2 % 60).padStart(2, '0')}`;
    endEl.classList.remove('shake'); void endEl.offsetWidth; endEl.classList.add('pulse');
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const title = form.elements.title.value.trim();
    const dateV = form.elements.date.value;
    const sV = form.elements.start.value, eV = form.elements.end.value;
    const s = toMinutes(sV), en = toMinutes(eV);
    if (!title) { errEl.textContent = '제목을 입력해 주세요.'; form.elements.title.focus(); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateV)) { errEl.textContent = '날짜를 올바르게 선택해 주세요.'; return; }
    if (!Number.isFinite(s) || !Number.isFinite(en)) { errEl.textContent = '시작·종료 시간을 입력해 주세요.'; return; }
    if (en <= s) { errEl.textContent = '종료 시간은 시작 시간보다 늦어야 합니다.'; endEl.classList.add('shake'); return; }
    const categoryId = (form.querySelector('input[name="categoryId"]:checked') || {}).value || st.categories[0].id;
    const colorV = (form.querySelector('input[name="color"]:checked') || {}).value || '';
    const scope = hasRec ? ((form.querySelector('input[name="scope"]:checked') || {}).value || 'one') : 'one';
    const note = form.elements.note.value.trim();
    const done = form.elements.done.checked;
    const now = new Date().toISOString();
    if (editing && hasRec && scope === 'all') {
      commit((d) => {
        const rec = d.recurrences.find((r) => r.id === block.recurrenceId);
        if (rec) {
          rec.title = title; rec.start = sV; rec.end = eV; rec.categoryId = categoryId;
          if (colorV) rec.color = colorV; else delete rec.color;
        }
        for (const t of d.blocks) {
          if (t.recurrenceId !== block.recurrenceId) continue;
          Object.assign(t, { title, start: sV, end: eV, categoryId, updatedAt: now });
          if (colorV) t.color = colorV; else delete t.color;
        }
        const cur = d.blocks.find((x) => x.id === block.id);
        if (cur) { cur.note = note; cur.done = done; }
      }, { label: '반복 일정 전체 수정' });
      toast('반복 일정 전체를 수정했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
    } else if (editing) {
      commit((d) => {
        const target = d.blocks.find((x) => x.id === block.id);
        if (!target) return;
        Object.assign(target, { title, date: dateV, start: sV, end: eV, categoryId, note, done, updatedAt: now });
        if (colorV) target.color = colorV; else delete target.color;
      }, { label: '일정 수정' });
      toast('일정을 수정했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
    } else {
      const nb = { id: uid('blk'), title, date: dateV, start: sV, end: eV, categoryId, note, done, createdAt: now, updatedAt: now };
      if (colorV) nb.color = colorV;
      commit((d) => { d.blocks.push(nb); }, { label: '일정 추가' });
      toast(`${dateV.slice(5).replace('-', '/')} ${sV} 일정을 추가했습니다`, { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
    }
    ov.close();
  });

  // 반복 일정 범위 라디오 → 삭제 버튼 문구 갱신
  if (hasRec) {
    const delLabel = ov.panel.querySelector('#deleteBlockLabel');
    ov.panel.querySelectorAll('input[name="scope"]').forEach((r) => r.addEventListener('change', () => {
      if (delLabel) delLabel.textContent = r.value === 'all' && r.checked ? '전체 반복 삭제' : '이 일정만 삭제';
    }));
  }

  const del = ov.panel.querySelector('#deleteBlock');
  if (del) {
    del.addEventListener('click', () => {
      const scope = hasRec ? ((form.querySelector('input[name="scope"]:checked') || {}).value || 'one') : 'one';
      if (hasRec && scope === 'all') {
        commit((d) => {
          d.blocks = d.blocks.filter((x) => x.recurrenceId !== block.recurrenceId);
          d.recurrences = d.recurrences.filter((r) => r.id !== block.recurrenceId);
        }, { label: '반복 일정 전체 삭제' });
        ov.close();
        toast('반복 일정을 전체 삭제했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      } else if (hasRec) {
        commit((d) => {
          d.blocks = d.blocks.filter((x) => x.id !== block.id);
          const rec = d.recurrences.find((r) => r.id === block.recurrenceId);
          if (rec) { const set = new Set(rec.exceptions || []); set.add(block.date); rec.exceptions = [...set].sort(); }
        }, { label: '이 일정만 삭제' });
        ov.close();
        toast('이 회차만 삭제하고 다시 생기지 않게 건너뜁니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      } else {
        commit((d) => { d.blocks = d.blocks.filter((x) => x.id !== block.id); }, { label: '일정 삭제' });
        ov.close();
        toast('일정을 삭제했습니다', { actionLabel: '되돌리기', onAction: () => { const l = undo(); if (l) toast(`되돌림 · ${l}`); } });
      }
    });
  }
  return ov;
}

// ───────────────────────── 계정 · 백업 드로어 ─────────────────────────
function dataSection() {
  return `
  <section class="acc-data">
    <div class="overline">DATA & BACKUP</div>
    <div class="data-grid">
      <button class="data-btn" type="button" data-act="export-json">${icon('download', 17)}<span>JSON 백업</span></button>
      <button class="data-btn" type="button" data-act="export-ics">${icon('calendar', 17)}<span>.ics 내보내기</span></button>
      <button class="data-btn" type="button" data-act="import-json">${icon('upload', 17)}<span>JSON 가져오기</span></button>
      <button class="data-btn" type="button" data-act="print">${icon('printer', 17)}<span>인쇄하기</span></button>
    </div>
    <input type="file" id="importFile" accept="application/json,.json" class="visually-hidden">
    <p class="form-hint">계획 데이터는 Neon Postgres에 저장되며, 이 작업 공간에만 연결됩니다.</p>
  </section>`;
}

function accountHTML(tab) {
  const acc = getAccount();
  const guestMode = isGuest() || !acc;
  const head = `
    <header class="drawer-head">
      <div>
        <div class="overline">ACCOUNT</div>
        <h2 class="drawer-title">${guestMode ? '로그인 · 회원가입' : '내 계정'}</h2>
      </div>
      <button class="icon-btn" type="button" data-overlay-close aria-label="닫기">${icon('x', 18)}</button>
    </header>`;

  if (!guestMode) {
    const initial = (acc.displayName || acc.username || 'P').trim().charAt(0).toUpperCase();
    return `<div class="drawer-inner">${head}
      <div class="acc-profile">
        <div class="acc-avatar">${esc(initial)}</div>
        <div class="acc-id"><strong>${esc(acc.displayName || acc.username)}</strong><span>@${esc(acc.username)}</span></div>
        <span class="badge-ok">${icon('cloudCheck', 14)} 동기화됨</span>
      </div>
      <p class="acc-desc">이 계정으로 로그인한 모든 기기에서 같은 계획표를 이어서 쓸 수 있습니다.</p>
      <button class="btn btn-quiet btn-block" type="button" id="logoutBtn">${icon('logout', 16)} 로그아웃</button>
      ${dataSection()}
    </div>`;
  }

  const isLogin = tab === 'login';
  return `<div class="drawer-inner">${head}
    <div class="acc-note">
      <span class="acc-note-ico">${icon('cloud', 18)}</span>
      <div>
        <strong>지금은 게스트 작업 공간입니다</strong>
        <p>이 기기의 계획표는 자동 저장됩니다. 아이디를 만들면 휴대폰·PC 어디서든 이어서 쓸 수 있고, 지금까지 만든 일정도 그대로 연결됩니다.</p>
      </div>
    </div>
    <div class="seg-tabs" role="tablist">
      <button class="seg-tab ${isLogin ? 'is-active' : ''}" type="button" data-tab="login" role="tab" aria-selected="${isLogin}">로그인</button>
      <button class="seg-tab ${!isLogin ? 'is-active' : ''}" type="button" data-tab="signup" role="tab" aria-selected="${!isLogin}">회원가입</button>
      <span class="seg-indicator" style="transform:translateX(${isLogin ? 0 : 100}%)"></span>
    </div>
    <form class="form" id="authForm" data-tab="${tab}" novalidate>
      <label class="field">
        <span class="field-label">아이디</span>
        <input class="input" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" placeholder="영문 소문자·숫자 3~20자" autofocus>
      </label>
      <label class="field">
        <span class="field-label">비밀번호</span>
        <input class="input" type="password" name="password" autocomplete="${isLogin ? 'current-password' : 'new-password'}" maxlength="128" placeholder="4자 이상">
      </label>
      <p class="form-error" id="authError" role="alert"></p>
      <button class="btn btn-primary btn-block" type="submit">${isLogin ? `${icon('lock', 15)} 로그인` : '회원가입하고 계획표 연결'}</button>
      <p class="form-hint">${isLogin ? '가입할 때 만든 아이디와 비밀번호를 입력하세요.' : '가입하면 지금 게스트 계획표가 그대로 계정에 연결됩니다.'}</p>
    </form>
    ${dataSection()}
  </div>`;
}

export function openAccountDrawer(initialTab = 'login') {
  let tab = initialTab;
  const ov = openOverlay({ kind: 'drawer', html: '<div class="acc-root" id="accRoot"></div>', className: 'overlay-account' });
  const root = ov.panel.querySelector('#accRoot');

  const render = () => {
    root.innerHTML = accountHTML(tab);
    bind();
  };

  function bind() {
    const segs = root.querySelectorAll('.seg-tab');
    segs.forEach((s2) => s2.addEventListener('click', () => {
      if (tab === s2.dataset.tab) return;
      tab = s2.dataset.tab;
      render();
      const inp = root.querySelector('#authForm input[name="username"]');
      if (inp) inp.focus();
    }));

    const form = root.querySelector('#authForm');
    if (form) {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const errEl = root.querySelector('#authError');
        const btn = form.querySelector('button[type="submit"]');
        const username = form.elements.username.value.trim();
        const password = form.elements.password.value;
        errEl.textContent = '';
        if (!username) { errEl.textContent = '아이디를 입력해 주세요.'; form.elements.username.focus(); return; }
        if (!password) { errEl.textContent = '비밀번호를 입력해 주세요.'; form.elements.password.focus(); return; }
        btn.classList.add('is-loading'); btn.disabled = true;
        try {
          if (form.dataset.tab === 'login') { await login(username, password); toast('로그인했습니다 · 계획표를 불러왔어요', { tone: 'ok' }); }
          else { const r = await signup(username, password); toast(r.upgraded ? '회원가입 완료 · 지금 계획표가 계정에 연결되었습니다' : '회원가입 완료', { tone: 'ok' }); }
          ov.close();
        } catch (err) {
          errEl.textContent = err.message || '처리하지 못했습니다.';
          form.classList.remove('shake'); void form.offsetWidth; form.classList.add('shake');
          btn.classList.remove('is-loading'); btn.disabled = false;
        }
      });
    }

    const logoutBtn = root.querySelector('#logoutBtn');
    if (logoutBtn) logoutBtn.addEventListener('click', async () => {
      logoutBtn.classList.add('is-loading'); logoutBtn.disabled = true;
      try { await logout(); toast('로그아웃했습니다. 새 게스트 작업 공간으로 시작합니다.', { duration: 3200 }); ov.close(); }
      catch (err) { toast(err.message || '로그아웃에 실패했습니다.', { tone: 'warn' }); logoutBtn.classList.remove('is-loading'); logoutBtn.disabled = false; }
    });

    root.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'export-json') { exportJSON(); toast('JSON 백업 파일을 내려받았습니다', { tone: 'ok' }); }
      else if (act === 'export-ics') { exportICS(); toast('.ics 캘린더 파일을 내려받았습니다', { tone: 'ok' }); }
      else if (act === 'print') { ov.close(); printView(); }
      else if (act === 'import-json') { const f = root.querySelector('#importFile'); f.value = ''; f.click(); }
    }));
    const file = root.querySelector('#importFile');
    if (file) file.addEventListener('change', async () => {
      if (!file.files || !file.files[0]) return;
      const ok = await importJSONFile(file.files[0]);
      if (ok) ov.close();
    });
  }

  render();
  const unsub = subscribe((reason) => {
    if (ov.closed) { unsub(); return; }
    if (reason === 'auth') { tab = 'login'; render(); }
  });
  return ov;
}

// ───────────────────────── 명령 팔레트 ─────────────────────────
export function openPalette() {
  const ov = openOverlay({ kind: 'palette', html: `
    <div class="palette">
      <div class="palette-input-wrap">
        <span class="palette-ico">${icon('search', 18)}</span>
        <input id="paletteInput" class="palette-input" placeholder="화면 이동, 일정 검색, 명령 실행…" autocomplete="off" spellcheck="false" autofocus>
        <kbd class="kbd">ESC</kbd>
      </div>
      <div class="palette-list" id="paletteList" role="listbox"></div>
      <div class="palette-foot"><span><kbd class="kbd">↑</kbd> <kbd class="kbd">↓</kbd> 이동</span><span><kbd class="kbd">Enter</kbd> 실행</span></div>
    </div>`, dismissible: true, className: 'overlay-palette' });

  const input = ov.panel.querySelector('#paletteInput');
  const list = ov.panel.querySelector('#paletteList');

  const run = (fn) => { ov.close(); setTimeout(fn, 30); };

  const commands = [
    { group: '이동', label: '오늘 타임테이블', hint: '일간', ico: 'clock', run: () => go('today') },
    { group: '이동', label: '주간 보드', hint: '월~일', ico: 'columns', run: () => go('week') },
    { group: '이동', label: '월간 캘린더', hint: '한 달', ico: 'calendar', run: () => go('month') },
    { group: '이동', label: '목표 · 루틴 · 통계', hint: '관리', ico: 'sliders', run: () => go('manage') },
    { group: '명령', label: '스마트 자동 배치 실행', hint: '보관함의 할 일을 빈 시간에 배치', ico: 'bolt', run: () => { runAutoSchedule(); go('today'); } },
    { group: '명령', label: '일과 입력 · 하루 일과', hint: '텍스트 → 색깔 타임테이블', ico: 'wand', run: () => openScheduleInput({ mode: 'daily', date: ui.date }) },
    { group: '명령', label: '일과 입력 · 일주일 일과', hint: '요일별 자동 배치', ico: 'wand', run: () => openScheduleInput({ mode: 'weekly', date: ui.date }) },
    { group: '명령', label: '월별 계획 입력', hint: '한 달 계획 · 목표', ico: 'wand', run: () => openScheduleInput({ mode: 'monthly', date: ui.date }) },
    { group: '이동', label: '인강 시간표', hint: '관리 · 강좌 배치', ico: 'playCircle', run: () => go('manage', { manageTab: 'lecture' }) },
    { group: '명령', label: '새 일정 만들기', hint: ui.date, ico: 'plus', run: () => openBlockEditor({ date: ui.date, start: '09:00', end: '10:00' }) },
    { group: '명령', label: '새 할 일 추가', hint: '보관함', ico: 'inbox', run: () => { go('manage', { manageTab: 'inbox' }); setTimeout(() => { const el = document.getElementById('taskTitle'); if (el) el.focus(); }, 320); } },
    { group: '명령', label: '집중 타이머 시작 / 일시정지', hint: '포모도로', ico: 'play', run: () => timerToggle() },
    { group: '명령', label: '집중 타이머 초기화', hint: '포모도로', ico: 'reset', run: () => timerReset() },
    { group: '명령', label: getState().settings.theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환', hint: '테마', ico: getState().settings.theme === 'dark' ? 'sun' : 'moon', run: () => import('../store.js').then((m) => m.toggleTheme()) },
    { group: '명령', label: '계정 · 백업 · 내보내기', hint: '계정', ico: 'user', run: () => openAccountDrawer('login') },
    { group: '명령', label: 'JSON 백업 내보내기', hint: '내보내기', ico: 'download', run: () => { exportJSON(); toast('JSON 백업 파일을 내려받았습니다', { tone: 'ok' }); } },
    { group: '명령', label: '.ics 캘린더 내보내기', hint: '내보내기', ico: 'calendar', run: () => { exportICS(); toast('.ics 파일을 내려받았습니다', { tone: 'ok' }); } },
  ];

  const st = getState();
  const catName = new Map(st.categories.map((c) => [c.id, c.name]));
  const blockItems = st.blocks
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date) || a.start.localeCompare(b.start))
    .map((b) => ({
      group: '일정', label: b.title, hint: `${formatKoreanDate(b.date, { short: true })} · ${b.start}–${b.end} · ${catName.get(b.categoryId) || ''}`,
      ico: 'calendar', run: () => goDate('today', b.date),
    }));

  let items = [];
  let active = 0;

  function matches(q) {
    q = q.trim().toLowerCase();
    const cmd = commands.filter((c) => !q || `${c.label} ${c.hint} ${c.group}`.toLowerCase().includes(q));
    const blocks = q ? blockItems.filter((b) => `${b.label} ${b.hint}`.toLowerCase().includes(q)).slice(0, 8) : blockItems.slice(0, 4);
    return [...cmd, ...blocks];
  }

  function render() {
    const q = input.value;
    items = matches(q);
    if (active >= items.length) active = Math.max(0, items.length - 1);
    if (!items.length) {
      list.innerHTML = `<div class="palette-empty">${icon('search', 22)}<span>검색 결과가 없습니다</span></div>`;
      return;
    }
    let html = '';
    let lastGroup = null;
    items.forEach((it, i) => {
      if (it.group !== lastGroup) { html += `<div class="palette-group">${esc(it.group)}</div>`; lastGroup = it.group; }
      html += `<button type="button" class="palette-item ${i === active ? 'is-active' : ''}" data-idx="${i}" role="option">
        <span class="pi-ico">${icon(it.ico, 17)}</span>
        <span class="pi-label">${esc(it.label)}</span>
        <span class="pi-hint">${esc(it.hint || '')}</span>
      </button>`;
    });
    list.innerHTML = html;
    const act = list.querySelector('.is-active');
    if (act) act.scrollIntoView({ block: 'nearest' });
  }

  input.addEventListener('input', () => { active = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); active = Math.min(items.length - 1, active + 1); render(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); active = Math.max(0, active - 1); render(); }
    else if (e.key === 'Enter') { e.preventDefault(); const it = items[active]; if (it) run(it.run); }
  });
  list.addEventListener('mousemove', (e) => {
    const btn = e.target.closest('.palette-item');
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    if (idx !== active) { active = idx; list.querySelectorAll('.palette-item').forEach((n) => n.classList.toggle('is-active', Number(n.dataset.idx) === active)); }
  });
  list.addEventListener('click', (e) => {
    const btn = e.target.closest('.palette-item');
    if (!btn) return;
    const it = items[Number(btn.dataset.idx)];
    if (it) run(it.run);
  });
  render();
  try { input.focus({ preventScroll: true }); } catch (_) { /* noop */ }
  return ov;
}

export { PRIORITY_LABEL, formatDuration };
