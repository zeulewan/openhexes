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

test('signup uses 3–16 characters while existing accounts up to 24 can still sign in', async () => {
  const env = localAccountEnv();
  const user = client(env);
  const password = randomUUID();
  for (const length of [2, 17, 24, 25]) {
    const rejected = await user('register', { username: 'a'.repeat(length), password });
    assert.equal(rejected.status, 400);
    assert.equal(rejected.data.error, 'format');
  }
  assert.equal((await user('register', { username: 'abc', password })).status, 200);
  await user('logout');
  const original = 'a'.repeat(16);
  const created = await user('register', { username: original, password });
  assert.equal(created.status, 200);
  await user('logout');

  // Simulate a pre-limit account without changing any real account data.
  const username = 'b'.repeat(24);
  await env.DB.prepare('UPDATE players SET username=? WHERE username=?').bind(username, original).run();
  assert.equal((await user('login', { username: username + 'a', password })).data.error, 'format');
  const login = await user('login', { username, password });
  assert.equal(login.status, 200);
  assert.equal(login.data.generation, created.data.generation);
  assert.equal((await user('me')).data.username, username);
  const deletion = await user('delete', { username, password, generation: created.data.generation, confirm: true });
  assert.equal(deletion.data.deleted, true);
});

test('passwords of 8–128 characters work for signup retries, login and account deletion', async () => {
  for (const [invalid, password] of [['DEMO246', 'DEMO2468'], ['x'.repeat(129), 'x'.repeat(128)]]) {
    const user = client(localAccountEnv());
    const auth = { username: 'Seafarer', password };
    const rejected = { ...auth, password: invalid };
    assert.equal((await user('register', rejected)).data.error, 'format');
    const registration = await user('register', auth);
    assert.equal(registration.status, 200);
    await user('logout');
    assert.equal((await user('login', rejected)).data.error, 'format');
    assert.equal((await user('login', auth)).status, 200);
    const deletion = { ...auth, generation: registration.data.generation, confirm: true };
    assert.equal((await user('delete', { ...deletion, password: invalid })).status, 400);
    assert.equal((await user('delete', deletion)).data.deleted, true);
  }
});

test('username accounts sync editable artwork and deduplicate private game results', async () => {
  const env = localAccountEnv();
  const first = client(env), other = client(env);
  const auth = { username: 'Player_1', password: randomUUID() };
  const initial = await first('register', auth);
  assert.equal(initial.status, 200);
  assert.deepEqual(Object.keys(initial.data).sort(), ['average', 'best', 'color', 'flag', 'gained', 'games', 'generation', 'knights', 'recent', 'road', 'username', 'wins']);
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
  assert.deepEqual(login.data, { ...art, generation: initial.data.generation, games: 1, wins: 1, best: 10, average: 10, gained: 34, road: 5, knights: 2,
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

test('deletion needs a live session, a matching name, confirmation and rate-limited password verification', async () => {
  const env = localAccountEnv(), user = client(env), guest = client(env);
  const auth = { username: 'Islander', password: randomUUID() };
  const { data: { generation } } = await user('register', auth);
  const deletion = { ...auth, generation, confirm: true };
  assert.equal((await guest('delete', deletion)).status, 401);
  assert.equal((await user('delete', { ...deletion, username: 'Other' })).status, 401);
  assert.equal((await user('delete', { ...deletion, generation: '' })).status, 401);
  assert.equal((await user('delete', { ...deletion, confirm: 'true' })).status, 400);
  assert.equal((await user('delete', { ...deletion, password: undefined })).status, 400);
  assert.equal((await user('delete', { ...deletion, password: randomUUID() })).data.error, 'login');
  assert.equal((await user('delete', deletion, { Origin: 'https://elsewhere.invalid' })).status, 403);
  env.LOGIN_LIMIT = { limit: () => ({ success: false }) };
  assert.equal((await user('delete', deletion)).status, 429);
  assert.equal((await user('me')).data.username, auth.username);
});

test('existing accounts keep their unversioned saves and deletion rechecks session revocation', async () => {
  const env = localAccountEnv(), user = client(env);
  const auth = { username: 'Legacy', password: randomUUID() };
  await user('register', auth);
  await user('logout');
  env.DB.prepare('UPDATE players SET id=7 WHERE username=?').bind(auth.username).run();
  const login = await user('login', auth);
  assert.equal(login.data.generation, '');
  const flag = { username: auth.username, flag: '09'.repeat(72), color: '#123abc' };
  assert.equal((await user('art', flag)).status, 200); // Earlier client with no generation field.
  assert.equal((await user('art', { ...flag, generation: '' })).status, 200);
  const limit = env.LOGIN_LIMIT;
  env.LOGIN_LIMIT = { limit() {
    env.DB.prepare('DELETE FROM sessions WHERE player=?').bind(7).run();
    return { success: true };
  } };
  assert.equal((await user('delete', { ...auth, confirm: true, generation: '' })).status, 401);
  env.LOGIN_LIMIT = limit;
  assert.equal((await user('login', auth)).data.flag, flag.flag);
  assert.equal((await user('delete', { ...auth, confirm: true, generation: '' })).status, 200);
  assert.ok((await user('register', auth)).data.generation);
});

test('deletion removes private data and all sessions, including on a second device, without touching other players', async () => {
  const env = localAccountEnv(), user = client(env), second = client(env), other = client(env);
  const auth = { username: 'Painter', password: randomUUID() };
  await other('register', { username: 'Neighbour', password: randomUUID() });
  const registration = await user('register', auth);
  const owner = { username: auth.username, generation: registration.data.generation };
  assert.ok(owner.generation);
  assert.equal((await second('login', auth)).status, 200);
  const art = { ...owner, flag: 'ac'.repeat(72), color: '#ffeeaa' };
  assert.equal((await user('art', art)).status, 200);
  const result = { ...owner, match: randomUUID(), score: 12, won: true, road: 8 };
  assert.equal((await user('result', result)).status, 200);
  const map = { name: 'Coast', tiles: [{ q: -1, r: 0 }, { q: 0, r: 0 }, { q: 1, r: 0 }] };
  assert.equal((await second('save-map', { ...owner, map })).status, 200);
  const count = table => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`).bind().first().n;
  const tables = ['players', 'sessions', 'saved_maps', 'results', 'match_stats'];
  assert.deepEqual(tables.map(count), [2, 3, 1, 1, 1]);
  const removal = await user('delete', { ...owner, password: auth.password, confirm: true });
  assert.deepEqual(removal, { status: 200, data: { deleted: true }, cookie: '__Host-openhexes=' });
  assert.deepEqual(tables.map(count), [1, 1, 0, 0, 0]);
  assert.equal((await user('me', {}, { cookie: registration.cookie })).status, 401);
  assert.equal((await second('me')).status, 401);
  assert.equal((await other('me')).data.username, 'Neighbour');
  assert.equal((await user('login', auth)).status, 401);
  const replacement = await user('register', { username: auth.username, password: randomUUID() });
  assert.notEqual(replacement.data.generation, owner.generation);
  for (const [path, body] of [['art', art], ['result', result], ['save-map', { ...owner, map }]]) {
    assert.equal((await user(path, body)).status, 401);
  }
  assert.equal((await user('me')).data.games, 0);
  assert.equal((await user('me')).data.flag, null);
  assert.deepEqual((await user('maps', { username: auth.username })).data.maps, []);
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
