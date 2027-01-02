import test from 'node:test';
import assert from 'node:assert/strict';
import { prepareTradeDock } from '../js/ui/tableLayout.js';
import { currentMarket, tradeDraft, tradeReceipt } from '../js/ui/tradePanel.js';

function match() {
  return {
    players: ['Sam', 'Morgan', 'Alex'].map(name => ({ name, res: { wood: 1 } })),
    turn: 4, phase: 'main', current: 0,
    trade: { id: 3, from: 0, to: [1, 2], give: { wood: 1 }, get: { ore: 1 }, responses: { 1: 'accept', 2: 'reject' } }
  };
}

test('the table shows one offer from each seat’s perspective and only exposes its own reply to a recipient', () => {
  const state = match();
  const sender = currentMarket({}, state, 0);
  assert.deepEqual(sender.offer.responses, { 1: 'accept', 2: 'reject' });
  const viewer = currentMarket({}, state, 1);
  assert.deepEqual(viewer.offer.responses, { 1: 'accept' });
  assert.deepEqual(viewer.give, sender.get);
  assert.deepEqual(viewer.get, sender.give);
  assert.equal(currentMarket({}, state, -1), null);
  assert.equal(currentMarket({}, state, 1, true), null);
  assert.equal(currentMarket({ hiddenOffer: 3 }, state, 1), null);
  assert.equal(currentMarket({ hiddenOffer: 2 }, state, 1).offer.id, 3);
});

test('a draft cannot cross a turn, seat, phase or outstanding offer', () => {
  const state = match();
  const draft = tradeDraft(state, 0, 'wood');
  assert.equal(draft.give.wood, 1);
  assert.equal(draft.tab, 'players');
  assert.equal(tradeDraft(state, 1).tab, 'bank');
  const ui = { market: draft };
  assert.equal(currentMarket(ui, state, 0).mode, 'pending');
  assert.equal(ui.market, null);
  state.trade = null;
  assert.equal(currentMarket({ market: draft }, state, 0).mode, 'draft');
  assert.equal(currentMarket({ market: draft }, state, 1), null);
  assert.equal(currentMarket({ market: draft }, { ...state, turn: 5 }, 0), null);
  assert.equal(currentMarket({ market: draft }, { ...state, phase: 'discard' }, 0), null);
});

test('receipts mirror the confirmed transfer and stay private to the two parties', () => {
  const state = match();
  const effect = { a: 0, b: 1, give: state.trade.give, get: state.trade.get };
  assert.equal(tradeReceipt(state, 2, effect), null);
  assert.equal(tradeReceipt(state, 0, effect).receipt, 'Morgan');
  assert.deepEqual(tradeReceipt(state, 1, effect).give, effect.get);
});

test('trade dock reverses at its current height, skips redraws and honors reduced motion', t => {
  const previous = globalThis.matchMedia;
  t.after(() => { globalThis.matchMedia = previous; });
  let open = false, height = 220, reduced = false, active;
  globalThis.matchMedia = query => ({ matches: reduced && query.includes('reduced-motion') });
  const game = { hasAttribute: name => name === 'data-trading' && open };
  const dock = {
    getBoundingClientRect: () => ({ height }),
    getAnimations: () => active ? [active] : [],
    animate(frames, { id }) { active = { id, frames, cancel() { active = null; } }; },
  };
  const content = { firstElementChild: {}, parentElement: dock, querySelectorAll: () => [], querySelector: () => null };

  const expand = prepareTradeDock(game, content, true);
  open = true;
  height = 340;
  expand();
  assert.deepEqual(active.frames.height, ['220px', '340px']);
  assert.equal(prepareTradeDock(game, content, true), undefined);
  height = 275;
  const collapse = prepareTradeDock(game, content, false);
  assert.equal(active, null);
  open = false;
  height = 220;
  collapse();
  assert.deepEqual(active.frames.height, ['275px', '220px']);
  reduced = true;
  assert.equal(prepareTradeDock(game, content, true), undefined);
});
