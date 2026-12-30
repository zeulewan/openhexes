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
    modes: { flipped: false, blindfold: false, fog: false, hiddenNumbers: false, events: false, chaosEvery: 0, chaosWhat: 'both', privacy: 'auto' },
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
];

export const PRESETS = [
  { id: 'classic', icon: '🏝️', name: 'Classic', desc: 'The usual rules.', apply: () => {} },
  { id: 'blind', icon: '🙈', name: 'Blindfold', desc: 'Board face down during initial placement.', apply: c => { c.modes.flipped = true; } },
  { id: 'fog', icon: '🌑', name: 'Fog of war', desc: 'Your own vision, everything dark around.', apply: c => { c.modes.fog = true; c.map.shape = 'big'; } },
  { id: 'explorer', icon: '🧭', name: 'Explorers', desc: 'Fog of war on an archipelago.', apply: c => { c.modes.fog = true; c.map.shape = 'islands'; c.map.size = 27; } },
  { id: 'paranoia', icon: '😱', name: 'Paranoia', desc: 'Blindfold + fog + secret houses.', apply: c => { c.modes.flipped = true; c.modes.fog = true; c.modes.blindfold = true; } },
  { id: 'chaos', icon: '🌀', name: 'Total chaos', desc: 'Events, living land, chaotic resources and gold.', apply: c => { c.modes.events = true; c.modes.chaosEvery = 3; c.map.resources = 'chaos'; c.map.gold = 2; c.map.shape = 'pangea'; } },
  { id: 'speed', icon: '⚡', name: 'Quick', desc: 'First to 7 points, double production and a starting bonus.', apply: c => { c.rules.vpTarget = 7; c.rules.productionMult = 2; c.rules.startBonus = 1; } },
  { id: 'war', icon: '⚔️', name: 'War', desc: 'Knight-heavy deck and a merciless robber.', apply: c => { c.rules.devDeck = 'war'; c.rules.startBonus = 1; } },
];
