import { h } from './dom.js';
import { t } from '../i18n.js';
import { COSTS, TILE_INFO } from '../engine/constants.js';
import { pieceArtworkURL } from './pixel.js';

export function devIllustration(face) {
  return h('img', { class: 'development-art', src: new URL('../../assets/themes/tabletop/development/' + face + '.webp', import.meta.url).href,
    alt: '', draggable: 'false' });
}

export function recipe(key, label) {
  const price = Object.entries(COSTS[key]);
  const description = price.map(([id, n]) => n + ' ' + t(TILE_INFO[id].name)).join(', ');
  return { 'data-recipe': key, 'aria-label': label + ' · ' + description };
}

// Keep the explanation clear of the board and of clipped header containers.
export function matchHints(root) {
  let popover, anchor;
  function close() { popover?.remove(); popover = anchor = null; }
  function show(event) {
    const target = event.target.closest?.('[data-hint], [data-recipe]');
    if (target === anchor) return;
    close();
    // The expanded build row already shows each cost. Its accessible label
    // stays the same when a smaller layout needs the price in a tooltip.
    if (!target || (target.dataset.recipe && target.closest('.inline-build'))) return;
    anchor = target;
    popover = h('div', { class: 'match-hint', role: 'tooltip' });
    const cost = COSTS[target.dataset.recipe];
    if (cost) {
      for (const [id, n] of Object.entries(cost)) {
        popover.append(h('span', null, h('img', { src: pieceArtworkURL(id), alt: t(TILE_INFO[id].name) }), '×' + n));
      }
    } else {
      const art = target.querySelector('.development-art');
      if (art) {
        popover.classList.add('card-preview');
        popover.append(art.cloneNode());
      }
      popover.append(target.dataset.hint);
    }
    document.body.append(popover);
    const rect = target.getBoundingClientRect();
    const { width, height } = popover.getBoundingClientRect();
    const menu = cost && target.closest('.build-options')?.getBoundingClientRect();
    let top = rect.top > height + 12 ? rect.top - height - 6 : rect.bottom + 6;
    let left = (rect.left + rect.right - width) / 2;
    if (menu) {
      if (menu.left >= width + 16 || innerWidth - menu.right >= width + 16) {
        left = menu.left >= width + 16 ? menu.left - width - 8 : menu.right + 8;
        top = (rect.top + rect.bottom - height) / 2;
      } else top = menu.top - height - 6;
    }
    popover.style.top = Math.max(8, Math.min(innerHeight - height - 8, top)) + 'px';
    popover.style.left = Math.max(8, Math.min(innerWidth - width - 8, left)) + 'px';
  }
  function hide(event) { if (!anchor?.contains(event.relatedTarget)) close(); }
  const controller = new AbortController();
  const opt = { signal: controller.signal, capture: true };
  root.addEventListener('pointerover', show, opt);
  root.addEventListener('pointerout', hide, opt);
  root.addEventListener('focusin', show, opt);
  root.addEventListener('focusout', hide, opt);
  root.addEventListener('pointerdown', close, opt);
  window.addEventListener('resize', close, opt);
  window.addEventListener('keydown', close, opt);
  const observer = new MutationObserver(() => { if (anchor && !anchor.isConnected) close(); });
  observer.observe(root, { childList: true, subtree: true });
  return () => { observer.disconnect(); controller.abort(); close(); };
}
