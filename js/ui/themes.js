import { t } from '../i18n.js';
import { h, s } from './dom.js';
import {
  BUILT_IN_THEMES, DEFAULT_THEME_ID, MAX_CUSTOM_THEMES, MAX_THEME_BYTES,
  exportTheme, parseTheme, readThemePreferences, themeColorScheme, themeDesign, themeProperties
} from '../themeDefinitions.js';

const KEY = 'katanittes.themes.v1';
let preferences = restorePreferences();
let previewId = preferences.active;

function restorePreferences() {
  try {
    return readThemePreferences(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return readThemePreferences(null);
  }
}

function findTheme(id) {
  return Object.hasOwn(BUILT_IN_THEMES, id)
    ? BUILT_IN_THEMES[id] : preferences.custom.find((entry) => entry.id === id)?.theme;
}

function savePreferences(next) {
  preferences = next;
  applySavedTheme();
  try {
    localStorage.setItem(KEY, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

export function applySavedTheme() {
  if (!globalThis.document) return;
  const root = document.documentElement;
  const design = themeDesign(findTheme(preferences.active));
  root.dataset.themeStyle = design.texture;
  root.dataset.themeCustom = String(!Object.hasOwn(BUILT_IN_THEMES, preferences.active));
  for (const [key, value] of Object.entries(themeProperties(design))) root.style.setProperty(key, value);
  root.style.colorScheme = 'only ' + themeColorScheme(design.colors.background);
}

globalThis.window?.addEventListener('storage', (event) => {
  if (event.key !== KEY) return;
  preferences = restorePreferences();
  if (!findTheme(previewId)) previewId = preferences.active;
  applySavedTheme();
});

// Compact, decorative render of the candidate's game surfaces and board colors.
function previewBoard(design) {
  const tiles = [
    [43, 24, 'wood', 6], [71, 24, 'wheat', 10], [99, 24, 'ore', 8],
    [29, 48, 'brick', 4], [57, 48, 'desert', 0], [85, 48, 'sheep', 5], [113, 48, 'gold', 9],
    [43, 72, 'ore', 3], [71, 72, 'sheep', 11], [99, 72, 'wood', 2],
  ];
  const preview = s('svg', { viewBox: '0 0 182 98', 'aria-hidden': true },
    s('rect', { width: 182, height: 98, class: 'theme-preview-sea' }),
    s('path', { d: 'M9 25q4-2 8 0m-11 40q4-2 8 0m104 11q4-2 8 0m-5-56q4-2 8 0M10 52q4-2 8 0m108 4q4-2 8 0', class: 'theme-preview-waves' }),
    tiles.map(([x, y, resource, number]) => s('g', { transform: `translate(${x} ${y})` },
      s('polygon', { points: '0,-16 14,-8 14,8 0,16 -14,8 -14,-8', class: 'theme-preview-tile', fill: `var(--board-${resource})` }),
      number ? s('circle', { r: 6, class: 'theme-preview-token' }) : null,
      number ? s('text', { y: 3, class: number === 6 || number === 8 ? 'hot' : null }, number) : null
    )),
    s('rect', { x: 141, width: 41, height: 98, class: 'theme-preview-panel' }),
    ...[12, 32, 52, 72].map((y, i) => s('g', { transform: `translate(148 ${y})` },
      s('rect', { width: 28, height: 12, rx: 2, class: 'theme-preview-row' }),
      s('circle', { cx: 6, cy: 6, r: 2.7, fill: ['#b85149', '#4082b7', '#56946a', '#ca9c3b'][i] }),
      s('path', { d: 'M11 6h11', class: 'theme-preview-hint' })
    )),
  );
  return h('div', {
    class: 'theme-preview', 'data-preview-texture': design.texture,
    style: themeProperties(design)
  }, preview);
}

function downloadTheme(theme) {
  const slug = theme.name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const url = URL.createObjectURL(new Blob([exportTheme(theme)], { type: 'application/json' }));
  const link = h('a', { href: url, download: (slug || 'katanittes-theme') + '.json' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function themeSettings({ heading = true } = {}) {
  const select = h('select', {
    onchange: () => { previewId = select.value; refresh(); }
  });
  const preview = h('div', { class: 'theme-preview-region' });
  const apply = h('button', { class: 'btn sm primary', type: 'button', onclick: () => {
    const saved = savePreferences({ ...preferences, active: previewId });
    refresh(saved ? '' : t('No se pudo guardar el tema en este navegador.'));
  } }, t('Usar tema'));
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: importFile });
  const remove = h('button', { class: 'btn sm ghost', type: 'button', onclick: () => {
    const id = previewId;
    const active = preferences.active === id ? DEFAULT_THEME_ID : preferences.active;
    previewId = active;
    const saved = savePreferences({ active, custom: preferences.custom.filter((entry) => entry.id !== id) });
    refresh(saved ? '' : t('No se pudo guardar el tema en este navegador.'), true);
  } }, t('Eliminar tema'));
  const status = h('p', { class: 'theme-status', role: 'status' });
  refresh('', true);

  return h('section', { class: 'theme-picker' },
    heading ? h('h3', null, t('Apariencia')) : null,
    h('label', { class: 'theme-choice' }, h('span', null, t('Tema visual')), select),
    preview,
    h('div', { class: 'theme-actions' },
      apply,
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => file.click() }, t('Importar tema')),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => downloadTheme(findTheme(previewId)) }, t('Exportar tema')),
      remove
    ),
    file, status
  );

  function refresh(message = '', updateChoices = false) {
    const theme = findTheme(previewId) || findTheme(preferences.active);
    if (!findTheme(previewId)) previewId = preferences.active;
    if (updateChoices) {
      const groups = [h('optgroup', { label: t('Temas del juego') }, Object.entries(BUILT_IN_THEMES)
        .map(([id, theme]) => h('option', { value: id }, theme.name)))];
      if (preferences.custom.length) groups.push(
        h('optgroup', { label: t('Temas personalizados') }, preferences.custom
          .map(({ id, theme }) => h('option', { value: id }, theme.name)))
      );
      select.replaceChildren(...groups);
    }
    select.value = previewId;
    preview.replaceChildren(previewBoard(themeDesign(theme)));
    apply.disabled = previewId === preferences.active;
    remove.hidden = Object.hasOwn(BUILT_IN_THEMES, previewId);
    status.textContent = message;
  }

  async function importFile() {
    const selectedFile = file.files?.[0];
    if (!selectedFile) return;
    file.value = '';
    try {
      if (selectedFile.size > MAX_THEME_BYTES) throw new TypeError();
      const theme = parseTheme(await selectedFile.text());
      const existing = preferences.custom.find((entry) => exportTheme(entry.theme) === exportTheme(theme));
      if (existing) {
        previewId = existing.id;
        refresh('', true);
        return;
      }
      if (preferences.custom.length >= MAX_CUSTOM_THEMES) {
        refresh(t('Alcanzaste el límite de temas personalizados.'));
        return;
      }
      let number = 1;
      while (findTheme('custom-' + number)) number++;
      previewId = 'custom-' + number;
      const saved = savePreferences({ ...preferences, custom: [...preferences.custom, { id: previewId, theme }] });
      refresh(saved ? t('Tema importado.') : t('No se pudo guardar el tema en este navegador.'), true);
    } catch {
      refresh(t('No se pudo importar el tema. Elige un archivo JSON de tema válido.'));
    }
  }
}

export function showAppearance() {
  if (document.querySelector('dialog.theme-dialog')) return;
  previewId = preferences.active;
  const close = h('button', { class: 'btn sm', type: 'button', onclick: () => dialog.close() }, t('Cerrar'));
  const dialog = h('dialog', { class: 'modal menu-dialog theme-dialog', 'aria-labelledby': 'theme-dialog-title' },
    h('h2', { id: 'theme-dialog-title' }, t('Apariencia')),
    themeSettings({ heading: false }),
    h('div', { class: 'row' }, close)
  );
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  document.body.append(dialog);
  dialog.showModal();
}
