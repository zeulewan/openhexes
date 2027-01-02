import { h } from './dom.js';

export function mountFrame(game) {
  const bars = ['left', 'right', 'divider', 'top', 'bottom'];
  game.append(h('div', { class: 'table-frame', 'aria-hidden': 'true' },
    bars.map(bar => h('i', { class: 'rail-' + bar }))));
}
