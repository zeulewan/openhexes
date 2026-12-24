import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultConfig } from '../js/engine/config.js';
import {
  applyAction, createGame, legalSetupRoads, legalSetupSettlements, victoryPoints,
} from '../js/engine/game.js';
import { islandPoints, markIslands, recordHomeIslands } from '../js/engine/seafaring.js';

function game(shape, seats = 2, seafaring = true, rounds = 1) {
  const c = defaultConfig();
  c.seed = 1234;
  c.map.shape = shape;
  c.players = Array.from({ length: seats }, (_, i) => c.players[i % c.players.length]);
  c.modes.seafaring = seafaring;
  Object.assign(c.rules, { randomStart: false, setupRounds: rounds, startBonus: 4, robberGrace: 3 });
  return createGame(c);
}

function play(s, type, fields = {}) {
  assert.deepEqual(applyAction(s, { pid: s.current, type, ...fields }), { ok: true });
}

test('island labels span land edges only, even where one ship can bridge two islands', () => {
  for (const shape of ['homeWaters', 'tradeWinds']) for (const seats of [2, 4, 6, 8]) {
    const { board } = game(shape, seats);
    const { vertices, edges } = board;
    const land = vertices.filter(v => v.hexes.length);
    const count = shape === 'homeWaters' ? 5 : seats <= 4 ? 4 : 6;
    assert.equal(new Set(land.map(v => v.island)).size, count);
    assert.ok(land.every(v => Number.isInteger(v.island)));
    assert.ok(vertices.filter(v => !v.hexes.length).every(v => v.island == null));
    assert.ok(edges.filter(e => e.hexes.length).every(e => vertices[e.a].island === vertices[e.b].island));
    assert.ok(edges.some(e => !e.hexes.length && vertices[e.a].island != null && vertices[e.b].island != null &&
      vertices[e.a].island !== vertices[e.b].island));
    if (shape === 'homeWaters') assert.ok(land.every(v => !!v.offshore === (v.island !== 0)));
    const snapshot = structuredClone(board);
    markIslands(board);
    assert.deepEqual(board, snapshot);
  }
});

test('sailing, settling, upgrading and resuming award just one first landing bonus', () => {
  const s = game('homeWaters');
  const { vertices, edges } = s.board;
  const crossing = edges.find(e => !e.hexes.length && vertices[e.a].island === 0 && vertices[e.b].offshore);
  const coast = edges.find(e => e.hexes.length && e.seas.length && (e.a === crossing.b || e.b === crossing.b));
  const site = coast.a === crossing.b ? coast.b : coast.a;
  play(s, 'placeSettlement', { vid: crossing.a });
  play(s, 'placeShip', { eid: crossing.id });
  assert.equal(islandPoints(s, 0), 0);
  play(s, 'placeSettlement', { vid: legalSetupSettlements(s, 1).at(-1) });
  play(s, 'placeRoad', { eid: legalSetupRoads(s, 1)[0] });
  assert.deepEqual(s.players.map(p => p.homeIslands), [[0], [0]]);
  play(s, 'roll');
  play(s, 'build', { what: 'ship', at: coast.id });
  assert.equal(islandPoints(s, 0), 0);
  assert.equal(victoryPoints(s, 0), 1);
  play(s, 'build', { what: 'settlement', at: site });
  assert.equal(islandPoints(s, 0), 2);
  assert.equal(victoryPoints(s, 0, false), 4);
  assert.equal(islandPoints(s, 1), 0);
  const restored = JSON.parse(JSON.stringify(s));
  play(restored, 'build', { what: 'city', at: site });
  assert.equal(islandPoints(restored, 0), 2);
  assert.equal(victoryPoints(restored, 0), 5);
  recordHomeIslands(restored);
  assert.deepEqual(restored.players[0].homeIslands, [0]);
});

test('Trade Winds uses each player’s own starting islands and counts occupied islands once', () => {
  const s = game('tradeWinds', 2, true, 2);
  for (const island of [0, 2, 2, 1]) {
    const vid = legalSetupSettlements(s, s.current).find(v => s.board.vertices[v].island === island);
    play(s, 'placeSettlement', { vid });
    assert.equal(islandPoints(s, s.current), 0);
    play(s, 'placeRoad', { eid: legalSetupRoads(s, s.current)[0] });
  }
  assert.equal(s.phase, 'roll');
  assert.deepEqual(s.players.map(p => p.homeIslands), [[0, 1], [2]]);
  play(s, 'roll');
  function settle(pid, island, type = 'settlement') {
    const vertex = s.board.vertices.find(v => v.island === island && !s.buildings[v.id] &&
      v.adj.every(id => !s.buildings[id]));
    assert.ok(vertex);
    s.buildings[vertex.id] = { type, owner: pid };
  }
  settle(0, 2);
  assert.equal(islandPoints({ ...s, phase: 'setup' }, 0), 0);
  assert.equal(islandPoints(s, 0), 2);
  settle(0, 2, 'city');
  settle(0, 1);
  assert.equal(islandPoints(s, 0), 2);
  settle(0, 3);
  settle(1, 3);
  assert.equal(islandPoints(s, 0), 4);
  assert.equal(islandPoints(s, 1), 2);
  settle(1, 0);
  assert.equal(islandPoints(s, 1), 4);
  assert.equal(victoryPoints(s, 1, false), 8);
  s.phase = 'gameOver';
  assert.equal(islandPoints(s, 0), 4);
});

test('ordinary maps, disabled seafaring and saves missing starting islands keep base scoring', () => {
  for (const s of [game('classic'), game('islands'), game('tradeWinds', 2, false)]) {
    assert.ok(s.board.vertices.every(v => v.island == null));
    recordHomeIslands(s);
    assert.equal(s.players[0].homeIslands, undefined);
    s.phase = 'main';
    s.buildings[0] = { type: 'settlement', owner: 0 };
    assert.equal(islandPoints(s, 0), 0);
    assert.equal(victoryPoints(s, 0), 1);
  }
  const old = game('homeWaters');
  old.phase = 'main';
  old.buildings[0] = { type: 'city', owner: 0 };
  assert.equal(islandPoints(old, 0), 0);
});
