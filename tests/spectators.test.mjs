import test from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../js/app.js';
import { Net } from '../js/net.js';
import { defaultConfig } from '../js/engine/config.js';
import { createGame } from '../js/engine/game.js';

function channel() {
  return {
    open: true, packets: [], send(msg) { this.packets.push(structuredClone(msg)); },
    latest(type) { return this.packets.findLast(msg => msg.type === type); },
    close() { this.open = false; },
  };
}

function hostTable(t, fog = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const node = { append() {}, setAttribute() {}, classList: { add() {} }, remove() {} };
  globalThis.document = { body: node, querySelector: () => null, createElement: () => node, createTextNode: () => node };
  const cfg = defaultConfig();
  cfg.rules.randomStart = false;
  cfg.modes.fog = fog;
  const host = App.net = Object.assign(new Net(), { active: true, role: 'host', code: 'ABC23', saveMatch: () => true });
  host.guests = [{ seat: 1, token: 'private-guest', connected: true, conn: channel() }];
  host.guestLimit = 1;
  const s = App.state = createGame(cfg);
  s.phase = 'main';
  s.current = 0;
  s.players[0].res.ore = 3;
  s.players[1].dev = [{ type: 'vp', turn: 0 }];
  s.board.robber = 0;
  s.buildings[0] = { owner: 0, type: 'city' };
  s.roads[0] = 0;
  s.blind = [{ pid: 1, vid: 20, eid: 19 }];
  s.trade = { id: 1, from: 0, to: [1], give: { ore: 1 }, get: {}, responses: { 1: null }, counters: {} };
  host.broadcastState(s);
  t.after(() => { delete globalThis.document; App.state = App.net = null; });
  return { host, s };
}

test('watching a full match grants a public view without a seat, a vote or access to actions', t => {
  const { host, s } = hostTable(t);
  const conn = channel();
  host.onHostData(conn, { type: 'watch', name: 'Observer', token: 'watcher' });
  const { state, seat, meta } = conn.latest('state');
  assert.equal(seat, -1);
  assert.deepEqual(meta.spectators, ['Observer']);
  assert.equal(meta.vote, null);
  assert.equal(state.trade, null);
  assert.equal(state.players[0].handCount, 3);
  assert.equal(state.players[1].devCount, 1);
  assert.ok(state.players.every(p => !p.dev && !p.res && !p.stats && !p.victoryCardCount));
  assert.deepEqual(state.blind, []);
  assert.equal(state.buildings[0].type, 'city');
  assert.equal(conn.latest('init').config.seed, undefined);
  assert.ok(!JSON.stringify(conn.packets).includes('private-guest'));
  host.castVote = () => assert.fail('spectators cannot vote');
  host.onHostData(conn, { type: 'vote', choice: 'bot' });
  host.onHostData(conn, { type: 'hello', token: 'private-guest' });
  host.onHostData(conn, { type: 'action', action: { type: 'endTurn', pid: 0 } });
  assert.equal(s.current, 0);
  assert.notEqual(host.guests[0].conn, conn);
  host.onHostData(conn, { type: 'bye' });
  assert.equal(host.spectators.length, 0);
  assert.equal(host.timers.size, 0);
  assert.equal(host.guests.length, 1);
});

test('spectators cannot see hidden terrain, private builds or production, even across reconnects', t => {
  const { host, s } = hostTable(t, true);
  const first = channel(), second = channel(), third = channel();
  const hello = { type: 'watch', token: 'one', name: 'One' };
  host.onHostData(first, hello);
  const { state } = first.latest('state');
  assert.ok(state.board.tiles.every(tile => tile.num == null && tile.res == null));
  assert.equal(state.board.robber, -1);
  assert.deepEqual(state.buildings, {});
  assert.deepEqual(state.roads, {});
  host.onHostData(second, hello);
  assert.equal(first.open, false);
  assert.equal(host.spectators.length, 1);
  host.onHostData(third, { ...hello, token: 'two' });
  s.fx = [{ kind: 'gain', pid: 0, res: 'ore', tiles: [0] }, { kind: 'build', pid: 0, what: 'city', at: 0 }];
  host.broadcastState(s);
  assert.deepEqual(second.latest('state').state.fx, []);
  assert.equal(third.latest('state').state.board.tiles, undefined);
  s.phase = 'gameOver';
  s.winner = 0;
  host.broadcastState(s);
  assert.equal(second.latest('state').state.players[1].victoryCardCount, 1);
  assert.equal(third.latest('state').state.board.tiles[0].res, s.board.tiles[0].res);
  host.setSpectators(false);
  assert.ok(second.latest('kicked'));
  assert.equal(host.spectators.length, 0);
  const refused = channel();
  host.onHostData(refused, hello);
  assert.ok(refused.latest('refused'));
  assert.ok(!refused.latest('state'));
});
