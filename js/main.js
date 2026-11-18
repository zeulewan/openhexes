import { App, APP_NAME, SAVE_KEY } from './app.js';
import { h, storage, toast } from './ui/dom.js';
import { lobbyScreen } from './ui/lobby.js';
import { gameScreen } from './ui/gameView.js';
import { BoardView } from './ui/boardView.js';
import { applySavedTheme, showAppearance } from './ui/themes.js';
import { controlIcon } from './ui/controlIcons.js';
import { createGame } from './engine/game.js';
import { defaultConfig, PLAYER_COLORS, BOT_NAMES } from './engine/config.js';
import { editorScreen, decodeMap } from './ui/editor.js';
import { showHelp, creditLine } from './ui/help.js';
import { Net, HOST_SESSION, GUEST_SESSION } from './net.js';
import { openFlagEditor, flagImg, myKingdom, saveMyKingdom, patternFlag } from './ui/flag.js';
import { autoPixelize } from './ui/pixel.js';
import { t } from './i18n.js';
import { languagePicker } from './ui/languagePicker.js';

async function reopenRoom(btn) {
  btn.disabled = true;
  btn.textContent = t('⏳ Reopening the room (may take a few seconds)...');
  try {
    await Net.reopen();
    toast(t('🔁 Room reopened: your friends reconnect on their own'), 'good', 4000);
  } catch (e) {
    App.net = null;
    toast(t("Couldn't reopen: {msg}", { msg: e.message }), 'error', 5000);
    App.go('menu');
  }
}

async function backToRoom(sess) {
  toast(t('📡 Returning to room {code}...', { code: sess.code }));
  try {
    App.net = new Net();
    await App.net.join(sess.code, sess.name, myKingdom() || {});
  } catch (e) {
    App.net = null;
    toast('❌ ' + e.message, 'error', 5000);
  }
}

const myOrDefaultKingdom = () => myKingdom() || { name: storage('katanittes.name') || '', color: '#e53935', flag: patternFlag('#e53935', 1) };

// "Tu reino" on the main menu: name + banner are set before any game (local, host or join)
function kingdomPanel() {
  const box = h('div', { class: 'menu-kingdom' });
  const draw = () => {
    const k = myOrDefaultKingdom();
    const nameIn = h('input', { type: 'text', id: 'kingdom-name', placeholder: t('Your name'), value: k.name || '', maxlength: 16 });
    nameIn.addEventListener('input', () => {
      const n = nameIn.value.trim();
      storage('katanittes.name', n);
      saveMyKingdom({ ...myOrDefaultKingdom(), name: n });
    });
    const editLabel = t('Paint flag and castle color');
    box.replaceChildren(
      h('button', { class: 'btn mk-flag', type: 'button', title: editLabel, 'aria-label': editLabel, onclick: paint },
        flagImg(k.flag, 32), controlIcon('edit')),
      h('div', { class: 'mk-info' },
        h('label', { class: 'section-label', for: nameIn.id }, t('Your kingdom')),
        nameIn));
    function paint() {
      openFlagEditor({
        flag: k.flag, color: k.color, name: nameIn.value.trim(),
        onSave: ({ flag, color }) => {
          saveMyKingdom({ ...myOrDefaultKingdom(), name: nameIn.value.trim(), flag, color });
          draw();
          box.querySelector('.mk-flag').focus({ preventScroll: true });
        }
      });
    }
  };
  draw();
  return box;
}

function menuScreen(root) {
  const save = storage(SAVE_KEY);
  const fresh = (x, hours) => x && Date.now() - (x.at || 0) < hours * 3600e3;
  const hostSess = fresh(storage(HOST_SESSION), 24) ? storage(HOST_SESSION) : null;
  // both can exist (hosted yesterday, joined a friend today): offer both
  const guestSess = fresh(storage(GUEST_SESSION), 6) ? storage(GUEST_SESSION) : null;
  const preview = h('div', { class: 'menu-preview', 'aria-hidden': 'true' });
  root.append(h('main', { class: 'menu screen' },
    h('div', { class: 'menu-top' },
      h('span', { class: 'brand-mark', 'aria-hidden': 'true' }),
      h('div', { class: 'menu-top-actions' },
        h('button', { class: 'btn ghost', onclick: showAppearance }, controlIcon('appearance'), t('Appearance')),
        languagePicker(() => App.go('menu')))),
    h('div', { class: 'menu-layout' },
      h('div', { class: 'menu-content' },
        h('header', { class: 'logo' }, h('h1', { class: 't1' }, APP_NAME)),
        h('div', { class: 'menu-buttons' },
          save ? h('button', { class: 'btn green', onclick: () => App.resume() }, controlIcon('play'), t('Continue game (round {n})', { n: save.round || 0 })) : null,
          hostSess ? h('div', { class: 'menu-resume' },
            h('button', { class: 'btn green', onclick: e => reopenRoom(e.currentTarget) }, controlIcon('reopen'), t('Reopen room {code} (round {n})', { code: hostSess.code, n: hostSess.state.round })),
            h('button', { class: 'btn ghost', title: t('Close that room for good'), onclick: () => { storage(HOST_SESSION, null); App.go('menu'); } }, '×')) : null,
          guestSess ? h('button', { class: 'btn green', onclick: () => backToRoom(guestSess) }, controlIcon('globe'), t('Back to room {code}', { code: guestSess.code })) : null,
          h('button', { class: 'btn primary menu-play', onclick: () => App.go('online') }, controlIcon('globe'), t('Play online with friends')),
          h('button', { class: 'btn menu-play', onclick: () => App.go('lobby') }, controlIcon('play'), t('Play local (hotseat + bots)')),
          h('div', { class: 'menu-tools' },
            h('button', { class: 'btn ghost', onclick: () => App.go('editor') }, controlIcon('edit'), t('Map editor')),
            h('button', { class: 'btn ghost', onclick: quickBots }, controlIcon('eye'), t('Watch a bot game')),
            h('button', { class: 'btn ghost', onclick: showHelp }, controlIcon('help'), t('How to play')))),
        kingdomPanel(),
        h('footer', { class: 'menu-foot' }, creditLine())),
      preview)));

  const config = defaultConfig();
  config.seed = 1974;
  config.map.shape = 'classic';
  const board = new BoardView(preview, { interactive: false });
  board.render(createGame(config));
  App.onLeave = () => board.dispose();
}

function quickBots() {
  const c = defaultConfig();
  c.players = [0, 1, 2, 3].map(i => ({ name: BOT_NAMES[i], kind: 'bot', level: ['hard', 'normal', 'hard', 'easy'][i], color: PLAYER_COLORS[i] }));
  c.modes.events = true;
  c.map.shape = ['classic', 'star', 'ring', 'pangea'][Math.floor(Math.random() * 4)];
  App.setSpeed(250);
  App.startGame(c);
}

const RECENT_KEY = 'katanittes.recentRooms';
function rememberRoom(code) {
  const list = (storage(RECENT_KEY) || []).filter(r => r.code !== code);
  list.unshift({ code, at: Date.now() });
  storage(RECENT_KEY, list.slice(0, 4));
}

// "Jugar con amigos": identity, create a room or join one — and the guest's waiting room
function onlineScreen(root) {
  const params = new URLSearchParams(location.search);
  const inner = h('div', { class: 'hub-inner' });
  root.append(h('div', { class: 'online-hub screen' }, inner));
  const kingdom = myOrDefaultKingdom;
  let capacity = 4;
  let busy = false;

  const header = () => h('div', { class: 'hub-head' },
    h('button', { class: 'btn', onclick: () => { if (App.net) { App.net.close(); App.net = null; } App.go('menu'); } }, t('← Menu')),
    h('div', null, h('h2', { class: 'jit' }, t('🌐 Play with friends')), h('div', { class: 'hub-sub' }, t('Up to 8 kingdoms · no accounts · nothing to install'))));

  function draw() {
    App.onLobby = draw;
    const net = App.net;
    if (net && net.role === 'client' && net.lobby) return drawWaiting(net);
    const k = kingdom();
    const nameIn = h('input', { type: 'text', class: 'hub-name', placeholder: t('Your name'), value: k.name || storage('katanittes.name') || '', maxlength: 16 });
    const saveName = () => {
      const n = nameIn.value.trim();
      storage('katanittes.name', n);
      saveMyKingdom({ ...kingdom(), name: n });
      return n;
    };
    nameIn.addEventListener('change', saveName);

    // code as 5 PIN-like boxes
    const boxes = Array.from({ length: 5 }, (_, i) => {
      const b = h('input', { type: 'text', maxlength: 1, class: 'pin', inputmode: 'text', autocomplete: 'off', 'aria-label': t('Code letter {n}', { n: i + 1 }) });
      b.addEventListener('input', () => {
        b.value = b.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
        if (b.value && i < 4) boxes[i + 1].focus();
      });
      b.addEventListener('keydown', e => {
        if (e.key === 'Backspace' && !b.value && i > 0) boxes[i - 1].focus();
        if (e.key === 'Enter') join();
      });
      b.addEventListener('paste', e => {
        const t = (e.clipboardData.getData('text') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
        if (!t) return;
        e.preventDefault();
        [...t].forEach((c, j) => (boxes[j].value = c));
        boxes[Math.min(4, t.length)].focus();
      });
      return b;
    });
    const pre = (params.get('sala') || '').toUpperCase();
    [...pre.slice(0, 5)].forEach((c, j) => (boxes[j].value = c));
    const status = h('div', { class: 'hub-status' });
    const recent = (storage(RECENT_KEY) || []).filter(r => Date.now() - r.at < 7 * 864e5);

    async function host() {
      if (busy) return;
      const n = saveName() || t('Host');
      busy = true;
      status.textContent = t('⏳ Opening your room...');
      try {
        App.net = new Net();
        await App.net.host();
        const cfg = storage('katanittes.lastConfig');
        if (cfg && cfg.players) {
          cfg.players[0] = { ...cfg.players[0], name: n, kind: 'human', color: kingdom().color, flag: kingdom().flag };
          storage('katanittes.lastConfig', cfg);
        }
        App.go('lobby', { online: 'host', capacity });
      } catch (e) {
        App.net = null;
        status.textContent = '❌ ' + e.message;
      }
      busy = false;
    }

    async function join(codeArg) {
      if (busy) return;
      const n = saveName();
      const code = (codeArg || boxes.map(b => b.value).join('')).toUpperCase();
      if (!n) {
        nameIn.focus();
        return toast(t('Enter your name first'), 'error');
      }
      if (code.length < 5) return toast(t('The code has 5 letters'), 'error');
      busy = true;
      status.textContent = t('⏳ Looking for room {code}...', { code });
      try {
        App.net = new Net();
        await App.net.join(code, n, kingdom(), st => {
          if (st === 'waiting') {
            rememberRoom(code);
            status.textContent = t("✅ You're in!");
          }
          if (st === 'closed' && App.screen !== 'game') status.textContent = t('🔌 Connection closed.');
        });
      } catch (e) {
        App.net = null;
        status.textContent = '❌ ' + e.message;
      }
      busy = false;
    }

    const flagPole = h('div', { class: 'hub-flag' }, h('div', { class: 'pole' }), flagImg(k.flag, 72, 'flag-img wave'));
    inner.replaceChildren(header(),
      h('div', { class: 'hub-grid' },
        h('div', { class: 'card hub-card kingdom-card' },
          h('h3', null, t('🏰 Your kingdom')),
          h('div', { class: 'kingdom-hero' }, flagPole,
            h('div', { class: 'kingdom-info' },
              h('label', { class: 'section-label' }, t('Name')), nameIn,
              h('div', { class: 'castle-line' }, h('span', { class: 'swatch', style: { background: k.color } }), h('span', null, t('Your castle color'))))),
          h('button', { class: 'btn', onclick: () => openFlagEditor({ flag: k.flag, color: k.color, name: nameIn.value.trim(), onSave: ({ flag, color }) => { saveMyKingdom({ ...kingdom(), name: nameIn.value.trim(), flag, color }); draw(); } }) }, t('🎨 Paint flag and castle'))),
        h('div', { class: 'card hub-card create-card' },
          h('h3', null, t('👑 Create room')),
          h('p', null, t('You pick the map and modes. Your browser acts as the server: keep it open while you play.')),
          h('div', { class: 'section-label' }, t('How many players?')),
          h('div', { class: 'cap-row' }, [2, 3, 4, 5, 6, 7, 8].map(n => h('button', { class: 'cap' + (n === capacity ? ' on' : ''), onclick: () => { capacity = n; draw(); } }, n))),
          h('div', { class: 'cap-people' }, Array.from({ length: capacity }, (_, i) => h('span', { class: i === 0 ? 'me' : '' }, i === 0 ? '👑' : '🧑'))),
          h('button', { class: 'btn primary big', onclick: host }, t('✨ Create room'))),
        h('div', { class: 'card hub-card join-card' },
          h('h3', null, t('🚪 Join')),
          h('p', null, t('Ask the host for the 5-letter code (or join with their link).')),
          h('div', { class: 'pins' }, boxes),
          h('button', { class: 'btn pink big', onclick: () => join() }, t('🚀 Enter')),
          recent.length ? h('div', null, h('div', { class: 'section-label' }, t('Recent rooms')), h('div', { class: 'chips' }, recent.map(r => h('button', { class: 'chip', onclick: () => join(r.code) }, '↩ ' + r.code)))) : null)),
      status,
      h('div', { class: 'hub-tips' },
        h('span', null, t('📡 Direct browser-to-browser connection')),
        h('span', null, t('🔁 If your signal drops, you get your seat back')),
        h('span', null, t('🗳️ If someone leaves, the table votes'))));
    if (pre && !boxes[4].value) boxes[pre.length] && boxes[pre.length].focus();
  }

  function drawWaiting(net) {
    const L = net.lobby;
    const seats = [{ ...L.host, host: true }, ...L.players];
    const me = storage('katanittes.name');
    inner.replaceChildren(header(),
      h('div', { class: 'card hub-card waiting-card' },
        h('h3', null, t('🏰 Room '), h('span', { class: 'room-code inline' }, L.code || net.code), h('span', { class: 'room-state ' + (L.open ? 'on' : 'off') }, L.open ? t('open') : t('closed'))),
        h('p', { class: 'waiting-msg jit' }, t('⏳ Waiting for the host to start the game...')),
        h('div', { class: 'section-label' }, t('Kingdoms in the room {n} / {max}', { n: seats.length, max: L.capacity })),
        h('div', { class: 'seat-grid' },
          seats.map(p => h('div', { class: 'seat' + (p.host ? ' host' : '') + (p.name === me ? ' me' : '') },
            h('div', { class: 'hub-flag small' }, h('div', { class: 'pole' }), flagImg(p.flag, 40, 'flag-img wave')),
            h('b', null, p.name), h('small', null, p.host ? t('👑 host') : p.name === me ? t('you') : t('ready')))),
          Array.from({ length: Math.max(0, L.capacity - seats.length) }, () => h('div', { class: 'seat empty' }, h('div', { class: 'seat-q' }, '?'), h('small', null, t('free'))))),
        h('div', { class: 'row' }, h('button', { class: 'btn ghost', onclick: () => { net.close(); App.net = null; storage(GUEST_SESSION, null); App.go('online'); } }, t('🚪 Leave the room')))));
  }

  App.onLeave = () => {
    App.onLobby = null;
  };
  draw();
}

applySavedTheme();
autoPixelize(document.body);
App.screens = { menu: menuScreen, lobby: lobbyScreen, game: gameScreen, editor: editorScreen, online: onlineScreen };

// shared map link: ?mapa=<code>
const params = new URLSearchParams(location.search);
if (params.get('mapa')) {
  try {
    App.go('editor', decodeMap(params.get('mapa')));
  } catch {
    App.go('menu');
  }
} else if (params.get('sala')) App.go('online');
else App.go('menu');
