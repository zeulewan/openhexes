import assert from 'node:assert/strict';
import { webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';

// Exercise the same JavaScriptCore entry points used by GameStore, including
// native save restoration and automatic seat changes on a shared phone.
const source = readFileSync(new URL('../ios/OpenHexes/GameRuntime.js', import.meta.url), 'utf8');
const key = 'katanittes.save.v1';

function phone(options = {}) {
  const saved = new Map();
  const ctx = {
    localStorage: {
      getItem: k => saved.get(k) ?? null, setItem: (k, value) => saved.set(k, value), removeItem: k => saved.delete(k),
    },
    crypto: webcrypto, structuredClone,
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 2, clearTimeout() {},
    nativePublish(json) { ctx.game = JSON.parse(json).game; },
    nativeNotice(text, kind) { if (kind === 'error') throw new Error(text); },
  };
  runInNewContext(source, ctx);
  const app = ctx.gameRuntime;
  app.start();
  assert.ok(app.startGame(JSON.stringify({
    name: 'North', humans: 2, bots: 0, preset: 'seafaring', shape: 'homeWaters', placements: 2,
    timer: 0, randomStart: false, modes: ['seafaring'], seed: 810, ...options,
  })));
  return {
    get game() { return ctx.game; },
    state: () => JSON.parse(saved.get(key)),
    restore(state) { saved.set(key, JSON.stringify(state)); assert.ok(app.resume()); },
    send(action, fields = {}) { assert.ok(app.send(action, JSON.stringify(fields)), action); },
    victims(tile) { return JSON.parse(app.victimChoices(tile, true)); },
  };
}

function startWithShip() {
  const p = phone();
  const { board } = p.state();
  const vid = p.game.choices.placeSettlement.find(v => board.vertices[v].edges.some(e =>
    board.edges[e].seas.length && !board.edges[e].seas.includes(board.pirate)));
  p.send('placeSettlement', { vid });
  const { placeRoad, placeShip } = p.game.choices;
  assert.ok(placeRoad.length && placeShip.length);
  p.send('placeShip', { eid: placeShip[0] });
  assert.equal(p.game.seat, 1);
  assert.equal(p.game.ships[placeShip[0]], 0);
  for (let i = 0; i < 3; i++) {
    p.send('placeSettlement', { vid: p.game.choices.placeSettlement[0] });
    p.send('placeRoad', { eid: p.game.choices.placeRoad[0] });
  }
  assert.equal(p.game.phase, 'roll');
  return p;
}

test('iOS ship menus use legal origins, individual destinations and remaining ship count', () => {
  const p = startWithShip();
  const state = p.state();
  state.phase = 'main';
  Object.assign(state.players[0].res, { wood: 2, sheep: 2 });
  p.restore(state);
  const from = p.game.choices.moveShip[0];
  const to = p.game.shipMoves[from][0];
  p.send('moveShip', { from, to });
  assert.equal(p.game.ships[from], undefined);
  assert.equal(p.game.ships[to], p.game.turn);
  assert.deepEqual(p.game.choices.moveShip, []);
  assert.equal(p.game.shipsLeft, 14);
  p.send('build', { what: 'ship', at: p.game.choices.ship[0] });
  assert.equal(p.game.shipsLeft, 13);
  assert.equal(p.game.hand.wood, 1);
  assert.equal(p.game.hand.sheep, 1);
  assert.equal(p.game.placedBuilding, undefined);
});

test('iOS Road Building offers a ship and a road before rolling, including after resume', () => {
  const p = startWithShip();
  const state = p.state();
  state.players[0].dev = [{ type: 'roadBuilding', turn: 0 }];
  p.restore(state);
  const before = p.game.hand;
  p.send('playDev', { card: 'roadBuilding' });
  assert.equal(p.game.freeRoads, 2);
  p.send('build', { what: 'ship', at: p.game.choices.ship[0] });
  p.restore(p.state());
  assert.equal(p.game.freeRoads, 1);
  p.send('build', { what: 'road', at: p.game.choices.road[0] });
  assert.equal(p.game.phase, 'roll');
  assert.deepEqual(p.game.hand, before);
});

test('iOS distinguishes pirate actions from robber actions and can cancel or recall', () => {
  const p = startWithShip();
  const state = p.state();
  state.players[0].dev = [{ type: 'knight', turn: 0 }];
  state.players[1].res.wood = 1;
  const edge = state.board.edges.find(e => !e.hexes.length && !e.seas.includes(state.board.pirate) && !(e.id in state.roads));
  const tile = edge.seas[0];
  state.roads[edge.id] = 1;
  state.ships[edge.id] = 0;
  p.restore(state);
  p.send('playDev', { card: 'knight' });
  assert.ok(p.game.choices.moveRobber.length && p.game.choices.movePirate.includes(tile));
  assert.deepEqual(p.victims(tile), [1]);
  p.send('cancelKnight');
  assert.equal(p.game.phase, 'roll');
  p.send('playDev', { card: 'knight' });
  p.send('movePirate', { tile, victim: 1 });
  assert.equal(p.game.board.pirate, tile);
  assert.equal(p.game.board.robber, state.board.robber);
  assert.equal(p.game.phase, 'roll');
  p.restore(state);
  p.send('playDev', { card: 'knight' });
  p.send('movePirate', { tile: -1 });
  assert.equal(p.game.board.pirate, -1);
  assert.equal(p.game.phase, 'roll');
});

test('iOS passes the phone to each gold recipient and returns it to the roller', () => {
  const p = startWithShip();
  const state = p.state();
  const tile = state.board.tiles.find(t => t.res === 'gold');
  for (const t of state.board.tiles) t.num = t === tile ? 6 : 4;
  state.buildings[tile.verts[0]] = { owner: 0, type: 'settlement' };
  state.buildings[tile.verts[3]] = { owner: 1, type: 'city' };
  state.config.rules.diceMode = 'balanced';
  state.diceDeck = [[3, 3]];
  p.restore(state);
  p.send('roll');
  assert.equal(p.game.goldPlayer, 0);
  p.send('chooseGold', { res: 'wood' });
  assert.equal(p.game.current, 0);
  assert.equal(p.game.seat, 1);
  assert.equal(p.game.goldPlayer, 1);
  assert.equal(p.game.goldCount, 2);
  assert.ok(p.game.acting);
  p.send('chooseGold', { res: 'wheat' });
  p.restore(p.state());
  assert.equal(p.game.goldCount, 1);
  p.send('chooseGold', { res: 'sheep' });
  assert.equal(p.game.phase, 'main');
  assert.equal(p.game.seat, 0);
  assert.equal(p.game.goldCount, 0);
});

test('iOS keeps hidden coastal terrain and Classic ship controls out of snapshots', () => {
  const coast = phone({ modes: ['seafaring', 'discovery'] }).game;
  assert.ok(coast.board.tiles.some(t => t.res === null && t.num === null));
  const p = phone({ preset: 'classic', shape: 'classic', modes: [] });
  assert.equal(p.game.seafaring, false);
  assert.equal(p.game.board.sea, undefined);
  p.send('placeSettlement', { vid: p.game.choices.placeSettlement[0] });
  assert.ok(p.game.choices.placeRoad.length);
  assert.equal(p.game.choices.placeShip, undefined);
});
