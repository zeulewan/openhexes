import { App } from '../app.js';
import { accountWrites } from './accountWrites.js';
import { activeRoomCode, showFriends } from './friends.js';
import { controlIcon } from './controlIcons.js';
import { COLOR_MODES, colorModeLabel } from '../colorVision.js';
import { PLAYER_COLORS } from '../engine/config.js';
import { t, tk } from '../i18n.js';
import { h, storage, toast } from './dom.js';
import { usageSetting } from './usageControls.js';
import { paletteMode, castleColor, selectPalette } from './palette.js';
import { shakeSetting } from './shakeRoll.js';
import { channels, sfx, setVolume, volume, previewSound } from './sfx.js';
import { flagImg, forgetFlag, myKingdom, openFlagEditor, patternFlag, saveMyKingdom, setFlagOwner } from './flag.js';

const remembered = 'openhexes.signedIn';
const errors = {
  signupFormat: tk('Use 3–16 letters, digits, underscores or hyphens and a password of 8–128 characters.'),
  format: tk('Use 3–24 letters, digits, underscores or hyphens and a password of 8–128 characters.'),
  login: tk('Incorrect username or password.'),
  taken: tk('That username is taken.'),
  slow: tk('Too many requests. Try again in a minute.'),
  expired: tk('Please sign in again.'),
  offline: tk('Accounts are unavailable. You can still play as a guest.'),
};
let current;
let restoring;
let sessionVersion = 0;
const accountKey = profile => profile?.generation ? profile.username + '.' + profile.generation : profile?.username;
const identity = profile => ({ username: profile.username, generation: profile.generation || '' });
const writes = accountWrites({
  username: () => accountKey(current), storage,
  request: (route, data) => request(route, { ...data, ...identity(current) }),
  report: error => toast(errorText(error), 'error'),
});

function setProfile(profile, remember = true) {
  sessionVersion++;
  current = profile;
  setFlagOwner(accountKey(current) ?? null, remember);
  // A lobby may be visible before the initial session check finishes.
  for (const button of document.querySelectorAll('.friends-open')) button.hidden = !current;
}

function refreshMenu() {
  if (!current) {
    document.querySelector('dialog.friends-dialog[open]')?.close();
    document.querySelector('.personal-dialog[open] .account-panel:has(.account-head)')?.dispatchEvent(new Event('profile-expired'));
  }
  document.querySelector('.menu-kingdom')?.dispatchEvent(new Event('profile-loaded'));
}

async function request(route, data = {}) {
  const version = sessionVersion;
  const response = await fetch('/api/account/' + route, {
    method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', 'X-OpenHexes': '1' },
    body: JSON.stringify(data), signal: AbortSignal.timeout(10000),
  });
  const value = await response.json();
  if (version !== sessionVersion && (route === 'me' || route === 'friends')) throw new Error('expired');
  if (!response.ok) {
    if (value.error === 'expired' && (!data.username || accountKey(current) === accountKey(data))) {
      setProfile(null);
      refreshMenu();
    }
    throw new Error(value.error);
  }
  if (route === 'friends' || route === 'maps' || route === 'save-map' || route === 'delete-map') return value;
  if (route === 'delete') {
    if (value.deleted !== true) throw new Error('offline');
    const key = accountKey(data);
    writes.forget(key);
    forgetFlag(key);
    if (accountKey(current) === key) {
      setProfile(null);
      refreshMenu();
    }
    return value;
  }
  if (route !== 'logout' && !value.username) throw new Error('offline');
  if (route === 'art' || route === 'result') {
    if (accountKey(value) === accountKey(current)) current = value;
  } else setProfile(value.username ? value : null);
  return value;
}

function errorText(error) { return t(errors[error.message] || errors.offline); }

export function mapOwner() {
  return current?.username || storage(remembered)?.split('.')[0];
}

export async function friendCount() {
  await restoring;
  if (!current) return 0;
  const key = accountKey(current);
  try {
    const { count } = await request('friends', { ...identity(current), action: 'count' });
    return accountKey(current) === key && Number.isSafeInteger(count) && count > 0 ? count : 0;
  } catch { return 0; }
}

export function openFriends() {
  if (!current) return toast(t(errors.expired), 'error');
  const owner = identity(current);
  const verified = () => accountKey(current) === accountKey(owner);
  showFriends({
    username: owner.username, verified,
    request: (action, target, code) => request('friends', { ...owner, action, target, code }),
  });
}

export function friendsButton({ invite = false } = {}) {
  if (!current && !restoring) return null;
  const label = invite && activeRoomCode(App.net) ? t('Invite friends') : t('Friends');
  return h('button', {
    type: 'button', class: 'btn friends-open', hidden: !current,
    'aria-haspopup': 'dialog', onclick: openFriends,
  }, controlIcon('people'), h('span', null, label));
}

export async function accountMaps(owner, action, data) {
  await restoring;
  if (!owner || owner !== current?.username) throw new Error(t(errors.expired));
  try {
    const key = accountKey(current);
    const { maps } = await request(action, { ...data, ...identity(current) });
    if (!Array.isArray(maps) || key !== accountKey(current)) throw new Error('offline');
    return maps;
  } catch (error) {
    if (error.message === 'mapLimit') throw new Error(t('Your library is full. Delete a map before saving another.'), { cause: error });
    if (error.message === 'map') throw new Error(t('Invalid map'), { cause: error });
    throw new Error(errorText(error), { cause: error });
  }
}

function syncFlag({ flag, color }) {
  writes.enqueue('art', { flag, color });
}

function adopt(profile) {
  const { flag, color } = writes.pendingArt(accountKey(profile)) ?? profile;
  if (flag) saveMyKingdom({ name: storage('katanittes.name') || '', ...myKingdom(), flag, color }, false);
}

export function initializeAccount() {
  document.addEventListener('friends-changed', event => {
    const count = document.querySelector('.account-panel .friend-count');
    if (!count || !current) return;
    count.setAttribute('data-updated', '');
    count.textContent = event.detail.count || '';
  });
  window.addEventListener('online', writes.flush);
  window.addEventListener('storage', event => {
    if (event.key !== remembered && event.key !== null) return;
    // A session change in another tab invalidates this tab's verified profile.
    setProfile(null, false);
    refreshMenu();
  });
  window.addEventListener('kingdom-art', e => syncFlag(e.detail));
  if (storage(remembered)) {
    restoring = request('me').then(profile => {
      void writes.flush();
      if (document.querySelector('.flag-modal[open]')) return;
      adopt(profile);
    }).catch(() => {}).finally(() => { restoring = null; refreshMenu(); });
  }
  App.onResult = result => writes.enqueue('result', result);
}

function soundControls() {
  const sliders = h('fieldset', { class: 'mix-levels', disabled: !sfx.on });
  for (const [key, title] of channels) {
    const amount = h('output', null, volume(key) + '%');
    sliders.append(h('label', null, t(title), h('input', { type: 'range', min: 0, max: 100, step: 5, value: volume(key),
      'aria-label': t(title), oninput: e => { setVolume(key, e.target.value); amount.textContent = volume(key) + '%'; },
      onchange: () => previewSound(key),
    }), amount));
  }
  return h('div', null,
    h('label', { class: 'mix-toggle' }, t('Sound effects'), h('input', { type: 'checkbox', checked: sfx.on,
      onchange: () => { sliders.disabled = !App.toggleSound(); if (sfx.on) previewSound('master'); } })),
    sliders);
}

function playerStats(profile) {
  if (!profile.games || !profile.recent) return null;
  const facts = [
    [t('Win rate'), Math.round(profile.wins / profile.games * 100) + '%'],
    [t('Average score'), profile.average.toFixed(1)],
    [t('Longest road at game end'), profile.road],
    [t('Resources collected'), profile.gained],
    [t('Knights played'), profile.knights],
  ];
  return h('details', { class: 'profile-record' },
    h('summary', null, t('Personal statistics')),
    h('dl', null, facts.map(([label, value]) => h('div', null, h('dt', null, label), h('dd', null, value)))),
    h('small', null, t('Recent scores · newest first')),
    h('ol', null, profile.recent.map(entry => h('li', { class: entry.won ? 'won' : '' },
      entry.won ? '★ ' : '', entry.score))));
}

function accountKingdom() {
  const saved = myKingdom();
  const art = writes.pendingArt(accountKey(current)) || current;
  const color = art.color || saved?.color || '#e53935';
  return { name: saved?.name || storage('katanittes.name') || '',
    flag: art.flag || saved?.flag || patternFlag(color, 1), color };
}

// Remembered names and guest artwork never identify a signed-in player.
export function accountBadge() {
  if (!current) return null;
  return { username: current.username, flag: accountKingdom().flag };
}

function accountFriends() {
  const button = friendsButton();
  const count = h('span', { class: 'friend-count' });
  button.append(count);
  friendCount().then(value => {
    // An open dialog may already have supplied a newer, complete list.
    if (count.isConnected && !count.hasAttribute('data-updated')) count.textContent = value || '';
  });
  return button;
}

function accountPanel() {
  const container = h('div', { class: 'account-panel' });
  const status = h('div', { role: 'status', class: 'account-status' });
  const passwordLimits = { required: true, minlength: 8, maxlength: 128 };
  async function run(button, task) {
    if (container.inert) return;
    const wasSignedIn = !!current;
    container.inert = true;
    status.textContent = t('Connecting…');
    try {
      await task();
      status.textContent = '';
      if (container.isConnected) draw();
    } catch (error) {
      status.textContent = errorText(error);
      if (wasSignedIn && !current && error.message === 'expired') draw();
    } finally {
      container.inert = false;
      if (button?.isConnected) button.focus();
    }
  }
  function deletionForm(profile) {
    const password = h('input', { type: 'password', autocomplete: 'current-password', ...passwordLimits });
    const confirmed = h('input', { type: 'checkbox', required: true });
    const remove = h('button', { class: 'btn pink', type: 'submit' }, t('Delete account'));
    return h('details', { class: 'account-deletion' },
      h('summary', null, t('Delete account')),
      h('form', { onsubmit: event => {
        event.preventDefault();
        if (!confirmed.checked || accountKey(current) !== accountKey(profile)) return;
        const body = { ...identity(profile), password: password.value, confirm: true };
        password.value = '';
        confirmed.checked = false;
        run(remove, async () => {
          await request('delete', body);
          toast(t('Account deleted.'), 'good');
        });
      } },
      h('p', null, t('This permanently deletes your account, flag, saved maps and game statistics, and signs you out on every device.')),
      h('label', null, t('Password'), password),
      h('label', null, confirmed, t('Delete the account for {name}?', { name: profile.username })), remove));
  }
  function draw() {
    if (current) {
      const me = accountKingdom();
      const edit = () => openFlagEditor({ ...me, onSave: art => {
        saveMyKingdom({ ...me, ...art });
        draw();
      } });
      const stats = [[t('Games played'), current.games], [t('Wins'), current.wins], [t('Best score'), current.best]];
      container.replaceChildren(
        h('div', { class: 'account-head' }, h('button', { class: 'btn', onclick: edit, 'aria-label': t('Paint flag and castle color') }, flagImg(me.flag, 38)),
          h('strong', null, current.username),
          h('button', { class: 'btn ghost', onclick: e => run(e.currentTarget, () => request('logout')) }, t('Sign out'))),
        h('div', { class: 'account-stats' }, stats.map(([name, count]) => h('div', null, h('b', null, count), name))),
        accountFriends(), playerStats(current) || '',
        h('button', { class: 'btn', onclick: edit }, t('Paint flag and castle color')), deletionForm(current), status);
      return;
    }
    // Validate the entire value rather than clipping pasted names or an existing login.
    const usernamePattern = signup => '[A-Za-z0-9_\\-]{3,' + (signup ? 16 : 24) + '}';
    let register = false;
    const username = h('input', { type: 'text', autocomplete: 'username', required: true, minlength: 3,
      autocapitalize: 'none', spellcheck: 'false', pattern: usernamePattern(register), title: t(errors.format),
      oninvalid: () => { status.textContent = username.title; },
      oninput: () => { status.textContent = ''; },
    });
    const password = h('input', { type: 'password', autocomplete: 'current-password', ...passwordLimits });
    const hint = h('p', { hidden: true }, t(errors.signupFormat), ' ', t('No email or password recovery. Keep your password safe.'));
    const submit = h('button', { class: 'btn primary', type: 'submit' }, t('Sign in'));
    const toggle = h('button', { class: 'btn ghost', type: 'button', onclick: () => {
      register = !register;
      status.textContent = '';
      username.pattern = usernamePattern(register);
      username.title = t(register ? errors.signupFormat : errors.format);
      password.autocomplete = register ? 'new-password' : 'current-password';
      hint.hidden = !register;
      submit.textContent = register ? t('Create account') : t('Sign in');
      toggle.textContent = register ? t('Sign in') : t('Create account');
    } }, t('Create account'));
    container.replaceChildren(h('form', { class: 'account-signin', onsubmit: e => {
      e.preventDefault();
      run(submit, async () => {
        const guest = register && !storage(remembered) && myKingdom();
        const profile = await request(register ? 'register' : 'login', { username: username.value.trim(), password: password.value });
        password.value = '';
        if (profile.flag || writes.pendingArt(accountKey(profile))) adopt(profile);
        else if (guest?.flag) {
          saveMyKingdom(guest, false);
          syncFlag(guest);
        }
        void writes.flush();
      });
    } },
    h('label', null, t('Username'), username), h('label', null, t('Password'), password),
    hint, h('div', { class: 'row' }, submit, toggle)),
    status);
  }
  container.addEventListener('profile-expired', draw);
  if (restoring) {
    container.textContent = t('Connecting…');
    restoring.then(draw);
  } else draw();
  return container;
}

function colorControls() {
  const swatches = h('span', { class: 'vision-swatches', 'aria-hidden': 'true' });
  const preview = () => swatches.replaceChildren(...PLAYER_COLORS.map(hex =>
    h('span', { style: { background: castleColor(hex) } })));
  preview();
  return h('label', { class: 'vision-picker' }, t('Colorblind-friendly mode'),
    h('select', { onchange: event => {
      selectPalette(event.target.value);
      preview();
      App.onMeta?.();
    } }, COLOR_MODES.map(mode => h('option', { value: mode, selected: mode === paletteMode }, colorModeLabel(mode)))),
    swatches);
}

const diceKey = 'openhexes.diceTotal';
const desktopLayout = '(min-width: 861px) and (min-height: 521px)';
const diceTotalVisible = () => storage(diceKey) ?? matchMedia(desktopLayout).matches;

export function initializeDiceTotal() {
  const update = () => {
    const visible = diceTotalVisible();
    document.documentElement.classList.toggle('hide-dice-total', !visible);
    const checkbox = document.getElementById('show-dice-total');
    if (checkbox) checkbox.checked = visible;
  };
  matchMedia(desktopLayout).addEventListener('change', update);
  update();
}

function displayToggle(label, key, hiddenClass, id, checked = storage(key) !== false) {
  return h('label', { class: 'mix-toggle' }, label, h('input', { id, type: 'checkbox',
    checked, onchange: e => {
      storage(key, e.target.checked);
      document.documentElement.classList.toggle(hiddenClass, !e.target.checked);
    } }));
}

const beginnerKey = 'openhexes.beginnerMode';
export let beginnerMode = storage(beginnerKey) === true;

const logKey = 'openhexes.showGameLog';
export const gameLogVisible = () => storage(logKey) ?? !matchMedia('(max-width: 860px)').matches;

export function boardDisplayControls(onLogChange) {
  return [
    displayToggle(t('Show dice total'), diceKey, 'hide-dice-total', 'show-dice-total', diceTotalVisible()),
    h('label', { class: 'mix-toggle' }, t('Game log'), h('input', {
      type: 'checkbox', id: 'show-game-log', checked: gameLogVisible(),
      onchange: e => {
        storage(logKey, e.target.checked);
        onLogChange?.();
      },
    })),
    shakeSetting(),
    h('label', { class: 'mix-toggle' }, t('Beginner mode'), h('input', {
      type: 'checkbox', id: 'beginner-mode', checked: beginnerMode,
      onchange: e => {
        beginnerMode = e.target.checked;
        storage(beginnerKey, beginnerMode);
        if (App.screen === 'game') App.onMeta?.();
      },
    })),
    displayToggle(t('Highlight longest road'), 'openhexes.highlightLongestRoad', 'hide-winning-road', 'highlight-longest-road'),
  ];
}

export function personalSettings() {
  const dialog = h('dialog', { class: 'modal game-dialog personal-dialog', 'aria-labelledby': 'personal-title' },
    h('div', { class: 'account-head' }, h('h2', { id: 'personal-title' }, t('Personal settings')),
      h('button', { class: 'btn ghost', onclick: () => dialog.close() }, t('Close'))),
    accountPanel(), soundControls(), colorControls(),
    App.screen !== 'game' && boardDisplayControls(),
    usageSetting(),
    h('div', { class: 'account-links' },
      h('a', { href: '/support/', target: '_blank', rel: 'noopener' }, t('Support')),
      h('a', { href: '/privacy/', target: '_blank', rel: 'noopener' }, t('Privacy policy'))));
  dialog.onclose = () => { dialog.remove(); refreshMenu(); };
  document.body.append(dialog);
  dialog.showModal();
}
