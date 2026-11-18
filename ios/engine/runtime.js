// Headless adapter for the shared OpenHexes rules and room protocol.
import { App, SAVE_KEY } from '../../js/app.js';
import { Net, HOST_SESSION, GUEST_SESSION } from '../../js/net.js';
import { defaultConfig, PLAYER_COLORS, BOT_NAMES, MODES, PRESETS } from '../../js/engine/config.js';
import { SHAPES } from '../../js/engine/board.js';
import * as Game from '../../js/engine/game.js';
import { COSTS, DEV_INFO, RES, TILE_INFO } from '../../js/engine/constants.js';
import { LANGS, lang, setLang, t, tx } from '../../js/i18n.js';
import { storage } from '../../js/ui/dom.js';
import { nativeLabel } from './labels.js';
import { BUILT_IN_THEMES, DEFAULT_THEME_ID, themeDesign, readTheme, exportTheme } from '../../js/themeDefinitions.js';
import { presetCoastFrame } from '../../js/ui/coastArt.js';
import { FLAG_PAL, patternFlag, validFlag } from '../../js/engine/flags.js';
import { resourceSprite } from '../../js/ui/pixelSprites.js';

const connections = new Map();
const peers = new Map();
let sequence = 0;
let busy = false;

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

globalThis.window = { Peer };

function rich(message, players) {
  return tx(message).replace(/@(\d+)|:(wood|brick|sheep|wheat|ore):/g, (_, pid, resource) =>
    resource ? TILE_INFO[resource].icon : (players[pid]?.name ?? '?'));
}

function snapshot() {
  const { state, net, screen } = App;
  const lobby = net?.role === 'host' && net.code ? net.lobbyInfo() : net?.lobby;
  const localSave = screen === 'menu' && !!storage(SAVE_KEY);
  const savedHost = screen === 'menu' ? storage(HOST_SESSION)?.code : null;
  const savedGuest = screen === 'menu' ? storage(GUEST_SESSION)?.code : null;
  const base = { screen, busy, role: net?.role, lobby, localSave, savedHost, savedGuest };
  if (!state) return base;

  const hotseat = !net && state.players.filter(p => p.kind === 'human').length > 1;
  const actors = Game.pendingActors(state);
  const seat = App.mySeat ?? (state.players[state.current]?.kind === 'human'
    ? state.current : state.players.find(p => p.kind === 'human')?.id ?? -1);
  const pendingRecipient = hotseat ? state.trade?.to.find(id =>
    state.trade.responses[id] == null && actors.includes(id) && state.players[id]?.kind === 'human') : undefined;
  const actingSeat = hotseat ? (pendingRecipient ?? actors.find(id => state.players[id].kind === 'human') ?? seat) : seat;
  const view = Game.viewFor(state, actingSeat);
  const acting = actors.includes(actingSeat) && state.players[actingSeat]?.kind === 'human';
  const main = state.phase === 'main' && state.current === actingSeat && acting;
  const hand = state.players[actingSeat]?.res ?? {};
  const board = { ...view.board, coast:presetCoastFrame(view.board), tiles:view.board.tiles.map(tile => ({
    ...tile, res:tile.revealed ? tile.res : null, num:tile.numRevealed ? tile.num : null,
  })) };

  let choices = {};
  if (acting) {
    if (state.phase === 'setup') {
      choices = state.setup.step === 'settlement'
        ? { placeSettlement: Game.legalSetupSettlements(view, actingSeat) }
        : { placeRoad: Game.legalSetupRoads(view, actingSeat) };
    } else if (state.phase === 'robber') {
      choices.moveRobber = Game.legalRobberTiles(view, actingSeat);
    } else if (main || state.phase === 'roadBuilding') {
      const p = state.players[actingSeat];
      const free = state.phase === 'roadBuilding';
      if (p.roadsLeft > 0 && (free || Game.canAfford(hand, COSTS.road))) choices.road = Game.legalRoads(view, actingSeat);
      if (!free && p.settlementsLeft > 0 && Game.canAfford(hand, COSTS.settlement)) choices.settlement = Game.legalSettlements(view, actingSeat);
      if (!free && p.citiesLeft > 0 && Game.canAfford(hand, COSTS.city)) choices.city = Game.legalCities(view, actingSeat);
    }
  }
  return {
    ...base,
    game: {
      seat:actingSeat, acting, main, board, choices, hand, hotseat,
      buildings:view.buildings, roads:view.roads, blind:view.blind?.filter(piece => piece.pid === actingSeat),
      phase:state.phase, current:state.current, round:state.round, actions:state.actions, dice:state.dice,
      winner:state.winner, pendingDiscard:state.pendingDiscards[actingSeat] ?? 0,
      trade:state.trade && (state.trade.from === actingSeat || state.trade.to.includes(actingSeat)) ? state.trade : null,
      bank:state.bank, ratios:Object.fromEntries(RES.map(r => [r, Game.tradeRatio(state, actingSeat, r)])),
      canBuy:main && Game.developmentCardsLeft(state) > 0 && Game.canAfford(hand, COSTS.dev),
      dev:state.players[actingSeat]?.dev?.map(c => ({ ...c, name:t(DEV_INFO[c.type].name) })) ?? [],
      playable:acting ? Game.playableDev(state, actingSeat) : [],
      players:state.players.map(p => ({
        id:p.id, name:p.name, color:p.color, kind:p.kind, retired:p.retired, points:Game.victoryPoints(state, p.id, p.id === actingSeat),
        flag:validFlag(p.flag) ? p.flag : patternFlag(p.color, p.id),
        cards:Game.playerHandSize(p), developmentCards:p.devCount ?? p.dev?.length,
        knights:p.knights, roadLength:p.roadLen, connected:net?.presence(p.id),
      })),
      timerSeconds:App.turnTimerSeconds(), deadline:state.turnClock?.deadline,
      vote:net?.currentVote(), history: state.log.slice(-24).map(entry => rich(entry.msg, state.players)),
    },
  };
}

function refresh() { nativePublish(JSON.stringify(snapshot())); }

App.go = function (screen) {
  clearTimeout(this.turnTimer);
  this.turnTimer = null;
  if (this.onLeave) this.onLeave();
  this.onLeave = null;
  this.screen = screen === 'online' ? 'menu' : screen;
  this.listeners = [refresh];
  refresh();
};
App.onMeta = refresh;
App.onLobby = refresh;

function config(settings, online) {
  const result = defaultConfig();
  const preset = PRESETS.find(p => p.id === settings.preset);
  preset?.apply(result);
  if (settings.shape && (settings.shape !== 'classic' || settings.preset === 'classic')) result.map.shape = settings.shape;
  if (settings.custom) Object.assign(result.map, { shape:'custom', custom:settings.custom });
  if (settings.seed) result.seed = settings.seed;
  result.rules.setupRounds = settings.placements ?? 2;
  result.rules.turnTimerSeconds = settings.timer ?? 0;
  result.rules.randomStart = settings.randomStart ?? true;
  if (settings.target != null) result.rules.vpTarget = settings.target;
  for (const id of settings.modes ?? []) MODES.find(mode => mode.id === id)?.set(result, true);

  const guests = online ? App.net.lobbyInfo().players.length : 0;
  const humans = online ? 1 : settings.humans;
  const count = online ? App.net.capacity : humans + settings.bots;
  result.players = Array.from({ length:count }, (_, i) => ({
    name:i === 0 ? settings.name : i < humans ? t('Jugador') + ' ' + (i + 1) : BOT_NAMES[(i - humans) % BOT_NAMES.length],
    kind:i < humans ? 'human' : i <= guests ? 'remote' : 'bot',
    color:PLAYER_COLORS[i], level:'normal', flag:patternFlag(PLAYER_COLORS[i], i),
  }));
  return result;
}

async function room(mode, settings) {
  if (busy) return;
  busy = true;
  refresh();
  const previousGuest = mode === 'join' ? storage(GUEST_SESSION) : null;
  try {
    if (mode === 'reopen') {
      await Net.reopen();
      App.net.onChange = refresh;
      return;
    }
    const net = new Net();
    App.net = net;
    net.onChange = refresh;
    if (mode === 'host') {
      await net.host();
      net.setRoom({ capacity:settings.capacity, hostInfo:{ name: settings.name, color:PLAYER_COLORS[0] } });
      App.go('room');
    } else {
      App.go('room');
      await net.join(settings.code, settings.name, {}, refresh);
    }
  } catch (error) {
    App.net?.close();
    App.net = null;
    if (mode === 'join') storage(GUEST_SESSION, previousGuest);
    App.go('menu');
    const timeout = t('La sala existe pero no se pudo conectar: tu red bloquea la conexión directa. Prueba con otra wifi o con datos móviles.');
    const message = error.message === timeout
      ? gameRuntime.translate('La conexión con el anfitrión agotó el tiempo de espera. Inténtalo de nuevo.')
      : error.message;
    nativeNotice(message, 'error');
  } finally {
    busy = false;
    refresh();
  }
}

globalThis.gameRuntime = {
  start() { setLang(localStorage.getItem('katanittes.lang') ?? 'en'); App.go('menu'); },
  language(id) { setLang(id); refresh(); },
  theme(id, custom, mode) {
    const theme = custom ? readTheme(JSON.parse(custom)) : BUILT_IN_THEMES[id] ?? BUILT_IN_THEMES[DEFAULT_THEME_ID];
    return JSON.stringify(themeDesign(theme, mode));
  },
  importTheme(source) {
    try { return exportTheme(readTheme(JSON.parse(source.replace(/^\ufeff/, '')))); }
    catch { return null; }
  },
  exportTheme(id, custom) {
    return custom || exportTheme(BUILT_IN_THEMES[id] ?? BUILT_IN_THEMES[DEFAULT_THEME_ID]);
  },
  translate(key, values) { return nativeLabel(key, lang, values) ?? t(key, values); },
  catalog() {
    const resourceSprites = Object.fromEntries(RES.map(resource => [resource, resourceSprite(resource)]));
    return JSON.stringify({ languages:LANGS, costs:COSTS, flagPalette:FLAG_PAL, resourceSprites, maps:Object.entries(SHAPES).map(([id, shape]) => ({id, name:shape.name ?? id})),
      presets:PRESETS.map(({id,name}) => ({id,name})), modes:MODES.map(({id,name}) => ({id,name})) });
  },
  startGame(json) { const settings = JSON.parse(json); return App.net?.role === 'host'
    ? App.net.startGame(config(settings, true)) : App.startGame(config(settings, false)); },
  resume() { return App.resume(); },
  room(mode, json) { room(mode, JSON.parse(json)); },
  close() { App.leaveGame({ save: !!App.state }); },
  rematch() { return App.rematch(); },
  setTimer(seconds) { App.setTurnTimerSeconds(seconds); },
  vote(choice) { App.net?.sendVote(choice); },
  send(type, json) {
    const st = App.state;
    if (!st) return false;
    const { seat:pid } = snapshot().game;
    return App.dispatch({ ...JSON.parse(json), type, pid });
  },
  victimChoices(tile) {
    const st = App.state;
    const seat = snapshot().game.seat;
    return JSON.stringify(Game.stealTargets(Game.viewFor(st, seat), seat, tile));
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
