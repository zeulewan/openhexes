// One private record per room. Device tokens must never enter the room
// snapshot, member identities, socket attachments, metrics or error messages.
const key = 'turnAlerts';
const topic = 'com.openhexes.ios';
const disconnectedMs = 60 * 60 * 1000;
const encoder = new TextEncoder();
// APNs authorizes the provider rather than an individual room. Reuse signed
// strings for 45 minutes when an isolate survives object hibernation. Never
// cache request promises, device tokens or player state outside the object.
const providerCache = new WeakMap();

function credentials(env, sandbox) {
  const team = env.APNS_TEAM_ID;
  const separate = sandbox && (env.APNS_SANDBOX_KEY_ID || env.APNS_SANDBOX_PRIVATE_KEY);
  const id = separate ? env.APNS_SANDBOX_KEY_ID : env.APNS_KEY_ID;
  const pem = separate ? env.APNS_SANDBOX_PRIVATE_KEY : env.APNS_PRIVATE_KEY;
  const valid = value => typeof value === 'string' && /^[A-Z0-9]{10}$/.test(value);
  if (!valid(team) || !valid(id) || typeof pem !== 'string') return null;
  const der = pem.replaceAll('\\n', '\n').trim().match(/^-----BEGIN PRIVATE KEY-----([A-Za-z0-9+/=\s]+)-----END PRIVATE KEY-----$/);
  if (!der) return null;
  const bytes = der[1].replace(/\s/g, '');
  if (bytes.length < 64 || bytes.length > 2048 || bytes.length % 4) return null;
  return { team, id, bytes };
}

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/, '');
}

async function providerToken({ team, id, bytes }, issued) {
  const privateKey = await crypto.subtle.importKey('pkcs8', Uint8Array.from(atob(bytes), c => c.charCodeAt(0)),
    { name:'ECDSA', namedCurve:'P-256' }, false, ['sign']);
  const part = value => base64url(encoder.encode(JSON.stringify(value)));
  const data = part({alg:'ES256',kid:id}) + '.' + part({iss:team,iat:issued});
  const signature = await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'}, privateKey, encoder.encode(data));
  return data + '.' + base64url(new Uint8Array(signature));
}

// The settlement and its road are one opportunity. A second snake placement
// is a new opportunity even for the same seat. Pre-roll cards may return to
// the same roll, so never reset the receipt on an intermediate phase.
function opportunity(r) {
  const g = r?.game;
  if (!g || g.paused || g.players[g.current]?.kind !== 'human' || g.players[g.current].retired) return null;
  const prefix = r.matchId + ':' + g.current + ':';
  if (g.phase === 'roll') return prefix + 'roll:' + g.turn;
  if (g.phase !== 'setup') return null;
  const { idx, fixing, queue, step } = g.setup;
  if (step !== 'settlement' && !queue[idx]?.roadOnly) return null;
  return prefix + 'setup:' + Number(fixing) + ':' + idx;
}

export class TurnAlerts {
  constructor(ctx, env, request = (url, options) => fetch(url, options)) {
    this.ctx = ctx;
    this.kv = ctx.storage.kv;
    this.request = request;
    this.production = credentials(env, false);
    this.sandbox = credentials(env, true);
    this.enabled = !!(this.production || this.sandbox);
    this.tokens = providerCache.get(env) ?? new Map();
    if (this.enabled) providerCache.set(env, this.tokens);
    if (!this.enabled && this.kv.get(key)) this.kv.delete(key);
  }

  // Called synchronously with each room commit, including alarm ticks, and
  // after a subscription update from an authenticated socket. Subscribing
  // just after Start may still catch the first unplayed placement.
  sync(r, now, member, input) {
    if (!this.enabled) return;
    this.current = opportunity(r);
    const saved = this.kv.get(key);
    if (!r) {
      if (saved) this.kv.delete(key);
      return;
    }
    if (r.emptyAt != null) {
      // An abandoned match can resume. Drop all tokens immediately but
      // keep its non-sensitive receipt to avoid a duplicate on return.
      if (saved?.sent) this.kv.put(key, { users:{}, sent:saved.sent });
      else if (saved) this.kv.delete(key);
      return;
    }
    if (!saved && !member) return;
    const data = saved ?? { users:{} };
    let changed = false;
    if (member && member.connected && !member.watch && r.members.includes(member)) {
      const { id, connection } = member;
      const valid = typeof input?.sandbox === 'boolean' && (input.sandbox ? this.sandbox : this.production)
        && typeof input.token === 'string' && /^(?:[a-f0-9]{2}){16,256}$/i.test(input.token);
      const old = data.users[id];
      if (!valid) {
        if (old) { delete data.users[id]; changed = true; }
      } else if (old?.token !== input.token.toLowerCase() || old.sandbox !== input.sandbox || old.connection !== connection) {
        data.users[id] = { token:input.token.toLowerCase(), sandbox:input.sandbox, connection, registration:crypto.randomUUID() };
        changed = true;
      }
    }

    for (const [id, entry] of Object.entries(data.users)) {
      const m = r.members.find(p => p.id === id);
      const player = r.game?.players[m?.seat];
      // Keep an involuntarily disconnected phone eligible while the game
      // continues. A new socket must explicitly register its own device.
      if (!m || m.watch || m.connection !== entry.connection || m.replaced || player?.retired ||
          !(entry.sandbox ? this.sandbox : this.production) ||
          (player && player.kind !== 'human') ||
          (!m.connected && (!player || r.game.phase === 'gameOver' || now - m.lostAt >= disconnectedMs))) {
        delete data.users[id];
        changed = true;
      }
    }

    const id = this.current && r.members.find(m => m.seat === r.game.current)?.id;
    const target = id && data.users[id];
    const due = target && data.sent !== this.current;
    if (due) data.sent = this.current;
    if (changed || due) this.kv.put(key, data);
    if (!due) return;
    const expires = Math.min(now + 30000, r.game.turnClock?.deadline ?? Infinity);
    // At most one attempt. A failed or stale notification never blocks a
    // move, retries a command or changes the room's alarm or revision.
    this.ctx.waitUntil(this.deliver(id, target, data.sent, r.code, expires).catch(() => {}));
  }

  async deliver(id, target, receipt, roomCode, expires) {
    const { sandbox, token, registration } = target;
    const auth = sandbox ? this.sandbox : this.production;
    const issued = Math.floor(Date.now()/1000);
    let cached = this.tokens.get(auth.id);
    if (!cached || issued - cached.issued >= 2700) {
      cached = { issued, jwt:await providerToken(auth, issued) };
      this.tokens.set(auth.id, cached);
    }
    const { jwt } = cached;
    if (Date.now() >= expires || this.current !== receipt || this.kv.get(key)?.users[id]?.registration !== registration) return;
    const host = sandbox ? 'api.sandbox.push.apple.com' : 'api.push.apple.com';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    try {
      const response = await this.request('https://' + host + '/3/device/' + token, {
        method:'POST', redirect:'manual', signal:controller.signal,
        headers:{
          authorization:'bearer ' + jwt, 'content-type':'application/json', 'apns-topic':topic,
          'apns-push-type':'alert', 'apns-priority':'10', 'apns-collapse-id':'turn-' + roomCode,
          'apns-expiration':String(Math.floor(expires/1000)),
        },
        body:JSON.stringify({ aps:{alert:'Your turn',sound:'default'}, roomCode }),
      });
      let invalid = response.status === 410;
      if (response.status === 400) {
        const { reason } = await response.json();
        invalid = reason === 'BadDeviceToken' || reason === 'DeviceTokenNotForTopic';
      } else await response.body?.cancel();
      if (!invalid) return;
    } finally {
      clearTimeout(timeout);
    }
    // An old APNs response must never remove a newer registration.
    const latest = this.kv.get(key);
    if (latest?.users[id]?.registration === registration) {
      delete latest.users[id];
      this.kv.put(key, latest);
    }
  }
}
