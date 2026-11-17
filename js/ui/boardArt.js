// Static SVG artwork shared by all tiles and ports in a board.
import { TILE_INFO, pips } from '../engine/constants.js';
import { t } from '../i18n.js';
import { s as S } from './dom.js';

export const UNIT = 100;
export const hexPoints = r => Array.from({ length: 6 }, (_, i) => {
  const angle = (Math.PI / 180) * (60 * i - 30);
  return [Math.cos(angle) * r, Math.sin(angle) * r].map(n => n.toFixed(2)).join(',');
}).join(' ');

const TERRAIN = {
  wood: { top: '#a6c878', bottom: '#368779', edge: '#397868' },
  brick: { top: '#f4bb81', bottom: '#d37057', edge: '#a85348' },
  sheep: { top: '#dfdf8d', bottom: '#86b25a', edge: '#70964f' },
  wheat: { top: '#fce298', bottom: '#dba73c', edge: '#b08436' },
  ore: { top: '#d9dbed', bottom: '#918da9', edge: '#74758d' },
  desert: { top: '#f8e6b5', bottom: '#dfbb72', edge: '#ab8855' },
  gold: { top: '#ffdc86', bottom: '#d28b36', edge: '#a36c3b' }
};
const ILLUSTRATED_TERRAIN = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'desert'];
const WATER_SCALE = { tabletop: .96, competitive: .63, atlas: .88, hybrid: .84, gouache: 1.08, moonlit: 1.06 };
const themeAssetRoot = new URL('../../assets/themes/', import.meta.url);
let artworkObserver;

function setArtwork(board) {
  const style = document.documentElement.dataset.themeStyle;
  const theme = Object.hasOwn(WATER_SCALE, style) ? style : 'tabletop';
  for (const image of board.querySelectorAll('.island-terrain-source')) {
    const source = new URL(theme + '/' + image.dataset.resource + '.webp', themeAssetRoot).href;
    if (image.getAttribute('href') !== source) image.setAttribute('href', source);
  }
  board.querySelector('.island-water-pattern').setAttribute('patternTransform', 'scale(' + WATER_SCALE[theme] + ')');
}

export function initializeArtwork(board) {
  setArtwork(board);
  if (artworkObserver) return;
  artworkObserver = new MutationObserver(() => {
    document.querySelectorAll('.island-board').forEach(setArtwork);
  });
  artworkObserver.observe(document.documentElement, { attributeFilter: ['data-theme-style'] });
}

const path = (d, fill, attrs) => S('path', { d, fill, ...attrs });
const mark = (d, stroke, width = 2, opacity = 1) => path(d, 'none', {
  stroke, 'stroke-width': width, 'stroke-opacity': opacity, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
});
const circle = (cx, cy, r, fill) => S('circle', { cx, cy, r, fill });
const use = (id, transform) => S('use', { href: '#' + id, transform });
const hex = (radius, attrs) => S('polygon', { points: hexPoints(radius), ...attrs });
const radial = (id, light, dark, attrs = {}) => S('radialGradient', { id, ...attrs },
  S('stop', { offset: 0, 'stop-color': light }),
  S('stop', { offset: 1, 'stop-color': dark })
);
const goldIcon = "M0-29 25-16 34 0 0 24-34 0-25-16z M0-23 -10-14H10zM-27-1 -12-10 -2 16zM27-1 12-10 2 16z";
const goldScene = () => [
    path('M-103 52l37-49 22 3 31-39 30 9 18-12 33 20 34 50v71h-205z', '#aa7253'),
    path('M-98 67l58-39 17 10 29-14 38 1 43 16 20 26v42h-205z', '#ca9050'),
    path('M-59 17l14-22 22 0 20-23 18 4-34 43-9-10-18 17zM28-16l20-9 16 18-9 8-17-11zm15 50 19-17 14 19-6 9z', '#ffe298'),
    path('M-38-1l10-12 13 13-10 11zM13-26l13-15 14 13-12 14zM34 38l12-11 13 13-11 11z', '#ffba3c', { stroke: '#865139', 'stroke-width': 2 }),
    mark('M-75 36l15-10m92-40 7-5M-51 59l20-11m56 5 19-4', '#ffe7ae', 2, .8)
];

export function boardDefinitions(id) {
  const waterImage = id('water-image');
  const defs = S('defs', null,
    radial(id('disc'), 'var(--board-token, #fff8dd)',
      'color-mix(in srgb, var(--board-token, #fff8dd) 86%, #9c7845)', { cx: '.4', cy: '.32', r: '.79' }),
    S('clipPath', { id: id('hex-clip') }, hex(97)),
    S('pattern', { id: id('grain'), width: 31, height: 37, patternUnits: 'userSpaceOnUse' },
      circle(4, 10, 1.1, '#fff5be'), circle(23, 27, 1.3, '#fff4d4'), circle(11, 33, 1, '#142f42')),
    S('pattern', { id: id('back'), width: 26, height: 26, patternUnits: 'userSpaceOnUse' },
      S('rect', { width: 26, height: 26, fill: '#704c62' }),
      mark('M13 1 25 13 13 25 1 13z', '#e1ad90', 1.35, .46)),
    S('pattern', { id: id('fog'), width: 56, height: 36, patternUnits: 'userSpaceOnUse' },
      S('rect', { width: 56, height: 36, fill: '#567b8e' }),
      mark('M1 27q14-13 28 0t27 0M8 9q11-8 22 0', '#b9d2d2', 2, .56)),
    S('pattern', {
      id: id('water'), class: 'island-water-pattern', width: 1040, height: 1040, patternUnits: 'userSpaceOnUse'
    },
      S('image', { id: waterImage, width: 520, height: 520, class: 'island-terrain-source', 'data-resource': 'sea' }),
      use(waterImage, 'translate(1040 0) scale(-1 1)'),
      use(waterImage, 'translate(0 1040) scale(1 -1)'),
      use(waterImage, 'translate(1040 1040) scale(-1 -1)')),
    S('filter', { id: id('fog-soft'), x: '-35%', y: '-35%', width: '170%', height: '170%' },
      S('feGaussianBlur', { stdDeviation: 13 }))
  );
  for (const [res, color] of Object.entries(TERRAIN)) {
    defs.append(
      S('linearGradient', { id: id(res + '-terrain'), x1: '12%', y1: '0%', x2: '85%', y2: '100%' },
        S('stop', { offset: 0, 'stop-color': 'color-mix(in srgb, var(--board-' + res + ', ' + color.top + ') 78%, white)' }),
        S('stop', { offset: 1, 'stop-color': 'color-mix(in srgb, var(--board-' + res + ', ' + color.bottom + ') 84%, #112b40)' }))
    );
  }
  defs.append(S('g', { id: id('gold-landscape') }, goldScene()),
    path(goldIcon, null, { id: id('gold-icon'), 'fill-rule': 'evenodd', 'stroke-linejoin': 'round' }));
  for (const res of ILLUSTRATED_TERRAIN) {
    const frame = { x: -88, y: -102, width: 176, height: 204 };
    defs.append(S('pattern', {
      id: id(res + '-painted'), ...frame, patternUnits: 'userSpaceOnUse', viewBox: '0 0 176 204'
    },
      S('image', {
        width: frame.width, height: frame.height, class: 'island-terrain-source', 'data-resource': res,
        preserveAspectRatio: 'xMidYMid slice'
      })));
  }
  return defs;
}

export function drawOcean(id, extent) {
  return S('g', { 'aria-hidden': 'true' },
    S('rect', { ...extent, class: 'island-sea-base' }),
    S('rect', { ...extent, fill: 'url(#' + id('water') + ')', class: 'island-sea-paint' }));
}

const scenic = (x, y, classes, ...children) => S('g', {
  class: 'island-scenery ' + classes, transform: 'translate(' + x + ' ' + y + ')', 'aria-hidden': 'true'
}, children);

function sailingBoat() {
  return [
    mark('M-39 28q9 4 16 2m4 4q22 7 48-4m-60 2q9 7 20 7', '#d7f2e6', 1.7, .8),
    path('M-31 17q20 3 58-7L15 25q-21 9-37 2Z', '#69452d', { stroke: '#463322', 'stroke-width': 1.5 }),
    mark('M-25 22q21 6 42-3', '#d2a16a', 2),
    mark('M-6-41V19', '#684131', 2.3),
    path('M-8-38-24 12Q-17 15-8 9Z', '#f7e5bb', { stroke: '#8e7055', 'stroke-width': 1.2 }),
    path('M-4-34Q-2-12 17 5Q9 11-3 11Z', '#ffedc8', { stroke: '#a17d5e', 'stroke-width': 1.2 }),
    path('M-6-41Q3-44 11-41L-6-36Z', '#bc593b')
  ];
}

function rockyIslet() {
  return [
    path('M-64 21-43 6-24 0-14-22 7-27 27-12 36-4 55 9 62 21 40 33-15 35Z', '#dde8ce', { opacity: .7 }),
    path('M-55 18-36 7-25 3-14-19 7-24 23-10 37-3 51 10 54 19 29 28-18 27Z', '#7e8f84'),
    path('M-55 18-36 7-25 3-16 12 7-24 23-10 14 4 37-3 51 10 30 18 19 15-18 27Z', '#b2ac90'),
    path('M-24 3-14-19 7-24 11-15-3-12-7-6zm19 17 19-16 12 4-7 7Z', '#638360'),
    mark('M-46 20-39 17m58-4 17-10m-48 4-9 10m24 4 17-7', '#526760', 1.5, .6)
  ];
}

export function drawAtmosphere({ x, y, w, h }) {
  const compass = scenic(x - w / 2 - 83, y - h * .31, 'island-scenery-atlas',
    S('circle', { r: 46, fill: 'none', stroke: '#e5cd91', 'stroke-width': 1.6 }),
    S('circle', { r: 39, fill: 'none', stroke: '#e5cd91', 'stroke-width': .9, 'stroke-dasharray': '1 3' }),
    [0, 90, 180, 270].map(deg => path('M0-55 8-8 0-2-8-8Z', deg % 180 === 0 ? '#f9e6af' : '#c6a577', {
      stroke: '#563b2a', 'stroke-width': 1.35, transform: 'rotate(' + deg + ')'
    })),
    circle(0, 0, 5, '#f9e6af'),
    S('text', { y: -63, 'text-anchor': 'middle', class: 'island-compass-letter' }, 'N')
  );
  const harbor = scenic(x - w / 2 - 73, y - h * .2, 'island-scenery-moonlit',
    rockyIslet(),
    path('M-11 6-9-22 0-29 9-22 11 6Z', '#bd9c6e', { stroke: '#382f25', 'stroke-width': 1.4 }),
    path('M-7-32 0-38 8-32 8-22H-7Z', '#ffba49', { stroke: '#77542c', 'stroke-width': 1.4 }),
    mark('M0-37v13', '#6c492d', 1.4),
    S('circle', { cx: 0, cy: -30, r: 14, fill: '#ffc66b', opacity: .18 })
  );
  const village = scenic(x - w / 2 - 86, y + h * .24, 'island-scenery-gouache',
    rockyIslet(),
    path('M-17-1v-16l10-5 13 4v14L-6 4Z', '#f2ddab', { stroke: '#8c785e', 'stroke-width': 1.3 }),
    path('M-19-16-7-27 8-19-4-14Z', '#bf6341'),
    path('M8-6v-14l11-4 11 5v14L18 0Z', '#fbdfab', { stroke: '#9a7a54', 'stroke-width': 1.3 }),
    path('M6-19 18-30 32-21 18-17Z', '#a4563c'),
    mark('M-6-6v3m21-9v3', '#866f45', 2)
  );
  return S('g', { 'aria-hidden': 'true' }, compass, harbor, village,
    scenic(x - w / 2 - 87, y + h * .14, 'island-scenery-atlas', sailingBoat()),
    scenic(x - w / 2 - 76, y - h * .28, 'island-scenery-tabletop', sailingBoat()),
    scenic(x + w / 2 + 70, y + h * .25, 'island-scenery-tabletop island-scenery-gouache', sailingBoat()),
    scenic(x + w / 2 + 79, y + h * .23, 'island-scenery-moonlit island-scenery-hybrid', rockyIslet()),
    scenic(x - w / 2 - 72, y - h * .26, 'island-scenery-hybrid', rockyIslet())
  );
}

export function drawCoast(board) {
  const sections = board.edges.filter(edge => edge.hexes.length === 1).map(edge => {
    const a = board.vertices[edge.a], b = board.vertices[edge.b];
    const land = board.tiles[edge.hexes[0]];
    const dx = (a.x + b.x) / 2 - land.x, dy = (a.y + b.y) / 2 - land.y;
    const length = Math.hypot(dx, dy);
    return { a, b, dx: dx / length, dy: dy / length, id: edge.id };
  });
  const rim = sections.map(({ a, b }) => 'M' + a.x * UNIT + ' ' + a.y * UNIT + 'L' + b.x * UNIT + ' ' + b.y * UNIT).join(' ');
  const surf = (reach, seed) => sections.map(({ a, b, dx, dy, id }) => {
    const points = Array.from({ length: 9 }, (_, i) => {
      const slide = i / 8;
      const spread = reach + Math.sin(id * 9 + i * 2.61 + seed) * 4.7 + Math.cos(id * 13 + i * 3.4) * 3.1;
      const x = (a.x + (b.x - a.x) * slide) * UNIT + dx * spread;
      const y = (a.y + (b.y - a.y) * slide) * UNIT + dy * spread;
      return x.toFixed(1) + ' ' + y.toFixed(1);
    });
    return 'M' + points.join('L');
  }).join(' ');
  return S('g', { class: 'island-coast', 'aria-hidden': 'true' },
    ['deep', 'lagoon', 'surf', 'sand'].map(layer => path(rim, 'none', { class: 'island-shore-' + layer })),
    path(surf(13, 0), 'none', { class: 'island-shore-rocks' }),
    path(surf(23, 1), 'none', { class: 'island-shore-breakers' }),
    path(surf(31, 2), 'none', { class: 'island-shore-foam' })
  );
}

function numberToken(id, num, known) {
  const hot = known && (num === 6 || num === 8);
  const count = known ? Math.max(0, pips(num)) : 0;
  const disc = 'url(#' + id('disc') + ')';
  return S('g', { class: 'island-number' + (hot ? ' is-hot' : '') },
    S('circle', { cy: 5, r: 33, class: 'island-number-shadow' }),
    S('circle', { r: 32, fill: disc, class: 'island-number-chit' }),
    S('circle', { r: 28, class: 'island-number-inset' }),
    S('text', { y: known ? 4 : 9, class: 'island-number-label' }, known ? num : '?'),
    S('g', { class: 'island-number-pips' }, Array.from({ length: count }, (_, i) => S('circle', {
      cx: (i - (count - 1) / 2) * 7.3, cy: 16, r: 2.55
    })))
  );
}

export function drawTile(id, tile, { faceDown, rolled, pulse, flip }) {
  const hidden = !tile.revealed;
  const res = !hidden && TILE_INFO[tile.res] ? tile.res : 'desert';
  const color = TERRAIN[res];
  const pattern = faceDown ? 'back' : hidden ? 'fog' : res + '-terrain';
  const painted = !hidden && ILLUSTRATED_TERRAIN.includes(res);
  const title = faceDown || hidden ? '?' : [t(TILE_INFO[res].name), tile.numRevealed && tile.num].filter(Boolean).join(' · ');
  const body = S('g', { class: 'island-tile-face' },
    S('title', null, title),
    hex(98, { class: 'island-tile-bed' }),
    hex(97, { class: 'island-tile-surface', fill: 'url(#' + id(pattern) + ')' }),
    !hidden && !painted && S('g', { 'clip-path': 'url(#' + id('hex-clip') + ')' },
      S('g', { class: 'island-landscape' }, use(id(res + '-landscape'))),
      hex(97, { fill: 'url(#' + id('grain') + ')', class: 'island-grain' })
    ),
    painted && hex(96.5, { fill: 'url(#' + id(res + '-painted') + ')', class: 'island-terrain-photo' }),
    hex(96, {
      fill: 'none', stroke: hidden ? faceDown ? '#cc977e' : '#85b3ba' : 'color-mix(in srgb, var(--board-' + res + ', ' + color.edge + ') 67%, #26343f)',
      'stroke-width': 4, class: 'island-resource-edge'
    }),
    hex(91, { class: 'island-tile-rim', fill: 'none', stroke: '#fff4c3', 'stroke-width': 1.6, opacity: .47 }),
    !hidden && !painted && S('g', { class: 'island-resource-icon' }, use(id(res + '-icon'), 'translate(0 -51) scale(.72)')),
    hidden ? S('text', { y: 15, class: 'island-hidden-mark' }, faceDown ? '✦' : '?')
      : res !== 'desert' && numberToken(id, tile.num, tile.numRevealed)
  );
  return S('g', {
    class: 'island-tile' + (rolled ? ' is-rolled' : '') + (pulse ? ' is-revealed' : '') + (flip ? ' is-flipped' : ''),
    'data-tile': tile.id,
    'data-visibility': hidden ? (faceDown ? 'blind' : 'fog') : 'public',
    style: flip ? { animationDelay: Math.round(Math.hypot(tile.x, tile.y) * 42) + 'ms' } : null,
    transform: 'translate(' + tile.x * UNIT + ' ' + tile.y * UNIT + ')'
  }, body);
}

export function drawPort(port, board) {
  const edge = board.edges[port.edge];
  const a = board.vertices[edge.a], b = board.vertices[edge.b];
  const x = port.x * UNIT, y = port.y * UNIT;
  const angle = Math.atan2(port.y - (a.y + b.y) / 2, port.x - (a.x + b.x) / 2) * (180 / Math.PI) - 90;
  const label = (port.ratio ?? (port.type === 'any' ? 3 : 2)) + ':1';
  const color = TERRAIN[port.type]?.edge || '#775438';
  const paths = [a, b].map(v => 'M' + (v.x * UNIT) + ' ' + (v.y * UNIT) + 'L' + x + ' ' + y);
  return S('g', { class: 'island-harbor' },
    S('title', null, (TILE_INFO[port.type] ? t(TILE_INFO[port.type].name) + ' ' : '') + label),
    paths.map(d => [
      mark(d, '#173d43', 13), mark(d, '#a66f4c', 9), mark(d, '#f4d19a', 7),
      path(d, 'none', { stroke: '#84614a', 'stroke-width': 7, 'stroke-dasharray': '1.6 5.5', 'stroke-opacity': .82 })
    ]),
    S('g', { transform: 'translate(' + x + ' ' + y + ')' },
      S('g', { transform: 'rotate(' + angle + ')', 'aria-hidden': 'true' },
        path('M-20-4-19 16q-1 8 4 16l8 7 8-7q6-8 5-16L4-4Z', '#063544', { opacity: .48 }),
        path('M-19-5-17 15q0 7 10 21q11-14 11-21L5-5Z', '#955c32', { stroke: '#503626', 'stroke-width': 2.3 }),
        path('M-15 4v12q1 7 8 15q7-8 7-15V4Z', '#d59a59'),
        mark('M-11 15h8m-9-10h10m-8 18h6', '#704e32', 1.7, .72)
      ),
      path('M-22-18Q-4-22 24-16L24 11Q7 16-22 10Z', '#123747', { opacity: .42, transform: 'translate(1 3)' }),
      path('M-22-18Q-4-22 24-16L24 11Q7 16-22 10Z', null, { class: 'island-port-badge' }),
      path('M-22-18Q-4-22 24-16V-11Q3-16-22-13Z', color),
      port.type !== 'any' && S('image', {
        x: -19, y: -10, width: 15, height: 15, href: 'assets/icons/' + port.type + '_32.png'
      }),
      S('text', { x: port.type === 'any' ? 0 : 9, y: 7, class: 'island-port-label' }, label)
    )
  );
}
