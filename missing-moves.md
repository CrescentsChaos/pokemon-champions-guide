# Moves missing from assets/moves.json

Generated from assets/pokemon.json (Champions species move pools) and assets/builds.json. The simulator cannot run a move that has no row in moves.json, so until these are added, any build or species using one is shown as unavailable.

## How to add one

Add an object to the array in assets/moves.json with the same fields as the existing rows:

```json
{ "name": "", "id": 0, "accuracy": 100, "pp": 0, "power": 0, "priority": 0, "type": "", "generation": "Generation IX", "short_descripton": "", "damage_class": "Physical|Special|Status", "tags": [] }
```

- `accuracy: null` means the move never misses. `power: null` for status moves.
- Spread moves need the tag `All Opponents` (all adjacent foes) or `All Pokemon` (all adjacent Pokemon including the ally).
- Use the exact spelling shown below (it matches the species move pools). Name matching ignores case, spaces and punctuation.
- Multi-hit or variable-power moves (Population Bomb, Tera Blast) also need a `battle` object, for example `"battle": { "multiHit": { "min": 1, "max": 10, "variable": true } }`. Note that `scripts/enrich-moves-battle.js` guesses spread from a hand-written list and would mark some single-target moves as spread, so check its output if you rerun it.



## Hidden Power (treated as illegal for now)

Not in moves.json and not in any species pool. Builds that use it are shown as disabled in the simulator.

| Move | Builds |
|---|---|
| Hidden Power Ice | 89S, 128S, 212S |
| Hidden Power Fire | 162S |
| Hidden Power Ground | 284S |

## Other data issues noticed (not moves)

- builds.json: build with pokemon field "F" should read Basculegion-F; one build has a malformed line ("Relaxed Nature   / 0 Spe"); 2 builds hold Clear Amulet, which is not in items.json.
