import { DurableObject } from 'cloudflare:workers';
import { command, depart, enter, frames, nextWake, tick } from './room.mjs';
import { deliver, gauge, record } from './roomMeter.mjs';
import { TurnAlerts } from './turnAlerts.mjs';

const route = /^\/api\/(rooms|room-test)\/v1\/([A-HJ-NP-Z2-9]{6})$/;
const origins = /^https:\/\/(?:(?:www\.)?openhexes\.com|(?:[a-z0-9-]+\.)?openhexes\.pages\.dev)$/;
const sweep = 90000;
const helloMs = 15000;
const answer = status => new Response(null, { status, headers:{ 'Cache-Control':'no-store' } });

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = route.exec(url.pathname);
    if (!path || url.search || (path[1] === 'room-test') !== (env.QA === 'enabled')) return answer(404);
    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return answer(426);
    const origin = request.headers.get('Origin');
    if (origin && !origins.test(origin) && !(env.LOCAL && /^http:\/\/(127\.0\.0\.1|localhost):8000$/.test(origin))) return answer(403);
    if (env.LIMIT && !(await env.LIMIT.limit({ key:request.headers.get('CF-Connecting-IP') || 'local' })).success) return answer(429);
    // Bind the code at the edge. No request headers, account cookies or
    // IP addresses are forwarded to the object.
    const room = env.ROOMS.getByName(path[1] + ':' + path[2]);
    return room.fetch(new Request(url, { headers: { Upgrade:'websocket' } }));
  },
  async scheduled(_, env) {
    await env.COUNTS.batch([
      env.COUNTS.prepare("DELETE FROM room_days WHERE day < date('now','-89 days')"),
      env.COUNTS.prepare("DELETE FROM room_receipts WHERE day < date('now','-2 days')"),
    ]);
  },
};

function send(ws, packet) {
  try { ws.send(JSON.stringify(packet)); } catch { /* disconnected during dispatch */ }
}
function end(ws, type = 'closed', reason, msg) {
  send(ws, { type, reason, msg });
  ws.serializeAttachment(null);
  try { ws.close(1000, type); } catch { /* already closed */ }
}
function session(ws) { return ws.deserializeAttachment(); }

// A flag may appear on the roster and in three copies of the seat settings.
// Intern the images in the snapshot without modifying the live game state.
function transformFlags(room, convert) {
  const seats = list => list.map(p => p.flag == null ? p : { ...p, flag:convert(p.flag) });
  const config = c => c && { ...c, players:seats(c.players) };
  const g = room.game;
  return { ...room, members:seats(room.members), config:config(room.config),
    game:g && { ...g, players:seats(g.players), config:config(g.config) } };
}
function save(storage, room) {
  const flags = [];
  const data = transformFlags(room, f => {
    const index = flags.indexOf(f);
    return index < 0 ? flags.push(f)-1 : index;
  });
  storage.kv.put('room', { data, flags });
}
function load(storage) {
  const record = storage.kv.get('room');
  return record?.data ? transformFlags(record.data, i => record.flags[i]) : record;
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new globalThis.WebSocketRequestResponsePair('ping', 'pong'));
    this.sending = new Set();
    this.alerts = new TurnAlerts(ctx, env);
  }

  fetch(request) {
    const [,group,code] = route.exec(new URL(request.url).pathname);
    if (this.ctx.getWebSockets().length >= 24) return answer(429);
    const [client, ws] = Object.values(new globalThis.WebSocketPair());
    this.ctx.acceptWebSocket(ws);
    const now = Date.now();
    ws.serializeAttachment({ code, qa:group === 'room-test', since:now });
    const r = load(this.ctx.storage);
    if (!r) this.ctx.storage.setAlarm(now + helloMs);
    else {
      // Hibernation preserves sockets. A deployment or process restart
      // can lose all of them without running the close callbacks.
      const live = new Set(this.ctx.getWebSockets().map(s => session(s)?.connection));
      const missing = r.members.filter(m => m.connected && !live.has(m.connection));
      if (missing.length) {
        const before = gauge(r);
        for (const m of missing) depart(r,m.id,now);
        this.commit(r,before,r.game ? 'state' : 'lobby',now);
      }
    }
    return new Response(null, { status:101, webSocket:client });
  }

  // Durable Objects serialize synchronous storage operations. Read a fresh
  // snapshot on every input, and enqueue persistence and the alarm before any
  // WebSocket sends. The output gate holds responses until the commit succeeds.
  commit(r, before, kind, now, joining) {
    const storage = this.ctx.storage;
    const expired = kind === 'expire';
    // Use the non-fatal toast understood by v1 clients, once per handoff.
    const notice = r.notice;
    delete r.notice;
    if (!r.qa && this.env.COUNTS) {
      const delta = record(before, expired ? null : r, now);
      if (delta) storage.kv.put('delta:'+delta.receipt, delta);
    }
    if (expired) {
      storage.kv.delete('room');
      storage.deleteAlarm();
    } else {
      const previous = r.wake;
      if (r.emptyAt != null) r.checkAt = null;
      else if (r.checkAt == null || r.checkAt <= now) r.checkAt = now + sweep;
      r.wake = Math.min(nextWake(r) ?? Infinity, r.checkAt ?? Infinity);
      if (previous !== r.wake) storage.setAlarm(r.wake);
      save(storage, r);
    }
    this.alerts.sync(expired ? null : r, now);
    this.flush();
    for (const ws of this.ctx.getWebSockets()) {
      const link = session(ws);
      if (expired) { end(ws); continue; }
      if (!link?.id) continue;
      const m = r.members.find(m => m.id === link.id);
      if (!m) { end(ws, 'kicked'); continue; }
      if (m.connection !== link.connection) { end(ws, 'refused', 'replaced', 'This seat was reopened.'); continue; }
      if (ws === joining) send(ws, { type:'welcome', code:r.code, v:1, id:m.id, leader:r.leader === m.id,
        ...(!m.watch && {seatNameSupported:true}),
        ...(!m.watch && this.alerts.enabled && {turnAlertsSupported:true}) });
      if (kind || ws === joining) this.snapshot(ws, r, ws === joining ? 'init' : kind, now);
      if (notice) send(ws, { type:'error', msg:notice });
    }
  }

  flush() {
    if (!this.env.COUNTS) return;
    const s = this.ctx.storage;
    for (const [key,delta] of s.kv.list({prefix:'delta:',limit:16})) {
      if (this.sending.has(key)) continue;
      this.sending.add(key);
      this.ctx.waitUntil(deliver(this.env.COUNTS, delta).then(() => {
        s.kv.delete(key);
      }).catch(() => {
        if (!s.kv.get('room')) s.setAlarm(Date.now()+60000);
      }).finally(() => this.sending.delete(key)));
    }
  }

  snapshot(ws, r, kind, now) {
    for (const frame of frames(r, session(ws).id, kind, now)) send(ws,frame);
  }

  // Alarms may arrive late or more than once. Process due transitions before
  // testing a player's revision so a timeout and a move cannot both win.
  current(now) {
    const r = load(this.ctx.storage);
    if (r && nextWake(r) != null && nextWake(r) <= now) {
      const before = gauge(r);
      const kind = tick(r,now);
      if (kind) this.commit(r,before,kind,now);
      if (kind === 'expire') return null;
    }
    return r;
  }

  async webSocketMessage(ws, raw) {
    let a = session(ws);
    const reject = () => { this.disconnect(ws,false); end(ws,'refused','invalid'); };
    if (!a || typeof raw !== 'string' || raw.length > (a.id ? 540000 : 64000)) return reject();
    let input;
    try { input = JSON.parse(raw); } catch { return reject(); }
    if (!input || typeof input.type !== 'string') return reject();
    if (!a.id) {
      if (input.type !== 'hello' || !/^[a-f\d]{8}-[a-f\d]{4}-4[a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(input.token)) {
        return end(ws,'refused','invalid','A room credential is required.');
      }
      const digest = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(a.code+':'+input.token));
      // The socket may close or another hello may finish during digest().
      a = session(ws);
      if (!a || a.id || ws.readyState !== 1) return;
      const now = Date.now();
      const old = this.current(now);
      if (input.create && this.env.DRAIN === 'enabled') {
        return end(ws,'refused','maintenance','New rooms are temporarily unavailable.');
      }
      const before = gauge(old);
      let joined;
      try {
        joined = enter(old, a.code, input, Array.from(new Uint8Array(digest)).join('.'), now);
      } catch (e) { return end(ws,'refused',e.reason || 'invalid',e.reason ? e.message : 'Invalid player details.'); }
      const {room,id} = joined;
      room.qa = a.qa;
      const m = room.members.find(m => m.id === id);
      m.connection = crypto.randomUUID();
      ws.serializeAttachment({ ...a,id,connection:m.connection });
      this.commit(room,before,old && old.game ? 'state' : 'lobby',now,ws);
      return;
    }
    const now = Date.now();
    const r = this.current(now);
    const m = r?.members.find(p => p.id === a.id && p.connected && p.connection === a.connection);
    if (!m) return end(ws,'refused','missing');
    if (!a.sinceRate || now - a.sinceRate >= 3000) Object.assign(a, {sinceRate:now,hits:0,marks:0});
    a.last = now;
    a.hits++;
    if (input.type === 'mark') a.marks++;
    ws.serializeAttachment(a);
    if (a.hits > 40) { this.disconnect(ws, false); end(ws,'refused','rate'); return; }
    if (input.type === 'turnAlerts') {
      if (!m.watch && this.alerts.enabled) this.alerts.sync(r, now, m, input.turnAlerts);
      return;
    }
    if (input.type === 'sync') return this.snapshot(ws,r,'init',now);
    if (input.type === 'bye') { this.disconnect(ws,true); return end(ws); }
    if (input.type === 'mark') {
      const {x,z} = input;
      if (m.watch || !r.game || input.matchId !== r.matchId || a.marks > 6 ||
          !Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x)>100 || Math.abs(z)>100) return;
      for (const other of this.ctx.getWebSockets()) {
        if (session(other)?.id) send(other,{type:'mark',seat:m.seat,x,z,matchId:r.matchId});
      }
      return;
    }
    const before = gauge(r);
    let kind;
    try {
      kind = command(r,a.id,input,now);
    } catch (e) {
      send(ws,{type:'error',msg:e.reason ? e.message : 'This move is unavailable.'});
      const saved = load(this.ctx.storage);
      if (saved) this.snapshot(ws,saved,saved.game ? 'state' : 'lobby',now);
      return;
    }
    this.commit(r,before,kind,now);
  }

  disconnect(ws, voluntary) {
    const a = session(ws);
    if (!a?.id) return;
    const now = Date.now();
    const r = load(this.ctx.storage);
    const member = r?.members.find(m => m.id === a.id && m.connected && m.connection === a.connection);
    if (!member) return;
    if (voluntary) delete member.connection;
    const before = gauge(r);
    ws.serializeAttachment(null);
    depart(r,a.id,now,voluntary);
    this.commit(r,before,r.game ? 'state' : 'lobby',now);
  }

  webSocketClose(ws) {
    try { ws.close(1000,'closed'); } catch { /* runtime already replied */ }
    this.disconnect(ws,false);
  }
  webSocketError(ws) { this.webSocketClose(ws); }

  alarm() {
    const now = Date.now();
    const r = load(this.ctx.storage);
    const connected = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const a = session(ws);
      if (!a) continue;
      if (!a.id) {
        if (!r || now-a.since >= helloMs) end(ws,'refused','timeout');
        continue;
      }
      const last = Math.max(a.last ?? a.since, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0);
      if (now-last > sweep) { ws.serializeAttachment(null); ws.close(4000,'reconnect'); continue; }
      connected.add(a.connection);
    }
    if (!r) return this.flush();
    const before = gauge(r);
    let lost = false;
    for (const m of [...r.members]) {
      if (m.connected && !connected.has(m.connection)) { depart(r,m.id,now); lost = true; }
    }
    r.wake = null;
    const kind = tick(r,now) ?? (lost ? (r.game ? 'state' : 'lobby') : null);
    this.commit(r,before,kind,now);
  }
}
