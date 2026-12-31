// One projection per die. Rounded edges, face colour and pips share the same
// surface, including on WebKit where independently transformed planes can split.
const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
const Q = Math.PI / 2;
const pipCells = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];
const faceTurns = [null, [X, 0], [Y, Q], [X, -Q], [X, Q], [Y, -Q], [Y, 2 * Q]];

function turn([x, y, z], angle) {
  const k = Math.sin(angle / 2) / Math.hypot(x, y, z);
  return [x * k, y * k, z * k, Math.cos(angle / 2)];
}

function multiply([x, y, z, w], [a, b, c, d]) {
  return [w*a + x*d + y*c - z*b, w*b + y*d + z*a - x*c,
    w*c + z*d + x*b - y*a, w*d - x*a - y*b - z*c];
}

function rotate(q, v) {
  return multiply(multiply(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]).slice(0, 3);
}

function blend(a, b, amount) {
  if (amount === 0) return a;
  if (amount === 1) return b;
  const dot = a.reduce((n, v, i) => n + v * b[i], 0);
  const q = a.map((v, i) => v * (1 - amount) + Math.sign(dot || 1) * b[i] * amount);
  const length = Math.hypot(...q);
  return q.map(v => v / length);
}

// Orient the physical number to the front before applying the camera lean.
// The two diagonals read from top left to bottom right at rest.
function faceUp(face) {
  const [axis, angle] = faceTurns[face];
  return turn(axis, -angle);
}

export function parked(face, red, spin = 0) {
  const diagonal = face === 2 || face === 3 ? Q : 0;
  const angle = (red ? -5 : 6) * Math.PI / 180;
  return multiply(turn(X, -.23), multiply(turn([1, .55, .35], spin * (red ? -8.6 : 9.7)),
    multiply(turn(Z, angle + diagonal), faceUp(face))));
}

export function woodPose(face, red, t, launch, dock) {
  const tail = (1 - t) ** 2, sign = red ? 1 : -1;
  const tumble = turn([-1, sign * .48, .21], (red ? -10.9 : -8.6) * tail);
  const spin = turn(Z, sign * (.22 + 2.65 * tail));
  const pose = multiply(turn(X, -.39), multiply(spin, multiply(tumble, faceUp(face))));
  if (launch < 1) return blend(parked(red ? 3 : 5, red), pose, launch);
  return dock ? blend(pose, parked(face, red), dock) : pose;
}

const faces = faceTurns.slice(1).map(([axis, angle], i) => {
  const q = turn(axis, angle);
  return { number: i + 1, axes: [X, Y, Z].map(v => rotate(q, v)) };
});

const paper = ['#d6bea0', '#ffedcb', '#fffae5', '#311c14'];
const lacquer = ['#8c2118', '#c83120', '#e25f47', '#fff5dc'];

function drawPips(g, number, ink) {
  g.fillStyle = ink;
  g.beginPath();
  const radius = number === 1 ? .098 : .081;
  for (const cell of pipCells[number]) {
    const x = (cell % 3 - 1) * .24, y = (Math.floor(cell / 3) - 1) * .24;
    g.moveTo(x + radius, y);
    g.arc(x, y, radius, 0, Math.PI * 2);
  }
  g.fill();
}

// Orthographic projection of a .72-wide core swept by a .14-radius sphere.
// Paint the rounded silhouette first. Then project each visible tangent face
// and its sockets in the same basis. One canvas prevents depth-sort artifacts.
export function paintDie(canvas, pose, red) {
  const g = canvas.getContext('2d');
  const size = canvas.width;
  const scale = size / 2;
  const [shade, enamel, gleam, ink] = canvas.palette || (red ? lacquer : paper);
  g.resetTransform();
  g.clearRect(0, 0, size, size);
  g.translate(scale, scale);
  g.scale(scale, -scale);
  const sides = [];
  for (const face of faces) {
    const [u, v, n] = face.axes.map(axis => rotate(pose, axis));
    if (n[2] <= .0001) continue;
    sides.push({ number: face.number, u, v, n });
  }
  sides.sort((a, b) => a.n[2] - b.n[2]);
  const reflection = g.createLinearGradient(-.14, -.6, .12, .62);
  reflection.addColorStop(0, shade);
  reflection.addColorStop(.66, enamel);
  reflection.addColorStop(1, gleam);
  g.fillStyle = g.strokeStyle = reflection;
  g.lineJoin = 'round';
  g.lineWidth = .28;
  for (const { u, v, n } of sides) {
    g.beginPath();
    for (const [i, j] of [[-1,-1], [1,-1], [1,1], [-1,1]]) {
      g.lineTo(.36 * (n[0] + i*u[0] + j*v[0]), .36 * (n[1] + i*u[1] + j*v[1]));
    }
    g.closePath();
    g.fill();
    g.stroke();
  }
  for (const { u, v, n, number } of sides) {
    g.save();
    g.transform(u[0], u[1], v[0], v[1], n[0] * .5, n[1] * .5);
    const light = Math.min(1, Math.max(.05, .18 + .79*n[2] - .32*n[0] + .58*n[1]));
    g.fillStyle = shade;
    g.beginPath();
    g.roundRect(-.433, -.433, .866, .866, .09);
    g.fill();
    g.globalAlpha = light;
    g.fillStyle = enamel;
    g.fill();
    g.globalAlpha = 1;
    if (!canvas.palette) {
      // A soft enamel reflection across the lit side of each bevel.
      const highlight = g.createLinearGradient(-.435, .4, .435, .4);
      highlight.addColorStop(0, '#ffffff00');
      highlight.addColorStop(.038, '#ffffff30');
      highlight.addColorStop(.09, '#ffffff00');
      highlight.addColorStop(1, '#2b120718');
      g.fillStyle = highlight;
      g.fill();
    }
    drawPips(g, number, ink);
    g.restore();
  }
}
