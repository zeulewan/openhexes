// Same-origin account API. Only public artwork ever goes into a room packet.
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
const random = length => hex(crypto.getRandomValues(new Uint8Array(length)));
const hash = async input => hex(await crypto.subtle.digest('SHA-256', encoder.encode(input)));
const cookie = '__Host-openhexes';
const lifetime = 30 * 86400;
const reply = (body, status = 200, session) => {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  if (session !== undefined) headers.set('Set-Cookie', cookie + '=' + session +
    '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + (session ? lifetime : 0));
  return Response.json(body, { status, headers });
};
const problem = (status, error) => reply({ error }, status);

async function verifier(password, salt, pepper) {
  const hmac = await crypto.subtle.importKey('raw', encoder.encode(pepper), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const keyed = await crypto.subtle.sign('HMAC', hmac, encoder.encode(password));
  const key = await crypto.subtle.importKey('raw', keyed, 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({
    name: 'PBKDF2', salt: encoder.encode(salt), hash: 'SHA-512', iterations: 100000,
  }, key, 256));
}

function equal(a, b) {
  let mismatch = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) mismatch |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return mismatch === 0;
}

function validArtwork(flag) {
  if (typeof flag !== 'string' || flag.length >= 60000) return false;
  if (/^[a-f0-9]{144}$/.test(flag)) return true;
  if (!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(flag)) return false;
  let data;
  try { data = atob(flag.slice(22)); } catch { return false; }
  if (data.length < 45 || !data.startsWith('\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR')) return false;
  const view = new DataView(Uint8Array.from(data.slice(16, 24), c => c.charCodeAt(0)).buffer);
  return view.getUint32(0) === 120 && view.getUint32(4) === 80;
}

async function profile(db, id, session) {
  const value = await db.prepare(`SELECT username, flag, color, COUNT(match) games,
    COALESCE(SUM(won),0) wins, COALESCE(MAX(score),0) best
    FROM players LEFT JOIN results ON results.player = players.id WHERE players.id = ? GROUP BY players.id`).bind(id).first();
  return reply(value, 200, session);
}

async function account(request, env) {
  const url = new URL(request.url);
  const op = url.pathname.split('/').at(-1);
  if (url.pathname !== '/api/account/' + op) return problem(404, 'missing');
  const origin = request.headers.get('Origin');
  if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') return problem(403, 'origin');
  if (request.method !== 'POST' || request.headers.get('Content-Type')?.split(';')[0] !== 'application/json'
      || request.headers.get('X-OpenHexes') !== '1') return problem(400, 'invalid');
  const db = env.DB;
  if (!db || !env.AUTH_LIMIT || !env.LOGIN_LIMIT || !(env.PEPPER?.length >= 32)) return problem(503, 'offline');
  const ip = request.headers.get('CF-Connecting-IP');
  if (!ip || !(await env.AUTH_LIMIT.limit({ key: ip })).success) return problem(429, 'slow');
  const token = request.headers.get('Cookie')?.match(/(?:^|; *)__Host-openhexes=([0-9a-f]{64})(?:;|$)/)?.[1];
  const digest = token ? await hash(token) : null;
  const now = Math.floor(Date.now() / 1000);
  if (op === 'logout') {
    if (digest) await db.prepare('DELETE FROM sessions WHERE digest=?').bind(digest).run();
    return reply({}, 200, '');
  }
  if (!/^\d+$/.test(request.headers.get('Content-Length')) || Number(request.headers.get('Content-Length')) > 61000) return problem(413, 'size');
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return problem(400, 'invalid');
  if (op === 'register' || op === 'login') {
    const { username, password } = body;
    if (typeof username !== 'string' || !/^[A-Za-z0-9_-]{3,24}$/.test(username) ||
        typeof password !== 'string' || password.length < 10 || password.length > 128) return problem(400, 'format');
    if (!(await env.LOGIN_LIMIT.limit({key: ip})).success) return problem(429, 'slow');
    let player;
    if (op === 'register') {
      const salt = random(16);
      const value = await verifier(password, salt, env.PEPPER);
      player = await db.prepare('INSERT INTO players(username,salt,verifier) VALUES(?,?,?) ON CONFLICT(username) DO NOTHING RETURNING id')
        .bind(username, salt, value).first();
      if (!player) return problem(409, 'taken');
    } else {
      player = await db.prepare('SELECT id,salt,verifier FROM players WHERE username=?').bind(username).first();
      const value = await verifier(password, player?.salt || random(16), env.PEPPER);
      if (!equal(value, player?.verifier || random(32)) || !player) return problem(401, 'login');
    }
    const session = random(32);
    await db.batch([
      db.prepare('DELETE FROM sessions WHERE expires<=? OR digest=?').bind(now, digest),
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').bind(await hash(session), player.id, now + lifetime),
    ]);
    return profile(db, player.id, session);
  }
  const session = digest && await db.prepare('SELECT player,username FROM sessions JOIN players ON player=players.id WHERE digest=? AND expires>?').bind(digest, now).first();
  if (!session) return problem(401, 'expired');
  const id = session.player;
  if (op !== 'me' && session.username !== body.username) return problem(401, 'expired');
  if (op === 'art') {
    if (!validArtwork(body.flag) || !/^#[0-9a-f]{6}$/i.test(body.color) || typeof body.color !== 'string') return problem(400, 'image');
    await db.prepare('UPDATE players SET flag=?,color=? WHERE id=?').bind(body.flag, body.color, id).run();
  } else if (op === 'result') {
    const { match, score, won } = body;
    if (typeof match !== 'string' || !/^[0-9a-f-]{36}$/i.test(match) || typeof won !== 'boolean' ||
        !Number.isInteger(score) || score < 0 || score > 64) return problem(400, 'invalid');
    await db.prepare('INSERT OR IGNORE INTO results VALUES(?,?,?,?)').bind(id, match, score, Number(won)).run();
  } else if (op !== 'me') return problem(404, 'missing');
  return profile(db, id);
}

export default {
  async fetch(request, env) {
    try { return await account(request, env); }
    catch { return problem(503, 'offline'); }
  },
};
