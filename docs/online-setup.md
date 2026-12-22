# Accounts, online play and the Elo ladder

Everything here is **optional**. With `js/account/firebase-config.js` left as `null` the site behaves exactly as before, except that the
"Ranked vs AI" mode keeps an Elo rating on the visitor's own device. To switch on sign-in, online matches and shared leaderboards you need
a free Firebase project (the site stays a static GitHub Pages site; there is no server of your own to run).

## What you get

| Feature | Needs Firebase? |
| --- | --- |
| Ranked vs AI with an Elo rating, history and tiers | No (saved in the browser; synced to the account if signed in) |
| Sign in / sign up with **Google** or **email + password**, password reset, guest sessions | Yes |
| **Online matches** against other people: ranked quick match, casual quick match, private rooms with a code or link | Yes |
| Shared **leaderboards** (`/ladder/`) for online and vs-AI ratings | Yes |

## One-time setup (about 10 minutes)

1. Go to <https://console.firebase.google.com>, **Add project** (Analytics is not needed). The free *Spark* plan is enough.
2. **Build > Authentication > Get started**. Under *Sign-in method* enable:
   - **Google** (choose a support email),
   - **Email/Password** (leave "Email link" off),
   - **Anonymous** (used for "Continue as guest").
3. **Authentication > Settings > Authorized domains**: add the domain that serves the site, for example `crescentschaos.github.io`.
   `localhost` is there by default for local testing.
4. **Build > Realtime Database > Create database**. Pick a region, start in *locked mode*.
5. **Realtime Database > Rules**: paste the whole content of [`database.rules.json`](../database.rules.json) and press **Publish**.
   (Or with the CLI: `firebase deploy --only database`.)
6. **Project settings (gear) > General > Your apps > Web app (`</>`)**: register an app, copy the `firebaseConfig` object.
7. Open `js/account/firebase-config.js`, replace `window.PCG_FIREBASE = null;` with that object. `databaseURL` is required; if the console
   did not show it, copy it from the Realtime Database page (it looks like `https://<project>-default-rtdb.firebaseio.com`).
8. Commit and push. Open the site: the header now has a **Sign in** button.

None of these values are secrets. What protects the data is `database.rules.json`, so make sure step 5 is done.

### Quick check
Open the site in two different browsers (or one normal and one private window), sign in with two accounts, go to
**Simulator > Online > Ranked match** in both, and you should be matched within a few seconds.

## How it works

### Accounts
`js/account/account-ui.js` (the header button and dialog, loaded on every page) loads `js/account/account.js` and the Firebase SDK only when
someone signs in or was signed in before, so visitors who never sign in download nothing extra. Guests use Firebase anonymous auth; signing up
from a guest session keeps the same user id. The database stores only a display name and ratings, never the email address.

### Elo
Implemented in `js/account/elo.js` (pure functions, unit tested).

- Everyone starts at **1200**. Expected score `E = 1 / (1 + 10^((opp - me) / 400))`, new rating `me + K * (score - E)`, rounded, minimum 100.
- **K = 40** for the first 20 games, **24** afterwards, **16** from 2100 up. A tie scores 0.5.
- Two separate ladders: **Online (vs players)** and **Vs AI**.
- The AIs have fixed ratings taken from this repository's own evaluation (`ladder-results.json`): Hybrid 1700, Hybrid fast 1690, Heuristic 1375, Random bot 870.
- Tiers (cosmetic): Rookie, Bronze 1000, Silver 1150, Gold 1300, Platinum 1450, Diamond 1600, Master 1800, Champion 2000.
- Ranked vs AI: the AI brings a random Pro Team, Terastallization is off, hints from the Live Coach are disabled, and leaving early (or closing the tab) is scored as a loss.

### Matchmaking
Ranked players are paired closest-rating-first. The allowed gap starts at 100 and grows by 50 every 10 seconds of waiting (up to 800), so
nobody waits forever. All browsers run the same pairing over the same queue, and only the player with the smaller user id creates the match, so a pair
is never created twice. Casual matching ignores rating. Private rooms use a 6-character code (or the `?room=CODE` link) and expire after 15 minutes.

### The battle itself (no game server)
Both browsers run the same deterministic engine from the same seed and the same two teams, so only decisions travel. Every decision goes through a
**commit / reveal** exchange so nobody can read the other player's choice before locking in their own:

1. each player writes `sha256(round | uid | match | random nonce | choice)`,
2. once both hashes are visible, each reveals the choice and the nonce,
3. each browser checks the hash and feeds the choice to its engine. A mismatch or a move the engine rejects ends the match in the honest player's favour.

Other behaviour: a decision clock (150 s at team preview, 90 s a turn, 60 s for a forced switch; a random legal choice is made for you when
it runs out), reconnect/resume after a reload (the battle is rebuilt from the stored reveals), win by timeout or disconnect after a grace period, and
resigning. A result only counts when **both** players report the same winner; contradicting reports void the match with no rating change.

### Data layout
`queue/<mode>/<uid>`, `invites/<uid>`, `rooms/<CODE>`, `matches/<id>` (players, seed, `teams`, `c` commits, `r` reveals, `presence`, `reports`),
`users/<uid>/active`, `profiles/<uid>`, `ladder/pvp|ai/<uid>`, `applied/<uid>/<matchId>`. The rules in `database.rules.json` make commits, reveals,
teams and reports write-once and owner-only, restrict ranked play to real accounts, bound every rating change to 40 points and require a finished ranked
match that was not already counted.

## Honest limits (read before running a competitive ladder)

Without a server you control, a determined cheater can do things the rules cannot prevent:

- **Win trading** between two accounts they own. Elo from the vs-AI ladder is computed in the browser and is for fun only (the page says so).
- **Seed grinding**: the match creator picks the random seed. Exploiting it requires simulating battles, so it is not casual cheating, but it is possible.
- A player who **never comes back** after losing keeps their rating until they next open the match (the unfinished match is offered for resume and the loss is applied then).
- The rating step is bounded by the rules but the exact Elo arithmetic runs in the client.

If you outgrow this, move result verification to a Cloud Function (Blaze plan): a function that replays `matches/<id>/r` through `js/sim/engine.js`
and writes `ladder/pvp` itself, after which the rules can deny all client writes to `ladder/`. The client already stores everything such a function needs.

## Troubleshooting

| Symptom | Fix |
| --- | --- |
| "This website address is not on the Firebase Authorized domains list" | Step 3: add the domain. |
| "The database refused that" / `PERMISSION_DENIED` | Step 5: publish `database.rules.json` (check the Rules tab says *Published*). |
| Google window closes immediately | Enable the Google provider (step 2) and allow pop-ups. |
| Stuck on "Searching" | You need a second player; test with two browsers. Ranked also needs a rating within the current window. |
| Ranked button asks me to sign in | Ranked needs an account; guests can play casual matches and private rooms. |
| `databaseURL` error in the console | Step 7: the config needs the Realtime Database URL. |

## Tests

```
node --test tests/online/*.test.js          # Elo, matchmaking, lockstep protocol, reload/resume, cheating, disputes
npm i -D jsdom                              # optional: also runs the UI tests (ranked game, online match through the real screens)
```
The online tests run the real engine and the real protocol against an in-memory mock of the Realtime Database that also enforces the same
write-once / owner-only rules in code (`tests/online/mock-rtdb.js`). They use a small synthetic dataset (`tests/online/helpers.js`), so they need no `assets/`.
The security rules file itself can only be exercised with the Firebase emulator, so after publishing it do the two-browser quick check above.

---

## Player profile (`profile/`)

The profile page is the signed-in player's hub: Overview (dashboard), Battle History with replays, Teams, Statistics, Competitive Intelligence, Achievements, Leaderboards, Tournaments, Friends and Settings. Other players' profiles open at `profile/?u=<uid>` and show only what that player allows.

**You must publish the updated `database.rules.json`** (Realtime Database → Rules) before the profile works. It adds these nodes, all with owner-only writes and the read rules described below. Nothing in the profile is hard-coded: every number comes from them.

| Node | Holds | Who can read |
| --- | --- | --- |
| `trainer/<uid>` | trainer card, trainer ID, privacy choices | any signed-in user |
| `tids/<id>` | trainer ID → uid (write-once, unique) | any signed-in user |
| `summary/<uid>` | lifetime counters (win rate, per-Pokémon, leads, matchups, rating curve, seasons) | per the owner's *statistics* setting |
| `battles/<uid>/<id>` | one compact record per battle (last 300 kept) | per the owner's *history* setting |
| `replays/<uid>/<id>` | gzip+base64 replay (same retention as the battle record) | owner only |
| `teams/<uid>`, `pubteams/<uid>` | saved teams; public copies | owner / per the *teams* setting |
| `shared/<CODE>` | team-code snapshots | any signed-in user |
| `friends`, `requests`, `followers`, `following`, `rivals`, `challenges`, `presence` | social graph | see `database.rules.json` |
| `live/<match>`, `spectate/<match>/<uid>` | spectating (both players must opt in) | signed-in users / match players |
| `boards/<scope>/<uid>` | leaderboard rows: `all`, `s-YYYY-MM`, `f-<format>`, `t` | everyone |
| `tournaments`, `trophies/<uid>` | tournaments and the trophies hosts award | signed-in users |
| `achievements/<uid>`, `settings/<uid>` | unlock times; notification choices | per the *achievements* setting / owner |

### How data gets there
* `js/sim/ui/profile-hooks.js` records every finished battle (ranked/casual/private online, ranked and practice vs AI, forfeits) through `js/profile/recorder.js`. One atomic write stores the record, the replay and the updated summary, then the leaderboard rows and achievements are refreshed. A result that cannot be saved (offline, rules not published) waits in `localStorage` (`pcg_profile_outbox`) and is retried at the next visit. Hot-seat games, guests and signed-out players are not recorded.
* Leaderboard ratings are tied by the rules to the verified `ladder/pvp` row, so a board entry cannot claim a rating the ladder does not hold. As with the ladder itself, the rest of a client-written row (win counts etc.) is only as trustworthy as the clients; there is no game server. Tournament results are entered by the host.
* Seasons are calendar months (UTC). Ratings carry over; the season board and the season record start fresh.

### Privacy
Each player chooses Everyone / Friends only / Only me for statistics, battle history, public teams, friends, achievements and online status, and whether spectators may watch their matches (off by default). The rules enforce this on the server side. Replays are always private. Hidden online status publishes nothing.

### Limits (by design)
* 300 battle records and their replays are kept per player; lifetime totals in `summary` keep counting.
* Competitive Intelligence reads those records and only reports a pattern with enough games behind it (thresholds are in `js/profile/intel.js`).
* No Cloud Functions are used, so nothing runs while nobody is signed in.

### Tests
`npm run test:profile` runs the profile suite: analysis against the real battle engine, the real `database.rules.json` evaluated for every read and write, the data layer, replay review, the simulator UI recording a battle end to end, and the profile page itself. The UI tests need `npm i --no-save jsdom` (they skip themselves without it).
