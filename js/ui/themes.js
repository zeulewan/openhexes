import { t } from '../i18n.js';
import { defaultConfig } from '../engine/config.js';
import { applyAction, createGame } from '../engine/game.js';
import { botAct } from '../engine/bot.js';
import { BoardView } from './boardView.js';
import { h } from './dom.js';
import {
  BUILT_IN_THEMES, DEFAULT_THEME_ID, readThemePreferences, resolveColorMode, themeDesign, themeProperties
} from '../themeDefinitions.js';

const KEY = 'katanittes.themes.v1';
const systemDark = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
const frames = ['walnut', 'deck', 'hawser', 'honey', 'redwood'];
let preferences = restorePreferences();
let sampleMatch;

function restorePreferences() {
  try {
    const value = JSON.parse(localStorage.getItem(KEY));
    return { ...readThemePreferences(value),
      frame: frames.includes(value?.frame) ? value.frame : 'walnut', roadSeams: value?.roadSeams === true };
  } catch {
    return { ...readThemePreferences(null), frame: 'walnut', roadSeams: false };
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
  const mode = resolveColorMode('system', systemDark?.matches);
  const design = themeDesign(findTheme(active), mode);
  root.dataset.themeStyle = design.texture;
  root.dataset.themeCustom = String(!Object.hasOwn(BUILT_IN_THEMES, active));
  root.dataset.tileEdge = preferences.tileEdge;
  root.dataset.themeMode = mode;
  root.dataset.tableFrame = preferences.frame;
  root.dataset.roadSeams = String(preferences.roadSeams);
  for (const [key, value] of Object.entries(themeProperties(design))) root.style.setProperty(key, value);
  root.style.colorScheme = 'only ' + mode;
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.content = design.colors.background;
}

systemDark?.addEventListener('change', applySavedTheme);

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

export function themeSettings({ heading = true, signal } = {}) {
  let previewId = preferences.active;
  let previewTileEdge = preferences.tileEdge;
  const select = h('select', {
    onchange: () => { previewId = select.value; refresh(); }
  });
  const edgeSelect = h('select', {
    onchange: () => { previewTileEdge = edgeSelect.value; refresh(); }
  },
    h('option', { value: 'natural' }, t('Natural')),
    h('option', { value: 'soft' }, t('Soft'))
  );
  const edgeChoice = h('label', { class: 'theme-choice theme-edge-choice' },
    h('span', null, t('Tile edge')), edgeSelect);
  const labels = [t('Dark walnut'), t('Weathered oak'), t('Twisted rope'), t('Honey oak'), t('Mahogany')];
  const frame = h('select', { onchange: () => refresh() },
    frames.map((value, i) => h('option', { value }, labels[i])));
  const seams = h('input', { type: 'checkbox', onchange: () => refresh() });
  const sample = h('span', { class: 'frame-sample', 'aria-hidden': 'true' });
  const advanced = h('details', { class: 'advanced-table' },
    h('summary', null, t('Advanced appearance')),
    h('label', { class: 'theme-choice' }, h('span', null, t('Board frame')), frame),
    sample, edgeChoice,
    h('label', { class: 'theme-choice' }, h('span', null, t('Join roads with a seam')), seams));
  const preview = h('div', { class: 'theme-preview' });
  let previewBoard;
  const apply = h('button', { class: 'btn sm primary', type: 'button', onclick: () => {
    const saved = savePreferences({ ...preferences, active: previewId, mode: 'system', tileEdge: previewTileEdge, frame: frame.value, roadSeams: seams.checked });
    refresh(saved ? '' : t('This browser could not save the theme.'));
  } }, t('Apply appearance'));
  const remove = h('button', { class: 'btn sm ghost', type: 'button', onclick: () => {
    const id = previewId;
    const active = preferences.active === id ? DEFAULT_THEME_ID : preferences.active;
    previewId = active;
    const saved = savePreferences({ ...preferences, active, custom: preferences.custom.filter((entry) => entry.id !== id) });
    refresh(saved ? '' : t('This browser could not save the theme.'), true);
  } }, t('Remove theme'));
  const status = h('p', { class: 'theme-status', role: 'status' });
  refresh('', true);
  systemDark?.addEventListener('change', renderPreview, { signal });
  window.addEventListener('storage', (event) => {
    if (event.key !== KEY) return;
    previewId = preferences.active;
    previewTileEdge = preferences.tileEdge;
    refresh('', true);
  }, { signal });
  signal?.addEventListener('abort', () => previewBoard.dispose(), { once: true });

  return h('section', { class: 'theme-picker' },
    heading ? h('h3', null, t('Appearance')) : null,
    h('label', { class: 'theme-choice' }, h('span', null, t('Visual theme')), select),
    advanced,
    preview,
    h('div', { class: 'theme-actions' }, apply, remove),
    status
  );

  function renderPreview() {
    const mode = resolveColorMode('system', systemDark?.matches);
    const design = themeDesign(findTheme(previewId), mode);
    const appearance = { texture: design.texture, custom: !Object.hasOwn(BUILT_IN_THEMES, previewId), mode, tileEdge: previewTileEdge, roadSeams: seams.checked };
    sample.dataset.tableFrame = frame.value;
    advanced.hidden = appearance.texture !== 'tabletop' || appearance.custom;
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
      const groups = [h('optgroup', { label: t('Built-in themes') }, Object.entries(BUILT_IN_THEMES)
        .map(([id, theme]) => h('option', { value: id }, theme.name)))];
      if (preferences.custom.length) groups.push(
        h('optgroup', { label: t('Custom themes') }, preferences.custom
          .map(({ id, theme }) => h('option', { value: id }, theme.name)))
      );
      select.replaceChildren(...groups);
      frame.value = preferences.frame;
      seams.checked = preferences.roadSeams;
    }
    select.value = previewId;
    edgeSelect.value = previewTileEdge;
    renderPreview();
    apply.disabled = previewId === preferences.active && previewTileEdge === preferences.tileEdge
      && frame.value === preferences.frame && seams.checked === preferences.roadSeams;
    remove.hidden = !preferences.custom.some((entry) => entry.id === previewId);
    status.textContent = message;
  }
}

export function showAppearance() {
  if (document.querySelector('dialog.theme-dialog')) return;
  const events = new AbortController();
  const close = h('button', { class: 'btn sm', type: 'button', onclick: () => dialog.close() }, t('Close'));
  const dialog = h('dialog', { class: 'modal menu-dialog theme-dialog', 'aria-labelledby': 'theme-dialog-title' },
    h('h2', { id: 'theme-dialog-title' }, t('Appearance')),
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
