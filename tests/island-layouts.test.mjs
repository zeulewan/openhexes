import test from 'node:test';
import assert from 'node:assert/strict';
import { corner, hexDist, pkey } from '../js/engine/board.js';
import { homeWaters, tradeWinds } from '../js/engine/islandLayouts.js';

const sizes = [
  { seats: [2, 3], home: 11, peers: 4, count: 4 },
  { seats: [4], home: 15, peers: 6, count: 4 },
  { seats: [5, 6], home: 21, peers: 7, count: 6 },
  { seats: [7, 8], home: 26, peers: 9, count: 6 },
];

function components(cells) {
  const pending = new Set(cells);
  const islands = [];
  while (pending.size) {
    const group = new Set([pending.values().next().value]);
    for (const cell of group) {
      pending.delete(cell);
      for (const other of pending) if (hexDist(cell, other) === 1) group.add(other);
    }
    islands.push([...group]);
  }
  return islands;
}

const distance = (a, b) => Math.min(...a.flatMap(x => b.map(y => hexDist(x, y))));
const span = values => Math.max(...values) - Math.min(...values);

test('both layouts are repeatable, compact, portrait-friendly and scale with the party', () => {
  for (const generate of [homeWaters, tradeWinds]) {
    let last = 0;
    for (const { seats } of sizes) {
      const cells = generate(seats[0]);
      for (const n of seats) assert.deepEqual(generate(n), cells);
      assert.ok(cells.length > last && cells.length <= 60);
      last = cells.length;
      assert.equal(new Set(cells.map(String)).size, cells.length);
      assert.ok(cells.every(pair => pair.length === 2 && pair.every(Number.isInteger)));
      const width = (span(cells.map(([q, r]) => 2 * q + r)) + 2) * Math.sqrt(3) / 2;
      const height = span(cells.map(([, r]) => r)) * 1.5 + 2;
      assert.ok(width <= height && height <= 18);
    }
  }
});

test('Home Waters has four offshore islands, a short crossing each and ample starting sites', () => {
  for (const { seats, home } of sizes) {
    const cells = homeWaters(seats.at(-1));
    const [mainland, ...islets] = components(cells);
    assert.equal(mainland.length, home);
    assert.equal(islets.length, 4);
    for (const islet of islets) {
      assert.ok(islet.length >= 2 && islet.length <= 4);
      assert.equal(distance(mainland, islet), 2);
    }
    // Alternating corners of every land tile give a concrete set of sites
    // separated by at least one intervening vertex, even along shared edges.
    const sites = new Set();
    for (const [q, r] of mainland) {
      for (const i of [0, 2, 4]) sites.add(pkey(corner(q, r, i)));
    }
    assert.ok(sites.size >= 3 * seats.at(-1));
    for (const [q, r] of mainland) {
      for (const i of [1, 3, 5]) assert.ok(!sites.has(pkey(corner(q, r, i))));
    }
  }
});

test('Trade Winds has equal islands with two short approaches per island', () => {
  for (const { seats, peers, count } of sizes) {
    const islands = components(tradeWinds(seats[0]));
    assert.equal(islands.length, count);
    for (const island of islands) {
      assert.equal(island.length, peers);
      const gaps = islands.filter(other => other !== island).map(other => distance(island, other));
      assert.ok(gaps.every(gap => gap >= 2));
      assert.ok(gaps.filter(gap => gap === 2).length >= 2);
    }
  }
});
