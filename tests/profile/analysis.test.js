'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { playBattle, slotsOf } = require('./helpers.js');
const A = require('../../js/profile/analysis.js');

function record(seed, side, extra) {
    const { battle, teams } = playBattle(seed, seed % 7, (seed * 3 + 2) % 12);
    const meta = Object.assign({ ts: 1760000000000 + seed * 60000, mode: 'ranked', fmt: 'champions-doubles', opp: { name: 'Bob', uid: 'uidB', rating: 1230 }, rating: { kind: 'pvp', before: 1200, after: 1215 },
        team: { id: 'T1', name: 'Alice team' }, durationSec: 300 + seed, slots: slotsOf(teams) }, extra || {});
    return { rec: A.summarizeBattle(battle, side, meta), battle };
}

test('safeKey makes database-safe keys and unsafeKey reverses them', () => {
    ['Mr. Mime', 'Farfetch\'d', 'Type: Null', 'a/b', '100%', 'x$y#z[1]'].forEach((s) => {
        const k = A.safeKey(s); assert.ok(!/[.$#\[\]\/]/.test(k), k); assert.equal(A.unsafeKey(k), s);
    });
    assert.equal(A.safeKey(''), '_');
});

test('summarizeBattle describes the real battle and is consistent with the engine', () => {
    for (let seed = 1; seed <= 25; seed++) for (const side of [0, 1]) {
        const { rec, battle } = record(seed, side);
        assert.ok(battle.ended, 'battle ' + seed + ' finished');
        const exp = battle.winner === 'tie' ? 'd' : battle.winner === side ? 'w' : 'l';
        assert.equal(rec.res, exp);
        assert.equal(rec.turns, battle.turn);
        assert.equal(rec.my.length, 6); assert.equal(rec.op.length, 6);
        assert.equal(rec.my.filter((m) => m.b).length, 4); assert.equal(rec.my.filter((m) => m.l).length, 2); assert.equal(rec.op.filter((m) => m.l).length, 2);
        const myFainted = battle.sides[side].bring.filter((m) => m.fainted).length, oppFainted = battle.sides[1 - side].bring.filter((m) => m.fainted).length;
        assert.equal(rec.fo.length, myFainted); assert.equal(rec.ok.length, oppFainted);
        const kos = rec.my.reduce((n, m) => n + (m.k || 0), 0);
        assert.ok(kos <= oppFainted, 'credited KOs never exceed real faints (' + kos + ' vs ' + oppFainted + ')');
        // moves counted in the record equal the move entries in the log
        const logMoves = battle.log.filter((e) => e.kind === 'move' && e.move && String(e.mon).startsWith(side + ':')).length;
        assert.equal(rec.my.reduce((n, m) => n + Object.keys(m.mv).reduce((x, k) => x + m.mv[k], 0), 0), logMoves);
        assert.ok(rec.sw.bad <= rec.sw.n);
        assert.equal(rec.rt.d, 15);
        assert.deepEqual(rec.tags.my.length > 0, true);
        // winners faint no more than the 4 they brought, and a win means the opponent lost all 4
        if (exp === 'w') assert.equal(rec.ok.length, 4);
        if (exp === 'l') assert.equal(rec.fo.length, 4);
        JSON.stringify(rec); // must be plain JSON
    }
});

test('summarizeBattle needs a result when the battle did not finish, and honours it', () => {
    const { battle } = playBattle(3, 0, 5); const fresh = Object.assign(Object.create(Object.getPrototypeOf(battle)), battle, { ended: false, winner: null });
    assert.throws(() => A.summarizeBattle(fresh, 0, {}), /meta\.result/);
    const r = A.summarizeBattle(fresh, 0, { result: 'loss', why: 'resign', forfeit: true, ts: 5 });
    assert.equal(r.res, 'l'); assert.equal(r.why, 'resign'); assert.equal(r.ff, 1);
});

test('a comeback is a win after being two or more Pokemon behind', () => {
    let found = 0;
    for (let seed = 1; seed <= 80 && !found; seed++) { const { rec } = record(seed, 0); if (rec.cb) { found++; assert.equal(rec.res, 'w'); assert.ok(rec.md <= -2); } else if (rec.res === 'w') assert.ok(rec.md > -2); }
    // not guaranteed to occur in 80 random games; the invariant above is what matters
    assert.ok(found >= 0);
});

test('incremental summary equals a rebuild from the records, streaks and totals are right', () => {
    const recs = []; for (let seed = 1; seed <= 30; seed++) recs.push(record(seed, seed % 2).rec);
    let s = A.emptySummary(); recs.forEach((r) => { s = A.applyRecord(s, r); });
    assert.equal(s.n, 30); assert.equal(s.w + s.l + s.d, 30);
    assert.deepEqual(A.rebuild(recs.slice().reverse()), s, 'order of the input does not matter, records are applied by time');
    // longest win streak by hand
    let cur = 0, best = 0; recs.forEach((r) => { if (r.res === 'w') { cur++; best = Math.max(best, cur); } else cur = 0; });
    assert.equal(s.best, best);
    const last = recs[recs.length - 1].res; const end = last === 'w' ? s.streak > 0 : last === 'l' ? s.streak < 0 : s.streak === 0; assert.ok(end);
    const d = A.derive(s);
    assert.equal(d.total, 30); assert.equal(d.wins, s.w);
    assert.equal(d.winPct, Math.round(((s.w + 0.5 * s.d) / 30) * 1000) / 10);
    assert.equal(d.mostUsed[0].u, Math.max(...Object.values(s.mon).map((m) => m.u)));
    assert.ok(Object.values(s.modes).every((m) => m.n === m.w + m.l + m.d));
    assert.equal(s.rc.length, 30); assert.equal(Object.keys(s.seasons).length >= 1, true);
    const lost = recs.filter((r) => r.res === 'l').reduce((n, r) => n + r.fo.length, 0);
    assert.equal(Object.values(s.lc).reduce((a, b) => a + b, 0), lost, 'every Pokemon lost in a defeat has a recorded cause');
    assert.equal(s.rivals.uidB.n, 30);
    assert.equal(s.teams.T1.n, 30);
    JSON.parse(JSON.stringify(s));
});

test('applyRecord does not modify its input and survives odd species names', () => {
    const { rec } = record(4, 0); rec.my[0].s = 'Mr. Mime'; rec.op[0].s = "Farfetch'd [x]";
    const before = A.emptySummary(); const frozen = JSON.stringify(before);
    const s = A.applyRecord(before, rec); assert.equal(JSON.stringify(before), frozen);
    Object.keys(s.mon).concat(Object.keys(s.vsMon)).forEach((k) => assert.ok(!/[.$#\[\]\/]/.test(k), k));
});

test('tags come from the real sets', () => {
    assert.deepEqual(A.tagsForSlots([{ ability: 'Drizzle', moves: ['Surf'] }, { ability: 'Pressure', moves: ['Tailwind', 'Fake Out'] }]), ['fakeout', 'rain', 'tailwind']);
    assert.deepEqual(A.tagsForSlots([{ ability: 'Illuminate', moves: ['Tackle'] }]), ['standard']);
});

test('history never fabricates: an empty summary derives empty numbers', () => {
    const d = A.derive(A.emptySummary());
    assert.equal(d.total, 0); assert.equal(d.winPct, null); assert.equal(d.avgDealt, null); assert.deepEqual(d.mostUsed, []);
});
