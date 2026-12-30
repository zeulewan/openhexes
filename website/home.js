import { lang, t } from 'game/i18n.js';
import { h, storage } from 'game/ui/dom.js';
import { creditLine, showHelp } from 'game/ui/help.js';
import { controlIcon } from 'game/ui/controlIcons.js';

// The public page uses server room totals. Older games import these hooks
// for device reports. The homepage import map replaces only that module.
export function initializeUsage() {}
export function usageInvitation() { return null; }
export function usageSetting() { return null; }

const app = document.getElementById('app');
const tagline = document.getElementById('tagline');
const links = document.getElementById('settings-links').content;
const settingsText = {
  en: 'Settings', de: 'Einstellungen', es: 'Ajustes', fr: 'Paramètres', it: 'Impostazioni', pt: 'Configurações',
};
const home = new URL(location.href);
const isInvitation = home.searchParams.has('sala') || home.searchParams.has('mapa');
const devKey = 'openhexes.developerMode';
const devText = {
  en: 'Developer mode', de: 'Entwicklermodus', es: 'Modo de desarrollador',
  fr: 'Mode développeur', it: 'Modalità sviluppatore', pt: 'Modo de desenvolvedor',
};
let developer = storage(devKey) === true;
let signedIn = false;
let closingSettings = false;
let refreshTools;

// Keep the original actions and translations. Reattach them when the user
// changes settings, without restarting the board or replacing the name field.
function prepareTools(menu) {
  const tools = menu.querySelector('.menu-tools');
  const local = menu.querySelector('.menu-play:not(.primary)');
  const action = name => Array.from(tools.children).find(button => button.textContent.trim() === t(name));
  const editor = action('Map editor');
  const demo = action('Watch a bot game');
  refreshTools = () => {
    const visible = [signedIn && editor, developer && demo].filter(Boolean);
    tools.replaceChildren(...visible);
    const buttons = menu.querySelector('.menu-buttons');
    if (developer) buttons.append(local);
    else local.remove();
    if (visible.length) buttons.append(tools);
    else tools.remove();
  };
  refreshTools();
  // On successful restore or expiration the client refreshes the kingdom.
  // Closing the settings dialog also fires this event. The account panel
  // handles that case separately, since an offline remembered name can be stale.
  menu.querySelector('.menu-kingdom').addEventListener('profile-loaded', () => {
    if (closingSettings) return;
    signedIn = Boolean(storage('openhexes.signedIn'));
    refreshTools();
  });
}

function renameSettings(container) {
  for (const button of container.querySelectorAll('button')) {
    if (button.textContent.trim() === t('Personal settings')) {
      button.replaceChildren(controlIcon('settings'), settingsText[lang] || settingsText.en);
    }
  }
}

function addSettings(dialog) {
  dialog.querySelector('#personal-title').textContent = settingsText[lang] || settingsText.en;
  const help = h('button', { type: 'button', id: 'menu-help', class: 'btn ghost', onclick: showHelp },
    controlIcon('help'), t('How to play'));
  const toggle = h('input', { id: 'developer-mode', type: 'checkbox', checked: developer, onchange() {
    developer = toggle.checked;
    storage(devKey, developer);
    refreshTools?.();
  } });
  dialog.querySelector('.account-head').after(help);
  dialog.querySelector('.account-links').replaceWith(
    h('label', { class: 'mix-toggle' }, devText[lang] || devText.en, toggle),
    h('div', { class: 'settings-resources' }, links.cloneNode(true), creditLine()));
  // Use the session confirmed by the account panel, including sign-in with
  // storage blocked, sign-out, deletion or an unsuccessful restore.
  const account = dialog.querySelector('.account-panel');
  const sync = () => {
    signedIn = !!account.querySelector('.account-stats');
    refreshTools?.();
  };
  const observer = new MutationObserver(sync);
  observer.observe(account, { childList: true });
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
    screen.querySelector('.menu-downloads')?.remove();
    screen.querySelector('.menu-foot')?.remove();
    renameSettings(screen.querySelector('.menu-top-actions'));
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
  if (event.key === 'openhexes.signedIn' || event.key === null) signedIn = false;
  if (event.key === devKey || event.key === 'openhexes.signedIn' || event.key === null) refreshTools?.();
});

new MutationObserver(updateMenu).observe(app, { childList: true });
new MutationObserver(changes => {
  for (const change of changes) {
    for (const node of change.addedNodes) {
      if (node.matches?.('dialog.personal-dialog')) addSettings(node);
      else if (node.matches?.('dialog.game-dialog')) renameSettings(node);
    }
  }
}).observe(document.body, { childList: true });
