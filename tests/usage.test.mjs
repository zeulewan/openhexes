import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConfig } from '../js/engine/config.js';

// Run the shared web and APK entry point with a previous version's opt-in.
// Stub rendering only, so startup, account callbacks and saves still run.
for (const platform of ['web', 'android']) {
  test(platform + ' ignores legacy analytics preferences and plays locally without reporting', async ({ mock }) => {
    const legacy = new Map([['openhexes.usageConsent', 'true'], ['openhexes.lastPlayBucket', '1']]);
    const saved = new Map(legacy);
    const touches = [];
    globalThis.localStorage = {
      getItem(key) { touches.push(key); return saved.get(key) ?? null; },
      setItem(key, value) { touches.push(key); saved.set(key, value); },
      removeItem(key) { touches.push(key); saved.delete(key); },
    };
    globalThis.location = new URL('https://openhexes.com/');
    globalThis.window = { addEventListener() {}, localStorage: globalThis.localStorage };
    globalThis.document = {
      visibilityState: 'visible', addEventListener() {}, querySelectorAll: () => [],
      documentElement: {
        dataset: {}, classList: { toggle() {} }, style: { setProperty() {}, removeProperty() {} },
        hasAttribute: key => platform === 'android' && key === 'data-android-app',
      },
    };
    globalThis.MutationObserver = class { observe() {} };
    const fetch = mock.method(globalThis, 'fetch', async () => new Response());
    mock.timers.enable({ apis: ['Date', 'setInterval', 'setTimeout'], now: Date.UTC(2026, 11, 27) });
    const { App, SAVE_KEY } = await import('../js/app.js');
    mock.method(App, 'go', screen => { App.screen = screen; });
    await import('../js/main.js?' + platform);
    assert.equal(App.screen, 'menu');
    const cfg = defaultConfig();
    cfg.rules.randomStart = false;
    assert.ok(App.startGame(cfg));
    assert.ok(saved.has(SAVE_KEY));
    mock.timers.tick(240000);
    App.leaveGame({ save: true });
    assert.ok(App.resume());
    App.state.phase = 'gameOver';
    App.changed();
    assert.equal(saved.has(SAVE_KEY), false);
    App.clearMatch();
    assert.deepEqual(touches.filter(key => legacy.has(key)), []);
    assert.equal(fetch.mock.callCount(), 0);
  });
}
