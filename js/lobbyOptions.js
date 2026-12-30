// The guest lobby describes the rules, without the seed, hidden tiles, custom map or saved player data.
import { SHAPES } from './engine/board.js';
import { MODES, turnTimerSeconds, discardTimerSeconds } from './engine/config.js';
import { DEV_DECKS } from './engine/constants.js';
import { t } from './i18n.js';

export function publicLobbyOptions(config) {
  const { map, modes, rules } = config;
  return {
    shape: map.shape,
    size: map.shape === 'custom' ? map.custom?.tiles?.length : SHAPES[map.shape]?.random ? map.size : undefined,
    resources: map.resources, numbers: map.numbers, deserts: map.deserts, gold: map.gold, ports: map.ports,
    modes: MODES.filter(mode => mode.get(config)).map(mode => mode.id),
    chaosEvery: modes.chaosEvery, chaosWhat: modes.chaosWhat,
    target: rules.vpTarget, placements: rules.setupRounds, randomStart: rules.randomStart, timer: turnTimerSeconds(config),
    ...(rules.discardTimerSeconds != null ? { discardTimer: discardTimerSeconds(config) } : {}),
    handLimit: rules.handLimit, startBonus: rules.startBonus, robberGrace: rules.robberGrace, devDeck: rules.devDeck,
    roads: rules.maxRoads, settlements: rules.maxSettlements, cities: rules.maxCities,
  };
}

export function shuffleLabel(what, every) {
  const kind = what === 'resources' ? t('Resources') : what === 'numbers' ? t('Numbers') : t('Both');
  return kind + ' · ' + (every === 1 ? t('Every round') : t('Every {n} rounds', { n: every }));
}

// Translate at the receiving end so the guest can use a different language from the host.
export function lobbyRows(options) {
  if (!options || !Array.isArray(options.modes)) return [];
  const o = options;
  const modes = MODES.filter(mode => o.modes.includes(mode.id)).map(mode =>
    mode.id === 'chaos' ? t(mode.name) + ' (' + shuffleLabel(o.chaosWhat, o.chaosEvery) + ')' : t(mode.name));
  const map = t(SHAPES[o.shape]?.name ?? 'Custom') + (o.size ? ' · ' + t('{n} hexes', { n:o.size }) : '');
  const ports = { none:t('None'), few:t('Few'), normal:t('Normal'), many:t('Many') };
  const rows = [
    [t('Map'), map],
    [t('Points to win'), o.target],
    [t('Turn timer'), o.timer ? t('{n} s', { n:o.timer }) : t('Off')],
    ...(o.discardTimer == null ? [] : [[t('Discard timer'), o.discardTimer ? t('{n} s', { n:o.discardTimer }) : t('Off')]]),
    [t('Game modes'), modes.join(', ') || t('None')],
    [t('Starting placements'), o.placements],
    [t('First player'), o.randomStart ? t('At random') : t('First in the list')],
    [t('Hand limit at 7'), o.handLimit],
    [t('Starting bonus (of each resource)'), o.startBonus],
    [t('Rounds without robber'), o.robberGrace],
    [t('Development deck'), t(DEV_DECKS[o.devDeck]?.name)],
    [t('Roads per player'), o.roads],
    [t('Settlements per player'), o.settlements],
    [t('Cities per player'), o.cities],
    [t('Resources'), o.resources === 'chaos' ? t('Chaotic') : t('Balanced')],
    [t('Numbers'), o.numbers === 'random' ? t('Fully random') : t('No 6/8 next to each other')],
    [t('Deserts'), o.deserts === 'auto' ? t('Automatic') : o.deserts],
    [t('Gold tiles 💰'), o.gold],
    [t('Harbors'), ports[o.ports]],
  ];
  return rows.map(([label, value]) => ({ label, value: String(value ?? '–') }));
}
