import test from 'node:test';
import assert from 'node:assert/strict';
import { generateBoard, hk, pkey } from '../js/engine/board.js';
import { defaultConfig } from '../js/engine/config.js';
import {
  createGame, applyAction, legalSetupSettlements, legalSetupRoads, legalRoads,
  legalSettlements, longestRoadPath, playableDev, visibleLongestRoad,
} from '../js/engine/game.js';
import {
  addSeaRoutes, isShip, canSetupShip, legalSetupShips, canBuildShip, legalShips,
  canJoinRoutes, canMoveShip, legalShipMoves, movableShips, pirateVictims,
} from '../js/engine/seafaring.js';

function makeBoard(shape = 'classic', seed = 7, size = 27, players = 4) {
  const config = defaultConfig();
  Object.assign(config.map, { shape, size });
  config.modes.seafaring = true;
  config.players.length = players;
  return generateBoard(config, { s: seed });
}

// Rotate one sea hex so the first edge borders land. Consecutive edges
// always share their correspondingly indexed vertex, regardless of edge.a/b.
function game() {
  const config = defaultConfig();
  config.seed = 7;
  config.rules.randomStart = false;
  config.modes.seafaring = true;
  const s = createGame(config);
  Object.assign(s, { phase: 'main', turn: 3 });
  const { board } = s;
  const coast = board.edges.find(e => e.hexes.length === 1);
  const sea = board.sea[coast.seas[0]];
  const start = sea.edges.indexOf(coast.id);
  const rotate = list => [...list.slice(start), ...list.slice(0, start)];
  return { s, sea, e: rotate(sea.edges), v: rotate(sea.verts) };
}

function ship(s, eid, pid = 0, turn = 0) {
  s.roads[eid] = pid;
  s.ships[eid] = turn;
}

function distances(board, starts, allow) {
  const seen = new Map([...starts].map(vid => [vid, 0]));
  for (const [vid, distance] of seen) {
    for (const eid of board.vertices[vid].edges) {
      const edge = board.edges[eid];
      const to = edge.a === vid ? edge.b : edge.a;
      if (allow(edge) && !seen.has(to)) seen.set(to, distance + 1);
    }
  }
  return seen;
}

test('sea graph preserves land IDs, ports and bounds, including when rebuilt', () => {
  for (const shape of ['classic', 'ring', 'islands']) {
    const base = makeBoard(shape);
    const board = addSeaRoutes(structuredClone(base));
    const { sea, edges, vertices, bounds } = board;
    assert.deepEqual(board.tiles, base.tiles);
    assert.deepEqual(board.ports, base.ports);
    assert.deepEqual(bounds, base.bounds);
    assert.equal(board.pirate, -1);
    for (const e of base.edges) assert.deepEqual(edges[e.id], { ...e, seas: edges[e.id].seas });
    for (const v of base.vertices) {
      assert.deepEqual(vertices[v.id].hexes, v.hexes);
      assert.equal(vertices[v.id].port, v.port);
    }
    const all = [...board.tiles, ...sea];
    assert.equal(new Set(all.map(t => hk(t.q, t.r))).size, all.length);
    assert.equal(new Set(vertices.map(pkey)).size, vertices.length);
    assert.equal(new Set(edges.map(e => hk(e.a, e.b))).size, edges.length);
    for (const v of vertices) {
      assert.ok(v.x >= bounds.minX && v.x <= bounds.maxX && v.y >= bounds.minY && v.y <= bounds.maxY);
      assert.equal(v.adj.length, new Set(v.adj).size);
      assert.equal(v.edges.length, v.adj.length);
      assert.ok(v.edges.length <= 3);
    }
    for (const edge of edges) {
      assert.ok(edge.hexes.length + edge.seas.length <= 2);
      if (edge.hexes.length) assert.equal(edge.hexes.length + edge.seas.length, 2);
      else assert.ok(edge.seas.length > 0);
      assert.ok(vertices[edge.a].adj.includes(edge.b) && vertices[edge.b].adj.includes(edge.a));
      assert.ok(vertices[edge.a].edges.includes(edge.id) && vertices[edge.b].edges.includes(edge.id));
    }
    for (const t of sea) {
      assert.equal(t.edges.length, 6);
      assert.equal(t.verts.length, 6);
      t.edges.forEach((eid, i) => {
        const edge = edges[eid];
        assert.ok(edge.seas.includes(t.id));
        assert.deepEqual(new Set([edge.a, edge.b]), new Set([t.verts[i], t.verts[(i + 1) % 6]]));
      });
    }
    assert.deepEqual(addSeaRoutes(makeBoard(shape)), board);
    board.pirate = 0;
    assert.deepEqual(addSeaRoutes(structuredClone(board)), board);
  }
});

test('a fleet can cross between any pair of islands on three- and four-island maps', () => {
  for (const players of [4, 6]) for (const size of [12, 24, 27, 60]) for (const seed of [7, 104, 77001]) {
    const board = addSeaRoutes(makeBoard('islands', seed, size, players));
    const land = new Set(board.vertices.filter(v => v.hexes.length).map(v => v.id));
    const islands = [];
    while (land.size) {
      const island = [...distances(board, [land.values().next().value], e => e.hexes.length).keys()];
      for (const next of island) land.delete(next);
      islands.push(island);
    }
    assert.equal(islands.length, players > 4 ? 4 : 3);
    for (const island of islands) {
      const sail = distances(board, island, e => e.seas.length);
      for (const other of islands) assert.ok(other.some(vid => sail.get(vid) <= 15));
    }
  }
});

test('initial ship starts at the new coastal building only and shares space with roads', () => {
  const { s, sea, e, v } = game();
  s.setup = { lastVid: v[0], blindActive: false };
  s.buildings[v[0]] = { owner: 0, type: 'settlement' };
  s.buildings[v[1]] = { owner: 0, type: 'city' };
  assert.ok(canSetupShip(s, 0, e[0]));
  assert.ok(legalSetupShips(s, 0).includes(e[0]));
  assert.equal(canSetupShip(s, 1, e[0]), false);
  assert.equal(canSetupShip(s, 0, e[1]), false);
  s.roads[e[0]] = 0;
  assert.equal(canSetupShip(s, 0, e[0]), false);
  assert.equal(canBuildShip(s, 0, e[0]), false);
  delete s.roads[e[0]];
  s.board.pirate = sea.id;
  assert.equal(canSetupShip(s, 0, e[0]), false);
  s.board.pirate = -1;
  s.setup.blindActive = true;
  assert.deepEqual(legalSetupShips(s, 0), []);
  s.setup.blindActive = false;
  s.players[0].shipsLeft = 0;
  assert.deepEqual(legalSetupShips(s, 0), []);
  assert.deepEqual(legalShips(s, 0), []);
});

test('coastal transitions require your own building, and ships cannot sail inland', () => {
  const { s, e, v } = game();
  s.roads[e[0]] = 0;
  ship(s, e[1]);
  assert.equal(isShip(s, e[0]), false);
  assert.equal(isShip(s, e[1]), true);
  assert.equal(canJoinRoutes(s, 0, v[1], e[0], e[1]), false);
  assert.equal(canBuildShip(s, 0, e[5]), false);
  assert.equal(canBuildShip(s, 0, e[2]), true);
  assert.equal(canBuildShip(s, 1, e[2]), false);
  assert.ok(legalShips(s, 0).includes(e[2]));
  s.buildings[v[1]] = { owner: 0, type: 'city' };
  assert.equal(canJoinRoutes(s, 0, v[1], e[0], e[1]), true);
  s.buildings[v[2]] = { owner: 1, type: 'settlement' };
  assert.equal(canBuildShip(s, 0, e[2]), false);
  ship(s, e[2]);
  assert.equal(canJoinRoutes(s, 0, v[2], e[1], e[2]), false);
  assert.equal(canJoinRoutes(s, 0, v[2], null, e[2]), true);
  delete s.buildings[v[2]];
  assert.equal(canJoinRoutes(s, 0, v[2], e[1], e[2]), true);
  const inland = s.board.edges.find(x => x.hexes.length === 2);
  s.buildings[inland.a] = { owner: 0, type: 'settlement' };
  assert.equal(canBuildShip(s, 0, inland.id), false);
});

test('relocation detaches the source before testing the destination and uses no spare piece', () => {
  const { s, e, v } = game();
  s.buildings[v[0]] = { owner: 0, type: 'settlement' };
  ship(s, e[0]);
  ship(s, e[1]);
  s.players[0].shipsLeft = 0;
  const before = structuredClone(s);
  assert.equal(canMoveShip(s, 0, e[0], e[5]), false);
  assert.equal(canMoveShip(s, 0, e[1], e[1]), false);
  assert.equal(canMoveShip(s, 0, e[1], e[2]), false);
  assert.equal(canMoveShip(s, 0, e[1], e[5]), true);
  assert.deepEqual(movableShips(s, 0), [e[1]]);
  assert.ok(legalShipMoves(s, 0, e[1]).includes(e[5]));
  assert.deepEqual(s, before);
  s.buildings[v[2]] = { owner: 0, type: 'city' };
  assert.deepEqual(movableShips(s, 0), []);
  delete s.buildings[v[2]];
  for (const eid of legalShipMoves(s, 0, e[1])) s.roads[eid] = 1;
  assert.deepEqual(movableShips(s, 0), []);
});

test('move permission depends on owner, active phase, build turn and prior moves', () => {
  const { s, e, v } = game();
  s.buildings[v[0]] = { owner: 0, type: 'city' };
  ship(s, e[0]);
  assert.ok(canMoveShip(s, 0, e[0], e[5]));
  for (const change of [
    { current: 1 }, { phase: 'roll' }, { phase: 'discard' }, { paused: true },
    { ships: { [e[0]]: s.turn } }, { shipMovedTurn: s.turn }, { ships: {} }, { roads: { [e[0]]: 1 } },
  ]) {
    const state = { ...s, ...change };
    assert.equal(canMoveShip(state, 0, e[0], e[5]), false);
    assert.deepEqual(legalShipMoves(state, 0, e[0]), []);
    assert.deepEqual(movableShips(state, 0), []);
  }
  s.players[0].retired = true;
  assert.deepEqual(movableShips(s, 0), []);
});

test('pirate blocks either side of travel and targets distinct adjacent ship owners only', () => {
  const { s, e, v, sea } = game();
  s.buildings[v[0]] = { owner: 0, type: 'settlement' };
  ship(s, e[0]);
  assert.ok(canMoveShip(s, 0, e[0], e[5]));
  s.board.pirate = s.board.edges[e[5]].seas.find(id => id !== sea.id);
  assert.ok(Number.isInteger(s.board.pirate));
  assert.equal(canBuildShip(s, 0, e[5]), false);
  assert.equal(canMoveShip(s, 0, e[0], e[5]), false);
  s.board.pirate = sea.id;
  assert.deepEqual(movableShips(s, 0), []);
  ship(s, e[1], 1);
  ship(s, e[2], 1);
  ship(s, e[3], 2);
  s.roads[e[5]] = 3;
  assert.deepEqual(new Set(pirateVictims(s, 0, sea.id)), new Set([1, 2]));
  assert.deepEqual(new Set(pirateVictims(s, 1, sea.id)), new Set([0, 2]));
  s.players[2].retired = true;
  assert.deepEqual(pirateVictims(s, 0, sea.id), [1]);
  assert.deepEqual(pirateVictims(s, 0, -1), []);
});

test('old saves and malformed edge identifiers cannot activate sea actions', () => {
  const { s, e, v } = game();
  s.buildings[v[0]] = { owner: 0, type: 'city' };
  s.setup = { lastVid: v[0] };
  ship(s, e[0]);
  for (const id of [null, undefined, String(e[5]), -1, NaN, 2.5, s.board.edges.length, 'constructor']) {
    assert.equal(canBuildShip(s, 0, id), false);
    assert.equal(canSetupShip(s, 0, id), false);
    assert.equal(canMoveShip(s, 0, e[0], id), false);
  }
  delete s.ships;
  delete s.config.modes.seafaring;
  assert.equal(isShip(s, e[0]), false);
  assert.deepEqual(legalSetupShips(s, 0), []);
  assert.deepEqual(legalShips(s, 0), []);
  assert.deepEqual(movableShips(s, 0), []);
  assert.equal(canJoinRoutes(s, 0, v[1], e[0], e[1]), true);
});

function play(s, action) {
  assert.deepEqual(applyAction(s, { pid: s.current, ...action }), { ok: true });
}

test('setup, moving, buying and resuming on Archipelago preserve inventories and turn limits', () => {
  const c = defaultConfig();
  c.seed = 104;
  c.players.length = 2;
  c.map.shape = 'islands';
  c.modes.seafaring = true;
  Object.assign(c.rules, { setupRounds: 1, randomStart: false, startBonus: 1, robberGrace: 3 });
  let s = createGame(c);
  const openings = legalSetupSettlements(s, 0);
  assert.ok(openings.every(v => s.board.vertices[v].hexes.length));
  const coast = openings.find(v => s.board.vertices[v].edges.some(e => !s.board.edges[e].hexes.length));
  play(s, { type: 'placeSettlement', vid: coast });
  const from = legalSetupShips(s, 0).find(e => !s.board.edges[e].hexes.length);
  assert.ok(!legalSetupRoads(s, 0).includes(from));
  play(s, { type: 'placeShip', eid: from });
  assert.equal(s.ships[from], 0);
  assert.equal(s.players[0].shipsLeft, 14);
  assert.equal(s.players[0].roadsLeft, c.rules.maxRoads);
  play(s, { type: 'placeSettlement', vid: legalSetupSettlements(s, 1).at(-1) });
  play(s, { type: 'placeRoad', eid: legalSetupRoads(s, 1)[0] });
  play(s, { type: 'roll' });
  assert.equal(s.current, 0);
  const to = legalShipMoves(s, 0, from)[0];
  const resources = { ...s.players[0].res }, bank = { ...s.bank };
  play(s, { type: 'moveShip', from, to });
  assert.equal(s.roads[from], undefined);
  assert.equal(s.ships[from], undefined);
  assert.equal(s.roads[to], 0);
  assert.equal(s.ships[to], s.turn);
  assert.deepEqual(s.players[0].res, resources);
  assert.equal(s.players[0].shipsLeft, 14);
  play(s, { type: 'build', what: 'ship', at: from });
  assert.equal(s.players[0].shipsLeft, 13);
  assert.deepEqual(s.players[0].res, { ...resources, wood: resources.wood - 1, sheep: resources.sheep - 1 });
  assert.deepEqual(s.bank, { ...bank, wood: bank.wood + 1, sheep: bank.sheep + 1 });
  assert.ok(legalRoads(s, 0).every(e => s.board.edges[e].hexes.length));
  assert.ok(legalSettlements(s, 0).every(v => s.board.vertices[v].hexes.length));
  s = JSON.parse(JSON.stringify(s));
  assert.equal(s.shipMovedTurn, s.turn);
  assert.deepEqual(movableShips(s, 0), []);
  const before = structuredClone(s);
  assert.equal(applyAction(s, { type: 'moveShip', pid: 0, from, to: legalShips(s, 0)[0] }).ok, false);
  assert.deepEqual(s, before);
  for (let i = 0; i < 2; i++) {
    play(s, { type: 'endTurn' });
    play(s, { type: 'roll' });
  }
  assert.ok(movableShips(s, 0).includes(from));
});

test('ship construction rejects a missing resource, a landlocked edge or a disabled mode without spending', () => {
  const { s, e, v } = game();
  s.buildings[v[0]] = { owner: 0, type: 'settlement' };
  const p = s.players[0];
  const inland = s.board.edges.find(x => x.hexes.length === 2);
  s.buildings[inland.a] = { owner: 0, type: 'settlement' };
  for (const [wood, sheep, at] of [[1, 0, e[0]], [0, 1, e[0]], [1, 1, inland.id]]) {
    Object.assign(p.res, { wood, sheep });
    const before = structuredClone(s);
    assert.equal(applyAction(s, { type: 'build', what: 'ship', pid: 0, at }).ok, false);
    assert.deepEqual(s, before);
  }
  const classic = createGame(defaultConfig());
  classic.phase = 'main';
  classic.buildings[v[0]] = { owner: classic.current, type: 'settlement' };
  Object.assign(classic.players[classic.current].res, { wood: 1, sheep: 1 });
  const before = structuredClone(classic);
  assert.equal(applyAction(classic, { type: 'build', what: 'ship', pid: classic.current, at: e[0] }).ok, false);
  assert.deepEqual(classic, before);
});

test('free route card supports two ships without roads left, a single ship, or a mixed pair', () => {
  for (const [roads, ships, choices] of [[0, 2, ['ship', 'ship']], [0, 1, ['ship']], [1, 1, ['road', 'ship']]]) {
    const { s, e, v } = game();
    const p = s.players[0];
    s.buildings[v[0]] = { owner: 0, type: 'settlement' };
    Object.assign(p, { roadsLeft: roads, shipsLeft: ships });
    p.dev.push({ type: 'roadBuilding', turn: 0 });
    const resources = { ...p.res };
    assert.deepEqual(playableDev(s, 0), ['roadBuilding']);
    play(s, { type: 'playDev', card: 'roadBuilding' });
    assert.equal(s.freeRoads, choices.length);
    choices.forEach((what, i) => {
      assert.equal(s.phase, 'roadBuilding');
      play(s, { type: 'build', what, at: i === 0 ? e[0] : e[5] });
    });
    assert.equal(s.phase, 'main');
    assert.equal(s.freeRoads, 0);
    assert.equal(p.roadsLeft, 0);
    assert.equal(p.shipsLeft, 0);
    assert.deepEqual(p.res, resources);
    assert.deepEqual(movableShips(s, 0), []);
  }
});

test('mixed route award requires a transfer building and is lost after moving away', () => {
  const { s, e, v } = game();
  s.roads[e[0]] = 0;
  for (const eid of e.slice(1, 4)) ship(s, eid);
  assert.equal(longestRoadPath(s, 0).length, 3);
  s.buildings[v[1]] = { owner: 1, type: 'city' };
  assert.equal(longestRoadPath(s, 0).length, 3);
  s.buildings[v[1]].owner = 0;
  assert.equal(longestRoadPath(s, 0).length, 4);
  Object.assign(s.players[0].res, { wood: 1, sheep: 1 });
  play(s, { type: 'build', what: 'ship', at: e[4] });
  assert.deepEqual(s.longestRoad, { owner: 0, len: 5 });
  assert.deepEqual(new Set(visibleLongestRoad(s)), new Set(e.slice(0, 5)));
  const far = s.board.edges.find(x => x.hexes.length === 1 && !v.includes(x.a) && !v.includes(x.b));
  s.buildings[far.a] = { owner: 0, type: 'city' };
  s.turn += s.players.length;
  play(s, { type: 'moveShip', from: e[4], to: far.id });
  assert.equal(s.players[0].roadLen, 4);
  assert.equal(s.longestRoad.owner, -1);
  assert.deepEqual(visibleLongestRoad(s), []);
});
