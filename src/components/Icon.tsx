const glyphs = {
  games: <><rect x="3.5" y="3.5" width="6" height="6" rx="1.2"/><rect x="14.5" y="3.5" width="6" height="6" rx="1.2"/><rect x="3.5" y="14.5" width="6" height="6" rx="1.2"/><rect x="14.5" y="14.5" width="6" height="6" rx="1.2"/></>,
  room: <><path d="m3 11 9-7.5 9 7.5M5.5 9.5v10a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1v-10"/><path d="M10 20.5v-6h4v6"/></>,
  mail: <><rect x="3" y="5.5" width="18" height="13" rx="2"/><path d="m4 7 7 5.5a1.7 1.7 0 0 0 2 0L20 7"/></>,
  chat: <><path d="M20.5 11.5a8 8 0 0 1-8 8H5l1.3-3.2a8 8 0 1 1 14.2-4.8Z"/><path d="M9 11.5h6m-6 3h3.5"/></>,
  settings: <><path d="m10 4-.5 2.1-1.8 1-2.1-.6-2 3.4 1.6 1.6v2l-1.6 1.6 2 3.4 2.1-.6 1.8 1 .5 2.1h4l.5-2.1 1.8-1 2.1.6 2-3.4-1.6-1.6v-2l1.6-1.6-2-3.4-2.1.6-1.8-1L14 4z"/><circle cx="12" cy="12.5" r="2.7"/></>,
  user: <><circle cx="12" cy="8" r="3.2"/><path d="M5 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1"/></>,
  snow: <><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9 5l3 3 3-3m-6 14 3-3 3 3M4.5 11l4.1-1.1-1.1-4.1m12 7.2-4.1 1.1 1.1 4.1m-12-5.2 4.1 1.1-1.1 4.1m12-7.2-4.1-1.1 1.1-4.1"/></>,
  bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-2 7-2 9h16c0-2-2-2-2-9m-8 12a2 2 0 0 0 4 0"/></>,
  calendar: <><rect x="4" y="6" width="16" height="14" rx="2"/><path d="M8 4v4m8-4v4M4 10h16m-11 5h.01m3 0h.01m3 0h.01"/></>,
  plus: <><path d="M12 5v14M5 12h14"/></>,
  arrow: <><path d="M4 12h15m-6-6 6 6-6 6"/></>,
  chevron: <><path d="m9 5 7 7-7 7"/></>,
  link: <><path d="m10 8 2.5-2.5a4.2 4.2 0 0 1 6 6L16 14m-2 2-2.5 2.5a4.2 4.2 0 0 1-6-6L8 10m1.5 4.5 5-5"/></>,
  close: <><path d="m6 6 12 12M18 6 6 18"/></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01"/></>,
  check: <><path d="m5 12 4 4 10-10"/></>,
  gift: <><rect x="4" y="10" width="16" height="10" rx="1"/><path d="M4 10H3V6.5h18V10h-1M12 6.5V20m0-13.5H9.7C6 6.5 6 2.5 8.7 3 10 3.3 11.1 5 12 6.5Zm0 0h2.3c3.7 0 3.7-4 1-3.5C14 3.3 12.9 5 12 6.5Z"/></>,
  photo: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m5 18 4.5-4.5 2.5 2.5 4-5 5 5"/></>,
  none: <><circle cx="12" cy="12" r="8"/><path d="m6.4 17.6 11.2-11.2"/></>,
  shuffle: <><path d="M3 6h2c4 0 6 12 10 12h5m-4-4 4 4-4 4M3 18h2c1.6 0 2.9-1.9 4-4m4-4c1.1-2.1 2.4-4 4-4h3m-4-4 4 4-4 4"/></>,
  sparkles: <><path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9Z"/><path d="M19 3v3m-1.5-1.5h3M5 17v3m-1.5-1.5h3"/></>,
  heart: <><path d="M12 20s-7-4.4-9-8.8C1.6 8 3.6 4.8 7 4.8c2 0 3.6 1.1 5 2.8 1.4-1.7 3-2.8 5-2.8 3.4 0 5.4 3.2 4 6.4-2 4.4-9 8.8-9 8.8Z"/></>,
  share: <><path d="M12 15V4m0 0-4 4m4-4 4 4"/><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></>,
  music: <><path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></>,
};

export type IconName = keyof typeof glyphs;

export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {glyphs[name]}
    </svg>
  );
}
