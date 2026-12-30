import assert from 'node:assert/strict';
import test from 'node:test';
import { botAct } from '../js/engine/bot.js';
import { defaultConfig, DISCARD_TIMER_OPTIONS } from '../js/engine/config.js';
import { RES } from '../js/engine/constants.js';
import { pendingActors, playerHandSize } from '../js/engine/game.js';
import { act, setController, validateConfig } from '../server/match.mjs';
import { command, depart, enter, frames, nextWake, tick } from '../server/room.mjs';

function join(r, i, now = 0, resume = false) {
  return enter(r, 'Z23ABC', { type:'hello', v:1, name:'Seat ' + i, create:!r, resume, spectating:i < 0 },
    'private-' + i, now);
}
const request = (r, type, data) => ({ type, matchId:r.matchId, revision:r.rev, ...data });
const snapshot = (r, id, now, kind = 'state') => frames(r, id, kind, now).at(-1);
const move = (r, id, action, now) => command(r, id, request(r, 'action', { action }), now);
const timer = (r, seconds, now) => command(r, r.leader, request(r, 'discardTimer', { seconds }), now);
const pause = (r, paused, now) => command(r, r.leader, request(r, 'pause', { paused }), now);

function rollSeven(rules) {
  const { room:r, id } = join(null, 0);
  const ids = [id, join(r, 1).id, join(r, 2).id];
  const watch = join(r, -1).id;
  const config = defaultConfig();
  config.players.length = 3;
  config.players[1].kind = config.players[2].kind = 'remote';
  Object.assign(config.rules, { randomStart:false, diceMode:'balanced', startBonus:2 }, rules);
  command(r, id, { type:'start', roomSequence:0, config }, 0);
  const s = r.game;
  while (s.phase === 'setup') move(r, ids[s.current], botAct(s, s.current), 0);
  assert.equal(s.phase, 'roll');
  assert.equal(snapshot(r, id, 0).discardTimeLeft, null);
  s.diceDeck = [[3,4]];
  move(r, id, { type:'roll' }, 1000);
  assert.deepEqual(pendingActors(s), [0,1,2]);
  return { r, ids, watch };
}

test('discard timer is advertised, strictly validated, and absent from legacy rules', () => {
  const { room, id } = join(null, 0);
  const guest = join(room, 1).id;
  const initial = snapshot(room, id, 0, 'lobby');
  assert.equal(initial.discardTimer, 1);
  assert.equal(initial.lobby.discardTimer, 1);
  assert.equal(initial.lobby.discardTimerSeconds, 0);
  const config = defaultConfig();
  assert.ok(!Object.hasOwn(validateConfig(config).rules, 'discardTimerSeconds'));
  for (const seconds of ['20', 25, -1, 120.5, 1e9, true, null]) {
    config.rules.discardTimerSeconds = seconds;
    assert.throws(() => validateConfig(config), /Invalid game options/);
  }
  for (const seconds of DISCARD_TIMER_OPTIONS) {
    config.rules.discardTimerSeconds = seconds;
    command(room, id, { type:'configure', config }, 0);
    const frame = snapshot(room, guest, 0, 'lobby');
    assert.equal(frame.lobby.discardTimerSeconds, seconds);
    assert.equal(frame.config, undefined);
  }
  const { r } = rollSeven({ turnTimerSeconds:30 });
  assert.equal(nextWake(r), null);
  assert.equal(tick(r, 100000), null);
  assert.equal(snapshot(r, r.leader, 100000).discardTimeLeft, null);
  assert.equal(r.game.turnClock.heldMs, 30000);
});

test('one shared deadline discards only outstanding hands, once, with private per-seat effects', () => {
  const { r, ids, watch } = rollSeven({ discardTimerSeconds:20, turnTimerSeconds:45 });
  const s = r.game;
  const before = s.players.map(playerHandSize);
  const counts = { ...s.pendingDiscards };
  const guest = snapshot(r, ids[1], 3000, 'init');
  assert.equal(guest.discardTimer, 1);
  assert.equal(guest.discardTimerSeconds, 20);
  assert.equal(guest.discardTimeLeft, 18000);
  assert.equal(guest.turnTimeLeft, 45000);
  assert.equal(guest.state.discardClock, undefined);
  const competing = request(r, 'action', { action:botAct(s, 2) });
  move(r, ids[1], botAct(s, 1), 7000);
  assert.throws(() => command(r, ids[2], competing, 7000), /match has changed/);
  assert.equal(nextWake(r), 21000);
  assert.equal(tick(r, 20999), null);
  const late = request(r, 'action', { action:botAct(s, 2) });
  assert.throws(() => act(s, 2, late.action, 21000), /discard timer ran out/);
  const rev = r.rev;
  assert.equal(tick(r, 21000), 'move');
  assert.equal(r.rev, rev + 1);
  assert.throws(() => command(r, ids[2], late, 21000), /match has changed/);
  assert.equal(tick(r, 21000), null);
  assert.equal(s.phase, 'robber');
  assert.deepEqual(s.pendingDiscards, {});
  assert.equal(s.discardClock, undefined);
  assert.equal(nextWake(r), 66000);
  for (const [i, p] of s.players.entries()) {
    assert.equal(playerHandSize(p), before[i] - counts[i]);
    assert.equal(p.stats.lost, counts[i]);
  }
  for (const resource of RES) {
    assert.ok(s.players.every(p => p.res[resource] >= 0));
    assert.equal(s.players.reduce((n, p) => n + p.res[resource], s.bank[resource]), s.bankTotal);
  }
  const publicView = snapshot(r, watch, 21000, 'move');
  assert.equal(publicView.discardTimeLeft, null);
  assert.deepEqual(publicView.state.fx, [0,2].map(pid => ({ kind:'discard', pid, count:counts[pid] })));
  const own = snapshot(r, ids[2], 21000, 'move').state.fx;
  assert.equal(own[0].res, undefined);
  assert.equal(Object.values(own[1].res).reduce((a, b) => a + b), counts[2]);
});

test('only the leader edits the discard timer, including while paused and with turn timing off', () => {
  const { r, ids, watch } = rollSeven({ noRobber:true });
  for (const id of [ids[1], watch]) {
    assert.throws(() => command(r, id, request(r, 'discardTimer', { seconds:10 }), 2000));
  }
  assert.throws(() => timer(r, '20', 2000), /Invalid timer/);
  assert.equal(timer(r, 20, 2000), 'state');
  assert.equal(nextWake(r), 22000);
  timer(r, 20, 4000);
  assert.equal(nextWake(r), 22000);
  pause(r, true, 5000);
  assert.equal(nextWake(r), null);
  assert.equal(tick(r, 30000), null);
  assert.equal(snapshot(r, ids[1], 30000).discardTimeLeft, 17000);
  timer(r, 15, 30000);
  assert.equal(snapshot(r, ids[1], 31000).discardTimeLeft, 15000);
  assert.equal(nextWake(r), null);
  pause(r, false, 32000);
  assert.equal(nextWake(r), 47000);
  timer(r, 0, 33000);
  assert.equal(nextWake(r), null);
  assert.equal(snapshot(r, ids[1], 90000).discardTimeLeft, null);
  timer(r, 10, 90000);
  assert.equal(tick(r, 100000), 'move');
  assert.equal(r.game.phase, 'main');
  assert.equal(r.game.turnClock, undefined);
  assert.equal(nextWake(r), null);
  command(r, ids[0], request(r, 'return'), 101000);
  assert.equal(snapshot(r, ids[1], 101000, 'lobby').lobby.discardTimerSeconds, 10);
});

test('hibernation, brief reconnects and an all-away auto-pause preserve the shared clock', () => {
  let { r, ids } = rollSeven({ discardTimerSeconds:20, turnTimerSeconds:30 });
  depart(r, ids[1], 2000);
  assert.equal(join(r, 1, 3000, true).id, ids[1]);
  assert.equal(nextWake(r), 21000);
  for (const id of ids) depart(r, id, 6000);
  assert.equal(r.autoPaused, true);
  r = JSON.parse(JSON.stringify(r));
  assert.equal(tick(r, 40000), null);
  for (const i of [0,1,2]) assert.equal(join(r, i, 41000, true).id, ids[i]);
  assert.equal(snapshot(r, ids[1], 41000, 'init').discardTimeLeft, 15000);
  r = JSON.parse(JSON.stringify(r));
  assert.equal(nextWake(r), 56000);
  assert.equal(tick(r, 56000), 'move');
  assert.equal(nextWake(r), 86000);
});

test('an earlier bot alarm and manual completion cancel the discard deadline without spending turn time', () => {
  const { r, ids } = rollSeven({ discardTimerSeconds:20, turnTimerSeconds:30 });
  const s = r.game;
  setController(s, 2, 'bot', 3000);
  assert.equal(nextWake(r), 3550);
  assert.equal(tick(r, 3550), 'move');
  assert.deepEqual(pendingActors(s), [0,1]);
  assert.equal(nextWake(r), 21000);
  move(r, ids[0], botAct(s, 0), 5000);
  move(r, ids[1], botAct(s, 1), 6000);
  assert.equal(s.phase, 'robber');
  assert.equal(s.discardClock, undefined);
  assert.equal(tick(r, 21000), null);
  assert.equal(nextWake(r), 36000);
});
