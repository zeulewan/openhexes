import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';
import { accountWrites } from '../js/ui/accountWrites.js';

function setup(request) {
  const data = new Map();
  const profile = { owner: 'Alice', reports: [] };
  function storage(key, value) {
    if (value === undefined) return structuredClone(data.get(key));
    if (value == null) data.delete(key);
    else data.set(key, structuredClone(value));
    return true;
  }
  profile.open = () => accountWrites({
    storage, username: () => profile.owner, request, report: error => profile.reports.push(error.message),
  });
  return profile;
}

test('concurrent edits preserve the newest flag and all distinct game results', async () => {
  const first = Promise.withResolvers();
  const sent = [];
  const writes = setup(async (route, body) => {
    sent.push([route, body.match ?? body.flag]);
    if (sent.length === 1) await first.promise;
  }).open();
  writes.enqueue('art', { flag: 'old', color: '#000000' });
  writes.enqueue('result', { match: 'a' });
  writes.enqueue('result', { match: 'a' });
  writes.enqueue('art', { flag: 'intermediate', color: '#111111' });
  writes.enqueue('art', { flag: 'final', color: '#222222' });
  writes.enqueue('result', { match: 'b' });
  assert.deepEqual(sent, [['art', 'old']]);
  assert.equal(writes.pendingArt('Alice').flag, 'final');
  first.resolve();
  await setImmediate();
  assert.equal(writes.pendingArt('Alice'), undefined);
  assert.deepEqual(sent, [['art', 'old'], ['result', 'a'], ['art', 'final'], ['result', 'b']]);
});

test('a lost acknowledgement retries the same match after a delay, then stops', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const profile = setup(async (route, body) => {
    sent.push([route, body.username, body.match]);
    if (sent.length === 1) throw new Error('offline');
  });
  profile.open().enqueue('result', { match: 'same-id' });
  await setImmediate();
  assert.deepEqual(profile.reports, ['offline']);
  mock.timers.tick(2000);
  await setImmediate();
  mock.timers.tick(60000);
  assert.deepEqual(sent, Array(2).fill(['result', 'Alice', 'same-id']));
});

test('deleting one account drops its pending uploads and leaves other profiles untouched', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  const profile = setup(async (route, body) => {
    sent.push([route, body.username]);
    throw new Error('offline');
  });
  const writes = profile.open();
  writes.enqueue('art', { flag: 'lion', color: '#111111' });
  await setImmediate();
  profile.owner = 'Bob.123';
  writes.enqueue('art', { flag: 'boat', color: '#ffff00' });
  writes.enqueue('result', { match: 'ended' });
  await setImmediate();
  writes.forget('Bob.123');
  profile.owner = 'Bob.456';
  mock.timers.tick(60000);
  await profile.open().flush();
  assert.equal(profile.open().pendingArt('Bob.123'), undefined);
  assert.equal(profile.open().pendingArt('Alice').flag, 'lion');
  assert.deepEqual(sent, [['art', 'Alice'], ['art', 'Bob.123']]);
});

test('pending saves survive reloads, remain private to the owner and skip guest matches', async ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const sent = [];
  let available = false;
  const profile = setup(async (route, body) => {
    if (!available) throw new Error('offline');
    sent.push([route, body.username, body.match ?? body.flag]);
  });
  const original = profile.open();
  original.enqueue('result', { match: 'a' });
  original.enqueue('art', { flag: 'lion', color: '#111111' });
  await setImmediate();
  profile.owner = null;
  original.enqueue('result', { match: 'guest' });
  available = true;
  profile.owner = 'Bob';
  const reopened = profile.open();
  await reopened.flush();
  assert.equal(reopened.pendingArt('Bob'), undefined);
  assert.deepEqual(sent, []);
  profile.owner = 'Alice';
  await reopened.flush();
  await profile.open().flush();
  assert.deepEqual(sent, [['result', 'Alice', 'a'], ['art', 'Alice', 'lion']]);
});
