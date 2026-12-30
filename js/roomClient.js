// A six-character room runs on the server. The leader is a player with extra
// controls and receives the same private view as any other seat. Old invites
// and saves keep their original PeerJS transport.
import { App } from './app.js';
import { Net } from './net.js';
import { storage, toast } from './ui/dom.js';
import { publicLobbyOptions } from './lobbyOptions.js';
import { t, tx } from './i18n.js';

const SESSIONS = 'openhexes.serverRooms.v1';
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const CODE = /^[A-HJ-NP-Z2-9]{6}$/;
const PING_MS = 25000;
const TIMEOUT_MS = 15000;
const REPLY_MS = 5000;

function newCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(6)), b => ALPHABET[b % ALPHABET.length]).join('');
}

function endpoint(code) {
  const origin = globalThis.location?.origin;
  const server = origin === 'http://127.0.0.1:8000' || origin === 'http://localhost:8000'
    ? origin.replace('http:', 'ws:') : 'wss://openhexes.com';
  return server + '/api/rooms/v1/' + code;
}

// Only the hello frame carries the secret. Never include it in URLs, native
// snapshots, share links, lobby objects, match data or usage events.
function sessions() {
  const saved = storage(SESSIONS);
  return Array.isArray(saved) ? saved.filter(r => CODE.test(r?.code) && typeof r.token === 'string'
    && Number.isFinite(r.at) && Date.now() - r.at < 86400000) : [];
}

export function recentRoom() {
  const latest = sessions()[0];
  if (!latest) return null;
  const { code, name, leader, spectating, at } = latest;
  return { server: true, code, name, leader, spectating, at };
}

export function createRoomNet(code) {
  return code?.trim().length === 5 ? new Net() : new RoomClient();
}

export async function reopenRoom(session) {
  if (!session?.server) return Net.reopen();
  const room = App.net = new RoomClient();
  await room.join(session.code, session.name, { spectating: session.spectating });
  return room;
}

class RoomClient extends Net {
  server = true;
  onStatus = () => {};

  remember() {
    const { code, token, name, spectating } = this;
    const other = sessions().filter(r => r.code !== code || r.spectating !== spectating);
    const session = { code, token, name, spectating, leader: this.role === 'host', at: Date.now() };
    // Keep only the guest nickname for sign-out, never a copy of the account.
    if (this.accountSeat) session.accountSeat = true;
    storage(SESSIONS, [session, ...other.slice(0, 11)]);
    this.savedAt = session.at;
  }

  forget() {
    const saved = sessions().filter(r => r.token !== this.token);
    storage(SESSIONS, saved.length ? saved : null);
  }

  host(_code, identity = this.hostInfo) {
    this.creating = true;
    this.hostInfo = identity;
    return this.join(newCode(), identity.name, identity);
  }

  async join(code, name, kingdom = {}, onStatus = () => {}) {
    this.code = code.trim().toUpperCase();
    if (!CODE.test(this.code)) throw new Error(t('Enter a 5- or 6-character room code.'));
    this.spectating = kingdom.spectating === true;
    this.role = this.creating ? 'host' : 'client';
    this.kingdom = kingdom;
    this.name = name || this.hostInfo.name;
    this.onStatus = onStatus;
    const saved = !this.creating && sessions().find(r => r.code === this.code && r.spectating === this.spectating);
    this.accountSeat = !this.spectating && !!(App.accountName || saved?.accountSeat);
    if (this.accountSeat && saved?.name) this.name = saved.name;
    this.token = saved?.token ?? crypto.randomUUID();
    this.resume = !!saved;
    this.active = true;
    this.roomSequence = -1;
    this.wake = () => this.foreground();
    globalThis.document?.addEventListener?.('visibilitychange', this.wake);
    globalThis.window?.addEventListener?.('online', this.wake);
    globalThis.window?.addEventListener?.('pageshow', this.wake);
    return new Promise((resolve, reject) => {
      this.initial = { resolve, reject };
      this.connect();
    });
  }

  connect() {
    if (!this.active || this.socket) return;
    clearTimeout(this.retryTimer);
    let socket;
    try {
      socket = this.socket = new window.WebSocket(endpoint(this.code));
    } catch {
      this.lost();
      return;
    }
    this.watchTimer = setTimeout(() => this.lost(), TIMEOUT_MS);
    socket.onopen = () => {
      if (socket !== this.socket) return;
      const { token, resume, name, kingdom, spectating } = this;
      if (!spectating && App.accountName) this.accountSeat = true;
      this.write(JSON.stringify({
        type: 'hello', v: 1, seafaring: 1, discardTimer: 1, create: !!this.creating, token, resume, name: this.seatName ?? name,
        color: kingdom.color, flag: kingdom.flag, spectating,
      }));
    };
    socket.onmessage = ({ data }) => {
      if (socket !== this.socket) return;
      this.lastPing = Date.now();
      if (data === 'pong') return;
      let msg;
      try { msg = JSON.parse(data); } catch { return this.lost(); }
      this.onClientData(msg);
    };
    socket.onerror = socket.onclose = () => {
      if (this.socket === socket) this.lost();
    };
  }

  disconnect() {
    clearTimeout(this.watchTimer);
    clearTimeout(this.retryTimer);
    clearInterval(this.hb);
    clearInterval(this.voteTimer);
    const socket = this.socket;
    this.socket = null;
    this.synced = this.welcomed = false;
    this.pending = this.syncing = false;
    try { socket?.close(); } catch {}
  }

  lost() {
    this.disconnect();
    if (!this.active) return;
    if (this.initial) return this.stop(t('🔌 Connection closed.'));
    if (!this.reconnecting) {
      this.reconnecting = true;
      this.retries = 0;
      this.retryUntil = Date.now() + 600000;
      this.onStatus('reconnecting');
      App.onMeta?.();
      if (!App.state) App.onLobby?.();
      this.onChange();
    }
    if (globalThis.document?.hidden) return;
    if (Date.now() > this.retryUntil) return this.stop(t("🔌 Couldn't get back to the room"));
    const backoff = Math.min(10000, 500 * 2 ** this.retries++);
    this.retryTimer = setTimeout(() => this.connect(), backoff + Math.random() * 250);
  }

  foreground() {
    if (!this.active || globalThis.document?.hidden) return;
    if (this.synced && Date.now() - this.lastPing > 2 * PING_MS) this.lost();
    if (!this.socket) return this.connect();
    if (!this.synced || this.syncing || !this.send({ type: 'sync' })) return;
    // A suspended socket may have buffered states. Wait for the full
    // init + state pair before accepting a trade or move from this view.
    if (App.state) this.syncing = 'init';
    this.watchReply();
  }

  watchReply() {
    // A half-open socket can take several heartbeats to fail. Rejoin for
    // a fresh view instead of guessing whether the server applied the move.
    clearTimeout(this.watchTimer);
    this.watchTimer = setTimeout(() => this.lost(), REPLY_MS);
    App.onPending?.();
  }

  heartbeat() {
    if (Date.now() - this.lastPing > 2 * PING_MS) this.lost();
    else this.write('ping');
  }

  write(text) {
    try {
      if (this.socket?.readyState === 1) {
        this.socket.send(text);
        return true;
      }
    } catch {}
    this.lost();
    return false;
  }

  send(packet) {
    return this.synced && (!this.syncing || packet.type === 'bye') && this.write(JSON.stringify(packet));
  }

  get seatName() {
    if (this.spectating || App.accountName === undefined) return undefined;
    return App.accountName ?? (this.accountSeat ? this.name : undefined);
  }

  // A public seat label only. Authentication and seat ownership stay on
  // their existing channels. Older servers keep the original room name.
  syncSeatName() {
    const name = this.seatName;
    if (!name || App.net !== this) return;
    if (!this.accountSeat) {
      this.accountSeat = true;
      if (this.welcomed) this.remember();
    }
    if (!this.synced || this.syncing) return;
    const me = App.state ? App.state.players[App.mySeat] :
      [this.lobby.host, ...this.lobby.players].find(p => p.id === this.id);
    if (!me || me.retired || (App.state && me.kind !== 'human')) return;
    if (me.name === this.sentSeatName) this.sentSeatName = undefined;
    if (!this.seatNameSupported || this.pending || this.sentSeatName || me.name === name) return;
    if (this.send({ type:'seatName', name })) this.sentSeatName = name;
  }

  // A private device token is sent only to an authenticated, capable
  // server. It never goes into the hello, seat credentials or a match frame.
  syncTurnAlerts() {
    const value = App.turnAlerts;
    if (!this.turnAlertsSupported || this.spectating || value === undefined ||
        value === this.sentAlerts || !this.synced || this.syncing) return;
    if (this.send({ type:'turnAlerts', turnAlerts:value })) this.sentAlerts = value;
  }

  onClientData(msg) {
    if (!msg || !this.active || App.net !== this) return;
    if (msg.type === 'refused' || msg.type === 'kicked' || msg.type === 'closed') {
      if (this.creating && msg.reason === 'taken' && (this.attempts ?? 0) < 3) {
        this.disconnect();
        this.attempts = (this.attempts ?? 0) + 1;
        this.code = newCode();
        this.token = crypto.randomUUID();
        return this.connect();
      }
      if (msg.type !== 'refused' || msg.reason === 'missing') this.forget();
      const fallback = msg.type === 'kicked' ? t('👢 The host kicked you from the room.')
        : msg.type === 'closed' ? t('🚪 The host closed the room.') : t('🔌 Connection closed.');
      return this.stop(tx(msg.msg) || fallback);
    }
    if (msg.type === 'welcome') {
      if (msg.v !== 1 || msg.code !== this.code || this.welcomed) return this.stop(t('🔌 Connection closed.'));
      this.id = msg.id;
      this.welcomed = this.resume = true;
      this.turnAlertsSupported = msg.turnAlertsSupported === true;
      this.seatNameSupported = msg.seatNameSupported === true;
      this.sentSeatName = undefined;
      this.sentAlerts = undefined;
      this.role = msg.leader ? 'host' : 'client';
      this.remember();
      return;
    }
    if (!this.welcomed) return this.stop(tx(msg.msg) || t('🔌 Connection closed.'));
    const sequence = msg.lobby?.roomSequence ?? msg.roomSequence;
    if (sequence < this.roomSequence || msg.revision < this.revision) return;
    if (msg.type === 'state' && (!this.static || msg.matchId !== this.matchId)) return;
    if (msg.type === 'lobby' && App.state && sequence === this.roomSequence) return;
    const leader = this.role === 'host';
    if (typeof msg.leader === 'boolean') this.role = msg.leader ? 'host' : 'client';
    const allowed = msg.allowSpectators ?? msg.meta?.allowSpectators;
    if (typeof allowed === 'boolean') this.allowSpectators = allowed;
    if (leader !== (this.role === 'host') || Date.now() - this.savedAt > 60000) this.remember();
    const snapshot = msg.type === 'state' || msg.type === 'lobby';
    const first = snapshot && !this.synced;
    if (msg.type === 'init' && this.syncing) this.syncing = 'state';
    // A rejected command is followed by the current snapshot, which may
    // have the same revision. Keep controls locked until that frame arrives.
    if (msg.type === 'error' && this.pending && !this.syncing) this.syncing = 'state';
    if (snapshot) {
      // Presence-only broadcasts aren't acknowledgements. Bind the next
      // command to a revision only when its corresponding view is here.
      if (first || this.syncing === 'state' || msg.revision > this.revision) this.pending = false;
      if (this.syncing === 'state' || msg.type === 'lobby') this.syncing = false;
      this.revision = msg.revision;
      if (!this.pending && !this.syncing) clearTimeout(this.watchTimer);
      if (first) {
        this.hb = setInterval(() => this.heartbeat(), PING_MS);
        this.synced = true;
        this.reconnecting = false;
        this.initial?.resolve();
        this.initial = null;
      }
    }
    if (snapshot) this.supportsDiscardTimer = (msg.lobby?.discardTimer ?? msg.discardTimer) === 1;
    if (msg.type === 'lobby') this.receiveLobby(msg, first);
    if (msg.meta) this.countdown(msg.meta.vote, (msg.state ?? App.state)?.paused, msg.seat ?? App.mySeat);
    // Reuse the existing private state, timer, board and effects decoder. No
    // local game is created, even for the leader or when recovering a match.
    if (['init', 'state', 'meta', 'error', 'mark'].includes(msg.type)) super.onClientData(msg);
    if (snapshot) {
      this.syncSeatName();
      this.syncTurnAlerts();
    }
    if (first) this.onStatus('waiting');
  }

  // Display time locally between server events without waking an idle room.
  // Only the server resolves votes and decides when to resume play.
  countdown(vote, paused, seat) {
    clearInterval(this.voteTimer);
    if (paused || !vote?.left || !vote.voters.includes(seat)) return;
    const until = Date.now() + vote.left * 1000;
    this.voteTimer = setInterval(() => {
      vote.left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
      if (!vote.left) clearInterval(this.voteTimer);
      App.onMeta?.();
    }, 1000);
  }

  receiveLobby({ lobby, config }, first) {
    clearInterval(this.voteTimer);
    const creating = this.creating;
    this.creating = false;
    this.roomSequence = lobby.roomSequence;
    this.lobby = lobby;
    this.roomConfig = config;
    if (App.state || this.role !== 'host') this.hostSetup = null;
    this.matchId = this.receivedMatchId = null;
    this.static = this.config = this.flags = this.tiles = null;
    this.meta = { presence: {}, vote: null };
    this.guests = lobby.players.map(g => ({ ...g, connected: true }));
    this.spectators = (lobby.spectators || []).map(name => ({ name }));
    this.hostInfo = lobby.host;
    this.open = lobby.open;
    this.capacity = lobby.capacity;
    this.guestLimit = lobby.guestLimit;
    this.fillBots = lobby.fillBots;
    this.allowSpectators = lobby.allowSpectators;
    this.lobbyOptions = lobby.options;
    if (this.role === 'host' && !this.accountSeat && this.name !== lobby.host.name) {
      this.name = lobby.host.name;
      this.remember();
    }
    const full = lobby.guestLimit > 0 && this.guests.length >= lobby.guestLimit;
    if (full && !this.allJoined && this.role === 'host') this.onReady?.();
    this.allJoined = full;
    if (creating) return; // Creator enters setup with their chosen capacity.
    const host = this.role === 'host';
    if (App.state || first || (host && App.screen === 'online') || (!host && App.screen === 'lobby')) {
      this.lastConfig = null;
      App.enterLobby(config);
    } else if (host) this.onChange();
    else App.onLobby?.();
  }

  lobbyInfo() {
    const info = super.lobbyInfo();
    info.host = { ...this.hostInfo, id: this.id };
    info.players = this.guests.map(({ id, name, color, flag }) => ({ id, name, color, flag }));
    return info;
  }

  // Original v1 servers reject unfamiliar keys, even when set to false.
  // Omit the new defaults for Classic, but never downgrade a sailing board.
  serverConfig(config, starting = false) {
    if (config?.rules && !this.supportsDiscardTimer && 'discardTimerSeconds' in config.rules) {
      const rules = { ...config.rules };
      delete rules.discardTimerSeconds;
      config = { ...config, rules };
    }
    if (!config || this.lobby?.seafaring === 1) return config;
    if (config.modes.seafaring || config.modes.discovery) {
      if (starting || !this.warned) {
        toast(t('This server does not support Seafaring yet. Choose Classic or try again later.'), 'error', 6000);
      }
      this.warned = true;
      return null;
    }
    this.warned = false;
    const modes = { ...config.modes };
    delete modes.seafaring;
    delete modes.discovery;
    return { ...config, modes };
  }

  pushLobby(config) {
    if (this.role !== 'host' || App.state || !this.synced) return;
    config = this.serverConfig(config);
    // Keep the room size and host information in sync even if this server
    // cannot represent the map. Start remains blocked until a supported pick.
    if (config === null) config = undefined;
    if (config) this.lobbyOptions = publicLobbyOptions(config);
    const { capacity, open, guestLimit, allowSpectators, fillBots, hostInfo } = this;
    const autoMap = this.hostSetup?.shape === 'auto' || undefined;
    const payload = JSON.stringify({ type: 'configure', autoMap, capacity, open, guestLimit, allowSpectators, fillBots, hostInfo, config });
    if (this.lastConfig !== payload && this.write(payload)) this.lastConfig = payload;
  }

  startGame(config, template = config) {
    if (this.role !== 'host' || App.state || this.pending) return false;
    template = this.serverConfig(template, true);
    if (!template) return false;
    this.pending = this.send({ type: 'start', roomSequence: this.roomSequence, autoMap: this.hostSetup?.shape === 'auto' || undefined, config: template });
    if (this.pending) this.watchReply();
    return this.pending;
  }

  kick(id) { return this.role === 'host' && this.send({ type: 'kick', id }); }
  setSpectators(allowed) {
    if (this.role !== 'host' || !this.send({ type: 'spectators', allowed })) return false;
    this.allowSpectators = allowed;
    return true;
  }
  presence(seat) { return this.meta.presence?.[seat]; }
  currentVote() { return this.meta.vote; }

  sendPing(x, z) {
    if (!this.spectating) this.send({ type: 'mark', x, z, matchId: this.receivedMatchId });
  }

  sendVote(choice) {
    if (!this.spectating && this.meta.vote) this.send({ type: 'vote', choice, voteId: this.meta.vote.id });
  }

  // Never replay an action on reconnect. Every mutating command references
  // the exact snapshot which produced it, including host-only controls.
  command(type, params) {
    if (!this.receivedMatchId || this.receivedMatchId !== this.matchId || this.pending ||
        this.spectating || (type !== 'action' && this.role !== 'host')) return false;
    this.pending = this.send({ type, matchId: this.receivedMatchId, revision: this.revision, ...params });
    if (this.pending) this.watchReply();
    return this.pending;
  }

  sendAction(action) {
    // A sheet or tap can outlive the offer it was drawn for. Don't attach
    // a stale decision to a new revision, even within the same match.
    if (!App.state) return false;
    const { trade, paused, turn } = App.state;
    if (paused || (action.tradeId != null && action.tradeId !== trade?.id)) return false;
    if (action.counterId != null && action.counterId !== trade?.counters?.[action.with ?? App.mySeat]?.id) return false;
    if (action.type === 'bankTrade' && action.turn != null && action.turn !== turn) return false;
    return this.command('action', { action });
  }
  setPaused(paused) { return this.command('pause', { paused }); }
  setDiscardTimerSeconds(seconds) {
    return this.supportsDiscardTimer && this.command('discardTimer', { seconds });
  }

  setTurnTimerSeconds(seconds) { return this.command('timer', { seconds }); }
  returnToLobby() { return this.command('return'); }
  rematch() { return App.state?.phase === 'gameOver' && this.command('rematch'); }

  closeRoom() {
    if (this.role === 'host' && this.send({ type: 'close' })) this.forget();
    this.stop();
  }

  close() {
    if (this.send({ type: 'bye' }) && (!App.state || this.spectating || App.state.phase === 'gameOver')) this.forget();
    this.stop();
  }

  stop(error) {
    this.active = false;
    this.disconnect();
    globalThis.document?.removeEventListener?.('visibilitychange', this.wake);
    globalThis.window?.removeEventListener?.('online', this.wake);
    globalThis.window?.removeEventListener?.('pageshow', this.wake);
    if (this.initial) {
      this.initial.reject(new Error(error || t('🔌 Connection closed.')));
      this.initial = null;
    } else if (error && App.net === this) {
      App.net = null;
      App.leaveGame();
      toast(error, 'error', 6000);
    }
  }
}
