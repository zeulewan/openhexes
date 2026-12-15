import { PLAYER_COLORS } from './engine/config.js';
import { nearestPal } from './engine/flags.js';
import { t } from './i18n.js';

export const COLOR_MODES = ['standard', 'protan', 'deutan', 'tritan'];

// These are display palettes, not simulations. Vary both lightness and hue.
// Same order as PLAYER_COLORS. See tests/colorVision.test.mjs for the separation checks.
const palettes = {
  protan: ['#bd3805', '#205af8', '#d8b620', '#ffffff', '#008e86', '#490e94', '#59c1ff', '#240f0e'],
  deutan: ['#e4510e', '#103afa', '#fac800', '#ffffff', '#067885', '#400b74', '#54b8fd', '#1a110b'],
  tritan: ['#b90422', '#217787', '#e1bf20', '#ffffff', '#00d3f5', '#610d80', '#ff7096', '#211203'],
};

export function colorMode(value) {
  if (value === true) return 'deutan'; // Migrate the original on/off preference.
  return COLOR_MODES.includes(value) ? value : 'standard';
}

export function colorModeLabel(mode) {
  switch (mode) {
    case 'protan': return t('Protan (red–green)');
    case 'deutan': return t('Deutan (red–green)');
    case 'tritan': return t('Tritan (blue–yellow)');
    default: return t('Standard colors');
  }
}

// Reserve the familiar slots first, then fit custom and duplicate colors into
// the remaining slots. Never write a display color into a profile or room.
export function visionColors(colors, mode) {
  const palette = palettes[colorMode(mode)];
  if (!palette) return colors.slice();
  const available = new Set(PLAYER_COLORS);
  const slots = colors.map(color => {
    const key = typeof color === 'string' ? color.toLowerCase() : '';
    return available.delete(key) ? key : null;
  });
  return slots.map((slot, i) => {
    if (!slot) {
      const choices = [...available];
      const source = typeof colors[i] === 'string' ? colors[i] : '';
      slot = choices[nearestPal(source, choices)];
      available.delete(slot);
    }
    return palette[PLAYER_COLORS.indexOf(slot)] ?? colors[i];
  });
}

export function visionColor(hex, mode) {
  return visionColors([hex], mode)[0];
}

const resources = ['brick', 'ore', 'wheat', null, 'wood', null, 'sheep'];
export function visionResource(resource, mode) {
  return resource ? palettes[colorMode(mode)]?.[resources.indexOf(resource)] ?? null : null;
}
