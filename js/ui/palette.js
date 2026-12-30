import { colorMode, visionColor, visionColors, visionResource } from '../colorVision.js';
import { RES } from '../engine/constants.js';
import { luminance } from '../themeDefinitions.js';
import { storage } from './dom.js';

const key = 'openhexes.colorblind';
export let paletteMode = colorMode(storage(key));

// Only rendered colors change. Saved artwork, castle choices and room data
// continue to use the original hex values.
export const castleColor = hex => visionColor(hex, paletteMode);
export const playerColors = players => visionColors(players.map(p => p.color), paletteMode);

// Preserve the displayed player hue. Mix toward black or white only as far
// as needed to reach 4.5:1 contrast on the current log panel.
export function logInk(color, panel) {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return 'var(--text)';
  const bg = luminance(panel);
  const readable = candidate => {
    const ink = luminance(candidate);
    return (Math.max(ink, bg) + .05) / (Math.min(ink, bg) + .05) >= 4.5;
  };
  if (readable(color)) return color;
  const end = bg > .179 ? 0 : 255;
  const rgb = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const blend = step => '#' + rgb.map(c => Math.round(c + (end - c) * step / 256).toString(16).padStart(2, '0')).join('');
  let lo = 0, hi = 256;
  while (hi - lo > 1) {
    const mid = (lo + hi) / 2;
    if (readable(blend(mid))) hi = mid;
    else lo = mid;
  }
  return blend(hi);
}

export function applyPalette() {
  const root = document.documentElement;
  if (paletteMode === 'standard') delete root.dataset.colorVision;
  else root.dataset.colorVision = paletteMode;
  for (const resource of RES) {
    const color = visionResource(resource, paletteMode);
    if (color) {
      root.style.setProperty('--vision-' + resource, color);
      root.style.setProperty('--vision-ink-' + resource, luminance(color) > .179 ? '#000' : '#fff');
    } else {
      root.style.removeProperty('--vision-' + resource);
      root.style.removeProperty('--vision-ink-' + resource);
    }
  }
}

export function selectPalette(value) {
  paletteMode = colorMode(value);
  storage(key, paletteMode);
  applyPalette();
}
