# Simulator tab: how to use and what is verified (stage 2)

**Try it without deploying anything:** open `simulator/simulator-standalone.html` in a browser (one file, data and scripts inlined; only the Pokemon sprites load from the internet).
**On the real site:** copy the files from the zip into the site (paths are preserved), then run `npm run seo` once so the sitemap and meta tags include `/simulator/`. The header and footer links are added by `js/main.js`.

## What the tab does
- **Setup:** seed (editable, "New seed" button), opponent (random legal-move bot, hot-seat, heuristic AI when stage 3 is added), Terastallization toggle (off by default), and a team picker per side: Best teams, Builds library (illegal builds are shown disabled with the reason), Saved teams from the Team Builder, a PokePaste box, or a random legal team. Teams are validated with the rules from `docs/sim-assumptions.md`.
- **Team preview:** pick 4 of 6; the first two are leads.
- **Battle:** four Pokemon with sprites, HP bars (exact HP for your side, percent for the foe), status, stat stages, types, ability/item shown once revealed, field and side badges, turn counter. Per active Pokemon: move buttons (type, category, power, accuracy, PP, disabled moves show the reason), target picker, switch buttons, Mega Evolve / Terastallize toggles, forced-move continue button. "Damage preview" shows the BattleCalc range and KO chance per target. A screen-reader live region announces new log lines.
- **Log and replay:** plain-English log by turn; Export log; Export replay (seed + every choice); Load a replay and step turn by turn.
- **Result:** winner or tie, rematch with the same seed, list of unimplemented effects that came up.

## Verified (automated)
`npm run test:sim`: 96 tests, including the **view-model** tests (team sources, session, hidden info, damage preview, replay), a **fake-DOM smoke test that plays whole battles by clicking the rendered buttons** (vs the random bot and hot-seat, with replay controls), and a **browser-boot test that runs the standalone page's scripts as plain browser globals** and reaches the setup and preview screens.

## NOT verified
No browser was available in the build environment, so the **visual layout, colors, sprite loading, 360px-width appearance, keyboard focus order in a real browser and the screenshots** are untested. Please open the standalone file and tell me what looks wrong. The heuristic AI is stage 3.

## Showdown-style UI (team sheet + battle)
- **Team sheet** (team preview): Open/Closed team sheet tabs, YOU vs opponent, 2x3 cards with item, ability, nature (+/-) and colour-coded moves; click your cards to pick 4 (first 2 lead). Closed sheet hides the opponent's sets; "Hide" also hides their sprites.
- **Battle:** foes on top (front sprites), your Pokemon at the bottom (back sprites from `sprites/ani-back/`, falling back to the normal front sprite), name plates with HP bar, stat-stage tags, weather overlay, reserves and team HP in the corners.
- **Choices:** per Pokemon "What does X do?" with type-coloured move buttons, switch buttons with sprites, big MEGA / TERA toggles.
- **Log:** always on screen. Desktop: sticky right column. Narrow screens: pinned to the bottom. It shows the latest 3 turns (newest at the bottom, auto-scrolled); "Show all turns" expands it.
- `MegaSprites.spriteChain(name, { back: true })` returns the back-sprite URLs first, then the unchanged front chain.
