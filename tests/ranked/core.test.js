'use strict';
const test = require('node:test');
const assert = require('node:assert');
const Core = require('../../js/ranked/core.js');

const NOW = Date.UTC(2027, 0, 10), DAY = 86400000;
const P = (rp, extra) => Object.assign(Core.newPlayer('s1', rp), { placed: true, pm: 10, rd: 60, lastPlayed: NOW, peakRp: rp, best: Core.rankIndex(rp) }, extra || {});
const rate = (a, b, s, o) => Core.rate(a, b, s, Object.assign({ now: NOW }, o));

test('the eight ranks have the specified thresholds', () => {
    const cases = [[0, 'Youngster'], [799, 'Youngster'], [800, 'Ace Trainer'], [999, 'Ace Trainer'], [1000, 'Veteran'], [1199, 'Veteran'], [1200, 'Gym Leader'], [1399, 'Gym Leader'],
        [1400, 'Frontier Brain'], [1599, 'Frontier Brain'], [1600, 'Elite Four'], [1799, 'Elite Four'], [1800, 'Champion'], [1999, 'Champion'], [2000, 'Legend'], [3500, 'Legend']];
    cases.forEach(([rp, name]) => assert.strictEqual(Core.rankOf(rp).name, name, String(rp)));
    assert.strictEqual(Core.rankOf(1100).progress, 0.5);
    assert.strictEqual(Core.rankOf(2500).next, null);
});
test('equal opponents trade about 20 RP; stronger wins pay more; weaker pay less; losses mirror', () => {
    assert.strictEqual(rate(P(1500), P(1500), 1).change.delta, 20);
    assert.strictEqual(rate(P(1500), P(1500), 0).change.delta, -20);
    assert.strictEqual(rate(P(1500), P(1500), 0.5).change.delta, 0);
    assert.ok(rate(P(1500), P(1700), 1).change.delta > 25);
    assert.ok(rate(P(1500), P(1300), 1).change.delta < 15);
    assert.ok(rate(P(1500), P(1300), 0).change.delta < -25);
    assert.ok(rate(P(1500), P(1700), 0).change.delta > -15);
});
test('changes are bounded and never go below zero', () => {
    assert.strictEqual(rate(P(100), P(3000), 1).change.delta, 35);
    assert.strictEqual(rate(P(3000), P(100), 1).change.delta, 4);
    assert.strictEqual(rate(P(3000), P(100), 0).change.delta, -35);
    assert.strictEqual(rate(P(5), P(5), 0).change.after, 0);
    assert.throws(() => rate(P(1), P(1), 2));
});
test('an uncertain rating moves faster and settles with play', () => {
    const fresh = P(1500, { rd: 250 });
    const r = rate(fresh, P(1500), 1);
    assert.ok(r.change.delta > 20);
    assert.ok(r.player.rd < 250);
    assert.ok(Core.currentRd(P(1500), NOW + 90 * DAY) > 60);
});
test('placements: ten matches, provisional until then, capped, opponent strength counts', () => {
    let a = Core.newPlayer('s1');
    for (let i = 0; i < 9; i++) { a = rate(a, P(1300), 1).player; assert.strictEqual(a.placed, false); assert.strictEqual(a.peakRp, 0); assert.strictEqual(a.best, -1); }
    const last = rate(a, P(1300), 1);
    assert.strictEqual(last.change.placedNow, true);
    assert.ok(last.player.rp <= 1599 && last.player.rp > 1200);
    assert.strictEqual(last.change.bonus, 0, 'no streak bonus in placements');
    const vsStrong = rate(Core.newPlayer('s1'), P(1600), 1).change.delta, vsWeak = rate(Core.newPlayer('s1'), P(600), 1).change.delta;
    assert.ok(vsStrong > vsWeak);
});
test('win streak bonus steps, cap and reset', () => {
    assert.deepStrictEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 25].map((n) => Core.streakBonus(n)), [0, 0, 2, 2, 4, 4, 6, 6, 6, 8, 8]);
    assert.strictEqual(rate(P(1500, { streak: 2 }), P(1500), 1).change.bonus, 2);
    assert.strictEqual(rate(P(1500, { streak: 30 }), P(1500), 1).change.delta, 28);
    assert.strictEqual(rate(P(1500, { streak: 9 }), P(1500), 0).player.streak, 0);
    assert.strictEqual(rate(P(1500, { streak: 4 }), P(1500), 0.5).player.streak, 4, 'only a defeat resets');
});
test('promotion, demotion and permanent peaks', () => {
    const up = rate(P(1590), P(1590), 1);
    assert.strictEqual(up.change.promoted, true); assert.strictEqual(up.player.best, 5); assert.deepStrictEqual(up.change.newRanks, [5]);
    const down = rate(up.player, P(1610), 0);
    assert.strictEqual(down.change.demoted, true); assert.strictEqual(down.player.best, 5); assert.strictEqual(down.player.peakRp, up.player.rp);
    const again = rate(down.player, P(1590), 1);
    assert.deepStrictEqual(again.change.newRanks, [], 'a rank is only new once');
});
test('unrated matches change nothing but the record', () => {
    const r = rate(P(1500, { streak: 5 }), P(1500), 1, { factor: 0 });
    assert.strictEqual(r.change.delta, 0); assert.strictEqual(r.player.streak, 5); assert.strictEqual(r.player.w, 1);
    assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 9].map(Core.pairFactor), [1, 1, 1, 0.5, 0.5, 0, 0]);
});
test('seasons are three months and the soft reset keeps the order', () => {
    assert.strictEqual(Core.seasonAt(Date.UTC(2026, 11, 22)).id, 's1');
    assert.strictEqual(Core.seasonAt(Date.UTC(2027, 1, 28)).id, 's1');
    assert.strictEqual(Core.seasonAt(Date.UTC(2027, 2, 1)).id, 's2');
    const [hi, mid, lo] = [2400, 1800, 900].map((x) => Core.softReset(P(x), 's2'));
    assert.deepStrictEqual([hi.rp, mid.rp, lo.rp], [1599, 1400, 950]);
    assert.strictEqual(hi.peakRp, 2400); assert.strictEqual(hi.best, 7); assert.strictEqual(hi.season.peakRp, 0);
    assert.strictEqual(Core.softReset(hi, 's2'), hi, 'applying it twice changes nothing');
});
test('decay: warned first, only high ranks, floored, idempotent', () => {
    const idle = (days) => NOW + days * DAY;
    assert.strictEqual(Core.decay(P(1500), idle(100)).notice, null);
    const warn = Core.decay(P(1700), idle(10));
    assert.strictEqual(warn.notice.type, 'decay-warning'); assert.strictEqual(warn.delta, 0);
    assert.strictEqual(Core.decay(warn.player, idle(13)).delta, 0);
    const first = Core.decay(warn.player, idle(14));
    assert.strictEqual(first.delta, -5);
    assert.strictEqual(Core.decay(first.player, idle(14)).delta, 0);
    assert.strictEqual(Core.decay(first.player, idle(400)).player.rp, 1600);
    const late = Core.decay(P(1700), idle(60)); // the scheduler was off: still warn before taking anything
    assert.strictEqual(late.delta, 0); assert.strictEqual(Core.decay(late.player, idle(62)).delta, 0);
});
