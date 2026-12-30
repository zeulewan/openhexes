// Everything here is plain data. Each input acts on a private snapshot. A
// rejected input is discarded by the caller, including any partial rule edits.
import {
  PLAYER_COLORS, BOT_NAMES, automaticMap, defaultConfig, discardTimerSeconds, turnTimerSeconds,
} from '../js/engine/config.js';
import { publicLobbyOptions } from '../js/lobbyOptions.js';
import { staticBoard } from '../js/roomView.js';
import { validateIdentity, validateConfig, createMatch, act, advance, deadline,
  project, setController, setDiscardTimer, setPaused, setTimer } from './match.mjs';

const grace = 12000;
const wait = 60000;
const voteLength = 45000;
export const emptyLobby = 30 * 60000;
export const abandoned = 24 * 60 * 60000;
const need = (condition, msg = 'Invalid room command.', reason = 'invalid') => {
  if (!condition) throw Object.assign(new Error(msg), { reason });
};
const active = r => !!r.game && r.game.phase !== 'gameOver';
const online = r => r.members.filter(p => p.connected && !p.watch);
const identity = p => ({ id:p.id, name:p.name, color:p.color, flag:p.flag });
const member = (r, id) => r.members.find(m => m.id === id);
const leader = r => member(r, r.leader);
const refused = 'The match has changed. Try again.';

function newRoom(code) {
  return { code, members:[], leader:null, game:null, config:null, rev:0, sequence:0, matchId:null,
    capacity:4, guestLimit:3, open:true, fillBots:true, allowSpectators:true, vote:null };
}

function elect(r, id) {
  // An older host can't edit island maps or remove an unknown mode. Keep
  // sailing whenever another seated player can host it. Never change a match.
  if (!r.game && r.config?.modes.seafaring && !member(r, id)?.seafaring) {
    const compatible = online(r).find(p => p.seafaring);
    if (compatible) id = compatible.id;
    else {
      const { map, modes, rules } = defaultConfig();
      map.shape = automaticMap(r.capacity, false);
      rules.turnTimerSeconds = turnTimerSeconds(r.config);
      if (Object.hasOwn(r.config.rules, 'discardTimerSeconds')) rules.discardTimerSeconds = discardTimerSeconds(r.config);
      Object.assign(r.config, { map, modes, rules });
      r.notice = 'The new host needs to update for Seafaring. This room switched to Classic.';
    }
  }
  r.leader = id;
  if (!r.game && r.config) Object.assign(r.config.players[0], validateIdentity(leader(r)));
}

// The random per-room secret is verified by its digest. Never transmit it
// to another player or use a public member ID as authority.
export function enter(current, code, hello, proof, now) {
  need(hello.type === 'hello' && hello.v === 1, 'Update OpenHexes to join this room.', 'version');
  if (hello.create) {
    need(!current, 'Room code already in use.', 'taken');
    need(!hello.spectating && !hello.resume);
  } else need(current, 'Room not found.', 'missing');
  const r = current ?? newRoom(code);
  // Keep v1 Classic rooms open to older apps. Gate sailing before reclaiming
  // a seat, so an unsupported/old reconnect cannot displace a working phone.
  const seafaring = hello.seafaring === 1;
  need(!r.game?.ships || seafaring, 'Update OpenHexes to join this Seafaring game.', 'version');
  const watch = hello.spectating === true;
  let m = r.members.find(p => p.proof === proof);
  if (m) {
    need(m.watch === watch);
    need(!r.game?.players[m.seat]?.retired, 'You were removed from the game.', 'missing');
    if (r.vote?.seat === m.seat) r.vote = null;
    if (m.replaced && active(r)) {
      setController(r.game, m.seat, 'human', now);
      r.rev++;
    }
    m.replaced = false;
  } else {
    need(!hello.resume || watch, 'Room or seat no longer available.', 'missing');
    if (watch) {
      need(r.allowSpectators, 'This room is closed to spectators.', 'closed');
      need(r.members.filter(p => p.watch).length < 8, 'Room full.', 'full');
    } else {
      need(!r.game && r.open, 'Room closed.', 'closed');
      need(r.members.filter(p => !p.watch).length < Math.min(r.capacity, r.guestLimit+1), 'Room full.', 'full');
    }
    m = { ...validateIdentity(hello), id:crypto.randomUUID(), proof, watch, seat:watch ? -1 : null };
    if (watch) m.flag = null;
    r.members.push(m);
  }
  m.seafaring = seafaring;
  m.connected = true;
  m.lostAt = null;
  m.voteAt = null;
  if (!watch) {
    const legacyHost = !r.game && r.config?.modes.seafaring && r.leader === m.id && !m.seafaring;
    if (!r.leader || (r.emptyAt != null && !leader(r)?.connected) || legacyHost) elect(r, m.id);
    if (r.emptyAt != null && active(r)) {
      // Start a fresh grace period after an all-away pause. The other
      // phones may still be reopening their sockets.
      for (const other of r.members) {
        if (!other.watch && !other.connected && !other.replaced && !r.game.players[other.seat].retired) {
          other.lostAt = now;
          other.voteAt = now + grace;
        }
      }
    }
    r.emptyAt = null;
    if (r.autoPaused && active(r)) {
      r.autoPaused = false;
      setPaused(r.game, false, now);
      r.rev++;
    }
  }
  return { room:r, id:m.id };
}

function pauseVotes(r, paused, now) {
  if (paused) r.pauseAt = now;
  else {
    if (r.vote) r.vote.until += now - r.pauseAt;
    for (const m of r.members) if (m.voteAt != null) m.voteAt += now - Math.max(m.lostAt, r.pauseAt);
    r.pauseAt = null;
  }
}

export function depart(r, id, now, voluntary = false) {
  const m = member(r, id);
  if (!m?.connected) return;
  m.connected = false;
  m.lostAt = now;
  if (m.watch || (!r.game && voluntary && online(r).length)) r.members.splice(r.members.indexOf(m), 1);
  if (m.watch) return;
  if (active(r) && !r.game.players[m.seat].retired) m.voteAt = now + grace;
  const others = online(r);
  if (!others.length) {
    r.emptyAt = now;
    r.vote = null;
    if (active(r) && !r.game.paused) {
      setPaused(r.game, true, now);
      r.autoPaused = true;
      r.rev++;
    }
  } else if (m.id === r.leader && voluntary) elect(r, others[0].id);
}

// The resolved layout is always authoritative. Remember the host’s automatic
// choice separately so a returning or promoted host can keep resizing it.
function isAutomatic(msg, config) {
  return msg.autoMap === true && config.map.shape === automaticMap(config.players.length, config.modes.seafaring);
}

function configure(r, m, msg) {
  need(!r.game);
  const capacity = msg.capacity ?? r.capacity;
  const limit = msg.guestLimit ?? capacity - 1;
  need(Number.isInteger(capacity) && capacity >= 2 && capacity <= 8 && capacity >= online(r).length);
  need(Number.isInteger(limit) && limit >= online(r).length-1 && limit < capacity);
  if (msg.config) {
    r.config = validateConfig(msg.config);
    need(r.config.players.length === capacity);
    r.autoMap = isAutomatic(msg, r.config);
  }
  if (msg.hostInfo) Object.assign(m, validateIdentity(msg.hostInfo));
  r.capacity = capacity;
  r.guestLimit = limit;
  for (const key of ['open','fillBots','allowSpectators']) {
    if (msg[key] !== undefined) {
      need(typeof msg[key] === 'boolean');
      r[key] = msg[key];
    }
  }
  if (!r.allowSpectators) r.members = r.members.filter(p => !p.watch);
}

function start(r, config, now, rematch) {
  need(!config.modes.seafaring || r.members.every(m => !m.connected || m.seafaring),
    'All players and spectators need a version with Seafaring. Update or choose Classic.', 'version');
  const seats = structuredClone(config);
  if (!rematch) {
    const friends = online(r).filter(m => m.id !== r.leader);
    const open = seats.players.filter(p => p.kind === 'remote').length;
    need(open >= friends.length && (r.fillBots || open === friends.length), 'Check the number of open seats.');
    r.members = r.members.filter(m => m.connected);
    const used = new Set();
    for (const [i, p] of seats.players.entries()) {
      const m = !i ? leader(r) : p.kind === 'remote' ? friends.shift() : null;
      if (m) {
        m.seat = i;
        if (!i) Object.assign(m, validateIdentity(p));
        Object.assign(p, validateIdentity(m), { kind:'human', remote:i !== 0 });
      } else if (p.kind === 'remote') {
        p.kind = 'bot';
        p.name = BOT_NAMES[i];
        p.level = 'normal';
      }
      if (used.has(p.color)) p.color = PLAYER_COLORS.find(color => !used.has(color));
      used.add(p.color);
    }
    r.config = config;
    r.capacity = config.players.length;
    r.guestLimit = open;
  } else {
    for (const m of r.members.filter(m => !m.watch)) {
      seats.players[m.seat].kind = 'human';
      m.replaced = false;
      m.voteAt = m.connected ? null : now + grace;
    }
  }
  r.game = createMatch(seats, now);
  r.matchId = crypto.randomUUID();
  r.sequence++;
  r.rev++;
  r.autoPaused = false;
  r.pauseAt = null;
  r.vote = null;
}

function back(r) {
  r.sequence++;
  r.rev++;
  r.game = r.vote = r.matchId = r.pauseAt = null;
  r.autoPaused = false;
  r.members = r.members.filter(m => m.connected);
  for (const m of r.members) {
    m.seat = m.watch ? -1 : null;
    m.voteAt = null;
    m.replaced = false;
  }
  const players = r.config.players;
  Object.assign(players[0], validateIdentity(leader(r)), { kind:'human' });
  let needed = online(r).length - 1;
  for (const p of players.slice(1)) if (p.kind === 'remote') needed--;
  for (const p of players.slice(1)) if (needed > 0 && p.kind === 'bot') { p.kind = 'remote'; needed--; }
  r.capacity = players.length;
  r.guestLimit = players.filter(p => p.kind === 'remote').length;
}

function vote(r, now) {
  const st = r.game;
  const voters = online(r).map(p => p.seat).filter(i => !st.players[i].retired);
  if (!r.vote) {
    const target = r.members.find(p => !p.connected && p.voteAt != null && p.voteAt <= now);
    if (!target || !voters.length) return false;
    target.voteAt = null;
    r.vote = { id:crypto.randomUUID(), seat:target.seat, name:target.name, voters, votes:{}, until:now + voteLength };
    return true;
  }
  const v = r.vote;
  v.voters = voters;
  const score = { wait:0, bot:0, remove:0 };
  for (const i of voters) if (v.votes[i]) score[v.votes[i]]++;
  const choices = Object.keys(score).sort((a,b) => score[b]-score[a]);
  const top = choices[0];
  if (now < v.until && score[top] <= voters.length/2 && voters.some(i => !v.votes[i])) return false;
  const chosen = score[top] === score[choices[1]] ? 'bot' : top;
  const m = r.members.find(p => p.seat === v.seat);
  r.vote = null;
  if (chosen === 'wait') m.voteAt = now + wait;
  else {
    const remove = chosen === 'remove' && st.players.filter(p => !p.retired).length > 2;
    setController(st, m.seat, remove ? 'retired' : 'bot', now);
    m.replaced = !remove;
    r.rev++;
  }
  return true;
}

// Alarm deadlines are absolute. A retry checks current state and cannot repeat
// an already committed move. The same path runs before a late player action.
export function nextWake(r) {
  if (r.emptyAt != null) return r.emptyAt + (r.game ? abandoned : emptyLobby);
  const times = [];
  const host = leader(r);
  if (host && !host.connected) times.push(host.lostAt + grace);
  if (!r.game) {
    for (const m of r.members) if (!m.connected) times.push(m.lostAt + grace);
  } else if (active(r) && !r.game.paused) {
    const when = deadline(r.game);
    if (when != null) times.push(when);
    if (r.vote) times.push(r.vote.until);
    else for (const m of r.members) if (m.voteAt != null) times.push(m.voteAt);
  }
  return times.length ? Math.min(...times) : null;
}

export function tick(r, now) {
  if (r.emptyAt != null) return now >= nextWake(r) ? 'expire' : null;
  let changed = false;
  const host = leader(r);
  if (host && !host.connected && now >= host.lostAt + grace) {
    elect(r, online(r)[0].id);
    changed = true;
  }
  if (!r.game) {
    const count = r.members.length;
    r.members = r.members.filter(m => m.connected || now < m.lostAt + grace);
    return count !== r.members.length || changed ? 'lobby' : null;
  }
  if (active(r) && !r.game.paused) {
    const prev = r.rev;
    changed = vote(r, now) || changed;
    const when = deadline(r.game);
    if (when != null && now >= when && advance(r.game, now)) {
      r.rev++;
      if (!active(r)) r.vote = null;
      return 'move';
    }
    if (prev !== r.rev) return 'state';
  }
  return changed ? 'meta' : null;
}

export function command(r, id, msg, now) {
  const m = member(r, id);
  need(m?.connected && !m.watch, 'Only seated players can make moves.');
  const st = r.game;
  if (msg.type === 'seatName') {
    // The authenticated connection determines the seat. A cosmetic update
    // must not change the match revision, interrupt trades or reset clocks.
    need(Object.keys(msg).every(key => key === 'type' || key === 'name'));
    const { name } = validateIdentity({ name:msg.name });
    need(!st || (st.players[m.seat]?.kind === 'human' && !st.players[m.seat].retired));
    if (name === m.name) return null;
    m.name = name;
    if (st) {
      st.players[m.seat].name = name;
      st.config.players[m.seat].name = name;
      return 'state';
    }
    if (r.config && id === r.leader) r.config.players[0].name = name;
    return 'lobby';
  }
  if (msg.type === 'vote') {
    const v = r.vote;
    need(v && v.id === msg.voteId && v.voters.includes(m.seat) && !st.paused);
    need(['wait','bot','remove'].includes(msg.choice));
    v.votes[m.seat] = msg.choice;
    vote(r, now);
    return r.vote ? 'meta' : 'state';
  }
  if (msg.type !== 'action') need(id === r.leader, 'Only the room leader can do that.');
  switch (msg.type) {
    case 'configure':
      configure(r, m, msg);
      return 'lobby';
    case 'start':
      need(!st && msg.roomSequence === r.sequence, refused);
      start(r, validateConfig(msg.config), now, false);
      r.autoMap = isAutomatic(msg, r.config);
      return 'init';
    case 'close':
      need(!st);
      return 'expire';
    case 'kick':
      need(!st && msg.id !== id && member(r, msg.id));
      r.members = r.members.filter(p => p.id !== msg.id);
      return 'lobby';
    case 'spectators':
      need(typeof msg.allowed === 'boolean');
      r.allowSpectators = msg.allowed;
      if (!msg.allowed) r.members = r.members.filter(p => !p.watch);
      return st ? 'meta' : 'lobby';
  }
  need(st && msg.matchId === r.matchId && msg.revision === r.rev, refused);
  switch (msg.type) {
    case 'return':
      back(r);
      return 'lobby';
    case 'rematch':
      need(st.phase === 'gameOver');
      start(r, st.config, now, true);
      return 'init';
    case 'action':
      need(active(r) && !st.paused, 'Game paused');
      act(st, m.seat, msg.action, now);
      break;
    case 'timer':
      need(active(r));
      setTimer(st, msg.seconds, now);
      r.config.rules.turnTimerSeconds = msg.seconds;
      break;
    case 'discardTimer':
      need(active(r));
      setDiscardTimer(st, msg.seconds, now);
      r.config.rules.discardTimerSeconds = msg.seconds;
      break;
    case 'pause':
      need(active(r) && typeof msg.paused === 'boolean' && st.paused !== msg.paused);
      setPaused(st, msg.paused, now);
      pauseVotes(r, msg.paused, now);
      break;
    default: throw new Error('Unknown command.');
  }
  if (!active(r)) r.vote = null;
  r.rev++;
  return msg.type === 'action' ? 'move' : 'state';
}

// Protocol output is explicitly projected, including the leader's view.
export function frames(r, id, kind, now) {
  const m = member(r, id);
  if (!m?.connected) return [];
  const common = { leader:r.leader === id, revision:r.rev, roomSequence:r.sequence };
  const spectators = r.members.filter(p => p.watch && p.connected).map(p => p.name);
  const st = r.game;
  if (!st) {
    const options = r.config && publicLobbyOptions(r.config);
    const lobby = { roomSequence:r.sequence, code:r.code, seafaring:1, capacity:r.capacity, open:r.open, host:identity(leader(r)),
      allowSpectators:r.allowSpectators, spectators, guestLimit:r.guestLimit, fillBots:r.fillBots,
      discardTimer:1, discardTimerSeconds:discardTimerSeconds(r.config),
      players:online(r).filter(p => p.id !== r.leader).map(identity), turnTimerSeconds:options?.timer ?? 0, options };
    if (common.leader && r.autoMap) lobby.autoMap = true;
    return [{ type:'lobby', ...common, discardTimer:1, lobby, ...(common.leader ? { config:r.config } : {}) }];
  }
  const { vote:v } = r;
  const meta = { spectators, allowSpectators:r.allowSpectators,
    presence:Object.fromEntries(r.members.filter(p => !p.watch).map(p => [p.seat,p.connected])),
    vote:v && !m.watch ? { ...v, left:Math.ceil(Math.max(0,v.until-(r.pauseAt ?? now))/1000) } : null };
  if (kind === 'meta') return [{ type:'meta', ...common, meta, allowSpectators:r.allowSpectators }];
  const result = [];
  const matchId = r.matchId;
  if (kind === 'init') {
    const { rules, modes } = st.config;
    result.push({ type:'init', ...common, matchId, board:staticBoard(st), config:{ rules, modes }, flags:st.players.map(p => p.flag ?? null) });
  }
  const state = project(st, m.seat);
  if (kind !== 'move') state.fx = [];
  const timeLeft = clock => clock ? clock.heldMs ?? Math.max(0,clock.deadline-now) : null;
  result.push({ type:'state', ...common, matchId, seat:m.seat, state, meta, allowSpectators:r.allowSpectators,
    discardTimer:1, discardTimerSeconds:discardTimerSeconds(st.config), discardTimeLeft:timeLeft(st.discardClock),
    turnTimerSeconds:turnTimerSeconds(st.config), turnScope:st.turnClock?.scope ?? null,
    turnTimeLeft:timeLeft(st.turnClock) });
  return result;
}
