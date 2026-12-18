# Seafaring

Choose **Seafaring** under **Quick modes** for a 24-tile Archipelago with short crossings and fewer harbors. You can also enable Seafaring on the other maps, including custom boards.

This preview runs in the browser and the Android build from this branch. The native iPhone controls are pending. In online rooms, every player and spectator needs a build that supports Seafaring. Mixed groups can still play Classic.

## Playing

- Start with a ship beside your new coastal settlement or city during visible setup. Blind placements use roads.
- Spend one wood and one sheep to launch a ship. Each player has 15. A coast can hold either a road or a ship. Open water only takes ships. Road Building can pay for either kind of route.
- Extend your ships from your own coastal building or another ship. Build on land when you arrive. Connect roads and ships through your own building to combine their lengths for the route award. Rival buildings break the route.
- Once during your main turn, you can move an older ship for free. One end must have neither your building nor another of your ships. The destination must connect after lifting the ship. Loops stay in place under this rule.
- The pirate blocks launching, lifting and landing ships along its perimeter. Ships there still count toward routes. Only nearby ship owners are candidates for theft.

## Uncharted shores

Turn on **Uncharted shores** in the lobby to hide the terrain and numbers on coastal land. This also enables Seafaring. Turning Seafaring off clears the option.

Build beside a hidden tile or move a ship to its shore to reveal the tile for everyone. Both ends of a road or ship count. A discovery stays on the map even after the ship sails away.

Discoveries start during setup. Secret placements count once setup resolves. On a face-down board the reveal waits until setup ends, and untouched coasts stay hidden. Fog of war still limits what each player sees.

## Engine

`addSeaRoutes` joins island coastlines inside the existing board bounds. It appends geometry after the land graph, preserving port IDs, the seeded map and land production. An edge's `hexes` identify land and `seas` identify water. Sea-only vertices have no land hexes.

`roads[eid]` holds the owner for either route type. An entry in `ships[eid]` records the turn a ship arrived, including turn zero. `shipMovedTurn` records the single move. The board holds the pirate's sea index, initially `-1`. Use the filtered ownership map when sharing ship data with players in fog.

Run `node --test tests/seafaring*.test.mjs tests/discovery.test.mjs` to check geography, ships, discoveries and multiplayer visibility.

## References

The [seafaring FAQ](https://www.catan.com/faq/seafarers) describes coastal occupancy, route transfers and special loop cases. OpenHexes uses a simpler free-end rule for all loops. [JSettlers2](https://github.com/jdmonin/JSettlers2/blob/857d7599576110c4c02c0da3c3da353ae0cbbe6a/src/main/java/soc/game/SOCGame.java#L4742) separates ship placement from relocation. [Sakura's multiplayer tests](https://github.com/Dimi20cen/sakura/blob/a7a07d0f4b76eff68092d41a1a63c7a5fc3559bd/game/seafarers_smoke_test.go) cover pirate targets, exploration and shared game state. These are design references. The implementation uses OpenHexes geometry and its own rules engine.
