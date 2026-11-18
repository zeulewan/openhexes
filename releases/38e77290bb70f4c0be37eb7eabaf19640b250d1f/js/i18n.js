// Translations. Spanish is the source language: every text is written in Spanish in the code,
// and t() looks it up in the chosen language's dictionary (js/i18n/<lang>.js), falling back to
// the Spanish. Texts with variable parts use {placeholders}: t('Turno de {name}', { name }).
// The engine stores its messages (history, errors) as { t, p } so every client shows them in
// its own language, online included.
import en from './i18n/en.js';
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
const DICTS = { es: {}, en, pt, fr, de, it };
const KEY = 'katanittes.lang';
let deviceDictionary = null;

// Preserve existing selections. Headless engine consumers use the original source strings.
function detect() {
  try {
    const saved = localStorage.getItem(KEY);
    if (Object.hasOwn(DICTS, saved)) return saved;
    deviceDictionary = cachedDeviceDictionary(saved);
    if (deviceDictionary) return saved;
  } catch {}
  return globalThis.document ? 'en' : 'es';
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
  let out = Object.hasOwn(dict, s) ? dict[s] : deviceDictionary && Object.hasOwn(en, s) ? en[s] : s;
  if (p) out = out.replace(/\{(\w+)\}/g, (m, k) => (k in p ? (p[k] && p[k].t ? tx(p[k]) : p[k]) : m));
  return out;
}

// marks a text kept in a module-level constant so the extractor finds it; translate it with t() when shown
export const tk = s => s;

// a message from the engine: a plain Spanish string or { t: template, p: values }. Its text values
// are engine words (an event or card name) and get translated too.
export function tx(m) {
  if (!m || typeof m !== 'object') return t(m);
  const p = {};
  for (const k in m.p || {}) p[k] = typeof m.p[k] === 'string' ? t(m.p[k]) : m.p[k];
  return t(m.t, p);
}
