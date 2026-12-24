import { clearUsage, installUsage } from '../usage.js';
import { t } from '../i18n.js';
import { h, storage, toast } from './dom.js';

const consentKey = 'openhexes.usageConsent';
let consent, update;

export function initializeUsage(app) {
  // Local copies, previews and third-party hosts never report to production.
  if (!['https://openhexes.com', 'https://www.openhexes.com'].includes(location.origin)) return;
  consent = storage(consentKey);
  const platform = document.documentElement.hasAttribute('data-android-app') ? 'android' : 'web';
  update = installUsage(app, {
    enabled: () => consent === true,
    visible: () => document.visibilityState === 'visible',
    storage,
    async send(payload) {
      // A restored tab can run before its queued storage events arrive.
      if (consent !== true || storage(consentKey) !== true) return;
      try {
        await fetch('/api/usage', {
          method: 'POST', mode: 'same-origin', credentials: 'omit', referrerPolicy: 'no-referrer',
          redirect: 'error', cache: 'no-store', keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, platform, version: '1.1.0' }),
        });
      } catch { /* Offline games never queue analytics for later. */ }
    },
  });
  document.addEventListener('visibilitychange', update);
  window.addEventListener('storage', event => {
    if (event.key === consentKey || event.key === null) applyChoice(storage(consentKey));
  });
}

function applyChoice(value) {
  consent = value === true;
  if (!consent) clearUsage(storage);
  document.querySelector('.usage-invite')?.remove();
  const toggle = document.querySelector('#usage-toggle');
  if (toggle) toggle.checked = consent;
  update();
}

function choose(value) {
  if (storage(consentKey, value)) return applyChoice(value);
  storage(consentKey, null);
  applyChoice(false);
  toast(t('Could not save your choice. Sharing is off.'), 'error');
}

const description = () => t('Count games and active devices. Include how often you play, game length, mode, map type, platform and app version. No player or room IDs.');

export function usageInvitation() {
  if (!update || typeof consent === 'boolean') return null;
  return h('div', { class: 'usage-invite', role: 'group', 'aria-labelledby': 'usage-question', 'aria-describedby': 'usage-info' },
    h('strong', { id: 'usage-question' }, t('Share anonymous game stats?')),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => choose(true) }, t('Yes')),
    h('button', { type: 'button', class: 'btn ghost', onclick: () => choose(false) }, t('No')),
    h('small', { id: 'usage-info' }, description()));
}

export function usageSetting() {
  if (!update) return null;
  return h('div', { class: 'usage-setting' },
    h('label', { class: 'mix-toggle' }, t('Share anonymous game stats'),
      h('input', { id: 'usage-toggle', type: 'checkbox', checked: consent === true,
        'aria-describedby': 'usage-detail', onchange: event => choose(event.target.checked) })),
    h('small', { id: 'usage-detail' }, description()));
}
