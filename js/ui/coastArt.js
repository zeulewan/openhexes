import { SHAPES } from '../engine/board.js';

export const PRESET_COAST_SHAPES = ['classic', 'mini', 'extended', 'big', 'huge', 'ring', 'star', 'kingdoms'];

// The 1536 px Tabletop painting follows a 112 px hex radius. The Atlas
// painting uses a wider frame. Keep the game coordinates independent of both.
const CLASSIC_WIDTH = 14.16;
export const CLASSIC_TABLETOP_SCALE = CLASSIC_WIDTH * 112 / 1536;
export const CLASSIC_LANDING = { offset: .72, width: .18, reach: .36 };

const layoutKey = coordinates => coordinates.map(pair => pair.join(',')).sort().join(';');
const paintedLayouts = new Map(PRESET_COAST_SHAPES.map(shape => [layoutKey(SHAPES[shape].gen()), shape]));

export function presetCoastFrame(board) {
  const shape = paintedLayouts.get(layoutKey(board.tiles.map(({ q, r }) => [q, r])));
  if (!shape) return null;
  if (shape === 'classic') {
    return { shape, x: -CLASSIC_WIDTH / 2, y: -4.72, width: CLASSIC_WIDTH, height: 9.44,
      tabletopScale: CLASSIC_TABLETOP_SCALE, landing: CLASSIC_LANDING };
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
