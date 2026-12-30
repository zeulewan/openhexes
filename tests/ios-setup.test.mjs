import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import { PRESETS, MODES, defaultConfig } from '../js/engine/config.js';
import { SHAPES } from '../js/engine/board.js';
import { guestState, staticBoard } from '../js/roomView.js';
import { previewMatch } from '../js/ui/previewMatch.js';

const source = readFileSync(new URL('../ios/OpenHexes/GameRuntime.js', import.meta.url), 'utf8');

function native(saved = new Map()) {
  const ctx = {
    crypto:webcrypto, structuredClone,
    localStorage:{
      getItem:k => saved.get(k) ?? null, setItem:(k, v) => saved.set(k, v), removeItem:k => saved.delete(k),
    },
    setInterval:() => 1, clearInterval() {}, setTimeout:() => 2, clearTimeout() {},
    nativePublish(json) { ctx.snapshot = JSON.parse(json); },
    nativeNotice(message, kind) { if (kind === 'error') throw new Error(message); },
  };
  runInNewContext(source, ctx);
  const runtime = ctx.gameRuntime;
  runtime.start();
  const basic = { name:'P', humans:1, bots:3, capacity:4, code:'', timer:60, seed:1234 };
  return {
    runtime,
    catalog:JSON.parse(runtime.catalog()),
    homePreview:() => JSON.parse(runtime.homePreview()),
    preset:id => JSON.parse(runtime.applyPreset(JSON.stringify(basic), id)),
    preview:(settings, online = false) => JSON.parse(runtime.preview(JSON.stringify(settings), online)),
    saved,
    get game() { return ctx.snapshot.game; },
    sample(state) {
      saved.set('katanittes.save.v1', JSON.stringify(state));
      assert.ok(runtime.resume());
    },
    send(type, terms) { assert.ok(runtime.send(type, JSON.stringify(terms)), type); },
    play(settings) {
      assert.ok(runtime.startGame(JSON.stringify(settings)));
      return JSON.parse(saved.get('katanittes.save.v1'));
    },
  };
}

test('the home island shows the same connected pieces on iPhone and web without starting a game', () => {
  const app = native();
  const scene = app.homePreview();
  const { board, buildings, roads } = previewMatch();
  assert.deepEqual(scene, app.homePreview());
  assert.ok(!app.saved.has('katanittes.save.v1'));
  assert.equal(scene.board.tiles.length, 19);
  assert.equal(scene.board.coast.shape, 'classic');
  const { x, y, width, height, tabletopScale, landing } = scene.board.coast;
  assert.equal(x + width / 2, 0);
  assert.equal(y + height / 2, 0);
  // The 1536 × 1024 painted coastline is drawn around a 112 px tile radius.
  assert.ok(Math.abs(width / tabletopScale - 1536 / 112) < 1e-8);
  assert.ok(Math.abs(height / tabletopScale - 1024 / 112) < 1e-8);
  assert.deepEqual(landing, { offset: .72, width: .18, reach: .36 });
  assert.deepEqual(scene.board.tiles, board.tiles);
  assert.deepEqual(scene.board.vertices, board.vertices);
  assert.deepEqual(scene.board.edges, board.edges);
  assert.deepEqual(scene.board.ports, board.ports);
  assert.equal(scene.board.ports.length, 9);
  assert.equal(scene.board.ports.filter(port => port.ratio === 2).length, 5);
  assert.equal(scene.board.ports.filter(port => port.ratio === 3).length, 4);
  for (const port of scene.board.ports) {
    const { a, b, hexes } = scene.board.edges[port.edge];
    assert.equal(hexes.length, 1);
    assert.ok(scene.board.vertices[a] && scene.board.vertices[b] && a !== b);
  }
  assert.deepEqual(scene.roads, roads);
  assert.deepEqual(scene.buildings, buildings);
  const pieces = Object.values(scene.buildings);
  assert.equal(new Set(pieces.map(b => b.owner)).size, 4);
  assert.ok(pieces.some(b => b.type === 'city'));
  assert.ok(pieces.some(b => b.type === 'settlement'));
  for (const [id, { owner }] of Object.entries(scene.buildings)) {
    assert.ok(board.vertices[id].adj.every(other => !buildings[other]));
    assert.ok(board.vertices[id].edges.some(edge => roads[edge] === owner));
  }
});

test('iPhone presets show the same resolved options that will actually be played', () => {
  const app = native();
  for (const group of ['maps', 'modes', 'presets']) assert.ok(app.catalog[group].every(item => item.desc));
  for (const p of PRESETS) {
    const options = app.preset(p.id);
    const expected = defaultConfig();
    p.apply(expected);
    const preview = app.preview(options);
    assert.equal(preview.shape, expected.map.shape);
    assert.equal(preview.target, expected.rules.vpTarget);
    assert.deepEqual(options.modes, MODES.filter(m => m.get(expected)).map(m => m.id));
    assert.equal(options.timer, 60);
    const { config } = app.play(options);
    assert.equal(config.map.shape, preview.shape);
    assert.equal(config.rules.vpTarget, preview.target);
    assert.equal(config.rules.startBonus, expected.rules.startBonus);
    assert.equal(config.rules.devDeck, expected.rules.devDeck);
  }
  const quick = app.preset('speed');
  quick.modes = [];
  assert.equal(app.play(quick).config.rules.productionMult, 1);
  const explorer = app.preset('explorer');
  explorer.shape = 'classic';
  assert.equal(app.play(explorer).config.map.shape, 'classic');
});

test('native local map previews match the exact start, including configurable resource and number distributions', () => {
  const app = native();
  for (const [shape, spec] of Object.entries(SHAPES)) {
    if (shape === 'custom') continue;
    const options = { ...app.preset(spec.seafaring ? 'seafaring' : 'classic'), shape, size:47 };
    for (const resources of ['balanced','chaos']) for (const numbers of ['balanced','random']) {
      const input = { ...options, resources, numbers };
      const before = [...app.saved];
      const preview = app.preview(input);
      assert.deepEqual([...app.saved], before);
      const state = app.play(input);
      assert.equal(state.config.map.resources, resources);
      assert.equal(state.config.map.numbers, numbers);
      if (spec.random) assert.equal(preview.tiles.length, 47);
      assert.deepEqual(preview.tiles, state.board.tiles.map(({id,x,y,res,num}) => ({id,x,y,res,num})));
      assert.equal(preview.ports.length, state.board.ports.length);
      assert.equal(preview.target, state.config.rules.vpTarget);
    }
  }
});

test('map size, fog, automatic sizing, shuffle and setup warnings are reflected before starting', () => {
  const app = native();
  const basic = app.preset('classic');
  for (const [n,shape] of [[2,'classic'],[4,'classic'],[5,'extended'],[6,'extended'],[7,'big'],[8,'big']]) {
    assert.equal(app.preview({...basic,bots:n-1}).shape, shape);
    assert.equal(app.preview({...basic,capacity:n}, true).shape, shape);
  }
  const coast = opts => app.preview(opts).tiles.map(t => [t.x,t.y]);
  assert.deepEqual(coast(basic), coast({...basic,seed:5678}));
  assert.notDeepEqual(app.preview(basic).tiles, app.preview({...basic,seed:5678}).tiles);
  const large = { ...basic, shape:'pangea', size:60 };
  assert.notDeepEqual(coast(large), coast({...large,seed:5678}));
  assert.equal(coast(large).length,60);
  assert.equal(coast({...large,size:12}).length,12);
  assert.ok(app.preview({...basic,shape:'mini',bots:7,placements:3}).issue);
  for (const mode of ['flipped','fog','discovery']) {
    const p = app.preview({...app.preset('seafaring'),modes:['seafaring',mode]});
    assert.ok(p.tiles.every(t => t.res === null && t.num === null));
    assert.equal(p.ports.length,0);
  }
  assert.ok(app.preview({...basic,modes:['hiddenNumbers']}).tiles.every(t => t.num === null));
});

test('iPhone keeps the seat’s own remaining pieces during setup and projected opponent turns', () => {
  const app = native();
  const stock = () => [app.game.roadsLeft, app.game.settlementsLeft, app.game.citiesLeft];
  app.play({ ...app.preset('classic'), randomStart: false });
  assert.deepEqual(stock(), [15, 5, 4]);
  app.send('placeSettlement', { vid: app.game.choices.placeSettlement[0] });
  assert.deepEqual(stock(), [15, 4, 4]);
  app.send('placeRoad', { eid: app.game.choices.placeRoad[0] });
  assert.equal(app.game.current, 1);
  assert.deepEqual(stock(), [14, 4, 4]);

  const state = JSON.parse(app.saved.get('katanittes.save.v1'));
  const guest = guestState(state, 0);
  app.sample({ ...guest, config: state.config, viewerSeat: 0, board: { ...staticBoard(state), ...guest.board } });
  assert.equal(app.game.seat, 0);
  assert.equal(app.game.current, 1);
  assert.deepEqual(stock(), [14, 4, 4]);
});

test('iPhone reports the remaining development deck after a purchase without revealing the draw to a guest', () => {
  const app = native();
  const options = { ...app.preset('classic'), randomStart: false, startBonus: 2 };
  const state = app.play(options);
  assert.equal(app.game.deckRemaining, 25);
  assert.equal(app.game.devDeck, undefined);
  state.phase = 'main';
  app.sample(state);
  app.send('buyDev', {});
  assert.equal(app.game.deckRemaining, 24);
  assert.equal(app.game.dev.length, 1);

  // Rejoin the static board and the same public projection used by peer and server rooms.
  const after = JSON.parse(app.saved.get('katanittes.save.v1'));
  after.players[0].kind = 'remote';
  after.players[1].kind = 'human';
  const guest = guestState(after, 1);
  assert.equal(guest.devDeck, undefined);
  assert.equal(guest.devRemaining, 24);
  app.sample({ ...guest, config: after.config, viewerSeat: 1, board: { ...staticBoard(after), ...guest.board } });
  assert.equal(app.game.seat, 1);
  assert.equal(app.game.deckRemaining, 24);
  assert.equal(app.game.players[0].developmentCards, 1);
  assert.equal(app.game.players[0].dev, undefined);
  assert.deepEqual(app.game.dev, []);

  const empty = app.play({ ...options, deck: 'none' });
  empty.phase = 'main';
  app.sample(empty);
  assert.equal(app.game.deckRemaining, 0);
  assert.equal(app.game.canBuy, false);
});

test('layout gallery restores all four seat and award combinations without rewriting the saved game', () => {
  const samples = JSON.parse(readFileSync(new URL('../ios/OpenHexes/PreviewMatches.json', import.meta.url), 'utf8'));
  for (const variant of ['', '5', 'Awards', '5Awards']) {
    const app = native();
    for (const scene of ['turn', 'trade', 'offer', 'watch', 'roll', 'discard', 'build', 'dev', 'steal', 'alerts']) {
      const sample = samples[scene + variant];
      assert.ok(sample.demo);
      app.sample(sample);
      assert.equal(app.game.deckRemaining, sample.devDeck.length);
      assert.equal(app.game.players.length, variant.startsWith('5') ? 5 : 4);
      assert.equal(app.game.roadHolder === app.game.seat, variant.endsWith('Awards'));
      assert.equal(app.game.armyHolder === app.game.seat, variant.endsWith('Awards'));
      if (scene === 'trade') {
        assert.equal(app.game.ratios.sheep, 2);
        app.send('bankTrade', { give: 'sheep', get: 'wheat', turn: app.game.turn });
        assert.equal(app.game.hand.sheep, 0);
        assert.equal(app.game.hand.wheat, 4);
        const target = app.game.players.length - 1;
        app.send('proposeTrade', { give: { wood: 1 }, get: { ore: 1 }, to: [target] });
        assert.deepEqual(app.game.trade.to, [target]);
        app.send('cancelTrade', { tradeId: app.game.trade.id });
        assert.ok(!app.game.trade);
      } else if (scene === 'build') {
        const { roadsLeft, settlementsLeft, citiesLeft } = sample.players[0];
        app.send('build', { what: 'city', at: app.game.choices.city[0] });
        assert.equal(app.game.roadsLeft, roadsLeft);
        assert.equal(app.game.settlementsLeft, settlementsLeft + 1);
        assert.equal(app.game.citiesLeft, citiesLeft - 1);
      } else if (scene === 'dev') {
        app.send('buyDev', {});
        assert.equal(app.game.deckRemaining, sample.devDeck.length - 1);
        assert.equal(app.game.dev.length, sample.players[0].dev.length + 1);
      } else if (scene === 'discard') {
        assert.equal(app.game.pendingDiscard, 7);
        app.send('discard', { res: { wood: 3, wheat: 3, ore: 1 } });
        assert.equal(app.game.pendingDiscard, 0);
        assert.equal(app.game.hand.wood, 1);
      } else if (scene === 'roll') {
        const count = app.game.rollCount;
        app.send('roll', {});
        assert.equal(app.game.rollCount, count + 1);
        assert.equal(app.game.dice.length, 2);
      }
      assert.equal(app.saved.get('katanittes.save.v1'), JSON.stringify(sample), scene);
    }
  }
});

test('all 39 iPhone menu languages work offline, survive restart and leave names alone', () => {
  const { runtime, catalog, saved } = native();
  assert.equal(new Set(catalog.languages.map(item => item.id)).size, 39);
  assert.equal(catalog.languages.filter(item => !item.desc).length, 6);
  for (const { id, name } of catalog.languages) {
    assert.ok(name);
    runtime.language(id);
    for (const template of ['Fully free and open source', 'Online board game for 2–8 players', 'Settings',
      'Log in', 'Play online with friends', 'Language', 'Create account', 'Map editor', 'Show password', 'Your turn']) {
      const label = runtime.translate(template, {});
      assert.ok(label.length && !label.includes('undefined'), id + ' ' + template);
      if (id !== 'en' && template === 'Play online with friends') assert.notEqual(label, template, id);
    }
    assert.equal(saved.get('katanittes.lang'), id);
    assert.ok(runtime.translate('{name} wins', { name:'Sora_32' }).includes('Sora_32'));
  }
  assert.equal(saved.has('katanittes.device-translations'), false);
  runtime.language('ar');
  assert.equal(native(saved).runtime.translate('Settings', {}), 'الإعدادات');
  runtime.language('zh-Hant');
  assert.equal(native(saved).runtime.translate('Language', {}), '語言');
  runtime.language('en');
  assert.equal(native(saved).runtime.translate('Settings', {}), 'Settings');
});

test('iPhone language packs preserve menu labels and validate placeholders and late results', () => {
  const { runtime, saved } = native();
  runtime.language('ja');
  const phrases = Array.from(runtime.devicePhrases());
  assert.ok(phrases.length > 800);
  assert.ok(!phrases.some(text => text.includes('Sora_32')));
  const pack = phrases.map(text => 'JP ' + text);
  assert.equal(runtime.applyTranslations('ja', pack.slice(1)), false);
  assert.equal(runtime.applyTranslations('ko', pack), false);
  assert.equal(saved.has('katanittes.device-translations'), false);
  const i = phrases.findIndex(phrase => phrase === '%801% wins');
  assert.ok(i >= 0);
  pack[i] = 'Lost variable';
  assert.ok(runtime.applyTranslations('ja', pack));
  assert.equal(runtime.translate('Settings', {}), '設定');
  assert.equal(runtime.translate('{name} wins', {name:'Sora_32'}), 'Sora_32 wins');
  pack[i] = '%801%の勝ち';
  assert.ok(runtime.applyTranslations('ja', pack));
  assert.equal(native(saved).runtime.translate('{name} wins', {name:'Sora_32'}), 'Sora_32の勝ち');
  runtime.language('en');
  assert.equal(runtime.applyTranslations('ja', pack), false);
  assert.equal(runtime.translate('Settings', {}), 'Settings');
});
