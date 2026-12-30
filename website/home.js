import { lang, t } from 'game/i18n.js';
import { h, s, storage } from 'game/ui/dom.js';
import { creditLine, showHelp } from 'game/ui/help.js';
import { controlIcon } from 'game/ui/controlIcons.js';
import { personalSettings } from 'game/ui/personal.js';

// The public page uses server room totals. Older games import these hooks
// for device reports. The homepage import map replaces only that module.
export function initializeUsage() {}
export function usageInvitation() { return null; }
export function usageSetting() { return null; }

const app = document.getElementById('app');
const tagline = document.getElementById('tagline');
const links = document.getElementById('settings-links').content;
const downloads = document.getElementById('downloads');
const home = new URL(location.href);
const isInvitation = home.searchParams.has('sala') || home.searchParams.has('mapa');
const devKey = 'openhexes.developerMode';
const devText = {
  en: 'Developer mode', de: 'Entwicklermodus', es: 'Modo de desarrollador',
  fr: 'Mode développeur', it: 'Modalità sviluppatore', pt: 'Modo de desenvolvedor',
};
let developer = storage(devKey) === true;
let username = '';
let closingSettings = false;
let refreshTools;

// Keep the original actions and translations. Reattach them when the user
// changes settings, without restarting the board.
function prepareTools(menu) {
  const top = menu.querySelector('.menu-top-actions');
  const kingdom = menu.querySelector('.menu-kingdom');
  const [settings, appearance] = top.querySelectorAll('button');
  for (const [button, icon, label] of [[settings, 'settings', t('Settings')], [appearance, 'appearance', t('Appearance')]]) {
    button.id = 'menu-' + icon;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.replaceChildren(controlIcon(icon), h('span', null, label));
  }
  const login = h('button', { id: 'menu-account', type: 'button', class: 'btn ghost', 'aria-haspopup': 'dialog',
    onclick() {
      personalSettings();
      document.querySelector('dialog.personal-dialog[open]').classList.add('account-dialog');
    } });
  top.prepend(login);
  const tools = menu.querySelector('.menu-tools');
  const local = menu.querySelector('.menu-play:not(.primary)');
  const action = name => Array.from(tools.children).find(button => button.textContent.trim() === t(name));
  const editor = action('Map editor');
  const demo = action('Watch a bot game');
  refreshTools = () => {
    login.textContent = username || (lang === 'en' ? 'Log in' : t('Sign in'));
    login.toggleAttribute('data-signed-in', !!username);
    login.title = username ? t('Account') : login.textContent;
    const visible = [username && editor, developer && demo].filter(Boolean);
    tools.replaceChildren(...visible);
    const buttons = menu.querySelector('.menu-buttons');
    if (developer) buttons.append(local);
    else local.remove();
    if (visible.length) buttons.append(tools);
    else tools.remove();
  };
  // Keep the pinned client's profile event target. Name entry already lives
  // in the room setup, and the account dialog owns the flag editor.
  kingdom.hidden = true;
  kingdom.replaceChildren();
  refreshTools();
  // On successful restore or expiration the client refreshes the kingdom.
  // Closing the settings dialog also fires this event. The account panel
  // handles that case separately, since an offline remembered name can be stale.
  kingdom.addEventListener('profile-loaded', () => {
    kingdom.replaceChildren();
    if (!closingSettings) username = storage('openhexes.signedIn')?.split('.')[0] || '';
    refreshTools();
  });
}

// The pinned account form predates the shorter signup limit. Validate the
// whole field in each mode so pasting an existing username never shortens it.
function configureUsername(form) {
  const field = form.querySelector('input[autocomplete="username"]');
  const hint = form.querySelector('p');
  const status = form.closest('.account-panel').querySelector('.account-status');
  const loginHint = hint.firstChild.textContent;
  const signupHint = loginHint.replace('24', '16');
  hint.firstChild.textContent = signupHint;
  field.removeAttribute('maxlength');
  function updateLimit() {
    field.pattern = '[A-Za-z0-9_\\-]{3,' + (hint.hidden ? 24 : 16) + '}';
    field.title = hint.hidden ? loginHint : signupHint;
  }
  updateLimit();
  form.querySelector('.row button[type="button"]').addEventListener('click', updateLimit);
  field.addEventListener('invalid', () => { status.textContent = field.title; });
  field.addEventListener('input', () => { status.textContent = ''; });
}

const passwordLabels = {
  en: ['Show password', 'Hide password'], de: ['Passwort anzeigen', 'Passwort ausblenden'],
  es: ['Mostrar contraseña', 'Ocultar contraseña'], fr: ['Afficher le mot de passe', 'Masquer le mot de passe'],
  it: ['Mostra password', 'Nascondi password'], pt: ['Mostrar senha', 'Ocultar senha'],
};

function passwordControl(field) {
  const form = field.form;
  const labels = passwordLabels[lang] || passwordLabels.en;
  const icon = controlIcon('eye');
  icon.append(s('path', { class: 'eye-slash', d: 'M3 3l18 18' }));
  field.id = form.matches('.account-signin') ? 'account-password' : 'delete-account-password';
  const button = h('button', { class: 'password-reveal', type: 'button', 'aria-controls': field.id,
    onmousedown: event => event.preventDefault(), onclick: () => reveal(field.type === 'password'),
  }, icon);
  function reveal(shown) {
    field.type = shown ? 'text' : 'password';
    button.title = labels[Number(shown)];
    button.setAttribute('aria-label', button.title);
  }
  const label = field.closest('label');
  label.htmlFor = field.id;
  const group = h('div', { class: 'password-control' });
  label.replaceWith(group);
  group.append(label, h('div', { class: 'password-field' }, field, button));
  reveal(false);
  form.querySelector('.row button[type="button"]')?.addEventListener('click', () => reveal(false));
  form.closest('details')?.addEventListener('toggle', () => reveal(false));
}

function addSettings(dialog) {
  const accountOnly = dialog.classList.contains('account-dialog');
  const heading = dialog.querySelector('.account-head');
  const panel = dialog.querySelector('.account-panel');
  dialog.querySelector('#personal-title').textContent = t(accountOnly ? 'Account' : 'Settings');
  if (accountOnly) {
    // Reuse the pinned client's original form, validation and account editor.
    dialog.replaceChildren(heading, panel);
    heading.querySelector('button').focus({ preventScroll: true });
  } else {
    if (app.querySelector(':scope > .menu')) panel.remove();
    const help = h('button', { type: 'button', id: 'menu-help', class: 'btn ghost', onclick: showHelp },
      controlIcon('help'), t('How to play'));
    const toggle = h('input', { id: 'developer-mode', type: 'checkbox', checked: developer, onchange() {
      developer = toggle.checked;
      storage(devKey, developer);
      refreshTools?.();
    } });
    heading.after(help);
    dialog.querySelector('.account-links').replaceWith(
      h('label', { class: 'mix-toggle' }, devText[lang] || devText.en, toggle),
      h('div', { class: 'settings-resources' }, links.cloneNode(true), creditLine()));
  }
  // Only trust the account view after the client's session check has settled.
  // A remembered username by itself cannot establish an active session.
  let configuredForm;
  const sync = () => {
    if (!dialog.contains(panel)) return;
    // This release passes a null record to replaceChildren for new accounts.
    const record = panel.querySelector('.account-stats')?.nextSibling;
    if (record?.nodeType === Node.TEXT_NODE && record.data === 'null') record.remove();
    for (const field of panel.querySelectorAll('input[type="password"]:not([id])')) passwordControl(field);
    const form = panel.querySelector('.account-signin');
    if (panel.querySelector('.account-stats')) username = panel.querySelector('.account-head strong').textContent;
    else if (form) {
      username = '';
      if (form !== configuredForm) configureUsername(form);
      configuredForm = form;
    }
    refreshTools?.();
  };
  const observer = new MutationObserver(sync);
  if (dialog.contains(panel)) {
    // Keep the form mounted while its request finishes and the session updates.
    const close = heading.querySelector('button');
    const busy = new MutationObserver(() => { close.disabled = panel.inert; });
    busy.observe(panel, { attributes: true, attributeFilter: ['inert'] });
    dialog.addEventListener('cancel', event => { if (panel.inert) event.preventDefault(); });
    dialog.addEventListener('close', () => busy.disconnect(), { once: true });
    observer.observe(panel, { childList: true });
    sync();
  }
  dialog.addEventListener('close', () => {
    observer.disconnect();
    closingSettings = true;
    sync();
  }, { capture: true, once: true });
  dialog.addEventListener('close', () => { closingSettings = false; }, { once: true });
}

function updateMenu() {
  const screen = app.firstElementChild;
  if (!screen || screen.id === 'loading') return;
  const menu = screen.matches('.menu');
  refreshTools = null;
  if (menu) {
    screen.querySelector('.logo').append(tagline);
    screen.querySelector('.menu-downloads')?.replaceWith(downloads);
    screen.querySelector('.menu-foot')?.remove();
    prepareTools(screen);
  }
  // The pinned game path keeps existing room and shared-map invitations valid.
  const path = menu && !isInvitation ? home.pathname : app.dataset.release;
  if (location.pathname !== path) history.replaceState(history.state, '', path + home.search + home.hash);
}

window.addEventListener('storage', event => {
  if (event.key === devKey || event.key === null) {
    developer = storage(devKey) === true;
    const toggle = document.getElementById('developer-mode');
    if (toggle) toggle.checked = developer;
  }
  if (event.key === 'openhexes.signedIn' || event.key === null) username = '';
  if (event.key === devKey || event.key === 'openhexes.signedIn' || event.key === null) refreshTools?.();
});

new MutationObserver(updateMenu).observe(app, { childList: true });
new MutationObserver(changes => {
  for (const change of changes) {
    for (const node of change.addedNodes) {
      if (node.matches?.('dialog.personal-dialog')) addSettings(node);
    }
  }
}).observe(document.body, { childList: true });

// BoardView consumes pointer gestures and wheel events on playable boards.
// Keep browser scrolling intact everywhere else, including modal dialogs.
document.addEventListener('gesturestart', event => event.preventDefault(), { passive: false });
document.addEventListener('wheel', event => {
  if (event.ctrlKey && !event.target.closest?.('.board-wrap .board-svg')) event.preventDefault();
}, { passive: false });
