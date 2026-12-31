import { h } from './dom.js';

// Zoom inside the frame so inspecting artwork never covers Close or Play.
export function inspectArt(image, name) {
  const frame = h('div', { class: 'art-frame', tabindex: 0, role: 'img', 'aria-label': name }, image);
  const fingers = new Map();
  const clamp = (n, limit) => Math.min(limit, Math.max(-limit, n));
  let zoom = 1, x = 0, y = 0, start;
  function paint(tilt = '') {
    x = clamp(x, frame.clientWidth * (zoom - 1) / 2);
    y = clamp(y, frame.clientHeight * (zoom - 1) / 2);
    image.style.transform = 'translate(' + x + 'px,' + y + 'px) scale(' + zoom + ')' + tilt;
    frame.classList.toggle('magnified', zoom > 1);
  }
  function scale(next, point) {
    const ratio = Math.min(4, Math.max(1, next)) / zoom;
    const r = frame.getBoundingClientRect();
    x = x * ratio + (point ? point.x - r.left - r.width / 2 : 0) * (1 - ratio);
    y = y * ratio + (point ? point.y - r.top - r.height / 2 : 0) * (1 - ratio);
    zoom *= ratio;
    paint();
  }
  function measure() {
    const [a, b] = fingers.values();
    return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, span: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) } : a;
  }
  frame.onpointerdown = e => {
    if (e.button || fingers.size >= 2) return;
    frame.setPointerCapture(e.pointerId);
    fingers.set(e.pointerId, e);
    start = measure();
  };
  frame.onpointermove = e => {
    if (!fingers.has(e.pointerId)) return;
    fingers.set(e.pointerId, e);
    const next = measure();
    const dx = next.x - start.x, dy = next.y - start.y;
    if (!next.span && zoom === 1) {
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        paint(' rotateY(' + clamp(dx / 7, 14) + 'deg) rotateX(' + clamp(-dy / 7, 14) + 'deg)');
      }
      return;
    }
    x += dx;
    y += dy;
    scale(next.span ? zoom * next.span / start.span : zoom, next);
    start = next;
  };
  frame.onlostpointercapture = e => {
    fingers.delete(e.pointerId);
    start = measure();
    paint();
  };
  frame.ondblclick = e => scale(zoom > 1 ? 1 : 2, e);
  frame.onwheel = e => {
    e.preventDefault();
    scale(zoom * Math.exp(-e.deltaY / 500), e);
  };
  frame.onkeydown = e => {
    const delta = { ArrowLeft: [32, 0], ArrowRight: [-32, 0], ArrowUp: [0, 32], ArrowDown: [0, -32] }[e.key];
    if (delta) {
      x += delta[0];
      y += delta[1];
      paint();
    } else if (['+', '=', '-', '0'].includes(e.key)) {
      scale(e.key === '0' ? 1 : zoom * (e.key === '-' ? .8 : 1.25));
    } else return;
    e.preventDefault();
  };
  return frame;
}
