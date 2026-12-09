'use strict';
// Usage: node tests/sim/run-fuzz.js [battles=10000] [startSeed=1]   (prints the seed of every failing battle)
const { runFuzz } = require('./fuzz-lib.js');
const n = parseInt(process.argv[2] || '10000', 10), start = parseInt(process.argv[3] || '1', 10);
const t = Date.now(); const r = runFuzz(n, start);
console.log(JSON.stringify({ battles: r.stats.battles, seeds: start + '..' + (start + n - 1), totalTurns: r.stats.turns, ties: r.stats.ties, hitTurnLimit: r.stats.limit, megaEvolutions: r.stats.megas, legalBuildsInPool: r.legalBuilds, distinctUnimplementedEffectsHit: Object.keys(r.stats.unimplemented).length, seconds: Math.round((Date.now() - t) / 1000) }));
if (r.failures.length) { r.failures.forEach((f) => console.error('FAILED SEED ' + f.seed + ': ' + f.error)); process.exit(1); }
console.log('no failures');
