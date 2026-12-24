import { corner, hexCenter, hk, pkey } from './board.js';

// The decorative coastal rings don't always meet on island maps. Fill the
// space between them, clipped to the three hex axes and the existing viewport.
function connectSeas({ tiles, sea }) {
  const cells = [...tiles, ...sea];
  const taken = new Set(cells.map(t => hk(t.q, t.r)));
  const range = f => [Math.min(...cells.map(f)), Math.max(...cells.map(f))];
  const [q0, q1] = range(t => t.q);
  const [r0, r1] = range(t => t.r);
  const [s0, s1] = range(t => t.q + t.r);
  const [u0, u1] = range(t => 2 * t.q + t.r);
  for (let r = r0; r <= r1; r++) {
    const first = Math.max(q0, s0 - r, Math.ceil((u0 - r) / 2));
    const last = Math.min(q1, s1 - r, Math.floor((u1 - r) / 2));
    for (let q = first; q <= last; q++) {
      if (!taken.has(hk(q, r))) sea.push({ q, r, ...hexCenter(q, r) });
    }
  }
}

// Append to the existing graph so land, ports and coastal edge IDs stay stable.
// Keep sea indices separate from land hexes used for production and visibility.
export function addSeaRoutes(board) {
  const { sea, vertices, edges } = board;
  connectSeas(board);
  const points = new Map(vertices.map(v => [pkey(v), v.id]));
  const links = new Map(edges.map(e => [hk(e.a, e.b), e.id]));
  for (const edge of edges) edge.seas = [];
  sea.forEach((tile, id) => {
    tile.id = id;
    tile.verts = Array.from({ length: 6 }, (_, i) => {
      const p = corner(tile.q, tile.r, i);
      const key = pkey(p);
      if (!points.has(key)) {
        points.set(key, vertices.length);
        vertices.push({ id: vertices.length, ...p, hexes: [], adj: [], edges: [], port: null });
      }
      return points.get(key);
    });
    tile.edges = tile.verts.map((v, i) => {
      const w = tile.verts[(i + 1) % 6];
      const a = Math.min(v, w), b = Math.max(v, w);
      const key = hk(a, b);
      if (!links.has(key)) {
        const eid = edges.length;
        links.set(key, eid);
        edges.push({ id: eid, a, b, hexes: [], seas: [] });
        vertices[a].edges.push(eid);
        vertices[b].edges.push(eid);
        vertices[a].adj.push(b);
        vertices[b].adj.push(a);
      }
      const eid = links.get(key);
      edges[eid].seas.push(id);
      return eid;
    });
  });
  board.pirate ??= -1;
  return board;
}

// A single sea edge can link two shores. Only land edges join an island.
export function markIslands(board) {
  let next = 0;
  for (const start of board.vertices) {
    if (!start.hexes.length || start.island != null) continue;
    const queue = [start];
    start.island = next++;
    for (const v of queue) {
      for (const eid of v.edges) {
        const edge = board.edges[eid];
        if (!edge.hexes.length) continue;
        const other = board.vertices[edge.a === v.id ? edge.b : edge.a];
        if (other.island != null) continue;
        other.island = start.island;
        queue.push(other);
      }
    }
  }
  return board;
}

function occupiedIslands(s, pid) {
  const ids = new Set();
  for (const vid in s.buildings) {
    if (s.buildings[vid].owner !== pid) continue;
    const island = s.board.vertices[vid].island;
    if (island != null) ids.add(island);
  }
  return ids;
}

// Snapshot just the starting islands, after any secret placements are settled.
export function recordHomeIslands(s) {
  if (s.board.vertices[0]?.island == null) return;
  for (const p of s.players) p.homeIslands ??= [...occupiedIslands(s, p.id)].sort((a, b) => a - b);
}

export function islandPoints(s, pid) {
  const home = s.players[pid]?.homeIslands;
  if (!home || s.phase === 'setup') return 0;
  const occupied = occupiedIslands(s, pid);
  for (const id of home) occupied.delete(id);
  return occupied.size * 2;
}

// All routes share the same ownership map. Setup ships carry turn zero.
export const isShip = (s, eid) => s.ships?.[eid] != null;

// Path search already checks ownership and edge reuse. A rival building can
// terminate a trail, and only our own building can transfer between land and sea.
export function canJoinRoutes(s, pid, vid, from, to) {
  if (from == null) return true;
  const building = s.buildings[vid];
  return building ? building.owner === pid : isShip(s, from) === isShip(s, to);
}

function enabled(s, pid) {
  return s.config.modes.seafaring && s.players[pid] && !s.players[pid].retired;
}

function navigable(s, eid) {
  const seas = Number.isInteger(eid) && s.board.edges[eid]?.seas;
  return !!seas?.length && !seas.includes(s.board.pirate);
}

export function canSetupShip(s, pid, eid) {
  if (!enabled(s, pid) || !s.setup || s.setup.blindActive || !(s.players[pid].shipsLeft > 0)) return false;
  const v = s.setup.lastVid;
  return s.buildings[v]?.owner === pid && navigable(s, eid) && s.roads[eid] == null &&
    (s.board.edges[eid].a === v || s.board.edges[eid].b === v);
}

export function legalSetupShips(s, pid) {
  const v = s.board.vertices[s.setup?.lastVid];
  return v ? v.edges.filter(e => canSetupShip(s, pid, e)) : [];
}

function hasShipAt(s, pid, vid, ignore) {
  return s.board.vertices[vid].edges.some(e => e !== ignore && s.roads[e] === pid && isShip(s, e));
}

function canAttach(s, pid, eid, ignore) {
  if (!navigable(s, eid) || s.roads[eid] != null) return false;
  const { a, b } = s.board.edges[eid];
  return [a, b].some(v => {
    const building = s.buildings[v];
    return building ? building.owner === pid : hasShipAt(s, pid, v, ignore);
  });
}

export function canBuildShip(s, pid, eid) {
  return !!enabled(s, pid) && s.players[pid].shipsLeft > 0 && canAttach(s, pid, eid);
}

export function legalShips(s, pid) {
  if (!enabled(s, pid) || !(s.players[pid].shipsLeft > 0)) return [];
  return s.board.edges.filter(e => canAttach(s, pid, e.id)).map(e => e.id);
}

function canLift(s, pid, from) {
  if (!enabled(s, pid) || s.current !== pid || s.phase !== 'main' || s.paused ||
      s.shipMovedTurn === s.turn || !navigable(s, from) || s.roads[from] !== pid ||
      !isShip(s, from) || s.ships[from] >= s.turn) return false;
  const { a, b } = s.board.edges[from];
  return [a, b].some(v => s.buildings[v]?.owner !== pid && !hasShipAt(s, pid, v, from));
}

export function canMoveShip(s, pid, from, to) {
  return canLift(s, pid, from) && canAttach(s, pid, to, from);
}

export function legalShipMoves(s, pid, from) {
  if (!canLift(s, pid, from)) return [];
  return s.board.edges.filter(e => canAttach(s, pid, e.id, from)).map(e => e.id);
}

export function movableShips(s, pid) {
  return Object.keys(s.ships || {}).map(Number).filter(from =>
    canLift(s, pid, from) && s.board.edges.some(e => canAttach(s, pid, e.id, from)));
}

export function pirateVictims(s, pid, seaId) {
  const victims = new Set();
  if (!enabled(s, pid) || !Number.isInteger(seaId)) return [];
  for (const eid of s.board.sea[seaId]?.edges || []) {
    const owner = s.roads[eid];
    if (owner !== pid && isShip(s, eid) && s.players[owner] && !s.players[owner].retired) victims.add(owner);
  }
  return [...victims];
}
