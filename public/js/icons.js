// icons.js — 얇은 선(1.5px) 인라인 SVG 아이콘 모음 (UI에 유니코드 이모지 사용 안 함)
const P = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2.2M12 19.8V22M4.93 4.93l1.56 1.56M17.51 17.51l1.56 1.56M2 12h2.2M19.8 12H22M4.93 19.07l1.56-1.56M17.51 6.49l1.56-1.56"/>',
  moon: '<path d="M20.2 14.2A8.2 8.2 0 0 1 9.8 3.8a8.2 8.2 0 1 0 10.4 10.4z"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  undo: '<path d="M9 7L4 12l5 5"/><path d="M4 12h10a5 5 0 0 1 0 10h-1"/>',
  redo: '<path d="M15 7l5 5-5 5"/><path d="M20 12H10a5 5 0 0 0 0 10h1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  check: '<path d="M5 12.5l4.2 4.2L19 6.8"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevLeft: '<path d="M14.5 6l-6 6 6 6"/>',
  chevRight: '<path d="M9.5 6l6 6-6 6"/>',
  chevDown: '<path d="M6 9.5l6 6 6-6"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="1.5"/><path d="M3.5 9.8h17M8 3v4M16 3v4"/>',
  columns: '<rect x="3.5" y="4.5" width="17" height="15" rx="1.2"/><path d="M9.2 4.5v15M14.8 4.5v15"/>',
  grid: '<rect x="3.5" y="3.5" width="17" height="17" rx="1.2"/><path d="M3.5 9h17M3.5 15h17M9 3.5v17M15 3.5v17"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1"/><circle cx="15" cy="7" r="1.8"/><circle cx="9" cy="12" r="1.8"/><circle cx="17" cy="17" r="1.8"/>',
  inbox: '<path d="M4 13.5l2.5-8h11l2.5 8"/><path d="M4 13.5v5.5h16v-5.5h-4.5a3.5 3.5 0 0 1-7 0z"/>',
  bolt: '<path d="M13 2.5L5 13.5h6l-1 8 8-11h-6z"/>',
  repeat: '<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H19"/><path d="M16 3l3 3-3 3"/><path d="M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H5"/><path d="M8 21l-3-3 3-3"/>',
  flag: '<path d="M5.5 21V4"/><path d="M5.5 4.5h12l-2.5 4 2.5 4h-12"/>',
  chart: '<path d="M4 20h16"/><rect x="6" y="12" width="3" height="8"/><rect x="10.5" y="8" width="3" height="12"/><rect x="15" y="4" width="3" height="16"/>',
  circleCheck: '<circle cx="12" cy="12" r="8.5"/><path d="M8 12.3l2.8 2.8L16.2 9.5"/>',
  play: '<path d="M7.5 4.8v14.4l11.5-7.2z"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  reset: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3"/><path d="M4.5 4.5v3.2h3.2"/>',
  trash: '<path d="M4.5 6.5h15M9.5 6.5V4h5v2.5M6.5 6.5l.8 13h9.4l.8-13"/><path d="M10 10.5v5.5M14 10.5v5.5"/>',
  edit: '<path d="M4 20h4l10.5-10.5-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5"/><path d="M4.5 19.5h15"/>',
  upload: '<path d="M12 15V4M7.5 8.5L12 4l4.5 4.5"/><path d="M4.5 19.5h15"/>',
  printer: '<path d="M7 8V4h10v4"/><rect x="4" y="8" width="16" height="8" rx="1"/><path d="M7 13h10v7H7z"/>',
  user: '<circle cx="12" cy="8" r="3.8"/><path d="M4.5 20c.8-3.6 3.8-5.5 7.5-5.5s6.7 1.9 7.5 5.5"/>',
  logout: '<path d="M10 4.5H5v15h5"/><path d="M14.5 8l4 4-4 4"/><path d="M18.5 12H9.5"/>',
  lock: '<rect x="5" y="10.5" width="14" height="9.5" rx="1.2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/>',
  arrowRight: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  layers: '<path d="M12 3.5l8.5 4.5L12 12.5 3.5 8z"/><path d="M3.5 12.5L12 17l8.5-4.5"/><path d="M3.5 16.5L12 21l8.5-4.5"/>',
  alert: '<path d="M12 4L2.8 19.5h18.4z"/><path d="M12 10v4.5M12 17.2v.3"/>',
  cloud: '<path d="M7 18.5h10.2a3.8 3.8 0 0 0 .6-7.5A5.6 5.6 0 0 0 7 9.3 4.7 4.7 0 0 0 7 18.5z"/>',
  cloudCheck: '<path d="M7 18.5h10.2a3.8 3.8 0 0 0 .6-7.5A5.6 5.6 0 0 0 7 9.3 4.7 4.7 0 0 0 7 18.5z"/><path d="M9.5 13.5l2 2 3.5-3.7"/>',
  grip: '<path d="M9 6.5h.01M15 6.5h.01M9 12h.01M15 12h.01M9 17.5h.01M15 17.5h.01" stroke-width="2.2"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  command: '<path d="M8.5 8.5h7v7h-7z"/><path d="M8.5 8.5V6.8A1.8 1.8 0 1 0 6.7 8.5zM15.5 8.5V6.8a1.8 1.8 0 1 1 1.8 1.7zM8.5 15.5v1.7a1.8 1.8 0 1 1-1.8-1.7zM15.5 15.5v1.7a1.8 1.8 0 1 0 1.8-1.7z"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
};

export function icon(name, size = 18, cls = '') {
  return `<svg class="ico${cls ? ' ' + cls : ''}" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
}

export function brandMark(size = 22) {
  return `<svg class="brand-svg" width="${size}" height="${size}" viewBox="0 0 22 22" aria-hidden="true"><rect width="22" height="22" class="bm-bg"/><path d="M6 5.8h10M6 11h7.5M6 16.2h10" class="bm-fg" stroke-width="1.5" fill="none"/></svg>`;
}
