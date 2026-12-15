import assert from 'node:assert/strict';
import test from 'node:test';
import { MODES, defaultConfig } from '../js/engine/config.js';
import { applyAction, createGame } from '../js/engine/game.js';
import { lobbyRows, publicLobbyOptions } from '../js/lobbyOptions.js';
import { Net } from '../js/net.js';

test('room sends live changes without map secrets and announces each group of arrivals once', () => {
  const host = new Net();
  const guest = new Net();
  const config = defaultConfig();
  const received = [];
  host.role = 'host';
  host.guestLimit = 2; // one seat in the four-player room is a bot
  const player = () => ({ name: 'Guest', connected: true, conn: { open: true, send(packet) {
    received.push(structuredClone(packet));
    guest.onClientData(received.at(-1));
  } } });
  let notifications = 0;
  host.onReady = () => { notifications++; };
  host.guests = [player()];
  host.pushLobby(config);
  assert.equal(notifications, 0);
  assert.equal(guest.lobby.options.shape, 'classic');
  host.guests.push(player());
  host.pushLobby();
  assert.equal(notifications, 1);
  config.map = { ...config.map, shape: 'custom', custom: { name: 'Private', tiles: [{ q: 1, r: 2, res: 'sheep' }] } };
  config.rules.turnTimerSeconds = 45;
  config.rules.vpTarget = 12;
  config.modes.chaosEvery = 7;
  config.modes.chaosWhat = 'resources';
  config.modes.fog = true;
  host.pushLobby(config);
  assert.equal(notifications, 1);
  const { options } = guest.lobby;
  assert.equal(options.shape, 'custom');
  assert.equal(options.target, 12);
  assert.equal(options.timer, 45);
  assert.deepEqual(options.modes, ['fog', 'chaos']);
  assert.equal(options.chaosEvery, 7);
  assert.equal(options.chaosWhat, 'resources');
  assert.equal(JSON.stringify(options).includes('Private'), false);
  for (const key of ['seed', 'map', 'tiles', 'players', 'custom']) assert.equal(key in options, false);
  assert.ok(lobbyRows(options).some(row => row.value.includes('Resources · Every 7 rounds')));
  assert.deepEqual(lobbyRows(undefined), []); // earlier hosts
  host.guests[1].connected = false;
  host.pushLobby();
  host.guests[1].connected = true;
  host.pushLobby();
  assert.equal(notifications, 2);
});

test('Living land honors the selected interval and delivers only the chosen changes to guests', () => {
  for (const kind of ['resources', 'numbers', 'both']) {
    const cfg = defaultConfig();
    cfg.seed = 58;
    cfg.rules.randomStart = false;
    MODES.find(mode => mode.id === 'chaos').set(cfg, true);
    assert.equal(publicLobbyOptions(cfg).chaosWhat, 'both');
    cfg.modes.chaosEvery = 2;
    cfg.modes.chaosWhat = kind;
    const state = createGame(cfg);
    const packets = [];
    const host = new Net();
    host.saveMatch = () => true;
    host.guests = [{ seat: 1, connected: true, conn: { open: true, send: data => packets.push(structuredClone(data)) } }];
    host.broadcastState(state);
    const before = packets.at(-1).state.board.tiles;
    for (let round = 1; round <= 2; round++) {
      state.phase = 'main';
      state.current = state.players.length - 1;
      state.round = round;
      assert.ok(applyAction(state, { type: 'endTurn', pid: state.current }).ok);
      host.broadcastState(state);
      if (round === 1) assert.equal(packets.at(-1).state.board.tiles, undefined);
    }
    const after = packets.at(-1).state.board.tiles;
    assert.ok(after);
    assert.equal(after.some((tile, i) => tile.res !== before[i].res), kind !== 'numbers');
    assert.equal(after.some((tile, i) => tile.num !== before[i].num), kind !== 'resources');
    assert.deepEqual(after.map(tile => tile.res).sort(), before.map(tile => tile.res).sort());
    assert.deepEqual(after.map(tile => tile.num).sort(), before.map(tile => tile.num).sort());
    assert.equal(after.findIndex(tile => tile.res === 'desert'), before.findIndex(tile => tile.res === 'desert'));
  }
});
