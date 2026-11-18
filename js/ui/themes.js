import { t } from '../i18n.js';
import { APP_NAME } from '../app.js';
import { defaultConfig } from '../engine/config.js';
import { applyAction, createGame } from '../engine/game.js';
import { botAct } from '../engine/bot.js';
import { BoardView } from './boardView.js';
import { h } from './dom.js';
import {
  BUILT_IN_THEMES, DEFAULT_THEME_ID, MAX_CUSTOM_THEMES, MAX_THEME_BYTES,
  exportTheme, parseTheme, readThemePreferences, resolveColorMode, themeDesign, themeProperties
} from '../themeDefinitions.js';

const KEY = 'katanittes.themes.v1';
const systemDark = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
let preferences = restorePreferences();
let sampleMatch;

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
  const active = preferences.active;
  const mode = resolveColorMode(preferences.mode, systemDark?.matches);
  const design = themeDesign(findTheme(active), mode);
  root.dataset.themeStyle = design.texture;
  root.dataset.themeCustom = String(!Object.hasOwn(BUILT_IN_THEMES, active));
  root.dataset.tileEdge = preferences.tileEdge;
  root.dataset.themeMode = mode;
  for (const [key, value] of Object.entries(themeProperties(design))) root.style.setProperty(key, value);
  root.style.colorScheme = 'only ' + mode;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = design.colors.background;
}

systemDark?.addEventListener('change', () => {
  if (preferences.mode === 'system') applySavedTheme();
});

globalThis.window?.addEventListener('storage', (event) => {
  if (event.key !== KEY) return;
  preferences = restorePreferences();
  applySavedTheme();
});

function previewMatch() {
  if (!sampleMatch) {
    const config = defaultConfig();
    config.seed = 1729;
    config.rules.randomStart = false;
    sampleMatch = createGame(config);
    while (sampleMatch.phase === 'setup') {
      const action = botAct(sampleMatch, sampleMatch.current);
      if (!action || !applyAction(sampleMatch, action).ok) break;
    }
  }
  return sampleMatch;
}

function downloadTheme(theme) {
  const slug = theme.name.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const url = URL.createObjectURL(new Blob([exportTheme(theme)], { type: 'application/json' }));
  const link = h('a', { href: url, download: (slug || APP_NAME + '-theme') + '.json' });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function themeSettings({ heading = true, signal } = {}) {
  let previewId = preferences.active;
  let previewMode = preferences.mode;
  let previewTileEdge = preferences.tileEdge;
  const select = h('select', {
    onchange: () => { previewId = select.value; refresh(); }
  });
  const modeSelect = h('select', {
    onchange: () => { previewMode = modeSelect.value; refresh(); }
  },
    h('option', { value: 'system' }, t('Seguir el sistema')),
    h('option', { value: 'light' }, t('Claro')),
    h('option', { value: 'dark' }, t('Oscuro'))
  );
  const edgeSelect = h('select', {
    onchange: () => { previewTileEdge = edgeSelect.value; refresh(); }
  },
    h('option', { value: 'natural' }, t('Natural')),
    h('option', { value: 'soft' }, t('Suave'))
  );
  const edgeChoice = h('label', { class: 'theme-choice theme-edge-choice' },
    h('span', null, t('Borde de las losetas')), edgeSelect);
  const preview = h('div', { class: 'theme-preview' });
  let previewBoard;
  const apply = h('button', { class: 'btn sm primary', type: 'button', onclick: () => {
    const saved = savePreferences({ ...preferences, active: previewId, mode: previewMode, tileEdge: previewTileEdge });
    refresh(saved ? '' : t('No se pudo guardar el tema en este navegador.'));
  } }, t('Aplicar apariencia'));
  const file = h('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: importFile });
  const remove = h('button', { class: 'btn sm ghost', type: 'button', onclick: () => {
    const id = previewId;
    const active = preferences.active === id ? DEFAULT_THEME_ID : preferences.active;
    previewId = active;
    const saved = savePreferences({ ...preferences, active, custom: preferences.custom.filter((entry) => entry.id !== id) });
    refresh(saved ? '' : t('No se pudo guardar el tema en este navegador.'), true);
  } }, t('Eliminar tema'));
  const status = h('p', { class: 'theme-status', role: 'status' });
  refresh('', true);
  systemDark?.addEventListener('change', () => {
    if (previewMode === 'system') renderPreview();
  }, { signal });
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    previewId = preferences.active;
    previewMode = preferences.mode;
    previewTileEdge = preferences.tileEdge;
    refresh('', true);
  }, { signal });
  signal?.addEventListener('abort', () => previewBoard.dispose(), { once: true });

  return h('section', { class: 'theme-picker' },
    heading ? h('h3', null, t('Apariencia')) : null,
    h('label', { class: 'theme-choice' }, h('span', null, t('Tema visual')), select),
    h('label', { class: 'theme-choice' }, h('span', null, t('Modo de color')), modeSelect),
    edgeChoice,
    preview,
    h('div', { class: 'theme-actions' },
      apply,
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => file.click() }, t('Importar tema')),
      h('button', { class: 'btn sm ghost', type: 'button', onclick: () => downloadTheme(findTheme(previewId)) }, t('Exportar tema')),
      remove
    ),
    file, status
  );

  function renderPreview() {
    const mode = resolveColorMode(previewMode, systemDark?.matches);
    const design = themeDesign(findTheme(previewId), mode);
    const appearance = { texture: design.texture, custom: !Object.hasOwn(BUILT_IN_THEMES, previewId), mode, tileEdge: previewTileEdge };
    edgeChoice.hidden = appearance.texture !== 'tabletop' || appearance.custom;
    for (const [key, value] of Object.entries(themeProperties(design))) preview.style.setProperty(key, value);
    if (previewBoard) {
      previewBoard.setPreviewTheme(appearance);
    } else {
      previewBoard = new BoardView(preview, { interactive: false, previewTheme: appearance });
      previewBoard.render(previewMatch());
    }
  }

  function refresh(message = '', updateChoices = false) {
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
    modeSelect.value = previewMode;
    edgeSelect.value = previewTileEdge;
    renderPreview();
    apply.disabled = previewId === preferences.active && previewMode === preferences.mode && previewTileEdge === preferences.tileEdge;
    remove.hidden = !preferences.custom.some((entry) => entry.id === previewId);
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
  const events = new AbortController();
  const close = h('button', { class: 'btn sm', type: 'button', onclick: () => dialog.close() }, t('Cerrar'));
  const dialog = h('dialog', { class: 'modal menu-dialog theme-dialog', 'aria-labelledby': 'theme-dialog-title' },
    h('h2', { id: 'theme-dialog-title' }, t('Apariencia')),
    themeSettings({ heading: false, signal: events.signal }),
    h('div', { class: 'row' }, close)
  );
  dialog.addEventListener('close', () => {
    events.abort();
    dialog.remove();
  }, { once: true });
  dialog.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') event.stopPropagation();
  });
  document.body.append(dialog);
  dialog.showModal();
}
