import assert from 'node:assert/strict';
import test from 'node:test';
import { hexagon } from '../js/engine/board.js';
import { defaultConfig } from '../js/engine/config.js';
import { applyAction, createGame, legalRoads, playableDev, roadBuildingError, setupError, viewFor } from '../js/engine/game.js';

function config(rules = {}) {
  const c = defaultConfig();
  c.seed = 173;
  Object.assign(c.rules, { randomStart: false }, rules);
  return c;
}

test('balanced dice use every ordered pair before reshuffling, even across a saved game', () => {
  let state = createGame(config({ diceMode: 'balanced', noRobber: true }));
  state.phase = 'roll';
  for (let cycle = 0; cycle < 2; cycle++) {
    const rolls = new Set();
    for (let i = 0; i < 36; i++) {
      if (i === 31) state = JSON.parse(JSON.stringify(state));
      assert.ok(applyAction(state, { type: 'roll', pid: state.current }).ok);
      assert.equal(state.diceDeck.length, 35 - i);
      rolls.add(state.dice.join(','));
      assert.ok(applyAction(state, { type: 'endTurn', pid: state.current }).ok);
    }
    assert.equal(rolls.size, 36);
    assert.deepEqual(state.stats.rolls.slice(2), [1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1].map(n => n * (cycle + 1)));
  }
});

function roadGame() {
  const state = createGame(config());
  state.phase = 'main';
  state.turn = 1;
  state.buildings[0] = { owner: 0, type: 'settlement' };
  state.players[0].dev.push({ type: 'roadBuilding', turn: 0 });
  return state;
}

const roadCard = { type: 'playDev', card: 'roadBuilding', pid: 0 };

test('blocked Road Building preserves the hand, turn, trade and effects', () => {
  for (const exhausted of [true, false]) {
    const state = roadGame();
    state.config.modes.fog = true;
    state.trade = { id: 1, from: 0, to: [1], responses: { 1: null } };
    state.fx = [{ kind: 'dice', dice: [1, 2] }];
    if (exhausted) state.players[0].roadsLeft = 0;
    else for (const edge of state.board.vertices[0].edges) state.roads[edge] = 1;
    const before = structuredClone(state);
    const reason = roadBuildingError(viewFor(state, 0), 0);
    assert.equal(reason.t, exhausted ? 'You have no roads left.' : 'You have nowhere to build a road.');
    assert.deepEqual(playableDev(state, 0), []);
    assert.deepEqual(applyAction(state, roadCard), { ok: false, error: reason });
    assert.deepEqual(state, before);
  }
});

test('Road Building still grants one or two free roads when available', () => {
  for (const n of [1, 2]) {
    const state = roadGame();
    state.players[0].roadsLeft = n;
    assert.deepEqual(playableDev(state, 0), ['roadBuilding']);
    assert.ok(applyAction(state, roadCard).ok);
    assert.equal(state.freeRoads, n);
    for (let i = 0; i < n; i++) {
      assert.equal(state.phase, 'roadBuilding');
      assert.ok(applyAction(state, { type: 'build', what: 'road', at: legalRoads(state, 0)[0], pid: 0 }).ok);
    }
    assert.equal(state.phase, 'main');
    assert.equal(state.players[0].dev.length, 0);
    assert.equal(state.players[0].roadsLeft, 0);
    assert.equal(state.freeRoads, 0);
    assert.ok(state.devPlayed);
  }
});

test('point limits account for pieces, awards and expansion cards', () => {
  const c = config({ devDeck: 'none', vpTarget: 20 });
  assert.equal(setupError(createGame(c)).p.max, 15);
  c.rules.vpTarget = 15;
  assert.equal(setupError(createGame(c)), null);
  Object.assign(c.rules, { devDeck: 'war', maxSettlements: 3, maxCities: 2, vpTarget: 15 });
  assert.equal(setupError(createGame(c)).p.max, 14);
  c.players.push(...c.players.slice(1));
  assert.equal(setupError(createGame(c)), null);
});

test('small maps reserve other seats and all-desert maps require a source of resources', () => {
  const c = config({ devDeck: 'none', vpTarget: 13 });
  const tiles = hexagon(1).map(([q, r]) => ({ q, r, res: 'wood' }));
  Object.assign(c.map, { shape: 'custom', custom: { tiles } });
  assert.equal(setupError(createGame(c)).p.max, 12);
  c.rules.vpTarget = 10;
  assert.equal(setupError(createGame(c)), null);
  tiles.forEach(tile => { tile.res = 'desert'; });
  assert.equal(setupError(createGame(c)).p.max, 2);
  c.modes.events = true;
  assert.equal(setupError(createGame(c)), null);
});
