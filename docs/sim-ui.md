# Simulator tab: how to use and what is verified (stage 2)

**Try it without deploying anything:** open `simulator/simulator-standalone.html` in a browser (one file, data and scripts inlined; only the Pokemon sprites load from the internet).
**On the real site:** copy the files from the zip into the site (paths are preserved), then run `npm run seo` once so the sitemap and meta tags include `/simulator/`. The header and footer links are added by `js/main.js`.

## What the tab does
- **Setup:** seed (editable, "New seed" button), opponent (random legal-move bot, hot-seat, heuristic AI (`js/sim/ai/heuristic.js`)), Terastallization toggle (off by default), and a team picker per side: Best teams, Builds library (illegal builds are shown disabled with the reason), Saved teams from the Team Builder, a PokePaste box, or a random legal team. Teams are validated with the rules from `docs/sim-assumptions.md`.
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

The setup screen has a **Batch simulation (AI vs AI)** card. It plays your team (the "Your team" picker above) against the best teams with the Heuristic AI on both sides and shows won / lost / tied, win rate and average turns per opponent and overall.

- **Matches:** 1 to 1000. **Opponents:** all best teams (matches are split evenly, round-robin) or one best team. Illegal best teams are skipped and counted.
- **Fair seating:** your side alternates every full round, so neither team gets a seat advantage.
- **Reproducible:** every match uses the setup seed plus its match number (shown in the "Every match" list); the Terastallization checkbox applies.
- **Responsive:** matches run in small slices so the page stays usable; **Cancel** stops early and keeps the results so far. Roughly 100 ms per match on a desktop.
- Code: `VM.BatchRun` in `js/sim/ui/viewmodel.js` (headless, tested in `tests/sim/batch.test.js`) and `fillBatch` / `startBatch` in `js/sim/ui/app.js`.
