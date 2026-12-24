// Pure rules engine. The whole game is one JSON-serializable state object that is
// mutated only through applyAction(). No DOM access here: it runs in Node for tests.
import { RES, COSTS, DEV_DECKS, EVENTS, TILE_INFO, DEV_INFO } from './constants.js';
import { randInt, shuffle, pick } from './rng.js';
import { generateBoard, SHAPES } from './board.js';
import {
  addSeaRoutes, canBuildShip, canMoveShip, canSetupShip, canJoinRoutes, isShip,
  markIslands, recordHomeIslands, islandPoints, pirateVictims as nearbyShips,
} from './seafaring.js';
export { legalSetupShips, legalShips, movableShips, legalShipMoves } from './seafaring.js';

export const zeroRes = () => ({ wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0 });
export const handSize = h => RES.reduce((a, r) => a + (h[r] || 0), 0);
export const playerHandSize = p => p.handCount ?? handSize(p.res);
export const developmentCardsLeft = s => s.devRemaining ?? s.devDeck.length;
export const resourceStock = players => players.length > 6 ? 30 : players.length > 4 ? 24 : 19;
export const victoryCards = p => p.victoryCardCount ?? p.dev?.filter(c => c.type === 'vp').length ?? 0;
export const canAfford = (h, cost) => Object.entries(cost).every(([r, n]) => (h[r] || 0) >= n);
const resName = r => `:${r}:`;

// History and errors carry a template and values so each client can translate them.
const msg = (t, p) => ({ t, p });

class GameError extends Error {
  constructor(m) {
    super(typeof m === 'string' ? m : m.t);
    this.m = m;
  }
}
class Blocked extends Error {}
const fail = m => {
  throw new GameError(m);
};

function log(s, msg, pid = -1) {
  s.log.push({ turn: s.turn, pid, msg });
  if (s.log.length > 400) s.log.splice(0, s.log.length - 400);
}

function buildDevDeck(config, n, rng) {
  const d = DEV_DECKS[config.rules.devDeck] || DEV_DECKS.normal;
  const extra = n > 6 ? 2 : n > 4 ? 1 : 0; // 5-6 and 7-8 player expansions
  const deck = [];
  const add = (type, k) => { for (let i = 0; i < k; i++) deck.push(type); };
  add('knight', d.knight + (d.knight ? 6 * extra : 0));
  add('vp', d.vp + (d.vp && extra > 1 ? 1 : 0));
  add('roadBuilding', d.roadBuilding + (d.roadBuilding ? extra : 0));
  add('yearOfPlenty', d.yearOfPlenty + (d.yearOfPlenty ? extra : 0));
  add('monopoly', d.monopoly + (d.monopoly ? extra : 0));
  return shuffle(rng, deck);
}

export function createGame(configIn) {
  const config = JSON.parse(JSON.stringify(configIn));
  const R = config.rules, M = config.modes;
  // A new match uses the updated rules even when its lobby came from a 1.0 save.
  // Resumed matches and older hosts keep their original rules.
  R.preRollCards ??= true;
  const rng = { s: (config.seed >>> 0) || 12345 };
  const n = config.players.length;
  const board = generateBoard(config, rng);
  if (M.seafaring) addSeaRoutes(board);
  if (M.seafaring && SHAPES[config.map.shape]?.seafaring) {
    markIslands(board);
    if (!R.noRobber) {
      const water = board.sea.find(t => t.edges.every(id => !board.edges[id].hexes.length));
      board.pirate = water?.id ?? board.sea.at(-1).id;
      if (board.robber < 0) board.robber = board.tiles.find(t => t.num === 12 && t.res !== 'gold')?.id ?? 0;
    }
  }
  const bankEach = resourceStock(config.players);
  const s = {
    v: 1,
    config,
    rng,
    board,
    players: config.players.map((p, i) => ({
      id: i, name: p.name, color: p.color, kind: p.kind, level: p.level || 'normal', flag: p.flag || null, remote: !!p.remote, retired: false,
      res: zeroRes(), dev: [], knights: 0, roadLen: 0,
      roadsLeft: R.maxRoads, settlementsLeft: R.maxSettlements, citiesLeft: R.maxCities,
      ...(M.seafaring && { shipsLeft: 15 }),
      stats: { gained: 0, stolen: 0, lost: 0 },
    })),
    buildings: {},
    roads: {},
    ...(M.seafaring && { ships: {}, shipMovedTurn: -1 }),
    blind: [],
    bank: Object.fromEntries(RES.map(r => [r, bankEach])),
    bankTotal: bankEach,
    devDeck: [],
    devTotal: 0,
    phase: 'setup',
    current: 0,
    first: 0,
    turn: 0,
    round: 0,
    setup: null,
    dice: null,
    diceDeck: [],
    pendingDiscards: {},
    robberReturn: 'main',
    freeRoads: 0,
    devPlayed: false,
    trade: null,
    tradeSeq: 0,
    longestRoad: { owner: -1, len: 0 },
    largestArmy: { owner: -1, count: 0 },
    event: null,
    winner: null,
    log: [],
    fx: [],
    stats: { rolls: Array(13).fill(0) },
    rollLog: [],
    actions: 0,
  };
  s.devDeck = buildDevDeck(config, n, rng);
  s.devTotal = s.devDeck.length;

  if (M.flipped) {
    // Volteado: every tile starts face down until the initial placement ends
    for (const t of board.tiles) t.revealed = t.numRevealed = false;
  } else if (M.hiddenNumbers) {
    for (const t of board.tiles) t.numRevealed = false;
  }
  if (s.ships && M.discovery) hideCoasts(board);

  if (R.startBonus > 0)
    for (const p of s.players)
      for (const r of RES) {
        const k = Math.min(R.startBonus, s.bank[r]);
        p.res[r] += k;
        s.bank[r] -= k;
      }

  s.first = R.randomStart ? randInt(rng, n) : 0;
  const order = [...Array(n).keys()].map(i => (i + s.first) % n);
  const queue = [];
  for (let round = 0; round < R.setupRounds; round++) {
    const o = round % 2 === 0 ? order : [...order].reverse();
    for (const pid of o) queue.push({ pid, round });
  }
  s.setup = { queue, idx: 0, step: 'settlement', lastVid: null, blindActive: !!M.blindfold, lastRound: R.setupRounds - 1, fixing: false };
  s.current = queue[0].pid;
  log(s, msg('The game begins! Map: {n} hexes.', { n: board.tiles.length }));
  if (M.flipped) log(s, "🔄 Board face down: place your houses without knowing what's underneath.");
  if (M.blindfold) log(s, '🤫 Secret houses: nobody sees where you place until the reveal.');
  if (M.fog) log(s, '🌑 Fog of war: you only see what surrounds your pieces.');
  return s;
}

// ---------------- queries ----------------
export const B = s => s.board;

// ---- Fog of war: per-player vision ----
// Houses light a circle that covers the three surrounding tiles; roads light a
// half-tile band on each side (you see the terrain but not the number token).
export const VISION = { house: 1.25, road: 0.55 };

export function visionOf(s, pid) {
  const bd = s.board;
  const circles = [], caps = [];
  const house = v => circles.push([bd.vertices[v].x, bd.vertices[v].y, VISION.house]);
  const road = e => {
    const E = bd.edges[e], a = bd.vertices[E.a], b = bd.vertices[E.b];
    caps.push([a.x, a.y, b.x, b.y, VISION.road]);
  };
  for (const k in s.buildings) if (s.buildings[k].owner === pid) house(+k);
  for (const k in s.roads) if (s.roads[k] === pid) road(+k);
  for (const b of s.blind || []) if (b.pid === pid) {
    house(b.vid);
    if (b.eid != null) road(b.eid);
  }
  return { circles, caps };
}

function segDist(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(px - x1 - t * dx, py - y1 - t * dy);
}

// how deep (x,y) lies inside the lit area (> 0 means visible)
export function visibility(vis, x, y) {
  let best = -Infinity;
  for (const [cx, cy, r] of vis.circles) best = Math.max(best, r - Math.hypot(x - cx, y - cy));
  for (const [x1, y1, x2, y2, r] of vis.caps) best = Math.max(best, r - segDist(x, y, x1, y1, x2, y2));
  return best;
}

// What `pid` knows: other players' pieces outside their vision are removed and
// unseen tiles are marked hidden. Used by the UI and by bots (so they don't cheat).
export function viewFor(s, pid) {
  if (s.viewerSeat === pid || !s.config.modes.fog || pid == null || pid < 0 || s.phase === 'gameOver') return s;
  const vis = visionOf(s, pid);
  const bd = s.board;
  const buildings = {}, roads = {};
  const disc = (s.discovered && s.discovered[pid]) || { v: [], e: [] };
  for (const k in s.buildings) {
    const b = s.buildings[k], V = bd.vertices[k];
    if (b.owner === pid || visibility(vis, V.x, V.y) > 0 || disc.v.includes(+k)) buildings[k] = b;
  }
  for (const k in s.roads) {
    const E = bd.edges[k], a = bd.vertices[E.a], c = bd.vertices[E.b];
    if (s.roads[k] === pid || visibility(vis, (a.x + c.x) / 2, (a.y + c.y) / 2) > 0 || disc.e.includes(+k)) roads[k] = s.roads[k];
  }
  const tiles = bd.tiles.map(t => {
    const lit = visibility(vis, t.x, t.y);
    return { ...t, revealed: t.revealed && lit > -0.86, numRevealed: t.numRevealed && lit > 0 };
  });
  const robberSeen = bd.robber >= 0 && tiles[bd.robber].numRevealed;
  const view = { ...s, buildings, roads, board: { ...bd, tiles, robberHidden: !robberSeen }, vision: vis };
  if (s.ships) view.ships = Object.fromEntries(Object.entries(s.ships).filter(([k]) => Object.hasOwn(roads, k)));
  return view;
}

export function victoryPoints(s, pid, hidden = true) {
  const player = s.players[pid];
  if (player.publicPoints != null) return player.publicPoints + (hidden ? victoryCards(player) : 0);
  let vp = 0;
  for (const k in s.buildings) {
    const b = s.buildings[k];
    if (b.owner === pid) vp += b.type === 'city' ? 2 : 1;
  }
  vp += islandPoints(s, pid);
  if (s.longestRoad.owner === pid) vp += 2;
  if (s.largestArmy.owner === pid) vp += 2;
  if (hidden) vp += victoryCards(player);
  return vp;
}

export function tradeRatio(s, pid, res) {
  let best = 4;
  if (s.event && s.event.id === 'fairTrade') best = 3;
  if (s.event && s.event.id === 'blackMarket' && s.event.res === res) best = 2;
  for (const k in s.buildings) {
    if (s.buildings[k].owner !== pid) continue;
    const port = s.board.vertices[k].port;
    if (port === null || port === undefined) continue;
    const p = s.board.ports[port];
    if (p.type === 'any') best = Math.min(best, 3);
    else if (p.type === res) best = Math.min(best, 2);
  }
  return best;
}

function ownBlind(s, pid) {
  const own = s.blind.filter(b => b.pid === pid);
  return { verts: new Set(own.map(b => b.vid)), edges: new Set(own.filter(b => b.eid != null).map(b => b.eid)) };
}

function vertexOpen(s, v) {
  if (s.buildings[v]) return false;
  return !s.board.vertices[v].adj.some(u => s.buildings[u]);
}

function setupSite(s, v) {
  return v.hexes.length > 0 && vertexOpen(s, v.id) && v.edges.some(e => s.board.edges[e].hexes.length && s.roads[e] === undefined);
}

function openSetupVertices(s) {
  return s.board.vertices.filter(v => !v.offshore && setupSite(s, v)).map(v => v.id);
}

const setupPartitions = new WeakMap();

// The hex-corner graph is bipartite. Its maximum set of mutually non-adjacent
// vertices has size |vertices| minus the size of a maximum matching.
function hasSetupSpace(board, candidates, needed) {
  if (needed <= 0) return true;
  if (candidates.length < needed) return false;
  if (candidates.length >= 2 * needed - 1) return true;
  const vertices = board.vertices;
  let partition = setupPartitions.get(vertices);
  if (!partition) {
    partition = new Int8Array(vertices.length).fill(-1);
    for (const { id } of vertices) {
      if (partition[id] >= 0) continue;
      partition[id] = 0;
      const queue = [id];
      for (const v of queue) for (const next of vertices[v].adj) {
        if (partition[next] >= 0) continue;
        partition[next] = 1 - partition[v];
        queue.push(next);
      }
    }
    setupPartitions.set(vertices, partition);
  }
  const left = candidates.filter(v => partition[v] === 0);
  if (Math.max(left.length, candidates.length - left.length) >= needed) return true;
  const available = new Set(candidates);
  const matched = new Map();
  const augment = (v, seen) => {
    for (const next of vertices[v].adj) {
      if (!available.has(next) || seen.has(next)) continue;
      seen.add(next);
      if (!matched.has(next) || augment(matched.get(next), seen)) {
        matched.set(next, v);
        return true;
      }
    }
    return false;
  };
  for (const v of left) {
    if (augment(v, new Set()) && candidates.length - matched.size < needed) return false;
  }
  return true;
}

function afterSetupPlacement(s, candidates, v, remaining) {
  return remaining <= 1 || hasSetupSpace(s.board,
    candidates.filter(id => id !== v && !s.board.vertices[v].adj.includes(id)), remaining - 1);
}

export function setupFits(s) {
  return hasSetupSpace(s.board, openSetupVertices(s), s.setup.queue.length);
}

// Upper bound for a single player before setup. Reserve the other players'
// starting sites, then give this player every available award and point card.
function victoryCeiling(s) {
  const { rules, modes } = s.config;
  if (!rules.startBonus && !modes.events && s.board.tiles.every(tile => tile.res === 'desert')) {
    return rules.setupRounds + Number(rules.setupCity && rules.maxCities > 0);
  }
  const sites = s.board.vertices.filter(v => setupSite(s, v)).map(v => v.id);
  const reserved = (s.players.length - 1) * rules.setupRounds;
  // Each building needs a distinct route because adjacent sites cannot both be occupied.
  const routes = rules.maxRoads + (s.players[0]?.shipsLeft ?? 0);
  let buildings = Math.min(rules.maxSettlements + rules.maxCities, routes);
  while (buildings > 0 && !hasSetupSpace(s.board, sites, reserved + buildings)) buildings--;
  const cities = Math.min(buildings, rules.maxCities);
  const longestRoad = routes >= 5 ? 2 : 0;
  const largestArmy = s.devDeck.filter(type => type === 'knight').length >= 3 ? 2 : 0;
  const islands = new Set(sites.map(v => s.board.vertices[v].island));
  const extra = Math.max(0, Math.min(islands.size - 1, buildings - rules.setupRounds)) * 2;
  return buildings + cities + longestRoad + largestArmy + extra + s.devDeck.filter(type => type === 'vp').length;
}

export function setupError(s) {
  if (!setupFits(s)) return msg('There is not enough room for setup. Choose a larger map or reduce the number of placements or players.');
  const max = victoryCeiling(s);
  if (s.config.rules.vpTarget > max) return msg('This setup allows at most {max} points. Lower the target or change the rules.', { max });
  return null;
}

function setupRemaining(s) {
  return s.setup.queue.slice(s.setup.idx).filter(entry => !entry.roadOnly).length;
}

export function canSetupSettlement(s, pid, v) {
  if (!Number.isInteger(v) || !s.board.vertices[v]?.hexes.length || s.board.vertices[v].offshore) return false;
  if (s.setup.blindActive) {
    const { verts } = ownBlind(s, pid);
    if (verts.has(v)) return false;
    return !s.board.vertices[v].adj.some(u => verts.has(u));
  }
  if (!setupSite(s, s.board.vertices[v])) return false;
  const remaining = setupRemaining(s);
  return remaining <= 1 || afterSetupPlacement(s, openSetupVertices(s), v, remaining);
}

export function canSetupRoad(s, pid, e) {
  const E = s.board.edges[e];
  if (!Number.isInteger(e) || !E?.hexes.length || (E.a !== s.setup.lastVid && E.b !== s.setup.lastVid)) return false;
  if (s.setup.blindActive) return !ownBlind(s, pid).edges.has(e);
  return s.roads[e] === undefined;
}

export function canBuildRoad(s, pid, e) {
  const E = s.board.edges[e];
  if (!Number.isInteger(e) || !E?.hexes.length || s.roads[e] !== undefined) return false;
  for (const v of [E.a, E.b]) {
    const b = s.buildings[v];
    if (b && b.owner === pid) return true;
    if (b) continue; // opponent building blocks continuing through this vertex
    if (s.board.vertices[v].edges.some(x => x !== e && s.roads[x] === pid && !isShip(s, x))) return true;
  }
  return false;
}

export function canBuildSettlement(s, pid, v) {
  if (!Number.isInteger(v) || !s.board.vertices[v]?.hexes.length || !vertexOpen(s, v)) return false;
  return s.board.vertices[v].edges.some(e => s.roads[e] === pid);
}

export const canBuildCity = (s, pid, v) => {
  const b = s.buildings[v];
  return !!b && b.owner === pid && b.type === 'settlement';
};

export function legalSetupSettlements(s, pid) {
  if (s.setup.blindActive) return s.board.vertices.filter(v => canSetupSettlement(s, pid, v.id)).map(v => v.id);
  const open = openSetupVertices(s);
  const remaining = setupRemaining(s);
  return open.filter(v => afterSetupPlacement(s, open, v, remaining));
}
export function legalSetupRoads(s, pid) {
  const v = s.board.vertices[s.setup.lastVid];
  return v ? v.edges.filter(e => canSetupRoad(s, pid, e)) : [];
}
export function legalRoads(s, pid) {
  return s.board.edges.filter(e => canBuildRoad(s, pid, e.id)).map(e => e.id);
}
export function legalSettlements(s, pid) {
  return s.board.vertices.filter(v => canBuildSettlement(s, pid, v.id)).map(v => v.id);
}
export function legalCities(s, pid) {
  return Object.keys(s.buildings).map(Number).filter(v => canBuildCity(s, pid, v));
}

function friendlyProtected(s, pid) {
  return s.config.rules.friendlyRobber && victoryPoints(s, pid, false) <= 2;
}

export function robberVictims(s, pid, tile) {
  const t = s.board.tiles[tile];
  if (!t) return [];
  const out = new Set();
  for (const v of t.verts) {
    const b = s.buildings[v];
    if (b && b.owner !== pid && playerHandSize(s.players[b.owner]) > 0) out.add(b.owner);
  }
  return [...out];
}

export const stealTargets = (s, pid, tile) => robberVictims(s, pid, tile).filter(v => !friendlyProtected(s, v));

export function pirateVictims(s, pid, tile) {
  return nearbyShips(s, pid, tile).filter(v => playerHandSize(s.players[v]) > 0 && !friendlyProtected(s, v));
}

export function legalPirateTiles(s, pid) {
  if (!s.ships || s.config.rules.noRobber) return [];
  return s.board.sea.filter(t => t.id !== s.board.pirate &&
    (!s.config.rules.friendlyRobber || !nearbyShips(s, pid, t.id).some(v => friendlyProtected(s, v)))).map(t => t.id);
}

export function legalRobberTiles(s, pid) {
  const exploring = s.ships && s.config.modes.discovery;
  const all = s.board.tiles.filter(t => t.id !== s.board.robber && (!exploring || t.revealed)).map(t => t.id);
  if (!s.config.rules.friendlyRobber) return all;
  const ok = all.filter(id =>
    !s.board.tiles[id].verts.some(v => {
      const b = s.buildings[v];
      return b && b.owner !== pid && friendlyProtected(s, b.owner);
    })
  );
  return ok.length ? ok : all;
}

export function roadBuildingError(s, pid) {
  if (s.ships && s.board.edges.some(e => canBuildShip(s, pid, e.id))) return null;
  if (s.players[pid].roadsLeft <= 0) return msg('You have no roads left.');
  if (!s.board.edges.some(e => canBuildRoad(s, pid, e.id))) return msg('You have nowhere to build a road.');
  return null;
}

function readyDev(s, card) {
  const beforeRoll = s.phase === 'roll' && (card.type === 'knight' || s.config.rules.preRollCards === true);
  return !s.devPlayed && card.type !== 'vp' && card.turn < s.turn
    && (s.phase === 'main' || beforeRoll);
}

export function playableDev(s, pid) {
  if (pid !== s.current) return [];
  const types = new Set(s.players[pid].dev.filter(c => readyDev(s, c)).map(c => c.type));
  if (types.has('roadBuilding') && roadBuildingError(viewFor(s, pid), pid)) types.delete('roadBuilding');
  return [...types];
}

// Which players must act right now.
export function pendingActors(s) {
  if (s.activeSeats) return s.activeSeats;
  if (s.phase === 'gameOver') return [];
  if (s.phase === 'setup') return [s.setup.queue[s.setup.idx].pid];
  if (s.phase === 'gold') return [s.goldQueue[0].pid];
  if (s.phase === 'discard') return Object.keys(s.pendingDiscards).map(Number).filter(pid => !s.players[pid].retired);
  const out = [s.current];
  if (s.trade) for (const pid of s.trade.to) if (s.trade.responses[pid] == null && !s.players[pid].retired) out.push(pid);
  return out;
}

// ---------------- internal helpers ----------------
function pay(s, pid, cost) {
  const p = s.players[pid];
  for (const [r, k] of Object.entries(cost)) {
    p.res[r] -= k;
    s.bank[r] += k;
  }
}

function giveFromBank(s, pid, r, k) {
  const g = Math.min(k, s.bank[r]);
  s.bank[r] -= g;
  s.players[pid].res[r] += g;
  s.players[pid].stats.gained += g;
  return g;
}

function hideCoasts(board) {
  for (const edge of board.edges) {
    if (!edge.seas.length || !edge.hexes.length) continue;
    const t = board.tiles[edge.hexes[0]];
    t.revealed = t.numRevealed = false;
  }
}

function revealAround(s, v) {
  if (s.config.modes.flipped && s.phase === 'setup') return;
  for (const h of s.board.vertices[v].hexes) {
    const t = s.board.tiles[h];
    if (!t.revealed || !t.numRevealed) {
      t.revealed = t.numRevealed = true;
      s.fx.push({ kind: 'revealTile', tile: h });
    }
  }
}

// Use the same trail for scoring and highlighting. An edge may only be used
// once, but a route may return to a vertex (for instance, a loop with a tail).
export function longestRoadPath(s, pid) {
  const bd = s.board;
  const starts = new Set();
  let count = 0;
  for (const k in s.roads) if (s.roads[k] === pid) {
    starts.add(bd.edges[k].a);
    starts.add(bd.edges[k].b);
    count++;
  }
  let best = [];
  const used = new Set();
  const blocked = v => {
    const b = s.buildings[v];
    return b && b.owner !== pid;
  };
  const dfs = (v, from = null) => {
    if (used.size > best.length) best = [...used];
    if (best.length === count || (used.size > 0 && blocked(v))) return;
    for (const e of bd.vertices[v].edges) {
      if (s.roads[e] !== pid || used.has(e)) continue;
      if (s.ships && !canJoinRoutes(s, pid, v, from, e)) continue;
      used.add(e);
      const E = bd.edges[e];
      dfs(E.a === v ? E.b : E.a, e);
      used.delete(e);
    }
  };
  for (const v of starts) {
    dfs(v);
    if (best.length === count) break;
  }
  return best;
}

// Reconstruct from the viewer's board only. Never add hidden edges or label
// an incomplete fragment as the winning road in fog of war.
export function visibleLongestRoad(view) {
  const award = view.longestRoad;
  if (!award || award.owner < 0 || award.len < 5) return [];
  const path = longestRoadPath(view, award.owner);
  return path.length === award.len ? path : [];
}

function updateLongestRoad(s) {
  const lens = s.players.map(p => (p.roadLen = p.retired ? 0 : longestRoadPath(s, p.id).length));
  const cur = s.longestRoad.owner;
  const max = Math.max(...lens);
  let owner;
  if (cur >= 0 && lens[cur] >= 5 && lens[cur] === max) owner = cur;
  else {
    const top = lens.map((l, i) => i).filter(i => lens[i] === max);
    owner = max >= 5 && top.length === 1 ? top[0] : -1;
  }
  if (owner !== cur) {
    if (owner >= 0) {
      log(s, msg('🛣️ @{p} gets the Longest Road ({n}).', { p: owner, n: max }), owner);
      s.fx.push({ kind: 'award', what: 'road', pid: owner });
    } else log(s, '🛣️ Nobody has the Longest Road right now.');
  }
  s.longestRoad = { owner, len: owner >= 0 ? lens[owner] : 0 };
}

function updateLargestArmy(s, pid) {
  const p = s.players[pid];
  const la = s.largestArmy;
  if (p.knights >= 3 && la.owner !== pid && p.knights > la.count) {
    s.largestArmy = { owner: pid, count: p.knights };
    log(s, msg('⚔️ @{p} gets the Largest Army ({n}).', { p: pid, n: p.knights }), pid);
    s.fx.push({ kind: 'award', what: 'army', pid });
  } else if (la.owner === pid) la.count = p.knights;
}

function checkWin(s) {
  if (s.phase === 'setup' || s.phase === 'gameOver') return;
  const vp = victoryPoints(s, s.current);
  if (vp >= s.config.rules.vpTarget) {
    s.winner = s.current;
    s.phase = 'gameOver';
    s.trade = null;
    log(s, msg('🏆 @{p} wins the game with {n} points!', { p: s.current, n: vp }), s.current);
    s.fx.push({ kind: 'win', pid: s.current });
  }
}

function stealRandom(s, from, to) {
  const p = s.players[from];
  const bag = [];
  for (const r of RES) for (let i = 0; i < p.res[r]; i++) bag.push(r);
  if (!bag.length) return null;
  const r = pick(s.rng, bag);
  p.res[r]--;
  s.players[to].res[r]++;
  s.players[to].stats.stolen++;
  p.stats.lost++;
  return r;
}

function queueGold(s, pid, n) {
  const queue = s.goldQueue ??= [];
  const order = id => (id - s.current + s.players.length) % s.players.length;
  const pending = queue.find(item => item.pid === pid);
  if (pending) pending.count += n;
  else queue.push({ pid, count: n });
  queue.sort((a, b) => order(a.pid) - order(b.pid));
}

function resolveGold(s) {
  if (s.goldQueue?.length && handSize(s.bank)) {
    s.phase = 'gold';
    return;
  }
  delete s.goldQueue;
  if (s.phase === 'gold') {
    s.phase = s.goldReturn ?? 'main';
    if (s.players[s.current].retired) advanceTurn(s);
  }
  delete s.goldReturn;
}

function produce(s, sum) {
  const bd = s.board;
  const mult = (s.config.rules.productionMult || 1) * (s.event && s.event.id === 'bonanza' ? 2 : 1);
  const gains = s.players.map(() => zeroRes());
  const from = s.players.map(() => ({})); // tiles each gain came from (the UI flies the cards from there)
  for (const t of bd.tiles) {
    if (t.num !== sum || t.id === bd.robber) continue;
    if (s.event && s.event.id === 'drought' && s.event.res === t.res) continue;
    if (t.res === 'desert') continue;
    let produced = false;
    for (const v of t.verts) {
      const b = s.buildings[v];
      if (!b || s.players[b.owner].retired) continue;
      const amt = (b.type === 'city' ? 2 : 1) * mult;
      let r = t.res;
      if (r === 'gold' && s.ships) {
        queueGold(s, b.owner, amt);
        produced = true;
        continue;
      }
      if (r === 'gold') {
        // gold gives the resource the player has least of (hand + pending gains)
        const p = s.players[b.owner];
        r = RES.reduce((best, x) => (p.res[x] + gains[b.owner][x] < p.res[best] + gains[b.owner][best] ? x : best), RES[0]);
      }
      gains[b.owner][r] += amt;
      (from[b.owner][r] ||= []).push(t.id);
      produced = true;
    }
    if (produced && t.revealed && !t.numRevealed) {
      t.numRevealed = true;
      s.fx.push({ kind: 'revealTile', tile: t.id });
    }
  }
  for (const r of RES) {
    const receivers = gains.map((g, i) => i).filter(i => gains[i][r] > 0);
    const total = receivers.reduce((a, i) => a + gains[i][r], 0);
    if (!total) continue;
    if (total > s.bank[r] && receivers.length > 1) {
      log(s, msg("🏦 The bank doesn't have enough {r}: nobody gets any.", { r: resName(r) }));
      for (const i of receivers) gains[i][r] = 0;
      continue;
    }
    for (const i of receivers) {
      const g = giveFromBank(s, i, r, gains[i][r]);
      gains[i][r] = g; // A lone recipient can receive less than the requested amount.
      if (g) s.fx.push({ kind: 'gain', pid: i, res: r, n: g, tiles: from[i][r] });
    }
  }
  const summary = gains
    .map((g, i) => {
      const parts = RES.filter(r => g[r]).map(r => `${g[r]}${resName(r)}`);
      return parts.length ? `@${i} ${parts.join(' ')}` : null;
    })
    .filter(Boolean);
  if (summary.length) log(s, '📦 ' + summary.join(' · ')); // only icons and numbers: nothing to translate
}

function rollDice(s) {
  if (s.config.rules.diceMode === 'balanced') {
    if (!s.diceDeck.length) {
      for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) s.diceDeck.push([a, b]);
      shuffle(s.rng, s.diceDeck);
    }
    return s.diceDeck.pop();
  }
  return [1 + randInt(s.rng, 6), 1 + randInt(s.rng, 6)];
}

function randomLandTile(s, exclude) {
  const ids = s.board.tiles.map(t => t.id).filter(id => id !== exclude);
  return pick(s.rng, ids);
}

function shuffleTiles(rng, tiles, key) {
  const values = shuffle(rng, tiles.map(tile => tile[key]));
  // Duplicate terrain or numbers can make a valid shuffle look unchanged.
  if (tiles.every((tile, i) => tile[key] === values[i])) {
    const different = values.findIndex(value => value !== values[0]);
    if (different < 0) return;
    [values[0], values[different]] = [values[different], values[0]];
  }
  tiles.forEach((tile, i) => { tile[key] = values[i]; });
}

function startRound(s) {
  const M = s.config.modes;
  // Tierra viva: reshuffle numbers/resources every N rounds
  if (M.chaosEvery > 0 && s.round > 1 && (s.round - 1) % M.chaosEvery === 0) {
    const tiles = s.board.tiles.filter(t => t.res !== 'desert');
    if (M.chaosWhat !== 'resources') shuffleTiles(s.rng, tiles, 'num');
    if (M.chaosWhat !== 'numbers') shuffleTiles(s.rng, tiles, 'res');
    log(s, '🌀 Living land! The map has been reshuffled.');
    s.fx.push({ kind: 'chaos' });
  }
  if (!M.events) return;
  const ev = { ...pick(s.rng, EVENTS) };
  delete ev.desc;
  s.event = { id: ev.id, name: ev.name, icon: ev.icon };
  const E = s.event;
  const active = () => s.players.filter(p => !p.retired).map(p => p.id);
  const leader = () => active().sort((a, b) => victoryPoints(s, b, false) - victoryPoints(s, a, false))[0];
  switch (E.id) {
    case 'drought':
    case 'blackMarket':
      E.res = pick(s.rng, RES);
      break;
    case 'earthquake': {
      const tiles = s.board.tiles.filter(t => t.num);
      if (tiles.length >= 2) {
        const a = pick(s.rng, tiles);
        const b = pick(s.rng, tiles.filter(t => t !== a));
        [a.num, b.num] = [b.num, a.num];
        E.tiles = [a.id, b.id];
      }
      break;
    }
    case 'storm':
      if (!s.config.rules.noRobber) {
        s.board.robberFrom = s.board.robber;
        s.board.robber = randomLandTile(s, s.board.robber);
        E.tile = s.board.robber;
      }
      break;
    case 'gift':
      for (const p of s.players) {
        if (p.retired) continue;
        const r = pick(s.rng, RES);
        giveFromBank(s, p.id, r, 1);
      }
      break;
    case 'plague':
      for (const p of s.players) {
        if (handSize(p.res) < 6) continue;
        const bag = RES.flatMap(r => Array(p.res[r]).fill(r));
        const r = pick(s.rng, bag);
        p.res[r]--;
        s.bank[r]++;
      }
      break;
    case 'tax': {
      const l = leader();
      const p = s.players[l];
      const bag = RES.flatMap(r => Array(p.res[r]).fill(r));
      if (bag.length) {
        const r = pick(s.rng, bag);
        p.res[r]--;
        s.bank[r]++;
      }
      E.pid = l;
      break;
    }
    case 'rebellion': {
      const last = active().sort((a, b) => victoryPoints(s, a, false) - victoryPoints(s, b, false))[0];
      for (let i = 0; i < 2; i++) giveFromBank(s, last, pick(s.rng, RES), 1);
      E.pid = last;
      break;
    }
  }
  const extra = E.res ? ` (${resName(E.res)})` : E.pid != null ? ` (@${E.pid})` : '';
  log(s, msg('{icon} Round {n} event: {name}{extra}.', { icon: E.icon, n: s.round, name: E.name, extra }));
  s.fx.push({ kind: 'event', event: E });
}

function beginTurns(s) {
  if (s.config.modes.flipped) {
    const hideNums = s.config.modes.hiddenNumbers;
    for (const t of s.board.tiles) {
      t.revealed = true;
      t.numRevealed = !hideNums;
    }
    if (hideNums) for (const k in s.buildings) for (const h of s.board.vertices[k].hexes) s.board.tiles[h].numRevealed = true;
    for (const [pid, vid] of s.setup.pendingRes || []) setupResources(s, pid, vid);
    s.setup.pendingRes = [];
    s.fx.push({ kind: 'flipAll' });
    log(s, "🔄 The board flips! Now everyone sees what's underneath.");
  }
  s.phase = 'roll';
  // Secret placements and face-down setup defer the public discovery until
  // the final accepted positions are known. Replay endpoints, never guesses.
  if (s.ships && s.config.modes.discovery && (s.config.modes.flipped || s.config.modes.blindfold)) {
    if (s.config.modes.flipped) hideCoasts(s.board);
    for (const v of Object.keys(s.buildings)) revealAround(s, v);
    for (const eid of Object.keys(s.roads)) {
      const { a, b } = s.board.edges[eid];
      revealAround(s, a);
      revealAround(s, b);
    }
  }
  s.current = s.players[s.first].retired ? nextActive(s, s.first).pid : s.first;
  s.turn = 1;
  s.round = 1;
  s.setup.blindActive = false;
  recordHomeIslands(s);
  updateLongestRoad(s);
  log(s, msg("🎲 @{p}'s turn.", { p: s.current }), s.current);
  startRound(s);
  if (s.goldQueue) {
    s.goldReturn = 'roll';
    resolveGold(s);
  }
}

function setupResources(s, pid, v) {
  for (const h of s.board.vertices[v].hexes) {
    const t = s.board.tiles[h];
    if (RES.includes(t.res)) giveFromBank(s, pid, t.res, 1);
    else if (t.res === 'gold' && s.ships) queueGold(s, pid, 1);
    else if (t.res === 'gold') giveFromBank(s, pid, pick(s.rng, RES), 1);
  }
}

function advanceSetup(s) {
  const st = s.setup;
  st.idx++;
  st.step = 'settlement';
  st.lastVid = null;
  if (st.idx < st.queue.length) {
    s.current = st.queue[st.idx].pid;
    return;
  }
  if (st.blindActive) {
    resolveBlind(s);
    if (s.phase === 'setup') return;
  }
  beginTurns(s);
}

// Reveal blindfold placements; conflicting ones must be placed again.
function resolveBlind(s) {
  const st = s.setup;
  st.blindActive = false;
  const fix = [];
  const accepted = [];
  for (const b of s.blind) {
    const open = openSetupVertices(s);
    if (open.includes(b.vid) && afterSetupPlacement(s, open, b.vid, s.blind.length - accepted.length)) {
      const p = s.players[b.pid];
      s.buildings[b.vid] = { owner: b.pid, type: b.type };
      if (b.eid != null && s.roads[b.eid] === undefined) {
        s.roads[b.eid] = b.pid;
      } else if (b.eid != null) {
        p.roadsLeft++;
        fix.push({ pid: b.pid, round: b.round, roadOnly: true, vid: b.vid });
      }
      accepted.push(b);
    } else {
      const p = s.players[b.pid];
      if (b.type === 'city') p.citiesLeft++;
      else p.settlementsLeft++;
      if (b.eid != null) p.roadsLeft++;
      fix.push({ pid: b.pid, round: b.round });
      log(s, msg('💥 @{p} must relocate their secret settlement.', { p: b.pid }), b.pid);
    }
  }
  s.fx.push({ kind: 'blindReveal', placements: s.blind.map(b => ({ pid: b.pid, vid: b.vid, eid: b.eid, ok: accepted.includes(b) })) });
  for (const b of accepted) {
    revealAround(s, b.vid);
    if (b.round === st.lastRound) {
      if (s.config.modes.flipped) (st.pendingRes = st.pendingRes || []).push([b.pid, b.vid]);
      else setupResources(s, b.pid, b.vid);
    }
  }
  log(s, '🙈 Reveal! All starting houses are now visible.');
  s.blind = [];
  if (fix.length) {
    st.queue = fix;
    st.idx = 0;
    st.fixing = true;
    st.step = fix[0].roadOnly ? 'road' : 'settlement';
    st.lastVid = fix[0].roadOnly ? fix[0].vid : null;
    s.current = fix[0].pid;
    s.phase = 'setup';
  } else {
    s.phase = 'roll';
  }
}

function nextFixOrBegin(s) {
  const st = s.setup;
  st.idx++;
  if (st.idx < st.queue.length) {
    const f = st.queue[st.idx];
    s.current = f.pid;
    st.step = f.roadOnly ? 'road' : 'settlement';
    st.lastVid = f.roadOnly ? f.vid : null;
    return;
  }
  beginTurns(s);
}

// ---- fog relocation ----
// In fog mode a move that looks legal to the player (given what they can see) but
// collides with an unseen piece is moved to a random nearest legal spot.
function nearest(s, kind, from, ok) {
  const bd = s.board;
  const seen = new Set([from]);
  let level = [from];
  while (level.length) {
    const hits = level.filter(x => x !== from && ok(x));
    if (hits.length) return pick(s.rng, hits);
    const next = [];
    for (const x of level) {
      const nbs = kind === 'vertex' ? bd.vertices[x].adj : [bd.edges[x].a, bd.edges[x].b].flatMap(v => bd.vertices[v].edges);
      for (const y of nbs) if (!seen.has(y)) {
        seen.add(y);
        next.push(y);
      }
    }
    level = next;
  }
  return null;
}

// remember the hidden pieces you bumped into
function discover(s, pid, kind, id) {
  const bd = s.board;
  s.discovered = s.discovered || {};
  const d = (s.discovered[pid] = s.discovered[pid] || { v: [], e: [] });
  const addV = v => { const b = s.buildings[v]; if (b && b.owner !== pid && !d.v.includes(v)) d.v.push(v); };
  const addE = e => { if (s.roads[e] !== undefined && s.roads[e] !== pid && !d.e.includes(e)) d.e.push(e); };
  if (kind === 'vertex') {
    addV(id);
    bd.vertices[id].adj.forEach(addV);
    bd.vertices[id].edges.forEach(addE);
  } else {
    addE(id);
    addV(bd.edges[id].a);
    addV(bd.edges[id].b);
  }
}

function fogResolve(s, a, kind, okReal, okKnown, key) {
  if (!s.config.modes.fog || (s.phase === 'setup' && s.setup.blindActive)) return a;
  if (okReal(a[key])) return a;
  if (!okKnown(viewFor(s, a.pid))) return a; // plainly illegal even with what you see: normal error
  discover(s, a.pid, kind, a[key]);
  const to = nearest(s, kind, a[key], okReal);
  if (to === null) {
    s.fx.push({ kind: 'blocked', pid: a.pid, what: kind, at: a[key] });
    log(s, msg("🌑 @{p} bumped into someone in the fog and couldn't build.", { p: a.pid }), a.pid);
    throw new Blocked();
  }
  s.fx.push({ kind: 'relocated', pid: a.pid, what: kind, from: a[key], to });
  log(s, msg("🌑 Someone was in the fog! @{p}'s piece was moved.", { p: a.pid }), a.pid);
  return { ...a, [key]: to };
}

// ---------------- action handlers ----------------
const H = Object.create(null);

H.placeSettlement = (s, a) => {
  if (s.phase !== 'setup' || s.setup.step !== 'settlement') fail("It's not time to place a settlement.");
  const st = s.setup;
  const entry = st.queue[st.idx];
  if (entry.pid !== a.pid) fail("It's not your turn.");
  a = fogResolve(s, a, 'vertex', v => canSetupSettlement(s, a.pid, v), kv => canSetupSettlement(kv, a.pid, a.vid), 'vid');
  if (!canSetupSettlement(s, a.pid, a.vid)) fail("You can't place there (distance rule).");
  const p = s.players[a.pid];
  const isCity = s.config.rules.setupCity && entry.round === st.lastRound && p.citiesLeft > 0;
  const type = isCity ? 'city' : 'settlement';
  if (isCity) p.citiesLeft--;
  else {
    if (p.settlementsLeft <= 0) fail('You have no settlements left.');
    p.settlementsLeft--;
  }
  st.lastVid = a.vid;
  st.step = 'road';
  if (st.blindActive) {
    s.blind.push({ pid: a.pid, vid: a.vid, eid: null, round: entry.round, type });
    log(s, isCity ? msg('🙈 @{p} placed their city in secret.', { p: a.pid }) : msg('🙈 @{p} placed their settlement in secret.', { p: a.pid }), a.pid);
  } else {
    s.buildings[a.vid] = { owner: a.pid, type };
    revealAround(s, a.vid);
    if (entry.round === st.lastRound) {
      // face-down board: resources would give away what's underneath, pay them on the flip
      if (s.config.modes.flipped) (st.pendingRes = st.pendingRes || []).push([a.pid, a.vid]);
      else setupResources(s, a.pid, a.vid);
    }
    log(s, isCity ? msg('🏠 @{p} places a city.', { p: a.pid }) : msg('🏠 @{p} places a settlement.', { p: a.pid }), a.pid);
  }
  s.fx.push({ kind: 'build', what: type, pid: a.pid, at: a.vid, hidden: st.blindActive });
};

H.placeShip = H.placeRoad = (s, a) => {
  if (s.phase !== 'setup' || s.setup.step !== 'road') fail("It's not time to place a road.");
  const st = s.setup;
  if (st.queue[st.idx].pid !== a.pid) fail("It's not your turn.");
  const ship = a.type === 'placeShip';
  const canPlace = ship ? canSetupShip : canSetupRoad;
  a = fogResolve(s, a, 'edge', e => canPlace(s, a.pid, e), kv => canPlace(kv, a.pid, a.eid), 'eid');
  if (!canPlace(s, a.pid, a.eid)) {
    if (ship) fail('Start a ship at your new coastal settlement.');
    fail('The road must start from your new settlement.');
  }
  const p = s.players[a.pid];
  if (!ship && p.roadsLeft <= 0) fail('You have no roads left.');
  if (ship) {
    p.shipsLeft--;
    s.ships[a.eid] = s.turn;
  } else p.roadsLeft--;
  if (st.blindActive) {
    const b = s.blind.find(x => x.pid === a.pid && x.vid === st.lastVid && x.eid == null);
    b.eid = a.eid;
  } else {
    s.roads[a.eid] = a.pid;
    const E = s.board.edges[a.eid];
    revealAround(s, E.a);
    revealAround(s, E.b);
  }
  s.fx.push({ kind: 'build', what: ship ? 'ship' : 'road', pid: a.pid, at: a.eid, hidden: st.blindActive });
  if (st.fixing) nextFixOrBegin(s);
  else advanceSetup(s);
};

H.roll = (s, a) => {
  if (s.phase !== 'roll') fail('No dice rolling right now.');
  if (a.pid !== s.current) fail("It's not your turn.");
  const d = rollDice(s);
  const sum = d[0] + d[1];
  s.dice = d;
  s.stats.rolls[sum]++;
  (s.rollLog ||= []).push({ pid: a.pid, sum });
  if (s.rollLog.length > 30) s.rollLog.shift();
  // how hard the dice were thrown (hold the button to charge it): only changes the animation
  const power = Math.round(Math.min(1, Math.max(0, +a.power || 0)) * 100) / 100;
  s.fx.push({ kind: 'dice', dice: d, power });
  log(s, msg('🎲 @{p} rolls {n}.', { p: a.pid, n: sum }), a.pid);
  if (sum !== 7) {
    produce(s, sum);
    s.phase = 'main';
    if (s.goldQueue) resolveGold(s);
    return;
  }
  const R = s.config.rules;
  if (s.round <= R.robberGrace) {
    log(s, '😴 The robber sleeps through the first rounds.');
    s.phase = 'main';
    return;
  }
  s.pendingDiscards = {};
  for (const p of s.players) {
    const n = handSize(p.res);
    if (n > R.handLimit && !p.retired) s.pendingDiscards[p.id] = Math.floor(n / 2);
  }
  s.robberReturn = 'main';
  if (Object.keys(s.pendingDiscards).length) s.phase = 'discard';
  else s.phase = R.noRobber ? 'main' : 'robber';
};

H.chooseGold = (s, a) => {
  if (s.phase !== 'gold' || s.goldQueue[0].pid !== a.pid) fail("It's not your turn.");
  if (!RES.includes(a.res) || s.bank[a.res] <= 0) fail("The bank doesn't have that resource.");
  giveFromBank(s, a.pid, a.res, 1);
  s.fx.push({ kind: 'fromBank', pid: a.pid, res: [a.res] });
  if (--s.goldQueue[0].count === 0) s.goldQueue.shift();
  resolveGold(s);
};

H.discard = (s, a) => {
  if (s.phase !== 'discard') fail('No pending discards.');
  const need = s.pendingDiscards[a.pid];
  if (!need) fail("You don't need to discard.");
  const res = a.res || {};
  const total = RES.reduce((t, r) => t + (res[r] || 0), 0);
  if (total !== need) fail(msg('You must discard exactly {n} cards.', { n: need }));
  const p = s.players[a.pid];
  for (const r of RES) if ((res[r] || 0) < 0 || (res[r] || 0) > p.res[r]) fail("You don't have those cards.");
  for (const r of RES) {
    p.res[r] -= res[r] || 0;
    s.bank[r] += res[r] || 0;
  }
  p.stats.lost += need;
  s.fx.push({ kind: 'discard', pid: a.pid, res: Object.fromEntries(RES.map(r => [r, res[r] || 0])) });
  delete s.pendingDiscards[a.pid];
  log(s, msg('🗑️ @{p} discards {n} cards.', { p: a.pid, n: need }), a.pid);
  if (!Object.keys(s.pendingDiscards).length) s.phase = s.config.rules.noRobber ? 'main' : 'robber';
};

H.cancelKnight = (s, a) => {
  if (s.current !== a.pid || s.phase !== 'robber' || !s.pendingKnight) fail("You can't play that card right now.");
  s.phase = s.robberReturn;
  s.devPlayed = false;
  delete s.pendingKnight;
};

function commitKnight(s, pid, index) {
  const p = s.players[pid];
  p.dev.splice(index, 1);
  p.knights++;
  updateLargestArmy(s, pid);
  s.fx.push({ kind: 'devPlayed', pid, card: 'knight' });
  log(s, msg('{icon} @{p} plays {card}.', { icon: DEV_INFO.knight.icon, p: pid, card: DEV_INFO.knight.name }), pid);
}

H.movePirate = H.moveRobber = (s, a) => {
  if (s.phase !== 'robber') fail("It's not time to move the robber.");
  if (a.pid !== s.current) fail("It's not your turn.");
  const known = s.config.modes.fog ? viewFor(s, a.pid) : s;
  const pirate = a.type === 'movePirate';
  if (pirate) {
    const recall = a.tile === -1 && s.ships && !s.config.rules.noRobber && s.board.pirate >= 0;
    if (!recall && !legalPirateTiles(known, a.pid).includes(a.tile)) fail("You can't put the pirate there.");
  } else if (!legalRobberTiles(known, a.pid).includes(a.tile)) fail("You can't put the robber there.");
  const victims = pirate ? pirateVictims(s, a.pid, a.tile) : stealTargets(s, a.pid, a.tile);
  let victim = a.victim;
  if (victims.length === 1 && victim == null) victim = victims[0];
  // in the fog you may not see who is there: steal from a random neighbour
  if (s.config.modes.fog && victims.length && !victims.includes(victim)) victim = pick(s.rng, victims);
  if (victims.length && !victims.includes(victim)) fail('Pick who to rob.');
  if (!victims.length) victim = null;
  if (s.pendingKnight) {
    const index = s.players[a.pid].dev.findIndex(card => card.type === 'knight' && card.turn < s.turn);
    if (index < 0) fail("You can't play that card right now.");
    commitKnight(s, a.pid, index);
    delete s.pendingKnight;
  }
  if (pirate) {
    s.board.pirate = a.tile;
    s.fx.push({ kind: 'pirate', tile: a.tile });
    log(s, msg('🏴‍☠️ @{p} moves the pirate.', { p: a.pid }), a.pid);
  } else {
    s.board.robberFrom = s.board.robber; // bots avoid sending it straight back
    s.board.robber = a.tile;
    s.fx.push({ kind: 'robber', tile: a.tile });
    log(s, msg('🦹 @{p} moves the robber.', { p: a.pid }), a.pid);
  }
  if (victim != null) {
    const r = stealRandom(s, victim, a.pid);
    s.fx.push({ kind: 'steal', from: victim, to: a.pid, res: r });
    log(s, msg('🫳 @{p} steals a card from @{v}.', { p: a.pid, v: victim }), a.pid);
  }
  s.phase = s.robberReturn;
};

function assertMain(s, a) {
  if (a.pid !== s.current) fail("It's not your turn.");
  if (s.phase === 'roll') fail('Roll the dice first.');
  if (s.phase !== 'main') fail('Finish the pending action.');
}

H.moveShip = (s, a) => {
  assertMain(s, a);
  a = fogResolve(s, a, 'edge', e => canMoveShip(s, a.pid, a.from, e), kv => canMoveShip(kv, a.pid, a.from, a.to), 'to');
  if (!canMoveShip(s, a.pid, a.from, a.to)) fail('This ship cannot move there.');
  delete s.roads[a.from];
  delete s.ships[a.from];
  s.roads[a.to] = a.pid;
  s.ships[a.to] = s.shipMovedTurn = s.turn;
  const edge = s.board.edges[a.to];
  revealAround(s, edge.a);
  revealAround(s, edge.b);
  s.fx.push({ kind: 'build', what: 'ship', pid: a.pid, at: a.to });
  log(s, msg('⛵ @{p} moves a ship.', { p: a.pid }), a.pid);
  updateLongestRoad(s);
};

H.build = (s, a) => {
  if (a.pid !== s.current) fail("It's not your turn.");
  const p = s.players[a.pid];
  const ship = a.what === 'ship' && !!s.ships;
  const route = ship || a.what === 'road';
  const free = s.phase === 'roadBuilding' && route;
  if (!free) assertMain(s, a);
  if (route) {
    const canPlace = ship ? canBuildShip : canBuildRoad;
    if (ship && !p.shipsLeft) fail('You have no ships left.');
    if (!ship && p.roadsLeft <= 0) fail('You have no roads left.');
    if (!free && !canAfford(p.res, COSTS[a.what])) fail("You're short on resources.");
    a = fogResolve(s, a, 'edge', e => canPlace(s, a.pid, e), kv => canPlace(kv, a.pid, a.at), 'at');
    if (!canPlace(s, a.pid, a.at)) {
      if (ship) fail('Connect the ship to your fleet or a coastal settlement.');
      fail('The road must connect to your network.');
    }
    if (!free) pay(s, a.pid, COSTS[a.what]);
    if (ship) {
      p.shipsLeft--;
      s.ships[a.at] = s.turn;
    } else p.roadsLeft--;
    s.roads[a.at] = a.pid;
    const E = s.board.edges[a.at];
    revealAround(s, E.a);
    revealAround(s, E.b);
    if (ship) log(s, free ? msg('⛵ @{p} builds a free ship.', { p: a.pid }) : msg('⛵ @{p} builds a ship.', { p: a.pid }), a.pid);
    else log(s, free ? msg('🛤️ @{p} builds a free road.', { p: a.pid }) : msg('🛤️ @{p} builds a road.', { p: a.pid }), a.pid);
    if (free) {
      s.freeRoads--;
      if (!s.freeRoads || roadBuildingError(s, a.pid)) H.endRoadBuilding(s, a);
    }
  } else if (a.what === 'settlement') {
    if (p.settlementsLeft <= 0) fail('You have no settlements left.');
    if (!canAfford(p.res, COSTS.settlement)) fail("You're short on resources.");
    a = fogResolve(s, a, 'vertex', v => canBuildSettlement(s, a.pid, v), kv => canBuildSettlement(kv, a.pid, a.at), 'at');
    if (!canBuildSettlement(s, a.pid, a.at)) fail("You can't build a settlement there.");
    pay(s, a.pid, COSTS.settlement);
    p.settlementsLeft--;
    const previous = islandPoints(s, a.pid);
    s.buildings[a.at] = { owner: a.pid, type: 'settlement' };
    revealAround(s, a.at);
    log(s, msg('🏠 @{p} builds a settlement.', { p: a.pid }), a.pid);
    if (islandPoints(s, a.pid) > previous) log(s, msg('🏝️ @{p} settles a new island and earns 2 extra points.', { p: a.pid }), a.pid);
  } else if (a.what === 'city') {
    if (p.citiesLeft <= 0) fail('You have no cities left.');
    if (!canBuildCity(s, a.pid, a.at)) fail('You can only upgrade your own settlements.');
    if (!canAfford(p.res, COSTS.city)) fail("You're short on resources.");
    pay(s, a.pid, COSTS.city);
    p.citiesLeft--;
    p.settlementsLeft++;
    s.buildings[a.at].type = 'city';
    log(s, msg('🏰 @{p} upgrades to a city.', { p: a.pid }), a.pid);
  } else fail('Unknown build.');
  s.fx.push({ kind: 'build', what: a.what, pid: a.pid, at: a.at });
  if (a.what !== 'city') updateLongestRoad(s);
};

H.endRoadBuilding = (s, a) => {
  if (s.phase !== 'roadBuilding' || a.pid !== s.current) fail("You're not building roads.");
  s.freeRoads = 0;
  s.phase = s.roadReturn ?? 'main'; // Older saves only allowed this card after rolling.
  delete s.roadReturn;
};

H.buyDev = (s, a) => {
  assertMain(s, a);
  const p = s.players[a.pid];
  if (!s.devDeck.length) fail('No development cards left.');
  if (!canAfford(p.res, COSTS.dev)) fail("You're short on resources.");
  pay(s, a.pid, COSTS.dev);
  const type = s.devDeck.pop();
  p.dev.push({ type, turn: s.turn });
  s.fx.push({ kind: 'devBought', pid: a.pid, type });
  log(s, msg('🃏 @{p} buys a development card.', { p: a.pid }), a.pid);
};

H.playDev = (s, a) => {
  if (a.pid !== s.current) fail("It's not your turn.");
  const p = s.players[a.pid];
  const idx = p.dev.findIndex(c => c.type === a.card && readyDev(s, c));
  if (idx < 0) fail("You can't play that card right now.");
  // validate parameters before mutating
  if (a.card === 'roadBuilding') {
    const error = roadBuildingError(s, a.pid);
    if (error) fail(error);
  }
  if (a.card === 'yearOfPlenty') {
    const rs = a.res || [];
    if (rs.length !== 2 || !rs.every(r => RES.includes(r))) fail('Pick 2 resources.');
    const need = {};
    rs.forEach(r => (need[r] = (need[r] || 0) + 1));
    for (const r in need) if (s.bank[r] < need[r]) fail("The bank doesn't have enough.");
  }
  if (a.card === 'monopoly' && !RES.includes(a.res)) fail('Pick a resource.');
  s.devPlayed = true;
  if (a.card === 'knight') {
    if (s.config.rules.noRobber) commitKnight(s, a.pid, idx);
    else {
      // Reserve the play, but award no points and spend no card before a valid placement.
      s.pendingKnight = true;
      s.robberReturn = s.phase;
      s.phase = 'robber';
    }
    return;
  }
  p.dev.splice(idx, 1);
  s.fx.push({ kind: 'devPlayed', pid: a.pid, card: a.card });
  log(s, msg('{icon} @{p} plays {card}.', { icon: DEV_INFO[a.card].icon, p: a.pid, card: DEV_INFO[a.card].name }), a.pid);
  switch (a.card) {
    case 'roadBuilding':
      s.freeRoads = Math.min(2, p.roadsLeft + (p.shipsLeft ?? 0));
      s.roadReturn = s.phase;
      s.phase = 'roadBuilding';
      break;
    case 'yearOfPlenty':
      for (const r of a.res) giveFromBank(s, a.pid, r, 1);
      s.fx.push({ kind: 'fromBank', pid: a.pid, res: a.res });
      break;
    case 'monopoly': {
      let got = 0;
      const from = [];
      for (const o of s.players) {
        if (o.id === a.pid) continue;
        if (o.res[a.res]) from.push([o.id, o.res[a.res]]);
        got += o.res[a.res];
        o.stats.lost += o.res[a.res];
        o.res[a.res] = 0;
      }
      p.res[a.res] += got;
      s.fx.push({ kind: 'monopoly', pid: a.pid, res: a.res, from });
      log(s, msg('👑 @{p} takes {n} {r}.', { p: a.pid, n: got, r: resName(a.res) }), a.pid);
      break;
    }
  }
};

export function canBankTrade(s, pid) {
  return s.phase === 'main' && !s.paused && !s.trade && !s.tradeOpen && !!s.players[pid] && !s.players[pid].retired &&
    (s.current === pid || s.config.rules.outOfTurnBank === true);
}

H.bankTrade = (s, a) => {
  if (a.turn != null && a.turn !== s.turn) fail('The turn timer ran out.');
  if (s.trade) fail("There's already an open offer.");
  if (!canBankTrade(s, a.pid)) fail('Finish the pending action.');
  if (!RES.includes(a.give) || !RES.includes(a.get) || a.give === a.get) fail('Invalid trade.');
  const ratio = tradeRatio(s, a.pid, a.give);
  const p = s.players[a.pid];
  if (p.res[a.give] < ratio) fail(msg('You need {n} of that resource.', { n: ratio }));
  if (s.bank[a.get] < 1) fail("The bank doesn't have that resource.");
  p.res[a.give] -= ratio;
  s.bank[a.give] += ratio;
  p.res[a.get]++;
  s.bank[a.get]--;
  s.fx.push({ kind: 'bankTrade', pid: a.pid, give: a.give, n: ratio, get: a.get });
  log(s, msg('🏦 @{p} trades {n}{give} for 1{get}.', { p: a.pid, n: ratio, give: resName(a.give), get: resName(a.get) }), a.pid);
};

// Counteroffer terms belong only to the responding seat and the proposer.
export function tradeFor(trade, seat) {
  if (!trade || trade.from === seat) return trade;
  if (!trade.to.includes(seat)) return null;
  const counter = trade.counters?.[seat];
  return { ...trade, responses: { [seat]: trade.responses[seat] }, counters: counter ? { [seat]: counter } : {} };
}

export const openEnded = offer => !handSize(offer.give) || !handSize(offer.get);

function tradeTerms(s, a, allowOpen) {
  const valid = cards => cards && typeof cards === 'object' && !Array.isArray(cards)
    && Object.entries(cards).every(([r, n]) => RES.includes(r) && Number.isSafeInteger(n) && n >= 0 && n <= s.bankTotal);
  const { give = {}, get = {} } = a;
  if (!valid(give) || !valid(get) || (!handSize(give) && !handSize(get))) fail('Invalid offer.');
  if (!allowOpen && openEnded({ give, get })) fail('The offer must give and ask for something.');
  if (RES.some(r => give[r] && get[r])) fail("You can't give and ask for the same resource.");
  if (!canAfford(s.players[a.pid].res, give)) fail("You don't have what you're offering.");
  return { give: { ...zeroRes(), ...give }, get: { ...zeroRes(), ...get } };
}

H.proposeTrade = (s, a) => {
  assertMain(s, a);
  if (s.trade) fail("There's already an open offer.");
  const { give, get } = tradeTerms(s, a, true);
  const recipients = a.to ?? s.players.map(p => p.id);
  if (!Array.isArray(recipients)) fail('Invalid offer.');
  const to = [...new Set(recipients)].filter(i => Number.isInteger(i) && i !== a.pid && s.players[i] && !s.players[i].retired);
  if (!to.length) fail('No one to offer to.');
  const p = s.players[a.pid];
  if (p.tradeTurn !== s.turn) p.tradeTurn = s.turn, p.tradeCount = 0;
  p.tradeCount++;
  s.trade = { id: ++s.tradeSeq, from: a.pid, give, get, to, responses: Object.fromEntries(to.map(i => [i, null])), counters: {} };
  log(s, msg('🤝 @{p} offers a trade.', { p: a.pid }), a.pid);
};

function currentTrade(s, a) {
  const t = s.trade;
  if (!t || s.phase !== 'main' || (a.tradeId != null && a.tradeId !== t.id)) fail('That offer no longer exists.');
  return t;
}

H.counterTrade = (s, a) => {
  const t = currentTrade(s, a);
  if (t.id !== a.tradeId || !t.to.includes(a.pid)) fail("There's no offer for you.");
  const terms = tradeTerms(s, a, false);
  t.counters ??= {};
  t.counters[a.pid] = { id: ++s.tradeSeq, ...terms };
  t.responses[a.pid] = 'counter';
};

H.respondTrade = (s, a) => {
  const t = currentTrade(s, a);
  if (!t.to.includes(a.pid)) fail("There's no offer for you.");
  if (typeof a.accept !== 'boolean') fail('Invalid offer.');
  if (a.accept && openEnded(t)) fail('The offer must give and ask for something.');
  if (a.accept && !canAfford(s.players[a.pid].res, t.get)) fail("You don't have what they're asking for.");
  if (a.counterId != null && a.counterId !== t.counters?.[a.pid]?.id) fail('That offer no longer exists.');
  if (t.counters) delete t.counters[a.pid];
  t.responses[a.pid] = a.accept ? 'accept' : 'reject';
};

H.confirmTrade = (s, a) => {
  const t = currentTrade(s, a);
  if (t.from !== a.pid) fail('You have no open offer.');
  if (!t.to.includes(a.with)) fail("That player didn't accept.");
  const counter = t.counters?.[a.with];
  // PeerJS encodes an undefined field as null. Only a real counter needs its exact ID.
  if ((counter?.id ?? null) !== (a.counterId ?? null)) fail('That offer no longer exists.');
  if (t.responses[a.with] !== (counter ? 'counter' : 'accept')) fail("That player didn't accept.");
  const { give, get } = counter ? { give: counter.get, get: counter.give } : t;
  if (openEnded({ give, get })) fail('The offer must give and ask for something.');
  const p = s.players[a.pid], o = s.players[a.with];
  if (!canAfford(p.res, give) || !canAfford(o.res, get)) fail('Someone no longer has the resources.');
  for (const r of RES) {
    p.res[r] += get[r] - give[r];
    o.res[r] += give[r] - get[r];
  }
  s.trade = null;
  s.fx.push({ kind: 'trade', a: a.pid, b: a.with, give, get });
  log(s, msg('🤝 @{p} and @{q} trade.', { p: a.pid, q: a.with }), a.pid);
};

H.cancelTrade = (s, a) => {
  if (currentTrade(s, a).from !== a.pid) fail('You have no open offer.');
  s.trade = null;
};

// next seat still in the game; `wrapped` when we pass the first player (new round)
export function nextActive(s, from) {
  const n = s.players.length;
  const pos = p => (p - s.first + n) % n;
  for (let k = 1; k <= n; k++) {
    const c = (from + k) % n;
    if (!s.players[c].retired) return { pid: c, wrapped: pos(c) <= pos(from) };
  }
  return { pid: from, wrapped: true };
}

function advanceTurn(s) {
  s.trade = null;
  const { pid, wrapped } = nextActive(s, s.current);
  s.current = pid;
  s.turn++;
  s.devPlayed = false;
  s.freeRoads = 0;
  delete s.roadReturn;
  s.phase = 'roll';
  if (wrapped) {
    s.round++;
    s.event = null;
    startRound(s);
  }
  log(s, msg("🎲 @{p}'s turn.", { p: s.current }), s.current);
}

H.endTurn = (s, a) => {
  assertMain(s, a);
  advanceTurn(s);
};

// ---- seat management (host only: disconnections, votes) ----
H.setController = (s, a) => {
  const p = s.players[a.pid];
  if (p.retired) fail('That player already left.');
  if (a.kind !== 'bot' && a.kind !== 'human') fail('Invalid control.');
  if (p.kind === a.kind) return;
  p.kind = a.kind;
  if (a.kind === 'bot') p.level = p.level || 'normal';
  log(s, a.kind === 'bot' ? msg('🤖 A bot takes control of @{p}.', { p: a.pid }) : msg('👋 @{p} takes control again.', { p: a.pid }), a.pid);
  s.fx.push({ kind: 'controller', pid: a.pid, to: a.kind });
};

H.retirePlayer = (s, a) => {
  const pid = a.pid;
  const p = s.players[pid];
  if (p.retired) fail('That player already left.');
  if (s.players.filter(x => !x.retired).length <= 2) fail('At least 2 players must remain.');
  if (s.current === pid) delete s.pendingKnight;
  p.retired = true;
  // hand back to the bank, development cards leave the game
  for (const r of RES) {
    s.bank[r] += p.res[r];
    p.res[r] = 0;
  }
  p.dev = [];
  // pending secret placements go back to the box
  for (const b of s.blind.filter(x => x.pid === pid)) {
    if (b.type === 'city') p.citiesLeft++;
    else p.settlementsLeft++;
    if (b.eid != null) p.roadsLeft++;
  }
  s.blind = s.blind.filter(x => x.pid !== pid);
  // trades
  if (s.trade) {
    if (s.trade.from === pid) s.trade = null;
    else if (s.trade.to.includes(pid)) {
      s.trade.to = s.trade.to.filter(x => x !== pid);
      delete s.trade.responses[pid];
      if (s.trade.counters) delete s.trade.counters[pid];
      if (!s.trade.to.length) s.trade = null;
    }
  }
  // awards
  if (s.largestArmy.owner === pid) {
    const act = s.players.filter(x => !x.retired && x.knights >= 3);
    const max = Math.max(0, ...act.map(x => x.knights));
    const top = act.filter(x => x.knights === max);
    s.largestArmy = top.length === 1 ? { owner: top[0].id, count: max } : { owner: -1, count: 0 };
  }
  updateLongestRoad(s);
  log(s, msg('🚪 @{p} leaves the game.', { p: pid }), pid);
  s.fx.push({ kind: 'retired', pid });
  // keep the game flowing
  delete s.pendingDiscards[pid];
  if (s.goldQueue) {
    s.goldQueue = s.goldQueue.filter(item => item.pid !== pid);
    if (s.phase === 'gold') return resolveGold(s);
  }
  if (s.phase === 'setup') {
    const st = s.setup;
    const cur = st.queue[st.idx];
    st.queue = st.queue.filter((e, i) => i <= st.idx || e.pid !== pid);
    if (cur.pid === pid) {
      st.queue.splice(st.idx, 1);
      if (st.idx < st.queue.length) {
        const nx = st.queue[st.idx];
        s.current = nx.pid;
        st.step = nx.roadOnly ? 'road' : 'settlement';
        st.lastVid = nx.roadOnly ? nx.vid : null;
      } else {
        st.step = 'settlement';
        st.lastVid = null;
        if (!st.fixing && st.blindActive) {
          resolveBlind(s);
          if (s.phase === 'setup') return;
        }
        beginTurns(s);
      }
    }
    return;
  }
  if (s.phase === 'discard' && !Object.keys(s.pendingDiscards).length) s.phase = s.config.rules.noRobber ? 'main' : 'robber';
  if (s.current === pid && s.phase !== 'gameOver') {
    s.pendingDiscards = {};
    advanceTurn(s);
  }
};

// actions that leave the trade on the table when the current player makes them
const TRADE_ACTIONS = new Set(['proposeTrade', 'respondTrade', 'counterTrade', 'confirmTrade', 'cancelTrade']);

export function applyAction(s, a) {
  const previousEffects = s.fx;
  const closesTrade = s.trade && a?.pid === s.current && !TRADE_ACTIONS.has(a.type);
  try {
    const h = H[a && a.type];
    if (!h) fail('Unknown action.');
    if (typeof a.pid !== 'number' || !s.players[a.pid]) fail('Invalid player.');
    if (s.phase === 'gameOver') fail('The game is over.');
    s.fx = [];
    h(s, a);
    if (closesTrade) s.trade = null;
    s.actions++;
    checkWin(s);
    return { ok: true };
  } catch (e) {
    if (e instanceof Blocked) {
      s.actions++;
      return { ok: true, blocked: true };
    }
    if (e instanceof GameError) {
      s.fx = previousEffects;
      return { ok: false, error: e.m };
    }
    throw e;
  }
}

export { TILE_INFO };
