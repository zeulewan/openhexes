import { savedCustomMap } from '../js/engine/customMap.js';
import { friends } from './friends.mjs';

// Same-origin account API. The saved map library is private to each account.
const encoder = new TextEncoder();
const hex = bytes => Array.from(new Uint8Array(bytes), n => n.toString(16).padStart(2, '0')).join('');
const random = length => hex(crypto.getRandomValues(new Uint8Array(length)));
const hash = async input => hex(await crypto.subtle.digest('SHA-256', encoder.encode(input)));
const cookie = '__Host-openhexes';
const lifetime = 30 * 86400;
// Automatic SQLite IDs can be reused after deleting the last row. New accounts
// get a random, exactly representable high ID unrelated to any credential.
// Earlier accounts retain their existing unversioned local save keys.
const newPlayerId = () => 2 ** 52 + Number.parseInt(random(7).slice(1), 16);
const generation = id => id >= 2 ** 52 ? String(id) : '';
const reply = (body, status = 200, session) => {
  const headers = new Headers({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  if (session !== undefined) headers.set('Set-Cookie', cookie + '=' + session +
    '; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=' + (session ? lifetime : 0));
  return Response.json(body, { status, headers });
};
const problem = (status, error) => reply({ error }, status);
const validPassword = password => typeof password === 'string' && password.length >= 8 && password.length <= 128;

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
  const value = await db.prepare(`SELECT username, flag, color, COUNT(r.match) games,
    COALESCE(SUM(won),0) wins, COALESCE(MAX(score),0) best, COALESCE(ROUND(AVG(score),1),0) average,
    COALESCE(MAX(road),0) road, COALESCE(SUM(gained),0) gained, COALESCE(SUM(knights),0) knights
    FROM players LEFT JOIN results r ON r.player = players.id
    LEFT JOIN match_stats m ON m.player=r.player AND m.match=r.match
    WHERE players.id = ? GROUP BY players.id`).bind(id).first();
  if (!value) return problem(401, 'expired');
  const { results } = await db.prepare('SELECT score, won FROM results WHERE player=? ORDER BY rowid DESC LIMIT 10').bind(id).all();
  return reply({ ...value, generation: generation(id), recent: results.map(row => ({ score: row.score, won: !!row.won })) }, 200, session);
}

async function maps(db, id, op, body) {
  if (op === 'save-map') {
    const map = savedCustomMap(body.map);
    if (!map?.name || map.name !== body.map.name || map.tiles.length < 3) return problem(400, 'map');
    // Cap the library atomically while allowing an existing map to be replaced.
    const saved = await db.prepare(`INSERT INTO saved_maps (player,name,tiles)
      SELECT ?,?,? WHERE (SELECT COUNT(*) FROM saved_maps WHERE player=?) < 100
        OR EXISTS (SELECT 1 FROM saved_maps WHERE player=? AND name=?)
      ON CONFLICT(player,name) DO UPDATE SET tiles=excluded.tiles RETURNING name`)
      .bind(id, map.name, JSON.stringify(map.tiles), id, id, map.name).first();
    if (!saved) return problem(409, 'mapLimit');
  } else if (op === 'delete-map') {
    if (typeof body.name !== 'string' || !body.name) return problem(400, 'map');
    await db.prepare('DELETE FROM saved_maps WHERE player=? AND name=?').bind(id, body.name).run();
  }
  const { results } = await db.prepare('SELECT name,tiles FROM saved_maps WHERE player=? ORDER BY name').bind(id).all();
  return reply({ maps: results.map(row => ({ name: row.name, tiles: JSON.parse(row.tiles) })) });
}

// Support is write-only and independent of the player's account or session.
async function support(request, env, ip) {
  if (!(await env.LOGIN_LIMIT.limit({ key: 'support:' + ip })).success) return problem(429, 'slow');
  const length = request.headers.get('Content-Length');
  if (!/^\d+$/.test(length) || Number(length) > 16384) return problem(413, 'size');
  const body = await request.json().catch(() => null);
  if (!body || body.website !== '' || !['help', 'report', 'privacy'].includes(body.topic) ||
      Object.keys(body).some(key => !['topic', 'email', 'message', 'website'].includes(key)) ||
      typeof body.message !== 'string' || (body.email !== undefined && typeof body.email !== 'string'))
    return problem(400, 'invalid');
  const message = body.message.trim();
  const email = body.email?.trim() || '';
  const address = /^[^\s@<>]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9-]{2,63}$/i;
  if ([...message].length < 10 || [...body.message].length > 2000 || /\p{Cc}/u.test(message.replace(/[\r\n\t]/g, '')) ||
      (body.email && (body.email.length > 254 || /\p{Cc}/u.test(body.email))) || (email && !address.test(email)))
    return problem(400, 'invalid');
  const reference = random(16);
  await env.DB.prepare('INSERT INTO support_requests(reference,topic,email,message,created_at) VALUES(?,?,?,?,?)')
    .bind(reference, body.topic, email || null, message, Math.floor(Date.now() / 1000)).run();
  return reply({ reference });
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
  if (op === 'support') return support(request, env, ip);
  const token = request.headers.get('Cookie')?.match(/(?:^|; *)__Host-openhexes=([0-9a-f]{64})(?:;|$)/)?.[1];
  const digest = token ? await hash(token) : null;
  const now = Math.floor(Date.now() / 1000);
  if (op === 'logout') {
    if (digest) await db.prepare('DELETE FROM sessions WHERE digest=?').bind(digest).run();
    return reply({}, 200, '');
  }
  const length = request.headers.get('Content-Length');
  if (!/^\d+$/.test(length) || Number(length) > (op === 'friends' ? 1024 : 61000)) return problem(413, 'size');
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== 'object') return problem(400, 'invalid');
  if (op === 'register' || op === 'login') {
    const { username, password } = body;
    if (typeof username !== 'string' || !/^[A-Za-z0-9_-]{3,24}$/.test(username) ||
        (op === 'register' && username.length > 16) || !validPassword(password)) return problem(400, 'format');
    if (!(await env.LOGIN_LIMIT.limit({key: ip})).success) return problem(429, 'slow');
    let player;
    if (op === 'register') {
      const salt = random(16);
      const value = await verifier(password, salt, env.PEPPER);
      player = await db.prepare('INSERT INTO players(id,username,salt,verifier) VALUES(?,?,?,?) ON CONFLICT(username) DO NOTHING RETURNING id')
        .bind(newPlayerId(), username, salt, value).first();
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
  if (op !== 'me' && (session.username !== body.username ||
      ((op === 'friends' || Object.hasOwn(body, 'generation')) && body.generation !== generation(id)))) return problem(401, 'expired');
  if (op === 'friends') return friends(env, { id, ip, digest }, body, reply);
  if (op === 'delete') {
    if (body.confirm !== true || !validPassword(body.password)) return problem(400, 'invalid');
    if (!(await env.LOGIN_LIMIT.limit({ key: ip })).success) return problem(429, 'slow');
    const player = await db.prepare('SELECT salt,verifier FROM players WHERE id=?').bind(id).first();
    if (!player) return problem(401, 'expired');
    const value = await verifier(body.password, player.salt, env.PEPPER);
    if (!equal(value, player.verifier)) return problem(401, 'login');
    // Recheck the live session after reauthentication. Cascades remove all
    // sessions, friend data, saved boards, results and their match_stats.
    const removed = await db.prepare(`DELETE FROM players WHERE id=? AND EXISTS (
      SELECT 1 FROM sessions WHERE player=players.id AND digest=? AND expires>?
    ) RETURNING id`).bind(id, digest, Math.floor(Date.now() / 1000)).first();
    return removed ? reply({ deleted: true }, 200, '') : problem(401, 'expired');
  }
  if (['maps', 'save-map', 'delete-map'].includes(op)) return maps(db, id, op, body);
  if (op === 'art') {
    if (!validArtwork(body.flag) || !/^#[0-9a-f]{6}$/i.test(body.color) || typeof body.color !== 'string') return problem(400, 'image');
    await db.prepare('UPDATE players SET flag=?,color=? WHERE id=?').bind(body.flag, body.color, id).run();
  } else if (op === 'result') {
    const { match, score, won, road = 0, gained = 0, knights = 0 } = body;
    if (typeof match !== 'string' || !/^[0-9a-f-]{36}$/i.test(match) || typeof won !== 'boolean' ||
        !Number.isInteger(score) || score < 0 || score > 64) return problem(400, 'invalid');
    if (![road, gained, knights].every(n => Number.isInteger(n) && n >= 0)
      || road > 128 || gained > 1000000 || knights > 128) return problem(400, 'invalid');
    await db.batch([
      db.prepare('INSERT OR IGNORE INTO results VALUES(?,?,?,?)').bind(id, match, score, Number(won)),
      db.prepare('INSERT OR IGNORE INTO match_stats VALUES(?,?,?,?,?)').bind(id, match, road, gained, knights),
    ]);
  } else if (op !== 'me') return problem(404, 'missing');
  return profile(db, id);
}

export default {
  async fetch(request, env) {
    try { return await account(request, env); }
    catch { return problem(503, 'offline'); }
  },
};
