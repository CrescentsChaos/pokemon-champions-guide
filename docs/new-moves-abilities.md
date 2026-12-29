# Moves and abilities added in this pass

Everything the old `sim-coverage.md` listed as *unimplemented* or *partial* is now handled in the simulator, and the calc was extended where a rule affects damage. Tests: `tests/sim/newmoves.test.js`.

## Simulator - moves
Transform, Conversion 2, Electrify, Simple Beam, Swallow, Spit Up (Stockpile now tracks its own stage changes), Forest's Curse, Trick-or-Treat, Magic Powder, Octolock, Court Change, Doodle, Dragon Cheer, Teatime, Revival Blessing, Heal Block, Acupressure, Fling, Bug Bite, Pluck, Beat Up, Future Sight / Doom Desire, Uproar, Beak Blast, Round, Fickle Beam, Assurance, Payback, Avalanche, Stomping Tantrum, Temper Flare, Bitter Malice (Frostbite status), Gigaton Hammer / Blood Moon (no repeat), Jump-Kick family and Supercell Slam crash damage (1/2 max HP), Population Bomb (per-hit accuracy), Glaive Rush, Salt Cure, Syrup Bomb, Psychic Noise, Order Up, Snipe Shot, Lunar Dance (PP restore), Tera Blast (Stellar), Flying Press.

## Simulator - abilities
Commander, Cud Chew, Forecast, Hunger Switch, Illusion (foe sees the disguise until the holder takes move damage), Imposter, Mimicry, Receiver, Special Order, Stance Change, Symbiosis, Zero to Hero, Simple; Eelevate, Ripen, Spicy Spray, Battle Bond now marked fully implemented.

## Calc (js/battle)
Added type (`type3`) for effectiveness, STAB and weather; Flying Press dual type; Hard Press power; Tera Blast category; Aura Wheel type (Hunger Switch "Active" = Hangry); Frostbite (halves Sp. Atk); Eelevate immunity; Ripen resist Berries (x0.25); Wide Open (`defender.wideOpen`); form rules in `AbilityEffects.FORMS` / `applyForms`: Stance Change, Zero to Hero, Forecast, Mimicry, Special Order, Commander (`side.commanded`).

## Assumptions to check
- Special Order: the data gives no size; +1 Sp. Atk is assumed.
- Snipe Shot follows the data text (sets Reflect), not the main-series rule.
- Revival Blessing revives the first fainted party member (no prompt).
- Acupressure only targets the user; Conversion 2 picks randomly among resisting types.
- `assets/moves.json`: Aqua Step's `statChanges` is now an array and Torment / Gigaton Hammer / Blood Moon no longer carry a bogus `multiHit`; the loader also wraps single objects.
- The calc UI has no third-type selector or Wide Open / Commander toggle (core supports them); set the type in Type 2 instead.

## Fixes found while checking Speed Boost, Eelevate, Multiscale, Shadow Tag, Aerilate, Contrary, Fairy Aura, Spicy Spray, Tough Claws, Sharpness, No Guard, Stomping Tantrum and Electro Shot
All of the abilities and both moves were already handled in test battles. Checking Speed Boost exposed a timing bug: it now raises Speed at the first end-of-turn after entry, then at each subsequent end-of-turn. Two other real bugs turned up:
- `js/battle/type-chart.js`: Ghost had `fighting: 0` (Ghost moves such as Shadow Ball could not hit Fighting types, e.g. Sneasler) and Fairy was missing `fire: 0.5`. Both fixed; a test now checks all 324 type pairs.
- Electro Shot: in rain it skipped the charge but not the +1 Sp. Atk, and the engine logged a false "charge timing" notice. Geomancy (`after_charge`) hit the same notice and never applied its boosts; both fixed.
`simulator/simulator-standalone.html` has the chart fix applied by hand; rebuild it with `npm run build:sim-standalone` to pick up the engine changes.

- Mega Evolution: the "[Unimplemented ability]" notice now only appears for abilities that really are unimplemented (it used to fire for any Mega ability without an on-entry hook, e.g. Contrary on Staraptor-Mega).
