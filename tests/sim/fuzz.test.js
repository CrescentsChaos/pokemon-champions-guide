'use strict';
/** Deliverable 3: seeded random battles with the random legal-move bot. FUZZ_N (default 1000 here; the release run uses 10000). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { runFuzz } = require('./fuzz-lib.js');
const N = parseInt(process.env.FUZZ_N || '1000', 10);

test(`fuzz: ${N} random battles end cleanly with no exceptions or illegal states`, { timeout: 30 * 60 * 1000 }, () => {
    const r = runFuzz(N, parseInt(process.env.FUZZ_START || '1', 10));
    r.failures.forEach((f) => console.error('FAILED SEED ' + f.seed + ': ' + f.error));
    assert.equal(r.failures.length, 0, 'failing seeds: ' + r.failures.map((f) => f.seed).join(', '));
    assert.equal(r.stats.battles, N);
    console.log('# fuzz: ' + JSON.stringify({ battles: r.stats.battles, avgTurns: (r.stats.turns / r.stats.battles).toFixed(1), ties: r.stats.ties, hitTurnLimit: r.stats.limit, megaEvolutions: r.stats.megas, legalBuildsUsed: r.legalBuilds }));
});

test('fuzz: determinism - same seed gives an identical log', () => {
    const { runOne, legalBuildSlots } = require('./fuzz-lib.js'); const S = require('./helpers.js').loadSim(); const slots = legalBuildSlots();
    for (const seed of [11, 222, 3333]) assert.equal(runOne(seed, slots, S).logText(true), runOne(seed, slots, S).logText(true));
});
