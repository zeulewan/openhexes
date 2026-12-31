import assert from 'node:assert/strict';
import { test, beforeEach, afterEach } from 'node:test';
import { App, SAVE_KEY } from '../js/app.js';
import { defaultConfig } from '../js/engine/config.js';
import { legalSetupSettlements } from '../js/engine/game.js';
import { HOST_SESSION, Net } from '../js/net.js';
import { createRoomNet, recentRoom, reopenRoom } from '../js/roomClient.js';
import { installUsage } from '../js/usage.js';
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
  App.onUsage = null;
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

test('room discard countdown is authoritative with the turn timer off and survives pause and resume', async () => {
  const net = App.net = createRoomNet();
  const connected = net.host(undefined, host);
  const s = sockets[0];
  const { room, id } = s.enter();
  await connected;
  assert.equal(App.discardTimerSupported(), true);
  const cfg = template();
  Object.assign(cfg.rules, { turnTimerSeconds:0, discardTimerSeconds:20 });
  net.guestLimit = 1;
  net.setRoom({ config:cfg, capacity:2, hostInfo:host });
  s.apply(room, id);
  assert.equal(net.lobby.options.discardTimer, 20);
  enter(room, room.code, { ...hello, ...guest, create:false }, 'guest', now);
  assert.equal(net.startGame(cfg), true);
  s.apply(room, id);
  room.game.phase = 'discard';
  room.game.pendingDiscards = { 0:4, 1:4 };
  assert.equal(App.setDiscardTimerSeconds(12), false);
  assert.equal(App.setDiscardTimerSeconds(30), true);
  assert.equal(App.config.rules.discardTimerSeconds, 20);
  s.apply(room, id);
  assert.equal(App.config.rules.discardTimerSeconds, 30);
  assert.equal(App.turnTimer, null);
  assert.equal(App.discardTimer, null);
  assert.ok(Math.abs(App.state.discardClock.deadline - Date.now() - 30000) < 1500);
  assert.equal(App.setPaused(true), true);
  s.apply(room, id);
  assert.deepEqual(App.state.discardClock, { heldMs:30000 });
  assert.equal(App.setPaused(false), true);
  s.apply(room, id);
  s.close();
  net.foreground();
  const resumed = sockets[1];
  resumed.enter(room);
  assert.ok(Math.abs(App.state.discardClock.deadline - Date.now() - 30000) < 1500);
  App.state.discardClock.deadline = 1;
  assert.equal(App.expireDiscardTimer(), false);
  assert.deepEqual(App.state.pendingDiscards, { 0:4, 1:4 });
  assert.equal(App.setDiscardTimerSeconds(0), true);
  resumed.apply(room, id);
  assert.equal(App.config.rules.discardTimerSeconds, 0);
  assert.equal(App.state.discardClock, undefined);
});

test('older room servers receive no discard option and saved preferences are left intact', async () => {
  const net = App.net = createRoomNet();
  const connected = net.host(undefined, host);
  const s = sockets[0];
  const { room, id } = s.enter();
  await connected;
  const [packet] = frames(room, id, 'lobby', now);
  delete packet.discardTimer;
  delete packet.lobby.discardTimer;
  delete packet.lobby.discardTimerSeconds;
  s.emit(packet);
  assert.equal(App.discardTimerSupported(), false);
  const cfg = template();
  cfg.rules.discardTimerSeconds = 20;
  net.pushLobby(cfg);
  assert.equal(Object.hasOwn(s.sent.at(-1).config.rules, 'discardTimerSeconds'), false);
  assert.equal(net.startGame(cfg), true);
  assert.equal(Object.hasOwn(s.sent.at(-1).config.rules, 'discardTimerSeconds'), false);
  assert.equal(cfg.rules.discardTimerSeconds, 20);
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
  assert.equal(App.setDiscardTimerSeconds(20), false);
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

test('opted-in devices report activity without duplicating server match counts', () => {
  const events = [];
  App.state = { phase:'main', players:[{ kind:'human' }] };
  App.screen = 'game';
  App.mySeat = 0;
  App.net = { active:true, server:true, role:'host' };
  const sample = installUsage(App, { send:event => events.push(event), storage:() => null, enabled:() => true, visible:() => true });
  sample(true);
  App.state.phase = 'gameOver';
  sample();
  App.net = null;
  assert.deepEqual(events.map(e => e.event), ['active']);
  assert.equal(events[0].role, 'host');
});
