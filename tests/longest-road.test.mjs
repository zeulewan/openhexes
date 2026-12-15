import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultConfig } from '../js/engine/config.js';
import { createGame, applyAction, longestRoadPath, visibleLongestRoad } from '../js/engine/game.js';

function graph(connections) {
  const vertices = [], roads = {};
  const edges = connections.map(([a, b, owner = 0], id) => {
    (vertices[a] ??= { edges: [] }).edges.push(id);
    (vertices[b] ??= { edges: [] }).edges.push(id);
    roads[id] = owner;
    return { a, b };
  });
  return { board: { vertices, edges }, roads, buildings: {} };
}

test('a winning route includes a cycle with a tail, never repeating an edge', () => {
  const state = graph([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 0], [5, 6], [6, 7]]);
  const trail = longestRoadPath(state, 0);
  assert.equal(trail.length, 8);
  assert.equal(new Set(trail).size, 8);
  let at = trail[0] === 7 ? 7 : 5;
  for (const id of trail) {
    const { a, b } = state.board.edges[id];
    assert.ok(a === at || b === at);
    at = a === at ? b : a;
  }
  state.buildings[5] = { owner: 1 };
  assert.equal(longestRoadPath(state, 0).length, 6);
});

test('the route excludes spurs, separate roads and other players, respecting blockers', () => {
  const state = graph([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [2, 6], [7, 8], [8, 9], [5, 7, 1]]);
  state.longestRoad = { owner: 0, len: 5 };
  assert.deepEqual(visibleLongestRoad(state), [0, 1, 2, 3, 4]);
  state.buildings[2] = { owner: 1 };
  assert.equal(longestRoadPath(state, 0).length, 3);
  assert.deepEqual(visibleLongestRoad(state), []);
  state.buildings[2].owner = 0;
  assert.deepEqual(visibleLongestRoad(state), [0, 1, 2, 3, 4]);
  delete state.roads[2];
  assert.deepEqual(visibleLongestRoad(state), []); // a fogged-out edge
  state.roads[2] = 0;
  state.longestRoad = { owner: -1, len: 0 };
  assert.deepEqual(visibleLongestRoad(state), []);
});

test('the awarded road and its displayed path agree when a sixth segment closes a ring', () => {
  const config = defaultConfig();
  config.rules.randomStart = false;
  const state = createGame(config);
  state.phase = 'main';
  Object.assign(state.players[0].res, { wood: 5, brick: 5 });
  const ring = state.board.edges.filter(edge => edge.hexes.includes(0));
  const vertices = state.board.tiles[0].verts;
  const ids = vertices.map((v, i) => {
    const w = vertices[(i + 1) % vertices.length];
    return ring.find(({ a, b }) => (a === v && b === w) || (b === v && a === w)).id;
  });
  state.roads[ids[0]] = 0;
  for (const at of ids.slice(1)) {
    const action = applyAction(state, { type: 'build', what: 'road', pid: 0, at });
    assert.equal(action.ok, true);
    const expected = state.players[0].roadLen;
    const route = visibleLongestRoad(state);
    assert.equal(route.length, expected < 5 ? 0 : expected);
    assert.equal(state.longestRoad.len, route.length);
  }
  assert.deepEqual(new Set(visibleLongestRoad(state)), new Set(ids));
});
