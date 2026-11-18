import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  BUILT_IN_THEMES, DEFAULT_THEME_ID, MAX_THEME_BYTES, exportTheme, parseTheme,
  readThemePreferences, resolveColorMode, themeColorScheme, themeDesign, themeProperties
} from '../js/themeDefinitions.js';

const base = { version: 1, name: 'Coast at Dusk', base: 'moonlit-harbor' };
const parse = (value) => parseTheme(JSON.stringify(value));

test('the six designs have independent surface and board palettes with readable labels', () => {
  assert.equal(Object.keys(BUILT_IN_THEMES).length, 6);
  assert.equal(BUILT_IN_THEMES[DEFAULT_THEME_ID].name, 'Classic Tabletop');
  assert.equal(themeColorScheme(BUILT_IN_THEMES['moonlit-harbor'].colors.background), 'dark');

  const props = Object.values(BUILT_IN_THEMES).map((theme) => themeProperties(themeDesign(theme)));
  assert.equal(new Set(props.map((p) => p['--board-sea'])).size, props.length);
  assert.equal(new Set(props.map((p) => p['--theme-panel'])).size, props.length);

  for (const theme of Object.values(BUILT_IN_THEMES)) {
    for (const mode of ['light', 'dark']) {
      const { name, texture, colors } = themeDesign(theme, mode);
      assert.equal(texture, theme.texture);
      assert.equal(themeColorScheme(colors.background), mode);
      assert.equal(colors.sea, theme.colors.sea);
      for (const [foreground, background] of [
        [colors.text, colors.panel], [colors.text, colors.raised], [colors.muted, colors.panel],
        [colors.tokenInk, colors.token], [colors.hot, colors.token],
        [colors.accentInk, colors.accent], [colors.actionInk, colors.action]
      ]) assert.ok(contrast(foreground, background) >= 4.5, name + ' ' + mode + ' ' + foreground + ' on ' + background);
    }
  }
});

test('custom palette overrides inherit missing settings and export cleanly', () => {
  const imported = parse({ ...base, colors: { sea: '#204968', wood: '#606F5D' }, typography: 'atlas' });
  const resolved = themeDesign(imported);
  assert.equal(resolved.texture, 'moonlit');
  assert.equal(resolved.typography, 'atlas');
  assert.equal(resolved.colors.sea, '#204968');
  assert.equal(resolved.colors.wood, '#606f5d');
  assert.equal(resolved.colors.token, BUILT_IN_THEMES['moonlit-harbor'].colors.token);
  assert.deepEqual(parseTheme(exportTheme(imported)), imported);
  for (const theme of Object.values(BUILT_IN_THEMES)) {
    for (const mode of ['light', 'dark']) {
      assert.deepEqual(themeDesign(parseTheme(exportTheme(theme)), mode), themeDesign(theme, mode));
    }
  }
});

test('imported themes can override each mode while keeping their own board colors', () => {
  const imported = parse({
    ...base, colors: { sea: '#204968', text: '#eee7da' },
    modes: { light: { accent: '#704c20' }, dark: { seaDeep: '#25365F' } }
  });
  const light = themeDesign(imported, 'light').colors;
  const dark = themeDesign(imported, 'dark').colors;
  assert.equal(light.sea, '#204968');
  assert.equal(dark.sea, '#204968');
  assert.equal(light.accent, '#704c20');
  assert.equal(dark.seaDeep, '#25365f');
  assert.equal(dark.text, '#eee7da');
  assert.equal(themeColorScheme(light.background), 'light');
  assert.deepEqual(parseTheme(exportTheme(imported)), imported);
});

test('imports reject schema violations, CSS injection, and oversized inputs', () => {
  for (const bad of [
    { ...base, version: 2 },
    { ...base, name: '\u202eHidden' },
    { ...base, id: 'classic-tabletop' },
    { ...base, base: '__proto__' },
    { ...base, colors: { constructor: '#aabbcc' } },
    { ...base, colors: { text: '#ffffff; position: fixed' } },
    { ...base, colors: { sea: 'url(https://example.com/img.png)' } },
    { ...base, colors: { '--theme-bg': '#112233' } },
    { ...base, modes: { system: { text: '#ffffff' } } },
    { ...base, modes: { dark: { text: ['#ffffff'] } } },
    { ...base, modes: { light: { '--theme-text': '#ffffff' } } },
    { ...base, typography: 'url(https://example.com/font.woff2)' },
    { ...base, texture: 'waves; animation: draw 1s' }
  ]) assert.throws(() => parse(bad), TypeError);
  assert.throws(() => parseTheme(' '.repeat(MAX_THEME_BYTES) + JSON.stringify(base)), TypeError);
  assert.throws(() => parseTheme('å'.repeat(MAX_THEME_BYTES / 2 + 1)), TypeError);
  assert.throws(() => parseTheme('this is not JSON'), SyntaxError);
  assert.equal(parseTheme('\ufeff' + JSON.stringify(base)).name, base.name);
});

test('restoration skips corrupt or duplicate themes and safely resets a missing active choice', () => {
  const valid = { id: 'custom-1', theme: base };
  const persisted = {
    active: 'custom-3',
    custom: [valid, valid, { id: '__proto__', theme: base }, { id: 'custom-3', theme: {} }]
  };
  assert.deepEqual(readThemePreferences(persisted), {
    active: DEFAULT_THEME_ID,
    mode: 'system',
    tileEdge: 'natural',
    custom: [{ id: 'custom-1', theme: parse(base) }]
  });
  assert.equal(readThemePreferences({ active: 'custom-1', custom: [valid] }).active, 'custom-1');
});

test('color mode is independent of the theme and migrates existing settings', () => {
  assert.deepEqual(readThemePreferences(null), { active: DEFAULT_THEME_ID, mode: 'system', tileEdge: 'natural', custom: [] });
  assert.deepEqual(readThemePreferences({ active: 'system' }), readThemePreferences(null));
  assert.equal(readThemePreferences({ active: 'moonlit-harbor' }).mode, 'dark');
  assert.equal(readThemePreferences({ active: 'captains-atlas' }).mode, 'light');
  const selected = readThemePreferences({ active: 'captains-atlas', mode: 'system' });
  assert.equal(selected.active, 'captains-atlas');
  assert.equal(resolveColorMode(selected.mode, false), 'light');
  assert.equal(resolveColorMode(selected.mode, true), 'dark');
  assert.equal(resolveColorMode('light', true), 'light');
  assert.equal(resolveColorMode('dark', false), 'dark');
});

test('tile edge restores the saved preference and defaults to natural', () => {
  assert.equal(readThemePreferences({ tileEdge: 'soft' }).tileEdge, 'soft');
  assert.equal(readThemePreferences({ tileEdge: 'unexpected' }).tileEdge, 'natural');
});

function contrast(a, b) {
  const sorted = [a, b].map((color) => {
    const rgb = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
      .map((channel) => channel > 0.04045 ? ((channel + 0.055) / 1.055) ** 2.4 : channel / 12.92);
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  }).sort((first, second) => first - second);
  return (sorted[1] + 0.05) / (sorted[0] + 0.05);
}
