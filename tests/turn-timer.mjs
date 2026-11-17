import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { defaultConfig } from '../js/engine/config.js';
import { applyAction, createGame, legalSetupRoads, legalSetupSettlements } from '../js/engine/game.js';

const saved = new Map();
const startTime = 1_800_000_000_000;
globalThis.localStorage = {
  getItem: key => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: key => saved.delete(key),
};
globalThis.document = { documentElement: {}, getElementById: () => ({ innerHTML: '' }) };
globalThis.window = { scrollTo() {} };
const { App, SAVE_KEY } = await import('../js/app.js');
const { HOST_SESSION, Net } = await import('../js/net.js');

beforeEach(() => {
  saved.clear();
  App.screens = { game() {}, menu() {} };
  App.screen = 'game';
  App.state = App.config = App.net = App.mySeat = null;
  App.onLeave = null;
  App.listeners = [];
});

afterEach(() => {
  clearTimeout(App.turnTimer);
  clearTimeout(App.botTimer);
  App.turnTimer = App.botTimer = null;
});

function match(seconds, tweak = () => {}) {
  const cfg = defaultConfig();
  cfg.seed = 99;
  cfg.rules.randomStart = false;
  cfg.rules.turnTimerSeconds = seconds;
  cfg.players.forEach(p => (p.kind = 'human'));
  tweak(cfg);
  App.state = createGame(cfg);
  return App.state;
}

function inTurn(st, phase) {
  st.phase = phase;
  st.turn = st.round = 1;
  App.changed();
}

function expire() {
  App.state.turnClock.deadline = Date.now() - 1;
  assert.equal(App.expireTurnTimer(), true);
}

test('new and older games are untimed by default; a local player can turn the clock on or off', ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: startTime });
  assert.equal(defaultConfig().rules.turnTimerSeconds, 0);
  const st = match(undefined);
  App.changed();
  assert.equal(App.turnTimerSeconds(), 0);
  assert.equal(App.turnTimeRemaining(), null);
  assert.equal(App.turnTimer, null);
  assert.equal(App.setTurnTimerSeconds(45), false);

  assert.equal(App.setTurnTimerSeconds(60), true);
  mock.timers.tick(2_000);
  assert.equal(App.turnTimeRemaining(), 58_000);
  assert.equal(App.setTurnTimerSeconds(60), true);
  assert.equal(App.turnTimeRemaining(), 58_000);
  assert.equal(App.setTurnTimerSeconds(0), true);
  assert.equal(App.turnTimeRemaining(), null);
  mock.timers.tick(61_000);
  assert.equal(st.actions, 0);
});

test('setup shares one deadline for the settlement and road, then starts the next placement clock', ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: startTime });
  const st = match(30);
  App.changed();
  const firstDeadline = st.turnClock.deadline;
  mock.timers.tick(29_999);
  assert.equal(st.actions, 0);
  mock.timers.tick(1);
  assert.ok(Object.keys(st.buildings).length === 1);
  if (st.setup.step === 'road') {
    assert.equal(st.turnClock.deadline, firstDeadline);
    expire();
  }
  assert.equal(Object.keys(st.roads).length, 1);
  assert.equal(st.setup.idx, 1);
  assert.equal(st.setup.step, 'settlement');
  assert.equal(App.turnTimeRemaining(), 30_000);
});

test('expired turns legally roll, discard all required hands, move the robber, and advance', ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: startTime });
  const st = match(30, cfg => { cfg.rules.diceMode = 'balanced'; });
  st.diceDeck = [[1, 1], [1, 2], [1, 3], [1, 4], [1, 5], [3, 4]];
  for (const pid of [0, 1]) {
    st.players[pid].res.wood = 8;
    st.bank.wood -= 8;
  }
  const oldRobber = st.board.robber;
  inTurn(st, 'roll');
  expire();
  assert.deepEqual(st.dice, [3, 4]);
  assert.equal(st.phase, 'discard');
  assert.equal(App.turnTimeRemaining(), 0);
  assert.deepEqual(st.pendingDiscards, { 0: 4, 1: 4 });

  expire();
  assert.equal(st.players[0].res.wood, 4);
  expire();
  assert.equal(st.players[1].res.wood, 4);
  assert.equal(st.phase, 'robber');
  expire();
  assert.notEqual(st.board.robber, oldRobber);
  assert.equal(st.phase, 'main');
  expire();
  assert.equal(st.current, 1);
  assert.equal(st.turn, 2);
  assert.equal(st.phase, 'roll');
  assert.equal(App.turnTimeRemaining(), 30_000);
});

test('expiring free roads and open trades leaves ordinary engine state consistent', ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: startTime });
  const st = match(60);
  st.freeRoads = 2;
  inTurn(st, 'roadBuilding');
  expire();
  assert.equal(st.freeRoads, 0);
  assert.equal(st.phase, 'main');

  st.players[0].res.wood = 1;
  st.bank.wood -= 1;
  assert.equal(applyAction(st, { type: 'proposeTrade', pid: 0, give: { wood: 1 }, get: { brick: 1 } }).ok, true);
  App.changed();
  expire();
  assert.equal(st.trade, null);
  assert.equal(st.players[0].res.wood, 1);
  assert.equal(st.current, 1);

  st.phase = 'gameOver';
  App.changed();
  assert.equal(App.turnTimeRemaining(), null);
  assert.equal(App.setTurnTimerSeconds(30), false);
});

test('hosts publish remaining time and runtime settings and guests cannot change them', ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: startTime });
  const st = match(60);
  const packets = [];
  const host = Object.assign(new Net(), { role: 'host', active: true });
  const conn = { open: true, send: packet => packets.push(structuredClone(packet)) };
  host.guests = [{ seat: 1, conn, connected: true }];
  App.net = host;
  inTurn(st, 'main');
  mock.timers.tick(12_000);
  App.changed();
  assert.equal(packets.at(-1).turnTimeLeft, 48_000);
  assert.equal('turnClock' in packets.at(-1).state, false);

  const guest = Object.assign(new Net(), { role: 'client', active: true });
  App.net = guest;
  mock.timers.setTime(startTime + 3_612_000);
  guest.onClientData(packets[0]);
  guest.onClientData(packets.at(-2));
  guest.onClientData(packets.at(-1));
  assert.equal(App.turnTimerSeconds(), 60);
  assert.equal(App.turnTimeRemaining(), 48_000);
  assert.equal(App.turnTimer, null);
  assert.equal(App.setTurnTimerSeconds(0), false);
  const outgoing = [];
  guest.conn = { open: true, send: packet => outgoing.push(packet) };
  guest.sendAction({ type: 'roll', pid: 1 });
  assert.equal(outgoing[0].turnScope, packets.at(-1).turnScope);
  mock.timers.tick(3_000);
  assert.equal(App.turnTimeRemaining(), 45_000);

  App.net = host;
  App.state = st;
  assert.equal(App.setTurnTimerSeconds(0), true);
  assert.equal(packets.at(-1).turnTimeLeft, null);
  App.net = guest;
  guest.onClientData(packets.at(-1));
  assert.equal(App.turnTimerSeconds(), 0);
  assert.equal(App.turnTimeRemaining(), null);
});

test('delayed and duplicate timed setup actions cannot carry into the next placement for the same seat', ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: startTime });
  const st = match(30, cfg => { cfg.players.splice(2); });
  const host = Object.assign(new Net(), { role: 'host', active: true });
  const packets = [];
  const conn = { open: true, send: packet => packets.push(packet) };
  host.guests = [{ seat: 1, conn, connected: true }];
  App.net = host;
  App.changed();
  expire();
  expire();
  assert.equal(st.current, 1);
  const oldScope = st.turnClock.scope;
  const oldPicks = legalSetupSettlements(st, 1);
  expire();
  expire();
  assert.equal(st.current, 1);
  assert.notEqual(st.turnClock.scope, oldScope);
  const newScope = st.turnClock.scope;
  const vid = legalSetupSettlements(st, 1).find(v => oldPicks.includes(v));
  assert.notEqual(vid, undefined);
  const placeSettlement = { type: 'action', action: { type: 'placeSettlement', pid: 1, vid } };
  const expectStale = () => assert.deepEqual(packets.at(-1), { type: 'error', msg: 'El tiempo del turno se agotó.' });

  const actions = st.actions;
  host.onHostData(conn, { ...placeSettlement, turnScope: oldScope });
  expectStale();
  assert.equal(st.actions, actions);
  assert.equal(st.setup.step, 'settlement');

  host.onHostData(conn, { ...placeSettlement, turnScope: newScope });
  assert.equal(st.setup.step, 'road');
  const eid = legalSetupRoads(st, 1)[0];
  const placeRoad = { type: 'action', action: { type: 'placeRoad', pid: 1, eid }, turnScope: newScope };
  host.onHostData(conn, placeRoad);
  assert.equal(st.actions, actions + 2);
  host.onHostData(conn, placeRoad);
  expectStale();
  assert.equal(st.actions, actions + 2);
});

test('older peers can still send ordinary actions without a timer scope', ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: startTime });
  const host = Object.assign(new Net(), { role: 'host', active: true });
  const packets = [];
  const conn = { open: true, send: packet => packets.push(packet) };
  host.guests = [{ seat: 1, conn, connected: true }];
  App.net = host;
  for (const seconds of [0, 30]) {
    const st = match(seconds);
    st.current = 1;
    inTurn(st, 'main');
    host.onHostData(conn, { type: 'action', action: { type: 'endTurn', pid: 1 } });
    assert.equal(st.turn, 2);
    assert.equal(packets.at(-1).type, 'state');
  }
});

test('saved local matches and reopened rooms get a fresh deadline; legacy saves stay untimed', async ({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setTimeout'], now: startTime });
  const st = match(90);
  inTurn(st, 'main');
  st.turnClock.deadline = startTime - 20_000;
  saved.set(SAVE_KEY, JSON.stringify(st));
  assert.equal(App.resume(), true);
  assert.equal(App.turnTimeRemaining(), 90_000);

  saved.set(HOST_SESSION, JSON.stringify({ code: 'ABC23', state: st, guests: [] }));
  mock.method(Net.prototype, 'host', async function (code) {
    Object.assign(this, { active: true, role: 'host', code });
  });
  await Net.reopen();
  assert.equal(App.net.code, 'ABC23');
  assert.equal(App.turnTimeRemaining(), 90_000);

  const legacy = structuredClone(st);
  delete legacy.config.rules.turnTimerSeconds;
  delete legacy.turnClock;
  saved.set(HOST_SESSION, JSON.stringify({ code: 'OLD12', state: legacy, guests: [] }));
  await Net.reopen();
  assert.equal(App.net.code, 'OLD12');
  assert.equal(App.turnTimerSeconds(), 0);
  assert.equal(App.turnTimeRemaining(), null);
});

test('a legacy guest arcade event gets a normal error and leaves trade intact', () => {
  const st = match(0);
  const host = Object.assign(new Net(), { role: 'host', active: true });
  const packets = [];
  const conn = { open: true, send: packet => packets.push(packet) };
  host.guests = [{ seat: 1, conn, connected: true }];
  App.net = host;
  inTurn(st, 'main');
  st.players[0].res.wood = 1;
  st.bank.wood -= 1;
  assert.equal(applyAction(st, { type: 'proposeTrade', pid: 0, give: { wood: 1 }, get: { brick: 1 } }).ok, true);
  const actions = st.actions;
  host.onHostData(conn, { type: 'action', action: { type: 'adhdWin', pid: 1 } });
  assert.deepEqual(packets.at(-1), { type: 'error', msg: 'Acción desconocida.' });
  assert.equal(st.actions, actions);
  assert.ok(st.trade);
});
