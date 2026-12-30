import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultConfig } from '../js/engine/config.js';
import { applyAction, createGame } from '../js/engine/game.js';
import { sevenTip, turnTip } from '../js/ui/beginner.js';

function rollSeven(rules) {
  const config = defaultConfig();
  Object.assign(config.rules, { randomStart: false, diceMode: 'balanced' }, rules);
  const game = createGame(config);
  Object.assign(game, { phase: 'roll', round: 1, current: 0, diceDeck: [[3, 4]] });
  game.players[0].res.wood = 9;
  assert.ok(applyAction(game, { type: 'roll', pid: 0 }).ok);
  return game;
}

test('seven tips honor the actual hand limit, no-robber games and grace rounds', () => {
  const regular = rollSeven({ handLimit: 8 });
  assert.equal(regular.pendingDiscards[0], 4);
  assert.match(sevenTip(regular), /over 8 resource cards.*rounded down.*moves the robber/);
  const peaceful = rollSeven({ noRobber: true });
  assert.equal(peaceful.phase, 'discard');
  assert.doesNotMatch(sevenTip(peaceful), /moves the robber/);
  const opening = rollSeven({ robberGrace: 2 });
  assert.equal(opening.phase, 'main');
  assert.match(sevenTip(opening), /grace period/);
});

test('the hand lightbulb distinguishes choosing a tile, choosing a victim and watching', () => {
  const game = rollSeven({ handLimit: 10 });
  assert.equal(game.phase, 'robber');
  assert.match(turnTip(game, 0, false), /block a tile/);
  assert.match(turnTip(game, 0, true), /highlighted player/);
  assert.match(turnTip(game, 1, false), /any turn/);
});
