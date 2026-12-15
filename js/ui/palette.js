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
