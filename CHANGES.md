# AI: weather archetypes, weather-aware search, support valuation

Touches `js/sim/ai/heuristic.js`, `js/sim/ai/hybrid/{hybrid,searchWorker,beliefTracker}.js`; new test `tests/sim/ai-weather-support.test.js` (needs no assets).

- **Team Preview synergy (both AIs).** `HeuristicAI.Archetype.profileOf` finds weather setters (Drizzle etc., Rain Dance-type moves) and what depends on weather (Swift Swim / Chlorophyll / Sand Rush / Slush Rush, Electro Shot / Solar Beam one-turn charge, 100%-accurate Hurricane / Thunder / Blizzard, the Water/Fire boost). Bringing a setter with dependents gets a large bonus; dependents with no setter are penalised; leading dependents without the setter is penalised (less if the setter is in the back to switch in). Matchups are re-scored with the weather up. The Hybrid preview uses the same functions plus a utility term.
- **Weather-aware search.** The abstract model tracks weather and its turns, Drizzle on switch-in (no refresh if already up), Swift Swim speed doubling, Water/Fire 1.5x/0.5x, accuracy in weather, and charge moves delivering half damage per turn unless their weather is up. Switching a setter in is ranked highly when dependents are on the field and the weather is missing or overridden. Leaf evaluator adds weather-dependence, screens, burn/Taunt/Encore/stat-drop terms and weights health by a Pokemon's worth.
- **Support valuation.** Fake Out flinch, Prankster (+1, fails on Dark), Quash, Encore (Fake Out/Protect/status lock), Taunt, Will-O-Wisp scaled by the target's physical threat, Reflect/Light Screen/Aurora Veil, pivots (U-turn, Flip Turn, Volt Switch, Parting Shot), healing (Recover, Life Dew, Heal Pulse, Hospitality) scaled by the healed Pokemon's worth. `worth()` / `matchup()` now count utility so Sableye/Sinistcha are protected and fielded.
- **Lead / counter-lead and bring selection (both AIs).** Team Preview now models the opponent from public species data only (ability list, move pool, base stats): `Archetype.foePlans` returns weighted (bring four, open two) plans and each foe's chance of being brought. My (bring, lead) options are scored against those plans: can my two answer both of their openers, does each of mine have a good target, who covers what they hold back, and who wins the turn-1 weather war (`weatherWar`: the slowest setter, fastest in Trick Room, keeps its weather). Bring cover is weighted by how likely each foe is to come instead of all six equally. Mega Stone holders are profiled with their Mega ability (Mega Swampert counts as Swift Swim in Preview), and a Swift Swim foe is treated as faster when rain is the assumed weather.
- The value net still reads the same 5 features; new terms are added on top, so `weights.json` stays valid (retraining with `scripts/train-hybrid.js` is recommended).

## Simulator UI redesign
- Team sheet and battle screens restyled (see docs/sim-ui.md), back sprites for your side, log pinned on screen.

# Sprites everywhere, simulator header overlap, sprite-only tier list

Unzip over the project root (overwrites existing files).

## One sprite resolver (`js/mega-sprites.js`)
- New `MegaSprites.spriteChain / spriteUrl / spriteError / bindSprite`. One ordered list of URLs per Pokémon, walked on `onerror`,
  in the same order the Builds page uses: local mega GIF -> Showdown animated -> Smogon -> base species -> substitute.
- Showdown file names are built correctly: `Charizard-Mega-X` -> `charizard-megax`, `Tauros-Paldea-Aqua` -> `tauros-paldeaaqua`,
  `Mr. Mime-Galar` -> `mrmime-galar`, `Urshifu-Rapid-Strike` -> `urshifu-rapidstrike`. Every split point is tried, so unusual names still resolve.
- `item` option: a Mega Stone / Primal Orb / form item (Rusted Sword, Ogerpon masks, ...) shows that form (Charizard + Charizardite X -> Mega Charizard X).
- Accents, ♀/♂, `Zygarde-10%` and "Mega Charizard X" word order are normalised. `/simulator/` and `/settings/` added to the asset-prefix list.

## Pokédex, Movedex, Abilitydex, Itemdex (`js/dex-shared.js`)
- `getSpriteUrl` / `handleSpriteError` / `spriteImgHtml` now use the resolver (old chain kept as a fallback if `mega-sprites.js` is missing).

## Home
- Hero damage roll: attacker and defender sprites with their held-item badges (mega form when the item is a Mega Stone).
- "Build of the day": the matchup strip shows the defender's sprite and item; the main sprite uses the same resolver.
- Meta tier list: sprites only (no pill, name or number; name stays in the tooltip and `aria-label`), 30 Pokémon per format.
  Tiers are now S #1-5, A #6-12, B #13-22, C #23-30 (`TIERS` / `TIER_LIMIT` in `js/home-featured.js`).

## Simulator
- `.sim-wrap` clears the fixed site header (`padding-top: calc(var(--header-h) + 1.5rem)`), so the title no longer sits under the logo and nav.
- Sprites use the resolver with the full fallback chain (battle cards, team preview) and no longer use pixelated scaling.
- Setup cards show a sprite strip of the selected team.
- `scripts/build-sim-standalone.js` includes `js/mega-sprites.js`. Rerun `npm run build:sim-standalone` once `assets/` is present.

# Live data: Champions Battle Data API replaces top_pokemons.json

Unzip over the project root (overwrites existing files). No assets needed; `assets/top_pokemons.json` is no longer read.

- New `js/champions-api.js` (`window.ChampionsAPI`): one client for https://championsbattledata.com
  (see `pokemon_champions_battle_data_api.md`). `/api/rankings` for the ladder, `/api/battle/:format/:name` for usage rows,
  plus index, metadata, Pokémon record and sprite/type-icon URL helpers.
- Rankings are mapped to the old `{ Singles: [...], Doubles: [...] }` shape and to the spelling in `assets/pokemon.json`, so meta ranks,
  the home tier list, builds sorting, counters, calc threat lists, compare and team builder analysis work unchanged.
- Responses are cached in memory and localStorage (rankings 10 min, usage 30 min). If the API is unreachable the last saved copy is used.
- Home, Builds, Calc, Compare, Counter, Team Builder and Pokédex load `js/champions-api.js`.
- Pokédex: new "Live ladder usage" panel (Singles/Doubles tabs, ladder position, top moves, items, abilities, natures, teammates, spreads).
- Home tier note shows when the ladder data was last updated.

# Builds: serial Top Pokémon sort

- `builds/index.html`: new sort **Top Pokémon (#1 → meta + all builds)**. Builds are listed in `top_pokemons.json`
  order (#1, #2, #3, ...) and include every build of each ranked Pokémon, not just meta-tagged ones. Within a Pokémon,
  meta-tagged builds come first, then the others by build id. Singles and Doubles interleave (#1 Singles, #1 Doubles, ...).
  Unranked Pokémon follow at the end. "High → Low" reverses the ranked order; unranked stay last.
- The old sort is now labelled **Meta Rank (tagged builds only)** and behaves as before.
- Non-meta builds of a ranked Pokémon get a quiet **TOP #n** pill next to the gold **META #n** pill, so the order is
  visible on the cards.

# Ability effects: one editable file

- New `js/battle/ability-effects.js` holds every ability the damage calc handles, as small tables with a
  how-to-edit header. Each ability is one line, for example
  `technician: [{ mult: 1.5, when: c => c.basePower <= 60 }]`. Multipliers are plain decimals (1.3, 0.75).
- Tables: `ATTACK_STAT`, `DEFENSE_STAT`, `BASE_POWER`, `DEFENDER_FINAL`, `ATTACKER_FINAL`, `IMMUNITIES`,
  `LOW_HP_BOOST`, `NORMAL_TO_TYPE` (-ate abilities), `FORCE_TYPE`, plus constants for Adaptability, Parental Bond,
  Mold Breaker, Infiltrator, Unseen Fist / Piercing Drill and Strength Sap.
- `damage-core.js` and `move-power.js` now read from that file instead of long `if (ability === ...)` chains.
  Results are unchanged (checked against the previous code on 46,200 ability / move / status / field combinations).
- New script tag `../js/battle/ability-effects.js` (after `move-index.js`) in builds, calc, compare, counter and
  teambuilder pages, and in `scripts/test-damage-calc.js`.
- Not in the file (still elsewhere, listed in its header): Quick Feet, Protosynthesis / Quark Drive, Magic Guard,
  Ruin abilities, Skill Link, Heavy / Light Metal, weather-setting abilities.

# Toxic Boost in the damage calc + compact team builder editor

Unzip over the project root (overwrites existing files).

## Export: default ability
- `teambuilder/index.html`: the paste export now falls back to the species' default (first) ability when none was picked,
  the same one the editor already displays. The editor also saves that default into the slot, so nothing needs to be
  clicked just to make it export.

## Toxic Boost
- `js/battle/damage-core.js`: Toxic Boost doubles the user's Attack for physical moves while Poisoned or Badly Poisoned
  (now one line in `js/battle/ability-effects.js`: `toxicboost` in `ATTACK_STAT`). Special moves, Burned and healthy users are unaffected.
  Strength Sap also reads the target's boosted Attack.
- `js/analysis.js`: Toxic Boost now counts as 2x (was 1.5x) in the role/threat estimate. Guts stays 1.5x.
- `scripts/test-damage-calc.js`: Toxic Boost tests (poisoned, badly poisoned, special, burned, no ability).

## Team builder editor (`teambuilder/index.html`)
- Editor is about 310px tall on desktop (was 750px+), side by side: identity / item / ability / tera / moves on the left,
  nature / presets / EVs on the right. Phones use one column and the stat rows stay on one line each.
- Same fields, IDs and behaviour; only markup layout and a scoped CSS block (`#builder-view`) changed.
- Sprite beside Species, Nickname, Level, Gender and Shiny. Item, Ability and Tera share a row.
  Battle Forme toggle sits on the Tera Type label. "Remaining" EVs moved next to the nature picker.
- The hover lift on the editor card is off (it moved the inputs under the cursor).

# UI pass: dex rebuild, mobile scrolling, touch hover

Unzip over the project root (overwrites existing files). No new assets needed.

## What was wrong
- Scrolling inside a Pokémon sheet scrolled the page behind it (iOS/Android ignore `body{overflow:hidden}`),
  and the move list was a second scroll box inside the first.
- `overflow-x:hidden` on html/body/.builds-container turned them into scroll containers (broke sticky, caused nested scrolling).
- Hover lifts/glows stuck after a tap on phones.
- Dex filters took 3+ screens on a phone before the first Pokémon; Move Dex rendered every move at once.
- Dex pages used `<section>`, `<header>` and `<nav>`, which picked up site-wide `!important` mobile rules.
- `counter/index.html` had a stray block of declarations with no selector (`.target-editor-toggle`).

## Site-wide
- `js/main.js`: `PCGScrollLock`, which pins the body, restores the exact scroll position, and auto-detects
  any visible `.modal`, `.overlay`, `.modal-overlay`, `.st-overlay` or `[aria-modal]`. The nav menu uses it too.
- `css/theme.css` section 7: scroll containment on overlays, touch-action, 16px inputs on touch (stops iOS zoom),
  static ambient background on phones, `text-wrap: balance`.
- Every `:hover` rule in all stylesheets and inline `<style>` blocks is wrapped in `@media (hover: hover)`.
- `overflow-x: clip` instead of `hidden`; `100dvh` / `100svh` where `100vh` broke on mobile URL bars.

## Dex pages (Pokédex, Moves, Abilities, Items)
- New `css/dex.css`, `js/dex-shared.js`, `js/dex/*.js`, and the four `*/index.html`.
- Search first, type/category chips, a Filters sheet (count badge, reset, "Show N results"), sort in the results row.
- Details open in a bottom sheet (centred dialog on desktop): one scroll container, Back button, Esc, swipe-down and backdrop close,
  focus trap, focus returns to the card.
- Pokémon cards: larger sprite, one stat strip with the peak stat in the accent colour; list view as a second layout.
- Moves are paged, skeleton / empty / error states, `?q=` on the Pokédex so roster items link through.
