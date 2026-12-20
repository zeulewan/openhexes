import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { defaultConfig } from '../js/engine/config.js';
import { clearUsage, installUsage } from '../js/usage.js';

const saved = new Map();
globalThis.localStorage = {
  getItem: key => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: key => saved.delete(key),
};
globalThis.document = { documentElement: {}, getElementById: () => ({}) };
globalThis.window = { scrollTo() {} };
const { App, SAVE_KEY } = await import('../js/app.js');
const { Net, HOST_SESSION } = await import('../js/net.js');
const { storage } = await import('../js/ui/dom.js');
const first = { event: 'active', role: 'local', day: true, week: true, month: true, returning: false };
const start = { event: 'start', mode: 'solo', map: 'classic' };
const finish = { event: 'finish', mode: 'solo', minutes: 1 };

let events, cfg, enabled, visible, update;
beforeEach(({ mock }) => {
  mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: Date.UTC(2026, 11, 27, 12) });
  saved.clear();
  App.screens = { game() {}, menu() {}, lobby() {} };
  App.net = null;
  cfg = defaultConfig();
  cfg.rules.randomStart = false;
  enabled = visible = true;
  events = [];
  update = installUsage(App, {
    enabled: () => enabled, visible: () => visible, storage, send: event => events.push(event),
  });
});
afterEach(() => {
  App.clearMatch();
  delete App.onUsage;
  delete globalThis.confirm;
});

function end() {
  App.state.phase = 'gameOver';
  App.changed();
}

test('local starts and completions count once per game, including rematches', () => {
  assert.ok(App.startGame(cfg));
  App.changed();
  end();
  App.changed();
  assert.ok(App.rematch());
  end();
  assert.deepEqual(events, [start, first, finish, start, finish]);
  assert.equal(saved.size, 1);
  assert.ok(Number.isInteger(JSON.parse([...saved.values()][0])));
  clearUsage(storage);
  assert.equal(saved.size, 0);
});

test('saving, declining replacement and continuing do not start extra games or infer play time', ({ mock }) => {
  cfg.players[1].kind = 'human';
  App.startGame(cfg);
  globalThis.confirm = () => false;
  assert.equal(App.rematch(), false);
  App.leaveGame({ save: true });
  mock.timers.tick(120000);
  assert.deepEqual(events, [{ ...start, mode: 'local' }, first]);
  assert.ok(App.resume());
  end();
  assert.deepEqual(events.slice(2), [
    { ...first, day: false, week: false, month: false },
    { ...finish, mode: 'local', minutes: null },
  ]);
});

test('online reports are host-only except for opted-in active seats, with no room or account data', ({ mock }) => {
  const host = App.net = Object.assign(new Net(), { active: true, code: 'ABCDE', role: 'host' });
  cfg.players[1].kind = 'remote';
  const packets = [];
  host.guests.push({ name: 'Guest', token: 'private', connected: true, conn: {
    open: true, send: packet => packets.push(structuredClone(packet)),
  } });
  assert.ok(host.startGame(cfg));
  assert.equal(host.startGame(cfg), false);
  const savedHost = storage(HOST_SESSION);
  end();
  assert.deepEqual(events, [{ ...start, mode: 'online' }, { ...first, role: 'host' }, { ...finish, mode: 'online' }]);
  App.clearMatch();
  Object.assign(App, { state: savedHost.state, mySeat: 0 });
  App.changed();
  end();
  assert.deepEqual(events.slice(3), [{ ...finish, mode: 'online', minutes: null }]);
  App.clearMatch();
  events.length = 0;
  saved.clear();
  const guest = App.net = Object.assign(new Net(), { role: 'client', active: true });
  const [init, initial, over] = packets;
  guest.onClientData(init);
  guest.onClientData(initial);
  guest.onClientData(structuredClone(initial));
  guest.reconnecting = true;
  mock.timers.tick(120000);
  guest.reconnecting = false;
  guest.onClientData(over);
  assert.deepEqual(events, [{ ...first, role: 'guest' }]);
});

test('private, retired, spectator and demo sessions contribute nothing', ({ mock }) => {
  enabled = false;
  App.startGame(cfg);
  end();
  enabled = true;
  App.startGame(cfg, { demo: true });
  App.changed();
  end();
  App.net = { role: 'client', active: true, spectating: true };
  App.state.demo = null;
  App.state.phase = 'setup';
  App.mySeat = 0;
  App.changed();
  App.net.spectating = false;
  App.state.players[0].retired = true;
  App.changed();
  mock.timers.tick(240000);
  end();
  assert.deepEqual(events, []);
  assert.equal(saved.size, 0);
});

test('pause, background, opt-out and leaving the table stop activity', ({ mock }) => {
  App.startGame(cfg);
  mock.timers.tick(60000);
  App.setPaused(true);
  mock.timers.tick(240000);
  visible = false;
  App.setPaused(false);
  mock.timers.tick(240000);
  assert.deepEqual(events, [start, first]);
  visible = true;
  update();
  mock.timers.tick(60000);
  end();
  assert.deepEqual(events.at(-1), { ...finish, minutes: 2 });
  App.rematch();
  events.length = 0;
  enabled = false;
  clearUsage(storage);
  mock.timers.tick(120000);
  end();
  assert.deepEqual(events, []);
  assert.equal(saved.size, 0);
});

test('only active period boundaries increment daily, Monday-week, monthly and returning totals', ({ mock }) => {
  App.startGame(cfg);
  mock.timers.tick(120000);
  assert.deepEqual(events.at(-1), { ...first, day: false, week: false, month: false });
  mock.timers.setTime(Date.UTC(2026, 11, 28)); // Monday
  App.changed();
  assert.deepEqual(events.at(-1), { ...first, month: false, returning: true });
  mock.timers.setTime(Date.UTC(2027, 0, 1));
  App.changed();
  assert.deepEqual(events.at(-1), { ...first, week: false, returning: true });
  mock.timers.setTime(Date.UTC(2028, 0, 1));
  App.changed();
  assert.deepEqual(events.at(-1), { ...first, returning: true });
  assert.equal(events.length, 6);
});

test('unexpected map names are never sent and a failed transport does not interfere with play', () => {
  App.startGame(cfg);
  App.state.config.map = { shape: 'private name', custom: { name: 'sensitive' } };
  update(true);
  assert.deepEqual(events.at(-1), { ...start, map: 'custom' });
  App.clearMatch();
  installUsage(App, {
    enabled: () => true, visible: () => true, storage,
    send: async () => { throw new Error('offline'); },
  });
  assert.ok(App.startGame(cfg));
  assert.ok(saved.has(SAVE_KEY));
  end();
  assert.equal(saved.has(SAVE_KEY), false);
});
