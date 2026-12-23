/**
 * Elo ratings for the ranked ladder (online PvP and vs AI). Pure logic, no DOM, no network.
 * UMD: Node (require) and browser (window.PCGElo).
 *
 * - One rating per ladder: 'pvp' (ranked online matches) and 'ai' (ranked games against the built-in AIs).
 * - Everybody starts at 1200. K is 40 for the first 20 games, then 24, then 16 from 2100 up.
 *   40 is also the hard cap the database rules enforce on a single update (see database.rules.json).
 * - Ratings are whole numbers; a tie scores 0.5; the floor is 100.
 * - The AIs have fixed ratings. They come from this repo's own evaluation (ladder-results.json):
 *   the Hybrid AI is the reference, the Heuristic AI scored about 325 Elo below it and the Random bot about 830 below it.
 * - LocalLadder keeps your rating and game history in localStorage, so the vs-AI ladder works without an account.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PCGElo = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const START = 1200, FLOOR = 100, K_MAX = 40, HISTORY_MAX = 60;
    const AI_RATINGS = { hybrid: 1700, fast: 1690, heuristic: 1375, random: 870 };
    const AI_NAMES = { hybrid: 'Hybrid AI', fast: 'Hybrid AI (fast)', heuristic: 'Heuristic AI', random: 'Random bot' };
    const TIERS = [
        { name: 'Youngster', min: 0, color: '#8fbf6a' },
        { name: 'Ace Trainer', min: 1000, color: '#4fa8e8' },
        { name: 'Veteran', min: 1150, color: '#c98a52' },
        { name: 'Gym Leader', min: 1300, color: '#e0c341' },
        { name: 'Frontier Brain', min: 1450, color: '#3fd1b0' },
        { name: 'Elite Four', min: 1600, color: '#9b7bff' },
        { name: 'Champion', min: 1800, color: '#ff5c7a' },
        { name: 'Legend', min: 2000, color: '#ffb02e' }
    ];

    /** Chance that a player rated `a` beats one rated `b` (a tie counts as half). */
    function expected(a, b) { return 1 / (1 + Math.pow(10, (b - a) / 400)); }

    function kFactor(games, rating) {
        if (games < 20) return K_MAX;
        return rating >= 2100 ? 16 : 24;
    }

    function newRecord() { return { rating: START, games: 0, wins: 0, losses: 0, ties: 0, peak: START, streak: 0 }; }

    /**
     * Applies one result to a record without changing it. score: 1 win, 0.5 tie, 0 loss.
     * Returns { record, before, after, delta, expected, k }.
     */
    function applyResult(rec, oppRating, score) {
        if (!(score === 0 || score === 0.5 || score === 1)) throw new Error('score must be 0, 0.5 or 1');
        if (!Number.isFinite(oppRating)) throw new Error('opponent rating must be a number');
        const r = Object.assign(newRecord(), rec || {});
        const k = kFactor(r.games, r.rating);
        const e = expected(r.rating, oppRating);
        const after = Math.max(FLOOR, Math.round(r.rating + k * (score - e)));
        const out = Object.assign({}, r, {
            rating: after, games: r.games + 1,
            wins: r.wins + (score === 1 ? 1 : 0), losses: r.losses + (score === 0 ? 1 : 0), ties: r.ties + (score === 0.5 ? 1 : 0),
            peak: Math.max(r.peak || START, after),
            streak: score === 1 ? (r.streak > 0 ? r.streak + 1 : 1) : score === 0 ? (r.streak < 0 ? r.streak - 1 : -1) : 0
        });
        return { record: out, before: r.rating, after, delta: after - r.rating, expected: e, k };
    }

    function tierOf(rating) {
        let t = TIERS[0];
        for (const x of TIERS) if (rating >= x.min) t = x;
        const i = TIERS.indexOf(t); const next = TIERS[i + 1] || null;
        return { name: t.name, color: t.color, min: t.min, next: next ? { name: next.name, min: next.min } : null };
    }

    const pct = (x) => Math.round(x * 100);
    function winChanceText(rating, oppRating) { return pct(expected(rating, oppRating)) + '%'; }

    // ------------------------------------------------------------------ local ladder (localStorage)
    const KEY = 'pcg_elo_v1', PENDING_KEY = 'pcg_elo_pending_v1';

    function emptyStore() { return { v: 1, ai: newRecord(), pvp: null, history: [] }; }

    const LocalLadder = {
        KEY, PENDING_KEY,
        load(storage) {
            try {
                const raw = storage && storage.getItem(KEY);
                if (!raw) return emptyStore();
                const d = JSON.parse(raw);
                const s = emptyStore();
                if (d && typeof d === 'object') {
                    if (d.ai && Number.isFinite(d.ai.rating)) s.ai = Object.assign(newRecord(), d.ai);
                    if (d.pvp && Number.isFinite(d.pvp.rating)) s.pvp = Object.assign(newRecord(), d.pvp);
                    if (Array.isArray(d.history)) s.history = d.history.filter((x) => x && Number.isFinite(x.after)).slice(-HISTORY_MAX);
                }
                return s;
            } catch (e) { return emptyStore(); }
        },
        save(storage, store) {
            try { if (storage) storage.setItem(KEY, JSON.stringify(store)); return true; } catch (e) { return false; }
        },
        /** Records one finished game on a ladder ('ai' or 'pvp') and returns the summary shown on the result screen. */
        record(storage, kind, oppRating, score, meta) {
            const store = LocalLadder.load(storage);
            const cur = store[kind] || newRecord();
            const res = applyResult(cur, oppRating, score);
            store[kind] = res.record;
            store.history.push(Object.assign({ t: Date.now(), kind, opp: null, oppRating, score, before: res.before, after: res.after, delta: res.delta }, meta || {}));
            if (store.history.length > HISTORY_MAX) store.history = store.history.slice(-HISTORY_MAX);
            LocalLadder.save(storage, store);
            return Object.assign({ kind, oppRating, score, tier: tierOf(res.after), tierBefore: tierOf(res.before) }, res);
        },
        /** Replace the stored record of one ladder (used when the cloud copy is the newer one). */
        setRecord(storage, kind, rec) { const s = LocalLadder.load(storage); s[kind] = Object.assign(newRecord(), rec); return LocalLadder.save(storage, s); },
        /** A ranked game that was started but never finished counts as a loss when the page is next opened. */
        markPending(storage, info) { try { if (storage) storage.setItem(PENDING_KEY, JSON.stringify(Object.assign({ t: Date.now() }, info))); } catch (e) { /* ignore */ } },
        clearPending(storage) { try { if (storage) storage.removeItem(PENDING_KEY); } catch (e) { /* ignore */ } },
        takePending(storage) {
            try {
                const raw = storage && storage.getItem(PENDING_KEY); if (!raw) return null;
                storage.removeItem(PENDING_KEY);
                const d = JSON.parse(raw);
                return d && Number.isFinite(d.oppRating) ? d : null;
            } catch (e) { return null; }
        }
    };

    return { START, FLOOR, K_MAX, AI_RATINGS, AI_NAMES, TIERS, expected, kFactor, newRecord, applyResult, tierOf, winChanceText, LocalLadder };
});
