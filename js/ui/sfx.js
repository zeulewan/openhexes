import { storage } from './dom.js';
import { tk } from '../i18n.js';

const levels = storage('openhexes.volume') || {};
const clips = new Map();
const takes = { dice: 5, build: 3, cards: 3, shake: 2 };
const previous = new Map();
let lastSlide = -Infinity;

// Each take is a separate performance. Keep its original pitch and timing.
function sample(key) {
  const count = takes[key];
  if (!count) return key;
  const last = previous.get(key);
  let i = Math.floor(Math.random() * (last == null ? count : count - 1));
  if (last != null && i >= last) i++;
  previous.set(key, i);
  return i ? key + (i + 1) : key;
}
let ctx;
export const sfx = { on: true };
export const channels = [
  ['master', tk('Master volume')], ['build', tk('Building')], ['dice', tk('Dice')],
  ['cards', tk('Cards and trades')], ['turn', tk('Turns and rooms')], ['timer', tk('Timer warning')],
  ['event', tk('Events and victories')], ['click', tk('Controls')],
];
export function volume(channel) {
  return Number.isFinite(levels[channel]) ? Math.max(0, Math.min(100, levels[channel])) : channel === 'master' ? 70 : 85;
}
export function setVolume(channel, amount) {
  levels[channel] = Number(amount);
  storage('openhexes.volume', levels);
}
function context() {
  if (!sfx.on) return;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  } catch { return undefined; }
}
if (typeof window !== 'undefined') {
  for (const event of ['pointerdown', 'keydown']) window.addEventListener?.(event, context, { once: true });
  window.addEventListener?.('click', event => {
    // Include keyboard activation. The dice already have their own recording.
    if (event.isTrusted && event.target.closest?.('button:enabled:not(.roll-btn)')) void hit('click', 'click', .55);
  }, true);
}
async function hit(key, group = key, gain = 1) {
  const a = context();
  if (!a || !volume(group) || !volume('master')) return;
  if (key === 'cards') {
    if (a.currentTime - lastSlide < .085) return;
    lastSlide = a.currentTime;
  }
  key = sample(key);
  try {
    if (!clips.has(key)) {
      const url = new URL('../../assets/themes/audio/' + key + '.wav', import.meta.url);
      clips.set(key, fetch(url).then(r => r.arrayBuffer()).then(data => a.decodeAudioData(data)));
    }
    const buffer = await clips.get(key);
    if (!sfx.on || a.state !== 'running') return;
    const source = a.createBufferSource(), level = a.createGain();
    source.buffer = buffer;
    level.gain.value = volume('master') * volume(group) * gain / 10000;
    source.connect(level).connect(a.destination);
    source.start();
  } catch { clips.delete(key); }
}
export const previewSound = group => hit(group === 'master' ? 'build' : group);
export const play = {
  dice: (power = 0) => hit('dice', 'dice', .8 + .2 * power),
  rattle: (power = 0) => hit('shake', 'dice', .6 + .4 * power),
  build: () => hit('build'),
  gain: () => hit('cards'), bad: () => hit('robber', 'event'),
  robber: () => hit('robber', 'event'), click: () => hit('click'),
  event: () => hit('event'), reveal: () => hit('cards'), win: () => hit('win', 'event'),
  pop: () => hit('click'), unlock: () => hit('turn'), boom: () => hit('robber', 'event'),
  firework: () => hit('click', 'event', .32), turn: () => hit('turn'), timerWarning: () => hit('timer'),
};
