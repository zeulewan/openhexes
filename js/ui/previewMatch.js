import { defaultConfig } from '../engine/config.js';
import { createGame } from '../engine/game.js';

// A display-only position on the classic island. Each run follows neighboring
// vertices so the houses stay anchored to the roads at any preview size.
const previewRoutes = [
  { owner: 0, path: [17, 14, 26, 29, 30], houses: [30], city: 14 },
  { owner: 0, path: [44, 45, 46], houses: [45] },
  { owner: 1, path: [38, 39, 41, 42, 31, 32], houses: [39], city: 42 },
  { owner: 1, path: [8, 7, 10], houses: [8] },
  { owner: 2, path: [5, 0, 1, 6, 19], houses: [0, 6] },
  { owner: 2, path: [50, 51, 43], houses: [51] },
  { owner: 3, path: [35, 34, 22, 21, 20], houses: [34], city: 21 },
  { owner: 3, path: [25, 28], houses: [25] },
];

export function previewMatch() {
  const config = defaultConfig();
  config.seed = 1811;
  config.map.shape = 'classic';
  config.rules.randomStart = false;
  const state = createGame(config);
  const { vertices, edges } = state.board;
  for (const { owner, path, houses, city } of previewRoutes) {
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i];
      const edge = vertices[a].edges.find(id => edges[id].a === b || edges[id].b === b);
      state.roads[edge] = owner;
    }
    for (const id of houses) state.buildings[id] = { owner, type: 'settlement' };
    if (city != null) state.buildings[city] = { owner, type: 'city' };
  }
  return state;
}
