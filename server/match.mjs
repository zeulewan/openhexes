// Server-only boundary around the shared rules engine. All state is JSON data:
// restore it after hibernation and schedule just the next action via deadline().
import { SHAPES } from '../js/engine/board.js';
import { botAct } from '../js/engine/bot.js';
import {
  defaultConfig, DISCARD_TIMER_OPTIONS, discardTimerSeconds, PLAYER_COLORS, randomDiscard, TURN_TIMER_OPTIONS,
} from '../js/engine/config.js';
import { DEV_DECKS, RES } from '../js/engine/constants.js';
import { readCustomMap } from '../js/engine/customMap.js';
import { syncDiscardClock } from '../js/engine/discardTimer.js';
import { FLAG_W, FLAG_H, isGrid } from '../js/engine/flags.js';
import {
  applyAction, createGame, legalSetupRoads, legalSetupSettlements, pendingActors, setupError,
} from '../js/engine/game.js';
import { guestState } from '../js/roomView.js';

const BOT_DELAY = 550;
const record = v => !!v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype;
const only = (obj, keys) => record(obj) && Object.keys(obj).every(k => keys.includes(k));
const range = (min, max) => n => Number.isSafeInteger(n) && min <= n && n <= max;
const oneOf = (...values) => v => values.includes(v);
const bool = v => typeof v === 'boolean';

function check(ok, message = 'Invalid action.') {
  if (!ok) throw new Error(message);
}

function validFlag(flag) {
  if (typeof flag !== 'string' || flag.length >= 60000) return false;
  if (isGrid(flag)) return true;
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(flag)) return false;
  let png;
  try { png = atob(flag.slice(22)); } catch { return false; }
  if (png.length < 45 || !png.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')) return false;
  const header = new DataView(Uint8Array.from(png.slice(16, 24), c => c.charCodeAt(0)).buffer);
  return header.getUint32(0) === FLAG_W && header.getUint32(4) === FLAG_H;
}

export function validateIdentity(input) {
  const message = 'Invalid player profile.';
  check(record(input), message);
  const { name, flag = null, color = PLAYER_COLORS[0] } = input;
  check(typeof name === 'string' && name.trim() && name.length <= 64 && Array.from(name).length <= 32 &&
    !/[\p{Cc}\p{Cs}]/u.test(name), message);
  check(typeof color === 'string' && /^#[a-f0-9]{6}$/i.test(color), message);
  check(flag === null || validFlag(flag), message);
  return { name: name.trim(), flag, color };
}

const mapOptions = {
  shape: oneOf(...Object.keys(SHAPES)), size: range(12, 60), resources: oneOf('balanced', 'chaos'),
  numbers: oneOf('balanced', 'random'), deserts: oneOf('auto', 0, 1, 2, 3), gold: range(0, 4),
  ports: oneOf('none', 'few', 'normal', 'many'), custom: v => v === null || record(v),
};
const ruleOptions = {
  vpTarget: range(4, 20), handLimit: range(4, 15), setupRounds: range(1, 3), setupCity: bool,
  friendlyRobber: bool, robberGrace: range(0, 5), startBonus: range(0, 3), productionMult: oneOf(1, 2),
  devDeck: oneOf(...Object.keys(DEV_DECKS)), diceMode: oneOf('random', 'balanced'),
  maxRoads: range(8, 25), maxSettlements: range(3, 9), maxCities: range(2, 8),
  randomStart: bool, noRobber: bool, turnTimerSeconds: oneOf(...TURN_TIMER_OPTIONS),
  discardTimerSeconds: oneOf(...DISCARD_TIMER_OPTIONS), outOfTurnBank: bool, preRollCards: oneOf(true),
};
const modeOptions = {
  flipped: bool, blindfold: bool, fog: bool, hiddenNumbers: bool, events: bool, chaosEvery: range(0, 12),
  chaosWhat: oneOf('numbers', 'resources', 'both'), privacy: oneOf('auto', 'on', 'off'),
  seafaring: bool, discovery: bool,
};

function options(input = {}, defaults, schema) {
  check(only(input, Object.keys(schema)) && Object.entries(input).every(([k, v]) => schema[k](v)),
    'Invalid game options.');
  return { ...defaults, ...input };
}

// A lobby has one host and open remote seats. The room itself assigns those
// seats to authenticated members before creating a match.
export function validateConfig(input, { seated = false } = {}) {
  const message = 'Invalid game settings.';
  check(only(input, ['players', 'map', 'rules', 'modes', 'seed']), message);
  check(input.seed === undefined || range(0, 0xffffffff)(input.seed), message);
  check(Array.isArray(input.players) && range(2, PLAYER_COLORS.length)(input.players.length), message);
  const players = input.players.map((p, index) => {
    check(only(p, ['name', 'color', 'kind', 'flag', 'level', 'remote']), message);
    const { kind, level = 'normal', remote = false } = p;
    check(index === 0 ? kind === 'human' : kind === 'bot' || kind === (seated ? 'human' : 'remote'), message);
    check(oneOf('easy', 'normal', 'hard')(level) && bool(remote) &&
      (!remote || (seated && index > 0 && kind === 'human')), message);
    const identity = validateIdentity({ color: PLAYER_COLORS[index], ...p });
    return { ...identity, kind, level, ...(remote ? { remote } : {}) };
  });
  const defaults = defaultConfig();
  const map = options(input.map, defaults.map, mapOptions);
  if (map.custom) {
    map.custom = readCustomMap(map.custom);
    check(map.custom.tiles.length >= 3, 'Invalid custom map.');
  }
  check(map.shape !== 'custom' || map.custom !== null, 'Invalid custom map.');
  const rules = options(input.rules, defaults.rules, ruleOptions);
  const modes = options(input.modes, defaults.modes, modeOptions);
  check(modes.seafaring || (!modes.discovery && !SHAPES[map.shape].seafaring), message);
  // The browser's lobby preview seed never determines a live board or roll.
  return { players, map, rules, modes };
}

const randomWord = () => crypto.getRandomValues(new Uint32Array(1))[0];

// The local engine uses one 32-bit seed for reproducible simulations. Use
// fresh randomness per swap so seeing part of a deck cannot reveal its order.
function privateShuffle(deck) {
  const words = crypto.getRandomValues(new Uint32Array(deck.length));
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(words[i] * (i + 1) / 2 ** 32);
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
}

export function createMatch(input, now = Date.now()) {
  const config = validateConfig(input, { seated: true });
  const state = createGame({ ...config, seed: randomWord() });
  delete state.config.seed;
  const error = setupError(state);
  if (error) throw new Error(error.t.replace('{max}', error.p?.max));
  privateShuffle(state.devDeck);
  state.rng.s = randomWord();
  schedule(state, now);
  return state;
}

function isSeat(state, seat) {
  return range(0, state.players.length - 1)(seat);
}

export function project(state, seat) {
  check(seat === -1 || isSeat(state, seat), 'Invalid seat.');
  return guestState(state, seat);
}

// Never dispatch an arbitrary property into the engine's handler table.
// In particular retirePlayer and setController belong to the room, not a player.
const fields = {
  placeSettlement: ['vid'], placeRoad: ['eid'], placeShip: ['eid'], roll: ['power'], discard: ['res'],
  moveShip: ['from', 'to'], movePirate: ['tile', 'victim'], chooseGold: ['res'],
  cancelKnight: [], moveRobber: ['tile', 'victim'], build: ['what', 'at'],
  endRoadBuilding: [], buyDev: [], playDev: ['card', 'res'], endTurn: [],
  bankTrade: ['give', 'get', 'turn'], proposeTrade: ['give', 'get', 'to'],
  counterTrade: ['give', 'get', 'tradeId'], respondTrade: ['tradeId', 'accept', 'counterId'],
  confirmTrade: ['tradeId', 'with', 'counterId'], cancelTrade: ['tradeId'],
};

function playerAction(state, seat, a) {
  check(record(a) && typeof a.type === 'string' && Object.hasOwn(fields, a.type));
  const allowed = fields[a.type];
  check(only(a, ['type', 'pid', ...allowed]) && (!Object.hasOwn(a, 'pid') || a.pid === seat));
  const vertex = range(0, state.board.vertices.length - 1);
  const edge = range(0, state.board.edges.length - 1);
  const cards = obj => only(obj, RES) && Object.values(obj).every(range(0, state.bankTotal));
  const other = n => isSeat(state, n) && n !== seat && !state.players[n].retired;
  if (allowed.includes('tradeId')) check(state.trade && state.trade.id === a.tradeId, 'Offer expired.');
  if (a.counterId != null) check(Number.isSafeInteger(a.counterId) && a.counterId > 0);
  switch (a.type) {
    case 'placeSettlement': check(vertex(a.vid)); break;
    case 'placeRoad': check(edge(a.eid)); break;
    case 'placeShip': check(state.ships && edge(a.eid)); break;
    case 'moveShip': check(state.ships && edge(a.from) && edge(a.to) && a.from !== a.to); break;
    case 'chooseGold': check(state.ships && RES.includes(a.res)); break;
    case 'movePirate':
      check(state.ships && range(-1, state.board.sea.length - 1)(a.tile) &&
        (a.victim == null || (a.tile !== -1 && other(a.victim))));
      break;
    case 'roll': check(a.power === undefined || (Number.isFinite(a.power) && a.power >= 0 && a.power <= 1)); break;
    case 'discard': check(cards(a.res)); break;
    case 'moveRobber':
      check(range(0, state.board.tiles.length - 1)(a.tile) && (a.victim == null || other(a.victim)));
      break;
    case 'build':
      if (a.what === 'ship') check(state.ships && edge(a.at));
      else check(oneOf('road', 'settlement', 'city')(a.what) && (a.what === 'road' ? edge : vertex)(a.at));
      break;
    case 'playDev':
      if (a.card === 'monopoly') check(RES.includes(a.res));
      else if (a.card === 'yearOfPlenty') check(Array.isArray(a.res) && a.res.length === 2 && a.res.every(r => RES.includes(r)));
      else check(oneOf('knight', 'roadBuilding')(a.card) && a.res === undefined);
      break;
    case 'bankTrade':
      check(RES.includes(a.give) && RES.includes(a.get) && (a.turn === undefined || a.turn === state.turn));
      break;
    case 'proposeTrade': case 'counterTrade':
      check(cards(a.give) && cards(a.get));
      if (a.to !== undefined) check(Array.isArray(a.to) && a.to.length > 0 && a.to.length < state.players.length &&
        a.to.every(other) && new Set(a.to).size === a.to.length);
      break;
    case 'respondTrade': check(bool(a.accept)); break;
    case 'confirmTrade': check(other(a.with)); break;
  }
  return { ...a, pid: seat };
}

function apply(state, action) {
  // Separate random streams for each action, including robber draws.
  const newDeck = action.type === 'roll' && state.config.rules.diceMode === 'balanced' && !state.diceDeck.length;
  const previous = state.rng.s;
  state.rng.s = randomWord();
  const result = applyAction(state, action);
  if (!result.ok) {
    state.rng.s = previous;
    throw new Error('That move is not allowed.');
  }
  if (newDeck) privateShuffle(state.diceDeck);
}

export function act(state, seat, action, now = Date.now()) {
  check(isSeat(state, seat) && state.players[seat].kind === 'human' && !state.players[seat].retired &&
    !state.paused && state.phase !== 'gameOver', 'Cannot act now.');
  check(!(state.turnClock?.deadline <= now), 'The turn timer ran out.');
  check(!(state.discardClock?.deadline <= now), 'The discard timer ran out.');
  apply(state, playerAction(state, seat, action));
  schedule(state, now);
  return true;
}

export function setController(state, seat, kind, now = Date.now()) {
  check(isSeat(state, seat) && oneOf('human', 'bot', 'retired')(kind), 'Invalid seat.');
  if (state.players[seat].kind === kind && !state.players[seat].retired) return false;
  // The engine closes an offer on the proposer's next non-trade move.
  // A reconnect or controller swap isn't a move by that player.
  const offer = state.trade;
  apply(state, { type: kind === 'retired' ? 'retirePlayer' : 'setController', pid: seat, kind });
  if (kind !== 'retired' && offer && state.phase !== 'gameOver') state.trade = offer;
  schedule(state, now);
  return true;
}

export function setPaused(state, paused, now = Date.now()) {
  check(bool(paused) && state.phase !== 'gameOver');
  if (!!state.paused === paused) return false;
  state.paused = paused;
  state.fx = [];
  schedule(state, now);
  return true;
}

export function setTimer(state, seconds, now = Date.now()) {
  check(ruleOptions.turnTimerSeconds(seconds) && state.phase !== 'gameOver', 'Invalid timer.');
  if (state.config.rules.turnTimerSeconds === seconds) return false;
  state.config.rules.turnTimerSeconds = seconds;
  state.fx = [];
  schedule(state, now);
  return true;
}

export function setDiscardTimer(state, seconds, now = Date.now()) {
  check(ruleOptions.discardTimerSeconds(seconds) && state.phase !== 'gameOver', 'Invalid timer.');
  check(!(state.discardClock?.deadline <= now), 'The discard timer ran out.');
  if (discardTimerSeconds(state.config) === seconds) return false;
  state.config.rules.discardTimerSeconds = seconds;
  state.fx = [];
  schedule(state, now);
  return true;
}

function clockScope(s) {
  if (s.phase === 'setup') return 'setup:' + (+s.setup.fixing) + ':' + s.setup.idx + ':' + s.current;
  const preRoll = s.phase === 'roll' || (s.phase === 'robber' && s.robberReturn === 'roll') ||
    (s.phase === 'roadBuilding' && s.roadReturn === 'roll');
  return (preRoll ? 'roll:' : 'turn:') + s.turn + ':' + s.current;
}

function schedule(s, now) {
  syncDiscardClock(s, now);
  const duration = s.config.rules.turnTimerSeconds;
  if (!duration || s.phase === 'gameOver') delete s.turnClock;
  else {
    const scope = clockScope(s);
    const seconds = scope.startsWith('roll:') ? 10 : duration;
    if (s.turnClock?.scope !== scope || s.turnClock.seconds !== seconds) {
      s.turnClock = { scope, seconds, deadline: now + seconds * 1000 };
    }
    const clock = s.turnClock;
    if (s.paused || s.phase === 'discard' || s.phase === 'gold') {
      clock.heldMs ??= Math.max(0, clock.deadline - now);
      delete clock.deadline;
    } else if (clock.heldMs != null) {
      clock.deadline = now + clock.heldMs;
      delete clock.heldMs;
    }
  }
  // A bot may be waiting indefinitely for a human to answer a trade.
  // Schedule the next alarm only for a bot that can act.
  const ready = pid => s.players[pid].kind === 'bot' && (s.trade?.from !== pid || !!botAct(s, pid));
  if (!s.paused && pendingActors(s).some(ready)) s.botAt ??= now + BOT_DELAY;
  else delete s.botAt;
}

export function deadline(s) {
  if (s.paused || s.phase === 'gameOver') return null;
  const clock = s.discardClock?.deadline ?? s.turnClock?.deadline;
  if (clock == null) return s.botAt ?? null;
  return s.botAt == null ? clock : Math.min(clock, s.botAt);
}

function timeout(s) {
  const pid = s.current;
  if (s.phase === 'robber' && s.pendingKnight && s.robberReturn === 'roll') apply(s, { type: 'cancelKnight', pid });
  if (s.phase === 'roadBuilding' && s.roadReturn === 'roll') apply(s, { type: 'endRoadBuilding', pid });
  if (s.phase === 'roll') return { type: 'roll', pid };
  if (s.phase === 'main') return { type: 'endTurn', pid };
  if (s.phase === 'roadBuilding') return { type: 'endRoadBuilding', pid };
  const preferred = botAct(s, pid);
  if (s.phase !== 'setup') return preferred;
  if (s.setup.step === 'road') {
    if (preferred?.type === 'placeShip') return preferred;
    const legal = legalSetupRoads(s, pid);
    return { type: 'placeRoad', pid, eid: legal.includes(preferred?.eid) ? preferred.eid : legal[0] };
  }
  const legal = legalSetupSettlements(s, pid);
  return { type: 'placeSettlement', pid, vid: legal.includes(preferred?.vid) ? preferred.vid : legal[0] };
}

export function advance(s, now = Date.now()) {
  const due = deadline(s);
  if (due == null || now < due) return false;
  delete s.botAt;
  if (s.discardClock?.deadline <= now) {
    // Commit all pending seats in one room revision. The engine clears effects
    // on each action, so collect them for the usual seat-specific projection.
    const effects = [];
    for (const pid of pendingActors(s)) {
      const res = randomDiscard(s.players[pid], s.pendingDiscards[pid], () => randomWord() / 2 ** 32);
      apply(s, { type: 'discard', pid, res });
      effects.push(...s.fx);
    }
    s.fx = effects;
    schedule(s, now);
    return true;
  }
  let action;
  if (s.turnClock?.deadline <= now) action = timeout(s);
  else {
    for (const pid of pendingActors(s)) {
      if (s.players[pid].kind !== 'bot') continue;
      action = botAct(s, pid);
      if (action) break;
    }
    if (!action) {
      s.fx = [];
      return true;
    }
  }
  check(action, 'No available move.');
  apply(s, action);
  schedule(s, now);
  return true;
}
