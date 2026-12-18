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
 * Replay weights each team's decision rows equally, so longer games do not drown out teams with fewer turns. Everything is checkpointed under --dir (default training/):
 * state.json, archive/, r<N>/ (game shards of 10, candidate.json, gate state, result.json), so a stopped
 * run continues where it stopped. Delete the directory (or pass --fresh) to start over. --no-write keeps weights.json untouched (the best net stays in training/best.json).
 * Defaults are for a PC: --games 400, --gate-blocks 60, --jobs = up to 4 with CUDA (CPU cores - 1 with --cpu), --nodes 60.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os'), crypto = require('crypto');
const root = path.join(__dirname, '..'), LIVE = path.join(root, 'js/sim/ai/hybrid/weights.json'), FROZEN = path.join(root, 'scripts/frozen/v0/ai/hybrid/weights.json');
const argv = process.argv.slice(2), has = (k) => argv.includes('--' + k), opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8')), writeAtomic = (f, text) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f + '.tmp', text); fs.renameSync(f + '.tmp', f); };
const color = (code, text) => process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== 'dumb' ? `\x1b[${code}m${text}\x1b[0m` : text;

function helpText() {
  return `Pokemon Champions Hybrid AI - training guide

Quick starts
  node scripts/train-hybrid.js
      Train with CUDA when a CUDA-enabled PyTorch install is available.
  node scripts/train-hybrid.js --rounds 8 --games 600
      Run a longer training session across all legal teams.
  node scripts/train-hybrid.js --time-limit 900
      Train for about 15 minutes; repeat the same command to resume.
  node scripts/train-hybrid.js --no-write --rounds 3
      Experiment without changing the shipped weights.json.
  node scripts/train-hybrid.js --retest-candidate training\\r10\\candidate.json --gate-blocks 240 --jobs 6 --nodes 60 --seed retest-r10
      Re-test that saved candidate against the current best without fitting or promotion.

Each round: collect battles -> fit value/policy nets -> league-test on reserved team matchups.
Self-play uses the full legal-team pool, so gate teams may have appeared in training battles.
Candidates are promoted only when BOTH the confidence lower bound and score pass
their thresholds. A good loss curve alone does not mean the model got stronger.
--retest-candidate runs an independent saved-candidate vs saved-best test; it never fits or promotes.

Training options (defaults)
  --rounds N             Number of rounds to complete (3).
  --games N              Self-play games per round, balanced across legal teams (400).
  --gate-blocks N        Held-out paired match blocks per round; 4 games per block (60).
  --shadow-blocks N      Fixed-seed benchmark blocks against generation 0 (same as gate blocks).
  --jobs N               Parallel battle workers (up to 4 with CUDA; max(1, CPU cores - 1) with --cpu).
  --nodes N              Search nodes per move during self-play and league tests (60).
  --hidden N             Hidden units in each value/policy network layer (128; CPU: 16).
  --epochs N             Maximum value-net training epochs (60; CPU: 80).
  --batch-size N         CUDA mini-batch size; larger can use more VRAM (4096).
  --patience N           Stop fitting after N stale validation epochs; 0 disables early stop (10).
  --replay N             Recent rounds to combine when fitting (3).
  --mix A,B,C            Opponent mix: current self, archived generations, heuristic (0.75,0.15,0.10); old becomes self if none exist.
  --explore N            Starting fraction of learner decisions delegated to heuristic (0.10).
  --explore-final N      Exploration fraction at the final round (0.02).
  --min-positions N      Minimum recorded decisions required before fitting (300).
  --min-score N          Minimum held-out candidate score for promotion (0.52 = 52%).
  --min-lo N             Minimum 95% confidence lower bound for promotion (0.50 = 50%).
  --min-blocks N         Minimum completed gate blocks before promotion (10).
  --seed TEXT            Reproducible run seed (train1).
  --time-limit SECONDS   Stop near this time limit after a saved shard/block (unlimited).
  --dir PATH             Checkpoints, replay data, archive, and best.json (training).
  --retest-candidate PATH Run a read-only paired league test against the saved best; results go under --dir/retests.
  --tera                 Include teams that require Terastallization to be legal.
  --cpu                  Use CPU fitting (value net only) and CPU search scoring; keep the existing policy net.
  --no-write             Never replace js/sim/ai/hybrid/weights.json.
  --fresh                Delete the selected --dir checkpoint and start that run over.
  --help                 Show this guide.

GPU setup
  python scripts/train_gpu.py --check
  Set PYTHON to the desired Python executable if it is not on PATH. The trainer
  checks CUDA before collecting games and uses the GPU for fitting and batched
  neural search scoring. --cpu is a slower diagnostic mode, not a GPU fallback.

More detail: docs/hybrid-training.md
`;
}

function printBanner(cfg, py, generation, round) {
  const rule = color('36;1', '+--------------------------------------------------------------+');
  console.log('\n' + rule);
  console.log(color('36;1', '|          POKEMON CHAMPIONS - HYBRID TRAINING CAMP            |'));
  console.log(rule);
  console.log(`| Progress   Round ${round}/${cfg.rounds} | best generation ${generation} | ${cfg.jobs} battle worker(s)`);
  console.log(`| Hardware   ${cfg.gpu ? py.info.replace(/^\[CUDA\] Using /, '') + ' (CUDA fit + search)' : 'CPU mode (fit + search)'}`);
  console.log(`| Schedule   ${cfg.games} games/round | ${cfg.gateBlocks} league blocks | replay ${cfg.replay} round(s)`);
  console.log(`| Checkpoint ${cfg.dir}`);
  console.log(color('90', '| Tip        Rerun this command to resume from saved shards/blocks.'));
  console.log(rule);
}

function printStage(number, title, detail, total = 4) {
  console.log(`\n${color('1;36', `[ ${number}/${total} ${title} ]`)} ${detail}`);
}

async function retestCandidate(A, cfg, st, candidateFile, featureCount, py) {
  candidateFile = path.resolve(candidateFile);
  if (!fs.existsSync(candidateFile)) throw new Error(`candidate file not found: ${candidateFile}`);
  if (!st.best || !fs.existsSync(st.best)) throw new Error('training checkpoint has no saved best network to compare against');
  const candidate = readJson(candidateFile), candidateFeatures = candidate.layers && candidate.layers[0] && candidate.layers[0].w && candidate.layers[0].w[0] && candidate.layers[0].w[0].length;
  if (candidateFeatures !== featureCount) throw new Error(`candidate has ${candidateFeatures || 0} features; this trainer expects ${featureCount}`);
  const candidateHash = crypto.createHash('sha256').update(fs.readFileSync(candidateFile)).digest('hex').slice(0, 12);
  const bestHash = crypto.createHash('sha256').update(fs.readFileSync(st.best)).digest('hex').slice(0, 12);
  const runHash = crypto.createHash('sha256').update(JSON.stringify({ candidateHash, bestHash, seed: cfg.seed, blocks: cfg.gateBlocks, jobs: cfg.jobs, nodes: cfg.nodes, tera: cfg.tera, gpu: cfg.gpu })).digest('hex').slice(0, 12);
  const rdir = path.join(cfg.dir, 'retests', `r${st.round}-${runHash}`);
  fs.mkdirSync(rdir, { recursive: true });
  const jobs = Math.min(cfg.jobs, cfg.gateBlocks), files = Array.from({ length: jobs }, (_, j) => path.join(rdir, `gate.${candidateHash}.${j}.json`));
  console.log(`\n${color('1;36', 'CANDIDATE RETEST')} | CUDA ${cfg.gpu ? py.info.replace(/^\[CUDA\] Using /, '') : 'off'} | seed ${cfg.seed}`);
  console.log(`  Candidate: ${candidateFile}`);
  console.log(`  Baseline: generation ${st.gen} (${st.best})`);
  console.log(`  Plan: ${cfg.gateBlocks} paired blocks (${cfg.gateBlocks * 4} games) | ${cfg.nodes} nodes/move | ${jobs} worker(s)`);
  printStage(1, 'PAIRED LEAGUE TEST', `Retesting saved weights only; this mode never fits or promotes a model.`, 1);
  await runChildren({ kind: 'gate', round: 'retest', rdir, nodes: cfg.nodes, tera: cfg.tera, cand: candidateFile, best: st.best, blocks: cfg.gateBlocks, seed: cfg.seed, deadline: cfg.timeLimit ? Date.now() + cfg.timeLimit * 1000 : 0, gpu: cfg.gpu, python: py }, jobs);
  const got = A.mergeStates(files), sm = got.summary, evidence = sprt(sm);
  if (sm.failedBlocks) throw new Error(`retest had ${sm.failedBlocks} failed block(s)`);
  if (sm.illegal) throw new Error(`retest recorded ${sm.illegal} illegal choice(s)`);
  if (sm.fallbacks) throw new Error(`retest recorded ${sm.fallbacks} fallback(s)`);
  writeAtomic(path.join(rdir, 'result.json'), JSON.stringify({ candidate: candidateFile, best: st.best, seed: cfg.seed, requestedBlocks: cfg.gateBlocks, ...sm, sprt: evidence }));
  console.log(`\n  League score: ${A.pc(sm.score)} | 95% CI ${A.pc(sm.lo)} to ${A.pc(sm.hi)} | ${sm.games} games in ${sm.blocks} blocks`);
  console.log(`  Match record: ${sm.W}-${sm.L}-${sm.T} | illegal ${sm.illegal} | fallbacks ${sm.fallbacks}`);
  console.log(`  Strength check: Elo ${sm.elo.toFixed(1)} | p vs 50% ${Number.isFinite(sm.p) ? sm.p.toFixed(3) : 'n/a'} | SPRT ${evidence.decision} (LLR ${evidence.llr.toFixed(3)})`);
  if (got.blocks < cfg.gateBlocks) console.log(`\n  Retest incomplete (${got.blocks}/${cfg.gateBlocks} blocks). Re-run the same command to resume.`);
  else if (shouldPromote(sm, cfg)) console.log('\n  Candidate passes the configured score/CI/block thresholds. No promotion was made; regular training remains unchanged.');
  else console.log(`\n  Candidate does not yet pass the configured thresholds (score >= ${(100 * cfg.minScore).toFixed(0)}%, CI lower bound > ${(100 * cfg.minLo).toFixed(0)}%, blocks >= ${cfg.minBlocks}).`);
  console.log(`  Retest files: ${rdir}`);
}

/** Which opponent game i is played against: 'self' | 'old' | 'heur', by the mix fractions (deterministic in the seed). Without an older version, 'old' becomes 'self'. */
function pickOpponent(hash, seed, i, mix, haveOld) {
  const u = (hash(seed + ':opp:' + i) % 10000) / 10000, tot = mix[0] + mix[1] + mix[2], a = mix[0] / tot, b = a + mix[1] / tot;
  const k = u < a ? 'self' : u < b ? 'old' : 'heur'; return k === 'old' && !haveOld ? 'self' : k;
}
/** The promotion rule: the candidate must CLEARLY win on the held-out teams. */
function shouldPromote(sm, cfg) { return !!sm && sm.blocks >= (cfg.minBlocks || 10) && sm.lo > cfg.minLo && sm.score >= cfg.minScore; }
function betterShadow(sm, previous) {
  return !!sm && Number.isFinite(sm.elo) && !sm.failedBlocks && !sm.illegal && !sm.fallbacks && (!previous || sm.elo > previous.elo);
}
function outcomeTarget(outcome) {
  return Math.max(-1, Math.min(1, outcome));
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
  const reportProgress = (progress) => new Promise((resolve, reject) => {
    if (!process.send) return resolve();
    process.send(Object.assign({ type: 'training-progress', stage: job.kind, worker: job.j }, progress), (error) => error ? reject(error) : resolve());
  });
  const gpu = job.gpu ? A.createGpuScorer(job.python) : null, aiOpts = { nodes: job.nodes, mode: 'search', scoreBatch: gpu && gpu.scoreBatch };
  try {
    if (job.kind === 'gate') {
      const cand = A.agentOf(await A.loadAI('current', Object.assign({}, aiOpts, { weights: job.cand })), 'hybrid'), best = A.agentOf(await A.loadAI('current', Object.assign({}, aiOpts, { weights: job.best })), 'hybrid');
      const signature = crypto.createHash('sha256').update(fs.readFileSync(job.cand)).digest('hex').slice(0, 12);
      const stateFile = path.join(job.rdir, `gate.${signature}.${job.j}.json`), total = Array.from({ length: job.blocks }, (_, b) => b).filter((b) => b % job.n === job.j).length;
      const previous = fs.existsSync(stateFile) ? readJson(stateFile).done : {}, completed = Object.keys(previous).filter((b) => Number(b) % job.n === job.j);
      const gateStats = completed.reduce((a, b) => {
        const row = previous[b]; a.wins += row.score > 0.5 ? 1 : 0; a.losses += row.score < 0.5 ? 1 : 0; a.ties += row.score === 0.5 ? 1 : 0; a.errors += row.error ? 1 : 0;
        a.illegal += row.illegal || 0; a.fallbacks += row.fallbacks || 0; return a;
      }, { wins: 0, losses: 0, ties: 0, errors: 0, illegal: 0, fallbacks: 0 });
      let completedCount = completed.length;
      await reportProgress(Object.assign({ completed: completedCount, total }, gateStats));
      await A.runMatch({ S, pool: split.held, A: cand, B: best, blocks: job.blocks, tera: job.tera, seed: job.seed + ':gate:' + job.round, stateFile, shard: [job.j, job.n], deadline,
        onBlock: async (_b, result) => {
          if (result.score != null && result.score > 0.5) gateStats.wins++;
          else if (result.score != null && result.score < 0.5) gateStats.losses++;
          else if (result.score === 0.5) gateStats.ties++;
          else gateStats.errors++;
          gateStats.illegal += result.illegal || 0; gateStats.fallbacks += result.fallbacks || 0;
          await reportProgress(Object.assign({ completed: ++completedCount, total }, gateStats));
        } });
      return;
    }
    const pool = split.all, schedule = teamSchedule(A.hash, pool, job.games, job.seed + ':teams'), learnerInst = await A.loadAI('current', Object.assign({}, aiOpts, { weights: job.best })), heur = A.agentOf(learnerInst, 'heuristic');
    const learner = { kind: 'hybrid', inst: learnerInst, label: 'learner', choose: (bt, side, rand) => (job.explore > 0 && rand(1000) < job.explore * 1000 ? learnerInst.Heur.choose(bt, side, rand) : learnerInst.G.Sim.HybridAI.choose(bt, side, rand)) };
    const olds = new Map(), oldAgent = async (f) => { if (!olds.has(f)) olds.set(f, A.agentOf(await A.loadAI('current', Object.assign({}, aiOpts, { weights: f })), 'hybrid')); return olds.get(f); };
    const totalGames = job.shards.reduce((sum, k) => sum + Math.max(0, Math.min(job.perShard, job.games - k * job.perShard)), 0);
    const progress = { completed: 0, total: totalGames, rows: 0, wins: 0, losses: 0, ties: 0, errors: 0, illegal: 0, fallbacks: 0 };
    const progressEvery = Math.max(1, Math.ceil(totalGames / 80));
    for (const k of job.shards) {
      const file = path.join(job.rdir, `games-${k}.json`);
      if (fs.existsSync(file)) {
        const cached = readJson(file);
        progress.completed += Math.max(0, Math.min(job.perShard, job.games - k * job.perShard));
        progress.rows += cached.rows.length; progress.errors += cached.errors; progress.illegal += cached.illegal; progress.fallbacks += cached.fallbacks;
        if (progress.completed % progressEvery === 0 || progress.completed === progress.total) {
          await reportProgress(Object.assign({}, progress, { current: `resumed shard ${k + 1}` }));
        }
        continue;
      }
      if (over()) break;
      const rows = [], res = { self: [0, 0], old: [0, 0], heur: [0, 0] }; let errors = 0, illegal = 0, fallbacks = 0;
      for (let g = 0; g < job.perShard; g++) {
        const i = k * job.perShard + g; if (i >= job.games) break;
        const kind = pickOpponent(A.hash, job.seed + ':' + job.round, i, job.mix, job.olds.length > 0), key = job.seed + ':r' + job.round + ':g' + i;
        const opp = kind === 'self' ? learner : kind === 'heur' ? heur : await oldAgent(job.olds[A.hash(key + ':old') % job.olds.length]);
        const [t0, t1] = schedule[i], lSide = i % 2;
        try {
          const r = await A.playGame(S, { seed: key, pair: [t0, t1], agents: lSide === 0 ? [learner, opp] : [opp, learner], record: true, tera: job.tera });
          illegal += r.illegal; fallbacks += r.fallbacks;
          progress.illegal += r.illegal; progress.fallbacks += r.fallbacks; progress.rows += r.rows[0].length + r.rows[1].length;
          if (r.winner === 'tie') progress.ties++;
          else if (r.winner === lSide) progress.wins++;
          else progress.losses++;
          [0, 1].forEach((side) => r.rows[side].forEach((x) => {
            const outcome = r.winner === 'tie' ? 0 : r.winner === side ? 1 : -1;
            rows.push([x.x, outcomeTarget(outcome), x.acts, x.pi, x.chosen, x.mask, outcome, [t0, t1][side].name, kind]);
          }));
          res[kind][0]++; res[kind][1] += r.winner === 'tie' ? 0.5 : r.winner === lSide ? 1 : 0;
        } catch (e) { errors++; progress.errors++; }
        progress.completed++;
        if (progress.completed % progressEvery === 0 || progress.completed === progress.total) {
          await reportProgress(Object.assign({}, progress, { current: `${kind}: ${t0.name} vs ${t1.name}` }));
        }
      }
      writeAtomic(file, JSON.stringify({ k, rows, res, errors, illegal, fallbacks }));
    }
  } finally { if (gpu) await gpu.close(); }
}

async function runChildren(base, n) {
  const expected = base.kind === 'collect'
    ? base.shards.reduce((sum, k) => sum + Math.max(0, Math.min(base.perShard, base.games - k * base.perShard)), 0)
    : base.blocks;
  const workerProgress = Array.from({ length: n }, (_, j) => ({
    completed: 0,
    total: base.kind === 'collect'
      ? (base.shards || []).filter((_, i) => i % n === j).reduce((sum, k) => sum + Math.max(0, Math.min(base.perShard, base.games - k * base.perShard)), 0)
      : Array.from({ length: base.blocks }, (_, b) => b).filter((b) => b % n === j).length,
    rows: 0, wins: 0, losses: 0, ties: 0, errors: 0, illegal: 0, fallbacks: 0
  }));
  const started = Date.now(), tty = !!process.stdout.isTTY, label = base.kind === 'collect' ? 'BATTLE DATA' : 'LEAGUE TEST';
  let lastBucket = -1, lastPaint = 0, lastRenderedCompleted = -1, spinner = 0;
  const duration = (seconds) => {
    const s = Math.max(0, Math.round(seconds));
    return s >= 3600 ? `${Math.floor(s / 3600)}h${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}m`
      : s >= 60 ? `${Math.floor(s / 60)}m${String(s % 60).padStart(2, '0')}s` : `${s}s`;
  };
  const render = (force) => {
    const completed = workerProgress.reduce((sum, p) => sum + p.completed, 0), total = Math.max(expected, 1), percent = Math.min(100, Math.floor(completed / total * 100));
    const bucket = Math.floor(percent / 5), now = Date.now();
    if (!force && (tty ? now - lastPaint < 120 : bucket === lastBucket)) return;
    lastBucket = bucket; lastPaint = now;
    const rows = workerProgress.reduce((sum, p) => sum + p.rows, 0), errors = workerProgress.reduce((sum, p) => sum + p.errors, 0);
    const illegal = workerProgress.reduce((sum, p) => sum + p.illegal, 0), fallbacks = workerProgress.reduce((sum, p) => sum + p.fallbacks, 0);
    const wins = workerProgress.reduce((sum, p) => sum + p.wins, 0), losses = workerProgress.reduce((sum, p) => sum + p.losses, 0), ties = workerProgress.reduce((sum, p) => sum + p.ties, 0);
    const elapsed = (now - started) / 1000, rate = completed / Math.max(elapsed, 0.001), eta = rate > 0 ? duration((total - completed) / rate) : 'calculating';
    const width = 24, filled = Math.round(width * percent / 100), bar = '='.repeat(filled) + (filled < width ? '>' + ' '.repeat(width - filled - 1) : '');
    const unit = base.kind === 'collect' ? 'battles' : 'blocks', outcome = base.kind === 'collect' ? `record ${wins}-${losses}-${ties} | ${rows} decisions` : `record ${wins}-${losses}-${ties}`;
    const current = workerProgress.map((p) => p.current).filter(Boolean).slice(-1)[0], where = current ? ` | ${current}` : '';
    if (force && completed === expected && completed === lastRenderedCompleted) return;
    const line = `${color('1;36', `[${label}]`)} ${tty ? '|/-\\'[spinner++ % 4] + ' ' : ''}${color('32;1', `[${bar}]`)} ${color('1;37', `${String(percent).padStart(3)}%`)} | ${completed}/${total} ${unit} | ${rate.toFixed(1)} ${unit}/s | ETA ${color('33', eta)} | ${outcome} | errors ${errors}, illegal ${illegal}, fallbacks ${fallbacks}${where}`;
    lastRenderedCompleted = completed;
    if (tty) process.stdout.write('\r\x1b[2K' + line);
    else process.stdout.write(line + '\n');
  };
  render(true);
  const tasks = Array.from({ length: n }, (_, j) => new Promise((resolve, reject) => {
    const f = path.join(os.tmpdir(), `train-job-${process.pid}-${base.kind}-${j}.json`); fs.writeFileSync(f, JSON.stringify(Object.assign({}, base, { j, n, shards: base.shards ? base.shards.filter((_, i) => i % n === j) : undefined })));
    const kid = cp.fork(__filename, ['--child', f]);
    kid.on('message', (message) => {
      if (!message || message.type !== 'training-progress' || message.worker !== j) return;
      workerProgress[j] = Object.assign(workerProgress[j], message); render(false);
    });
    kid.on('error', (error) => { fs.unlink(f, () => {}); reject(error); });
    kid.on('exit', (code) => { fs.unlink(f, () => {}); code === 0 ? resolve() : reject(new Error(`a ${base.kind} process exited with code ${code}`)); });
  }));
  try { await Promise.all(tasks); } finally { render(true); if (tty) process.stdout.write('\n'); }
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
    replay: +opt('replay', 3), mix: opt('mix', '0.75,0.15,0.10').split(',').map(Number), explore: +opt('explore', 0.1), exploreFinal: +opt('explore-final', 0.02), gateBlocks: +opt('gate-blocks', 60), shadowBlocks: +opt('shadow-blocks', opt('gate-blocks', 60)), minScore: +opt('min-score', 0.52), minLo: +opt('min-lo', 0.5), minBlocks: +opt('min-blocks', 10),
    seed: opt('seed', 'train1'), minPositions: +opt('min-positions', 300), dir: path.resolve(opt('dir', 'training')), timeLimit: +opt('time-limit', 0), gpu: !has('cpu'), write: !has('no-write') };
  const retestPath = opt('retest-candidate', null);
  if (!Number.isInteger(cfg.shadowBlocks) || cfg.shadowBlocks < 1) throw new Error('--shadow-blocks must be a positive integer');
  const py = cfg.gpu ? findGpuPython() : null; // checked BEFORE collecting games, so a broken GPU setup costs seconds, not a whole round
  if (cfg.gpu && !py) throw new Error('No Python with a CUDA build of PyTorch found. Check: python scripts/train_gpu.py --check\nSet PYTHON=<path to python.exe> if it is elsewhere, or pass --cpu to fit on the CPU on purpose.');
  if (retestPath && has('fresh')) throw new Error('--fresh cannot be combined with --retest-candidate; retests preserve the training checkpoint.');
  if (has('fresh')) fs.rmSync(cfg.dir, { recursive: true, force: true });
  const deadline = cfg.timeLimit ? Date.now() + cfg.timeLimit * 1000 : 0, stateFile = path.join(cfg.dir, 'state.json'), stop = (why) => { console.log(why + '\nRun the same command again to continue.'); process.exit(0); };
  if (retestPath && !fs.existsSync(stateFile)) throw new Error(`no training checkpoint found at ${stateFile}; --retest-candidate needs the existing --dir state.`);
  let st;
  if (fs.existsSync(stateFile)) st = readJson(stateFile);
  else { // start: the net that ships now is the best; the frozen v0 net is the first "older version"
    st = { round: 0, gen: 0, best: null, archive: [], history: [] };
    if (fs.existsSync(LIVE)) { st.best = path.join(cfg.dir, 'archive', 'gen-0.json'); writeAtomic(st.best, fs.readFileSync(LIVE, 'utf8')); st.archive.push(st.best); }
    if (fs.existsSync(FROZEN)) { const f = path.join(cfg.dir, 'archive', 'v0.json'); writeAtomic(f, fs.readFileSync(FROZEN, 'utf8')); st.archive.push(f); }
    writeAtomic(stateFile, JSON.stringify(st));
  }
  const save = () => writeAtomic(stateFile, JSON.stringify(st)), same = (a, b) => !!a && !!b && fs.readFileSync(a, 'utf8') === fs.readFileSync(b, 'utf8');
  if (retestPath) return retestCandidate(A, cfg, st, retestPath, nf, py);
  printBanner(cfg, py, st.gen, Math.min(cfg.rounds, st.round + 1));
  console.log(`\n${color('1;33', 'Current checkpoint:')} round ${st.round}/${cfg.rounds} complete; search budget ${cfg.nodes} nodes/move.`);
  while (st.round < cfg.rounds) {
    const r = st.round + 1, rdir = path.join(cfg.dir, 'r' + r); fs.mkdirSync(rdir, { recursive: true });
    // ---- 1. collect
    const nShards = Math.ceil(cfg.games / cfg.perShard), pending = Array.from({ length: nShards }, (_, k) => k).filter((k) => {
      const file = path.join(rdir, `games-${k}.json`);
      return !fs.existsSync(file) || readJson(file).rows.some((row) => row[0].length !== nf);
    });
    if (pending.length) {
      const olds = st.archive.filter((f) => !same(f, st.best));
      printStage(1, 'BATTLE DATA', `Collect ${cfg.games} self-play games across every legal team; ${olds.length} archived model(s) in the league.`);
      console.log(`  Opponents: ${(100 * cfg.mix[0]).toFixed(0)}% self | ${(100 * cfg.mix[1]).toFixed(0)}% archive | ${(100 * cfg.mix[2]).toFixed(0)}% heuristic. ${pending.length}/${nShards} data shards remain.`);
      const explore = explorationAt(cfg, r);
      await runChildren({ kind: 'collect', round: r, rdir, nodes: cfg.nodes, tera: cfg.tera, best: st.best, olds, mix: cfg.mix, explore, games: cfg.games, perShard: cfg.perShard, seed: cfg.seed, shards: pending, deadline, gpu: cfg.gpu, python: py }, Math.min(cfg.jobs, pending.length));
      if (Array.from({ length: nShards }, (_, k) => k).some((k) => !fs.existsSync(path.join(rdir, `games-${k}.json`)))) stop('time limit reached while collecting games.');
    }
    const shards = Array.from({ length: nShards }, (_, k) => readJson(path.join(rdir, `games-${k}.json`))), agg = { self: [0, 0], old: [0, 0], heur: [0, 0] };
    shards.forEach((s) => Object.keys(agg).forEach((k) => { agg[k][0] += s.res[k][0]; agg[k][1] += s.res[k][1]; }));
    const gameErrors = shards.reduce((a, s) => a + s.errors, 0), illegalChoices = shards.reduce((a, s) => a + s.illegal, 0), collectionFallbacks = shards.reduce((a, s) => a + s.fallbacks, 0);
    const teamPositions = new Map();
    shards.flatMap((s) => s.rows).forEach((row) => { if (row[7]) teamPositions.set(row[7], (teamPositions.get(row[7]) || 0) + 1); });
    const records = Object.keys(agg).map((k) => `${k} ${agg[k][0] ? (100 * agg[k][1] / agg[k][0]).toFixed(1) + '% (' + agg[k][0] + ')' : 'n/a'}`).join(' | ');
    console.log(`\n  ${color('1;32', 'Battle recap:')} ${records}`);
    console.log(`  ${color('1;32', 'Learning signal:')} ${teamPositions.size} teams | ${(100 * explorationAt(cfg, r)).toFixed(1)}% exploration | ${shards.reduce((a, s) => a + s.rows.length, 0)} decision records`);
    console.log(`  ${gameErrors || illegalChoices || collectionFallbacks ? color('1;31', 'Integrity warning:') : color('1;32', 'Integrity check:')} ${gameErrors} errors | ${illegalChoices} illegal choices | ${collectionFallbacks} fallbacks`);
    if (gameErrors || illegalChoices || collectionFallbacks) throw new Error(`refusing to fit after ${gameErrors} game error(s), ${illegalChoices} illegal choice(s), and ${collectionFallbacks} fallback(s)`);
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
      // Existing replay shards also store the terminal result at index 6.
      // Use it for older records collected with shaped value targets.
      rows = rows.map((x) => {
        const row = Number.isFinite(x[6]) ? [x[0], outcomeTarget(x[6]), ...x.slice(2)] : x.slice();
        // Older policy records included the generator score at these offsets.
        if (Array.isArray(row[2])) row[2] = row[2].map((a) => {
          const v = a.slice(); if (v.length === 30) { v[13] = 0; v[28] = 0; } return v;
        });
        return row;
      });
      if (rows.length < before) console.log(`  skipped ${before - rows.length} positions recorded with an older feature set`);
      if (rows.length < cfg.minPositions) throw new Error(`only ${rows.length} positions: play more games (--games) before fitting`);
      printStage(2, cfg.gpu ? 'GPU TRAINING' : 'MODEL FIT', `Fit ${rows.length} positions from the last ${Math.min(cfg.replay, r)} round(s) on ${cfg.gpu ? 'CUDA' : 'CPU'}; early-stop patience ${cfg.patience}.`);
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
    printStage(3, 'LEAGUE TEST', `Candidate vs current best on held-out teams; promotion needs >= ${(100 * cfg.minScore).toFixed(0)}% score and > ${(100 * cfg.minLo).toFixed(0)}% confidence floor.`);
    await runChildren({ kind: 'gate', round: r, rdir, nodes: cfg.nodes, tera: cfg.tera, cand: candFile, best: st.best, blocks: cfg.gateBlocks, seed: cfg.seed, deadline, gpu: cfg.gpu, python: py }, n);
    const got = A.mergeStates(files);
    if (got.summary.failedBlocks) throw new Error(`held-out gate had ${got.summary.failedBlocks} failed block(s)`);
    if (got.summary.illegal) throw new Error(`held-out gate recorded ${got.summary.illegal} illegal choice(s)`);
    if (got.summary.fallbacks) throw new Error(`held-out gate recorded ${got.summary.fallbacks} fallback(s)`);
    if (got.blocks < cfg.gateBlocks) stop(`time limit reached in the gate (${got.blocks}/${cfg.gateBlocks} blocks).`);
    const sm = got.summary, promote = shouldPromote(sm, cfg);
    const evidence = sprt(sm);
    console.log(`  League score: ${A.pc(sm.score)} | 95% CI ${A.pc(sm.lo)} to ${A.pc(sm.hi)} | ${sm.games} games in ${sm.blocks} blocks`);
    console.log(`  Match record: ${sm.W}-${sm.L}-${sm.T} | illegal ${sm.illegal} | fallbacks ${sm.fallbacks}`);
    console.log(`  Strength check: Elo ${sm.elo.toFixed(1)} | p vs 50% ${Number.isFinite(sm.p) ? sm.p.toFixed(3) : 'n/a'} | SPRT ${evidence.decision} (LLR ${evidence.llr.toFixed(3)})`);
    // Compare every candidate against the same initial model, seed and compute budget.
    // This independent benchmark never changes the promotion baseline.
    const reference = path.join(cfg.dir, 'archive', 'gen-0.json');
    const inputs = ['assets/best_teams.json', 'assets/builds.json', 'js/sim/ai/hybrid/pool-priors.json', 'js/sim/ai/hybrid/usage.json', 'js/sim/ai/hybrid/searchWorker.js', 'js/sim/ai/hybrid/beliefTracker.js', 'js/sim/ai/hybrid/hybrid.js', 'js/sim/engine.js'];
    const inputHash = crypto.createHash('sha256'); inputs.forEach((f) => inputHash.update(fs.readFileSync(path.join(root, f))));
    const shadowConfig = { seed: cfg.seed, blocks: cfg.shadowBlocks, nodes: cfg.nodes, tera: cfg.tera, inputsHash: inputHash.digest('hex'),
      referenceHash: crypto.createHash('sha256').update(fs.readFileSync(reference)).digest('hex') };
    const benchmark = crypto.createHash('sha256').update(JSON.stringify(shadowConfig)).digest('hex').slice(0, 12);
    const shadowDir = path.join(cfg.dir, 'shadow', benchmark, 'r' + r); fs.mkdirSync(shadowDir, { recursive: true });
    const sn = Math.min(cfg.jobs, cfg.shadowBlocks), shadowFiles = Array.from({ length: sn }, (_, j) => path.join(shadowDir, `gate.${signature}.${j}.json`));
    printStage(4, 'SHADOW BENCHMARK', 'Fixed-seed candidate comparison against generation 0.');
    await runChildren({ kind: 'gate', round: 'shadow', rdir: shadowDir, nodes: cfg.nodes, tera: cfg.tera, cand: candFile, best: reference, blocks: cfg.shadowBlocks, seed: cfg.seed + ':shadow', deadline, gpu: cfg.gpu, python: py }, sn);
    const shadow = A.mergeStates(shadowFiles);
    if (shadow.summary.failedBlocks || shadow.summary.illegal || shadow.summary.fallbacks) throw new Error('shadow benchmark failed integrity checks');
    if (shadow.blocks < cfg.shadowBlocks) stop(`time limit reached in shadow benchmark (${shadow.blocks}/${cfg.shadowBlocks} blocks).`);
    const shadowFile = path.join(cfg.dir, 'shadow', benchmark, 'best.json'), shadowMeta = path.join(cfg.dir, 'shadow', benchmark, 'best.json.meta');
    const previousShadow = fs.existsSync(shadowMeta) ? readJson(shadowMeta) : null;
    if (betterShadow(shadow.summary, previousShadow && previousShadow.score)) {
      writeAtomic(shadowFile, fs.readFileSync(candFile, 'utf8'));
      writeAtomic(shadowMeta, JSON.stringify({ round: r, score: shadow.summary, config: shadowConfig, candidate: candFile }));
    }
    console.log(`  Shadow Elo ${shadow.summary.elo.toFixed(1)} | best checkpoint ${shadowFile}`);
    if (promote) {
      st.gen++; const f = path.join(cfg.dir, 'archive', `gen-${st.gen}.json`); writeAtomic(f, fs.readFileSync(candFile, 'utf8')); st.archive.push(f); st.best = f; writeAtomic(path.join(cfg.dir, 'best.json'), fs.readFileSync(candFile, 'utf8'));
      if (cfg.write) { fs.writeFileSync(LIVE, fs.readFileSync(candFile, 'utf8')); console.log(`\n${color('1;32', `WIN: generation ${st.gen} promoted!`)} Updated ${path.relative(process.cwd(), LIVE)}.`); } else console.log(`\n${color('1;32', `WIN: generation ${st.gen} promoted!`)} Best saved in ${path.join(cfg.dir, 'best.json')} (--no-write kept shipped weights safe).`);
    } else console.log(`\n${color('1;33', 'No promotion this round.')} Generation ${st.gen} remains best; the candidate and gate evidence are saved for review.`);
    st.history.push({ round: r, games: cfg.games, positions: shards.reduce((a, s) => a + s.rows.length, 0), gate: sm, shadow: shadow.summary, shadowFile, sprt: evidence, promoted: promote, gen: st.gen }); writeAtomic(path.join(rdir, 'result.json'), JSON.stringify(st.history[st.history.length - 1])); st.round = r; save();
  }
  console.log(`\n${color('1;36', `TRAINING CAMP COMPLETE`)} ${st.round} round(s) finished | best generation ${st.gen} | run details: ${cfg.dir}`);
}

if (require.main === module) {
  const at = argv.indexOf('--child');
  if (at < 0 && (has('help') || has('h'))) console.log(helpText());
  else (at >= 0 ? childMain(readJson(argv[at + 1])).then(() => process.exit(0)) : main()).catch((e) => { console.error(e.stack || e.message); process.exit(1); });
}
module.exports = { pickOpponent, shouldPromote, betterShadow, outcomeTarget, explorationAt, sprt, teamSchedule, helpText };
