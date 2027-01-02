import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from '../server/accounts.mjs';
import { localAccountEnv } from '../server/local.mjs';

const empty = { friends: [], incoming: [], outgoing: [], blocked: [], invites: [] };
const names = (...users) => users.map(username => ({ username }));
const error = (status, error) => ({ status, data: { error } });

async function player(env, username) {
  const password = crypto.randomUUID();
  let cookie = '', generation;
  async function post(data, headers = {}, path = 'friends') {
    const body = JSON.stringify({ username, generation, ...data });
    const response = await worker.fetch(new Request('https://openhexes.test/api/account/' + path, {
      method: 'POST', body, headers: {
        'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
        'CF-Connecting-IP': '192.0.2.1', 'X-OpenHexes': '1', cookie, ...headers,
      },
    }), env);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    if (path === 'register') cookie = response.headers.get('Set-Cookie').split(';')[0];
    if (path === 'friends') assert.equal(response.headers.has('Set-Cookie'), false);
    return { status: response.status, data: await response.json() };
  }
  const registration = await post({ password }, {}, 'register');
  assert.equal(registration.status, 200);
  generation = registration.data.generation;
  async function act(action, target, code) {
    const { status, data } = await post({ action, target, code });
    assert.equal(status, 200, JSON.stringify({ action, target, data }));
    return data;
  }
  return { act, post, remove: () => post({ password, confirm: true }, {}, 'delete') };
}

test('friends requires the account session and exact targets and rejects extra data or oversized bodies', async () => {
  const env = localAccountEnv();
  const { act, post } = await player(env, 'Atlas');
  assert.deepEqual(await act(), empty);
  assert.deepEqual(await act('count'), { count: 0 });
  assert.deepEqual(await post({ username: 'atlas' }), error(401, 'expired'));
  assert.deepEqual(await post({ generation: '' }), error(401, 'expired'));
  assert.deepEqual(await post({ generation: undefined }), error(401, 'expired'));
  assert.deepEqual(await post({}, { cookie: '' }), error(401, 'expired'));
  assert.deepEqual(await post({}, { Origin: 'https://other.invalid' }), error(403, 'origin'));
  assert.deepEqual(await post({ payload: 'x'.repeat(1024) }), error(413, 'size'));
  for (const body of [
    { action: 'search' }, { action: '__proto__' }, { action: ['list'] }, { action: null },
    { action: 'count', target: 'Atlas' }, { action: 'request' }, { action: 'list', code: 'ABCDEF' },
    { action: 'request', target: 'aTLas' }, { action: 'request', target: 'Island', message: 'Hi' },
    ...['ab', 'x'.repeat(25), ' Atlas', 'At%', 'a.b', {}, null].map(target => ({ action: 'request', target })),
    ...['ABCDE', 'ABCDEG2', 'ABC1EF', 'AICDEF', 'ABCDEF\n', 'abcdef', null, 234567]
      .map(code => ({ action: 'invite', target: 'Island', code })),
  ]) assert.deepEqual(await post(body), error(400, 'invalid'));
  assert.deepEqual(await post({ action: 'request', target: 'Island' }), error(404, 'unavailable'));
});

test('search reveals one exact canonical name only to an authenticated account, excluding blocks in either direction', async () => {
  const env = localAccountEnv(), a = await player(env, 'Atlas'), b = await player(env, 'Bay_2');
  await b.post({ flag: 'ac'.repeat(72), color: '#001122' }, {}, 'art');
  await player(env, 'BayA2');
  const search = { action: 'search', target: 'bay_2' };
  const match = { username: 'Bay_2' }, missing = error(404, 'unavailable');
  assert.deepEqual(await a.post(search, { cookie: '' }), error(401, 'expired'));
  assert.deepEqual(await a.post({ ...search, username: 'Bay_2' }), error(401, 'expired'));
  assert.deepEqual(await a.post({ ...search, generation: undefined }), error(401, 'expired'));
  assert.deepEqual(await a.post({ ...search, generation: 'wrong' }), error(401, 'expired'));
  for (const target of ['', 'Ba', 'bay%', 'Bay*', 'Bay_2 ', 'atLas', ['Bay_2'], 'x'.repeat(25)])
    assert.deepEqual(await a.post({ ...search, target }), error(400, 'invalid'));
  for (const extra of [{ limit: 1 }, { page: 2 }, { code: 'ABCDEF' }, { id: 42 }])
    assert.deepEqual(await a.post({ ...search, ...extra }), error(400, 'invalid'));
  assert.deepEqual(await a.post({ action: 'search', target: 'Bay' }), missing);
  assert.deepEqual(await a.post({ action: 'search', target: 'Bay__' }), missing);
  assert.deepEqual(await a.act('search', 'bAy_2'), match);
  assert.deepEqual(await a.act(), empty);
  assert.deepEqual(await b.act(), empty);
  await a.act('request', 'Bay_2');
  assert.deepEqual(await a.act('search', 'Bay_2'), match);
  await b.act('accept', 'Atlas');
  assert.deepEqual(await a.act('search', 'Bay_2'), match);
  await b.act('block', 'Atlas');
  assert.deepEqual(await a.post(search), missing);
  assert.deepEqual(await b.post({ action: 'search', target: 'Atlas' }), missing);
  await b.act('unblock', 'Atlas');
  assert.deepEqual(await a.act('search', 'bay_2'), match);
  const legacy = 'LongAccountFromBefore_21';
  await env.DB.prepare('UPDATE players SET username=? WHERE username=?').bind(legacy, 'Bay_2').run();
  assert.deepEqual(await a.act('search', legacy.toLowerCase()), { username: legacy });
});

test('both successful and missing lookups consume separate search limits without preventing requests', async () => {
  const env = localAccountEnv(), a = await player(env, 'Atlas'), b = await player(env, 'Bay');
  const search = { action: 'search', target: 'Bay' };
  for (let i = 0; i < 14; i++)
    assert.deepEqual(await a.post({ ...search, target: 'NoMatch' + i }), error(404, 'unavailable'));
  assert.deepEqual(await a.act('search', 'Bay'), { username: 'Bay' });
  assert.deepEqual(await b.post({ ...search, target: 'Atlas' }), error(429, 'slow'));
  assert.deepEqual(await a.post(search, { 'CF-Connecting-IP': '192.0.2.2' }), error(429, 'slow'));
  await a.act('request', 'Bay');
  await b.act('accept', 'Atlas');
  env.LOGIN_LIMIT = { limit() {
    env.DB.prepare('DELETE FROM sessions').bind().run();
    return { success: true };
  } };
  assert.deepEqual(await a.post(search), error(401, 'expired'));
});

test('the additive migration preserves existing data and can run twice, including for legacy sessions', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'oh-friends-upgrade-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const schema = readFileSync(new URL('../server/accounts.sql', import.meta.url), 'utf8');
  const db = new DatabaseSync(join(directory, 'accounts.sqlite'));
  db.exec(schema.replace(/CREATE TABLE IF NOT EXISTS friendships [\s\S]*?(?=CREATE TABLE IF NOT EXISTS saved_maps )/, ''));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_schema WHERE name='friendships'").get().n, 0);
  const token = 'ab'.repeat(32);
  const digest = Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))).toString('hex');
  db.exec(`INSERT INTO players VALUES(1,'First','','','example','#001122'),(2,'Second','','',NULL,NULL);
    INSERT INTO saved_maps VALUES(1,'Old board','[]');
    INSERT INTO results VALUES(1,'test',8,0);
    INSERT INTO match_stats VALUES(1,'test',5,42,3);`);
  db.prepare('INSERT INTO sessions VALUES(?,1,?)').run(digest, Math.floor(Date.now() / 1000) + 600);
  db.exec(schema);
  db.exec("INSERT INTO friendships VALUES(2,1,'pending',NULL,NULL,NULL)");
  db.exec(schema);
  assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
  assert.equal(db.prepare('SELECT flag FROM players WHERE id=1').get().flag, 'example');
  assert.equal(db.prepare('SELECT name FROM saved_maps').get().name, 'Old board');
  assert.equal(db.prepare('SELECT gained FROM match_stats').get().gained, 42);
  assert.throws(() => db.exec("INSERT INTO friendships VALUES(1,2,'blocked',NULL,NULL,NULL)"), /UNIQUE/);
  assert.throws(() => db.exec("INSERT INTO friendships VALUES(1,1,'pending',NULL,NULL,NULL)"), /CHECK/);
  db.close();
  const body = JSON.stringify({ username: 'First', generation: '' });
  const response = await worker.fetch(new Request('https://openhexes.test/api/account/friends', {
    method: 'POST', body, headers: {
      'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
      'CF-Connecting-IP': '192.0.2.1', 'X-OpenHexes': '1', cookie: '__Host-openhexes=' + token,
    },
  }), localAccountEnv(directory));
  assert.deepEqual(await response.json(), { ...empty, incoming: names('Second') });
});

test('pending requests are directional, retry safely and share only canonical account names', async () => {
  const env = localAccountEnv();
  const a = await player(env, 'Atlas'), b = await player(env, 'Bay_2'), c = await player(env, 'Cove');
  await b.post({ flag: 'ac'.repeat(72), color: '#001122' }, {}, 'art');
  const outgoing = { ...empty, outgoing: names('Bay_2') };
  assert.deepEqual(await a.act('request', 'bay_2'), outgoing);
  assert.deepEqual(await a.act('request', 'BAY_2'), outgoing);
  assert.deepEqual(await b.act(), { ...empty, incoming: names('Atlas') });
  assert.deepEqual(await a.act('count'), { count: 0 });
  assert.deepEqual(await c.act(), empty);
  for (const [user, action, target] of [
    [a, 'accept', 'Bay_2'], [a, 'decline', 'Bay_2'], [b, 'cancel', 'Atlas'],
    [b, 'remove', 'Atlas'], [c, 'accept', 'Atlas'], [c, 'cancel', 'Bay_2'],
  ]) assert.deepEqual(await user.post({ action, target }), error(409, 'stale'));
  assert.deepEqual(await b.act('decline', 'ATLAS'), empty);
  assert.deepEqual(await a.act(), empty);
  await a.act('request', 'Bay_2');
  assert.deepEqual(await a.act('cancel', 'Bay_2'), empty);
  assert.deepEqual(await b.act(), empty);
  await a.act('request', 'Bay_2');
  assert.deepEqual(await b.act('accept', 'atlas'), { ...empty, friends: names('Atlas') });
  assert.deepEqual(await a.act('request', 'Bay_2'), { ...empty, friends: names('Bay_2') });
  assert.deepEqual(await b.act('remove', 'Atlas'), empty);
  assert.deepEqual(await a.act(), empty);
  const legacy = 'LongAccountFromBefore_21';
  await env.DB.prepare('UPDATE players SET username=? WHERE username=?').bind(legacy, 'Cove').run();
  assert.deepEqual(await a.act('request', legacy.toLowerCase()), { ...empty, outgoing: names(legacy) });
});

test('only friends can invite, only the recipient can dismiss and the badge excludes old or sent invites', async t => {
  const now = Math.floor(Date.now() / 1000);
  t.mock.timers.enable({ apis: ['Date'], now: now * 1000 });
  const env = localAccountEnv();
  const a = await player(env, 'Atlas'), b = await player(env, 'Bay'), c = await player(env, 'Cove');
  const invite = { action: 'invite', target: 'Bay', code: 'ABCDEF' };
  assert.deepEqual(await a.post(invite), error(409, 'notFriends'));
  await a.act('request', 'Bay');
  assert.deepEqual(await a.post(invite), error(409, 'notFriends'));
  await b.act('accept', 'Atlas');
  assert.deepEqual(await a.act('invite', 'Bay', 'ABCDEF'), { ...empty, friends: names('Bay') });
  assert.deepEqual(await a.post({ action: 'dismiss', target: 'Bay' }), error(409, 'stale'));
  await c.act('request', 'Bay');
  assert.deepEqual(await b.act('count'), { count: 2 });
  assert.deepEqual(await a.act('count'), { count: 0 });
  assert.deepEqual(await b.act(), { ...empty, friends: names('Atlas'), incoming: names('Cove'),
    invites: [{ username: 'Atlas', code: 'ABCDEF', expires: now + 900 }] });
  assert.deepEqual(await c.act(), { ...empty, outgoing: names('Bay') });
  t.mock.timers.tick(1000);
  await a.act('invite', 'Bay', 'Z9BX2M');
  assert.deepEqual((await b.act()).invites, [{ username: 'Atlas', code: 'Z9BX2M', expires: now + 901 }]);
  await b.act('invite', 'Atlas', 'QWERTY');
  assert.deepEqual(await b.act('count'), { count: 1 });
  assert.deepEqual(await a.act('count'), { count: 1 });
  assert.deepEqual(await a.act('dismiss', 'Bay'), { ...empty, friends: names('Bay') });
  await a.act('invite', 'Bay', 'ABCD23');
  t.mock.timers.tick(899999);
  assert.deepEqual(await b.act('count'), { count: 2 });
  t.mock.timers.tick(1);
  assert.deepEqual(await b.act('count'), { count: 1 });
  assert.deepEqual((await b.act()).invites, []);
  assert.deepEqual(await b.post({ action: 'dismiss', target: 'Atlas' }), error(409, 'stale'));
  await a.act('invite', 'Bay', 'ABCD23');
  await b.act('remove', 'Atlas');
  assert.deepEqual(await b.act(), { ...empty, incoming: names('Cove') });
  assert.deepEqual(await a.act(), empty);
});

test('blocking hides both pending and accepted connections without disclosing who blocked whom', async () => {
  const env = localAccountEnv(), a = await player(env, 'Atlas'), b = await player(env, 'Bay');
  await a.act('request', 'Bay');
  const blocked = { ...empty, blocked: names('Atlas') };
  assert.deepEqual(await b.act('block', 'Atlas'), blocked);
  assert.deepEqual(await b.act('block', 'Atlas'), blocked);
  assert.deepEqual(await a.act(), empty);
  for (const action of ['request', 'accept', 'cancel', 'decline', 'block', 'unblock', 'invite', 'dismiss', 'remove']) {
    const code = action === 'invite' ? 'ABCDEF' : undefined;
    const result = await a.post({ action, target: 'Bay', code });
    assert.deepEqual(result, error(404, 'unavailable'));
    assert.deepEqual(result, await a.post({ action, target: 'Missing', code }));
  }
  assert.deepEqual(await b.act(), blocked);
  assert.deepEqual(await b.act('unblock', 'Atlas'), empty);
  assert.deepEqual(await a.act(), empty);
  await a.act('request', 'Bay');
  await b.act('accept', 'Atlas');
  await a.act('invite', 'Bay', 'ABCDEF');
  assert.deepEqual(await b.act('block', 'Atlas'), blocked);
  assert.deepEqual(await b.act('count'), { count: 0 });
  assert.deepEqual(await a.act(), empty);
  await b.act('unblock', 'Atlas');
  assert.deepEqual(await b.act(), empty);
});

test('crossed requests have one outcome and a racing block always clears the invitation', async () => {
  const env = localAccountEnv(), a = await player(env, 'Atlas'), b = await player(env, 'Bay');
  await Promise.all([a.act('request', 'Bay'), b.act('request', 'Atlas')]);
  assert.deepEqual(await a.act(), { ...empty, friends: names('Bay') });
  assert.deepEqual(await b.act(), { ...empty, friends: names('Atlas') });
  const [invite] = await Promise.all([
    a.post({ action: 'invite', target: 'Bay', code: 'ABCDEF' }), b.act('block', 'Atlas'),
  ]);
  assert.ok(invite.status === 200 || invite.data.error === 'unavailable');
  assert.deepEqual(await b.act(), { ...empty, blocked: names('Atlas') });
  assert.deepEqual(await a.act(), empty);
  assert.deepEqual({ ...env.DB.prepare('SELECT state, code, expires, invited_by FROM friendships').bind().first() },
    { state: 'blocked', code: null, expires: null, invited_by: null });
});

test('per-player and per-address limits are separate from sign-in, listing and dismissing requests', async () => {
  const env = localAccountEnv(), a = await player(env, 'Atlas'), b = await player(env, 'Bay');
  for (let i = 0; i < 15; i++) await a.act('request', 'Bay');
  const request = { action: 'request', target: 'Atlas' };
  assert.deepEqual(await b.post(request), error(429, 'slow'));
  assert.deepEqual(await a.post({ ...request, target: 'Bay' }, { 'CF-Connecting-IP': '192.0.2.20' }), error(429, 'slow'));
  assert.deepEqual(await b.act('count'), { count: 1 });
  assert.deepEqual(await b.act('decline', 'Atlas'), empty);
  await player(env, 'Cove');
  env.LOGIN_LIMIT = { limit() {
    env.DB.prepare('DELETE FROM sessions').bind().run();
    return { success: true };
  } };
  assert.deepEqual(await b.post(request), error(401, 'expired'));
  assert.equal(env.DB.prepare('SELECT count(*) n FROM friendships').bind().first().n, 0);
});

test('relationship caps hold on both sides including simultaneous accepts and crossed requests', async () => {
  const env = localAccountEnv(), a = await player(env, 'Atlas'), b = await player(env, 'Bay');
  const c = await player(env, 'Cove');
  const id = env.DB.prepare("SELECT id FROM players WHERE username='Atlas'").bind().first().id;
  for (let i = 1; i <= 100; i++)
    env.DB.prepare("INSERT INTO players VALUES(?,?,'','',NULL,NULL)").bind(i, 'Guest' + i).run();
  const fill = (state, count, incoming = false) => {
    env.DB.prepare('DELETE FROM friendships').bind().run();
    const query = env.DB.prepare('INSERT INTO friendships(sender,recipient,state) VALUES(?,?,?)');
    for (let i = 1; i <= count; i++) query.bind(incoming ? i : id, incoming ? id : i, state).run();
  };
  const limit = error(409, 'friendLimit');
  fill('pending', 25);
  assert.deepEqual(await a.post({ action: 'request', target: 'Bay' }), limit);
  fill('pending', 50, true);
  assert.deepEqual(await b.post({ action: 'request', target: 'Atlas' }), limit);
  fill('blocked', 100);
  assert.deepEqual(await a.post({ action: 'block', target: 'Bay' }), limit);
  fill('friends', 99);
  await b.act('request', 'Atlas');
  await c.act('request', 'Atlas');
  const accepts = await Promise.all(['Bay', 'Cove'].map(target => a.post({ action: 'accept', target })));
  assert.deepEqual(accepts.map(x => x.status).sort(), [200, 409]);
  const list = await a.act();
  assert.equal(list.friends.length, 100);
  assert.equal(list.incoming.length, 1);
  assert.deepEqual(await a.post({ action: 'request', target: list.incoming[0].username }), limit);
  fill('friends', 100, true);
  assert.deepEqual(await b.post({ action: 'request', target: 'Atlas' }), limit);
});

test('restarting preserves friends and deleting a player removes requests, invites and blocks in either direction', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'oh-friends-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const env = localAccountEnv(directory), a = await player(env, 'Atlas'), b = await player(env, 'Bay');
  const c = await player(env, 'Cove'), d = await player(env, 'Dune'), e = await player(env, 'East');
  await a.act('request', 'Bay');
  await b.act('accept', 'Atlas');
  await a.act('invite', 'Bay', 'ABCDEF');
  await c.act('request', 'Atlas');
  await d.act('block', 'Atlas');
  await a.act('block', 'East');
  Object.assign(env, localAccountEnv(directory));
  assert.deepEqual(await a.act(), { ...empty, friends: names('Bay'), incoming: names('Cove'), blocked: names('East') });
  assert.equal((await b.act()).invites[0].code, 'ABCDEF');
  assert.deepEqual(await a.remove(), { status: 200, data: { deleted: true } });
  assert.equal(env.DB.prepare('SELECT count(*) n FROM friendships').bind().first().n, 0);
  const replacement = await player(env, 'Atlas');
  for (const user of [b, c, d, e, replacement]) assert.deepEqual(await user.act(), empty);
  assert.deepEqual(await a.post({}), error(401, 'expired'));
});
