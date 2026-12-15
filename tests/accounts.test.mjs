import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runInNewContext } from 'node:vm';
import { defaultConfig } from '../js/engine/config.js';
import { createGame } from '../js/engine/game.js';
import worker from '../server/accounts.mjs';
import { localAccountEnv } from '../server/local.mjs';

function client(env) {
  let cookie = '';
  return async (path, body = {}, headers = {}) => {
    const text = JSON.stringify(body);
    const response = await worker.fetch(new Request('https://openhexes.com/api/account/' + path, {
      method: 'POST', headers: {
        'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(text),
        'CF-Connecting-IP': '192.0.2.10', 'X-OpenHexes': '1', cookie, ...headers,
      }, body: text,
    }), env);
    const session = response.headers.get('Set-Cookie');
    if (session) {
      assert.match(session, /^__Host-openhexes=.*; Path=\/; HttpOnly; Secure; SameSite=Strict;/);
      cookie = session.split(';')[0];
    }
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, data: await response.json(), cookie };
  };
}

test('username accounts sync editable artwork and deduplicate private game results', async () => {
  const env = localAccountEnv();
  const first = client(env), other = client(env);
  const auth = { username: 'Player_1', password: randomUUID() };
  const initial = await first('register', auth);
  assert.equal(initial.status, 200);
  assert.deepEqual(Object.keys(initial.data).sort(), ['average', 'best', 'color', 'flag', 'gained', 'games', 'knights', 'recent', 'road', 'username', 'wins']);
  assert.equal((await other('register', { ...auth, username: 'PLAYER_1' })).status, 409);
  assert.equal((await other('login', { ...auth, password: randomUUID() })).status, 401);
  assert.equal((await other('me')).status, 401);
  const art = { username: auth.username, color: '#fe5400', flag: '09'.repeat(72) };
  assert.equal((await first('art', art)).status, 200);
  const result = { username: auth.username, score: 10, won: true, match: randomUUID(), gained: 34, road: 5, knights: 2 };
  assert.equal((await first('result', result)).data.wins, 1);
  assert.equal((await first('result', result)).data.games, 1);
  const login = await other('login', { ...auth, username: 'player_1' });
  assert.equal(login.status, 200);
  assert.deepEqual(login.data, { ...art, games: 1, wins: 1, best: 10, average: 10, gained: 34, road: 5, knights: 2,
    recent: [{ score: 10, won: true }] });
  const second = { ...result, match: randomUUID(), score: 7, won: false, road: 8 };
  assert.equal((await other('result', { ...second, gained: -1 })).status, 400);
  assert.equal((await other('result', second)).data.average, 8.5);
  const updated = (await first('me')).data;
  assert.deepEqual([updated.road, updated.gained, updated.knights], [8, 68, 4]);
  assert.deepEqual(updated.recent, [{ score: 7, won: false }, { score: 10, won: true }]);
  assert.notEqual(login.cookie, initial.cookie);
  assert.equal((await other('art', { ...art, flag: 'ab'.repeat(72) })).status, 200);
  assert.equal((await first('me')).data.flag, 'ab'.repeat(72));
  await first('logout');
  assert.equal((await first('me', {}, { cookie: initial.cookie })).status, 401);
  assert.equal((await other('me')).status, 200);
});

test('a restarted local account server retains the artwork and password verifier', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'oh-accounts-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const auth = { username: 'Player_2', password: randomUUID() };
  const send = client(localAccountEnv(directory));
  assert.equal((await send('register', auth)).status, 200);
  const flag = '0b'.repeat(72);
  assert.equal((await send('art', { username: auth.username, color: '#123abc', flag })).status, 200);
  const login = await client(localAccountEnv(directory))('login', auth);
  assert.equal(login.data.flag, flag);
});

test('the iPhone runtime attaches one stable match ID to a resumed game and reports the final score', () => {
  const cfg = defaultConfig();
  Object.assign(cfg.rules, { randomStart: false, vpTarget: 4 });
  const state = createGame(cfg);
  Object.assign(state, { phase: 'main', turn: 4, round: 2, devDeck: ['vp'] });
  state.buildings[0] = { owner: 0, type: 'city' };
  state.buildings[4] = { owner: 0, type: 'settlement' };
  Object.assign(state.players[0].res, { ore: 1, sheep: 1, wheat: 1 });
  const match = randomUUID();
  const key = 'katanittes.save.v1';
  const saved = new Map([[key, JSON.stringify(state)]]);
  const results = [];
  const context = {
    nativeUUID: () => match,
    nativeResult: json => results.push(JSON.parse(json)),
    nativePublish() {},
    nativeNotice: message => assert.fail(message),
    localStorage: {
      getItem: key => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value),
      removeItem: key => saved.delete(key),
    },
    clearTimeout, setTimeout, structuredClone,
  };
  const script = readFileSync(new URL('../ios/OpenHexes/GameRuntime.js', import.meta.url), 'utf8');
  runInNewContext('const crypto = {randomUUID: nativeUUID};\n' + script, context);
  context.gameRuntime.start();
  assert.ok(context.gameRuntime.resume());
  assert.equal(JSON.parse(saved.get(key)).localId, match);
  assert.ok(context.gameRuntime.send('buyDev', '{}'));
  assert.deepEqual(results, [{ match, won: true, score: 4, gained: 0, road: 0, knights: 0 }]);
});

test('accounts isolate players, reject invalid media and enforce origin and rate checks', async () => {
  const env = localAccountEnv(), send = client(env);
  const auth = { username: 'Example', password: randomUUID() };
  assert.equal((await send('register', auth, { Origin: 'https://example.org' })).status, 403);
  assert.equal((await send('register', { ...auth, username: 'no spaces' })).status, 400);
  assert.equal((await send('register', auth)).status, 200);
  const art = { username: auth.username, color: '#123123', flag: 'data:image/svg+xml;base64,AAAA' };
  assert.equal((await send('art', art)).status, 400);
  assert.equal((await send('art', { ...art, username: 'Another' })).status, 401);
  assert.equal((await send('art', { ...art, flag: 'x'.repeat(62000) })).status, 413);
  assert.equal((await send('result', { username: auth.username, score: 9, won: 1 })).status, 400);
  env.LOGIN_LIMIT = { limit: () => ({ success: false }) };
  assert.equal((await send('login', auth)).status, 429);
});
