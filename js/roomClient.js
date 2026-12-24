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
      this.write(JSON.stringify({
        type: 'hello', v: 1, seafaring: 1, create: !!this.creating, token, resume, name,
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
    if (!this.socket) this.connect();
    else if (this.synced) this.send({ type: 'sync' });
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
    return this.synced && this.write(JSON.stringify(packet));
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
    if (Number.isInteger(msg.revision)) this.revision = msg.revision;
    if (leader !== (this.role === 'host') || Date.now() - this.savedAt > 60000) this.remember();
    const first = !this.synced;
    if (msg.type === 'state' || msg.type === 'lobby') {
      if (first) {
        clearTimeout(this.watchTimer);
        this.hb = setInterval(() => this.heartbeat(), PING_MS);
        this.synced = true;
        this.reconnecting = false;
        this.onStatus('waiting');
        this.initial?.resolve();
        this.initial = null;
      }
      this.pending = false;
    }
    if (msg.type === 'lobby') return this.receiveLobby(msg, first);
    if (msg.meta) this.countdown(msg.meta.vote, (msg.state ?? App.state)?.paused, msg.seat ?? App.mySeat);
    if (msg.type === 'error') this.pending = false;
    // Reuse the existing private state, timer, board and effects decoder. No
    // local game is created, even for the leader or when recovering a match.
    if (['init', 'state', 'meta', 'error', 'mark'].includes(msg.type)) super.onClientData(msg);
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
    if (this.role === 'host' && this.name !== lobby.host.name) {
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
    if (!this.receivedMatchId || this.pending || this.spectating || (type !== 'action' && this.role !== 'host')) return false;
    this.pending = this.send({ type, matchId: this.receivedMatchId, revision: this.revision, ...params });
    return this.pending;
  }

  sendAction(action) { return !App.state?.paused && this.command('action', { action }); }
  setPaused(paused) { return this.command('pause', { paused }); }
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
