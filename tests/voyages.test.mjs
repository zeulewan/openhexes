import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConfig, PRESETS, PLAYER_COLORS, selectMap } from '../js/engine/config.js';
import { RES } from '../js/engine/constants.js';
import { applyAction, createGame, legalSetupSettlements, pendingActors, setupError } from '../js/engine/game.js';

function config(players = 4) {
  const c = defaultConfig();
  c.players = PLAYER_COLORS.slice(0, players).map((color, i) => ({ color, kind: 'human', name: 'P' + i }));
  c.seed = 1201;
  c.rules.randomStart = false;
  PRESETS.find(p => p.id === 'seafaring').apply(c);
  return c;
}

test('the two sailing maps use distinct defaults and retain manual target overrides', () => {
  const c = config();
  assert.equal(c.map.shape, 'homeWaters');
  assert.equal(c.rules.vpTarget, 14);
  assert.equal(c.map.gold, 2);
  selectMap(c, 'tradeWinds');
  assert.equal(c.rules.vpTarget, 13);
  assert.equal(c.map.gold, 0);
  assert.equal(c.map.deserts, 0);
  const s = createGame(c);
  assert.ok(s.board.robber >= 0 && s.board.pirate >= 0);
  assert.equal(new Set(legalSetupSettlements(s, 0).map(v => s.board.vertices[v].island)).size, 4);
  selectMap(c, 'classic');
  assert.equal(c.rules.vpTarget, 10);
  assert.deepEqual(c.map, defaultConfig().map);
  c.rules.vpTarget = 17;
  selectMap(c, 'homeWaters');
  assert.equal(c.rules.vpTarget, 17);
});

test('Home Waters reserves the outer islands for sailing even during secret setup', () => {
  for (let count = 2; count <= 8; count++) {
    const c = config(count);
    c.rules.setupRounds = 3;
    for (let seed = 1; seed <= 10; seed++) {
      c.seed = seed;
      c.modes.blindfold = seed % 2 === 1;
      const s = createGame(c);
      assert.equal(setupError(s), null);
      const island = tile => s.board.vertices[tile.verts[0]].island;
      const home = s.board.tiles.filter(tile => island(tile) === 0);
      assert.ok(RES.every(r => home.some(t => t.res === r)));
      assert.equal(s.board.tiles.filter(t => t.res === 'gold' && island(t) !== 0).length, 2);
      const options = legalSetupSettlements(s, 0);
      assert.ok(options.every(v => s.board.vertices[v].island === 0));
      const extra = s.board.vertices.find(v => v.offshore);
      assert.ok(!applyAction(s, { type: 'placeSettlement', vid: extra.id, pid: 0 }).ok);
    }
  }
});

function goldRoll() {
  const c = config();
  c.rules.diceMode = 'balanced';
  const s = createGame(c);
  Object.assign(s, { phase: 'roll', turn: 1, round: 1, diceDeck: [[2, 3]] });
  const tile = s.board.tiles.find(t => t.res === 'gold');
  for (const other of s.board.tiles) other.num = other === tile ? 5 : 4;
  s.board.robber = -1;
  s.buildings[tile.verts[0]] = { type: 'city', owner: 1 };
  s.buildings[tile.verts[3]] = { type: 'settlement', owner: 0 };
  assert.ok(applyAction(s, { type: 'roll', pid: 0 }).ok);
  return s;
}

test('gold lets each producer pick, a city can split its choices, and no one can spend an empty supply', () => {
  let s = goldRoll();
  const pick = (pid, res) => applyAction(s, { type: 'chooseGold', pid, res }).ok;
  assert.deepEqual(pendingActors(s), [0]);
  assert.ok(!pick(1, 'wood'));
  assert.ok(!pick(0, 'gold'));
  assert.ok(!applyAction(s, { type: 'endTurn', pid: 0 }).ok);
  assert.ok(pick(0, 'wood'));
  assert.deepEqual(pendingActors(s), [1]);
  s.bank.ore = 0;
  assert.ok(!pick(1, 'ore'));
  assert.ok(pick(1, 'wheat'));
  s = JSON.parse(JSON.stringify(s));
  assert.ok(pick(1, 'brick'));
  assert.equal(s.players[0].res.wood, 1);
  assert.equal(s.players[1].res.wheat, 1);
  assert.equal(s.players[1].res.brick, 1);
  assert.equal(s.players[1].stats.gained, 2);
  assert.equal(s.phase, 'main');
  assert.equal(s.current, 0);
  assert.ok(!pick(1, 'brick'));
});

test('the last bank card and player removal cannot strand a gold choice', () => {
  const s = goldRoll();
  s.bank = { wood: 0, wheat: 0, ore: 0, brick: 0, sheep: 1 };
  assert.ok(applyAction(s, { type: 'chooseGold', pid: 0, res: 'sheep' }).ok);
  assert.equal(s.phase, 'main');
  const next = goldRoll();
  assert.ok(applyAction(next, { type: 'retirePlayer', pid: 0 }).ok);
  assert.deepEqual(pendingActors(next), [1]);
  for (let i = 0; i < 2; i++) assert.ok(applyAction(next, { type: 'chooseGold', pid: 1, res: 'ore' }).ok);
  assert.equal(next.current, 1);
  assert.equal(next.phase, 'roll');
});

test('recalling a pirate frees the water without stealing or relocating the robber', () => {
  const s = createGame(config());
  s.phase = 'robber';
  const robber = s.board.robber;
  const target = s.board.sea[s.board.pirate].edges[1];
  s.ships[target] = 0;
  s.roads[target] = 1;
  s.players[1].res.ore = 1;
  const recall = { type: 'movePirate', pid: 0, tile: -1 };
  assert.ok(applyAction(s, recall).ok);
  assert.equal(s.phase, 'main');
  assert.equal(s.board.pirate, -1);
  assert.equal(s.board.robber, robber);
  assert.equal(s.players[1].res.ore, 1);
  s.phase = 'robber';
  assert.ok(!applyAction(s, recall).ok);
});
