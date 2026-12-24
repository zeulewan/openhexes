import { App, APP_NAME } from '../app.js';
import { h, s as S, clear, storage, toast } from './dom.js';
import { BoardView } from './boardView.js';
import { controlIcon } from './controlIcons.js';
import { playerColors } from './palette.js';
import { defaultConfig, MODES, PRESETS, PLAYER_COLORS, BOT_NAMES, turnTimerSeconds, selectMap, automaticMap } from '../engine/config.js';
import { boardModes, previewControls, setupRows, modeRow, galleryBoard, mapLink, valueStepper } from './phoneSetup.js';
import { turnTimerSlider } from './turnTimer.js';
import { play } from './sfx.js';
import { shuffleLabel } from '../lobbyOptions.js';
import { SHAPES, generateBoard } from '../engine/board.js';
import { savedCustomMap } from '../engine/customMap.js';
import { MapLibrary } from './mapLibrary.js';
import { DEV_DECKS, TILE_INFO } from '../engine/constants.js';
import { createGame, setupError } from '../engine/game.js';
import { newSeed } from '../engine/rng.js';
import { openFlagEditor, flagImg, patternFlag, validFlag, myKingdom, saveMyKingdom } from './flag.js';
import { pxIcon } from './pixel.js';
import { t, tx } from '../i18n.js';

const CFG_KEY = 'katanittes.lastConfig';
export { MAPS_KEY } from './mapLibrary.js';

const miniCache = new Map();
function miniMap(key, custom, players = 4, seafaring = false) {
  const ck = custom ? 'c:' + JSON.stringify(custom.tiles) : key + ':' + players + ':' + seafaring;
  if (miniCache.has(ck)) return miniCache.get(ck).cloneNode(true);
  const cfg = localConfig();
  cfg.players.length = players;
  cfg.modes.seafaring = seafaring;
  cfg.map.shape = key;
  cfg.map.custom = custom || null;
  cfg.map.size = 24;
  const bd = generateBoard(cfg, { s: 7 });
  const b = bd.bounds;
  const svg = S('svg', { viewBox: `${b.minX * 10} ${b.minY * 10} ${(b.maxX - b.minX) * 10} ${(b.maxY - b.minY) * 10}` });
  for (const t of bd.tiles) {
    const pts = Array.from({ length: 6 }, (_, i) => {
      const a = (Math.PI / 180) * (60 * i - 30);
      return `${t.x * 10 + 9.6 * Math.cos(a)},${t.y * 10 + 9.6 * Math.sin(a)}`;
    }).join(' ');
    const color = (TILE_INFO[t.res] || TILE_INFO.desert).color;
    svg.append(S('polygon', { points: pts, fill: `var(--vision-${t.res}, ${color})` }));
  }
  miniCache.set(ck, svg);
  return svg.cloneNode(true);
}

function loadConfig() {
  const saved = storage(CFG_KEY);
  const base = localConfig();
  if (!saved) return base;
  // merge so new options always exist
  const map = { ...base.map, ...saved.map };
  if (map.shape === 'custom') {
    map.custom = savedCustomMap(map.custom);
    if (!map.custom || map.custom.tiles.length < 3) Object.assign(map, base.map);
  }
  return { ...base, ...saved, map, rules: { ...base.rules, ...saved.rules }, modes: { ...base.modes, ...saved.modes }, seed: newSeed() };
}

// a fresh setup with the local player's default name in the chosen language
function localConfig() {
  const c = defaultConfig();
  if (c.players[0].name === 'You') c.players[0].name = t('Player {n}', { n: 1 });
  return c;
}

export function lobbyScreen(root, opts = {}) {
  const library = new MapLibrary();
  const online = opts.online === 'host';
  let cfg = opts.config ?? loadConfig();
  if (!opts.config && !opts.customMap && cfg.map.shape === 'custom') {
    const previous = library.items.find(map => map.name === cfg.map.custom?.name);
    if (previous) cfg.map.custom = previous;
    else Object.assign(cfg.map, { shape: 'classic', custom: null });
  }
  if (opts.customMap) selectMap(cfg, 'custom', opts.customMap);
  if (online) {
    cfg.players[0] = { ...cfg.players[0], kind: 'human' };
    cfg.players.forEach((p, i) => { if (i > 0 && p.kind === 'human') p.kind = 'remote'; });
  } else cfg.players.forEach(p => { if (p.kind === 'remote') p.kind = 'human'; });
  // every kingdom has a banner; seat 0 uses the one this device remembers
  const mine = myKingdom();
  if (mine && cfg.players[0] && cfg.players[0].kind === 'human') Object.assign(cfg.players[0], { name: mine.name || cfg.players[0].name, color: mine.color || cfg.players[0].color, flag: mine.flag });
  cfg.players.forEach((p, i) => { if (!validFlag(p.flag)) p.flag = patternFlag(p.color, i); });

  const narrow = window.matchMedia('(max-width: 720px), (max-width: 960px) and (pointer: coarse) and (max-height: 540px)');
  let panel = 'home';
  const automatic = () => automaticMap(cfg.players.length, cfg.modes.seafaring);
  let autoSize = opts.config ? !!App.net?.lobby?.autoMap : cfg.map.shape === automatic() && storage('openhexes.autoSize') !== false;
  const left = h('div', { class: 'lobby-controls' });
  const previewBox = h('div', { class: 'preview' });
  const previewMeta = h('div', { class: 'preview-meta' });
  const onlineBox = h('div');
  const view = new BoardView(previewBox, { interactive: false });
  const setupNotice = h('span', { id: 'setup-notice', role: 'status', style: { textAlign: 'center' } });
  const startButton = h('button', {
    class: 'btn primary big', id: 'startBtn', onclick: start, 'aria-describedby': 'setup-notice',
  }, online ? t('⛵ Start online game') : t("⛵ Let's play!"));

  const header = h('div', { class: 'lobby-head' });
  const kinds = h('div');
  const frame = h('div', { class: 'preview-card' }, onlineBox, h('div', { class: 'card board-card' },
    h('h2', null, t('🗺️ Preview '), App.net?.server ? null : h('small', null, t('this is how your map will look'))),
    h('div', { class: 'preview-frame' }, previewBox,
      previewControls({ online, open: () => show('details'), shuffle: () => { cfg.seed = newSeed(); renderPreview(); } })),
    previewMeta));
  const grid = h('div', { class: 'lobby-grid' });
  const screen = h('main', { class: 'lobby screen' }, header, grid,
    h('div', { class: 'start-bar', style: { alignItems: 'center', flexWrap: 'wrap' } }, setupNotice, startButton));
  root.append(screen);

  function leave() {
    if (online && App.net?.server) return App.leaveGame();
    if (online && App.net?.guests.some(g => g.connected) && !confirm(t('Leave? The room will close for your friends.'))) return;
    if (online) App.net?.closeRoom();
    App.net = null;
    App.go('menu');
  }

  function reset() {
    const players = cfg.players;
    cfg = localConfig();
    if (online) cfg.players = players;
    else cfg.players.forEach((p, i) => { p.flag = patternFlag(p.color, i); });
    autoSize = true;
    selectMap(cfg, automatic());
    refresh();
  }

  function applyPreset(preset) {
    const { players, rules } = cfg;
    cfg = localConfig();
    cfg.players = players;
    cfg.rules.turnTimerSeconds = rules.turnTimerSeconds;
    preset.apply(cfg);
    autoSize = cfg.map.shape === 'classic' || preset.id === 'seafaring';
    if (autoSize) selectMap(cfg, automatic());
    refresh();
  }

  function show(next, returnTo) {
    const phone = narrow.matches;
    panel = phone ? next : 'home';
    screen.classList.toggle('phone-lobby', phone);
    screen.dataset.panel = panel;
    const home = panel === 'home';
    const titles = { home: online ? t('Room') : t('Play locally'), players: t('Players'),
      maps: t('Choose a map'), advanced: t('Advanced'), details: t('Map options') };
    const back = h('button', { 'data-back': true, class: 'btn', onclick: home ? leave : () => show('home', panel) },
      phone ? (home ? t('Close') : t('Done')) : t('← Menu'));
    const resetButton = h('button', { class: 'btn sm', title: t('↺ Reset'), 'aria-label': t('↺ Reset'), onclick: reset },
      phone ? controlIcon('reopen') : t('↺ Reset'));
    clear(header).append(back, h('h1', { tabindex: -1 }, phone ? titles[panel] : online ? t('🌐 Online room') : t('🎮 New game')));
    if (home) header.append(resetButton);
    startButton.replaceChildren(...(phone ? [controlIcon('play'), t('Start game')] : [online ? t('⛵ Start online game') : t("⛵ Let's play!")]));
    if (phone) grid.replaceChildren(kinds, frame, left);
    else grid.replaceChildren(left, frame);
    grid.scrollTop = 0;
    renderLeft();
    renderOnline(false);
    renderPreview();
    const focus = returnTo && screen.querySelector(returnTo === 'details' ? '.preview-open' : '#lobby-' + returnTo);
    (focus || header.querySelector('h1')).focus({ preventScroll: true });
  }
  const onResize = () => show('home');
  narrow.addEventListener('change', onResize);
  const onEscape = e => {
    if (e.key === 'Escape' && panel !== 'home' && !document.querySelector('dialog[open]')) show('home', panel);
  };
  document.addEventListener('keydown', onEscape);

  function save() {
    storage('openhexes.autoSize', autoSize);
    // Keep account maps out of the unscoped guest lobby preferences.
    const saved = library.owner && cfg.map.custom ? { ...cfg, map: { ...cfg.map, shape: 'classic', custom: null } } : cfg;
    storage(CFG_KEY, saved);
  }

  function refresh() {
    if (!cfg.modes.seafaring && SHAPES[cfg.map.shape]?.seafaring) autoSize = true;
    if (autoSize && cfg.map.shape !== automatic()) selectMap(cfg, automatic());
    save();
    renderLeft();
    renderPreview();
    renderOnline();
  }

  function renderPreview() {
    let st;
    try {
      st = createGame(cfg.players.length >= 2 ? cfg : { ...cfg, players: [...cfg.players, ...cfg.players] });
    } catch (e) {
      console.error(e);
      return;
    }
    const issue = setupError(st);
    setupNotice.textContent = tx(issue);
    setupNotice.hidden = !issue;
    startButton.disabled = !!issue || !!(online && App.net?.reconnecting);
    // Only mask the disposable preview, never the game config or seed.
    const hidden = cfg.modes.fog || cfg.modes.flipped || cfg.modes.discovery;
    if (hidden) {
      st.board.ports = [];
      st.board.robberHidden = true;
      st.board.pirate = -1;
    }
    for (const tile of st.board.tiles) {
      if (hidden) tile.revealed = false;
      if (hidden || cfg.modes.hiddenNumbers) tile.numRevealed = false;
    }
    view.render(st, { faceDown: !!cfg.modes.flipped });
    if (narrow.matches) {
      const name = (cfg.map.shape === 'custom' && cfg.map.custom?.name) || t(SHAPES[cfg.map.shape]?.name ?? 'Map');
      clear(previewMeta).append(mapLink(name, st.board.tiles.length, () => show('maps')));
      if (App.net?.server) previewMeta.append(h('small', null, t('The board is randomized when the game starts.')));
      return;
    }
    const land = st.board.tiles.length;
    const counts = {};
    if (!hidden) for (const t of st.board.tiles) counts[t.res] = (counts[t.res] || 0) + 1;
    clear(previewMeta).append(
      h('div', { class: 'preview-stats' },
        h('span', null, t('{n} hexes', { n: land })), ' ',
        h('span', null, t('{n} harbors', { n: st.board.ports.length }))),
      h('div', { class: 'preview-resources' },
        Object.entries(TILE_INFO).filter(([resource]) => counts[resource]).map(([resource, info]) =>
          h('span', null, pxIcon(resource, 18, t(info.name)), ' ', counts[resource]))),
      App.net?.server ? h('small', null, t('The board is randomized when the game starts.'))
        : h('button', { class: 'btn sm', onclick: () => { cfg.seed = newSeed(); renderPreview(); } }, t('🎲 Another map')));
  }

  // ---------- the online room (host) ----------
  let fillBots = App.net?.fillBots ?? true;
  const connectedGuests = () => (App.net ? App.net.guests.filter(g => g.connected) : []);
  function setCapacity(n) {
    n = Math.max(2, Math.min(8, n));
    while (cfg.players.length < n) {
      const k = cfg.players.length;
      const color = PLAYER_COLORS.find(c => !cfg.players.some(p => p.color === c)) || PLAYER_COLORS[k % PLAYER_COLORS.length];
      cfg.players.push({ name: t('Friend {n}', { n: k }), kind: 'remote', level: 'normal', color, flag: patternFlag(color, k) });
    }
    while (cfg.players.length > n) {
      const index = cfg.players.findLastIndex((p, i) => i > 0 && !guestFor(i));
      if (index < 0) break;
      cfg.players.splice(index, 1);
    }
    if (!narrow.matches && n > 4 && ['classic', 'mini'].includes(cfg.map.shape)) cfg.map.shape = 'extended';
    if (!narrow.matches && n > 6 && ['classic', 'mini', 'extended', 'ring', 'star'].includes(cfg.map.shape)) cfg.map.shape = 'big';
    refresh();
  }
  async function copy(text, msg) {
    try {
      await navigator.clipboard.writeText(text);
      toast(msg, 'good');
    } catch {
      prompt(t('Copy it from here:'), text);
    }
  }
  function renderOnline(publish = true) {
    clear(onlineBox);
    if (!online || !App.net) return;
    const net = App.net;
    // keep what the guests' waiting room shows in sync with this lobby
    net.capacity = cfg.players.length;
    net.fillBots = fillBots;
    net.guestLimit = cfg.players.filter(p => p.kind === 'remote').length;
    net.hostInfo = { name: cfg.players[0].name, flag: cfg.players[0].flag, color: cfg.players[0].color };
    if (publish) {
      if (net.server) net.hostSetup = { shape: autoSize ? 'auto' : cfg.map.shape };
      net.pushLobby(cfg);
    }
    startButton.disabled = !setupNotice.hidden || !!net.reconnecting;
    const guests = connectedGuests();
    const remoteSeats = cfg.players.filter(p => p.kind === 'remote').length;
    const link = location.origin + location.pathname + '?sala=' + net.code;
    if (narrow.matches && panel !== 'players') {
      if (panel !== 'home') return;
      onlineBox.append(h('div', { class: 'phone-room' },
        h('button', { onclick: () => show('players') }, controlIcon('players'), (guests.length + 1) + '/' + cfg.players.length),
        h('strong', { role: 'status' }, net.reconnecting ? t('Reconnecting to the room…') : net.code || t('Creating room...')),
        h('button', { disabled: !net.code, onclick: () => copy(link, t('🔗 Link copied: send it to your friends')) }, t('🔗 Copy link'))));
      return;
    }
    onlineBox.append(h('div', { class: 'card room-card' },
      h('h2', null, t('🌐 Your room '), h('span', { class: 'room-state ' + (net.open ? 'on' : 'off') }, net.open ? t('open') : t('closed'))),
      net.code ? h('div', { class: 'room-code' }, net.code) : h('p', null, t('Creating room...')),
      net.reconnecting ? h('p', { role: 'status' }, t('Reconnecting to the room…')) : null,
      h('div', { class: 'chips room-share' },
        h('button', { class: 'btn sm', onclick: () => copy(link, t('🔗 Link copied: send it to your friends')) }, t('🔗 Copy link')),
        h('button', { class: 'btn sm', onclick: () => copy(net.code, t('📋 Code copied')) }, t('📋 Code')),
        navigator.share ? h('button', { class: 'btn sm', onclick: () => navigator.share({ title: APP_NAME, text: t('Join my {game} room!', { game: APP_NAME }), url: link }).catch(() => {}) }, t('📤 Share')) : null),
      h('div', { class: 'section-label' }, t('Room size')),
      h('div', { class: 'cap-row' }, [2, 3, 4, 5, 6, 7, 8].map(n => h('button', { class: 'cap' + (cfg.players.length === n ? ' on' : ''), disabled: n <= guests.length, 'aria-pressed': String(cfg.players.length === n), title: t('{n} players', { n }), onclick: () => setCapacity(n) }, n))),
      h('div', { class: 'gfx-row room-toggles' },
        h('button', { class: 'chip' + (net.allowSpectators ? ' on' : ''), 'aria-pressed': String(net.allowSpectators),
          onclick: () => net.setSpectators(!net.allowSpectators) }, t('Allow spectators')),
        h('button', { class: 'chip' + (net.open ? ' on' : ''), onclick: () => { net.open = !net.open; renderOnline(); } }, net.open ? t('🟢 Accepting players') : t('🔒 Nobody else gets in')),
        h('button', { class: 'chip' + (fillBots ? ' on' : ''), onclick: () => { fillBots = !fillBots; renderOnline(); } }, t('🤖 Empty seats: bots'))),
      net.spectators.length ? h('p', null, t('Spectators'), ' · ', net.spectators.map(s => s.name).join(', ')) : null,
      h('div', { class: 'section-label' }, t('In the room {n} / {max}', { n: guests.length + 1, max: cfg.players.length })),
      h('div', { class: 'guest-list' },
        h('div', { class: 'guest host' }, flagImg(cfg.players[0].flag, 20), h('b', null, cfg.players[0].name), h('span', { class: 'tag ok' }, t('👑 you'))),
        guests.map(g => h('div', { class: 'guest' }, flagImg(g.flag, 20), h('b', null, g.name), h('span', { class: 'tag ok' }, t('connected')),
          h('button', { class: 'btn sm ghost kick', title: t('Kick'), onclick: () => { if (confirm(t('Kick {name} from the room?', { name: g.name }))) net.kick(net.server ? g.id : g.token); } }, '👢'))),
        Array.from({ length: Math.max(0, remoteSeats - guests.length) }, () => h('div', { class: 'guest empty' }, h('span', { class: 'dots' }, '⏳'), fillBots ? t('free (if nobody joins, a bot plays)') : t('waiting for a friend')))),
      h('button', { class: 'btn pink sm close-room', disabled: !!net.reconnecting, onclick: () => { if (confirm(t('Close the room? Your friends will be kicked out.'))) { net.closeRoom(); App.net = null; App.go('menu'); } } }, t('✖ Close room'))));
  }

  function guestFor(i) {
    if (!online) return null;
    const order = cfg.players.map((p, k) => (p.kind === 'remote' ? k : -1)).filter(k => k >= 0).indexOf(i);
    return order >= 0 ? connectedGuests()[order] || null : null;
  }

  function playerRows() {
    const colors = playerColors(cfg.players);
    const kinds = online
      ? [['remote', t('🌐 Friend')], ['bot:easy', t('🤖 Easy bot')], ['bot:normal', t('🤖 Normal bot')], ['bot:hard', t('🤖 Hard bot')]]
      : [['human', t('🧑 Human')], ['bot:easy', t('🤖 Easy bot')], ['bot:normal', t('🤖 Normal bot')], ['bot:hard', t('🤖 Hard bot')]];
    return cfg.players.map((p, i) => {
      const val = p.kind === 'bot' ? `bot:${p.level || 'normal'}` : p.kind;
      const hostSeat = online && i === 0;
      const occupied = !!guestFor(i);
      const seat = t('Player {n}', { n: i + 1 });
      return h('div', { class: 'player-row' },
        h('button', {
          type: 'button', class: 'swatch', 'aria-label': t('Change color') + ' · ' + seat, style: { background: colors[i] }, title: t('Change color'),
          onclick: () => {
            const used = new Set(cfg.players.map(x => x.color));
            let k = PLAYER_COLORS.indexOf(p.color);
            for (let j = 0; j < PLAYER_COLORS.length; j++) {
              k = (k + 1) % PLAYER_COLORS.length;
              if (!used.has(PLAYER_COLORS[k])) break;
            }
            p.color = PLAYER_COLORS[k];
            refresh();
          },
        }),
        p.kind === 'remote'
          ? h('div', { class: 'btn sm flag-btn', title: t('Each friend paints their own flag') }, guestFor(i) ? flagImg(guestFor(i).flag, 26) : '🌐')
          : h('button', {
            class: 'btn sm flag-btn', 'aria-label': t('Flag and castle color') + ' · ' + seat, title: t('Flag and castle color'),
            onclick: () => openFlagEditor({
              flag: p.flag, color: p.color, name: p.name,
              previewColor: color => playerColors(cfg.players.map(o => o === p ? { color } : o))[i],
              onSave: ({ flag, color }) => {
                p.flag = flag;
                p.color = color;
                const twin = cfg.players.find(o => o !== p && o.color.toLowerCase() === color.toLowerCase());
                if (twin) toast(t('⚠️ {name} already uses that castle color: change one to tell them apart', { name: twin.name }), 'error', 4000);
                if (p.kind === 'human' && i === 0) saveMyKingdom({ name: p.name, flag, color });
                refresh();
              },
            }),
          }, flagImg(p.flag, 26)),
        p.kind === 'remote' ? h('div', { class: 'seat-name' + (guestFor(i) ? ' taken' : '') }, guestFor(i) ? guestFor(i).name : t('Free seat for a friend')) : h('input', { type: 'text', 'aria-label': seat + ' · ' + t('Name'), value: p.name, maxlength: 16, onchange: e => { p.name = e.target.value.trim() || t('Player {n}', { n: i + 1 }); if (p.kind === 'human' && i === 0) saveMyKingdom({ name: p.name, flag: p.flag, color: p.color }); save(); if (online) renderOnline(); } }),
        hostSeat ? h('div', { class: 'pill' }, t('👑 You (host)')) : h('select', {
          'aria-label': seat, disabled: occupied,
          onchange: e => {
            const [k, l] = e.target.value.split(':');
            p.kind = k;
            if (l) p.level = l;
            if (k === 'bot' && !BOT_NAMES.includes(p.name)) p.name = BOT_NAMES.find(n => !cfg.players.some(x => x.name === n)) || p.name;
            if (k !== 'bot' && BOT_NAMES.includes(p.name)) p.name = k === 'remote' ? t('Friend {n}', { n: i }) : t('Player {n}', { n: i + 1 });
            refresh();
          },
        }, kinds.map(([k, l]) => h('option', { value: k, selected: k === val ? true : null }, l))),
        h('button', { class: 'btn sm ghost', disabled: cfg.players.length <= 2 || hostSeat || occupied, 'aria-label': t('Remove') + ' · ' + seat, title: t('Remove'), onclick: () => { cfg.players.splice(i, 1); refresh(); } }, '✕'));
    });
  }

  function renderLeft() {
    const focused = document.activeElement;
    const focusKey = left.contains(focused) ? focused.dataset.control : null;
    clear(left);
    const phone = narrow.matches;
    const showing = key => !phone || panel === key;
    screen.classList.toggle('sailing', !!cfg.modes.seafaring);
    clear(kinds);
    if (phone && panel === 'home') {
      kinds.append(boardModes(cfg, id => applyPreset(PRESETS.find(p => p.id === id))));
      left.append(setupRows(cfg, {
        online, open: key => show(key),
        timer: value => { cfg.rules.turnTimerSeconds = value; save(); if (online) renderOnline(); },
        target: value => { cfg.rules.vpTarget = value; refresh(); },
      }));
    }
    // players
    if (showing('players')) left.append(h('div', { class: 'card' },
      h('h2', null, t('👥 Players '), h('small', null, `${cfg.players.length}/8`)),
      playerRows(),
      h('button', {
        class: 'btn sm', disabled: cfg.players.length >= 8,
        onclick: () => {
          const color = PLAYER_COLORS.find(c => !cfg.players.some(p => p.color === c)) || PLAYER_COLORS[cfg.players.length % PLAYER_COLORS.length];
          const name = BOT_NAMES.find(n => !cfg.players.some(p => p.name === n)) || 'Bot';
          cfg.players.push({ name, kind: online ? 'remote' : 'bot', level: 'normal', color, flag: patternFlag(color, cfg.players.length) });
          if (!phone && cfg.players.length > 4 && ['classic', 'mini'].includes(cfg.map.shape)) cfg.map.shape = 'extended';
          if (!phone && cfg.players.length > 6 && ['classic', 'mini', 'extended', 'ring', 'star'].includes(cfg.map.shape)) {
            cfg.map.shape = 'big';
            toast(t('🗺️ With 7-8 players I switch to the Large map'));
          }
          refresh();
        },
      }, t('+ Add player'))));

    // presets
    if (showing('advanced')) left.append(h('div', { class: 'card' },
      h('h2', null, t('⚡ Quick modes '), h('small', null, t('apply a combo'))),
      h('div', { class: 'chips' }, PRESETS.map(p => h('button', {
        class: 'chip', title: t(p.desc),
        onclick: () => {
          applyPreset(p);
          toast(`${p.icon} ${t(p.name)}: ${t(p.desc)}`);
        },
      }, `${p.icon} ${t(p.name)}`)))));

    // map
    const customs = library.items;
    const m = cfg.map;
    const mapCard = (id, name, description, mini, selected, choose) => h('button', {
      type: 'button', 'data-map-option': id, 'aria-pressed': String(selected), 'aria-controls': phone ? null : 'map-options',
      class: 'map-card' + (selected ? ' on' : ''), title: selected ? t('Map options') : description,
      onclick: () => {
        // Opening the current layout's controls should never reroll the board.
        autoSize = false;
        if (!selected) choose();
        else { save(); if (online) renderOnline(); }
        if (phone) return show('details');
        const options = left.querySelector('#map-options');
        if (selected) options.querySelector('input, select').focus({ preventScroll: true });
        options.scrollIntoView({ block: 'nearest' });
      },
    }, h('div', { class: 'mini' }, mini), h('b', null, name), phone && h('small', null, description), selected && controlIcon('settings'));
    const help = h('p', { id: 'map-help', role: 'status', hidden: true });
    const mapField = (label, detail, input) => h('div', null,
      h('div', { class: 'map-label' }, h('label', null, label),
        h('button', { class: 'map-info', type: 'button', title: detail, 'aria-label': t('Help') + ' · ' + label,
          'aria-controls': help.id, 'aria-expanded': 'false', onclick: e => {
            const button = e.currentTarget;
            const open = button.getAttribute('aria-expanded') === 'false';
            left.querySelector('.map-info[aria-expanded="true"]')?.setAttribute('aria-expanded', 'false');
            button.setAttribute('aria-expanded', String(open));
            help.textContent = open ? detail : '';
            help.hidden = !open;
            if (phone && open) button.closest('.map-label').parentElement.after(help);
            if (open) help.scrollIntoView({ block: 'nearest' });
          } }, controlIcon(phone ? 'info' : 'help'))), input);
    const sizeLabel = n => t('Size: {n} hexes', { n });
    const sel = (k, v) => h('select', { onchange: e => { m[k] = isNaN(+e.target.value) || e.target.value === '' ? e.target.value : +e.target.value; refresh(); } },
      v.map(([val, label]) => h('option', { value: val, selected: String(m[k]) === String(val) ? true : null }, label)));
    const thumb = (shape, custom = null) => {
      if (!phone) return miniMap(shape, custom, cfg.players.length, cfg.modes.seafaring);
      const sample = { ...cfg, map: { ...m, shape, custom } };
      return galleryBoard(generateBoard(sample, { s: 7 }), cfg.modes.fog || cfg.modes.flipped || cfg.modes.discovery);
    };
    if (showing('maps') || showing('details')) left.append(h('div', { class: 'card map-controls' },
      !phone && h('h2', null, t('🗺️ Map')),
      phone && panel === 'maps' && h('button', { class: 'auto-size', 'aria-pressed': String(autoSize), onclick: () => {
        autoSize = true;
        selectMap(cfg, automatic());
        refresh();
        show('home', 'maps');
      } }, controlIcon('settings'), t('Automatic board size'), autoSize && h('span', { 'aria-hidden': 'true' }, '✓')),
      showing('maps') && h('div', { class: 'maps' },
        Object.entries(SHAPES).filter(([k, sh]) => {
          if (phone && cfg.modes.seafaring) return sh.seafaring || k === 'islands';
          return k !== 'custom' && (!sh.seafaring || cfg.modes.seafaring);
        }).map(([k, sh]) =>
          mapCard(k, t(sh.name), t(sh.desc), thumb(k), m.shape === k,
            () => { selectMap(cfg, k); cfg.seed = newSeed(); refresh(); })),
        customs.map((c, i) => mapCard('custom-' + i, '✏️ ' + c.name, t('Custom map'), thumb('custom', c),
          m.shape === 'custom' && m.custom?.name === c.name, () => { selectMap(cfg, 'custom', c); refresh(); })),
        h('button', { type: 'button', class: 'map-card', onclick: () => App.go('editor', {
          returnToLobby: customMap => App.go('lobby', { online: opts.online, config: cfg, customMap }),
        }) }, h('div', { class: 'mini', style: { display: 'grid', placeItems: 'center', fontSize: '38px' } }, phone ? controlIcon('plus') : '➕'), h('b', null, t('Create map')))),
      showing('details') && h('p', { style: { color: 'var(--muted)', fontSize: '13px', margin: '10px 0 0' } }, t((SHAPES[m.shape] || SHAPES.custom).desc)),
      showing('details') && SHAPES[m.shape]?.seafaring && h('p', null, t('Earn 2 extra points for your first settlement on each new island.')),
      showing('details') && h('div', { class: 'opt-grid', id: 'map-options', role: 'group', 'aria-label': t('Map options') },
        SHAPES[m.shape]?.random && mapField(sizeLabel(m.size), t('Choose 12 to 60 hexes. Shuffling changes the coastline.'),
          h('input', { type: 'range', min: 12, max: 60, value: m.size,
            oninput: e => { e.target.labels[0].textContent = sizeLabel(e.target.value); },
            onchange: e => { m.size = +e.target.value; refresh(); } })),
        mapField(t('Resources'), t('Balanced keeps the usual resource mix. Random varies the amount of each resource.'),
          sel('resources', [['balanced', t('Balanced')], ['chaos', t('Random')]])),
        mapField(t('Numbers'), t('Balanced tries to separate 6s, 8s and matching numbers. Fully random allows them side by side.'),
          sel('numbers', [['balanced', t('Balanced')], ['random', t('Fully random')]])),
        h('div', null, h('label', null, t('Deserts')), sel('deserts', [['auto', t('Automatic')], [0, '0'], [1, '1'], [2, '2'], [3, '3']])),
        h('div', null, h('label', null, t('Gold tiles 💰')), sel('gold', [[0, '0'], [1, '1'], [2, '2'], [3, '3'], [4, '4']])),
        h('div', null, h('label', null, t('Harbors')), sel('ports', [['none', t('None')], ['few', t('Few')], ['normal', t('Normal')], ['many', t('Many')]]))),
      help,
      showing('details') && m.gold ? h('p', { style: { color: 'var(--muted)', fontSize: '12px' } }, cfg.modes.seafaring ? t('Choose a resource when gold produces.') : t('💰 Gold gives you the resource you have the least of.')) : null));

    // modes
    if (showing('advanced')) left.append(h('div', { class: 'card' },
      h('h2', null, t('🎭 Game modes '), h('small', null, t('mix them however you like'))),
      h('div', { class: 'modes' }, MODES.map(md => {
        const on = md.get(cfg);
        if (phone) return modeRow(md, on, md.id === 'chaos' && on ? shuffleLabel(cfg.modes.chaosWhat, cfg.modes.chaosEvery) : t(md.desc), () => {
          md.set(cfg, !on);
          refresh();
        });
        return h('button', { type: 'button', 'aria-pressed': String(on), class: 'mode' + (on ? ' on' : '') + (md.flagship ? ' flag' : ''), onclick: () => { md.set(cfg, !on); refresh(); } },
          h('span', { class: 'mi' }, md.icon), h('span', null, md.flagship ? h('span', { class: 'flagship' }, t('★ FLAGSHIP MODE')) : null, h('b', null, t(md.name)),
            h('small', null, md.id === 'chaos' && on ? shuffleLabel(cfg.modes.chaosWhat, cfg.modes.chaosEvery) : t(md.desc))), h('span', { class: 'switch' }));
      })),
      cfg.modes.chaosEvery ? h('div', { class: 'opt-grid' },
        h('div', null, h('label', null, t('Living land: what gets shuffled')), h('select', { onchange: e => { cfg.modes.chaosWhat = e.target.value; refresh(); } },
          [['numbers', t('Numbers')], ['resources', t('Resources')], ['both', t('Both')]].map(([v, l]) => h('option', { value: v, selected: cfg.modes.chaosWhat === v ? true : null }, l)))),
        h('div', null, h('label', null, cfg.modes.chaosEvery === 1 ? t('Every round') : t('Every {n} rounds', { n: cfg.modes.chaosEvery })),
          h('input', { type: 'range', min: 1, max: 12, value: cfg.modes.chaosEvery,
            oninput: e => {
              const n = +e.target.value;
              e.target.previousSibling.textContent = n === 1 ? t('Every round') : t('Every {n} rounds', { n });
            },
            onchange: e => { cfg.modes.chaosEvery = +e.target.value; refresh(); } }))) : null,
      !online ? h('div', { class: 'opt-grid' },
        h('div', null, h('label', null, t('Pass screen (several humans)')), h('select', { onchange: e => { cfg.modes.privacy = e.target.value; save(); } },
          [['auto', t('Blindfold only')], ['on', t('Always')], ['off', t('Never')]].map(([v, l]) => h('option', { value: v, selected: cfg.modes.privacy === v ? true : null }, l))))) : null));

    // rules
    const R = cfg.rules;
    const slider = (key, label, min, max, fmt = x => x) => phone
      ? valueStepper(label, R[key], min, max, value => { R[key] = value; refresh(); })
      : h('div', { class: 'rule' },
      h('label', null, label, h('span', null, fmt(R[key]))),
      h('input', { type: 'range', min, max, value: R[key], oninput: e => { R[key] = +e.target.value; e.target.previousSibling.lastChild.textContent = fmt(R[key]); }, onchange: () => refresh() }));
    if (showing('advanced')) left.append(h('div', { class: 'card' },
      h('h2', null, t('📜 Rules')),
      h('div', { class: 'rules' },
        !phone && slider('vpTarget', t('Points to win'), 4, 20),
        !phone && turnTimerSlider(turnTimerSeconds(cfg), seconds => {
          R.turnTimerSeconds = seconds;
          save();
          if (online) renderOnline();
        }, { id: 'lobby-turn-timer' }),
        slider('handLimit', t('Hand limit at 7'), 4, 15),
        slider('setupRounds', t('Starting placements'), 1, 3),
        slider('startBonus', t('Starting bonus (of each resource)'), 0, 3),
        slider('robberGrace', t('Rounds without robber'), 0, 5),
        slider('maxRoads', t('Roads per player'), 8, 25),
        slider('maxSettlements', t('Settlements per player'), 3, 9),
        slider('maxCities', t('Cities per player'), 2, 8),
        h('div', { class: 'rule' }, h('label', null, t('Development deck')), h('select', { onchange: e => { R.devDeck = e.target.value; refresh(); } },
          Object.entries(DEV_DECKS).map(([k, d]) => h('option', { value: k, selected: R.devDeck === k ? true : null }, t(d.name))))),
        h('div', { class: 'rule' }, h('label', null, t('First player')), h('select', { onchange: e => { R.randomStart = e.target.value === '1'; refresh(); } },
          h('option', { value: '1', selected: R.randomStart ? true : null }, t('At random')), h('option', { value: '0', selected: !R.randomStart ? true : null }, t('First in the list')))))));
    // The settings panel is rebuilt on change. Keep keyboard focus on the same control.
    for (const [index, row] of left.querySelectorAll('.opt-grid > div, .rule').entries()) {
      const label = row.querySelector('label');
      const input = row.querySelector('input, select');
      if (!input || !label || label.htmlFor) continue;
      input.id = 'option-' + index;
      label.htmlFor = input.id;
    }
    left.querySelectorAll('input, select, button').forEach((input, i) => {
      const key = input.dataset.mapOption || input.getAttribute('aria-label') || input.id || String(i);
      input.dataset.control = key;
      if (key === focusKey) input.focus({ preventScroll: true });
    });
  }

  function start() {
    if (cfg.players.length < 2) return toast(t('You need at least 2 players'), 'error');
    save();
    const game = JSON.parse(JSON.stringify(cfg));
    if (online) {
      const guests = connectedGuests().length;
      const remotes = game.players.filter(p => p.kind === 'remote');
      if (remotes.length > guests) {
        if (!fillBots) return toast(t('Missing friends: there are {n} online seats and {guests} connected', { n: remotes.length, guests }), 'error');
        // empty online seats are taken by bots
        remotes.slice(guests).forEach(p => {
          p.kind = 'bot';
          p.level = 'normal';
          p.name = BOT_NAMES.find(n => !game.players.some(x => x.name === n)) || p.name;
        });
      }
      App.net.startGame(game, cfg);
      return;
    }
    App.startGame(game);
  }

  const room = online && App.net;
  let readyNotice;
  App.onLeave = () => {
    readyNotice?.remove();
    narrow.removeEventListener('change', onResize);
    document.removeEventListener('keydown', onEscape);
    view.dispose();
    if (!room) return;
    room.onChange = () => {};
    room.onReady = room.onRefused = null;
  };
  if (room) {
    App.net.onReady = () => {
      play.turn();
      readyNotice?.remove();
      readyNotice = toast(t('Everyone has joined. You can start the game.'), 'good', 6000);
    };
    App.net.onChange = () => {
      renderLeft();
      renderOnline(!room.server);
    };
    // a friend could not get in: say who and why, with a one-tap fix
    App.net.onRefused = (why, name) => {
      const n = cfg.players.length;
      if (why === 'full' && n < 8)
        toast(h('span', null, t('🚪 {name} wants to join but the room is full ({n}/{n}). ', { name, n }),
          h('button', { class: 'btn sm', onclick: () => setCapacity(n + 1) }, t('➕ Make room ({n})', { n: n + 1 }))), 'error', 10000);
      else if (why === 'closed')
        toast(h('span', null, t('🔒 {name} wants to join but the room is closed. ', { name }),
          h('button', { class: 'btn sm', onclick: () => { App.net.open = true; renderOnline(); } }, t('🟢 Open room'))), 'error', 10000);
      else toast(why === 'full' ? t("🚪 {name} couldn't join: the room already has the maximum of 8.", { name }) : t("🚪 {name} couldn't join: the game already started.", { name }), 'error', 6000);
    };
  }
  if (online && opts.capacity) {
    // a fresh room: every seat but the host's is for a friend (the host can still switch some to bots)
    cfg.players.forEach((p, i) => {
      if (i === 0) return;
      p.kind = 'remote';
      if (BOT_NAMES.includes(p.name)) p.name = t('Friend {n}', { n: i });
    });
    setCapacity(opts.capacity);
  }
  show('home');
  save();
  if (online && !opts.capacity) renderOnline();
  if (library.owner) library.reload().then(() => {
    if (left.isConnected && library.items.length) renderLeft();
  }).catch(error => { if (left.isConnected) toast(error.message, 'error'); });
}
