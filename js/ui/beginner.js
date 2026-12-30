import { lang, t } from '../i18n.js';
import { RES, TILE_INFO } from '../engine/constants.js';
import { tradeRatio } from '../engine/game.js';

// Only describe exchanges the current hand and bank could actually complete.
export function bankTip(st, seat, give, get) {
  if (!give && !get) return null;
  const rate = r => tradeRatio(st, seat, r);
  const canPay = r => st.players[seat].res[r] >= rate(r);
  const name = r => t(TILE_INFO[r].name);
  const payment = r => rate(r) + ' ' + name(r);
  const list = items => new Intl.ListFormat(lang, { type: 'disjunction' }).format(items);
  if (get) {
    if (!st.bank[get]) return { warning: true, text: t("The bank doesn't have that resource.") };
    const payments = RES.filter(r => r !== get && canPay(r));
    if (!payments.length) return { warning: true, text: t('You need more of a different resource.') };
    return { text: t('Give {payment} for 1 {resource}.', { payment: list(payments.map(payment)), resource: name(get) }) };
  }
  if (!canPay(give)) return { warning: true, text: t('You need more of one resource to trade with the bank.') };
  const options = RES.filter(r => r !== give && st.bank[r] > 0);
  if (!options.length) return { warning: true, text: t("The bank doesn't have enough.") };
  return { text: t('Give {payment} for {options}.', { payment: payment(give), options: list(options.map(r => '1 ' + name(r))) }) };
}

// Describe the rules that actually applied to this roll, including custom games.
export function sevenTip(st) {
  const { handLimit, robberGrace, noRobber } = st.config.rules;
  if (st.round <= robberGrace) return t('7 rolled. No resources, discards or robber during the opening grace period.');
  const discard = t('7 rolled. No tiles produce. Anyone over {limit} resource cards discards half, rounded down.', { limit: handLimit });
  return noRobber ? discard : discard + ' ' + t('The player who rolled moves the robber.');
}

export function turnTip(st, seat, choosingVictim) {
  if (st.phase === 'discard') return sevenTip(st);
  if (st.phase === 'gameOver') return t('Game over');
  if (st.phase === 'setup') {
    if (st.setup.step === 'road') return t('Start the road at the building you just placed.');
    return t('Place on a highlighted corner. Nearby tiles can earn you resources.');
  }
  if (st.current !== seat) return t('Watch the dice. Tiles beside your buildings can produce on any turn.');
  switch (st.phase) {
    case 'roll': return t('Tap to roll · hold to charge power');
    case 'robber': return choosingVictim
      ? t('Tap a highlighted player to steal one random card.')
      : t('Move the robber to block a tile. You may steal a card from a neighbor.');
    case 'roadBuilding': return st.freeRoads > 1 ? t('Build 2 roads for free.') : t('Place your road');
    default: return t('Trade for missing resources or open Build. Find costs in the menu.');
  }
}
