# Simulator tab: how to use and what is verified (stage 2)

**Try it without deploying anything:** open `simulator/simulator-standalone.html` in a browser (one file, data and scripts inlined; only the Pokemon sprites load from the internet).
**On the real site:** copy the files from the zip into the site (paths are preserved), then run `npm run seo` once so the sitemap and meta tags include `/simulator/`. The header and footer links are added by `js/main.js`.

## What the tab does
- **Setup:** seed (editable, "New seed" button), opponent (heuristic AI (`js/sim/ai/heuristic.js`) by default; also random legal-move bot, hot-seat, Hybrid AI), battle format, clauses, and available Pokemon. **Champions Doubles** keeps the Species and Item clauses; **Anything Goes** disables both clauses and ignores the `inChampions` availability flags for Pokemon and items. Terastallization is off by default in both formats and can be enabled in the setup rules. Anything Goes' selectable roster includes every non-Mega species in `pokemon.json`; a set still needs an ability and moves present in the global data. Species-specific learnsets and ability lists are unavailable for most non-Champions species, so their moves and ability cannot be checked against a species learnset. If a team set omits a Tera Type, its primary type is used. Rosters can be customized and saved as local formats. Each side has a team picker: Pro Teams (searchable by team name or Pokemon, every row shows the full team, **Randomize** button), Builds library (illegal builds are shown disabled with the reason), Saved teams from the Team Builder, a PokePaste box, or a random legal team. Teams are validated against the selected format and the rules from `docs/sim-assumptions.md`.
- **Team preview:** pick 4 of 6; the first two are leads.
- **Battle:** four Pokemon with sprites, HP bars (exact HP for your side, percent for the foe), status, stat stages, types, ability/item shown once revealed, field and side badges, turn counter. Per active Pokemon: move buttons (type, category, power, accuracy, PP, disabled moves show the reason), target picker, switch buttons, Mega Evolve / Terastallize toggles, forced-move continue button. "Damage preview" shows the BattleCalc range and KO chance per target. A screen-reader live region announces new log lines.
- **Terastallization:** available only when the selected format allows it and the Pokemon has a Tera Type. The engine applies the type change and tracks the once-per-side limit; `tests/sim/commander-tera.test.js` verifies both successful and disabled cases.
- **Log and replay:** plain-English log by turn; Export log; Export replay (seed + every choice); Load a replay and step turn by turn.
- **Result:** winner or tie, rematch with the same seed, list of unimplemented effects that came up.

## Verified (automated)
`npm run test:sim`: 96 tests, including the **view-model** tests (team sources, session, hidden info, damage preview, replay), a **fake-DOM smoke test that plays whole battles by clicking the rendered buttons** (vs the random bot and hot-seat, with replay controls), and a **browser-boot test that runs the standalone page's scripts as plain browser globals** and reaches the setup and preview screens.

## NOT verified
No browser was available in the build environment, so the **visual layout, colors, sprite loading, 360px-width appearance, keyboard focus order in a real browser and the screenshots** are untested. Please open the standalone file and tell me what looks wrong. The heuristic AI plays from public information only (see the header of `js/sim/ai/heuristic.js`).

## Showdown-style UI (team sheet + battle)
- **Team sheet** (team preview): Open/Closed team sheet tabs, YOU vs opponent, 2x3 cards with item, ability, nature (+/-) and colour-coded moves; click your cards to pick 4 (first 2 lead). Closed sheet hides the opponent's sets; "Hide" also hides their sprites.
- **Battle (pixel scene layout):** left, a night-meadow battlefield with foe name plates top-left, your plates bottom-right (exact HP for you, bar only for the foe), pokeball rows, a TURN badge and field/side-condition chips. Under it a message box ("What will X do?") and SOUND / backdrop / speed buttons. The backdrop follows the weather when set to AUTO (rain = storm, sand = desert, snow); the button cycles meadow, dusk, cave, desert, snow, storm. Sound is off by default (tiny synth blips); backdrop, sound and speed are remembered in localStorage.
- **Command panel (right):** one tab per active Pokemon, 2x2 move cards (type icon, category dot, PP, damage range and KO chance per foe), SWITCH (bench list), the info button (damage preview on/off), EXPERT (Mega / Tera toggles) and GO. Keys: 1-4 moves, S switch, Esc clear, Enter GO. Choosing a move jumps to the next Pokemon's tab.
- **Turn log:** one turn at a time with previous/next arrows and a LIVE badge. Moves show as "You Name > [Move]" with per-target damage %, KO and (2x, crit); other events are plain lines. The engine's `hit` log entries now carry `mult` / `crit` fields for this (text is unchanged).
- On narrow screens the layout stacks: scene, message box, command panel, log.

## Batch simulation (AI vs AI)

The setup screen has a **Batch simulation (AI vs AI)** card. It plays your team (the "Your team" picker above) against the Pro Teams with the Heuristic AI on both sides and shows won / lost / tied, win rate and average turns per opponent and overall.

- **Matches:** 1 to 1000. **Opponents:** all Pro Teams (matches are split evenly, round-robin) or one Pro Team. Illegal Pro Teams are skipped and counted.
- **Fair seating:** your side alternates every full round, so neither team gets a seat advantage.
- **Reproducible:** every match uses the setup seed plus its match number (shown in the "Every match" list); the Terastallization checkbox applies.
- **Responsive:** matches run in small slices so the page stays usable; **Cancel** stops early and keeps the results so far. Roughly 100 ms per match on a desktop.
- Code: `VM.BatchRun` in `js/sim/ui/viewmodel.js` (headless, tested in `tests/sim/batch.test.js`) and `fillBatch` / `startBatch` in `js/sim/ui/app.js`.

## Pro Teams picker

- Source **Pro Teams** (the curated `best_teams.json` list). The list under the source menu shows every team with sprites and species names, so you can see a team while you search. Typing in the search box filters by team name or by any Pokemon on the team (all words must match; case, spaces and dashes are ignored). Click a row to select it; **Show sets** under the preview lists items, abilities, natures and moves.
- **Randomize** picks a random legal Pro Team (never the one already selected), clears the search and scrolls the pick into view. Each side has its own button.
- Code: `viewProPicker`, `proMatches`, `randomPro`, `teamSummary` in `js/sim/ui/app.js`; tests in `tests/sim/pro-teams.test.js`.

## Heuristic AI target choice

Besides per-foe damage, the Heuristic AI now (flag `targeting`, on by default) credits a KO that lands before the foe moves (it removes that foe's attack), and treats Lightning Rod / Storm Drain (revealed, or by the species' ability list) and Rage Powder / Follow Me as redirection: it will not fire an Electric or Water move that gets pulled onto an absorbing foe, and Grass-type, Stalwart and Propeller Tail users are not redirected by Rage Powder / Stalwart rules.

## Battlefield layers and props (weather / terrain / rooms)

- The scene is built from independent layers, back to front: sky, props(sky), hills, ground, props(back), platforms, props(floor), **terrain effect**, Pokemon, **weather effect**, props(front), **room effects**, HUD. Weather, terrain and every active room each get their own element (`.wx-*`, `.tr-*`, `.rm-*`) and a class on the scene (`w-rain`, `t-grassy`, `r-trickRoom`...), so any mix shows at once, like the games.
- Backdrop in AUTO follows the weather: sun = day, rain = storm, sand = desert, snow/hail = snow, strong winds = dusk, else meadow. Terrain tints the platforms and floor; Trick Room / Wonder Room shift the sky colours; Gravity darkens the edges. The backdrop button also has a new DAY option.
- Weather shown is the *effective* weather (Cloud Nine / Air Lock hide it), from `VM.fieldState()` / `view.field`.
- **Props** (`js/sim/props.js`, images in `assets/props/`, config in `assets/props/props.json`): see `assets/props/README.md`. Missing images fall back to a labelled dashed box. `node scripts/gen-prop-placeholders.js` writes the placeholder SVGs without overwriting existing files. Tests: `tests/sim/props.test.js`.
- `simulator-standalone.html` is rebuilt by `scripts/build-sim-standalone.js` (now includes `props.js`); props load from `../assets/props/`, and `window.SIM_PROPS = {...}` can replace props.json when opened from disk.

## Live battle log
- While a turn plays, each log line appears **the moment its event starts** (the move row as the attacker winds up, its damage lines together with the HP drop at impact), instead of the whole turn showing up after the last animation. Implemented by holding back the new turn's entries (`App._hidden`) and calling `revealLog()` from `playback()`; `finishChange()` clears the hold-back and redraws normally. Fast-forward (click the field) and the 1x/2x/4x speed button still apply. Tests: `tests/sim/fx-balls.test.js`.

## Move animations (`js/sim/ui/movefx.js`)
Every move still picks its basic motion from `FX` (type x Physical / Special / Status); detail is now layered on top:
- **Charge-up:** the field takes the type's colour, a ring closes in on the user's feet and motes rise off the user.
- **Physical contact moves:** the user lunges with three fading afterimages and speed streaks along the path; the hit adds radial impact lines (and claw marks for slash-style moves).
- **Special moves:** the shot gets a glowing core, a big burst orb and rays when it lands. **Status moves:** rising aura rings.
- **Per-type finishers** (`signature()`): fire embers + flame pillars, water splash crown + ripples, grass leaf whirl + vines, electric jagged lightning bolt from the sky with fork + crawling sparks + flash, ice growing crystals that shatter, fighting multi-hit stars, poison bubbles + sludge splats, ground cracks + rock columns, flying wind slashes + feathers, psychic expanding rings + pulsing aura, bug darts, rock boulders falling, ghost orbiting shadow orbs, dragon counter-rotating rings, dark vignette + shadow tendrils, steel sparks + clang, fairy hearts + sparkles.
- **Effectiveness:** super effective = bigger burst, bigger camera punch and a screen shake; not very effective = smaller. (The log's `hit` entries already carry `mult`.)
- The extra detail is wrapped so an error in it can never stop a turn.

## Pokeballs
- Each Pokemon gets **its own ball for the whole battle**, picked at random from a pool (seeded by the battle seed, so a replay shows the same balls and a rematch with a new seed shows different ones). The same ball is used for the send-out, the recall, and the little ball rows under the name plates.
- **Replace the art:** drop `pokeball.png`, `greatball.png`, `ultraball.png`, `premierball.png`, `luxuryball.png`, `timerball.png`, `duskball.png`, `quickball.png`, `repeatball.png`, `nestball.png`, `netball.png`, `diveball.png` or `healball.png` (png, webp, gif, jpg or svg; png is tried first) into `assets/props/`. Ball art is shown upright, square-ish, transparent background works best.
- **No image?** The ball is drawn with CSS in that ball's own colours, so nothing has to be supplied and a missing file never breaks a battle.
- **props.json** (`assets/props/props.json`, or `window.SIM_PROPS` when opened from disk): `"balls": ["pokeball", "greatball", "mycustom.png"]` sets the pool (a name with an extension is used as that exact file; `masterball` has CSS colours too but is not in the default pool); `"ball": "pokeball"` always uses that one ball.
- Code: `ballName / ballCandidates / ballCss / loadBall` in `js/sim/props.js`; `swap()` in `movefx.js`; `ballOf / ballDot` in `app.js`. `props.js` is now loaded by `simulator/index.html` and included by `scripts/build-sim-standalone.js`.

## Quick Battle (home page)

- **Where:** the "Quick battle" section on `index.html` (hero button "Quick battle" jumps to it). Two random Pro Teams are lined up on load, so one click on **Start battle** is enough.
- **Same options as the simulator setup:** every team source (Pro Teams with search and Randomize, Builds library, Saved teams, PokePaste, random legal team), seed, opponent (Heuristic AI, Hybrid AI, Random bot, Hot-seat), built-in or saved battle format, Terastallization toggle, Live Coach and Coach AI. Edit format clauses and Pokemon availability in the full simulator setup. The pickers are the simulator's own `viewPicker`, so both pages behave identically. Batch simulation and replays stay on the simulator page (the section links to it).
- **Layout:** a YOU vs OPPONENT matchup banner (team name, the six Pokemon, legality, Randomize / Change per side), a rules strip, a collapsible "Choose teams" area (built only when opened) and a big Start button.
- **Hand-off:** Start validates both teams (errors are listed on the home page), stores `App.exportQuick()` in `sessionStorage['pcg_quick_battle']` and opens `simulator/?quick=1`. `boot.js` restores it with `App.applyQuick()` (teams matched by name first), removes `?quick=1` from the URL and calls `start()`, so the simulator opens directly on the **team sheet**. A missing or unusable snapshot just shows the normal setup screen.
- **Loading:** `js/sim/ui/quick-battle.js` loads the team/setup code and the data JSON only when the section nears the viewport. Code: `QuickBattle.mount`, `QuickApp` (extends `Sim.App`) in that file; styles in `css/quick-battle.css` (plus `css/simulator.css` for the pickers).
