import { h } from './dom.js';

// The bottom action row is the table. Other people's rolls stay in the corner.
export const TABLE_MS = 840, CORNER_MS = 440;
const PARK_MS = 320;
const DOTS = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const PROMPT = [5, 3];

// Keep the handedness of a physical die as each number turns to face the viewer.
const RIGHT = [0, 2, 3, 1, 2, 1, 5], TOP = [0, 3, 1, 2, 1, 3, 3];
const TURN_TO_FRONT = ['', 'rotateY(-90deg)', 'rotateY(180deg)', 'rotateY(90deg)', 'rotateX(-90deg)', 'rotateX(90deg)'];

function dieFace(number, red) {
  const pips = DOTS[number];
  return h('span', { class: 'die-face' + (red ? ' red-die' : ''), 'data-face': number },
    pips.map(i => h('i', { class: 'on', style: { gridArea: (1 + Math.floor(i / 3)) + ' / ' + (1 + i % 3) } })));
}

export function dicePieces(values = PROMPT) {
  return values.map((front, i) => {
    const right = RIGHT[front], top = TOP[front];
    const faces = [front, right, 7 - front, 7 - right, top, 7 - top];
    return h('span', { class: 'die ' + (values === PROMPT ? 'prompt-piece' : 'rolling-piece') },
      h('span', { class: 'roll-cube', style: { '--launch': TURN_TO_FRONT[faces.indexOf(PROMPT[i])] || 'rotateY(0deg)' } },
        faces.map(face => dieFace(face, i))));
  });
}

function anchor(el) {
  const { x, y, width, height } = el.getBoundingClientRect();
  return { x: x + width / 2, y: y + height / 2, width };
}

export function rollOrigin(bar) {
  return [...bar.querySelectorAll('.roll-btn .prompt-piece')].map(anchor);
}

function move(x, y, scale = 1) {
  return 'translate(' + x + 'px,' + y + 'px) scale(' + scale + ')';
}

export function rollOnTable(els, pieces, start) {
  const bar = els.actionbar.parentElement;
  const slot = els.actionbar.querySelector('.actions') || els.actionbar;
  if (!bar.animate || !slot.clientWidth) return;
  const zone = anchor(slot);
  const bounds = bar.getBoundingClientRect();
  const targets = pieces.map(anchor);
  if (targets.some(to => !to.width)) return;

  // Size the entire tumbling silhouette to the wood, including short landscape rows.
  const size = Math.round(Math.min(43, Math.max(23, slot.clientHeight * .63), zone.width / 4.7));
  const tray = h('div', { class: 'roll-tray', 'aria-hidden': 'true', style: {
    '--edge': size, left: zone.x - bounds.left + 'px', top: zone.y - bounds.top + 'px',
  } }, pieces);
  bar.append(tray);
  els.dice.style.visibility = 'hidden';
  els.dice.replaceChildren();

  const duration = TABLE_MS + PARK_MS, land = TABLE_MS / duration;
  const animations = pieces.map((piece, i) => {
    const from = anchor(piece), to = targets[i], button = start?.[i];
    const dx = to.x - from.x, dy = to.y - from.y;
    const direction = Math.sign(from.x - zone.x);
    const launch = button?.width ? move(button.x - from.x, button.y - from.y, button.width / size) : move(0, 0);
    // A short lift, two diminishing bounces, a beat to see the result, then
    // follow the edge of the table to the corner without crossing the hand.
    const step = (t, x, y, scale = 1) => ({
      offset: land * t, transform: move(direction * x * size, y * size, scale), easing: 'ease-in-out',
    });
    const tuck = dy < -slot.clientHeight;
    return piece.animate([
      { transform: launch, easing: 'ease-out' },
      step(.22, .67, -.07, 1.05),
      step(.47, .39, .03),
      step(.59, .2, -.04),
      step(.7, .1, .01),
      step(.87, 0, 0),
      step(1, 0, 0),
      { offset: (1 + land) / 2, transform: move(dx * (tuck ? .9 : .5), dy * (tuck ? .2 : .5), (1 + to.width / size) / 2), easing: 'ease-out' },
      { transform: move(dx, dy, to.width / size) },
    ], { duration, fill: 'forwards' });
  });
  return { tray, animations };
}

// Reserve the width of the optional total without exposing the result.
export function rollInCorner(dock, pieces) {
  if (!dock.getAnimations) return;
  const width = dock.lastElementChild.getBoundingClientRect().width;
  const tray = h('div', { class: 'corner-roll', 'aria-hidden': 'true', style: { '--spin-ms': CORNER_MS + 'ms' } }, pieces);
  if (width) tray.append(h('span', { style: { width: width + 'px' } }));
  dock.replaceChildren(tray);
  return { tray, animations: tray.getAnimations({ subtree: true }) };
}
