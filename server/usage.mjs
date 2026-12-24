// Write-only, unauthenticated totals for consenting clients. No access to the
// accounts database. An anonymous counter is a usage estimate, never a leaderboard.
const maps = ['classic', 'mini', 'extended', 'big', 'huge', 'ring', 'star', 'kingdoms', 'islands', 'pangea', 'homeWaters', 'tradeWinds', 'custom'];
const versions = ['1.0.2', '1.1.0'];
const reply = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

function valid(data) {
  if (!data || !['web', 'android', 'ios'].includes(data.platform) || !versions.includes(data.version)) return false;
  const fields = Object.keys(data).length;
  if (data.event === 'active') {
    return fields === 8 && ['host', 'guest', 'local'].includes(data.role)
      && [data.day, data.week, data.month, data.returning].every(value => typeof value === 'boolean')
      && (data.day || !(data.week || data.month || data.returning));
  }
  if (fields !== 5 || !['online', 'local', 'solo'].includes(data.mode)) return false;
  if (data.event === 'start') return maps.includes(data.map);
  return data.event === 'finish' && (data.minutes === null ||
    (Number.isInteger(data.minutes) && data.minutes >= 1 && data.minutes <= 720));
}

function activity(db, event, day, bucket) {
  const writes = [db.prepare(`INSERT INTO activity VALUES(?,?,1,?,?)
    ON CONFLICT(slot) DO UPDATE SET
      window=excluded.window,
      devices=1+CASE WHEN window=excluded.window THEN devices ELSE 0 END,
      online_hosts=excluded.online_hosts+CASE WHEN window=excluded.window THEN online_hosts ELSE 0 END,
      local_games=excluded.local_games+CASE WHEN window=excluded.window THEN local_games ELSE 0 END
    WHERE window<=excluded.window`).bind(bucket % 2, bucket, +(event.role === 'host'), +(event.role === 'local'))];
  if (event.day) {
    writes.push(db.prepare(`INSERT INTO audience VALUES(?,1,?,?,?)
      ON CONFLICT(day) DO UPDATE SET devices=devices+1,
      returning_devices=returning_devices+excluded.returning_devices,
      first_this_week=first_this_week+excluded.first_this_week,
      first_this_month=first_this_month+excluded.first_this_month`)
      .bind(day, +event.returning, +event.week, +event.month));
  }
  return db.batch(writes);
}

function game(db, event, day) {
  const start = event.event === 'start';
  // Separate rollups. A map never shares a row with platform, mode or version.
  const facets = [['all', 'all'], ['mode', event.mode], ['platform', event.platform], ['version', event.version]];
  if (start) facets.push(['map', event.map]);
  const tick = db.prepare(`INSERT INTO games VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(day,facet,category) DO UPDATE SET starts=starts+excluded.starts,
      finishes=finishes+excluded.finishes, timed=timed+excluded.timed, minutes=minutes+excluded.minutes`);
  return db.batch(facets.map(([facet, value]) =>
    tick.bind(day, facet, value, +start, +!start, +(event.minutes != null), event.minutes ?? 0)));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/usage' || url.search) return reply(404);
    if (request.method !== 'POST') return reply(405);
    const headers = request.headers;
    const origin = headers.get('Origin');
    if (origin && origin !== url.origin && !(origin === 'null' && headers.get('Sec-Fetch-Site') === 'same-origin')) return reply(403);
    if (headers.has('Cookie') || headers.has('Authorization') || headers.has('Referer')) return reply(400);
    if (headers.get('Content-Type')?.split(';')[0].trim() !== 'application/json') return reply(415);
    if (!request.body || !headers.has('Content-Length') || !(Number(headers.get('Content-Length')) <= 256)
        || headers.has('Content-Encoding')) return reply(413);
    const event = await request.json().catch(() => null);
    if (!valid(event)) return reply(400);
    try {
      // Fixed, shared burst budget per edge location. No client-derived rate key.
      if (!(await env.USAGE_LIMIT.limit({ key: 'usage' })).success) return reply(429);
      const now = new Date(), day = now.toISOString().slice(0, 10);
      if (event.event === 'active') await activity(env.DB, event, day, Math.floor(now.getTime()/120000));
      else await game(env.DB, event, day);
      return reply(204);
    } catch { return reply(503); }
  },
  async scheduled(_event, env) {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM games WHERE day < date('now','-89 days')"),
      env.DB.prepare("DELETE FROM audience WHERE day < date('now','-89 days')"),
      env.DB.prepare('DELETE FROM activity WHERE window < unixepoch()/120-1'),
    ]);
  },
};
