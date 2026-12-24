import test from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../js/app.js';
import { Net } from '../js/net.js';
import { defaultConfig, PRESETS } from '../js/engine/config.js';
import { createGame, applyAction, legalPirateTiles, legalRobberTiles, pirateVictims, legalSetupShips, legalSetupSettlements } from '../js/engine/game.js';

function voyage() {
  const config = defaultConfig();
  PRESETS.find(p => p.id === 'seafaring').apply(config);
  config.seed = 2391;
  config.rules.randomStart = false;
  return config;
}

function channel() {
  return { open: true, packets: [],
    send(msg) { this.packets.push(structuredClone(msg)); },
    last(type) { return this.packets.findLast(msg => msg.type === type); },
    close() { this.open = false; },
  };
}

function hostRoom(t) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const node = { append() {}, setAttribute() {}, classList: { add() {} }, remove() {} };
  globalThis.document = { body: node, querySelector: () => null, createElement: () => node, createTextNode: () => node };
  const host = App.net = Object.assign(new Net(), { active: true, role: 'host', saveMatch: () => true });
  host.guests = [{ seat: null, name: 'Guest', token: 'seat1', connected: true, conn: channel() }];
  host.spectators = [{ seat: -1, name: 'Spectator', connected: true, conn: channel() }];
  t.after(() => { delete globalThis.document; App.state = App.net = null; });
  return host;
}

test('a pirate steals from an adjacent fleet, spends a knight once, and leaves the robber in place', () => {
  const s = createGame(voyage());
  Object.assign(s, { phase: 'roll', turn: 5 });
  const p = s.players[0], start = s.board.robber;
  const pirateStart = s.board.pirate;
  assert.ok(pirateStart >= 0);
  const [first, second, third] = s.board.sea[0].edges;
  p.dev = [{ type: 'knight', turn: 3 }];
  for (const [i, eid] of [first, second, third].entries()) {
    s.roads[eid] = i + 1;
    s.ships[eid] = 0;
    s.players[i + 1].shipsLeft--;
  }
  s.players[1].res.wheat = 1;
  s.players[2].res.wood = 1;
  const knight = { type: 'playDev', pid: 0, card: 'knight' };
  const move = { type: 'movePirate', tile: 0, pid: 0 };
  assert.equal(applyAction(s, move).ok, false);
  assert.ok(applyAction(s, knight).ok);
  assert.ok(applyAction(s, { type: 'cancelKnight', pid: 0 }).ok);
  assert.equal(p.dev.length, 1);
  assert.equal(s.board.pirate, pirateStart);
  assert.ok(applyAction(s, knight).ok);
  assert.deepEqual(pirateVictims(s, 0, 0), [1, 2]);
  s.config.rules.friendlyRobber = true;
  assert.deepEqual(pirateVictims(s, 0, 0), []);
  assert.ok(!legalPirateTiles(s, 0).includes(0));
  s.config.rules.friendlyRobber = false;
  for (const invalid of [move, { ...move, tile: -2 }, { ...move, pid: 1 }, { ...move, victim: 3 }]) {
    const before = structuredClone(s);
    assert.equal(applyAction(s, invalid).ok, false);
    assert.deepEqual(s, before);
  }
  assert.ok(applyAction(s, { ...move, victim: 1 }).ok);
  assert.equal(s.phase, 'roll');
  assert.equal(s.board.robber, start);
  assert.equal(s.board.pirate, 0);
  assert.ok(!legalPirateTiles(s, 0).includes(0));
  assert.equal(p.dev.length, 0);
  assert.equal(p.knights, 1);
  assert.equal(p.res.wheat, 1);
  assert.equal(s.players[1].res.wheat, 0);
  assert.equal(s.players[2].res.wood, 1);
  assert.equal(applyAction(s, move).ok, false);
});

test('a mixed-version table can stay together and choose classic without starting an incompatible match', t => {
  const host = hostRoom(t), cfg = voyage();
  cfg.players[1].kind = 'remote';
  assert.equal(host.startGame(cfg), false);
  host.guests[0].seafaring = 1;
  assert.equal(host.startGame(cfg), false);
  assert.equal(App.state, null);
  assert.equal(host.guests[0].seat, null);
  const guest = host.guests[0].conn, observer = host.spectators[0].conn;
  App.state = createGame(cfg);
  for (const type of ['hello', 'watch']) {
    const old = channel();
    host.onHostData(old, { type, token: 'seat1' });
    assert.ok(old.last('refused'));
    assert.equal(old.last('state'), undefined);
  }
  assert.equal(guest.open, true);
  assert.equal(observer.open, true);
  App.state = createGame(defaultConfig());
  const legacy = channel();
  host.onHostData(legacy, { type: 'watch', token: 'classic' });
  assert.ok(legacy.last('welcome'));
  assert.equal(legacy.last('state').state.ships, undefined);
});

test('discovered coasts and setup ships reach guests and returning spectators together', t => {
  const host = hostRoom(t), config = voyage();
  config.modes.discovery = true;
  const s = App.state = createGame(config);
  const guest = host.guests[0], watcher = host.spectators[0];
  Object.assign(guest, { seat: 1, seafaring: 1 });
  Object.assign(watcher, { token: 'watcher', seafaring: 1 });
  host.broadcastState(s);
  const edge = s.board.edges.find(e => e.seas.length && e.hexes.length);
  assert.ok(legalSetupSettlements(s, 0).includes(edge.a));
  const tile = edge.hexes[0];
  assert.ok(!legalRobberTiles(s, 0).includes(tile));
  for (const { conn } of [guest, watcher]) {
    const hidden = conn.last('state').state.board.tiles[tile];
    assert.equal(hidden.res, null);
    assert.equal(hidden.num, null);
    assert.equal(conn.last('init').board.tiles, undefined);
    assert.deepEqual(conn.last('init').board.edges[edge.id].seas, edge.seas);
  }
  assert.ok(applyAction(s, { type: 'placeSettlement', pid: 0, vid: edge.a }).ok);
  assert.ok(legalSetupShips(s, 0).includes(edge.id));
  assert.ok(applyAction(s, { type: 'placeShip', pid: 0, eid: edge.id }).ok);
  s.board.pirate = 0;
  host.broadcastState(s);
  const firstWatcher = watcher.conn;
  const reconnect = channel();
  host.onHostData(reconnect, { type: 'watch', token: 'watcher', seafaring: 1 });
  assert.equal(firstWatcher.open, false);
  for (const conn of [guest.conn, firstWatcher, reconnect]) {
    const view = conn.last('state').state;
    assert.equal(view.ships[edge.id], 0);
    assert.equal(view.roads[edge.id], 0);
    assert.equal(view.players[0].shipsLeft, 14);
    assert.equal(view.board.pirate, 0);
    assert.equal(view.board.tiles[tile].res, s.board.tiles[tile].res);
    assert.equal(view.board.tiles[tile].num, s.board.tiles[tile].num);
  }
  assert.deepEqual(guest.conn.last('state').state.fx, s.fx);
  s.config.modes.fog = true;
  host.broadcastState(s);
  for (const { conn } of [guest, watcher]) {
    const view = conn.last('state').state;
    assert.deepEqual(view.ships, {});
    assert.deepEqual(view.roads, {});
    assert.deepEqual(view.fx, []);
  }
});

test('gold counts synchronize but only the chooser sees the selected resource in the effects', t => {
  const host = hostRoom(t);
  const c = voyage();
  c.rules.diceMode = 'balanced';
  const s = App.state = createGame(c);
  const gold = s.board.tiles.find(tile => tile.res === 'gold');
  for (const tile of s.board.tiles) tile.num = tile === gold ? 5 : 4;
  s.buildings[gold.verts[0]] = { owner: 1, type: 'city' };
  Object.assign(s, { phase: 'roll', turn: 1, round: 1, diceDeck: [[3, 2]], current: 0 });
  const guest = host.guests[0], watcher = host.spectators[0];
  Object.assign(guest, { seat: 1, seafaring: 1 });
  assert.ok(applyAction(s, { type: 'roll', pid: 0 }).ok);
  host.broadcastState(s);
  const latest = player => player.conn.last('state').state;
  assert.deepEqual(latest(guest).activeSeats, [1]);
  assert.deepEqual(latest(guest).goldQueue, [{ pid: 1, count: 2 }]);
  assert.ok(applyAction(s, { type: 'chooseGold', pid: 1, res: 'ore' }).ok);
  host.broadcastState(s);
  assert.deepEqual(latest(guest).fx[0].res, ['ore']);
  assert.deepEqual(latest(watcher).fx[0], { kind: 'fromBank', pid: 1, count: 1 });
  assert.equal(latest(watcher).players[1].res, undefined);
  assert.equal(latest(guest).goldQueue[0].count, 1);
  assert.ok(applyAction(s, { type: 'chooseGold', pid: 1, res: 'wood' }).ok);
  host.broadcastState(s);
  assert.equal(latest(guest).phase, 'main');
  assert.equal(latest(watcher).goldQueue, undefined);
});
