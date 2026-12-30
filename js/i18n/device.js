import es from './es.js';

// Additional language pairs documented at https://developer.chrome.com/docs/ai/translator-api.
const LOCALES = 'ar bg bn cs da el fi he hi hr hu id ja kn ko lt mr nl no pl ro ru sk sl sv ta te th tr uk vi zh zh-Hant'.split(' ');
const CACHE_KEY = 'katanittes.device-translations';
const entries = Object.keys(es);
const source = JSON.stringify(entries);
let catalogVersion = 0;
for (let i = 0; i < source.length; i++) catalogVersion = (Math.imul(31, catalogVersion) + source.charCodeAt(i)) | 0;

const languageOption = id => ({ id, name: new Intl.DisplayNames([id], { type: 'language' }).of(id) });
let nativeLanguages;

export function deviceLanguages(saved) {
  if (globalThis.Translator?.create) {
    nativeLanguages ??= LOCALES.map(languageOption).sort((a, b) => a.name.localeCompare(b.name));
    return nativeLanguages;
  }
  return LOCALES.includes(saved) ? [languageOption(saved)] : [];
}

export function cachedDeviceDictionary(id, requireCurrentCatalog = false) {
  if (!LOCALES.includes(id)) return null;
  try {
    const cache = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (cache?.id === id && cache.messages && typeof cache.messages === 'object' &&
        (!requireCurrentCatalog || cache.version === catalogVersion)) return cache.messages;
  } catch {}
  return null;
}

// Translate only the bundled templates. The game substitutes player and match data afterward.
export async function translateDictionary(id) {
  const cached = cachedDeviceDictionary(id, true);
  if (cached) return cached;
  const translator = await globalThis.Translator.create({ sourceLanguage: 'en', targetLanguage: id });
  const dictionary = Object.create(null);
  try {
    for (let i = 0; i < entries.length; i += 20) {
      await translateBatch(translator, entries.slice(i, i + 20), dictionary);
    }
  } finally {
    translator.destroy?.();
  }
  if (!Object.keys(dictionary).length) throw new Error('No translations returned');
  saveDictionary(id, dictionary);
  return dictionary;
}

function saveDictionary(id, dictionary) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({ id, version: catalogVersion, messages: dictionary }));
  } catch {}
}

function prepare(batch) {
  return batch.map(english => {
    const variables = [];
    const phrase = english.trim().replace(/@?\{\w+\}/g, token => {
      variables.push(token);
      return `%${variables.length + 800}%`;
    });
    return { phrase, variables };
  });
}

async function translateBatch(translator, batch, output) {
  const prepared = prepare(batch);
  const result = await translator.translate(prepared.map(item => item.phrase).join('\n'));
  const lines = result.trim().split(/\r?\n/);
  if (lines.length !== batch.length) {
    if (batch.length < 2) return;
    const middle = Math.floor(batch.length / 2);
    await translateBatch(translator, batch.slice(0, middle), output);
    await translateBatch(translator, batch.slice(middle), output);
    return;
  }
  restore(batch, prepared, lines, output);
}

function restore(batch, prepared, lines, output) {
  batch.forEach((english, i) => {
    const { variables } = prepared[i];
    const line = lines[i].trim();
    const markers = line.match(/%8\d{2}%/g) ?? [];
    if (!line || markers.length !== variables.length || new Set(markers).size !== variables.length ||
        variables.some((_, index) => !markers.includes(`%${index + 801}%`))) return;
    const leading = english.match(/^\s*/)[0];
    const trailing = english.match(/\s*$/)[0];
    output[english] = leading + line.replace(/%8(\d{2})%/g, (_, number) => variables[Number(number) - 1]) + trailing;
  });
}

// The native batch API returns one response per request. Only the static
// catalog goes to Translation. Names, room codes and player text stay out.
export function devicePhrases() {
  return prepare(entries).map(item => item.phrase);
}

export function acceptDeviceTranslations(id, lines) {
  if (!LOCALES.includes(id) || !Array.isArray(lines) || lines.length !== entries.length ||
      lines.some(line => typeof line !== 'string')) return null;
  const messages = Object.create(null);
  restore(entries, prepare(entries), lines, messages);
  // Retain the old pack if an incomplete batch failed or was interrupted.
  if (Object.keys(messages).length < entries.length * 0.8) return null;
  saveDictionary(id, messages);
  return messages;
}
