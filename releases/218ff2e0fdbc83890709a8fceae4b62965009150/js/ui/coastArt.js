import { SHAPES } from '../engine/board.js';

export const PRESET_COAST_SHAPES = ['classic', 'mini', 'extended', 'big', 'huge', 'ring', 'star', 'kingdoms'];

const layoutKey = coordinates => coordinates.map(pair => pair.join(',')).sort().join(';');
const paintedLayouts = new Map(PRESET_COAST_SHAPES.map(shape => [layoutKey(SHAPES[shape].gen()), shape]));

export function presetCoastFrame(board) {
  const shape = paintedLayouts.get(layoutKey(board.tiles.map(({ q, r }) => [q, r])));
  if (!shape) return null;
  if (shape === 'classic') {
    return { shape, x: -7.08, y: -4.72, width: 14.16, height: 9.44 };
  }

  const xs = board.vertices.map(vertex => vertex.x);
  const ys = board.vertices.map(vertex => vertex.y);
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  // Leave open water around the coast and use the same landscape canvas for each painting.
  const width = Math.max(right - left + 3.8, (bottom - top + 1.2) * 1.5);
  const height = width / 1.5;
  return { shape, x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height };
}
