import { SHAPES } from './engine/board.js';

const lastPlay = 'openhexes.lastPlayBucket';
const bucketMs = 120000;
const dayOf = bucket => Math.floor(bucket * bucketMs / 86400000);
// Unix day zero was Thursday. Group UTC days into weeks beginning Monday.
const weekOf = day => Math.floor((day + 3) / 7);
const monthOf = day => new Date(day * 86400000).toISOString().slice(0, 7);
const human = player => player?.kind === 'human' && !player.retired;

export function clearUsage(storage) {
  storage(lastPlay, null);
}

// Server rooms count their own matches. Their players (including the leader)
// only contribute to activity. Keep all bookkeeping outside game state, packets and saved games.
export function installUsage(app, { enabled, visible, storage, send }) {
  let timer, match, lastBucket;

  async function report(event) {
    // No queues, retries or persistent records of individual events.
    try { await send(event); } catch {}
  }

  function pulse(now, role) {
    const bucket = Math.floor(now / bucketMs);
    if (bucket === lastBucket) return;
    const stored = storage(lastPlay);
    const previous = Number.isSafeInteger(stored) && stored >= 0 && stored <= bucket ? stored : lastBucket;
    lastBucket = bucket;
    if (previous === bucket) return;
    storage(lastPlay, bucket);
    const today = dayOf(bucket);
    const prior = previous == null ? null : dayOf(previous);
    report({
      event: 'active', role, day: today !== prior,
      week: prior == null || weekOf(today) !== weekOf(prior),
      month: prior == null || monthOf(today) !== monthOf(prior),
      returning: prior != null && prior < today,
    });
  }

  function stop() {
    if (timer != null) clearInterval(timer);
    timer = match = null;
    lastBucket = undefined;
  }

  function sample(started) {
    const { state, net, mySeat } = app;
    if (!state || state.demo || app.screen !== 'game') return stop();
    if (!enabled()) return stop();
    if (net ? !net.active || net.spectating || !human(state.players[mySeat]) : !state.players.some(human)) return stop();
    const role = net ? (net.role === 'host' ? 'host' : 'guest') : 'local';
    const reportsMatch = !net?.server && role !== 'guest';
    const now = Date.now();
    const active = !state.paused && !net?.reconnecting && visible();
    if (match?.last != null) match.elapsed += Math.max(0, now - match.last);

    if (state.phase === 'gameOver') {
      if (active && match && reportsMatch) {
        const minutes = match.elapsed == null ? null : Math.min(720, Math.max(1, Math.round(match.elapsed / 60000)));
        report({ event: 'finish', mode: match.mode, minutes });
      }
      return stop();
    }

    if (timer == null) timer = setInterval(update, 15000);
    if (reportsMatch) {
      if (started || !match) {
        const mode = net ? 'online' : state.players.filter(human).length > 1 ? 'local' : 'solo';
        // A recovered save has no trustworthy original duration.
        match = { mode, elapsed: started && active ? 0 : null };
        if (started && active) {
          const shape = state.config.map.shape;
          const map = typeof shape === 'string' && Object.hasOwn(SHAPES, shape) ? shape : 'custom';
          report({ event: 'start', mode, map });
        }
      }
      match.last = active && match.elapsed != null ? now : null;
    }
    if (active) pulse(now, role);
  }

  function update(started) {
    // A failed storage or platform callback must never interfere with play.
    try { sample(started === true); } catch { stop(); }
  }
  app.onUsage = update;
  return update;
}
