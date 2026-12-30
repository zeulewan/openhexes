import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { command, depart, enter, frames } from '../server/room.mjs';

// Exercise the generated iOS bundle without DOM, PeerJS or a browser WebSocket.
// Feed its actual native bridge messages to the server's room implementation.
const source = readFileSync(new URL('../ios/OpenHexes/GameRuntime.js', import.meta.url), 'utf8');
const options = { name: 'North', humans: 1, bots: 0, capacity: 2, code: '', preset: 'classic',
  shape: 'classic', placements: 2, timer: 90, randomStart: false, modes: [], chaosEvery: 3, chaosWhat: 'both' };

function phone() {
  const saved = new Map();
  const sent = [];
  const ctx = {
    localStorage: {
      getItem: key => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
      removeItem: key => saved.delete(key),
    },
    crypto: webcrypto, structuredClone,
    setInterval: () => 1, clearInterval() {}, setTimeout: () => 2, clearTimeout() {},
    nativeRoomOpen(key, code) { ctx.key = key; ctx.code = code; return true; },
    nativeRoomSend(key, raw) { assert.equal(key, ctx.key); sent.push(JSON.parse(raw)); },
    nativeRoomClose(key) { assert.equal(key, ctx.key); },
    nativePublish(json) { ctx.snapshot = JSON.parse(json); },
    nativeProfileDigest(value) { return createHash('sha256').update(value).digest('hex'); },
    nativeNotice(text, kind) { if (kind === 'error') throw new Error(text); },
  };
  runInNewContext(source, ctx);
  const runtime = ctx.gameRuntime;
  runtime.start();
  const message = packet => runtime.socketEvent(ctx.key, 'message', JSON.stringify(packet), 0);
  const next = type => {
    const packet = sent.shift();
    assert.equal(packet?.type, type);
    return packet;
  };
  let id;
  const receive = (room, kind) => frames(room, id, kind, Date.now()).forEach(message);
  return {
    ctx, runtime, saved, sent, next, receive, get id() { return id; },
    async connect(current, mode, turnAlertsSupported = false, seatNameSupported = false) {
      if (mode) runtime.room(mode, JSON.stringify({ ...options, name: current ? 'East' : 'North', code: current?.code ?? '' }));
      runtime.socketEvent(ctx.key, 'open', '', 0);
      const hello = next('hello');
      const joined = enter(current, ctx.code, hello, hello.token, Date.now());
      const room = joined.room;
      id = joined.id;
      message({ type: 'welcome', v: 1, code: room.code, id, leader: room.leader === id, turnAlertsSupported, seatNameSupported });
      receive(room, 'init');
      await new Promise(resolve => setImmediate(resolve));
      assert.equal(ctx.snapshot.busy, false);
      assert.equal(ctx.snapshot.serverRoom, true);
      assert.ok(!JSON.stringify(ctx.snapshot).includes(hello.token));
      return room;
    },
    apply(room, type) {
      const kind = command(room, id, next(type), Date.now());
      if (kind !== 'expire') receive(room, kind);
      return kind;
    },
  };
}

test('iOS updates a solo player across sign-in, resume and sign-out without changing hotseat or saves', () => {
  const p = phone();
  const names = () => p.ctx.snapshot.game.players.map(player => player.name);
  const username = 'This_Is_A_24_Char_Name01';
  p.runtime.startGame(JSON.stringify({ ...options, name:'Player 1', bots:1 }));
  const [guest, bot] = names();
  assert.equal(guest, 'Player 1');
  const original = [...p.saved];
  p.runtime.setAccountName(username);
  assert.deepEqual(names(), [username, bot]);
  assert.deepEqual([...p.saved], original);
  assert.equal(p.runtime.resume(), true);
  assert.deepEqual(names(), [username, bot]);
  p.runtime.setAccountName('');
  assert.deepEqual(names(), [guest, bot]);
  p.runtime.setAccountName(username);
  p.runtime.startGame(JSON.stringify({ ...options, humans:2 }));
  assert.deepEqual(names(), ['North', 'Player 2']);
  p.runtime.setAccountName('AnotherAccount');
  assert.deepEqual(names(), ['North', 'Player 2']);
  assert.ok(!JSON.stringify([...p.saved]).includes(username));
  assert.deepEqual(p.sent, []);
});

test('iOS updates only its authenticated seat in an ongoing room and keeps the revision and clock', async () => {
  const a = phone(), b = phone(), viewer = phone();
  const room = await a.connect(null, 'host', false, true);
  a.apply(room, 'configure');
  await b.connect(room, 'join', false, true);
  a.receive(room, 'lobby');
  a.runtime.startGame(JSON.stringify(options));
  a.apply(room, 'start');
  b.receive(room, 'init');
  await viewer.connect(room, 'watch', false, true);
  viewer.runtime.setAccountName('Watcher');
  assert.deepEqual(viewer.sent, []);
  viewer.runtime.setIdentityHidden(1, true);
  const names = p => p.ctx.snapshot.game.players.map(player => player.name);
  const before = structuredClone(room);
  b.runtime.setAccountName('East_User');
  assert.deepEqual(names(b), ['North', 'East_User']);
  assert.deepEqual(b.sent, [{type:'seatName', name:'East_User'}]);
  assert.equal(b.apply(room, 'seatName'), 'state');
  a.receive(room, 'state');
  viewer.receive(room, 'state');
  assert.deepEqual(names(a), names(b));
  assert.equal(viewer.ctx.snapshot.game.players[1].identityHidden, true);
  assert.equal(viewer.ctx.snapshot.game.players[1].flag, null);
  assert.ok(!JSON.stringify(viewer.ctx.snapshot).includes('East_User'));
  viewer.runtime.setIdentityHidden(1, false);
  assert.deepEqual(names(viewer), names(b));
  before.members.find(m => m.id === b.id).name = 'East_User';
  before.game.players[1].name = before.game.config.players[1].name = 'East_User';
  assert.deepEqual(room, before);
  b.runtime.socketEvent(b.ctx.key, 'close', '', 1006);
  b.runtime.foreground();
  await b.connect(room, undefined, false, true);
  b.runtime.setAccountName('East_User');
  assert.deepEqual(b.sent, []);
  assert.ok(!JSON.stringify([...b.saved]).includes('East_User'));
  b.runtime.setAccountName('');
  assert.deepEqual(names(b), ['North', 'East']);
  b.apply(room, 'seatName');
  a.receive(room, 'state');
  assert.deepEqual(names(a), ['North', 'East']);
  assert.deepEqual(b.sent, []);
});

test('account sign-in before joining a lobby and rapid sign-out retain guest nicknames', async () => {
  const a = phone(), b = phone();
  a.runtime.setAccountName('Host_User');
  const room = await a.connect(null, 'host', false, true);
  a.apply(room, 'configure');
  assert.equal(room.config.players[0].name, 'Host_User');
  assert.equal(a.ctx.snapshot.lobby.host.name, 'Host_User');
  b.runtime.setAccountName('Guest_User');
  await b.connect(room, 'join', false, true);
  a.receive(room, 'lobby');
  assert.equal(a.ctx.snapshot.lobby.players[0].name, 'Guest_User');
  assert.deepEqual(a.sent, []);
  assert.deepEqual(b.sent, []);
  b.runtime.setAccountName('New_User');
  b.runtime.setAccountName('');
  assert.equal(b.ctx.snapshot.lobby.players[0].name, 'East');
  b.apply(room, 'seatName');
  assert.equal(b.ctx.snapshot.lobby.players[0].name, 'East');
  b.apply(room, 'seatName');
  assert.deepEqual(b.sent, []);
  a.runtime.setAccountName('');
  a.apply(room, 'seatName');
  assert.equal(room.config.players[0].name, 'North');
  assert.equal(a.ctx.snapshot.lobby.players[0].name, 'East');
  a.runtime.startGame(JSON.stringify(options));
  a.apply(room, 'start');
  assert.deepEqual(room.game.players.map(p => p.name), ['North', 'East']);
});

test('older rooms keep the iOS name local and the new server rejects invalid or redirected renames', async () => {
  const a = phone(), viewer = phone();
  const room = await a.connect(null, 'host');
  a.apply(room, 'configure');
  await viewer.connect(room, 'watch');
  const before = structuredClone(room);
  a.runtime.setAccountName('invalid username');
  assert.equal(a.ctx.snapshot.lobby.host.name, 'North');
  a.runtime.setAccountName('Local_User');
  assert.equal(a.ctx.snapshot.lobby.host.name, 'Local_User');
  assert.deepEqual(a.sent, []);
  const rename = { type:'seatName', name:'ValidName' };
  assert.throws(() => command(room, viewer.id, rename, Date.now()));
  assert.throws(() => command(room, a.id, { ...rename, seat:1 }, Date.now()));
  assert.throws(() => command(room, a.id, { ...rename, name:'x'.repeat(33) }, Date.now()));
  assert.deepEqual(room, before);
});

test('iOS opens only the canonical secure room endpoint', () => {
  const { ctx } = phone();
  const root = 'wss://openhexes.com/api/rooms/v1/';
  for (const url of [root + 'ABCDE', root + 'ABC234?x=1', root + 'ABC234/extra',
    root.replace('wss:', 'ws:') + 'ABC234', root.replace('openhexes.com', 'invalid.example') + 'ABC234']) {
    assert.throws(() => new ctx.window.WebSocket(url));
  }
  assert.equal(ctx.key, undefined);
});

test('iOS retains the five-character peer route and the old saved guest seat', async () => {
  const { ctx, runtime, saved } = phone();
  const legacy = { code: 'ABCDE', name: 'Guest', at: Date.now() };
  saved.set('katanittes.guestSession', JSON.stringify(legacy));
  saved.set('katanittes.token', JSON.stringify('old-seat'));
  runtime.start();
  assert.equal(ctx.snapshot.savedGuest, legacy.code);
  let peer, channel, hello;
  ctx.nativeRequestRelay = callback => callback('null');
  ctx.nativeConfigureRelay = () => {};
  ctx.nativeOpenPeer = key => { peer = key; };
  ctx.nativeConnectPeer = (key, id, target) => {
    assert.equal(key, peer);
    assert.equal(target, 'kchx-v2-ABCDE');
    channel = id;
  };
  ctx.nativeSend = (key, json) => { assert.equal(key, channel); hello = JSON.parse(json); };
  runtime.room('join', JSON.stringify({ ...options, ...legacy }));
  await new Promise(resolve => setImmediate(resolve));
  runtime.peer(peer, 'open', 'null');
  runtime.connection(channel, 'open', 'null');
  runtime.connection(channel, 'data', '{"type":"welcome"}');
  const lobby = { code: legacy.code, capacity: 2, host: { name: 'Host' }, players: [{ name: 'Guest' }] };
  runtime.connection(channel, 'data', JSON.stringify({ type: 'lobby', lobby }));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(hello.type, 'hello');
  assert.equal(hello.token, 'old-seat');
  assert.equal(ctx.snapshot.screen, 'room');
  assert.equal(ctx.snapshot.lobby.code, legacy.code);
  assert.equal(ctx.snapshot.serverRoom, false);
  assert.equal(ctx.key, undefined);
});

test('iOS uses server views for the leader, resumes once and ignores old socket events', async () => {
  const a = phone();
  const room = await a.connect(null, 'host');
  assert.match(room.code, /^[A-Z0-9]{6}$/);
  a.apply(room, 'configure');
  assert.equal(room.config.players[1].kind, 'remote');
  const b = phone();
  await b.connect(room, 'join');
  a.receive(room, 'lobby');
  assert.equal(a.ctx.snapshot.lobby.players.length, 1);
  a.runtime.startGame(JSON.stringify(options));
  assert.equal(a.ctx.snapshot.game, undefined);
  a.apply(room, 'start');
  b.receive(room, 'init');
  const viewer = phone();
  await viewer.connect(room, 'watch');
  assert.equal(viewer.ctx.snapshot.game.seat, -1);
  assert.deepEqual(viewer.ctx.snapshot.game.hand, {});
  assert.equal(viewer.runtime.send('roll', '{}'), false);
  assert.equal(a.ctx.snapshot.game.seat, 0);
  const vid = a.ctx.snapshot.game.choices.placeSettlement[0];
  assert.ok(a.runtime.send('placeSettlement', JSON.stringify({ vid })));
  assert.equal(a.ctx.snapshot.game.buildings[vid], undefined);
  assert.equal(a.ctx.snapshot.awaitingMove, true);
  a.receive(room, 'state');
  assert.equal(a.ctx.snapshot.awaitingMove, true);
  assert.equal(a.runtime.send('endTurn', '{}'), false);
  a.apply(room, 'action');
  assert.equal(a.ctx.snapshot.awaitingMove, false);
  assert.equal(a.ctx.snapshot.game.buildings[vid].owner, 0);
  const old = a.ctx.key;
  a.runtime.socketEvent(old, 'close', '', 1006);
  assert.equal(a.ctx.snapshot.reconnecting, true);
  a.runtime.foreground();
  assert.notEqual(a.ctx.key, old);
  await a.connect(room);
  assert.equal(a.ctx.snapshot.game.seat, 0);
  assert.equal(a.ctx.snapshot.reconnecting, false);
  a.runtime.socketEvent(old, 'message', '{"type":"closed"}', 0);
  assert.equal(a.ctx.snapshot.screen, 'game');
  assert.deepEqual(a.sent, []);
  a.runtime.foreground();
  a.next('sync');
  assert.equal(a.ctx.snapshot.awaitingMove, true);
  assert.equal(a.runtime.setPaused(true), false);
  a.receive(room, 'init');
  assert.equal(a.ctx.snapshot.awaitingMove, false);
  assert.ok(a.ctx.snapshot.game.deadline > Date.now());
  a.runtime.close();
  a.next('bye');
  assert.equal(a.ctx.snapshot.savedRoom, room.code);
  depart(room, a.id, Date.now(), true);
  b.receive(room, 'state');
  assert.equal(b.ctx.snapshot.role, 'host');
  await a.connect(room, 'return');
  assert.equal(a.ctx.snapshot.role, 'client');
  assert.equal(a.runtime.setPaused(true), false);
  assert.deepEqual(a.sent, []);
  b.runtime.setPaused(true);
  b.apply(room, 'pause');
  assert.ok(b.ctx.snapshot.game.paused);
  b.runtime.returnToLobby();
  b.apply(room, 'return');
  assert.equal(b.ctx.snapshot.screen, 'room');
  assert.equal(b.ctx.snapshot.hostSetup.timer, 90);
  assert.equal(b.ctx.snapshot.hostSetup.name, 'East');
  room.config.rules.handLimit = 11;
  room.config.map.ports = 'few';
  b.receive(room, 'lobby');
  b.runtime.updateLobby(JSON.stringify({ ...b.ctx.snapshot.hostSetup, timer: 60 }));
  b.apply(room, 'configure');
  assert.equal(room.config.rules.turnTimerSeconds, 60);
  assert.equal(room.config.rules.handLimit, 11);
  assert.equal(room.config.map.ports, 'few');
  b.runtime.closeRoom();
  assert.equal(b.apply(room, 'close'), 'expire');
  assert.equal(b.ctx.snapshot.savedRoom, undefined);
});

test('a rejected move unlocks only after the server returns its unchanged iOS view', async () => {
  const a = phone();
  const room = await a.connect(null, 'host');
  a.apply(room, 'configure');
  a.runtime.startGame(JSON.stringify(options));
  a.apply(room, 'start');
  const notices = [];
  a.ctx.nativeNotice = (text, kind) => notices.push({ text, kind });
  const rejected = { type:'error', msg:'This move is unavailable.' };
  assert.equal(a.runtime.send('endTurn', '{}'), true);
  assert.throws(() => a.apply(room, 'action'));
  a.runtime.socketEvent(a.ctx.key, 'message', JSON.stringify(rejected), 0);
  assert.deepEqual(notices, [{ text:rejected.msg, kind:'error' }]);
  assert.equal(a.ctx.snapshot.awaitingMove, true);
  assert.equal(a.runtime.setPaused(true), false);
  a.receive(room, 'state');
  assert.equal(a.ctx.snapshot.awaitingMove, false);
  assert.equal(a.runtime.setPaused(true), true);
  a.apply(room, 'pause');
  assert.equal(a.ctx.snapshot.game.paused, true);
});

test('iOS reconnect restores the held clock and shows everyone still discarding', async () => {
  const a = phone();
  const room = await a.connect(null, 'host');
  a.apply(room, 'configure');
  await phone().connect(room, 'join');
  a.receive(room, 'lobby');
  a.runtime.startGame(JSON.stringify(options));
  a.apply(room, 'start');
  room.game.phase = 'discard';
  room.game.pendingDiscards = { 0:4, 1:5 };
  room.game.turnClock = { scope:'turn:1:0', heldMs:38000 };
  a.runtime.socketEvent(a.ctx.key, 'close', '', 1006);
  a.runtime.foreground();
  await a.connect(room);
  assert.deepEqual(a.ctx.snapshot.game.discarding, [0, 1]);
  assert.equal(a.ctx.snapshot.game.pendingDiscard, 4);
  assert.equal(a.ctx.snapshot.game.heldMs, 38000);
  assert.equal(a.ctx.snapshot.game.deadline, undefined);
  delete room.game.pendingDiscards[0];
  a.receive(room, 'state');
  assert.deepEqual(a.ctx.snapshot.game.discarding, [1]);
  assert.equal(a.ctx.snapshot.game.pendingDiscard, 0);
});

test('an iPhone taking over the room switches sailing goals and shares random board options', async () => {
  const host = phone();
  const room = await host.connect(null, 'host');
  host.apply(room, 'configure');
  const sailing = host.runtime.applyPreset(JSON.stringify(options), 'seafaring');
  host.runtime.updateLobby(sailing);
  host.apply(room, 'configure');
  assert.equal(room.config.rules.vpTarget, 14);
  const next = phone();
  await next.connect(room, 'join');
  depart(room, host.id, Date.now(), true);
  next.receive(room, 'lobby');
  const inherited = next.ctx.snapshot.hostSetup;
  assert.equal(inherited.shape, 'homeWaters');
  assert.equal(inherited.target, 14);
  for (const [shape, target, override] of [['tradeWinds', 13], ['homeWaters', 14], ['islands', 10], ['tradeWinds', 16, 16]]) {
    const input = JSON.stringify({ ...inherited, shape, target: override, size:39, resources:'chaos', numbers:'random' });
    const preview = JSON.parse(next.runtime.preview(input, true));
    assert.equal(preview.target, target);
    if (shape === 'islands') assert.equal(preview.tiles.length, 39);
    next.runtime.updateLobby(input);
    next.apply(room, 'configure');
    assert.equal(room.config.rules.vpTarget, target);
    assert.equal(room.config.map.shape, shape);
    assert.equal(room.config.map.size, 39);
    assert.equal(room.config.map.resources, 'chaos');
    assert.equal(room.config.map.numbers, 'random');
  }
});

test('native automatic map size survives return to lobby and a host change with unfilled seats', async () => {
  const host = phone();
  const room = await host.connect(null, 'host');
  host.apply(room, 'configure');
  const six = { ...options, capacity: 6, shape:'auto', resolved:true };
  host.runtime.updateLobby(JSON.stringify(six));
  host.apply(room, 'configure');
  assert.equal(room.config.map.shape, 'extended');
  host.runtime.startGame(JSON.stringify(six));
  host.apply(room,'start');
  host.runtime.returnToLobby();
  host.apply(room,'return');
  assert.equal(host.ctx.snapshot.hostSetup.shape, 'auto');
  room.fillBots = false;
  const next = phone();
  await next.connect(room, 'join');
  depart(room, host.id, Date.now(), true);
  next.receive(room, 'lobby');
  const two = { ...next.ctx.snapshot.hostSetup, capacity: 2 };
  assert.equal(two.shape, 'auto');
  next.runtime.updateLobby(JSON.stringify(two));
  next.apply(room, 'configure');
  assert.equal(room.config.map.shape, 'classic');
  assert.equal(room.fillBots, false);
  next.runtime.startGame(JSON.stringify(two));
  next.apply(room,'configure');
  next.apply(room,'start');
  assert.equal(room.game.players[1].kind, 'bot');
});

test('a stale native resize never drops connected players', async () => {
  const a = phone();
  const room = await a.connect(null, 'host');
  a.apply(room,'configure');
  a.runtime.updateLobby(JSON.stringify({ ...options, capacity: 5 }));
  a.apply(room,'configure');
  for (let i=0; i<4; i++) await phone().connect(room, 'join');
  a.receive(room,'lobby');
  const stale = JSON.stringify({ ...options, shape:'auto', capacity:2 });
  assert.equal(JSON.parse(a.runtime.preview(stale, true)).shape, 'extended');
  a.runtime.updateLobby(stale);
  a.apply(room,'configure');
  assert.equal(room.capacity, 5);
  assert.equal(room.guestLimit, 4);
  assert.equal(room.config.players.length, 5);
});

test('iOS scopes opt-in turn alerts to an authenticated capable server and keeps the device token private', async () => {
  const token = 'ab'.repeat(32);
  const a = phone();
  a.runtime.setTurnAlerts(token, true);
  const room = await a.connect(undefined, 'host', true);
  const packet = a.next('turnAlerts');
  a.apply(room, 'configure');
  assert.deepEqual(packet.turnAlerts, {token, sandbox:true});
  assert.equal(JSON.stringify([...a.saved, a.ctx.snapshot]).includes(token), false);
  a.runtime.setTurnAlerts(token, true);
  a.runtime.setTurnAlerts('bad', true);
  a.receive(room, 'init');
  assert.equal(a.sent.length, 0);
  a.runtime.setTurnAlerts('', false);
  assert.equal(a.next('turnAlerts').turnAlerts, null);
  const old = phone();
  old.runtime.setTurnAlerts(token, false);
  await old.connect(undefined, 'host');
  old.next('configure');
  assert.equal(old.sent.length, 0);
});

test('tapping an old turn alert cannot switch rooms or open a different saved game', async () => {
  const a = phone();
  const room = await a.connect(undefined, 'host', true);
  a.apply(room, 'configure');
  const b = phone();
  await b.connect(room, 'join');
  a.receive(room, 'lobby');
  a.runtime.startGame(JSON.stringify(options));
  a.apply(room, 'start');
  const key = a.ctx.key;
  a.runtime.room('returnAlert', JSON.stringify({ code:room.code }));
  assert.equal(a.ctx.key, key);
  a.runtime.close();
  a.next('bye');
  depart(room, a.id, Date.now(), true);
  a.runtime.room('returnAlert', JSON.stringify({ code:'NOT-A-ROOM' }));
  assert.equal(a.ctx.key, key);
  a.runtime.room('returnAlert', JSON.stringify({ code:room.code }));
  assert.notEqual(a.ctx.key, key);
  await a.connect(room, undefined, true);
});

test('iPhone host can change the discard timer independently, guests follow the room clock', async () => {
  const host = phone(), guest = phone();
  const room = await host.connect(null, 'host');
  host.apply(room, 'configure');
  assert.equal(host.ctx.snapshot.discardTimerSupported, true);
  const timed = { ...options, timer:0, discardTimer:20 };
  host.runtime.updateLobby(JSON.stringify(timed));
  host.apply(room, 'configure');
  assert.equal(room.config.rules.discardTimerSeconds, 20);
  await guest.connect(room, 'join');
  host.receive(room, 'lobby');
  host.runtime.startGame(JSON.stringify(timed));
  host.apply(room, 'start');
  room.game.phase = 'discard';
  room.game.pendingDiscards = { 0:4, 1:5 };
  host.runtime.setDiscardTimer(30);
  host.apply(room, 'discardTimer');
  guest.receive(room, 'init');
  for (const p of [host, guest]) {
    const game = p.ctx.snapshot.game;
    assert.equal(game.timerSeconds, 0);
    assert.equal(game.discardTimerSeconds, 30);
    assert.ok(Math.abs(game.discardDeadline - Date.now() - 30000) < 2000);
  }
  guest.runtime.setDiscardTimer(60);
  assert.deepEqual(guest.sent, []);
  host.runtime.setPaused(true);
  host.apply(room, 'pause');
  guest.receive(room, 'state');
  assert.ok(guest.ctx.snapshot.game.discardHeldMs > 0);
  assert.equal(guest.ctx.snapshot.game.discardDeadline, undefined);
  host.runtime.setDiscardTimer(0);
  host.apply(room, 'discardTimer');
  guest.receive(room, 'state');
  assert.equal(guest.ctx.snapshot.game.discardTimerSeconds, 0);
  assert.equal(guest.ctx.snapshot.game.discardHeldMs, undefined);
});

test('iPhone omits the discard rule on rooms without the timer capability', async () => {
  const host = phone();
  const room = await host.connect(null, 'host');
  host.apply(room, 'configure');
  const [packet] = frames(room, host.id, 'lobby', Date.now());
  delete packet.discardTimer;
  delete packet.lobby.discardTimer;
  delete packet.lobby.discardTimerSeconds;
  host.runtime.socketEvent(host.ctx.key, 'message', JSON.stringify(packet), 0);
  assert.equal(host.ctx.snapshot.discardTimerSupported, false);
  host.runtime.updateLobby(JSON.stringify({ ...options, timer:60, discardTimer:20 }));
  const config = host.next('configure').config;
  assert.equal(config.rules.turnTimerSeconds, 60);
  assert.equal(Object.hasOwn(config.rules, 'discardTimerSeconds'), false);
});
