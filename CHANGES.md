# Ranked Seasons (server-rated ladder)

- **New:** `js/ranked/`, `server/`, `ranked/`, `css/ranked.css`, `js/sim/ui/ranked-ui.js`, `js/profile/ui/sections-ranked.js`, `tests/ranked/`, `docs/ranked.md`, `firebase.json`.
- **Changed:** `database.rules.json`, `js/online/net.js`, `js/profile/{store,achievements}.js`, `js/sim/ui/profile-hooks.js`, `simulator/index.html`, `profile/index.html`, `ladder/index.html`, `js/main.js`.
- Off until the server is deployed and `node server/admin.js enable` is run. Setup: `docs/ranked.md`.

# Accounts, online play and the Elo ladder

Unzip over the project root (overwrites existing files). Everything is optional: without a Firebase config the site behaves as before. Setup: `docs/online-setup.md`.

- **New:** `js/account/` (`elo.js`, `account.js`, `account-ui.js`, `firebase-config.js`), `js/online/net.js`, `js/sim/ui/online-ui.js`, `js/ladder.js`, `ladder/index.html`, `css/account.css`, `css/online.css`, `database.rules.json`, `docs/online-setup.md`, `tests/online/`.
- **Changed:** `js/main.js` (Ladder link, account button), `js/sim/ui/viewmodel.js` (`online` session mode), `js/sim/ui/app.js` (small hooks), `js/sim/ui/boot.js` (`?room=CODE` links, unfinished ranked games), `simulator/index.html` (scripts and styles).
- Sign in / sign up with Google or email (or continue as a guest). Simulator setup now has **Practice**, **Ranked vs AI** and **Online** tabs: ranked and casual quick matches, private rooms by code or link. Elo for both ladders with tiers, rating card after every game, history and leaderboards on `/ladder/`.
- The result screen now says "You won / You lost" in every mode except hot-seat (it previously always said "Match complete").
- `simulator/simulator-standalone.html` does not include online play (it needs a network); run `node scripts/build-sim-standalone.js` to pick up the new ranked-vs-AI mode.

# Quick Battle on the home page

Unzip over the project root (overwrites existing files).

- **New:** `js/sim/ui/quick-battle.js`, `css/quick-battle.css`. **Changed:** `index.html` (Quick battle section + hero button), `js/sim/ui/app.js` (`exportQuick` / `applyQuick`), `js/sim/ui/boot.js` (starts the battle from a Quick Battle hand-off), `docs/sim-ui.md`.
- The home page now has a Quick battle section with the same team sources, seed, opponent, Terastallization and Live Coach options as the simulator's setup. **Start battle** opens the simulator straight on the team sheet (`simulator/?quick=1`).
- `simulator/simulator-standalone.html` is unchanged; run `node scripts/build-sim-standalone.js` to pick up the new `boot.js` (harmless without it).

# AI evaluation harness, ablation switches, real usage data for the opponent model

Unzip over the project root. New: `js/sim/ai/hybrid/usage.js`, `scripts/eval-ai.js`, `scripts/build-usage.js`, `scripts/lib/ab-stats.js`, two test files. Changed: `heuristic.js`, `hybrid.js`, `beliefTracker.js`, `train-hybrid.js`, `simulator/index.html`.

## Evaluation harness (`node scripts/eval-ai.js`, header of the file lists every option)
- Fixed pool = every legal team in `assets/best_teams.json` Doubles. A **block** is one team pair + one seed played 4 times (A brings X on side 0 and on side 1, then A brings Y on side 0 and on side 1), so team strength and seat bias cancel inside the block. The unit of analysis is the block score; the output has the win rate (wins + ties/2) with a 95% t-interval, W-L-T, p against 50%, Elo, side-0/side-1 split, and how many blocks a +-3 point interval would need.
- `--ablate` runs the full Hybrid and the Hybrid minus each feature against the full Heuristic **on the same blocks and seeds** and prints the paired difference per feature with its CI (`helps` / `HURTS` / `not distinguishable from noise`). `--ablate heuristic` does the same for the Heuristic. `--a hybrid:weather=off --b hybrid` compares any two agents.
- `--team "Rain Team"` prints that team's per-Pokemon table (brought, led, win when brought / led, survives, KOs per game, damage per game); `--per-mon` aggregates the whole pool. Everything, including every game, is saved to `eval-results.json`.
- `--jobs` runs blocks in parallel processes. The Hybrid search is wall-clock limited (`--ms`), so a re-run is statistically but not bit-for-bit reproducible.

## Ablation switches (`Sim.HeuristicAI.flags`, `withFlags(flags, fn)`)
`weather` (setters, dependents, weather war, weather in the search model), `support` (Fake Out flinch, Taunt / Encore / Quash, Will-O-Wisp, screens, pivots, healing, the utility term in worth / matchup / preview), `counterLead` (foe bring / lead plans and the counter-lead + Intimidate-drop terms; off = every foe equally likely), `usage` (the new real-data model below). All true = shipped behaviour. Each agent gets its own flags (the Hybrid's timeout fallback keeps the flags of the decision that started it).

## Real usage data for the opponent model
- `scripts/build-usage.js` writes `js/sim/ai/hybrid/usage.json` from championsbattledata.com (`/api/rankings` + `/api/battle/:format/:name`), or offline with `--from <dir>` of saved responses. Rows are parsed by `usage.js`, which understands several spread notations.
- **Belief tracker**: starts from the species' real item / ability / spread / nature distribution (top 5 items + "other", up to 96 hypotheses) instead of the base-stat guess; falls back to `priors.json` for species without data. Inference from teammates: a weather-speed ability is likelier when their team can set that weather, and the **item clause** removes a revealed item from every teammate's belief. From revealed moves: two different moves without a switch rules out Choice items (on top of the existing Protect rule).
- **Likely foe moves** in the search and the preview: what they showed, then the species' most used moves, instead of the best-power guess.
- **Bring / lead prediction**: ladder popularity and teammate co-usage raise a species' chance of being brought; a lead rate (if the data has one) raises its chance of opening.

## Fix found on the way
- `hybrid.js` `unit()`: a `//` comment swallowed `prank: prof.prank, hosp: prof.hosp,` on the same line, so the search never saw Prankster or Hospitality (the worker reads both). They are set now; the Hybrid plays Sableye / Sinistcha differently, so retrain / re-evaluate (`node scripts/train-hybrid.js`, then `node scripts/eval-ai.js --ablate`).

# AI: weather archetypes, weather-aware search, support valuation

Touches `js/sim/ai/heuristic.js`, `js/sim/ai/hybrid/{hybrid,searchWorker,beliefTracker}.js`; new test `tests/sim/ai-weather-support.test.js` (needs no assets).

- **Team Preview synergy (both AIs).** `HeuristicAI.Archetype.profileOf` finds weather setters (Drizzle etc., Rain Dance-type moves) and what depends on weather (Swift Swim / Chlorophyll / Sand Rush / Slush Rush, Electro Shot / Solar Beam one-turn charge, 100%-accurate Hurricane / Thunder / Blizzard, the Water/Fire boost). Bringing a setter with dependents gets a large bonus; dependents with no setter are penalised; leading dependents without the setter is penalised (less if the setter is in the back to switch in). Matchups are re-scored with the weather up. The Hybrid preview uses the same functions plus a utility term.
- **Weather-aware search.** The abstract model tracks weather and its turns, Drizzle on switch-in (no refresh if already up), Swift Swim speed doubling, Water/Fire 1.5x/0.5x, accuracy in weather, and charge moves delivering half damage per turn unless their weather is up. Switching a setter in is ranked highly when dependents are on the field and the weather is missing or overridden. Leaf evaluator adds weather-dependence, screens, burn/Taunt/Encore/stat-drop terms and weights health by a Pokemon's worth.
- **Support valuation.** Fake Out flinch, Prankster (+1, fails on Dark), Quash, Encore (Fake Out/Protect/status lock), Taunt, Will-O-Wisp scaled by the target's physical threat, Reflect/Light Screen/Aurora Veil, pivots (U-turn, Flip Turn, Volt Switch, Parting Shot), healing (Recover, Life Dew, Heal Pulse, Hospitality) scaled by the healed Pokemon's worth. `worth()` / `matchup()` now count utility so Sableye/Sinistcha are protected and fielded.
- **Lead / counter-lead and bring selection (both AIs).** Team Preview now models the opponent from public species data only (ability list, move pool, base stats): `Archetype.foePlans` returns weighted (bring four, open two) plans and each foe's chance of being brought. My (bring, lead) options are scored against those plans: can my two answer both of their openers, does each of mine have a good target, who covers what they hold back, and who wins the turn-1 weather war (`weatherWar`: the slowest setter, fastest in Trick Room, keeps its weather). Bring cover is weighted by how likely each foe is to come instead of all six equally. Mega Stone holders are profiled with their Mega ability (Mega Swampert counts as Swift Swim in Preview), and a Swift Swim foe is treated as faster when rain is the assumed weather.
- **Intimidate-style entry drops in Team Preview (both AIs).** The foe model knows which species carry an ability that lowers stats on entry (Intimidate, or any ability whose text in your data says so) and predicts it will be run (85%) in every opening it plans. My lead options are scored by what that drop does to each lead's damage output: blocked (Clear Body, Hyper Cutter, Inner Focus, Oblivious, Own Tempo, Scrappy), reflected (Mirror Armor), inverted (Contrary), or turned into a boost (Defiant, Competitive, Guard Dog) versus plain physical leads that just lose Attack. Weighted by the share of the Pokemon's damage that is physical, so Competitive on a physical attacker is worth nothing. Nothing names a species; abilities outside the small behaviour table are classified from their description. Uses the current ability, not the Mega one, because Intimidate fires before Mega Evolution.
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

## Battlefield: weather, terrain, rooms and props
- Weather, terrain and rooms are separate visual layers that overlap; new DAY backdrop; hail and strong winds have their own effects.
- New `js/sim/props.js` + `assets/props/` (30 placeholder SVGs, `props.json`, README) for custom field art; `VM.fieldState()`; `tests/sim/props.test.js`.

## Pivot moves
- Parting Shot now debuffs the chosen foe (Atk/SpA -1) instead of the user, then switches the user out; Flip Turn / U-turn / Volt Switch always switch the user out (defined in `Engine.moveInfo`, not dependent on moves.json). Tests: `tests/sim/pivot.test.js`.

- Props: PNG (also webp/gif/jpg) named after the prop replaces its placeholder automatically; svg placeholder is the last fallback.
- Removed the always-on decor props (tree, rock, bush).
