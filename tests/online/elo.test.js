'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Elo = require('../../js/account/elo.js');

const memStorage = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('expected score is symmetric and 0.5 for equal ratings', () => {
    assert.equal(Elo.expected(1200, 1200), 0.5);
    assert.ok(Math.abs(Elo.expected(1500, 1200) + Elo.expected(1200, 1500) - 1) < 1e-12);
    assert.ok(Math.abs(Elo.expected(1600, 1200) - 0.9091) < 1e-3);
});

test('K factor: 40 for new players, 24 after 20 games, 16 from 2100', () => {
    assert.equal(Elo.kFactor(0, 1200), 40);
    assert.equal(Elo.kFactor(19, 1900), 40);
    assert.equal(Elo.kFactor(20, 1900), 24);
    assert.equal(Elo.kFactor(200, 2100), 16);
});

test('a first win against an equal opponent is worth +20, a loss -20, a tie 0', () => {
    const r0 = Elo.newRecord();
    assert.equal(Elo.applyResult(r0, 1200, 1).delta, 20);
    assert.equal(Elo.applyResult(r0, 1200, 0).delta, -20);
    assert.equal(Elo.applyResult(r0, 1200, 0.5).delta, 0);
});

test('no single result ever moves a rating by more than K_MAX (the database rules rely on it)', () => {
    for (const games of [0, 5, 19, 20, 100]) for (const mine of [100, 900, 1200, 1800, 2400, 3000]) for (const opp of [100, 870, 1700, 3000]) for (const s of [0, 0.5, 1]) {
        const rec = Object.assign(Elo.newRecord(), { rating: mine, games, peak: mine });
        const out = Elo.applyResult(rec, opp, s);
        assert.ok(Math.abs(out.delta) <= Elo.K_MAX, `delta ${out.delta}`);
    }
});

test('floor of 100, streaks, peak and W/L/T bookkeeping', () => {
    let rec = Object.assign(Elo.newRecord(), { rating: 105, games: 50 });
    rec = Elo.applyResult(rec, 100, 0).record; // a loss that would go below the floor
    assert.equal(rec.rating, 100);
    assert.equal(rec.losses, 1); assert.equal(rec.streak, -1);
    rec = Elo.applyResult(rec, 100, 1).record; rec = Elo.applyResult(rec, 100, 1).record;
    assert.equal(rec.streak, 2); assert.equal(rec.wins, 2); assert.equal(rec.games, 53);
    assert.ok(rec.peak >= 100);
    assert.throws(() => Elo.applyResult(rec, 1200, 0.7), /score/);
});

test('beating a much weaker opponent is worth little, an upset is worth a lot', () => {
    const rec = Object.assign(Elo.newRecord(), { rating: 1500, games: 40 });
    assert.ok(Elo.applyResult(rec, Elo.AI_RATINGS.random, 1).delta <= 1);
    assert.ok(Elo.applyResult(rec, 2100, 1).delta >= 15);
});

test('tiers', () => {
    assert.equal(Elo.tierOf(1200).name, 'Veteran');
    assert.equal(Elo.tierOf(999).name, 'Youngster');
    assert.equal(Elo.tierOf(2500).name, 'Legend');
    assert.equal(Elo.tierOf(2500).next, null);
    assert.equal(Elo.tierOf(1200).next.name, 'Gym Leader');
});

test('AI ratings follow the repo evaluation ordering', () => {
    const a = Elo.AI_RATINGS;
    assert.ok(a.hybrid > a.heuristic && a.heuristic > a.random);
    assert.equal(a.hybrid - a.heuristic, 325);
});

test('local ladder: records, persists, caps history and survives corrupt storage', () => {
    const st = memStorage();
    const s1 = Elo.LocalLadder.record(st, 'ai', 1375, 1, { ai: 'heuristic' });
    assert.equal(s1.before, 1200); assert.ok(s1.after > 1200);
    const again = Elo.LocalLadder.load(st);
    assert.equal(again.ai.rating, s1.after); assert.equal(again.history.length, 1); assert.equal(again.history[0].ai, 'heuristic');
    for (let i = 0; i < 100; i++) Elo.LocalLadder.record(st, 'ai', 1375, i % 2, {});
    assert.ok(Elo.LocalLadder.load(st).history.length <= 60);
    st.setItem(Elo.LocalLadder.KEY, '{not json');
    assert.equal(Elo.LocalLadder.load(st).ai.rating, 1200);
});

test('pending ranked game is taken exactly once', () => {
    const st = memStorage();
    Elo.LocalLadder.markPending(st, { oppRating: 1375, ai: 'heuristic' });
    const p = Elo.LocalLadder.takePending(st);
    assert.equal(p.oppRating, 1375);
    assert.equal(Elo.LocalLadder.takePending(st), null);
});
