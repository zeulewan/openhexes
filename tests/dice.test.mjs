import assert from 'node:assert/strict';
import test from 'node:test';
import { paintDie, parked, woodPose } from '../js/ui/dieMesh.js';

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
