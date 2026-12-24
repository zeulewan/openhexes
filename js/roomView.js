import { pendingActors, playerHandSize, tradeFor, victoryCards, victoryPoints, viewFor } from './engine/game.js';

// Geometry is constant within a match. Hidden terrain and pieces are projected per seat.
const STATIC_KEYS = ['vertices', 'edges', 'sea', 'ports', 'bounds'];
export function staticBoard(st) {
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
      case 'build': {
        const routes = effect.what === 'road' || effect.what === 'ship';
        if (mine || (!effect.hidden && Object.hasOwn(routes ? view.roads : view.buildings, at))) fx.push(effect);
        break;
      }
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
      case 'pirate':
      case 'robber':
        fx.push({ kind });
        break;
      case 'event':
        fx.push({ kind, event: publicEvent(effect.event) });
        break;
      case 'monopoly':
        fx.push(mine ? effect : { ...effect, from:effect.from.filter(([id]) => id === seat) });
        break;
      case 'dice': case 'chaos': case 'award': case 'bankTrade':
      case 'win': case 'flipAll': case 'controller': case 'retired':
        fx.push(effect);
        break;
    }
  }
  return fx;
}

// A spectator has no seat. A negative id passed directly to viewFor would
// grant the omniscient local demo view. Share only the common area in fog.
function spectatorView(st) {
  if (!st.config.modes.fog || st.phase === 'gameOver') return st;
  const views = st.players.filter(p => !p.retired).map(p => viewFor(st, p.id));
  const shared = (kind, key) => views.length > 0 && views.every(view => Object.hasOwn(view[kind], key));
  const pieces = kind => Object.fromEntries(Object.entries(st[kind]).filter(([key]) => shared(kind, key)));
  const tiles = st.board.tiles.map((tile, i) => ({
    ...tile,
    revealed: views.length > 0 && views.every(view => view.board.tiles[i].revealed),
    numRevealed: views.length > 0 && views.every(view => view.board.tiles[i].numRevealed),
  }));
  return { ...st, board: { ...st.board, tiles }, buildings: pieces('buildings'), roads: pieces('roads'),
    ...(st.ships && { ships: pieces('ships') }) };
}

export function guestState(st, seat) {
  const view = seat < 0 ? spectatorView(st) : viewFor(st, seat);
  const { setup, trade } = st;
  const gameOver = st.phase === 'gameOver';
  const robber = view.board.robber;
  const robberHidden = view.board.robberHidden || (robber >= 0 && !view.board.tiles[robber]?.numRevealed);
  const activeSeats = pendingActors(st).filter(pid => !trade || trade.from === seat || pid === seat || pid === trade.from);
  return {
    board: {
      tiles: view.board.tiles.map(tile => ({
        ...tile, res: tile.revealed ? tile.res : null, num: tile.numRevealed ? tile.num : null,
      })),
      robber: robberHidden ? -1 : robber,
      ...(st.ships && { pirate: st.board.pirate }),
      robberHidden,
    },
    players: st.players.map(p => {
      const { id, name, color, kind, level, remote, retired, knights, roadLen, roadsLeft, settlementsLeft, citiesLeft } = p;
      return {
        id, name, color, kind, level, remote, retired, knights, roadLen, roadsLeft, settlementsLeft, citiesLeft,
        ...(st.ships && { shipsLeft: p.shipsLeft }),
        publicPoints: victoryPoints(st, id, false), handCount: playerHandSize(p), devCount: p.dev.length,
        ...(id === seat ? { res: p.res, dev: p.dev } : {}),
        ...(id !== seat && gameOver ? { victoryCardCount: victoryCards(p) } : {}),
        ...(gameOver ? { stats: p.stats } : {}),
      };
    }),
    buildings: view.buildings, roads: view.roads, vision: view.vision,
    ...(st.ships && { ships: view.ships, shipMovedTurn: st.shipMovedTurn }),
    ...(st.phase === 'gold' && { goldQueue: st.goldQueue.slice(0, 1) }),
    blind: st.blind.filter(entry => entry.pid === seat),
    setup: {
      idx: setup.idx, step: setup.step, fixing: setup.fixing, blindActive: setup.blindActive, lastRound: setup.lastRound,
      queue: setup.queue.map(({ pid, round, roadOnly, vid }) => ({ pid, round, roadOnly, ...(pid === seat ? { vid } : {}) })),
      lastVid: seat >= 0 && (st.current === seat || (!setup.blindActive && view.buildings[setup.lastVid])) ? setup.lastVid : null,
    },
    // Public stock is exact. Individual hands are still projected only to their owner.
    bank: { ...st.bank }, exactBank: true, pendingKnight: !!st.pendingKnight,
    devRemaining: st.devDeck.length, devPlayed: st.devPlayed, freeRoads: st.freeRoads,
    phase: st.phase, current: st.current, round: st.round, turn: st.turn, dice: st.dice, paused: !!st.paused,
    pendingDiscards: st.pendingDiscards, activeSeats,
    trade: tradeFor(trade, seat), tradeOpen: !!trade,
    longestRoad: st.longestRoad, largestArmy: st.largestArmy, event: publicEvent(st.event), winner: st.winner,
    log: st.log.filter(entry => !st.config.modes.fog || !String(entry.msg).startsWith('📦 ')).slice(-40),
    rollLog: st.rollLog, stats: { rolls: st.stats.rolls }, actions: st.actions, fx: guestEffects(st, view, seat),
  };
}
