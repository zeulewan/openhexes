import { beginnerMode, boardDisplayControls, gameLogVisible, personalSettings } from './personal.js';
import { bankTip, sevenTip, turnTip } from './beginner.js';
import { recipe, matchHints, devIllustration } from './matchHints.js';
import { App } from '../app.js';
import { drawBuildingSprite } from './buildingArt.js';
import { inspectArt } from './inspectArt.js';
import { h, s as svg, clear, rich, toast, sync } from './dom.js';
import { BoardView } from './boardView.js';
import { logInk, playerColors, paletteMode } from './palette.js';
import { showAppearance } from './themes.js';
import { turnTimerSlider, discardTimerSlider } from './turnTimer.js';
import { discardTimerSeconds } from '../engine/config.js';
import { RES, TILE_INFO, COSTS, DEV_INFO, EVENTS, illustratedHand } from '../engine/constants.js';
import * as G from '../engine/game.js';
import { play } from './sfx.js';
import { TABLE_MS, CORNER_MS, dicePieces, rollOrigin, rollOnTable, rollInCorner } from './dice.js';
import { watchShakeRoll } from './shakeRoll.js';
import { reconnectNotice } from './reconnectNotice.js';
import { showHelp } from './help.js';
import { flagImg, patternFlag, validFlag } from './flag.js';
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
const victoryIcon = () => h('span', { class: 'vp-symbol', 'aria-hidden': 'true' }, h('span', null, '🏆'));
const resLine = o => RES.filter(r => o[r]).map(r => `${o[r]}${TILE_INFO[r].icon}`).join(' ');

function gameIcon(name, fallback, label = '') {
  return h('span', { class: 'game-icon', ...(label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': 'true' }) },
    h('img', { class: 'game-icon-art', src: pieceArtworkURL(name), alt: '', draggable: 'false' }),
    h('span', { class: 'game-icon-fallback' }, fallback));
}

export function gameScreen(root, previous = {}) {
  const removeHints = matchHints(root);
  const boardWrap = h('section', { class: 'board-wrap' });
  const els = {
    turn: h('div', { class: 'turn-info' }),
    round: h('span', { class: 'round-tag hidden' }),
    dice: h('div', { class: 'dice', role: 'img' }),
    timer: h('span', { class: 'turn-timer hidden', role: 'timer' }),
    rail: h('div', { class: 'rail-tools' }),
    event: h('div', { class: 'match-event' }),
    center: h('button', { class: 'btn', title: t('Center'), 'aria-label': t('Center'),
      onclick: () => ui.board.resetView() }, controlIcon('center')),
    saveStatus: h('div', { class: 'save-status hidden', role: 'status' }),
    players: h('div', { class: 'players', tabindex: 0, role: 'group', 'aria-label': t('Players') }),
    bank: h('div', { class: 'bank-info', role: 'group', 'aria-label': t('Bank') }),
    log: h('div', { id: 'game-log', class: 'log', role: 'log', tabindex: 0, 'aria-label': t('Game log'),
      onclick: () => { if (window.getSelection()?.isCollapsed !== false) toggleLog(); } }),
    logToggle: h('button', { type: 'button', class: 'log-toggle', 'aria-controls': 'game-log', onclick: toggleLog }),
    actionbar: h('div', { class: 'actionbar-content' }),
    offer: h('div', { class: 'offer-slot' }),
    overlay: h('div'),
    pass: h('div'),
  };
  els.logPanel = h('section', { class: 'activity-panel' }, h('h2', { class: 'side-heading' }, t('Game log')),
    h('div', { class: 'inline-log' }, els.log, els.logToggle));
  const status = h('div', { class: 'match-status sr-status' }, els.turn, ' ', els.round);
  const menu = h('button', {
    type: 'button', class: 'btn board-menu', 'aria-label': t('Menu'), title: t('Menu'),
    'aria-haspopup': 'dialog', onclick: openMenu,
  }, controlIcon('menu'));
  els.tip = h('div', { class: 'board-tip', role: 'status', 'aria-atomic': 'true' });
  els.tools = h('div', { class: 'board-tools' }, els.timer, els.dice, h('div', { class: 'zoom-ctrl' }, els.center));
  const stock = h('div', { class: 'corner-bank' }, controlIcon('bank'), els.bank);
  const wide = matchMedia('(min-width: 861px) and (min-height: 521px)');
  const placeTools = () => (wide.matches ? els.rail : els.tools).prepend(stock, menu);
  wide.addEventListener('change', placeTools);
  placeTools();
  boardWrap.append(els.saveStatus, els.tip, els.tools, els.event);
  root.append(h('div', { class: 'game screen' },
    status,
    h('main', { class: 'game-main' }, boardWrap,
      h('aside', { class: 'side' }, els.rail,
        h('section', { class: 'players-panel' }, h('h2', { class: 'side-heading' }, t('Players')), els.players),
        els.logPanel)),
    h('footer', { class: 'actionbar' }, els.actionbar, els.offer)), els.overlay, els.pass);
  ui = {
    els, pick: previous.pick ?? null, modal: null, draft: null, unlockedFor: previous.unlockedFor ?? null, rolledAt: 0, rolled: null,
    pulseTiles: new Set(), pulseAt: 0, lastCurrent: null, gains: [], lastWinnerShown: previous.lastWinnerShown ?? false,
  };
  ui.detachTools = () => wide.removeEventListener('change', placeTools);
  ui.menu = menu;
  ui.boardWrap = boardWrap;
  ui.followLog = true;
  ui.logQuery = matchMedia('(max-width: 860px)');
  ui.logQuery.addEventListener('change', resetLogLayout);
  resetLogLayout();
  const session = ui;
  session.reconnect = reconnectNotice(() => {
    if (session === ui && App.state) renderModal(App.state);
  });
  session.shake = watchShakeRoll(() => {
    const st = App.state, seat = App.viewer;
    if (session !== ui || App.screen !== 'game' || st?.phase !== 'roll' || st.paused || st.demo ||
        seat !== st.current || st.players[seat]?.kind !== 'human' || st.players[seat].retired ||
        App.net?.spectating || App.net?.reconnecting || App.net?.pending ||
        session.charge || session.tray || session.modal) return null;
    return els.actionbar.querySelector('.roll-btn:enabled');
  });
  els.log.addEventListener('scroll', () => {
    if (!els.log.clientHeight) return;
    session.followLog = els.log.scrollHeight - els.log.clientHeight - els.log.scrollTop <= 3;
  });
  ui.logObserver = new ResizeObserver(() => {
    if (session.followLog) els.log.scrollTop = els.log.scrollHeight;
  });
  ui.logObserver.observe(els.log);
  ui.logTheme = new MutationObserver(() => { if (session === ui) updateLogInk(); });
  ui.logTheme.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
  mountBoard(ui);
  boardWrap.addEventListener('click', e => {
    if (ui.pick && ui.board.svg.contains(e.target)) {
      ui.pick = null;
      render(App.state);
    }
  });
  document.onpointerdown = e => {
    if (!ui) return;
    if (!e.target.closest('.beginner-help')) hideTip();
    if (!e.target.closest('.build-menu')) {
      const build = ui.els.actionbar.querySelector('.build-menu[open]');
      if (build) build.open = false;
    }
  };
  document.onkeydown = e => {
    if (App.screen !== 'game') return;
    if (e.key === 'Escape') {
      if (ui.els.tip.hasChildNodes()) {
        hideTip();
        return;
      }
      const build = ui.els.actionbar.querySelector('.build-menu[open]');
      if (build) {
        build.open = false;
        build.querySelector('summary').focus();
        return;
      }
      if (ui.robberChoice && !e.target.closest?.('dialog')) {
        cancelRobberChoice();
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
    removeHints();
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
    rotateInPortrait: true,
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
  clearTimeout(ui.tipTimer);
  clearTimeout(ui.timerUpdate);
  clearToss(ui);
  ui.charge?.cancel();
  ui.shake?.dispose();
  ui.reconnect();
  ui.logObserver?.disconnect();
  ui.logTheme?.disconnect();
  ui.logQuery.removeEventListener('change', resetLogLayout);
  ui.detachTools();
  ui.board?.dispose();
  ui = null;
}

// ---------------- viewer & privacy ----------------
function localHumans(st) {
  if (App.isOnline()) return App.mySeat != null && App.mySeat >= 0 ? [App.mySeat] : [];
  return st.players.filter(p => p.kind === 'human').map(p => p.id);
}

function computeViewer(st) {
  if (App.isOnline()) return App.mySeat ?? -1;
  const humans = localHumans(st);
  if (!humans.length) return -1;
  if (ui?.bankPass?.turn === st.turn && humans.includes(ui.bankPass.seat) && G.canBankTrade(st, ui.bankPass.seat)) {
    return ui.bankPass.seat;
  }
  const actors = G.pendingActors(st).filter(p => humans.includes(p));
  if (st.phase === 'discard' && actors.length) return actors.includes(App.viewer) ? App.viewer : actors[0];
  const recipient = st.trade?.to.find(id => actors.includes(id) && st.trade.responses[id] == null);
  if (recipient != null) return recipient;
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
  const rolledNow = ui.rollCount !== rollCount(st) && (st.fx || []).some(f => f.kind === 'dice');
  for (const f of st.fx || []) {
    switch (f.kind) {
      case 'dice': {
        if (!rolledNow) break;
        ui.rolled = f.dice[0] + f.dice[1];
        ui.rolledAt = Date.now();
        hideTip();
        ui.sevenRoll = beginnerMode && ui.rolled === 7 ? rollCount(st) : null;
        // A seven can hand the screen to a different player for discards.
        // Capture who was holding it before render() changes App.viewer.
        const seat = App.isOnline() ? App.mySeat : App.viewer;
        const mine = seat === st.current && !st.demo && !App.net?.spectating && st.players[seat].kind !== 'bot';
        ui.diceAnim = matchMedia('(prefers-reduced-motion: reduce)').matches ? null : mine ? 'table' : 'corner';
        ui.diceStart = ui.diceAnim === 'table' ? rollOrigin(ui.els.actionbar) : null;
        ui.diceLand = ui.diceAnim ? mine ? TABLE_MS : CORNER_MS : 0;
        play.dice(f.power);
        if (ui.rolled === 7) setTimeout(() => play.robber(), ui.diceLand);
        break;
      }
      case 'gain':
        ui.gains.push({ pid: f.pid, text: `+${f.n}${TILE_INFO[f.res].icon}`, at: Date.now() });
        if (!flyGain(st, f, v, rolledNow ? ui.diceLand ?? TABLE_MS : 0) && f.pid === v) {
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
        if (f.from === v) toast(h('span', null, rich(t('🫳 @{to} stole {res} from you', { to: f.to, res: TILE_INFO[f.res].icon }), st.players, ui.colors)), 'error');
        else if (f.to === v) toast(h('span', null, rich(t('🫳 You stole from @{from}: {res}', { from: f.from, res: TILE_INFO[f.res].icon }), st.players, ui.colors)), 'good');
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
        toast(rich(f.what === 'road' ? t('🛣️ Longest Road: @{pid}', { pid: f.pid }) : t('⚔️ Largest Army: @{pid}', { pid: f.pid }), st.players, ui.colors), 'good');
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
        if (f.pid === v) play.gain();
        if (f.pid === v) toast(t('🃏 You bought: {icon} {card}', { icon: DEV_INFO[f.type].icon, card: t(DEV_INFO[f.type].name) }), 'good');
        break;
      case 'win':
        play.win();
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
    type: 'button', class: 'btn roll-btn', 'aria-label': t('Roll dice'),
    title: t('Tap to roll · hold to charge power'),
    onpointerdown: e => startCharge(e, v),
    onclick: e => e.detail === 0 && throwDice(v, 0), // keyboard (Enter / Space)
    oncontextmenu: e => e.preventDefault(), // long press on a phone
  }, h('i', { class: 'roll-fill' }), h('span', { class: 'roll-prompt', 'aria-hidden': 'true' }, t('Your turn')),
  h('span', { class: 'roll-caption', 'aria-hidden': 'true' }, dicePieces()));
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
    if (ui === u && event?.type === 'pointerup') {
      // Android can retarget the tap's final click after the roll button is
      // replaced, immediately buying, building or ending the turn.
      if (event.pointerType === 'touch') {
        const pending = new AbortController();
        const capture = { capture: true, once: true, signal: pending.signal };
        addEventListener('pointerdown', () => pending.abort(), capture);
        addEventListener('click', click => {
          pending.abort();
          if (!click.detail) return;
          click.preventDefault();
          click.stopImmediatePropagation();
        }, capture);
        setTimeout(() => pending.abort(), 600);
      }
      throwDice(v, chargePower(c));
    }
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
      c.tick = now + 285 - pw * 80;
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
  ui.board.ping(x, z, p ? ui.colors[p.id] : '#f4f4f4');
  play.click();
}

// ---------------- render ----------------
export function render(st) {
  if (!ui || !st) return;
  ui.colors = playerColors(st.players);
  if (st.paused || App.net?.reconnecting || st.phase !== 'roll' || ui.charge?.v !== st.current) ui.charge?.cancel();
  const v = computeViewer(st);
  App.viewer = v;
  if (ui.bankPass && (ui.bankPass.turn !== st.turn || v !== ui.bankPass.seat)) {
    ui.bankPass = null;
    ui.bankHandoff = st.phase !== 'gameOver';
  }
  const locked = (ui.bankHandoff || privacyOn(st)) && v >= 0 && ui.unlockedFor !== v;
  // Keep the visible hand, bank, board and roster from before the throw.
  // The engine and room clock continue immediately, but their result must
  // not be telegraphed by a card gain, highlighted hex or robber target.
  if (locked || st.paused || App.net?.reconnecting || st.phase === 'gameOver') {
    ui.diceAnim = null;
    if (ui.tray) clearToss(ui);
  } else if (ui.diceAnim) {
    renderDice(st, false);
  }
  if (ui.tray && !ui.landed && ui.rollCount === rollCount(st) && st.phase !== 'roll') return;
  const inter = locked ? null : interaction(st, v);
  if (inter?.kind !== 'victim') ui.robberChoice = null;
  if (locked || v !== st.current || st.phase !== 'main') ui.pick = null;
  renderPass(st, v, locked);
  renderTop(st, inter);
  renderSaveStatus();
  renderBoard(st, v, locked, inter);
  renderPlayers(st, v, inter);
  renderActions(st, v, locked, inter);
  renderOffer(st, v, locked);
  renderDice(st, locked);
  if (!ui.tray) renderLog(st);
  if (!ui.tray || st.phase !== 'discard' || st.paused || App.net?.reconnecting) renderModal(st, v, locked);
  renderTips(st, v, locked);
  ui.shake?.sync();
}

function hideTip() {
  clearTimeout(ui.tipTimer);
  clear(ui.els.tip);
}

function showTip(message) {
  hideTip();
  ui.els.tip.append(h('div', { class: 'beginner-tip' }, message));
  ui.tipTimer = setTimeout(hideTip, 7000);
}

function renderTips(st, v, locked) {
  if (!beginnerMode || locked || st.paused) {
    hideTip();
    if (!beginnerMode) ui.sevenRoll = null;
    return;
  }
  // Wait until the animated dice land. The forced discard view has its own inline explanation.
  if (!ui.setupTip && v >= 0 && st.phase === 'setup' && G.pendingActors(st).includes(v)) {
    ui.setupTip = true;
    showTip(turnTip(st, v, false));
  }
  if (ui.tray || ui.sevenRoll == null || ui.sevenRoll !== ui.rollCount) return;
  if (st.phase === 'discard' && st.pendingDiscards[v]) {
    ui.sevenRoll = null;
  } else if (!document.querySelector('dialog[open]')) {
    showTip(sevenTip(st));
    ui.sevenRoll = null;
  }
}

function renderSaveStatus() {
  const notice = ui.els.saveStatus;
  const message = App.saveFailed && !App.isClient() ? t('This browser could not save the match.') : '';
  notice.classList.toggle('hidden', !message);
  if (notice.textContent !== message) notice.textContent = message;
}

function bankCount(st, res) {
  const count = st.bank[res];
  return App.isClient() && !st.exactBank && count === 2 ? '2+' : count;
}

function renderPass(st, v, locked) {
  ui.boardWrap.closest('.game').inert = locked || !!App.net?.reconnecting;
  if (locked && ui.els.pass.dataset.seat === String(v)) return;
  clear(ui.els.pass);
  ui.els.pass.dataset.seat = locked ? String(v) : '';
  if (!locked) return;
  const p = st.players[v];
  ui.els.pass.append(h('div', { class: 'pass-screen', onclick: () => {
    ui.unlockedFor = v;
    ui.bankHandoff = false;
    render(App.state);
    if (ui.bankPass?.seat === v) openTrade(v);
  } },
    h('div', null,
      h('div', { class: 'eye' }, '🙈'),
      h('div', { class: 'big' },
        h('span', { class: 'player-swatch', style: { background: ui.colors[p.id] }, 'aria-hidden': 'true' }), p.name),
      h('p', null, t('Hand over the device. Everyone else, no peeking!')),
      h('button', { class: 'btn primary' }, t("It's me, show it")),
      h('span', { class: 'pass-countdown' }), pauseButton())));
  ui.els.pass.querySelector('button').focus({ preventScroll: true });
}

function rollCount(st) {
  return st.stats.rolls.reduce((count, value) => count + value, 0);
}

function renderTimer() {
  clearTimeout(ui.timerUpdate);
  const st = App.state;
  const discarding = st.phase === 'discard' && !!st.discardClock;
  const clock = discarding ? st.discardClock : st.turnClock;
  const remaining = App.turnTimeRemaining(clock);
  const timer = ui.els.timer;
  const passTimer = ui.els.pass.querySelector('.pass-countdown');
  timer.classList.toggle('hidden', remaining == null);
  if (passTimer) passTimer.hidden = remaining == null;
  if (remaining == null) return;
  const seconds = Math.ceil(remaining / 1000);
  const automatic = clock.scope?.startsWith('roll:');
  const frozen = clock.heldMs != null || App.net?.reconnecting;
  const label = discarding ? t('Discard timer') : automatic ? t('Auto-roll') : t('Turn timer');
  const next = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  timer.title = label;
  timer.setAttribute('aria-label', label);
  timer.classList.toggle('auto-roll', !!automatic);
  timer.classList.toggle('discard-clock', discarding);
  timer.classList.toggle('frozen', !!frozen);
  if (passTimer) passTimer.textContent = label + ' ' + next;
  if (timer.textContent !== next) timer.textContent = next;
  const urgent = !frozen && seconds > 0 && seconds <= 10;
  timer.classList.toggle('urgent', urgent);
  if (discarding) syncDiscardCountdown();
  const tick = clock.scope + ':' + seconds;
  if (!discarding && urgent && ui.lastWarning !== tick && localHumans(st).includes(st.current)
    && (seconds <= 3 || (seconds === 10 && !automatic))) {
    ui.lastWarning = tick;
    play.timerWarning();
  }
  if (!frozen && seconds > 0) ui.timerUpdate = setTimeout(renderTimer, (remaining - 1) % 1000 + 1);
}

// Keep the modal on the same clock without rebuilding the card controls on each tick.
function syncDiscardCountdown() {
  const counter = ui.els.overlay.querySelector('.discard-countdown');
  if (!counter) return;
  const timer = ui.els.timer;
  counter.textContent = timer.textContent;
  counter.classList.toggle('urgent', timer.classList.contains('urgent'));
}

function renderTop(st, inter) {
  const cur = st.players[st.current];
  const e = ui.els;
  renderTimer();
  const active = st.phase === 'gameOver' ? st.players[st.winner] : cur;
  clear(e.turn).append(
    h('span', { class: 'turn-label' }, t('Turn')), ' ',
    h('span', { class: 'turn-name', style: { '--turn-color': ui.colors[active.id] } },
      h('span', { class: 'turn-dot', 'aria-hidden': 'true', style: { background: ui.colors[active.id] } }),
      h('span', { class: 'turn-player' }, st.phase === 'gameOver' ? `🏆 ${active.name}` : active.name)), ' ',
    h('span', { class: 'phase-tag', role: 'status' },
      st.phase === 'main' && inter ? placementInstruction(st, inter) : t(PHASE_TEXT[st.phase])));
  e.round.classList.toggle('hidden', !st.round);
  e.round.textContent = st.round ? t('Round {n}', { n: st.round }) : '';
  clear(e.event);
  if (st.event) {
    const def = EVENTS.find(x => x.id === st.event.id);
    const extra = st.event.res ? ' ' + TILE_INFO[st.event.res].icon : '';
    e.event.append(h('div', { class: 'event-badge', tabindex: 0, 'data-hint': def ? t(def.desc) : '', 'aria-label': t(st.event.name) + ' ' + (def ? t(def.desc) : '') }, st.event.icon, ' ', t(st.event.name), extra));
  }
}

// The engine retains the previous throw during the next roll phase. The roll
// button, the moving pair and the settled pair must never compete on screen.
function renderDice(st, locked) {
  const count = rollCount(st);
  const localPrompt = st.phase === 'roll' && st.current === App.viewer && !st.demo &&
    !App.net?.spectating && st.players[st.current].kind !== 'bot';
  const dice = st.phase === 'setup' || localPrompt ? null : st.dice;
  const animation = locked ? null : ui.diceAnim;
  ui.diceAnim = null;
  const dock = ui.els.dice;
  if (ui.tray) {
    if (!locked && dice && ui.rollCount === count) return;
    clearToss(ui);
  }
  if (ui.rollCount === count && !!dice === dock.hasChildNodes()) return;
  ui.rollCount = count;
  clear(dock).removeAttribute('aria-label');
  if (!dice) return;
  const sum = dice[0] + dice[1];
  if (animation === 'table') {
    ui.els.actionbar.querySelector('.roll-btn')?.remove();
    ui.els.actionbar._sig = null;
  }
  const origin = animation === 'table' ? ui.diceStart : null;
  const pieces = dicePieces(dice, origin);
  ui.diceStart = null;
  const total = h('div', { class: 'dice-sum' + (sum === 7 ? ' seven' : '') }, sum);
  const label = t('Roll') + ' ' + dice.join(' + ') + ' = ' + sum;
  dock.append(...pieces, total);
  const toss = animation === 'table' ? rollOnTable(ui.els, pieces, origin) : animation === 'corner' ? rollInCorner(dock, pieces) : null;
  if (!toss) {
    dock.setAttribute('aria-label', label);
    return;
  }

  // Park the original cubes, with the same pose and faces. Never replace them
  // with flat icons, or let a stale completion overwrite a subsequent roll.
  const u = ui;
  u.toss = toss;
  u.tray = toss.tray;
  u.landed = false;
  if (animation === 'table') {
    u.els.actionbar.inert = true;
    u.reveal = setTimeout(() => {
      if (ui !== u || u.tray !== toss.tray) return;
      u.landed = true;
      render(App.state);
    }, TABLE_MS);
  }
  toss.finished.then(() => {
    if (ui !== u || u.tray !== toss.tray) return;
    for (const piece of pieces) piece.style.removeProperty('transform');
    total.className = 'dice-sum' + (sum === 7 ? ' seven' : '');
    clearToss(u);
    dock.replaceChildren(...pieces, total);
    dock.setAttribute('aria-label', label);
    render(App.state);
  });
}

function clearToss(u) {
  clearTimeout(u.reveal);
  u.toss?.cancel();
  u.toss = null;
  u.els.actionbar.inert = false;
  if (u.tray) u.els.dice.replaceChildren();
  u.tray?.remove();
  u.tray = null;
  u.els.dice.style.visibility = '';
}

function interaction(real, v) {
  if (v < 0) return null;
  const st = G.viewFor(real, v);
  const color = ui.colors[v];
  const mk = (kind, list, onPick) => ({ kind, legal: new Set(list), onPick, color });
  if (st.phase === 'setup') {
    if (G.pendingActors(st)[0] !== v) return null;
    if (st.setup.step === 'settlement') return mk('settlement', G.legalSetupSettlements(st, v), vid => App.dispatch({ type: 'placeSettlement', pid: v, vid }));
    return mk('road', G.legalSetupRoads(st, v), eid => App.dispatch({ type: 'placeRoad', pid: v, eid }));
  }
  if (st.current !== v) return null;
  if (st.phase === 'robber') {
    const tiles = G.legalRobberTiles(st, v);
    const choice = ui.robberChoice;
    // Recheck the viewer's visible targets after a reconnect, timer or seat change.
    if (choice && choice.turn === st.turn && choice.pid === v && tiles.includes(choice.tile)
        && !st.paused && !App.net?.reconnecting && !App.net?.spectating) {
      const targets = G.stealTargets(st, v, choice.tile);
      if (targets.length > 1) return { kind: 'victim', tile: choice.tile, legal: new Set(targets),
        onPick(victim) {
          if (ui?.robberChoice !== choice || !targets.includes(victim)) return;
          ui.robberChoice = null;
          const sent = App.dispatch({ type: 'moveRobber', pid: v, tile: choice.tile, victim });
          if (!sent || App.isClient()) render(App.state);
        } };
    }
    return mk('robber', tiles, tile => robberPick(st, v, tile));
  }
  if (st.phase === 'roadBuilding') return mk('road', G.legalRoads(st, v), at => App.dispatch({ type: 'build', pid: v, what: 'road', at }));
  if (st.phase === 'main' && ui.pick) {
    const p = st.players[v];
    const left = { city: p.citiesLeft, settlement: p.settlementsLeft, road: p.roadsLeft };
    if (!G.canAfford(p.res, COSTS[ui.pick]) || !left[ui.pick]) {
      ui.pick = null;
      return null;
    }
    const done = at => {
      const what = ui.pick;
      ui.pick = null;
      App.dispatch({ type: 'build', pid: v, what, at });
      render(App.state);
    };
    const list = ui.pick === 'road' ? G.legalRoads(st, v) : ui.pick === 'settlement' ? G.legalSettlements(st, v) : G.legalCities(st, v);
    if (!list.length) { ui.pick = null; return null; }
    return mk(ui.pick, list, done);
  }
  return null;
}

function robberPick(st, v, tile) {
  const victims = G.stealTargets(st, v, tile);
  if (victims.length <= 1) {
    App.dispatch({ type: 'moveRobber', pid: v, tile, victim: victims[0] });
    return;
  }
  ui.robberChoice = { pid: v, turn: st.turn, tile };
  render(App.state);
  ui.els.players.querySelector('.robber-target')?.focus();
}

function cancelRobberChoice() {
  const tile = ui.robberChoice?.tile;
  ui.robberChoice = null;
  render(App.state);
  ui.board.svg.querySelector('.island-choice[data-target="' + tile + '"]')?.focus({ preventScroll: true });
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
  if (matchMedia('(orientation: portrait) and (max-width: 620px)').matches) {
    return { road: t('Place your road'), settlement: t('Place your settlement'), city: t('Place your city') }[inter.kind];
  }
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
    colors: ui.colors,
    vision: st.config.modes.fog && v >= 0 ? vst.vision || { circles: [], caps: [] } : null,
    faceDown: st.config.modes.flipped,
    flipAt,
    interaction: inter,
    rolled: !ui.diceAnim && !ui.tray && Date.now() - ui.rolledAt < 2600 ? ui.rolled : null,
    rolledAt: ui.rolledAt,
    pulseTiles: ui.pulseTiles,
    blindOwn,
  });
}

function renderPlayers(st, v, inter) {
  const choosing = inter?.kind === 'victim';
  const focusedSeat = document.activeElement?.closest('button.pcard')?.dataset.seat;
  const box = clear(ui.els.players);
  box.classList.toggle('choosing-victim', choosing);
  // Keep turn order across two balanced rows, with the extra seat on top.
  const count = st.players.length;
  const firstRow = count <= 4 ? count : Math.ceil(count / 2);
  const current = st.phase === 'gameOver' ? null : st.current;
  const online = App.isOnline();
  const now = Date.now();
  ui.gains = ui.gains.filter(g => now - g.at < 1600);
  for (const p of st.players) {
    const me = p.id === v;
    const points = G.victoryPoints(st, p.id, me || st.phase === 'gameOver');
    const width = p.id < firstRow ? firstRow : count - firstRow;
    const conn = online && p.kind === 'human' ? App.net.presence(p.id) : undefined;
    const botLabel = p.kind === 'bot' ? t(p.remote ? 'stand-in bot' : 'bot') : '';
    const tag = p.retired ? t('left') : botLabel || (me ? t('you') : '');
    const label = tag ? p.name + ' · ' + tag : p.name;
    const discards = st.pendingDiscards[p.id];
    const target = choosing && inter.legal.has(p.id);
    const card = h(!choosing || target ? 'button' : 'div', {
      class: 'pcard' + (current === p.id ? ' current' : '') + (st.winner === p.id ? ' winner' : '') +
        (p.retired ? ' retired' : '') + (target ? ' robber-target' : ''),
      style: { '--pc': ui.colors[p.id], '--seat-span': 12 / width },
      ...(!choosing && {
        type: 'button', 'data-seat': p.id, 'aria-haspopup': 'dialog',
        'aria-current': current === p.id ? 'true' : null,
        'aria-description': [tag, current === p.id && t('Acting')].filter(Boolean).join(', ') || null,
        onclick: () => showPlayerDetails(p.id),
      }),
      ...(target && {
        type: 'button', 'data-seat': p.id, 'aria-describedby': 'robber-prompt',
        'aria-label': t('{name} ({n} cards)', { name: p.name, n: G.playerHandSize(p) }),
        onclick: () => inter.onPick(p.id),
      }),
    },
      h('span', { class: 'top', title: label },
        h('span', { class: 'seat-flag', 'aria-hidden': 'true' },
          flagImg(validFlag(p.flag) ? p.flag : patternFlag(p.color, p.id), 18)),
        h('bdi', { class: 'name', style: { '--letters': Math.max(1, [...p.name].length) } }, p.name),
        conn === false && h('span', { class: 'conn off', role: 'img', title: t('Disconnected'), 'aria-label': t('Disconnected') }, '🔌'),
        discards > 0 && h('span', { class: 'seat-discard', role: 'img', title: t('Discard'), 'aria-label': t('Discard') + ' ' + discards },
          '🗑️', discards)),
      h('span', { class: 'stats' },
        iconCount('vp', '', t('Victory points'), points),
        iconCount('hand', '🂠', t('Resource cards'), G.playerHandSize(p)),
        iconCount('dev', '🃏', t('Development cards'), p.devCount ?? p.dev.length),
        iconCount('knight', '⚔️', t('Knights played'), p.knights,
          st.largestArmy.owner === p.id && t('Largest Army (+2)')),
        iconCount('road', '🛣️', t('Longest Road'), p.roadLen,
          st.longestRoad.owner === p.id && t('Longest Road (+2)'))));
    const g = ui.gains.filter(x => x.pid === p.id);
    if (g.length) card.append(h('span', { class: 'gainfx' }, g.map(x => x.text).join(' ')));
    box.append(card);
  }

  if (focusedSeat) box.children[focusedSeat]?.focus({ preventScroll: true });
  // Follow a new turn on short screens, without resetting manual scrolling
  // on each update or shifting focus away from a robbery choice.
  if (!focusedSeat && !choosing && current != null && current !== ui.rosterTurn) {
    requestAnimationFrame(() => {
      const seat = box.children[current];
      if (seat?.isConnected && seat.matches('button.current:not(.robber-target)')) {
        seat.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      }
    });
  }
  ui.rosterTurn = current;
  const developmentLabel = t('Development cards left');
  clear(ui.els.bank).append(
    ...RES.map(r => {
      const name = t(TILE_INFO[r].name);
      return h('span', { title: name, style: { '--resource-accent': 'var(--vision-' + r + ')' } }, pxIcon(r, 20, name), bankCount(st, r));
    }),
    h('span', { title: developmentLabel }, gameIcon('dev', '🃏', developmentLabel), G.developmentCardsLeft(st)));
}

function showPlayerDetails(id) {
  if (ui.robberChoice) return;
  const viewer = App.viewer;
  openModal(st => {
    if (App.viewer !== viewer || ui.robberChoice) {
      ui.modal = null;
      return null;
    }
    const p = st.players[id];
    const mine = id === App.viewer;
    const revealPieces = mine || st.phase === 'gameOver' || (!st.config.modes.fog && !st.setup.blindActive);
    const row = (label, count) => h('div', null, h('dt', null, label), h('dd', null, count));
    return h('section', { class: 'player-details' },
      h('div', { class: 'account-head' }, h('h2', null, p.name),
        h('button', { class: 'btn ghost', onclick: closeModal }, t('Close'))),
      h('dl', null,
        row(t('Victory points'), G.victoryPoints(st, id, mine || st.phase === 'gameOver')),
        row(t('Resource cards'), G.playerHandSize(p)),
        row(t('Development cards'), p.devCount ?? p.dev.length),
        row(t('Knights played'), p.knights),
        row(t('Longest Road'), p.roadLen)),
      revealPieces && h('h3', null, mine ? t('Your pieces left') : t('Pieces left')),
      revealPieces && h('dl', null,
        row(t('Road'), p.roadsLeft),
        row(t('Settlement'), p.settlementsLeft),
        row(t('City'), p.citiesLeft)));
  });
}

function iconCount(icon, fallback, label, value, award) {
  const title = award || label;
  const extra = award ? ' awarded' + (icon === 'road' ? ' longest-road-award' : '') : '';
  return h('span', {
    class: 'seat-stat seat-' + icon + extra + (value >= 10 ? ' double-digits' : ''),
    role: 'img', title, 'aria-label': title + ' ' + value,
  }, icon === 'vp' ? victoryIcon() : gameIcon(icon, fallback), h('b', null, value));
}

// Keep one scroll container in place. Opening the log from Menu never changes
// the saved preference or interrupts someone reading older turns.
function setLogExpanded(expanded) {
  const { log, logPanel, logToggle } = ui.els;
  const enabled = gameLogVisible();
  const hidden = !enabled && !expanded;
  const returnFocus = hidden && logPanel.contains(document.activeElement);
  logPanel.classList.toggle('hidden', hidden);
  logPanel.classList.toggle('expanded', expanded);
  logToggle.setAttribute('aria-expanded', String(expanded));
  logToggle.setAttribute('aria-label', enabled ? t('Game log') : t('Close'));
  logToggle.textContent = !enabled ? '×' : expanded ? '−' : '+';
  if (!hidden && ui.followLog) log.scrollTop = log.scrollHeight;
  if (returnFocus) ui.menu.focus({ preventScroll: true });
}

function resetLogLayout() {
  setLogExpanded(false);
}

function toggleLog() {
  setLogExpanded(!ui.els.logPanel.classList.contains('expanded'));
}

function showLog() {
  setLogExpanded(true);
  ui.els.log.focus({ preventScroll: true });
  ui.els.log.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function updateLogInk() {
  const panel = document.documentElement.style.getPropertyValue('--theme-panel').trim() || '#fff5de';
  const key = panel + ui.colors.join();
  if (key === ui.logInkKey) return;
  ui.logInkKey = key;
  ui.logColors = ui.colors.map((color, i) => {
    const prop = '--log-ink-' + i;
    ui.els.log.style.setProperty(prop, logInk(color, panel));
    return 'var(' + prop + ')';
  });
}

function renderLog(st) {
  updateLogInk();
  const box = ui.els.log;
  const entries = st.log.slice(-120);
  const keys = entries.map(entry => JSON.stringify([paletteMode, entry.turn, entry.pid, entry.msg]));
  const previous = ui.logKeys || [];
  // Guest packets rebuild entries and long games trim the oldest ones. Retain the
  // overlapping DOM rows so scrolling back does not cause a jump to the start.
  let removed = 0;
  while (removed < previous.length && (previous.length - removed > keys.length ||
    previous[removed] !== keys[0] || !previous.slice(removed).every((key, i) => key === keys[i]))) removed++;
  const kept = previous.length - removed;
  if (!removed && kept === entries.length) return;
  ui.logKeys = keys;
  const anchor = removed && !ui.followLog ? box.children[removed] : null;
  const position = anchor?.getBoundingClientRect().top;
  for (let i = 0; i < removed; i++) box.firstChild.remove();
  for (const entry of entries.slice(kept)) box.append(h('div', null, rich(tx(entry.msg), st.players, ui.logColors)));
  if (ui.followLog) box.scrollTop = box.scrollHeight;
  else if (anchor) box.scrollTop += anchor.getBoundingClientRect().top - position;
}

function resCard(r, n, bump, trade) {
  const info = TILE_INFO[r];
  const art = new URL('../../assets/themes/tabletop/cards/' + r + '.webp', import.meta.url).href;
  const action = trade ? { type: 'button', onclick: trade, 'aria-haspopup': 'dialog' } : { role: 'img' };
  return h(trade ? 'button' : 'div', { ...action, class: 'rcard' + (n ? '' : ' zero') + (bump ? ' bump' : ''), 'data-resource': r,
    style: { '--resource-color': info.color, '--resource-dark': info.dark,
      '--resource-accent': 'var(--vision-' + r + ')', '--resource-ink': 'var(--vision-ink-' + r + ')' },
    title: t(info.name), 'aria-label': t(info.name) + ' ' + n + (trade ? ' · ' + t('Trade') : '') },
    // Piles share the face image. Cap just the drawn edges, never the actual count.
    Array.from({ length: Math.min(9, n - 1) }, (_, i) =>
      h('img', { class: 'pile-edge', alt: '', src: art, draggable: 'false', style: { '--depth': Math.min(9, n - 1) - i } })),
    h('span', { class: 'resource-art', 'aria-hidden': 'true' },
      h('img', { class: 'resource-item', src: resourceArtworkURL(r), alt: '' }),
      h('img', { class: 'resource-item', 'data-card-art': '', src: art, draggable: 'false', alt: '' })),
    h('span', { class: 'resource-name' }, t(info.name)), n > 0 ? h('b', null, n) : null);
}

function renderActions(st, v, locked, inter) {
  const bar = h('div');
  fillActions(bar, st, v, locked, inter);
  const offset = ui.els.actionbar.querySelector('.devcards')?.scrollLeft;
  if (sync(ui.els.actionbar, ...bar.childNodes) && offset) {
    const next = ui.els.actionbar.querySelector('.devcards');
    if (next) next.scrollLeft = offset;
  }
}

function fillActions(bar, st, v, locked, inter) {
  if (v < 0 && App.net?.spectating) {
    bar.append(h('div', { class: 'watch-status' },
      h('strong', null, t('Spectator')),
      h('span', null, st.config.modes.fog && st.phase !== 'gameOver' ? t('Only areas visible to everyone are shown.') : st.players[st.current].name),
      st.phase === 'gameOver' ? h('button', { class: 'btn', onclick: () => openGameOver(App.state) }, t('🏆 See results')) : null,
      h('button', { class: 'btn ghost', onclick: () => App.leaveGame() }, t('Leave room'))));
    return;
  }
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
  const canTrade = G.canBankTrade(st, v) && !inter;
  const tray = h('div', { class: 'handtray' },
    beginnerMode && h('button', {
      type: 'button', class: 'btn beginner-help', 'aria-label': t('Game tip'), title: t('Game tip'),
      onclick: () => {
        if (ui.els.tip.hasChildNodes()) hideTip();
        else showTip(turnTip(App.state, App.viewer, !!ui.robberChoice));
      },
    }, controlIcon('lightbulb')),
    h('div', { class: 'hand', role: 'group', 'aria-label': t('Resources') },
      RES.map(r => resCard(r, p.res[r], bump.has(r), canTrade && p.res[r] > 0 ? () => openTrade(v, null, r) : null))));
  bar.append(tray);

  if (p.dev.length) {
    const groups = new Map();
    for (const card of illustratedHand(p.dev)) {
      if (!groups.has(card.face)) groups.set(card.face, []);
      groups.get(card.face).push(card);
    }
    const buttons = [...groups].map(([face, cards]) => {
      const { type } = cards[0];
      const fresh = cards.every(c => c.turn >= st.turn);
      const label = t(DEV_INFO[type].name) + ' × ' + cards.length;
      return h('button', {
        type: 'button', 'aria-haspopup': 'dialog', 'aria-label': label, 'data-face': face,
        class: 'dcard' + (fresh && type !== 'vp' ? ' new' : ''),
        onclick: () => viewDevelopment(v, face),
      }, devIllustration(face), cards.length > 1 ? h('b', null, cards.length) : null);
    });
    const counter = h('span', { class: 'deck-position', 'aria-hidden': 'true' });
    const deck = h('div', { class: 'devcards', role: 'group', 'aria-label': t('Development cards') }, buttons);
    const stack = h('div', { class: 'dev-stack' });
    if (buttons.length > 1) {
      const faces = [...groups.keys()];
      const back = h('span', { class: 'deck-peek', 'aria-hidden': 'true' });
      let index = -1;
      const update = () => {
        const next = Math.min(buttons.length - 1, Math.round(Math.abs(deck.scrollLeft) / (deck.clientWidth || 1)));
        if (index === next) return;
        index = next;
        const neighbors = [1, -1].slice(0, buttons.length - 1);
        back.replaceChildren(...neighbors.map(step => devIllustration(faces[(index + step + faces.length) % faces.length])));
        counter.textContent = (index + 1) + '/' + buttons.length;
      };
      deck.addEventListener('scroll', update, { passive: true });
      update();
      stack.append(back, counter);
    }
    stack.append(deck);
    tray.append(stack);
  }

  const acts = h('div', { class: 'actions' });
  bar.append(acts);
  const myTurn = st.current === v;
  if (st.phase === 'gameOver') {
    acts.append(h('button', { class: 'btn primary', onclick: () => openGameOver(App.state) }, t('🏆 See results')));
    return;
  }
  if (st.phase === 'discard') {
    const waiting = st.players.filter(player => st.pendingDiscards[player.id]).map(player => player.name);
    if (st.pendingDiscards[v]) acts.append(h('button', { class: 'btn pink', onclick: () => render(App.state) },
      t('🗑️ Discard {n}', { n: st.pendingDiscards[v] })));
    else acts.append(h('div', { class: 'waiting', role: 'status' }, t('Discarding'), ' · ', waiting.join(', ')));
    return;
  }
  if (st.phase === 'setup' || !myTurn) {
    if (G.canBankTrade(st, v)) {
      acts.append(h('button', { class: 'btn act-trade', 'aria-haspopup': 'dialog', onclick: () => openTrade(v) }, controlIcon('trade'), t('Bank')));
      if (ui.bankPass) {
        acts.append(h('button', { class: 'btn', onclick: () => passBank(null) }, t('Turn actions'), ' · ', st.players[st.current].name));
        return;
      }
    }
    if (st.trade?.to.includes(v)) return;
    if (!G.canBankTrade(st, v)) {
      const active = G.pendingActors(st)[0];
      const instruction = st.phase === 'setup' && active === v
        ? placementInstruction(st, inter) : t('⏳ Waiting for {name}...', { name: st.players[active].name });
      const passive = active === st.current && (st.phase === 'roll' || st.phase === 'main');
      acts.append(h('div', { class: passive ? 'waiting other-turn' : 'waiting' }, instruction));
    }
    return;
  }
  if (st.phase === 'roll') {
    acts.append(rollButton(v));
    return;
  }
  if (inter?.kind === 'victim') {
    acts.append(h('div', { class: 'waiting', id: 'robber-prompt', role: 'status' }, t('Pick who to rob.')),
      h('button', { class: 'btn ghost', type: 'button', onclick: cancelRobberChoice }, t('Back')));
    return;
  }
  if (st.phase === 'robber') {
    acts.append(h('div', { class: 'waiting' }, t('🦹 Tap a tile on the board')));
    if (st.pendingKnight) acts.append(h('button', { class: 'btn', onclick: () => App.dispatch({ type: 'cancelKnight', pid: v }) }, t('Cancel Knight')));
    return;
  }
  if (st.phase === 'roadBuilding') {
    acts.append(
      h('div', { class: 'waiting' }, placementInstruction(st, inter)),
      h('button', { class: 'btn', onclick: () => App.dispatch({ type: 'endRoadBuilding', pid: v }) }, t('Finish roads')));
    return;
  }
  if (st.phase !== 'main') return;
  if (ui.pick && inter) {
    acts.append(h('div', { class: 'waiting' }, placementInstruction(st, inter)),
      h('button', { type: 'button', class: 'btn act-build active cancel-build',
        onclick: () => { ui.pick = null; render(App.state); } }, t('Cancel')));
    return;
  }
  const buildBtn = (what, label, left, legalFn) => {
    const ok = left > 0 && G.canAfford(p.res, COSTS[what]) && legalFn().length > 0;
    const artwork = what === 'road' ? gameIcon(what, controlIcon(what))
      : svg('svg', { class: 'stock-art', 'aria-hidden': 'true', viewBox: '0 0 32 32' },
        drawBuildingSprite(what, ui.colors[v], { width: 32, height: 32 }));
    return h('button', {
      class: 'btn', disabled: !ok, ...recipe(what, label + ' · ' + left),
      onclick: e => { e.stopPropagation(); ui.pick = what; render(App.state); },
    }, h('span', { class: 'stock-count' }, artwork, left), h('span', { class: 'stock-label' }, label));
  };
  acts.append(
    h('details', { class: 'build-menu', ontoggle: e => {
      const menu = e.currentTarget;
      if (menu.open && document.activeElement === menu.querySelector('summary')) menu.querySelector('.build-back').focus({ preventScroll: true });
    } },
      h('summary', { class: 'btn act-build' + (ui.pick ? ' active' : '') },
        controlIcon('build'), t('Build')),
      h('div', { class: 'build-options' },
        h('button', { class: 'btn build-back', type: 'button', 'aria-label': t('Back'), onclick: e => {
          const details = e.currentTarget.closest('details');
          details.open = false;
          details.querySelector('summary').focus({ preventScroll: true });
        } }, controlIcon('back')),
        buildBtn('road', t('Road'), p.roadsLeft, () => G.legalRoads(st, v)),
        buildBtn('settlement', t('Settlement'), p.settlementsLeft, () => G.legalSettlements(st, v)),
        buildBtn('city', t('City'), p.citiesLeft, () => G.legalCities(st, v)),
        h('button', {
          class: 'btn', disabled: !G.developmentCardsLeft(st) || !G.canAfford(p.res, COSTS.dev),
          ...recipe('dev', t('Development card')),
          onclick: () => App.dispatch({ type: 'buyDev', pid: v }),
        }, h('span', { class: 'stock-count' }, gameIcon('dev', controlIcon('dev'))),
        h('span', { class: 'stock-label' }, t('Dev card'))))),
    h('button', { class: 'btn act-trade', 'aria-haspopup': 'dialog', disabled: !!st.trade, onclick: () => openTrade(v) }, controlIcon('trade'), t('Trade')),
    h('button', { class: 'btn green act-end', onclick: () => App.dispatch({ type: 'endTurn', pid: v }) }, t('End turn')));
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

function viewDevelopment(v, face) {
  // Opening a card is always safe. Recheck its playability against each room update.
  openModal(st => {
    const player = st.players[v];
    const cards = App.viewer === v && player && illustratedHand(player.dev).filter(c => c.face === face);
    if (!cards?.length || ui.robberChoice || st.phase === 'gameOver' && !ui.lastWinnerShown) {
      ui.modal = null;
      return null;
    }
    const { type } = cards[0];
    const mine = st.current === v;
    const playable = mine && G.playableDev(st, v).includes(type);
    const fresh = cards.every(c => c.turn >= st.turn);
    const tip = beginnerMode && type !== 'vp' && mine && st.phase !== 'gameOver'
      ? fresh ? t("You bought this card this turn. You can play it starting next turn.")
        : st.devPlayed ? t("You can only play one development card per turn.") : null
      : null;
    const reason = !playable && type === 'roadBuilding' && !fresh && mine && (st.phase === 'main' || st.phase === 'roll')
      ? tx(G.roadBuildingError(G.viewFor(st, v), v)) : '';
    const name = t(DEV_INFO[type].name);
    return h('div', { class: 'card-reader' }, h('h2', { class: 'sr-status' }, name),
      inspectArt(devIllustration(face), name),
      (tip || reason) && h('div', { class: 'beginner-tip', role: 'status' }, tip || reason),
      h('div', { class: 'reader-actions' },
        h('button', { class: 'btn close-card', 'aria-label': t('Close'), onclick: closeModal }, '×'),
        playable && h('button', { class: 'btn primary play-card', onclick: () => {
          const live = App.state;
          if (App.viewer !== v || live.current !== v || !G.playableDev(live, v).includes(type)) return;
          closeModal();
          playDev(live, v, type);
        } }, t('Play'))));
  });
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
function passBank(seat) {
  closeModal();
  ui.bankPass = seat == null ? null : { turn: App.state.turn, seat };
  ui.bankHandoff = true;
  ui.unlockedFor = null;
  render(App.state);
}

function openTrade(v, counter = null, first = null) {
  const { turn, players, current } = App.state;
  const bankOnly = !counter && current !== v;
  const draft = ui.draft = {
    tab: bankOnly ? 'bank' : 'players', bankOnly, tradeId: counter?.id,
    give: G.zeroRes(), get: G.zeroRes(), bankGive: null, bankGet: null,
    to: players.filter(p => p.id !== v && !p.retired).map(p => p.id),
  };
  if (counter) {
    for (const r of RES) {
      draft.give[r] = Math.min(players[v].res[r], counter.get[r] || 0);
      draft.get[r] = counter.give[r] || 0;
    }
  } else if (!bankOnly && first && players[v].res[first]) {
    draft.give[first] = 1;
  }
  openModal(st => {
    const valid = counter ? st.trade?.id === counter.id && st.trade.to.includes(v)
      && !['accept', 'counter'].includes(st.trade.responses[v]) : G.canBankTrade(st, v);
    if (valid && st.turn === turn && computeViewer(st) === v && ui.draft === draft) return tradeModal(st, v);
    ui.modal = null;
    ui.draft = null;
    return null;
  });
}

// Modal controls sit over the existing cards and turn buttons. They stay in
// the dialog's focus scope without duplicating the hand or moving the board.
function alignMarket(dialog) {
  const bar = ui.els.actionbar;
  const board = ui.boardWrap.getBoundingClientRect();
  const actions = bar.querySelector('.actions')?.getBoundingClientRect();
  if (!actions) return;
  const cards = [...bar.querySelectorAll('.hand .rcard[data-resource]')];
  const frames = cards.map(card => card.getBoundingClientRect());
  const edge = Math.min(actions.top, ...frames.map(r => r.top));
  const px = value => Math.round(value) + 'px';
  // Wide layouts keep a rail for scores. Centre on the map instead of covering a seat.
  dialog.style.setProperty('--map-width', px(board.width));
  dialog.style.setProperty('--map-left', px(board.left));
  dialog.style.setProperty('--map-right', px(window.innerWidth - board.right));
  dialog.style.setProperty('--market-top', px(Math.min(board.top, Math.max(0, edge - 285))));
  dialog.style.setProperty('--market-bottom', px(window.innerHeight - edge + 18));
  dialog.style.setProperty('--market-width', px(actions.width));
  dialog.style.setProperty('--market-left', px(actions.left));
  dialog.style.setProperty('--market-row', px(actions.top + (actions.height - 44) / 2));
  dialog.classList.toggle('compact-actions', actions.width < 292);
  cards.forEach((card, i) => {
    const r = frames[i];
    const marker = dialog.querySelector('.hand-control[data-resource="' + card.dataset.resource + '"]');
    if (!marker) return;
    marker.style.left = px(r.left + r.width / 2);
    marker.style.top = px(r.top);
    marker.style.width = px(Math.min(r.width, card.offsetWidth));
    marker.style.height = px(r.height);
  });
}

function watchMarket(dialog) {
  const layout = new ResizeObserver(() => {
    if (dialog.isConnected && dialog.open) alignMarket(dialog);
    else layout.disconnect();
  });
  layout.observe(ui.els.actionbar);
  layout.observe(ui.boardWrap);
  dialog.addEventListener('close', () => layout.disconnect(), { once: true });
}

function adjustGoods(obj, r, change) {
  obj[r] = Math.max(0, obj[r] + change);
  renderModal(App.state);
}

function handControls(st, v, give, get = null) {
  const discard = st.phase === 'discard';
  const maxed = discard && G.handSize(give) >= st.pendingDiscards[v];
  return h('div', { class: 'hand-controls', role: 'group', 'aria-label': discard ? t('Discard') : t('You give') },
    RES.map(r => {
      const count = st.players[v].res[r];
      const chosen = give[r];
      const name = t(TILE_INFO[r].name);
      const remaining = discard ? Math.max(0, count - chosen) : count;
      return h('div', { class: 'hand-control', 'data-resource': r },
        h('button', {
          class: 'hand-add', disabled: maxed || chosen >= count || get?.[r] > 0,
          'aria-label': name + ' + · ' + t('you have {n}', { n: remaining }), 'data-focus': 'add-' + r,
          onclick: () => adjustGoods(give, r, 1),
        }, discard ? (remaining ? h('b', null, remaining) : null) : count ? controlIcon('plus') : null),
        chosen > 0 && h('button', {
          class: 'hand-minus', 'aria-label': t('Remove') + ' ' + name + ' · ' + chosen,
          'data-focus': 'subtract-' + r, onclick: () => adjustGoods(give, r, -1),
        }, h('span', null, '−' + chosen)));
    }));
}

function selectedGoods(obj, label) {
  return h('div', { class: 'trade-selections', role: 'group', 'aria-label': label },
    RES.filter(r => obj[r]).map(r => h('button', {
      class: 'trade-remove', 'data-resource': r, 'data-focus': label + r,
      'aria-label': t('Remove') + ' ' + t(TILE_INFO[r].name) + ' · ' + obj[r],
      onclick: () => adjustGoods(obj, r, -1),
    }, pxIcon(r, 27), h('b', null, obj[r]), controlIcon('minus'))));
}

function clearGoods(disabled, reset) {
  const label = t('🗑️ Clear').replace('🗑️', '').trim();
  return h('button', { class: 'btn trade-clear', disabled, 'aria-label': label, title: label, 'data-focus': 'clear',
    onclick: () => { reset(); renderModal(App.state); } }, controlIcon('reopen'), h('span', null, label));
}

function requestCards(details) {
  return h('div', { class: 'trade-bank-options', role: 'group', 'aria-label': t('You get') }, RES.map(r => {
    const { selected, disabled, rate, choose, caption } = details(r);
    const name = t(TILE_INFO[r].name);
    return h('button', {
      class: 'btn trade-bank-option', 'data-resource': r, 'data-focus': 'get-' + r,
      'aria-label': t('You get') + ' ' + name, 'aria-description': caption, title: caption || name,
      'aria-pressed': String(!!selected), disabled, onclick: () => { choose(); renderModal(App.state); },
    }, h('span', { class: 'request-art', 'aria-hidden': 'true', style: { '--card-color': TILE_INFO[r].color } },
      h('img', { src: new URL('../../assets/themes/tabletop/cards/' + r + '.webp', import.meta.url).href, alt: '', draggable: 'false' }),
      pxIcon(r, 32)),
    rate && h('span', { class: 'trade-rate' }, rate + ':1'));
  }));
}

function tradeModal(st, v) {
  const d = ui.draft;
  const bank = d.tab === 'bank';
  const { body, submit } = bank ? bankTradeForm(st, v, d) : playerTradeForm(st, v, d);
  const tabbed = !d.tradeId && !d.bankOnly;
  return h('div', { class: 'trade-panel market' },
    h('div', { class: 'trade-header' },
      h('h2', { class: tabbed ? 'trade-sr' : '' }, d.tradeId ? t('Counteroffer') + ' · ' + st.players[st.trade.from].name : d.bankOnly ? t('Bank') : t('Trade')),
      tabbed && h('div', { class: 'trade-tabs', role: 'group', 'aria-label': t('Trade') },
        [['players', t('Players')], ['bank', t('Bank')]].map(([id, label]) => h('button', {
          class: 'btn sm', 'data-tab': id, 'data-focus': id, 'aria-pressed': String(d.tab === id),
          onclick: e => {
            if (d.tab === id) return;
            d.tab = id;
            e.currentTarget.closest('.trade-panel').querySelector('.trade-body').scrollTop = 0;
            renderModal(App.state);
          },
        }, h('span', null, controlIcon(id === 'bank' ? 'bank' : 'people'), label))))),
    h('div', { class: 'trade-body', 'data-keep-scroll': d.tab }, body),
    !bank && handControls(st, v, d.give, d.get),
    h('div', { class: 'trade-footer' },
      h('button', { class: 'btn trade-back', 'aria-label': t('Back'), title: t('Back'), onclick: closeModal },
        controlIcon('back'), h('span', null, t('Back'))),
      clearGoods(bank ? !d.bankGet : !G.handSize(d.give) && !G.handSize(d.get), () => {
        if (bank) d.bankGive = d.bankGet = null;
        else { d.give = G.zeroRes(); d.get = G.zeroRes(); }
      }), submit));
}

function bankTradeForm(st, v, d) {
  const p = st.players[v];
  const otherSeats = !App.isOnline() && st.current === v
    ? localHumans(st).filter(pid => pid !== v && G.canBankTrade(st, pid)) : [];
  const ratio = r => G.tradeRatio(st, v, r);
  const paymentOptions = RES.filter(r => p.res[r] >= ratio(r)).sort((a, b) => ratio(a) - ratio(b));
  const costs = get => st.bank[get] > 0 ? paymentOptions.filter(r => r !== get) : [];
  const canTrade = RES.some(get => costs(get).length);
  const choices = costs(d.bankGet);
  const hint = beginnerMode && bankTip(st, v, d.bankGive, d.bankGet);
  const give = t('You give');
  const get = t('You get');
  return {
    body: [
      hint ? h('div', { class: 'trade-hint bank-tip' + (hint.warning ? ' trade-shortfall' : ''), role: 'status' }, hint.text) :
        h('h3', { class: 'bank-title' }, t('Choose one from the bank')),
      requestCards(r => {
        const options = costs(r);
        return {
          selected: d.bankGet === r, rate: ratio(r), disabled: !options.length,
          caption: t('bank {n}', { n: bankCount(st, r) }) + ' · ' + give + ' ' + ratio(r) + ' ' + t(TILE_INFO[r].name) + ' : 1',
          choose: () => { d.bankGet = r; d.bankGive = options[0]; },
        };
      }),
      !canTrade && !hint?.warning && h('div', { class: 'trade-hint trade-shortfall', role: 'status' },
        paymentOptions.length ? t("The bank doesn't have enough.") : t('Not enough resources for a bank trade.')),
      choices.length > 0 && h('div', { class: 'bank-terms' },
        h('div', { class: 'trade-payments', role: 'group', 'aria-label': give },
          choices.map(r => h('button', { class: 'btn trade-payment', 'data-resource': r, 'data-focus': 'pay-' + r,
            'aria-label': give + ' ' + ratio(r) + ' ' + t(TILE_INFO[r].name), 'aria-pressed': String(d.bankGive === r),
            onclick: () => { d.bankGive = r; renderModal(App.state); } }, ratio(r), pxIcon(r, 23)))),
        controlIcon('finish'),
        h('span', { class: 'bank-order', role: 'img', 'aria-label': get + ' 1 ' + t(TILE_INFO[d.bankGet].name) }, '1', pxIcon(d.bankGet, 23))),
      otherSeats.length ? h('details', { class: 'trade-recipients' },
        h('summary', null, t('Bank trades outside your turn')),
        h('div', { class: 'chips' }, otherSeats.map(pid => h('button', {
          class: 'chip', onclick: () => passBank(pid),
        }, st.players[pid].name)))) : null,
    ],
    submit: h('button', {
      class: 'btn primary', disabled: !choices.includes(d.bankGive),
      onclick: () => {
        if (App.dispatch({ type: 'bankTrade', pid: v, turn: st.turn, give: d.bankGive, get: d.bankGet })) closeModal();
      },
    }, t('Exchange')),
  };
}

function playerTradeForm(st, v, d) {
  const p = st.players[v];
  const others = st.players.filter(o => o.id !== v && !o.retired);
  const sides = d.tradeId ? !G.openEnded(d) : G.handSize(d.give) + G.handSize(d.get) > 0;
  const changed = !d.tradeId || RES.some(r => d.give[r] !== (st.trade.get[r] || 0) || d.get[r] !== (st.trade.give[r] || 0));
  const to = others.filter(o => d.to.includes(o.id)).map(o => o.id);
  const valid = sides && changed && to.length && G.canAfford(p.res, d.give) && !RES.some(r => d.give[r] && d.get[r]);
  const maxStock = G.resourceStock(st.players);
  const tray = (label, resources, side) => h('div', { class: 'terms-tray ' + side }, h('h3', null, label),
    G.handSize(resources) ? selectedGoods(resources, label) : h('span', { class: 'empty-tray' },
      side === 'give' ? t('Tap your hand') : controlIcon('plus')));
  return {
    body: [
      requestCards(r => ({
        selected: d.get[r], disabled: d.give[r] > 0 || d.get[r] >= maxStock,
        choose: () => { d.get[r]++; },
      })),
      h('div', { class: 'trade-trays' }, tray(t('You give'), d.give, 'give'), controlIcon('finish'), tray(t('You get'), d.get, 'get')),
      d.tradeId && G.openEnded(d) ? h('div', { class: 'trade-hint' }, t('The offer must give and ask for something.')) :
        !d.tradeId && sides && G.openEnded(d) ? h('div', { class: 'trade-hint' }, t('Leave one side blank to invite counteroffers.')) : null,
      !d.tradeId && others.length > 1 && h('details', { class: 'trade-recipients', open: d.showRecipients,
        ontoggle: e => { d.showRecipients = e.currentTarget.open; } },
        h('summary', { 'aria-label': t('Offer to') + ' ' + to.length + '/' + others.length }, t('Offer to'),
          h('span', { class: 'trade-recipient-total' }, to.length + '/' + others.length)),
        h('div', { class: 'chips' }, others.map(o => h('button', {
          class: 'chip', 'data-focus': 'recipient-' + o.id, 'aria-pressed': String(d.to.includes(o.id)),
          onclick: () => { d.to = d.to.includes(o.id) ? d.to.filter(x => x !== o.id) : [...d.to, o.id]; renderModal(App.state); },
        }, h('span', { class: 'trade-recipient-check', 'aria-hidden': 'true' }, '✓'),
        o.name)))),
    ],
    submit: h('button', {
      class: 'btn primary', disabled: !valid,
      onclick: () => {
        const action = d.tradeId ? { type: 'counterTrade', tradeId: d.tradeId } : { type: 'proposeTrade', to };
        if (App.dispatch({ ...action, pid: v, give: d.give, get: d.get }) && ui.draft === d) closeModal();
      },
    }, d.tradeId ? t('Counteroffer') : t('Send offer')),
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

function tradeLine(player, terms) {
  const cards = resources => h('span', { class: 'res-inline' }, resLine(resources) || '?');
  return h('div', { class: 'line' }, h('span', { class: 'turn-dot', style: { background: ui.colors[player.id] } }),
    ...slots(t('{name} gives {give} and asks for {get}'), {
      name: player.name, give: cards(terms.give), get: cards(terms.get),
    }));
}

function offerPanel(st, v, locked) {
  const tr = G.tradeFor(st.trade, v);
  if (!tr || locked || st.phase !== 'main') return null;
  const panel = h('div', { class: 'offer', 'data-trade': tr.id }, tradeLine(st.players[tr.from], tr));
  const send = (type, fields = {}) => App.dispatch({ type, pid: v, tradeId: tr.id, ...fields });
  const resp = h('div', { class: 'resp', 'data-seat': v });
  if (tr.from === v) {
    resp.append(h('button', { class: 'btn sm ghost', onclick: () => send('cancelTrade') }, t('Cancel offer')));
    for (const pid of tr.to) {
      const player = st.players[pid];
      const answer = tr.responses[pid], counter = tr.counters?.[pid];
      if (answer === 'accept' || counter) {
        const afford = G.canAfford(st.players[v].res, counter ? counter.get : tr.give);
        const confirm = h('button', {
          class: 'btn sm primary', 'data-seat': pid, 'data-counter': counter?.id,
          disabled: !afford, title: !afford ? t("You don't have what they're asking for") : '',
          onclick: () => send('confirmTrade', counter ? { with: pid, counterId: counter.id } : { with: pid }),
        }, t('Trade with {name}', { name: player.name }));
        resp.append(counter ? h('div', { class: 'trade-response' }, tradeLine(player, counter), confirm) : confirm);
      } else {
        resp.append(h('span', { class: 'tag' + (answer === 'reject' ? ' no' : '') }, player.name, answer === 'reject' ? ' ✗' : ' …'));
      }
    }
  } else {
    const answer = tr.responses[v], counter = tr.counters?.[v];
    const reject = () => send('respondTrade', { accept: false, counterId: counter?.id });
    if (answer === 'accept' || counter) {
      if (counter) resp.append(tradeLine(st.players[v], counter));
      else resp.append(h('span', { class: 'tag ok' }, t('Offer accepted')));
      resp.append(h('button', { class: 'btn sm ghost', 'data-counter': counter?.id, onclick: reject }, t('Withdraw')));
    } else {
      const can = G.canAfford(st.players[v].res, tr.get);
      if (!G.openEnded(tr)) {
        resp.append(h('button', {
          class: 'btn sm green', disabled: !can, title: can ? '' : t("You don't have what they're asking for"),
          onclick: () => send('respondTrade', { accept: true }),
        }, t('✓ Accept')));
      }
      resp.append(h('button', { class: 'btn sm', onclick: () => openTrade(v, tr) }, t('Counteroffer')));
      if (answer === 'reject') resp.append(h('span', { class: 'tag no' }, t('Offer declined')));
      else resp.append(h('button', { class: 'btn sm', onclick: reject }, t('✗ No')));
    }
  }
  panel.append(resp);
  return panel;
}

// ---------------- modals ----------------
let modalSeq = 0;
function openModal(fn) {
  hideTip();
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
  let dialog = box.firstElementChild;
  // A modal dialog escapes its parent's inert state. Freeze any open editor
  // immediately, but keep the draft and DOM intact across a brief reconnect.
  const showReconnect = ui.reconnect(App.net);
  const quiet = !!App.net?.reconnecting && !showReconnect;
  if (dialog) dialog.inert = quiet;
  if (quiet) return;
  const m = !st || (locked && !st.paused) ? null : modalContent(st, v);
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
  const market = m.body.classList.contains('market');
  const focusedKey = market && document.activeElement?.dataset.focus;
  const changed = sync(content, m.body);
  if (market && dialog.open) alignMarket(dialog);
  if (changed && st.discardClock) syncDiscardCountdown();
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
    if (market) {
      alignMarket(dialog);
      watchMarket(dialog);
    }
    return;
  }
  if (!firstOpen && focusIndex < 0 && dialog.contains(document.activeElement)) return;
  if (market) {
    const target = focusedKey && [...content.querySelectorAll('[data-focus]')].find(el => el.dataset.focus === focusedKey);
    (target && !target.disabled ? target : heading || dialog).focus({ preventScroll: true });
    return;
  }
  const focus = content.querySelectorAll(modalControls)[focusIndex];
  (focus && !focus.disabled ? focus : content.querySelector('button:enabled, input:enabled, select:enabled')
    || heading || dialog).focus({ preventScroll: true });
}

function pauseButton(iconOnly = false) {
  if ((!iconOnly && !App.canManage()) || App.state?.phase === 'gameOver') return null;
  return h('button', {
    class: 'btn sm ghost pause-game', 'aria-label': t('Pause game'), title: t('Pause game'),
    onclick: e => {
      e.stopPropagation();
      ui.modal = null;
      App.setPaused(true);
    },
  }, h('span', { class: 'pause-symbol', 'aria-hidden': 'true' }), iconOnly ? null : t('Pause game'));
}

function roomButton() {
  if (!App.isOnline()) return null;
  if (!App.canManage()) return h('button', { class: 'btn ghost', onclick: () => App.leaveGame() }, t('Leave room'));
  const room = App.net;
  return h('button', { class: 'btn return-to-lobby', onclick: () => {
    if (App.state?.phase !== 'gameOver' && !confirm(t('End this game? Everyone will stay in the room to set up the next one.'))) return;
    room.returnToLobby();
  } }, t('Return to lobby'));
}

function matchTimers() {
  const disabled = !App.canManage() || App.state.phase === 'gameOver';
  return [
    turnTimerSlider(App.turnTimerSeconds(), seconds => App.setTurnTimerSeconds(seconds), { disabled }),
    App.discardTimerSupported()
      ? discardTimerSlider(discardTimerSeconds(App.state.config), seconds => App.setDiscardTimerSeconds(seconds), { disabled })
      : null,
  ];
}

function pauseModal() {
  const guest = !App.canManage();
  return { kind: 'paused', center: true, body: h('div', null,
    h('h2', null, t('Game paused')),
    guest ? h('p', null, t('Waiting for the host to resume.'))
      : matchTimers(),
    h('div', { class: 'row', style: { justifyContent: 'center' } },
      !guest ? h('button', { class: 'btn primary', onclick: () => App.setPaused(false) }, controlIcon('play'), t('Resume game')) : null,
      roomButton(),
      !guest ? h('button', { class: 'btn ghost', onclick: () => App.leaveGame({ save: true }) },
        App.net?.server ? t('Leave room') : App.state.demo ? t('Exit to menu') : t('💾 Save and exit to menu')) : null)) };
}

function modalContent(st, v) {
  if (st.paused && !App.net?.reconnecting) return pauseModal();
  // online: reconnecting / table vote about a disconnected player
  if (App.isOnline()) {
    const net = App.net;
    if (net.reconnecting)
      return { kind: 'reconnect', center: true, body: h('div', null,
        h('h2', { class: 'jit' }, t('📡 Reconnecting...')),
        h('p', null, net.server ? t('Reconnecting to the room…') : t('Lost the signal with the host. Your seat is waiting: still trying to get back into the room.')),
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
          opt('wait', t('⏳ Wait'), ''), opt('bot', t('🤖 Let a bot play'), 'green'), opt('remove', t('🚪 Remove them'), 'pink')), roomButton()) };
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
    setTimeout(() => ui === u && !ui.modal && openGameOver(App.state), 520);
  }
  if (!ui.modal) return null;
  const content = ui.modal(st);
  if (!content) return null;
  return { kind: 'm' + ui.modalId, closable: true, body: content };
}

function discardModal(st, v) {
  const need = st.pendingDiscards[v];
  const d = ui.discard.res;
  const n = G.handSize(d);
  return h('div', { class: 'discard-panel market' },
    h('div', { class: 'trade-header discard-heading' },
      h('h2', null, t('Discard') + ' ' + need),
      st.discardClock ? h('span', { class: 'discard-countdown', role: 'timer', 'aria-label': t('Discard timer') }) : null,
      App.canManage() ? pauseButton(true) : roomButton()),
    h('div', { class: 'trade-body', 'data-keep-scroll': 'discard' },
      beginnerMode && h('div', { class: 'trade-hint beginner-tip', role: 'status' }, sevenTip(st)),
      h('div', { class: 'discard-tracker' }, t('Tap cards to set them aside.'), h('strong', { role: 'status' }, n + ' / ' + need)),
      h('progress', { value: n, max: need, 'aria-label': t('Discard') }),
      n ? selectedGoods(d, t('Discard')) : h('span', { class: 'empty-tray' }, t('Tap your hand'))),
    handControls(st, v, d),
    h('div', { class: 'trade-footer' },
      clearGoods(n === 0, () => { ui.discard.res = G.zeroRes(); }),
      h('button', { class: 'btn primary', disabled: n !== need || !G.canAfford(st.players[v].res, d),
        onclick: () => App.dispatch({ type: 'discard', pid: v, res: { ...d } }) },
      n === need ? t('Discard') : t('Discard') + ' · ' + (need - n))));
}

function victoryBanner(st, winner) {
  // Stable markup keeps the dialog from replaying on network presence updates.
  const flecks = Array.from({ length: 34 }, (_, i) => h('i', { style: {
    '--flight': (i % 2 ? 1 : -1) * (40 + i * 71 % 176) + 'px',
    '--lift': -(36 + i * 43 % 63) + 'px',
    '--delay': (140 + i * 41 % 400) + 'ms',
    '--spin': (i % 2 ? 1 : -1) * (180 + i * 73 % 400) + 'deg',
  } }));
  return h('div', { class: 'winner-hero', style: { '--ribbon': ui.colors[winner.id] } },
    h('div', { class: 'prize', 'aria-hidden': 'true' }, flecks,
      h('div', { class: 'cup', html: `<svg viewBox="0 0 100 94" width="96" height="90">
        <defs><linearGradient id="gold-cup"><stop stop-color="#c57619"/><stop offset=".34" stop-color="#ffe595"/>
          <stop offset=".57" stop-color="#ffc24a"/><stop offset=".82" stop-color="#d48218"/><stop offset="1" stop-color="#ffdc7e"/></linearGradient></defs>
        <g stroke="#81471e" stroke-width="2.6" stroke-linejoin="round" fill="url(#gold-cup)">
          <path d="M27 17H6Q6 48 36 49L33 42Q16 40 14 24H25M73 17H94Q94 48 64 49L67 42Q84 40 86 24H75"/>
          <path d="M45 52Q50 74 32 75V80H68V75Q50 74 55 52"/>
          <path d="M21 10H79Q78 58 50 60Q22 58 21 10Z"/><rect x="18" y="6" width="64" height="8" rx="4"/>
          <rect x="29" y="79" width="42" height="9" rx="2" fill="#754329"/><path d="M39 81H61V86H39Z" stroke="none"/>
          <path d="M50 20L54 29L65 30L57 37L59 48L50 42L41 48L43 37L35 30L46 29Z" fill="#fff1b8" stroke-width="1.6"/>
        </g></svg>` })),
    h('h2', null, winner.flag ? flagImg(winner.flag, 21) : null, t('{name} wins!', { name: winner.name })),
    h('p', null, t('In {rounds} rounds ({turns} turns).', { rounds: st.round, turns: st.turn })));
}

export function openGameOver(st) {
  if (!st || st.phase !== 'gameOver' || st.winner == null) return;
  const ranking = [...st.players].sort((a, b) => G.victoryPoints(st, b.id) - G.victoryPoints(st, a.id));
  const w = st.players[st.winner];
  const maxRoll = Math.max(1, ...st.stats.rolls);
  openModal(() => h('div', null,
    victoryBanner(st, w),
    h('div', { class: 'score-scroll', role: 'region', tabindex: 0, 'aria-label': t('VP') }, h('table', { class: 'score-table' },
      h('tr', null, [t('Player'), t('VP'), '🏠', '🏰', '🏆🃏', '⚔️', '🛣️', t('Stolen'), t('Gained')].map(x => h('th', null, x))),
      ranking.map(p => {
        const bs = Object.values(st.buildings).filter(b => b.owner === p.id);
        return h('tr', null,
          h('td', null, h('b', { class: 'pname', style: { '--pc': ui.colors[p.id] } }, p.name)),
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
      roomButton() || h('button', { class: 'btn', onclick: () => { closeModal(); App.leaveGame(); } }, t('🏠 Menu')),
      App.canManage() ? h('button', { class: 'btn primary', onclick: () => { closeModal(); App.rematch(); } }, t('🔁 Rematch')) : null)));
}

function openMenu() {
  openModal(() => h('div', null,
    h('div', { class: 'account-head' }, h('h2', null, t('Menu')),
      h('button', { class: 'btn ghost', onclick: closeModal }, t('Close'))),
    h('div', { class: 'settings-options' },
      h('div', { class: 'match-tools' },
        h('button', { class: 'btn top-log', onclick: () => { closeModal(); showLog(); } }, controlIcon('log'), t('Game log')),
        h('button', { class: 'btn top-building-costs', onclick: showBuildingCosts }, controlIcon('build'), t('Building Costs'))),
      pauseButton(),
      h('div', { class: 'section-label' }, t('Settings')),
      boardDisplayControls(resetLogLayout),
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
      matchTimers(),
      h('button', { class: 'btn', onclick: () => { closeModal(); showAppearance(); } }, t('Appearance')),
      h('button', { class: 'btn', onclick: () => { closeModal(); showHelp(); } }, controlIcon('help'), t('How to play')),
      h('button', { class: 'btn', onclick: personalSettings }, controlIcon('settings'), t('Account'), ' · ', t('Sound effects')),
      !App.isClient() ? h('div', null, h('div', { class: 'section-label' }, t('Bot speed')), speedControl()) : null,
      App.net?.role === 'host' ? h('label', { class: 'mix-toggle' }, t('Allow spectators'),
        h('input', { type: 'checkbox', checked: App.net.allowSpectators, onchange: e => App.net.setSpectators(e.target.checked) })) : null,
      App.net?.meta?.spectators?.length ? h('p', null, t('Spectators'), ' · ', App.net.meta.spectators.join(', ')) : null,
      h('div', { class: 'section-label' }, t('Game')),
      App.net?.role === 'host' ? roomButton() : null,
      !App.isClient() ? h('div', { class: 'pill' }, t('Seed: {seed}', { seed: App.state.config.seed })) : null,
      App.canManage() && (!App.net?.server || App.state.phase === 'gameOver') ? h('button', { class: 'btn', onclick: () => { closeModal(); App.rematch(); } }, t('🔁 New game with the same settings')) : null,
      App.saveFailed && !App.isClient() ? h('p', { role: 'alert' }, t('This browser could not save the match.')) : null,
      h('button', { class: 'btn pink', onclick: () => {
        if (App.leaveGame({ save: true })) return;
        renderSaveStatus();
        renderModal(App.state);
      } }, App.isClient() ? t('🚪 Leave the room') : App.state.demo || App.state.phase === 'gameOver' ? t('Exit to menu') : t('💾 Save and exit to menu')),
      App.saveFailed && !App.isClient() ? h('button', { class: 'btn ghost', onclick: () => App.leaveGame() }, t('Leave without saving')) : null)));
}
