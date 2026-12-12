import { App } from '../app.js';
import { h, s as S, clear, storage, toast } from './dom.js';
import { TILE_INFO } from '../engine/constants.js';
import { hexagon, hexCenter, hk, SHAPES } from '../engine/board.js';
import { MAP_RADIUS, MAP_NUMBERS, readCustomMap, savedCustomMap } from '../engine/customMap.js';
import { MAPS_KEY } from './lobby.js';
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
export const encodeMap = m => btoa(unescape(encodeURIComponent(JSON.stringify(m))));
export function decodeMap(code) {
  if (typeof code !== 'string' || code.length > 32768) throw new TypeError('Invalid map code');
  return readCustomMap(JSON.parse(decodeURIComponent(escape(atob(code.trim())))));
}

export function editorScreen(root, initial) {
  let tiles = new Map();
  let brush = 'random';
  let numBrush = null;
  let name = t('Custom map');
  const load = m => {
    const map = readCustomMap(m);
    tiles = new Map(map.tiles.map(t => [hk(t.q, t.r), t]));
    name = map.name || name;
  };
  if (initial) load(initial);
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
      g.append(S('polygon', { points: hexPts(c.x * U, c.y * U, U * 0.96), fill: info.color, stroke: 'rgba(0,0,0,.35)', 'stroke-width': 5, style: 'cursor:pointer' }));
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
    const stored = storage(MAPS_KEY);
    const saved = Array.isArray(stored) ? stored : [];
    side.append(
      h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', marginBottom: '12px' } },
        h('button', { class: 'btn sm', onclick: () => App.go('menu') }, t('← Menu')),
        h('h1', { style: { fontSize: '22px' } }, t('Map editor'))),
      h('p', { style: { color: 'var(--muted)', fontSize: '13px', marginTop: 0 } }, t('Paint tiles (you can drag). "Random" gets filled in balanced when the game starts. So do "?" numbers.')),
      h('div', { class: 'section-label' }, t('Terrain')),
      h('div', { class: 'brushes' }, BRUSHES.map(([k, ic, label]) => h('button', {
        'aria-pressed': String(numBrush === null && brush === k), class: 'brush' + (numBrush === null && brush === k ? ' on' : ''), onclick: () => { brush = k; numBrush = null; drawSide(); },
      }, k === 'desert' ? h('img', { src: pxURL(k), width: 24, height: 24, alt: '' }) : ic, h('small', null, t(label))))),
      h('div', { class: 'section-label' }, t('Number')),
      h('div', { class: 'brushes' }, MAP_NUMBERS.map(n => h('button', {
        'aria-pressed': String(numBrush === n), class: 'brush' + (numBrush === n ? ' on' : ''), style: { fontSize: '18px', fontWeight: 900, color: n === 6 || n === 8 ? '#ff6b6b' : '' },
        onclick: () => { numBrush = n; drawSide(); },
      }, n || '?', h('small', null, n ? '' : t('auto'))))),
      tileCount,
      h('div', { class: 'chips' },
        h('button', { class: 'btn sm', onclick: () => { tiles.clear(); drawBoard(); drawSide(); } }, t('🧹 Clear all')),
        ...['classic', 'extended', 'ring', 'star'].map(k => h('button', { class: 'btn sm', onclick: () => { load({ name, tiles: SHAPES[k].gen().map(([q, r]) => ({ q, r })) }); drawBoard(); drawSide(); } }, t(SHAPES[k].name)))),
      h('label', { class: 'section-label', for: 'map-name' }, t('Name')),
      h('input', { id: 'map-name', type: 'text', value: name, maxlength: 24, onchange: e => { name = e.target.value.trim() || t('Custom map'); } }),
      h('div', { style: { display: 'grid', gap: '8px', marginTop: '12px' } },
        h('button', { class: 'btn primary', onclick: () => saveMap(true) }, t('▶️ Save and play')),
        h('button', { class: 'btn', onclick: () => saveMap(false) }, t('💾 Save')),
        h('button', {
          class: 'btn', onclick: async () => {
            const code = encodeMap(current());
            try {
              await navigator.clipboard.writeText(code);
              toast(t('📋 Code copied. Send it to your friends!'), 'good');
            } catch {
              prompt(t('Copy this code:'), code);
            }
          },
        }, t('📤 Export code')),
        h('button', {
          class: 'btn', onclick: () => {
            const code = prompt(t('Paste the map code:'));
            if (!code) return;
            try {
              load(decodeMap(code));
              drawBoard();
              drawSide();
              toast(t('✅ Map imported'), 'good');
            } catch {
              toast(t('Invalid code'), 'error');
            }
          },
        }, t('📥 Import code'))),
      saved.length ? h('div', null, h('div', { class: 'section-label' }, t('My maps')),
        saved.map((value, i) => {
          const m = savedCustomMap(value);
          if (!m) return null;
          return h('div', { style: { display: 'flex', gap: '6px', marginBottom: '6px' } },
            h('button', { class: 'btn sm', style: { flex: 1, justifyContent: 'flex-start' }, onclick: () => { load(m); drawBoard(); drawSide(); } }, `✏️ ${m.name} (${m.tiles.length})`),
            h('button', { class: 'btn sm ghost', title: t('Delete'), onclick: () => { if (!confirm(t('Delete "{name}"?', { name: m.name }))) return; saved.splice(i, 1); storage(MAPS_KEY, saved); drawSide(); } }, '🗑️'));
        })) : null);
    if (refocusBrush) side.querySelector('.brush.on')?.focus({ preventScroll: true });
  }

  function saveMap(play) {
    const m = current();
    if (m.tiles.length < 7) return toast(t('The map needs at least 7 tiles'), 'error');
    const stored = storage(MAPS_KEY);
    const saved = Array.isArray(stored) ? stored.filter(x => x?.name !== m.name) : [];
    saved.push(m);
    if (!storage(MAPS_KEY, saved)) return toast(t('This browser could not save the map.'), 'error');
    toast(t('💾 "{name}" saved', { name: m.name }), 'good');
    if (play) App.go('lobby', { customMap: m });
    else drawSide();
  }

  drawBoard();
  drawSide();
}
