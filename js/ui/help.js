import { h } from './dom.js';
import { MODES } from '../engine/config.js';
import { t } from '../i18n.js';

export const REPO_URL = 'https://github.com/KurusuDes/CatanTestFriendos';
const repoLink = (label = t('code on GitHub')) => h('a', { href: REPO_URL, target: '_blank', rel: 'noopener' }, label);

// the credit line under the main menu: copies of the game usually keep it, so the link travels with them
export function creditLine() {
  return h('div', { class: 'credits' },
    h('a', { href: 'https://github.com/zeulewan/openhexes', target: '_blank', rel: 'noopener' }, 'GitHub'),
    ' · ', repoLink(t('Fork of Katanittes')));
}

export function showHelp() {
  const dialog = h('dialog', { class: 'modal game-dialog help-body', 'aria-labelledby': 'help-title', style: { width: 'min(720px, calc(100% - 32px))' } },
    h('h2', { id: 'help-title', tabindex: -1, autofocus: true }, t('How to play')),
      h('p', null, t("Build settlements, cities and roads. The first to reach the game's victory points (10 by default) wins.")),
      h('h3', null, t('Turn')),
      h('ul', null,
        h('li', null, t('🎲 Roll the dice: every tile with that number produces for the settlements (1) and cities (2) touching it.')),
        h('li', null, t('Use the lightbulb to see building costs.')),
        h('li', null, t('🤝 Trade with the bank (4:1, or better with 3:1 and 2:1 harbors) or with other players.')),
        h('li', null, t('🃏 You can play one development card before or after rolling. Cards bought this turn must wait until your next turn, except for winning points.'))),
      h('h3', null, t('The 7 and the robber')),
      h('ul', null,
        h('li', null, t('On a 7, anyone over the card limit discards half.')),
        h('li', null, t('Then you move the robber: it blocks the tile and you steal a card from someone next to it.'))),
      h('h3', null, t('Points')),
      h('ul', null,
        h('li', null, t('Settlement 1 · City 2 · Point card 1 (hidden).')),
        h('li', null, t('🛣️ Longest Road (5+ segments in a row): 2 points. ⚔️ Largest Army (3+ knights): 2 points.'))),
      h('h3', null, t('Game modes')),
      h('ul', null, MODES.map(m => h('li', null, h('b', null, `${m.icon} ${t(m.name)}: `), t(m.desc)))),
      h('h3', null, t('Controls')),
      h('ul', null,
        h('li', null, t('Mouse wheel or pinch: zoom. Drag: move the map.')),
        h('li', null, t('🎲 Tap «Roll dice» to roll right away, or hold it to charge power and let go: the dice fly harder.')),
        h('li', null, t('🖱️ Middle button: plant a pennant in your color on the map for everyone to see.')),
        h('li', null, t('Press Esc to cancel building.'))),
      h('h3', null, t('Credits')),
      h('ul', null,
        h('li', null, t('Katanittes is a game by Sowtank. The '), repoLink(), t(' is free (MIT license): if you use it in another project, credit the original and link the repository.'))),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onclick: () => dialog.close() }, t('Got it!'))));
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  document.body.append(dialog);
  dialog.showModal();
}
