import { LANGS, lang, setLang, t, translateDictionary } from '../i18n.js';
import { deviceLanguages } from '../i18n/device.js';
import { controlIcon } from './controlIcons.js';
import { h } from './dom.js';

const TRANSLATION_STATUS = {
  en: ['On-device translation', 'Preparing translation…', 'Translation is unavailable for this language.'],
  es: ['Traducción en el dispositivo', 'Preparando traducción…', 'La traducción no está disponible para este idioma.'],
  pt: ['Tradução no dispositivo', 'A preparar a tradução…', 'A tradução não está disponível neste idioma.'],
  fr: ['Traduction sur l’appareil', 'Préparation de la traduction…', 'La traduction n’est pas disponible pour cette langue.'],
  de: ['Übersetzung auf diesem Gerät', 'Übersetzung wird vorbereitet…', 'Für diese Sprache ist keine Übersetzung verfügbar.'],
  it: ['Traduzione sul dispositivo', 'Preparazione della traduzione…', 'La traduzione non è disponibile per questa lingua.'],
};

const option = ({ id, name }) => h('option', { value: id, lang: id }, name);

export function languagePicker(onChange, { id = 'lang', label = false } = {}) {
  const name = t('Idioma');
  const additional = deviceLanguages(lang);
  const [groupName, preparing, unavailable] = TRANSLATION_STATUS[lang] || TRANSLATION_STATUS.en;
  const status = h('p', { class: 'lang-status', role: 'status', hidden: true });
  const select = h('select', { id, 'aria-label': name, onchange: async () => {
    const value = select.value;
    if (additional.some(language => language.id === value)) {
      status.textContent = preparing;
      status.hidden = false;
      select.disabled = true;
      try {
        const messages = await translateDictionary(value);
        if (!select.isConnected) return;
        setLang(value, messages);
      } catch {
        status.textContent = unavailable;
        select.value = lang;
        select.disabled = false;
        return;
      }
    } else {
      setLang(value);
    }
    onChange();
  } }, LANGS.map(option),
  additional.length > 0 && h('optgroup', { label: groupName }, additional.map(option)));
  select.value = lang;
  return h('div', { class: 'lang-control' },
    h('label', { class: 'lang-pick', for: id },
      controlIcon('globe'), label && h('span', null, name), select),
    status);
}
