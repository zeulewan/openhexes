import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultConfig, PRESETS } from '../js/engine/config.js';
import { legalSetupSettlements } from '../js/engine/game.js';
import { abandoned, emptyLobby, enter, depart, frames, command, tick, nextWake } from '../server/room.mjs';
import { gauge, record } from '../server/roomMeter.mjs';

const now = 1230000;
const code = 'Z23ABC';
const join = (room, i, time = now, resume = false) =>
  enter(room, code, { type:'hello', v:1, create:!room, name:'Seat '+i, spectating:i < 0, resume }, 'private-'+i, time);
function group(n = 3) {
  const {room, id} = join(null,0);
  const ids = [id];
  const config = defaultConfig();
  config.players.length = n;
  config.rules.randomStart = false;
  for (let i=1; i<n; i++) {
    config.players[i].kind = 'remote';
    ids.push(join(room,i).id);
  }
  ids.push(join(room,-1).id);
  command(room,id,{type:'start',roomSequence:0,config},now);
  return { room, ids, config };
}
function request(r, type, data = {}) {
  return { type, matchId:r.matchId, revision:r.rev, ...data };
}

test('a sailing lobby prefers compatible leaders and handles a legacy host resuming an empty room', () => {
  const host = { type:'hello', v:1, name:'North', seafaring:1 };
  const { room:r, id } = enter(null, code, { ...host, create:true }, 'north', now);
  const config = defaultConfig();
  PRESETS.find(p => p.id === 'seafaring').apply(config);
  config.rules.turnTimerSeconds = 75;
  config.modes.discovery = true;
  config.players[1].kind = config.players[2].kind = 'remote';
  command(r, id, { type:'configure', config, guestLimit:2 }, now);
  const empty = structuredClone(r);
  const legacy = join(r, 1).id;
  const next = enter(r, code, { ...host, name:'East' }, 'east', now).id;
  assert.equal(r.config.modes.seafaring, true);
  depart(r, id, now);
  assert.equal(tick(r, now+12000), 'lobby');
  assert.equal(r.leader, next);
  assert.equal(r.config.modes.discovery, true);
  assert.equal(r.notice, undefined);
  depart(r, next, now+12001, true);
  assert.equal(r.leader, legacy);
  assert.equal(r.config.players[0].name, 'Seat 1');
  assert.deepEqual(r.config.players.map(p => p.kind), ['human','remote','remote','bot']);
  assert.equal(r.config.rules.turnTimerSeconds, 75);
  assert.equal(r.config.modes.discovery, false);
  assert.equal(r.config.map.shape, 'classic');
  assert.equal(r.guestLimit, 2);
  assert.match(r.notice, /update for Seafaring/);

  depart(empty, id, now);
  enter(empty, code, { type:'hello', v:1, resume:true }, 'north', now+5000);
  assert.equal(empty.leader, id);
  assert.equal(empty.config.modes.seafaring, false);
  assert.match(empty.notice, /update for Seafaring/);
});

test('lobby and paused match expire on separate schedules even if a spectator stays', () => {
  const {room:lobby,id} = join(null,0);
  join(lobby,-1);
  depart(lobby,id,now);
  assert.equal(nextWake(lobby),now+emptyLobby);
  assert.equal(tick(lobby,now+emptyLobby-1),null);
  assert.equal(tick(lobby,now+emptyLobby),'expire');
  const {room:r,ids:[a,b]} = group(2);
  const before = gauge(r);
  depart(r,a,now);
  depart(r,b,now+1000);
  assert.equal(r.game.paused,true);
  assert.equal(record(before,r,now).players,-2);
  assert.equal(tick(r,now+abandoned),null);
  assert.equal(tick(r,now+1000+abandoned),'expire');
  const match = r.matchId;
  const restored = structuredClone(r);
  assert.equal(join(restored,1,now+180000,true).id,b);
  assert.equal(restored.leader,b);
  assert.equal(restored.game.paused,false);
  assert.equal(restored.matchId,match);
  assert.equal(nextWake(restored),now+192000);
  join(restored,0,now+181000,true);
  assert.equal(tick(restored,now+193000),null);
  assert.equal(restored.leader,b);
  assert.equal(restored.vote,null);
});

test('owner, guest, spectator and resumed seat have distinct authority, including after a restart', () => {
  const {room:r,ids:[a,b,,s],config} = group();
  for (const id of [a,b,s]) {
    const wire = JSON.stringify(frames(r,id,'init',now));
    assert.ok(!wire.includes('private-') && !wire.includes('devDeck":['));
  }
  assert.throws(()=>join(r,5,now,true),/seat/);
  assert.throws(()=>command(r,s,request(r,'pause',{paused:true}),now));
  const action = {type:'placeSettlement',pid:0,vid:legalSetupSettlements(r.game,0)[0]};
  const cmd = request(r,'action',{action});
  assert.throws(()=>command(r,b,cmd,now));
  command(r,a,cmd,now);
  assert.throws(()=>command(r,a,cmd,now));
  assert.equal(r.game.actions,1);
  const stale = request(r,'pause',{paused:true});
  command(r,a,request(r,'return'),now);
  assert.throws(()=>command(r,a,{type:'start',config,roomSequence:0},now));
  command(r,a,{type:'start',config,roomSequence:r.sequence},now);
  assert.throws(()=>command(r,a,stale,now));
  assert.equal(r.game.actions,0);
  assert.equal(r.members.length,4);
});

test('a manual pause survives an empty table and freezes the replacement vote', () => {
  const {room:r,ids:[a,b,c]} = group();
  depart(r,a,now);
  assert.equal(tick(r,now+11999),null);
  assert.equal(tick(r,now+12000),'meta');
  assert.equal(r.leader,b);
  assert.equal(r.vote.seat,0);
  const old = r.vote.until;
  command(r,b,request(r,'pause',{paused:true}),now+13000);
  assert.equal(tick(r,now+80000),null);
  command(r,b,request(r,'pause',{paused:false}),now+81000);
  assert.equal(r.vote.until,old+68000);
  depart(r,c,now+82000);
  command(r,b,request(r,'pause',{paused:true}),now+83000);
  depart(r,b,now+84000);
  join(r,0,now+85000,true);
  assert.equal(r.game.paused,true);
  assert.equal(r.vote,null);
});

test('wait, bot takeover and retirement are distinct and an old ballot cannot be reused', () => {
  const {room:r,ids:[a,b,c]} = group();
  depart(r,c,now);
  tick(r,now+12000);
  const ballot = {type:'vote',voteId:r.vote.id,choice:'wait'};
  for (const id of [a,b]) command(r,id,ballot,now+13000);
  assert.equal(nextWake(r),now+73000);
  tick(r,now+73000);
  assert.throws(()=>command(r,b,ballot,now+73100));
  tick(r,now+118000);
  assert.equal(r.game.players[2].kind,'bot');
  assert.equal(join(r,2,now+119000,true).id,c);
  assert.equal(r.game.players[2].kind,'human');
  depart(r,c,now+120000);
  tick(r,now+132000);
  const remove = {type:'vote',voteId:r.vote.id,choice:'remove'};
  for (const id of [a,b]) command(r,id,remove,now+133000);
  assert.ok(r.game.players[2].retired);
  assert.throws(()=>join(r,2,now+134000,true));
});
