import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConfig } from '../js/engine/config.js';
import { applyAction, createGame, legalRoads, legalShips, playableDev } from '../js/engine/game.js';

function match(seafaring = false) {
  const config = defaultConfig();
  config.seed = 405;
  config.players.forEach(p => { p.kind = 'human'; });
  config.modes.seafaring = seafaring;
  Object.assign(config.rules, { randomStart: false, diceMode: 'balanced' });
  const s = createGame(config);
  Object.assign(s, { phase: 'roll', turn: 5, round: 2, diceDeck: [[3, 3]] });
  return s;
}

function play(s, type, fields = {}) {
  assert.deepEqual(applyAction(s, { type, pid: 0, ...fields }), { ok: true });
}

const older = type => ({ type, turn: 1 });
const roadCard = { card: 'roadBuilding' };

test('pre-roll choices respect card age, turn ownership and older hosts', () => {
  const s = match();
  s.buildings[0] = { type: 'settlement', owner: 0 };
  const cards = ['knight', 'monopoly', 'roadBuilding', 'yearOfPlenty'];
  s.players[0].dev = [...cards.map(older), older('vp')];
  s.players[1].dev = [older('monopoly')];
  assert.deepEqual(playableDev(s, 0), cards);
  assert.deepEqual(playableDev(s, 1), []);
  s.players[0].dev[1].turn = s.turn;
  assert.ok(!playableDev(s, 0).includes('monopoly'));
  delete s.config.rules.preRollCards;
  assert.deepEqual(playableDev(s, 0), ['knight']);
  assert.equal(applyAction(s, { type: 'playDev', pid: 0, ...roadCard }).ok, false);
  play(s, 'roll');
  assert.ok(playableDev(s, 0).includes('roadBuilding'));
});

test('pre-roll Monopoly takes every matching card and still consumes the one play for the turn', () => {
  const s = match();
  s.players[0].dev = [older('monopoly'), older('yearOfPlenty')];
  Object.assign(s.players[1].res, { ore: 2, wood: 1 });
  s.players[2].res.ore = 3;
  s.bank.ore -= 5;
  s.bank.wood--;
  play(s, 'playDev', { card: 'monopoly', res: 'ore' });
  assert.equal(s.phase, 'roll');
  assert.deepEqual(s.players.map(p => p.res.ore), [5, 0, 0, 0]);
  assert.equal(s.players[1].res.wood, 1);
  play(s, 'roll');
  assert.deepEqual(playableDev(s, 0), []);
  assert.equal(applyAction(s, { type: 'playDev', pid: 0, card: 'yearOfPlenty', res: ['ore', 'ore'] }).ok, false);
});

test('resources taken before rolling count toward discards on seven', () => {
  const s = match();
  s.players[0].dev = [older('yearOfPlenty')];
  s.players[0].res.ore = 6;
  s.bank.ore -= 6;
  s.diceDeck = [[4, 3]];
  play(s, 'playDev', { card: 'yearOfPlenty', res: ['ore', 'ore'] });
  assert.equal(s.players[0].res.ore, 8);
  play(s, 'roll');
  assert.equal(s.phase, 'discard');
  assert.equal(s.pendingDiscards[0], 4);
});

test('free routes return to the original phase when spent or finished, including after a save', () => {
  for (const sailing of [false, true]) for (const phase of ['roll', 'main']) for (const finish of [true, false]) {
    const s = match(sailing);
    s.phase = phase;
    const coast = s.board.edges.find(e => e.hexes.length === 1 && (!sailing || e.seas.length));
    s.buildings[coast.a] = { type: 'settlement', owner: 0 };
    s.players[0].dev = [older('roadBuilding')];
    play(s, 'playDev', roadCard);
    play(s, 'build', sailing ? { what: 'ship', at: legalShips(s, 0)[0] } : { what: 'road', at: legalRoads(s, 0)[0] });
    const saved = JSON.parse(JSON.stringify(s));
    assert.equal(saved.phase, 'roadBuilding');
    if (finish) play(saved, 'endRoadBuilding');
    else play(saved, 'build', { what: 'road', at: legalRoads(saved, 0)[0] });
    assert.equal(saved.phase, phase);
    assert.equal(saved.freeRoads, 0);
    assert.equal(saved.roadReturn, undefined);
    if (phase === 'roll') {
      assert.equal(applyAction(saved, { type: 'endTurn', pid: 0 }).ok, false);
      play(saved, 'roll');
    }
    assert.equal(saved.phase, 'main');
  }
});

test('a pre-roll route that exhausts legal edges still requires the roll', () => {
  const s = match();
  const edge = s.board.edges[0];
  s.buildings[edge.a] = { type: 'settlement', owner: 0 };
  for (const v of [edge.a, edge.b]) {
    for (const eid of s.board.vertices[v].edges) if (eid !== edge.id) s.roads[eid] = 1;
  }
  s.players[0].dev = [older('roadBuilding')];
  play(s, 'playDev', roadCard);
  assert.equal(s.freeRoads, 2);
  play(s, 'build', { what: 'road', at: edge.id });
  assert.equal(s.phase, 'roll');
  assert.equal(s.freeRoads, 0);
});

test('a pre-roll route shares the countdown and times out into a single roll', async ({ mock }) => {
  globalThis.localStorage = { getItem: () => null };
  const { App } = await import('../js/app.js');
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_800_000_000_000 });
  const s = match();
  s.config.rules.turnTimerSeconds = 60;
  s.players[0].dev = [older('roadBuilding')];
  s.buildings[0] = { type: 'settlement', owner: 0 };
  const app = { ...App, state: s, screen: 'game', saveGame: () => true };
  app.changed();
  const deadline = s.turnClock.deadline;
  mock.timers.tick(6_000);
  assert.equal(app.dispatch({ type: 'playDev', pid: 0, ...roadCard }), true);
  assert.equal(app.dispatch({ type: 'build', pid: 0, what: 'road', at: legalRoads(s, 0)[0] }), true);
  assert.equal(s.turnClock.deadline, deadline);
  mock.timers.tick(3_999);
  assert.equal(s.phase, 'roadBuilding');
  mock.timers.tick(1);
  assert.equal(s.freeRoads, 0);
  assert.equal(s.phase, 'main');
  assert.equal(s.rollLog.length, 1);
  assert.equal(app.turnTimeRemaining(), 60_000);
  assert.equal(Object.keys(s.roads).length, 1);
});

test('production logs only resources actually handed out during a shortage', () => {
  for (const multiple of [false, true]) {
    const s = match();
    const tile = s.board.tiles.find(t => t.num === 6);
    s.buildings[tile.verts[0]] = { owner: 0, type: 'city' };
    if (multiple) s.buildings[tile.verts[3]] = { owner: 1, type: 'settlement' };
    s.players[2].res[tile.res] = s.bank[tile.res] - 1;
    s.bank[tile.res] = 1;
    play(s, 'roll');
    const entries = s.log.map(e => e.msg).filter(m => typeof m === 'string' && m.startsWith('📦 '));
    assert.deepEqual(entries, multiple ? [] : [`📦 @0 1:${tile.res}:`]);
    assert.equal(s.players[0].res[tile.res], multiple ? 0 : 1);
  }
});

test('a rematch upgrades the lobby rules while a resumed 1.0 match keeps its original settings', () => {
  const resumed = match();
  delete resumed.config.rules.preRollCards;
  resumed.players[0].dev = [older('monopoly'), older('knight')];
  const fresh = createGame(resumed.config);
  fresh.turn = 5;
  fresh.phase = 'roll';
  fresh.players[0].dev = structuredClone(resumed.players[0].dev);
  assert.deepEqual(playableDev(resumed, 0), ['knight']);
  assert.deepEqual(playableDev(fresh, 0), ['monopoly', 'knight']);
});
