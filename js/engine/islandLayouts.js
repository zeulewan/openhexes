const tier = n => n <= 3 ? 0 : n === 4 ? 1 : n <= 6 ? 2 : 3;

// Horizontal offsets use half a hex width, so adjacent rows interlock.
function island(widths, top, offset = 0) {
  return widths.flatMap((width, i) => {
    const r = top + i;
    const first = Math.floor((offset - r - width + 1) / 2);
    return Array.from({ length: width }, (_, j) => [first + j, r]);
  });
}

export function homeWaters(playerCount) {
  const size = tier(playerCount);
  const mainland = [
    [2, 3, 4, 2],
    [2, 3, 4, 4, 2],
    [2, 4, 5, 4, 4, 2],
    [2, 4, 5, 5, 4, 4, 2],
  ][size];
  const top = -Math.floor(mainland.length / 2);
  const bottom = top + mainland.length - 1;
  // The first component anchors setup. Two headlands point toward outer
  // island pairs, with a navigable channel beyond each end of the mainland.
  const outer = size < 2 ? [2, 1] : [3, 1];
  const spread = size < 2 ? 4 : 5;
  return [
    ...island(mainland, top),
    ...island(outer, top - 2, -spread),
    ...island([2], top - 2, 3),
    ...island([2], bottom + 2, -3),
    ...island([...outer].reverse(), bottom + 1, spread),
  ];
}

export function tradeWinds(playerCount) {
  const size = tier(playerCount);
  const widths = [[1, 2, 1], [2, 2, 2], [2, 3, 2], [3, 3, 3]][size];
  const start = size < 2 ? -3 : -5;
  const west = [];
  for (let i = 0; i < (size < 2 ? 2 : 3); i++) {
    west.push(...island(widths, start + i * 4, size < 2 ? -3 : -4));
  }
  // Turn one bank of islands around the central passage for equal approaches.
  return [...west, ...west.map(([q, r]) => [-q || 0, -r || 0])];
}
