import { App } from '../app.js';
import { t, tk } from '../i18n.js';
import { controlIcon } from './controlIcons.js';
import { h, toast } from './dom.js';

const usernamePattern = /^[a-zA-Z0-9_-]{3,24}$/;
const roomPattern = /^[A-HJ-NP-Z2-9]{6}$/;
const errors = {
  expired: tk('Please sign in again.'),
  slow: tk('Too many requests. Try again in a minute.'),
  invalid: tk('Enter an exact username.'),
  unavailable: tk('That username is unavailable.'),
  friendLimit: tk('Too many friends or requests.'),
  notFriends: tk('Your friends list changed. Refresh and try again.'),
  stale: tk('Your friends list changed. Refresh and try again.'),
  offline: tk('Friends are unavailable. Try again later.'),
};
const labels = {
  request: tk('Send request'), accept: tk('Accept'), decline: tk('Decline'), cancel: tk('Cancel request'),
  remove: tk('Remove friend'), block: tk('Block'), unblock: tk('Unblock'),
  invite: tk('Invite'), dismiss: tk('Dismiss'),
};

// The server returns a complete snapshot per action. Never cache it in the
// guest profile, game state or storage, or treat a room name as a login.
export function friendList(data, now = Date.now()) {
  const result = {};
  for (const key of ['friends', 'incoming', 'outgoing', 'blocked', 'invites']) {
    if (!Array.isArray(data?.[key])) throw new Error('offline');
    result[key] = data[key].map(entry => {
      if (typeof entry?.username !== 'string' || !usernamePattern.test(entry.username)) throw new Error('offline');
      const { username, code, expires } = entry;
      if (key !== 'invites') return { username };
      if (typeof code !== 'string' || !roomPattern.test(code) || !Number.isSafeInteger(expires)) throw new Error('offline');
      return { username, code, expires };
    });
  }
  result.invites = result.invites.filter(item => item.expires * 1000 > now);
  return result;
}

export function activeRoomCode(net) {
  return net?.server && net.active && net.synced && !net.reconnecting && roomPattern.test(net.code) ? net.code : null;
}

// Recheck at click time. A lobby may have started while the panel was open.
export function canJoinInvitation(app) {
  return !app.net && !app.state && (app.screen === 'menu' || app.screen === 'online');
}

export function showFriends({ username, verified, request }) {
  const title = h('h2', { id: 'friends-title', tabindex: -1, autofocus: true }, t('Friends'));
  const refresh = h('button', { type: 'button', class: 'btn ghost', 'aria-label': t('Refresh'), title: t('Refresh'),
    onclick: () => run('list') }, controlIcon('reopen'));
  const status = h('div', { role: 'status', class: 'friends-status' });
  const lists = h('div', { class: 'friends-lists' });
  const result = h('ul', { class: 'friends-result', 'aria-live': 'polite' });
  const target = h('input', {
    type: 'text', dir: 'ltr', id: 'friend-username', autocomplete: 'off', autocorrect: 'off',
    autocapitalize: 'none', spellcheck: 'false', placeholder: t('Exact username'),
    oninput: () => {
      target.removeAttribute('aria-invalid');
      result.replaceChildren();
      message('');
    },
  });
  const form = h('form', { class: 'friends-add', onsubmit: event => {
    event.preventDefault();
    const name = target.value.trim();
    if (!usernamePattern.test(name) || name.toLowerCase() === username.toLowerCase()) {
      target.setAttribute('aria-invalid', 'true');
      target.focus();
      return message(t(errors.invalid), true);
    }
    run('search', name);
  } },
  h('label', { for: target.id }, t('Add friend')),
  h('div', { class: 'friends-actions' }, target,
    h('button', { class: 'btn primary', type: 'submit' }, t('Search'))), result);

  let snapshot;
  let expiry;
  const dialog = h('dialog', {
    class: 'modal game-dialog friends-dialog', 'aria-labelledby': title.id,
    onkeydown: e => { if (e.key === 'Escape') e.stopPropagation(); },
    onclose: () => { clearTimeout(expiry); dialog.remove(); },
  },
  h('header', null, h('div', null, title, h('bdi', { dir: 'ltr' }, username)), refresh,
    h('button', { class: 'btn ghost', type: 'button', onclick: () => dialog.close() }, t('Close'))),
  status, h('div', { class: 'friends-scroll' }, form, lists));

  function message(text, error = false) {
    status.textContent = text;
    status.classList.toggle('error', error);
  }

  function join(invite, spectating) {
    if (!verified() || !dialog.open || refresh.disabled) return;
    if (invite.expires * 1000 <= Date.now()) return message(t('Invitation expired.'), true);
    if (!canJoinInvitation(App)) return message(t('Leave your current game or room before joining another.'), true);
    dialog.close();
    document.querySelector('dialog.personal-dialog[open]')?.close();
    App.go('online', { code: invite.code, spectating, server: true, name: username });
  }

  function actionButton(action, name, code) {
    const label = t(labels[action]);
    const style = ['request', 'accept', 'invite'].includes(action) ? 'primary' : 'ghost';
    return h('button', { type: 'button', class: 'btn ' + style, 'data-action': action,
      'aria-label': label + ' · ' + name, onclick: () => run(action, name, code) }, label);
  }

  function showMatch(name, response) {
    if (typeof response?.username !== 'string' || !usernamePattern.test(response.username) || response.username.toLowerCase() !== name.toLowerCase()) {
      throw new Error('offline');
    }
    const match = response.username;
    const includes = entries => entries?.some(entry => entry.username === match);
    const state = includes(snapshot?.friends) ? t('Friends')
      : includes(snapshot?.outgoing) ? t('Sent requests')
        : includes(snapshot?.incoming) ? t('Friend requests') : null;
    result.replaceChildren(h('li', null, h('bdi', { dir: 'ltr' }, match),
      state || h('div', { class: 'friends-actions' }, actionButton('request', match), actionButton('block', match))));
    message('');
  }

  function draw(data) {
    if (!verified() || !dialog.open) return;
    snapshot = data;
    const { friends, incoming, outgoing, blocked, invites } = data;
    const code = activeRoomCode(App.net);
    const canJoin = canJoinInvitation(App);
    const focused = lists.contains(document.activeElement);
    lists.replaceChildren();
    function section(label, entries, actions, hint) {
      if (!entries.length && entries !== friends) return;
      lists.append(h('section', null,
        h('h3', null, label, h('span', null, entries.length)),
        hint && h('p', null, hint),
        entries.length ? h('ul', null, entries.map(entry => h('li', null,
          h('bdi', { dir: 'ltr' }, entry.username),
          entry.code && h('code', { dir: 'ltr' }, entry.code),
          h('div', { class: 'friends-actions' }, actions(entry))))) : h('p', null, t('No friends yet.'))));
    }
    section(t('Invitations'), invites, item => [
      canJoin && h('button', { type: 'button', class: 'btn primary', onclick: () => join(item, false),
        'aria-label': t('Join') + ' · ' + item.code }, t('Join')),
      canJoin && h('button', { type: 'button', class: 'btn', onclick: () => join(item, true),
        'aria-label': t('Watch as spectator') + ' · ' + item.code }, t('Watch as spectator')),
      actionButton('dismiss', item.username),
    ], canJoin ? t('Invitations expire in 15 minutes.') : t('Leave your current game or room before joining another.'));
    section(t('Friend requests'), incoming, item => [
      actionButton('accept', item.username), actionButton('decline', item.username), actionButton('block', item.username),
    ]);
    section(t('Friends'), friends, item => [
      code && actionButton('invite', item.username, code),
      actionButton('remove', item.username), actionButton('block', item.username),
    ], code && t('Room code') + ' · ' + code + ' · ' + t('Invitations expire in 15 minutes.'));
    section(t('Sent requests'), outgoing, item => actionButton('cancel', item.username));
    section(t('Blocked players'), blocked, item => actionButton('unblock', item.username));
    if (focused) title.focus({ preventScroll: true });

    clearTimeout(expiry);
    if (invites.length) {
      const until = Math.min(...invites.map(item => item.expires)) * 1000 - Date.now();
      expiry = setTimeout(() => draw(friendList(data)), until);
    }
    document.dispatchEvent(new CustomEvent('friends-changed', { detail: { count: incoming.length + invites.length } }));
  }

  async function run(action, name, code) {
    if (refresh.disabled || !verified() || !dialog.open) return;
    if (action === 'invite' && code !== activeRoomCode(App.net)) return message(t(errors.offline), true);
    if (action === 'remove' && !confirm(t('Remove {name} from your friends?', { name }))) return;
    if (action === 'block' && !confirm(t('Block {name}?', { name }))) return;
    if (action === 'search' || action === 'list') result.replaceChildren();
    refresh.disabled = true;
    lists.setAttribute('aria-busy', 'true');
    message(t('Connecting…'));
    try {
      const response = await request(action, name, code);
      if (!verified() || !dialog.open) return;
      if (action === 'search') {
        if (target.value.trim() === name) showMatch(name, response);
        return;
      }
      const data = friendList(response);
      result.replaceChildren();
      if ((action === 'request' || action === 'block') && target.value.trim().toLowerCase() === name.toLowerCase()) target.value = '';
      // A reciprocal request can be accepted immediately.
      const sent = action === 'request' && data.outgoing.some(item => item.username.toLowerCase() === name.toLowerCase());
      message(sent ? t('Request sent') : action === 'invite' ? t('Invitation sent') : '');
      draw(data);
    } catch (error) {
      if (error.message === 'expired' || !verified()) {
        if (dialog.open) dialog.close();
        toast(t(errors.expired), 'error');
      } else if (action !== 'search' || target.value.trim() === name) {
        message(t(errors[error.message] || errors.offline), true);
      }
    } finally {
      refresh.disabled = false;
      lists.removeAttribute('aria-busy');
    }
  }

  document.body.append(dialog);
  dialog.showModal();
  run('list');
}
