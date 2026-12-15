// Shared inline flag formats and fallback patterns.
export const FLAG_PAL = ['#1a1c2c', '#5d275d', '#b13e53', '#ef7d57', '#ffcd75', '#a7f070', '#38b764', '#257179',
  '#29366f', '#3b5dc9', '#41a6f6', '#73eff7', '#f4f4f4', '#94b0c2', '#566c86', '#333c57'];
export const FLAG_N = 12;
export const FLAG_W = 120, FLAG_H = 80; // stored flag size (3:2)

export const hexToRgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
export function nearestPal(color, palette = FLAG_PAL) {
  const [r, g, b] = hexToRgb(color);
  let best = 0, bd = Infinity;
  palette.forEach((p, i) => {
    const [pr, pg, pb] = hexToRgb(p);
    const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

const PATTERNS = [
  (x, y, a, b) => (y < 6 ? a : b),
  (x, y, a, b) => (x === 5 || x === 6 || y === 5 || y === 6 ? b : a),
  (x, y, a, b) => (Math.abs(x - y) < 2 || Math.abs(x + y - 11) < 2 ? b : a),
  (x, y, a, b) => ((x - 5.5) ** 2 + (y - 5.5) ** 2 < 10 ? b : a),
  (x, y, a, b) => (x < 4 ? b : a),
  (x, y, a, b) => ((Math.floor(x / 3) + Math.floor(y / 3)) % 2 ? b : a),
  (x, y, a, b) => (y > x ? b : a),
  (x, y, a, b) => (Math.abs(x - 5.5) + Math.abs(y - 5.5) < 5 ? b : a),
];

// simple starting design in the legacy 12x12 format
export function patternFlag(color, seed = 0, accent = 12) {
  const a = nearestPal(color);
  const b = a === accent ? 0 : accent;
  const f = PATTERNS[((seed % PATTERNS.length) + PATTERNS.length) % PATTERNS.length];
  let out = '';
  for (let y = 0; y < FLAG_N; y++) for (let x = 0; x < FLAG_N; x++) out += f(x, y, a, b).toString(16);
  return out;
}

export const isGrid = f => typeof f === 'string' && f.length === FLAG_N * FLAG_N && /^[0-9a-f]+$/.test(f);
export const isImage = f => typeof f === 'string' && f.startsWith('data:image/') && f.length < 60000;
export const validFlag = f => isGrid(f) || isImage(f);
