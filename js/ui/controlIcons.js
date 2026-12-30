import { s } from './dom.js';

const paths = {
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM12 11v6m0-10v.2',
  players: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm9 14v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  shuffle: 'M3 6h3c5 0 6 12 12 12h3m-3-3 3 3-3 3M3 18h3q2 0 4-3m4-6q2-3 4-3h3m-3-3 3 3-3 3',
  next: 'm9 5 7 7-7 7',
  phone: 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm3 17h2',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4',
  log: 'M6 4h14v16H6ZM4 8h4M4 12h4M4 16h4M11 9h6m-6 4h5',
  settings: 'M4 6h16M4 12h16M4 18h16M8 4v4m8 2v4m-6 2v4',
  appearance: 'M20 15a8 8 0 0 1-11-11 8.5 8.5 0 1 0 11 11ZM17 3v6m-3-3h6',
  globe: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM2 12h20M12 2a16 16 0 0 1 0 20 16 16 0 0 1 0-20Z',
  edit: 'm14 6 4 4M4 20l4-1 12-12a2.8 2.8 0 0 0-4-4L4 15l-1 5Z',
  play: 'M7 4v16l13-8Z',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  eyeOff: 'M3 3l18 18M9 5.5A9 9 0 0 1 12 5c6 0 10 7 10 7s-1 2-3.5 4M6 7.5C3.5 9.5 2 12 2 12s4 7 10 7c1.6 0 3-.4 4.3-1.1M10 10a3 3 0 0 0 4 4',
  reopen: 'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  help: 'M9 8a3 3 0 0 1 6 0c0 2-3 2.5-3 5m0 3.5v.5M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  lightbulb: 'M9 18v-2c0-1.6-3-3-3-6a6 6 0 1 1 12 0c0 3-3 4.4-3 6v2ZM10 21h4M3 5l1 1m16 0 1-1',
  trade: 'M3 8h17m-4-4 4 4-4 4M21 16H4m4-4-4 4 4 4',
  build: 'm14 7 3-3 3 3-3 3m-2-5-3-2-5 5 2 3m5-4-9 9a2 2 0 0 0 3 3l9-9',
  finish: 'M4 12h15m-6-6 6 6-6 6',
  plus: 'M12 4v16M4 12h16',
  minus: 'M4 12h16',
  center: 'M8 4H4v4m12-4h4v4M8 20H4v-4m12 4h4v-4M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  road: 'M4 20 8 4m8 0 4 16M12 4v3m0 3v4m0 3v3',
  longestRoad: 'M3 20c0-5 3-8 8-10 3-1 5-3 5-6m-7 16c0-3 2-4 5-5 6-3 8-6 8-11M6 19l1-2m2-2.2 1.8-1.1m2.8-1.4 1.8-1.1m2.4-2.2 1-1.8',
  robot: 'M12 7V3m-1 0h2M5 11H3v5h2m14-5h2v5h-2M8 7h8a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3Zm1 5h.1m5.9 0h.1M9 16h6',
  settlement: 'm3 11 9-8 9 8M6 9v11h12V9m-8 11v-6h4v6',
  city: 'M3 20V9l4-4 4 4v3h3V5l3-2 4 3v14H3Zm4 0v-5m10-7v2m0 3v2',
  dev: 'M6 3h10l2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm5 5 3 4-3 4-3-4Z',
  dice: 'M6 3h12a3 3 0 0 1 3 3v12a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3Zm2 5h.01m4 4h.01m4 4h.01',
};

export function controlIcon(name) {
  return s('svg', {
    class: 'control-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true', focusable: 'false',
    fill: 'none', stroke: 'currentColor', 'stroke-width': 1.85, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
  }, s('path', { d: paths[name] }));
}
