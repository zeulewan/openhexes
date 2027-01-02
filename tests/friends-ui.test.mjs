import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { languageOption } from '../js/ui/languagePicker.js';
import { LANGS } from '../js/i18n.js';
import { deviceLanguages } from '../js/i18n/device.js';
import { App } from '../js/app.js';
import { activeRoomCode, friendList, canJoinInvitation } from '../js/ui/friends.js';
import { friendCount, friendsButton, initializeAccount, initializeDiceTotal, openFriends } from '../js/ui/personal.js';

const profile = { username: 'Alice', generation: '5222222222222222' };
const room = { server: true, synced: true, active: true, code: 'H2J3K4' };
const empty = { friends: [], incoming: [], outgoing: [], blocked: [], invites: [] };

test('only active server rooms can be shared, and invitations cannot replace local or online games', () => {
  assert.equal(activeRoomCode(room), room.code);
  for (const change of [{ synced: false }, { reconnecting: true }, { server: false }, { active: false }, { code: 'ABC23' }]) {
    assert.equal(activeRoomCode({ ...room, ...change }), null);
  }
  for (const screen of ['menu', 'online']) {
    assert.equal(canJoinInvitation({ screen }), true);
    assert.equal(canJoinInvitation({ screen, state: {} }), false);
    assert.equal(canJoinInvitation({ screen, net: room }), false);
  }
  assert.equal(canJoinInvitation({ screen: 'game' }), false);
});

test('a snapshot discards extra fields and expired invites and rejects malformed room codes', () => {
  const invite = { username: 'Alice', code: room.code, expires: 100 };
  const snapshot = { ...empty, invites: [invite], friends: [profile] };
  assert.deepEqual(friendList(snapshot, 99999), { ...snapshot, friends: [{ username: 'Alice' }] });
  assert.deepEqual(friendList(snapshot, 100000).invites, []);
  for (const code of ['ABCDE', '000000', 'ABCD23 ', {}]) {
    assert.throws(() => friendList({ ...snapshot, invites: [{ ...invite, code }] }), /offline/);
  }
  assert.throws(() => friendList({ ...empty, incoming: [{ username: 'a'.repeat(25) }] }), /offline/);
});

// Exercise the real dialog handlers and account request path without browser
// credentials, remote services or persistent storage.
class Element extends EventTarget {
  nodeType = 1;
  classList = { toggle() {} };
  children = [];
  constructor(tag) { super(); this.tag = tag; }
  setAttribute(key, value) { this[key] = value; }
  removeAttribute(key) { delete this[key]; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  find(key, value) { return this[key] === value ? this : this.children.map(n => n.find?.(key, value)).find(Boolean); }
  contains() { return false; }
  focus() {}
  select() {}
  showModal() { this.open = true; }
  close() { this.open = false; this.dispatchEvent(new Event('close')); }
  remove() {}
}

function setup(t) {
  const sent = [];
  const counts = [];
  const client = { data: empty };
  const body = new Element('body');
  const document = globalThis.document = Object.assign(new EventTarget(), {
    body, createElement: tag => new Element(tag), createElementNS: (_, tag) => new Element(tag),
    createTextNode: textContent => ({ nodeType: 3, textContent }),
    querySelectorAll: () => [],
    querySelector: selector => selector.includes('dialog.friends-dialog') ? body.children.at(-1) : null,
  });
  document.addEventListener('friends-changed', e => counts.push(e.detail.count));
  globalThis.localStorage = { getItem: key => key === 'openhexes.signedIn' ? '"Alice"' : null, setItem() {} };
  globalThis.window = new EventTarget();
  globalThis.confirm = () => false;
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    if (path === '/api/account/me') return Response.json(profile);
    const data = JSON.parse(init.body);
    sent.push({ path, init, data });
    return Response.json(data.action === 'count' ? { count: 2 } : client.data);
  });
  App.screen = 'menu';
  const expire = () => globalThis.window.dispatchEvent(Object.assign(new Event('storage'), { key: 'openhexes.signedIn' }));
  t.after(() => {
    expire();
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.localStorage;
    delete globalThis.confirm;
    App.screen = App.net = null;
  });
  return { client, sent, counts, body, expire };
}

test('search is explicit, uses account identity and needs a second action to send a request', async t => {
  const { client, sent, body, expire } = setup(t);
  assert.equal(await friendCount(), 0);
  assert.equal(friendsButton(), null);
  assert.equal(sent.length, 0);
  initializeAccount();
  assert.equal(await friendCount(), 2);
  const [{ path, init, data }] = sent;
  assert.equal(path, '/api/account/friends');
  assert.equal(init.method, 'POST');
  assert.equal(init.credentials, 'same-origin');
  assert.equal(init.headers['X-OpenHexes'], '1');
  assert.deepEqual(data, { ...profile, action: 'count' });
  openFriends();
  await setImmediate();
  const dialog = body.children.at(-1);
  const target = dialog.find('id', 'friend-username');
  const submit = () => dialog.find('tag', 'form').dispatchEvent(new Event('submit', { cancelable: true }));
  target.value = 'Alice';
  submit();
  target.value = 'a'.repeat(25);
  submit();
  assert.equal(sent.length, 2);
  target.value = 'real-account';
  target.dispatchEvent(new Event('input'));
  await setImmediate();
  assert.equal(sent.length, 2);
  client.data = { username: 'Real-Account' };
  submit();
  submit();
  await setImmediate();
  assert.equal(sent.length, 3);
  assert.deepEqual(sent.at(-1).data, { ...profile, action: 'search', target: 'real-account' });
  const send = dialog.find('data-action', 'request');
  assert.equal(send['aria-label'], 'Send request · Real-Account');
  client.data = { ...empty, outgoing: [{ username: 'Real-Account' }] };
  send.dispatchEvent(new Event('click'));
  await setImmediate();
  assert.deepEqual(sent.at(-1).data, { ...profile, action: 'request', target: 'Real-Account' });
  assert.equal(target.value, '');
  expire();
  assert.equal(dialog.open, false);
  assert.equal(await friendCount(), 0);
});

test('invites share only the room code and enter the existing join flow as the signed-in player', async t => {
  const { client, sent, counts, body } = setup(t);
  const guest = { username: 'Kai' };
  client.data = { ...empty, incoming: [{ username: 'Bob' }], friends: [guest],
    invites: [{ ...guest, code: room.code, expires: Math.floor(Date.now() / 1000) + 300 }] };
  initializeAccount();
  await friendCount();
  App.net = { ...room, token: 'private' };
  openFriends();
  await setImmediate();
  const dialog = body.children.at(-1);
  assert.deepEqual(counts, [2]);
  assert.equal(dialog.find('aria-label', 'Join · ' + room.code), undefined);
  dialog.find('data-action', 'invite').dispatchEvent(new Event('click'));
  await setImmediate();
  assert.deepEqual(sent.at(-1).data, { ...profile, action: 'invite', target: guest.username, code: room.code });
  dialog.close();
  const go = t.mock.method(App, 'go', () => {});
  for (const spectating of [true, false]) {
    App.net = null;
    openFriends();
    await setImmediate();
    const join = body.children.at(-1).find('aria-label', (spectating ? 'Watch as spectator' : 'Join') + ' · ' + room.code);
    App.net = room;
    join.dispatchEvent(new Event('click'));
    App.net = null;
    join.dispatchEvent(new Event('click'));
    assert.deepEqual(go.mock.calls.at(-1).arguments, ['online', { code: room.code, spectating, server: true, name: profile.username }]);
  }
  assert.equal(go.mock.callCount(), 2);
});

test('changing the input drops any old result, including in-flight and mismatched responses', async t => {
  const { client, body } = setup(t);
  initializeAccount();
  await friendCount();
  openFriends();
  await setImmediate();
  const dialog = body.children.at(-1);
  const target = dialog.find('id', 'friend-username');
  const submit = () => dialog.find('tag', 'form').dispatchEvent(new Event('submit', { cancelable: true }));
  target.value = 'Bob';
  client.data = { username: 'Bob' };
  submit();
  target.value = 'Bobby';
  target.dispatchEvent(new Event('input'));
  await setImmediate();
  assert.equal(dialog.find('data-action', 'request'), undefined);
  submit();
  await setImmediate();
  assert.equal(dialog.find('data-action', 'request'), undefined);
  client.data = { username: 'Bobby' };
  submit();
  await setImmediate();
  assert.ok(dialog.find('data-action', 'request'));
  target.value = 'Bob';
  target.dispatchEvent(new Event('input'));
  assert.equal(dialog.find('data-action', 'request'), undefined);
});

test('all menu and device options retain native labels beside flags', t => {
  setup(t);
  globalThis.Translator = { create() { throw new Error('Unexpected translation'); } };
  t.after(() => { delete globalThis.Translator; });
  for (const item of [...LANGS, ...deviceLanguages()]) {
    const option = languageOption(item);
    assert.equal(option.value, item.id);
    assert.equal(option.lang, item.id);
    const text = option.children[0].textContent;
    assert.match(text, /^\p{Regional_Indicator}{2} /u);
    assert.equal(text.slice(5), item.name);
  }
});

test('the dice total follows the desktop layout until the player sets a preference', t => {
  setup(t);
  const layout = Object.assign(new EventTarget(), { matches: false });
  globalThis.matchMedia = () => layout;
  t.after(() => { delete globalThis.matchMedia; });
  const checkbox = {};
  let hidden;
  globalThis.document.getElementById = () => checkbox;
  globalThis.document.documentElement = { classList: { toggle(name, value) {
    assert.equal(name, 'hide-dice-total');
    hidden = value;
  } } };
  initializeDiceTotal();
  assert.equal(hidden, true);
  assert.equal(checkbox.checked, false);
  layout.matches = true;
  layout.dispatchEvent(new Event('change'));
  assert.equal(hidden, false);
  assert.equal(checkbox.checked, true);
  for (const chosen of [false, true]) {
    globalThis.localStorage.getItem = key => key === 'openhexes.diceTotal' ? JSON.stringify(chosen) : null;
    layout.matches = !chosen;
    layout.dispatchEvent(new Event('change'));
    assert.equal(hidden, !chosen);
    assert.equal(checkbox.checked, chosen);
  }
});
