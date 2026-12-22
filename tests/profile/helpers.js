'use strict';
/** Shared helpers for the profile tests: real engine, small synthetic data set (no assets/ needed). */
const H = require('../online/helpers.js');
const S = H.loadSim();
const data = H.makeData(S.Data);

/** Plays one complete battle with random legal bots on both sides. Returns { battle, teams }. */
function playBattle(seed, offA, offB, rules) {
    const teams = [H.makeTeam(offA == null ? 0 : offA, 'Alice team'), H.makeTeam(offB == null ? 5 : offB, 'Bob team')];
    const battle = new S.Engine.Battle(S.env, data, { seed: 'seed-' + seed, rules: Object.assign({ tera: false }, rules || {}), teams });
    const r = [new S.PRNG('botA:' + seed), new S.PRNG('botB:' + seed)];
    let guard = 0;
    while (!battle.ended && guard++ < 2000) {
        const p = battle.pending; if (!p) break;
        p.sides.forEach((s) => {
            if (p.got[s] !== undefined) return;
            const c = S.RandomBot.chooseRandom(battle, s, (n) => r[s].int(n));
            const res = battle.choose(s, c); if (!res.ok) throw new Error('bot choice rejected: ' + res.error);
        });
    }
    return { battle, teams };
}
const slotsOf = (teams) => teams.map((t) => t.slots);
module.exports = { H, S, data, playBattle, slotsOf };
