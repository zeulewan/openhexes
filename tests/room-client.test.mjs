import assert from 'node:assert/strict';
import { test, beforeEach, afterEach } from 'node:test';
import { App, SAVE_KEY } from '../js/app.js';
import { defaultConfig, PRESETS } from '../js/engine/config.js';
import { legalSetupSettlements } from '../js/engine/game.js';
import { HOST_SESSION, Net } from '../js/net.js';
import { createRoomNet, recentRoom, reopenRoom } from '../js/roomClient.js';
import { enter, command, depart, frames } from '../server/room.mjs';

const saved = new Map();
const sockets = [];
const host = { name:'Ada', color:'#e53935' };
const guest = { name:'Bob', color:'#abcdef' };
const code = 'ABC239';
const hello = { ...host, type:'hello', v:1, create:true };
const now = 1000000;

class Socket {
  constructor(url) {
    this.url = url;
    this.sent = [];
    sockets.push(this);
  }
  open() { this.readyState = 1; this.onopen(); return this.sent[0]; }
  send(text) { this.sent.push(text === 'ping' ? text : JSON.parse(text)); }
  close() { this.readyState = 3; this.onclose(); }
  emit(packet) { this.onmessage({ data:JSON.stringify(packet) }); }
  sync(room, id, kind = 'init') {
    for (const packet of frames(room, id, kind, now)) this.emit(packet);
  }
  enter(existing) {
    const first = this.open();
    const { room, id } = enter(existing, this.url.split('/').at(-1), first, first.token, now);
    this.emit({ type:'welcome', code:room.code, id, leader:room.leader === id, v:1 });
    this.sync(room, id);
    return { room, id };
  }
  apply(room, id) {
    const packet = this.sent.at(-1);
    this.sync(room, id, command(room, id, packet, now));
  }
}

globalThis.localStorage = {
  getItem: key => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: key => saved.delete(key),
};
globalThis.document = { documentElement:{}, getElementById:() => ({}) };
globalThis.window = { WebSocket:Socket, scrollTo() {} };

beforeEach(() => {
  App.screens = { game() {}, menu() {}, lobby() {}, online() {} };
  saved.clear();
  sockets.length = 0;
  App.go('online');
});
afterEach(() => {
  App.net?.close();
  App.net = null;
  App.clearMatch();
});

function template() {
  const cfg = defaultConfig();
  cfg.players.length = 2;
  Object.assign(cfg.players[0], host);
  cfg.players[1].kind = 'remote';
  cfg.rules.randomStart = false;
  cfg.rules.turnTimerSeconds = 30;
  return cfg;
}

test('old invitations remain peer-to-peer, new rooms retry collisions without leaking credentials', async () => {
  assert.equal(createRoomNet('ABCDE').constructor, Net);
  saved.set('katanittes.token', 'old-device-token');
  const net = App.net = createRoomNet();
  const connected = net.host(undefined, host);
  const first = sockets[0].open();
  sockets[0].emit({ type:'refused', reason:'taken' });
  assert.equal(sockets.length, 2);
  const s = sockets[1];
  const { room } = s.enter();
  await connected;
  const second = s.sent[0];
  assert.match(s.url, /^wss:\/\/openhexes\.com\/api\/rooms\/v1\/[A-HJ-NP-Z2-9]{6}$/);
  assert.notEqual(first.token, second.token);
  assert.equal(second.resume, false);
  assert.equal(second.create, true);
  assert.ok(!JSON.stringify(second).includes('old-device-token'));
  assert.equal(recentRoom().code, room.code);
  for (const data of [s.url, recentRoom(), net.lobbyInfo()]) assert.ok(!JSON.stringify(data).includes(second.token));
  net.closeRoom();
  assert.equal(s.sent.at(-1).type, 'close');
  assert.equal(recentRoom(), null);
});

test('a new client can host Classic on an original server without silently downgrading Seafaring', async t => {
  const net = App.net = createRoomNet();
  const connected = net.host(undefined, host);
  const socket = sockets[0];
  const { room, id } = socket.enter();
  await connected;
  assert.equal(socket.sent[0].seafaring, 1);
  const packet = frames(room, id, 'lobby', now)[0];
  delete packet.lobby.seafaring;
  socket.emit(packet);
  const cfg = template();
  net.pushLobby(cfg);
  assert.equal(socket.sent.at(-1).config.modes.seafaring, undefined);
  assert.equal(socket.sent.at(-1).config.modes.discovery, undefined);
  assert.equal(cfg.modes.seafaring, false);
  const sailing = template();
  PRESETS.find(p => p.id === 'seafaring').apply(sailing);
  const before = socket.sent.length;
  t.mock.timers.enable({ apis:['setTimeout'] });
  const messages = [];
  const el = { append() {}, setAttribute() {} };
  const old = globalThis.document;
  globalThis.document = { ...old, body:el, querySelector:() => null, createElement:() => el,
    createTextNode(text) { messages.push(text); return el; } };
  t.after(() => { globalThis.document = old; });
  net.pushLobby(sailing);
  assert.equal(net.startGame(sailing), false);
  assert.equal(socket.sent.length, before + 1);
  assert.equal(socket.sent.at(-1).type, 'configure');
  assert.equal(socket.sent.at(-1).capacity, net.capacity);
  assert.equal(socket.sent.at(-1).config, undefined);
  assert.match(messages[0], /server does not support Seafaring/);
  assert.equal(net.startGame(cfg), true);
  assert.equal(socket.sent.at(-1).config.modes.seafaring, undefined);
});

test('mixed rooms stay together for Classic and reject outdated spectators before a Seafaring match', async () => {
  const net = App.net = createRoomNet();
  const connected = net.host(undefined, host);
  const socket = sockets[0];
  const { room, id } = socket.enter();
  await connected;
  const cfg = template();
  PRESETS.find(p => p.id === 'seafaring').apply(cfg);
  const watch = { ...hello, spectating:true, create:false, name:'Observer' };
  const unsupported = { ...hello, ...guest, create:false };
  enter(room, room.code, unsupported, 'guest', now);
  const { id:watcher } = enter(room, room.code, watch, 'watcher', now);
  const start = { type:'start', config:cfg, roomSequence:0 };
  assert.throws(() => command(room, id, start, now), /All players and spectators/);
  command(room, id, { ...start, config:template() }, now);
  assert.equal(room.game.ships, undefined);
  command(room, id, { type:'return', matchId:room.matchId, revision:room.rev }, now);
  enter(room, room.code, { ...unsupported, seafaring:1 }, 'guest', now);
  assert.throws(() => command(room, id, { ...start, roomSequence:room.sequence }, now), /All players and spectators/);
  depart(room, watcher, now);
  socket.sync(room, id, 'lobby');
  assert.equal(net.startGame(cfg), true);
  socket.apply(room, id);
  assert.ok(App.state.ships);
  assert.ok(App.state.board.sea[0].edges.length);
  assert.throws(() => enter(room, room.code, watch, 'watcher', now), /Update OpenHexes/);
  assert.throws(() => enter(room, room.code, unsupported, 'guest', now), /Update OpenHexes/);
  assert.equal(room.members.length, 2);
});

test('leader sends authenticated controls, receives only their own hand, never drives bots or clocks', async () => {
  const net = App.net = createRoomNet();
  const connected = net.host(undefined, host);
  const s = sockets[0];
  const { room, id } = s.enter();
  await connected;
  const cfg = template();
  net.guestLimit = 1;
  net.setRoom({ config:cfg, capacity:2, hostInfo:host });
  net.pushLobby(cfg);
  s.apply(room, id);
  assert.equal(s.sent.length, 2, 'an echoed lobby is not re-sent');
  assert.equal(net.setSpectators(false), true);
  s.apply(room, id);
  assert.equal(net.allowSpectators, false);
  let ready = 0;
  net.onReady = () => { ready++; };
  enter(room, room.code, { ...hello, ...guest, create:false }, 'guest', now);
  s.sync(room, id);
  s.sync(room, id);
  assert.equal(ready, 1);
  assert.equal(net.startGame(cfg), true);
  assert.equal(net.startGame(cfg), false);
  assert.equal(App.state, null);
  s.apply(room, id);
  assert.ok(App.canManage());
  assert.ok(App.isClient());
  assert.equal(App.mySeat, 0);
  assert.equal(App.turnTimer, null);
  assert.equal(App.botTimer, null);
  assert.ok(App.state.players[0].res);
  assert.equal(App.state.players[1].res, undefined);
  assert.equal(App.config.seed, undefined);
  assert.equal(App.state.rng, undefined);
  assert.equal(saved.has(SAVE_KEY), false);
  assert.equal(saved.has(HOST_SESSION), false);

  const play = { type:'placeSettlement', pid:0, vid:legalSetupSettlements(App.state, 0)[0] };
  assert.equal(App.dispatch(play), true);
  assert.equal(App.dispatch(play), false);
  assert.deepEqual(s.sent.at(-1), { type:'action', matchId:room.matchId, revision:room.rev, action:play });
  const old = frames(room, id, 'state', now)[0];
  s.apply(room, id);
  s.emit(old);
  assert.equal(App.state.setup.step, 'road');
  assert.equal(App.setPaused(true), true);
  assert.equal(!!App.state.paused, false);
  s.apply(room, id);
  assert.equal(App.state.paused, true);
  assert.equal(App.setTurnTimerSeconds(45), true);
  s.apply(room, id);
  assert.equal(App.turnTimerSeconds(), 45);
  assert.equal(net.returnToLobby(), true);
  s.apply(room, id);
  assert.equal(App.screen, 'lobby');
  assert.equal(App.state, null);
  assert.equal(net.guests.length, 1);
  assert.equal(net.roomConfig.rules.turnTimerSeconds, 45);
});

test('reconnect to a promoted nonzero seat, ignore old socket closures and replay no pending actions', async () => {
  const { room, id:original } = enter(null, code, hello, 'creator', now);
  const net = App.net = createRoomNet(code);
  const connected = net.join(code, guest.name, guest);
  const s = sockets[0];
  const { id } = s.enter(room);
  await connected;
  assert.equal(App.screen, 'online');
  command(room, original, { type:'start', config:template(), roomSequence:room.sequence }, now);
  s.sync(room, id);
  assert.equal(App.mySeat, 1);
  assert.equal(App.setPaused(true), false);
  assert.equal(net.returnToLobby(), false);
  depart(room, original, now, true);
  s.sync(room, id, 'meta');
  assert.equal(net.role, 'host');
  assert.equal(net.presence(0), false);
  assert.equal(App.mySeat, 1);
  assert.equal(App.setPaused(true), true);
  s.close();
  assert.equal(net.reconnecting, true);
  net.foreground();
  const resumed = sockets[1];
  resumed.enter(room);
  assert.equal(resumed.sent[0].token, s.sent[0].token);
  assert.equal(resumed.sent[0].resume, true);
  assert.equal(net.reconnecting, false);
  s.onclose();
  s.emit({ type:'kicked' });
  assert.equal(resumed.sent.length, 1);
  assert.equal(net.active, true);
  assert.equal(App.mySeat, 1);
  assert.equal(App.canManage(), true);
  assert.equal(App.state.players[0].res, undefined);
  net.heartbeat();
  assert.equal(resumed.sent.at(-1), 'ping');
  net.foreground();
  assert.equal(resumed.sent.at(-1).type, 'sync');
  App.leaveGame();
  assert.equal(resumed.sent.at(-1).type, 'bye');
  const restoring = reopenRoom(recentRoom());
  sockets[2].enter(room);
  const restored = await restoring;
  assert.equal(restored.role, 'host');
  assert.equal(App.mySeat, 1);
  assert.equal(App.screen, 'game');
});

test('a suspended trade waits for the full sync, ignores queued frames and never accepts a replacement offer', async () => {
  const { room, id:leader } = enter(null, code, hello, 'creator', now);
  const net = App.net = createRoomNet(code);
  const connected = net.join(code, guest.name, guest);
  const s = sockets[0];
  const { id } = s.enter(room);
  await connected;
  command(room, leader, { type:'start', config:template(), roomSequence:0 }, now);
  const act = action => command(room, leader, { type:'action', matchId:room.matchId, revision:room.rev, action }, now);
  room.game.phase = 'main';
  room.game.players[0].res.wood = room.game.players[1].res.ore = 2;
  const offer = { type:'proposeTrade', give:{ wood:1 }, get:{ ore:1 } };
  act(offer);
  s.sync(room, id);
  const stale = { type:'respondTrade', pid:1, accept:true, tradeId:App.state.trade.id };
  const queued = frames(room, id, 'state', now)[0];
  act({ type:'cancelTrade', tradeId:stale.tradeId });
  act({ ...offer, get:{ ore:2 } });

  net.foreground();
  net.foreground(); // pageshow + visibilitychange should only issue one request
  assert.equal(s.sent.filter(p => p.type === 'sync').length, 1);
  assert.equal(App.dispatch(stale), false);
  s.emit(queued);
  assert.equal(App.dispatch(stale), false);
  const [init, state] = frames(room, id, 'init', now);
  s.emit(init);
  assert.equal(App.dispatch(stale), false);
  s.emit(state);
  assert.notEqual(App.state.trade.id, stale.tradeId);
  assert.equal(App.dispatch(stale), false);
  assert.equal(s.sent.at(-1).type, 'sync');
  assert.equal(App.dispatch({ ...stale, tradeId:App.state.trade.id }), true);
  assert.equal(s.sent.at(-1).revision, room.rev);
  s.apply(room, id);
  assert.equal(room.game.trade.responses[1], 'accept');
});

test('a committed move with a lost reply recovers once, without replay or an early end turn', async t => {
  t.mock.timers.enable({ apis:['setTimeout'] });
  const net = App.net = createRoomNet();
  const connected = net.host(undefined, host);
  const s = sockets[0];
  const { room, id } = s.enter();
  await connected;
  net.startGame(template());
  s.apply(room, id);
  const vid = legalSetupSettlements(App.state, 0)[0];
  assert.equal(App.dispatch({ type:'placeSettlement', pid:0, vid }), true);
  s.sync(room, id, 'state'); // a different player joined before we got a reply
  assert.equal(App.dispatch({ type:'endTurn', pid:0 }), false);
  command(room, id, s.sent.at(-1), now);
  t.mock.timers.tick(5000);
  assert.equal(net.reconnecting, true);
  t.mock.timers.tick(1000);
  const resumed = sockets[1];
  resumed.enter(room);
  assert.equal(net.reconnecting, false);
  assert.equal(App.state.buildings[vid].owner, 0);
  assert.equal(App.state.setup.step, 'road');
  assert.equal(resumed.sent.length, 1);
  assert.equal(resumed.sent[0].resume, true);
  t.mock.timers.tick(16000);
  assert.equal(sockets.length, 2);
});

test('spectators cannot reveal hands, vote, mark, or control the match', async () => {
  const { room, id } = enter(null, code, hello, 'creator', now);
  command(room, id, { type:'start', config:template(), roomSequence:0 }, now);
  const net = App.net = createRoomNet(code);
  const connected = net.join(code, guest.name, { ...guest, spectating:true });
  const s = sockets[0];
  s.enter(room);
  await connected;
  assert.equal(App.mySeat, -1);
  assert.equal(App.canManage(), false);
  assert.ok(App.state.players.every(p => !p.res && !p.dev));
  net.meta.vote = { id:'old' };
  net.sendVote('wait');
  App.ping(0, 0, 0);
  assert.equal(App.dispatch({ type:'roll', pid:0 }), false);
  assert.equal(s.sent.length, 1);
  App.leaveGame();
  assert.equal(recentRoom(), null);
});

test('a missing seat is forgotten, old saves remain, and different rooms use unrelated tokens', async () => {
  saved.set(HOST_SESSION, 'preserved');
  const net = App.net = createRoomNet();
  const connected = net.host(undefined, host);
  sockets[0].enter();
  await connected;
  net.stop();
  const session = recentRoom();
  const attempt = reopenRoom(session);
  sockets[1].open();
  sockets[1].emit({ type:'refused', reason:'missing', msg:'Room not found.' });
  await assert.rejects(attempt, /Room not found/);
  assert.equal(recentRoom(), null);
  assert.equal(saved.get(HOST_SESSION), 'preserved');
  const newRoom = App.net = createRoomNet();
  const next = newRoom.host(undefined, host);
  sockets[2].enter();
  await next;
  assert.notEqual(sockets[2].sent[0].token, sockets[0].sent[0].token);
});
