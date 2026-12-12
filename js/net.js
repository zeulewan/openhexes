// Online play over WebRTC (PeerJS public broker). The host runs the rules engine
// and the bots; guests only send actions and receive the authoritative state.
//
// Robustness:
//  - every device has a persistent token, so a player who loses signal gets their
//    seat back when they reconnect (guests retry automatically for 10 minutes);
//  - when someone stays disconnected the table votes: wait, replace with a bot or
//    retire them (a bot seat is handed back if the player returns);
//  - the host autosaves the session and can reopen the room with the same code.
import { App } from './app.js';
import { applyAction, createGame, pendingActors, playerHandSize, setupFits, victoryCards, victoryPoints, viewFor } from './engine/game.js';
import { toast, storage } from './ui/dom.js';
import { t, tk, tx } from './i18n.js';

const PREFIX = 'kchx-v2-';
export const HOST_SESSION = 'katanittes.hostSession';
export const GUEST_SESSION = 'katanittes.guestSession';
export function recentSession(key) {
  const session = storage(key);
  const maxHours = key === HOST_SESSION ? 24 : 6;
  if (!session?.code || !Number.isFinite(session.at) || (key === HOST_SESSION && !session.state)) return null;
  return Date.now() - session.at < maxHours * 3600e3 ? session : null;
}

const TOKEN_KEY = 'katanittes.token';
const GRACE_MS = 12000; // time to come back before the table votes
const PING_MS = 3000, DEAD_MS = 10000; // heartbeat: abrupt signal loss is noticed in ~10s
const VOTE_MS = 45000;
const WAIT_MS = 60000; // a "wait" result gives this much extra time
const ADMIN = new Set(['retirePlayer', 'setController']);
let peerLib = null;

// TURN relay for friends whose network blocks direct P2P (CGNAT, mobile data, campus wifi).
// PeerJS's bundled TURN hosts no longer resolve, so without our own relay those players can't join.
// Free key: dashboard.metered.ca → TURN Server → create app → API key.
const METERED_APP = ''; // "<app>" in <app>.metered.live
const METERED_KEY = '';
const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
let iceList = null;
function peerOptions() {
  iceList ||= (async () => {
    if (!METERED_APP || !METERED_KEY) return STUN;
    try {
      const r = await fetch(`https://${METERED_APP}.metered.live/api/v1/turn/credentials?apiKey=${METERED_KEY}`);
      const turn = await r.json();
      if (!r.ok || !Array.isArray(turn)) throw new Error('TURN ' + r.status);
      return [...STUN, ...turn];
    } catch (e) {
      console.warn('Sin TURN, solo P2P directo:', e);
      iceList = null;
      return STUN;
    }
  })();
  return iceList.then(iceServers => ({ config: { iceServers } }));
}

export function myToken() {
  let t = storage(TOKEN_KEY);
  if (!t) {
    t = Array.from(crypto.getRandomValues(new Uint8Array(12)), b => b.toString(16).padStart(2, '0')).join('');
    storage(TOKEN_KEY, t);
  }
  return t;
}

function loadPeer() {
  if (peerLib) return peerLib;
  peerLib = new Promise((res, rej) => {
    if (window.Peer) return res(window.Peer);
    const sc = document.createElement('script');
    sc.src = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
    sc.onload = () => res(window.Peer);
    sc.onerror = () => {
      peerLib = null;
      rej(new Error(t("Couldn't load PeerJS")));
    };
    document.head.append(sc);
  });
  return peerLib;
}

const makeCode = () => Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// Geometry is constant within a match. Hidden terrain and pieces are projected per seat.
const STATIC_KEYS = ['vertices', 'edges', 'sea', 'ports', 'bounds'];
function staticBoard(st) {
  const b = {};
  for (const k of STATIC_KEYS) b[k] = st.board[k];
  return b;
}

function publicEvent(event) {
  if (!event) return null;
  const { id, name, icon, res, pid } = event;
  return { id, name, icon, res, pid };
}

function guestEffects(st, view, seat) {
  const fx = [];
  for (const effect of st.fx) {
    const { kind, pid, at } = effect;
    const mine = pid === seat;
    switch (kind) {
      case 'build':
        if (mine || (!effect.hidden && (effect.what === 'road' ? view.roads[at] !== undefined : view.buildings[at]))) fx.push(effect);
        break;
      case 'devBought':
      case 'blocked':
      case 'relocated':
        if (mine) fx.push(effect);
        break;
      case 'discard':
        fx.push(mine ? effect : { kind, pid, count: Object.values(effect.res).reduce((sum, n) => sum + n, 0) });
        break;
      case 'fromBank':
        fx.push(mine ? effect : { kind, pid, count: effect.res.length });
        break;
      case 'steal': {
        const { from, to, res } = effect;
        fx.push(from === seat || to === seat ? { kind, from, to, res } : { kind, from, to });
        break;
      }
      case 'trade':
        if (effect.a === seat || effect.b === seat) fx.push(effect);
        break;
      case 'gain':
        if (mine || !st.config.modes.fog) fx.push(effect);
        break;
      case 'revealTile':
        if (view.board.tiles[effect.tile]?.numRevealed) fx.push(effect);
        break;
      case 'blindReveal':
        fx.push({ kind, placements: effect.placements.map(({ ok }) => ({ ok })) });
        break;
      case 'robber':
        fx.push({ kind });
        break;
      case 'event':
        fx.push({ kind, event: publicEvent(effect.event) });
        break;
      case 'dice': case 'chaos': case 'award': case 'bankTrade': case 'monopoly':
      case 'win': case 'flipAll': case 'controller': case 'retired':
        fx.push(effect);
        break;
    }
  }
  return fx;
}

function guestState(st, seat) {
  const view = viewFor(st, seat);
  const { setup, trade } = st;
  const gameOver = st.phase === 'gameOver';
  const robber = view.board.robber;
  const robberHidden = view.board.robberHidden || (robber >= 0 && !view.board.tiles[robber]?.numRevealed);
  return {
    board: {
      tiles: view.board.tiles.map(tile => ({
        ...tile, res: tile.revealed ? tile.res : null, num: tile.numRevealed ? tile.num : null,
      })),
      robber: robberHidden ? -1 : robber,
      robberHidden,
    },
    players: st.players.map(p => {
      const { id, name, color, kind, level, remote, retired, knights, roadLen, roadsLeft, settlementsLeft, citiesLeft } = p;
      return {
        id, name, color, kind, level, remote, retired, knights, roadLen, roadsLeft, settlementsLeft, citiesLeft,
        publicPoints: victoryPoints(st, id, false), handCount: playerHandSize(p), devCount: p.dev.length,
        ...(id === seat ? { res: p.res, dev: p.dev } : {}),
        ...(id !== seat && gameOver ? { victoryCardCount: victoryCards(p) } : {}),
        ...(gameOver ? { stats: p.stats } : {}),
      };
    }),
    buildings: view.buildings, roads: view.roads, vision: view.vision,
    blind: st.blind.filter(entry => entry.pid === seat),
    setup: {
      idx: setup.idx, step: setup.step, fixing: setup.fixing, blindActive: setup.blindActive, lastRound: setup.lastRound,
      queue: setup.queue.map(({ pid, round, roadOnly, vid }) => ({ pid, round, roadOnly, ...(pid === seat ? { vid } : {}) })),
      lastVid: st.current === seat || (!setup.blindActive && view.buildings[setup.lastVid]) ? setup.lastVid : null,
    },
    // Two cards is enough to choose every legal bank or Year of Plenty action.
    // Exact stock would expose the opponent's hand by subtraction in a two-seat game.
    bank: Object.fromEntries(Object.entries(st.bank).map(([res, count]) => [res, Math.min(2, count)])),
    devRemaining: st.devDeck.length, devPlayed: st.devPlayed, freeRoads: st.freeRoads,
    phase: st.phase, current: st.current, round: st.round, turn: st.turn, dice: st.dice,
    pendingDiscards: st.pendingDiscards, activeSeats: pendingActors(st),
    trade: trade && (trade.from === seat || trade.to.includes(seat)) ? trade : null,
    longestRoad: st.longestRoad, largestArmy: st.largestArmy, event: publicEvent(st.event), winner: st.winner,
    log: st.log.filter(entry => !st.config.modes.fog || !String(entry.msg).startsWith('📦 ')).slice(-40),
    rollLog: st.rollLog, stats: st.stats, actions: st.actions, fx: guestEffects(st, view, seat),
  };
}

export class Net {
  constructor() {
    this.active = false;
    this.role = null;
    this.peer = null;
    this.code = null;
    this.guests = []; // host: {token, name, flag, color, conn, seat, connected, replaced}
    this.vote = null; // host: {id, seat, name, votes, voters, deadline}
    this.meta = { presence: {}, vote: null }; // what clients see
    this.conn = null;
    this.onChange = () => {};
    this.timers = new Map();
    // room settings (host) / what the waiting room shows (guest)
    this.capacity = 4;
    this.open = true;
    this.lobbyTurnTimerSeconds = 0;
    this.hostInfo = { name: t('Host'), flag: null, color: '#e53935' };
    this.lobby = null;
  }

  // ---------- room management (host) ----------
  setRoom({ capacity, open, hostInfo } = {}) {
    if (capacity) this.capacity = Math.max(2, Math.min(8, capacity));
    if (open != null) this.open = open;
    if (hostInfo) this.hostInfo = hostInfo;
    this.pushLobby();
    this.onChange();
  }

  lobbyInfo() {
    return {
      code: this.code, capacity: this.capacity, open: this.open, host: this.hostInfo,
      turnTimerSeconds: this.lobbyTurnTimerSeconds,
      players: this.guests.filter(g => g.connected).map(g => ({ name: g.name, flag: g.flag, color: g.color })),
    };
  }

  pushLobby() {
    if (this.role !== 'host' || (App.state && App.state.phase !== 'gameOver')) return;
    const info = this.lobbyInfo();
    for (const g of this.guests) if (g.conn && g.conn.open) g.conn.send({ type: 'lobby', lobby: info });
  }

  kick(token) {
    const g = this.guests.find(x => x.token === token);
    if (!g) return;
    try {
      g.conn && g.conn.send({ type: 'kicked' });
    } catch {}
    setTimeout(() => {
      try {
        g.conn && g.conn.close();
      } catch {}
    }, 150);
    this.guests = this.guests.filter(x => x !== g);
    toast(t('👢 {name} was kicked from the room', { name: g.name }));
    this.pushLobby();
    this.onChange();
  }

  closeRoom() {
    for (const g of this.guests)
      try {
        g.conn && g.conn.open && g.conn.send({ type: 'closed' });
      } catch {}
    storage(HOST_SESSION, null);
    this.close();
  }

  // ================= HOST =================
  async host(code) {
    const Peer = await loadPeer();
    const opts = await peerOptions();
    this.role = 'host';
    this.active = true;
    const reopening = !!code;
    for (let attempt = 0; attempt < (reopening ? 25 : 4); attempt++) {
      const c = code || makeCode();
      try {
        await new Promise((res, rej) => {
          const p = new Peer(PREFIX + c, opts);
          p.on('open', () => {
            this.peer = p;
            this.code = c;
            res();
          });
          p.on('error', e => {
            if (!this.peer) {
              p.destroy();
              rej(e);
            } else if (e.type !== 'peer-unavailable') toast(t('Network: {type}', { type: e.type }), 'error');
          });
        });
        break;
      } catch (e) {
        // the broker keeps a dropped id for a little while: wait and retry the same code
        if (reopening && e.type === 'unavailable-id') {
          await sleep(3000);
          continue;
        }
        if (attempt >= (reopening ? 24 : 3)) throw e;
      }
    }
    if (!this.peer) throw new Error(t("Couldn't open the room"));
    clearInterval(this.hb);
    this.hb = setInterval(() => {
      const now = Date.now();
      for (const g of this.guests) {
        if (!g.conn) continue;
        if (g.connected && now - (g.lastPong || now) > DEAD_MS) {
          const c = g.conn;
          try {
            c.close();
          } catch {}
          this.lost(c);
          continue;
        }
        if (g.conn.open) g.conn.send({ type: 'ping', t: now });
      }
    }, PING_MS);
    this.peer.on('connection', conn => {
      conn.on('data', msg => this.onHostData(conn, msg));
      conn.on('close', () => this.lost(conn));
      conn.on('error', () => this.lost(conn));
    });
    this.peer.on('disconnected', () => {
      // lost the broker (not the guests): try to get the id back
      if (this.active) setTimeout(() => this.peer && !this.peer.destroyed && this.peer.reconnect(), 2000);
    });
    this.onChange();
    return this.code;
  }

  guestBySeat(seat) {
    return this.guests.find(g => g.seat === seat);
  }

  onHostData(conn, msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'hello') return this.hello(conn, msg);
    const g = this.guests.find(x => x.conn === conn);
    if (!g) return;
    g.lastPong = Date.now();
    if (msg.type === 'pong') return;
    if (msg.type === 'action') {
      const st = App.state;
      if (g.seat == null || !st) return;
      const a = msg.action;
      if (!a || ADMIN.has(a.type) || a.pid !== g.seat) return conn.send({ type: 'error', msg: tk("That action isn't yours.") });
      if (msg.matchId != null && msg.matchId !== this.matchId) return conn.send({ type: 'error', msg: tk('The match has changed. Try again.') });
      if (st.players[g.seat].retired) return conn.send({ type: 'error', msg: tk('You were removed from the game.') });
      // The same player can start a second setup placement immediately after the first clock ends.
      if (msg.turnScope != null && msg.turnScope !== st.turnClock?.scope) {
        return conn.send({ type: 'error', msg: tk('The turn timer ran out.') });
      }
      if (App.expireTurnTimer()) return conn.send({ type: 'error', msg: tk('The turn timer ran out.') });
      const r = applyAction(st, a);
      if (!r.ok) conn.send({ type: 'error', msg: r.error });
      else App.changed();
    } else if (msg.type === 'mark') {
      if (g.seat == null || !App.state) return;
      const now = Date.now();
      g.pings = (g.pings || []).filter(t => now - t < 3000);
      if (g.pings.length >= 6) return;
      g.pings.push(now);
      App.ping(g.seat, +msg.x, +msg.z);
    } else if (msg.type === 'vote') this.castVote(g.seat, msg.choice, msg.voteId);
    else if (msg.type === 'bye') {
      g.leaving = true;
      try {
        conn.close();
      } catch {}
      this.lost(conn, true);
    }
  }

  hello(conn, msg) {
    const token = String(msg.token || '').slice(0, 40);
    const name = String(msg.name || t('Friend')).slice(0, 16);
    let g = token && this.guests.find(x => x.token === token);
    const inGame = App.state && App.state.phase !== 'gameOver';
    if (g) {
      // same device coming back: re-attach to its seat
      if (g.conn && g.conn !== conn) {
        try {
          g.conn.close();
        } catch {}
      }
      g.conn = conn;
      g.connected = true;
      g.lastPong = Date.now();
      g.sentStatic = false;
      g.leaving = false;
      if (!inGame) Object.assign(g, { name, flag: msg.flag || g.flag, color: msg.color || g.color });
      toast(inGame ? t('🟢 {name} came back to the room', { name: g.name }) : t('🟢 {name} joined the room', { name: g.name }), 'good');
      this.cancelVote(g.seat);
      clearTimeout(this.timers.get(g.seat));
      if (inGame && g.seat != null) {
        const p = App.state.players[g.seat];
        if (p.retired) conn.send({ type: 'error', msg: tk('The table voted to remove you from this game. You can watch.') });
        else if (p.kind === 'bot' && g.replaced) {
          g.replaced = false;
          applyAction(App.state, { type: 'setController', pid: g.seat, kind: 'human' });
        }
      }
    } else {
      // someone new was turned away: tell the guest why, and tell the host so they can make room
      const refuse = (why, text) => {
        conn.send({ type: 'refused', msg: text });
        if (this.onRefused) this.onRefused(why, name);
        else toast(t('🚪 {name} tried to join: {why}', { name, why: text }), 'error', 6000);
      };
      if (inGame) return refuse('started', tk('The game has already started.'));
      if (!this.open) return refuse('closed', tk("🔒 The room is closed: the host isn't accepting more players."));
      if (this.guests.filter(x => x.connected).length >= (this.guestLimit ?? this.capacity - 1)) return refuse('full', { t: tk('The room is full ({n} players).'), p: { n: this.capacity } });
      g = { token, name, flag: msg.flag || null, color: msg.color || null, conn, seat: null, connected: true, lastPong: Date.now() };
      this.guests.push(g);
      toast(t('🟢 {name} joined the room', { name }), 'good');
    }
    conn.send({ type: 'welcome', code: this.code });
    if (App.state && g.seat != null) App.changed();
    else {
      this.pushMeta();
      this.pushLobby();
    }
    this.onChange();
  }

  lost(conn, now = false) {
    const g = this.guests.find(x => x.conn === conn);
    if (!g) return;
    g.conn = null;
    g.connected = false;
    const inGame = App.state && App.state.phase !== 'gameOver';
    if (!inGame) {
      if (g.seat == null) this.guests = this.guests.filter(x => x !== g);
      toast(t('🔌 {name} left the room', { name: g.name }), 'error');
      this.pushLobby();
    } else {
      toast(t('🔌 {name} disconnected', { name: g.name }), 'error');
      const p = App.state.players[g.seat];
      if (p && !p.retired && p.kind === 'human') this.timers.set(g.seat, setTimeout(() => this.startVote(g.seat), now ? 0 : GRACE_MS));
    }
    this.pushMeta();
    this.onChange();
  }

  // ---------- votes ----------
  voters() {
    const st = App.state;
    const seats = [0, ...this.guests.filter(g => g.connected && g.seat != null).map(g => g.seat)];
    return seats.filter(s => st.players[s] && !st.players[s].retired && st.players[s].kind === 'human');
  }

  startVote(seat) {
    const g = this.guestBySeat(seat);
    const st = App.state;
    if (!g || g.connected || !st || st.phase === 'gameOver' || st.players[seat].retired || st.players[seat].kind !== 'human') return;
    if (this.vote && this.vote.seat === seat) return;
    if (this.vote) {
      // one vote at a time: queue this one
      this.timers.set(seat, setTimeout(() => this.startVote(seat), 3000));
      return;
    }
    const voters = this.voters().filter(s => s !== seat);
    this.vote = { id: Math.random().toString(36).slice(2, 8), seat, name: st.players[seat].name, votes: {}, voters, deadline: Date.now() + VOTE_MS };
    this.voteTimer = setInterval(() => this.checkVote(), 1000);
    this.pushMeta();
  }

  castVote(seat, choice, voteId) {
    const v = this.vote;
    if (!v || (voteId && voteId !== v.id) || !v.voters.includes(seat) || !['wait', 'bot', 'remove'].includes(choice)) return;
    v.votes[seat] = choice;
    this.pushMeta();
    this.checkVote();
  }

  checkVote() {
    const v = this.vote;
    if (!v) return;
    const g = this.guestBySeat(v.seat);
    if (g && g.connected) return this.cancelVote(v.seat);
    v.voters = v.voters.filter(s => this.voters().includes(s));
    const tally = { wait: 0, bot: 0, remove: 0 };
    for (const s of v.voters) if (v.votes[s]) tally[v.votes[s]]++;
    const need = Math.floor(v.voters.length / 2) + 1;
    const decided = Object.entries(tally).find(([, n]) => n >= need);
    const allIn = v.voters.every(s => v.votes[s]);
    if (!decided && !allIn && Date.now() < v.deadline) return this.pushMeta();
    let result = decided ? decided[0] : null;
    if (!result) {
      const max = Math.max(...Object.values(tally));
      const top = Object.keys(tally).filter(k => tally[k] === max);
      result = max === 0 || top.length > 1 ? 'bot' : top[0];
    }
    this.finishVote(result);
  }

  finishVote(result) {
    const v = this.vote;
    clearInterval(this.voteTimer);
    this.vote = null;
    const st = App.state;
    const g = this.guestBySeat(v.seat);
    const name = v.name;
    const said = { wait: t('🗳️ The table decided to ⏳ wait ({name})', { name }), bot: t('🗳️ The table decided 🤖 a bot plays ({name})', { name }), remove: t('🗳️ The table decided to 🚪 remove them ({name})', { name }) }[result];
    toast(said, 'good', 4000);
    if (result === 'remove') {
      const r = applyAction(st, { type: 'retirePlayer', pid: v.seat });
      if (!r.ok) result = 'bot';
    }
    if (result === 'bot') {
      applyAction(st, { type: 'setController', pid: v.seat, kind: 'bot' });
      if (g) g.replaced = true;
    }
    if (result === 'wait') this.timers.set(v.seat, setTimeout(() => this.startVote(v.seat), WAIT_MS));
    st.fx = [];
    App.changed();
  }

  cancelVote(seat) {
    if (!this.vote || this.vote.seat !== seat) return;
    clearInterval(this.voteTimer);
    this.vote = null;
    this.pushMeta();
  }

  // ---------- state ----------
  metaFor() {
    const presence = { 0: true };
    for (const g of this.guests) if (g.seat != null) presence[g.seat] = g.connected;
    const v = this.vote;
    return { presence, vote: v && { id: v.id, seat: v.seat, name: v.name, votes: v.votes, voters: v.voters, left: Math.max(0, Math.round((v.deadline - Date.now()) / 1000)) } };
  }

  pushMeta() {
    this.meta = this.metaFor();
    for (const g of this.guests) if (g.conn && g.conn.open) g.conn.send({ type: 'meta', meta: this.meta });
    if (App.onMeta) App.onMeta();
  }

  startGame(config) {
    config = structuredClone(config);
    // connected guests take the online seats, in order, with their own name/flag/colour
    const free = this.guests.filter(g => g.connected && g.seat == null);
    // A room edit must never silently strand an already connected guest in the lobby.
    if (free.length > config.players.filter(p => p.kind === 'remote').length) return false;
    const seats = [];
    const used = new Set(config.players.filter(p => p.kind !== 'remote').map(p => p.color));
    const palette = ['#e53935', '#1e88e5', '#ff9800', '#f5f5f5', '#43a047', '#8e24aa', '#00acc1', '#795548', '#fdd835', '#ec407a'];
    config.players.forEach((p, i) => {
      if (p.kind !== 'remote') return;
      const g = free.shift();
      if (!g) return;
      seats.push({ guest: g, index: i });
      p.name = g.name;
      p.kind = 'human';
      p.remote = true;
      if (g.flag) p.flag = g.flag;
      let color = g.color || p.color;
      if (used.has(color)) color = palette.find(c => !used.has(c)) || color;
      used.add(color);
      p.color = color;
    });
    // a friend left right before the start: a bot takes the empty online seat
    config.players.forEach(p => {
      if (p.kind === 'remote') {
        p.kind = 'bot';
        p.level = 'normal';
      }
    });
    const state = createGame(config);
    if (!setupFits(state)) return App.setupSpaceError();
    for (const { guest, index } of seats) guest.seat = index;
    this.guests = this.guests.filter(g => g.seat != null);
    App.mySeat = 0;
    App.config = state.config;
    App.state = state;
    App.go('game');
    App.changed();
    return true;
  }

  broadcastState(st) {
    if (this.hostMatch !== st) {
      if (this.hostMatch) {
        clearInterval(this.voteTimer);
        this.vote = null;
        for (const timer of this.timers.values()) clearTimeout(timer);
        this.timers.clear();
        for (const g of this.guests) {
          g.replaced = false;
          if (!g.connected && g.seat != null) this.timers.set(g.seat, setTimeout(() => this.startVote(g.seat), GRACE_MS));
        }
      }
      this.hostMatch = st;
      this.matchId = crypto.randomUUID();
    }
    this.meta = this.metaFor();
    const { turnClock } = st;
    const turnTimeLeft = turnClock ? Math.max(0, turnClock.deadline - Date.now()) : null;
    const turnScope = turnClock?.scope ?? null;
    const turnTimerSeconds = App.turnTimerSeconds();
    for (const g of this.guests) {
      if (!g.conn?.open || g.seat == null) continue;
      if (!g.sentStatic || g.matchId !== this.matchId) {
        const { rules, modes } = st.config;
        g.conn.send({ type: 'init', matchId: this.matchId, board: staticBoard(st), config: { rules, modes }, flags: st.players.map(p => p.flag || null) });
        g.sentStatic = true;
        g.matchId = this.matchId;
        g.tilesJson = null;
      }
      const state = guestState(st, g.seat);
      const tilesJson = JSON.stringify(state.board.tiles);
      if (g.tilesJson === tilesJson) delete state.board.tiles;
      g.tilesJson = tilesJson;
      g.conn.send({ type: 'state', matchId: this.matchId, state, turnTimerSeconds, turnTimeLeft, turnScope, seat: g.seat, meta: this.meta });
    }
    // autosave so the host can reopen the room after a crash / refresh
    this.saveMatch(st);
  }

  saveMatch(st) {
    return App.trackSave(storage(HOST_SESSION, st.phase === 'gameOver' ? null : {
      code: this.code, state: st, guests: this.guests.map(({ token, name, flag, color, seat, replaced }) => ({ token, name, flag, color, seat, replaced })), at: Date.now(),
    }));
  }

  static async reopen() {
    const s = storage(HOST_SESSION);
    if (!s) throw new Error(t('No saved room'));
    const net = new Net();
    App.net = net;
    await net.host(s.code);
    net.guests = s.guests.map(g => ({ ...g, conn: null, connected: false }));
    App.mySeat = 0;
    delete s.state.turnClock;
    App.state = s.state;
    App.config = s.state.config;
    App.go('game');
    App.changed();
    // anyone who does not come back gets the usual grace period + vote
    for (const g of net.guests) {
      const p = s.state.players[g.seat];
      if (p && !p.retired && p.kind === 'human') net.timers.set(g.seat, setTimeout(() => net.startVote(g.seat), GRACE_MS * 2));
    }
    return net;
  }

  // ================= GUEST =================
  async join(code, name, kingdom, onStatus) {
    this.role = 'client';
    this.active = true;
    this.code = code.toUpperCase().trim();
    this.name = name;
    this.kingdom = kingdom || {};
    this.onStatus = onStatus || (() => {});
    try {
      await this.connect(true);
    } catch (error) {
      this.close();
      throw error;
    }
  }

  async connect(first) {
    const Peer = await loadPeer();
    const opts = await peerOptions();
    if (!this.active) return;
    if (!this.peer || this.peer.destroyed) {
      await new Promise((res, rej) => {
        const p = new Peer(opts);
        this.peer = p;
        p.on('open', res);
        p.on('error', e => {
          if (e.type === 'peer-unavailable') {
            if (first && !this.everConnected) rej(new Error(t("There's no room with that code")));
          } else if (!this.everConnected && first) rej(new Error(t('Network error: {type}', { type: e.type })));
        });
        p.on('disconnected', () => this.active && !p.destroyed && setTimeout(() => p.reconnect(), 1500));
      });
    }
    return new Promise((res, rej) => {
      if (!this.active) return res();
      const c = this.peer.connect(PREFIX + this.code, { reliable: true });
      const timer = setTimeout(() => {
        if (!this.active) return res();
        if (first && !this.everConnected) rej(new Error(t("The room exists but we couldn't connect: your network blocks direct connections. Try another wifi or mobile data.")));
        else {
          try {
            c.close();
          } catch {}
          this.retry();
        }
        res();
      }, 12000);
      c.on('open', () => {
        clearTimeout(timer);
        if (!this.active) return c.close();
        this.conn = c;
        this.everConnected = true;
        this.reconnecting = false;
        this.lastPing = Date.now();
        clearInterval(this.hb);
        this.hb = setInterval(() => {
          // the host vanished without closing the channel (crash / signal loss)
          if (this.active && this.conn === c && !this.reconnecting && Date.now() - this.lastPing > DEAD_MS) {
            try {
              c.close();
            } catch {}
            this.retry();
          }
        }, PING_MS);
        c.send({ type: 'hello', name: this.name, token: myToken(), flag: this.kingdom.flag, color: this.kingdom.color });
        this.onStatus('connected');
        if (App.onMeta) App.onMeta();
        res();
      });
      c.on('data', msg => { if (this.active && this.conn === c) this.onClientData(msg); });
      c.on('close', () => {
        if (!this.active || this.conn !== c) return;
        this.retry();
      });
    });
  }

  retry() {
    if (!this.active) return;
    if (!this.reconnecting) {
      this.reconnecting = true;
      this.retryUntil = Date.now() + 10 * 60000;
      if (App.screen !== 'game') toast(t('📡 Connection lost. Reconnecting...'), 'info', 4000);
      this.onStatus('reconnecting');
      if (App.onMeta) App.onMeta();
    }
    if (Date.now() > this.retryUntil) {
      this.reconnecting = false;
      this.onStatus('closed');
      toast(t("🔌 Couldn't get back to the room"), 'error', 6000);
      if (App.net === this) App.leaveGame();
      else this.close();
      return;
    }
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.connect(false).catch(() => this.retry()), 3000);
  }

  onClientData(msg) {
    if (!msg || typeof msg !== 'object') return;
    this.lastPing = Date.now();
    if (msg.type === 'ping') {
      if (this.conn && this.conn.open) this.conn.send({ type: 'pong' });
      return;
    }
    if (msg.type === 'welcome') {
      storage(GUEST_SESSION, { code: this.code, name: this.name, at: Date.now() });
      this.onStatus('waiting');
    } else if (msg.type === 'lobby') {
      this.lobby = msg.lobby;
      if (App.onLobby) App.onLobby();
    } else if (msg.type === 'refused' || msg.type === 'kicked' || msg.type === 'closed') {
      const text = msg.type === 'refused' ? tx(msg.msg) : msg.type === 'kicked' ? t('👢 The host kicked you from the room.') : t('🚪 The host closed the room.');
      toast(text, 'error', 6000);
      if (storage(GUEST_SESSION)?.code === this.code) storage(GUEST_SESSION, null);
      this.close();
      if (App.net === this) App.net = null;
      if (App.screen === 'game') App.leaveGame();
      else App.go('online');
    } else if (msg.type === 'error') toast(tx(msg.msg), 'error', 5000);
    else if (msg.type === 'init') {
      this.matchId = msg.matchId;
      this.static = msg.board;
      this.config = msg.config;
      this.flags = msg.flags || [];
      this.tiles = null;
    }
    else if (msg.type === 'mark') {
      if (App.onPing && Number.isFinite(msg.x) && Number.isFinite(msg.z)) App.onPing(msg.seat, msg.x, msg.z);
    } else if (msg.type === 'meta') {
      this.meta = msg.meta;
      if (App.onMeta) App.onMeta();
    } else if (msg.type === 'state') {
      if (!this.static || msg.matchId !== this.matchId) return;
      const st = msg.state;
      if (st.board.tiles) this.tiles = st.board.tiles;
      else if (this.tiles) st.board.tiles = this.tiles;
      else return;
      if (msg.turnTimerSeconds != null && this.config.rules.turnTimerSeconds !== msg.turnTimerSeconds) {
        this.config = { ...this.config, rules: { ...this.config.rules, turnTimerSeconds: msg.turnTimerSeconds } };
      }
      if (Number.isFinite(msg.turnTimeLeft)) {
        st.turnClock = { scope: msg.turnScope, deadline: Date.now() + Math.max(0, msg.turnTimeLeft) };
      }
      st.config = this.config;
      st.viewerSeat = msg.seat;
      st.players.forEach((p, i) => (p.flag = (this.flags || [])[i] || null));
      st.board = { ...this.static, ...st.board };
      this.meta = msg.meta || this.meta;
      App.mySeat = msg.seat;
      App.state = st;
      App.config = st.config;
      const newMatch = this.receivedMatchId !== this.matchId;
      this.receivedMatchId = this.matchId;
      if (App.screen !== 'game' || newMatch) App.go('game');
      App.changed();
    }
  }

  sendPing(x, z) {
    if (this.conn && this.conn.open) this.conn.send({ type: 'mark', x, z });
  }

  relayPing(seat, x, z) {
    for (const g of this.guests) if (g.conn && g.conn.open) g.conn.send({ type: 'mark', seat, x, z });
  }

  sendAction(a) {
    if (!this.reconnecting && this.conn?.open) {
      const turnScope = App.state?.turnClock?.scope ?? null;
      this.conn.send({ type: 'action', action: a, turnScope, matchId: this.receivedMatchId });
      return true;
    }
    toast(t('No connection to the host: reconnecting...'), 'error');
    return false;
  }

  // ================= both =================
  sendVote(choice) {
    const v = this.meta.vote || (this.vote && this.metaFor().vote);
    if (!v) return;
    if (this.role === 'host') this.castVote(App.mySeat, choice, v.id);
    else if (this.conn && this.conn.open) this.conn.send({ type: 'vote', choice, voteId: v.id });
  }

  presence(seat) {
    const m = this.role === 'host' ? this.metaFor() : this.meta;
    return m.presence ? m.presence[seat] : undefined;
  }

  currentVote() {
    return this.role === 'host' ? this.metaFor().vote : this.meta.vote;
  }

  close() {
    this.active = false;
    clearTimeout(this.retryTimer);
    clearInterval(this.voteTimer);
    clearInterval(this.hb);
    for (const t of this.timers.values()) clearTimeout(t);
    try {
      if (this.role === 'client' && this.conn && this.conn.open) this.conn.send({ type: 'bye' });
    } catch {}
    setTimeout(() => {
      try {
        this.peer && this.peer.destroy();
      } catch {}
    }, 150);
  }
}
