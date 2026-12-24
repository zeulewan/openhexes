import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import worker from '../server/usage.mjs';
import { SHAPES } from '../js/engine/board.js';

const base = { platform: 'web', version: '1.0.2' };
const start = { ...base, event: 'start', mode: 'online', map: 'classic' };
const finish = { ...base, event: 'finish', mode: 'online', minutes: 42 };
const active = { ...base, event: 'active', role: 'host', day: true, week: true, month: true, returning: false };
const url = 'https://openhexes.com/api/usage';

function fixture(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  db.exec(readFileSync(new URL('../server/usage.sql', import.meta.url), 'utf8'));
  const env = {
    DB: {
      prepare(sql) {
        const stmt = db.prepare(sql);
        return { bind: (...args) => () => stmt.run(...args), run: () => stmt.run() };
      },
      batch: writes => writes.forEach(w => typeof w === 'function' ? w() : w.run()),
    },
    USAGE_LIMIT: { limit: () => ({ success: true }) },
  };
  async function report(data, extra = {}, endpoint = url) {
    const body = JSON.stringify(data);
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), ...extra };
    const r = await worker.fetch(new Request(endpoint, { method: 'POST', body, headers }), env);
    assert.equal(r.headers.get('Cache-Control'), 'no-store');
    assert.equal(r.headers.has('Set-Cookie'), false);
    assert.equal(await r.text(), '');
    return r.status;
  }
  const one = sql => ({ ...db.prepare(sql).get() });
  return { env, report, db, one };
}

test('only aggregate counters are retained, with disjoint map, version, mode and platform rows', async t => {
  const { one, report, db } = fixture(t);
  for (const map of Object.keys(SHAPES)) assert.equal(await report({ ...start, map }), 204);
  assert.equal(await report(finish), 204);
  assert.equal(await report({ ...finish, minutes: null, platform: 'ios' }), 204);
  assert.equal(await report({ ...finish, minutes: 6, platform: 'android' }), 204);
  assert.deepEqual(one('SELECT starts, finishes, avg_minutes FROM usage_summary'),
    { starts: Object.keys(SHAPES).length, finishes: 3, avg_minutes: 24 });
  assert.equal(one("SELECT starts FROM games WHERE facet='map' AND category='custom'").starts, 1);
  assert.equal(one("SELECT finishes FROM games WHERE facet='mode' AND category='online'").finishes, 3);
  assert.deepEqual(db.prepare('SELECT * FROM games').columns().map(c => c.name),
    ['day', 'facet', 'category', 'starts', 'finishes', 'timed', 'minutes']);
});

test('rolling activity rotates, idle slots disappear and new participation is counted once', async t => {
  const { one, db, report } = fixture(t);
  const now = one('SELECT unixepoch() AS s').s * 1000;
  t.mock.timers.enable({ apis: ['Date'], now });
  assert.equal(await report(active, { Origin: 'https://openhexes.com' }), 204);
  assert.equal(await report({ ...active, role: 'guest', returning: true }, { Origin: 'null', 'Sec-Fetch-Site': 'same-origin' }), 204);
  assert.deepEqual(one('SELECT devices,online_games,local_games FROM playing_now WHERE partial=1'),
    { devices: 2, online_games: 1, local_games: 0 });
  for (let i = 0; i < 4; i++) {
    t.mock.timers.tick(120000);
    assert.equal(await report({ ...active, role: 'local', day: false, week: false, month: false }), 204);
  }
  assert.equal(one('SELECT count(*) AS rows FROM activity').rows, 2);
  assert.deepEqual(one('SELECT max(devices) AS n, sum(online_hosts) AS hosts FROM activity'), { n: 1, hosts: 0 });
  assert.equal(one('SELECT sum(devices) AS n FROM playing_now').n, 0);
  assert.deepEqual(one('SELECT devices, devices_this_week, devices_this_month, returning_devices FROM usage_summary'),
    { devices: 2, devices_this_week: 2, devices_this_month: 2, returning_devices: 1 });
  assert.equal(db.prepare('SELECT count(*) AS n FROM games').get().n, 0);
});

test('requests cannot store identifiers, arbitrary dimensions, invalid counts or private data', async t => {
  const { report, env, db } = fixture(t);
  for (const data of [
    { ...start, room: 'ABCDE' }, { ...start, username: 'test' }, { ...start, map: 'some custom village' },
    { ...finish, minutes: -1 }, { ...finish, minutes: 721 }, { ...finish, minutes: 1.2 }, { ...finish, match: 'abc' },
    { ...active, day: false }, { ...active, day: 1 }, { ...active, role: 'spectator' }, null, [], {},
    { ...active, platform: 'user' }, { ...active, version: '1.0.2+custom' }, { ...active, id: 'id' },
  ]) assert.equal(await report(data), 400);
  assert.equal(await report(start, { Origin: 'https://other.test' }), 403);
  assert.equal(await report(start, { Cookie: 'session=test' }), 400);
  assert.equal(await report(start, { Referer: url + '?sala=A1B2C' }), 400);
  assert.equal(await report(start, { 'Content-Length': 999 }), 413);
  assert.equal(await report(start, { 'Content-Type': 'text/plain' }), 415);
  assert.equal(await report(start, {}, url + '?flag=test'), 404);
  assert.equal((await worker.fetch(new Request(url), env)).status, 405);
  env.USAGE_LIMIT.limit = () => ({ success: false });
  assert.equal(await report(start), 429);
  assert.equal(db.prepare('SELECT count(*) AS n FROM games').get().n, 0);
  assert.equal(db.prepare('SELECT count(*) AS n FROM activity').get().n, 0);
});

test('scheduled cleanup bounds counter retention', async t => {
  const { db, report, env, one } = fixture(t);
  await report(start);
  await report(active);
  db.exec("UPDATE games SET day=date('now','-90 days'); UPDATE audience SET day=date('now','-89 days'); UPDATE activity SET window=0;");
  await worker.scheduled(null, env);
  assert.equal(one('SELECT count(*) AS n FROM activity').n, 0);
  assert.equal(one('SELECT count(*) AS n FROM games').n, 0);
  assert.equal(one('SELECT count(*) AS n FROM audience').n, 1);
});
