'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Intel = require('../../js/profile/intel.js'); const Ach = require('../../js/profile/achievements.js'); const An = require('../../js/profile/analysis.js');

const mon = (s, o) => Object.assign({ s, b: 1, l: 0, f: 0, k: 0, d: 10, t: 10 }, o || {});
function rec(i, o) {
    return Object.assign({ v: 1, ts: 1e12 + i * 1000, mode: 'ranked', fmt: 'champions-doubles', res: 'w', why: 'normal', turns: 8, dur: 200, opp: { n: 'Bob', u: 'b', r: 1200 }, tm: { id: 'T', nm: 'T' },
        my: [mon('Aqualing', { l: 1 }), mon('Blazeon', { l: 1 }), mon('Leafox'), mon('Zapper')], op: [mon('Rockhorn', { l: 1 }), mon('Frostfin', { l: 1 }), mon('Ghostie'), mon('Brawler')],
        tags: { my: ['standard'], op: ['standard'] }, sw: { n: 1, bad: 0 }, osw: 1, fo: [], ok: [], cb: 0, md: 0, t1: ['Aqualing: Surf'], ff: 0, rt: { k: 'pvp', b: 1200, a: 1215, d: 15 } }, o || {});
}
test('no records means no insights and nothing invented', () => {
    const r = Intel.analyze([]); assert.equal(r.sample, 0); assert.deepEqual(r.insights, []); assert.deepEqual(r.report, []);
    const few = Intel.analyze([rec(1), rec(2)]); assert.equal(few.enough, false); assert.deepEqual(few.insights.filter((i) => i.sev !== 'info'), []); assert.match(few.report.join(' '), /more battle/);
});
test('finds a weak archetype matchup, a weak lead and a predictable opening from real records', () => {
    const recs = [];
    for (let i = 0; i < 12; i++) recs.push(rec(i, { res: 'w' }));
    for (let i = 12; i < 20; i++) recs.push(rec(i, { res: 'l', tags: { my: ['standard'], op: ['trickroom'] }, my: [mon('Dragonet', { l: 1 }), mon('Ghostie', { l: 1 }), mon('Leafox'), mon('Zapper')],
        fo: [{ t: 3, s: 'Dragonet', by: 'Ice Beam', src: 'Frostfin', k: 'm' }, { t: 4, s: 'Ghostie', by: 'Ice Beam', src: 'Frostfin', k: 'm' }, { t: 5, s: 'Leafox', by: 'Surf', src: 'Aqualing', k: 'm' }], ok: [{ t: 2, s: 'x', by: '', src: '', k: 'r' }, { t: 6, s: 'y', by: '', src: '', k: 'r' }] }));
    const r = Intel.analyze(recs);
    const ids = r.insights.map((i) => i.id);
    assert.ok(ids.includes('arch-trickroom'), ids.join()); assert.ok(ids.includes('lead-Dragonet + Ghostie'));
    const arch = r.insights.find((i) => i.id === 'arch-trickroom'); assert.equal(arch.evidence.n, 8); assert.equal(arch.evidence.w, 0); assert.match(arch.tip, /Taunt/);
    assert.ok(ids.includes('move-Ice Beam')); assert.ok(ids.includes('killer-Frostfin'));
    assert.equal(r.sections.losses.faints, 24);
    assert.equal(r.sections.closeLosses.close, 8);
    assert.ok(r.report[0].includes('20 recorded battles')); assert.ok(r.report.some((l) => l.startsWith('Work on:')));
    // sorted: warnings first
    assert.equal(r.insights[0].sev, 'warn');
    // every insight states its evidence
    r.insights.forEach((i) => assert.ok(i.evidence && Object.keys(i.evidence).length, i.id));
});
test('punished switches, forfeits and timeouts are reported from the records', () => {
    const recs = []; for (let i = 0; i < 20; i++) recs.push(rec(i, { res: i % 2 ? 'l' : 'w', sw: { n: 2, bad: 1 }, ff: i % 5 === 0 ? 1 : 0, why: i % 7 === 0 ? 'timeout-loss' : 'normal' }));
    const ids = Intel.analyze(recs).insights.map((i) => i.id); assert.ok(ids.includes('bad-switch')); assert.ok(ids.includes('forfeits')); assert.ok(ids.includes('timeouts'));
});
test('predictable lead needs enough battles and a dominant lead', () => {
    const same = []; for (let i = 0; i < 20; i++) same.push(rec(i)); assert.ok(Intel.analyze(same).insights.some((i) => i.id === 'predictable-lead'));
    const varied = []; for (let i = 0; i < 20; i++) varied.push(rec(i, { my: [mon(['A', 'B', 'C', 'D'][i % 4], { l: 1 }), mon(['E', 'F', 'G', 'H'][(i >> 1) % 4], { l: 1 }), mon('x'), mon('y')], t1: ['m' + (i % 5)] }));
    assert.ok(!Intel.analyze(varied).insights.some((i) => i.id === 'predictable-lead'));
});

test('achievements come from real counters and are re-checkable', () => {
    let s = An.emptySummary();
    for (let i = 0; i < 12; i++) s = An.applyRecord(s, rec(i, { res: 'w', opp: { n: 'B', u: 'b', r: 1300 } }));
    const ctx = { summary: s, peak: 1320, friends: 1, trophies: [{ place: 1, of: 8, name: 'Cup', ts: 1 }] };
    const u = Ach.unlocked(ctx); const done = (id) => u.achievements.has(id);
    assert.ok(done('battles-10') && !done('battles-50')); assert.ok(done('wins-10')); assert.ok(done('streak-10') && !done('streak-20'));
    assert.ok(done('rating-gold') && !done('rating-platinum')); assert.ok(done('higher-5')); assert.ok(done('tour-win-1')); assert.ok(done('friends-1') && !done('friends-10'));
    assert.ok(u.titles.has('Gold Trainer') && u.titles.has('Tournament Champion') && !u.titles.has('Veteran') && u.titles.has('Trainer'));
    assert.ok(u.frames.has('gold') && u.frames.has('plain') && !u.frames.has('master'));
    assert.ok(Ach.entitled(ctx, 'title', 'Gold Trainer')); assert.ok(!Ach.entitled(ctx, 'title', 'Veteran')); assert.ok(!Ach.entitled({ summary: An.emptySummary() }, 'frame', 'gold'));
    const e = Ach.evaluate(ctx).find((a) => a.id === 'battles-50'); assert.equal(e.progress, 12); assert.equal(e.goal, 50);
    const none = Ach.unlocked({ summary: An.emptySummary(), peak: 0 }); assert.equal(none.achievements.size, 0);
});
test('seasonal rewards cover finished seasons only and need enough games', () => {
    const s = { seasons: { '2026-10': { n: 12, w: 7, hi: 1320 }, '2026-11': { n: 3, w: 1, hi: 1210 }, '2026-12': { n: 9, w: 5, hi: 1250 } } };
    const r = Ach.seasonRewards(s, '2026-12', 5, (x) => ({ name: x >= 1300 ? 'Gold' : 'Silver' }));
    assert.deepEqual(r.map((x) => x.season), ['2026-10']); assert.equal(r[0].tier, 'Gold');
});
