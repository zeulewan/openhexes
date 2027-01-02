// Lightweight SVG board. The game supplies filtered visibility and legal picks.
import { t } from '../i18n.js';
import { visibleLongestRoad } from '../engine/game.js';
import { presetCoastFrame } from './coastArt.js';
import { s as S, clear } from './dom.js';
import { flagURL } from './flag.js';
import { timberRoads } from './timberRoads.js';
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
const moveLabels = { settlement: 'Settlement', city: 'City', road: 'Road', robber: 'Move the robber' };
const ROAD_JOIN_INSET = .12;
const CLASSIC_PLAYFIELD_SCALE = 1.032;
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

// Rotate display coordinates only. Saved games, room messages and pings use the original frame.
// All pieces share these anchors, so buildings, labels and hulls stay upright.
function turnPoint(point, direction = 1) {
  const { x, y } = point;
  const cos = Math.sqrt(3) / 2;
  return { ...point, x: x * cos - direction * y / 2, y: direction * x / 2 + y * cos };
}

function uprightLayout(board) {
  return { ...board, tiles: board.tiles.map(point => turnPoint(point)), vertices: board.vertices.map(point => turnPoint(point)) };
}

// Solve pier spacing on the unrotated water hexes. Compare complete frames,
// including upright hulls and the largest piece that can sit at any vertex.
// Reserve that space up front so placing a city never moves the camera.
function boardFrame(board, upright, classic, inGame) {
  const compact = inGame && classic && upright;
  const signs = layoutPortBadges(board, classic, compact ? .56 : .72);
  const badges = upright ? signs.map(point => turnPoint(point)) : signs;
  const projected = upright ? uprightLayout(board) : board;
  const edges = projected.tiles.map(({ x, y }) => [x, y, upright ? 1.08 : .96, upright ? .96 : 1.08]);
  for (const badge of badges) edges.push([badge.x, badge.y, .375 * badge.scale, (inGame ? .375 : .30) * badge.scale]);
  if (inGame) {
    for (const { x, y } of projected.vertices) edges.push([x, y - .14, .34, .35]);
  }
  const margin = inGame ? .075 : upright && classic ? 0 : .17;
  const left = Math.min(...edges.map(([x, , radius]) => x - radius)) - margin;
  const right = Math.max(...edges.map(([x, , radius]) => x + radius)) + margin;
  const top = Math.min(...edges.map(([, y, , radius]) => y - radius)) - (inGame ? .09 : .17);
  const bottom = Math.max(...edges.map(([, y, , radius]) => y + radius)) + (compact ? .20 : inGame ? .08 : .15);
  return {
    x: (right + left) * UNIT / 2, y: (bottom + top) * UNIT / 2,
    w: (right - left) * UNIT, h: (bottom - top) * UNIT, badges
  };
}

function betterFit(viewport, flat, upright, previous) {
  const fit = frame => Math.min(viewport.width / frame.w, viewport.height / frame.h);
  const gain = fit(upright) / fit(flat);
  // Keep either orientation in a nearly square tie. Ignore rounding noise
  // from fractional grid sizes and the browser's changing address bar.
  if (Math.abs(1 - gain) < .005) return previous ?? viewport.height > viewport.width;
  return gain > 1;
}

function pieceColor(color) {
  return { '--island-piece-color': color };
}

export class BoardView {
  constructor(container, { interactive = true, previewTheme, onZoomChange, rotateInPortrait = false } = {}) {
    this.id = name => 'island-' + this.instance + '-' + name;
    this.instance = ++nextId;
    this.zoom = 1;
    this.cx = this.cy = null;
    this.playfieldScale = 1;
    this.tileCache = new Map();
    this.pings = new Set();
    this.defs = boardDefinitions(this.id);
    this.coast = S('g');
    this.land = S('g');
    this.ports = S('g');
    this.portSigns = S('g');
    this.roads = S('g', { class: 'island-pieces' });
    this.buildings = S('g', { class: 'island-pieces' });
    this.robber = S('g', { class: 'island-pieces' });
    this.fog = S('g', { class: 'island-pieces' });
    this.choices = S('g');
    this.markers = S('g', { class: 'island-pieces', 'aria-hidden': 'true' });
    this.playfield = S('g', { class: 'island-playfield' },
      this.land, this.ports, this.roads, this.buildings, this.robber, this.portSigns, this.fog, this.choices, this.markers);
    this.svg = S('svg', { class: 'board-svg island-board', role: 'group', 'aria-label': t('Map') },
      this.defs, this.coast, this.playfield);
    this.onZoomChange = onZoomChange;
    this.fitToBoard = rotateInPortrait && interactive;
    if (rotateInPortrait && !interactive) {
      this.portrait = matchMedia('(orientation: portrait)');
      this.reorient = () => {
        if (this.lastState) this.render(this.lastState, this.lastView);
      };
      this.portrait.addEventListener('change', this.reorient);
    }
    this.svg.addEventListener('boardthemechange', () => {
      if (this.lastState) this.render(this.lastState, this.lastView);
      this.syncPlayfieldScale();
      this.setZoom(this.zoom);
    });
    container.append(this.svg);
    if (previewTheme) this.setPreviewTheme(previewTheme);
    else initializeArtwork(this.svg);
    if (interactive) {
      this.initPanZoom();
      this.seaObserver = new ResizeObserver(([entry]) => this.resize(entry.contentRect));
      this.seaObserver.observe(this.svg);
    }
  }

  setPreviewTheme({ texture, custom, mode, tileEdge, roadSeams }) {
    this.svg.dataset.previewSeams = String(!!roadSeams);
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
      const original = this.upright ? turnPoint(point, -1) : point;
      const x = original.x / UNIT, z = original.y / UNIT;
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
    const p = this.upright ? turnPoint({ x, y: z }) : { x, y: z };
    return matrix && this.cx != null ? new DOMPoint(p.x * UNIT, p.y * UNIT).matrixTransform(matrix) : null;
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

  resize(viewport) {
    const { width, height } = viewport;
    if (!width || !height) return;
    this.seaViewport = viewport;
    if (this.fitToBoard) {
      // A trade takes space from the board temporarily, in both directions.
      // Fit to the normal table, unless the window itself has changed size.
      const table = this.svg.closest('.game');
      const windowChanged = this.windowWidth !== globalThis.innerWidth || this.windowHeight !== globalThis.innerHeight;
      if (windowChanged || (!table?.hasAttribute('data-trading') &&
          !table?.querySelector('.actionbar')?.getAnimations().some(a => a.id === 'trade-dock'))) {
        this.windowWidth = globalThis.innerWidth;
        this.windowHeight = globalThis.innerHeight;
        this.fitViewport = viewport;
        if (this.frames && this.upright !== betterFit(viewport, this.frames.flat, this.frames.upright, this.upright)) {
          this.render(this.lastState, this.lastView);
          return;
        }
      }
    }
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
    // Size the ocean in map units. Keep enough overhang for the changing
    // letterbox during trades. Only extreme aspect ratios need extra cover.
    const panorama = Math.max(this.baseW, this.baseH * aspect) * 1.5;
    const seaWidth = Math.max(panorama * scale, Math.max(width, height * aspect) * this.zoom);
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
    const scale = this.classicLayout && !this.upright && boardTheme === 'tabletop' && boardCustom === 'false' ? CLASSIC_PLAYFIELD_SCALE : 1;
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

  framesFor(board) {
    const key = board.tiles.map(tile => [tile.q, tile.r].join(',')).join(';') + '|' +
      board.ports.map(port => [port.edge, port.type, port.ratio].join(',')).join(';');
    if (key !== this.frames?.key) {
      const classic = presetCoastFrame(board)?.shape === 'classic';
      const inGame = !!this.svg.closest('.game');
      this.frames = {
        key, classic,
        flat: boardFrame(board, false, classic, inGame),
        upright: boardFrame(board, true, classic, inGame)
      };
    }
    return this.frames;
  }

  renderFrame(board, upright, frames = this.framesFor(board)) {
    const b = board.bounds;
    const key = (upright ? 'upright:' : '') + frames.key;
    if (key === this.frameKey) return;
    this.frameKey = key;
    this.upright = !!upright;
    if (upright) this.fog.setAttribute('transform', 'rotate(30)');
    else this.fog.removeAttribute('transform');
    clear(this.markers);
    this.classicLayout = frames.classic;
    this.syncPlayfieldScale();
    const { x, y, w, h, badges } = upright ? frames.upright : frames.flat;
    this.baseW = w * this.playfieldScale;
    this.baseH = h * this.playfieldScale;
    this.bx = x * this.playfieldScale;
    this.by = y * this.playfieldScale;
    this.extent = {
      x: b.minX * UNIT - 4500, y: b.minY * UNIT - 4500,
      width: (b.maxX - b.minX) * UNIT + 9000, height: (b.maxY - b.minY) * UNIT + 9000
    };
    const coast = drawCoast(board);
    if (upright) coast.setAttribute('transform', 'rotate(30)');
    clear(this.coast).append(coast, drawAtmosphere({ x, y, w, h }));
    clear(this.ports).append(...board.ports.map((port, i) => drawPortDock(port, upright || board, badges[i])));
    clear(this.portSigns).append(...board.ports.map((port, i) => drawPortBadge(port, badges[i])));
    updatePortArtwork(this.svg);
    this.tileCache.clear();
    clear(this.land);
    this.fogKey = null;
    this.pieceKey = null;
    this.choiceKey = null;
    this.resetView();
  }

  renderTerrain(board, view, noRobber) {
    if (view.flipAt) this.flipAt = view.flipAt;
    for (const tile of board.tiles) {
      const faceDown = !tile.revealed && !!view.faceDown;
      const blocked = !noRobber && !board.robberHidden && tile.id === board.robber;
      const rolled = tile.revealed && tile.numRevealed && tile.num && tile.num === view.rolled;
      const pulse = view.pulseTiles?.has(tile.id);
      const flip = tile.revealed && this.flipAt && Date.now() - this.flipAt < 1600;
      const key = [tile.revealed, tile.revealed && tile.res, tile.numRevealed && tile.num,
        faceDown, blocked, rolled && (view.rolledAt || true), pulse, flip && this.flipAt].join('|');
      const prior = this.tileCache.get(tile.id);
      if (prior?.key === key) continue;
      const node = drawTile(this.id, tile, { faceDown, blocked, rolled, pulse, flip, upright: this.upright });
      if (prior) this.land.replaceChild(node, prior.node);
      else this.land.append(node);
      this.tileCache.set(tile.id, { key, node });
    }
  }

  renderPieces(state, blind, colors = playerColors(state.players)) {
    const board = state.board;
    const seams = this.svg.dataset.roadSeams === 'true';
    const key = JSON.stringify([seams, this.upright, state.roads, state.buildings, state.longestRoad, blind, colors, state.players.map(p => p.flag),
      board.robber, board.robberHidden, board.tiles[board.robber]?.revealed, state.config.rules.noRobber]);
    if (this.pieceKey === key) return;
    this.pieceKey = key;
    clear(this.roads);
    clear(this.buildings);
    clear(this.robber);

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
    const trail = visibleLongestRoad(state);
    const highlighted = new Set(trail);
    // As on iPhone, only a lone tip at a mixed junction retreats. Account
    // for both round caps, the extra width of the gold trail and a sliver of board.
    const inset = (vertex, owner) => {
      if (buildingOwners[vertex] != null) return 0;
      const exits = board.vertices[vertex].edges.filter(id => roadOwners[id] != null);
      if (exits.length < 2 || exits.filter(id => roadOwners[id] === owner).length > 1) return 0;
      const clearance = exits.some(id => highlighted.has(id)) ? .305 : .25;
      const through = new Set(exits.map(id => roadOwners[id])).size < exits.length;
      return through ? clearance : clearance / Math.sqrt(3);
    };
    const roadPath = id => {
      const edge = board.edges[id], owner = roadOwners[id];
      const line = edgeLine(board, id, inset(edge.a, owner), inset(edge.b, owner));
      return `M${line.x1} ${line.y1}L${line.x2} ${line.y2}`;
    };
    if (trail.length) {
      const d = trail.map(roadPath).join('');
      this.roads.append(S('g', { class: 'island-winning-road', role: 'img',
        'aria-label': t('Longest Road') + ' · ' + state.players[state.longestRoad.owner].name + ' · ' + trail.length },
      S('path', { d, stroke: '#422411', 'stroke-width': 31 }),
      S('path', { d, stroke: '#ffcf38', 'stroke-width': 27 })));
    }
    const saveRoadPath = (owner, ghost, d) => {
      const key = owner + ':' + Number(ghost);
      if (!paintedRoads.has(key)) paintedRoads.set(key, { owner, ghost, paths: [] });
      paintedRoads.get(key).paths.push(d);
    };

    // Square-ended vector themes need an explicit bend between adjacent segments.
    const junctions = new Map();
    for (const vertex of board.vertices) {
      const exits = vertex.edges.filter(id => roadOwners[id] != null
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
      const line = edgeLine(board, id, joinedStart ? ROAD_JOIN_INSET : Math.max(.1, inset(edge.a, owner)),
        joinedEnd ? ROAD_JOIN_INSET : Math.max(.1, inset(edge.b, owner)));
      saveRoadPath(owner, ghost, roadPath(id));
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

    for (const [id, owner] of Object.entries(state.roads)) road(+id, owner, false);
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

    this.roads.append(timberRoads(board, roadOwners, buildingOwners, colors, privateRoads, seams, this.id));
    const blocked = board.tiles[board.robber];
    if (blocked?.revealed && !state.config.rules.noRobber && !board.robberHidden) {
      const desert = blocked.res === 'desert';
      this.robber.append(group(blocked.x, blocked.y - (desert ? 0 : .53), { class: 'island-robber' },
        S('image', { class: 'chart-hood', x: -21.75, y: -36.9, width: 43.5, height: 73.8,
          href: new URL('../../assets/themes/tabletop/chart/hood.png', import.meta.url).href,
          transform: desert ? null : 'scale(.73)' }),
        S('path', { transform: desert ? 'scale(1.8)' : 'scale(1.05)',
          d: 'M-16 20Q-16 5-8-2C-21-28 21-28 8-2Q16 7 16 20Q0 26-16 20Z' })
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
    const ids = interaction?.kind === 'victim' ? [interaction.tile] : interaction ? [...interaction.legal] : [];
    const key = JSON.stringify([interaction?.kind, interaction?.color, ids]);
    if (this.choiceKey === key) return;
    this.choiceKey = key;
    clear(this.choices);
    if (!interaction) return;
    if (interaction.kind === 'victim') {
      // Player cards own the choice now. Only mark the pending destination.
      const tile = board.tiles[interaction.tile];
      this.choices.append(group(tile.x, tile.y, { 'aria-hidden': 'true' },
        polygon(83, { class: 'island-robber-destination', transform: this.upright ? 'rotate(30)' : null })));
      return;
    }
    const label = t(moveLabels[interaction.kind]);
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
      if (interaction.kind === 'robber') {
        const tile = board.tiles[id];
        this.choices.append(group(tile.x, tile.y, props, polygon(83, { class: 'island-tile-choice', transform: this.upright ? 'rotate(30)' : null })));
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
    this.lastView = view;
    const frames = this.fitToBoard ? this.framesFor(state.board) : undefined;
    const rotate = frames
      ? betterFit(this.fitViewport || this.svg.getBoundingClientRect(), frames.flat, frames.upright, this.upright)
      : this.portrait?.matches ?? view.uprightPreview;
    const upright = rotate ? uprightLayout(state.board) : null;
    this.renderFrame(state.board, upright, frames);
    this.renderTerrain(upright || state.board, view, state.config?.rules?.noRobber);
    this.renderPieces(upright ? { ...state, board: upright } : state, view.blindOwn || [], view.colors);
    this.renderFog(view.vision);
    this.renderChoices(upright || state.board, view.interaction);
  }

  tilePoint(id) {
    const tile = this.lastState?.board.tiles[id];
    return tile && { x: tile.x, y: 0, z: tile.y };
  }

  ping(x, z, color) {
    if (!Number.isFinite(x) || !Number.isFinite(z) || this.pings.size >= 14) return;
    const point = this.upright ? turnPoint({ x, y: z }) : { x, y: z };
    const marker = group(point.x, point.y, { class: 'island-ping', style: pieceColor(color) },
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
    this.portrait?.removeEventListener('change', this.reorient);
    this.seaObserver?.disconnect();
    for (const ping of this.pings) clearTimeout(ping);
    clearTimeout(this.resetDrag);
    this.pings.clear();
    this.svg.remove();
  }
}
