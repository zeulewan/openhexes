import { PLAYER_COLORS } from '../engine/config.js';
import { s } from './dom.js';

const shades = ['red', 'blue', 'orange', 'white', 'green', 'purple', 'teal', 'brown'];
const palette = new Map(PLAYER_COLORS.map((color, index) => [color, shades[index]]));
const root = new URL('../../assets/themes/tabletop/buildings/', import.meta.url);
const sourceImages = new Map();
const customSprites = new Map();
const unit = value => Math.max(0, Math.min(1, value));

function loadImage(href) {
  if (!sourceImages.has(href)) {
    sourceImages.set(href, new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = reject;
      image.src = href;
    }));
  }
  return sourceImages.get(href);
}

async function tintWhiteSprite(href, color) {
  const image = await loadImage(href);
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
  const pigment = [1, 3, 5].map(i => Number.parseInt(color.slice(i, i + 2), 16));
  const { data } = pixels;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const red = data[i], green = data[i + 1], blue = data[i + 2];
    const light = (.2126 * red + .7152 * green + .0722 * blue) / 255;
    const chroma = (Math.max(red, green, blue) - Math.min(red, green, blue)) / 255;
    // Repaint the pale walls and roofing while retaining the dark wood and shadows.
    const amount = unit((.28 - chroma) / .16) * unit((light - .40) / .25);
    const highlight = Math.max(0, light - .78) * 116;
    for (let channel = 0; channel < 3; channel++) {
      const tinted = pigment[channel] * (.52 + .53 * light) + highlight;
      data[i + channel] += (tinted - data[i + channel]) * amount;
    }
  }
  context.putImageData(pixels, 0, 0);
  return canvas.toDataURL();
}

export function drawBuildingSprite(kind, color, attrs) {
  const hue = typeof color === 'string' ? color.toLowerCase() : '';
  const shade = palette.get(hue);
  const href = new URL(kind + '-' + (shade || 'white') + '.webp', root).href;
  const image = s('image', { ...attrs, href, class: 'island-building-art' });
  if (!shade && /^#[0-9a-f]{6}$/.test(hue)) {
    const key = kind + ':' + hue;
    if (!customSprites.has(key)) {
      if (customSprites.size >= 64) customSprites.delete(customSprites.keys().next().value);
      customSprites.set(key, tintWhiteSprite(href, hue));
    }
    customSprites.get(key).then(source => image.setAttribute('href', source)).catch(() => {});
  }
  return image;
}

// The neutral piece has the same grain as the four hand-painted pigments.
// Use the building tint pipeline for custom and color-vision palettes.
export function drawTimber(color, attrs) {
  const hue = color.toLowerCase();
  const pigment = palette.get(hue);
  const shade = ['red', 'blue', 'orange'].includes(pigment) ? pigment : 'ivory';
  const href = new URL('../chart/' + shade + '.png', root).href;
  const sprite = s('image', { ...attrs, href, preserveAspectRatio: 'none' });
  if (shade === 'ivory' && pigment !== 'white' && /^#[0-9a-f]{6}$/.test(hue)) {
    const key = 'road:' + hue;
    if (!customSprites.has(key)) {
      if (customSprites.size >= 64) customSprites.delete(customSprites.keys().next().value);
      customSprites.set(key, tintWhiteSprite(href, hue));
    }
    customSprites.get(key).then(source => sprite.setAttribute('href', source)).catch(() => {});
  }
  return sprite;
}
