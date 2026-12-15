import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { App, SAVE_KEY } from '../js/app.js';
import { defaultConfig, MODES } from '../js/engine/config.js';
import { applyAction, canBankTrade, createGame, openEnded, pendingActors } from '../js/engine/game.js';
import { botAct } from '../js/engine/bot.js';
import { Net } from '../js/net.js';

function table() {
  const cfg = defaultConfig();
  cfg.seed = 501;
  cfg.rules.randomStart = false;
  const s = createGame(cfg);
  s.phase = 'main';
  s.turn = 3;
  s.players[0].res.wood = 4;
  s.players[1].res.ore = 5;
  s.players[2].res.wheat = 3;
  return s;
}

function act(s, type, pid, args) {
  const result = applyAction(s, { type, pid, ...args });
  assert.equal(result.ok, true, JSON.stringify(result.error));
}

function reject(s, type, pid, args) {
  const original = structuredClone(s);
  assert.equal(applyAction(s, { type, pid, ...args }).ok, false);
  assert.deepEqual(s, original);
}

const terms = { give: { wood: 2 }, get: { ore: 1 } };
const reply = { give: { ore: 2 }, get: { wood: 3 } };

test('a blank side is an invitation to negotiate, never a transfer', () => {
  for (const offer of [{ give: terms.give }, { get: terms.get }]) {
    const s = table();
    reject(s, 'proposeTrade', 0, { give: {}, get: {} });
    reject(s, 'proposeTrade', 0, { give: { wood: 1 }, get: { wood: 1 } });
    act(s, 'proposeTrade', 0, { ...offer, to: [1] });
    const tradeId = s.trade.id;
    assert.equal(openEnded(s.trade), true);
    reject(s, 'respondTrade', 1, { tradeId, accept: true });
    reject(s, 'counterTrade', 1, { tradeId, give: reply.give });
    reject(s, 'counterTrade', 1, { tradeId, give: { ore: 6 }, get: reply.get });
    reject(s, 'counterTrade', 2, { tradeId, give: { wheat: 1 }, get: reply.get });
    act(s, 'counterTrade', 1, { tradeId, ...reply });
    assert.deepEqual(pendingActors(s), [0]);
    assert.equal(s.players[1].res.ore, 5);
    reject(s, 'confirmTrade', 0, { tradeId, with: 1 });
    act(s, 'confirmTrade', 0, { tradeId, counterId: s.trade.counters[1].id, with: 1 });
    assert.equal(s.trade, null);
    assert.deepEqual(s.players.slice(0, 2).map(p => [p.res.wood, p.res.ore]), [[1, 2], [3, 3]]);
    assert.equal(s.fx[0].give.wood, 3);
    assert.equal(s.fx[0].get.ore, 2);
  }
});

test('PeerJS null counter IDs confirm ordinary guest offers but never accept changed terms', () => {
  const s = table();
  s.current = 1;
  const offer = { give: { ore: 1 }, get: { wood: 1 }, to: [0] };
  act(s, 'proposeTrade', 1, offer);
  const tradeId = s.trade.id;
  act(s, 'respondTrade', 0, { tradeId, accept: true });
  act(s, 'confirmTrade', 1, { tradeId, with: 0, counterId: null });
  assert.equal(s.trade, null);
  assert.deepEqual(s.players.slice(0, 2).map(p => [p.res.wood, p.res.ore]), [[3, 1], [1, 4]]);

  act(s, 'proposeTrade', 1, offer);
  act(s, 'counterTrade', 0, { tradeId: s.trade.id, ...terms });
  reject(s, 'confirmTrade', 1, { tradeId: s.trade.id, with: 0, counterId: null });
});

test('cancelled, withdrawn and replaced deals cannot execute stale terms', () => {
  const s = table();
  act(s, 'proposeTrade', 0, terms);
  const tradeId = s.trade.id;
  act(s, 'respondTrade', 1, { tradeId, accept: true });
  act(s, 'respondTrade', 1, { tradeId, accept: false });
  reject(s, 'confirmTrade', 0, { tradeId, with: 1 });
  act(s, 'counterTrade', 1, { tradeId, ...reply });
  const old = { tradeId, counterId: s.trade.counters[1].id };
  act(s, 'counterTrade', 1, { tradeId, ...reply, get: { wood: 2 } });
  reject(s, 'confirmTrade', 0, { ...old, with: 1 });
  reject(s, 'respondTrade', 1, { ...old, accept: false });
  const latest = { tradeId, counterId: s.trade.counters[1].id };
  act(s, 'respondTrade', 1, { ...latest, accept: false });
  reject(s, 'confirmTrade', 0, { ...latest, with: 1 });
  reject(s, 'cancelTrade', 1, { tradeId });
  act(s, 'cancelTrade', 0, { tradeId });
  act(s, 'proposeTrade', 0, terms);
  reject(s, 'cancelTrade', 0, { tradeId });
  reject(s, 'counterTrade', 1, { tradeId, ...reply });
  act(s, 'respondTrade', 1, { tradeId: s.trade.id, accept: true });
  reject(s, 'confirmTrade', 0, { tradeId, with: 1 });
  act(s, 'confirmTrade', 0, { tradeId: s.trade.id, with: 1 });
  assert.deepEqual(s.players.slice(0, 2).map(p => [p.res.wood, p.res.ore]), [[2, 1], [2, 4]]);
});

test('bank trades outside a turn require opt-in and an uninterrupted main phase', () => {
  const s = table();
  const action = { give: 'ore', get: 'wood', turn: s.turn };
  reject(s, 'bankTrade', 1, action);
  MODES.find(mode => mode.id === 'outOfTurnBank').set(s.config, true);
  for (const phase of ['setup', 'roll', 'discard', 'robber', 'roadBuilding', 'gameOver']) {
    s.phase = phase;
    reject(s, 'bankTrade', 1, action);
  }
  s.phase = 'main';
  s.paused = true;
  reject(s, 'bankTrade', 1, action);
  s.paused = false;
  reject(s, 'bankTrade', 1, { ...action, turn: s.turn - 1 });
  act(s, 'proposeTrade', 0, { ...terms, to: [2] });
  reject(s, 'bankTrade', 1, action);
  act(s, 'cancelTrade', 0, { tradeId: s.trade.id });
  act(s, 'bankTrade', 1, action);
  assert.equal(s.players[1].res.wood, 1);
  assert.equal(s.players[1].res.ore, 1);
  assert.deepEqual(pendingActors(s), [0]);
  assert.equal(s.turn, 3);
});

test('only the proposer and author receive counteroffer terms, and private offers block bank trades', () => {
  const s = table();
  s.config.rules.outOfTurnBank = true;
  act(s, 'proposeTrade', 0, { ...terms, to: [1, 2] });
  act(s, 'counterTrade', 1, { tradeId: s.trade.id, ...reply });
  const net = new Net();
  const packets = [];
  const previous = App.state;
  try {
    App.state = s;
    net.saveMatch = () => true;
    net.guests = s.players.map(({ id }) => ({ seat: id, connected: true, conn: {
      open: true, send(packet) { if (packet.type === 'state') packets[id] = packet.state; },
    } }));
    net.broadcastState(s);
    assert.deepEqual(packets[0].trade.counters[1], packets[1].trade.counters[1]);
    assert.equal(packets[2].trade.counters[1], undefined);
    assert.equal(packets[3].trade, null);
    assert.equal(packets[3].tradeOpen, true);
    assert.equal(canBankTrade({ ...packets[3], config: s.config }, 3), false);
  } finally {
    App.state = previous;
  }
});

test('bots can complete an open offer while the proposer keeps the final choice', () => {
  const s = table();
  act(s, 'proposeTrade', 0, { give: { wood: 2 }, to: [1] });
  const result = botAct(s, 1);
  assert.equal(result.type, 'counterTrade');
  assert.equal(applyAction(s, result).ok, true);
  assert.equal(s.players[1].res.ore, 5);
  assert.deepEqual(pendingActors(s), [0]);
});

test('native hotseat passes to each recipient and then back to the proposer to confirm', () => {
  const s = table();
  s.players.forEach(p => { p.kind = 'human'; });
  s.config.rules.outOfTurnBank = true;
  const saves = new Map([[SAVE_KEY, JSON.stringify(s)]]);
  const context = {
    localStorage: {
      getItem: key => saves.get(key) ?? null,
      setItem: (key, value) => saves.set(key, value),
      removeItem: key => saves.delete(key),
    },
    nativePublish: json => { context.game = JSON.parse(json).game; },
    nativeNotice: message => assert.fail(message),
    clearTimeout, setTimeout, structuredClone,
  };
  runInNewContext(readFileSync(new URL('../ios/OpenHexes/GameRuntime.js', import.meta.url), 'utf8'), context);
  const runtime = context.gameRuntime;
  runtime.start();
  assert.ok(runtime.resume());
  const send = (type, fields) => assert.ok(runtime.send(type, JSON.stringify(fields)));
  assert.deepEqual(context.game.bankPassSeats, [1, 2, 3]);
  send('proposeTrade', { give: terms.give, to: [1, 2] });
  const tradeId = context.game.trade.id;
  assert.equal(context.game.seat, 1);
  assert.equal(context.game.canBankTrade, false);
  runtime.passBank(2);
  assert.equal(context.game.seat, 1);
  send('counterTrade', { tradeId, ...reply });
  assert.equal(context.game.seat, 2);
  assert.equal(context.game.trade.counters[1], undefined);
  send('respondTrade', { tradeId, accept: false });
  assert.equal(context.game.seat, 0);
  send('confirmTrade', { tradeId, with: 1, counterId: context.game.trade.counters[1].id });
  assert.equal(context.game.trade, null);
  assert.equal(context.game.hand.ore, 2);
  runtime.passBank(2);
  assert.equal(context.game.seat, 2);
  assert.equal(context.game.main, false);
  assert.equal(context.game.canBankTrade, true);
  runtime.passBank(0);
  assert.equal(context.game.seat, 0);
  assert.equal(context.game.main, true);
});
