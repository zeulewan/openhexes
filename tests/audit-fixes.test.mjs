import assert from 'node:assert/strict';
import test from 'node:test';
import { App, SAVE_KEY } from '../js/app.js';
import { defaultConfig, PLAYER_COLORS } from '../js/engine/config.js';
import { hexagon } from '../js/engine/board.js';
import {
  applyAction, createGame, developmentCardsLeft, legalSetupRoads, legalSetupSettlements,
  playerHandSize, setupFits, victoryCards, viewFor,
} from '../js/engine/game.js';
import { botAct } from '../js/engine/bot.js';
import { decodeMap, encodeMap } from '../js/ui/editor.js';
import { layoutPortBadges, UNIT } from '../js/ui/boardArt.js';
import { storage } from '../js/ui/dom.js';
import { Net } from '../js/net.js';

function config({ players = 4, shape = 'classic', tiles = 12, rounds = 2 } = {}) {
  const cfg = defaultConfig();
  cfg.seed = 1729;
  cfg.rules.randomStart = false;
  cfg.rules.setupRounds = rounds;
  cfg.map.shape = shape;
  cfg.map.size = tiles;
  cfg.players = PLAYER_COLORS.slice(0, players).map((color, i) => ({ name: 'Seat ' + i, kind: 'bot', color }));
  return cfg;
}

function place(state, vertex) {
  const pid = state.current;
  assert.equal(applyAction(state, { type: 'placeSettlement', pid, vid: vertex }).ok, true);
  const eid = legalSetupRoads(state, pid)[0];
  assert.notEqual(eid, undefined);
  assert.equal(applyAction(state, { type: 'placeRoad', pid, eid }).ok, true);
}

test('small maps reject impossible setup and reserve space throughout feasible setup', () => {
  const small = config({ players: 8, shape: 'pangea', rounds: 3 });
  assert.equal(setupFits(createGame(small)), false);
  for (const blindfold of [false, true]) {
    const cfg = config({ players: 6, shape: 'pangea', rounds: 3 });
    cfg.modes.blindfold = blindfold;
    const state = createGame(cfg);
    assert.equal(setupFits(state), true);
    let steps = 0;
    while (state.phase === 'setup') {
      assert.ok(steps++ < 72);
      const pid = state.current;
      if (state.setup.step === 'road') {
        assert.equal(applyAction(state, { type: 'placeRoad', pid, eid: legalSetupRoads(state, pid)[0] }).ok, true);
      } else {
        const candidates = legalSetupSettlements(state, pid);
        assert.ok(candidates.length);
        const vid = candidates.at(-1);
        assert.equal(applyAction(state, { type: 'placeSettlement', pid, vid }).ok, true);
      }
    }
    assert.equal(Object.keys(state.buildings).length, 18);
    assert.equal(Object.keys(state.roads).length, 18);
  }
});

test('all classic docks use equal planks with water between both tips and the upright boat', () => {
  const { board } = createGame(config());
  // Custom maps may provide just the coastal edge, without an explicit normal.
  const signs = layoutPortBadges({ ...board, ports: board.ports.map(({ edge }) => ({ edge })) }, true);
  assert.equal(signs.length, 9);
  signs.forEach(({ x, y, landing }, i) => {
    assert.deepEqual(landing, { width: 18, reach: 36 });
    const { a, b } = board.edges[board.ports[i].edge];
    for (const vertex of [board.vertices[a], board.vertices[b]]) {
      const dx = Math.abs(x - vertex.x), dy = Math.abs(y - vertex.y);
      const distance = Math.hypot(dx, dy);
      assert.ok(Math.abs(distance - Math.hypot(.5, .72)) < 1e-8);
      // Project the larger home boat's 60 × 72 bounding box onto the plank.
      const hull = (30 * dx + 36 * dy) / distance;
      assert.ok(distance * UNIT - landing.reach - hull > 3);
    }
  });
});

test('dense port signs stay inside their own water hex without covering each other', () => {
  const lake = hexagon(1).filter(([q, r]) => q || r).map(([q, r]) => ({ q, r, res: 'wood' }));
  for (const shape of ['star', 'ring', 'kingdoms', 'custom']) {
    const cfg = config({ shape });
    cfg.seed = 1;
    cfg.map.ports = 'many';
    if (shape === 'custom') cfg.map.custom = { tiles: lake };
    const { board } = createGame(cfg);
    const signs = layoutPortBadges(board);
    assert.equal(signs.length, board.ports.length);
    signs.forEach((sign, i) => {
      const port = board.ports[i];
      const apothem = Math.sqrt(3) / 2;
      const dx = Math.abs(sign.x - (port.x + port.nx * (apothem - .62)));
      const dy = Math.abs(sign.y - (port.y + port.ny * (apothem - .62)));
      const width = .36 * sign.scale, height = .22 * sign.scale;
      assert.ok(dx + width < apothem);
      assert.ok((dx + width) / 2 + (dy + height) * apothem < apothem);
      for (const other of signs.slice(0, i)) {
        assert.ok(Math.abs(sign.x - other.x) >= width + .36 * other.scale
          || Math.abs(sign.y - other.y) >= height + .22 * other.scale);
      }
    });
  }
});

test('a rejected move preserves the open trade and the last successful effects', () => {
  const cfg = config();
  cfg.rules.startBonus = 1;
  const state = createGame(cfg);
  while (state.phase === 'setup') assert.equal(applyAction(state, botAct(state, state.current)).ok, true);
  assert.equal(applyAction(state, { type: 'roll', pid: 0 }).ok, true);
  assert.equal(state.phase, 'main');
  assert.equal(applyAction(state, { type: 'proposeTrade', pid: 0, give: { wood: 1 }, get: { brick: 1 }, to: [1] }).ok, true);
  const { trade, fx, actions } = state;
  const occupied = Number(Object.keys(state.roads)[0]);
  assert.equal(applyAction(state, { type: 'build', pid: 0, what: 'road', at: occupied }).ok, false);
  assert.equal(state.trade, trade);
  assert.equal(state.fx, fx);
  assert.equal(state.actions, actions);
  assert.equal(applyAction(state, { type: 'endTurn', pid: 0 }).ok, true);
  assert.equal(state.trade, null);
});

test('legacy map codes round-trip and invalid terrain, coordinates and tokens are rejected', () => {
  const old = { name: 'Côte élancée', tiles: [{ q: 0, r: 0, res: 'wood', num: 6 }, { q: 1, r: 0 }] };
  assert.deepEqual(decodeMap(encodeMap(old)), {
    name: old.name, tiles: [old.tiles[0], { q: 1, r: 0, res: 'random', num: null }],
  });
  for (const tile of [{ q: 0, r: 0, res: 'unknown' }, { q: 6, r: 0 }, { q: 0.5, r: 0 }, { q: 0, r: 0, num: 7 }]) {
    assert.throws(() => decodeMap(encodeMap({ tiles: [tile] })), TypeError);
  }
  assert.throws(() => decodeMap(encodeMap({ tiles: [...old.tiles, old.tiles[0]] })), TypeError);
});

test('each guest receives only their private state and every rematch starts a fresh packet sequence', () => {
  const cfg = config({ shape: 'pangea' });
  cfg.rules.startBonus = 1;
  cfg.map.custom = { tiles: [{ q: 0, r: 0, res: 'ore', num: 8 }] };
  cfg.modes.blindfold = cfg.modes.flipped = cfg.modes.fog = true;
  const state = createGame(cfg);
  place(state, legalSetupSettlements(state, 0)[0]);
  state.players[0].dev.push({ type: 'vp', turn: 0 });
  state.players[1].dev.push({ type: 'knight', turn: 0 });
  state.fx.push({ kind: 'devBought', pid: 0, type: 'vp' }, { kind: 'steal', from: 0, to: 2, res: 'wood' });

  const restore = App.trackSave;
  const previousState = App.state;
  App.trackSave = () => true;
  try {
    const net = new Net();
    const packets = [[], []];
    net.guests = packets.map((list, seat) => ({ seat, connected: true, conn: { open: true, send: m => list.push(structuredClone(m)) } }));
    App.state = state;
    net.broadcastState(state);
    const [[firstInit, first], [secondInit, second]] = packets;
    assert.equal(firstInit.matchId, secondInit.matchId);
    assert.equal('seed' in secondInit.config, false);
    assert.equal('map' in secondInit.config, false);
    assert.equal('rng' in second.state, false);
    assert.equal('devDeck' in second.state, false);
    assert.deepEqual(first.state.blind, state.blind);
    assert.deepEqual(second.state.blind, []);
    assert.equal('res' in second.state.players[0], false);
    assert.equal('dev' in second.state.players[0], false);
    assert.equal(victoryCards(second.state.players[0]), 0);
    assert.equal(playerHandSize(second.state.players[0]), playerHandSize(state.players[0]));
    assert.equal(developmentCardsLeft(second.state), state.devDeck.length);
    assert.deepEqual(second.state.players[1].dev, state.players[1].dev);
    assert.deepEqual(second.state.bank, state.bank);
    assert.equal(second.state.exactBank, true);
    assert.ok(second.state.board.tiles.every(tile => tile.res === null && tile.num === null));
    assert.equal(second.state.board.robber, -1);
    assert.equal(second.state.fx.some(f => f.kind === 'devBought' || (f.kind === 'steal' && 'res' in f)), false);
    assert.deepEqual(viewFor(state, 1).buildings, second.state.buildings);
    net.broadcastState(state);
    assert.equal('tiles' in packets[1].at(-1).state.board, false);

    const next = createGame({ ...cfg, seed: 1943 });
    App.state = next;
    net.broadcastState(next);
    const [rematchInit, rematch] = packets[1].slice(-2);
    assert.notEqual(rematchInit.matchId, secondInit.matchId);
    assert.equal(rematch.matchId, rematchInit.matchId);
    assert.deepEqual(rematchInit.board.edges, next.board.edges);
    assert.ok(rematch.state.board.tiles.length);

    next.phase = 'gameOver';
    next.winner = 0;
    next.players[0].dev.push({ type: 'vp', turn: 1 });
    net.broadcastState(next);
    assert.equal(victoryCards(packets[1].at(-1).state.players[0]), 1);
  } finally {
    App.trackSave = restore;
    App.state = previousState;
  }
});

test('save writes report success and preserve the previous checkpoint when storage fails', () => {
  const saved = new Map();
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  let fail = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: key => saved.get(key) ?? null,
    setItem(key, value) {
      if (fail) throw new Error('Quota exceeded');
      saved.set(key, value);
    },
    removeItem: key => saved.delete(key),
  } });
  try {
    assert.equal(storage(SAVE_KEY, { actions: 1 }), true);
    fail = true;
    assert.equal(storage(SAVE_KEY, { actions: 2 }), false);
    assert.deepEqual(storage(SAVE_KEY), { actions: 1 });
    assert.equal(storage(SAVE_KEY, null), true);
    assert.equal(storage(SAVE_KEY), null);
  } finally {
    if (original) Object.defineProperty(globalThis, 'localStorage', original);
    else delete globalThis.localStorage;
  }
});
