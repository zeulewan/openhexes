import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConfig, MODES } from '../js/engine/config.js';
import {
  applyAction, createGame, legalSetupRoads, legalSetupSettlements, viewFor,
} from '../js/engine/game.js';

function start(modes = {}, shape = 'classic') {
  const config = defaultConfig();
  config.seed = 104;
  config.map.shape = shape;
  config.players.length = 2;
  Object.assign(config.rules, { randomStart: false, setupRounds: 1, robberGrace: 3, startBonus: 1 });
  Object.assign(config.modes, { seafaring: true, discovery: true }, modes);
  return createGame(config);
}

function play(s, type, args = {}) {
  assert.deepEqual(applyAction(s, { pid: s.current, type, ...args }), { ok: true });
}

function coast(s) {
  return new Set(s.board.edges.flatMap(e => e.seas?.length ? e.hexes : []));
}

function visibility(s, ids, terrain, numbers = terrain) {
  for (const id of ids) {
    const tile = s.board.tiles[id];
    assert.equal(tile.revealed, terrain, 'terrain of tile ' + id);
    assert.equal(tile.numRevealed, numbers, 'number of tile ' + id);
  }
}

// Find a real setup site from which either coastal edge touches a different
// unexplored hex. This lets the same piece discover a new tile after moving.
function opening(s) {
  const { edges, vertices } = s.board;
  const shore = coast(s);
  for (const vid of legalSetupSettlements(s, 0)) {
    const home = vertices[vid];
    const routes = [];
    for (const eid of home.edges) {
      const edge = edges[eid];
      if (!edge.seas.length || !edge.hexes.length) continue;
      const end = vertices[edge.a === vid ? edge.b : edge.a];
      const tile = end.hexes.find(id => shore.has(id) && !home.hexes.includes(id));
      if (tile != null) routes.push({ eid, tile });
    }
    if (routes.length === 2 && routes[0].tile !== routes[1].tile)
      return { home, left: routes[0], right: routes[1] };
  }
  assert.fail('No coastal opening found');
}

function finishSetup(s, home) {
  const distance = id => {
    const v = s.board.vertices[id];
    return Math.hypot(v.x - home.x, v.y - home.y);
  };
  const far = legalSetupSettlements(s, 1).sort((a, b) => distance(b) - distance(a))[0];
  play(s, 'placeSettlement', { vid: far });
  play(s, 'placeRoad', { eid: legalSetupRoads(s, 1)[0] });
  assert.equal(s.phase, 'roll');
}

test('discovery opts into sailing and turning sailing off also disables discovery', () => {
  const config = defaultConfig();
  const sailing = MODES.find(m => m.id === 'seafaring');
  const discovery = MODES.find(m => m.id === 'discovery');
  assert.equal(discovery.get(config), false);
  discovery.set(config, true);
  assert.equal(sailing.get(config), true);
  assert.equal(discovery.get(config), true);
  sailing.set(config, false);
  assert.equal(discovery.get(config), false);
  sailing.set(config, true);
  assert.equal(discovery.get(config), false);
});

test('discovery hides every coastline while preserving the seeded terrain and inland numbers', () => {
  for (const shape of ['classic', 'ring', 'islands']) {
    const s = start({}, shape);
    const regular = start({ discovery: false }, shape);
    const shore = coast(s);
    assert.ok(shore.size);
    for (const tile of s.board.tiles) {
      const other = regular.board.tiles[tile.id];
      assert.equal(tile.res, other.res);
      assert.equal(tile.num, other.num);
      visibility(regular, [tile.id], true);
      visibility(s, [tile.id], !shore.has(tile.id));
    }
  }
  const standard = start({ seafaring: false });
  visibility(standard, standard.board.tiles.map(t => t.id), true);
});

test('setup buildings and both types of route immediately reveal only the land they touch', () => {
  for (const type of ['placeRoad', 'placeShip']) {
    const s = start();
    const { home, left, right } = opening(s);
    play(s, 'placeSettlement', { vid: home.id });
    visibility(s, home.hexes, true);
    visibility(s, [left.tile, right.tile], false);
    play(s, type, { eid: left.eid });
    visibility(viewFor(s, 1), [left.tile], true);
    assert.deepEqual(s.fx.filter(f => f.kind === 'revealTile').map(f => f.tile), [left.tile]);
    visibility(s, [...coast(s)].filter(id => !home.hexes.includes(id) && id !== left.tile), false);
  }
});

test('moving discovers new land and permanently keeps previous discoveries through a save', () => {
  const s = start();
  const { home, left, right } = opening(s);
  play(s, 'placeSettlement', { vid: home.id });
  play(s, 'placeShip', { eid: left.eid });
  finishSetup(s, home);
  play(s, 'roll');
  visibility(s, [right.tile], false);
  const move = { from: left.eid, to: right.eid };
  assert.equal(applyAction(s, { type: 'moveShip', pid: 1, ...move }).ok, false);
  visibility(s, [right.tile], false);
  play(s, 'moveShip', move);
  assert.deepEqual(s.fx.filter(f => f.kind === 'revealTile').map(f => f.tile), [right.tile]);
  assert.equal(s.roads[left.eid], undefined);
  const restored = JSON.parse(JSON.stringify(s));
  for (const pid of [0, 1]) visibility(viewFor(restored, pid), [left.tile, right.tile], true);
});

test('paid ship and road construction both reveal the far end after setup', () => {
  for (const what of ['ship', 'road']) {
    const s = start();
    const { home, left, right } = opening(s);
    play(s, 'placeSettlement', { vid: home.id });
    play(s, 'placeRoad', { eid: left.eid });
    finishSetup(s, home);
    play(s, 'roll');
    visibility(s, [right.tile], false);
    play(s, 'build', { what, at: right.eid });
    visibility(viewFor(s, 1), [right.tile], true);
  }
});

test('face-down setup reveals touched coasts at the flip and preserves secret inland numbers', () => {
  for (const hiddenNumbers of [false, true]) {
    const s = start({ flipped: true, hiddenNumbers });
    const { home, left, right } = opening(s);
    play(s, 'placeSettlement', { vid: home.id });
    play(s, 'placeShip', { eid: left.eid });
    visibility(s, s.board.tiles.map(t => t.id), false);
    finishSetup(s, home);
    visibility(s, [...home.hexes, left.tile], true);
    visibility(s, [right.tile], false);
    const shore = coast(s);
    const inland = s.board.tiles.filter(t => !shore.has(t.id)).map(t => t.id);
    assert.ok(inland.length);
    visibility(s, inland, true, !hiddenNumbers);
  }
});

test('secret road placement conceals the far tile until the road is accepted', () => {
  const s = start({ blindfold: true });
  const { home, left, right } = opening(s);
  play(s, 'placeSettlement', { vid: home.id });
  play(s, 'placeRoad', { eid: left.eid });
  visibility(s, [...home.hexes, left.tile], false);
  finishSetup(s, home);
  visibility(s, [...home.hexes, left.tile], true);
  visibility(s, [right.tile], false);
});

test('personal fog still limits a distant player after a shared discovery', () => {
  const s = start({ fog: true });
  const { home, left } = opening(s);
  play(s, 'placeSettlement', { vid: home.id });
  play(s, 'placeShip', { eid: left.eid });
  finishSetup(s, home);
  visibility(s, [...home.hexes, left.tile], true);
  visibility(viewFor(s, 0), home.hexes, true);
  visibility(viewFor(s, 1), [...home.hexes, left.tile], false);
  visibility(s, [...home.hexes, left.tile], true);
});
