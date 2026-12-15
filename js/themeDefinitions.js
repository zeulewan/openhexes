export const THEME_VERSION = 1;
export const DEFAULT_THEME_ID = 'classic-tabletop';
export const MAX_THEME_BYTES = 16_384;
export const MAX_CUSTOM_THEMES = 24;

const TEXTURES = {
  tabletop: { grain: 0.22, boardGrain: 0.30, radius: '8px', shadow: '0 4px 12px #32251b26' },
  competitive: { grain: 0, boardGrain: 0, radius: '5px', shadow: '0 4px 12px #0005' },
  atlas: { grain: 0.30, boardGrain: 0.37, radius: '4px', shadow: '0 4px 12px #3c2d2733' },
  hybrid: { grain: 0.05, boardGrain: 0.11, radius: '10px', shadow: '0 6px 18px #0005' },
  gouache: { grain: 0.17, boardGrain: 0.25, radius: '12px', shadow: '0 4px 12px #30433d22' },
  moonlit: { grain: 0.10, boardGrain: 0.17, radius: '7px', shadow: '0 6px 18px #0007' }
};

const SANS = '"DM Sans", system-ui, sans-serif';
const SERIF = 'Spectral, Georgia, serif';
const TYPOGRAPHIES = {
  classic: { heading: SERIF, ui: SANS },
  modern: { heading: SANS, ui: SANS },
  atlas: { heading: 'Georgia, serif', ui: SANS }
};

const CSS_COLORS = {
  background: '--theme-bg', panel: '--theme-panel', raised: '--theme-raised',
  border: '--theme-border', text: '--theme-text', muted: '--theme-muted',
  accent: '--theme-accent', accentInk: '--theme-accent-ink',
  action: '--theme-action', actionInk: '--theme-action-ink', danger: '--theme-danger',
  sea: '--board-sea', seaDeep: '--board-sea-deep', shore: '--board-shore',
  edge: '--board-edge', token: '--board-token', tokenInk: '--board-token-ink', hot: '--board-hot',
  wood: '--board-wood', brick: '--board-brick', sheep: '--board-sheep', wheat: '--board-wheat',
  ore: '--board-ore', desert: '--board-desert', gold: '--board-gold'
};

function builtin(name, texture, typography, colors) {
  return Object.freeze({ version: THEME_VERSION, name, texture, typography, colors: Object.freeze(colors) });
}

export const BUILT_IN_THEMES = Object.freeze({
  'classic-tabletop': builtin('Classic Tabletop', 'tabletop', 'classic', {
    background: '#ecdbb8', panel: '#f6e7c5', raised: '#fff2d8', border: '#b79666',
    text: '#30251b', muted: '#65523d', accent: '#a23625', accentInk: '#fff8e9',
    action: '#b83b27', actionInk: '#ffffff', danger: '#9c3027',
    sea: '#328eac', seaDeep: '#1c6589', shore: '#e7ba74', edge: '#855731',
    token: '#fff0ce', tokenInk: '#433021', hot: '#a63a27',
    wood: '#448359', brick: '#c67354', sheep: '#91aa54', wheat: '#dfad45',
    ore: '#8a92a3', desert: '#e6c383', gold: '#d49337'
  }),
  'clean-competitive': builtin('Clean Competitive', 'competitive', 'modern', {
    background: '#212223', panel: '#252629', raised: '#303135', border: '#555558',
    text: '#fff8ea', muted: '#bfd0da', accent: '#f0d6a4', accentInk: '#282219',
    action: '#ecd19c', actionInk: '#201d18', danger: '#ffaaa3',
    sea: '#179bd4', seaDeep: '#137cbb', shore: '#f9db86', edge: '#374957',
    token: '#fff7de', tokenInk: '#252b31', hot: '#a12424',
    wood: '#34864a', brick: '#e17b51', sheep: '#7cbc55', wheat: '#f1c348',
    ore: '#8c98a7', desert: '#efd291', gold: '#f3a632'
  }),
  'captains-atlas': builtin('Captain’s Atlas', 'atlas', 'atlas', {
    background: '#dfc095', panel: '#f2d5a7', raised: '#f8e6c0', border: '#aa875b',
    text: '#302a23', muted: '#65543a', accent: '#255475', accentInk: '#ffffff',
    action: '#a43322', actionInk: '#ffffff', danger: '#9f3025',
    sea: '#336c86', seaDeep: '#224a67', shore: '#d8b983', edge: '#674c37',
    token: '#f6e4bb', tokenInk: '#4a3427', hot: '#952e22',
    wood: '#667b50', brick: '#b57256', sheep: '#a2a15c', wheat: '#c9a04c',
    ore: '#92877a', desert: '#dec39a', gold: '#c58c45'
  }),
  'modern-hybrid': builtin('Modern Hybrid', 'hybrid', 'modern', {
    background: '#152921', panel: '#1d3027', raised: '#283a31', border: '#56645c',
    text: '#fff6e6', muted: '#c6d4c4', accent: '#e9c27d', accentInk: '#241c15',
    action: '#efc783', actionInk: '#261b12', danger: '#f7aaa0',
    sea: '#22899e', seaDeep: '#145c71', shore: '#e8ce98', edge: '#426753',
    token: '#fcf0d2', tokenInk: '#2a3a2f', hot: '#a0372c',
    wood: '#3c825e', brick: '#be7455', sheep: '#92aa56', wheat: '#dbad52',
    ore: '#8997a1', desert: '#d7b378', gold: '#d6963d'
  }),
  'mediterranean-paint': builtin('Mediterranean Paint', 'gouache', 'classic', {
    background: '#efe1c8', panel: '#faf0db', raised: '#fff6e5', border: '#c5ad84',
    text: '#33291c', muted: '#665641', accent: '#8f482e', accentInk: '#fff9ee',
    action: '#24669e', actionInk: '#ffffff', danger: '#a0312a',
    sea: '#65bfc4', seaDeep: '#3299ad', shore: '#fbdfa8', edge: '#8f8766',
    token: '#fff1d1', tokenInk: '#3a3d2e', hot: '#a53d31',
    wood: '#668e65', brick: '#d58d70', sheep: '#a7b874', wheat: '#dfb467',
    ore: '#a3a6aa', desert: '#ebca9a', gold: '#e0a755'
  }),
  'moonlit-harbor': builtin('Moonlit Harbor', 'moonlit', 'classic', {
    background: '#11161d', panel: '#1c2027', raised: '#2b2d34', border: '#6b5a43',
    text: '#f7f1e7', muted: '#b9c8de', accent: '#edc281', accentInk: '#291e18',
    action: '#e6af44', actionInk: '#211a0e', danger: '#ffaca6',
    sea: '#244b70', seaDeep: '#102a4a', shore: '#7fa8a8', edge: '#536f7d',
    token: '#f0ead7', tokenInk: '#223042', hot: '#973646',
    wood: '#356d67', brick: '#ab665f', sheep: '#80985d', wheat: '#cba658',
    ore: '#798ba6', desert: '#bc9b70', gold: '#c68c51'
  })
});

const CLASSIC = BUILT_IN_THEMES[DEFAULT_THEME_ID];
const BUILT_IN_IDS = new Map(Object.entries(BUILT_IN_THEMES).map(([id, theme]) => [theme, id]));
const COLOR_MODES = ['system', 'light', 'dark'];
const SURFACE_COLORS = ['background', 'panel', 'raised', 'border', 'text', 'muted',
  'accent', 'accentInk', 'action', 'actionInk', 'danger'];
const ALTERNATE_SURFACES = {
  'classic-tabletop': {
    background: '#201812', panel: '#2d221a', raised: '#3a2b20', border: '#796146',
    text: '#fff0dc', muted: '#cdb89f', accent: '#f3ab85', accentInk: '#392014',
    action: '#a83827', actionInk: '#fff7e8', danger: '#ffb1a6'
  },
  'clean-competitive': {
    background: '#edf0f1', panel: '#fbfbf8', raised: '#e5ebee', border: '#99a5ad',
    text: '#1e2934', muted: '#4d5d69', accent: '#6d4d2d', accentInk: '#ffffff',
    action: '#eecb8c', actionInk: '#292219', danger: '#a12e36'
  },
  'captains-atlas': {
    background: '#181d21', panel: '#262b2e', raised: '#33393b', border: '#796c58',
    text: '#fae8cb', muted: '#d0bc9d', accent: '#b7d8e3', accentInk: '#172d35',
    action: '#a13d2b', actionInk: '#fff4de', danger: '#ffb6a4'
  },
  'modern-hybrid': {
    background: '#e6eee4', panel: '#f4f7ee', raised: '#e4ece0', border: '#93a38c',
    text: '#23352d', muted: '#4b6054', accent: '#325e49', accentInk: '#ffffff',
    action: '#c5a36d', actionInk: '#2b2216', danger: '#97362c'
  },
  'mediterranean-paint': {
    background: '#20251f', panel: '#29332c', raised: '#364138', border: '#737d68',
    text: '#fff0dc', muted: '#d2c3ad', accent: '#f1b497', accentInk: '#3e2218',
    action: '#a5cde8', actionInk: '#182b3d', danger: '#ffafa6'
  },
  'moonlit-harbor': {
    background: '#e8eaf1', panel: '#f4f3ef', raised: '#fffaed', border: '#a28f73',
    text: '#242b38', muted: '#535a68', accent: '#73502a', accentInk: '#fff7e6',
    action: '#dcb569', actionInk: '#302314', danger: '#a42f38'
  }
};
const COLOR = /^#[0-9a-f]{6}$/i;
const TOP_LEVEL = new Set(['version', 'name', 'base', 'colors', 'texture', 'typography', 'modes']);
const isRecord = (value) => value !== null && typeof value === 'object'
  && Object.getPrototypeOf(value) === Object.prototype;

function readColors(colors) {
  if (!isRecord(colors)) throw new TypeError('Invalid theme colors');
  for (const [key, color] of Object.entries(colors)) {
    if (!Object.hasOwn(CSS_COLORS, key) || typeof color !== 'string' || !COLOR.test(color)) {
      throw new TypeError('Invalid theme color');
    }
  }
  return Object.fromEntries(Object.keys(CSS_COLORS).filter(key => Object.hasOwn(colors, key))
    .map(key => [key, colors[key].toLowerCase()]));
}

export function readTheme(value) {
  if (!isRecord(value) || value.version !== THEME_VERSION ||
    Object.keys(value).some((key) => !TOP_LEVEL.has(key))) {
    throw new TypeError('Invalid theme schema');
  }

  const { name, base = DEFAULT_THEME_ID, colors = {}, texture, typography, modes } = value;
  // Reject control and bidi-control characters in theme names displayed by the UI.
  // eslint-disable-next-line no-control-regex
  const unsafeNameCharacters = /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u;
  if (typeof name !== 'string' || !name.trim() || [...name].length > 48 ||
    unsafeNameCharacters.test(name) ||
    typeof base !== 'string' || !Object.hasOwn(BUILT_IN_THEMES, base) ||
    (texture !== undefined && (typeof texture !== 'string' || !Object.hasOwn(TEXTURES, texture))) ||
    (typography !== undefined && (typeof typography !== 'string' || !Object.hasOwn(TYPOGRAPHIES, typography))) ||
    (modes !== undefined && (!isRecord(modes) || Object.keys(modes).some(mode => mode !== 'light' && mode !== 'dark')))) {
    throw new TypeError('Invalid theme options');
  }
  return {
    version: THEME_VERSION,
    name: name.trim(),
    base,
    colors: readColors(colors),
    ...(modes === undefined ? {} : { modes: Object.fromEntries(['light', 'dark']
      .filter(mode => Object.hasOwn(modes, mode)).map(mode => [mode, readColors(modes[mode])])) }),
    ...(texture === undefined ? {} : { texture }),
    ...(typography === undefined ? {} : { typography })
  };
}

export function parseTheme(source) {
  if (typeof source !== 'string' || source.length > MAX_THEME_BYTES ||
    new TextEncoder().encode(source).byteLength > MAX_THEME_BYTES) throw new TypeError('Invalid theme size');
  return readTheme(JSON.parse(source.replace(/^\ufeff/, '')));
}

export function themeDesign(theme = CLASSIC, mode) {
  const id = theme.base ?? BUILT_IN_IDS.get(theme) ?? DEFAULT_THEME_ID;
  const base = BUILT_IN_THEMES[id];
  const colors = { ...base.colors, ...theme.colors };
  const nativeMode = themeColorScheme(colors.background);
  const scheme = mode ?? nativeMode;
  if (scheme !== nativeMode) {
    const surfaces = scheme === themeColorScheme(base.colors.background) ? base.colors : ALTERNATE_SURFACES[id];
    for (const key of SURFACE_COLORS) colors[key] = surfaces[key];
  }
  Object.assign(colors, theme.modes?.[scheme]);
  return {
    name: theme.name,
    texture: theme.texture ?? base.texture,
    typography: theme.typography ?? base.typography,
    colors
  };
}

export function themeProperties(design) {
  const texture = TEXTURES[design.texture];
  const typography = TYPOGRAPHIES[design.typography];
  const colors = Object.fromEntries(Object.entries(CSS_COLORS).map(([key, property]) => [property, design.colors[key]]));
  return {
    ...colors,
    '--theme-danger-ink': luminance(design.colors.danger) > .179 ? '#000' : '#fff',
    '--theme-heading-font': typography.heading,
    '--theme-ui-font': typography.ui,
    '--theme-radius': texture.radius,
    '--theme-shadow': themeColorScheme(design.colors.background) === 'dark' ? '0 6px 18px #0007' : texture.shadow,
    '--theme-grain': String(texture.grain),
    '--board-grain': String(texture.boardGrain)
  };
}

export function luminance(color) {
  const [red, green, blue] = [1, 3, 5].map((i) => {
    const srgb = Number.parseInt(color.slice(i, i + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function themeColorScheme(background) {
  return luminance(background) > .3 ? 'light' : 'dark';
}

export function resolveColorMode(mode, prefersDark) {
  return mode === 'system' ? (prefersDark ? 'dark' : 'light') : mode;
}

export function readThemePreferences(value) {
  const custom = [];
  const seen = new Set();
  if (Array.isArray(value?.custom)) {
    for (const entry of value.custom.slice(0, MAX_CUSTOM_THEMES)) {
      if (typeof entry?.id !== 'string' || !/^custom-[1-9]\d{0,8}$/.test(entry.id) || seen.has(entry.id)) continue;
      try {
        custom.push({ id: entry.id, theme: readTheme(entry.theme) });
        seen.add(entry.id);
      } catch {
        // Keep any other valid themes when an old or corrupted entry cannot be restored.
      }
    }
  }
  const saved = value?.active;
  const knownTheme = typeof saved === 'string' && Object.hasOwn(BUILT_IN_THEMES, saved);
  const selected = knownTheme ? BUILT_IN_THEMES[saved]
    : custom.find(entry => entry.id === saved)?.theme;
  // An explicitly selected theme used its own palette before color mode was a separate preference.
  const mode = COLOR_MODES.includes(value?.mode) ? value.mode
    : selected ? themeColorScheme(themeDesign(selected).colors.background) : 'system';
  const tileEdge = value?.tileEdge === 'soft' ? 'soft' : 'natural';
  return { active: selected ? saved : DEFAULT_THEME_ID, mode, tileEdge, custom };
}

export function exportTheme(theme) {
  return JSON.stringify({ base: BUILT_IN_IDS.get(theme) ?? DEFAULT_THEME_ID, ...theme }, null, 2) + '\n';
}
