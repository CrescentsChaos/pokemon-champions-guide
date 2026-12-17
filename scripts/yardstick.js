/* Yardstick: is the AI in js/sim/ai better than a frozen snapshot of it?
 *
 *   node scripts/yardstick.js freeze            snapshot today's AI (do this BEFORE editing it)
 *   node scripts/yardstick.js                   2000 games (500 blocks x 4, sides and teams swapped), on all CPU cores
 *
 * Options: --games N (2000)  --agent heuristic|hybrid (heuristic)  --teams held|all|train (held)  --seed S (yard1)
 *          --jobs N (cores - 1)  --force (let freeze overwrite the old snapshot)
 * Re-running the same command resumes. Results are stored per AI + engine + data version, so an edit starts a new run.
 * The engine is shared by both sides: this measures AI changes only, not engine changes.
 */
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto'), cp = require('child_process');
const { loadSim } = require('../tests/sim/helpers.js');
const A = require('./lib/arena.js');
const root = A.root, LIVE = path.join(root, 'js/sim/ai'), BASE = path.join(root, 'scripts/frozen/baseline');
const argv = process.argv.slice(2), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const agent = opt('agent', 'heuristic'), which = opt('teams', 'held'), seed = opt('seed', 'yard1');
const games = +opt('games', 2000), blocks = Math.ceil(games / 4);
const jobs = Math.max(1, +opt('jobs', os.cpus().length - 1) || 1);

const files = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)])).sort() : []);
function version() {
  const h = crypto.createHash('sha1');
  [LIVE, path.join(BASE, 'ai'), path.join(root, 'js/sim'), path.join(root, 'js/battle'), path.join(root, 'assets')].forEach((d) => files(d).filter((f) => /\.(js|json)$/.test(f)).forEach((f) => h.update(path.relative(root, f)).update(fs.readFileSync(f))));
  return h.digest('hex').slice(0, 10);
}
const dirOf = () => path.join(root, 'runs/yardstick', [version(), agent, which, seed].join('-'));
const readDone = (dir) => Object.assign({}, ...files(dir).filter((f) => /shard-\d+\.json$/.test(f)).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')).done));

async function worker(j, n, dir) {
  const S = loadSim(), pool = A.poolOf(A.splitTeams(A.loadTeams(S)), which);
  const load = async (src) => A.agentOf(await A.loadAI(src, { nodes: 40 }), agent);
  await A.runMatch({ S, pool, A: await load('current'), B: await load(BASE), blocks, seed, shard: [j, n], stateFile: path.join(dir, `shard-${j}.json`) });
}

async function main() {
  if (argv[0] === 'freeze') {
    if (fs.existsSync(BASE) && !argv.includes('--force')) throw new Error('A snapshot already exists. Add --force to replace it with the current AI.');
    fs.rmSync(BASE, { recursive: true, force: true }); fs.cpSync(LIVE, path.join(BASE, 'ai'), { recursive: true });
    return console.log('Froze the current AI into ' + path.relative(root, BASE));
  }
  if (argv[0] === 'worker') return worker(+argv[1], +argv[2], argv[3]);
  if (!fs.existsSync(path.join(BASE, 'ai'))) throw new Error('No snapshot yet. Run: node scripts/yardstick.js freeze');
  let S, pool;
  try { S = loadSim(); pool = A.poolOf(A.splitTeams(A.loadTeams(S)), which); } catch (e) { throw new Error('Could not load the Pro Teams from assets/best_teams.json + builds.json: ' + e.message); }
  if (pool.length < 2) throw new Error(`Need at least 2 legal teams in "${which}", found ${pool.length}.`);
  const dir = dirOf(); fs.mkdirSync(dir, { recursive: true });
  // every shard starts from everything already played, so --jobs may change between runs
  const prior = Object.fromEntries(Object.entries(readDone(dir)).filter(([, v]) => !v.error)); // crashed blocks are tried again for (let j = 0; j < jobs; j++) fs.writeFileSync(path.join(dir, `shard-${j}.json`), JSON.stringify({ done: prior }));
  console.log(`${agent}: current vs baseline, ${blocks * 4} games, ${pool.length} teams (${which}), ${jobs} process(es)\nresults: ${path.relative(root, dir)}`);
  const t0 = Date.now();
  const timer = setInterval(() => { try { console.log(`  ${Object.keys(readDone(dir)).length}/${blocks} blocks, ${Math.round((Date.now() - t0) / 1000)} s`); } catch (e) { /* a shard is being written */ } }, 30000);
  const pass = argv.filter((x, i) => x !== '--jobs' && argv[i - 1] !== '--jobs');
  const codes = await Promise.all(Array.from({ length: jobs }, (_, j) => new Promise((res) => cp.fork(__filename, ['worker', String(j), String(jobs), dir, ...pass], { stdio: 'inherit' }).on('exit', res))));
  clearInterval(timer);
  if (codes.some((c) => c !== 0)) throw new Error('A worker stopped early. Run the same command again to resume.');
  const all = readDone(dir), sm = A.summarise(Object.keys(all).filter((b) => +b < blocks).map((b) => all[b]));
  console.log('\n' + A.describe(sm));
  const bad = sm.failedBlocks || sm.illegal || sm.fallbacks;
  const verdict = bad ? `INVALID: ${sm.failedBlocks} crashed blocks, ${sm.illegal} illegal, ${sm.fallbacks} fallbacks. Fix these first.`
    : sm.blocks < 2 ? 'TOO FEW GAMES' : sm.lo > 0.5 ? 'KEEP: better than the baseline (95% interval is above 50%).'
      : sm.hi < 0.5 ? 'DISCARD: worse than the baseline.' : 'DISCARD: no proven gain (the interval includes 50%).';
  console.log(verdict);
  if (sm.failedBlocks) {
    const pairs = A.pairsOf(pool, seed), seen = {};
    Object.keys(all).filter((b) => +b < blocks && all[b].error).forEach((b) => { const e = seen[all[b].error] || (seen[all[b].error] = { n: 0, block: b, teams: new Map() }); e.n++; pairs[b % pairs.length].forEach((t) => e.teams.set(t.name, (e.teams.get(t.name) || 0) + 1)); });
    Object.entries(seen).forEach(([msg, e]) => console.log(`\n${e.n} x ${msg}\n  first: block ${e.block}; teams most involved: ${[...e.teams].sort((x, y) => y[1] - x[1]).slice(0, 3).map(([t, n]) => `${t} (${n})`).join(', ')}`));
  }
  process.exitCode = verdict.startsWith('KEEP') ? 0 : 2;
}
main().catch((e) => { console.error(e.message); process.exit(1); });
