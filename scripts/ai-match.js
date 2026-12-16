/* Paired, resumable match between two AIs on a fixed team pool (the arena in scripts/lib/arena.js).
 *
 *   node scripts/ai-match.js                                          current Hybrid vs the frozen v0 Hybrid on the HELD-OUT teams, 50 blocks (200 games)
 *   node scripts/ai-match.js --a hybrid@current --b heuristic@frozen --blocks 100
 *   node scripts/ai-match.js --a hybrid@current --a-weights my-net.json --b hybrid@current        a candidate net against the shipped one
 *   node scripts/ai-match.js --a heuristic@current --a-params tuned/best-params.json --b heuristic@frozen
 *   node scripts/ai-match.js --state runs/m1.json --time-limit 250      stop after ~250 s and continue later with the same command (same --state)
 *
 * agent = kind@source   kind: hybrid | heuristic     source: current (js/sim/ai) | frozen (scripts/frozen/v0/ai) | a directory with the same layout
 * Options: --teams held|train|all (held)  --blocks N (50)  --seed S (match1)  --nodes N (Hybrid search budget per move, 40; deterministic)  --a-weights/--b-weights file|none
 *          --a-params/--b-params file.json (heuristic parameters)  --state file  --time-limit seconds  --usage off
 * One block = one team pair + one seed, played 4 times (both teams on both sides), so the unit of the 95% CI (t-interval) is the block. Games = 4 x blocks.
 */
'use strict';
const fs = require('fs');
const { loadSim } = require('../tests/sim/helpers.js');
const A = require('./lib/arena.js');
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };

async function build(spec, side) {
  const [kind, source] = String(spec).split('@'); if (!/^(hybrid|heuristic)$/.test(kind)) throw new Error('agent must be hybrid@source or heuristic@source, got ' + spec);
  const w = opt(side + '-weights', undefined), p = opt(side + '-params', undefined);
  const params = p ? (fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, 'utf8')) : JSON.parse(p)) : undefined;
  const inst = await A.loadAI(source || 'current', { nodes: +opt('nodes', 40), weights: w === 'none' ? null : w, params: params && params.params ? params.params : params, usage: opt('usage', 'on') === 'off' ? false : true });
  return A.agentOf(inst, kind);
}
(async () => {
  const S = loadSim(), split = A.splitTeams(A.loadTeams(S)), which = opt('teams', 'held'), pool = A.poolOf(split, which);
  const a = await build(opt('a', 'hybrid@current'), 'a'), b = await build(opt('b', 'hybrid@frozen'), 'b');
  console.log(`teams: ${which} (${pool.length} of ${split.all.length}: ${pool.map((t) => t.name).join('; ')})`);
  const r = await A.runMatch({ S, pool, A: a, B: b, blocks: +opt('blocks', 50), seed: opt('seed', 'match1'), stateFile: opt('state', null), timeLimit: +opt('time-limit', 0) });
  console.log(`${a.label} vs ${b.label}: ${r.done}/${r.total} blocks${r.complete ? '' : ' (stopped on the time limit: run the same command again to continue)'}`);
  if (r.summary.blocks > 1) console.log('  score of A (wins + ties/2): ' + A.describe(r.summary) + `; p vs 50% = ${r.summary.p.toFixed(3)}, Elo ${r.summary.elo >= 0 ? '+' : ''}${r.summary.elo.toFixed(0)}`);
})().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
