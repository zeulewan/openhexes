// Headless adapter for the shared OpenHexes rules and room protocol.
import { App, SAVE_KEY } from '../../js/app.js';
import { Net, HOST_SESSION, GUEST_SESSION, recentSession } from '../../js/net.js';
import { createRoomNet, recentRoom, reopenRoom } from '../../js/roomClient.js';
import { lobbyRows } from '../../js/lobbyOptions.js';
import { automaticMap, defaultConfig, selectMap, PLAYER_COLORS, BOT_NAMES, MODES, PRESETS, TURN_TIMER_OPTIONS, DISCARD_TIMER_OPTIONS, discardTimerSeconds } from '../../js/engine/config.js';
import { SHAPES } from '../../js/engine/board.js';
import { islandPoints } from '../../js/engine/seafaring.js';
import * as Game from '../../js/engine/game.js';
import { COSTS, DEV_INFO, EVENTS, RES, TILE_INFO, illustratedHand } from '../../js/engine/constants.js';
import { LANGS, lang, setLang, t, tx } from '../../js/i18n.js';
import { cachedDeviceDictionary, devicePhrases, acceptDeviceTranslations } from '../../js/i18n/device.js';
import menus from './home.js';
import { storage } from '../../js/ui/dom.js';
import { nativeLabel } from './labels.js';
import { BUILT_IN_THEMES, DEFAULT_THEME_ID, themeDesign, readTheme } from '../../js/themeDefinitions.js';
import { presetCoastFrame } from '../../js/ui/coastArt.js';
import { previewMatch } from '../../js/ui/previewMatch.js';
import { FLAG_PAL, patternFlag, validFlag } from '../../js/engine/flags.js';
import { resourceSprite } from '../../js/ui/pixelSprites.js';
import { COLOR_MODES, colorMode, colorModeLabel, visionColor, visionColors, visionResource } from '../../js/colorVision.js';

const connections = new Map();
const peers = new Map();
const sockets = new Map();
let sequence = 0;
let busy = false;
let bankPass = null;
let vision = 'standard';
const hiddenKey = 'openhexes.hiddenProfiles';
const hiddenProfiles = new Set(storage(hiddenKey) ?? []);

// Rooms have no public account IDs. Match only the displayed name and artwork,
// keeping a digest on this device instead of retaining a copy of hidden content.
function profileKey(player) {
  const name = String(player.name).normalize('NFKC').trim().toLowerCase();
  return globalThis.nativeProfileDigest(JSON.stringify([name, validFlag(player.flag) ? player.flag : null]));
}

// A sign-in must not reveal a name or flag someone hid in this match.
function seatKey(player) {
  const match = App.net?.receivedMatchId;
  return match && Number.isInteger(player.id) ? globalThis.nativeProfileDigest(JSON.stringify([match, player.id])) : null;
}

function isHidden(player) {
  return hiddenProfiles.size > 0 && (hiddenProfiles.has(profileKey(player)) || hiddenProfiles.has(seatKey(player)));
}

function visibleIdentity(player, seat, other) {
  const identityHidden = other ? isHidden(player) : undefined;
  return identityHidden
    ? { name: t('Player {n}', { n: seat + 1 }), flag: null, identityHidden }
    : { name: player.name, flag: validFlag(player.flag) ? player.flag : patternFlag(player.color, seat), identityHidden };
}

// A disconnect or reconnect can generate a banner before the next snapshot.
const presentNotice = globalThis.nativeNotice;
globalThis.nativeNotice = (text, kind) => {
  // The lobby and table own the delayed connection warning. Real errors pass through.
  if (kind === 'info' && text === t('📡 Connection lost. Reconnecting...')) return;
  if (hiddenProfiles.size && App.net && typeof text === 'string') {
    for (const p of App.state?.players ?? App.net.guests) {
      if (p.name && text.includes(p.name) && isHidden(p)) text = text.replaceAll(p.name, t('Player'));
    }
  }
  presentNotice(text, kind);
};

class Emitter {
  listeners = new Map();

  on(name, callback) {
    const listeners = this.listeners.get(name) ?? [];
    listeners.push(callback);
    this.listeners.set(name, listeners);
  }

  emit(name, value) {
    for (const listener of this.listeners.get(name) ?? []) listener(value);
  }
}

class Connection extends Emitter {
  constructor(id, peer) {
    super();
    this.id = id;
    this.peer = peer;
    this.open = false;
    connections.set(id, this);
  }

  send(value) { nativeSend(this.id, JSON.stringify(value)); }
  close() { nativeCloseConnection(this.id); }
}

class Peer extends Emitter {
  constructor(id) {
    super();
    this.id = typeof id === 'string' ? id : 'ios-' + crypto.randomUUID();
    this.key = String(++sequence);
    this.destroyed = false;
    peers.set(this.key, this);
    nativeOpenPeer(this.key, this.id);
  }

  connect(remote) {
    const key = 'dc_' + crypto.randomUUID();
    const connection = new Connection(key, this.key);
    nativeConnectPeer(this.key, key, remote);
    return connection;
  }

  reconnect() { nativeOpenPeer(this.key, this.id); }

  destroy() {
    this.destroyed = true;
    peers.delete(this.key);
    for (const [id, connection] of connections) {
      if (connection.peer !== this.key) continue;
      connection.open = false;
      connections.delete(id);
    }
    nativeClosePeer(this.key);
  }
}

// JavaScriptCore has no WebSocket implementation. Only a room code ever
// crosses the native open bridge; Swift constructs the production URL.
class RoomSocket {
  static CONNECTING = 0;
  static OPEN = 1;
  static CLOSING = 2;
  static CLOSED = 3;
  readyState = RoomSocket.CONNECTING;
  constructor(url) {
    const match = /^wss:\/\/openhexes\.com\/api\/rooms\/v1\/([A-Z0-9]{6})$/.exec(url);
    this.key = String(++sequence);
    if (!match || !globalThis.nativeRoomOpen(this.key, match[1])) throw new Error(t('Disconnected'));
    sockets.set(this.key, this);
  }

  send(text) {
    if (this.readyState !== RoomSocket.OPEN) throw new Error(t('Disconnected'));
    globalThis.nativeRoomSend(this.key, text);
  }

  close() {
    if (!sockets.delete(this.key)) return;
    this.readyState = RoomSocket.CLOSED;
    globalThis.nativeRoomClose(this.key);
  }

  receive(event, message, code) {
    if (event === 'open') {
      if (this.readyState !== RoomSocket.CONNECTING) return;
      this.readyState = RoomSocket.OPEN;
      this.onopen?.();
    } else if (event === 'message' && this.readyState === RoomSocket.OPEN) {
      this.onmessage?.({ data:message });
    } else if (event === 'close') {
      sockets.delete(this.key);
      this.readyState = RoomSocket.CLOSED;
      if (code === 1006) this.onerror?.();
      this.onclose?.({ code, reason:message });
    }
  }
}

globalThis.window = {
  WebSocket: RoomSocket,
  Peer,
  requestRelay: () => new Promise(resolve => nativeRequestRelay(resolve)).then(JSON.parse),
  configureRelay: json => nativeConfigureRelay(json),
};

function rich(message, players) {
  // Resolve the same display identities as the roster. Record seats before
  // inserting names so even identical names keep their own colors.
  const text = tx(message).replace(/:(wood|brick|sheep|wheat|ore):/g, (_, resource) => TILE_INFO[resource].icon);
  return text.split(/@(\d+)/g).map((part, index) => index % 2
    ? { text: players[part]?.name ?? '?', seat: Number(part) } : { text: part });
}

function finalScore(state, player) {
  const pieces = Object.values(state.buildings).filter(piece => piece.owner === player.id);
  return {
    settlements: pieces.filter(piece => piece.type === 'settlement').length,
    cities: pieces.filter(piece => piece.type === 'city').length,
    victoryCards: Game.victoryCards(player), islandPoints: state.ships ? islandPoints(state, player.id) : undefined,
    largestArmy: state.largestArmy.owner === player.id,
    longestRoad: state.longestRoad.owner === player.id,
    stolen: player.stats.stolen, gained: player.stats.gained,
  };
}

function feedbackSound(state, seat) {
  const fx = state.fx || [];
  if (state.phase === 'gameOver') return 'win';
  if (fx.some(f => f.kind === 'dice')) return 'dice';
  if (fx.some(f => f.kind === 'build')) return 'build';
  if (fx.some(f => f.kind === 'robber' || f.kind === 'pirate')) return 'robber';
  if (fx.some(f => f.kind === 'event' || f.kind === 'chaos')) return 'event';
  if (fx.some(f => ['bankTrade', 'devBought', 'trade', 'fromBank'].includes(f.kind) || (f.kind === 'gain' && f.pid === seat))) return 'cards';
  return undefined;
}

// Map only the display copy. Saves, room messages, flags and the host's
// setup for the next match always keep the players' chosen colors.
function lobbySnapshot(pending) {
  const members = [pending.host, ...pending.players];
  const colors = visionColors(members.map((p, i) => p.color || PLAYER_COLORS[i]), vision);
  const [host, ...players] = members.map((member, i) => {
    const mine = App.net.role === 'host' ? i === 0 : App.net.server ? member.id === App.net.id :
      !App.net.spectating && member.name === App.net.name && member.flag === App.net.kingdom?.flag;
    const ownName = mine && App.net.server ? App.net.seatName : null;
    return { name: !mine && isHidden(member) ? t('Player {n}', { n: i + 1 }) : ownName ?? member.name, color: colors[i] };
  });
  return { ...pending, host, players, rows: lobbyRows(pending.options) };
}

function snapshot() {
  const { state, net, screen } = App;
  const pending = !state && (net?.role === 'host' && net.code ? net.lobbyInfo() : net?.lobby);
  const lobby = pending ? lobbySnapshot(pending) : undefined;
  const localSave = screen === 'menu' && !!storage(SAVE_KEY);
  const savedHost = screen === 'menu' ? recentSession(HOST_SESSION)?.code : null;
  const savedGuest = screen === 'menu' ? recentSession(GUEST_SESSION)?.code : null;
  const base = { screen, busy, reconnecting: !!net?.reconnecting, role: net?.role, lobby, localSave, savedHost, savedGuest };
  if (screen === 'menu') base.savedRoom = recentRoom()?.code;
  base.serverRoom = !!net?.server;
  base.discardTimerSupported = App.discardTimerSupported();
  base.awaitingMove = !!(state && net?.server && (net.pending || net.syncing));
  base.spectating = !!net?.spectating;
  base.savedSpectator = !!savedGuest && !!recentSession(GUEST_SESSION)?.spectating;
  base.spectators = pending?.spectators ?? net?.meta?.spectators ?? [];
  base.allowSpectators = net?.allowSpectators;
  if (pending && net.role === 'host') base.hostSetup = net.hostSetup ?? serverSetup(net, pending);
  if (!state) return base;

  const hotseat = !net && state.players.filter(p => p.kind === 'human').length > 1;
  const actors = Game.pendingActors(state);
  const seat = App.mySeat ?? (state.players[state.current]?.kind === 'human'
    ? state.current : state.players.find(p => p.kind === 'human')?.id ?? -1);
  const pendingRecipient = hotseat ? state.trade?.to.find(id =>
    state.trade.responses[id] == null && actors.includes(id) && state.players[id]?.kind === 'human') : undefined;
  if (bankPass && (!hotseat || state.turn !== bankPass.turn || !Game.canBankTrade(state, bankPass.seat))) bankPass = null;
  const actingSeat = hotseat ? (bankPass?.seat ?? pendingRecipient ?? actors.find(id => state.players[id].kind === 'human') ?? seat) : seat;
  const view = Game.viewFor(state, actingSeat);
  const placedBuilding = state.fx?.find(f => f.kind === 'build' && f.what !== 'road' && f.what !== 'ship' &&
    (view.buildings[f.at]?.owner === f.pid || f.pid === actingSeat));
  const event = EVENTS.find(e => e.id === state.event?.id);
  const affected = TILE_INFO[state.event?.res];
  const local = state.players[actingSeat];
  const acting = actors.includes(actingSeat) && local?.kind === 'human';
  const main = state.phase === 'main' && state.current === actingSeat && acting;
  const finished = state.phase === 'gameOver';
  const hand = local?.res ?? {};
  const deckRemaining = Game.developmentCardsLeft(state);
  const colors = visionColors(state.players.map(p => p.color), vision);
  const identities = state.players.map(p => visibleIdentity(p, p.id, !!net && p.id !== actingSeat));
  // A local game keeps its original guest name in the save. A shared phone
  // has no single owner, and the currently acting seat may belong to anyone.
  const mine = net ? App.mySeat : 0;
  const ownName = net?.server ? net.seatName : App.accountName;
  if (ownName && !state.demo && !hotseat && !net?.spectating && mine === actingSeat &&
      state.players[mine]?.kind === 'human' && !state.players[mine].retired) identities[mine].name = ownName;
  const vote = net?.currentVote();
  const historyParts = state.log.slice(-100).map(entry => rich(entry.msg, identities));
  const seafaring = !!state.ships;
  const board = { ...view.board, sea:seafaring ? view.board.sea : undefined, robberHidden: !!(state.config.rules.noRobber || view.board.robberHidden), coast:presetCoastFrame(view.board), tiles:view.board.tiles.map(tile => ({
    ...tile, res:tile.revealed ? tile.res : null, num:tile.numRevealed ? tile.num : null,
  })) };

  let choices = {};
  const shipMoves = {};
  if (acting) {
    if (state.phase === 'setup') {
      choices = state.setup.step === 'settlement'
        ? { placeSettlement: Game.legalSetupSettlements(view, actingSeat) }
        : { placeRoad: Game.legalSetupRoads(view, actingSeat) };
      if (seafaring && state.setup.step !== 'settlement') {
        choices.placeShip = Game.legalSetupShips(view, actingSeat);
      }
    } else if (state.phase === 'robber') {
      if (seafaring) choices.movePirate = Game.legalPirateTiles(view, actingSeat);
      choices.moveRobber = Game.legalRobberTiles(view, actingSeat);
    } else if (main || state.phase === 'roadBuilding') {
      const p = state.players[actingSeat];
      const free = state.phase === 'roadBuilding';
      if (p.roadsLeft > 0 && (free || Game.canAfford(hand, COSTS.road))) choices.road = Game.legalRoads(view, actingSeat);
      if (seafaring && p.shipsLeft > 0 && (free || Game.canAfford(hand, COSTS.ship))) choices.ship = Game.legalShips(view, actingSeat);
      if (seafaring && main) {
        choices.moveShip = Game.movableShips(view, actingSeat);
        for (const from of choices.moveShip) shipMoves[from] = Game.legalShipMoves(view, actingSeat, from);
      }
      if (!free && p.settlementsLeft > 0 && Game.canAfford(hand, COSTS.settlement)) choices.settlement = Game.legalSettlements(view, actingSeat);
      if (!free && p.citiesLeft > 0 && Game.canAfford(hand, COSTS.city)) choices.city = Game.legalCities(view, actingSeat);
    }
  }
  return {
    ...base,
    game: {
      seat:actingSeat, acting, main, board, choices, hand, hotseat,
      seafaring, noRobber:!!state.config.rules.noRobber, ships:view.ships ?? {}, shipsLeft:local?.shipsLeft ?? 0,
      handLimit:state.config.rules.handLimit, robberGrace:state.config.rules.robberGrace,
      roadsLeft:local?.roadsLeft, settlementsLeft:local?.settlementsLeft, citiesLeft:local?.citiesLeft,
      shipMoves, freeRoads:state.freeRoads ?? 0, goldPlayer:state.goldQueue?.[0]?.pid, goldCount:state.goldQueue?.[0]?.count ?? 0,
      buildings:view.buildings, roads:view.roads, blind:view.blind?.filter(piece => piece.pid === actingSeat),
      winningRoad:Game.visibleLongestRoad(view), roadHolder:state.longestRoad.owner, armyHolder:state.largestArmy.owner,
      placedBuilding:placedBuilding?.at,
      phase:state.phase, current:state.current, round:state.round, actions:state.actions, dice:state.dice,
      rollCount:state.stats?.rolls?.reduce((total, count) => total + count, 0),
      turn:state.turn, finalRolls:finished ? state.stats.rolls.slice(2, 13) : undefined,
      winner:state.winner, pendingDiscard:state.pendingDiscards[actingSeat] ?? 0,
      discarding:Object.keys(state.pendingDiscards).map(Number),
      trade:Game.tradeFor(state.trade, actingSeat),
      canBankTrade:Game.canBankTrade(state, actingSeat), resourceStock:Game.resourceStock(state.players),
      bankPassSeats:hotseat && main ? state.players.filter(p =>
        p.kind === 'human' && p.id !== actingSeat && Game.canBankTrade(state, p.id)).map(p => p.id) : [],
      sound:feedbackSound(state, actingSeat),
      event:event && { icon:event.icon, name:t(event.name), detail:t(event.desc) + (affected ? ' ' + t(affected.name) : '') },
      pendingKnight:!!state.pendingKnight, exactBank:net?.role !== 'client' || !!state.exactBank,
      bank:state.bank, ratios:Object.fromEntries(RES.map(r => [r, Game.tradeRatio(state, actingSeat, r)])),
      deckRemaining, canBuy:main && deckRemaining > 0 && Game.canAfford(hand, COSTS.dev),
      dev:illustratedHand(local?.dev ?? []).map(c => ({
        ...c, name:t(DEV_INFO[c.type].name), detail:t(DEV_INFO[c.type].desc),
        unavailable:acting && (main || state.phase === 'roll') && c.type === 'roadBuilding' && c.turn < state.turn
          ? tx(Game.roadBuildingError(view, actingSeat)) || undefined : undefined,
      })),
      devPlayed:!!state.devPlayed,
      playable:acting ? Game.playableDev(state, actingSeat) : [],
      players:state.players.map((p, i) => ({
        id:p.id, ...identities[i], color:colors[i], kind:p.kind, retired:p.retired,
        hasRoofFlag:!!identities[i].flag && validFlag(p.flag),
        points:Game.victoryPoints(state, p.id, finished || p.id === actingSeat),
        finalScore:finished ? finalScore(state, p) : undefined,
        cards:Game.playerHandSize(p), developmentCards:p.devCount ?? p.dev?.length,
        knights:p.knights, roadLength:p.roadLen, connected:net?.presence(p.id),
      })),
      discardTimerSupported:base.discardTimerSupported, discardTimerSeconds:discardTimerSeconds(state.config),
      discardDeadline:state.discardClock?.deadline, discardHeldMs:state.discardClock?.heldMs,
      timerSeconds:App.turnTimerSeconds(), deadline:state.turnClock?.deadline, heldMs:state.turnClock?.heldMs,
      paused:!!state.paused, autoRoll:!!state.turnClock?.scope?.startsWith('roll:'),
      vote:vote && { seat:vote.seat, name:identities[vote.seat]?.name ?? t('Player'), voters:vote.voters },
      history: historyParts.slice(-24).map(line => line.map(part => part.text).join('')), historyParts,
    },
  };
}

function refresh() { nativePublish(JSON.stringify(snapshot())); }

App.go = function (screen) {
  bankPass = null;
  clearTimeout(this.discardTimer);
  this.discardTimer = null;
  clearTimeout(this.turnTimer);
  this.turnTimer = null;
  if (this.onLeave) this.onLeave();
  this.onLeave = null;
  this.screen = screen === 'online' || screen === 'lobby' ? (this.net?.active ? 'room' : 'menu') : screen;
  this.listeners = [refresh];
  refresh();
};
if (typeof globalThis.nativeResult === 'function') App.onResult = result => globalThis.nativeResult(JSON.stringify(result));
App.onMeta = refresh;
App.onPending = refresh;
App.onLobby = refresh;

function identity(settings, online = false) {
  const color = /^#[0-9a-f]{6}$/i.test(settings.color) ? settings.color : PLAYER_COLORS[0];
  const name = online ? App.net?.seatName ?? settings.name : settings.name;
  return { name, color, flag:validFlag(settings.flag) ? settings.flag : patternFlag(color, 0) };
}

// When the crown changes hands, hydrate the new leader's native controls
// from the room. Never substitute that phone's most recent local setup.
function serverSetup(net, lobby) {
  if (!net.server || !lobby.options) return undefined;
  const o = lobby.options;
  return {
    name:lobby.host.name, capacity:lobby.capacity, code:lobby.code, humans:1, bots:0,
    preset:'classic', shape:net.lobby?.autoMap ? 'auto' : o.shape, custom:net.roomConfig?.map?.custom, resolved:true, inherited:true,
    size:o.size ?? 24, resources:o.resources, numbers:o.numbers, startBonus:o.startBonus, deck:o.devDeck,
    placements:o.placements, timer:o.timer, discardTimer:o.discardTimer ?? 0, randomStart:o.randomStart, target:o.target,
    modes:o.modes, chaosEvery:o.chaosEvery || 3, chaosWhat:o.chaosWhat,
  };
}

function config(settings, online) {
  const result = defaultConfig();
  // A phone can inherit a browser lobby with rules that have no iOS control.
  // Preserve those rules and reserved bot seats when editing another setting.
  const net = online && App.net;
  const inherited = net?.server && net.roomConfig;
  if (inherited && (settings.inherited || (!settings.resolved && settings.preset === 'classic' &&
      (!net.hostSetup || net.hostSetup.preset === 'classic')))) {
    const defaultGoal = result.rules.vpTarget;
    Object.assign(result.rules, inherited.rules);
    // A new map may have a different scenario goal. Changing the map clears
    // the inherited target in Swift, while an explicit override still wins.
    if (settings.target == null && inherited.map.shape !== settings.shape) result.rules.vpTarget = defaultGoal;
    for (const mode of MODES) mode.set(result, false);
    if (inherited.map.shape === settings.shape) Object.assign(result.map, inherited.map);
  }
  const guests = online ? net.lobbyInfo().players.length : 0;
  const count = online ? Math.max(settings.capacity ?? net.capacity, guests + 1) : settings.humans + settings.bots;
  // New controls contain the effective rules. Reapplying a preset here would
  // silently enable switches which the player turned off after picking it.
  if (!settings.resolved) PRESETS.find(p => p.id === settings.preset)?.apply(result);
  let shape = settings.shape;
  if (shape === 'auto') shape = automaticMap(count, settings.modes?.includes('seafaring'));
  if (shape && (settings.resolved || shape !== 'classic' || settings.preset === 'classic')) selectMap(result, shape);
  if (settings.custom && settings.shape === 'custom') selectMap(result, 'custom', settings.custom);
  if (SHAPES[result.map.shape]?.seafaring) result.modes.seafaring = true;
  if (Number.isInteger(settings.size)) result.map.size = Math.max(12, Math.min(60, settings.size));
  if (settings.resources) result.map.resources = settings.resources;
  if (settings.numbers) result.map.numbers = settings.numbers;
  if (settings.gold != null) result.map.gold = settings.gold;
  if (settings.startBonus != null) result.rules.startBonus = settings.startBonus;
  if (settings.deck) result.rules.devDeck = settings.deck;
  if (settings.seed) result.seed = settings.seed;
  result.rules.setupRounds = settings.placements ?? 2;
  result.rules.turnTimerSeconds = settings.timer ?? 0;
  if ((!online || net?.supportsDiscardTimer) && DISCARD_TIMER_OPTIONS.includes(settings.discardTimer)) {
    result.rules.discardTimerSeconds = settings.discardTimer;
  }
  result.rules.randomStart = settings.randomStart ?? true;
  if (settings.target != null) result.rules.vpTarget = settings.target;
  for (const id of settings.modes ?? []) MODES.find(mode => mode.id === id)?.set(result, true);
  if (result.modes.chaosEvery) {
    if (Number.isInteger(settings.chaosEvery)) result.modes.chaosEvery = Math.max(1, Math.min(12, settings.chaosEvery));
    if (['numbers', 'resources', 'both'].includes(settings.chaosWhat)) result.modes.chaosWhat = settings.chaosWhat;
  }

  const humans = online ? 1 : settings.humans;
  result.players = Array.from({ length:count }, (_, i) => ({
    name:i === 0 ? settings.name : i < humans ? t('Player') + ' ' + (i + 1) : BOT_NAMES[(i - humans) % BOT_NAMES.length],
    kind:i < humans ? 'human' : App.net?.server || i <= guests ? 'remote' : 'bot',
    color:PLAYER_COLORS[i], level:'normal', flag:patternFlag(PLAYER_COLORS[i], i),
  }));
  Object.assign(result.players[0], identity(settings, online));
  if (inherited && inherited.players.length === count) {
    for (const [i, player] of inherited.players.entries()) {
      if (player.kind === 'bot') result.players[i] = { ...player };
    }
  }
  return result;
}

function configureRoom(settings) {
  const net = App.net;
  net.capacity = Math.max(settings.capacity, net.lobbyInfo().players.length + 1);
  const next = config(settings, true);
  net.guestLimit = net.server ? next.players.filter(p => p.kind === 'remote').length : net.capacity - 1;
  net.hostSetup = { ...settings, capacity:net.capacity, flag:undefined, seed:undefined };
  net.setRoom({ hostInfo: identity(settings, true), config: next });
}

async function room(mode, settings) {
  if (busy) return;
  busy = true;
  refresh();
  try {
    if (mode === 'reopen') {
      await Net.reopen();
      App.net.onChange = refresh;
      return;
    }
    if (mode === 'return' || mode === 'returnAlert') {
      const session = recentRoom();
      if (!session) return;
      if (mode === 'returnAlert' && (App.screen !== 'menu' || App.state || App.net ||
          session.spectating || session.code !== settings.code)) return;
      const resumed = await reopenRoom(session);
      if (resumed) resumed.onChange = refresh;
      return;
    }
    const net = createRoomNet(mode === 'host' ? '' : settings.code);
    App.net = net;
    net.onChange = refresh;
    if (mode === 'host') {
      net.capacity = settings.capacity;
      net.guestLimit = net.capacity - 1;
      await net.host(undefined, identity(settings));
      if (App.net !== net) return net.close();
      net.onReady = () => nativeNotice(t('Everyone has joined. You can start the game.'), 'ready');
      configureRoom(settings);
      App.go('room');
    } else {
      App.go('room');
      await net.join(settings.code, settings.name, { ...identity(settings), spectating:mode === 'watch' }, refresh);
    }
  } catch (error) {
    App.net?.close();
    App.net = null;
    App.go('menu');
    nativeNotice(error.message, 'error');
  } finally {
    busy = false;
    refresh();
  }
}

// The home and account controls are bundled even if a translation pack
// is unavailable. An installed language pack supplements the game text.
function selectLanguage(id, pack) {
  if (Object.hasOwn(menus, id)) {
    setLang(id, { ...(pack ?? cachedDeviceDictionary(id, true)), ...menus[id].messages });
  } else {
    setLang(LANGS.some(l => l.id === id) ? id : 'en');
  }
}

function languageChoices() {
  const hasPack = !!cachedDeviceDictionary(lang, true);
  return [...LANGS, ...Object.entries(menus).map(([id, item]) => ({
    id, name:item.name, desc:id === lang && hasPack ? null : item.fallback,
  }))];
}

globalThis.gameRuntime = {
  start(mode) {
    vision = colorMode(mode);
    selectLanguage(localStorage.getItem('katanittes.lang') ?? 'en');
    App.go('menu');
    return vision;
  },
  setColorMode(mode) { vision = colorMode(mode); refresh(); },
  foreground() { App.net?.foreground?.(); },
  setAccountName(username) {
    if (username !== '' && (typeof username !== 'string' || !/^[a-z0-9_-]{3,24}$/i.test(username))) return;
    const name = username || null;
    if (App.accountName === name) return;
    App.accountName = name;
    App.net?.syncSeatName?.();
    refresh();
  },
  setTurnAlerts(token, sandbox) {
    if (typeof token !== 'string' || (token && !/^(?:[0-9a-f]{2}){16,128}$/.test(token))) return;
    if (token && App.turnAlerts?.token === token && App.turnAlerts.sandbox === !!sandbox) return;
    App.turnAlerts = token ? { token, sandbox:!!sandbox } : null;
    App.net?.syncTurnAlerts?.();
  },
  setIdentityHidden(seat, hidden) {
    const player = App.state?.players[seat];
    if (!App.net || !player || seat === App.mySeat) return;
    for (const key of [profileKey(player), seatKey(player)].filter(Boolean)) {
      if (hidden) hiddenProfiles.add(key);
      else hiddenProfiles.delete(key);
    }
    storage(hiddenKey, [...hiddenProfiles]);
    refresh();
  },
  castleColor(hex) { return visionColor(hex, vision); },
  language(id) { selectLanguage(id); refresh(); },
  devicePhrases() { return devicePhrases(); },
  applyTranslations(id, lines) {
    if (lang !== id || !Object.hasOwn(menus, id)) return false;
    const pack = acceptDeviceTranslations(id, lines);
    if (!pack) return false;
    selectLanguage(id, pack);
    refresh();
    return true;
  },
  theme(id, custom, mode) {
    const theme = custom ? readTheme(JSON.parse(custom)) : BUILT_IN_THEMES[id] ?? BUILT_IN_THEMES[DEFAULT_THEME_ID];
    const design = themeDesign(theme, mode);
    for (const id of RES) design.colors[id] = visionResource(id, vision) ?? design.colors[id];
    return JSON.stringify(design);
  },
  translate(key, values) { return nativeLabel(key, lang, values) ?? t(key, values); },
  homePreview() {
    const { board, roads, buildings } = previewMatch();
    return JSON.stringify({ board: { ...board, sea: undefined, coast: presetCoastFrame(board) }, roads, buildings });
  },
  catalog() {
    const resourceSprites = Object.fromEntries(RES.map(resource => [resource, resourceSprite(resource)]));
    const colorModes = COLOR_MODES.map(id => ({ id, name:colorModeLabel(id), colors:visionColors(PLAYER_COLORS, id) }));
    return JSON.stringify({ languages:languageChoices(), costs:COSTS, flagPalette:FLAG_PAL, resourceSprites, timerOptions:TURN_TIMER_OPTIONS, discardTimerOptions:DISCARD_TIMER_OPTIONS,
      colorModes,
      maps:Object.entries(SHAPES).map(([id, shape]) => ({id, name:shape.name ?? id, desc:shape.desc})),
      presets:PRESETS.map(({id,name,desc}) => ({id,name,desc})), modes:MODES.map(({id,name,desc}) => ({id,name,desc})) });
  },
  // Resolve a preset once, so Swift shows the same map, toggles and points
  // which the engine will use. Keep room, timer and player choices intact.
  applyPreset(json, id) {
    const settings = JSON.parse(json);
    const c = defaultConfig();
    PRESETS.find(p => p.id === id)?.apply(c);
    return JSON.stringify({ ...settings, resolved:true, inherited:false, preset:id, custom:undefined,
      shape:c.map.shape === 'classic' ? 'auto' : c.map.shape, size:c.map.size,
      resources:c.map.resources, numbers:c.map.numbers, gold:id === 'chaos' ? c.map.gold : undefined,
      deck:c.rules.devDeck, startBonus:c.rules.startBonus, target:id === 'speed' ? c.rules.vpTarget : undefined,
      modes:MODES.filter(mode => mode.get(c)).map(mode => mode.id),
      placements:c.rules.setupRounds, randomStart:c.rules.randomStart,
      chaosEvery:c.modes.chaosEvery || 3, chaosWhat:c.modes.chaosWhat });
  },
  preview(json, online) {
    const settings = JSON.parse(json);
    const room = !!(online && App.net?.role === 'host');
    const c = config(online && !room ? { ...settings, humans:1, bots:settings.capacity - 1 } : settings, room);
    // Hosted games get fresh randomness on the server at Start. This seed is
    // only for drawing a stable example, never derived from the server seed.
    c.seed = settings.seed || 137;
    const state = Game.createGame(c);
    const issue = Game.setupError(state);
    const hidden = c.modes.fog || c.modes.flipped || c.modes.discovery;
    return JSON.stringify({ shape:c.map.shape, target:c.rules.vpTarget, issue:issue ? tx(issue) : undefined,
      tiles:state.board.tiles.map(({id,x,y,res,num}) => ({
        id, x, y, res:hidden ? null : res, num:hidden || c.modes.hiddenNumbers ? null : num,
      })), ports:hidden ? [] : state.board.ports });
  },
  startGame(json) {
    const settings = JSON.parse(json);
    if (!App.net) return App.startGame(config(settings, false));
    if (App.net.role !== 'host' || App.state) return false;
    // Persist the host's setup controls locally for reopening a saved match.
    App.net.hostSetup = { ...settings, capacity: App.net.capacity, flag: undefined, seed: undefined };
    const next = config(settings, true);
    // The native Start button explicitly offers to fill vacant seats with bots.
    // A browser host can leave that disabled when handing off the room.
    if (App.net.server && !App.net.fillBots &&
        next.players.filter(p => p.kind === 'remote').length > App.net.lobbyInfo().players.length) {
      App.net.fillBots = true;
      configureRoom(settings);
    }
    return App.net.startGame(next);
  },
  returnToLobby() { return App.net?.returnToLobby() ?? false; },
  resume() { return App.resume(); },
  room(mode, json) { room(mode, JSON.parse(json)); },
  setSpectators(allowed) { App.net?.setSpectators(allowed); },
  updateLobby(json) {
    if (App.net?.role === 'host' && !App.state) configureRoom(JSON.parse(json));
  },
  close() { App.leaveGame({ save: !!App.state }); },
  closeRoom() {
    const net = App.net;
    if (!net?.server || net.role !== 'host' || App.state || net.reconnecting) return;
    net.closeRoom();
    App.net = null;
    App.go('menu');
  },
  rematch() { return App.rematch(); },
  setTimer(seconds) { App.setTurnTimerSeconds(seconds); },
  setDiscardTimer(seconds) { App.setDiscardTimerSeconds(seconds); },
  passBank(seat) {
    const state = App.state;
    if (!state || App.net || state.players[state.current]?.kind !== 'human' ||
        state.players[seat]?.kind !== 'human' || !Game.canBankTrade(state, seat)) return;
    bankPass = seat === state.current ? null : { seat, turn:state.turn };
    refresh();
  },
  setPaused(paused) { return App.setPaused(paused); },
  vote(choice) { App.net?.sendVote(choice); },
  send(type, json) {
    const st = App.state;
    if (!st) return false;
    const { seat:pid } = snapshot().game;
    return App.dispatch({ ...JSON.parse(json), type, pid });
  },
  victimChoices(tile, pirate = false) {
    const st = App.state;
    const seat = snapshot().game.seat;
    return JSON.stringify((pirate ? Game.pirateVictims : Game.stealTargets)(Game.viewFor(st, seat), seat, tile));
  },
  socketEvent(key, event, message, code) {
    sockets.get(key)?.receive(event, message, code);
  },
  peer(key, event, json) {
    const peer = peers.get(key);
    if (!peer) return;
    const data = JSON.parse(json);
    peer.emit(event, event === 'connection' ? new Connection(data, key) : data);
  },
  connection(key, event, json) {
    const connection = connections.get(key);
    if (!connection) return;
    if (event === 'open') connection.open = true;
    if (event === 'close') {
      connection.open = false;
      connections.delete(key);
    }
    connection.emit(event, JSON.parse(json));
  },
};
