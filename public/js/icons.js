// icons.js — 인라인 SVG 아이콘 (유니코드 이모지 금지 · 깔끔한 선 스타일)
const S = (inner, vb = '0 0 24 24') => `<svg viewBox="${vb}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;

export const ICONS = {
  logo: `<svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><rect x="2" y="2" width="28" height="28" rx="7" fill="#3f7d4a"/><path d="M8 23c2.5-6 6.5-9.5 15-11-1 8.5-5.5 12.5-11 12.5-1.6 0-3-.5-4-1.5Z" fill="#e8f2d4"/><path d="M8 24c3.5-5 8-8 13.5-10" stroke="#3f7d4a" stroke-width="1.6" stroke-linecap="round"/><path d="M5 26.5h22" stroke="#2c5c36" stroke-width="2" stroke-linecap="round"/></svg>`,
  coin: S('<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.2 9.6c.6-1 1.7-1.6 2.8-1.6 1.7 0 2.9.9 2.9 2.2 0 1.5-1.4 2-2.9 2.2-1.6.2-3 .7-3 2.2 0 1.3 1.3 2.2 3 2.2 1.2 0 2.3-.6 2.9-1.6"/>'),
  bag: S('<path d="M6 9h12l1.2 10.2a1.8 1.8 0 0 1-1.8 2H6.6a1.8 1.8 0 0 1-1.8-2L6 9Z"/><path d="M9 9V7.5a3 3 0 0 1 6 0V9"/>'),
  sound: S('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.6 7.6 0 0 1 0 11"/>'),
  soundOff: S('<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l4.5 5M20.5 9.5l-4.5 5"/>'),
  chat: S('<path d="M4.5 5.5h15a1.5 1.5 0 0 1 1.5 1.5v8.5a1.5 1.5 0 0 1-1.5 1.5H11l-4.5 3.5V17H4.5A1.5 1.5 0 0 1 3 15.5V7a1.5 1.5 0 0 1 1.5-1.5Z"/>'),
  share: S('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1.2 1.2"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1.2-1.2"/>'),
  close: S('<path d="M6 6l12 12M18 6L6 18"/>'),
  check: S('<path d="M5 12.5l4.5 4.5L19 7.5"/>'),
  users: S('<circle cx="9" cy="8" r="3.2"/><path d="M3 19c.5-3 2.8-4.8 6-4.8s5.5 1.8 6 4.8"/><circle cx="17" cy="9" r="2.4"/><path d="M16.5 14.4c2.4.2 4 1.7 4.5 4.1"/>'),
  send: S('<path d="M4 11.5L20 4l-6.5 16-2.6-6.4L4 11.5Z"/><path d="M10.9 13.6L20 4"/>'),
  shop: S('<path d="M5 9h14l-1 11H6L5 9Z"/><path d="M9 9V7.5a3 3 0 0 1 6 0V9"/><path d="M9.5 13.5h5"/>'),
  trophy: S('<path d="M7 4h10v5a5 5 0 0 1-10 0V4Z"/><path d="M7 6H4.5a2 2 0 0 0 0 4H7M17 6h2.5a2 2 0 0 1 0 4H17"/><path d="M12 14v3.5M8.5 20.5h7M10 17.5h4l.5 3h-5l.5-3Z"/>'),
  pin: S('<path d="M12 21s6.5-6 6.5-11a6.5 6.5 0 1 0-13 0C5.5 15 12 21 12 21Z"/><circle cx="12" cy="10" r="2.3"/>'),
  leaf: S('<path d="M5 19c1.5-8 6.5-12.5 15-13-.8 9-5 13.5-11 13.5-1.5 0-3-.2-4-.5Z"/><path d="M5 20c3.5-5 7.5-8.5 12.5-11"/>'),
  arrowUp: S('<path d="M12 19V5M6 11l6-6 6 6"/>'),
  speed: S('<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4.2-5.2"/><circle cx="12" cy="16" r="1.4"/>'),
  bagUp: S('<path d="M6 9h12l1.2 10.2a1.8 1.8 0 0 1-1.8 2H6.6a1.8 1.8 0 0 1-1.8-2L6 9Z"/><path d="M12 15.5V10M9.5 12.5L12 10l2.5 2.5"/>'),
  boot: S('<path d="M7 4h5v8l6 2.5a2 2 0 0 1 1.3 1.9V19H7v-6.5"/>'),

  // 도구 아이콘 6종
  bare: S('<path d="M8 20.5V12l-2.2-2.2a1.4 1.4 0 0 1 2-2L10 9.5V5.6a1.4 1.4 0 0 1 2.8 0V9m0-.5V4.4a1.4 1.4 0 0 1 2.8 0V9m0 .3V5.6a1.4 1.4 0 0 1 2.8 0V14c0 3.6-1.8 6.5-4.6 6.5H8Z"/>'),
  scraper: S('<path d="M4 20l6.5-6.5"/><path d="M12.5 6.5l5 5-3.2 3.2-5-5 3.2-3.2Z"/><path d="M14.5 4.5l5 5"/><path d="M10.5 15.5l-2 2"/>'),
  tape: S('<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="3"/><path d="M19.5 12c0 4-3 7.5-7.5 7.5S4.5 16 4.5 12"/><path d="M12 4.5l3.5 3.5"/>'),
  vacuum: S('<path d="M6 10c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M12 4v9"/><path d="M8 13l4 7 4-7"/><path d="M6 21h12"/>'),
  blower: S('<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M17 10h4l-1.5 4H17"/><path d="M10 7V4.5h4V7"/><path d="M5 12h2M5 15h2M5 9h2"/><circle cx="12" cy="12" r="1.6"/>'),
  peeler: S('<path d="M4 16h13l3-5h-4"/><circle cx="7" cy="18" r="2.2"/><circle cx="15" cy="18" r="2.2"/><path d="M4 16v-3h9"/><path d="M17 11l3-4"/>'),
};
