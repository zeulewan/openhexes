import { LANGS, lang, setLang, t, translateDictionary } from '../i18n.js';
import { deviceLanguages } from '../i18n/device.js';
import { h } from './dom.js';

// Keep the native language name in every option, including on platforms
// that render flag emoji as region letters.
const flags = {
  en: '🇬🇧', es: '🇪🇸', pt: '🇧🇷', fr: '🇫🇷', de: '🇩🇪', it: '🇮🇹',
  ar: '🇸🇦', bg: '🇧🇬', bn: '🇧🇩', cs: '🇨🇿', da: '🇩🇰', el: '🇬🇷',
  fi: '🇫🇮', he: '🇮🇱', hi: '🇮🇳', hr: '🇭🇷', hu: '🇭🇺', id: '🇮🇩',
  ja: '🇯🇵', kn: '🇮🇳', ko: '🇰🇷', lt: '🇱🇹', mr: '🇮🇳', nl: '🇳🇱',
  no: '🇳🇴', pl: '🇵🇱', ro: '🇷🇴', ru: '🇷🇺', sk: '🇸🇰', sl: '🇸🇮',
  sv: '🇸🇪', ta: '🇮🇳', te: '🇮🇳', th: '🇹🇭', tr: '🇹🇷', uk: '🇺🇦',
  vi: '🇻🇳', zh: '🇨🇳', 'zh-Hant': '🇹🇼',
};

export const languageOption = ({ id, name }) => h('option', { value: id, lang: id },
  flags[id] ? flags[id] + ' ' + name : name);

export function languagePicker(onChange, { id = 'lang', label = false } = {}) {
  const name = t('Language');
  const additional = deviceLanguages(lang);
  const status = h('p', { class: 'lang-status', role: 'status', hidden: true });
  const select = h('select', { id, 'aria-label': name, onchange: async () => {
    const value = select.value;
    if (additional.some(language => language.id === value)) {
      status.textContent = t('Preparing translation…');
      status.hidden = false;
      select.disabled = true;
      try {
        const messages = await translateDictionary(value);
        if (!select.isConnected) return;
        setLang(value, messages);
      } catch {
        status.textContent = t('Translation is unavailable for this language.');
        select.value = lang;
        select.disabled = false;
        return;
      }
    } else {
      setLang(value);
    }
    onChange();
  } }, LANGS.map(languageOption),
  additional.length > 0 && h('optgroup', { label: t('On-device translation') }, additional.map(languageOption)));
  select.value = lang;
  return h('div', { class: 'lang-control' },
    h('label', { class: 'lang-pick', for: id },
      id === 'lang' && h('span', { class: 'language-flag', 'aria-hidden': 'true' }, flags[lang]),
      label && h('span', null, name), select),
    status);
}
