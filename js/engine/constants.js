export const RES = ['wood', 'brick', 'sheep', 'wheat', 'ore'];

export const TILE_INFO = {
  wood: { name: 'Wood', icon: '🌲', color: '#3d8b3d', dark: '#23602a' },
  brick: { name: 'Brick', icon: '🧱', color: '#c9643a', dark: '#8f3d1d' },
  sheep: { name: 'Sheep', icon: '🐑', color: '#9ccc65', dark: '#5f8f2f' },
  wheat: { name: 'Wheat', icon: '🌾', color: '#f0c541', dark: '#b88a12' },
  ore: { name: 'Ore', icon: '⛰️', color: '#8d93a3', dark: '#555b6b' },
  desert: { name: 'Desert', icon: '', color: '#e6d197', dark: '#b39b5c' },
  gold: { name: 'Gold', icon: '💰', color: '#ffb300', dark: '#b37400' },
};

export const COSTS = {
  road: { wood: 1, brick: 1 },
  ship: { wood: 1, sheep: 1 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1 },
  city: { wheat: 2, ore: 3 },
  dev: { sheep: 1, wheat: 1, ore: 1 },
};

export const DEV_INFO = {
  knight: { name: 'Knight', icon: '⚔️', desc: 'Move the robber and steal a card.' },
  roadBuilding: { name: 'Road Building', icon: '🛤️', desc: 'Build 2 roads for free.' },
  yearOfPlenty: { name: 'Year of Plenty', icon: '🎁', desc: 'Take 2 resources from the bank.' },
  monopoly: { name: 'Monopoly', icon: '👑', desc: 'Choose a resource. Take every card of that type from the other players.' },
  vp: { name: 'Victory Point', icon: '🏆', desc: '+1 point (hidden).' },
};

// Victory cards stay in a player's hand, so their order is stable across saves.
// Choose the printed faces locally without changing the deck or the game RNG.
const victoryFaces = ['chapel', 'library', 'market', 'palace', 'university'];
export function illustratedHand(cards) {
  let victory = 0;
  return cards.map(c => ({
    ...c, face: c.type === 'vp' ? victoryFaces[victory++ % victoryFaces.length] : c.type,
  }));
}

export const DEV_DECKS = {
  normal: { name: 'Normal', knight: 14, vp: 5, roadBuilding: 2, yearOfPlenty: 2, monopoly: 2 },
  war: { name: 'War (lots of knights)', knight: 24, vp: 3, roadBuilding: 1, yearOfPlenty: 1, monopoly: 1 },
  progress: { name: 'Progress (lots of progress cards)', knight: 10, vp: 5, roadBuilding: 5, yearOfPlenty: 5, monopoly: 4 },
  none: { name: 'No development cards', knight: 0, vp: 0, roadBuilding: 0, yearOfPlenty: 0, monopoly: 0 },
};

export const EVENTS = [
  { id: 'bonanza', name: 'Bountiful harvest', icon: '🌟', desc: 'Production is doubled this round.' },
  { id: 'drought', name: 'Drought', icon: '☀️', desc: "One resource isn't produced this round." },
  { id: 'fairTrade', name: 'Fair trade', icon: '⚖️', desc: 'The bank trades 3:1 this round.' },
  { id: 'blackMarket', name: 'Black market', icon: '🕶️', desc: 'One resource trades 2:1 this round.' },
  { id: 'earthquake', name: 'Earthquake', icon: '🌋', desc: 'Two number tokens swap places.' },
  { id: 'storm', name: 'Storm', icon: '🌪️', desc: 'The robber flies off to another tile.' },
  { id: 'gift', name: "The king's gift", icon: '🎁', desc: 'Everyone gets 1 random resource.' },
  { id: 'plague', name: 'Plague', icon: '🦠', desc: 'Anyone with 6+ cards loses 1 at random.' },
  { id: 'tax', name: 'Taxes', icon: '💸', desc: 'The leader pays 1 card to the bank.' },
  { id: 'rebellion', name: 'Rebellion', icon: '✊', desc: 'Whoever is last gets 2 resources.' },
  { id: 'calm', name: 'Calm', icon: '🍃', desc: 'Nothing happens... for now.' },
];

export const pips = n => (n ? 6 - Math.abs(7 - n) : 0);
// probability bar under a number token: one segment per classic Catan pip, centred, thicker
// and going white -> grey -> black -> red (6 and 8, the hot numbers) the likelier the number
const PROB_COLOR = ['', '#f4f4f4', '#b3ab9b', '#6b665d', '#1a1c2c', '#d62f2f'];
export const probLook = n => {
  const p = pips(n);
  return { p, h: Math.max(3, p + 1), c: PROB_COLOR[p] || '' };
};
