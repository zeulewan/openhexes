// Platform-specific translation variants for Portuguese, French, German, and Italian.
const labels = {
  "End turn": [
    "Terminar turno",
    null,
    null,
    "Fine turno"
  ],
  "Trade": [
    "Trocar",
    "Échanger",
    null,
    "Scambia"
  ]
};

export function nativeLabel(key, lang, values) {
  const index = ['pt', 'fr', 'de', 'it'].indexOf(lang);
  const label = labels[key]?.[index];
  return label == null || !values ? label : label.replace(/\{(\w+)\}/g, (placeholder, key) =>
    Object.hasOwn(values, key) ? values[key] : placeholder);
}
