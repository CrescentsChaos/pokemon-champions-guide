# Singles battles

## Battle types
Defined once in `js/sim/team.js` (`BATTLE_TYPES`):

| id | Team Preview | On the field | Turn limit |
| --- | --- | --- | --- |
| `doubles` | bring 4 of 6, 2 leads | 2 per side | 100 |
| `singles` | bring 3 of 6, 1 lead | 1 per side | 100 |
| `singles6` | bring all 6, 1 lead | 1 per side | 300 |

The engine is shared. `rules.format: 'singles'` sets one field position (`battle.activeSlots`); `side.active[1]` stays `null`.
Online matches store the compact field `rules.battle` (`singles` / `singles6`); Doubles omits it.

## Deploy
1. Publish the changed site files.
2. Redeploy the ranked server (`server/`), which runs the same engine. Before this fix its Singles format asked for a second Pokemon after turn 1.
3. For online casual and private Singles, add this line to `database.rules.json` in three places, then publish the rules:

```
"battle": { ".validate": "newData.isString() && (newData.val() === 'singles' || newData.val() === 'singles6')" },
```

- `rooms` > `$code` > `rules`, beside `tera`
- `matches` > `$mid` > `rules`, beside `tera`
- `queue` > `$mode` > `$uid`, beside `ts`

Without these, Doubles still works and online Singles writes are denied.

## Current limits
- The Heuristic AI plays Singles legally but has not been tuned for it. Hybrid AI uses the Heuristic in Singles.
- `assets/best_teams.json` has no Singles teams yet, so Singles uses the Doubles Pro Teams. Added Singles teams are picked up automatically.
- Client-side ranked (vs AI and online) stays Doubles. No Singles leaderboards or tournaments were added.

## Tests
`node --test tests/sim/singles.test.js tests/online/singles.test.js`
