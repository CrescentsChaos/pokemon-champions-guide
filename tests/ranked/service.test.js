'use strict';
const test = require('node:test');
const assert = require('node:assert');
const T = require('./helpers.js');
const { DAY } = T;

async function two(rpA, rpB, format) {
    const w = T.world(); await w.service.setLive(true);
    await T.seed(w, 'alice', rpA || 1500, null, format); await T.seed(w, 'bob', rpB || 1500, null, format);
    const mid = await T.queueAndMatch(w, 'alice', 'bob', format);
    assert.ok(mid, 'matched');
    return { w, mid };
}
const player = (w, uid, f) => w.store.get('ranked/players/' + (f || 'vgc') + '/' + uid);
const age = (w, ms) => { w.clock.t += ms; };

test('a played match is replayed on the server, rated once, and recorded everywhere', async () => {
    const { w, mid } = await two();
    const g = await T.play(w, mid);
    const res = await w.service.processMatch(mid);
    assert.strictEqual(res.status, 'final');
    assert.strictEqual(res.result.winner, g.winner);
    const again = await w.service.processMatch(mid);
    assert.strictEqual(again.status, 'duplicate');
    for (const u of g.uids) {
        const c = res.result.sides[u], p = await player(w, u);
        assert.strictEqual(p.rp, 1500 + c.delta); assert.strictEqual(p.games, 1);
        assert.strictEqual((await w.store.get('ranked/history/vgc/' + u + '/' + mid)).after, p.rp);
        assert.strictEqual((await w.store.get('ranked/boards/vgc/' + u)).rp, p.rp);
        assert.strictEqual((await w.store.get('ranked/seasonBoards/s1/vgc/' + u)).games, 1);
        assert.strictEqual(await w.store.get('ranked/active/' + u), null);
    }
});
test('simultaneous processing of the same result counts it once', async () => {
    const { w, mid } = await two();
    await T.play(w, mid);
    const out = await Promise.all(Array.from({ length: 6 }, () => w.service.processMatch(mid)));
    assert.strictEqual(out.filter((x) => x.status === 'final').length, 1);
    assert.strictEqual((await player(w, 'alice')).games, 1);
});
test('two results for one player arriving together are both applied, neither lost', async () => {
    const { w, mid } = await two();
    await T.seed(w, 'cara', 1500);
    await w.store.update({ 'ranked/active/alice': null });
    w.clock.t += 1000;
    await w.store.update({ 'ranked/queue/vgc/alice': { ts: w.clock.t }, 'ranked/queue/vgc/cara': { ts: w.clock.t } });
    const [mid2] = await w.service.matchmake('vgc');
    await T.play(w, mid); await T.play(w, mid2);
    await Promise.all([w.service.processMatch(mid), w.service.processMatch(mid2)]);
    const p = await player(w, 'alice');
    assert.strictEqual(p.games, 2);
    const h = await w.store.get('ranked/history/vgc/alice');
    assert.strictEqual(p.rp, 1500 + Object.values(h).reduce((n, x) => n + x.delta, 0));
});
test('lying reports are ignored and flagged: the replay decides', async () => {
    const { w, mid } = await two();
    const loserOf = (g) => g.uids[g.winner === 0 ? 1 : 0];
    const probe = await T.play(w, mid, { report: false });
    const liar = loserOf(probe);
    const s = probe.uids.indexOf(liar);
    await w.store.update({ ['matches/' + mid + '/reports/' + liar]: { winner: s, reason: 'normal', t: w.clock.t } });
    const res = await w.service.processMatch(mid);
    assert.strictEqual(res.result.winner, probe.winner);
    assert.ok(Object.values(await w.store.get('ranked/flags/' + liar)).some((f) => f.type === 'false-report'));
});
test('a match the server did not create can never move a rating', async () => {
    const { w } = await two();
    await w.store.update({ 'matches/forged': { players: { 0: 'alice', 1: 'bob' }, mode: 'ranked', server: true, format: 'vgc', seed: '1', created: 1 } });
    assert.strictEqual((await w.service.processMatch('forged')).status, 'ignored');
});
test('a claim of victory before the deadline waits; after it, the silent player forfeits', async () => {
    const { w, mid } = await two();
    await T.play(w, mid, { stopAfter: 2, silent: null });
    const g = await T.play(w, mid, { stopAfter: 0 });
    await w.store.update({ ['matches/' + mid + '/reports/alice']: { winner: g.uids.indexOf('alice'), reason: 'timeout', t: w.clock.t } });
    assert.strictEqual((await w.service.processMatch(mid)).status, 'pending', 'bob still has time');
    await w.store.update({ ['matches/' + mid + '/c/3/alice']: { h: 'x', t: w.clock.t } });
    age(w, 4 * 60000);
    const res = await w.service.processMatch(mid);
    assert.strictEqual(res.result.reason, 'timeout');
    assert.strictEqual(res.result.players[res.result.winner], 'alice');
});
test('disconnect: a reconnection window first, then a loss', async () => {
    const { w, mid } = await two();
    const g = await T.play(w, mid, { stopAfter: 1 });
    age(w, 200000);
    await w.store.update({ ['matches/' + mid + '/c/2/alice']: { h: 'x', t: w.clock.t - 190000 }, ['matches/' + mid + '/presence/bob']: { on: false, t: w.clock.t - 20000 },
        ['matches/' + mid + '/reports/alice']: { winner: g.uids.indexOf('alice'), reason: 'disconnect', t: w.clock.t } });
    assert.strictEqual((await w.service.processMatch(mid)).status, 'pending');
    age(w, 80000);
    const res = await w.service.processMatch(mid);
    assert.strictEqual(res.result.reason, 'disconnect');
    assert.ok(res.result.sides.bob.delta < 0);
});
test('resigning costs full RP; an instant forfeit pays the winner half and is flagged', async () => {
    const { w, mid } = await two();
    await T.play(w, mid, { stopAfter: 0, resign: 'bob' });
    const res = await w.service.processMatch(mid);
    assert.strictEqual(res.result.sides.bob.delta, -20);
    assert.strictEqual(res.result.sides.alice.delta, 10);
    assert.ok(await w.store.get('ranked/flags/bob'));
});
test('a forged commitment loses the match', async () => {
    const { w, mid } = await two();
    await T.play(w, mid, { badHash: 'bob' });
    const res = await w.service.processMatch(mid);
    assert.strictEqual(res.result.reason, 'illegal-move');
    assert.ok(res.result.sides.bob.delta < 0);
});
test('nobody shows up: no rating change; repeat dodgers cool down', async () => {
    const { w, mid } = await two();
    assert.strictEqual(await w.service.sweep(), 0);
    age(w, 700000);
    assert.strictEqual(await w.service.sweep(), 1);
    assert.strictEqual((await w.store.get('ranked/results/' + mid)).status, 'void');
    assert.strictEqual((await player(w, 'alice')).rp, 1500);
    assert.strictEqual(await w.store.get('ranked/active/alice'), null);
});
test('playing the same opponent over and over stops paying', async () => {
    const w = T.world(); await T.seed(w, 'alice', 1500); await T.seed(w, 'bob', 1500);
    const deltas = [];
    for (let i = 0; i < 6; i++) {
        age(w, 11 * 60000);
        await T.seed(w, 'alice', 1500); await T.seed(w, 'bob', 1500);
        const mid = await T.queueAndMatch(w, 'alice', 'bob');
        await T.play(w, mid, { stopAfter: 1, resign: 'bob' });
        deltas.push((await w.service.processMatch(mid)).result.sides.alice.factor);
    }
    assert.deepStrictEqual(deltas, [1, 1, 1, 0.5, 0.5, 0]);
    assert.ok(Object.values(await w.store.get('ranked/flags/alice')).some((f) => f.type === 'repeated-opponent'));
});
test('matchmaking: rematch cooldown, rating window, bans, stale entries and server-chosen seed', async () => {
    const { w, mid } = await two();
    await T.play(w, mid); await w.service.processMatch(mid);
    assert.strictEqual(await T.queueAndMatch(w, 'alice', 'bob'), undefined, 'just played');
    await T.seed(w, 'low', 500); await T.seed(w, 'high', 2200);
    assert.strictEqual(await T.queueAndMatch(w, 'low', 'high'), undefined, 'too far apart');
    await T.seed(w, 'x', 1000); await T.seed(w, 'y', 1000); await w.service.ban('x');
    assert.strictEqual(await T.queueAndMatch(w, 'x', 'y'), undefined);
    age(w, 120000);
    await w.service.matchmake('vgc');
    assert.strictEqual(await w.store.get('ranked/queue/vgc'), null);
    const m = await w.store.get('matches/' + mid);
    assert.match(m.seed, /^[0-9a-f]{16}$/);
});
test('formats never share points, and Singles plays three with one lead', async () => {
    const { w, mid } = await two(1500, 1500, 'singles');
    const m = await w.store.get('matches/' + mid);
    assert.strictEqual(m.rules.leads, 1); assert.strictEqual(m.rules.bring, 3);
    await T.play(w, mid, { stopAfter: 1, resign: 'bob' }); await w.service.processMatch(mid);
    assert.strictEqual((await player(w, 'alice', 'singles')).games, 1);
    assert.strictEqual(await player(w, 'alice', 'vgc'), null);
    assert.strictEqual(await w.store.get('ranked/boards/vgc/alice'), null);
});
test('standings: global, regional, percentile and top ten', async () => {
    const w = T.world();
    for (let i = 0; i < 12; i++) await T.seed(w, 'u' + i, 2500 - i * 50);
    await w.store.update({ 'trainer/u11/region': 'BD', 'trainer/u3/region': 'BD' });
    for (let i = 0; i < 12; i++) { const p = await player(w, 'u' + i); await w.store.update({ ['ranked/boards/vgc/u' + i]: { name: 'u' + i, rp: p.rp, peak: p.rp, region: i === 11 || i === 3 ? 'BD' : null } }); }
    await w.service.standings();
    const last = await w.store.get('ranked/position/vgc/u11');
    assert.deepStrictEqual([last.position, last.total, last.top10, last.regionPosition, last.regionTotal], [12, 12, false, 2, 2]);
    assert.strictEqual((await w.store.get('ranked/position/vgc/u0')).percentile, 100);
});
test('season rollover: final placements, rewards, soft reset, history kept, idempotent', async () => {
    const { w, mid } = await two(2200, 2200);
    await T.play(w, mid, { stopAfter: 1, resign: 'bob' }); await w.service.processMatch(mid);
    const row = await w.store.get('ranked/seasonBoards/s1/vgc/alice');
    await w.store.update({ 'ranked/seasonBoards/s1/vgc/alice/games': 12 });
    w.clock.t = Date.UTC(2027, 2, 2);
    assert.strictEqual(await w.service.rollover(), true);
    assert.strictEqual(await w.service.rollover(), false);
    const a = await w.store.get('ranked/seasonArchive/alice/s1/vgc');
    assert.strictEqual(a.position, 1); assert.strictEqual(a.finalRp, row.rp);
    const p = await player(w, 'alice');
    assert.strictEqual(p.season.id, 's2'); assert.strictEqual(p.rp, 1599); assert.strictEqual(p.peakRp, row.rp);
    assert.ok(await w.store.get('achievements/alice/season-s1-vgc-first'));
    assert.ok(await w.store.get('achievements/alice/season-s1-vgc-legend'));
});
test('decay runs from the server, notifies, and writes history', async () => {
    const w = T.world(); await T.seed(w, 'elite', 1700);
    w.clock.t += 11 * DAY; await w.service.runDecay();
    assert.strictEqual((await player(w, 'elite')).rp, 1700);
    w.clock.t += 6 * DAY; assert.strictEqual(await w.service.runDecay(), 1);
    assert.ok((await player(w, 'elite')).rp < 1700);
    assert.ok(Object.values(await w.store.get('ranked/notices/elite')).length >= 2);
});
test('voiding a cheated match returns the RP and withdraws the peak', async () => {
    const { w, mid } = await two(1595, 1595);
    await T.play(w, mid, { stopAfter: 1, resign: 'bob' }); await w.service.processMatch(mid);
    assert.strictEqual((await player(w, 'alice')).best, 5);
    assert.strictEqual(await w.service.voidMatch(mid, 'cheating'), true);
    assert.strictEqual(await w.service.voidMatch(mid), false);
    const a = await player(w, 'alice');
    assert.deepStrictEqual([a.rp, a.peakRp, a.best, a.games], [1595, 1595, 4, 0]);
    assert.strictEqual(await w.store.get('achievements/alice/rank-vgc-elite'), null);
});
