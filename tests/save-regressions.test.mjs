import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { defaultConfig } from '../js/engine/config.js';

const saved = new Map();
globalThis.localStorage = {
  getItem: key => saved.get(key) ?? null,
  setItem: (key, value) => saved.set(key, value),
  removeItem: key => saved.delete(key),
};
globalThis.document = { documentElement: {}, getElementById: () => ({}) };
globalThis.window = { scrollTo() {} };
const { App, SAVE_KEY } = await import('../js/app.js');

beforeEach(() => {
  saved.clear();
  globalThis.confirm = () => assert.fail('Unexpected replacement prompt');
  App.screens = { game() {}, menu() {} };
  App.state = App.config = App.net = null;
});

afterEach(() => {
  clearTimeout(App.turnTimer);
  clearTimeout(App.botTimer);
});

function config(seed, botsOnly = false) {
  const cfg = defaultConfig();
  cfg.seed = seed;
  cfg.rules.randomStart = false;
  if (botsOnly) for (const p of cfg.players) p.kind = 'bot';
  return cfg;
}

test('watching bots, finishing a demo and replaying it preserve the local save and speed', ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  App.setSpeed(1400);
  assert.ok(App.startGame(config(123)));
  assert.ok(App.leaveGame({ save: true }));
  const checkpoint = saved.get(SAVE_KEY);
  assert.ok(checkpoint);
  assert.ok(App.startGame(config(321, true), { demo: true }));
  assert.equal(App.speed, 250);
  mock.timers.tick(250);
  assert.ok(App.state.actions > 0);
  assert.equal(saved.get(SAVE_KEY), checkpoint);
  App.setSpeed(60);
  App.state.phase = 'gameOver';
  App.changed();
  assert.equal(saved.get(SAVE_KEY), checkpoint);
  assert.ok(App.rematch());
  assert.equal(App.speed, 60);
  assert.ok(App.leaveGame({ save: true }));
  assert.equal(saved.get(SAVE_KEY), checkpoint);
  assert.equal(App.speed, 1400);
  assert.equal(saved.get('katanittes.speed'), '1400');
  assert.ok(App.resume());
  assert.equal(App.state.config.seed, 123);
});

test('canceling a new game or restart preserves the checkpoint until explicitly replaced', () => {
  assert.ok(App.startGame(config(3)));
  const state = App.state;
  const checkpoint = saved.get(SAVE_KEY);
  let prompts = 0;
  globalThis.confirm = () => { prompts++; return false; };
  assert.equal(App.rematch(), false);
  assert.equal(App.state, state);
  assert.ok(App.leaveGame({ save: true }));
  assert.equal(App.startGame(config(4)), false);
  assert.equal(App.screen, 'menu');
  assert.equal(saved.get(SAVE_KEY), checkpoint);
  assert.equal(prompts, 2);
  globalThis.confirm = () => true;
  assert.ok(App.startGame(config(4)));
  assert.equal(JSON.parse(saved.get(SAVE_KEY)).config.seed, 4);
  App.state.phase = 'gameOver';
  App.changed();
  assert.equal(saved.has(SAVE_KEY), false);
});
