import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAYER_COLORS } from '../js/engine/config.js';
import { COLOR_MODES, colorMode, visionColor, visionColors, visionResource } from '../js/colorVision.js';

// Machado, Oliveira & Fernandes (2009), severity 1.0. Apply the matrices
// in linear RGB, then measure pair distances in OKLab. These are regression
// checks on the palettes, not a substitute for feedback from players.
// https://doi.org/10.1109/TVCG.2009.113
const vision = {
  protan: [0.152286, 1.052583, -0.204868, 0.114503, 0.786281, 0.099216, -0.003882, -0.048116, 1.051998],
  deutan: [0.367322, 0.860646, -0.227968, 0.280085, 0.672501, 0.047413, -0.01182, 0.04294, 0.968881],
  tritan: [1.255528, -0.076749, -0.178779, -0.078411, 0.930809, 0.147602, 0.004733, 0.691367, 0.3039],
};
const mul = (m, [x, y, z]) => [0, 3, 6].map((i) => m[i] * x + m[i + 1] * y + m[i + 2] * z);
function appearance(rgb, matrix) {
  const linear = rgb
    .map((channel) => channel / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  const simulated = mul(matrix, linear).map((v) => Math.max(0, Math.min(1, v)));
  const lms = mul(
    [0.41222147, 0.53633254, 0.05144599, 0.2119035, 0.68069955, 0.10739696, 0.08830246, 0.28171884, 0.6299787],
    simulated,
  );
  return mul(
    [0.21045426, 0.79361779, -0.00407205, 1.9779985, -2.42859221, 0.45059371, 0.02590404, 0.78277177, -0.80867577],
    lms.map(Math.cbrt),
  );
}

function separation(colors, matrix) {
  const labs = colors.map((hex) =>
    appearance(
      hex
        .slice(1)
        .match(/../g)
        .map((channel) => parseInt(channel, 16)),
      matrix,
    ),
  );
  let smallest = Infinity;
  for (let i = 1; i < labs.length; i++) {
    for (let j = 0; j < i; j++) {
      const distance = Math.hypot(...labs[i].map((x, k) => x - labs[j][k]));
      smallest = Math.min(smallest, distance);
    }
  }
  return smallest;
}

test('preferences migrate locally and standard colors are preserved', () => {
  assert.equal(colorMode(true), 'deutan');
  for (const old of [false, undefined, 'unknown', 'toString']) assert.equal(colorMode(old), 'standard');
  assert.deepEqual(visionColors(PLAYER_COLORS, 'standard'), PLAYER_COLORS);
  assert.equal(visionColor('#aabbcc', 'standard'), '#aabbcc');
  assert.equal(visionResource('wood', 'standard'), null);
});

for (const mode of COLOR_MODES.slice(1)) {
  test(mode + ' separates all 28 player pairs and all 10 resource pairs', () => {
    const mapped = visionColors(PLAYER_COLORS, mode);
    const matrix = vision[mode];
    const minimum = separation(mapped, matrix);
    assert.ok(minimum > 0.15, String(minimum));
    assert.ok(minimum > 3 * separation(PLAYER_COLORS, matrix));
    const accents = ['wood', 'brick', 'sheep', 'wheat', 'ore'].map((key) => visionResource(key, mode));
    assert.ok(separation(accents, matrix) > 0.15);
    assert.equal(visionResource('desert', mode), null);
    assert.equal(visionResource(null, mode), null);
    assert.equal(new Set(visionColors([null, 123, {}], mode)).size, 3);
    const custom = Object.freeze(['#010101', '#010101', ...PLAYER_COLORS.slice(0, 6)]);
    const rendered = visionColors(custom, mode);
    assert.equal(new Set(rendered).size, 8);
    assert.deepEqual(rendered.slice(2), mapped.slice(0, 6));
    assert.equal(visionColor(PLAYER_COLORS[1].toUpperCase(), mode), mapped[1]);
    assert.equal(visionColor('#1d87e2', mode), mapped[1]);
  });
}
