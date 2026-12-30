// Application controller: owns the current game state, routes actions (locally,
// or through the online host), drives bots and persists the game.
import { createGame, applyAction, pendingActors, legalSetupRoads, legalSetupSettlements, setupError, victoryPoints } from './engine/game.js';
import { botAct } from './engine/bot.js';
import { syncDiscardClock } from './engine/discardTimer.js';
import { DISCARD_TIMER_OPTIONS, discardTimerSeconds, randomDiscard, TURN_TIMER_OPTIONS, turnTimerSeconds } from './engine/config.js';
import { toast, storage } from './ui/dom.js';
import { sfx } from './ui/sfx.js';
import { t, tx } from './i18n.js';

export const SAVE_KEY = 'katanittes.save.v1';
export const APP_NAME = 'openhexes';

function turnScope(st) {
  if (st.phase === 'setup') return `setup:${+st.setup.fixing}:${st.setup.idx}:${st.current}`;
  // Pre-roll card choices share the original roll deadline.
  if (st.phase === 'roll' || (st.phase === 'robber' && st.robberReturn === 'roll') ||
      (st.phase === 'roadBuilding' && st.roadReturn === 'roll')) return `roll:${st.turn}:${st.current}`;
  return `turn:${st.turn}:${st.current}`;
}

function timeoutAction(st) {
  const pid = st.current;
  switch (st.phase) {
    case 'setup': {
      const preferred = botAct(st, pid);
      if (st.setup.step === 'road') {
        if (preferred?.type === 'placeShip') return preferred;
        const legal = legalSetupRoads(st, pid);
        const eid = legal.includes(preferred?.eid) ? preferred.eid : legal[0];
        return eid == null ? null : { type: 'placeRoad', pid, eid };
      }
      const legal = legalSetupSettlements(st, pid);
      const vid = legal.includes(preferred?.vid) ? preferred.vid : legal[0];
      return vid == null ? null : { type: 'placeSettlement', pid, vid };
    }
    case 'roll': return { type: 'roll', pid };
    case 'robber': return botAct(st, pid);
    case 'roadBuilding': return { type: 'endRoadBuilding', pid };
    case 'main': return { type: 'endTurn', pid };
    default: return null;
  }
}

export const App = {
  screens: {},
  screen: null,
  state: null,
  config: null,
  net: null, // online session (see net.js)
  mySeat: null,
  viewer: -1,
  botSpeed: +(storage('katanittes.speed') || 650),
  get speed() { return this.state?.demo?.speed ?? this.botSpeed; },
  botTimer: null,
  turnTimer: null,
  discardTimer: null,
  listeners: [],

  go(name, arg) {
    clearTimeout(this.discardTimer);
    this.discardTimer = null;
    clearTimeout(this.turnTimer);
    this.turnTimer = null;
    if (this.onLeave) this.onLeave();
    this.onLeave = null;
    this.screen = name;
    const root = document.getElementById('app');
    root.innerHTML = '';
    window.scrollTo(0, 0);
    this.screens[name](root, arg);
  },

  isOnline() {
    return !!(this.net && this.net.active);
  },
  isClient() {
    return this.isOnline() && (this.net.server === true || this.net.role === 'client');
  },

  // A server room's leader has room controls but still plays through a client.
  canManage() {
    return !this.isOnline() || this.net.role === 'host';
  },

  startGame(config, { demo = false } = {}) {
    const state = createGame(config);
    if (!this.validateSetup(state)) return false;
    // SwiftUI handles the same confirmation in the local setup sheet.
    if (!demo && !this.isOnline() && globalThis.confirm && storage(SAVE_KEY)
      && !confirm(t('Replace your saved game? You will lose all progress in that game.'))) return false;
    if (demo) state.demo = { speed: this.state?.demo?.speed ?? 250 };
    this.config = state.config;
    this.state = state;
    this.viewer = -1;
    this.go('game');
    this.changed();
    return true;
  },

  validateSetup(state) {
    const error = setupError(state);
    if (!error) return true;
    toast(tx(error), 'error', 6000);
    return false;
  },

  resume() {
    const saved = storage(SAVE_KEY);
    if (!saved) return false;
    if (saved.turnClock?.heldMs == null) delete saved.turnClock;
    this.state = saved;
    this.config = saved.config;
    this.go('game');
    this.changed();
    return true;
  },

  dispatch(action) {
    if (!this.state || this.state.paused) return false;
    if (this.isClient()) return this.net.sendAction(action);
    if (this.expireDiscardTimer()) return false;
    if (this.expireTurnTimer()) {
      toast(t('The turn timer ran out.'), 'error');
      return false;
    }
    const r = applyAction(this.state, action);
    if (!r.ok) {
      toast(tx(r.error), 'error');
      return false;
    }
    this.changed();
    return true;
  },

  // a 1 s marker a seat drops on the map (middle click), shared the same way
  ping(seat, x, z) {
    if (!this.state || this.state.paused || !Number.isFinite(x) || !Number.isFinite(z)) return;
    x = Math.round(x * 100) / 100;
    z = Math.round(z * 100) / 100;
    if (this.isClient()) return this.net.sendPing(x, z);
    if (this.isOnline()) this.net.relayPing(seat, x, z);
    if (this.onPing) this.onPing(seat, x, z);
  },

  // called after every state change (local apply, or state received from host)
  changed() {
    const st = this.state;
    this.syncTurnTimer();
    this.syncDiscardTimer();
    if (this.onResult && !st.demo) {
      const seat = this.isOnline() ? this.mySeat : 0;
      const player = st.players[seat];
      if (player?.kind === 'human' && !player.retired) {
        // JavaScriptCore provides crypto as a lexical binding. Insecure web
        // contexts may lack randomUUID, but guest play should still work.
        const match = this.isOnline() ? this.net.matchId : (st.localId ??= crypto.randomUUID?.());
        if (match && st.phase === 'gameOver' && match !== this.lastResult) {
          this.lastResult = match;
          this.onResult({
            match, score: victoryPoints(st, seat), won: st.winner === seat,
            road: player.roadLen ?? 0, gained: player.stats?.gained ?? 0, knights: player.knights ?? 0,
          });
        }
      }
    }
    if (!this.isOnline()) this.saveGame();
    if (this.isOnline() && !this.isClient()) this.net.broadcastState(st);
    for (const fn of this.listeners) fn(st);
    this.scheduleBots();
  },

  trackSave(ok) {
    if (!ok && !this.saveFailed) toast(t('This browser could not save the match.'), 'error', 6000);
    this.saveFailed = !ok;
    return ok;
  },

  saveGame() {
    if (this.isClient() || this.state.demo) return true;
    if (this.isOnline()) return this.net.saveMatch(this.state);
    return this.trackSave(storage(SAVE_KEY, this.state.phase === 'gameOver' ? null : this.state));
  },

  turnTimerSeconds() {
    return turnTimerSeconds(this.state?.config);
  },

  turnTimeRemaining(clock = this.state?.turnClock) {
    return clock ? clock.heldMs ?? Math.max(0, clock.deadline - Date.now()) : null;
  },

  setPaused(paused) {
    const st = this.state;
    if (!st || this.screen !== 'game' || !this.canManage() || st.phase === 'gameOver' || typeof paused !== 'boolean') return false;
    if (!!st.paused === paused) return true;
    if (this.net?.server) return this.net.setPaused(paused);
    st.paused = paused;
    st.fx = [];
    if (this.isOnline()) this.net.pauseVotes(paused);
    this.changed();
    return true;
  },

  setTurnTimerSeconds(seconds) {
    const st = this.state;
    if (!st || st.phase === 'gameOver' || !this.canManage() || !TURN_TIMER_OPTIONS.includes(seconds)) return false;
    if (seconds === this.turnTimerSeconds()) return true;
    if (this.net?.server) return this.net.setTurnTimerSeconds(seconds);
    st.config.rules.turnTimerSeconds = seconds;
    this.config = st.config;
    st.fx = [];
    this.changed();
    return true;
  },

  discardTimerSupported() {
    return !this.isOnline() || (this.net.server === true && this.net.supportsDiscardTimer === true);
  },

  setDiscardTimerSeconds(seconds) {
    const st = this.state;
    if (!st || st.phase === 'gameOver' || !this.canManage() || !this.discardTimerSupported() ||
        !DISCARD_TIMER_OPTIONS.includes(seconds)) return false;
    if (seconds === discardTimerSeconds(st.config)) return true;
    if (this.net?.server) return this.net.setDiscardTimerSeconds(seconds);
    if (this.expireDiscardTimer()) return false;
    st.config.rules.discardTimerSeconds = seconds;
    this.config = st.config;
    st.fx = [];
    this.changed();
    return true;
  },

  syncDiscardTimer() {
    clearTimeout(this.discardTimer);
    this.discardTimer = null;
    const st = this.state;
    // A server leader is still a client. Only the room can discard on timeout.
    if (this.isOnline() || !st || this.screen !== 'game') return;
    const clock = syncDiscardClock(st, Date.now());
    if (clock?.deadline == null) return;
    this.discardTimer = setTimeout(() => {
      if (this.state !== st || st.discardClock !== clock) return;
      this.discardTimer = null;
      if (Date.now() < clock.deadline) this.syncDiscardTimer();
      else this.expireDiscardTimer();
    }, this.turnTimeRemaining(clock));
  },

  expireDiscardTimer() {
    const st = this.state;
    if (this.isOnline() || this.screen !== 'game' || st?.phase !== 'discard' || st.paused ||
        !(st.discardClock?.deadline <= Date.now())) return false;
    let applied = false;
    for (const [seat, count] of Object.entries(st.pendingDiscards)) {
      const pid = Number(seat);
      const res = randomDiscard(st.players[pid], count);
      if (applyAction(st, { type: 'discard', pid, res }).ok) applied = true;
    }
    if (applied) this.changed();
    return applied;
  },

  syncTurnTimer() {
    clearTimeout(this.turnTimer);
    this.turnTimer = null;
    const st = this.state;
    if (!st || this.isClient()) return;
    const duration = this.turnTimerSeconds();
    if (!duration || st.phase === 'gameOver') {
      delete st.turnClock;
      return;
    }
    if (this.screen !== 'game') return;
    const scope = turnScope(st);
    const seconds = scope.startsWith('roll:') ? 10 : duration;
    if (st.turnClock?.scope !== scope || st.turnClock.seconds !== seconds) {
      st.turnClock = { scope, seconds, deadline: Date.now() + seconds * 1000 };
    }
    const clock = st.turnClock;
    // Store a duration while stopped, never an absolute time from another device.
    if (st.paused || st.phase === 'discard' || st.phase === 'gold') {
      clock.heldMs = this.turnTimeRemaining();
      delete clock.deadline;
      return;
    }
    if (clock.heldMs != null) {
      clock.deadline = Date.now() + clock.heldMs;
      delete clock.heldMs;
    }
    this.turnTimer = setTimeout(() => {
      if (this.state !== st || st.turnClock !== clock) return;
      this.turnTimer = null;
      if (Date.now() < clock.deadline) this.syncTurnTimer();
      else this.expireTurnTimer();
    }, this.turnTimeRemaining());
  },

  expireTurnTimer() {
    const st = this.state;
    if (this.isClient() || this.screen !== 'game' || st?.paused || this.turnTimeRemaining() !== 0) return false;
    if (st.phase === 'robber' && st.pendingKnight && st.robberReturn === 'roll') {
      if (!applyAction(st, { type: 'cancelKnight', pid: st.current }).ok) return false;
    }
    if (st.phase === 'roadBuilding' && st.roadReturn === 'roll') {
      if (!applyAction(st, { type: 'endRoadBuilding', pid: st.current }).ok) return false;
    }
    const action = timeoutAction(st);
    if (!action) return false;
    const result = applyAction(st, action);
    if (!result.ok) {
      console.warn('turn timer action rejected', action.type, result.error);
      return false;
    }
    this.changed();
    return true;
  },

  scheduleBots() {
    clearTimeout(this.botTimer);
    this.botTimer = null;
    const st = this.state;
    if (!st || st.paused || this.isClient() || st.phase === 'gameOver' || this.screen !== 'game') return;
    const actors = pendingActors(st).filter(pid => st.players[pid].kind === 'bot');
    for (const pid of actors) {
      const a = botAct(st, pid);
      if (!a) continue;
      const quick = a.type === 'respondTrade' || a.type === 'discard' || a.type === 'placeRoad' || a.type === 'placeShip';
      // give big moments (reveal, flip, events) time to breathe before bots continue
      const drama = (st.fx || []).some(f => ['flipAll', 'blindReveal', 'event', 'chaos', 'win'].includes(f.kind)) ? 2200 : 0;
      const delay = drama + (quick ? this.speed * 0.6 : a.type === 'endTurn' ? this.speed * 0.8 : this.speed);
      this.botTimer = setTimeout(() => {
        if (this.state !== st || st.paused || this.expireDiscardTimer() || this.expireTurnTimer()) return;
        const r = applyAction(st, a);
        if (!r.ok) {
          console.warn('bot error', a, r.error);
          // fail-safe so a buggy bot can never freeze the table
          if (st.phase === 'main' && st.current === pid) applyAction(st, { type: 'endTurn', pid });
        }
        this.changed();
      }, delay);
      return;
    }
  },

  // Ending a match clears its timers and state. The room and its transport can
  // outlive it, so switching back to setup must not run the disconnect path.
  clearMatch() {
    clearTimeout(this.botTimer);
    clearTimeout(this.turnTimer);
    clearTimeout(this.discardTimer);
    this.botTimer = this.turnTimer = this.discardTimer = null;
    this.mySeat = null;
    this.viewer = -1;
    this.state = this.config = null;
    this.saveFailed = false;
    this.listeners = [];
  },

  enterLobby(config) {
    this.clearMatch();
    if (!this.canManage()) this.go('online');
    else this.go('lobby', { online: 'host', config });
  },

  leaveGame({ save = false } = {}) {
    if (save && !this.saveGame()) return false;
    if (!this.net?.server && this.net?.role === 'host' && (!this.state || this.state.phase === 'gameOver')) this.net.closeRoom();
    else this.net?.close();
    this.net = null;
    this.clearMatch();
    this.go('menu');
    return true;
  },

  rematch() {
    if (!this.canManage() || !this.state) return false;
    if (this.net?.server) return this.net.rematch();
    const cfg = JSON.parse(JSON.stringify(this.state.config));
    cfg.seed = (Math.random() * 2 ** 31) | 0;
    return this.startGame(cfg, { demo: !!this.state.demo });
  },

  setSpeed(ms) {
    if (this.state?.demo) {
      this.state.demo.speed = ms;
      return;
    }
    this.botSpeed = ms;
    storage('katanittes.speed', ms);
  },

  toggleSound() {
    sfx.on = !sfx.on;
    storage('katanittes.sound', sfx.on);
    return sfx.on;
  },
};

const snd = storage('katanittes.sound');
if (snd === false) sfx.on = false;
