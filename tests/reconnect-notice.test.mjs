import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reconnectNotice } from '../js/ui/reconnectNotice.js';

test('brief drops remain silent and a sustained drop redraws once after three seconds', ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const net = { active: true, reconnecting: true };
  let redraws = 0;
  const visible = reconnectNotice(() => {
    assert.equal(visible(net), true);
    redraws++;
  });
  assert.equal(visible(net), false);
  mock.timers.tick(2900);
  net.reconnecting = false;
  assert.equal(visible(net), false);
  mock.timers.tick(200);
  assert.equal(redraws, 0);

  net.reconnecting = true;
  assert.equal(visible(net), false);
  mock.timers.tick(2999);
  assert.equal(visible(net), false);
  assert.equal(redraws, 0);
  mock.timers.tick(1);
  assert.equal(redraws, 1);
  assert.equal(visible(net), true);
  mock.timers.tick(6000);
  assert.equal(redraws, 1);
  net.reconnecting = false;
  assert.equal(visible(net), false);
});

test('a closed room, a replaced connection and leaving the screen cannot post a stale notice', ({ mock }) => {
  mock.timers.enable({ apis: ['setTimeout'] });
  const visible = reconnectNotice(() => assert.fail('Stale connection notice'));
  const first = { active: true, reconnecting: true };
  assert.equal(visible(first), false);
  mock.timers.tick(2500);
  const second = { active: true, reconnecting: true };
  assert.equal(visible(second), false);
  mock.timers.tick(1000);
  second.active = false;
  mock.timers.tick(3000);
  assert.equal(visible(first), false);
  assert.equal(visible(), false);
  mock.timers.tick(4000);
});
