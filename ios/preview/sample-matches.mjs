// Run from the workspace root. Emit disposable local saves for the preview build.
import assert from 'node:assert/strict';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const source = path => import(pathToFileURL(process.cwd() + '/' + path));
const { previewMatch } = await source('js/ui/previewMatch.js');
const { PLAYER_COLORS } = await source('js/engine/config.js');
const game = await source('js/engine/game.js');

function act(state, action) {
  const result = game.applyAction(state, action);
  assert.ok(result.ok, 'Invalid sample move: ' + action.type);
  state.fx = [];
}

function island(seats) {
  const base = previewMatch();
  // Put the local settlement at the other end of its road, on the sheep port.
  delete base.buildings[45];
  assert.ok(game.canBuildSettlement(base, 0, 46));
  base.buildings[46] = { owner: 0, type: 'settlement' };
  if (seats === 4) return base;

  // Keep the same island for comparisons, but use the larger deck and bank.
  base.config.players.push({ name: 'Robin', kind: 'bot', color: PLAYER_COLORS[4], level: 'normal' });
  const state = game.createGame(base.config);
  assert.deepEqual(state.board, base.board);
  state.buildings = base.buildings;
  state.roads = base.roads;
  for (const [vertex, edge] of [[2, 9], [23, 27]]) {
    assert.ok(game.canSetupSettlement(state, 4, vertex));
    state.buildings[vertex] = { owner: 4, type: 'settlement' };
    assert.ok(game.canBuildRoad(state, 4, edge));
    state.roads[edge] = 4;
  }
  return state;
}

function fixture(seats, awards) {
  const state = island(seats);
  // "demo" also excludes the match from autosave and account statistics.
  Object.assign(state, { demo: { speed: 950 }, phase: 'main', turn: 6 * seats + 1, round: 7, setup: null, fx: [] });
  state.config.rules.turnTimerSeconds = 180;
  const robber = state.board.tiles.find(tile => tile.num === 8).id;
  const cards = [
    ['knight', 'roadBuilding', 'yearOfPlenty', 'monopoly', 'vp'],
    ['knight'], [], ['knight', 'vp'], ['monopoly'],
  ];
  if (awards) {
    // Play three real knights in earlier rounds, before dealing resource hands.
    state.config.rules.vpTarget = 12;
    cards[0].unshift('knight', 'knight', 'knight');
  }
  for (const player of state.players) {
    const id = player.id;
    player.name = ['Alex', 'Morgan', 'Sam', 'Jamie', 'Robin'][id];
    state.config.players[id].name = player.name;
    for (const type of cards[id]) {
      const index = state.devDeck.indexOf(type);
      assert.notEqual(index, -1);
      state.devDeck.splice(index, 1);
      player.dev.push({ type, turn: 1 });
    }
    player.roadsLeft -= Object.values(state.roads).filter(owner => owner === id).length;
    for (const piece of Object.values(state.buildings)) {
      if (piece.owner !== id) continue;
      if (piece.type === 'city') player.citiesLeft--;
      else player.settlementsLeft--;
    }
    player.roadLen = game.longestRoadPath(state, id).length;
  }
  if (awards) {
    state.round -= 3;
    state.turn -= 3 * seats;
    for (const tile of [8, 9, robber]) {
      act(state, { type: 'playDev', pid: 0, card: 'knight' });
      act(state, { type: 'moveRobber', pid: 0, tile });
      state.devPlayed = false;
      state.round++;
      state.turn += seats;
    }
    assert.deepEqual(state.largestArmy, { owner: 0, count: 3 });
  } else state.board.robber = robber;
  for (const player of state.players) {
    player.res = player.id === 0
      ? { wood: awards ? 6 : 5, brick: awards ? 5 : 4, sheep: 2, wheat: 3, ore: 3 }
      : { wood: 2, brick: 2, sheep: 1, wheat: 1, ore: 2 };
    for (const [resource, count] of Object.entries(player.res)) state.bank[resource] -= count;
  }
  state.longestRoad = { owner: 1, len: state.players[1].roadLen };
  if (awards) act(state, { type: 'build', pid: 0, what: 'road', at: 37 });
  // Complete a route to an empty intersection so every build option is legal.
  act(state, { type: 'build', pid: 0, what: 'road', at: 19 });
  assert.equal(state.longestRoad.owner, awards ? 0 : 1);
  assert.equal(game.visibleLongestRoad(state).length, awards ? 6 : 5);
  assert.equal(game.victoryPoints(state, 0), awards ? 9 : 5);
  assert.equal(game.tradeRatio(state, 0, 'sheep'), 2);
  assert.equal(game.tradeRatio(state, 0, 'wood'), 4);
  assert.ok(game.legalSettlements(state, 0).length);
  assert.ok(game.legalRoads(state, 0).length);
  assert.ok(game.legalCities(state, 0).length);
  return state;
}

function sample(mode, state) {
  if (mode === 'watch' || mode === 'offer') {
    state.current = 1;
    state.turn++;
    // A passive seat holds the scene. No room or transport is created.
    for (const player of state.players.slice(1)) {
      player.kind = 'remote';
      state.config.players[player.id].kind = 'remote';
    }
  }
  // Stress the narrowest roster with both ordinary and 24-character names.
  if (mode === 'watch') {
    const names = ['WanderingMerchantOfMilan', 'MistyHarbour'];
    assert.equal(names[0].length, 24);
    names.forEach((name, i) => {
      state.players[i + 2].name = state.config.players[i + 2].name = name;
    });
  }
  if (mode === 'roll') {
    state.phase = 'roll';
    return state;
  }
  state.dice = mode === 'discard' ? [3, 4] : [4, 2];
  const sum = state.dice[0] + state.dice[1];
  state.stats.rolls[sum]++;
  state.rollLog.push({ pid: state.current, sum });
  state.log.push({ turn: state.turn, pid: state.current, msg: { t: '🎲 @{p} rolls {n}.', p: { p: state.current, n: sum } } });
  if (mode === 'offer') {
    act(state, { type: 'proposeTrade', pid: 1, give: { brick: 1, ore: 1 }, get: { wood: 2 } });
  } else if (mode === 'discard') {
    state.phase = 'discard';
    for (const player of state.players) {
      const count = game.playerHandSize(player);
      if (count > state.config.rules.handLimit) state.pendingDiscards[player.id] = Math.floor(count / 2);
    }
  } else if (mode === 'steal') {
    act(state, { type: 'playDev', pid: 0, card: 'knight' });
    // Top-center ore hex. The native chooser opens for Morgan or Jamie.
    assert.ok(game.legalRobberTiles(state, 0).includes(12));
    assert.deepEqual(game.stealTargets(state, 0, 12), [1, 3]);
  }
  return state;
}

const modes = ['turn', 'watch', 'trade', 'offer', 'discard', 'build', 'dev', 'roll', 'steal', 'alerts'];
const samples = {};
for (const seats of [4, 5]) {
  for (const awards of [false, true]) {
    const base = JSON.stringify(fixture(seats, awards));
    const suffix = (seats === 5 ? '5' : '') + (awards ? 'Awards' : '');
    for (const mode of modes) samples[mode + suffix] = sample(mode, JSON.parse(base));
  }
}
process.stdout.write(JSON.stringify(samples) + '\n');
