# Seafaring

Choose **Seafaring** under **Quick modes** to start on Home Waters. Switch maps in the lobby. The two sailing maps keep their island shapes for a given group size. A new seed varies the terrain, numbers and ports.

| Map | Starting settlements | Default goal |
| --- | --- | --- |
| Home Waters | Everyone starts on the mainland. Four small islands offer new building sites and offshore gold. | 14 points |
| Trade Winds | Choose one or more starting islands. Four islands support up to four players, and six support larger groups. | 13 points |
| Archipelago | Choose any starting site on randomly generated islands. | 10 points |

Home Waters and Trade Winds award **2 extra points** the first time you settle each island outside your starting islands. Each player can earn the bonus independently. Upgrading to a city keeps the bonus. Other maps, including custom boards, can use ships without the bonus.

On iPhone, choose **Classic** or **Seafaring** above the board. Tap **Change map** to compare layouts. Tap the board to change the resource mix and number placement independently. Balanced resources use the usual proportions. Balanced numbers try to keep identical numbers and the high-producing 6s and 8s apart. Fully random numbers can sit next to each other. Random Pangaea and Archipelago allow 12 to 60 hexes.

Local play uses the previewed layout. Online games generate a fresh board when the host starts the match. For online Seafaring the room server, players and spectators must support ships. Mixed groups can still play Classic.

## Playing

- Start with a ship beside your new coastal settlement or city during visible setup. Blind placements use roads.
- Spend one wood and one sheep to launch a ship. Each player has 15. A coast can hold either a road or a ship. Open water only takes ships. Road Building can pay for either kind of route.
- Extend your ships from your own coastal building or another ship. Build on land when you arrive. Connect roads and ships through your own building to combine their lengths for the route award. Rival buildings break the route.
- Once during your main turn, you can move an older ship for free. One end must have neither your building nor another of your ships. The destination must connect after lifting the ship. Loops stay in place under this rule.
- The pirate blocks launching, lifting and landing ships along its perimeter. Ships there still count toward routes. Move it to steal from a nearby ship owner, or recall it without stealing.
- When gold produces, pick any available resource. A city gets two picks. Players choose in turn order, starting with the player who rolled. The turn clock waits for these choices.

## Uncharted shores

Turn on **Uncharted shores** in the lobby to hide the terrain and numbers on coastal land. This also enables Seafaring. Turning Seafaring off clears the option.

Build beside a hidden tile or move a ship to its shore to reveal the tile for everyone. Both ends of a road or ship count. A discovery stays on the map even after the ship sails away.

Discoveries start during setup. Secret placements count once setup resolves. On a face-down board the reveal waits until setup ends, and untouched coasts stay hidden. Fog of war still limits what each player sees.

## Engine

`addSeaRoutes` joins island coastlines inside the existing board bounds. It appends geometry after the land graph, preserving port IDs, the seeded map and land production. An edge's `hexes` identify land and `seas` identify water. Sea-only vertices have no land hexes.

`roads[eid]` holds the owner for either route type. An entry in `ships[eid]` records the turn a ship arrived, including turn zero. `shipMovedTurn` records the single move. The board holds the pirate's sea index, with `-1` for off-board. Use the filtered ownership map when sharing ship data with players in fog.

Run `node --test tests/seafaring*.test.mjs tests/discovery.test.mjs tests/island*.test.mjs tests/voyages.test.mjs tests/classic*.test.mjs` to check geography, scoring, discoveries, multiplayer visibility and Classic defaults.

## Rules and differences

The [2025 base rules](https://www.catan.com/sites/default/files/2025-03/CN3081%20CATAN%E2%80%93The%20Game%20Rulebook%20secure%20%281%29.pdf#page=6) inform Classic's 10-point goal, production, trade and card timing. The starting player is chosen randomly by default. Hosts can adjust the goal and enable house rules. Older hosts only support a Knight before the roll.

The [2025 sailing rules](https://www.catan.com/sites/default/files/2025-03/CN3083%20CATAN%E2%80%93Seafarers%20Rulebook%202025%20secured%20reduced.pdf#page=4) inform ship costs, island rewards and gold. OpenHexes uses original maps. Uncharted shores hides coastal terrain on a known coastline. Larger groups use the usual single active player. The [five and six player rules](https://www.catan.com/sites/default/files/2025-03/CN3082%20CATAN%20%E2%80%93%205-6%20Rulebook%202025%20reduced.pdf) use paired turns.

## References

The [seafaring FAQ](https://www.catan.com/faq/seafarers) describes coastal occupancy, route transfers and special loop cases. OpenHexes uses a simpler free-end rule for all loops. [JSettlers2](https://github.com/jdmonin/JSettlers2/blob/857d7599576110c4c02c0da3c3da353ae0cbbe6a/src/main/java/soc/game/SOCGame.java#L4742) separates ship placement from relocation. [Sakura's multiplayer tests](https://github.com/Dimi20cen/sakura/blob/a7a07d0f4b76eff68092d41a1a63c7a5fc3559bd/game/seafarers_smoke_test.go) cover pirate targets, exploration and shared game state. These are design references. The implementation uses OpenHexes geometry and its own rules engine.
