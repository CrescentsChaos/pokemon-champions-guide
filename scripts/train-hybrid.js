/* Round-based training of the Hybrid AI value net (js/sim/ai/hybrid/weights.json) on assets/best_teams.json (Doubles).
 *
 *   node scripts/train-hybrid.js --rounds 5 --games 400 --gate-blocks 100            CUDA fit + batched CUDA search scoring (default)
 *   node scripts/train-hybrid.js --rounds 5 --games 400 --cpu                         CPU fit (value net only)
 *   node scripts/train-hybrid.js --rounds 5 --time-limit 250                         stop after ~250 s; run the SAME command again to continue
 *
 * One ROUND =
 *   1. COLLECT  --games self-play games across ALL legal teams, in a balanced round-robin schedule. The learner (current best net) plays, as in a real game,
 *               against itself (75%), an older version from the archive (15%; the frozen v0 net and every net promoted so far), and the Heuristic AI (10%) (--mix self,old,heur). 10% of the learner's
 *               decisions are the Heuristic's instead (--explore, annealed to --explore-final) so the net also sees positions the search would not reach. Every
 *               Hybrid decision records its VGC state, legal joint actions, strong-search policy distribution, chosen action, and a shaped terminal target in [-1, 1].
 *   2. FIT      a candidate net on the positions of the last --replay rounds, combining value regression, search-policy distillation, and policy-gradient fine-tuning
 *               (CPU: scripts/lib/fit-net.js, GPU: scripts/train_gpu.py). CUDA fitting and batched inference are both verified before collection starts.
 *   3. GATE     candidate vs the current best, same code, same compute (--nodes search nodes per move), on held-out games using teams from the complete pool:
 *               --gate-blocks blocks x 4 paired games. The candidate REPLACES weights.json only if the lower end of the 95% CI of its score is
 *               above 50% (--min-lo) AND its score is at least --min-score (52%). Elo and per-round SPRT evidence are recorded even when the candidate is not promoted.
 * Everything is checkpointed under --dir (default training/): state.json, archive/, r<N>/ (game shards of 10, candidate.json, gate state, result.json), so a stopped
 * run continues where it stopped. Delete the directory (or pass --fresh) to start over. --no-write keeps weights.json untouched (the best net stays in training/best.json).
 * Defaults are for a PC: --games 400, --gate-blocks 60, --jobs = up to 4 with CUDA (CPU cores - 1 with --cpu), --nodes 60.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), crypto = require('crypto');
const root = path.join(__dirname, '..'), LIVE = path.join(root, 'js/sim/ai/hybrid/weights.json'), FROZEN = path.join(root, 'scripts/frozen/v0/ai/hybrid/weights.json');
const argv = process.argv.slice(2), has = (k) => argv.includes('--' + k), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), writeAtomic = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', text); fs.renameSync(f + '.tmp', f); };

/** Which opponent game i is played against: 'self' | 'old' | 'heur', by the mix fractions (deterministic in the seed). Without an older version, 'old' becomes 'self'. */
function pickOpponent(hash, seed, i, mix, haveOld) {
  const u = (hash(seed + ':opp:' + i) % 10000) / 10000, tot = mix[0] + mix[1] + mix[2], a = mix[0] / tot, b = a + mix[1] / tot;
  const k = u < a ? 'self' : u < b ? 'old' : 'heur'; return k === 'old' && !haveOld ? 'self' : k;
}
/** The promotion rule: the candidate must CLEARLY win on the held-out teams. */
function shouldPromote(sm, cfg) { return !!sm && sm.blocks >= (cfg.minBlocks || 10) && sm.lo > cfg.minLo && sm.score >= cfg.minScore; }
function shapedTarget(features, outcome) {
  const potential = Math.tanh(0.8 * (features[0] || 0) / 4 + 0.6 * (features[1] || 0) / 4 + 0.25 * (features[2] || 0) + 0.15 * (features[4] || 0) / 2);
  return Math.max(-1, Math.min(1, 0.9 * outcome + 0.1 * potential));
}
function explorationAt(cfg, round) {
  const progress = cfg.rounds <= 1 ? 0 : (round - 1) / (cfg.rounds - 1);
  return cfg.explore + (cfg.exploreFinal - cfg.explore) * progress;
}
function sprt(sm) {
  const wins = (sm.blockW == null ? sm.W : sm.blockW) + (sm.blockT == null ? sm.T : sm.blockT) / 2;
  const losses = (sm.blockL == null ? sm.L : sm.blockL) + (sm.blockT == null ? sm.T : sm.blockT) / 2;
  const llr = wins * Math.log(0.55 / 0.5) + losses * Math.log(0.45 / 0.5);
  return { llr, upper: Math.log(0.95 / 0.05), lower: Math.log(0.2 / 0.95), decision: llr >= Math.log(0.95 / 0.05) ? 'supports improvement' : llr <= Math.log(0.2 / 0.95) ? 'supports no improvement' : 'inconclusive' };
}
function teamSchedule(hash, teams, games, seed) {
  if (teams.length < 2) throw new Error('self-play requires at least two legal teams');
  const players = teams.slice().sort((a, b) => hash(`${seed}:${a.name}`) - hash(`${seed}:${b.name}`));
  if (players.length % 2) players.push(null);
  const circle = players.slice(), perRound = circle.length / 2, rounds = circle.length - 1, pairings = [];
  for (let round = 0; round < rounds; round++) {
    const roundPairs = [];
    for (let i = 0; i < perRound; i++) {
      const a = circle[i], b = circle[circle.length - 1 - i];
      if (a && b) roundPairs.push([a, b]);
    }
    roundPairs.sort((a, b) => hash(`${seed}:${round}:${a[0].name}:${a[1].name}`) - hash(`${seed}:${round}:${b[0].name}:${b[1].name}`));
    pairings.push(...roundPairs);
    circle.splice(1, 0, circle.pop());
  }
  return Array.from({ length: games }, (_, i) => pairings[i % pairings.length]);
}

// ---------------------------------------------------------------------------------------------------------------- child processes
async function childMain(job) {
  const { loadSim } = require('../tests/sim/helpers.js'), A = require('./lib/arena.js'), S = loadSim(), split = A.splitTeams(A.loadTeams(S, { tera: job.tera }));
  const deadline = job.deadline || 0, over = () => deadline && Date.now() > deadline;
  const gpu = job.gpu ? A.createGpuScorer(job.python) : null, aiOpts = { nodes: job.nodes, mode: 'search', scoreBatch: gpu && gpu.scoreBatch };
  try {
    if (job.kind === 'gate') {
      const cand = A.agentOf(await A.loadAI('current', Object.assign({}, aiOpts, { weights: job.cand })), 'hybrid'), best = A.agentOf(await A.loadAI('current', Object.assign({}, aiOpts, { weights: job.best })), 'hybrid');
      const signature = crypto.createHash('sha256').update(fs.readFileSync(job.cand)).digest('hex').slice(0, 12);
      await A.runMatch({ S, pool: split.held, A: cand, B: best, blocks: job.blocks, tera: job.tera, seed: job.seed + ':gate:' + job.round, stateFile: path.join(job.rdir, `gate.${signature}.${job.j}.json`), shard: [job.j, job.n], deadline });
      return;
    }
    const pool = split.all, schedule = teamSchedule(A.hash, pool, job.games, job.seed + ':teams'), learnerInst = await A.loadAI('current', Object.assign({}, aiOpts, { weights: job.best })), heur = A.agentOf(learnerInst, 'heuristic');
    const learner = { kind: 'hybrid', inst: learnerInst, label: 'learner', choose: (bt, side, rand) => (job.explore > 0 && rand(1000) < job.explore * 1000 ? learnerInst.Heur.choose(bt, side, rand) : learnerInst.G.Sim.HybridAI.choose(bt, side, rand)) };
    const olds = new Map(), oldAgent = async (f) => { if (!olds.has(f)) olds.set(f, A.agentOf(await A.loadAI('current', Object.assign({}, aiOpts, { weights: f })), 'hybrid')); return olds.get(f); };
    for (const k of job.shards) {
      const file = path.join(job.rdir, `games-${k}.json`); if (fs.existsSync(file)) continue; if (over()) break;
      const rows = [], res = { self: [0, 0], old: [0, 0], heur: [0, 0] }; let errors = 0, illegal = 0, fallbacks = 0;
      for (let g = 0; g < job.perShard; g++) {
        const i = k * job.perShard + g; if (i >= job.games) break;
        const kind = pickOpponent(A.hash, job.seed + ':' + job.round, i, job.mix, job.olds.length > 0), key = job.seed + ':r' + job.round + ':g' + i;
        const opp = kind === 'self' ? learner : kind === 'heur' ? heur : await oldAgent(job.olds[A.hash(key + ':old') % job.olds.length]);
        const [t0, t1] = schedule[i], lSide = i % 2;
        try {
          const r = await A.playGame(S, { seed: key, pair: [t0, t1], agents: lSide === 0 ? [learner, opp] : [opp, learner], record: true, tera: job.tera });
          illegal += r.illegal; fallbacks += r.fallbacks;
          [0, 1].forEach((side) => r.rows[side].forEach((x) => {
            const outcome = r.winner === 'tie' ? 0 : r.winner === side ? 1 : -1;
            rows.push([x.x, shapedTarget(x.x, outcome), x.acts, x.pi, x.chosen, x.mask, outcome, [t0, t1][side].name, kind]);
          }));
          res[kind][0]++; res[kind][1] += r.winner === 'tie' ? 0.5 : r.winner === lSide ? 1 : 0;
        } catch (e) { errors++; }
      }
      writeAtomic(file, JSON.stringify({ k, rows, res, errors, illegal, fallbacks }));
    }
  } finally { if (gpu) await gpu.close(); }
}

function runChildren(base, n) {
  return Promise.all(Array.from({ length: n }, (_, j) => new Promise((resolve, reject) => {
    const f = path.join(os.tmpdir(), `train-job-${process.pid}-${base.kind}-${j}.json`); fs.writeFileSync(f, JSON.stringify(Object.assign({}, base, { j, n, shards: base.shards ? base.shards.filter((_, i) => i % n === j) : undefined })));
    const kid = cp.fork(__filename, ['--child', f]); kid.on('exit', (code) => { fs.unlink(f, () => {}); code === 0 ? resolve() : reject(new Error(`a ${base.kind} process exited with code ${code}`)); });
  })));
}

/** The first Python that has a working CUDA PyTorch, or null. */
function findGpuPython() {
  const list = process.env.PYTHON ? [[process.env.PYTHON]] : process.platform === 'win32' ? [['python'], ['py', '-3'], ['python3']] : [['python3'], ['python']];
  for (const [cmd, ...pre] of list) {
    try { const out = cp.execFileSync(cmd, [...pre, path.join(__dirname, 'train_gpu.py'), '--check'], { stdio: ['ignore', 'pipe', 'pipe'] }); return { cmd, pre, info: String(out).trim() }; } catch (e) { /* try the next one */ }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------- parent
async function main() {
  const A = require('./lib/arena.js'), { fitNet } = require('./lib/fit-net.js'), nf = require('../js/sim/ai/hybrid/searchWorker.js').NFEAT;
  const cpuJobs = Math.max(1, os.cpus().length - 1), cfg = { rounds: +opt('rounds', 3), games: +opt('games', 400), perShard: 10, nodes: +opt('nodes', 60), jobs: Math.max(1, +opt('jobs', has('cpu') ? cpuJobs : Math.min(4, cpuJobs))), hidden: +opt('hidden', has('cpu') ? 16 : 128), epochs: +opt('epochs', has('cpu') ? 80 : 60), batchSize: +opt('batch-size', 4096), patience: +opt('patience', 10), tera: has('tera'),
    replay: +opt('replay', 3), mix: opt('mix', '0.75,0.15,0.10').split(',').map(Number), explore: +opt('explore', 0.1), exploreFinal: +opt('explore-final', 0.02), gateBlocks: +opt('gate-blocks', 60), minScore: +opt('min-score', 0.52), minLo: +opt('min-lo', 0.5), minBlocks: 10,
    seed: opt('seed', 'train1'), minPositions: +opt('min-positions', 300), dir: path.resolve(opt('dir', 'training')), timeLimit: +opt('time-limit', 0), gpu: !has('cpu'), write: !has('no-write') };
  const py = cfg.gpu ? findGpuPython() : null; // checked BEFORE collecting games, so a broken GPU setup costs seconds, not a whole round
  if (cfg.gpu && !py) throw new Error('No Python with a CUDA build of PyTorch found. Check: python scripts/train_gpu.py --check\nSet PYTHON=<path to python.exe> if it is elsewhere, or pass --cpu to fit on the CPU on purpose.');
  if (py) console.log(py.info);
  if (has('fresh')) fs.rmSync(cfg.dir, { recursive: true, force: true });
  const deadline = cfg.timeLimit ? Date.now() + cfg.timeLimit * 1000 : 0, stateFile = path.join(cfg.dir, 'state.json'), stop = (why) => { console.log(why + '\nRun the same command again to continue.'); process.exit(0); };
  let st;
  if (fs.existsSync(stateFile)) st = readJson(stateFile);
  else { // start: the net that ships now is the best; the frozen v0 net is the first "older version"
    st = { round: 0, gen: 0, best: null, archive: [], history: [] };
    if (fs.existsSync(LIVE)) { st.best = path.join(cfg.dir, 'archive', 'gen-0.json'); writeAtomic(st.best, fs.readFileSync(LIVE, 'utf8')); st.archive.push(st.best); }
    if (fs.existsSync(FROZEN)) { const f = path.join(cfg.dir, 'archive', 'v0.json'); writeAtomic(f, fs.readFileSync(FROZEN, 'utf8')); st.archive.push(f); }
    writeAtomic(stateFile, JSON.stringify(st));
  }
  const save = () => writeAtomic(stateFile, JSON.stringify(st)), same = (a, b) => !!a && !!b && fs.readFileSync(a, 'utf8') === fs.readFileSync(b, 'utf8');
  console.log(`training in ${cfg.dir}: round ${st.round}/${cfg.rounds} done; best = generation ${st.gen}; ${cfg.jobs} process(es), ${cfg.nodes} search nodes per move`);
  while (st.round < cfg.rounds) {
    const r = st.round + 1, rdir = path.join(cfg.dir, 'r' + r); fs.mkdirSync(rdir, { recursive: true });
    // ---- 1. collect
    const nShards = Math.ceil(cfg.games / cfg.perShard), pending = Array.from({ length: nShards }, (_, k) => k).filter((k) => {
      const file = path.join(rdir, `games-${k}.json`);
      return !fs.existsSync(file) || readJson(file).rows.some((row) => row[0].length !== nf);
    });
    if (pending.length) {
      const olds = st.archive.filter((f) => !same(f, st.best));
      console.log(`round ${r}: collecting ${cfg.games} games across every legal team (${pending.length} of ${nShards} shards to go), ${olds.length} older version(s) in the pool`);
      const explore = explorationAt(cfg, r);
      await runChildren({ kind: 'collect', round: r, rdir, nodes: cfg.nodes, tera: cfg.tera, best: st.best, olds, mix: cfg.mix, explore, games: cfg.games, perShard: cfg.perShard, seed: cfg.seed, shards: pending, deadline, gpu: cfg.gpu, python: py }, Math.min(cfg.jobs, pending.length));
      if (Array.from({ length: nShards }, (_, k) => k).some((k) => !fs.existsSync(path.join(rdir, `games-${k}.json`)))) stop('time limit reached while collecting games.');
    }
    const shards = Array.from({ length: nShards }, (_, k) => readJson(path.join(rdir, `games-${k}.json`))), agg = { self: [0, 0], old: [0, 0], heur: [0, 0] };
    shards.forEach((s) => Object.keys(agg).forEach((k) => { agg[k][0] += s.res[k][0]; agg[k][1] += s.res[k][1]; }));
    const gameErrors = shards.reduce((a, s) => a + s.errors, 0), illegalChoices = shards.reduce((a, s) => a + s.illegal, 0);
    const teamPositions = new Map();
    shards.flatMap((s) => s.rows).forEach((row) => { if (row[7]) teamPositions.set(row[7], (teamPositions.get(row[7]) || 0) + 1); });
    console.log(`  learner (best net, with ${(100 * explorationAt(cfg, r)).toFixed(1)}% exploration moves) scored: ` + Object.keys(agg).map((k) => `${k}: ${agg[k][0] ? (100 * agg[k][1] / agg[k][0]).toFixed(1) + '% in ' + agg[k][0] + ' games' : 'no games'}`).join(', ') + `; self-play positions from ${teamPositions.size} teams; game errors ${gameErrors}, illegal choices ${illegalChoices}, fallbacks ${shards.reduce((a, s) => a + s.fallbacks, 0)}`);
    if (gameErrors || illegalChoices) throw new Error(`refusing to fit after ${gameErrors} game error(s) and ${illegalChoices} illegal choice(s)`);
    // ---- 2. fit
    const candFile = path.join(rdir, 'candidate.json');
    const oldCandidate = fs.existsSync(candFile) ? readJson(candFile) : null;
    const oldFeatures = oldCandidate && oldCandidate.layers && oldCandidate.layers[0] && oldCandidate.layers[0].w && oldCandidate.layers[0].w[0] ? oldCandidate.layers[0].w[0].length : 0;
    const candidateIsCurrent = oldFeatures === nf;
    if (!candidateIsCurrent) {
      if (oldCandidate) console.log(`  replacing stale candidate (feature count ${oldFeatures} -> ${nf})`);
      let rows = shards.flatMap((s) => s.rows);
      for (let q = Math.max(1, r - cfg.replay + 1); q < r; q++) { const d = path.join(cfg.dir, 'r' + q); if (fs.existsSync(d)) fs.readdirSync(d).filter((f) => /^games-\d+\.json$/.test(f)).forEach((f) => rows.push(...readJson(path.join(d, f)).rows)); }
      const before = rows.length;
      rows = rows.filter((x) => x[0].length === nf);
      if (rows.length < before) console.log(`  skipped ${before - rows.length} positions recorded with an older feature set`);
      if (rows.length < cfg.minPositions) throw new Error(`only ${rows.length} positions: play more games (--games) before fitting`);
      console.log(`  fitting on ${rows.length} positions from the last ${Math.min(cfg.replay, r)} round(s) (${cfg.gpu ? 'GPU' : 'CPU'})`);
      if (cfg.gpu) {
        const data = path.join(rdir, 'rows.json'), fitFile = path.join(rdir, 'candidate-fit.json'); writeAtomic(data, JSON.stringify(rows));
        cp.execFileSync(py.cmd, [...py.pre, path.join(__dirname, 'train_gpu.py'), data, fitFile, '--hidden', String(cfg.hidden), '--epochs', String(cfg.epochs), '--batch-size', String(cfg.batchSize), '--patience', String(cfg.patience)], { stdio: 'inherit' });
        writeAtomic(candFile, fs.readFileSync(fitFile, 'utf8')); fs.unlinkSync(fitFile);
      } else { const f = fitNet(rows, { hidden: cfg.hidden, epochs: cfg.epochs, seed: r }); writeAtomic(candFile, JSON.stringify(f.net)); console.log(`  held-out MSE ${f.heldMse.toFixed(3)} (mean baseline ${f.baselineMse.toFixed(3)}), MAE ${f.heldMae.toFixed(3)}, win prediction ${Number.isFinite(f.winAccuracy) ? (100 * f.winAccuracy).toFixed(1) + '%' : 'n/a'}, best epoch ${f.bestEpoch}`); }
    }
    const cand = readJson(candFile), live = fs.existsSync(LIVE) ? readJson(LIVE) : null;
    if (!cand.policy && live && live.policy) writeAtomic(candFile, JSON.stringify(Object.assign(cand, { policy: live.policy }))); // CPU fit: keep the existing policy
    // ---- 3. gate on the held-out teams
    const signature = crypto.createHash('sha256').update(fs.readFileSync(candFile)).digest('hex').slice(0, 12);
    const n = Math.min(cfg.jobs, cfg.gateBlocks), files = Array.from({ length: n }, (_, j) => path.join(rdir, `gate.${signature}.${j}.json`));
    await runChildren({ kind: 'gate', round: r, rdir, nodes: cfg.nodes, tera: cfg.tera, cand: candFile, best: st.best, blocks: cfg.gateBlocks, seed: cfg.seed, deadline, gpu: cfg.gpu, python: py }, n);
    const got = A.mergeStates(files);
    if (got.summary.failedBlocks) throw new Error(`held-out gate had ${got.summary.failedBlocks} failed block(s)`);
    if (got.summary.illegal) throw new Error(`held-out gate recorded ${got.summary.illegal} illegal choice(s)`);
    if (got.blocks < cfg.gateBlocks) stop(`time limit reached in the gate (${got.blocks}/${cfg.gateBlocks} blocks).`);
    const sm = got.summary, promote = shouldPromote(sm, cfg);
    const evidence = sprt(sm);
    console.log(`  gate, candidate vs best on held-out teams: ${A.describe(sm)}; Elo ${sm.elo.toFixed(1)}, p vs 50% = ${sm.p.toFixed(3)}, SPRT ${evidence.decision} (LLR ${evidence.llr.toFixed(3)})`);
    if (promote) {
      st.gen++; const f = path.join(cfg.dir, 'archive', `gen-${st.gen}.json`); writeAtomic(f, fs.readFileSync(candFile, 'utf8')); st.archive.push(f); st.best = f; writeAtomic(path.join(cfg.dir, 'best.json'), fs.readFileSync(candFile, 'utf8'));
      if (cfg.write) { fs.writeFileSync(LIVE, fs.readFileSync(candFile, 'utf8')); console.log(`  PROMOTED to generation ${st.gen}${cfg.write ? ': ' + path.relative(process.cwd(), LIVE) + ' replaced' : ''}`); } else console.log(`  PROMOTED to generation ${st.gen} (weights.json left alone: --no-write)`);
    } else console.log(`  not promoted (needs CI lower end > ${100 * cfg.minLo}% and score >= ${100 * cfg.minScore}%): best stays generation ${st.gen}`);
    st.history.push({ round: r, games: cfg.games, positions: shards.reduce((a, s) => a + s.rows.length, 0), gate: sm, sprt: evidence, promoted: promote, gen: st.gen }); writeAtomic(path.join(rdir, 'result.json'), JSON.stringify(st.history[st.history.length - 1])); st.round = r; save();
  }
  console.log(`done: ${st.round} round(s), best = generation ${st.gen}`);
}

if (require.main === module) { const at = argv.indexOf('--child'); (at >= 0 ? childMain(readJson(argv[at + 1])).then(() => process.exit(0)) : main()).catch((e) => { console.error(e.stack || e.message); process.exit(1); }); }
module.exports = { pickOpponent, shouldPromote, shapedTarget, explorationAt, sprt, teamSchedule };
