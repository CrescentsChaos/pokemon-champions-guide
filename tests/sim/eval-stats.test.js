'use strict'; // statistics used by scripts/eval-ai.js; synthetic data only, no assets/ needed
const { test } = require('node:test');
const assert = require('node:assert/strict');
const S = require('../../scripts/lib/ab-stats.js');

test('summarise: mean, t-interval and p against 0.5', () => {
  const xs = [1, 0, 1, 1, 0.5, 1, 0, 1], r = S.summarise(xs, 0.5);
  assert.equal(r.n, 8); assert.ok(Math.abs(r.mean - 0.6875) < 1e-12);
  assert.ok(Math.abs(r.se - r.sd / Math.sqrt(8)) < 1e-12);
  assert.ok(Math.abs(r.hi - r.mean - 2.365 * r.se) < 1e-9, 't(7) = 2.365');
  assert.ok(r.lo < 0.5 && r.hi > 0.5 && r.p > 0.05, 'not significant');
});
test('summarise: a clear edge is significant and the CI excludes 0.5', () => {
  const xs = Array.from({ length: 100 }, (_, i) => (i % 4 === 0 ? 0.5 : 0.75)); const r = S.summarise(xs, 0.5);
  assert.ok(r.lo > 0.5 && r.p < 0.001);
});
test('pairedDiff compares the same blocks and needs equal length', () => {
  const full = [1, 1, 0.5, 1, 0.75, 1], abl = [0.5, 1, 0.5, 0.5, 0.25, 0.75], d = S.pairedDiff(full, abl);
  assert.ok(Math.abs(d.mean - 0.2916666666666667) < 1e-9, 'mean of the per-block differences'); assert.ok(d.mean > 0 && d.lo < d.mean && d.hi > d.mean);
  assert.throws(() => S.pairedDiff([1], [1, 2]));
});
test('t quantiles and normal CDF', () => {
  assert.equal(S.tCrit(1), 12.706); assert.equal(S.tCrit(30), 2.042); assert.ok(Math.abs(S.tCrit(120) - 1.98) < 0.01);
  assert.ok(Math.abs(S.normCdf(1.96) - 0.975) < 1e-4 && Math.abs(S.normCdf(0) - 0.5) < 1e-6);
});
test('wilson interval and Elo', () => {
  const w = S.wilson(60, 100); assert.ok(Math.abs(w.lo - 0.502) < 0.001 && Math.abs(w.hi - 0.691) < 0.001);
  assert.ok(Math.abs(S.elo(0.64) - 100) < 1, '64% is about +100 Elo'); assert.equal(S.elo(0.5), 0);
});
test('shuffled is deterministic per seed and a permutation', () => {
  const a = S.shuffled([1, 2, 3, 4, 5, 6, 7, 8], 'eval1'), b = S.shuffled([1, 2, 3, 4, 5, 6, 7, 8], 'eval1'), c = S.shuffled([1, 2, 3, 4, 5, 6, 7, 8], 'eval2');
  assert.deepEqual(a, b); assert.deepEqual(a.slice().sort(), [1, 2, 3, 4, 5, 6, 7, 8]); assert.notDeepEqual(a, c);
});
