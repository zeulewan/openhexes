// The compact lobby uses the same configuration, preview and action handlers
// as the desktop lobby. Panel changes are local navigation, never room updates.
import { h, s } from './dom.js';
import { controlIcon } from './controlIcons.js';
import { MODES, TURN_TIMER_OPTIONS, defaultConfig, turnTimerSeconds } from '../engine/config.js';
import { t } from '../i18n.js';

const button = (props, ...content) => h('button', { type: 'button', ...props }, content);
const arrow = () => controlIcon('next');

export function setupHint(title, detail) {
  const text = h('span', { class: 'setup-help-text', hidden: true, role: 'status' }, detail);
  const info = button({
    class: 'setup-info', 'aria-label': t('Help') + ' · ' + title, 'aria-expanded': 'false',
    onclick: () => {
      text.hidden = !text.hidden;
      info.setAttribute('aria-expanded', String(!text.hidden));
      if (!text.hidden) text.scrollIntoView({ block: 'nearest' });
    },
  }, controlIcon('info'));
  return [info, text];
}

export function boardModes(cfg, onChoose) {
  const sailing = cfg.modes.seafaring;
  const [info, detail] = setupHint(sailing ? t('Seafaring') : t('Classic'), sailing
    ? t('Ships connect islands. The pirate blocks nearby ships.')
    : t('Single island. Build roads, settlements and cities.'));
  return h('div', { class: 'board-modes' },
    h('div', { role: 'group', 'aria-label': t('Game type') },
      ['classic', 'seafaring'].map((key, i) => button({
        'data-board-mode': key, 'aria-pressed': String(!!i === !!sailing),
        onclick: () => { if (!!i !== !!sailing) onChoose(key); },
      }, i ? t('Seafaring') : t('Classic')))),
    info, detail);
}

export function previewControls({ online, shuffle, open }) {
  return h('div', { class: 'preview-actions' },
    button({ class: 'preview-open', 'aria-label': t('Map options'), onclick: open }, controlIcon('settings')),
    !online && button({ class: 'preview-shuffle', 'aria-label': t('Shuffle board'), onclick: shuffle }, controlIcon('shuffle')));
}

export function mapLink(name, count, open) {
  return button({ id: 'lobby-maps', onclick: open },
    h('span', null, h('b', null, name), h('small', null, t('{n} hexes', { n: count }))),
    h('strong', null, t('Change map')), arrow());
}

export function valueStepper(label, value, min, max, change) {
  const adjust = (delta, icon) => button({
    disabled: value + delta < min || value + delta > max,
    'aria-label': label + (delta < 0 ? ' −' : ' +'), onclick: () => change(value + delta),
  }, controlIcon(icon));
  return h('div', { class: 'setup-row' },
    h('span', null, label, ' · ', h('output', { 'aria-live': 'polite' }, value)),
    h('div', { class: 'stepper' }, adjust(-1, 'minus'), adjust(1, 'plus')));
}

export function setupRows(cfg, { open, timer, target, online }) {
  const R = cfg.rules;
  const bots = cfg.players.filter(p => p.kind === 'bot').length;
  const label = t('Turn timer');
  const [info, hint] = setupHint(label, t('Timed games roll automatically after 10 seconds. Discards pause the turn timer.'));
  const defaults = defaultConfig().rules;
  const custom = MODES.some(m => m.id !== 'seafaring' && m.get(cfg)) ||
    Object.keys(defaults).some(key => !['vpTarget', 'turnTimerSeconds'].includes(key) && defaults[key] !== R[key]) ||
    cfg.modes.privacy !== 'auto';
  const row = (panel, icon, name, detail) => button({
    id: 'lobby-' + panel, class: 'setup-row', onclick: () => open(panel),
  }, controlIcon(icon), h('span', null, name), h('small', null, detail), arrow());
  return h('div', { class: 'setup-rows' },
    row('players', 'players', t('Players'), online ? t('{n} players', { n: cfg.players.length })
      : t('People') + ' ' + (cfg.players.length - bots) + ' · ' + t('Bots') + ' ' + bots),
    h('div', { class: 'setup-row' }, h('label', { for: 'lobby-turn-timer' }, label), info,
      h('select', { id: 'lobby-turn-timer', onchange: e => timer(+e.target.value) },
        TURN_TIMER_OPTIONS.map(value => h('option', {
          selected: value === turnTimerSeconds(cfg), value,
        }, value ? t('{n} s', { n: value }) : t('Off')))), hint),
    valueStepper(t('Points to win'), R.vpTarget, 4, 20, target),
    row('advanced', 'settings', t('Advanced'), custom ? t('Custom rules') : t('Standard')));
}

export function modeRow(md, enabled, detail, toggle) {
  const name = t(md.name);
  const [info, hint] = setupHint(name, detail);
  const id = 'setup-mode-' + md.id;
  return h('div', { class: 'setup-row' }, h('label', { for: id }, name), info,
    button({ id, role: 'switch', 'aria-checked': String(enabled), 'aria-label': name,
      class: 'setup-switch' + (enabled ? ' on' : ''), onclick: toggle }, h('span', { class: 'switch' })), hint);
}

// Use a lightweight terrain thumbnail for the gallery. No production numbers,
// harbors or game state are shown. Only the active board needs the full renderer.
export function galleryBoard(board, hidden) {
  const { minX, minY, maxX, maxY } = board.bounds;
  const svg = s('svg', { 'aria-hidden': 'true', viewBox: [minX, minY, maxX-minX, maxY-minY].join(' ') });
  for (const { x, y, res } of board.tiles) {
    const texture = !hidden && ['wood', 'sheep', 'wheat', 'brick', 'ore', 'desert'].includes(res);
    svg.append(texture ? s('image', { x:x-1, y:y-1, width:2, height:2, href:'assets/themes/tabletop/' + res + '.webp' })
      : s('polygon', { points: '0,-1 .866,-.5 .866,.5 0,1 -.866,.5 -.866,-.5', transform: 'translate('+x+' '+y+')', fill: hidden ? '#9ab1bb' : '#e7bb52', stroke: '#fff9', 'stroke-width': .04 }));
  }
  return svg;
}
