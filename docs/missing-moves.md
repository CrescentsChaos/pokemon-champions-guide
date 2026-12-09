# Moves missing from assets/moves.json

Generated from assets/pokemon.json (Champions species move pools) and assets/builds.json. Re-checked against the updated moves.json (it adds an `effects` field to 413 rows but no new rows, so all of these are still missing). The simulator cannot run a move that has no row in moves.json, so until these are added, any build or species using one is shown as unavailable.

## How to add one

Add an object to the array in assets/moves.json with the same fields as the existing rows:

```json
{ "name": "", "id": 0, "accuracy": 100, "pp": 0, "power": 0, "priority": 0, "type": "", "generation": "Generation IX", "short_descripton": "", "damage_class": "Physical|Special|Status", "tags": [] }
```

- `accuracy: null` means the move never misses. `power: null` for status moves.
- Spread moves need the tag `All Opponents` (all adjacent foes) or `All Pokemon` (all adjacent Pokemon including the ally).
- Use the exact spelling shown below (it matches the species move pools). Name matching ignores case, spaces and punctuation.
- Multi-hit or variable-power moves (Population Bomb, Tera Blast) also need a `battle` object, for example `"battle": { "multiHit": { "min": 1, "max": 10, "variable": true } }`. Note that `scripts/enrich-moves-battle.js` guesses spread from a hand-written list and would mark some single-target moves as spread, so check its output if you rerun it.

## Missing moves (26)

| Move | Champions species that learn it | Builds that use it (D = Doubles, S = Singles) |
|---|---|---|
| Aqua Cutter | Gallade, Gallade-Mega, Samurott, Samurott-Hisui, Barbaracle, Barbaracle-Mega, Quaquaval | - |
| Aqua Step | Quaquaval | 425S |
| Aura Wheel | Morpeko | 402S, 403S |
| Comeuppance | Houndoom, Houndoom-Mega, Zoroark-Hisui, Pangoro, Mabosstiff | - |
| Court Change | Cinderace | - |
| Curuse | Scrafty, Scrafty-Mega | - |
| Decorate | Alcremie | 351D |
| Doodle | Grafaiai | - |
| Dragon Cheer | Charizard, Charizard-Mega-X, Charizard-Mega-Y, Gyarados, Gyarados-Mega, Dragonite, Dragonite-Mega, Ampharos, +34 more (42 total) | - |
| Glaive Rush | Baxcalibur, Baxcalibur-Mega | 727D, 755D |
| Hard Press | Pinsir, Pinsir-Mega, Snorlax, Forretress, Scizor, Scizor-Mega, Tyranitar, Swampert, +27 more (35 total) | - |
| Jet Punch | Palafin | 444S, 445S, 446S, 447S, 646D |
| Lumina Crash | Espathra | 649D |
| Magic Powder | Hatterene | - |
| Octolock | Grapploct | - |
| Overdrive | Toxtricity, Toxtricity-Lowkey | 741D |
| Population Bomb | Maushold | 426S, 427D |
| Pounce | Beedrill, Beedrill-Mega, Victreebel, Victreebel-Mega, Pinsir, Pinsir-Mega, Ariados, Forretress, +35 more (43 total) | - |
| Psychic Noise | Raichu-Alola, Slowbro, Slowbro-Mega, Gengar, Gengar-Mega, Espeon, Slowking, Slowking-Galar, +30 more (38 total) | 19S, 20S, 65S, 115S, 230S, 277S, 278S, 279S, 334S, 336S, 604D, 701D |
| Revival Blessing | Pawmot | 733D |
| Salt Cure | Garganacl | 429S, 430S, 431S, 432S |
| Snowscape | Ninetales-Alola, Slowbro, Slowbro-Mega, Dragonite, Dragonite-Mega, Azumarill, Slowking, Slowking-Galar, +38 more (46 total) | - |
| Spicy Extract | Scovillain, Scovillain-Mega | - |
| Supercell Slam | Snorlax, Ampharos, Ampharos-Mega, Manectric, Manectric-Mega, Luxray, Rampardos, Rhyperior, +6 more (14 total) | - |
| Teatime | Polteageist | - |
| Tera Blast | - | 30D, 37S, 48S, 186S, 198S, 248D, 277S, 370S, 406S, 412S, 453S |

## Hidden Power (treated as illegal for now)

Not in moves.json and not in any species pool. Builds that use it are shown as disabled in the simulator.

| Move | Builds |
|---|---|
| Hidden Power Ice | 89S, 128S, 212S |
| Hidden Power Fire | 162S |
| Hidden Power Ground | 284S |

## Other data issues noticed (not moves)

(See also section B of `docs/sim-assumptions.md` for data values that differ from the main series.)

- **`battle.multiHit` is set on Torment, Gigaton Hammer and Blood Moon** in moves.json; these are not multi-hit moves.
- **Drampanite**'s description says "Mega Diancie".

- **Mortal Spin** appears twice in moves.json (id 855 with 10 PP, id 879 with 15 PP). The simulator uses the first row it finds and logs a warning. Delete the wrong one.
- **Zero to Hero** (Palafin) is missing from abilities.json.
- **Snowbronite** is listed in Slowbro-Mega's Items but does not exist in items.json (likely a typo for Slowbronite).
- **Slowbro-Galar** has no Ability or Moves in pokemon.json, and **Musharna** has an empty Ability list, so neither can be used in a battle yet.
- **Alakazam-Mega** has no Mega stone in items.json (no Alakazite). **Medichamite** and **Tyranitarite** are flagged inChampions but Medicham-Mega and Tyranitar-Mega are not.
- builds.json: build with pokemon field "F" should read Basculegion-F; one build has a malformed line ("Relaxed Nature   / 0 Spe"); 2 builds hold Clear Amulet, which is not in items.json.
