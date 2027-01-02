import { luminance } from '../themeDefinitions.js';
import { mountFrame } from './tableFrame.js';

// Keep the existing interactive nodes and listeners when switching layouts.
// In particular, dice in flight and the live countdown are never duplicated.
export function mountTableLayout(els, boardWrap) {
  const game = boardWrap.closest('.game');
  mountFrame(game);
  const wide = matchMedia('(min-width: 861px) and (min-height: 521px)');
  const station = document.createElement('div');
  const status = els.turn.parentElement;
  station.className = 'board-tools side-status';
  station.hidden = true;
  els.rail.after(station);

  function layout() {
    const root = document.documentElement.dataset;
    const mahogany = root.themeStyle === 'tabletop' && root.themeCustom !== 'true';
    if (mahogany && !game.dataset.table) game.dataset.table = 'mahogany';
    if (!mahogany) delete game.dataset.table;
    if (mahogany) {
      for (const seat of els.players.querySelectorAll('.pcard')) {
        const color = seat.style.getPropertyValue('--pc');
        seat.toggleAttribute('data-dark-seat', luminance(color) < .15);
      }
    }
    const desktop = mahogany && wide.matches;
    if (station.hidden === desktop) {
      station.hidden = !desktop;
      if (desktop) station.append(els.timer, els.turn, els.event, els.dice);
      else {
        status.prepend(els.turn);
        els.tools.append(els.timer, els.dice);
        boardWrap.append(els.event);
      }
    }
    const menu = els.actionbar.querySelector('.build-menu');
    const inline = desktop && game.clientHeight >= (els.players.childElementCount > 4 ? 705 : 610);
    game.classList.toggle('table-inline', inline);
    if (menu && menu.classList.contains('inline-build') !== inline) {
      menu.classList.toggle('inline-build', inline);
      menu.open = inline;
    }
  }

  const resize = new ResizeObserver(layout);
  resize.observe(game);
  const changes = new MutationObserver(layout);
  changes.observe(document.documentElement, { attributeFilter: ['data-theme-style', 'data-theme-custom'] });
  changes.observe(els.actionbar, { childList: true });
  changes.observe(els.players, { childList: true });
  wide.addEventListener('change', layout);
  layout();
  return () => {
    wide.removeEventListener('change', layout);
    resize.disconnect();
    changes.disconnect();
  };
}
