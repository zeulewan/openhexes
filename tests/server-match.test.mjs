import assert from 'node:assert/strict';
import test from 'node:test';
import { SHAPES } from '../js/engine/board.js';
import { botAct } from '../js/engine/bot.js';
import { defaultConfig, MODES, PLAYER_COLORS, PRESETS } from '../js/engine/config.js';
import { RES } from '../js/engine/constants.js';
import {
  legalPirateTiles, legalSetupSettlements, legalSetupShips, legalShipMoves, legalShips, pendingActors, victoryPoints,
} from '../js/engine/game.js';
import { staticBoard } from '../js/roomView.js';
import {
  act, advance, createMatch, deadline, project, setController, setPaused, setTimer, validateConfig, validateIdentity,
} from '../server/match.mjs';

function config(count = 3) {
  const cfg = defaultConfig();
  cfg.rules.randomStart = false;
  cfg.players = Array.from({ length: count }, (_, i) => ({
    name: 'Player ' + i, kind: 'human', color: PLAYER_COLORS[i], remote: i !== 0,
  }));
  return cfg;
}

function conservation(s) {
  for (const r of RES) {
    let total = s.bank[r];
    assert.ok(Number.isInteger(total) && total >= 0);
    for (const p of s.players) {
      assert.ok(Number.isInteger(p.res[r]) && p.res[r] >= 0);
      total += p.res[r];
    }
    assert.equal(total, s.bankTotal);
  }
  assert.ok(s.players.reduce((n, p) => n + p.dev.length, s.devDeck.length) <= s.devTotal);
}

// Increase OPENHEXES_MATCH_SIMULATIONS for a release soak. The human seat
// submits ordinary JSON actions, while server bots can only move via alarms.
const simulations = Number(process.env.OPENHEXES_MATCH_SIMULATIONS || 3);
test('server-authoritative self-play with changing maps, rules and seats', () => {
  const shapes = Object.keys(SHAPES).filter(k => k !== 'custom');
  let actions = 0;
  for (let i = 0; i < simulations; i++) {
    const cfg = config(2 + i % 7);
    for (const [k, player] of cfg.players.entries()) {
      if (k > 0) Object.assign(player, { kind: 'bot', remote: false });
      player.level = ['easy', 'normal', 'hard'][(i + k) % 3];
    }
    cfg.map.shape = shapes[i % shapes.length];
    if (cfg.players.length > 4 && ['classic', 'mini'].includes(cfg.map.shape)) cfg.map.shape = 'extended';
    cfg.map.size = 24 + i % 18;
    cfg.map.gold = i % 4;
    cfg.map.resources = i % 3 === 0 ? 'chaos' : 'balanced';
    cfg.map.numbers = i % 5 === 0 ? 'random' : 'balanced';
    cfg.map.ports = ['normal', 'many', 'few', 'none'][i % 4];
    MODES.forEach((m, k) => m.set(cfg, ((i * 2654435761) >>> (k + 3)) % 3 === 0));
    if (SHAPES[cfg.map.shape].seafaring) cfg.modes.seafaring = true;
    cfg.rules.vpTarget = 6 + i % 5;
    cfg.rules.setupRounds = i % 8 === 0 ? 3 : 2;
    cfg.rules.startBonus = i % 3 === 0 ? 1 : 0;
    cfg.rules.turnTimerSeconds = i % 4 === 0 ? 0 : 30;
    let now = 1000;
    let s = createMatch(cfg, now);
    if (i % 2 === 0) setController(s, 0, 'bot', now);
    while (s.phase !== 'gameOver') {
      const context = 'game ' + i + ' ' + cfg.map.shape + ' ' + s.phase + ' ' + s.turn;
      assert.ok(s.turn < 2000 && s.actions < 50000, context);
      const choice = s.players[0].kind === 'human' && pendingActors(s).includes(0) && botAct(s, 0);
      if (choice) act(s, 0, JSON.parse(JSON.stringify(choice)), now);
      else {
        const at = deadline(s);
        assert.ok(at != null && at >= now, context);
        now = at;
        assert.equal(advance(s, now), true, context);
      }
      if (s.actions === 65) s = JSON.parse(JSON.stringify(s));
      conservation(s);
    }
    actions += s.actions;
    assert.equal(deadline(s), null);
    assert.ok(victoryPoints(s, s.winner) >= cfg.rules.vpTarget);
    if (simulations > 100 && (i + 1) % 250 === 0) console.log(i + 1, 'matches,', actions, 'actions');
  }
});

function placed(cfg = config(), now = 1000) {
  const s = createMatch(cfg, now);
  while (s.phase === 'setup') act(s, s.current, botAct(s, s.current), now);
  assert.equal(s.phase, 'roll');
  return s;
}

function rejected(s, seat, action, now = 1000) {
  const copy = structuredClone(s);
  assert.throws(() => act(s, seat, action, now));
  assert.deepEqual(s, copy);
}

test('only bounded player profiles and supported flags may enter a room', () => {
  const grid = '0123456789ab'.repeat(12);
  const identity = { name:'Ana', color:'#af101D', flag:grid };
  assert.deepEqual(validateIdentity({ ...identity, name:' Ana ', token:'private', kind:'bot' }), identity);
  const png = size => 'data:image/png;base64,' + Buffer.from(
    '\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00' + String.fromCharCode(size) + '\x00\x00\x00P' + 'a'.repeat(21),
    'latin1').toString('base64');
  assert.equal(validateIdentity({ ...identity, flag:png(120) }).flag, png(120));
  for (const invalid of [
    null, {}, [], { name:99 }, { name:'   ' }, { name:'x\nx' }, { name:'a'.repeat(33) },
    { ...identity, color:'url(https://example.org)' }, { ...identity, flag:123 },
    ...[grid.slice(1), 'data:image/svg+xml;base64,dGVzdA==', png(119), 'data:image/png;base64,AAAA',
      'data:image/png;base64,' + 'A'.repeat(60000)].map(flag => ({ ...identity, flag })),
  ]) assert.throws(() => validateIdentity(invalid));
});

test('only assigned rooms may create human seats, validated settings round-trip, and seeds remain private', () => {
  const cfg = defaultConfig();
  cfg.players[1].kind = 'remote';
  cfg.seed = 123;
  const lobby = validateConfig(cfg);
  assert.ok(!Object.hasOwn(lobby, 'seed'));
  assert.throws(() => createMatch(lobby));
  lobby.players[1].kind = 'human';
  lobby.players[1].remote = true;
  assert.throws(() => validateConfig(lobby));
  const s = createMatch(lobby);
  assert.equal(s.players[1].remote, true);
  assert.ok(!Object.hasOwn(s.config, 'seed'));
  assert.deepEqual(validateConfig(s.config, { seated:true }), s.config);
  for (const bad of [
    null, [], {}, { ...cfg, players:[cfg.players[0]] }, { ...cfg, players:config(9).players },
    { ...cfg, players:[cfg.players[2], cfg.players[0]] },
    { ...cfg, players:[cfg.players[0], { ...cfg.players[1], level:'constructor' }] },
    { ...cfg, players:[cfg.players[0], { ...cfg.players[1], kind:'admin' }] },
    { ...cfg, players:[cfg.players[0], { ...cfg.players[1], remote:true }] },
    { ...cfg, players:[cfg.players[0], { ...cfg.players[1], dev:['vp'] }] },
    { ...cfg, map:{ size:601 } }, { ...cfg, map:{ shape:'constructor' } },
    { ...cfg, map:{ ports:['normal'] } }, { ...cfg, map:{ gold:0.5 } },
    { ...cfg, rules:{ turnTimerSeconds:10 } }, { ...cfg, rules:{ startBonus:1e100 } },
    { ...cfg, rules:{ productionMult:'2' } }, { ...cfg, rules:{ maxRoads:100 } },
    { ...cfg, rules:{ devDeck:'__proto__' } }, { ...cfg, rules:{ seed:45 } },
    { ...cfg, modes:{ fog:'false' } }, { ...cfg, modes:{ chaosEvery:-1 } },
    { ...cfg, modes:{ seafaring:1 } }, { ...cfg, modes:{ discovery:true } },
    { ...cfg, map:{ shape:'homeWaters' } }, { ...cfg, map:{ shape:'tradeWinds' } },
    { ...cfg, seed:'wrong' }, { ...cfg, rules:{ preRollCards:false } },
    { ...cfg, modes:JSON.parse('{"__proto__":{}}') },
  ]) assert.throws(() => validateConfig(bad));
});

test('custom maps are bounded, sanitized and checked for enough legal starting sites', () => {
  const cfg = config(2);
  const tiles = [{ q:0, r:0, res:'ore', num:6 }, { q:0, r:1 }, { q:1, r:0 }];
  cfg.map = { shape:'custom', custom:{ name:'Test', tiles } };
  cfg.rules.vpTarget = 5;
  const s = createMatch(cfg);
  assert.equal(s.board.tiles[0].res, 'ore');
  assert.equal(s.board.tiles[0].num, 6);
  assert.equal(s.board.tiles.length, 3);
  for (const custom of [
    null, [], { tiles:tiles.slice(0, 2) }, { tiles:[...tiles, tiles[0]] }, { tiles:[...tiles, { q:5, r:1 }] },
    { tiles:[...tiles, { q:1, r:1, res:'constructor' }] }, { tiles:[...tiles, { q:1, r:1, num:7 }] },
    { tiles:Array(92).fill(tiles[0]) },
  ]) assert.throws(() => createMatch({ ...cfg, map:{ shape:'custom', custom } }));
  cfg.players = config(8).players;
  assert.throws(() => createMatch(cfg), /not enough room/);
});

test('client actions cannot forge identity, bypass roles, call administrative handlers or write state', () => {
  const s = createMatch(config(), 1000);
  setController(s, 2, 'bot', 1000);
  const move = botAct(s, 0);
  for (const bad of [
    null, [], {}, Object.create(move), { type:['placeSettlement'], vid:0 }, { type:'toString' }, { type:'__proto__' },
    { type:'setController', kind:'human' }, { type:'retirePlayer' }, { type:'pause' }, { type:'start' },
    { ...move, pid:1 }, { ...move, pid:'0' }, { ...move, pid:null }, { ...move, vid: -1 },
    { ...move, vid: [1] }, { ...move, vid:'0' }, { ...move, vid:Infinity }, { ...move, vid:0.5 },
    { ...move, vid:s.board.vertices.length }, { ...move, state:{ phase:'gameOver' } },
    { ...move, ...JSON.parse('{"__proto__":{"foo":"bar"}}') }, { type:'endTurn' },
  ]) rejected(s, 0, bad);
  for (const seat of [-1, '0', 0.5, 1, 2, 3, null]) rejected(s, seat, { type:move.type, vid:move.vid });
  act(s, 0, { type:move.type, vid:move.vid }, 1000);
  assert.equal(s.buildings[move.vid].owner, 0);
  rejected(s, 0, move);
  rejected(s, 0, { type:'placeRoad', eid:'constructor' });
  assert.throws(() => project(s, null));
  assert.throws(() => project(s, 3));
});

function voyage() {
  const cfg = config(2);
  PRESETS.find(p => p.id === 'seafaring').apply(cfg);
  Object.assign(cfg.rules, { setupRounds:1, diceMode:'balanced', turnTimerSeconds:30, startBonus:1 });
  return createMatch(cfg, 1000);
}

test('server validates setup ships, paid ships, relocation, pirate movement and recall', () => {
  const s = voyage();
  const fleet = [];
  for (const pid of [0, 1]) {
    const vid = legalSetupSettlements(s, pid).find(v => s.board.vertices[v].edges.filter(e =>
      s.board.edges[e].seas.length && !s.board.edges[e].seas.includes(s.board.pirate)).length >= 2);
    act(s, pid, { type:'placeSettlement', vid }, 1000);
    const [eid] = legalSetupShips(s, pid);
    fleet.push(eid);
    rejected(s, pid, { type:'placeShip', eid:String(eid) });
    act(s, pid, { type:'placeShip', eid }, 1000);
    assert.equal(project(s, -1).ships[eid], 0);
  }
  s.diceDeck = [[1, 1]];
  act(s, 0, { type:'roll' }, 2000);
  const from = fleet[0];
  const [to] = legalShipMoves(s, 0, from);
  rejected(s, 0, { type:'moveShip', from:fleet[1], to }, 2000);
  rejected(s, 0, { type:'moveShip', from, to:0.5 }, 2000);
  act(s, 0, { type:'moveShip', from, to }, 2000);
  rejected(s, 0, { type:'moveShip', from:to, to:from }, 2000);
  assert.equal(project(s, 0).shipMovedTurn, s.turn);
  const [at] = legalShips(s, 0);
  rejected(s, 0, { type:'build', what:'ship', at:s.board.edges.length }, 2000);
  act(s, 0, { type:'build', what:'ship', at }, 2000);
  assert.equal(project(s, 1).players[0].shipsLeft, 13);
  conservation(s);
  s.phase = 'robber';
  const [tile] = legalPirateTiles(s, 0);
  rejected(s, 0, { type:'movePirate', tile:-2 }, 2000);
  rejected(s, 0, { type:'movePirate', tile, victim:0 }, 2000);
  act(s, 0, { type:'movePirate', tile }, 2000);
  assert.equal(project(s, -1).board.pirate, tile);
  s.phase = 'robber';
  act(s, 0, { type:'movePirate', tile:-1 }, 2000);
  assert.equal(project(s, 1).board.pirate, -1);
});

test('server holds the clock for another seat’s gold and restores it after hibernation', () => {
  const s = voyage();
  const gold = s.board.tiles.find(t => t.res === 'gold');
  s.buildings[gold.verts[0]] = { owner:1, type:'city' };
  Object.assign(s, { phase:'roll', turn:1, round:1, diceDeck:[[3, 2]], current:0 });
  for (const tile of s.board.tiles) tile.num = tile === gold ? 5 : 4;
  act(s, 0, { type:'roll' }, 2000);
  assert.equal(deadline(s), null);
  assert.deepEqual(project(s, 1).goldQueue, [{ pid:1, count:2 }]);
  assert.deepEqual(project(s, -1).activeSeats, [1]);
  rejected(s, 0, { type:'chooseGold', res:'ore' }, 70000);
  rejected(s, 1, { type:'chooseGold', res:'gold' }, 70000);
  act(s, 1, { type:'chooseGold', res:'ore' }, 70000);
  assert.deepEqual(project(s, 1).fx[0].res, ['ore']);
  assert.deepEqual(project(s, 0).fx[0], { kind:'fromBank', pid:1, count:1 });
  const restored = JSON.parse(JSON.stringify(s));
  assert.equal(deadline(restored), null);
  act(restored, 1, { type:'chooseGold', res:'brick' }, 95000);
  assert.equal(restored.phase, 'main');
  assert.equal(deadline(restored), 125000);
  conservation(restored);
});

test('the server rolls, rejects claims about the result, and validates resource amounts before applying actions', () => {
  const cfg = config();
  Object.assign(cfg.rules, { startBonus:3, diceMode:'balanced' });
  const s = placed(cfg);
  s.diceDeck = [[3,4]];
  for (const bad of [
    { type:'roll', dice:[6,6] }, { type:'roll', seed:4 }, { type:'roll', power:1.1 }, { type:'roll', power:'1' },
    { type:'roll', pid:1 }, { type:'roll', power:NaN },
  ]) rejected(s, 0, bad);
  act(s, 0, { type:'roll', power:0.73 }, 1000);
  assert.deepEqual(s.dice, [3,4]);
  assert.equal(s.fx[0].power, 0.73);
  assert.equal(s.phase, 'discard');
  const discard = botAct(s, 1);
  const used = RES.find(r => discard.res[r] > 0);
  for (const res of [
    [], null, { ...discard.res, ore:Infinity }, { ...discard.res, [used]:String(discard.res[used]) },
    { ...discard.res, extra:0 }, { ...discard.res, wool:1 }, { ...discard.res, ore:-1 },
    { ...discard.res, wood:0.5 }, { ...discard.res, ...JSON.parse('{"__proto__":0}') },
  ]) rejected(s, 1, { type:'discard', res });
  act(s, 1, discard, 1000);
  rejected(s, 1, discard);
  for (const pid of pendingActors(s)) act(s, pid, botAct(s, pid), 1000);
  assert.equal(s.phase, 'robber');
  rejected(s, 0, { type:'moveRobber', tile:0, victim:1e20 });
  rejected(s, 0, { type:'moveRobber', tile:'0' });
  act(s, 0, botAct(s, 0), 1000);
  assert.equal(s.phase, 'main');
  conservation(s);
});

test('only public data crosses spectator and opponent projections, including effects and logs', () => {
  const cfg = config();
  Object.assign(cfg.modes, { fog:true, blindfold:true, flipped:true });
  const s = createMatch(cfg, 1000);
  act(s, 0, botAct(s, 0), 1000);
  assert.equal(project(s, 0).blind.length, 1);
  assert.ok(project(s, 0).fx.find(f => f.kind === 'build'));
  s.fx.push(
    { kind:'devBought', pid:0, type:'vp' }, { kind:'discard', pid:0, res:{ wood:2 } },
    { kind:'fromBank', pid:0, res:['ore','wood'] }, { kind:'gain', pid:0, res:'ore', n:2, tiles:[1] },
    { kind:'steal', from:0, to:1, res:'brick' }, { kind:'event', event:{ id:'storm', tile:2 } },
    { kind:'relocated', pid:0, from:1, to:2 }, { kind:'robber', tile:2 },
  );
  s.players[0].dev.push({ type:'vp', turn:0 });
  s.log.push({ msg:'📦 @0 2:ore:' });
  s.event = { id:'storm', tile:2 };
  assert.deepEqual(Object.keys(staticBoard(s)).sort(), ['bounds','edges','ports','sea','vertices']);
  for (const seat of [-1, 1, 2]) {
    const view = project(s, seat);
    for (const k of ['config', 'rng', 'seed', 'devDeck', 'diceDeck', 'botAt', 'turnClock', 'discovered']) {
      assert.ok(!Object.hasOwn(view, k));
    }
    assert.ok(!Object.hasOwn(view.board, 'vertices'));
    assert.equal(view.board.robber, -1);
    assert.ok(view.board.tiles.every(t => t.res == null && t.num == null));
    assert.deepEqual(view.blind, []);
    assert.equal(view.setup.lastVid, null);
    assert.ok(!view.log.some(entry => String(entry.msg).startsWith('📦 ')));
    assert.equal(view.event.tile, undefined);
    for (const p of view.players) {
      assert.equal(!!p.res, p.id === seat);
      assert.equal(!!p.dev, p.id === seat);
      assert.equal(p.stats, undefined);
      assert.equal(p.victoryCardCount, undefined);
    }
    assert.equal(view.players[0].devCount, 1);
    assert.deepEqual(view.fx.map(f => f.kind), ['discard','fromBank','steal','event','robber']);
    assert.deepEqual(view.fx[0], { kind:'discard', pid:0, count:2 });
    assert.deepEqual(view.fx[1], { kind:'fromBank', pid:0, count:2 });
    assert.equal(view.fx[2].res, seat === 1 ? 'brick' : undefined);
    assert.equal(view.fx[3].event.tile, undefined);
    assert.deepEqual(view.fx[4], { kind:'robber' });
  }
  s.phase = 'gameOver';
  const spectator = project(s, -1);
  assert.equal(spectator.players[0].victoryCardCount, 1);
  assert.deepEqual(spectator.players[0].stats, s.players[0].stats);
  assert.ok(spectator.players.every(p => !p.res && !p.dev));
});

test('player trades hide terms, bind counter IDs and reject stale or forged confirmations', () => {
  const cfg = config(4);
  Object.assign(cfg.rules, { startBonus:2, robberGrace:1 });
  const s = placed(cfg);
  act(s, 0, { type:'roll' });
  const proposal = { type:'proposeTrade', give:{ wood:1 }, get:{}, to:[1,2] };
  for (const invalid of [
    { to:[0] }, { to:[null] }, { to:[1,1] }, { to:'1' }, { to:[4] }, { give:[] },
    { get:{ brick:-3 } }, { get:{ ore:1.25 } }, { give:{ wood:'1' } }, { get:{ ore:20 } },
  ]) rejected(s, 0, { ...proposal, ...invalid });
  act(s, 0, proposal);
  const tradeId = s.trade.id;
  const counter = { type:'counterTrade', tradeId, give:{ ore:1 }, get:{ wood:1 } };
  rejected(s, 1, { type:'respondTrade', tradeId, accept:true });
  rejected(s, 1, { type:'respondTrade', tradeId, accept:1 });
  rejected(s, 3, counter);
  act(s, 1, counter);
  const counterId = s.trade.counters[1].id;
  assert.equal(project(s, -1).trade, null);
  assert.deepEqual(project(s, -1).activeSeats, [0]);
  assert.equal(project(s, 3).trade, null);
  assert.deepEqual(project(s, 2).trade.counters, {});
  assert.equal(project(s, 0).trade.counters[1].id, counterId);
  const confirm = { type:'confirmTrade', with:1, tradeId, counterId };
  for (const invalid of [
    { tradeId:undefined }, { tradeId:tradeId+1 }, { with:'1' }, { with:2 }, { counterId:null },
  ]) rejected(s, 0, { ...confirm, ...invalid });
  rejected(s, 2, confirm);
  act(s, 1, { ...counter, give:{ brick:1 } });
  rejected(s, 0, confirm);
  act(s, 0, { ...confirm, counterId:s.trade.counters[1].id });
  assert.equal(s.trade, null);
  assert.equal(project(s, 0).fx[0].kind, 'trade');
  assert.deepEqual(project(s, -1).fx, []);
  assert.deepEqual(project(s, 2).fx, []);
  act(s, 0, proposal);
  rejected(s, 0, { type:'cancelTrade', tradeId });
  act(s, 0, { type:'cancelTrade', tradeId:s.trade.id });
  conservation(s);
});

test('development card and bank commands use typed legal choices', () => {
  const cfg = config();
  Object.assign(cfg.rules, { startBonus:2, robberGrace:1 });
  const s = placed(cfg);
  s.players[0].dev.push({ type:'yearOfPlenty', turn:0 });
  for (const res of ['wood', [], ['wood'], ['wood', 'ore', 'brick'], ['constructor','ore'], [['ore'],'ore']]) {
    rejected(s, 0, { type:'playDev', card:'yearOfPlenty', res });
  }
  rejected(s, 0, { type:'playDev', card:'monopoly', res:{ ore:1 } });
  rejected(s, 0, { type:'playDev', card:'vp' });
  act(s, 0, { type:'playDev', card:'yearOfPlenty', res:['wood','wood'] });
  act(s, 0, { type:'roll' });
  const bankTrade = { type:'bankTrade', give:'wood', get:'brick', turn:s.turn };
  rejected(s, 0, { ...bankTrade, turn:s.turn - 1 });
  rejected(s, 0, { ...bankTrade, get:['ore'] });
  rejected(s, 0, { type:'build', what:'road', at:0.5 });
  rejected(s, 0, { type:'build', what:'city', at:-1 });
  rejected(s, 1, bankTrade);
  act(s, 0, bankTrade);
  conservation(s);
});

test('durable clocks survive pauses, sleep, timer edits, setup and pre-roll cancellation', () => {
  const cfg = config(2);
  Object.assign(cfg.rules, { turnTimerSeconds:30, robberGrace:1, setupRounds:1 });
  let s = createMatch(cfg, 1000);
  assert.equal(deadline(s), 31000);
  act(s, 0, botAct(s, 0), 6000);
  assert.equal(deadline(s), 31000);
  setPaused(s, true, 11000);
  assert.equal(deadline(s), null);
  assert.equal(s.turnClock.heldMs, 20000);
  rejected(s, 0, botAct(s, 0), 29000);
  s = JSON.parse(JSON.stringify(s));
  assert.equal(advance(s, 100000), false);
  setPaused(s, false, 100000);
  assert.equal(deadline(s), 120000);
  assert.equal(advance(s, 119999), false);
  rejected(s, 0, botAct(s, 0), 120000);
  assert.ok(advance(s, 120000));
  assert.equal(s.current, 1);
  assert.equal(deadline(s), 150000);
  assert.equal(advance(s, 120000), false);
  assert.ok(advance(s, 150000)); // one setup deadline covers settlement and road
  assert.ok(advance(s, 150000));
  assert.equal(s.phase, 'roll');
  assert.equal(deadline(s), 160000);
  s.players[0].dev.push({ type:'knight', turn:0 });
  act(s, 0, { type:'playDev', card:'knight' }, 153000);
  assert.equal(s.phase, 'robber');
  assert.equal(deadline(s), 160000);
  assert.throws(() => setTimer(s, 9, 154000));
  setTimer(s, 60, 154000);
  assert.equal(deadline(s), 160000);
  assert.ok(advance(s, 160000));
  assert.equal(s.phase, 'main');
  assert.equal(s.players[0].knights, 0);
  assert.equal(s.players[0].dev[0].type, 'knight');
  assert.equal(deadline(s), 220000);
  assert.ok(advance(s, 220000));
  assert.equal(s.current, 1);
  assert.equal(s.phase, 'roll');
  setTimer(s, 0, 224000);
  assert.equal(deadline(s), null);
  assert.equal(advance(s, 1000000), false);
});

test('auto-roll and pre-roll builds have a separate 10 second clock, held during all discards', () => {
  const cfg = config(2);
  Object.assign(cfg.rules, { turnTimerSeconds:30, diceMode:'balanced', startBonus:3 });
  let s = placed(cfg);
  s.players[0].dev.push({ type:'roadBuilding', turn:0 });
  act(s, 0, { type:'playDev', card:'roadBuilding' }, 6000);
  assert.equal(s.phase, 'roadBuilding');
  assert.equal(deadline(s), 11000);
  s.diceDeck = [[3,4]];
  assert.ok(advance(s, 11000));
  assert.equal(s.freeRoads, 0);
  assert.equal(s.phase, 'discard');
  assert.equal(s.turnClock.heldMs, 30000);
  assert.equal(deadline(s), null);
  setController(s, 1, 'bot', 12000);
  assert.equal(deadline(s), 12550);
  assert.ok(advance(s, 12550));
  assert.deepEqual(pendingActors(s), [0]);
  assert.equal(deadline(s), null);
  setPaused(s, true, 45000);
  s = JSON.parse(JSON.stringify(s));
  setPaused(s, false, 61000);
  assert.equal(s.turnClock.heldMs, 30000);
  act(s, 0, botAct(s, 0), 90000);
  assert.equal(s.phase, 'robber');
  assert.equal(deadline(s), 120000);
  assert.ok(advance(s, 120000));
  assert.equal(s.phase, 'main');
  assert.ok(advance(s, 120000));
  assert.equal(s.current, 1);
  assert.equal(deadline(s), 120550);
  conservation(s);
});

test('bot alarms stop during pauses, after seat recovery, and while waiting for a human response', () => {
  const cfg = config(2);
  Object.assign(cfg.rules, { startBonus:1, robberGrace:1 });
  const s = placed(cfg);
  act(s, 0, { type:'roll' }, 1000);
  const move = { type:'proposeTrade', give:{ wood:1 }, get:{ ore:1 } };
  act(s, 0, move, 1000);
  setController(s, 0, 'bot', 2000);
  rejected(s, 0, { type:'endTurn' }, 2200);
  assert.equal(deadline(s), null);
  assert.equal(advance(s, 60000), false);
  act(s, 1, { type:'respondTrade', tradeId:s.trade.id, accept:true }, 60000);
  assert.equal(deadline(s), 60550);
  setPaused(s, true, 60200);
  assert.equal(advance(s, 70000), false);
  setPaused(s, false, 70000);
  assert.equal(deadline(s), 70550);
  assert.equal(advance(s, 70549), false);
  assert.ok(advance(s, 70550));
  assert.equal(s.trade, null);
  assert.equal(s.fx[0].kind, 'trade');
  assert.equal(advance(s, 70550), false);
  setController(s, 0, 'human', 70600);
  assert.equal(deadline(s), null);
  assert.throws(() => setController(s, 0, 'retired', 70700));
  assert.throws(() => setController(s, 0, 'remote', 70700));
  act(s, 0, { type:'endTurn' }, 71000);
  assert.equal(s.current, 1);
});

test('a retired seat cannot submit actions or recover control', () => {
  const s = placed();
  setController(s, 0, 'retired', 2000);
  assert.equal(s.players[0].retired, true);
  assert.equal(s.current, 1);
  rejected(s, 0, { type:'roll' }, 2500);
  assert.throws(() => setController(s, 0, 'human', 3000));
  assert.equal(s.players[0].retired, true);
  conservation(s);
});

test('a late alarm crossing bot and turn deadlines rolls once and does not reuse a stale bot deadline', () => {
  const cfg = config(2);
  Object.assign(cfg.rules, { turnTimerSeconds:30, robberGrace:1 });
  const s = placed(cfg);
  setController(s, 0, 'bot', 2000);
  assert.equal(deadline(s), 2550);
  assert.equal(advance(s, 18000), true);
  assert.equal(s.phase, 'main');
  assert.equal(s.rollLog.length, 1);
  assert.equal(deadline(s), 18550);
  assert.equal(advance(s, 18000), false);
  assert.equal(s.rollLog.length, 1);
});

test('each balanced dice deck contains every ordered pair exactly once, including after restore', () => {
  const cfg = config(2);
  Object.assign(cfg.rules, { diceMode:'balanced', noRobber:true });
  let s = placed(cfg);
  for (let deck = 0; deck < 2; deck++) {
    const rolls = new Set();
    for (let i = 0; i < 36; i++) {
      act(s, s.current, { type:'roll' });
      rolls.add(s.dice.join(','));
      assert.equal(s.diceDeck.length, 35 - i);
      if (i === 2) s = JSON.parse(JSON.stringify(s));
      if (s.phase === 'discard') for (const pid of pendingActors(s)) act(s, pid, botAct(s, pid));
      act(s, s.current, { type:'endTurn' });
    }
    assert.equal(rolls.size, 36);
  }
});

test('a monopoly announces the total without disclosing other players’ individual losses', () => {
  const cfg = config();
  cfg.rules.startBonus = 1;
  const s = placed(cfg);
  s.players[0].dev.push({ type:'monopoly', turn:0 });
  act(s, 0, { type:'playDev', card:'monopoly', res:'ore' });
  const losses = seat => project(s, seat).fx.find(e => e.kind === 'monopoly').from;
  assert.equal(losses(0).length, 2);
  assert.deepEqual(losses(-1), []);
  assert.deepEqual(losses(1), losses(0).filter(([id]) => id === 1));
});
