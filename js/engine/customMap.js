import { TILE_INFO } from './constants.js';
import { hexDist, hk } from './board.js';

export const MAP_RADIUS = 5;
export const MAP_NUMBERS = [0, 2, 3, 4, 5, 6, 8, 9, 10, 11, 12];
const MAX_TILES = 1 + 3 * MAP_RADIUS * (MAP_RADIUS + 1);

export function readCustomMap(value) {
  if (!value || !Array.isArray(value.tiles) || value.tiles.length > MAX_TILES ||
      (value.name != null && typeof value.name !== 'string')) throw new TypeError('Invalid map');
  const seen = new Set();
  const tiles = value.tiles.map(tile => {
    if (!tile) throw new TypeError('Invalid tile');
    const { q, r, res = 'random', num = null } = tile;
    const terrain = res ?? 'random';
    if (!Number.isInteger(q) || !Number.isInteger(r) || hexDist([q, r], [0, 0]) > MAP_RADIUS ||
        typeof terrain !== 'string' || (terrain !== 'random' && !Object.hasOwn(TILE_INFO, terrain)) ||
        (num !== null && !MAP_NUMBERS.includes(num))) throw new TypeError('Invalid tile');
    const key = hk(q, r);
    if (seen.has(key)) throw new TypeError('Repeated tile');
    seen.add(key);
    return { q, r, res: terrain, num: terrain === 'desert' ? null : (num || null) };
  });
  const label = value.name?.trim().normalize('NFC') ?? '';
  if (/[\p{Cc}]/u.test(label)) throw new TypeError('Invalid map name');
  return { name: Array.from(label).slice(0, 24).join(''), tiles };
}

export function savedCustomMap(value) {
  try {
    return readCustomMap(value);
  } catch {
    return null;
  }
}
