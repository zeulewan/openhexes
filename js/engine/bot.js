// Heuristic AI. botAct(state, pid) returns the next action for that bot, or null
// when it is waiting for someone else (e.g. answers to its trade offer).
import { RES, COSTS, pips } from './constants.js';
import {
  canAfford, handSize, openEnded, playerHandSize, developmentCardsLeft, victoryPoints, tradeRatio, playableDev, pendingActors,
  legalSetupSettlements, legalSetupRoads, legalRoads, legalSettlements, legalCities,
  legalRobberTiles, stealTargets, zeroRes, viewFor, legalSetupShips, legalShips, legalPirateTiles, pirateVictims,
} from './game.js';
import { isShip } from './seafaring.js';

const LEVELS = {
  easy: { noise: 1.6, trade: 0.2, dev: 0.4 },
  normal: { noise: 0.35, trade: 0.7, dev: 0.8 },
  hard: { noise: 0.05, trade: 1, dev: 1 },
};

// Deterministic per-state noise so simulations are reproducible.
function noise(s, salt) {
  let h = (s.actions + 1) * 374761393 + salt * 668265263 + (s.rng?.s | 0);
  h = (h ^ (h >>> 13)) * 1274126177;
  h ^= h >>> 16;
  return ((h >>> 0) % 10000) / 10000;
}

const RES_W = { wood: 1, brick: 1, sheep: 0.85, wheat: 1.1, ore: 1.05, gold: 1.3, desert: 0 };

function tileValue(s, t) {
  if (!t.revealed) return 2.2;
  if (t.res === 'desert') return 0;
  const p = t.numRevealed ? pips(t.num) : 2.8;
  return p * RES_W[t.res] * (t.id === s.board.robber ? 0.5 : 1);
}

function production(s, pid) {
  const prod = zeroRes();
  for (const k in s.buildings) {
    const b = s.buildings[k];
    if (b.owner !== pid) continue;
    for (const h of s.board.vertices[k].hexes) {
      const t = s.board.tiles[h];
      if (t.revealed && RES.includes(t.res) && t.numRevealed) prod[t.res] += pips(t.num) * (b.type === 'city' ? 2 : 1);
    }
  }
  return prod;
}

function vertexScore(s, pid, v, prod) {
  const V = s.board.vertices[v];
  let score = 0;
  const kinds = new Set();
  for (const h of V.hexes) {
    const t = s.board.tiles[h];
    score += tileValue(s, t);
    if (t.revealed && RES.includes(t.res)) kinds.add(t.res);
  }
  for (const k of kinds) if (!prod[k]) score += 1.3;
  if (V.port !== null && V.port !== undefined) {
    const port = s.board.ports[V.port];
    score += port.type === 'any' ? 1 : prod[port.type] >= 4 ? 2.2 : 0.4;
  }
  return score;
}

function best(items, score) {
  let bi = null, bs = -Infinity;
  for (const it of items) {
    const sc = score(it);
    if (sc > bs) {
      bs = sc;
      bi = it;
    }
  }
  return bi;
}

function lvl(s, pid) {
  return LEVELS[s.players[pid].level] || LEVELS.normal;
}

// ---------- setup ----------
function setupSettlement(s, pid) {
  const L = lvl(s, pid);
  const prod = production(s, pid);
  const cands = legalSetupSettlements(s, pid);
  // blind: nobody sees the others, so spread out instead of all rushing the same top spot
  const spread = s.setup.blindActive ? 3.5 + L.noise * 3 : L.noise * 3;
  return best(cands, v => vertexScore(s, pid, v, prod) + noise(s, v + pid * 7919) * spread);
}

function openFor(s, v) {
  return s.board.vertices[v].hexes.length && !s.buildings[v] && !s.board.vertices[v].adj.some(u => s.buildings[u]);
}

function roadTargetScore(s, pid, e, from, prod) {
  const E = s.board.edges[e];
  const u = E.a === from ? E.b : E.a;
  let sc = 0;
  for (const w of s.board.vertices[u].adj) if (w !== from && openFor(s, w)) sc = Math.max(sc, vertexScore(s, pid, w, prod));
  if (openFor(s, u)) sc = Math.max(sc, vertexScore(s, pid, u, prod) * 0.4);
  return sc;
}

function setupRoad(s, pid) {
  const prod = production(s, pid);
  const from = s.setup.lastVid;
  return best(legalSetupRoads(s, pid), e => roadTargetScore(s, pid, e, from, prod) + noise(s, e) * 0.5);
}

// ---------- main helpers ----------
function missing(res, cost) {
  const m = {};
  let n = 0;
  for (const [r, k] of Object.entries(cost)) {
    const d = k - (res[r] || 0);
    if (d > 0) {
      m[r] = d;
      n += d;
    }
  }
  return { m, n };
}

function bestRoad(s, pid) {
  if (s.players[pid].roadsLeft <= 0) return null;
  const prod = production(s, pid);
  const roads = legalRoads(s, pid);
  if (!roads.length) return null;
  let bi = null, bs = 0;
  const rival = v => s.buildings[v] && s.buildings[v].owner !== pid;
  for (const e of roads) {
    const E = s.board.edges[e];
    // a road into a rival's house is a dead end that looks like it runs through it
    if (rival(E.a) || rival(E.b)) continue;
    const linked = v => s.buildings[v]?.owner === pid || s.board.vertices[v].edges.some(x => s.roads[x] === pid && !isShip(s, x));
    // extend toward good open spots (only from the end the road grows out of)
    let sc = 0;
    for (const [from, to] of [[E.a, E.b], [E.b, E.a]]) {
      if (!linked(from)) continue;
      if (openFor(s, to)) sc = Math.max(sc, vertexScore(s, pid, to, prod));
      for (const w of s.board.vertices[to].adj) if (w !== from && openFor(s, w)) sc = Math.max(sc, vertexScore(s, pid, w, prod) * 0.55);
    }
    sc += noise(s, e) * 0.3;
    if (sc > bs) {
      bs = sc;
      bi = e;
    }
  }
  return bi;
}

// Search out from every legal launch. Prefer a productive shore within a few
// crossings over sailing in circles or building back towards an existing site.
function bestShip(s, pid, setup = false) {
  if (!s.ships || !s.players[pid].shipsLeft) return null;
  const launches = setup ? legalSetupShips(s, pid) : legalShips(s, pid);
  if (!launches.length) return null;
  const { vertices, edges, pirate } = s.board;
  const network = v => s.buildings[v]?.owner === pid || vertices[v].edges.some(e => s.roads[e] === pid && isShip(s, e));
  const prod = production(s, pid), queue = [], visited = new Set();
  const enqueue = (v, launch, distance) => {
    if (visited.has(v) || s.buildings[v] || network(v)) return;
    visited.add(v);
    queue.push({ v, launch, distance });
  };
  for (const launch of launches) {
    const { a, b } = edges[launch];
    enqueue(a, launch, 1);
    enqueue(b, launch, 1);
  }
  let choice = null, score = 0;
  for (const { v, launch, distance } of queue) {
    if (openFor(s, v)) {
      const value = (vertexScore(s, pid, v, prod) + 1) / distance;
      if (value > score) { score = value; choice = launch; }
    }
    if (distance >= Math.min(6, s.players[pid].shipsLeft)) continue;
    for (const eid of vertices[v].edges) {
      const e = edges[eid];
      if (s.roads[eid] == null && e.seas.length && !e.seas.includes(pirate))
        enqueue(e.a === v ? e.b : e.a, launch, distance + 1);
    }
  }
  return choice;
}

function chooseTarget(s, pid) {
  const p = s.players[pid];
  const opts = [];
  const hasSett = Object.values(s.buildings).some(b => b.owner === pid && b.type === 'settlement');
  const spots = p.settlementsLeft > 0 ? legalSettlements(s, pid) : [];
  if (p.citiesLeft > 0 && hasSett) opts.push({ what: 'city', cost: COSTS.city, w: 0.1 });
  if (spots.length) opts.push({ what: 'settlement', cost: COSTS.settlement, w: 0 });
  else if (p.roadsLeft > 0 && p.settlementsLeft > 0 && bestRoad(s, pid) !== null) opts.push({ what: 'road', cost: COSTS.road, w: 0.3 });
  if (!spots.length && p.settlementsLeft > 0 && bestShip(s, pid) !== null) opts.push({ what: 'ship', cost: COSTS.ship, w: 0.4 });
  if (developmentCardsLeft(s)) opts.push({ what: 'dev', cost: COSTS.dev, w: 1.2 });
  if (!opts.length) return null;
  return best(opts, o => -(missing(p.res, o.cost).n + o.w));
}

function surplus(res, cost) {
  const out = {};
  for (const r of RES) out[r] = res[r] - ((cost && cost[r]) || 0);
  return out;
}

function tryDevPlay(s, pid) {
  const L = lvl(s, pid);
  const playable = playableDev(s, pid);
  if (!playable.length || noise(s, 7) > L.dev) return null;
  const p = s.players[pid];
  if (playable.includes('knight')) {
    const robberOnMe = s.board.robber >= 0 && s.board.tiles[s.board.robber].verts.some(v => s.buildings[v] && s.buildings[v].owner === pid);
    const la = s.largestArmy;
    const armyGrab = la.owner !== pid && p.knights + 1 >= 3 && p.knights + 1 > la.count;
    if (robberOnMe || armyGrab || (s.phase === 'main' && p.dev.filter(c => c.type === 'knight').length >= 2))
      return { type: 'playDev', pid, card: 'knight' };
  }
  if (s.phase !== 'main') return null;
  if (playable.includes('monopoly')) {
    const count = r => s.players.reduce((sum, p) => sum + (p.id === pid ? 0 : (p.res?.[r] ?? 0)), 0);
    const r = best(RES, count);
    const tot = count(r);
    if (tot >= 3) return { type: 'playDev', pid, card: 'monopoly', res: r };
  }
  if (playable.includes('yearOfPlenty')) {
    const t = chooseTarget(s, pid);
    const want = [];
    if (t) for (const [r, k] of Object.entries(missing(p.res, t.cost).m)) for (let i = 0; i < k; i++) want.push(r);
    while (want.length < 2) want.push(best(RES, r => s.bank[r] - p.res[r]));
    const pickTwo = want.slice(0, 2);
    const need = {};
    pickTwo.forEach(r => (need[r] = (need[r] || 0) + 1));
    if (Object.entries(need).every(([r, k]) => s.bank[r] >= k)) return { type: 'playDev', pid, card: 'yearOfPlenty', res: pickTwo };
  }
  if (playable.includes('roadBuilding') && (bestRoad(s, pid) !== null || bestShip(s, pid) !== null)) return { type: 'playDev', pid, card: 'roadBuilding' };
  if (playable.includes('knight') && noise(s, 11) < 0.3) return { type: 'playDev', pid, card: 'knight' };
  return null;
}

function mainAction(s, pid) {
  const p = s.players[pid];
  const L = lvl(s, pid);
  const target = s.config.rules.vpTarget;

  if (s.trade && s.trade.from === pid) {
    const t = s.trade;
    const accepted = t.to.find(id => t.responses[id] === 'accept');
    if (accepted != null) return { type: 'confirmTrade', pid, tradeId: t.id, with: accepted };
    for (const id of t.to) {
      const counter = t.counters?.[id];
      if (counter && wantsTrade(s, pid, id, counter.give, counter.get)) {
        return { type: 'confirmTrade', pid, tradeId: t.id, with: id, counterId: counter.id };
      }
    }
    if (Object.values(t.responses).every(r => r !== null)) return { type: 'cancelTrade', pid, tradeId: t.id };
    return null; // waiting for answers
  }

  const dev = tryDevPlay(s, pid);
  if (dev) return dev;

  if (p.citiesLeft > 0 && canAfford(p.res, COSTS.city)) {
    const prod = production(s, pid);
    const c = best(legalCities(s, pid), v => vertexScore(s, pid, v, prod));
    if (c !== null) return { type: 'build', pid, what: 'city', at: c };
  }
  const spots = p.settlementsLeft > 0 ? legalSettlements(s, pid) : [];
  if (spots.length && canAfford(p.res, COSTS.settlement)) {
    const prod = production(s, pid);
    return { type: 'build', pid, what: 'settlement', at: best(spots, v => vertexScore(s, pid, v, prod) + noise(s, v) * L.noise) };
  }
  if (s.ships && !spots.length && p.settlementsLeft > 0 && canAfford(p.res, COSTS.ship)) {
    const at = bestShip(s, pid);
    if (at !== null) return { type: 'build', pid, what: 'ship', at };
  }
  if (p.roadsLeft > 0 && canAfford(p.res, COSTS.road)) {
    const richInRoad = p.res.wood >= 3 && p.res.brick >= 3;
    const raceRoad = p.roadLen >= 4 && s.longestRoad.owner !== pid && p.roadLen + 1 > s.longestRoad.len;
    if ((!spots.length && p.settlementsLeft > 0) || richInRoad || raceRoad) {
      const e = bestRoad(s, pid);
      if (e !== null) return { type: 'build', pid, what: 'road', at: e };
    }
  }
  const tgt = chooseTarget(s, pid);
  if (developmentCardsLeft(s) && canAfford(p.res, COSTS.dev)) {
    const keep = tgt && tgt.what !== 'dev' ? surplus(p.res, tgt.cost) : null;
    const spare = !keep || (keep.sheep >= 1 && keep.wheat >= 1 && keep.ore >= 1);
    if (spare || !tgt || tgt.what === 'dev' || victoryPoints(s, pid) >= target - 2) return { type: 'buyDev', pid };
  }

  // trade toward target
  if (tgt) {
    const { m, n } = missing(p.res, tgt.cost);
    if (n > 0) {
      const sp = surplus(p.res, tgt.cost);
      for (const need of Object.keys(m)) {
        if (s.bank[need] < 1) continue;
        const give = best(RES.filter(r => r !== need && sp[r] >= tradeRatio(s, pid, r)), r => sp[r] - tradeRatio(s, pid, r));
        if (give) return { type: 'bankTrade', pid, give, get: need };
      }
      const traded = p.tradeTurn === s.turn ? p.tradeCount : 0;
      if (traded < 1 && n <= 2 && noise(s, 3) < L.trade) {
        const need = Object.keys(m)[0];
        const give = best(RES.filter(r => r !== need && sp[r] >= 1), r => sp[r]);
        if (give) return { type: 'proposeTrade', pid, give: { [give]: 1 }, get: { [need]: 1 } };
      }
    }
  }
  return { type: 'endTurn', pid };
}

function respond(s, pid) {
  const t = s.trade;
  const me = s.players[pid];
  const reject = { type: 'respondTrade', pid, accept: false, tradeId: t.id };
  if (!openEnded(t)) return { ...reject, accept: wantsTrade(s, pid, t.from, t.give, t.get) };
  const give = { ...t.get }, get = { ...t.give };
  const sp = surplus(me.res, chooseTarget(s, pid)?.cost);
  if (!handSize(give)) {
    const res = best(RES.filter(r => !get[r] && sp[r] > 0), r => sp[r]);
    if (!res) return reject;
    give[res] = 1;
  } else {
    const res = best(RES.filter(r => !give[r]), r => -sp[r]);
    if (!res) return reject;
    get[res] = Math.min(handSize(give), s.bankTotal);
  }
  return wantsTrade(s, pid, t.from, get, give) ? { type: 'counterTrade', pid, tradeId: t.id, give, get } : reject;
}

function wantsTrade(s, pid, other, receive, pay) {
  const me = s.players[pid];
  if (!canAfford(me.res, pay)) return false;
  if (victoryPoints(s, other, false) >= s.config.rules.vpTarget - 2) return false;
  const L = lvl(s, pid);
  if (me.level === 'easy') return noise(s, pid + 50) < 0.35;
  const tgt = chooseTarget(s, pid);
  const cost = tgt ? tgt.cost : {};
  const { m } = missing(me.res, cost);
  const sp = surplus(me.res, cost);
  let gain = 0, loss = 0;
  for (const r of RES) {
    gain += Math.min(receive[r], m[r] || 0) * 1.5 + Math.max(0, receive[r] - (m[r] || 0)) * 0.5;
    loss += Math.max(0, pay[r] - Math.max(0, sp[r])) * 1.6 + Math.min(pay[r], Math.max(0, sp[r])) * 0.6;
  }
  return gain > loss + (L === LEVELS.hard ? 0.2 : 0);
}

function discard(s, pid) {
  const p = s.players[pid];
  let need = s.pendingDiscards[pid];
  const tgt = chooseTarget(s, pid);
  const hand = { ...p.res };
  const out = zeroRes();
  while (need > 0) {
    const r = best(RES.filter(x => hand[x] > 0), x => hand[x] - ((tgt && tgt.cost[x]) || 0) * 1.5);
    hand[r]--;
    out[r]++;
    need--;
  }
  return { type: 'discard', pid, res: out };
}

function robber(s, pid) {
  const tiles = legalRobberTiles(s, pid);
  if (s.ships && (!tiles.length || noise(s, 47) < 0.35)) {
    const seas = legalPirateTiles(s, pid);
    const targets = seas.filter(id => pirateVictims(s, pid, id).length && !s.board.sea[id].edges.some(e => isShip(s, e) && s.roads[e] === pid));
    if (targets.length || (!tiles.length && seas.length)) {
      const tile = best(targets.length ? targets : seas, id => pirateVictims(s, pid, id).length + noise(s, id));
      const victim = best(pirateVictims(s, pid, tile), id => victoryPoints(s, id, false));
      return { type: 'movePirate', pid, tile, victim };
    }
  }
  const scoreTile = id => {
    const t = s.board.tiles[id];
    let sc = 0;
    for (const v of t.verts) {
      const b = s.buildings[v];
      if (!b) continue;
      const w = (b.type === 'city' ? 2 : 1) * (t.numRevealed ? pips(t.num) : 2.5);
      if (b.owner === pid) sc -= w * 3;
      else sc += w * (1 + victoryPoints(s, b.owner, false) / 5) + (playerHandSize(s.players[b.owner]) ? 1 : 0);
    }
    return sc + noise(s, id) * 0.2;
  };
  // sending it straight back to the tile it just left looks like it never moved
  const away = tiles.filter(id => id !== s.board.robberFrom);
  const tile = best(away.length ? away : tiles, scoreTile);
  const victims = stealTargets(s, pid, tile);
  const victim = victims.length ? best(victims, v => victoryPoints(s, v, false) * 2 + playerHandSize(s.players[v]) * 0.3) : undefined;
  return { type: 'moveRobber', pid, tile, victim };
}

export function botAct(real, pid) {
  if (real.phase === 'gameOver') return null;
  const s = viewFor(real, pid); // in fog mode bots only know what they can see
  if (!pendingActors(s).includes(pid)) return null;
  if (s.phase === 'gold') {
    const cards = s.players[pid].res;
    const res = best(RES.filter(r => s.bank[r] > 0), r => -cards[r] + noise(s, RES.indexOf(r)));
    return { type: 'chooseGold', pid, res };
  }
  if (s.phase === 'discard') return s.pendingDiscards[pid] ? discard(s, pid) : null;
  if (s.trade && s.trade.from !== pid && s.trade.responses[pid] == null) return respond(s, pid);
  if (s.phase === 'setup') {
    if (s.setup.queue[s.setup.idx].pid !== pid) return null;
    if (s.setup.step === 'settlement') {
      const v = setupSettlement(s, pid);
      return v === null ? null : { type: 'placeSettlement', pid, vid: v };
    }
    if (s.ships && noise(s, 91) < 0.5) {
      const ship = bestShip(s, pid, true);
      if (ship !== null) return { type: 'placeShip', pid, eid: ship };
    }
    const e = setupRoad(s, pid);
    return e === null ? null : { type: 'placeRoad', pid, eid: e };
  }
  if (s.current !== pid) return null;
  switch (s.phase) {
    case 'roll': {
      const dev = tryDevPlay(s, pid);
      return dev && dev.card === 'knight' ? dev : { type: 'roll', pid };
    }
    case 'robber':
      return robber(s, pid);
    case 'roadBuilding': {
      const ship = bestShip(s, pid);
      if (ship !== null) return { type: 'build', pid, what: 'ship', at: ship };
      const e = bestRoad(s, pid);
      if (e !== null) return { type: 'build', pid, what: 'road', at: e };
      const any = s.players[pid].roadsLeft > 0 ? legalRoads(s, pid) : [];
      return any.length ? { type: 'build', pid, what: 'road', at: any[0] } : { type: 'endRoadBuilding', pid };
    }
    case 'main':
      return mainAction(s, pid);
  }
  return null;
}
