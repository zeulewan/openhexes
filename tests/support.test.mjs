import assert from 'node:assert/strict';
import test from 'node:test';
import worker from '../server/accounts.mjs';
import { localAccountEnv } from '../server/local.mjs';

const origin = 'https://openhexes.test';
const ticket = { topic: 'help', message: 'How do I rejoin a room?', website: '' };

async function post(env, data, headers = {}, route = 'support') {
  const body = JSON.stringify(data);
  const response = await worker.fetch(new Request(origin + '/api/account/' + route, {
    method: 'POST', body, headers: {
      'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body),
      'X-OpenHexes': '1', 'CF-Connecting-IP': '192.0.2.10', Origin: origin, ...headers,
    },
  }), env);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  if (route === 'support') assert.equal(response.headers.has('Set-Cookie'), false);
  return { status: response.status, data: await response.json() };
}

const rows = env => env.DB.prepare('SELECT * FROM support_requests').bind().all().results;

test('guests get a private receipt and only the submitted fields and time are stored', async () => {
  const env = localAccountEnv();
  const since = Math.floor(Date.now() / 1000);
  const receipts = new Set();
  for (const [topic, email, message] of [
    ['help', undefined, '0123456789'],
    ['report', ' person+reply@example.org ', 'Multiple issues\nin the lobby.'],
    ['privacy', '', '🗺'.repeat(2000)],
  ]) {
    const { status, data } = await post(env, { topic, email, website: '', message }, { Cookie: 'unrelated=ignored' });
    assert.equal(status, 200);
    assert.deepEqual(Object.keys(data), ['reference']);
    assert.match(data.reference, /^[a-f0-9]{32}$/);
    receipts.add(data.reference);
    const row = rows(env).find(item => item.reference === data.reference);
    assert.ok(row.created_at >= since && row.created_at <= Math.floor(Date.now() / 1000));
    assert.deepEqual({ ...row }, {
      reference: data.reference, topic, email: email?.trim() || null, message, created_at: row.created_at,
    });
  }
  assert.equal(receipts.size, 3);
  assert.equal(rows(env).length, 3);
  const reference = [...receipts][0];
  const read = await worker.fetch(new Request(origin + '/api/account/support?reference=' + reference), env);
  assert.equal(read.status, 400);
  assert.equal((await post(env, { reference })).status, 400);
  assert.equal((await post(env, {}, {}, 'support/' + reference)).status, 404);
});

test('invalid support forms, honeypots, uploads and cross-site requests are rejected without storing a record', async () => {
  const env = localAccountEnv();
  for (const changes of [
    { website: 'spam' }, { website: undefined }, { topic: 'other' }, { email: 'not-an-email' },
    { email: 'a@b.example\nBcc: somebody@example.org' }, { email: null }, { email: 'x'.repeat(255) },
    { message: '  too short  ' }, { message: 'a'.repeat(2001) }, { message: 'embedded\u0000control' },
    { attachment: 'image.png' }, { username: 'player' },
  ]) assert.equal((await post(env, { ...ticket, ...changes })).status, 400);
  assert.equal((await post(env, ticket, { 'Content-Length': '16385' })).status, 413);
  assert.equal((await post(env, ticket, { 'Content-Type': 'multipart/form-data' })).status, 400);
  assert.equal((await post(env, ticket, { Origin: 'https://elsewhere.test' })).status, 403);
  assert.equal((await post(env, ticket, { 'X-OpenHexes': '' })).status, 400);
  assert.equal(rows(env).length, 0);
});

test('the support rate limit is separate from sign-in and other senders', async () => {
  const env = localAccountEnv();
  for (let i = 0; i < 15; ++i) assert.equal((await post(env, ticket)).status, 200);
  assert.equal((await post(env, ticket)).status, 429);
  assert.equal((await post(env, ticket, { 'CF-Connecting-IP': '192.0.2.11' })).status, 200);
  assert.equal((await post(env, { username: 'Tester', password: crypto.randomUUID() }, {}, 'register')).status, 200);
  assert.equal(rows(env).length, 16);
});
