import { App } from '../app.js';
import { h, s as S, clear, toast } from './dom.js';
import { TILE_INFO } from '../engine/constants.js';
import { hexagon, hexCenter, hk, SHAPES } from '../engine/board.js';
import { MAP_RADIUS, MAP_NUMBERS, readCustomMap } from '../engine/customMap.js';
import { MapLibrary, mapLink, decodeMap, encodeMap } from './mapLibrary.js';
export { decodeMap, encodeMap };
import { pxURL } from './pixel.js';
import { t, tk } from '../i18n.js';

const U = 100;
const hexPts = (cx, cy, r) => Array.from({ length: 6 }, (_, i) => {
  const a = (Math.PI / 180) * (60 * i - 30);
  return `${cx + r * Math.cos(a)},${cy + r * Math.sin(a)}`;
}).join(' ');

const BRUSHES = [
  ['random', '🎲', tk('Random')], ['wood', TILE_INFO.wood.icon, tk('Wood')], ['brick', TILE_INFO.brick.icon, tk('Brick')], ['sheep', TILE_INFO.sheep.icon, tk('Sheep')],
  ['wheat', TILE_INFO.wheat.icon, tk('Wheat')], ['ore', TILE_INFO.ore.icon, tk('Ore')], ['desert', TILE_INFO.desert.icon, tk('Desert')], ['gold', TILE_INFO.gold.icon, tk('Gold')],
  ['erase', '🌊', tk('Sea')],
];
export function editorScreen(root, initial) {
  const library = new MapLibrary();
  const returnToLobby = initial?.returnToLobby;
  let pending = !!library.owner;
  let tiles = new Map();
  let brush = 'random';
  let numBrush = null;
  let name = t('Custom map');
  const load = m => {
    const map = readCustomMap(m);
    tiles = new Map(map.tiles.map(t => [hk(t.q, t.r), t]));
    name = map.name || name;
  };
  if (initial && !returnToLobby) load(initial);
  else load({ tiles: SHAPES.classic.gen().map(([q, r]) => ({ q, r })) });

  const halfWidth = (Math.sqrt(3) * (MAP_RADIUS + 0.5) + 0.2) * U;
  const halfHeight = (1.5 * MAP_RADIUS + 1.2) * U;
  const svg = S('svg', { class: 'board-svg', role: 'group', 'aria-label': t('Map'),
    viewBox: `${-halfWidth} ${-halfHeight} ${2 * halfWidth} ${2 * halfHeight}` });
  const tileCount = h('div', { class: 'section-label', role: 'status' });
  const cells = new Map();
  const side = h('div', { class: 'editor-side' });
  const wrap = h('section', { class: 'board-wrap' }, svg);
  root.append(h('main', { class: 'editor screen' }, side, wrap));

  let painting = false;
  const stopPainting = () => { painting = false; };
  window.addEventListener('pointerup', stopPainting);
  window.addEventListener('pointercancel', stopPainting);
  App.onLeave = () => {
    window.removeEventListener('pointerup', stopPainting);
    window.removeEventListener('pointercancel', stopPainting);
  };

  function apply(q, r) {
    const k = hk(q, r);
    if (numBrush !== null) {
      const t = tiles.get(k);
      if (!t) return;
      t.num = t.res === 'desert' ? 0 : numBrush;
    } else if (brush === 'erase') tiles.delete(k);
    else {
      const t = tiles.get(k) || { q, r, num: 0 };
      t.res = brush;
      if (brush === 'desert') t.num = 0;
      tiles.set(k, t);
    }
    drawCell(cells.get(k), q, r);
    updateCount();
  }

  function updateCount() {
    tileCount.textContent = t('Tiles: {n}', { n: tiles.size });
  }

  // Keep the hit regions mounted while dragging. A repaint must not restart pointerenter.
  function drawBoard() {
    for (const [q, r] of hexagon(MAP_RADIUS)) {
      const key = hk(q, r);
      if (!cells.has(key)) {
        const cell = S('g', {
          role: 'button', tabindex: q === 0 && r === 0 ? 0 : -1,
          onpointerdown: e => {
            if (e.button !== 0) return;
            e.preventDefault();
            // Touch captures the first hex by default, blocking pointerenter on adjacent hexes.
            if (e.target.hasPointerCapture(e.pointerId)) e.target.releasePointerCapture(e.pointerId);
            painting = true;
            apply(q, r);
          },
          onpointerenter: () => painting && apply(q, r),
          onkeydown: e => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              apply(q, r);
              return;
            }
            const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
            if (!delta) return;
            e.preventDefault();
            const next = cells.get(hk(q + delta[0], r + delta[1]));
            if (!next) return;
            cell.setAttribute('tabindex', -1);
            next.setAttribute('tabindex', 0);
            next.focus();
          },
        });
        cells.set(key, cell);
        svg.append(cell);
      }
      drawCell(cells.get(key), q, r);
    }
    updateCount();
  }

  function drawCell(g, q, r) {
    clear(g);
    const c = hexCenter(q, r);
    const tile = tiles.get(hk(q, r));
    const terrain = tile ? (tile.res === 'random' ? t('Random') : t(TILE_INFO[tile.res].name)) : t('Sea');
    g.setAttribute('aria-label', [q, r, terrain, tile?.num].filter(x => x != null).join(', '));
    if (!tile) g.append(S('polygon', { points: hexPts(c.x * U, c.y * U, U * 0.95), class: 'slot' }));
    else {
      const info = tile.res === 'random' ? { color: '#6b7aa6', icon: '🎲' } : TILE_INFO[tile.res];
      g.append(S('polygon', { points: hexPts(c.x * U, c.y * U, U * 0.96), fill: `var(--vision-${tile.res}, ${info.color})`, stroke: 'rgba(0,0,0,.35)', 'stroke-width': 5, style: 'cursor:pointer' }));
      if (tile.res === 'desert') {
        g.append(S('image', { href: pxURL('desert'), x: c.x * U - 28, y: c.y * U - 28, width: 56, height: 56 }));
      } else {
        g.append(S('image', { href: pxURL(info.icon), x: c.x * U - 24, y: c.y * U - 53, width: 48, height: 48, 'pointer-events': 'none' }));
        g.append(S('circle', { cx: c.x * U, cy: c.y * U + 26, r: 24, fill: '#f6ecd2', stroke: '#9c8a60', 'stroke-width': 2 }));
        g.append(S('text', { x: c.x * U, y: c.y * U + 34, class: 'token-num' + (tile.num ? '' : ' q'), style: tile.num === 6 || tile.num === 8 ? 'fill:#d32f2f' : '' }, tile.num || '?'));
      }
    }
  }

  function current() {
    return { name, tiles: [...tiles.values()].map(t => ({ q: t.q, r: t.r, res: t.res, num: t.num || null })) };
  }

  function drawSide() {
    const refocusBrush = document.activeElement?.matches('.brush:focus-visible');
    clear(side);
    const saved = library.items;
    side.append(
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '12px' } },
        h('button', { 'data-back': true, class: 'btn sm', onclick: () => returnToLobby ? returnToLobby() : App.go('menu') }, returnToLobby ? t('Back') : t('← Menu')),
        h('h1', { style: { fontSize: '22px' } }, t('Map editor'))),
      h('details', { class: 'map-library', open: side.libraryOpen, ontoggle: e => { side.libraryOpen = e.currentTarget.open; } },
        h('summary', null, t('My maps'), ' · ', pending ? '…' : saved.length, h('small', null, library.owner || t('This device'))),
        saved.map(m => h('div', { class: 'saved-map' },
          h('button', { class: 'btn sm', onclick: () => { load(m); side.libraryOpen = false; drawBoard(); drawSide(); } },
            h('span', null, m.name), h('small', null, m.tiles.length)),
          h('button', { class: 'btn sm', title: t('Copy map link'), onclick: () => share(m) }, t('Share')),
          h('button', { class: 'btn sm ghost', title: t('Delete'), 'aria-label': t('Delete') + ' ' + m.name,
            disabled: pending, onclick: () => update(m, true) }, '×'))),
        pending ? null : h('button', { class: 'btn sm', onclick: () => importMap() }, t('Import map'))),
      h('p', { style: { color: 'var(--muted)', fontSize: '13px', marginTop: 0 } }, t('Paint tiles (you can drag). "Random" gets filled in balanced when the game starts. So do "?" numbers.')),
      h('div', { class: 'section-label' }, t('Terrain')),
      h('div', { class: 'brushes' }, BRUSHES.map(([k, ic, label]) => h('button', {
        'aria-pressed': String(numBrush === null && brush === k), class: 'brush' + (numBrush === null && brush === k ? ' on' : ''), onclick: () => { brush = k; numBrush = null; drawSide(); },
      }, k === 'desert' ? h('img', { src: pxURL(k), width: 24, height: 24, alt: '' }) : ic, h('small', null, t(label))))),
      h('div', { class: 'section-label' }, t('Number')),
      h('div', { class: 'brushes number-brushes' }, MAP_NUMBERS.map(n => h('button', {
        'aria-pressed': String(numBrush === n), class: 'brush' + (numBrush === n ? ' on' : ''), style: { fontSize: '18px', fontWeight: 900, color: n === 6 || n === 8 ? '#ff6b6b' : '' },
        onclick: () => { numBrush = n; drawSide(); },
      }, n || '?', h('small', null, n ? '' : t('auto'))))),
      tileCount,
      h('div', { class: 'chips' },
        h('button', { class: 'btn sm', onclick: () => { tiles.clear(); drawBoard(); drawSide(); } }, t('🧹 Clear all')),
        ...['classic', 'extended', 'ring', 'star'].map(k => h('button', { class: 'btn sm', onclick: () => { load({ name, tiles: SHAPES[k].gen().map(([q, r]) => ({ q, r })) }); drawBoard(); drawSide(); } }, t(SHAPES[k].name)))),
      h('label', { class: 'section-label', for: 'map-name' }, t('Name')),
      h('input', { id: 'map-name', type: 'text', value: name, maxlength: 24, oninput: e => { name = e.target.value; } }),
      h('div', { class: 'map-actions' },
        h('button', { class: 'btn primary', disabled: pending, onclick: () => saveMap(true) }, t('▶️ Save and play')),
        h('button', { class: 'btn', disabled: pending, onclick: () => saveMap(false) }, t('Save')),
        h('button', { class: 'btn', onclick: () => share(current()) }, t('Copy map link')),
        h('button', { class: 'btn', onclick: () => share(current(), true) }, t('Copy code')),
        h('button', { class: 'btn', onclick: importMap }, t('Import map'))));
    if (refocusBrush) side.querySelector('.brush.on')?.focus({ preventScroll: true });
  }

  async function share(map, codeOnly = false) {
    if (!map.tiles.length) return toast(t('Invalid map'), 'error');
    const text = codeOnly ? encodeMap(map) : mapLink(map);
    try {
      await navigator.clipboard.writeText(text);
      toast(codeOnly ? t('📋 Code copied. Send it to your friends!') : t('Map link copied'), 'good');
    } catch {
      prompt(t('Copy it from here:'), text);
    }
  }

  function importMap() {
    const code = prompt(t('Paste a map link or code'));
    if (!code) return;
    try {
      load(decodeMap(code));
      side.libraryOpen = false;
      drawBoard();
      drawSide();
      toast(t('✅ Map imported'), 'good');
    } catch {
      toast(t('Invalid code'), 'error');
    }
  }

  async function update(map, remove, play) {
    if (pending) return;
    if (remove && !confirm(t('Delete "{name}"?', { name: map.name }))) return;
    pending = true;
    side.inert = true;
    wrap.inert = true;
    try {
      await library.update(map, remove);
      if (!side.isConnected) return;
      if (!remove) toast(t('💾 "{name}" saved', { name: map.name }), 'good');
      if (play) {
        if (returnToLobby) returnToLobby(map);
        else App.go('lobby', { customMap: map });
      }
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      pending = false;
      side.inert = false;
      wrap.inert = false;
      if (side.isConnected) drawSide();
    }
  }

  function saveMap(play) {
    const map = readCustomMap(current());
    if (map.tiles.length < 3) return toast(t('The map needs at least 3 tiles'), 'error');
    name = map.name = map.name || t('Custom map');
    const previous = library.items.find(item => item.name === map.name);
    if (previous && JSON.stringify(previous.tiles) !== JSON.stringify(map.tiles) && !confirm(t('Replace "{name}"?', { name }))) return;
    void update(map, false, play);
  }

  drawBoard();
  drawSide();
  if (pending) library.reload().catch(error => toast(error.message, 'error')).finally(() => {
    pending = false;
    if (side.isConnected) drawSide();
  });
}
