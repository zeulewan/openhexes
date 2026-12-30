import { discardTimerSeconds } from './config.js';

// One deadline for the whole phase, including late or reconnecting players.
// The active clock is an absolute time so it survives sleep and hibernation.
export function syncDiscardClock(state, now = Date.now()) {
  const seconds = discardTimerSeconds(state.config);
  if (state.phase !== 'discard' || !seconds) {
    delete state.discardClock;
    return;
  }
  if (state.discardClock?.seconds !== seconds) {
    state.discardClock = { seconds, deadline: now + seconds * 1000 };
  }
  const clock = state.discardClock;
  if (state.paused) {
    clock.heldMs ??= Math.max(0, clock.deadline - now);
    delete clock.deadline;
  } else if (clock.heldMs != null) {
    clock.deadline = now + clock.heldMs;
    delete clock.heldMs;
  }
  return clock;
}
