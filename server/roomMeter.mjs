// Count transitions instead of messages. Reopening a game, restoring an object
// or resending a snapshot cannot generate a start. No personal analytics here.
export function gauge(r) {
  const game = r?.game;
  const seats = game && game.phase !== 'gameOver' && !game.paused
    ? r.members.filter(m => !m.watch && m.connected && !game.players[m.seat].retired).length : 0;
  return { seats, id:r?.matchId, ended:game?.phase === 'gameOver' };
}

export function record(before, r, now) {
  const after = gauge(r);
  const started = +(!!after.id && before.id !== after.id);
  const completed = +(after.ended && !before.ended);
  const matches = Number(!!after.seats) - Number(!!before.seats);
  const players = after.seats - before.seats;
  if (started || completed || players || matches) {
    const receipt = crypto.randomUUID();
    const day = new Date(now).toISOString().slice(0,10);
    return { receipt, day, started, completed, matches, players };
  }
}

export async function deliver(db, delta) {
  const { day, started, completed, matches, players, receipt } = delta;
  const fresh = 'NOT EXISTS (SELECT 1 FROM room_receipts WHERE receipt=?)';
  const writes = [];
  if (started || completed) {
    writes.push(db.prepare(`INSERT INTO room_days SELECT ?,?,? WHERE ${fresh}
      ON CONFLICT(day) DO UPDATE SET started=started+excluded.started, completed=completed+excluded.completed`)
      .bind(day, started, completed, receipt));
  }
  if (players || matches) {
    writes.push(db.prepare(`UPDATE room_load SET matches=matches+?, players=players+? WHERE id=1 AND ${fresh}`)
      .bind(matches, players, receipt));
  }
  writes.push(db.prepare('INSERT OR IGNORE INTO room_receipts VALUES(?,?)').bind(receipt, day));
  await db.batch(writes);
}
