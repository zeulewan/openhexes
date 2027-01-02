import assert from 'node:assert/strict';
import test from 'node:test';
import { paintDie, parked, woodPose } from '../js/ui/dieMesh.js';
import { rollLane } from '../js/ui/dice.js';

test('the landed pair stays still when the build controls expand above the roll button', () => {
  const button = { left: 966, bottom: 869, width: 448, height: 64 };
  const before = rollLane(button, button.height);
  const after = rollLane({ ...button, height: 199 }, button.height);
  assert.deepEqual(before, { x: 1190, y: 837, height: 64 });
  assert.deepEqual(after, before);
});

test('the roll lane follows the screen edge and fits in a shorter action bar after rotation', () => {
  const landscape = { left: 418, bottom: 367, width: 414, height: 44 };
  assert.deepEqual(rollLane(landscape, 52), { x: 625, y: 345, height: 44 });
});

// Measure projected faces via the same paint path Chrome uses. The dominant
// face must have the correct pip count, with no degenerate view at handoff.
function topFace(pose, red) {
  const faces = [];
  const gradient = { addColorStop() {} };
  const g = {
    resetTransform() {}, clearRect() {}, translate() {}, scale() {},
    createLinearGradient() { return gradient; },
    save() {}, restore() {}, beginPath() {}, closePath() {}, moveTo() {}, lineTo() {},
    roundRect() {}, fill() {}, stroke() {},
    transform(a, b, c, d) { faces.push({ area: Math.abs(a*d - b*c), pips: 0 }); },
    arc() { faces.at(-1).pips++; },
  };
  paintDie({ width: 208, getContext: () => g }, pose, red);
  return faces.sort((a, b) => b.area - a.area)[0];
}

test('the prompt, wood landing and dock keep the correct faces across every dice result', () => {
  for (const red of [false, true]) {
    for (let face = 1; face <= 6; face++) {
      assert.deepEqual(woodPose(face, red, 0, 0, 0), parked(red ? 3 : 5, red));
      assert.deepEqual(woodPose(face, red, 1, 1, 1), parked(face, red));
      for (const dock of [0, .25, .5, .75, 1]) {
        const top = topFace(woodPose(face, red, 1, 1, dock), red);
        assert.equal(top.pips, face);
        assert(top.area > .9);
      }
      for (let frame = 0; frame <= 60; frame++) {
        const q = woodPose(face, red, frame / 60, 1, 0);
        assert(Math.abs(Math.hypot(...q) - 1) < 1e-8);
      }
    }
  }
});
