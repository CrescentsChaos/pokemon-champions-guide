# Ranked Seasons

Server-rated competitive ladder. Code: `js/ranked/` (rules and UI), `server/` (authority), `ranked/` (dashboard).

## Switching it on
Until step 5, the site behaves as before.

1. Run in the full project (it needs `assets/*.json`).
2. Host the server. Pick **one**:
   - **Cloud Functions** (needs the Blaze pay-as-you-go plan, so a billing card): `npm i -g firebase-tools`, `firebase login`, `cd server/functions && npm i && cd ../..`, `firebase deploy --only functions,database --project <id>`.
   - **Your own always-on machine**: `npm i --no-save firebase-admin`, set `GOOGLE_APPLICATION_CREDENTIALS` (service account key, never commit it) and `FIREBASE_DATABASE_URL`, then `node server/worker.js`.
3. Publish `database.rules.json` if you did not deploy it above.
4. Publish the site.
5. `node server/admin.js enable` (same environment variables as the worker). `disable` goes back.
6. Play one match between two accounts and check `/ranked/`.

If the database region is not `asia-southeast1`, change `REGION` in `server/functions/index.js`.
**Redeploy the server whenever the engine or `assets/` change.** A server with older data cannot replay newer moves; such matches are voided.

## Rules (all in `js/ranked/config.js`)
| Topic | Rule |
| --- | --- |
| Gain / loss | K = 40 (20 RP between equals), up to +60% while uncertain; a win or loss is 4 to 35 RP, plus streak bonus on wins |
| Placements | 10 rated matches from 1000 RP, cannot place above 1599 |
| Streak bonus | +2 from the 3rd straight win, +4 from the 5th, +6 from the 7th, +8 from the 10th. A draw keeps the streak; a loss ends it |
| Seasons | 3 months, first one from 1 Dec 2026. Reset: `1000 + (rp - 1000) / 2`, at most 1599 |
| Decay | Elite Four and up: warning after 10 idle days, then 5 RP a day from day 14, never below 1600 |
| Same opponent in 24 h | games 1-3 full, 4-5 half, then unrated |
| Instant forfeit (turn 1 or earlier) | winner gets half; the forfeiter is flagged |
| Clocks | 150 s preview, 90 s turn, 60 s switch, +30 s server grace; 90 s to reconnect; 3 full-clock decisions in a row is AFK |
| Old Elo | VGC players with 5+ old games start placements between 800 and 1200 |

## How a result is decided
The server creates the match and the seed, then replays the stored commit/reveal moves with the same engine. A finished replay beats any report. A resignation counts only against its author. Timeouts and disconnects use server timestamps.

## Moderation
`node server/admin.js flags | void <matchId> <reason> | ban <uid> <reason> | unban <uid>`

Flags never punish by themselves. Read them before voiding or banning.

## Limits
- Win trading between a person's own accounts is damped and flagged, not prevented.
- A player using an outside bot or calculator cannot be detected from moves.
- Notifications are in-app only (dashboard), no email or push.
- The vs-AI ladder stays a casual, browser-computed rating. It earns no RP.
- Teams can be read by the opponent during a match, as before.
- Every minute the server reads player tables; past a few thousand players, move standings and decay to indexed queries.
