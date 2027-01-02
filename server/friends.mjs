// Each mutation is a single conditional write. ?1 and ?2 are the signed-in
// player and target, ?3 the session digest and ?4 the current epoch second.
const live = 'EXISTS (SELECT 1 FROM sessions WHERE player=?1 AND digest=?3 AND expires>?4)';
const pair = 'min(sender,recipient)=min(?1,?2) AND max(sender,recipient)=max(?1,?2)';
const available = `${live} AND EXISTS (SELECT 1 FROM players WHERE id=?2)`;
const capacity = `(SELECT COUNT(*) FROM friendships WHERE state='friends' AND (sender=?1 OR recipient=?1)) < 100
  AND (SELECT COUNT(*) FROM friendships WHERE state='friends' AND (sender=?2 OR recipient=?2)) < 100`;
const clearInvite = 'invited_by=NULL, code=NULL, expires=NULL';

const mutations = {
  // Crossed requests accept. Retries preserve the original direction and
  // never downgrade an existing friendship or displace a block.
  request: `INSERT INTO friendships(sender,recipient,state)
    SELECT ?1,?2,'pending' WHERE ${available}
      AND (EXISTS (SELECT 1 FROM friendships WHERE ${pair} AND (sender=?1 OR state='friends'))
        OR (${capacity} AND (
          EXISTS (SELECT 1 FROM friendships WHERE ${pair})
          OR ((SELECT COUNT(*) FROM friendships WHERE sender=?1 AND state='pending') < 25
          AND (SELECT COUNT(*) FROM friendships WHERE recipient=?2 AND state='pending') < 50))))
    ON CONFLICT DO UPDATE SET state=CASE WHEN recipient=?1 THEN 'friends' ELSE state END
      WHERE state<>'blocked'`,
  accept: `UPDATE friendships SET state='friends'
    WHERE sender=?2 AND recipient=?1 AND state='pending' AND ${live} AND ${capacity}`,
  decline: `DELETE FROM friendships WHERE sender=?2 AND recipient=?1 AND state='pending' AND ${live}`,
  cancel: `DELETE FROM friendships WHERE sender=?1 AND recipient=?2 AND state='pending' AND ${live}`,
  remove: `DELETE FROM friendships WHERE ${pair} AND state='friends' AND ${live}`,
  block: `INSERT INTO friendships(sender,recipient,state)
    SELECT ?1,?2,'blocked' WHERE ${available}
      AND ((SELECT COUNT(*) FROM friendships WHERE sender=?1 AND state='blocked') < 100
        OR EXISTS (SELECT 1 FROM friendships WHERE ${pair} AND sender=?1 AND state='blocked'))
    ON CONFLICT DO UPDATE SET sender=?1, recipient=?2, state='blocked', ${clearInvite}
      WHERE state<>'blocked' OR sender=?1`,
  unblock: `DELETE FROM friendships WHERE sender=?1 AND recipient=?2 AND state='blocked' AND ${live}`,
  invite: `UPDATE friendships SET invited_by=?1, code=?5, expires=?4+900
    WHERE ${pair} AND state='friends' AND ${live}`,
  dismiss: `UPDATE friendships SET ${clearInvite}
    WHERE ${pair} AND invited_by=?2 AND expires>?4 AND ${live}`,
};

async function list(db, id, now) {
  const { results } = await db.prepare(`SELECT username,
      CASE WHEN state<>'pending' THEN state WHEN recipient=?1 THEN 'incoming' ELSE 'outgoing' END kind,
      CASE WHEN invited_by<>?1 AND expires>?2 THEN code END code, expires
    FROM friendships JOIN players ON players.id=CASE WHEN sender=?1 THEN recipient ELSE sender END
    WHERE sender=?1 OR (recipient=?1 AND state IN ('pending','friends'))
    ORDER BY username`).bind(id, now).all();
  const data = { friends: [], incoming: [], outgoing: [], blocked: [], invites: [] };
  for (const { kind, username, code, expires } of results) {
    data[kind].push({ username });
    if (code) data.invites.push({ username, code, expires });
  }
  return data;
}

export async function friends(env, { id, ip, digest }, body, reply) {
  const { action = 'list', target, code } = body;
  const reading = action === 'list' || action === 'count';
  if (typeof action !== 'string' || (!reading && action !== 'search' && !Object.hasOwn(mutations, action)) ||
      Object.keys(body).some(key => !['username', 'generation', 'action', 'target', 'code'].includes(key)) ||
      (reading ? target !== undefined : typeof target !== 'string' || !/^[A-Za-z0-9_-]{3,24}$/.test(target)) ||
      (action === 'invite' ? typeof code !== 'string' || !/^[A-HJ-NP-Z2-9]{6}$/.test(code) : code !== undefined))
    return reply({ error: 'invalid' }, 400);

  const db = env.DB;
  const now = Math.floor(Date.now() / 1000);
  if (action === 'count') {
    return reply(await db.prepare(`SELECT COUNT(*) AS count FROM friendships
      WHERE (recipient=?1 AND state='pending')
        OR ((sender=?1 OR recipient=?1) AND state='friends' AND invited_by<>?1 AND expires>?2)`)
      .bind(id, now).first());
  }
  if (reading) return reply(await list(db, id, now));

  // Every target-bearing action can reveal whether an account exists. Keep
  // separate budgets so searches and new offers cannot exhaust replies.
  const group = action === 'search' ? 'search' : ['request', 'invite', 'block'].includes(action) ? 'send' : 'reply';
  if (!(await env.LOGIN_LIMIT.limit({ key: 'friends:' + group + ':ip:' + ip })).success ||
      !(await env.LOGIN_LIMIT.limit({ key: 'friends:' + group + ':player:' + id })).success)
    return reply({ error: 'slow' }, 429);

  if (action === 'search') {
    if (target.toLowerCase() === body.username.toLowerCase()) return reply({ error: 'invalid' }, 400);
    // Search never returns a directory, profile, relationship or internal ID.
    // Recheck the session and both block directions in the same snapshot.
    const result = await db.prepare(`SELECT (
      SELECT username FROM players WHERE username=?2 AND NOT EXISTS (
        SELECT 1 FROM friendships WHERE state='blocked' AND
          min(sender,recipient)=min(?1,players.id) AND max(sender,recipient)=max(?1,players.id)
      )) AS username WHERE ${live}`).bind(id, target, digest, now).first();
    if (!result) return reply({ error: 'expired' }, 401);
    return result.username ? reply(result) : reply({ error: 'unavailable' }, 404);
  }

  const other = await db.prepare('SELECT id FROM players WHERE username=?').bind(target).first();
  if (!other) return reply({ error: 'unavailable' }, 404);
  if (other.id === id) return reply({ error: 'invalid' }, 400);
  const params = [id, other.id, digest, now];
  const changed = await db.prepare(mutations[action] + ' RETURNING state')
    .bind(...params, ...(action === 'invite' ? [code] : [])).first();
  if (!changed) {
    // Diagnose only after the guarded write. A hidden block has exactly the
    // same response as a missing username, including for stale UI actions.
    const row = await db.prepare(`SELECT ${live} AS live, sender, state
      FROM players LEFT JOIN friendships ON ${pair} WHERE players.id=?2`).bind(...params).first();
    if (!row || row.state === 'blocked') return reply({ error: 'unavailable' }, 404);
    if (!row.live) return reply({ error: 'expired' }, 401);
    if (action === 'request' || action === 'block' ||
        (action === 'accept' && row.state === 'pending' && row.sender === other.id))
      return reply({ error: 'friendLimit' }, 409);
    return reply({ error: action === 'invite' ? 'notFriends' : 'stale' }, 409);
  }
  if (action === 'invite') {
    // A read never surfaces expired codes. Reclaim them in bounded batches.
    await db.prepare(`UPDATE friendships SET ${clearInvite} WHERE rowid IN
      (SELECT rowid FROM friendships WHERE expires<=? ORDER BY expires LIMIT 100)`).bind(now).run();
  }
  return reply(await list(db, id, now));
}
