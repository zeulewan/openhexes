import assert from 'node:assert/strict';
import test from 'node:test';
import { lang, setLang, t, tx } from '../js/i18n.js';
import es from '../js/i18n/es.js';

test('English labels say House while legacy messages, names and translations retain their keys', () => {
  assert.equal(t('Settlement'), 'House');
  assert.equal(t('Settlements per player'), 'Houses per player');
  assert.equal(t('City'), 'City');
  assert.equal(t('You can only upgrade your own settlements.'), 'You can only upgrade your own houses.');
  assert.equal(t('{name} wins!', { name: 'Settlement' }), 'Settlement wins!');
  assert.equal(t('New Settlement'), 'New Settlement');
  assert.equal(tx({ t: '{player} wins!', p: { player: 'Settlement' } }), 'Settlement wins!');
  assert.equal(tx({ t: '{name} wins!', p: { name: 'Settlement' } }), 'Settlement wins!');
  const log = { t: '🏠 @{p} builds a settlement.', p: { p: 2 } };
  assert.equal(tx(log), '🏠 @2 builds a house.');
  assert.equal(tx({ ...log, p: { p: 'Settlement' } }), '🏠 @Settlement builds a house.');
  assert.equal(tx({ ...log, t: es[log.t] }), tx(log));
  for (const key of Object.keys(es).filter(key => /\bsettlements?\b/i.test(key))) {
    assert.match(t(key), /\bhouses?\b/i);
    assert.doesNotMatch(t(key), /\bsettlements?\b/i);
  }
  try {
    setLang('es');
    assert.equal(t('Settlement'), 'Poblado');
    assert.equal(tx({ t: '🤝 @{p} and @{q} trade.', p: { p: 'Settlement', q: 'City' } }), '🤝 @Settlement y @City intercambian.');
    assert.equal(tx({ t: '🫳 @{p} steals a card from @{v}.', p: { p: 2, v: 'Settlement' } }), '🫳 @2 le roba una carta a @Settlement.');
    assert.equal(tx({ t: '{card} {r} {give} {get}', p: { card: 'Knight', r: 'Wood', give: 'Brick', get: 'Wood' } }),
      'Caballero Madera Arcilla Madera');
    assert.equal(tx({ t: '{icon} Round {n} event: {name}{extra}.', p: { icon: '☀️', n: 4, name: 'Drought', extra: '' } }),
      '☀️ Evento de la ronda 4: ' + es.Drought + '.');
    setLang('nl', { Settlement: 'Dorp' });
    assert.equal(t('Settlement'), 'Dorp');
    assert.equal(t('Place your settlement'), 'Place your house');
  } finally {
    setLang('en');
  }
});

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
