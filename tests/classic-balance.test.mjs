import test from 'node:test';
import assert from 'node:assert/strict';
import { generateBoard } from '../js/engine/board.js';
import { defaultConfig, PLAYER_COLORS } from '../js/engine/config.js';
import { createGame, victoryPoints } from '../js/engine/game.js';

const counts = items => Object.fromEntries(Object.entries(Object.groupBy(items, item => item))
  .map(([key, values]) => [key, values.length]));

function setup(shape, seats) {
  const c = defaultConfig();
  c.map.shape = shape;
  c.players = PLAYER_COLORS.slice(0, seats).map((color, i) => ({ color, name: 'P' + i, kind: 'human' }));
  c.seed = 913;
  return c;
}

for (const [shape, seats] of [['classic', 4], ['extended', 6]]) {
  const classic = shape === 'classic';
  test(shape + ' uses balanced terrain, tokens and disjoint coastal ports', () => {
    const c = setup(shape, seats);
    const terrain = classic
      ? { wood: 4, brick: 3, wheat: 4, sheep: 4, ore: 3, desert: 1 }
      : { wood: 6, brick: 5, wheat: 6, sheep: 6, ore: 5, desert: 2 };
    const numbers = classic
      ? { 2: 1, 3: 2, 4: 2, 5: 2, 6: 2, 8: 2, 9: 2, 10: 2, 11: 2, 12: 1 }
      : { 2: 2, 3: 3, 4: 3, 5: 3, 6: 3, 8: 3, 9: 3, 10: 3, 11: 3, 12: 2 };
    const ports = { wood: 1, brick: 1, wheat: 1, sheep: classic ? 1 : 2, ore: 1, any: classic ? 4 : 5 };
    for (let seed = 1; seed <= 128; seed++) {
      const b = generateBoard(c, { s: seed });
      assert.deepEqual(counts(b.tiles.map(t => t.res)), terrain);
      assert.deepEqual(counts(b.tiles.filter(t => t.res !== 'desert').map(t => t.num)), numbers);
      assert.ok(b.tiles.every(t => t.res !== 'desert' || t.num == null));
      assert.equal(b.tiles[b.robber].res, 'desert');
      for (const edge of b.edges) {
        if (edge.hexes.length !== 2) continue;
        assert.ok(!edge.hexes.every(i => [6, 8].includes(b.tiles[i].num)), 'adjacent red tokens for seed ' + seed);
      }
      assert.deepEqual(counts(b.ports.map(p => p.type)), ports);
      for (const p of b.ports) {
        const edge = b.edges[p.edge];
        assert.equal(edge.hexes.length, 1);
        assert.equal(p.ratio, p.type === 'any' ? 3 : 2);
        assert.equal(b.vertices[edge.a].port, p.id);
        assert.equal(b.vertices[edge.b].port, p.id);
      }
    }
  });

  test(shape + ' starts with the standard bank, development deck and player pieces', () => {
    const s = createGame(setup(shape, seats));
    assert.equal(s.config.rules.vpTarget, 10);
    assert.deepEqual(Object.values(s.bank), Array(5).fill(classic ? 19 : 24));
    assert.deepEqual(counts(s.devDeck), classic
      ? { knight: 14, vp: 5, roadBuilding: 2, monopoly: 2, yearOfPlenty: 2 }
      : { knight: 20, vp: 5, roadBuilding: 3, monopoly: 3, yearOfPlenty: 3 });
    for (const p of s.players) {
      assert.deepEqual([p.roadsLeft, p.settlementsLeft, p.citiesLeft], [15, 5, 4]);
      assert.equal(victoryPoints(s, p.id), 0);
    }
    s.buildings = { 0: { type: 'settlement', owner: 0 }, 5: { type: 'city', owner: 0 } };
    s.longestRoad.owner = s.largestArmy.owner = 0;
    s.players[0].dev = [{ type: 'vp' }];
    assert.equal(victoryPoints(s, 0, false), 7);
    assert.equal(victoryPoints(s, 0), 8);
  });
}

test('Extended respects custom port density and desert count', () => {
  const c = setup('extended', 5);
  c.map.deserts = 1;
  c.map.ports = 'none';
  const b = generateBoard(c, { s: c.seed });
  assert.equal(b.ports.length, 0);
  assert.equal(b.tiles.filter(t => t.num != null).length, 29);
  assert.equal(b.tiles.filter(t => t.res === 'desert').length, 1);
});
