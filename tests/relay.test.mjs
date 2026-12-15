import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { IceConfig, relayServers } from '../js/ice.js';
import { Net } from '../js/net.js';
import worker from '../server/ice.mjs';

const relay = { urls: ['turn:relay.example:3478?transport=udp', 'turns:relay.example:443?transport=tcp'], username: 'temp', credential: 'temporary' };
const reply = { ttl: 3600, iceServers: [relay] };

test('ICE keeps UDP and TLS relays and excludes invalid or unsupported candidates', () => {
  const urls = [...relay.urls, 'turn:relay.example:53?transport=udp', 'https://bad.example', null];
  assert.deepEqual(relayServers({ ttl: 3600, iceServers: [{ ...relay, urls }, null, { urls: relay.urls }] }), [relay]);
  assert.deepEqual(relayServers({ ...reply, ttl: 0 }), []);
  assert.deepEqual(relayServers({ iceServers: 'incorrect' }), []);
});

test('ICE coalesces lookups, renews for late arrivals and survives a provider outage', async ({ mock }) => {
  mock.timers.enable({ apis: ['Date'], now: 1000 });
  const published = [];
  let available = true;
  globalThis.window = {
    requestRelay: mock.fn(async () => { if (available) return reply; throw new Error('offline'); }),
    configureRelay: json => published.push(JSON.parse(json)),
  };
  const ice = new IceConfig();
  const [{ config }] = await Promise.all([ice.prepare(), ice.prepare()]);
  assert.equal(globalThis.window.requestRelay.mock.callCount(), 1);
  assert.equal(config.iceServers.length, 3);
  assert.deepEqual(published[0], [relay]);
  available = false;
  mock.timers.tick(3000000);
  await ice.prepare();
  assert.equal(globalThis.window.requestRelay.mock.callCount(), 2);
  assert.equal(config.iceServers.length, 3);
  mock.timers.tick(610000);
  await ice.prepare();
  assert.deepEqual(published.at(-1), []);
  assert.equal(config.iceServers.length, 2);
  available = true;
  mock.timers.tick(60001);
  await ice.prepare();
  assert.equal(config.iceServers.length, 3);
});

test('guest gets a fresh broker connection after a failed retry and distinguishes a missing room', async () => {
  const peers = [];
  class Peer extends EventEmitter {
    constructor() {
      super();
      peers.push(this);
      queueMicrotask(() => peers.length === 1 ? this.emit('error', { type: 'network' }) : this.emit('open'));
    }
    connect() {
      queueMicrotask(() => this.emit('error', { type: 'peer-unavailable' }));
      return new EventEmitter();
    }
    destroy() { this.destroyed = true; }
  }
  globalThis.window = { Peer, requestRelay: async () => null };
  const net = new Net();
  net.active = true;
  await assert.rejects(net.connect(), /Network error/);
  await assert.rejects(net.connect(), /no room with that code/);
  assert.equal(peers.length, 2);
  assert.ok(peers.every(peer => peer.destroyed));
});

const endpoint = 'https://openhexes.com/api/ice';
const request = (origin = 'https://openhexes.com') => new Request(endpoint, {
  method: 'POST', headers: { Origin: origin, 'CF-Connecting-IP': '192.0.2.3' },
});
const env = {
  TURN_KEY_ID: 'test-key',
  TURN_KEY_API_TOKEN: 'test-private-token',
  ICE_LIMIT: { limit: async () => ({ success: true }) },
};

test('credential endpoint rejects other origins, missing configuration and rate-limited requests', async ({ mock }) => {
  const provider = mock.method(globalThis, 'fetch', () => assert.fail('unexpected provider request'));
  assert.equal((await worker.fetch(new Request(endpoint), env)).status, 405);
  assert.equal((await worker.fetch(request('https://elsewhere.example'), env)).status, 403);
  assert.equal((await worker.fetch(request(), {})).status, 503);
  const limited = { ...env, ICE_LIMIT: { limit: async () => ({ success: false }) } };
  assert.equal((await worker.fetch(request(), limited)).status, 429);
  assert.equal(provider.mock.callCount(), 0);
});

test('credential endpoint only returns temporary ICE data, never provider metadata or errors', async ({ mock }) => {
  const provider = mock.method(globalThis, 'fetch', async (url, options) => {
    assert.ok(url.endsWith('/test-key/credentials/generate-ice-servers'));
    assert.equal(options.headers.Authorization, 'Bearer ' + env.TURN_KEY_API_TOKEN);
    assert.equal(JSON.parse(options.body).ttl, reply.ttl);
    return Response.json({ token: 'private', iceServers: [{ ...relay, secret: 'private' }] });
  });
  const result = await worker.fetch(request(), env);
  assert.equal(result.status, 200);
  assert.match(result.headers.get('Cache-Control'), /no-store/);
  assert.deepEqual(await result.json(), reply);
  provider.mock.mockImplementation(async () => new Response('private', { status: 500 }));
  const failure = await worker.fetch(request(), env);
  assert.equal(failure.status, 502);
  assert.equal(await failure.text(), '');
});
