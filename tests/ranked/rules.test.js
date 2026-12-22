'use strict';
/** The real database.rules.json: ratings and ranked data cannot be written by any client. */
const test = require('node:test');
const assert = require('node:assert');
const R = require('../profile/rules-eval.js');

const auth = { uid: 'alice', token: { firebase: { sign_in_provider: 'password' } } };
const live = { ranked: { config: { live: true } } };
const can = (root, path, value) => R.checkWrite(root, [[path.split('/'), value]], auth, 1000) === null;

test('clients cannot write anything the server owns', () => {
    ['ranked/players/vgc/alice/rp', 'ranked/boards/vgc/alice', 'ranked/history/vgc/alice/x', 'ranked/results/m1', 'ranked/serverMatches/m1', 'ranked/config/live', 'ranked/bans/alice']
        .forEach((p) => assert.strictEqual(can(live, p, 1), false, p));
    assert.strictEqual(can(live, 'achievements/alice/rank-vgc-legend', 1), false);
    assert.strictEqual(can(live, 'achievements/alice/season-s1-vgc-first', 1), false);
    assert.strictEqual(can(live, 'achievements/alice/wins-10', 1), true);
});
test('the queue takes only a fresh heartbeat for yourself, and only when live', () => {
    assert.strictEqual(can(live, 'ranked/queue/vgc/alice', { ts: 1000 }), true);
    assert.strictEqual(can(live, 'ranked/queue/vgc/alice', { ts: 1 }), false);
    assert.strictEqual(can(live, 'ranked/queue/vgc/alice', { ts: 1000, rp: 9999 }), false);
    assert.strictEqual(can(live, 'ranked/queue/vgc/bob', { ts: 1000 }), false);
    assert.strictEqual(can({}, 'ranked/queue/vgc/alice', { ts: 1000 }), false);
});
test('once live, the old client-rated path is closed; before that it still works', () => {
    const match = { players: { 0: 'alice', 1: 'bob' }, names: { 0: 'a', 1: 'b' }, ratings: { 0: 1200, 1: 1200 }, seed: '1', mode: 'ranked', rules: { tera: false }, created: 1000 };
    assert.strictEqual(can(live, 'matches/m1', match), false);
    assert.strictEqual(can({}, 'matches/m1', match), true);
    assert.strictEqual(can(live, 'queue/ranked/alice', { name: 'Alice', rating: 1200, ts: 1000 }), false);
    assert.strictEqual(can(live, 'queue/casual/alice', { name: 'Alice', rating: 1200, ts: 1000 }), true);
});
test('move timestamps must be the server clock', () => {
    const root = Object.assign({ matches: { m1: { players: { 0: 'alice', 1: 'bob' }, names: { 0: 'a', 1: 'b' }, ratings: { 0: 1734, 1: 1650 }, seed: '1', mode: 'ranked', server: true, format: 'vgc', season: 's1', rules: { tera: false, bring: 4 }, created: 1, status: 'open' } } }, live);
    assert.strictEqual(can(root, 'matches/m1/c/1/alice', { h: 'a'.repeat(64), t: 1000 }), true);
    assert.strictEqual(can(root, 'matches/m1/c/1/alice', { h: 'a'.repeat(64), t: 5 }), false);
    assert.strictEqual(can(root, 'matches/m1/reports/alice', { winner: 0, reason: 'normal', t: 5 }), false);
});
test('players can act in a server-made match but cannot forge one', () => {
    const m = { players: { 0: 'alice', 1: 'bob' }, names: { 0: 'a', 1: 'b' }, ratings: { 0: 1734, 1: 1650 }, seed: '1', mode: 'ranked', server: true, rules: { tera: false }, created: 1000 };
    const root = Object.assign({ matches: { m1: m } }, live);
    ['matches/m1/joined/alice', 'matches/m1/status'].forEach((p) => assert.strictEqual(can(root, p, p.endsWith('status') ? 'open' : true), true, p));
    assert.strictEqual(can(root, 'matches/m1/teams/alice', '{}'), true);
    assert.strictEqual(can(root, 'matches/m1/reports/alice', { winner: 1, reason: 'resign', t: 1000 }), true);
    assert.strictEqual(can(root, 'matches/m1/presence/alice', { on: true, t: 1000 }), true);
    assert.strictEqual(can(live, 'matches/m2', Object.assign({}, m, { mode: 'casual' })), false);
});
