/**
 * Ranking maths: pure functions, no I/O, no clock (callers pass `now`). The server is the only authority;
 * the browser uses this just to draw ranks and progress. UMD: Node + window.PCGRankedCore.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./config.js'));
    else root.PCGRankedCore = factory(root.PCGRankedConfig);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DEFAULT) {
    'use strict';
    const DAY = 86400000;
    const Q = Math.LN10 / 400;
    const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));

    function create(cfg) {
        cfg = cfg || DEFAULT;
        const R = cfg.rating, P = cfg.placement;

        function rankIndex(rp) { let i = 0; cfg.ranks.forEach((r, k) => { if (rp >= r.min) i = k; }); return i; }
        function rankOf(rp) {
            const i = rankIndex(rp), r = cfg.ranks[i], next = cfg.ranks[i + 1] || null;
            return Object.assign({ index: i, next, progress: next ? clamp((rp - r.min) / (next.min - r.min), 0, 1) : 1, toNext: next ? next.min - rp : 0 }, r);
        }
        /** Glicko dampening: the less certain the opponent's rating, the less the gap between you tells us. */
        const g = (rd) => 1 / Math.sqrt(1 + 3 * Q * Q * rd * rd / (Math.PI * Math.PI));
        const expected = (rp, oppRp, oppRd) => 1 / (1 + Math.pow(10, -g(oppRd || 0) * (rp - oppRp) / R.scale));

        function seasonAt(now) {
            const e = new Date(cfg.season.epoch + 'T00:00:00Z'), d = new Date(now);
            const months = (d.getUTCFullYear() - e.getUTCFullYear()) * 12 + d.getUTCMonth() - e.getUTCMonth();
            const i = Math.max(0, Math.floor(months / cfg.season.months));
            const at = (k) => Date.UTC(e.getUTCFullYear(), e.getUTCMonth() + k * cfg.season.months, 1);
            return { id: 's' + (i + 1), index: i, name: 'Season ' + (i + 1), start: at(i), end: at(i + 1) };
        }
        const blankSeason = (id, rp) => ({ id, games: 0, w: 0, l: 0, d: 0, startRp: rp, peakRp: 0, best: -1 });

        function newPlayer(seasonId, seedRp) {
            const rp = Number.isFinite(seedRp) ? Math.round(seedRp) : R.startRp;
            return { rp, rd: R.rdStart, placed: false, pm: 0, games: 0, w: 0, l: 0, d: 0, streak: 0, bestStreak: 0, peakRp: 0, best: -1, lastPlayed: 0, warnedAt: 0, decayed: 0, season: blankSeason(seasonId, rp) };
        }
        /** Fills in fields the database drops (empty / missing) so the rest of the code can rely on them. */
        function normalize(p, seasonId) {
            const base = newPlayer(seasonId);
            const out = Object.assign(base, p || {});
            out.season = Object.assign(blankSeason(seasonId, out.rp), (p && p.season) || {});
            return out;
        }

        function streakBonus(winsInARow) { const t = cfg.streak.find((s) => winsInARow >= s.wins); return t ? t.bonus : 0; }
        function currentRd(p, now) {
            if (!p.lastPlayed || !now) return p.rd;
            const weeks = Math.max(0, now - p.lastPlayed) / (7 * DAY);
            return Math.min(R.rdStart, Math.sqrt(p.rd * p.rd + R.rdPerWeekIdle * R.rdPerWeekIdle * weeks));
        }
        function nextRd(rd, e, oppRd) {
            const gg = g(oppRd), d2 = 1 / (Q * Q * gg * gg * Math.max(1e-4, e * (1 - e)));
            return clamp(Math.sqrt(1 / (1 / (rd * rd) + 1 / d2)), R.rdMin, R.rdStart);
        }

        /**
         * One side of one match, computed from BOTH players' state as it was before the match.
         * score: 1 / 0.5 / 0. opts: { now, factor (0..1, anti-farming), winFactor (0..1, instant forfeits) }
         */
        function rate(me, opp, score, opts) {
            if (![0, 0.5, 1].includes(score)) throw new Error('score must be 0, 0.5 or 1');
            const o = opts || {}; const factor = o.factor == null ? 1 : clamp(o.factor, 0, 1);
            const rd = currentRd(me, o.now), oppRd = currentRd(opp, o.now);
            const e = expected(me.rp, opp.rp, oppRd);
            const p = JSON.parse(JSON.stringify(me));
            const before = me.rp, rankBefore = me.placed ? rankIndex(me.rp) : -1;
            let base = 0, bonus = 0;
            const rated = factor > 0;
            if (rated) {
                if (!me.placed) {
                    let k = P.k[Math.min(me.pm, P.k.length - 1)];
                    if (!opp.placed) k *= P.provisionalOpponentWeight;
                    base = Math.round(k * (score - e) * factor);
                } else {
                    const boost = 1 + R.uncertaintyBoost * clamp((rd - R.rdMin) / (R.rdStart - R.rdMin), 0, 1);
                    let raw = R.baseK * boost * (score - e);
                    if (score === 1) raw = clamp(raw, R.minChange, R.maxChange);
                    else if (score === 0) raw = clamp(raw, -R.maxChange, -R.minChange);
                    else raw = clamp(raw, -R.maxChange, R.maxChange);
                    if (score === 1 && o.winFactor != null) raw *= o.winFactor;
                    base = Math.round(raw * factor);
                }
                p.streak = score === 1 ? me.streak + 1 : score === 0 ? 0 : me.streak;
                p.bestStreak = Math.max(me.bestStreak, p.streak);
                if (score === 1 && me.placed && factor === 1) bonus = streakBonus(p.streak);
                p.rd = Math.round(nextRd(rd, e, oppRd) * 10) / 10;
            }
            let after = Math.max(R.floorRp, me.rp + base + bonus);
            if (!me.placed) after = Math.min(P.capRp, after);
            p.rp = after;
            const key = score === 1 ? 'w' : score === 0 ? 'l' : 'd';
            p.games++; p[key]++; p.season.games++; p.season[key]++;
            if (rated && !me.placed) { p.pm++; if (p.pm >= P.matches) p.placed = true; }
            if (rated) { p.lastPlayed = o.now || me.lastPlayed; p.warnedAt = 0; p.decayed = 0; }
            if (p.placed) {
                const i = rankIndex(after);
                p.peakRp = Math.max(p.peakRp, after); p.best = Math.max(p.best, i);
                p.season.peakRp = Math.max(p.season.peakRp, after); p.season.best = Math.max(p.season.best, i);
            }
            const rankAfter = p.placed ? rankIndex(after) : -1;
            return {
                player: p,
                change: {
                    before, after, delta: after - before, base, bonus, expected: Math.round(e * 1000) / 1000, score, factor,
                    rankBefore, rankAfter, promoted: rankBefore >= 0 && rankAfter > rankBefore, demoted: rankBefore >= 0 && rankAfter < rankBefore,
                    placedNow: p.placed && !me.placed, placed: p.placed, pm: p.pm, streak: p.streak,
                    newRanks: p.best > me.best ? cfg.ranks.map((_, i) => i).filter((i) => i > me.best && i <= p.best) : []
                }
            };
        }
        function pairFactor(priorRated) { const f = cfg.abuse.pairFactors; return priorRated < f.length ? f[priorRated] : 0; }

        /** New season: pull everyone toward the anchor, keep the order, keep lifetime records. */
        function softReset(p, seasonId) {
            const S = cfg.season;
            if (p.season && p.season.id === seasonId) return p;
            const out = normalize(JSON.parse(JSON.stringify(p)), seasonId);
            if (out.placed) out.rp = Math.min(S.resetCap, Math.max(R.floorRp, Math.round(S.resetAnchor + (out.rp - S.resetAnchor) * S.resetKeep)));
            out.rd = Math.max(out.rd, S.resetRd); out.streak = 0; out.warnedAt = 0; out.decayed = 0;
            out.season = blankSeason(seasonId, out.rp);
            return out;
        }

        /**
         * Inactivity decay. Safe to run any number of times: it works out the total owed and applies only the difference.
         * A player is always warned at least `noticeDays` before the first point is lost.
         * Returns { player, delta, notice: null | { type, at } }.
         */
        function decay(p, now) {
            const D = cfg.decay; const out = Object.assign({}, p);
            const none = { player: out, delta: 0, notice: null };
            if (!p.placed || !p.lastPlayed || (p.rp <= D.floorRp) || (p.rp < D.fromRp && !p.decayed)) return none;
            const idle = (now - p.lastPlayed) / DAY;
            if (idle < D.warnDays) return none;
            if (!p.warnedAt) {
                out.warnedAt = now;
                return { player: out, delta: 0, notice: { type: 'decay-warning', at: Math.max(p.lastPlayed + D.graceDays * DAY, now + D.noticeDays * DAY) } };
            }
            const startsAt = Math.max(p.lastPlayed + D.graceDays * DAY, p.warnedAt + D.noticeDays * DAY);
            if (now < startsAt) return none;
            const owed = (Math.floor((now - startsAt) / DAY) + 1) * D.perDay;
            const loss = Math.min(owed - (p.decayed || 0), p.rp - D.floorRp);
            if (loss <= 0) return none;
            out.rp = p.rp - loss; out.decayed = (p.decayed || 0) + loss;
            return { player: out, delta: -loss, notice: p.decayed ? null : { type: 'decay-started', at: now } };
        }
        const percentile = (position, total) => (total > 0 ? Math.round(1000 * (total - position + 1) / total) / 10 : 0);

        return { cfg, rankIndex, rankOf, expected, seasonAt, newPlayer, normalize, streakBonus, currentRd, rate, pairFactor, softReset, decay, percentile };
    }
    const api = create(DEFAULT); api.create = create; return api;
});
