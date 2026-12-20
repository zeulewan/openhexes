import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test, beforeEach, afterEach } from 'node:test';
import { runInNewContext } from 'node:vm';
import { defaultConfig } from '../js/engine/config.js';

const saved = new Map();
const storage = map => ({
  getItem: key => map.get(key) ?? null,
  setItem: (key, value) => map.set(key, value),
  removeItem: key => map.delete(key),
});
globalThis.localStorage = storage(saved);
globalThis.document = { documentElement: {}, getElementById: () => ({}) };
globalThis.window = { scrollTo() {} };
const { App, SAVE_KEY } = await import('../js/app.js');
const { Net, HOST_SESSION, GUEST_SESSION } = await import('../js/net.js');

let setup;
beforeEach(() => {
  saved.clear();
  App.screens = { game() {}, menu() {}, online() {}, lobby(_, options) { setup = options.config; } };
  App.net = null;
  App.onLeave = null;
  App.clearMatch();
});
afterEach(() => {
  App.clearMatch();
  App.net?.clearVotes();
});

function room() {
  const host = App.net = Object.assign(new Net(), { role: 'host', active: true, code: 'BR42K', guestLimit: 2 });
  const packets = [], watching = [];
  const conn = { open: true, send: packet => packets.push(structuredClone(packet)) };
  host.guests.push({ name: 'Friend', token: 'secret', seat: null, connected: true, conn });
  host.spectators.push({ name: 'Observer', seat: -1, connected: true, conn: { open: true, send: packet => watching.push(structuredClone(packet)) } });
  const config = defaultConfig();
  config.players[1].kind = 'remote';
  config.rules.turnTimerSeconds = 45;
  config.rules.randomStart = false;
  return { host, packets, watching, conn, config };
}

test('ending a paused match clears only that match, preserving seats, observers, live settings and the same room', () => {
  const { host, packets, watching, conn, config } = room();
  const template = structuredClone(config);
  template.players[3].kind = 'remote'; // this vacancy was filled by a bot
  saved.set(SAVE_KEY, 'unrelated');
  host.open = false;
  host.hostSetup = { timer: 45, preset: 'classic' };
  assert.ok(host.startGame(config, template));
  const first = host.matchId;
  assert.ok(saved.has(HOST_SESSION));
  assert.ok(App.setTurnTimerSeconds(75));
  host.scheduleVote(2, 5000);
  host.vote = { id: 'stale', votes: {}, voters: [0, 1], deadline: Date.now() + 10000 };
  host.voteTimer = setInterval(() => assert.fail('stale vote'), 5000);
  App.setPaused(true);
  App.botTimer = setTimeout(() => assert.fail('stale bot'), 5000);
  assert.ok(host.returnToLobby());
  assert.equal(host.returnToLobby(), false);
  assert.equal(App.net, host);
  assert.equal(App.screen, 'lobby');
  assert.equal(App.state, null);
  assert.equal(App.turnTimer, null);
  assert.equal(App.botTimer, null);
  assert.equal(host.timers.size, 0);
  assert.equal(host.vote, null);
  assert.equal(host.voteTimer, null);
  assert.equal(host.guests[0].conn, conn);
  assert.equal(host.guests[0].seat, null);
  assert.equal(host.spectators[0].seat, -1);
  assert.equal(saved.has(HOST_SESSION), false);
  assert.equal(saved.get(SAVE_KEY), 'unrelated');
  assert.deepEqual(setup.players.map(p => p.kind), ['human', 'remote', 'bot', 'remote']);
  assert.equal(host.hostSetup.timer, 75);
  assert.equal(packets.at(-1).type, 'lobby');
  assert.deepEqual(packets.at(-1), watching.at(-1));
  const { lobby } = packets.at(-1);
  assert.equal(lobby.open, false);
  assert.equal(lobby.code, 'BR42K');
  assert.equal(lobby.players[0].name, 'Friend');
  assert.equal(lobby.options.timer, 75);
  assert.equal(JSON.stringify(lobby).includes('secret'), false);
  setup.rules.vpTarget = 14;
  setup.map.shape = 'extended';
  assert.ok(host.startGame(setup));
  assert.equal(App.state.players[1].name, 'Friend');
  assert.notEqual(first, host.matchId);
  assert.equal(packets.at(-2).type, 'init');
  assert.ok(packets.at(-1).state.board.tiles.length);
  assert.equal(packets.at(-2).config.rules.vpTarget, 14);
  assert.equal(watching.at(-1).seat, -1);
  assert.equal(JSON.parse(saved.get(HOST_SESSION)).state.config.map.shape, 'extended');
  host.onHostData(conn, { type: 'action', matchId: first, action: { pid: 1, type: 'roll' } });
  assert.equal(packets.at(-1).type, 'error');
  assert.equal(App.state.actions, 0);
});

test('late packets cannot resurrect a finished game or bounce a guest back out of a new match', () => {
  const { host, packets, config } = room();
  assert.ok(host.startGame(config));
  const [init, first] = packets;
  App.state.phase = 'gameOver';
  App.state.winner = 0;
  App.changed();
  const result = packets.at(-1);
  const count = packets.length;
  host.pushLobby();
  assert.equal(packets.length, count);
  assert.ok(host.returnToLobby());
  const lobby = packets.at(-1);
  assert.ok(host.startGame(setup));
  const [init2, second] = packets.slice(-2);
  App.clearMatch();
  const outgoing = [];
  const client = App.net = Object.assign(new Net(), {
    role: 'client', code: host.code, active: true, conn: { open: true, send: packet => outgoing.push(packet) },
  });
  saved.set(GUEST_SESSION, JSON.stringify({ code: host.code }));
  const receive = (...events) => events.forEach(event => client.onClientData(structuredClone(event)));
  receive(init, first, result);
  assert.equal(App.state.phase, 'gameOver');
  assert.equal(client.returnToLobby(), false);
  assert.equal(App.rematch(), false);
  receive(lobby, init, result);
  assert.equal(App.state, null);
  assert.equal(client.static, null);
  assert.equal(client.tiles, null);
  assert.equal(App.screen, 'online');
  assert.ok(saved.has(GUEST_SESSION));
  receive(init2, second, lobby, first, { type: 'meta', roomSequence: init.roomSequence, meta: { vote: { id: 'old' } } });
  assert.equal(App.screen, 'game');
  assert.equal(App.state.phase, 'setup');
  assert.equal(App.mySeat, 1);
  assert.equal(client.matchId, init2.matchId);
  assert.equal(client.currentVote(), null);
  App.leaveGame();
  assert.deepEqual(outgoing, [{ type: 'bye' }]);
  assert.equal(saved.has(GUEST_SESSION), false);
});

function device(send, connect) {
  const env = {
    localStorage: storage(new Map()), crypto, structuredClone,
    errors: [],
    nativePublish: json => { env.snapshot = JSON.parse(json); },
    nativeNotice: (value, kind) => { if (kind === 'error') env.errors.push(value); },
    nativeOpenPeer: id => {
      assert.equal(env.peer, undefined);
      env.peer = id;
      queueMicrotask(() => env.gameRuntime.peer(id, 'open', 'null'));
    },
    nativeRequestRelay: callback => callback('null'), nativeConfigureRelay() {},
    nativeConnectPeer: connect, nativeSend: send,
    setInterval() {}, clearInterval() {}, setTimeout() {}, clearTimeout() {},
  };
  runInNewContext(readFileSync(new URL('../ios/OpenHexes/GameRuntime.js', import.meta.url), 'utf8'), env);
  env.gameRuntime.start();
  return env;
}

test('two iPhone runtimes reopen a saved five-character room and restart over the original data channel', async () => {
  // Connect the native transport callbacks in memory and run the bundled engine on both devices.
  const host = device((key, data) => guest.gameRuntime.connection(key, 'data', data));
  const runtime = host.gameRuntime;
  const options = { name: 'Host', capacity: 2, preset: 'classic', shape: 'classic', timer: 30, randomStart: false };
  // New games use the server. A host and guest upgrading with a game
  // already in progress still need their saved peer connection.
  const legacy = room();
  legacy.config.players.length = 2;
  legacy.host.hostSetup = options;
  legacy.host.guestLimit = 1;
  assert.ok(legacy.host.startGame(legacy.config));
  host.localStorage.setItem(HOST_SESSION, saved.get(HOST_SESSION));
  const code = legacy.host.code;
  runtime.room('reopen', JSON.stringify(options));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(host.errors, []);
  assert.equal(host.snapshot.game.seat, 0);
  let connections = 0;
  const guest = device((key, data) => runtime.connection(key, 'data', data), (_, key) => {
    connections++;
    queueMicrotask(() => {
      runtime.peer(host.peer, 'connection', JSON.stringify(key));
      runtime.connection(key, 'open', 'null');
      guest.gameRuntime.connection(key, 'open', 'null');
    });
  });
  guest.localStorage.setItem('katanittes.token', JSON.stringify('secret'));
  guest.gameRuntime.room('join', JSON.stringify({ name: 'Friend', code }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(guest.snapshot.game.phase, 'setup');
  assert.equal(guest.snapshot.game.seat, 1);
  runtime.setTimer(125);
  runtime.setPaused(true);
  assert.ok(guest.snapshot.game.paused);
  assert.equal(guest.gameRuntime.returnToLobby(), false);
  assert.ok(runtime.returnToLobby());
  for (const { snapshot } of [host, guest]) {
    assert.equal(snapshot.screen, 'room');
    assert.equal(snapshot.game, undefined);
    assert.equal(snapshot.lobby.code, code);
    assert.equal(snapshot.lobby.players[0].name, 'Friend');
  }
  assert.equal(host.snapshot.hostSetup.timer, 125);
  assert.equal(guest.snapshot.hostSetup, undefined);
  assert.equal(guest.snapshot.lobby.hostSetup, undefined);
  const changed = JSON.stringify({ ...options, capacity: 3, shape: 'extended', target: 13 });
  runtime.updateLobby(changed);
  assert.equal(guest.snapshot.lobby.capacity, 3);
  assert.equal(guest.snapshot.lobby.options.target, 13);
  assert.ok(runtime.startGame(changed));
  for (const { snapshot, errors } of [host, guest]) {
    assert.equal(snapshot.game.players[1].name, 'Friend');
    assert.equal(snapshot.game.players.length, 3);
    assert.equal(snapshot.game.phase, 'setup');
    assert.deepEqual(errors, []);
  }
  assert.equal(connections, 1);
  guest.gameRuntime.close();
  assert.equal(guest.snapshot.screen, 'menu');
  assert.deepEqual(host.errors, []);
  assert.equal(runtime.returnToLobby(), true);
  assert.equal(host.snapshot.lobby.code, code);
  assert.deepEqual(host.snapshot.lobby.players, []);
});
