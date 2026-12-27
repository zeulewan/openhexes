import { personalSettings, initializeAccount } from './ui/personal.js';
import { applyPalette, castleColor } from './ui/palette.js';
import { App, APP_NAME, SAVE_KEY } from './app.js';
import { h, storage, toast } from './ui/dom.js';
import { lobbyScreen } from './ui/lobby.js';
import { lobbyRows } from './lobbyOptions.js';
import { gameScreen } from './ui/gameView.js';
import { BoardView } from './ui/boardView.js';
import { applySavedTheme, showAppearance } from './ui/themes.js';
import { controlIcon } from './ui/controlIcons.js';
import { previewMatch } from './ui/previewMatch.js';
import { defaultConfig, PLAYER_COLORS, BOT_NAMES } from './engine/config.js';
import { editorScreen, decodeMap } from './ui/editor.js';
import { showHelp, creditLine } from './ui/help.js';
import { HOST_SESSION, GUEST_SESSION, recentSession } from './net.js';
import { createRoomNet, recentRoom, reopenRoom } from './roomClient.js';
import { openFlagEditor, flagImg, myKingdom, saveMyKingdom, patternFlag } from './ui/flag.js';
import { autoPixelize } from './ui/pixel.js';
import { lang, t } from './i18n.js';
import { languagePicker } from './ui/languagePicker.js';

async function reopenLegacyRoom(btn) {
  btn.disabled = true;
  btn.textContent = t('⏳ Reopening the room (may take a few seconds)...');
  try {
    await reopenRoom();
    toast(t('🔁 Room reopened: your friends reconnect on their own'), 'good', 4000);
  } catch (e) {
    App.net = null;
    toast(t("Couldn't reopen: {msg}", { msg: e.message }), 'error', 5000);
    App.go('menu');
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
  box.addEventListener('profile-loaded', draw);
  return box;
}

// Switch labels with CSS so rotation never has to rebuild a form or its draft.
function menuLabel(wide, ...phone) {
  return [h('span', { class: 'menu-wide' }, wide), h('span', { class: 'menu-phone' }, phone)];
}

function playButton(online) {
  const title = online ? t('Play online with friends') : t('Play locally');
  return h('button', { class: 'btn menu-play' + (online ? ' primary' : ''), onclick: () => App.go(online ? 'online' : 'lobby') },
    menuLabel([controlIcon(online ? 'globe' : 'play'), online ? title : t('Play local (hotseat + bots)')],
      h('span', { class: 'play-symbol' }, controlIcon(online ? 'players' : 'dice')),
      h('span', null, title, h('small', null, online ? t('Room code') : t('People and bots'))),
      controlIcon('next')));
}

function menuScreen(root) {
  const save = storage(SAVE_KEY);
  const hostSess = recentSession(HOST_SESSION);
  const guestSess = recentSession(GUEST_SESSION);
  const serverSess = recentRoom();
  const preview = h('div', { class: 'menu-preview', 'aria-hidden': 'true' });
  const language = languagePicker(() => App.go('menu'));
  language.querySelector('.lang-pick').append(h('span', { class: 'menu-phone', 'aria-hidden': 'true' }, lang.toUpperCase()));
  root.append(h('main', { class: 'menu screen' },
    h('div', { class: 'menu-top' },
      h('span', { class: 'brand-mark', 'aria-hidden': 'true' }),
      h('div', { class: 'menu-top-actions' },
        h('button', { class: 'btn ghost', onclick: personalSettings }, controlIcon('settings'), menuLabel(t('Personal settings'), t('Settings'))),
        h('button', { class: 'btn ghost', title: t('Appearance'), 'aria-label': t('Appearance'), onclick: showAppearance },
          controlIcon('appearance'), h('span', { class: 'menu-wide' }, t('Appearance'))),
        language)),
    h('div', { class: 'menu-layout' },
      h('div', { class: 'menu-content' },
        h('header', { class: 'logo' }, h('h1', { class: 't1' }, APP_NAME)),
        h('div', { class: 'menu-buttons' },
          save ? h('button', { class: 'btn green', onclick: () => App.resume() }, controlIcon('play'), t('Continue game (round {n})', { n: save.round || 0 })) : null,
          serverSess ? h('button', { class: 'btn green', onclick: () => App.go('online', serverSess) }, controlIcon('globe'), t('Back to room {code}', { code: serverSess.code })) : null,
          hostSess ? h('div', { class: 'menu-resume' },
            h('button', { class: 'btn green', onclick: e => reopenLegacyRoom(e.currentTarget) }, controlIcon('reopen'), t('Reopen room {code} (round {n})', { code: hostSess.code, n: hostSess.state.round })),
            h('button', { class: 'btn ghost', title: t('Close that room for good'), onclick: () => { storage(HOST_SESSION, null); App.go('menu'); } }, '×')) : null,
          guestSess ? h('button', { class: 'btn green', onclick: () => App.go('online', guestSess) }, controlIcon('globe'), t('Back to room {code}', { code: guestSess.code })) : null,
          playButton(true), playButton(false),
          h('div', { class: 'menu-tools' },
            h('button', { class: 'btn ghost', onclick: () => App.go('editor') }, controlIcon('edit'), t('Map editor')),
            h('button', { class: 'btn ghost', onclick: quickBots }, controlIcon('eye'), t('Watch a bot game')),
            h('button', { class: 'btn ghost', onclick: showHelp }, controlIcon('help'), t('How to play')))),
        kingdomPanel(),
        !document.documentElement.hasAttribute('data-android-app') && h('div', { class: 'menu-downloads' },
          h('a', { href: 'https://apps.apple.com/app/openhexes/id6848298653', target: '_blank', rel: 'noopener' },
            controlIcon('phone'), 'App Store'),
          h('a', { href: '/downloads/OpenHexes.apk', download: 'OpenHexes.apk' },
            controlIcon('download'), 'Android APK')),
        h('footer', { class: 'menu-foot' }, creditLine())),
      preview)));

  const board = new BoardView(preview, { interactive: false });
  const sample = previewMatch();
  const compact = matchMedia('(orientation: portrait) and (max-width: 620px)');
  // Exclude the hidden harbors from the phone camera bounds, including after rotation.
  const landOnly = { ...sample, board: { ...sample.board, ports: [] } };
  const renderPreview = () => board.render(compact.matches ? landOnly : sample);
  renderPreview();
  compact.addEventListener('change', renderPreview);
  App.onLeave = () => {
    compact.removeEventListener('change', renderPreview);
    board.dispose();
  };
}

function quickBots() {
  const c = defaultConfig();
  c.players = [0, 1, 2, 3].map(i => ({ name: BOT_NAMES[i], kind: 'bot', level: ['hard', 'normal', 'hard', 'easy'][i], color: PLAYER_COLORS[i] }));
  c.modes.events = true;
  c.map.shape = ['classic', 'star', 'ring', 'pangea'][Math.floor(Math.random() * 4)];
  App.startGame(c, { demo: true });
}

const RECENT_KEY = 'katanittes.recentRooms';
function rememberRoom(code) {
  const list = (storage(RECENT_KEY) || []).filter(r => r.code !== code);
  list.unshift({ code, at: Date.now() });
  storage(RECENT_KEY, list.slice(0, 4));
}

// "Jugar con amigos": identity, create a room or join one — and the guest's waiting room
function onlineScreen(root, returning) {
  const params = new URLSearchParams(location.search);
  const inner = h('div', { class: 'hub-inner' });
  root.append(h('main', { class: 'online-hub screen' }, inner));
  const kingdom = myOrDefaultKingdom;
  let capacity = 4;
  const codeCharacters = value => value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 6);
  const draft = [...codeCharacters(returning?.code || params.get('sala') || '')];
  let busy = false;

  const header = () => h('div', { class: 'hub-head' },
    h('button', { 'data-back': true, class: 'btn', onclick: () => { if (App.net) { App.net.close(); App.net = null; } App.go('menu'); } }, menuLabel(t('← Menu'), t('Close'))),
    h('div', null, h('h1', { class: 'jit' }, menuLabel(t('🌐 Play with friends'), t('Play online with friends'))), h('div', { class: 'hub-sub' }, t('Up to 8 kingdoms · accounts optional · nothing to install'))));

  function draw() {
    App.onLobby = draw;
    const net = App.net;
    if (net && net.role === 'client' && net.lobby) return drawWaiting(net);
    const k = kingdom();
    const nameIn = h('input', { type: 'text', id: 'online-name', class: 'hub-name', placeholder: t('Your name'), value: returning?.name || k.name || storage('katanittes.name') || '', maxlength: 16 });
    const saveName = () => {
      const n = nameIn.value.trim();
      storage('katanittes.name', n);
      saveMyKingdom({ ...kingdom(), name: n });
      return n;
    };
    nameIn.addEventListener('change', saveName);

    // New rooms have six characters. Old invitations still need only five.
    const boxes = Array.from({ length: 6 }, (_, i) => {
      const b = h('input', { type: 'text', maxlength: 1, value: draft[i] || '', class: 'pin', inputmode: 'text', autocomplete: 'off', 'aria-label': t('Code letter {n}', { n: i + 1 }) });
      b.addEventListener('focus', () => b.select());
      b.addEventListener('input', () => {
        draft[i] = b.value = codeCharacters(b.value);
        if (b.value && i < boxes.length - 1) boxes[i + 1].focus();
      });
      b.addEventListener('keydown', e => {
        if (e.key === 'Backspace' && !b.value && i > 0) boxes[i - 1].focus();
        if (e.key === 'Enter') join();
      });
      b.addEventListener('paste', e => {
        e.preventDefault();
        const raw = e.clipboardData.getData('text').trim();
        const invite = raw.match(/[?&]sala=([^&#]+)/i);
        const code = codeCharacters(invite ? invite[1] : raw);
        if (!code) return;
        const start = code.length >= 5 ? 0 : i;
        for (let j = start; j < boxes.length; j++) draft[j] = boxes[j].value = code[j - start] || '';
        boxes[Math.min(boxes.length - 1, start + code.length)].focus();
      });
      return b;
    });
    const status = h('div', { class: 'hub-status', role: 'status' });
    const recent = (storage(RECENT_KEY) || []).filter(r => Date.now() - r.at < 7 * 864e5);

    async function host() {
      if (busy) return;
      const n = saveName() || t('Host');
      busy = true;
      status.textContent = t('⏳ Opening your room...');
      const room = App.net = createRoomNet();
      try {
        await room.host(undefined, { ...kingdom(), name: n });
        if (App.net !== room) return room.close();
        const cfg = storage('katanittes.lastConfig');
        if (cfg && cfg.players) {
          cfg.players[0] = { ...cfg.players[0], name: n, kind: 'human', color: kingdom().color, flag: kingdom().flag };
          storage('katanittes.lastConfig', cfg);
        }
        App.go('lobby', { online: 'host', capacity });
      } catch (e) {
        if (App.net !== room) return;
        App.net = null;
        status.textContent = '❌ ' + e.message;
      }
      busy = false;
    }

    async function join(codeArg, spectating = false, restoring = false) {
      if (busy) return;
      const n = restoring ? nameIn.value.trim() : saveName();
      const code = (codeArg || boxes.map(b => b.value).join('')).toUpperCase();
      if (!n) {
        nameIn.focus();
        return toast(t('Enter your name first'), 'error');
      }
      if (code.length < 5) return toast(t('Enter a 5- or 6-character room code.'), 'error');
      busy = true;
      status.textContent = t('⏳ Looking for room {code}...', { code });
      const room = App.net = createRoomNet(code);
      try {
        await room.join(code, n, { ...kingdom(), spectating }, st => {
          if (st === 'waiting') {
            rememberRoom(code);
            status.textContent = t("✅ You're in!");
          }
          if (st === 'closed' && App.screen !== 'game') status.textContent = t('🔌 Connection closed.');
        });
      } catch (e) {
        if (App.net !== room) return;
        App.net = null;
        status.textContent = '❌ ' + e.message;
      }
      busy = false;
    }

    const flagPole = h('div', { class: 'hub-flag' }, h('div', { class: 'pole' }), flagImg(k.flag, 72, 'flag-img wave'));
    inner.replaceChildren(header(),
      h('div', { class: 'hub-grid', 'data-invited': !!params.get('sala') },
        h('div', { class: 'card hub-card kingdom-card' },
          h('h2', null, t('🏰 Your kingdom')),
          h('div', { class: 'kingdom-hero' }, flagPole,
            h('div', { class: 'kingdom-info' },
              h('label', { class: 'section-label', for: nameIn.id }, t('Name')), nameIn,
              h('div', { class: 'castle-line' }, h('span', { class: 'swatch', style: { background: castleColor(k.color) } }), h('span', null, t('Your castle color'))))),
          h('button', { class: 'btn', 'aria-label': t('Paint flag and castle color'), onclick: () => openFlagEditor({ flag: k.flag, color: k.color, name: nameIn.value.trim(), onSave: ({ flag, color }) => { saveMyKingdom({ ...kingdom(), name: nameIn.value.trim(), flag, color }); draw(); } }) },
            menuLabel(t('🎨 Paint flag and castle'), flagImg(k.flag, 24), controlIcon('edit')))),
        h('div', { class: 'card hub-card create-card' },
          h('h2', null, menuLabel(t('👑 Create room'), t('Create room'))),
          h('p', null, t('You pick the map and rules. The game keeps running if you disconnect.')),
          h('div', { class: 'section-label' }, t('How many players?')),
          h('div', { class: 'cap-row' }, [2, 3, 4, 5, 6, 7, 8].map(n => h('button', { class: 'cap' + (n === capacity ? ' on' : ''), 'aria-pressed': String(n === capacity),
            onclick: () => { capacity = n; draw(); inner.querySelector('.cap.on').focus({ preventScroll: true }); } }, n))),
          h('div', { class: 'cap-people' }, Array.from({ length: capacity }, (_, i) => h('span', { class: i === 0 ? 'me' : '' }, i === 0 ? '👑' : '🧑'))),
          h('button', { class: 'btn primary big', onclick: host }, menuLabel(t('✨ Create room'), controlIcon('plus'), t('Create room')))),
        h('div', { class: 'card hub-card join-card' },
          h('h2', null, menuLabel(t('🚪 Join'), t('Room code'))),
          h('p', null, t('Enter the room code or paste an invitation link.')),
          h('div', { class: 'pins' }, boxes),
          h('button', { class: 'btn pink big', onclick: () => join() }, menuLabel(t('🚀 Enter'), controlIcon('finish'), t('Enter'))),
          h('button', { class: 'btn watch-room', onclick: () => join(undefined, true) }, menuLabel(t('Watch as spectator'), controlIcon('eye'), t('Watch as spectator'))),
          recent.length ? h('div', null, h('div', { class: 'section-label' }, t('Recent rooms')), h('div', { class: 'chips' }, recent.map(r => h('button', { class: 'chip', onclick: () => join(r.code) }, '↩ ' + r.code)))) : null)),
      status,
      h('div', { class: 'hub-tips' },
        h('span', null, t('📡 Server-hosted rooms')),
        h('span', null, t('🔁 If your signal drops, you get your seat back')),
        h('span', null, t('🗳️ If someone leaves, the table votes'))));
    if (draft.length && draft.length < boxes.length) boxes[draft.length].focus();
    if (returning) {
      const { code, spectating, server } = returning;
      returning = null;
      join(code, spectating, server);
    }
  }

  function drawWaiting(net) {
    const L = net.lobby;
    const seats = [{ ...L.host, host: true }, ...L.players];
    const options = lobbyRows(L.options);
    const humanSeats = L.guestLimit == null ? L.capacity : L.guestLimit + 1;
    const mine = player => !net.spectating && (net.server ? player.id === net.id : player.name === net.name);
    inner.replaceChildren(
      h('div', { class: 'card hub-card waiting-card' },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', justifyContent: 'space-between', flexWrap: 'wrap' } },
          h('h2', null, t('🏰 Room '), h('span', { class: 'room-code inline' }, L.code || net.code), h('span', { class: 'room-state ' + (L.open ? 'on' : 'off') }, L.open ? t('open') : t('closed'))),
          h('button', { class: 'btn ghost', onclick: () => { net.close(); App.net = null; if (!net.server) storage(GUEST_SESSION, null); App.go('online'); } }, t('🚪 Leave the room'))),
        h('p', { class: 'waiting-msg jit' }, net.reconnecting ? t('Reconnecting to the room…') : t('⏳ Waiting for the host to start the game...')),
        net.spectating ? h('strong', { class: 'watching' }, t('Spectator')) : null,
        h('div', { class: 'section-label' }, t('Kingdoms in the room {n} / {max}', { n: seats.length, max: humanSeats })),
        h('div', { class: 'seat-grid' },
          seats.map(p => h('div', { class: 'seat' + (p.host ? ' host' : '') + (mine(p) ? ' me' : '') },
            h('div', { class: 'hub-flag small' }, h('div', { class: 'pole' }), flagImg(p.flag, 40, 'flag-img wave')),
            h('b', null, p.name), h('small', null, p.host ? t('👑 host') : mine(p) ? t('you') : t('ready')))),
          Array.from({ length: Math.max(0, humanSeats - seats.length) }, () => h('div', { class: 'seat empty' }, h('div', { class: 'seat-q' }, '?'), h('small', null, t('free')))),
          Array.from({ length: Math.max(0, L.capacity - humanSeats) }, () => h('div', { class: 'seat' }, '🤖', h('small', null, t('bot'))))),
        L.spectators?.length ? h('p', null, t('Spectators'), ' · ', L.spectators.join(', ')) : null,
        options.length ? h('dl', { class: 'lobby-options', 'aria-label': t('Rules'), 'aria-live': 'polite' },
          options.map(({ label, value }) => h('div', null, h('dt', null, label), h('dd', null, value)))) : null));
  }

  App.onLeave = () => {
    App.onLobby = null;
  };
  draw();
}

document.documentElement.classList.toggle('hide-card-counts', storage('openhexes.counts') === false);
applyPalette();
initializeAccount();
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
