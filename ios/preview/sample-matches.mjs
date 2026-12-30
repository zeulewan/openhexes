// Run from the workspace root. Emit disposable local saves for the preview build.
import assert from 'node:assert/strict';
import process from 'node:process';
import { pathToFileURL } from 'node:url';

const source = path => import(pathToFileURL(process.cwd() + '/' + path));
const { previewMatch } = await source('js/ui/previewMatch.js');
const game = await source('js/engine/game.js');

function act(state, action) {
  const result = game.applyAction(state, action);
  assert.ok(result.ok, 'Invalid sample move: ' + action.type);
  state.fx = [];
}

function fixture() {
  const state = previewMatch();
  // "demo" also excludes the match from autosave and account statistics.
  Object.assign(state, { demo: { speed: 950 }, phase: 'main', turn: 25, round: 7, setup: null, fx: [] });
  state.config.rules.turnTimerSeconds = 180;
  state.board.robber = state.board.tiles.find(tile => tile.num === 8).id;
  const cards = [
    ['knight', 'roadBuilding', 'yearOfPlenty', 'monopoly', 'vp'],
    ['knight'], [], ['knight', 'vp'],
  ];
  for (const player of state.players) {
    const id = player.id;
    player.name = ['Alex', 'Morgan', 'Sam', 'Jamie'][id];
    state.config.players[id].name = player.name;
    player.res = id === 0
      ? { wood: 5, brick: 4, sheep: 2, wheat: 3, ore: 3 }
      : { wood: 2, brick: 2, sheep: 1, wheat: 1, ore: 2 };
    for (const [resource, count] of Object.entries(player.res)) state.bank[resource] -= count;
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
  state.longestRoad = { owner: 1, len: state.players[1].roadLen };
  // Complete a route to an empty intersection so every build option is legal.
  act(state, { type: 'build', pid: 0, what: 'road', at: 19 });
  assert.ok(game.legalSettlements(state, 0).length);
  assert.ok(game.legalRoads(state, 0).length);
  assert.ok(game.legalCities(state, 0).length);
  return state;
}

function sample(mode) {
  const state = fixture();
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
process.stdout.write(JSON.stringify(Object.fromEntries(modes.map(mode => [mode, sample(mode)]))) + '\n');
