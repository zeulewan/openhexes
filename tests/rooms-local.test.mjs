import assert from 'node:assert/strict';
import { on, once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { defaultConfig } from '../js/engine/config.js';
import { legalSetupRoads, legalSetupSettlements } from '../js/engine/game.js';
import { localRooms } from '../server/roomsLocal.mjs';
import { deliver } from '../server/roomMeter.mjs';

const path = '/api/rooms/v1/TABLE2';
const code = 'TABLE2';

async function connect(port, token, name, options, signal) {
  const ws = new WebSocket('ws://127.0.0.1:' + port + path);
  const messages = on(ws, 'message', { signal });
  await once(ws, 'open', { signal });
  const send = packet => ws.send(JSON.stringify(packet));
  let geometry;
  async function receive(type) {
    for (;;) {
      const { value:[{ data }] } = await messages.next();
      if (data === 'pong') return data;
      const packet = JSON.parse(data);
      if (packet.type === 'init') geometry = packet.board;
      if (packet.type === 'state') packet.geometry = geometry;
      if (packet.type === type) return packet;
      if (!['lobby','init','meta'].includes(packet.type)) assert.fail('Unexpected frame ' + data.slice(0, 160));
    }
  }
  async function close() {
    const closed = once(ws, 'close', { signal });
    ws.close();
    const [event] = await closed;
    assert.equal(event.code, 1000);
    await messages.return();
  }
  send({ type:'hello', v:1, token, name, ...options });
  const welcome = await receive('welcome');
  assert.equal(welcome.code, code);
  assert.ok(!JSON.stringify(welcome).includes(token));
  return { ws, send, receive, close, welcome };
}

function rejected(port, origin, url = path) {
  return new Promise((resolve, reject) => {
    const req = request({
      hostname:'127.0.0.1', port, path:url,
      headers:{ Connection:'Upgrade', Upgrade:'websocket', Origin:origin, 'Sec-WebSocket-Version':'13',
        'Sec-WebSocket-Key':'dGhlIHNhbXBsZSBub25jZQ==' },
    }, res => { res.resume(); resolve(res.statusCode); });
    req.on('error', reject);
    req.on('upgrade', (_, socket) => { socket.destroy(); reject(new Error('Unexpected upgrade')); });
    req.end();
  });
}

// The room commits before sending a state frame. The separate D1 batch runs
// asynchronously in waitUntil, so observe the committed totals before proceeding.
async function counts(db, matches, seats, starts, finishes) {
  const expected = { active_matches:matches, connected_seats:seats, starts_today:starts, finishes_today:finishes };
  let row;
  for (let i = 0; i < 80; i++) {
    row = await db.prepare('SELECT * FROM online_now').first();
    if (Object.keys(expected).every(k => expected[k] === row[k])) break;
    await delay(25);
  }
  assert.deepEqual(row, expected);
}

test('workerd persists rooms through hibernation and restarts, counting each match only once', { timeout:30000 }, async t => {
  const dir = await mkdtemp(join(tmpdir(), 'openhexes-rooms-'));
  const server = createServer();
  let rooms;
  t.after(async () => {
    server.close();
    await rooms?.dispose();
    await rm(dir, { recursive:true, force:true });
  });
  rooms = await localRooms(dir);
  server.on('upgrade', (...args) => rooms.upgrade(...args));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  assert.equal(await rejected(port, 'https://example.com'), 403);
  assert.equal(await rejected(port, 'http://127.0.0.1:' + port, '/api/account/'), 404);
  const forbidden = await rooms.mf.dispatchFetch('http://localhost' + path, {
    headers:{ Upgrade:'websocket', Origin:'https://example.com' },
  });
  assert.equal(forbidden.status, 403);

  const token = crypto.randomUUID();
  let host = await connect(port, token, 'North', { create:true }, t.signal);
  const id = host.welcome.id;
  const first = await host.receive('lobby');
  host.ws.send('ping');
  assert.equal(await host.receive('pong'), 'pong');
  const config = defaultConfig();
  config.players.length = 2;
  config.players[1].kind = 'remote';
  // Three rounds, with a city in the final round, yield a real four-point
  // match using only regular legal actions and no test-only Worker hooks.
  Object.assign(config.rules, { setupRounds:3, setupCity:true, vpTarget:4, randomStart:false });
  const guestToken = crypto.randomUUID();
  let guest = await connect(port, guestToken, 'South', {}, t.signal);
  await guest.receive('lobby');
  host.send({ type:'start', roomSequence:first.roomSequence, config });
  let state = await host.receive('state');
  await guest.receive('state');
  const { matchId } = state;
  await counts(rooms.db, 1, 2, 1, 0);

  host.send({ type:'pause', paused:true, matchId, revision:state.revision });
  state = await host.receive('state');
  assert.equal(state.state.paused, true);
  await counts(rooms.db, 0, 0, 1, 0);
  await rooms.mf.unsafeEvictDurableObject('local-rooms', 'Room', { name:'rooms:' + code, webSockets:'hibernate' });
  host.send({ type:'sync' });
  const awake = await host.receive('state');
  assert.equal(awake.revision, state.revision);
  assert.equal(awake.matchId, matchId);
  await Promise.all([host.close(), guest.close()]);
  await rooms.dispose();

  rooms = await localRooms(dir);
  host = await connect(port, token, 'North', { resume:true }, t.signal);
  assert.equal(host.welcome.id, id);
  state = await host.receive('state');
  assert.equal(state.state.paused, true);
  assert.equal(state.matchId, matchId);
  assert.equal(state.seat, 0);
  guest = await connect(port, guestToken, 'South', { resume:true }, t.signal);
  await guest.receive('state');
  state = await host.receive('state');
  host.send({ type:'pause', paused:false, matchId, revision:state.revision });
  let views = await Promise.all([host.receive('state'), guest.receive('state')]);
  await counts(rooms.db, 1, 2, 1, 0);

  for (let turn = 0; turn < 12; turn++) {
    const pid = views[0].state.current;
    const view = views[pid];
    const st = { ...view.state, config, board:{ ...view.state.board, ...view.geometry } };
    const action = st.setup.step === 'road'
      ? { type:'placeRoad', eid:legalSetupRoads(st, pid)[0] }
      : { type:'placeSettlement', vid:legalSetupSettlements(st, pid)[0] };
    [host, guest][pid].send({ type:'action', matchId, revision:view.revision, action });
    views = await Promise.all([host.receive('state'), guest.receive('state')]);
    assert.equal(views[0].revision, views[1].revision);
  }
  assert.equal(views[0].state.phase, 'gameOver');
  await counts(rooms.db, 0, 0, 1, 1);

  const receipt = await rooms.db.prepare('SELECT receipt,day FROM room_receipts LIMIT 1').first();
  assert.ok(receipt);
  await deliver(rooms.db, { ...receipt, started:1, completed:1, matches:1, players:2 });
  await counts(rooms.db, 0, 0, 1, 1);
  await Promise.all([host.close(), guest.close()]);
});
