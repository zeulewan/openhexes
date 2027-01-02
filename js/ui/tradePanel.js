import { h } from './dom.js';
import { controlIcon } from './controlIcons.js';
import { pxIcon } from './pixel.js';
import { bankTip } from './beginner.js';
import { t } from '../i18n.js';
import { RES, TILE_INFO } from '../engine/constants.js';
import { canAfford, canBankTrade, handSize, openEnded, resourceStock, tradeFor, tradeRatio, zeroRes } from '../engine/game.js';

export function tradeDraft(st, seat, first) {
  const give = zeroRes();
  if (first && st.players[seat].res[first]) give[first] = 1;
  return { seat, turn: st.turn, tab: seat === st.current ? 'players' : 'bank', give, get: zeroRes() };
}

// The room projects replies for the viewer. Never infer other players' decisions
// from missing keys, or expose local hotseat replies to a different recipient.
export function currentMarket(ui, st, seat, locked) {
  if (seat < 0 || st.phase !== 'main' || st.players[seat].retired) {
    ui.market = null;
    return null;
  }
  if (locked) return null;
  const offer = tradeFor(st.trade, seat);
  if (offer) {
    if (ui.market?.withdrawing !== offer.id) ui.market = null;
    if (ui.hiddenOffer === offer.id && seat !== offer.from) return null;
    const own = seat === offer.from;
    return { mode: 'pending', offer, give: own ? offer.give : offer.get, get: own ? offer.get : offer.give };
  }
  ui.hiddenOffer = null;
  const d = ui.market;
  if (!d || st.turn !== d.turn || d.seat !== seat || st.tradeOpen || st.trade) {
    ui.market = null;
    return null;
  }
  return { ...d, mode: d.receipt ? 'receipt' : 'draft', draft: d };
}

export function tradeReceipt(st, seat, effect) {
  const own = effect.a === seat;
  if (!own && effect.b !== seat) return null;
  return { seat, turn: st.turn, receipt: st.players[own ? effect.b : effect.a].name,
    give: own ? effect.give : effect.get, get: own ? effect.get : effect.give };
}

function button(cls, name, onclick, disabled = false, props = {}) {
  return h('button', { class: cls, type: 'button', disabled, onclick, ...props }, name);
}

export function tradeReply(st, seat, id, market, send, change) {
  const offer = market.offer;
  const line = h('div', { class: 'trade-reply' });
  const status = (kind, symbol, text) => {
    line.dataset.status = kind;
    line.append(h('span', { class: 'reply-label' }, h('span', { 'aria-hidden': 'true' }, symbol), text));
  };
  const command = (type, fields = {}) => send({ type, tradeId: offer.id, pid: seat, ...fields });
  const own = seat === offer.from;
  if (id === offer.from) {
    status('posted', '•', own ? t('Your offer') : t('Offering'));
  } else if (offer.to.includes(id) && (own || id === seat)) {
    const answer = offer.responses[id];
    const editing = market.editReply && id === seat;
    if (id === seat && (!answer || editing)) {
      const short = !canAfford(st.players[seat].res, market.give);
      const disabled = short || openEnded(offer);
      line.dataset.status = 'choice';
      line.append(
        button('accept', t('Accept'), () => command('respondTrade', { accept: true }), disabled,
          { title: short ? t("You don't have what they're asking for") : null }),
        button('decline', t('Decline'), () => command('respondTrade', { accept: false })));
    } else if (answer === 'accept') {
      status('accepted', '✓', t('Accepted'));
      if (own) line.append(button('confirm', t('Confirm'), () => command('confirmTrade', { with: id }),
        !canAfford(st.players[seat].res, offer.give), { 'aria-label': t('Trade with {name}', { name: st.players[id].name }) }));
    } else if (answer) {
      status('declined', '×', t('Declined'));
    } else {
      status('waiting', '…', t('Waiting'));
    }
    if (id === seat && answer && !editing) line.append(button('change', t('Change'), change));
  }
  return line;
}

function receiptSide(label, goods) {
  return h('div', { class: 'trade-side' }, h('strong', null, label),
    h('div', { class: 'trade-goods' }, RES.filter(r => goods[r]).map(r =>
      h('span', null, goods[r], pxIcon(r, 21, t(TILE_INFO[r].name))))));
}

export function tradePanel(st, seat, market, { redraw, close, send, card, seats, pass, beginner, tray }) {
  const { mode, offer, draft: d } = market;
  const bank = market.tab === 'bank';
  const receipt = mode === 'receipt';
  const locked = mode !== 'draft';
  const me = st.players[seat], own = seat === st.current;
  const stock = resourceStock(st.players);
  const rate = r => tradeRatio(st, seat, r);
  const payments = RES.filter(r => me.res[r] >= rate(r)).sort((a, b) => rate(a) - rate(b));
  const options = r => st.bank[r] > 0 ? payments.filter(pay => pay !== r) : [];
  const available = RES.some(r => options(r).length);
  if (bank && !options(d.bankGet).includes(d.bankGive)) d.bankGive = d.bankGet = null;
  const name = r => t(TILE_INFO[r].name);
  const panel = h('section', { class: 'trade-panel', 'data-mode': bank ? 'bank' : mode,
    'data-seat': seat, 'data-turn': st.turn, 'data-offer': offer?.id, 'aria-label': t('Trade') });
  const heading = label => h('h3', { class: 'trade-title' }, label);
  const tab = (key, icon, label) => button('trade-tab', [controlIcon(icon), label], () => {
    d.tab = key;
    redraw();
  }, false, { 'aria-pressed': String(d.tab === key), 'data-focus': key });
  const change = (goods, r, n) => {
    goods[r] += n;
    redraw();
  };
  const select = r => {
    d.bankGet = r === d.bankGet ? null : r;
    d.bankGive = options(d.bankGet)[0];
    redraw();
  };
  const amount = (r, count, giving, remove) => {
    if (!count) return null;
    const label = (giving ? '−' : '+') + count;
    const attr = { 'aria-label': (locked ? '' : t('Remove') + ' ') + name(r) + ' ' + label };
    return locked ? h('span', { class: 'trade-qty', ...attr }, label) :
      button('trade-qty', label, remove, false, { ...attr, 'data-focus': (giving ? 'less-' : 'fewer-') + r });
  };

  if (receipt) {
    panel.append(h('div', { class: 'trade-result', role: 'status' }, t('Traded with {name}', { name: market.receipt })));
  } else if (!locked && own) {
    panel.append(h('div', { class: 'trade-tabs' }, tab('players', 'people', t('Players')), tab('bank', 'bank', t('Bank'))));
  }
  if (bank) {
    const tip = beginner && bankTip(st, seat, d.bankGive, d.bankGet);
    const warning = !available && (payments.length ? t("The bank doesn't have enough.") : t('Not enough resources for a bank trade.'));
    if (tip || warning) panel.append(h('div', { class: 'exchange-hint', role: 'status' }, warning || tip.text));
  }
  panel.append(heading(receipt ? t('Your hand') : bank ? t('You pay') : t('You give')));
  const hand = h('div', { class: 'hand', role: 'group', 'aria-label': t('Resources') });
  for (const r of RES) {
    const face = card(r, me.res[r]);
    const count = receipt ? 0 : bank ? (d.bankGive === r ? rate(r) : 0) : market.give[r];
    const blocked = bank ? !options(d.bankGet).includes(r) : market.get[r] > 0 || count >= me.res[r];
    face.removeAttribute('role');
    face.removeAttribute('aria-label');
    face.classList.toggle('selected', count > 0);
    if (!locked) {
      face.append(button('trade-give', bank ? h('span', { class: 'bank-rate' }, rate(r) + ':1') : !count && !blocked ? h('span', null, '+') : null, () => {
        if (!bank) return change(d.give, r, 1);
        d.bankGive = r;
        redraw();
      }, blocked, { 'data-focus': 'give-' + r, 'aria-label': t('You give') + ' ' + name(r) + ' · ' + t('you have {n}', { n: me.res[r] }) }));
    } else face.setAttribute('aria-label', name(r) + ' ' + me.res[r]);
    const badge = amount(r, count, true, () => bank ? select(d.bankGet) : change(d.give, r, -1));
    if (badge) face.append(badge);
    hand.append(face);
  }
  panel.append(tray(hand));
  if (receipt) {
    panel.append(h('div', { class: 'trade-receipt' }, receiptSide(t('You gave'), market.give), receiptSide(t('You got'), market.get)),
      h('div', { class: 'trade-controls' }, button('trade-back', t('Back'), close)));
    return panel;
  }
  if (bank) panel.append(h('div', { class: 'exchange-rates' },
    RES.map(r => h('span', { class: payments.includes(r) ? '' : 'dim' }, rate(r) + ':1'))));
  panel.append(heading(bank ? t('Choose one from the bank') : t('You get')));
  panel.append(h('div', { class: 'resource-row' }, RES.map(r => {
    const count = bank ? Number(d.bankGet === r) : market.get[r];
    const blocked = locked || (bank ? !options(r).length : market.give[r] > 0 || count >= stock);
    return h('div', { class: 'trade-item' + (count ? ' selected' : '') },
      button('trade-get', pxIcon(r, 50), () => bank ? select(r) : change(d.get, r, 1), blocked, {
        'data-focus': 'get-' + r, 'aria-label': t('You get') + ' ' + name(r),
        title: bank ? name(r) + ' · ' + t('bank {n}', { n: st.bank[r] }) : name(r),
      }), amount(r, count, false, () => bank ? select(r) : change(d.get, r, -1)));
  })));
  const controls = h('div', { class: 'trade-controls' });
  if (offer) {
    controls.append(button('trade-submit', own ? t('Withdraw offer') : t('Back to your hand'), close));
  } else {
    const valid = bank ? options(d.bankGet).includes(d.bankGive)
      : !openEnded(d) && canAfford(me.res, d.give) && st.players.some(p => p.id !== seat && !p.retired);
    const submit = () => {
      if (!canBankTrade(st, seat)) return;
      if (bank) send({ type: 'bankTrade', pid: seat, turn: st.turn, give: d.bankGive, get: d.bankGet });
      else send({ type: 'proposeTrade', pid: seat, give: { ...d.give }, get: { ...d.get },
        to: st.players.filter(p => p.id !== seat && !p.retired).map(p => p.id) });
    };
    controls.append(button('trade-back', [controlIcon('back'), t('Back')], close),
      button('trade-clear', t('Clear'), () => {
        if (bank) d.bankGive = d.bankGet = null;
        else { d.give = zeroRes(); d.get = zeroRes(); }
        redraw();
      }, bank ? !d.bankGet : !handSize(d.give) && !handSize(d.get)),
      button('trade-submit', [controlIcon(bank ? 'bank' : 'trade'), bank ? t('Exchange') : t('Offer trade')], submit, !valid));
  }
  panel.append(controls);
  if (bank && own) {
    const others = seats.filter(id => id !== seat && canBankTrade(st, id));
    if (others.length) panel.append(h('details', { class: 'trade-pass' }, h('summary', null, t('Bank trades outside your turn')),
      others.map(id => button('', st.players[id].name, () => pass(id)))));
  }
  return panel;
}
