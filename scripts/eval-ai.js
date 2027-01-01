/* Evaluation harness for the Hybrid and Heuristic AIs: fixed team pool, paired seeds, sides swapped, win rate with a confidence interval,
 * per-Pokemon stats and an ablation switch for every AI feature. Needs assets/ (builds.json, best_teams.json, pokemon.json, ...) like train-hybrid.js.
 *
 *   node scripts/eval-ai.js                              hybrid vs heuristic, 40 blocks (160 games)
 *   node scripts/eval-ai.js --blocks 100 --jobs 6        more games, 6 processes
 *   node scripts/eval-ai.js --ablate                     full hybrid and hybrid minus each feature, all vs the (full) heuristic, same blocks, paired deltas
 *   node scripts/eval-ai.js --ablate heuristic           heuristic minus each feature vs the full heuristic
 *   node scripts/eval-ai.js --a hybrid:counterLead=off --b hybrid     any two agents; flags: weather, support, counterLead, usage (on/off)
 *   node scripts/eval-ai.js --team "Rain Team"           also print the per-Pokemon table of that team (substring match; or --per-mon for the whole pool)
 *
 * Options: --blocks N (40)  --seed S (eval1)  --ms N (Hybrid think time per move, 30)  --jobs N (CPUs - 1)  --pool "name,name" (default: every legal team in best_teams.json Doubles)
 *          --out file.json (default eval-results.json, "none" to skip)  --usage file / --weights file (override hybrid/usage.json, weights.json)
 *
 * DESIGN
 *   A block = one unordered team pair {X, Y} + one seed, played 4 times: A brings X on side 0, A brings X on side 1, A brings Y on side 0, A brings Y on side 1
 *   (B always has the other team). Team strength and seat bias cancel inside a block, so the unit of analysis is the block score (mean of its 4 results,
 *   win = 1, tie = 0.5) and the CI is a t-interval over blocks. Ablation arms run the same blocks, so "full minus ablated" is a paired difference.
 *   The Hybrid search is wall-clock limited (--ms), so a re-run is statistically but not bit-for-bit reproducible; use the same --ms and an idle machine.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), os = require('os');
const stats = require('./lib/ab-stats.js');
const root = path.join(__dirname, '..'), dir = path.join(root, 'js/sim/ai/hybrid');
const argv = process.argv.slice(2), has = (k) => argv.includes('--' + k);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const FLAGS = ['weather', 'support', 'counterLead', 'usage'];

/** 'hybrid' | 'heuristic' | 'hybrid:weather=off,support=off' -> { kind, flags, label } */
function parseAgent(spec) {
  const [kind, rest] = String(spec).split(':'); if (!/^(hybrid|heuristic)$/.test(kind)) throw new Error('unknown agent "' + spec + '" (hybrid | heuristic)');
  const flags = {}; (rest ? rest.split(',') : []).forEach((kv) => { const [k, v] = kv.split('='); if (!FLAGS.includes(k)) throw new Error('unknown flag "' + k + '" (' + FLAGS.join(', ') + ')'); flags[k] = !/^(off|0|false|no)$/i.test(v || 'on'); });
  const off = FLAGS.filter((f) => flags[f] === false);
  return { kind, flags, label: kind + (off.length ? ' -' + off.join(' -') : '') };
}

// ====================================================================== child: plays blocks
async function child() {
  const task = JSON.parse(fs.readFileSync(opt('task'), 'utf8'));
  const { loadSim } = require('../tests/sim/helpers.js'), S = loadSim(), W = require(path.join(dir, 'searchWorker.js'));
  globalThis.Sim = { HeuristicAI: S.HeuristicAI };
  globalThis.HYBRID_MS = task.ms;
  globalThis.document = { currentScript: { src: 'file:///hybrid/hybrid.js' } };
  const over = { 'usage.json': task.usage, 'weights.json': task.weights };
  globalThis.fetch = async (u) => ({ json: async () => { const b = path.basename(u.pathname); return JSON.parse(fs.readFileSync(over[b] || path.join(dir, b), 'utf8')); } });
  globalThis.Worker = class { postMessage(d) { W.setNet(d.net || null); this.onmessage({ data: { id: d.id, result: W.run(d) } }); } };
  ['usage.js', 'beliefTracker.js', 'hybrid.js'].forEach((f) => require(path.join(dir, f)));
  await new Promise((r) => setTimeout(r, 150)); // priors / usage / weights load

  const L = (f) => JSON.parse(fs.readFileSync(path.join(root, 'assets', f + '.json'), 'utf8'));
  const builds = new Map(L('builds').map((b) => [String(b.id), b]));
  const D = require('../js/sim/data.js');
  let teams = Object.entries(L('best_teams').Doubles).map(([name, raw]) => {
    const p = new S.PRNG('pool:' + name); // a pool of more than 6 always gives the same 6 here
    const ids = D.drawTeam(D.teamEntry(raw), { rand: (n) => p.int(n), info: (id) => { const b = builds.get(id); const s = b && S.Team.buildStatus(S.data, b, { tera: false }); const sp = s && s.legal && S.data.species(s.slot.species); return sp ? { species: 'n' + sp.id, item: D.norm(s.slot.item) } : null; } });
    const got = ids.map((id) => builds.has(id) && S.Team.buildStatus(S.data, builds.get(id), { tera: false }));
    return got.every((g) => g && g.legal) ? { name, slots: got.map((g) => g.slot) } : null;
  }).filter(Boolean);
  if (task.pool) { const want = task.pool.map((s) => s.toLowerCase()); teams = teams.filter((t) => want.some((w) => t.name.toLowerCase().includes(w))); }
  if (teams.length < 2) throw new Error('need at least 2 usable teams');
  const pairs = stats.shuffled(teams.flatMap((x, i) => teams.slice(i + 1).map((y) => [x, y])), task.seed);
  if (task.listPool) return process.send({ pool: teams.map((t) => t.name), pairs: pairs.length }, () => process.exit(0));

  const rnd = (seed) => { const p = new S.PRNG(seed); return (n) => p.int(n); };
  const agentFn = (a) => (bt, side, rand) => S.HeuristicAI.withFlags(a.flags, () => (a.kind === 'hybrid' ? globalThis.Sim.HybridAI : S.HeuristicAI).choose(bt, side, rand));
  async function play(seed, pair, fns) { // pair = [team on side 0, team on side 1]; fns = [agent for side 0, agent for side 1]
    const bt = new S.Engine.Battle(S.env, S.data, { seed, rules: { tera: false }, teams: pair });
    const r = [rnd(seed + ':0'), rnd(seed + ':1')];
    for (let guard = 0; !bt.ended && guard < 1000; guard++) {
      for (const side of bt.pending.sides.slice()) {
        if (bt.ended || !bt.pending || bt.pending.got[side] !== undefined) continue;
        let c = await fns[side](bt, side, r[side]); if (c == null) c = S.RandomBot.chooseRandom(bt, side, r[side]);
        const res = bt.choose(side, c); if (!res.ok) throw new Error(res.error);
      }
    }
    return bt;
  }
  for (const blk of task.blocks) {
    const [X, Y] = pairs[blk % pairs.length], seed = task.seed + ':' + blk;
    for (const cfg of task.configs) {
      const A = agentFn(cfg.a), B = agentFn(cfg.b);
      for (let g = 0; g < 4; g++) {
        const aTeam = g < 2 ? X : Y, bTeam = g < 2 ? Y : X, aSide = g % 2;
        try {
          const bt = await play(seed, aSide === 0 ? [aTeam, bTeam] : [bTeam, aTeam], aSide === 0 ? [A, B] : [B, A]);
          const win = bt.ended ? bt.winner : 'tie', aScore = win === 'tie' || win == null ? 0.5 : win === aSide ? 1 : 0;
          const mons = [0, 1].flatMap((s) => bt.sides[s].bring.map((m, i) => ({ agent: s === aSide ? 'A' : 'B', team: s === aSide ? aTeam.name : bTeam.name, species: m.baseRec.Name, led: i < 2 ? 1 : 0,
            won: win === 'tie' || win == null ? 0.5 : win === s ? 1 : 0, survived: m.fainted ? 0 : 1, kos: m.statKos || 0, dealt: m.statDealt || 0 })));
          process.send({ rec: { cfg: cfg.name, block: blk, game: g, teams: [X.name, Y.name], aTeam: aTeam.name, bTeam: bTeam.name, aSide, aScore, turns: bt.turn, mons } });
        } catch (e) { process.send({ err: `block ${blk} ${cfg.name} game ${g}: ${e.message}` }); }
      }
    }
  }
  process.send({ done: true }, () => process.exit(0));
}

// ====================================================================== main: schedule, aggregate, report
const pc = (x) => (Number.isFinite(x) ? (100 * x).toFixed(1) + '%' : '-'), sgn = (x, d) => (x >= 0 ? '+' : '') + x.toFixed(d), clamp01 = (x) => Math.max(0, Math.min(1, x));
function run(task) {
  const jobs = Math.max(1, Math.min(task.jobs, task.blocks.length || 1)), recs = [], errs = []; let finished = 0;
  return new Promise((resolve, reject) => {
    for (let j = 0; j < jobs; j++) {
      const mine = Object.assign({}, task, { blocks: task.blocks.filter((_, i) => i % jobs === j) }), file = path.join(os.tmpdir(), `eval-ai-${process.pid}-${j}.json`);
      fs.writeFileSync(file, JSON.stringify(mine));
      const kid = cp.fork(__filename, ['--child', '--task', file]); let done = false, pool = null;
      kid.on('message', (m) => {
        if (m.rec) { recs.push(m.rec); if (task.progress && recs.length % (4 * task.configs.length) === 0) process.stdout.write(`\r  ${Math.floor(recs.length / (4 * task.configs.length))}/${task.blocks.length} blocks`); }
        else if (m.err) errs.push(m.err); else if (m.pool) pool = m; else if (m.done) done = true;
      });
      kid.on('exit', () => { fs.unlink(file, () => {}); if (!done && !pool) return reject(new Error('an evaluation process crashed (is assets/ present?)')); if (++finished === jobs) resolve({ recs, errs, pool }); });
    }
  });
}

async function main() {
  const base = { seed: opt('seed', 'eval1'), ms: +opt('ms', 30), usage: opt('usage', path.join(dir, 'usage.json')), weights: opt('weights', path.join(dir, 'weights.json')), pool: opt('pool', null) ? opt('pool').split(',') : null };
  const BLOCKS = +opt('blocks', 40), jobs = +opt('jobs', Math.max(1, os.cpus().length - 1));
  const hasUsage = fs.existsSync(base.usage);
  let configs;
  if (has('ablate')) {
    const kind = /^heuristic/.test(opt('ablate', 'hybrid')) ? 'heuristic' : 'hybrid', feats = FLAGS.filter((f) => kind === 'hybrid' || f !== 'usage');
    const opp = parseAgent('heuristic'); configs = [{ name: 'full', a: parseAgent(kind), b: opp }].concat(feats.map((f) => ({ name: '-' + f, a: parseAgent(kind + ':' + f + '=off'), b: opp })));
  } else { const a = parseAgent(opt('a', 'hybrid')), b = parseAgent(opt('b', 'heuristic')); configs = [{ name: a.label + ' vs ' + b.label, a, b }]; }
  if (configs.some((c) => c.a.kind === 'hybrid' || c.b.kind === 'hybrid') && !hasUsage) console.log('note: no usage.json (run scripts/build-usage.js): the "usage" flag has no effect and beliefs use the base-stat priors.');
  const probe = await run(Object.assign({}, base, { listPool: true, configs: [], blocks: [0], jobs: 1 })); // asks one child for the pool size
  console.log(`pool: ${probe.pool.pool.length} legal teams, ${probe.pool.pairs} unordered pairs; ${BLOCKS} blocks x 4 games x ${configs.length} config(s); Hybrid ${base.ms} ms/move; ${jobs} process(es)`);
  const t0 = Date.now(), task = Object.assign({}, base, { configs, blocks: Array.from({ length: BLOCKS }, (_, i) => i), jobs, progress: process.stdout.isTTY });
  const { recs, errs } = await run(task); if (task.progress) process.stdout.write('\r' + ' '.repeat(40) + '\r');
  errs.slice(0, 5).forEach((e) => console.log('game error:', e)); if (errs.length > 5) console.log(`... ${errs.length - 5} more game errors`);

  // blocks complete (4 games) in every config, so paired comparisons line up
  const by = new Map(); recs.forEach((r) => { const k = r.cfg + '|' + r.block; (by.get(k) || by.set(k, []).get(k)).push(r); });
  const blocks = task.blocks.filter((b) => configs.every((c) => (by.get(c.name + '|' + b) || []).length === 4));
  if (blocks.length < 2) throw new Error('fewer than 2 complete blocks (' + errs.length + ' game errors)');
  const results = configs.map((c) => {
    const rs = blocks.map((b) => by.get(c.name + '|' + b)), scores = rs.map((g) => stats.mean(g.map((x) => x.aScore))), games = rs.flat();
    const W = games.filter((g) => g.aScore === 1).length, T = games.filter((g) => g.aScore === 0.5).length, Lc = games.length - W - T;
    const sumr = stats.summarise(scores, 0.5), asSide0 = stats.mean(games.filter((g) => g.aSide === 0).map((g) => g.aScore)), asSide1 = stats.mean(games.filter((g) => g.aSide === 1).map((g) => g.aScore));
    return { name: c.name, a: c.a.label, b: c.b.label, blocks: blocks.length, games: games.length, W, L: Lc, T, score: sumr.mean, lo: sumr.lo, hi: sumr.hi, p: sumr.p, sdBlock: sumr.sd, scores, side0: asSide0, side1: asSide1, avgTurns: stats.mean(games.map((g) => g.turns)) };
  });

  console.log(`\n${(Date.now() - t0) / 1000 | 0}s, ${blocks.length} complete blocks (${errs.length} failed games)\n`);
  const w = Math.max(...results.map((r) => r.name.length)) + 2;
  console.log('config'.padEnd(w) + 'score   95% CI           W-L-T       p      Elo    side0/side1   turns');
  results.forEach((r) => console.log(r.name.padEnd(w) + `${pc(r.score).padStart(5)}  [${pc(clamp01(r.lo))}, ${pc(clamp01(r.hi))}]`.padEnd(24) + `${r.W}-${r.L}-${r.T}`.padEnd(12) + (Number.isFinite(r.p) ? r.p.toFixed(3) : '-').padEnd(7) + `${sgn(stats.elo(clamp01(r.score)), 0)}`.padEnd(7) + `${pc(r.side0)}/${pc(r.side1)}`.padEnd(14) + r.avgTurns.toFixed(1)));
  console.log(`  (score = wins + ties/2 of the first-named agent; CI is a t-interval over ${blocks.length} blocks of 4 paired games; p is against 50%)`);
  const need = stats.blocksFor(results[0].sdBlock, 0.03); if (Number.isFinite(need) && need > 0) console.log(`  about ${need} blocks (${need * 4} games) per arm would narrow the CI to +-3 points at this variance`);
  if (configs.length > 1) {
    console.log('\npaired difference, full minus ablated (same blocks, same seeds): the feature\'s contribution');
    results.slice(1).forEach((r) => { const d = stats.pairedDiff(results[0].scores, r.scores); console.log('  ' + r.name.padEnd(w) + `${sgn(100 * d.mean, 1)} pts  [${sgn(100 * d.lo, 1)}, ${sgn(100 * d.hi, 1)}]  p=${Number.isFinite(d.p) ? d.p.toFixed(3) : '-'}${d.lo > 0 ? '  helps' : d.hi < 0 ? '  HURTS' : '  not distinguishable from noise'}`); r.delta = d; });
  }

  // per-Pokemon: first config, the first-named agent (A)
  const mons = new Map(), teamGames = new Map();
  blocks.forEach((b) => by.get(configs[0].name + '|' + b).forEach((g) => { teamGames.set(g.aTeam, (teamGames.get(g.aTeam) || 0) + 1);
    g.mons.filter((m) => m.agent === 'A').forEach((m) => { const k = m.team + '|' + m.species; const o = mons.get(k) || mons.set(k, { team: m.team, species: m.species, brought: 0, led: 0, winB: 0, winL: 0, surv: 0, kos: 0, dealt: 0 }).get(k);
      o.brought++; o.led += m.led; o.winB += m.won; o.winL += m.led ? m.won : 0; o.surv += m.survived; o.kos += m.kos; o.dealt += m.dealt; }); }));
  const perMon = [...mons.values()].map((o) => Object.assign(o, { games: teamGames.get(o.team) })), want = opt('team', null);
  const table = (rows, title, showTeam) => {
    console.log('\n' + title + '\n' + (showTeam ? 'team'.padEnd(30) : '') + 'Pokemon'.padEnd(20) + 'brought  led    win|brought  win|led  survives  KOs/g  dmg/g(%)');
    rows.forEach((o) => console.log((showTeam ? o.team.slice(0, 28).padEnd(30) : '') + o.species.padEnd(20) + `${pc(o.brought / o.games)}`.padEnd(9) + `${pc(o.led / o.games)}`.padEnd(7) + `${pc(o.winB / o.brought)}`.padEnd(13) + `${o.led ? pc(o.winL / o.led) : '-'}`.padEnd(9) + `${pc(o.surv / o.brought)}`.padEnd(10) + (o.kos / o.brought).toFixed(2).padEnd(7) + (o.dealt / o.brought).toFixed(0)));
  };
  if (want) { const rows = perMon.filter((o) => o.team.toLowerCase().includes(want.toLowerCase())).sort((a, b) => b.brought / b.games - a.brought / a.games); if (rows.length) table(rows, `${configs[0].a.label} with "${want}" (${rows[0].games} games)`, false); else console.log('\nno team matches --team "' + want + '"'); }
  else if (has('per-mon')) { const agg = new Map(); perMon.forEach((o) => { const a = agg.get(o.species) || agg.set(o.species, { team: '', species: o.species, games: 0, brought: 0, led: 0, winB: 0, winL: 0, surv: 0, kos: 0, dealt: 0 }).get(o.species);
      a.games += o.games; ['brought', 'led', 'winB', 'winL', 'surv', 'kos', 'dealt'].forEach((k) => { a[k] += o[k]; }); }); table([...agg.values()].sort((x, y) => y.brought - x.brought).slice(0, 40), 'per Pokemon over the whole pool (rates per game its team played)', false); }

  const outFile = opt('out', 'eval-results.json');
  if (outFile !== 'none') { fs.writeFileSync(path.resolve(outFile), JSON.stringify({ when: new Date().toISOString(), seed: base.seed, ms: base.ms, blocks: blocks.length, usage: hasUsage, configs: results.map((r) => Object.assign({}, r, { delta: r.delta })), perMon, games: recs }, null, 1)); console.log('\nsaved ' + outFile); }
}

(has('child') ? child() : main()).catch((e) => { console.error(e.stack || e.message); process.exit(1); });
