'use strict';
/**
 * Decides who won a ranked match from the evidence in matches/<id>, by replaying it on the server with the same
 * engine and data as the browsers. What the two clients *claim* is never enough on its own:
 *   - a finished replay is the truth, whatever was reported;
 *   - a resignation only counts against the player who wrote it;
 *   - timeout / disconnect claims are checked against server timestamps.
 */
const crypto = require('crypto');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const parse = (s) => { try { return JSON.parse(s); } catch (e) { return undefined; } };

/** env/data/Engine/Team come from load-engine.js (or the test harness). */
function createReferee({ Engine, Team, env, data, config }) {
    const M = config.match;
    const limitOf = (p) => (p.type === 'preview' ? M.previewSeconds : p.type === 'switch' ? M.switchSeconds : M.moveSeconds);

    function judge(mid, match, now) {
        const uids = [String(match.players[0]), String(match.players[1])];
        const reports = match.reports || {}, teams = match.teams || {}, joined = match.joined || {}, presence = match.presence || {};
        const flags = [];
        const age = now - (match.created || 0);
        let turns = 0;
        const final = (winner, reason) => ({ status: 'final', winner, reason, turns, flags });
        const lose = (side, reason) => final(1 - side, reason);
        const voided = (reason, extra) => Object.assign({ status: 'void', reason, turns, flags }, extra || {});
        const pending = () => ({ status: 'pending', turns, flags: [] });

        const resigned = [0, 1].filter((s) => reports[uids[s]] && reports[uids[s]].reason === 'resign' && reports[uids[s]].winner === 1 - s)
            .sort((a, b) => (reports[uids[a]].t || 0) - (reports[uids[b]].t || 0));

        const has = [0, 1].map((s) => typeof teams[uids[s]] === 'string');
        if (!has[0] || !has[1]) {
            if (resigned.length) return lose(resigned[0], 'resign');
            // (the players can write match.status, so it must not shorten this wait)
            if (age < M.teamWaitSeconds * 1000) return pending();
            const absent = [0, 1].filter((s) => !joined[uids[s]]);
            if (absent.length || (!has[0] && !has[1])) return voided('no-show', { dodgers: absent.map((s) => uids[s]) });
            return lose(has[0] ? 1 : 0, 'no-show'); // accepted the match, then never sent a team
        }

        const rules = Object.assign({}, match.rules);
        const parsed = [0, 1].map((s) => parse(teams[uids[s]]));
        const illegal = [0, 1].filter((s) => {
            try { return !parsed[s] || !Array.isArray(parsed[s].slots) || !Team.validateTeam(data, parsed[s].slots, rules).ok; }
            catch (e) { return true; }
        });
        if (illegal.length) {
            illegal.forEach((s) => flags.push({ uid: uids[s], type: 'illegal-team' }));
            return illegal.length === 2 ? voided('illegal-teams') : lose(illegal[0], 'illegal-team');
        }

        let battle;
        try {
            battle = new Engine.Battle(env, data, { seed: match.seed, rules, teams: [0, 1].map((s) => ({ name: (match.names || {})[s] || 'Player ' + (s + 1), slots: parsed[s].slots })) });
        } catch (e) { flags.push({ uid: uids[0], type: 'engine-error' }); return voided('engine-error'); }

        let round = 0, last = null, roundStart = match.created || 0;
        const idle = [0, 0];
        for (let guard = 0; !battle.ended && battle.pending; guard++) {
            if (guard > 2000) return voided('engine-error');
            const p = battle.pending;
            if (p !== last) { last = p; round++; }
            const commits = (match.c || {})[round] || {}, reveals = (match.r || {})[round] || {};
            const sides = p.sides.slice();
            for (const s of sides) {
                const c = commits[uids[s]], r = reveals[uids[s]];
                if (!c || !r || p.got[s] !== undefined) continue;
                if (sha([round, uids[s], mid, r.nonce, r.choice].join('|')) !== c.h) { flags.push({ uid: uids[s], type: 'hash-mismatch' }); return lose(s, 'illegal-move'); }
                let res;
                try { res = battle.choose(s, parse(r.choice)); } catch (e) { res = { ok: false }; }
                if (!res.ok) {
                    const accuser = reports[uids[1 - s]];
                    flags.push({ uid: uids[s], type: accuser && accuser.reason === 'illegal-move' ? 'illegal-move' : 'desync' });
                    // Without an accusation from the opponent this is more likely a data mismatch than cheating: do not punish.
                    return accuser && accuser.reason === 'illegal-move' ? lose(s, 'illegal-move') : voided('desync');
                }
            }
            turns = battle.turn;
            if (!battle.ended && battle.pending === p) break; // waiting for somebody
            // AFK: the clock ran all the way down several decisions in a row (the client then picks at random)
            const limit = limitOf(p) * 1000;
            let afk = -1;
            for (const s of sides) {
                const c = commits[uids[s]]; if (!c || !c.t || p.type === 'preview') continue;
                idle[s] = c.t - roundStart >= limit - 1000 ? idle[s] + 1 : 0;
                if (idle[s] >= M.afkStreak && afk < 0 && idle[1 - s] < M.afkStreak) afk = s;
            }
            if (afk >= 0) return lose(afk, 'afk');
            roundStart = Math.max(roundStart, ...sides.map((s) => (commits[uids[s]] && commits[uids[s]].t) || 0));
        }

        if (battle.ended) {
            const winner = battle.winner === 'tie' ? -1 : battle.winner;
            [0, 1].forEach((s) => { const r = reports[uids[s]]; if (r && r.reason === 'normal' && r.winner !== winner) flags.push({ uid: uids[s], type: 'false-report' }); });
            return final(winner, winner === -1 ? 'draw' : 'normal');
        }
        if (resigned.length) return lose(resigned[0], 'resign');

        const claim = [0, 1].some((s) => reports[uids[s]] && ['timeout', 'disconnect'].includes(reports[uids[s]].reason));
        if (!claim && now - roundStart < M.staleSeconds * 1000) return pending();
        const p = battle.pending, commits = (match.c || {})[round] || {}, reveals = (match.r || {})[round] || {};
        const committed = p.sides.every((s) => commits[uids[s]]);
        const owes = p.sides.filter((s) => (committed ? !reveals[uids[s]] : !commits[uids[s]]));
        const offlineFor = (s) => { const x = presence[uids[s]]; return x && x.on === false ? now - (x.t || 0) : -1; };
        // one player left and did not rejoin in time: no need to wait for the turn clock as well
        if (claim && owes.length === 1 && offlineFor(owes[0]) >= M.reconnectSeconds * 1000) return lose(owes[0], 'disconnect');
        if (now < roundStart + (limitOf(p) + M.deadlineGrace) * 1000) return pending();
        const gone = owes.filter((s) => offlineFor(s) >= M.reconnectSeconds * 1000);
        if (owes.some((s) => offlineFor(s) >= 0 && offlineFor(s) < M.reconnectSeconds * 1000)) return pending(); // reconnection window
        if (owes.length === 1) return lose(owes[0], gone.length ? 'disconnect' : 'timeout');
        if (gone.length === 1) return lose(gone[0], 'disconnect');
        return now - roundStart >= M.abandonSeconds * 1000 ? voided('abandoned') : pending();
    }
    return { judge };
}
module.exports = { createReferee };
