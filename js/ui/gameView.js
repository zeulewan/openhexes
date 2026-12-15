import { App, APP_NAME } from '../app.js';
import { h, clear, rich, toast, sync } from './dom.js';
import { BoardView } from './boardView.js';
import { showAppearance } from './themes.js';
import { turnTimerSlider } from './turnTimer.js';
import { RES, TILE_INFO, COSTS, DEV_INFO, EVENTS } from '../engine/constants.js';
import * as G from '../engine/game.js';
import { play } from './sfx.js';
import { showHelp } from './help.js';
import { flagImg } from './flag.js';
import { pieceArtworkURL, pxIcon, resourceArtworkURL } from './pixel.js';
import { controlIcon } from './controlIcons.js';
import { languagePicker } from './languagePicker.js';
import { t, tx, tk } from '../i18n.js';

let ui = null;

const PHASE_TEXT = {
  setup: tk('Initial placement'), roll: tk('Roll dice'), main: tk('Build and trade'), discard: tk('Discard'),
  robber: tk('Move the robber'), roadBuilding: tk('Free roads'), gameOver: tk('Game over'),
};
// a translated sentence whose {slots} are filled with elements (word order differs between languages)
const slots = (s, parts) => s.split(/\{(\w+)\}/).map((x, i) => (i % 2 ? parts[x] : x)).filter(x => x !== '');
const costIcons = c => Object.entries(c).map(([r, n]) => TILE_INFO[r].icon.repeat(n)).join('');
const DICE_ANIMATION_MS = 500;
const victoryIcon = () => h('span', { class: 'vp-symbol', 'aria-hidden': 'true' }, h('span', null, '🏆'));
const resLine = o => RES.filter(r => o[r]).map(r => `${o[r]}${TILE_INFO[r].icon}`).join(' ');

function gameIcon(name, fallback, label = '') {
  return h('span', { class: 'game-icon', ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }) },
    h('img', { class: 'game-icon-art', src: pieceArtworkURL(name), alt: '', draggable: 'false' }),
    h('span', { class: 'game-icon-fallback' }, fallback));
}

export function gameScreen(root, previous = {}) {
  const boardWrap = h('section', { class: 'board-wrap' });
  const els = {
    turn: h('div', { class: 'turn-info' }),
    round: h('span', { class: 'round-tag hidden' }),
    dice: h('div', { class: 'dice' }),
    timer: h('span', { class: 'turn-timer hidden', title: t('Turn timer') }),
    rolls: h('div', { class: 'roll-log-values' }),
    event: h('div', { class: 'match-event' }),
    center: h('button', { class: 'btn', title: t('Center'), 'aria-label': t('Center'),
      onclick: () => ui.board.resetView() }, controlIcon('center')),
    saveStatus: h('div', { class: 'save-status hidden', role: 'status' }),
    players: h('div', { class: 'players', tabindex: 0, role: 'group', 'aria-label': t('Players') }),
    bank: h('div', { class: 'bank-info', role: 'group', 'aria-label': t('Bank') }),
    log: h('div', { class: 'log', tabindex: 0, 'aria-label': t('Game log') }),
    actionbar: h('div', { class: 'actionbar-content' }),
    offer: h('div', { class: 'offer-slot' }),
    overlay: h('div'),
    pass: h('div'),
  };
  const rollHistoryLabel = t('Last rolls');
  els.rollHistory = h('details', {
    class: 'roll-log hidden',
    onpointerenter: e => { if (e.pointerType === 'mouse') e.currentTarget.open = true; },
    onpointerleave: e => { if (e.pointerType === 'mouse') e.currentTarget.open = false; },
    onkeydown: e => {
      if (e.key === 'Escape' && e.currentTarget.open) {
        e.currentTarget.open = false;
        e.stopPropagation();
      }
    },
  }, h('summary', { title: rollHistoryLabel, 'aria-label': rollHistoryLabel }, controlIcon('dice')), els.rolls);
  els.log.setAttribute('role', 'log');
  const topbar = h('header', { class: 'topbar' },
    h('h1', { class: 'brand' }, h('span', { class: 'brand-mark', 'aria-hidden': 'true' }), APP_NAME),
    h('div', { class: 'match-status' }, els.turn, ' ', els.round, els.timer, els.event),
    h('div', { class: 'dice-group' }, h('span', { class: 'dice-label' }, t('Roll')), els.dice),
    h('div', { class: 'top-actions' },
      h('button', { class: 'btn sm ghost top-building-costs', title: t('Building Costs'), 'aria-label': t('Building Costs'), 'aria-haspopup': 'dialog', onclick: showBuildingCosts }, controlIcon('lightbulb')),
      h('button', { class: 'btn sm ghost', title: t('Help'), 'aria-label': t('Help'), onclick: showHelp }, controlIcon('help')),
      h('button', { class: 'btn sm ghost top-settings', 'aria-label': t('Settings'), title: t('Settings'), onclick: openMenu }, controlIcon('settings'))));
  boardWrap.append(els.saveStatus,
    h('div', { class: 'board-tools' }, els.rollHistory,
      h('div', { class: 'zoom-ctrl' }, els.center)));
  root.append(h('div', { class: 'game screen' },
    topbar,
    h('main', { class: 'game-main' }, boardWrap,
      h('aside', { class: 'side' },
        h('section', { class: 'players-panel' }, h('h2', { class: 'side-heading' }, t('Players')), els.players),
        els.bank,
        h('section', { class: 'activity-panel' }, h('h2', { class: 'side-heading' }, t('Game log')), els.log))),
    h('footer', { class: 'actionbar' }, els.actionbar, els.offer)), els.overlay, els.pass);
  ui = {
    els, pick: previous.pick ?? null, modal: null, draft: null, unlockedFor: previous.unlockedFor ?? null, rolledAt: 0, rolled: null,
    pulseTiles: new Set(), pulseAt: 0, lastCurrent: null, gains: [], lastWinnerShown: previous.lastWinnerShown ?? false,
  };
  ui.boardWrap = boardWrap;
  mountBoard(ui);
  boardWrap.addEventListener('click', e => {
    if (ui.pick && ui.board.svg.contains(e.target)) {
      ui.pick = null;
      render(App.state);
    }
  });
  document.onpointerdown = e => {
    if (!ui) return;
    if (!ui.els.rollHistory.contains(e.target)) ui.els.rollHistory.open = false;
    if (!e.target.closest('.build-menu')) {
      const build = ui.els.actionbar.querySelector('.build-menu[open]');
      if (build) build.open = false;
    }
  };
  document.onkeydown = e => {
    if (App.screen !== 'game') return;
    if (e.key === 'Escape') {
      const build = ui.els.actionbar.querySelector('.build-menu[open]');
      if (build) {
        build.open = false;
        build.querySelector('summary').focus();
        return;
      }
      ui.pick = null;
      closeModal();
      render(App.state);
    }
  };
  App.listeners = [st => {
    handleFx(st);
    render(st);
  }];
  // presence / votes / reconnection changes that don't come with a new state
  App.onMeta = () => App.state && ui && render(App.state);
  App.onPing = (seat, x, z) => showPing(seat, x, z);
  App.onLeave = () => {
    App.listeners = [];
    App.onMeta = null;
    App.onPing = null;
    document.onpointerdown = null;
    document.onkeydown = null;
    disposeGameView();
  };
}

function mountBoard(u) {
  u.board = new BoardView(u.boardWrap, {
    onZoomChange: board => { u.els.center.classList.toggle('hidden', board.zoom === 1); }
  });
  u.board.onPing = (x, z) => {
    const now = Date.now();
    u.pinged = (u.pinged || []).filter(at => now - at < 3000);
    if (u.pinged.length >= 6) return;
    u.pinged.push(now);
    const v = App.viewer;
    if (v == null || v < 0) showPing(-1, x, z);
    else App.ping(v, x, z);
  };
  if (App.state) render(App.state);
}

export function disposeGameView() {
  if (!ui) return;
  clearTimeout(ui.timerUpdate);
  ui.charge?.cancel();
  ui.board?.dispose();
  ui = null;
}

// ---------------- viewer & privacy ----------------
function localHumans(st) {
  if (App.isOnline()) return App.mySeat != null ? [App.mySeat] : [];
  return st.players.filter(p => p.kind === 'human').map(p => p.id);
}

function computeViewer(st) {
  if (App.isOnline()) return App.mySeat ?? -1;
  const humans = localHumans(st);
  if (!humans.length) return -1;
  const actors = G.pendingActors(st).filter(p => humans.includes(p));
  if (st.phase === 'discard' && actors.length) return actors.includes(App.viewer) ? App.viewer : actors[0];
  if (actors.includes(st.current)) return st.current;
  if (st.phase === 'setup' && actors.length) return actors[0];
  if (humans.includes(App.viewer)) return App.viewer;
  return humans[0];
}

function privacyOn(st) {
  if (App.isOnline() || localHumans(st).length < 2) return false;
  const mode = st.config.modes.privacy || 'auto';
  if (mode === 'off') return false;
  if (mode === 'on') return st.phase !== 'gameOver';
  // each player has their own vision in the fog, so always hide the screen between humans
  if (st.config.modes.fog) return st.phase !== 'gameOver';
  return st.phase === 'setup' && st.setup.blindActive;
}

// ---------------- fx ----------------
function handleFx(st) {
  const v = computeViewer(st);
  // Resource cards fly out when the dice animation finishes.
  const rolledNow = (st.fx || []).some(f => f.kind === 'dice');
  for (const f of st.fx || []) {
    switch (f.kind) {
      case 'dice': {
        ui.rolled = f.dice[0] + f.dice[1];
        ui.rolledAt = Date.now();
        ui.diceAnim = true;
        ui.diceLand = DICE_ANIMATION_MS;
        play.dice(f.power);
        if (ui.rolled === 7) setTimeout(() => play.robber(), 350);
        break;
      }
      case 'gain':
        ui.gains.push({ pid: f.pid, text: `+${f.n}${TILE_INFO[f.res].icon}`, at: Date.now() });
        if (!flyGain(st, f, v, rolledNow ? ui.diceLand ?? DICE_ANIMATION_MS : 0) && f.pid === v) {
          ui.bumpRes = ui.bumpRes || new Set();
          ui.bumpRes.add(f.res);
          play.gain();
        }
        break;
      case 'build':
        if (!f.hidden || f.pid === v) play.build();
        break;
      case 'steal':
        // only the two involved see which card it was
        flyCards([f.res], f.from, f.to, v, { hidden: f.from !== v && f.to !== v });
        if (f.from === v) toast(h('span', null, rich(t('🫳 @{to} stole {res} from you', { to: f.to, res: TILE_INFO[f.res].icon }), st.players)), 'error');
        else if (f.to === v) toast(h('span', null, rich(t('🫳 You stole from @{from}: {res}', { from: f.from, res: TILE_INFO[f.res].icon }), st.players)), 'good');
        break;
      case 'robber':
        play.robber();
        break;
      case 'event': {
        const def = EVENTS.find(e => e.id === f.event.id);
        announce(f.event.icon, t(f.event.name), def ? t(def.desc) : '');
        play.event();
        break;
      }
      case 'chaos':
        announce('🌀', t('Living land!'), t('The map has been reshuffled'));
        play.event();
        break;
      case 'blindReveal': {
        const bad = f.placements.filter(p => !p.ok).length;
        announce('🙈', t('REVEAL!'), bad ? (bad > 1 ? t('{n} collisions: time to relocate', { n: bad }) : t('{n} collision: time to relocate', { n: bad })) : t('Nobody collided. Lucky!'));
        play.reveal();
        break;
      }
      case 'revealTile':
        ui.pulseTiles.add(f.tile);
        ui.pulseAt = Date.now();
        break;
      case 'award':
        toast(rich(f.what === 'road' ? t('🛣️ Longest Road: @{pid}', { pid: f.pid }) : t('⚔️ Largest Army: @{pid}', { pid: f.pid }), st.players), 'good');
        break;
      case 'trade':
        flyCards(spread(f.give), f.a, f.b, v);
        flyCards(spread(f.get), f.b, f.a, v, { delay: 160 });
        break;
      case 'bankTrade':
        flyCards(Array(f.n).fill(f.give), f.pid, 'bank', v);
        flyCards([f.get], 'bank', f.pid, v, { delay: 420 + Math.min(f.n, 6) * 90 });
        break;
      case 'discard':
        flyCards(f.res ? spread(f.res) : Array(f.count).fill(null), f.pid, 'bank', v, { hidden: !f.res });
        break;
      case 'fromBank':
        flyCards(f.res || Array(f.count).fill(null), 'bank', f.pid, v, { hidden: !f.res });
        break;
      case 'monopoly':
        f.from.forEach(([o, n], i) => flyCards(Array(n).fill(f.res), o, f.pid, v, { delay: i * 200 }));
        break;
      case 'devBought':
        if (f.pid === v) toast(t('🃏 You bought: {icon} {card}', { icon: DEV_INFO[f.type].icon, card: t(DEV_INFO[f.type].name) }), 'good');
        break;
      case 'win':
        play.win();
        confetti();
        break;
      case 'flipAll':
        ui.flipAt = Date.now();
        ui.flipPending = true;
        announce('🙈', t('THE BOARD FLIPS!'), t("Now everyone sees what's underneath"));
        play.reveal();
        break;
      case 'relocated':
        if (f.pid === v) toast(t('🌑 Someone was in the fog! Your piece slid to the nearest free spot.'), 'error', 3500);
        break;
      case 'blocked':
        if (f.pid === v) toast(t('🌑 You bumped into someone in the fog! There was no room: you paid nothing.'), 'error', 3500);
        break;
    }
  }
  if (st.current !== ui.lastCurrent) {
    ui.lastCurrent = st.current;
    ui.pick = null;
    if (st.phase !== 'setup' && localHumans(st).includes(st.current)) play.turn();
  }
}

function announce(icon, title, desc) {
  const a = h('div', { class: 'announce', role: 'status' }, h('div', null,
    h('div', { class: 'ai', 'aria-hidden': 'true' }, icon), h('div', { class: 'at' }, title), h('div', { class: 'ad' }, desc)));
  document.body.append(a);
  setTimeout(() => a.remove(), 2700);
}

function confetti() {
  const colors = ['#ffc233', '#ff5d8f', '#3ddc84', '#1e88e5', '#fff'];
  for (let i = 0; i < 90; i++) {
    const c = h('div', { class: 'confetti', style: { left: Math.random() * 100 + 'vw', background: colors[i % 5], animationDuration: 2 + Math.random() * 2.5 + 's', animationDelay: Math.random() * 0.8 + 's' } });
    document.body.append(c);
    setTimeout(() => c.remove(), 5500);
  }
}

// ---------------- resources flying from the tiles to the hands ----------------
// When a tile has no visible position, the caller bumps the resource card instead.
function flyGain(st, f, v, delay) {
  const b = ui.board;
  if (!b || !f.tiles || !f.tiles.length) return false;
  if (st.config.modes.fog && f.pid !== v) return true; // don't reveal where the others produce
  const u = ui, mine = f.pid === v;
  setTimeout(() => {
    if (ui !== u) return;
    for (let i = 0; i < Math.min(f.n, 5); i++)
      setTimeout(() => ui === u && flyOne(f.res, f.tiles[i % f.tiles.length], f.pid, mine, i === 0), i * 120);
  }, delay);
  return true;
}

function flyOne(res, tile, pid, mine, first) {
  const b = ui.board, pt = b && b.tilePoint(tile);
  const from = pt && b.toScreen(pt.x, pt.y, pt.z);
  if (from) flyCard(res, from, () => cardsOf(pid, res, mine), { mine, sound: mine && first });
}

// ---------------- cards flying between hands, players and the bank ----------------
// {wood: 2, ore: 1} -> ['wood', 'wood', 'ore']
const spread = o => RES.flatMap(r => Array(o[r] || 0).fill(r));

// centre of an element on screen, null when it isn't laid out (hidden panel on a phone)
function centre(el) {
  const r = el && el.getBoundingClientRect();
  return r && (r.width || r.height) ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
}

// where a player's cards are drawn: the card of that resource in your own hand, or their card in the list
function cardsOf(pid, res, mine) {
  const hand = mine && res && ui.els.actionbar.querySelectorAll('.hand .rcard');
  return hand && hand.length ? hand[RES.indexOf(res)] : ui.els.players.children[pid];
}
function bankOf(res) {
  const bank = ui.els.bank;
  return centre(bank) ? bank.children[RES.indexOf(res)] || bank : document.querySelector('.board-wrap');
}

// cards travel one after another from `a` to `b` (a player id or 'bank'); `hidden` shows their backs
function flyCards(list, a, b, v, o = {}) {
  const u = ui, spot = (who, res) => (who === 'bank' ? bankOf(res) : cardsOf(who, res, who === v));
  list.slice(0, 7).forEach((res, i) =>
    setTimeout(() => {
      if (ui !== u) return;
      const from = centre(spot(a, res));
      if (from) flyCard(res, from, () => spot(b, res), { mine: b === v, sound: b === v && i === 0, hidden: o.hidden, short: true });
    }, (o.delay || 0) + i * 90));
}

function flyCard(res, from, target, o = {}) {
  const t = target(), to = centre(t);
  if (!to) return;
  const lift = o.short ? 16 : 34;
  const mid = { x: (from.x + to.x) / 2 + (Math.random() - 0.5) * (o.short ? 60 : 120), y: Math.min(from.y, to.y) - (o.short ? 40 : 70) - Math.random() * 40 };
  const at = (p, s) => `translate(${p.x}px, ${p.y}px) translate(-50%, -50%) scale(${s})`;
  const el = h('div', { class: 'fly-res' + (o.mine ? ' mine' : '') }, o.hidden ? h('i', { class: 'fly-back' }) : pxIcon(TILE_INFO[res].icon.replace(/️/g, ''), 32));
  document.body.append(el);
  const anim = el.animate([
    { transform: at(from, 0.3), opacity: 0 },
    { transform: at({ x: from.x, y: from.y - lift }, o.short ? 1.1 : 1.35), opacity: 1, offset: 0.18 },
    { transform: at(mid, 1.05), opacity: 1, offset: 0.58 },
    { transform: at(to, o.mine ? 0.95 : 0.55), opacity: o.mine ? 1 : 0.4 },
  ], { duration: o.short ? 800 : 950, easing: 'cubic-bezier(.4,0,.6,1)' });
  setTimeout(() => el.remove(), 2500); // hidden tabs may never finish the animation
  anim.onfinish = () => {
    el.remove();
    const c = ui && target();
    if (!c) return;
    c.classList.remove('bump');
    void c.offsetWidth;
    c.classList.add('bump');
    if (o.sound) play.gain();
  };
}

// ---------------- the dice button: tap to throw, hold to charge a harder throw ----------------
const CHARGE_DEAD = 180, CHARGE_FULL = 1100; // ms: a tap throws at once; full power after holding this long

function rollButton(v) {
  return h('button', {
    class: 'btn primary big roll-btn',
    title: t('Tap to roll · hold to charge power'),
    onpointerdown: e => startCharge(e, v),
    onclick: e => e.detail === 0 && throwDice(v, 0), // keyboard (Enter / Space)
    oncontextmenu: e => e.preventDefault(), // long press on a phone
  }, h('i', { class: 'roll-fill' }), h('span', { class: 'roll-caption' }, controlIcon('dice'), t('Roll dice')));
}

function chargePower(c, now = performance.now()) {
  return Math.max(0, Math.min(1, (now - c.t0 - CHARGE_DEAD) / CHARGE_FULL));
}

function startCharge(e, v) {
  if (e.button !== 0 || ui.charge) return;
  e.preventDefault();
  const u = ui;
  const c = (ui.charge = { v, t0: performance.now(), tick: 0 });
  const release = event => {
    if (event && event.pointerId !== e.pointerId) return;
    removeEventListener('pointerup', release);
    removeEventListener('pointercancel', release);
    if (u.charge !== c) return;
    u.charge = null;
    const btn = u.els.actionbar.querySelector('.roll-btn');
    if (btn) btn.classList.remove('charging', 'full');
    if (ui === u && event?.type === 'pointerup') throwDice(v, chargePower(c));
  };
  c.cancel = release;
  addEventListener('pointerup', release);
  addEventListener('pointercancel', release);
  const frame = now => {
    if (u.charge !== c) return;
    const btn = u.els.actionbar.querySelector('.roll-btn'); // the bar may have been redrawn meanwhile
    const pw = chargePower(c, now);
    if (btn) {
      btn.style.setProperty('--charge', pw.toFixed(3));
      btn.classList.toggle('charging', now - c.t0 > CHARGE_DEAD);
      btn.classList.toggle('full', pw >= 1);
    }
    // the dice rattle in your hand, faster the harder you shake them
    if (now - c.t0 > CHARGE_DEAD && now >= c.tick) {
      play.rattle(pw);
      c.tick = now + 150 - pw * 80;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

function throwDice(v, power) {
  const st = App.state;
  if (!st || st.phase !== 'roll' || st.current !== v) return;
  App.dispatch({ type: 'roll', pid: v, power: Math.round(power * 100) / 100 });
}

function showPing(seat, x, z) {
  if (!ui || !ui.board) return;
  const p = App.state && App.state.players[seat];
  ui.board.ping(x, z, p ? p.color : '#f4f4f4');
  play.click();
}

// ---------------- render ----------------
export function render(st) {
  if (!ui || !st) return;
  const v = computeViewer(st);
  App.viewer = v;
  const locked = privacyOn(st) && v >= 0 && ui.unlockedFor !== v;
  const inter = locked ? null : interaction(st, v);
  renderPass(st, v, locked);
  renderTop(st);
  renderSaveStatus();
  renderRolls(st);
  renderBoard(st, v, locked, inter);
  renderPlayers(st, v);
  renderLog(st);
  renderActions(st, v, locked, inter);
  renderOffer(st, v, locked);
  renderModal(st, v, locked);
}

function renderSaveStatus() {
  const notice = ui.els.saveStatus;
  const message = App.saveFailed && !App.isClient() ? t('This browser could not save the match.') : '';
  notice.classList.toggle('hidden', !message);
  if (notice.textContent !== message) notice.textContent = message;
}

function bankCount(st, res) {
  const count = st.bank[res];
  return App.isOnline() && count >= 2 ? '2+' : count;
}

function renderPass(st, v, locked) {
  ui.boardWrap.closest('.game').inert = locked;
  if (locked && ui.els.pass.dataset.seat === String(v)) return;
  clear(ui.els.pass);
  ui.els.pass.dataset.seat = locked ? String(v) : '';
  if (!locked) return;
  const p = st.players[v];
  ui.els.pass.append(h('div', { class: 'pass-screen', onclick: () => { ui.unlockedFor = v; render(App.state); } },
    h('div', null,
      h('div', { class: 'eye' }, '🙈'),
      h('div', { class: 'big' },
        h('span', { class: 'player-swatch', style: { background: p.color }, 'aria-hidden': 'true' }), p.name),
      h('p', null, t('Hand over the device. Everyone else, no peeking!')),
      h('button', { class: 'btn primary' }, t("It's me, show it")))));
  ui.els.pass.querySelector('button').focus({ preventScroll: true });
}

function dieFace(n, red) {
  const on = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] }[n] || [];
  return h('div', { class: 'die' + (red ? ' red-die' : '') }, Array.from({ length: 9 }, (_, i) => h('i', { class: on.includes(i) ? 'on' : '' })));
}

// the last rolls, newest first, each in the colour of whoever threw it
function renderRolls(st) {
  const log = st.rollLog || [];
  const el = ui.els.rolls;
  ui.els.rollHistory.classList.toggle('hidden', !log.length);
  const key = log.length + ':' + log.map(r => r.sum).join(',');
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  clear(el).append(...log.slice(-12).reverse().map((r, i) => {
      const p = st.players[r.pid];
      return h('b', { class: 'roll-chip' + (r.sum === 7 ? ' seven' : '') + (i === 0 ? ' newest' : ''), style: { '--pc': p ? p.color : '#94b0c2' }, title: p ? `${p.name}: ${r.sum}` : String(r.sum) }, r.sum);
    }));
}

function renderTimer() {
  clearTimeout(ui.timerUpdate);
  const remaining = App.turnTimeRemaining();
  const timer = ui.els.timer;
  timer.classList.toggle('hidden', remaining == null);
  if (remaining == null) return;
  const seconds = Math.ceil(remaining / 1000);
  const next = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  if (timer.textContent !== next) timer.textContent = next;
  timer.classList.toggle('urgent', seconds <= 10);
  if (seconds > 0) ui.timerUpdate = setTimeout(renderTimer, 250);
}

function renderTop(st) {
  const cur = st.players[st.current];
  const e = ui.els;
  renderTimer();
  const active = st.phase === 'gameOver' ? st.players[st.winner] : cur;
  clear(e.turn).append(
    h('span', { class: 'turn-label' }, t('Turn')), ' ',
    h('span', { class: 'turn-name', style: { '--turn-color': active.color } },
      h('span', { class: 'turn-dot', 'aria-hidden': 'true', style: { background: active.color } }),
      h('span', { class: 'turn-player' }, st.phase === 'gameOver' ? `🏆 ${active.name}` : active.name)), ' ',
    h('span', { class: 'phase-tag' }, t(PHASE_TEXT[st.phase])));
  e.round.classList.toggle('hidden', !st.round);
  e.round.textContent = st.round ? t('Round {n}', { n: st.round }) : '';
  clear(e.event);
  if (st.event) {
    const def = EVENTS.find(x => x.id === st.event.id);
    const extra = st.event.res ? ' ' + TILE_INFO[st.event.res].icon : '';
    e.event.append(h('div', { class: 'event-badge', title: def ? t(def.desc) : '' }, st.event.icon, ' ', t(st.event.name), extra));
  }
  clear(e.dice);
  if (st.dice) {
    const sum = st.dice[0] + st.dice[1];
    e.dice.append(dieFace(st.dice[0]), dieFace(st.dice[1], true), h('div', { class: 'dice-sum' + (sum === 7 ? ' seven' : '') }, sum));
    if (ui.diceAnim) {
      e.dice.classList.remove('rolling');
      void e.dice.offsetWidth;
      e.dice.classList.add('rolling');
      ui.diceAnim = false;
    }
  } else e.dice.append(h('span', { class: 'dice-empty' }, '—'));
}

function interaction(real, v) {
  if (v < 0) return null;
  const st = G.viewFor(real, v);
  const color = st.players[v].color;
  const mk = (kind, list, onPick) => ({ kind, legal: new Set(list), onPick, color });
  if (st.phase === 'setup') {
    if (G.pendingActors(st)[0] !== v) return null;
    if (st.setup.step === 'settlement') return mk('settlement', G.legalSetupSettlements(st, v), vid => App.dispatch({ type: 'placeSettlement', pid: v, vid }));
    return mk('road', G.legalSetupRoads(st, v), eid => App.dispatch({ type: 'placeRoad', pid: v, eid }));
  }
  if (st.current !== v) return null;
  if (st.phase === 'robber') return mk('robber', G.legalRobberTiles(st, v), tile => robberPick(st, v, tile));
  if (st.phase === 'roadBuilding') return mk('road', G.legalRoads(st, v), at => App.dispatch({ type: 'build', pid: v, what: 'road', at }));
  if (st.phase === 'main' && ui.pick) {
    const done = at => {
      if (App.dispatch({ type: 'build', pid: v, what: ui.pick, at })) {
        const p = App.state.players[v];
        if (!G.canAfford(p.res, COSTS[ui.pick])) ui.pick = null;
        render(App.state);
      }
    };
    const list = ui.pick === 'road' ? G.legalRoads(st, v) : ui.pick === 'settlement' ? G.legalSettlements(st, v) : G.legalCities(st, v);
    return mk(ui.pick, list, done);
  }
  return null;
}

function robberPick(st, v, tile) {
  const victims = G.stealTargets(G.viewFor(st, v), v, tile);
  if (victims.length <= 1) {
    App.dispatch({ type: 'moveRobber', pid: v, tile, victim: victims[0] });
    return;
  }
  openTurnModal(st, v, () => h('div', null,
    h('h2', null, t('🫳 Who do you rob?')),
    h('div', { class: 'chips' }, victims.map(pid => {
      const p = App.state.players[pid];
      return h('button', { class: 'btn', style: { borderColor: p.color }, onclick: () => { closeModal(); App.dispatch({ type: 'moveRobber', pid: v, tile, victim: pid }); } },
        h('span', { class: 'turn-dot', style: { background: p.color } }), t('{name} ({n} cards)', { name: p.name, n: G.playerHandSize(p) }));
    })),
    h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: closeModal }, t('Cancel')))));
}

function placementInstruction(st, inter) {
  if (st.phase === 'setup') {
    const blind = st.setup.blindActive ? t('🙈 In secret: ') : st.setup.fixing ? t('💥 Relocate: ') : '';
    if (!inter?.legal.size) return t('There is not enough room for setup. Choose a larger map or reduce the number of placements or players.');
    if (st.setup.step === 'road') return blind + t('Place your road');
    const city = st.config.rules.setupCity && st.setup.queue[st.setup.idx].round === st.setup.lastRound;
    return blind + (city ? t('Place your city') : t('Place your settlement'));
  }
  if (st.phase === 'roadBuilding') return st.freeRoads > 1 ? t('🛤️ Place {n} free roads', { n: st.freeRoads }) : t('🛤️ Place {n} free road', { n: st.freeRoads });
  return { road: t('Choose where to build the road (Esc to cancel)'), settlement: t('Choose where to build the settlement (Esc to cancel)'), city: t('Choose which settlement to upgrade (Esc to cancel)') }[inter.kind];
}

function renderBoard(st, v, locked, inter) {
  if (!ui.board) return;
  if (Date.now() - ui.pulseAt > 2600) ui.pulseTiles.clear();
  let blindOwn = [];
  if (st.phase === 'setup' && st.setup.blindActive) blindOwn = v < 0 ? st.blind : locked ? [] : st.blind.filter(b => b.pid === v);
  const vst = locked ? { ...G.viewFor(st, v), buildings: {}, roads: {}, vision: { circles: [], caps: [] } } : G.viewFor(st, v);
  const flipAt = ui.flipPending ? ui.flipAt : 0;
  ui.flipPending = false;
  ui.board.render(vst, {
    vision: st.config.modes.fog && v >= 0 ? vst.vision || { circles: [], caps: [] } : null,
    faceDown: st.config.modes.flipped,
    flipAt,
    interaction: inter,
    rolled: Date.now() - ui.rolledAt < 2600 ? ui.rolled : null,
    rolledAt: ui.rolledAt,
    pulseTiles: ui.pulseTiles,
    blindOwn,
  });
}

function renderPlayers(st, v) {
  const box = clear(ui.els.players);
  const acting = new Set(G.pendingActors(st));
  const online = App.isOnline();
  const now = Date.now();
  ui.gains = ui.gains.filter(g => now - g.at < 1600);
  for (const p of st.players) {
    const pub = G.victoryPoints(st, p.id, false);
    const all = G.victoryPoints(st, p.id, true);
    const me = p.id === v;
    const conn = online && p.kind === 'human' ? App.net.presence(p.id) : undefined;
    const botLabel = p.kind === 'bot' ? t(p.remote ? 'stand-in bot' : 'bot') : '';
    const botIcon = botLabel && h('span', { class: 'seat-bot', role: 'img', 'aria-label': botLabel, title: botLabel }, controlIcon('robot'));
    const avatar = p.flag ? h('div', { class: 'avatar has-flag' }, flagImg(p.flag, 30)) :
      botIcon || h('div', { class: 'avatar' }, p.name.slice(0, 1).toUpperCase());
    const tag = p.retired ? t('left') : me && !botLabel ? t('you') : '';
    const card = h('div', { class: 'pcard' + (st.current === p.id ? ' current' : '') + (st.winner === p.id ? ' winner' : '') + (p.retired ? ' retired' : ''), style: { '--pc': p.color } },
      h('div', { class: 'top' },
        avatar,
        h('div', { class: 'name', title: tag ? p.name + ' · ' + tag : p.name },
          h('span', null, p.name), tag && h('small', null, tag)),
        p.flag && botIcon,
        conn === false ? h('span', { class: 'conn off', title: t('Disconnected') }, '🔌') : null,
        acting.has(p.id) && st.phase !== 'gameOver' ? h('span', { class: 'acting-dot', title: t('Acting') }) : null,
        h('div', { class: 'vp', title: t('Victory points') },
          victoryIcon(), pub, (me || st.phase === 'gameOver') && all > pub ? h('small', null, ` +${all - pub}`) : null)),
      h('div', { class: 'stats' },
        iconCount('hand', '🂠', t('Resource cards'), G.playerHandSize(p)),
        iconCount('dev', '🃏', t('Development cards'), p.devCount ?? p.dev.length),
        iconCount('knight', '⚔️', t('Knights played'), p.knights),
        iconCount('road', '🛣️', t('Your own longest road'), p.roadLen),
        st.largestArmy.owner === p.id ? h('span', { class: 'award', title: t('Largest Army (+2)') }, t('🏅Army')) : null,
        st.pendingDiscards[p.id] ? h('span', { style: { color: 'var(--red)' } }, `🗑️ ${st.pendingDiscards[p.id]}`) : null),
      st.longestRoad.owner === p.id && h('div', { class: 'longest-road-award', title: t('Longest Road (+2)') },
        controlIcon('longestRoad'), t('Longest Road')));
    const g = ui.gains.filter(x => x.pid === p.id);
    if (g.length) card.append(h('div', { class: 'gainfx' }, g.map(x => x.text).join(' ')));
    box.append(card);
  }
  const developmentLabel = t('Development cards left');
  clear(ui.els.bank).append(
    ...RES.map(r => {
      const name = t(TILE_INFO[r].name);
      return h('span', { title: name }, pxIcon(r, 20, name), bankCount(st, r));
    }),
    h('span', { title: developmentLabel }, gameIcon('dev', '🃏', developmentLabel), G.developmentCardsLeft(st)));
}

function iconCount(icon, fallback, label, value) {
  return h('span', { title: label }, gameIcon(icon, fallback, label), ' ', value);
}

function renderLog(st) {
  const box = ui.els.log;
  const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  clear(box);
  for (const l of st.log.slice(-120)) box.append(h('div', null, rich(tx(l.msg), st.players)));
  if (atBottom || !ui.logInit) box.scrollTop = box.scrollHeight;
  ui.logInit = true;
}

function resCard(r, n, bump) {
  const info = TILE_INFO[r];
  return h('div', { class: 'rcard' + (n ? '' : ' zero') + (bump ? ' bump' : ''), 'data-resource': r, style: { '--resource-color': info.color, '--resource-dark': info.dark }, title: t(info.name) },
    h('span', { class: 'resource-art', 'aria-hidden': 'true' },
      h('img', { class: 'resource-item', src: resourceArtworkURL(r), alt: '' }),
      h('img', { class: 'resource-item', 'data-card-art': '', src: new URL('../../assets/themes/tabletop/cards/' + r + '.webp', import.meta.url).href, loading: 'lazy', alt: '' })),
    h('span', { class: 'resource-name' }, t(info.name)), h('b', null, n));
}

function renderActions(st, v, locked, inter) {
  const bar = h('div');
  fillActions(bar, st, v, locked, inter);
  sync(ui.els.actionbar, ...bar.childNodes);
}

function fillActions(bar, st, v, locked, inter) {
  if (v < 0) {
    bar.append(h('div', { class: 'waiting' }, t('👀 Spectator mode: the bots play on their own.')), speedControl());
    return;
  }
  if (locked) {
    bar.append(h('div', { class: 'waiting' }, t('🙈 Waiting for the player to look at their screen...')));
    return;
  }
  const p = st.players[v];
  const bump = ui.bumpRes || new Set();
  ui.bumpRes = null;
  bar.append(h('div', { class: 'handtray' },
    h('div', { class: 'hand', role: 'group', 'aria-label': t('Resources') },
      RES.map(r => resCard(r, p.res[r], bump.has(r))))));

  const playable = new Set(st.current === v ? G.playableDev(st, v) : []);
  const groups = {};
  for (const c of p.dev) (groups[c.type] ||= []).push(c);
  if (p.dev.length)
    bar.append(h('div', { class: 'devcards' }, Object.entries(groups).map(([type, cards]) => {
      const info = DEV_INFO[type];
      const can = playable.has(type);
      const fresh = cards.every(c => c.turn >= st.turn);
      const reason = type === 'roadBuilding' && !fresh && st.phase === 'main' && st.current === v
        ? tx(G.roadBuildingError(G.viewFor(st, v), v)) : '';
      return h('button', {
        type: 'button', disabled: !can, 'aria-label': [t(info.name) + ' × ' + cards.length, reason].filter(Boolean).join('. '),
        class: 'dcard' + (can ? ' playable' : '') + (fresh && type !== 'vp' ? ' new' : ''),
        title: `${t(info.name)}: ${reason || t(info.desc)}${fresh && type !== 'vp' ? ` ${t('(just bought: you can play it next turn)')}` : ''}`,
        onclick: () => can && playDev(st, v, type),
      }, type === 'vp' ? victoryIcon() : info.icon, h('b', null, `×${cards.length}`));
    })));

  const acts = h('div', { class: 'actions' });
  bar.append(acts);
  const myTurn = st.current === v;
  if (st.phase === 'gameOver') {
    acts.append(h('button', { class: 'btn primary', onclick: () => openGameOver(App.state) }, t('🏆 See results')));
    return;
  }
  if (st.phase === 'setup' || !myTurn) {
    if (st.phase === 'discard' && st.pendingDiscards[v]) acts.append(h('button', { class: 'btn pink', onclick: () => render(App.state) }, t('🗑️ Discard {n}', { n: st.pendingDiscards[v] })));
    else {
      const active = G.pendingActors(st)[0];
      const instruction = st.phase === 'setup' && active === v
        ? placementInstruction(st, inter) : t('⏳ Waiting for {name}...', { name: st.players[active].name });
      acts.append(h('div', { class: 'waiting' }, instruction));
    }
    return;
  }
  if (st.phase === 'roll') {
    acts.append(rollButton(v));
    return;
  }
  if (st.phase === 'robber') {
    acts.append(h('div', { class: 'waiting' }, t('🦹 Tap a tile on the board')));
    return;
  }
  if (st.phase === 'roadBuilding') {
    acts.append(
      h('div', { class: 'waiting' }, placementInstruction(st, inter)),
      h('button', { class: 'btn', onclick: () => App.dispatch({ type: 'endRoadBuilding', pid: v }) }, t('Finish roads')));
    return;
  }
  if (st.phase !== 'main') return;
  const buildBtn = (what, label, left, legalFn) => {
    const ok = left > 0 && G.canAfford(p.res, COSTS[what]) && legalFn().length > 0;
    return h('button', {
      class: 'btn' + (ui.pick === what ? ' active' : ''), disabled: !ok,
      title: t('{label} — costs {cost} ({left} left)', { label, cost: costIcons(COSTS[what]), left }),
      onclick: e => { e.stopPropagation(); ui.pick = ui.pick === what ? null : what; render(App.state); },
    }, gameIcon(what, controlIcon(what)), label);
  };
  acts.append(
    h('button', { class: 'btn act-trade', 'aria-haspopup': 'dialog', disabled: !!st.trade, onclick: () => openTrade(v) }, controlIcon('trade'), t('Trade')),
    h('details', { class: 'build-menu' },
      h('summary', { class: 'btn act-build' + (ui.pick ? ' active' : '') },
        controlIcon('build'), t('Build')),
      h('div', { class: 'build-options' },
        buildBtn('road', t('Road'), p.roadsLeft, () => G.legalRoads(st, v)),
        buildBtn('settlement', t('Settlement'), p.settlementsLeft, () => G.legalSettlements(st, v)),
        buildBtn('city', t('City'), p.citiesLeft, () => G.legalCities(st, v)),
        h('button', {
          class: 'btn', disabled: !G.developmentCardsLeft(st) || !G.canAfford(p.res, COSTS.dev),
          title: t('Development card — costs {cost}', { cost: costIcons(COSTS.dev) }),
          onclick: () => App.dispatch({ type: 'buyDev', pid: v }),
        }, gameIcon('dev', controlIcon('dev')), t('Card')))),
    h('button', { class: 'btn green act-end', onclick: () => App.dispatch({ type: 'endTurn', pid: v }) }, t('End turn'), controlIcon('finish')));
  if (inter) bar.append(h('div', { class: 'waiting build-instruction' }, placementInstruction(st, inter)));
}

function showBuildingCosts() {
  const items = [
    ['road', t('Road'), 'var(--board-wood)'],
    ['settlement', t('Settlement'), 'var(--board-wheat)'],
    ['city', t('City'), 'var(--board-brick)'],
    ['dev', t('Development card'), 'var(--board-ore)'],
  ];
  openModal(() => h('div', { class: 'building-costs' },
    h('h2', null, t('Building Costs')),
    h('ul', { class: 'building-cost-list' }, items.map(([what, label, color]) => {
      const cost = Object.entries(COSTS[what]);
      const description = cost.map(([resource, count]) => count + ' ' + t(TILE_INFO[resource].name)).join(', ');
      return h('li', { style: { '--building-cost-color': color } },
        h('h3', null, label),
        h('div', { class: 'building-cost-resources', role: 'img', 'aria-label': description },
          cost.flatMap(([resource, count]) => Array.from({ length: count }, () => {
            const icon = pxIcon(resource, 44);
            icon.alt = '';
            return icon;
          }))));
    })),
    h('button', { class: 'btn ghost', onclick: closeModal }, t('Close'))));
}

function speedControl() {
  const opts = [[1400, '🐢'], [650, '▶️'], [250, '⏩'], [60, '⚡']];
  return h('div', { class: 'chips', style: { marginLeft: 'auto' } }, opts.map(([ms, l]) => h('button', {
    class: 'chip' + (App.speed === ms ? ' on' : ''), title: t('Bot speed'), onclick: () => { App.setSpeed(ms); render(App.state); App.scheduleBots(); },
  }, l)));
}

function playDev(st, v, type) {
  if (type === 'knight' || type === 'roadBuilding') {
    App.dispatch({ type: 'playDev', pid: v, card: type });
    return;
  }
  if (type === 'monopoly') {
    openTurnModal(st, v, () => h('div', null, h('h2', null, t('👑 Monopoly')), h('p', null, t('All players will give you all their cards of this resource.')),
      h('div', { class: 'respick' }, RES.map(r => h('button', { class: 'btn', onclick: () => { closeModal(); App.dispatch({ type: 'playDev', pid: v, card: 'monopoly', res: r }); } }, TILE_INFO[r].icon, h('small', null, t(TILE_INFO[r].name))))),
      h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: closeModal }, t('Cancel')))));
    return;
  }
  if (type === 'yearOfPlenty') {
    ui.draft = [];
    openTurnModal(st, v, () => {
      const d = ui.draft;
      return h('div', null, h('h2', null, t('🎁 Year of Plenty')), h('p', null, t('Pick 2 resources from the bank (repeats allowed).')),
        h('div', { class: 'respick' }, RES.map(r => h('button', { class: 'btn', disabled: d.length >= 2 || App.state.bank[r] <= d.filter(x => x === r).length, onclick: () => { d.push(r); renderModal(App.state); } }, TILE_INFO[r].icon, h('small', null, t('bank {n}', { n: bankCount(App.state, r) }))))),
        h('p', { class: 'res-inline' }, t('Chosen: {list}', { list: d.map(r => TILE_INFO[r].icon).join(' ') || '—' })),
        h('div', { class: 'row' },
          h('button', { class: 'btn ghost', onclick: () => { ui.draft = []; renderModal(App.state); } }, t('Delete')),
          h('button', { class: 'btn ghost', onclick: closeModal }, t('Cancel')),
          h('button', { class: 'btn primary', disabled: d.length !== 2, onclick: () => { closeModal(); App.dispatch({ type: 'playDev', pid: v, card: 'yearOfPlenty', res: d }); } }, t('Take'))));
    });
  }
}

// ---------------- trade ----------------
function openTrade(v) {
  ui.draft = { tab: 'bank', give: G.zeroRes(), get: G.zeroRes(), bankGive: null, bankGet: null, to: App.state.players.filter(p => p.id !== v).map(p => p.id) };
  openTurnModal(App.state, v, current => tradeModal(current, v));
}

function stepper(obj, r, max) {
  const name = t(TILE_INFO[r].name);
  return h('div', { class: 'stepper' },
    h('div', { class: 'ic' }, pxIcon(r, 26, name)),
    h('div', { class: 'n' }, obj[r]),
    max != null ? h('div', { class: 'have' }, t('you have {n}', { n: max })) : null,
    h('div', { class: 'ctl' },
      stepperButton(obj, r, max, -1), stepperButton(obj, r, max, 1)));
}

function stepperButton(obj, r, max, change) {
  const adding = change > 0;
  const name = t(TILE_INFO[r].name);
  return h('button', {
    class: 'btn sm',
    'aria-label': name + (adding ? ' +' : ' −'),
    disabled: adding ? max != null && obj[r] >= max : obj[r] <= 0,
    onclick: () => { obj[r] += change; renderModal(App.state); },
  }, controlIcon(adding ? 'plus' : 'minus'));
}

function tradeModal(st, v) {
  const d = ui.draft;
  const { body, submit } = d.tab === 'bank' ? bankTradeForm(st, v, d) : playerTradeForm(st, v, d);
  return h('div', { class: 'trade-panel' },
    h('div', { class: 'trade-header' },
      h('h2', null, t('Trade')),
      h('div', { class: 'trade-tabs', role: 'group', 'aria-label': t('Trade') },
        [['bank', t('Bank')], ['players', t('Players')]].map(([id, label]) => h('button', {
          class: 'btn sm',
          'aria-pressed': String(d.tab === id),
          onclick: e => {
            if (d.tab === id) return;
            d.tab = id;
            e.currentTarget.closest('.trade-panel').querySelector('.trade-body').scrollTop = 0;
            renderModal(App.state);
          },
        }, label)))),
    h('div', { class: 'trade-body', 'data-keep-scroll': d.tab }, body),
    h('div', { class: 'trade-footer' },
      h('button', { class: 'btn ghost', onclick: closeModal }, t('Close')), submit));
}

function bankTradeForm(st, v, d) {
  const p = st.players[v];
  const ratio = r => G.tradeRatio(st, v, r);
  const bankRow = (label, key, details) => h('section', { class: 'trade-bank-row' },
    h('h3', null, label),
    h('div', { class: 'trade-bank-options', role: 'group', 'aria-label': label }, RES.map(r => {
      const { caption, stock, rate, disabled } = details(r);
      const name = t(TILE_INFO[r].name);
      return h('button', {
        class: 'btn trade-bank-option',
        title: caption,
        'aria-pressed': String(d[key] === r),
        disabled,
        onclick: () => { d[key] = r; renderModal(App.state); },
      }, h('span', { class: 'trade-stock' }, pxIcon(r, 32, name), h('span', null, stock)), ' ',
      rate ? h('span', { class: 'trade-rate' }, rate) : null);
    })));
  return {
    body: [
      bankRow(t('You give'), 'bankGive', r => ({
        stock: p.res[r],
        rate: ratio(r) + ':1',
        caption: t('{ratio}:1 · you have {n}', { ratio: ratio(r), n: p.res[r] }),
        disabled: p.res[r] < ratio(r),
      })),
      bankRow(t('You get'), 'bankGet', r => ({
        stock: bankCount(st, r),
        caption: t('bank {n}', { n: bankCount(st, r) }),
        disabled: r === d.bankGive || st.bank[r] < 1,
      })),
    ],
    submit: h('button', {
      class: 'btn primary',
      disabled: !d.bankGive || !d.bankGet || d.bankGive === d.bankGet || p.res[d.bankGive] < ratio(d.bankGive),
      onclick: () => {
        App.dispatch({ type: 'bankTrade', pid: v, give: d.bankGive, get: d.bankGet });
        if (App.state.players[v].res[d.bankGive] < ratio(d.bankGive)) d.bankGive = null;
        renderModal(App.state);
      },
    }, d.bankGive ? t('Trade {n}{give} → 1{get}', { n: ratio(d.bankGive), give: TILE_INFO[d.bankGive].icon, get: d.bankGet ? TILE_INFO[d.bankGet].icon : '?' }) : t('Exchange')),
  };
}

function playerTradeForm(st, v, d) {
  const p = st.players[v];
  const others = st.players.filter(o => o.id !== v);
  const valid = G.handSize(d.give) > 0 && G.handSize(d.get) > 0 && d.to.length && G.canAfford(p.res, d.give) && !RES.some(r => d.give[r] && d.get[r]);
  const give = t('You give');
  const ask = t('You ask for');
  const counter = (resources, r, max, label) => h('div', { class: 'trade-counter', role: 'group', 'aria-label': label },
    stepperButton(resources, r, max, -1), h('span', null, resources[r]), stepperButton(resources, r, max, 1));
  return {
    body: [
      h('table', { class: 'trade-matrix' },
        h('thead', null, h('tr', null, h('td'), h('th', { scope: 'col' }, give), h('th', { scope: 'col' }, ask))),
        h('tbody', null, RES.map(r => {
          const name = t(TILE_INFO[r].name);
          const count = t('you have {n}', { n: p.res[r] });
          return h('tr', null,
            h('th', { scope: 'row' }, h('span', { class: 'trade-stock', role: 'img', title: count, 'aria-label': name + ', ' + count },
              pxIcon(r, 30, name), h('span', { 'aria-hidden': 'true' }, p.res[r]))),
            h('td', null, counter(d.give, r, p.res[r], give)),
            h('td', null, counter(d.get, r, null, ask)));
        }))),
      h('section', { class: 'trade-recipients' },
        h('h3', null, t('Offer to')),
        h('div', { class: 'chips' }, others.map(o => h('button', {
          class: 'chip',
          'aria-pressed': String(d.to.includes(o.id)),
          onclick: () => { d.to = d.to.includes(o.id) ? d.to.filter(x => x !== o.id) : [...d.to, o.id]; renderModal(App.state); },
        }, h('span', { class: 'trade-recipient-check', 'aria-hidden': 'true' }, '✓'),
        `${o.name} (${G.playerHandSize(o)})`)))),
    ],
    submit: h('button', {
      class: 'btn primary', disabled: !valid,
      onclick: () => { closeModal(); App.dispatch({ type: 'proposeTrade', pid: v, give: d.give, get: d.get, to: d.to }); },
    }, t('Send offer')),
  };
}

// same trick as the modals: one frame per offer, so answers coming in don't replay its pop-in
function renderOffer(st, v, locked) {
  const box = ui.els.offer;
  const panel = offerPanel(st, v, locked);
  let cur = box.firstElementChild;
  if (!panel) {
    if (cur) {
      const boardScroll = ui.boardWrap.parentElement.scrollTop;
      clear(box);
      if (boardScroll) window.scrollTo(0, boardScroll);
    }
    return;
  }
  const pageScroll = cur ? 0 : window.scrollY;
  if (!cur || cur.dataset.trade !== panel.dataset.trade) {
    clear(box);
    cur = h('div', { class: 'offer', 'data-trade': panel.dataset.trade });
    box.append(cur);
  }
  const scrollTop = cur.scrollTop;
  if (sync(cur, ...panel.childNodes)) cur.scrollTop = scrollTop;
  if (pageScroll) ui.boardWrap.parentElement.scrollTop = pageScroll;
}

function offerPanel(st, v, locked) {
  const tr = st.trade;
  if (!tr || locked || st.phase === 'gameOver') return null;
  const from = st.players[tr.from];
  const mine = localHumans(st);
  const iAmProposer = mine.includes(tr.from);
  const pendingMe = tr.to.filter(pid => mine.includes(pid) && tr.responses[pid] == null);
  if (!iAmProposer && !pendingMe.length && !(v >= 0 && tr.to.includes(v))) return null;
  const panel = h('div', { class: 'offer', 'data-trade': tr.id },
    h('div', { class: 'line' }, h('span', { class: 'turn-dot', style: { background: from.color } }), ...slots(t('{name} gives {give} and asks for {get}'), { name: from.name, give: h('span', { class: 'res-inline' }, resLine(tr.give)), get: h('span', { class: 'res-inline' }, resLine(tr.get)) })));
  const resp = h('div', { class: 'resp' });
  const recipients = iAmProposer ? tr.to : [...pendingMe, ...tr.to.filter(pid => !pendingMe.includes(pid))];
  for (const pid of recipients) {
    const o = st.players[pid];
    const r = tr.responses[pid];
    if (r == null && mine.includes(pid) && !iAmProposer) {
      const can = G.canAfford(o.res, tr.get);
      if (!App.isOnline()) resp.append(h('span', { class: 'tag' }, o.name, ':'));
      resp.append(
        h('button', { class: 'btn sm green', disabled: !can, title: can ? '' : t("You don't have what they're asking for"), onclick: () => App.dispatch({ type: 'respondTrade', pid, accept: true, tradeId: tr.id }) }, t('✓ Accept')),
        h('button', { class: 'btn sm', onclick: () => App.dispatch({ type: 'respondTrade', pid, accept: false, tradeId: tr.id }) }, t('✗ No')));
    } else if (r == null && mine.includes(pid) && iAmProposer && !App.isOnline()) {
      // hotseat: another human at the table answers from here
      const can = G.canAfford(o.res, tr.get);
      resp.append(h('span', { class: 'tag' }, o.name, ':'),
        h('button', { class: 'btn sm green', disabled: !can, onclick: () => App.dispatch({ type: 'respondTrade', pid, accept: true, tradeId: tr.id }) }, '✓'),
        h('button', { class: 'btn sm', onclick: () => App.dispatch({ type: 'respondTrade', pid, accept: false, tradeId: tr.id }) }, '✗'));
    } else {
      resp.append(h('span', { class: 'tag' + (r === 'accept' ? ' ok' : r === 'reject' ? ' no' : '') }, `${o.name} ${r === 'accept' ? '✓' : r === 'reject' ? '✗' : '…'}`));
      if (r === 'accept' && iAmProposer) resp.append(h('button', { class: 'btn sm primary', onclick: () => App.dispatch({ type: 'confirmTrade', pid: tr.from, with: pid }) }, t('Trade with {name}', { name: o.name })));
    }
  }
  if (iAmProposer) resp.append(h('button', { class: 'btn sm ghost', onclick: () => App.dispatch({ type: 'cancelTrade', pid: tr.from }) }, t('Cancel offer')));
  panel.append(resp);
  return panel;
}

// ---------------- modals ----------------
let modalSeq = 0;
function openModal(fn) {
  ui.modal = fn;
  ui.modalId = ++modalSeq;
  renderModal(App.state);
}
function openTurnModal(st, viewer, build) {
  const { phase, turn } = st;
  openModal(current => {
    if (current.phase === phase && current.turn === turn && current.current === viewer) return build(current);
    ui.modal = null;
    ui.draft = null;
    return null;
  });
}

function closeModal() {
  ui.modal = null;
  ui.draft = null;
  renderModal(App.state);
}

const modalControls = 'button, input, select, textarea, a[href]';

function renderModal(st, v = App.viewer, locked = false) {
  const box = ui.els.overlay;
  const m = locked || !st ? null : modalContent(st, v);
  let dialog = box.firstElementChild;
  if (!m) {
    dialog?.close();
    dialog?.remove();
    return;
  }
  if (!dialog || dialog.dataset.kind !== m.kind) {
    dialog?.close();
    dialog?.remove();
    dialog = h('dialog', {
      class: 'modal game-dialog', 'data-kind': m.kind, 'aria-labelledby': 'match-dialog-title',
      style: m.center ? { textAlign: 'center' } : null,
      onkeydown: e => { if (e.key === 'Escape') e.stopPropagation(); },
      oncancel: e => { e.preventDefault(); if (m.closable) closeModal(); },
      onclick: e => {
        if (!m.closable || e.target !== dialog) return;
        const r = dialog.getBoundingClientRect();
        if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) closeModal();
      },
    }, h('div'));
    box.append(dialog);
  }
  const content = dialog.firstElementChild;
  const focusIndex = [...content.querySelectorAll(modalControls)].indexOf(document.activeElement);
  const changed = sync(content, m.body);
  if (!changed && dialog.open) return;
  const heading = content.querySelector('h2');
  if (heading) {
    heading.id = 'match-dialog-title';
    heading.tabIndex = -1;
    heading.autofocus = true;
  }
  const firstOpen = !dialog.open;
  if (firstOpen) {
    dialog.showModal();
    return;
  }
  if (!firstOpen && focusIndex < 0 && dialog.contains(document.activeElement)) return;
  const focus = content.querySelectorAll(modalControls)[focusIndex];
  (focus && !focus.disabled ? focus : content.querySelector('button:enabled, input:enabled, select:enabled')
    || heading || dialog).focus({ preventScroll: true });
}

function modalContent(st, v) {
  // online: reconnecting / table vote about a disconnected player
  if (App.isOnline()) {
    const net = App.net;
    if (net.role === 'client' && net.reconnecting)
      return { kind: 'reconnect', center: true, body: h('div', null,
        h('h2', { class: 'jit' }, t('📡 Reconnecting...')),
        h('p', null, t('Lost the signal with the host. Your seat is waiting: still trying to get back into the room.')),
        h('div', { class: 'row', style: { justifyContent: 'center' } }, h('button', { class: 'btn ghost', onclick: () => App.leaveGame() }, t('Exit to menu')))) };
    const vote = net.currentVote();
    if (vote && vote.voters.includes(App.mySeat)) {
      const mine = vote.votes[App.mySeat];
      const count = k => Object.values(vote.votes).filter(x => x === k).length;
      const opt = (k, label, cls) => h('button', { class: 'btn ' + cls + (mine === k ? ' active' : ''), disabled: !!mine, onclick: () => { net.sendVote(k); } }, `${label} (${count(k)})`);
      return { kind: 'vote' + vote.id, center: true, body: h('div', null,
        h('h2', null, t('🔌 {name} disconnected', { name: vote.name })),
        h('p', null, mine ? t('You voted. Waiting for the rest ({n}/{total})... {s}s', { n: Object.keys(vote.votes).length, total: vote.voters.length, s: vote.left }) : t('What do we do? Majority decides. If they come back first, they get their seat back. {s}s', { s: vote.left })),
        h('div', { class: 'row', style: { justifyContent: 'center' } },
          opt('wait', t('⏳ Wait'), ''), opt('bot', t('🤖 Let a bot play'), 'green'), opt('remove', t('🚪 Remove them'), 'pink'))) };
    }
  }
  // forced modals
  if (st.phase === 'discard' && st.pendingDiscards[v] && localHumans(st).includes(v)) {
    if (!ui.discard || ui.discard.pid !== v) ui.discard = { pid: v, res: G.zeroRes() };
    return { kind: 'discard' + v, body: discardModal(st, v) };
  }
  ui.discard = null;
  if (st.phase === 'gameOver' && !ui.lastWinnerShown) {
    ui.lastWinnerShown = true;
    // a rematch may have started in the meantime: only show it for the game that ended
    const u = ui;
    setTimeout(() => ui === u && openGameOver(App.state), 1200);
  }
  if (!ui.modal) return null;
  const content = ui.modal(st);
  if (!content) return null;
  return { kind: 'm' + ui.modalId, closable: true, body: content };
}

function discardModal(st, v) {
  const need = st.pendingDiscards[v];
  const d = ui.discard.res;
  const p = st.players[v];
  const n = G.handSize(d);
  return h('div', null,
    h('h2', null, t('🗑️ {name}: discard {n}', { name: p.name, n: need })),
    h('p', null, t('A 7 was rolled and you have more than {limit} cards! Pick {n} to return to the bank.', { limit: st.config.rules.handLimit, n: need })),
    h('div', { class: 'steppers' }, RES.map(r => stepper(d, r, p.res[r]))),
    h('div', { class: 'row' },
      h('span', { class: 'pill' }, `${n} / ${need}`),
      h('button', { class: 'btn primary', disabled: n !== need, onclick: () => { const res = { ...d }; ui.discard = null; App.dispatch({ type: 'discard', pid: v, res }); } }, t('Discard'))));
}

export function openGameOver(st) {
  if (!st || st.phase !== 'gameOver' || st.winner == null) return;
  const ranking = [...st.players].sort((a, b) => G.victoryPoints(st, b.id) - G.victoryPoints(st, a.id));
  const w = st.players[st.winner];
  const maxRoll = Math.max(1, ...st.stats.rolls);
  openModal(() => h('div', null,
    h('div', { class: 'winner-hero' }, h('div', { class: 'trophy' }, '🏆'), h('h2', { style: { color: w.color } }, t('{name} wins!', { name: w.name })), h('p', null, t('In {rounds} rounds ({turns} turns).', { rounds: st.round, turns: st.turn }))),
    h('div', { class: 'score-scroll', role: 'region', tabindex: 0, 'aria-label': t('VP') }, h('table', { class: 'score-table' },
      h('tr', null, [t('Player'), t('VP'), '🏠', '🏰', '🏆🃏', '⚔️', '🛣️', t('Stolen'), t('Gained')].map(x => h('th', null, x))),
      ranking.map(p => {
        const bs = Object.values(st.buildings).filter(b => b.owner === p.id);
        return h('tr', null,
          h('td', null, h('b', { class: 'pname', style: { '--pc': p.color } }, p.name)),
          h('td', null, h('b', null, G.victoryPoints(st, p.id))),
          h('td', null, bs.filter(b => b.type === 'settlement').length),
          h('td', null, bs.filter(b => b.type === 'city').length),
          h('td', null, G.victoryCards(p)),
          h('td', null, p.knights + (st.largestArmy.owner === p.id ? '🏅' : '')),
          h('td', null, p.roadLen + (st.longestRoad.owner === p.id ? '🏅' : '')),
          h('td', null, p.stats.stolen),
          h('td', null, p.stats.gained));
      }))),
    h('div', { class: 'section-label' }, t('Game dice')),
    h('div', { class: 'hist' }, st.stats.rolls.slice(2).map((n, i) => h('div', { class: i + 2 === 7 ? 's' : '', style: { height: (n / maxRoll) * 100 + '%' } }, h('em', null, n || ''), h('span', null, i + 2)))),
    h('div', { class: 'row', style: { marginTop: '28px' } },
      h('button', { class: 'btn ghost', onclick: closeModal }, t('View board')),
      h('button', { class: 'btn', onclick: () => { closeModal(); App.leaveGame(); } }, t('🏠 Menu')),
      !App.isClient() ? h('button', { class: 'btn primary', onclick: () => { closeModal(); App.rematch(); } }, t('🔁 Rematch')) : null)));
}

function openMenu() {
  openModal(() => h('div', null,
    h('h2', null, t('Settings')),
    h('div', { class: 'settings-options' },
      languagePicker(() => {
        const previous = ui;
        const { zoom, cx, cy } = previous.board;
        const root = document.getElementById('app');
        App.onLeave();
        root.replaceChildren();
        gameScreen(root, previous);
        ui.board.cx = cx;
        ui.board.cy = cy;
        ui.board.setZoom(zoom);
        openMenu();
      }, { id: 'match-language', label: true }),
      turnTimerSlider(App.turnTimerSeconds(), seconds => App.setTurnTimerSeconds(seconds), {
        disabled: App.isClient() || App.state.phase === 'gameOver',
      }),
      h('button', { class: 'btn', onclick: () => { closeModal(); showAppearance(); } }, t('Appearance')),
      h('button', { class: 'btn', onclick: () => { closeModal(); showHelp(); } }, controlIcon('help'), t('How to play')),
      h('button', { class: 'btn', onclick: () => { const on = App.toggleSound(); toast(on ? t('🔊 Sound on') : t('🔇 Sound off')); } }, t('🔊 Sound on/off')),
      h('div', null, h('div', { class: 'section-label' }, t('Bot speed')), speedControl()),
      h('div', { class: 'section-label' }, t('Game')),
      !App.isClient() ? h('div', { class: 'pill' }, t('Seed: {seed}', { seed: App.state.config.seed })) : null,
      !App.isClient() ? h('button', { class: 'btn', onclick: () => { closeModal(); App.rematch(); } }, t('🔁 New game with the same settings')) : null,
      App.saveFailed && !App.isClient() ? h('p', { role: 'alert' }, t('This browser could not save the match.')) : null,
      h('button', { class: 'btn pink', onclick: () => {
        if (App.leaveGame({ save: true })) return;
        renderSaveStatus();
        renderModal(App.state);
      } }, App.isOnline() ? t('🚪 Leave the room') : App.state.demo ? t('Exit to menu') : t('💾 Save and exit to menu')),
      App.saveFailed && !App.isClient() ? h('button', { class: 'btn ghost', onclick: () => App.leaveGame() }, t('Leave without saving')) : null),
    h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: closeModal }, t('Close')))));
}
