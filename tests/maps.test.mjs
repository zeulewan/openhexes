import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { hexagon } from '../js/engine/board.js';
import { readCustomMap } from '../js/engine/customMap.js';
import { decodeMap, encodeMap, mapLink } from '../js/ui/mapLibrary.js';
import worker from '../server/accounts.mjs';
import { localAccountEnv } from '../server/local.mjs';

const sample = { name: 'Île & 湾', tiles: [{ q: -1, r: 0, res: 'brick', num: 8 }, { q: 0, r: 0 }, { q: 1, r: 0, res: 'desert' }] };

test('map links include only the current board, accept legacy codes and fit a full 91-hex board', () => {
  const origin = 'https://openhexes.com/releases/version/';
  const link = mapLink({ ...sample, account: 'private' }, origin);
  assert.match(link, /^https:\/\/openhexes.com\/releases\/version\/\?mapa=OH1\.[\w-]+\.[\w-]+$/);
  assert.equal(link, mapLink(sample, origin));
  for (const input of [link, new URL(link).searchParams.get('mapa'), encodeMap(sample)]) {
    assert.deepEqual(decodeMap(input), readCustomMap(sample));
  }
  const full = { name: '🏝'.repeat(24), tiles: hexagon(5).map(([q,r]) => ({ q, r, res: 'gold', num: 12 })) };
  const fullLink = mapLink(full, origin);
  assert.ok(fullLink.length < 450);
  assert.deepEqual(decodeMap(fullLink), full);
  for (const invalid of ['OH1..cQ', 'OH1..Vf8', 'OH1..VVc', 'OH1..VQBVAA', 'OH1.._wA', 'OH1..*', 'x'.repeat(33000)]) {
    assert.throws(() => decodeMap(invalid));
  }
});

async function signIn(env, username) {
  let cookie;
  const send = async (action, data = {}) => {
    const body = JSON.stringify({ username, ...data });
    const request = new Request('https://openhexes.com/api/account/' + action, {
      method: 'POST', body, headers: { 'Content-Type': 'application/json', 'X-OpenHexes': '1', 'Content-Length': Buffer.byteLength(body),
        'CF-Connecting-IP': '192.0.2.17', cookie: cookie ?? '' },
    });
    const result = await worker.fetch(request, env);
    if (result.headers.has('Set-Cookie')) cookie = result.headers.get('Set-Cookie').split(';')[0];
    assert.equal(result.headers.get('Cache-Control'), 'no-store');
    return { status: result.status, ...await result.json() };
  };
  const password = randomUUID();
  assert.equal((await send('register', { password })).status, 200);
  return { send, password };
}

test('maps are private, editable and available after signing back in', async () => {
  const env = localAccountEnv();
  const { send, password } = await signIn(env, 'Painter');
  const other = (await signIn(env, 'Guest_2')).send;
  assert.deepEqual((await send('save-map', { map: { ...sample, noise: 'ignore' } })).maps, [readCustomMap(sample)]);
  assert.deepEqual((await other('maps')).maps, []);
  assert.equal((await other('delete-map', { name: sample.name, username: 'Painter' })).status, 401);
  const changed = structuredClone(sample);
  changed.tiles[0].num = 12;
  assert.deepEqual((await send('save-map', { map: changed })).maps, [readCustomMap(changed)]);
  assert.equal((await send('save-map', { map: { ...changed, name: 'Rivers' } })).maps.length, 2);
  await send('logout');
  assert.equal((await send('maps')).status, 401);
  assert.equal((await send('login', { password })).status, 200);
  assert.equal((await send('maps')).maps.length, 2);
  assert.deepEqual((await send('delete-map', { name: 'Rivers' })).maps, [readCustomMap(changed)]);
  assert.deepEqual((await send('delete-map', { name: sample.name })).maps, []);
});

test('malformed or empty maps never overwrite a valid account map', async () => {
  const { send } = await signIn(localAccountEnv(), 'Builder');
  await send('save-map', { map: sample });
  for (const map of [null, {}, { ...sample, name: '' }, { ...sample, name: 'x'.repeat(25) }, { ...sample, tiles: [] },
    { ...sample, tiles: [...sample.tiles, { q: 0, r: 0 }] }, { ...sample, tiles: [...sample.tiles, { q: 5, r: 1 }] },
    { ...sample, tiles: [...sample.tiles, { q: 2, r: 1, res: 'bogus' }] }]) {
    assert.equal((await send('save-map', { map })).status, 400);
  }
  assert.deepEqual((await send('maps')).maps, [readCustomMap(sample)]);
});
