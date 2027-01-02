import type { CSSProperties } from "react";

/** The icon set: stroke paths on a 24 px grid, drawn at 1.8 px in the current text color. */
const PATHS = {
  chevron: "M9 6l6 6-6 6",
  chevDown: "M6 9l6 6 6-6",
  back: "M15.5 5l-7 7 7 7",
  search: "M10.5 17.5a7 7 0 100-14 7 7 0 000 14zM20.5 20.5l-4.3-4.3",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  check: "M5 12.5l4.5 4.5L19 7.5",
  alert: "M12 8v5M12 17h.01M10.3 3.9L2.4 18a2 2 0 001.7 3h15.8a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  info: "M12 11v6M12 7.5h.01M12 21a9 9 0 100-18 9 9 0 000 18z",
  clock: "M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z",
  lock: "M7 11V8a5 5 0 0110 0v3M6 11h12a1 1 0 011 1v8a1 1 0 01-1 1H6a1 1 0 01-1-1v-8a1 1 0 011-1z",
  copy: "M9 9h10a1 1 0 011 1v10a1 1 0 01-1 1H9a1 1 0 01-1-1V10a1 1 0 011-1zM5 15H4a1 1 0 01-1-1V4a1 1 0 011-1h10a1 1 0 011 1v1",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 100-6 3 3 0 000 6z",
  terminal: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM7 10l3 2-3 2M12 15h5",
  browser: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM3 9h18M7 7h.01M10 7h.01",
  pulse: "M3 12h4l3-7 4 14 3-7h4",
  bolt: "M13 3L4 14h6l-1 7 9-11h-6l1-7z",
  reply: "M9 14L4 9l5-5M4 9h9a7 7 0 017 7v3",
  send: "M5 12l14-7-5 14-2-6-7-1z",
  clip: "M20 11.5l-8 8a5 5 0 01-7-7l8.5-8.5a3.3 3.3 0 014.7 4.7L9.7 17.2a1.7 1.7 0 01-2.4-2.4L15 7",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  graph: "M6 6a2 2 0 100-4 2 2 0 000 4zM18 10a2 2 0 100-4 2 2 0 000 4zM8 22a2 2 0 100-4 2 2 0 000 4zM7.7 5.4l8.6 4M8 18.2l8.5-6.6",
  bulb: "M9 18h6M10 21h4M12 3a6 6 0 00-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0012 3z",
  user: "M12 12a4 4 0 100-8 4 4 0 000 8zM4 21a8 8 0 0116 0",
  wifi: "M2 9a15 15 0 0120 0M5 12.5a10 10 0 0114 0M8.5 16a5 5 0 017 0M12 19.5h.01",
  wifiOff: "M3 3l18 18M2 9a15 15 0 015.4-3.3M5 12.5a10 10 0 013.5-2.4M8.5 16a5 5 0 013.4-1.4M17 12.7a10 10 0 012 1.8M12 19.5h.01",
  retry: "M20 12a8 8 0 11-2.3-5.7M20 4v5h-5",
  pencil: "M4 20h4L19 9l-4-4L4 16v4zM13.5 6.5l4 4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  key: "M15 8a4 4 0 11-3.9 4.9L3 21v-3h3v-3h3l2-2A4 4 0 0115 8zM16.5 8.5h.01",
  note: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5",
  card: "M3 6h18v12H3zM3 10h18",
  idCard: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM9 12a2 2 0 100-4 2 2 0 000 4zM6 16a3 3 0 016 0M14 10h4M14 14h3",
  passport: "M6 3h11a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM12 13.5a3 3 0 100-6 3 3 0 000 6zM9 17.5h6",
  folder: "M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1z",
  folderPlus: "M3 6a1 1 0 011-1h5l2 2h9a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1zM12 10.5v5M9.5 13h5",
  folderOpen: "M3 17V6a1 1 0 011-1h5l2 2h7a1 1 0 011 1v2M3.2 18.2L5.4 11a1 1 0 01.96-.7H21a.7.7 0 01.67.9l-2.1 6.9a1 1 0 01-.96.7H4a.9.9 0 01-.8-1.1z",
  star: "M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z",
  power: "M12 3v9M6.4 7.2a8 8 0 1011.2 0",
  home: "M4 11l8-7 8 7v9a1 1 0 01-1 1h-4v-6H9v6H5a1 1 0 01-1-1z",
  pin: "M12 21s7-6.2 7-11a7 7 0 10-14 0c0 4.8 7 11 7 11zM12 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  cal: "M5 5h14a1 1 0 011 1v13a1 1 0 01-1 1H5a1 1 0 01-1-1V6a1 1 0 011-1zM4 10h16M8 3v4M16 3v4",
  server: "M4 4h16v6H4zM4 14h16v6H4zM8 7h.01M8 17h.01",
  drive: "M3 14l3-8h12l3 8v5H3zM3 14h18M7 17h.01",
  qr: "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h.01M20 14h.01",
  video: "M3 7h11a1 1 0 011 1v8a1 1 0 01-1 1H3a1 1 0 01-1-1V8a1 1 0 011-1zM16 10.5l5-3v9l-5-3z",
  link: "M10 14a5 5 0 007 0l3-3a5 5 0 00-7-7l-1 1M14 10a5 5 0 00-7 0l-3 3a5 5 0 007 7l1-1",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  expand: "M4 14v6h6M20 10V4h-6M4 20l7-7M20 4l-7 7",
  layout: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM12 5v14M12 12h9",
  sun: "M12 17a5 5 0 100-10 5 5 0 000 10zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  pause: "M8 5v14M16 5v14",
  play: "M7 4l13 8-13 8z",
  drag: "M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01",
  filter: "M3 5h18l-7 8v6l-4-2v-4z",
  mic: "M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zM6 11a6 6 0 0012 0M12 17v4",
  camera: "M4 8h3l2-3h6l2 3h3a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1zM12 17a4 4 0 100-8 4 4 0 000 8z",
  image: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM8 11a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM21 16l-5-5-8 8",
  doc: "M6 3h9l4 4v14H6zM14 3v5h5",
  minimize: "M5 12h14",
  maximize: "M6 6h12v12H6z",
  restore: "M9 9h9v9H9zM6 14V6h8",
  brain: "M9.5 3A3.5 3.5 0 006 6.5v.2A3.5 3.5 0 004 10a3.5 3.5 0 001.2 2.6A3.5 3.5 0 006 17a3.5 3.5 0 003.5 3.5M9.5 3v17.5M9.5 3A2.5 2.5 0 0112 5.5M14.5 3A3.5 3.5 0 0118 6.5v.2A3.5 3.5 0 0120 10a3.5 3.5 0 01-1.2 2.6A3.5 3.5 0 0118 17a3.5 3.5 0 01-3.5 3.5M14.5 3v17.5M14.5 3A2.5 2.5 0 0012 5.5",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 01-1 1H5a1 1 0 01-1-1V7a1 1 0 011-1h5",
  volume: "M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12",
  "volume-off": "M4 9v6h4l5 4V5L8 9zM17 9l5 6M22 9l-5 6",
  download: "M12 4v11M7.5 10.5L12 15l4.5-4.5M5 20h14",
  plug: "M9 3v5M15 3v5M6 8h12v4a6 6 0 01-12 0zM12 18v3",
  toggle: "M8 4h8a3.5 3.5 0 010 7H8a3.5 3.5 0 010-7zM8 13h8a3.5 3.5 0 010 7H8a3.5 3.5 0 010-7zM8 7.5h.01M16 16.5h.01",
  fan: "M12 12c-1-4 0-8 3-8s4 5-3 8zM12 12c4-1 8 0 8 3s-5 4-8-3zM12 12c1 4 0 8-3 8s-4-5 3-8zM12 12c-4 1-8 0-8-3s5-4 8 3z",
  thermometer: "M10 5a2 2 0 014 0v8.5a4 4 0 11-4 0zM12 10v7",
  blinds: "M4 4h16M6 4v13M18 4v13M6 8.5h12M6 13h12M6 17h12M12 17v4",
  sensor: "M8 3h8a2 2 0 012 2v14a2 2 0 01-2 2H8a2 2 0 01-2-2V5a2 2 0 012-2zM12 16h.01M9.8 12.6a3.2 3.2 0 014.4 0M8.2 9.6a5.6 5.6 0 017.6 0",
  motion: "M13.5 5.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM9 21l2.5-6-2-3 1-4 3.5-.5 2 3 3 1M11.5 15l3 2 1 4M10.5 8L8 9.5 7 12M3 8h2M2 12h3",
  droplet: "M12 3s6 6.5 6 11a6 6 0 01-12 0c0-4.5 6-11 6-11z",
  speaker: "M7 3h10a1 1 0 011 1v16a1 1 0 01-1 1H7a1 1 0 01-1-1V4a1 1 0 011-1zM12 18a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM12 7h.01",
  tv: "M4 5h16a1 1 0 011 1v10a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM8 21h8M12 17v4",
  vacuum: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 14.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM8 6.5a7 7 0 018 0",
  circles: "M8 10.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM16 10.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM8 18.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM16 18.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5z",
  thumbtack: "M9 3h6l-1 6 3 3v2H7v-2l3-3zM12 14v7",
  layers: "M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17.5l9 5 9-5",
  wrap: "M4 6h16M4 12h12.5a3.5 3.5 0 010 7H12M14.5 16.5L12 19l2.5 2.5M4 19h4",
  zoomIn: "M10.5 17.5a7 7 0 100-14 7 7 0 000 14zM20.5 20.5l-4.3-4.3M10.5 7.5v6M7.5 10.5h6",
  zoomOut: "M10.5 17.5a7 7 0 100-14 7 7 0 000 14zM20.5 20.5l-4.3-4.3M7.5 10.5h6",
  eraser: "M8.5 20l-5-5a1.4 1.4 0 010-2l9-9a1.4 1.4 0 012 0l5.5 5.5a1.4 1.4 0 010 2L11.5 20zM8 8.5l7.5 7.5M8.5 20H20",
  clipboard: "M9 5H6.5A1.5 1.5 0 005 6.5v12A1.5 1.5 0 006.5 20h11a1.5 1.5 0 001.5-1.5v-12A1.5 1.5 0 0017.5 5H15M9 3.5h6v3H9z",
  scissors: "M6 9a3 3 0 100-6 3 3 0 000 6zM6 21a3 3 0 100-6 3 3 0 000 6zM20 4L8.1 15.9M14.5 14.5L20 20M8.1 8.1L12 12",
  snow: "M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9.5 4.5L12 6.5l2.5-2M9.5 19.5l2.5-2 2.5 2",
} as const;


/** Glyphs beyond the interface set, in the same grid and stroke, for workspace and Chaavi marks. */
const AGENT_PATHS = {
  briefcase: "M4 8h16a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1zM9 8V6a1 1 0 011-1h4a1 1 0 011 1v2M3 13h18",
  building: "M6 21V4a1 1 0 011-1h10a1 1 0 011 1v17M3 21h18M10 7h.01M14 7h.01M10 11h.01M14 11h.01M10 21v-4h4v4",
  handshake: "M2 9h3v7H2zM19 9h3v7h-3zM5 10l4-2 3 1.5L15 8l4 2M5 15l3.5 3a1.6 1.6 0 002.3-2.2M10.5 17l1.5 1.5a1.6 1.6 0 002.3-2.2L12 14",
  chart: "M4 4v16h16M8 16v-5M12 16V8M16 16v-3",
  target: "M12 21a9 9 0 100-18 9 9 0 000 18zM12 16.5a4.5 4.5 0 100-9 4.5 4.5 0 000 9zM12 12h.01",
  trophy: "M8 4h8v5a4 4 0 01-8 0zM8 6H4v1a3 3 0 003 3M16 6h4v1a3 3 0 01-3 3M12 13v4M8 20h8M10 17h4",
  megaphone: "M4 10v4a1 1 0 001 1h2l8 4V5L7 9H5a1 1 0 00-1 1zM19 9a4 4 0 010 6M7 15l1 5h2l-1-4.5",
  "graduation-cap": "M12 5L2 10l10 5 10-5zM6 12.5V17c0 1.2 2.7 2.5 6 2.5s6-1.3 6-2.5v-4.5M22 10v5",
  book: "M4 5.5A1.5 1.5 0 015.5 4H19v14H5.5A1.5 1.5 0 004 19.5zM4 19.5A1.5 1.5 0 005.5 21H19v-3",
  notebook: "M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM9 3v18M12 8h4M12 12h4",
  flask: "M9 3h6M10 3v6.2L4.6 18.4A1.5 1.5 0 005.9 21h12.2a1.5 1.5 0 001.3-2.6L14 9.2V3M7.5 15h9",
  calculator: "M6 3h12a1 1 0 011 1v16a1 1 0 01-1 1H6a1 1 0 01-1-1V4a1 1 0 011-1zM8 7h8v3H8zM8.5 14h.01M12 14h.01M15.5 14h.01M8.5 17.5h.01M12 17.5h.01M15.5 17.5h.01",
  globe: "M12 21a9 9 0 100-18 9 9 0 000 18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9S14.5 18.5 12 21c-2.5-2.5-3.5-5.5-3.5-9S9.5 5.5 12 3z",
  music: "M9 18V5l11-2v13M9 18a3 3 0 11-6 0 3 3 0 016 0zM20 16a3 3 0 11-6 0 3 3 0 016 0z",
  palette: "M12 3a9 9 0 100 18c1.2 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1 .8-1.8 1.8-1.8H17a4 4 0 004-4c0-4.4-4-8-9-8zM7.5 11h.01M10 7.5h.01M14.5 7.5h.01",
  leaf: "M20 4C10 5 5 11 5 19c8 0 14-5 15-15zM5 19c2-5 5-8 9-10",
  dollar: "M12 21a9 9 0 100-18 9 9 0 000 18zM14.8 9.2c-.4-1-1.5-1.7-2.8-1.7-1.6 0-2.8.9-2.8 2.1 0 3 5.8 1.6 5.8 4.4 0 1.2-1.2 2.1-2.9 2.1-1.4 0-2.5-.7-2.9-1.8M12 6v1.5M12 16.5V18",
  wallet: "M4 7a2 2 0 002 2h13a1 1 0 011 1v9a1 1 0 01-1 1H6a2 2 0 01-2-2zM4 7a2 2 0 012-2h10v4M16.5 14h.01",
  bank: "M3 10l9-6 9 6zM6 13v5M10 13v5M14 13v5M18 13v5M4 21h16",
  heart: "M12 20s-8-4.8-8-11a4.5 4.5 0 018-2.7A4.5 4.5 0 0120 9c0 6.2-8 11-8 11z",
  "heart-pulse": "M12 20s-8-4.8-8-11a4.5 4.5 0 018-2.7A4.5 4.5 0 0120 9c0 6.2-8 11-8 11zM6.5 12.5H9l1.5-3 3 5 1.5-2h2.5",
  pill: "M10.5 20.5a4.95 4.95 0 01-7-7l10-10a4.95 4.95 0 017 7zM8.5 8.5l7 7",
  dumbbell: "M6 7v10M3.5 9.5v5M18 7v10M20.5 9.5v5M6 12h12",
  stethoscope: "M6 3v6a4 4 0 008 0V3M5 3h2M13 3h2M10 13v2a5 5 0 0010 0v-1M20 10a2 2 0 100 4 2 2 0 000-4z",
  bed: "M3 19V6M3 15h18v4M21 15v-2a3 3 0 00-3-3h-7v5M7 12.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  "fork-knife": "M6 3v5a2 2 0 004 0V3M8 10v11M17 21V3c-2 1-3.5 4-3.5 7 0 1.5 1.5 2.5 3.5 2.5",
  shield: "M12 3l8 3v6c0 4.5-3.3 7.8-8 9-4.7-1.2-8-4.5-8-9V6z",
  wrench: "M15 4.5a4.5 4.5 0 00-4 6L4 17.5A1.8 1.8 0 006.5 20l7-7a4.5 4.5 0 006-4l-3 3-2.5-.5-.5-2.5 3-3A4.5 4.5 0 0015 4.5z",
  gear: "M10.5 3h3l.5 2.5 1.8.8 2.2-1.4 2.1 2.1-1.4 2.2.8 1.8 2.5.5v3l-2.5.5-.8 1.8 1.4 2.2-2.1 2.1-2.2-1.4-1.8.8-.5 2.5h-3l-.5-2.5-1.8-.8-2.2 1.4-2.1-2.1 1.4-2.2-.8-1.8L3 13.5v-3l2.5-.5.8-1.8-1.4-2.2 2.1-2.1 2.2 1.4 1.8-.8zM12 15a3 3 0 100-6 3 3 0 000 6z",
  cart: "M3 4h2.5l2 11h10l2-8H7M9.5 20h.01M17 20h.01",
  gift: "M4 10h16v10H4zM3 7h18v3H3zM12 7v13M12 7c-1-3-5-3.5-5-1.5S10 7 12 7zM12 7c1-3 5-3.5 5-1.5S14 7 12 7z",
  envelope: "M4 5h16a1 1 0 011 1v12a1 1 0 01-1 1H4a1 1 0 01-1-1V6a1 1 0 011-1zM3 7l9 6.5L21 7",
  chat: "M4 5h16a1 1 0 011 1v10a1 1 0 01-1 1h-8l-5 4v-4H4a1 1 0 01-1-1V6a1 1 0 011-1z",
  phone: "M6.5 3h3L11 7.5 9 9a11 11 0 006 6l1.5-2 4.5 1.5v3a2 2 0 01-2 2A16 16 0 014 5a2 2 0 012-2z",
  film: "M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4",
  gamepad: "M7 8h10a5 5 0 015 5v1.5a2.5 2.5 0 01-4.3 1.7L16 14.5H8l-1.7 1.7A2.5 2.5 0 012 14.5V13a5 5 0 015-5zM7 11v3M5.5 12.5h3M15.5 12h.01M17.5 13.5h.01",
  plane: "M12 3c1 0 1.5 1 1.5 2v4.5L21 14v2l-7.5-2V19l2 1.5V22L12 21l-3.5 1v-1.5l2-1.5v-5L3 16v-2l7.5-4.5V5c0-1 .5-2 1.5-2z",
  car: "M5 17H4a1 1 0 01-1-1v-4l2.2-5.1A1.5 1.5 0 016.6 6h10.8a1.5 1.5 0 011.4.9L21 12v4a1 1 0 01-1 1h-1M8 17h8M3 12h18M7.5 14.5h.01M16.5 14.5h.01",
  map: "M3 6l6-2.5L15 6l6-2.5v14L15 20.5 9 18l-6 2.5zM9 3.5V18M15 6v14.5",
  suitcase: "M5 8h14a1 1 0 011 1v10a1 1 0 01-1 1H5a1 1 0 01-1-1V9a1 1 0 011-1zM9 8V5.5a1 1 0 011-1h4a1 1 0 011 1V8M9 12v4M15 12v4",
  compass: "M12 21a9 9 0 100-18 9 9 0 000 18zM15.5 8.5l-2 5-5 2 2-5z",
  code: "M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16",
  database: "M12 8c4.4 0 8-1.3 8-3s-3.6-3-8-3-8 1.3-8 3 3.6 3 8 3zM4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3",
  rocket: "M12 3c3 2 5 5.5 5 9l-2 3H9l-2-3c0-3.5 2-7 5-9zM12 11a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM7.5 13L5 15v4l3.5-1.5M16.5 13L19 15v4l-3.5-1.5M10 18l2 3 2-3",
  bug: "M12 20a5 5 0 01-5-5v-3a5 5 0 0110 0v3a5 5 0 01-5 5zM12 7v13M9 7a3 3 0 016 0M3 12h4M17 12h4M4 6l3 3M20 6l-3 3M4 19l3-3M20 19l-3-3",
  puzzle: "M10 5V4a2 2 0 114 0v1h4a1 1 0 011 1v4h-1a2 2 0 100 4h1v4a1 1 0 01-1 1h-4v-1a2 2 0 10-4 0v1H6a1 1 0 01-1-1v-4h1a2 2 0 100-4H5V6a1 1 0 011-1z",
  cloud: "M7 18a4 4 0 01-.5-8A6 6 0 0117.7 9 4.5 4.5 0 0117 18z",
  sparkles: "M10 4l1.8 4.7 4.7 1.8-4.7 1.8L10 17l-1.8-4.7L3.5 10.5l4.7-1.8zM18 3v4M16 5h4M18 15v4M16 17h4",
  people: "M9 11a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM2.5 20a6.5 6.5 0 0113 0M16 4.3a3.5 3.5 0 010 6.4M18 14a6.5 6.5 0 013.5 6",
  flag: "M5 21V4M5 4h11l-2 4 2 4H5",
  checklist: "M10 6h11M10 12h11M10 18h11M3.5 6L5 7.5 7.5 5M3.5 12L5 13.5 7.5 11M3.5 18L5 19.5 7.5 17",
  inbox: "M3 13l3-8h12l3 8v5a1 1 0 01-1 1H4a1 1 0 01-1-1zM3 13h5l1 2h6l1-2h5",
  paw: "M12 14c-2.5 0-5 2.5-5 4.5 0 1.5 1.5 2 2.5 1.5 1-.5 1.5-.5 2.5-.5s1.5 0 2.5.5c1 .5 2.5 0 2.5-1.5 0-2-2.5-4.5-5-4.5zM6 12a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM10 8.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM14 8.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3zM18 12a1.5 1.5 0 100-3 1.5 1.5 0 000 3z",
  flame: "M12 21c-3.9 0-6.5-2.6-6.5-6.2 0-2.6 1.6-4.3 3-5.8.4 1.3 1 2 1.8 2.4C10.2 8 11 5.5 13 3c.5 3.5 5.5 6 5.5 11.8C18.5 18.4 15.9 21 12 21z",
  scale: "M12 3v18M7 21h10M4 7h16M6 7l-3 7a3 3 0 006 0zM18 7l-3 7a3 3 0 006 0z",
} as const;

/** The name of one UI icon in the set. */
export type UiIconName = keyof typeof PATHS;

/** The name of one extra glyph beyond the interface set. */
export type AgentGlyphName = keyof typeof AGENT_PATHS;

/** The name of one icon in the set. */
export type IconName = UiIconName | AgentGlyphName;

/** Every UI icon name, in the order the set lists them. */
export const ICON_NAMES = Object.keys(PATHS) as UiIconName[];

/** Every extra glyph beyond the interface set. */
export const AGENT_GLYPH_NAMES = Object.keys(AGENT_PATHS) as AgentGlyphName[];

const ALL_PATHS: Record<IconName, string> = { ...PATHS, ...AGENT_PATHS };

/** The path data of one icon, on the 24 px grid. */
export function iconPath(name: IconName): string {
  return ALL_PATHS[name];
}

/** Where a glyph is drawn inside the grid: the point of its path that sits at the centre, and the factor it is scaled by. */
export type IconFit = { cx: number; cy: number; scale: number };

export type IconProps = {
  name: IconName;
  /** Re-centres and rescales the glyph about the middle of the grid, keeping the stroke at its usual weight. */
  fit?: IconFit;
  /** Width and height in px. */
  size?: number;
  /** Extra inline style, merged after `flex: none`. */
  style?: CSSProperties;
};

/** One icon from the set; it never shrinks inside a flex row and is hidden from assistive technology. */
export function Icon({ name, size = 16, fit, style }: IconProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={fit ? 1.8 / fit.scale : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      style={{ flex: "none", ...style }}
    >
      <path d={ALL_PATHS[name]} transform={fit ? `translate(12 12) scale(${fit.scale}) translate(${-fit.cx} ${-fit.cy})` : undefined} />
    </svg>
  );
}
