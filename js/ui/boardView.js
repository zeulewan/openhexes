// Lightweight SVG board. The game supplies filtered visibility and legal picks.
import { t } from '../i18n.js';
import { visibleLongestRoad } from '../engine/game.js';
import { isShip } from '../engine/seafaring.js';
import { CLASSIC_TABLETOP_SCALE, presetCoastFrame } from './coastArt.js';
import { s as S, clear } from './dom.js';
import { flagURL } from './flag.js';
import { drawBuildingSprite } from './buildingArt.js';
import { playerColors } from './palette.js';
import {
  UNIT, hexPoints, boardDefinitions, drawAtmosphere, drawCoast, drawTile, drawPortDock, drawPortBadge, layoutPortBadges,
  initializeArtwork, updatePortArtwork
} from './boardArt.js';

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const group = (x, y, props, ...children) => S('g', {
  transform: 'translate(' + x * UNIT + ' ' + y * UNIT + ')', ...props
}, children);
const polygon = (radius, props) => S('polygon', { points: hexPoints(radius), ...props });
const moveLabels = {
  settlement: 'Settlement', city: 'City', road: 'Road', ship: 'Ship', robber: 'Move the robber', pirate: 'Move the pirate'
};
const ROAD_JOIN_INSET = .12;
const buildings = {
  settlement: {
    silhouette: 'M-24-4-8-25 8-31 26-12l-3 3V9L8 18-21 11V-3Z',
    wall: 'M-21-4-8-21 8-5v22l-29-7Z',
    side: 'M8-5 23-11V9L8 17Z',
    roof: 'M-24-4-8-25 8-31 26-12 8-5-8-21-21-2Z',
    roofEdge: 'M-7-24 8-7l16-6',
    detail: 'M-14 12V1l7 1.6v11ZM-1 0l5 1v5l-5-1ZM13-1l5-2v5l-5 2Z',
  },
  city: {
    silhouette: 'M-30 0-18-15-8-19v-3L6-39l15-6 17 19-3 5V10L20 21 3 17-7 23-27 18V1Z',
    wall: 'M-6-22 6-36 20-21v40L-6 13ZM-27 0-18-12-7 0v21l-20-4Z',
    side: 'M20-21 35-26V10L20 19ZM-7 0 3-6v22l-10 5Z',
    roof: 'M-30 0-18-15-6-19 8-6-7 0-18-12-27 2ZM-9-23 6-39l15-6 17 19-18 6L6-36-6-20Z',
    roofEdge: 'M7-38 20-22l16-5M-18-14-7-2l12-5',
    detail: 'M-21 18V7l7 1.5v11ZM0-18l6 1.5v6l-6-1.5ZM10-15l6 1.5v6l-6-1.5ZM9 3l7 1.5v13l-7-1.5ZM25-9l5-2v6l-5 2Z',
  }
};
let nextId = 0;

function edgeLine(board, edgeId, startInset, endInset = startInset) {
  const edge = board.edges[edgeId];
  const a = board.vertices[edge.a], b = board.vertices[edge.b];
  const dx = b.x - a.x, dy = b.y - a.y;
  return {
    x1: (a.x + dx * startInset) * UNIT,
    y1: (a.y + dy * startInset) * UNIT,
    x2: (b.x - dx * endInset) * UNIT,
    y2: (b.y - dy * endInset) * UNIT
  };
}

function pieceColor(color) {
  return { '--island-piece-color': color };
}

function routeSegment(board, id) {
  const { x1, y1, x2, y2 } = edgeLine(board, id, 0);
  return `M${x1} ${y1}L${x2} ${y2}`;
}

function onEdge(board, id, props, ...children) {
  const edge = board.edges[id];
  const a = board.vertices[edge.a], b = board.vertices[edge.b];
  return group((a.x + b.x) / 2, (a.y + b.y) / 2, props, ...children);
}

function drawShip(board, id, name, color) {
  // The wake follows the route. Keep the sails upright even on vertical edges.
  const line = edgeLine(board, id, .09);
  return S('g', { class: 'island-ship', role: 'img', 'aria-label': name + ' · ' + t('Ship'), style: pieceColor(color) },
    S('line', { ...line, class: 'island-wake-edge' }),
    S('line', { ...line, class: 'island-wake' }),
    onEdge(board, id, {},
      S('ellipse', { cx: 3, cy: 18, rx: 22, ry: 6, class: 'island-piece-shadow' }),
      S('path', { d: 'M-22 8Q-8-3 3-24V8Z', fill: '#fff1ce' }),
      S('path', { d: 'M3-25Q-5-19-18-18Q-9-6-18 6Q-6 3 3 6ZM4-20Q17-10 20 5L4 6Z', class: 'island-sail' }),
      S('path', { d: 'M-14-17Q-6-9-13 2L-8 1Q-4-8-10-18Z', fill: '#fff', opacity: .37, stroke: 'none' }),
      S('path', { d: 'M3-24V10', fill: 'none' }),
      S('path', { d: 'M-24 7Q0 13 24 6L15 19Q0 23-16 19Z', fill: '#9f5030' }),
      S('path', { d: 'M-20 10Q0 15 20 9', fill: 'none', stroke: '#ffda86', 'stroke-width': 3 })
    ));
}

function seaPortLayout(board) {
  const docks = board.sea.map(() => []);
  board.ports.forEach(port => docks[board.edges[port.edge].seas[0]].push(port));
  // Leave room on every side for ships. A shared bay can have up to three
  // non-adjacent docks, so reserve its center and face each sign toward shore.
  const badges = board.ports.map(port => {
    const id = board.edges[port.edge].seas[0];
    const { x, y } = board.sea[id];
    const shared = docks[id].length > 1;
    const offset = shared ? .4 : .24;
    return { x: x - port.nx * offset, y: y - port.ny * offset, scale: shared ? .62 : .88 };
  });
  return { badges, docks };
}

function drawPirate(tile, docks) {
  const offset = docks.length === 1 ? .36 : 0;
  const scale = !docks.length ? 1.2 : docks.length === 1 ? .84 : .62;
  const x = (docks[0]?.nx ?? 0) * offset * UNIT, y = (docks[0]?.ny ?? 0) * offset * UNIT;
  return group(tile.x, tile.y, { class: 'island-pirate', role: 'img', 'aria-label': t('Pirate') },
    polygon(80, { class: 'island-pirate-zone' }),
    S('g', { transform: `translate(${x} ${y}) scale(${scale})`, fill: '#192332', stroke: '#ffdf97',
      'stroke-width': 2.6, 'stroke-linejoin': 'round' },
      S('path', { d: 'M0-26V14M-20-21Q-13-7-20 8Q0 4 20 8Q27-7 20-21Z' }),
      S('path', { d: 'M-26 9Q0 19 26 9L17 23H-18Z' }),
      S('path', { d: 'M-6 2V-2C-16-8-8-17 1-17S18-8 8-2V2Z', fill: '#fff1cf', stroke: 'none' }),
      S('circle', { cx: -3, cy: -8, r: 3, stroke: 'none' }),
      S('circle', { cx: 6, cy: -8, r: 3, stroke: 'none' })));
}

export class BoardView {
  constructor(container, { interactive = true, homePreview = false, previewTheme, onZoomChange } = {}) {
    this.id = name => 'island-' + this.instance + '-' + name;
    this.instance = ++nextId;
    this.homePreview = homePreview;
    this.zoom = 1;
    this.cx = this.cy = null;
    this.playfieldScale = 1;
    this.tileCache = new Map();
    this.pings = new Set();
    this.defs = boardDefinitions(this.id);
    this.coast = S('g');
    this.land = S('g');
    this.ports = S('g');
    this.pirate = S('g', { class: 'island-pieces' });
    this.portSigns = S('g');
    this.roads = S('g', { class: 'island-pieces' });
    this.buildings = S('g', { class: 'island-pieces' });
    this.robber = S('g', { class: 'island-pieces' });
    this.fog = S('g', { class: 'island-pieces' });
    this.choices = S('g');
    this.markers = S('g', { class: 'island-pieces', 'aria-hidden': 'true' });
    this.playfield = S('g', { class: 'island-playfield' },
      this.land, this.ports, this.pirate, this.roads, this.buildings, this.robber, this.portSigns, this.fog, this.choices, this.markers);
    this.svg = S('svg', { class: 'board-svg island-board', role: 'group', 'aria-label': t('Map') },
      this.defs, this.coast, this.playfield);
    this.onZoomChange = onZoomChange;
    this.svg.addEventListener('boardthemechange', () => {
      this.syncPlayfieldScale();
      this.setZoom(this.zoom);
    });
    container.append(this.svg);
    if (previewTheme) this.setPreviewTheme(previewTheme);
    else initializeArtwork(this.svg);
    if (interactive) {
      this.initPanZoom();
      this.seaObserver = new ResizeObserver(([entry]) => {
        this.seaViewport = entry.contentRect;
        this.applyViewBox();
      });
      this.seaObserver.observe(this.svg);
    }
  }

  setPreviewTheme({ texture, custom, mode, tileEdge }) {
    this.svg.dataset.previewTheme = texture;
    this.svg.dataset.previewCustom = String(custom);
    if (mode) this.svg.dataset.previewMode = mode;
    else delete this.svg.dataset.previewMode;
    if (tileEdge) this.svg.dataset.previewTileEdge = tileEdge;
    else delete this.svg.dataset.previewTileEdge;
    initializeArtwork(this.svg);
  }

  initPanZoom() {
    const svg = this.svg;
    const pointers = new Map();
    let gesture;
    const measure = () => {
      const [a, b] = pointers.values();
      return b
        ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) }
        : { ...a, distance: 0 };
    };
    const start = () => {
      const position = measure();
      const point = this.fromScreen(position.x, position.y, svg);
      if (point) gesture = { ...position, point, zoom: this.zoom };
    };
    svg.setAttribute('tabindex', '0');
    svg.addEventListener('keydown', event => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.target !== svg) return;
      if (event.key === '0') this.resetView();
      else if (event.key === '+' || event.key === '=') this.setZoom(this.zoom * 1.25);
      else if (event.key === '-') this.setZoom(this.zoom / 1.25);
      else return;
      event.preventDefault();
    });
    let wheelDelta = 0;
    svg.addEventListener('wheel', event => {
      if (!event.deltaY || this.cx == null) return;
      event.preventDefault();
      // Trackpads emit many fractional pixel deltas. Apply their sum once per frame.
      const pixels = event.deltaY * (event.deltaMode === 1 ? 32 : event.deltaMode === 2 ? 240 : 1);
      wheelDelta += pixels * (event.ctrlKey ? 0.01 : 0.0016);
      if (this.wheelFrame) return;
      this.wheelFrame = requestAnimationFrame(() => {
        this.wheelFrame = null;
        const zoom = clamp(this.zoom * Math.exp(-wheelDelta), 1, 4);
        wheelDelta = 0;
        if (zoom !== this.zoom) this.zoomAt(zoom, event.clientX, event.clientY);
      });
    }, { passive: false });
    svg.addEventListener('pointerdown', event => {
      if (event.button !== 0 || pointers.size >= 2) return;
      if (!pointers.size) this.dragging = false;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      start();
    });
    svg.addEventListener('pointermove', event => {
      if (!gesture || !pointers.has(event.pointerId)) return;
      pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const point = measure();
      if (!this.dragging && Math.hypot(point.x - gesture.x, point.y - gesture.y) < 6
          && Math.abs(point.distance - gesture.distance) < 6) return;
      if (!this.dragging) {
        this.dragging = true;
        for (const id of pointers.keys()) svg.setPointerCapture(id);
      }
      const zoom = gesture.distance > 0 ? gesture.zoom * point.distance / gesture.distance : gesture.zoom;
      this.zoomAt(zoom, point.x, point.y, gesture.point);
    });
    const finish = event => {
      if (!pointers.delete(event.pointerId)) return;
      if (pointers.size) start();
      else {
        gesture = null;
        clearTimeout(this.resetDrag);
        this.resetDrag = setTimeout(() => { this.dragging = false; }, 0);
      }
    };
    svg.addEventListener('pointerup', finish);
    svg.addEventListener('pointercancel', finish);
    svg.addEventListener('pointerleave', event => {
      if (!svg.hasPointerCapture(event.pointerId)) finish(event);
    });
    svg.addEventListener('click', event => {
      if (this.dragging) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      // Never place a piece on a modified zoom click. Ordinary placement taps stay immediate.
      const inspect = !this.interaction && event.target.closest('.island-tile') && event.pointerType !== 'touch';
      if (!event.altKey && !inspect) return;
      event.preventDefault();
      event.stopPropagation();
      if (event.detail > 1) return;
      if (this.zoom > 1) this.resetView();
      else this.zoomAt(2, event.clientX, event.clientY);
    }, true);
    svg.addEventListener('auxclick', event => {
      if (event.button !== 1) return;
      event.preventDefault();
      const point = this.fromScreen(event.clientX, event.clientY);
      const bounds = this.lastState?.board.bounds;
      if (!point || !bounds) return;
      const x = point.x / UNIT, z = point.y / UNIT;
      if (x >= bounds.minX && x <= bounds.maxX && z >= bounds.minY && z <= bounds.maxY) this.onPing?.(x, z);
    });
    svg.addEventListener('mousedown', event => {
      if (event.button === 1) event.preventDefault();
    });
  }

  fromScreen(x, y, layer = this.playfield) {
    const matrix = layer.getScreenCTM();
    if (!matrix || this.cx == null || !matrix.a || !matrix.d) return null;
    return new DOMPoint(x, y).matrixTransform(matrix.inverse());
  }

  toScreen(x, y, z) {
    const matrix = this.playfield.getScreenCTM();
    return matrix && this.cx != null ? new DOMPoint(x * UNIT, z * UNIT).matrixTransform(matrix) : null;
  }

  zoomAt(value, x, y, point = this.fromScreen(x, y, this.svg)) {
    if (!point) return;
    const zoom = clamp(value, 1, 4);
    const rect = this.svg.getBoundingClientRect();
    const scale = zoom * Math.min(rect.width / this.baseW, rect.height / this.baseH);
    if (!scale) return;
    this.zoom = zoom;
    this.cx = point.x - (x - rect.left - rect.width / 2) / scale;
    this.cy = point.y - (y - rect.top - rect.height / 2) / scale;
    this.applyViewBox();
  }

  setZoom(value) {
    this.zoom = clamp(value, 1, 4);
    this.applyViewBox();
  }

  resetView() {
    this.zoom = 1;
    this.cx = this.bx ?? null;
    this.cy = this.by ?? null;
    this.applyViewBox();
  }

  applyViewBox() {
    if (this.cx == null) return;
    const w = this.baseW / this.zoom, h = this.baseH / this.zoom;
    // SVG preserves its aspect ratio. Letterboxing can leave one axis fully visible.
    const { width, height } = this.seaViewport || {};
    const scale = Math.min(width / w, height / h);
    const dx = Math.max(0, (this.baseW - (scale ? width / scale : w)) / 2);
    const dy = Math.max(0, (this.baseH - (scale ? height / scale : h)) / 2);
    this.cx = clamp(this.cx, this.bx - dx, this.bx + dx);
    this.cy = clamp(this.cy, this.by - dy, this.by + dy);
    this.svg.dataset.zoomed = String(this.zoom > 1);
    this.svg.setAttribute('viewBox', [this.cx - w / 2, this.cy - h / 2, w, h].join(' '));
    this.updateSeaCamera();
    this.onZoomChange?.(this);
  }

  updateSeaCamera() {
    if (!this.seaViewport || this.cx == null) return;
    const { width, height } = this.seaViewport;
    if (!width || !height) return;
    const aspect = Number(this.svg.dataset.seaAspect);
    const scale = this.zoom * Math.min(width / this.baseW, height / this.baseH);
    // Fit the artwork at the widest zoom so it covers the viewport throughout the zoom range.
    const seaWidth = Math.max(width, height * aspect) * this.zoom;
    const seaHeight = seaWidth / aspect;
    const maxX = (seaWidth - width) / 2;
    const maxY = Math.max(0, (seaHeight - height) / 2);
    const x = clamp((this.bx - this.cx) * scale, -maxX, maxX);
    const y = clamp((this.by - this.cy) * scale, -maxY, maxY);
    this.svg.style.setProperty('--island-sea-size', seaWidth + 'px ' + seaHeight + 'px');
    this.svg.style.setProperty('--island-sea-position', 'calc(50% + ' + x + 'px) calc(50% + ' + y + 'px)');
  }

  syncPlayfieldScale() {
    const { boardTheme, boardCustom } = this.svg.dataset;
    const scale = this.classicLayout && boardTheme === 'tabletop' && boardCustom === 'false' ? CLASSIC_TABLETOP_SCALE : 1;
    if (scale === this.playfieldScale) return;
    const ratio = scale / this.playfieldScale;
    this.playfieldScale = scale;
    this.playfield.setAttribute('transform', 'scale(' + scale + ')');
    if (this.cx == null) return;
    // During an appearance change, keep the camera on the same point on the playfield.
    this.baseW *= ratio;
    this.baseH *= ratio;
    this.bx *= ratio;
    this.by *= ratio;
    this.cx *= ratio;
    this.cy *= ratio;
  }

  renderFrame(board) {
    const b = board.bounds;
    const key = board.edges.length + '|' + board.tiles.map(tile => [tile.q, tile.r].join(',')).join(';') + '|' +
      board.ports.map(port => [port.edge, port.type, port.ratio].join(',')).join(';');
    if (key === this.frameKey) return;
    this.frameKey = key;
    const lanes = board.edges.filter(edge => !edge.hexes.length);
    // Artwork bounds use land vertices only. The engine appends sea vertices after them.
    const shore = lanes.length ? {
      ...board, vertices: board.vertices.filter(v => v.hexes.length), edges: board.edges.filter(e => e.hexes.length)
    } : board;
    this.classicLayout = presetCoastFrame(shore)?.shape === 'classic';
    this.syncPlayfieldScale();
    const edges = board.tiles.map(tile => [tile.x, tile.y, .96, 1.08]);
    const layout = lanes.length ? seaPortLayout(board) : null;
    const badges = layout?.badges ?? layoutPortBadges(board, this.classicLayout);
    this.docks = layout?.docks;
    if (lanes.length) {
      // Fit the entire navigable ring once, so placing a ship never moves the camera.
      for (const vertex of board.vertices) {
        if (!vertex.hexes.length) edges.push([vertex.x, vertex.y, .25, .25]);
      }
    }
    for (const badge of badges) {
      // The static preview has no zoom. Enlarge each sail, and reserve equal
      // space opposite it so the asymmetric ports never shift the island.
      if (this.homePreview) badge.scale *= 1.2;
      const width = .375 * badge.scale, height = .30 * badge.scale;
      edges.push([badge.x, badge.y, width, height]);
      if (this.homePreview) edges.push([-badge.x, -badge.y, width, height]);
    }
    const left = Math.min(...edges.map(([x, , radius]) => x - radius)) - .17;
    const right = Math.max(...edges.map(([x, , radius]) => x + radius)) + .17;
    const top = Math.min(...edges.map(([, y, , radius]) => y - radius)) - .17;
    const bottom = Math.max(...edges.map(([, y, , radius]) => y + radius)) + .15;
    const w = (right - left) * UNIT;
    const h = (bottom - top) * UNIT;
    const x = (right + left) * UNIT / 2;
    const y = (bottom + top) * UNIT / 2;
    this.baseW = w * this.playfieldScale;
    this.baseH = h * this.playfieldScale;
    this.bx = x * this.playfieldScale;
    this.by = y * this.playfieldScale;
    this.extent = {
      x: b.minX * UNIT - 4500, y: b.minY * UNIT - 4500,
      width: (b.maxX - b.minX) * UNIT + 9000, height: (b.maxY - b.minY) * UNIT + 9000
    };
    clear(this.coast).append(
      drawCoast(shore), drawAtmosphere({ x, y, w, h }));
    clear(this.ports);
    if (lanes.length) {
      const d = lanes.map(edge => routeSegment(board, edge.id)).join('');
      this.ports.append(S('path', { class: 'island-sea-lanes', d, 'aria-hidden': 'true' }));
    }
    this.ports.append(...board.ports.map((port, i) => drawPortDock(port, board, badges[i])));
    clear(this.portSigns).append(...board.ports.map((port, i) => drawPortBadge(port, badges[i])));
    updatePortArtwork(this.svg);
    this.tileCache.clear();
    clear(this.land);
    this.fogKey = null;
    this.pieceKey = null;
    this.choiceKey = null;
    this.resetView();
  }

  renderTerrain(board, view) {
    if (view.flipAt) this.flipAt = view.flipAt;
    for (const tile of board.tiles) {
      const faceDown = !tile.revealed && !!view.faceDown;
      const rolled = tile.revealed && tile.numRevealed && tile.num && tile.num === view.rolled;
      const pulse = view.pulseTiles?.has(tile.id);
      const flip = tile.revealed && this.flipAt && Date.now() - this.flipAt < 1600;
      const key = [tile.revealed, tile.revealed && tile.res, tile.numRevealed && tile.num,
        faceDown, rolled && (view.rolledAt || true), pulse, flip && this.flipAt].join('|');
      const prior = this.tileCache.get(tile.id);
      if (prior?.key === key) continue;
      const node = drawTile(this.id, tile, { faceDown, rolled, pulse, flip });
      if (prior) this.land.replaceChild(node, prior.node);
      else this.land.append(node);
      this.tileCache.set(tile.id, { key, node });
    }
  }

  renderPieces(state, blind, colors = playerColors(state.players)) {
    const board = state.board;
    const key = JSON.stringify([state.roads, state.ships, state.buildings, state.longestRoad, blind, colors, state.players.map(p => p.flag),
      board.pirate, board.robber, board.robberHidden, board.tiles[board.robber]?.revealed, state.config.rules.noRobber]);
    if (this.pieceKey === key) return;
    this.pieceKey = key;
    clear(this.roads);
    clear(this.buildings);
    clear(this.robber);
    clear(this.pirate);
    if (board.pirate >= 0) this.pirate.append(drawPirate(board.sea[board.pirate], this.docks[board.pirate]));

    const trail = visibleLongestRoad(state);
    this.hasTrail = trail.length > 0;
    if (this.hasTrail) {
      const d = trail.map(id => routeSegment(board, id)).join('');
      this.roads.append(S('g', { class: 'island-winning-road', role: 'img',
        'aria-label': t('Longest Road') + ' · ' + state.players[state.longestRoad.owner].name + ' · ' + trail.length },
      S('path', { d, stroke: '#422411', 'stroke-width': 31 }),
      S('path', { d, stroke: '#ffcf38', 'stroke-width': 27 })));
    }

    const roadOwners = { ...state.roads };
    const buildingOwners = Object.fromEntries(Object.entries(state.buildings).map(([id, piece]) => [id, piece.owner]));
    const privateRoads = new Set();
    for (const piece of blind) {
      if (piece.eid != null) {
        roadOwners[piece.eid] = piece.pid;
        privateRoads.add(piece.eid);
      }
      buildingOwners[piece.vid] = piece.pid;
    }

    const paintedRoads = new Map();
    const saveRoadPath = (owner, ghost, d) => {
      const key = owner + ':' + Number(ghost);
      if (!paintedRoads.has(key)) paintedRoads.set(key, { owner, ghost, paths: [] });
      paintedRoads.get(key).paths.push(d);
    };

    // Keep one bend per shared corner, and paint it in the same pass as its road segments.
    const junctions = new Map();
    for (const vertex of board.vertices) {
      const exits = vertex.edges.filter(id => roadOwners[id] != null && !isShip(state, id)
        && (buildingOwners[vertex.id] == null || buildingOwners[vertex.id] === roadOwners[id]));
      const owner = exits.map(id => roadOwners[id]).find(pid =>
        exits.filter(id => roadOwners[id] === pid).length > 1);
      if (owner == null) continue;
      const joined = exits.filter(id => roadOwners[id] === owner);
      const center = `${vertex.x * UNIT} ${vertex.y * UNIT}`;
      const ends = joined.map(id => {
        const near = edgeLine(board, id, ROAD_JOIN_INSET);
        return board.edges[id].a === vertex.id ? `${near.x1} ${near.y1}` : `${near.x2} ${near.y2}`;
      });
      const d = ends.length === 2
        ? `M${ends[0]}Q${center} ${ends[1]}`
        : `M${ends[0]}L${center} ${ends[1]}M${center}L${ends[2]}`;
      junctions.set(vertex.id, owner);
      const ghost = joined.some(id => privateRoads.has(id));
      saveRoadPath(owner, ghost, d);
      this.roads.append(S('g', {
        class: 'island-road-junction' + (ghost ? ' is-private' : ''),
        style: pieceColor(colors[owner])
      },
      S('path', { d, class: 'island-road-junction-edge' }),
      S('path', { d, class: 'island-road-junction-face' })));
    }

    const road = (id, owner, ghost) => {
      const player = state.players[owner];
      const edge = board.edges[id];
      const joinedStart = junctions.get(edge.a) === owner;
      const joinedEnd = junctions.get(edge.b) === owner;
      const line = edgeLine(board, id, joinedStart ? ROAD_JOIN_INSET : .1, joinedEnd ? ROAD_JOIN_INSET : .1);
      saveRoadPath(owner, ghost, `M${line.x1} ${line.y1}L${line.x2} ${line.y2}`);
      const cssClass = 'island-road' + (ghost ? ' is-private' : '') + (joinedStart || joinedEnd ? ' is-joined' : '');
      this.roads.append(S('g', { class: cssClass, role: 'img', 'aria-label': player.name + ' · ' + t('Road'), style: pieceColor(colors[owner]) },
        S('g', { class: 'island-road-vector' },
          S('line', { ...line, transform: 'translate(3 4)', class: 'island-road-shadow' }),
          S('line', { ...line, class: 'island-road-outline' }),
          S('line', { ...line, class: 'island-road-face' }),
          S('line', { ...line, class: 'island-road-glint' }))
      ));
    };
    const building = (id, owner, type, ghost) => {
      const vertex = board.vertices[id];
      const player = state.players[owner];
      const upgraded = type === 'city';
      const kind = upgraded ? 'city' : 'settlement';
      const model = buildings[kind];
      const size = upgraded ? 62 : 49;
      const shape = S('g', { transform: upgraded ? 'scale(1.08)' : 'scale(1.16)' },
        S('ellipse', { cy: 14, cx: 8, rx: upgraded ? 32 : 24, ry: 9, class: 'island-piece-shadow' }),
        S('g', { class: 'island-building-vector' },
          S('path', { d: model.silhouette, class: 'island-building-outline' }),
          S('path', { d: model.wall, class: 'island-building-face' }),
          S('path', { d: model.side, class: 'island-building-side' }),
          S('path', { d: model.roof, class: 'island-building-roof' }),
          S('path', { d: model.roofEdge, class: 'island-building-roof-edge' }),
          S('path', { d: model.detail, class: 'island-building-detail' })),
        S('g', { class: 'island-building-painted' },
          drawBuildingSprite(kind, colors[owner], { x: -size / 2, y: 18 - size, width: size, height: size })),
        player.flag && S('g', { class: 'island-building-flag', transform: upgraded ? 'translate(19 -28)' : 'translate(12 -17)' },
          S('path', { d: 'M0 2v-17', stroke: '#26313b', 'stroke-width': 2, 'stroke-linecap': 'round' }),
          S('image', { x: 1, y: -15, width: 13, height: 8.67, href: flagURL(player.flag) })
        )
      );
      const placed = this.newAction && state.fx?.some(f =>
        f.kind === 'build' && f.at === id && f.what === kind && f.pid === owner);
      this.buildings.append(group(vertex.x, vertex.y, {
        class: 'island-building' + (ghost ? ' is-private' : ''), role: 'img',
        'aria-label': player.name + ' · ' + t(upgraded ? 'City' : 'Settlement'), style: pieceColor(colors[owner])
      }, S('g', { class: placed ? 'island-settle' : null }, shape)));
    };

    for (const [id, owner] of Object.entries(state.roads)) {
      if (isShip(state, id)) this.roads.append(drawShip(board, id, state.players[owner].name, colors[owner]));
      else road(+id, owner, false);
    }
    for (const [id, piece] of Object.entries(state.buildings)) building(+id, piece.owner, piece.type, false);
    for (const piece of blind) {
      if (piece.eid != null) road(piece.eid, piece.pid, true);
      building(piece.vid, piece.pid, piece.type, true);
    }
    for (const { owner, ghost, paths } of paintedRoads.values()) {
      const d = paths.join('');
      this.roads.append(S('g', {
        class: 'island-road-painted' + (ghost ? ' is-private' : ''),
        role: 'img', 'aria-label': state.players[owner].name + ' · ' + t('Road'),
        style: pieceColor(colors[owner])
      },
      S('path', { d, transform: 'translate(3 4)', class: 'island-road-shadow' }),
      S('path', { d, class: 'island-road-paint-edge' }),
      S('path', { d, class: 'island-road-paint-bevel' }),
      S('path', { d, class: 'island-road-paint' }),
      S('path', { d, class: 'island-road-paint-grain', stroke: 'url(#' + this.id('road-grain') + ')' })));
    }

    const blocked = board.tiles[board.robber];
    if (blocked?.revealed && !state.config.rules.noRobber && !board.robberHidden) {
      const desert = blocked.res === 'desert';
      const x = blocked.x * UNIT, y = (blocked.y - (desert ? 0 : .54)) * UNIT;
      const transform = `translate(${x} ${y}) scale(${desert ? '1.85 1.7' : '1.45 1.02'})`;
      this.robber.append(S('g', { transform, class: 'island-robber' },
        S('ellipse', { cx: 1, cy: 20, rx: 16, ry: 4, class: 'island-piece-shadow' }),
        S('path', { d: 'M-16 20q0-15 8-22q-5-9 2-16q6-7 13 0q7 7 1 16q8 9 8 22Q0 26-16 20z' }),
        S('path', { d: 'M-8-10Q0-14 8-10l-2 4q-6-2-12 0z', class: 'island-robber-mask' })
      ));
    }
  }

  renderFog(vision) {
    const key = JSON.stringify(vision);
    if (key === this.fogKey) return;
    this.fogKey = key;
    clear(this.fog);
    this.defs.querySelector('#' + this.id('vision'))?.remove();
    if (!vision) return;
    const mask = S('mask', { id: this.id('vision'), maskUnits: 'userSpaceOnUse', ...this.extent },
      S('rect', { ...this.extent, fill: '#fff' }),
      (vision.circles.length || vision.caps.length) && S('g', { filter: 'url(#' + this.id('fog-soft') + ')' },
        vision.circles.map(([x, y, r]) => S('circle', { cx: x * UNIT, cy: y * UNIT, r: r * UNIT, fill: '#000' })),
        vision.caps.map(([x1, y1, x2, y2, r]) => S('line', {
          x1: x1 * UNIT, y1: y1 * UNIT, x2: x2 * UNIT, y2: y2 * UNIT, stroke: '#000',
          'stroke-width': 2 * r * UNIT, 'stroke-linecap': 'round'
        }))
      )
    );
    this.defs.append(mask);
    this.fog.append(S('rect', { ...this.extent, class: 'island-fog', mask: 'url(#' + this.id('vision') + ')' }));
  }

  renderChoices(board, interaction) {
    this.interaction = interaction;
    const ids = interaction ? [...interaction.legal] : [];
    const key = JSON.stringify([interaction?.kind, interaction?.color, ids, interaction?.from,
      interaction?.kind === 'ship' && this.lastState.ships]);
    if (this.choiceKey === key) return;
    this.choiceKey = key;
    clear(this.choices);
    if (!interaction) return;
    const label = t(moveLabels[interaction.kind]);
    if (interaction.kind === 'ship' && interaction.from != null) {
      this.choices.append(onEdge(board, interaction.from, { class: 'island-ship-origin', 'aria-hidden': 'true' },
        S('circle', { r: 31 }), S('circle', { r: 31, class: 'island-ship-ring' })));
    }
    for (const id of ids) {
      const pick = event => {
        event.stopPropagation();
        this.interaction?.onPick(id);
      };
      const props = {
        class: 'island-choice',
        style: pieceColor(interaction.color || '#ffefbf'),
        'data-target': id,
        'aria-label': label + ' ' + (id + 1),
        tabindex: 0, role: 'button', onclick: pick,
        onkeydown: event => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            pick(event);
          }
        }
      };
      if (interaction.kind === 'robber' || interaction.kind === 'pirate') {
        const pirate = interaction.kind === 'pirate';
        const tile = pirate ? board.sea[id] : board.tiles[id];
        this.choices.append(group(tile.x, tile.y, props, polygon(pirate ? 74 : 83, { class: 'island-tile-choice' })));
      } else if (interaction.kind === 'ship') {
        const occupied = isShip(this.lastState, id);
        const r = occupied ? 31 : 22;
        this.choices.append(onEdge(board, id, { ...props, class: 'island-choice island-ship-choice' },
          S('circle', { r, fill: occupied ? 'none' : 'var(--island-marker-edge)' }),
          S('circle', { r, class: 'island-ship-ring' }),
          !occupied && S('path', { d: 'M-15 6H15L10 13H-10ZM-2-16V3H-13ZM1-12Q10-8 13 3H1Z' }),
          S('circle', { r: 40, class: 'island-vertex-hit' })
        ));
      } else if (interaction.kind === 'road') {
        const line = edgeLine(board, id, .24);
        this.choices.append(S('g', props,
          S('line', { ...line, class: 'island-road-choice-outline' }),
          S('line', { ...line, class: 'island-road-choice' }),
          S('line', { ...edgeLine(board, id, .20), class: 'island-road-hit' }),
          // A vertical line alone gives its focusable group a zero-width geometry box.
          S('circle', { cx: (line.x1 + line.x2) / 2, cy: (line.y1 + line.y2) / 2, r: 13, fill: 'transparent', 'pointer-events': 'none' })
        ));
      } else {
        const vertex = board.vertices[id];
        this.choices.append(group(vertex.x, vertex.y, props,
          S('circle', { r: interaction.kind === 'city' ? 24 : 14, class: 'island-vertex-choice' }),
          S('circle', { r: 28, class: 'island-vertex-hit' })
        ));
      }
    }
  }

  render(state, view = {}) {
    this.newAction = state.actions > this.previousAction;
    this.previousAction = state.actions;
    this.lastState = state;
    this.renderFrame(state.board);
    this.renderTerrain(state.board, view);
    this.renderPieces(state, view.blindOwn || [], view.colors);
    this.renderFog(view.vision);
    this.renderChoices(state.board, view.interaction);
  }

  tilePoint(id) {
    const tile = this.lastState?.board.tiles[id];
    return tile && { x: tile.x, y: 0, z: tile.y };
  }

  ping(x, z, color) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || this.pings.size >= 14) return;
    const marker = group(x, z, { class: 'island-ping', style: pieceColor(color) },
      S('circle', { r: 15, class: 'island-ping-ring' }),
      S('path', { d: 'M0 0v-37m0 1 29 8-29 9z', class: 'island-ping-flag' })
    );
    this.markers.append(marker);
    const timeout = setTimeout(() => {
      marker.remove();
      this.pings.delete(timeout);
    }, 1750);
    this.pings.add(timeout);
  }

  dispose() {
    if (this.wheelFrame) cancelAnimationFrame(this.wheelFrame);
    this.seaObserver?.disconnect();
    for (const ping of this.pings) clearTimeout(ping);
    clearTimeout(this.resetDrag);
    this.pings.clear();
    this.svg.remove();
  }
}
