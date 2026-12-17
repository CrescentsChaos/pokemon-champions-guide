# Simulator tab: how to use and what is verified (stage 2)

**Try it without deploying anything:** open `simulator/simulator-standalone.html` in a browser (one file, data and scripts inlined; only the Pokemon sprites load from the internet).
**On the real site:** copy the files from the zip into the site (paths are preserved), then run `npm run seo` once so the sitemap and meta tags include `/simulator/`. The header and footer links are added by `js/main.js`.

## What the tab does
- **Setup:** seed (editable, "New seed" button), opponent (heuristic AI (`js/sim/ai/heuristic.js`) by default; also random legal-move bot, hot-seat, Hybrid AI), Terastallization toggle (off by default), and a team picker per side: Pro Teams (searchable by team name or Pokemon, every row shows the full team, **Randomize** button), Builds library (illegal builds are shown disabled with the reason), Saved teams from the Team Builder, a PokePaste box, or a random legal team. Teams are validated with the rules from `docs/sim-assumptions.md`.
- **Team preview:** pick 4 of 6; the first two are leads.
- **Battle:** four Pokemon with sprites, HP bars (exact HP for your side, percent for the foe), status, stat stages, types, ability/item shown once revealed, field and side badges, turn counter. Per active Pokemon: move buttons (type, category, power, accuracy, PP, disabled moves show the reason), target picker, switch buttons, Mega Evolve / Terastallize toggles, forced-move continue button. "Damage preview" shows the BattleCalc range and KO chance per target. A screen-reader live region announces new log lines.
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
