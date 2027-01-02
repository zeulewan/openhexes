// Static SVG artwork shared by all tiles and ports in a board.
import { TILE_INFO, pips } from '../engine/constants.js';
import { t } from '../i18n.js';
import { presetCoastFrame } from './coastArt.js';
import { s as S } from './dom.js';
import { resourceArtworkURL, tabletopResourceURL } from './pixel.js';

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
const PAINTED_NUMBERS = new Set([2, 3, 4, 5, 6, 8, 9, 10, 11, 12]);
const ART_THEMES = new Set(['tabletop', 'competitive', 'atlas', 'hybrid', 'gouache', 'moonlit']);
const themeAssetRoot = new URL('../../assets/themes/', import.meta.url);
let artworkObserver;

export function updatePortArtwork(board) {
  const theme = board.dataset.boardTheme;
  if (theme === 'competitive') return;
  for (const image of board.querySelectorAll('[data-port-art]')) {
    const source = new URL(theme + '/' + image.dataset.portArt + '.webp', themeAssetRoot).href;
    if (image.getAttribute('href') !== source) image.setAttribute('href', source);
  }
}

function setArtwork(board) {
  const root = document.documentElement.dataset;
  const style = board.dataset.previewTheme || root.themeStyle;
  const theme = ART_THEMES.has(style) ? style : 'tabletop';
  const custom = board.dataset.previewCustom ?? root.themeCustom ?? 'false';
  const themeChanged = board.dataset.boardTheme !== theme || board.dataset.boardCustom !== custom;
  const seams = board.dataset.previewSeams ?? root.roadSeams ?? 'false';
  const seamsChanged = seams !== board.dataset.roadSeams;
  board.dataset.roadSeams = seams;
  board.dataset.boardTheme = theme;
  board.dataset.boardCustom = custom;
  board.dataset.boardMode = board.dataset.previewMode ?? root.themeMode ?? 'light';
  const selectedEdge = board.dataset.previewTileEdge ?? root.tileEdge;
  const tileEdge = theme === 'tabletop' && custom === 'false'
    ? (selectedEdge === 'soft' ? 'soft' : 'natural') : null;
  if (tileEdge) board.dataset.tileEdge = tileEdge;
  else delete board.dataset.tileEdge;
  for (const image of board.querySelectorAll('.island-terrain-source')) {
    const resource = image.dataset.resource;
    const texture = tileEdge ? resource + '-edge-' + tileEdge : resource;
    const source = new URL(theme + '/' + texture + '.webp', themeAssetRoot).href;
    if (image.getAttribute('href') !== source) image.setAttribute('href', source);
  }
  const [ocean, aspect] = theme === 'tabletop' ? ['sea-panorama.webp', 2]
    : theme === 'atlas' && custom === 'false' ? ['chart-sea.webp', 1.5] : ['sea.webp', 1];
  board.style.setProperty('--island-sea-image', 'url("' + new URL(theme + '/' + ocean, themeAssetRoot).href + '")');
  board.dataset.seaAspect = aspect;
  if (themeChanged || seamsChanged) {
    updatePortArtwork(board);
    board.dispatchEvent(new Event('boardthemechange'));
  }
}

export function initializeArtwork(board) {
  setArtwork(board);
  if (artworkObserver) return;
  artworkObserver = new MutationObserver(() => {
    document.querySelectorAll('.island-board').forEach(setArtwork);
  });
  artworkObserver.observe(document.documentElement, { attributeFilter: ['data-theme-style', 'data-theme-custom', 'data-theme-mode', 'data-tile-edge', 'data-road-seams'] });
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
  const defs = S('defs', null,
    radial(id('disc'), 'var(--board-token, #fff8dd)',
      'color-mix(in srgb, var(--board-token, #fff8dd) 86%, #9c7845)', { cx: '.4', cy: '.32', r: '.79' }),
    S('clipPath', { id: id('hex-clip') }, hex(97)),
    S('filter', { id: id('edge-softness'), x: '-15%', y: '-15%', width: '130%', height: '130%' },
      S('feGaussianBlur', { stdDeviation: 2.7 })),
    S('mask', { id: id('tile-feather'), maskUnits: 'userSpaceOnUse', x: -100, y: -110, width: 200, height: 220 },
      hex(93, { fill: '#fff', filter: 'url(#' + id('edge-softness') + ')' })),
    S('pattern', { id: id('grain'), width: 31, height: 37, patternUnits: 'userSpaceOnUse' },
      circle(4, 10, 1.1, '#fff5be'), circle(23, 27, 1.3, '#fff4d4'), circle(11, 33, 1, '#142f42')),
    S('pattern', { id: id('back'), width: 26, height: 26, patternUnits: 'userSpaceOnUse' },
      S('rect', { width: 26, height: 26, fill: '#704c62' }),
      mark('M13 1 25 13 13 25 1 13z', '#e1ad90', 1.35, .46)),
    S('pattern', { id: id('fog'), width: 56, height: 36, patternUnits: 'userSpaceOnUse' },
      S('rect', { width: 56, height: 36, fill: '#567b8e' }),
      mark('M1 27q14-13 28 0t27 0M8 9q11-8 22 0', '#b9d2d2', 2, .56)),
    S('pattern', { id: id('road-grain'), width: 92, height: 19, patternUnits: 'userSpaceOnUse' },
      S('image', { width: 92, height: 19, preserveAspectRatio: 'none',
        href: new URL('tabletop/road-grain.webp', themeAssetRoot).href })),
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

const scenic = (x, y, classes, ...children) => S('g', {
  class: 'island-scenery ' + classes, transform: 'translate(' + x + ' ' + y + ')', 'aria-hidden': 'true'
}, children);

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
    scenic(x + w / 2 + 79, y + h * .23, 'island-scenery-moonlit island-scenery-hybrid', rockyIslet()),
    scenic(x - w / 2 - 72, y - h * .26, 'island-scenery-hybrid', rockyIslet())
  );
}

function coastLoops(board) {
  const outgoing = new Map();
  for (const edge of board.edges) {
    if (edge.hexes.length !== 1) continue;
    let from = board.vertices[edge.a], to = board.vertices[edge.b];
    const land = board.tiles[edge.hexes[0]];
    const dx = to.x - from.x, dy = to.y - from.y;
    // Put land on the same side of each edge, including around an inner lake.
    const sign = Math.sign(dx * (land.y - from.y) - dy * (land.x - from.x));
    if (sign < 0) [from, to] = [to, from];
    const length = Math.hypot(dx, dy);
    outgoing.set(from.id, { from, to, nx: sign * dy / length, ny: -sign * dx / length });
  }
  const loops = [];
  for (const start of outgoing.keys()) {
    const loop = [];
    let vertex = start;
    while (outgoing.has(vertex)) {
      const section = outgoing.get(vertex);
      loop.push(section);
      outgoing.delete(vertex);
      vertex = section.to.id;
    }
    if (vertex === start && loop.length > 2) loops.push(loop);
  }
  return loops;
}

const interpolate = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const coord = point => point.map(value => value.toFixed(1)).join(' ');

function shoreContour(loop, reach) {
  const points = loop.flatMap(({ from, to, nx, ny }, i) => {
    const before = loop[(i + loop.length - 1) % loop.length];
    const cornerReach = (reach + 2.1 * Math.sin(from.id * 2.39)) / (1 + before.nx * nx + before.ny * ny);
    const midReach = reach + 3.4 * Math.sin(from.id * 4.13 + .7);
    return [
      [from.x * UNIT + (before.nx + nx) * cornerReach, from.y * UNIT + (before.ny + ny) * cornerReach],
      [(from.x + to.x) * UNIT / 2 + nx * midReach, (from.y + to.y) * UNIT / 2 + ny * midReach],
    ];
  });
  const curves = points.map((p, i) => {
    const before = points[(i + points.length - 1) % points.length];
    const after = points[(i + 1) % points.length];
    return 'L' + coord(interpolate(p, before, .28)) + 'Q' + coord(p) + ' ' + coord(interpolate(p, after, .28));
  });
  return 'M' + coord(interpolate(points.at(-1), points[0], .28)) + curves.join('') + 'Z';
}

export function drawCoast(board) {
  const loops = coastLoops(board);
  const rim = loops.map(loop => shoreContour(loop, 4)).join('');
  const foam = loops.map(loop => shoreContour(loop, 19)).join('');
  const frame = presetCoastFrame(board);
  const painting = (theme, file) => S('image', {
    class: 'island-preset-coast', 'data-coast-theme': theme, href: new URL(file, themeAssetRoot).href,
    x: frame.x * UNIT, y: frame.y * UNIT, width: frame.width * UNIT, height: frame.height * UNIT
  });
  return S('g', { class: 'island-coast', 'aria-hidden': 'true' },
    frame && [
      painting('tabletop', frame.shape === 'classic' ? 'tabletop/classic-coast.webp' : 'tabletop/coasts/' + frame.shape + '.webp'),
      painting('atlas', 'atlas/coasts/' + frame.shape + '.webp')
    ],
    S('g', { class: 'island-coast-contours' },
      ['lagoon', 'surf', 'wet', 'sand'].map(layer => path(rim, 'none', { class: 'island-shore-' + layer })),
      path(foam, 'none', { class: 'island-shore-foam' }))
  );
}

function numberToken(id, num, known, res, upright, blocked) {
  const hot = known && (num === 6 || num === 8);
  const count = known ? Math.max(0, pips(num)) : 0;
  const disc = 'url(#' + id('disc') + ')';
  const artwork = !known ? 'unknown' : PAINTED_NUMBERS.has(num) ? num : null;
  const pose = [upright && 'rotate(-30)', blocked && 'translate(0 14)'].filter(Boolean).join(' ');
  return S('g', { class: 'island-number' + (hot ? ' is-hot' : ''), transform: pose || null },
    S('circle', { r: 38, fill: 'none', stroke: 'var(--vision-ink-' + res + ', none)', 'stroke-width': 9, opacity: .75 }),
    S('circle', { r: 38, fill: 'none', stroke: 'var(--vision-' + res + ', none)', 'stroke-width': 6 }),
    artwork && S('image', {
      class: 'island-number-painted', 'aria-hidden': 'true', x: -37, y: -37, width: 74, height: 74,
      href: new URL('tabletop/numbers/' + artwork + '.webp', themeAssetRoot).href
    }),
    S('g', { class: 'island-number-vector' },
      S('circle', { cy: 5, r: 33, class: 'island-number-shadow' }),
      S('circle', { r: 32, fill: disc, class: 'island-number-chit' }),
      S('circle', { r: 28, class: 'island-number-inset' }),
      S('text', { y: known ? 4 : 9, class: 'island-number-label' }, known ? num : '?'),
      S('g', { class: 'island-number-pips' }, Array.from({ length: count }, (_, i) => S('circle', {
        cx: (i - (count - 1) / 2) * 7.3, cy: 16, r: 2.55
      }))))
  );
}

export function drawTile(id, tile, { faceDown, rolled, pulse, flip, upright, blocked }) {
  const hidden = !tile.revealed;
  const res = !hidden && TILE_INFO[tile.res] ? tile.res : 'desert';
  const color = TERRAIN[res];
  const pattern = faceDown ? 'back' : hidden ? 'fog' : res + '-terrain';
  const painted = !hidden && ILLUSTRATED_TERRAIN.includes(res);
  const label = faceDown || hidden ? '?' : [t(TILE_INFO[res].name), tile.numRevealed && tile.num].filter(Boolean).join(' · ');
  const body = S('g', { class: 'island-tile-face', transform: upright ? 'rotate(30)' : null },
    hex(98, { class: 'island-tile-bed' }),
    S('g', { class: 'island-tile-art', style: {
      '--island-terrain-mask': 'url(#' + id('tile-feather') + ')',
      '--island-terrain-clip': 'url(#' + id('hex-clip') + ')'
    } },
      // Let the terrain continue under the entire feather, so its cut edge never shows through.
      hex(101, { class: 'island-tile-surface', fill: 'url(#' + id(pattern) + ')' }),
      !hidden && !painted && S('g', null,
        S('g', { class: 'island-landscape' }, use(id(res + '-landscape'))),
        hex(101, { fill: 'url(#' + id('grain') + ')', class: 'island-grain' })
      ),
      painted && hex(101, {
        fill: 'url(#' + id(res + '-painted') + ')', class: 'island-terrain-photo'
      })
    ),
    hex(96, {
      stroke: 'color-mix(in srgb, var(--board-' + res + ', ' + color.edge + ') 38%, var(--island-outline))',
      class: 'island-resource-edge'
    }),
    !hidden && !painted && S('g', { class: 'island-resource-icon' }, use(id(res + '-icon'), 'translate(0 -51) scale(.72)')),
    hidden ? S('text', { y: 15, class: 'island-hidden-mark' }, faceDown ? '✦' : '?')
      : res !== 'desert' && numberToken(id, tile.num, tile.numRevealed, res, upright, blocked)
  );
  return S('g', {
    class: 'island-tile' + (rolled ? ' is-rolled' : '') + (pulse ? ' is-revealed' : '') + (flip ? ' is-flipped' : ''),
    role: 'img', 'aria-label': label,
    'data-tile': tile.id,
    'data-terrain': res,
    'data-visibility': hidden ? (faceDown ? 'blind' : 'fog') : 'public',
    style: flip ? { animationDelay: Math.round(Math.hypot(tile.x, tile.y) * 42) + 'ms' } : null,
    transform: 'translate(' + tile.x * UNIT + ' ' + tile.y * UNIT + ')'
  }, body);
}

const WATER_RADIUS = Math.sqrt(3) / 2;
const SIGN_HALF_WIDTH = .375;
const SIGN_HALF_HEIGHT = .30;

function signCandidates(dock, scale) {
  const { port, water, nx, ny } = dock;
  const candidates = [{ x: port.x, y: port.y, scale }];
  for (let row = -7; row <= 7; row++) {
    for (let column = -6; column <= 6; column++) {
      candidates.push({ x: water.x + column * .1, y: water.y + row * .1, scale });
    }
  }
  return candidates.filter(({ x, y }) => {
    const dx = x - water.x, dy = y - water.y;
    const width = Math.abs(dx) + SIGN_HALF_WIDTH * scale;
    const height = Math.abs(dy) + SIGN_HALF_HEIGHT * scale;
    return dx * nx + dy * ny <= .03 && width <= WATER_RADIUS - .02
      && width / 2 + height * WATER_RADIUS <= WATER_RADIUS - .02;
  }).sort((a, b) =>
    (a.x - port.x) ** 2 + (a.y - port.y) ** 2 - (b.x - port.x) ** 2 - (b.y - port.y) ** 2);
}

function fitPortSigns(docks, scale) {
  const choices = docks.map(dock => signCandidates(dock, scale));
  const placed = [];
  function fit(index) {
    if (index === docks.length) return true;
    for (const sign of choices[index]) {
      if (placed.some(other => Math.abs(sign.x - other.x) < 2 * SIGN_HALF_WIDTH * scale
        && Math.abs(sign.y - other.y) < 2 * SIGN_HALF_HEIGHT * scale)) continue;
      placed.push(sign);
      if (fit(index + 1)) return true;
      placed.pop();
    }
    return false;
  }
  return fit(0) ? placed : null;
}

export function layoutPortBadges(board, classic = false, dockLength = .72) {
  const waterHexes = new Map();
  board.ports.forEach((port, index) => {
    const edge = board.edges[port.edge];
    const a = board.vertices[edge.a], b = board.vertices[edge.b];
    const land = board.tiles[edge.hexes[0]];
    const water = { x: a.x + b.x - land.x, y: a.y + b.y - land.y };
    const nx = (water.x - land.x) / (2 * WATER_RADIUS);
    const ny = (water.y - land.y) / (2 * WATER_RADIUS);
    const key = Math.round(water.x * 1000) + ',' + Math.round(water.y * 1000);
    if (!waterHexes.has(key)) waterHexes.set(key, []);
    waterHexes.get(key).push({ port, index, water, nx, ny });
  });
  const signs = [];
  for (const docks of waterHexes.values()) {
    // The engine assigns disjoint coastal edges. Each water hex can have at most three docks.
    // On the painted classic shore the two piers reach the same distance
    // from every pair of vertices. Shared bays still use the spacing solver.
    if (classic && docks.length === 1) {
      const { index, water, nx, ny } = docks[0];
      const gap = WATER_RADIUS - dockLength;
      signs[index] = { x: water.x - nx * gap, y: water.y - ny * gap, scale: 1.15, classic: true };
      continue;
    }
    const placed = fitPortSigns(docks, docks.length === 1 ? 1.16 : 1) ?? fitPortSigns(docks, .9);
    docks.forEach(({ index }, i) => { signs[index] = placed[i]; });
  }
  return signs;
}

export function drawPortDock(port, board, badge) {
  const edge = board.edges[port.edge];
  const a = board.vertices[edge.a], b = board.vertices[edge.b];
  const shore = [(a.x + b.x) / 2, (a.y + b.y) / 2];
  const landing = vertex => {
    const dx = (badge.x - vertex.x) * UNIT;
    const dy = (badge.y - vertex.y) * UNIT;
    const distance = Math.hypot(dx, dy);
    const rotation = Math.atan2(dy, dx) * 180 / Math.PI - 90;
    const width = badge.classic ? 18 : 20;
    const ux = Math.abs(dx) / distance, uy = Math.abs(dy) / distance;
    // Allow room for the hull, the turned dock's width, and a little water between them.
    const clearance = Math.min((25 * badge.scale + uy * width / 2) / ux,
      (30 * badge.scale + ux * width / 2) / uy);
    const reach = Math.max(0, Math.min(badge.classic ? 36 : Infinity, distance - clearance - 3));
    return S('image', {
      class: 'island-port-landing', 'data-port-art': 'port-landing', x: -width / 2, y: -5, width, height: reach + 5,
      preserveAspectRatio: 'none',
      transform: 'translate(' + vertex.x * UNIT + ' ' + vertex.y * UNIT + ') rotate(' + rotation + ')'
    });
  };
  const split = interpolate(shore, [badge.x, badge.y], .23);
  const point = position => position.map(value => value * UNIT).join(' ');
  const deck = (from, to, mainPier = false) => {
    const d = 'M' + point(from) + 'L' + point(to);
    return S('g', { class: mainPier ? 'island-dock-pier' : 'island-dock-arm' },
      path(d, 'none', { class: 'island-dock-edge' }),
      path(d, 'none', { class: 'island-dock-wood' }),
      path(d, 'none', { class: 'island-dock-surface' }),
      mainPier && path(d, 'none', {
        'stroke-dasharray': '1.6 5.5', 'stroke-opacity': .82, class: 'island-dock-grain'
      }));
  };
  return S('g', { class: 'island-port-dock', 'aria-hidden': 'true' },
    landing(a), landing(b),
    S('g', { class: 'island-port-deck' },
      deck(interpolate([a.x, a.y], split, .06), split),
      deck(interpolate([b.x, b.y], split, .06), split),
      deck(split, [badge.x, badge.y], true)));
}

export function drawPortBadge(port, badge) {
  const label = (port.ratio ?? (port.type === 'any' ? 3 : 2)) + ':1';
  const color = TERRAIN[port.type]?.edge || '#775438';
  const sign = 'M-34-19Q0-23 34-19V17Q0 21-34 17Z';
  const classicCargo = tabletopResourceURL(port.type);
  return S('g', {
    class: 'island-harbor', role: 'img',
    'aria-label': (TILE_INFO[port.type] ? t(TILE_INFO[port.type].name) + ' ' : '') + label,
    transform: 'translate(' + badge.x * UNIT + ' ' + badge.y * UNIT + ') scale(' + badge.scale + ')'
  },
    path(sign, '#123747', { opacity: .42, class: 'island-port-shadow', transform: 'translate(1 3)' }),
    path(sign, null, { class: 'island-port-badge' }),
    path('M-31-17Q0-20 31-17V-12Q0-15-31-12Z', 'var(--vision-' + port.type + ', ' + color + ')', { class: 'island-port-band' }),
    classicCargo && S('image', {
      class: 'island-port-icon-standard', x: -28, y: -11, width: 24, height: 24,
      href: 'assets/icons/' + port.type + '_32.png'
    }),
    S('g', { class: 'chart-sail' },
      S('image', { x: -33, y: -37.4, width: 66, height: 74.8, preserveAspectRatio: 'none',
        href: new URL('tabletop/chart/sail.png', themeAssetRoot).href }),
      S('text', { x: 0, y: -9.2, class: 'chart-ratio' }, label),
      classicCargo ? S('image', { x: -15.2, y: -9.13, width: 30.4, height: 30.4, href: classicCargo })
        : S('text', { x: 0, y: 17.4, class: 'chart-any' }, '?')),
    S('g', { class: 'island-port-sail' },
      S('image', { class: 'island-port-boat', x: -25, y: -30, width: 50, height: 60, 'data-port-art': 'port-boat' }),
      S('text', { x: 0, y: classicCargo ? -10 : -2, class: 'island-port-label' }, label),
      classicCargo && [
        S('circle', { cy: 12, r: 16.8, fill: '#fff3d6', stroke: '#54351e', 'stroke-width': 2.2 }),
        S('image', { class: 'island-port-cargo-classic', x: -15.5, y: -3.5, width: 31, height: 31, href: classicCargo }),
        S('image', { class: 'island-port-cargo', x: -15.5, y: -3.5, width: 31, height: 31, href: resourceArtworkURL(port.type) })
      ]),
    S('text', { x: port.type === 'any' ? 0 : 13, y: 10, class: 'island-port-label island-port-legacy-caption' }, label)
  );
}
