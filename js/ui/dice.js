import { h } from './dom.js';
import { paintDie, parked, woodPose } from './dieMesh.js';

const LAUNCH = 160, HOLD = 470, RETURN = 410;
export const TABLE_MS = LAUNCH + 920, CORNER_MS = 440;
const PROMPT = [5, 3];
const clamp = x => Math.max(0, Math.min(1, x));
const ease = x => x * x * (3 - 2 * x);

export function dicePieces(values = PROMPT, origins) {
  const { themeStyle, themeCustom } = document.documentElement.dataset;
  const flat = themeStyle !== 'tabletop' || themeCustom === 'true';
  const tokens = flat && getComputedStyle(document.documentElement);
  return values.map((face, i) => {
    const piece = origins?.[i]?.piece || h('span', null,
      h('canvas', { class: 'roll-cube' + (i ? ' red-die' : ''), width: 208, height: 208 }));
    piece.className = 'die ' + (values === PROMPT ? 'prompt-piece' : 'rolling-piece');
    const cube = piece.firstChild;
    cube.dataset.face = face;
    if (flat) {
      const color = tokens.getPropertyValue(i ? '--gold' : '--board-token').trim();
      const ink = tokens.getPropertyValue(i ? '--accent-ink' : '--board-token-ink').trim();
      if (color && ink) cube.palette = [color, color, color, ink];
    } else cube.palette = null;
    paintDie(cube, parked(face, i), i);
    return piece;
  });
}

function anchor(el) {
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2, width, height };
}

export function rollOrigin(bar) {
  return [...bar.querySelectorAll('.roll-btn .prompt-piece')].map(piece => ({ ...anchor(piece), piece }));
}

function animate(tray, duration, update) {
  let frame, resolve;
  const finished = new Promise(done => { resolve = done; });
  const start = performance.now();
  function tick() {
    const elapsed = Math.min(duration, performance.now() - start);
    update(elapsed);
    if (elapsed < duration) frame = requestAnimationFrame(tick);
    else resolve();
  }
  tick();
  return { tray, finished, cancel() { cancelAnimationFrame(frame); resolve(); } };
}

function place(piece, x, y, scale) {
  piece.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
}

export function rollOnTable(els, pieces, start) {
  const bar = els.actionbar.parentElement;
  const slot = els.actionbar.querySelector('.actions') || els.actionbar;
  if (!slot.clientWidth) return;
  const size = Math.round(Math.min(44, Math.max(23, slot.clientHeight * .68), slot.clientWidth / 5.4));
  const tray = h('div', { class: 'roll-tray', 'aria-hidden': 'true', style: { '--edge': size } }, pieces);
  const total = els.dice.lastElementChild;
  const badge = h('span', { class: 'wood-total' }, total.textContent);
  // Invisible placeholders track the actual destination even if the viewport
  // rotates or the phone toolbar moves during the throw.
  const anchors = pieces.map(() => h('span', { class: 'dock-target' }));
  total.className = 'dock-total';
  els.dice.style.visibility = 'hidden';
  els.dice.replaceChildren(...anchors, total);
  bar.append(tray);
  let lastPosition;
  return animate(tray, TABLE_MS + HOLD + RETURN, ms => {
    // Revealing gains can rebuild the action row. A detached row reports
    // an all-zero rect, sending both dice to the viewport origin mid-roll.
    const row = slot.isConnected ? slot : els.actionbar.querySelector('.actions') || els.actionbar;
    const zone = anchor(row), bounds = bar.getBoundingClientRect();
    const launch = ease(clamp(ms / LAUNCH));
    // Reach the exact dock pose a couple of frames before reparenting.
    const dock = ease(clamp((ms - TABLE_MS - HOLD) / (RETURN - 32)));
    const position = [zone.x, zone.y, bounds.left, bounds.top].join(',');
    if (position !== lastPosition) {
      tray.style.left = zone.x - bounds.left + 'px';
      tray.style.top = zone.y - bounds.top + 'px';
      lastPosition = position;
    }
    if (ms >= TABLE_MS && ms < TABLE_MS + HOLD) {
      if (badge.isConnected) return;
      tray.append(badge);
    } else badge.remove();
    const targets = dock ? anchors.map(anchor) : null;
    const space = targets ? Math.max(0, window.innerWidth - targets[1].x - size * .6) : 0;
    pieces.forEach((piece, i) => {
      const sign = i ? 1 : -1;
      const t = clamp((ms - LAUNCH) / (i ? 920 : 810));
      const lift = t < .54 ? 6*t*(.54-t) : t < .84 ? 6*(t-.54)*(.84-t) : 6*(t-.84)*(1-t);
      const button = start?.[i];
      const fromX = button ? button.x - zone.x - sign * size * .8 : 0;
      const fromY = button ? button.y - zone.y : 0;
      let x = fromX * (1 - launch) + sign * .84 * size * (1 - t) ** 2 * launch;
      let y = fromY * (1 - launch) + ((i ? .05 : -.04) - lift * .23) * size * launch;
      let scale = 1 + lift * .11 + (button ? (button.width / size - 1) * (1 - launch) : 0);
      if (dock) {
        const to = targets[i];
        const dx = to.x - zone.x - sign * size * .8, dy = to.y - zone.y;
        // Sweep around the hand before climbing up to the board edge.
        const sweep = Math.abs(dy) > zone.height;
        x += sweep ? dx * (1 - (1 - dock) ** 4) + Math.sign(dx) * Math.min(space, 34, Math.abs(dx) * .16) * Math.sin(Math.PI * dock) : dx * dock;
        y = y * (1 - dock) + dy * (sweep ? dock * dock : dock);
        scale += (to.width * .89 / size - 1) * dock;
      }
      place(piece, x, y, scale);
      const cube = piece.firstChild;
      paintDie(cube, woodPose(+cube.dataset.face, i, t, launch, dock), i);
    });
  });
}

// Opponents roll in place. Reserve the optional total without revealing it.
export function rollInCorner(dock, pieces) {
  const width = dock.lastElementChild.getBoundingClientRect().width;
  const tray = h('div', { class: 'corner-roll', 'aria-hidden': 'true' }, pieces);
  if (width) tray.append(h('span', { style: { width: width + 'px' } }));
  dock.replaceChildren(tray);
  return animate(tray, CORNER_MS, ms => {
    const twist = (1 - ms / CORNER_MS) ** 2;
    pieces.forEach((piece, i) => {
      const cube = piece.firstChild;
      place(piece, 0, 0, .89 - Math.abs(Math.sin(twist * 2 * Math.PI)) * .22);
      paintDie(cube, parked(+cube.dataset.face, i, twist), i);
    });
  });
}
