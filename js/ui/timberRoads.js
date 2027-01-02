import { s } from './dom.js';
import { drawTimber } from './buildingArt.js';

// Endpoints are in hundredths of a road. Only roads of the same color
// can share a cut. Keep a sliver of board at opposing T-junctions.
function end(board, owners, buildings, id, vertex, seams, ux, uy) {
  if (buildings[vertex] != null) return { gap: 3 };
  const point = board.vertices[vertex];
  const exits = point.edges.filter(e => owners[e] != null);
  if (exits.length === 1) return { gap: 4 };
  const same = exits.filter(e => e !== id && owners[e] === owners[id]);
  if (!same.length) return { gap: new Set(exits.map(e => owners[e])).size < exits.length ? 17.5 : 9.5 };
  if (!seams) return { gap: 3.6 };
  const { a, b } = board.edges[same[0]];
  const other = board.vertices[a === vertex ? b : a];
  const x = other.x - point.x, y = other.y - point.y;
  const slope = (ux * y - uy * x) / (Math.hypot(x, y) - (x * ux + y * uy));
  return { gap: -9, slope: same.length > 1 ? 0 : slope };
}

export function timberRoads(board, owners, buildings, colors, privateRoads, seams, key) {
  const layer = s('g', { class: 'timber-roads', 'aria-hidden': 'true' });
  for (const index of Object.keys(owners)) {
    const id = Number(index);
    const { a, b } = board.edges[id];
    const p = board.vertices[a], q = board.vertices[b];
    const x = q.x - p.x, y = q.y - p.y, distance = Math.hypot(x, y);
    const left = end(board, owners, buildings, id, a, seams, x / distance, y / distance);
    const right = end(board, owners, buildings, id, b, seams, -x / distance, -y / distance);
    const start = left.gap, finish = 100 - right.gap;
    const first = t => left.slope == null ? start : t * left.slope - .38;
    const last = t => right.slope == null ? finish : 100 + t * right.slope + .38;
    const clip = key('road-cut-' + id);
    const points = [[first(-9.7), -9.7], [last(-9.7), -9.7], [last(9.7), 9.7], [first(9.7), 9.7]];
    // Flip each bevel towards the light. Cast the shadow on the whole layer.
    const flipX = x + y < 0 ? 'translate(' + (start + finish) + ' 0) scale(-1 1)' : '';
    const flipY = x - y < 0 ? ' scale(1 -1)' : '';
    const road = drawTimber(colors[owners[id]], {
      x: start, y: -9.7, width: finish - start, height: 19.4, transform: flipX + flipY || null
    });
    const cut = fn => s('line', { x1: fn(-8.4), y1: -8.4, x2: fn(8.4), y2: 8.4, stroke: '#200d05cc', 'stroke-width': 1.4 });
    layer.append(s('g', {
      transform: 'translate(' + p.x * 100 + ' ' + p.y * 100 + ') rotate(' + Math.atan2(y, x) * 180 / Math.PI + ')',
      class: privateRoads.has(id) ? 'is-private' : null
    },
    s('clipPath', { id: clip }, s('polygon', { points: points.join(' ') })),
    s('g', { 'clip-path': 'url(#' + clip + ')' }, road, left.slope != null && cut(first), right.slope != null && cut(last))));
  }
  return layer;
}
