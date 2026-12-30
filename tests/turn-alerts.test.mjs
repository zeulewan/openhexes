import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { on } from 'node:events';
import test from 'node:test';
import { Miniflare, Response as LocalResponse } from 'miniflare';
import { defaultConfig } from '../js/engine/config.js';
import { bundleRooms } from '../tools/build-rooms.mjs';
import { TurnAlerts } from '../server/turnAlerts.mjs';
import { command, enter, frames, tick } from '../server/room.mjs';

// Generate an ephemeral key for the fake provider. No live Apple credentials
// or external network calls are used by these tests.
const { privateKey, publicKey } = generateKeyPairSync('ec', {namedCurve:'P-256'});
const env = {
  APNS_TEAM_ID:'TESTTEAM00', APNS_KEY_ID:'TESTKEY000',
  APNS_PRIVATE_KEY:privateKey.export({ type:'pkcs8', format:'pem' }),
};
const code = 'ABC234';
const north = { token:'ab'.repeat(32), sandbox:true };
const south = { token:'cd'.repeat(32), sandbox:false };

function config() {
  const cfg = defaultConfig();
  cfg.players.length = 2;
  cfg.players[1].kind = 'remote';
  Object.assign(cfg.rules, {randomStart:false, turnTimerSeconds:60});
  return cfg;
}

function table(request = async () => new Response(null), credentials = env) {
  const entries = new Map();
  const pending = [];
  const ctx = {
    storage:{kv:{
      get:key => structuredClone(entries.get(key)),
      put:(key, value) => entries.set(key, structuredClone(value)),
      delete:key => entries.delete(key),
    }},
    waitUntil:promise => pending.push(promise),
  };
  const hello = {type:'hello', v:1, name:'North'};
  const { room:r, id } = enter(null, code, {...hello,create:true}, 'first', Date.now());
  enter(r, code, {...hello,name:'South'}, 'second', Date.now());
  enter(r, code, {...hello,name:'Observer',spectating:true}, 'third', Date.now());
  for (const m of r.members) m.connection = crypto.randomUUID();
  let client = new TurnAlerts(ctx, credentials, request);
  return {
    r,
    enabled:client.enabled,
    records:() => JSON.stringify([...entries.values()]),
    register:(index, value) => client.sync(r, Date.now(), r.members[index], value),
    sync:() => client.sync(r, Date.now()),
    expire:() => client.sync(null, Date.now()),
    restore() { client = new TurnAlerts(ctx, credentials, request); },
    start() {
      command(r, id, {type:'start', config:config(), roomSequence:0}, Date.now());
      client.sync(r, Date.now());
    },
    flush:() => Promise.all(pending.splice(0)),
  };
}

test('turn alerts are off without keys, and ignore invalid devices and spectators', async () => {
  let sends = 0;
  const transport = async () => { sends++; return new Response(null); };
  const disabled = table(transport, {});
  assert.equal(disabled.enabled, false);
  disabled.register(0, north);
  disabled.start();
  await disabled.flush();
  assert.equal(disabled.records(), '[]');
  const a = table(transport);
  a.register(2, south);
  for (const bad of [{...north,token:'../bad'}, {...north,token:'f'.repeat(513)},
    {...north,sandbox:1}, {...north,token:'f'.repeat(65)}, null]) a.register(0, bad);
  a.start();
  await a.flush();
  assert.equal(a.records(), '[]');
  assert.equal(sends, 0);
});

test('alarms, repeated setup seats, roll, pause and hibernation notify once per opportunity', async () => {
  const calls = [];
  const a = table(async (url, init) => { calls.push({url, ...init}); return new Response(null); });
  a.register(0, north);
  a.register(1, south);
  a.start();
  const {r} = a;
  await a.flush();
  assert.equal(calls.length, 1);
  const first = calls[0];
  assert.equal(first.url, 'https://api.sandbox.push.apple.com/3/device/' + north.token);
  assert.equal(first.method, 'POST');
  assert.equal(first.redirect, 'manual');
  assert.deepEqual(JSON.parse(first.body), {aps:{alert:'Your turn',sound:'default'},roomCode:code});
  assert.equal(first.headers['apns-topic'], 'com.openhexes.ios');
  assert.equal(first.headers['apns-push-type'], 'alert');
  assert.equal(first.headers['apns-collapse-id'], 'turn-' + code);
  const remaining = Number(first.headers['apns-expiration']) - Date.now()/1000;
  assert.ok(remaining > 0 && remaining <= 30);
  const [header, payload, signature] = first.headers.authorization.slice('bearer '.length).split('.');
  assert.deepEqual(JSON.parse(Buffer.from(header, 'base64url')), {alg:'ES256',kid:env.APNS_KEY_ID});
  assert.equal(JSON.parse(Buffer.from(payload, 'base64url')).iss, env.APNS_TEAM_ID);
  assert.ok(verify('sha256', Buffer.from(header + '.' + payload),
    {key:publicKey, dsaEncoding:'ieee-p1363'}, Buffer.from(signature, 'base64url')));
  for (const m of r.members) {
    const wire = JSON.stringify(frames(r, m.id, 'init', Date.now()));
    assert.ok(!wire.includes(north.token) && !wire.includes(south.token));
  }
  assert.ok(!JSON.stringify(r).includes(north.token));
  a.restore();
  r.game.paused = true;
  a.sync();
  r.game.paused = false;
  a.sync();
  await a.flush();
  assert.equal(calls.length, 1);

  // Settlement and road share a single alert, including at the snake turn.
  for (const count of [1, 2, 2, 3, 3, 4, 4, 5]) {
    assert.equal(tick(r, r.game.turnClock.deadline), 'move');
    a.sync();
    a.sync();
    await a.flush();
    assert.equal(calls.length, count);
  }
  assert.equal(calls[1].url, 'https://api.push.apple.com/3/device/' + south.token);
  assert.equal(calls[2].headers.authorization, calls[1].headers.authorization);
  assert.equal(r.game.phase, 'roll');
  r.game.phase = 'robber';
  a.sync();
  r.game.phase = 'roll';
  a.sync();
  await a.flush();
  assert.equal(calls.length, 5);
});

test('registration is private, replaces old connections and clears on leave, takeover and expiry', async () => {
  const a = table();
  a.start();
  const rev = a.r.rev;
  a.register(0, north);
  await a.flush();
  assert.equal(a.r.rev, rev);
  const has = target => a.records().includes(target.token);
  assert.ok(has(north));
  a.register(0, null);
  assert.ok(!has(north));
  a.register(0, north);
  const m = a.r.members[0];
  m.connected = false;
  m.lostAt = Date.now();
  a.sync();
  assert.ok(has(north));
  delete m.connection; // explicit bye
  a.sync();
  assert.ok(!has(north));
  m.connected = true;
  m.connection = crypto.randomUUID();
  a.register(0, north);
  m.connection = crypto.randomUUID();
  a.sync();
  assert.ok(!has(north));
  a.register(0, north);
  m.replaced = true;
  a.sync();
  assert.ok(!has(north));
  a.register(1, south);
  a.expire();
  assert.equal(a.records(), '[]');
});

test('a backgrounded seat can get a turn alert while empty tables only retain the receipt', async () => {
  let sends = 0;
  const a = table(async () => { sends++; return new Response(null); });
  a.register(1, south);
  a.start();
  const {r} = a;
  const guest = r.members[1];
  guest.connected = false;
  guest.lostAt = Date.now();
  for (let i = 0; i < 2; i++) {
    tick(r, r.game.turnClock.deadline);
    a.sync();
  }
  await a.flush();
  assert.equal(sends, 1);
  r.emptyAt = Date.now();
  r.game.paused = true;
  a.sync();
  assert.ok(!a.records().includes(south.token));
  a.restore();
  r.emptyAt = null;
  guest.connected = true;
  guest.connection = crypto.randomUUID();
  r.game.paused = false;
  a.register(1, south);
  await a.flush();
  assert.equal(sends, 1);
  guest.connected = false;
  guest.lostAt = Date.now() - 3600000;
  a.sync();
  assert.ok(!a.records().includes(south.token));
});

test('permanent APNs errors drop only the rejected registration and transient errors never replay', async () => {
  for (const [status, reason, keep] of [[410,'Unregistered',false], [400,'BadDeviceToken',false],
    [400,'DeviceTokenNotForTopic',false], [403,'InvalidProviderToken',true], [503,'Shutdown',true]]) {
    let sends = 0;
    const a = table(async () => { sends++; return Response.json({reason}, {status}); });
    a.register(0, north);
    a.start();
    await a.flush();
    a.restore();
    a.sync();
    await a.flush();
    assert.equal(a.records().includes(north.token), keep);
    assert.equal(sends, 1);
  }
  const sent = Promise.withResolvers();
  const done = Promise.withResolvers();
  const a = table(async () => { sent.resolve(); return done.promise; });
  a.register(0, north);
  a.start();
  await sent.promise;
  a.register(0, south);
  done.resolve(new Response(null, {status:410}));
  await a.flush();
  assert.ok(a.records().includes(south.token));
});

test('workerd advertises alerts only to players and registers after Start without mutating revisions', {timeout:15000}, async t => {
  const script = await bundleRooms();
  const requests = [];
  const received = Promise.withResolvers();
  const mf = new Miniflare({host:'127.0.0.1', port:0, cf:false, workers:[{
    dev:{outboundService:{type:'fetcher', handler:async req => {
      requests.push({url:req.url, body:await req.json()});
      received.resolve();
      return new LocalResponse(null);
    }}},
    config:{
      name:'turn-test', compatibilityDate:'2026-11-10',
      manifest:{mainModule:'rooms.mjs',modules:{'rooms.mjs':{type:'esm', contents:script}}},
      env:{
        ...Object.fromEntries(Object.entries(env).map(([k,value]) => [k,{type:'json',value}])),
        ROOMS:{type:'durable-object',worker:'turn-test',exportName:'Room'},
      },
      exports:{Room:{type:'durable-object',storage:'sqlite'}},
    },
  }]});
  t.after(() => mf.dispose());
  async function join(name, options) {
    const {webSocket:ws} = await mf.dispatchFetch('http://localhost/api/rooms/v1/' + code, {headers:{Upgrade:'websocket'}});
    ws.accept();
    const messages = on(ws, 'message', {signal:t.signal});
    const send = packet => ws.send(JSON.stringify(packet));
    async function receive(type) {
      for (;;) {
        const {value:[event]} = await messages.next();
        assert.ok(!event.data.includes(north.token) && !event.data.includes(south.token));
        const msg = JSON.parse(event.data);
        if (msg.type === type) return msg;
        assert.ok(['init','lobby'].includes(msg.type), msg.type);
      }
    }
    send({type:'hello', v:1, token:crypto.randomUUID(), name, ...options});
    return {ws, send, receive, welcome:await receive('welcome')};
  }
  const host = await join('North', {create:true});
  const viewer = await join('Watcher', {spectating:true});
  assert.equal(host.welcome.turnAlertsSupported, true);
  assert.equal(viewer.welcome.turnAlertsSupported, undefined);
  host.send({type:'start', roomSequence:0, config:config()});
  const start = await host.receive('state');
  await viewer.receive('state');
  viewer.send({type:'turnAlerts', turnAlerts:south});
  host.send({type:'turnAlerts', turnAlerts:north});
  host.send({type:'sync'});
  assert.equal((await host.receive('state')).revision, start.revision);
  await received.promise;
  assert.equal(requests[0].url, 'https://api.sandbox.push.apple.com/3/device/' + north.token);
  await mf.unsafeEvictDurableObject('turn-test', 'Room', {name:'rooms:' + code,webSockets:'hibernate'});
  host.send({type:'turnAlerts', turnAlerts:null});
  host.send({type:'turnAlerts', turnAlerts:north});
  host.send({type:'pause', matchId:start.matchId, revision:start.revision, paused:true});
  const paused = await host.receive('state');
  assert.equal(paused.revision, start.revision + 1);
  assert.ok(paused.state.paused);
  await viewer.receive('state');
  assert.equal(requests.length, 1);
  host.ws.close();
  viewer.ws.close();
});
