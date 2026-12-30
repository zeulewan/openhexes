import assert from 'node:assert/strict';
import test from 'node:test';
import { bankTip } from '../js/ui/beginner.js';
import { logInk } from '../js/ui/palette.js';
import { PLAYER_COLORS } from '../js/engine/config.js';
import { COLOR_MODES, visionColors } from '../js/colorVision.js';
import { BUILT_IN_THEMES, luminance, themeDesign } from '../js/themeDefinitions.js';
import { setLang } from '../js/i18n.js';

function state() {
  return {
    players: [{ res: { wood: 2, brick: 3, sheep: 0, wheat: 1, ore: 5 } }],
    buildings: { 0: { owner: 0 }, 1: { owner: 1 } },
    board: { vertices: [{ port: 0 }, { port: 1 }], ports: [{ type: 'wood' }, { type: 'any' }] },
    bank: { wood: 5, brick: 3, sheep: 0, wheat: 1, ore: 0 },
  };
}

test('beginner trade hints use owned ports, stock, selection order and event prices', () => {
  const st = state();
  const tip = (give, get) => bankTip(st, 0, give, get);
  assert.equal(tip(null, null), null);
  assert.equal(tip(null, 'wheat').text, 'Give 2 Wood or 4 Ore for 1 Wheat.');
  assert.equal(tip('wood', null).text, 'Give 2 Wood for 1 Brick or 1 Wheat.');
  assert.equal(tip('ore', 'wood').text, 'Give 4 Ore for 1 Wood.');
  assert.ok(tip(null, 'sheep').warning);
  st.event = { id: 'fairTrade' };
  assert.equal(tip(null, 'wheat').text, 'Give 2 Wood, 3 Brick, or 3 Ore for 1 Wheat.');
  st.players[0].res = { wood: 2 };
  assert.ok(tip(null, 'wood').warning);
  st.bank = { wood: 1 };
  assert.ok(tip('wood', null).warning);
});

test('both selection orders use localized alternatives', () => {
  try {
    for (const [locale, word] of Object.entries({ es: 'o', pt: 'ou', fr: 'ou', de: 'oder', it: 'o' })) {
      setLang(locale);
      assert.ok(bankTip(state(), 0, null, 'wheat').text.includes(' ' + word + ' '));
      assert.ok(bankTip(state(), 0, 'wood', null).text.includes(' ' + word + ' '));
    }
  } finally { setLang('en'); }
});

test('log ink keeps each readable seat color across light, dark and colorblind modes', () => {
  for (const theme of Object.values(BUILT_IN_THEMES)) for (const mode of ['light', 'dark']) {
    const panel = themeDesign(theme, mode).colors.panel;
    const bg = luminance(panel);
    const contrast = c => (Math.max(bg, luminance(c)) + .05) / (Math.min(bg, luminance(c)) + .05);
    for (const vision of COLOR_MODES) for (const color of visionColors(PLAYER_COLORS, vision)) {
      const ink = logInk(color, panel);
      assert.ok(contrast(ink) >= 4.5);
      if (contrast(color) >= 4.5) assert.equal(ink, color);
    }
  }
});
