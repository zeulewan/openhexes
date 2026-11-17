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
const icons = {
  wood: 'M-19 13v-8h-12l15-16h-9l16-17 17 17H-1L14 5H2v8zM8 11v-4h12L7-6h7L9-12l10-12 14 16h-8L37 7H24v4z',
  brick: 'M-32 9h64v8h-64zm0-13h17v9h-17zm21 0h24v9h-24zm28 0h15v9h-15zM-22-17h19v9h-19zm23 0h20v9H1z',
  sheep: 'M-25 5Q-31-1-22-8Q-20-15-9-13Q-1-21 8-14Q20-17 24-8L31-12l7 6-3 12-11 2-3 9h-6l-1-7h-24l-2 7h-6v-9z',
  wheat: 'M-2 16v-34q-10-8-1-20 9 9 6 20l1 8q5-9 19-10-2 14-18 17v5q8-8 19-7-3 12-19 13v8zm-3-9q-15 0-20-15 14 0 20 9zm0-12q-13-1-17-15 14 1 17 10z',
  ore: 'M-35 12l18-21 8 8 16-25 13 14 8-4 14 28zM-3-2l10-15 10 10-6-1-5 4z',
  desert: 'M-4 31v-39h-9q-13-1-13-14v-12q0-5 4-5 5 0 5 5v11q0 6 5 6h8v-35q0-6 5-6 6 0 6 6v42h5q6 0 6-6v-11q0-5 5-5t4 5v11q0 15-15 15H7v32z',
  gold: 'M0-29 25-16 34 0 0 24-34 0-25-16z M0-23 -10-14H10zM-27-1 -12-10 -2 16zM27-1 12-10 2 16z'
};
const tree = (x, y, scale, fill) => S('g', { transform: 'translate(' + x + ' ' + y + ') scale(' + scale + ')' },
  path('M-2 5h4v10h-4z', '#5e6242'),
  path('M0-22 11-8H6l9 13H-15l9-13h-5z', fill),
  mark('M0-18v20', '#e9efaa', 1.5, .27)
);
const hay = (x, y, scale) => S('g', {
  transform: 'translate(' + x + ' ' + y + ') scale(' + scale + ')',
  stroke: '#78543e', fill: '#ffdf80', 'stroke-width': 1.65, 'stroke-linejoin': 'round'
},
  mark('M0 13V-16M0 3-8-7M0-3 8-12', '#8c603d', 1.7),
  S('ellipse', { cy: -14, rx: 2.5, ry: 6 }),
  S('ellipse', { cx: -6, cy: -6, rx: 2.6, ry: 5, transform: 'rotate(-43 -6 -6)' }),
  S('ellipse', { cx: 6, cy: -10, rx: 2.6, ry: 5, transform: 'rotate(43 6 -10)' })
);
const sheep = (x, y, scale) => S('g', { transform: 'translate(' + x + ' ' + y + ') scale(' + scale + ')' },
  mark('M-7 4v6M6 4v6', '#405442', 2.7),
  path('M-14 1Q-14-4-10-6Q-9-12-3-10Q2-14 7-9Q14-9 14-4Q19 0 14 6Q8 10-9 7Q-14 5-14 1z', '#fff2cb', { stroke: '#527153', 'stroke-width': 1.7 }),
  path('M12-6q7-4 11 0l-4 10-7-2z', '#506050'),
  circle(19, -2, 1.2, '#fff2cb')
);

const scenes = {
  wood: () => [
    path('M-94 12Q-47-43-3-15Q46-50 98-26V99H-94z', '#4e9370'),
    path('M-99 46Q-29-20 13 18Q50 39 98-4V99H-98z', '#397666'),
    path('M-95 69Q-37 25 2 48Q31 70 88 30L103 93H-100z', '#558b73'),
    tree(-51, -22, 1.05, '#215a51'), tree(-31, -48, .92, '#347c60'),
    tree(-13, -32, 1.16, '#28725f'), tree(16, -52, .88, '#285f56'),
    tree(31, -26, 1.17, '#1b5c55'), tree(56, -14, .9, '#2a6558'),
    tree(-43, 38, .68, '#2a6456'), tree(47, 41, .72, '#22594e'),
    mark('M-67 60q10-8 20-10m82 7q10-8 22-12M-67-7l9-6m106-23 11 4', '#dbebad', 2, .5)
  ],
  brick: () => [
    path('M-93 32V9L-58-7l17-24 25 1 11 11 25-10 9-11 53 9 15 24V94H-93z', '#bb6653'),
    path('M-95 38l30-18 26-2 24-9 22 18 40-13 33 6 15-5v79H-96z', '#e49369'),
    path('M-83 66l33-14h25L3 42l38 8 40-10 16-2v54H-98z', '#c97758'),
    path('M-59-9 -43-29l25 1 11 11-18 11zM23-21l10-16 40 8 6 12-24 2z', '#ffd09a'),
    mark('M-68 16l27-7 11-9m54 1 17-4 27 5M-73 42l16-7 26 2m57 35 25-13 24 2M-57 72l29-11', '#884744', 3, .56),
    mark('M-48-14l12-6 13 3M40-29l21 4M-62 28l14-4m84 22 26-5M-36 58l11-3', '#ffe7b5', 2, .57)
  ],
  sheep: () => [
    path('M-101 5Q-69-16-32-10Q-20-42 4-31Q43-41 99-20V102h-200z', '#a8c76a'),
    path('M-100 42Q-58 6-15 28Q34-8 103 14V99H-100z', '#85a752'),
    path('M-100 70Q-17 42 26 55Q55 41 105 46V100h-205z', '#aac269'),
    mark('M-79 18q22-12 42-8m57-37q25-10 55 4M-69 59q20-12 35-8m68 10q22-10 41-8', '#e3e48d', 3, .76),
    sheep(-31, -29, .95), sheep(25, -37, .76), sheep(49, 16, .77),
    mark('M-43 26l-3-5m7 3 2-5M50 45l-2-5m6 4 2-5M-9-54l-2-5m6 3 2-4', '#5c864e', 2)
  ],
  wheat: () => [
    path('M-100 2Q-60-30-20-21Q27-42 100-20V101h-200z', '#e0ad56'),
    path('M-100 26Q-48-10 13 2Q55-17 100-7v109h-200z', '#e8b94f'),
    path('M-100 52Q-49 17 18 25Q50 6 100 15v86h-200z', '#db9e42'),
    mark('M-83 14Q-26-22 14-10Q40-25 77-16M-89 31Q-35-2 20 9Q51-7 82 1M-87 53Q-47 22 16 31Q51 12 79 20M-68 65Q-32 48 17 53Q52 36 78 38', '#ffdf81', 4, .78),
    hay(-42, -15, 1.0), hay(-25, -33, .84), hay(-6, -40, 1.04),
    hay(21, -30, .9), hay(43, -13, 1.03), hay(48, 38, .73),
    mark('M-57 34l5-8m-9 6 1-5M36 51l4-6m-9 7-2-6', '#91653d', 2, .74)
  ],
  ore: () => [
    path('M-102 54V13L-60-8l26-39 23 21L21-63 48-31l15-6 42 40v98h-207z', '#8291a7'),
    path('M-59-8l25-39 22 22-8 11-14-15-11 17zM-5-32 21-63 48-31 30-32 19-47 8-31zM50-26l13-11 14 13-12-3-8 5z', '#eff1ec'),
    path('M-102 62l42-43 29-39 14 10 10 32 28-69 29 41 22-12 31 43v74h-205z', '#72829c'),
    path('M-31-20l14 10-4 30-23 9 11-32zM21-47 49-6 34-9 27 7 11 13zM72-18l31 43-35-16-11 5z', '#9eaabd'),
    path('M-99 64l33-14 28 4 24-11 30 7 30-12 30 6 26-8v60h-201z', '#989db0'),
    mark('M-57 38l15-9 12 2m47 37 19-17 21 1m-96 9 16-8m49-28 12-6', '#dce1dc', 2, .71)
  ],
  desert: () => [
    path('M-103 33Q-61-32-22-24Q4-13 29-27Q70-43 102-13V103h-205z', '#ebc885'),
    path('M-99 45Q-57 1-22 7Q2 13 21-3Q54-36 103 7V105h-205z', '#edce8f'),
    path('M-100 68Q-35 14 7 37Q60 9 103 37v63h-205z', '#d6a86b'),
    mark('M-75 32q29-31 51-26m44-13q30-23 52-14M-80 56q38-27 60-25m46 25q19-13 37-12', '#fff0bd', 3, .79),
    path('M-3 12v-49a4 4 0 0 1 8 0v25h5q3 0 3-3v-13a4 4 0 0 1 8 0v13Q21-4 10-4H5v16zm0-8h-8Q-21 4-21-6v-14a4 4 0 0 1 8 0v14q0 3 2 3h8z', '#527a69', { stroke: '#365b50', 'stroke-width': 2 }),
    path('M35 40l7-8 13 3 5 5-4 5H34zM-55 45l9-9 10 1 5 7-3 5-19 1z', '#9f825d'),
    mark('M-58 64l12-2m93 1 15-5M-30-52l8 1', '#b28657', 2, .68)
  ],
  gold: () => [
    path('M-103 52l37-49 22 3 31-39 30 9 18-12 33 20 34 50v71h-205z', '#aa7253'),
    path('M-98 67l58-39 17 10 29-14 38 1 43 16 20 26v42h-205z', '#ca9050'),
    path('M-59 17l14-22 22 0 20-23 18 4-34 43-9-10-18 17zM28-16l20-9 16 18-9 8-17-11zm15 50 19-17 14 19-6 9z', '#ffe298'),
    path('M-38-1l10-12 13 13-10 11zM13-26l13-15 14 13-12 14zM34 38l12-11 13 13-11 11z', '#ffba3c', { stroke: '#865139', 'stroke-width': 2 }),
    mark('M-75 36l15-10m92-40 7-5M-51 59l20-11m56 5 19-4', '#ffe7ae', 2, .8)
  ]
};

export function boardDefinitions(id) {
  const defs = S('defs', null,
    radial(id('ocean'), 'var(--board-sea, #217ca0)', 'var(--board-sea-deep, #0c4e6b)', { r: '65%' }),
    radial(id('disc'), 'var(--board-token, #fff8dd)',
      'color-mix(in srgb, var(--board-token, #fff8dd) 86%, #9c7845)', { cx: '.4', cy: '.32', r: '.79' }),
    S('clipPath', { id: id('hex-clip') }, hex(97)),
    S('pattern', { id: id('waves'), width: 124, height: 78, patternUnits: 'userSpaceOnUse' },
      mark('M8 17q10-7 20 0t20 0m23 32q11-8 22 0t22 0M25 64q7-4 14 0', '#d7f6ec', 1.7, .37),
      mark('M9 20q10-6 20 0m50 34q8-5 16 0', '#103a4a', 1.5, .48)),
    S('pattern', { id: id('grain'), width: 31, height: 37, patternUnits: 'userSpaceOnUse' },
      circle(4, 10, 1.1, '#fff5be'), circle(23, 27, 1.3, '#fff4d4'), circle(11, 33, 1, '#142f42')),
    S('pattern', { id: id('back'), width: 26, height: 26, patternUnits: 'userSpaceOnUse' },
      S('rect', { width: 26, height: 26, fill: '#704c62' }),
      mark('M13 1 25 13 13 25 1 13z', '#e1ad90', 1.35, .46)),
    S('pattern', { id: id('fog'), width: 56, height: 36, patternUnits: 'userSpaceOnUse' },
      S('rect', { width: 56, height: 36, fill: '#567b8e' }),
      mark('M1 27q14-13 28 0t27 0M8 9q11-8 22 0', '#b9d2d2', 2, .56)),
    S('filter', { id: id('fog-soft'), x: '-35%', y: '-35%', width: '170%', height: '170%' },
      S('feGaussianBlur', { stdDeviation: 13 }))
  );
  for (const [res, color] of Object.entries(TERRAIN)) {
    defs.append(
      S('linearGradient', { id: id(res + '-terrain'), x1: '12%', y1: '0%', x2: '85%', y2: '100%' },
        S('stop', { offset: 0, 'stop-color': 'color-mix(in srgb, var(--board-' + res + ', ' + color.top + ') 78%, white)' }),
        S('stop', { offset: 1, 'stop-color': 'color-mix(in srgb, var(--board-' + res + ', ' + color.bottom + ') 84%, #112b40)' })),
      S('g', { id: id(res + '-landscape') }, scenes[res]()),
      path(icons[res], null, { id: id(res + '-icon'), 'fill-rule': 'evenodd', 'stroke-linejoin': 'round' })
    );
  }
  return defs;
}

export function drawOcean(id, extent, frame) {
  return S('g', { class: 'island-water', 'aria-hidden': 'true' },
    S('rect', { ...extent, class: 'island-sea-base' }),
    S('ellipse', { ...frame, fill: 'url(#' + id('ocean') + ')' }),
    S('rect', { ...extent, class: 'island-waves', fill: 'url(#' + id('waves') + ')' })
  );
}

export function drawCoast(board) {
  const outline = board.edges.filter(edge => edge.hexes.length === 1).map(edge => {
    const a = board.vertices[edge.a], b = board.vertices[edge.b];
    return 'M' + a.x * UNIT + ' ' + a.y * UNIT + 'L' + b.x * UNIT + ' ' + b.y * UNIT;
  }).join(' ');
  return S('g', { class: 'island-coast', 'aria-hidden': 'true' },
    ['deep', 'lagoon', 'surf', 'sand'].map(layer => path(outline, 'none', { class: 'island-shore-' + layer }))
  );
}

function numberToken(id, num, known) {
  const hot = known && (num === 6 || num === 8);
  const count = known ? Math.max(0, pips(num)) : 0;
  const disc = 'url(#' + id('disc') + ')';
  return S('g', { transform: 'translate(0 21)', class: 'island-number' + (hot ? ' is-hot' : '') },
    S('g', { class: 'island-number-round' },
      S('circle', { cy: 4, r: 31, class: 'island-number-shadow' }),
      S('circle', { r: 30, fill: disc, class: 'island-number-chit' }),
      S('circle', { r: 25, class: 'island-number-inset' })
    ),
    S('g', { class: 'island-number-square' },
      S('rect', { x: -30, y: -25, width: 60, height: 58, rx: 9, class: 'island-number-shadow' }),
      S('rect', { x: -30, y: -29, width: 60, height: 58, rx: 9, fill: disc, class: 'island-number-chit' })
    ),
    S('text', { y: known ? 4 : 9, class: 'island-number-label' }, known ? num : '?'),
    Array.from({ length: count }, (_, i) => S('circle', {
      cx: (i - (count - 1) / 2) * 7.3, cy: 15, r: 2.55, class: 'island-number-pip'
    }))
  );
}

export function drawTile(id, tile, { faceDown, rolled, pulse, flip }) {
  const hidden = !tile.revealed;
  const res = !hidden && TILE_INFO[tile.res] ? tile.res : 'desert';
  const color = TERRAIN[res];
  const pattern = faceDown ? 'back' : hidden ? 'fog' : res + '-terrain';
  const title = faceDown || hidden ? '?' : [t(TILE_INFO[res].name), tile.numRevealed && tile.num].filter(Boolean).join(' · ');
  const body = S('g', { class: 'island-tile-face' },
    S('title', null, title),
    hex(98, { class: 'island-tile-bed' }),
    hex(97, { class: 'island-tile-surface', fill: 'url(#' + id(pattern) + ')' }),
    !hidden && S('g', { 'clip-path': 'url(#' + id('hex-clip') + ')' },
      S('g', { class: 'island-landscape' }, use(id(res + '-landscape'))),
      hex(97, { fill: 'url(#' + id('grain') + ')', class: 'island-grain' })
    ),
    hex(96, {
      fill: 'none', stroke: hidden ? faceDown ? '#cc977e' : '#85b3ba' : 'color-mix(in srgb, var(--board-' + res + ', ' + color.edge + ') 67%, #26343f)',
      'stroke-width': 4, class: 'island-resource-edge'
    }),
    hex(91, { class: 'island-tile-rim', fill: 'none', stroke: '#fff4c3', 'stroke-width': 1.6, opacity: .47 }),
    !hidden && S('g', { class: 'island-resource-icon' }, use(id(res + '-icon'), res === 'desert' ? 'translate(0 3) scale(.9)' : 'translate(0 -35) scale(.88)')),
    hidden ? S('text', { y: 15, class: 'island-hidden-mark' }, faceDown ? '✦' : '?')
      : res !== 'desert' && numberToken(id, tile.num, tile.numRevealed)
  );
  return S('g', {
    class: 'island-tile' + (rolled ? ' is-rolled' : '') + (pulse ? ' is-revealed' : '') + (flip ? ' is-flipped' : ''),
    'data-tile': tile.id,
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
      S('g', { transform: 'rotate(' + angle + ')' },
        path('M-21-4-18 8-27 24q-2 6 7 11l10 3L2 20l3-14z', '#173b4b'),
        path('M-19-3-14 10-24 25q-2 5 6 8l8 3L1 19l2-13z', '#f2e1af', { stroke: '#755944', 'stroke-width': 2 }),
        path('M-13 31-9 6 0 19z', color)
      ),
      S('rect', { x: -25, y: -14, width: 50, height: 35, rx: 8, fill: '#123747', opacity: '.42' }),
      S('rect', { x: -25, y: -18, width: 50, height: 35, rx: 8, class: 'island-port-badge' }),
      S('rect', { x: -25, y: -18, width: 50, height: 5, rx: 2, fill: color }),
      port.type !== 'any' && S('image', {
        x: -20, y: -9, width: 17, height: 17, href: 'assets/icons/' + port.type + '_32.png'
      }),
      S('text', { x: port.type === 'any' ? 0 : 9, y: 8, class: 'island-port-label' }, label)
    )
  );
}
