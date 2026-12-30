import { RES } from './constants.js';
import { newSeed } from './rng.js';

export const PLAYER_COLORS = ['#e53935', '#1e88e5', '#ff9800', '#f5f5f5', '#43a047', '#8e24aa', '#00acc1', '#795548'];
export const BOT_NAMES = ['Woodcutter', 'Sir Brick', 'The Banker', 'Wheatley', 'Woolly', 'Mineralman', 'Claykeeper', 'Pickpocket'];
export const TURN_TIMER_OPTIONS = [0, ...Array.from({ length: 34 }, (_, i) => 15 + i * 5)];

export const DISCARD_TIMER_OPTIONS = [0, 10, 15, 20, 30, 45, 60, 90, 120];

// Missing on legacy saves and rooms created before clocks were supported.
export function discardTimerSeconds(config) {
  const seconds = config?.rules?.discardTimerSeconds;
  return DISCARD_TIMER_OPTIONS.includes(seconds) ? seconds : 0;
}

// Sample individual cards without replacement, leaving validation and actual
// transfers to the normal discard action. Never send an unsubmitted hand.
export function randomDiscard(player, count, random = Math.random) {
  const chosen = Object.fromEntries(RES.map(r => [r, 0]));
  let total = RES.reduce((n, r) => n + (player.res[r] || 0), 0);
  for (let i = 0; i < count && total > 0; i++, total--) {
    let index = Math.floor(random() * total);
    for (const r of RES) {
      index -= (player.res[r] || 0) - chosen[r];
      if (index < 0) { chosen[r]++; break; }
    }
  }
  return chosen;
}

export function turnTimerSeconds(config) {
  const seconds = config?.rules?.turnTimerSeconds;
  return TURN_TIMER_OPTIONS.includes(seconds) ? seconds : 0;
}

export function defaultConfig() {
  return {
    seed: newSeed(),
    players: [
      { name: 'You', kind: 'human', color: PLAYER_COLORS[0] },
      { name: BOT_NAMES[0], kind: 'bot', level: 'normal', color: PLAYER_COLORS[1] },
      { name: BOT_NAMES[1], kind: 'bot', level: 'normal', color: PLAYER_COLORS[2] },
      { name: BOT_NAMES[2], kind: 'bot', level: 'normal', color: PLAYER_COLORS[3] },
    ],
    map: { shape: 'classic', size: 24, resources: 'balanced', numbers: 'balanced', deserts: 'auto', gold: 0, ports: 'normal', custom: null },
    rules: {
      vpTarget: 10, handLimit: 7, setupRounds: 2, setupCity: false, friendlyRobber: false, robberGrace: 0,
      startBonus: 0, productionMult: 1, devDeck: 'normal', diceMode: 'random',
      maxRoads: 15, maxSettlements: 5, maxCities: 4, randomStart: true, noRobber: false, turnTimerSeconds: 0,
      outOfTurnBank: false, preRollCards: true,
    },
    modes: { flipped: false, blindfold: false, fog: false, hiddenNumbers: false, events: false, chaosEvery: 0, chaosWhat: 'both', privacy: 'auto', seafaring: false, discovery: false },
  };
}

// Toggleable game modes shown in the lobby. `apply` receives the config.
export const MODES = [
  { id: 'flipped', icon: '🙈', name: 'Blindfold: board face down', flagship: true, desc: 'All tiles are face down. You place your houses blind (others do see them) and when placement ends the whole board flips over.', get: c => c.modes.flipped, set: (c, v) => (c.modes.flipped = v) },
  { id: 'fog', icon: '🌑', name: 'Fog of war', flagship: true, desc: "All dark: you only see around your houses, and half a hex to each side of your roads. If you build where someone you can't see already is, your piece slides to the nearest free spot.", get: c => c.modes.fog, set: (c, v) => (c.modes.fog = v) },
  { id: 'blindfold', icon: '🤫', name: 'Secret houses', desc: 'Nobody sees where the others put their starting houses until the reveal. If two collide, whoever came later relocates.', get: c => c.modes.blindfold, set: (c, v) => (c.modes.blindfold = v) },
  { id: 'hiddenNumbers', icon: '❓', name: 'Secret numbers', desc: 'You see the resources, but numbers are revealed when you build next to them.', get: c => c.modes.hiddenNumbers, set: (c, v) => (c.modes.hiddenNumbers = v) },
  { id: 'events', icon: '🎲', name: 'Round events', desc: 'Every round brings an event: drought, earthquake, black market, storm, plague...', get: c => c.modes.events, set: (c, v) => (c.modes.events = v) },
  { id: 'chaos', icon: '🌀', name: 'Living land', desc: 'Shuffle numbers, resources or both at the interval you choose.', get: c => c.modes.chaosEvery > 0, set: (c, v) => (c.modes.chaosEvery = v ? c.modes.chaosEvery || 3 : 0) },
  { id: 'balancedDice', icon: '🃏', name: 'Balanced dice', desc: 'Dice come from a deck of 36 cards: the odds play out exactly.', get: c => c.rules.diceMode === 'balanced', set: (c, v) => (c.rules.diceMode = v ? 'balanced' : 'random') },
  { id: 'friendlyRobber', icon: '😇', name: 'Friendly robber', desc: "The robber can't target players with 2 points or fewer.", get: c => c.rules.friendlyRobber, set: (c, v) => (c.rules.friendlyRobber = v) },
  { id: 'noRobber', icon: '🚫', name: 'No robber', desc: 'Rolling a 7 only forces discards. Nobody steals.', get: c => c.rules.noRobber, set: (c, v) => (c.rules.noRobber = v) },
  { id: 'outOfTurnBank', icon: '🏦', name: 'Bank trades outside your turn', desc: "Allow bank trades during another player's build phase when no offer is open.", get: c => !!c.rules.outOfTurnBank, set: (c, v) => (c.rules.outOfTurnBank = v) },
  { id: 'setupCity', icon: '🏰', name: 'Starting city', desc: 'Your second starting placement is a city right away.', get: c => c.rules.setupCity, set: (c, v) => (c.rules.setupCity = v) },
  { id: 'doubleProd', icon: '⚡', name: 'Turbo', desc: 'All production is doubled. Explosive games.', get: c => c.rules.productionMult > 1, set: (c, v) => (c.rules.productionMult = v ? 2 : 1) },
  { id: 'seafaring', icon: '⛵', name: 'Seafaring', desc: 'Build ships between islands. Connect roads to ships at your settlements and move one open ship per turn.',
    get: c => !!c.modes.seafaring, set: (c, v) => { c.modes.seafaring = v; if (!v) c.modes.discovery = false; } },
  { id: 'discovery', icon: '🗺️', name: 'Uncharted shores', desc: 'Reveal coastal tiles for everyone when a ship, road or building reaches them. Enables Seafaring.',
    get: c => !!c.modes.discovery, set: (c, v) => { c.modes.discovery = v; if (v) c.modes.seafaring = true; } },
];

export function automaticMap(count, seafaring) {
  return seafaring ? 'homeWaters' : count > 6 ? 'big' : count > 4 ? 'extended' : 'classic';
}

const voyageDefaults = {
  homeWaters: { vpTarget: 14, gold: 2, deserts: 'auto', ports: 'few' },
  tradeWinds: { vpTarget: 13, gold: 0, deserts: 0, ports: 'few' },
};
const standard = { vpTarget: 10, gold: 0, deserts: 'auto', ports: 'normal' };

// Change scenario defaults with the map, retaining custom settings.
export function selectMap(c, shape, custom = null) {
  const from = voyageDefaults[c.map.shape] ?? standard;
  const to = voyageDefaults[shape] ?? standard;
  if (c.rules.vpTarget === from.vpTarget) c.rules.vpTarget = to.vpTarget;
  for (const key of ['gold', 'deserts', 'ports']) if (c.map[key] === from[key]) c.map[key] = to[key];
  c.map.shape = shape;
  c.map.custom = custom;
}

export const PRESETS = [
  { id: 'classic', icon: '🏝️', name: 'Classic', desc: 'The usual rules.', apply: () => {} },
  { id: 'blind', icon: '🙈', name: 'Blindfold', desc: 'Board face down during initial placement.', apply: c => { c.modes.flipped = true; } },
  { id: 'fog', icon: '🌑', name: 'Fog of war', desc: 'Your own vision, everything dark around.', apply: c => { c.modes.fog = true; c.map.shape = 'big'; } },
  { id: 'explorer', icon: '🧭', name: 'Explorers', desc: 'Fog of war on an archipelago.', apply: c => { c.modes.fog = true; c.map.shape = 'islands'; c.map.size = 27; } },
  { id: 'seafaring', icon: '⛵', name: 'Seafaring', desc: 'Sail between islands and settle new shores.', apply: c => { c.modes.seafaring = true; selectMap(c, 'homeWaters'); } },
  { id: 'paranoia', icon: '😱', name: 'Paranoia', desc: 'Blindfold + fog + secret houses.', apply: c => { c.modes.flipped = true; c.modes.fog = true; c.modes.blindfold = true; } },
  { id: 'chaos', icon: '🌀', name: 'Total chaos', desc: 'Events, living land, chaotic resources and gold.', apply: c => { c.modes.events = true; c.modes.chaosEvery = 3; c.map.resources = 'chaos'; c.map.gold = 2; c.map.shape = 'pangea'; } },
  { id: 'speed', icon: '⚡', name: 'Quick', desc: 'First to 7 points, double production and a starting bonus.', apply: c => { c.rules.vpTarget = 7; c.rules.productionMult = 2; c.rules.startBonus = 1; } },
  { id: 'war', icon: '⚔️', name: 'War', desc: 'Knight-heavy deck and a merciless robber.', apply: c => { c.rules.devDeck = 'war'; c.rules.startBonus = 1; } },
];
