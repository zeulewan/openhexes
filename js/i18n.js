// English templates travel with game messages so each client can translate them locally.
import es from './i18n/es.js';
import pt from './i18n/pt.js';
import fr from './i18n/fr.js';
import de from './i18n/de.js';
import it from './i18n/it.js';
import { cachedDeviceDictionary, translateDictionary } from './i18n/device.js';

export const LANGS = [
  { id: 'en', name: 'English' },
  { id: 'es', name: 'Español' },
  { id: 'pt', name: 'Português' },
  { id: 'fr', name: 'Français' },
  { id: 'de', name: 'Deutsch' },
  { id: 'it', name: 'Italiano' },
];
const DICTS = { en: {}, es, pt, fr, de, it };
// Existing matches and device translation caches can still contain the old Spanish keys.
const legacyEnglish = new Map(Object.entries(es).map(([key, spanish]) => [spanish, key]));
legacyEnglish.set('🗑️ ¡Salió 7! Descartando ({n} pendiente)', '🗑️ A 7! Discarding ({n} pending)');
const KEY = 'katanittes.lang';
let deviceDictionary = null;

function detect() {
  try {
    const saved = localStorage.getItem(KEY);
    if (Object.hasOwn(DICTS, saved)) return saved;
    deviceDictionary = cachedDeviceDictionary(saved);
    if (deviceDictionary) return saved;
  } catch {}
  return 'en';
}

export let lang = detect();
function updateDocumentLanguage() {
  if (!globalThis.document) return;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' || lang === 'he' ? 'rtl' : 'ltr';
}
updateDocumentLanguage();

export function setLang(id, dictionary = null) {
  if (!Object.hasOwn(DICTS, id) && !dictionary) return;
  try {
    localStorage.setItem(KEY, id);
  } catch {}
  lang = id;
  deviceDictionary = dictionary;
  updateDocumentLanguage();
}

export { translateDictionary };

// values are put in as they are (player names stay untouched); a value that is itself an engine
// message ({ t, p }) is translated
export function t(s, p) {
  if (s == null) return '';
  const dict = deviceDictionary || DICTS[lang];
  const key = Object.hasOwn(es, s) ? s : legacyEnglish.get(s) ?? s;
  const oldKey = es[key];
  let out = Object.hasOwn(dict, key) ? dict[key]
    : deviceDictionary && oldKey && Object.hasOwn(dict, oldKey) ? dict[oldKey] : key;
  if (p) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in p ? (p[k] && p[k].t ? tx(p[k]) : p[k]) : m));
  return out;
}

// marks a text kept in a module-level constant so the extractor finds it; translate it with t() when shown
export const tk = s => s;

// Message parameters may include an event, card, or resource name that also needs translation.
export function tx(m) {
  if (!m || typeof m !== 'object') return t(m);
  const p = {};
  for (const k in m.p || {}) p[k] = typeof m.p[k] === 'string' ? t(m.p[k]) : m.p[k];
  return t(m.t, p);
}
