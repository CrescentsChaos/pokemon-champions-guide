'use strict';
const crypto = require('crypto');
const H = require('../online/helpers.js');
const config = require('../../js/ranked/config.js');
const Core = require('../../js/ranked/core.js');
const { createReferee } = require('../../server/ranked/referee.js');
const { createService } = require('../../server/ranked/service.js');
const { createMemoryStore } = require('../../server/ranked/store-memory.js');

const S = H.loadSim();
const data = H.makeData(S.Data);
const referee = createReferee({ Engine: S.Engine, Team: S.Team, env: S.env, data, config });
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const DAY = 86400000;

function world(opts) {
    const clock = { t: Date.UTC(2027, 0, 10) };
    const store = (opts && opts.store) || createMemoryStore();
    const service = createService({ store, referee, config, now: () => clock.t, sleep: () => new Promise((r) => setImmediate(r)) });
    return { clock, store, service };
}
/** Puts a placed player straight into the database. */
async function seed(w, uid, rp, extra, format) {
    const p = Object.assign(Core.newPlayer(Core.seasonAt(w.clock.t).id, rp), { placed: true, pm: 10, rd: 60, peakRp: rp, best: Core.rankIndex(rp), lastPlayed: w.clock.t }, extra || {});
    await w.store.update({ ['ranked/players/' + (format || 'vgc') + '/' + uid]: p });
}
async function queueAndMatch(w, a, b, format) {
    const f = format || 'vgc';
    await w.store.update({ ['ranked/queue/' + f + '/' + a]: { ts: w.clock.t }, ['ranked/queue/' + f + '/' + b]: { ts: w.clock.t } });
    const made = await w.service.matchmake(f);
    return made[0];
}
/**
 * Writes what two honest browsers would write. opts: { stopAfter: rounds, silent: uid who stops answering,
 * resign: uid, report: false, lie: uid, badHash: uid }
 */
async function play(w, mid, opts) {
    opts = opts || {};
    const match = await w.store.get('matches/' + mid);
    const uids = [match.players[0], match.players[1]];
    const teams = [H.makeTeam(0), H.makeTeam(5)];
    const up = {};
    uids.forEach((u, i) => { up['matches/' + mid + '/teams/' + u] = JSON.stringify(teams[i]); up['matches/' + mid + '/joined/' + u] = true; });
    const battle = new S.Engine.Battle(S.env, data, { seed: match.seed, rules: match.rules, teams: teams.map((t, i) => ({ name: match.names[i], slots: t.slots })) });
    const rng = new S.PRNG('play:' + mid);
    let round = 0, last = null;
    while (!battle.ended && battle.pending) {
        const p = battle.pending; if (p !== last) { last = p; round++; }
        if (opts.stopAfter != null && round > opts.stopAfter) break;
        w.clock.t += 5000;
        const sides = p.sides.slice(); let fed = 0;
        for (const s of sides) {
            if (uids[s] === opts.silent) continue;
            const choice = JSON.stringify(S.RandomBot.chooseRandom(battle, s, (n) => rng.int(n)));
            const h = sha([round, uids[s], mid, 'nonce', choice].join('|'));
            up['matches/' + mid + '/c/' + round + '/' + uids[s]] = { h: opts.badHash === uids[s] ? sha('x') : h, t: w.clock.t };
            up['matches/' + mid + '/r/' + round + '/' + uids[s]] = { choice, nonce: 'nonce' };
            const r = battle.choose(s, JSON.parse(choice)); if (!r.ok) throw new Error(r.error);
            fed++;
        }
        if (fed < sides.length) break;
    }
    const winner = battle.ended ? (battle.winner === 'tie' ? -1 : battle.winner) : null;
    if (opts.resign) { const s = uids.indexOf(opts.resign); up['matches/' + mid + '/reports/' + opts.resign] = { winner: 1 - s, reason: 'resign', t: w.clock.t }; }
    else if (battle.ended && opts.report !== false) uids.forEach((u, s) => { up['matches/' + mid + '/reports/' + u] = { winner: opts.lie === u ? s : winner, reason: 'normal', t: w.clock.t }; });
    await w.store.update(up);
    return { uids, winner, battle };
}
module.exports = { H, S, data, config, Core, referee, world, seed, queueAndMatch, play, DAY, sha };
