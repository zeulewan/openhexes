import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { SAVE_KEY } from '../js/app.js';
import { defaultConfig } from '../js/engine/config.js';
import { createGame } from '../js/engine/game.js';

function resumeMatch(state) {
  const saves = new Map([[SAVE_KEY, JSON.stringify(state)]]);
  const context = {
    localStorage: {
      getItem: key => saves.get(key) ?? null,
      setItem: (key, value) => saves.set(key, value),
      removeItem: key => saves.delete(key),
    },
    nativePublish: json => { context.game = JSON.parse(json).game; },
    nativeNotice: message => assert.fail(message),
    clearTimeout, setTimeout, structuredClone,
  };
  const source = readFileSync(new URL('../ios/OpenHexes/GameRuntime.js', import.meta.url), 'utf8');
  runInNewContext(source, context);
  context.gameRuntime.start();
  assert.ok(context.gameRuntime.resume());
  return context;
}

test('the native hand includes the original action and victory card faces without revealing rival hands', () => {
  const state = beforeLastPurchase();
  const cards = ['knight', 'roadBuilding', 'monopoly', 'yearOfPlenty', 'vp', 'vp', 'vp', 'vp', 'vp'];
  state.players[0].dev = cards.map(type => ({ type, turn: 1 }));
  const { game } = resumeMatch(state);
  const faces = game.dev.map(card => card.face);
  assert.deepEqual(faces, ['knight', 'roadBuilding', 'monopoly', 'yearOfPlenty', 'chapel', 'library', 'market', 'palace', 'university']);
  for (const face of [...faces, 'back']) {
    const asset = readFileSync(new URL('../assets/themes/tabletop/development/' + face + '.webp', import.meta.url));
    assert.equal(asset.toString('ascii', 8, 12), 'WEBP');
    // The reader shows the original frame directly, including the transparent corners.
    assert.equal(asset.toString('ascii', 12, 16), 'VP8X', face);
    assert.ok(asset[20] & 0x10, face + ' needs an alpha channel');
    const width = asset.readUIntLE(24, 3) + 1;
    const height = asset.readUIntLE(27, 3) + 1;
    assert.ok(width >= 1080 && height >= 1620, face + ' needs a full-size portrait scan');
  }
  assert.equal(game.players[1].dev, undefined);
});

test('iPhone shows a complete visible winning road and only marks newly placed buildings for settling', () => {
  const config = defaultConfig();
  config.rules.randomStart = false;
  config.players.forEach(player => { player.kind = 'human'; });
  const state = createGame(config);
  const route = state.board.edges.filter(edge => edge.hexes.includes(0)).map(edge => edge.id);
  for (const id of route) state.roads[id] = 1;
  state.longestRoad = { owner: 1, len: 6 };
  state.players[1].roadLen = 6;
  const { game } = resumeMatch(state);
  assert.deepEqual(new Set(game.winningRoad), new Set(route));
  assert.equal(game.roadHolder, 1);
  assert.equal(game.placedBuilding, undefined);
  state.config.modes.fog = true;
  assert.deepEqual(resumeMatch(state).game.winningRoad, []);

  const session = resumeMatch(createGame(config));
  const vid = session.game.choices.placeSettlement[0];
  assert.ok(session.gameRuntime.send('placeSettlement', JSON.stringify({ vid })));
  assert.equal(session.game.placedBuilding, vid);
  const eid = session.game.choices.placeRoad[0];
  assert.ok(session.gameRuntime.send('placeRoad', JSON.stringify({ eid })));
  assert.equal(session.game.placedBuilding, undefined);
});

function beforeLastPurchase() {
  const config = defaultConfig();
  config.seed = 45;
  config.rules.randomStart = false;
  const state = createGame(config);
  Object.assign(state, { phase: 'main', turn: 13, round: 4 });
  state.stats.rolls = [0, 0, 1, 0, 1, 2, 1, 3, 0, 2, 1, 1, 1];
  for (const id of [0, 4, 8]) state.buildings[id] = { owner: 0, type: 'city' };
  state.buildings[13] = { owner: 1, type: 'settlement' };
  state.buildings[17] = { owner: 1, type: 'city' };
  state.largestArmy = { owner: 0, count: 3 };
  state.players[0].knights = 3;
  Object.assign(state.players[0].res, { sheep: 1, wheat: 1, ore: 1 });
  state.players[0].dev = [{ type: 'vp', turn: 3 }];
  state.devDeck = ['vp'];
  state.longestRoad = { owner: 1, len: 5 };
  state.players[1].roadLen = 5;
  state.players[1].dev = [{ type: 'vp', turn: 2 }, { type: 'vp', turn: 6 }, { type: 'knight', turn: 10 }];
  Object.assign(state.players[1].stats, { gained: 18, stolen: 2 });
  return state;
}

test('iPhone reveals opponents’ victory points and dice totals only at game end', () => {
  const session = resumeMatch(beforeLastPurchase());
  assert.deepEqual(session.game.players.map(p => p.points), [9, 5, 0, 0]);
  assert.equal(session.game.players[1].finalScore, undefined);
  assert.equal(session.game.finalRolls, undefined);
  assert.ok(session.gameRuntime.send('buyDev', '{}'));
  const { game } = session;
  assert.equal(game.winner, 0);
  assert.deepEqual(game.players.map(p => p.points), [10, 7, 0, 0]);
  assert.deepEqual(game.players[1].finalScore, {
    settlements: 1, cities: 1, victoryCards: 2, largestArmy: false, longestRoad: true, stolen: 2, gained: 18,
  });
  assert.equal(game.players[0].finalScore.largestArmy, true);
  assert.equal(game.turn, 13);
  assert.deepEqual(game.finalRolls, [1, 0, 1, 2, 1, 3, 0, 2, 1, 1, 1]);
  assert.ok(session.gameRuntime.rematch());
  assert.equal(session.game.winner, null);
  assert.equal(session.game.players[0].finalScore, undefined);
});

test('iPhone uses the final victory card count when a remote hand stays private', () => {
  const state = beforeLastPurchase();
  state.phase = 'gameOver';
  state.winner = 0;
  state.players[0].dev.push({ type: 'vp', turn: state.turn });
  const rival = state.players[1];
  Object.assign(rival, { publicPoints: 5, devCount: 3, victoryCardCount: 2 });
  delete rival.dev;
  const { game } = resumeMatch(state);
  assert.equal(game.players[1].points, 7);
  assert.equal(game.players[1].finalScore.victoryCards, 2);
  assert.equal(game.players[1].dev, undefined);
});
