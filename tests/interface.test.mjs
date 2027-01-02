import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { BoardView } from '../js/ui/boardView.js';
import { GUEST_SESSION, HOST_SESSION, Net } from '../js/net.js';
import { defaultConfig } from '../js/engine/config.js';

test('camera stays centered on the fitted axis, including after a window resize', () => {
  const camera = Object.assign(Object.create(BoardView.prototype), {
    svg: { setAttribute() {}, style: { setProperty() {} }, dataset: { seaAspect: '2' } },
    baseW: 800, baseH: 600, bx: 10, by: -20, cx: 400, cy: 280,
    seaViewport: { width: 1600, height: 600 },
  });
  camera.setZoom(1.5);
  assert.deepEqual([camera.cx, camera.cy], [10, 80]);
  camera.seaViewport = { width: 800, height: 1200 };
  camera.applyViewBox();
  assert.equal(camera.cy, -20);
  camera.setZoom(0.5);
  assert.deepEqual([camera.zoom, camera.cx, camera.cy], [1, 10, -20]);
  camera.setZoom(8);
  assert.equal(camera.zoom, 4);
});

test('starting with too few guest seats leaves the lobby and assignments intact', () => {
  const net = new Net();
  net.guests = [{ connected: true, seat: null }, { connected: true, seat: null }];
  const config = defaultConfig();
  config.players[1].kind = 'remote';
  assert.equal(net.startGame(config), false);
  assert.deepEqual(net.guests.map(g => g.seat), [null, null]);
});

function nativeRuntime() {
  const saves = new Map();
  const context = {
    localStorage: {
      getItem: key => saves.get(key) ?? null,
      setItem: (key, value) => saves.set(key, value),
      removeItem: key => saves.delete(key),
    },
    nativePublish: json => { context.snapshot = JSON.parse(json); },
    nativeNotice: message => { throw new Error(message); },
    clearTimeout, setTimeout, structuredClone,
  };
  const source = readFileSync(new URL('../ios/OpenHexes/GameRuntime.js', import.meta.url), 'utf8');
  runInNewContext(source, context);
  return { context, saves, runtime: context.gameRuntime };
}

test('native usage bridge stays off by default and stops on backgrounding or withdrawal', () => {
  const { context, saves, runtime } = nativeRuntime();
  const sent = [];
  context.Date = class extends Date { static now() { return Date.UTC(2026, 11, 19); } };
  context.nativeUsage = json => sent.push(JSON.parse(json));
  context.setInterval = () => 1;
  context.clearInterval = () => {};
  const game = JSON.stringify({ humans: 2, bots: 0, name: 'Private name', seed: 45, randomStart: false });
  runtime.start();
  runtime.startGame(game);
  runtime.setUsage('1.0.2', false);
  runtime.startGame(game);
  assert.deepEqual(sent, []);
  runtime.setUsage('1.0.2', true);
  assert.deepEqual(sent, [{
    event: 'active', role: 'local', day: true, week: true, month: true, returning: false,
    platform: 'ios', version: '1.0.2',
  }]);
  runtime.startGame(game);
  assert.deepEqual(sent[1], { event: 'start', mode: 'local', map: 'classic', platform: 'ios', version: '1.0.2' });
  assert.ok(saves.has('openhexes.lastPlayBucket'));
  runtime.setUsage('', true);
  assert.equal(saves.has('openhexes.lastPlayBucket'), false);
  runtime.startGame(game);
  assert.equal(sent.length, 2);
});

test('iPhone menu hides expired room links while retaining the local match', () => {
  const { context, saves, runtime } = nativeRuntime();
  const hoursAgo = n => Date.now() - n * 3600e3;
  saves.set(HOST_SESSION, JSON.stringify({ code: 'ABC23', at: hoursAgo(20), state: {} }));
  saves.set(GUEST_SESSION, JSON.stringify({ code: 'DEF45', at: hoursAgo(7) }));
  saves.set('katanittes.save.v1', '{}');
  runtime.start();
  assert.equal(context.snapshot.savedHost, 'ABC23');
  assert.equal(context.snapshot.savedGuest, undefined);
  assert.equal(context.snapshot.localSave, true);
  saves.set(HOST_SESSION, JSON.stringify({ code: 'ABC23', at: hoursAgo(25), state: {} }));
  saves.set(GUEST_SESSION, JSON.stringify({ code: 'DEF45', at: hoursAgo(1) }));
  runtime.start();
  assert.equal(context.snapshot.savedHost, undefined);
  assert.equal(context.snapshot.savedGuest, 'DEF45');
});

test('iPhone no-robber mode hides the piece and preserves legal placement targets', () => {
  const { context, runtime } = nativeRuntime();
  runtime.start();
  for (const hidden of [false, true]) {
    const options = { humans: 2, bots: 0, name: 'Player 1', seed: 45, randomStart: false, modes: hidden ? ['noRobber'] : [] };
    assert.equal(runtime.startGame(JSON.stringify(options)), true);
    const { board, choices } = context.snapshot.game;
    assert.equal(board.robberHidden, hidden);
    assert.ok(choices.placeSettlement.length > 0);
    assert.equal(runtime.send('placeSettlement', JSON.stringify({ vid: choices.placeSettlement[0] })), true);
    assert.ok(context.snapshot.game.choices.placeRoad.length > 0);
  }
});

test('portrait board rotates hit targets and pieces together without changing shared coordinates', () => {
  const board = { tiles: [{ id: 0, x: 2, y: 0 }], vertices: [{ id: 0, x: 0, y: 2 }] };
  const camera = Object.assign(Object.create(BoardView.prototype), {
    portrait: { matches: true },
    renderFrame() {},
    renderTerrain(value) { this.land = value; },
    renderPieces(state) { this.pieces = state.board; },
    renderFog() {},
    renderChoices(value) { this.targets = value; },
  });
  camera.render({ board });
  assert.equal(camera.land, camera.targets);
  assert.equal(camera.land, camera.pieces);
  assert.deepEqual(camera.targets.tiles[0], { id: 0, x: Math.sqrt(3), y: 1 });
  assert.deepEqual(camera.targets.vertices[0], { id: 0, x: -1, y: Math.sqrt(3) });
  assert.deepEqual(camera.tilePoint(0), { x: 2, y: 0, z: 0 });
  camera.portrait.matches = false;
  camera.render({ board });
  assert.equal(camera.targets, board);
  assert.equal(camera.land, board);
  assert.equal(camera.pieces, board);
});

test('map orientation follows the playable area and holds through trade and reversal', () => {
  let trading = false, closing = false;
  const table = {
    hasAttribute: () => trading,
    querySelector: () => ({ getAnimations: () => closing ? [{ id: 'trade-dock' }] : [] }),
  };
  const frames = { flat: { w: 1050, h: 950 }, upright: { w: 950, h: 1050 } };
  const camera = Object.assign(Object.create(BoardView.prototype), {
    fitToBoard: true, frames, upright: false,
    svg: { closest: () => table }, lastState: { board: { tiles: [], vertices: [] } },
    framesFor: () => frames, applyViewBox() {},
    renderFrame(board, upright) { this.upright = !!upright; },
    renderTerrain() {}, renderPieces() {}, renderFog() {}, renderChoices() {},
  });
  camera.resize({ width: 640, height: 746 });
  assert.equal(camera.upright, true);
  trading = true;
  camera.resize({ width: 640, height: 510 });
  camera.render(camera.lastState);
  assert.equal(camera.upright, true);
  trading = false;
  closing = true;
  camera.resize({ width: 640, height: 570 });
  assert.equal(camera.upright, true);
  closing = false;
  camera.resize({ width: 641, height: 640 });
  assert.equal(camera.upright, true);
  camera.resize({ width: 760, height: 640 });
  assert.equal(camera.upright, false);
});

test('ocean stays in board units when opening Trade, zooming, and panning', () => {
  const style = {};
  const camera = Object.assign(Object.create(BoardView.prototype), {
    svg: { setAttribute() {}, style: { setProperty(key, value) { style[key] = value; } }, dataset: { seaAspect: '2' } },
    baseW: 950, baseH: 1020, bx: 0, by: 0, cx: 0, cy: 0,
  });
  const ratios = [];
  for (const [width, height, zoom] of [[376, 532, 1], [376, 412, 1], [376, 320, 1], [376, 320, 2]]) {
    camera.seaViewport = { width, height };
    camera.setZoom(zoom);
    const [w, h] = style['--island-sea-size'].split(' ').map(parseFloat);
    assert.ok(w >= width && h >= height);
    ratios.push(w / (zoom * Math.min(width / camera.baseW, height / camera.baseH)));
  }
  assert.ok(ratios.every(value => Math.abs(value - ratios[0]) < .00001));
  camera.cx = 51;
  camera.cy = -102;
  camera.applyViewBox();
  assert.equal(style['--island-sea-position'], 'calc(50% + -32px) calc(50% + 64px)');
});
