import assert from 'node:assert/strict';
import test from 'node:test';
import { lang, setLang, t, tx } from '../js/i18n.js';

test('English is the source locale and old Spanish messages remain readable', () => {
  assert.equal(lang, 'en');
  assert.equal(t('The turn timer ran out.'), 'The turn timer ran out.');
  assert.equal(t('El tiempo del turno se agotó.'), 'The turn timer ran out.');
  setLang('es');
  try {
    assert.equal(t('The turn timer ran out.'), 'El tiempo del turno se agotó.');
    assert.equal(t('El tiempo del turno se agotó.'), 'El tiempo del turno se agotó.');
  } finally {
    setLang('en');
  }
});

test('saved engine messages and device dictionaries support old and new keys', () => {
  const oldMessage = { t: '¡Empieza la partida! Mapa: {n} hexágonos.', p: { n: 19 } };
  const newMessage = { t: 'The game begins! Map: {n} hexes.', p: { n: 19 } };
  assert.equal(tx(oldMessage), tx(newMessage));
  setLang('fr');
  try {
    assert.equal(tx(oldMessage), tx(newMessage));
    assert.notEqual(tx(newMessage), 'The game begins! Map: 19 hexes.');
    setLang('nl', { 'El tiempo del turno se agotó.': 'De beurt is voorbij.' });
    assert.equal(t('The turn timer ran out.'), 'De beurt is voorbij.');
    setLang('nl', { 'The turn timer ran out.': 'De beurt is voorbij.' });
    assert.equal(t('El tiempo del turno se agotó.'), 'De beurt is voorbij.');
  } finally {
    setLang('en');
  }
});
