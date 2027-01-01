/* Match arena shared by scripts/ai-match.js, scripts/train-hybrid.js (round trainer) and scripts/tune-heuristic.js.
 *
 *  - loadAI(source, opts): loads one COMPLETE copy of the AI (heuristic.js + the hybrid files) so two versions can play each other in one process.
 *    source = 'current' (js/sim/ai), 'frozen' (scripts/frozen/v0/ai, the AI as it was before the improvements), or a directory that has the same layout.
 *    Every copy gets its own module state (net, heuristic parameters, flags). usage.json / priors.json come from js/sim/ai/hybrid unless the copy has its own.
 *  - Games are played with a NODE budget (opts.nodes) instead of a clock, so a result does not depend on how busy the machine is and both sides get the same compute.
 *  - playBlock(): the paired design of scripts/eval-ai.js. One block = one team pair + one seed, played 4 times (A brings X on side 0 and side 1, then A brings Y on
 *    side 0 and side 1), so team strength and seat bias cancel inside the block. The unit of analysis is the block score.
 *  - runMatch(): plays blocks until done or out of time, saving after every block (resumable), and returns the statistics.
 *  - Team split: teams are divided by a hash of their name into TRAIN and HELD-OUT (about a quarter). Training and tuning only see TRAIN; decisions to keep a change
 *    are made on HELD-OUT teams that no learning step has ever seen.
 *  - Legality: every choice goes through bt.choose(); a rejected choice is counted in `illegal` (and replaced by a random legal one so the game can finish).
 *    A null choice counts as a `fallback`. Both counters are reported; the expected value of each is 0.
 */
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process'), readline = require('readline');
const stats = require('./ab-stats.js');
const root = path.join(__dirname, '..', '..');
const LIVE_AI = path.join(root, 'js/sim/ai'), FROZEN_AI = path.join(root, 'scripts/frozen/v0/ai');
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const jsonCache = new Map(); const cached = (f) => { if (!jsonCache.has(f)) jsonCache.set(f, readJson(f)); return jsonCache.get(f); };

function aiRootOf(source) { return source === 'current' || !source ? LIVE_AI : source === 'frozen' || source === 'v0' ? FROZEN_AI : path.resolve(source, fs.existsSync(path.join(source, 'ai')) ? 'ai' : '.'); }
const loadModule = (file) => { const m = { exports: {} }; new Function('module', 'exports', fs.readFileSync(file, 'utf8'))(m, m.exports); return m.exports; };

function createGpuScorer(python) {
  const script = path.join(root, 'scripts', 'train_gpu.py'), child = cp.spawn(python.cmd, [...python.pre, script, '--serve'], { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const lines = readline.createInterface({ input: child.stdout }), waiting = new Map(), modelIds = new WeakMap(), sentModels = new Set(); let seq = 0, modelSeq = 0, closed = false, exited = false, failure = null;
  const fail = (error) => { failure = error; waiting.forEach(({ reject }) => reject(error)); waiting.clear(); };
  lines.on('line', (line) => {
    let response;
    try { response = JSON.parse(line); } catch (error) { fail(new Error(`invalid CUDA inference response: ${error.message}`)); return; }
    const request = waiting.get(response.id); if (!request) return;
    waiting.delete(response.id);
    if (response.error) request.reject(new Error(`CUDA inference failed: ${response.error}`));
    else request.resolve(response.values);
  });
  child.on('error', fail);
  child.on('exit', (code) => { exited = true; if (!closed && code !== 0) fail(new Error(`CUDA inference process exited with code ${code}`)); });
  return {
    scoreBatch(layers, features) {
      if (failure) return Promise.reject(failure);
      if (closed) return Promise.reject(new Error('CUDA inference service is closed'));
      const id = ++seq;
      if (!modelIds.has(layers)) modelIds.set(layers, `model-${++modelSeq}`);
      const modelId = modelIds.get(layers), isNew = !sentModels.has(modelId);
      if (isNew) sentModels.add(modelId);
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject });
        child.stdin.write(JSON.stringify({ id, modelId, layers: isNew ? layers : undefined, features }) + '\n', (error) => {
          if (error && waiting.delete(id)) reject(error);
        });
      });
    },
    close() {
      if (closed) return Promise.resolve();
      closed = true; lines.close(); child.stdin.end();
      if (exited) return Promise.resolve();
      return new Promise((resolve) => child.once('exit', resolve));
    }
  };
}

/** One isolated copy of the AI. opts: { nodes, ms, weights (undefined = the copy's own weights.json | null = none | path | object), usage (false = off), params (heuristic parameters) } */
async function loadAI(source, opts) {
  opts = opts || {}; const ai = aiRootOf(source), hyb = path.join(ai, 'hybrid'), liveHyb = path.join(LIVE_AI, 'hybrid');
  const own = (f) => (fs.existsSync(path.join(hyb, f)) ? path.join(hyb, f) : path.join(liveHyb, f));
  const Heur = loadModule(path.join(ai, 'heuristic.js')), W = loadModule(path.join(hyb, 'searchWorker.js'));
  if (opts.params && Heur.setParams) Heur.setParams(opts.params);
  const G = { Sim: { HeuristicAI: Heur }, HYBRID_NODES: opts.nodes == null ? null : opts.nodes, HYBRID_MS: opts.ms || 30, HYBRID_SEARCH: W, HYBRID_MODE: opts.mode || process.env.HYBRID_MODE || 'search' };
  const weights = opts.weights === undefined ? cached(own('weights.json')) : opts.weights === null ? null : typeof opts.weights === 'string' ? cached(path.resolve(opts.weights)) : opts.weights;
  const files = { 'priors.json': () => cached(own('priors.json')), 'pool-priors.json': () => { if (opts.usage === false) throw new Error('usage off'); return cached(own('pool-priors.json')); }, 'usage.json': () => { if (opts.usage === false) throw new Error('usage off'); return cached(own('usage.json')); }, 'weights.json': () => { if (!weights) throw new Error('no weights'); return weights; } };
  const fetch = async (u) => { const f = files[path.basename(u.pathname)]; if (!f) throw new Error('unknown file ' + u.pathname); const v = f(); return { json: async () => v }; };
  const inst = { Heur, W, G, record: null, source, weights };
  class Worker {
    postMessage(d) {
      W.setNet(d.net || null);
      if (opts.scoreBatch && W.runBatched) {
        W.runBatched(d, opts.scoreBatch).then((result) => this.onmessage({ data: { id: d.id, result } })).catch((error) => {
          console.error('CUDA search inference failed:', error.message || error);
          if (this.onerror) this.onerror(error);
        });
      } else this.onmessage({ data: { id: d.id, result: W.run ? W.run(d) : W.search(d.worlds, d.state, d.ms, d.nodes) } });
    }
  }
  G.HYBRID_RECORD = (row) => { if (inst.record) inst.record.push(row); };
  const doc = { currentScript: { src: 'file:///hybrid/hybrid.js' } };
  ['usage.js', 'beliefTracker.js', 'hybrid.js'].forEach((f) => new Function('globalThis', 'document', 'fetch', 'Worker', fs.readFileSync(path.join(hyb, f), 'utf8'))(G, doc, fetch, Worker));
  await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r)); // priors / usage / weights are fetched asynchronously
  return inst;
}
/** An agent = a copy of the AI + which player of it to use ('hybrid' | 'heuristic') + ablation flags. */
function agentOf(inst, kind, flags) {
  const run = (bt, side, rand) => (kind === 'hybrid' ? inst.G.Sim.HybridAI : inst.Heur).choose(bt, side, rand);
  return { kind, inst, label: kind + '@' + (inst.source || 'current'), choose: (bt, side, rand) => (flags && inst.Heur.withFlags ? inst.Heur.withFlags(flags, () => run(bt, side, rand)) : run(bt, side, rand)) };
}

// ---------------------------------------------------------------------------------------------------------------- teams
function loadTeams(S, o) {
  const L = (f) => readJson(path.join(root, 'assets', f + '.json')); const builds = new Map(L('builds').map((b) => [String(b.id), b]));
  return Object.entries(L('best_teams').Doubles).map(([name, raw]) => {
    const D = require(path.join(root, 'js/sim/data.js')); const p = new S.PRNG('pool:' + name); const ids = D.drawTeam(D.teamEntry(raw), { rand: (n) => p.int(n), info: (id) => { const b = builds.get(id); const s = b && S.Team.buildStatus(S.data, b, { tera: !!(o && o.tera) }); const sp = s && s.legal && S.data.species(s.slot.species); return sp ? { species: 'n' + sp.id, item: D.norm(s.slot.item) } : null; } });
    const got = ids.map((id) => builds.has(id) && S.Team.buildStatus(S.data, builds.get(id), { tera: !!(o && o.tera) }));
    return got.every((g) => g && g.legal) ? { name, slots: got.map((g) => g.slot) } : null;
  }).filter(Boolean);
}
const hash = (str) => { let h = 2166136261; for (const c of String(str)) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0; return h; };
/** { train, held, all }: a team is held-out when hash(name) % 4 === 0 (fixed, so every script and every machine uses the same split). */
function splitTeams(teams) {
  let held = teams.filter((t) => hash(t.name) % 4 === 0); if (held.length < 4 || teams.length - held.length < 6) held = teams.filter((_, i) => i % 4 === 3);
  return { train: teams.filter((t) => !held.includes(t)), held, all: teams };
}
const poolOf = (split, which) => (which === 'held' ? split.held : which === 'all' ? split.all : split.train);

// ---------------------------------------------------------------------------------------------------------------- games
const rnd = (S, seed) => { const p = new S.PRNG(seed); return (n) => p.int(n); };
/** Plays one game. fns[side] = agent. record: true = collect the value-net features of every Hybrid decision into rows[side]. */
async function playGame(S, o) {
  const bt = new S.Engine.Battle(S.env, S.data, { seed: o.seed, rules: { tera: !!o.tera }, teams: o.pair });
  const r = [rnd(S, o.seed + ':0'), rnd(S, o.seed + ':1')], rows = [[], []], out = { illegal: 0, fallbacks: 0 };
  for (let guard = 0; !bt.ended && guard < 1000; guard++) {
    for (const side of bt.pending.sides.slice()) {
      if (bt.ended || !bt.pending || bt.pending.got[side] !== undefined) continue;
      const ag = o.agents[side]; ag.inst.record = o.record && ag.kind === 'hybrid' ? rows[side] : null;
      let c = await ag.choose(bt, side, r[side]); ag.inst.record = null;
      if (c == null) { out.fallbacks++; c = S.RandomBot.chooseRandom(bt, side, r[side]); }
      let res = bt.choose(side, c);
      if (!res.ok) { out.illegal++; res = bt.choose(side, S.RandomBot.chooseRandom(bt, side, r[side])); if (!res.ok) throw new Error(res.error); }
    }
  }
  return Object.assign(out, { winner: bt.ended ? bt.winner : 'tie', turns: bt.turn, rows });
}
/** One block (4 paired games). A and B are agents. Returns { score (A's, win = 1, tie = .5), games:[A's score x4], turns, illegal, fallbacks }. */
async function playBlock(S, o) {
  const { X, Y, seed, A, B } = o, res = { games: [], turns: 0, illegal: 0, fallbacks: 0, rows: [] };
  for (let g = 0; g < 4; g++) {
    const aTeam = g < 2 ? X : Y, bTeam = g < 2 ? Y : X, aSide = g % 2;
    const r = await playGame(S, { seed, pair: aSide === 0 ? [aTeam, bTeam] : [bTeam, aTeam], agents: aSide === 0 ? [A, B] : [B, A], record: o.record });
    res.games.push(r.winner === 'tie' || r.winner == null ? 0.5 : r.winner === aSide ? 1 : 0); res.turns += r.turns; res.illegal += r.illegal; res.fallbacks += r.fallbacks;
    if (o.record) [0, 1].forEach((side) => { const mine = side === aSide ? A : B; if (mine.kind !== 'hybrid') return; const won = r.winner === 'tie' || r.winner == null ? 0 : r.winner === side ? 5 : -5; r.rows[side].forEach((s) => res.rows.push([s.x, won, s.acts, s.pi])); });
  }
  res.score = stats.mean(res.games); return res;
}
/** The deterministic order of team pairs for a pool: block b plays pairs[b % pairs.length] with seed `${seed}:${b}`. */
function pairsOf(pool, seed) { return stats.shuffled(pool.flatMap((x, i) => pool.slice(i + 1).map((y) => [x, y])), seed); }

/**
 * Plays `blocks` blocks of A vs B on `pool`, resumable: results are kept in stateFile (JSON { done: { block: {...} } }) after every block, so a killed or time-limited
 * run continues where it stopped. opts: { S, pool, A, B, blocks, seed, stateFile, timeLimit (seconds, 0 = none) | deadline (epoch ms), shard: [j, n] (only blocks b with
 * b % n === j: several processes can split one match, each with its own stateFile; merge them with mergeStates), record, onBlock }.
 * Returns { complete, done, total, summary } with summary = score, 95% CI (t over blocks), games W-L-T, illegal, fallbacks.
 */
async function runMatch(o) {
  const pairs = pairsOf(o.pool, o.seed), t0 = Date.now(), state = o.stateFile && fs.existsSync(o.stateFile) ? readJson(o.stateFile) : { done: {} };
  const save = () => { if (o.stateFile) { fs.mkdirSync(path.dirname(o.stateFile), { recursive: true }); const tmp = o.stateFile + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(state)); fs.renameSync(tmp, o.stateFile); } };
  const mine = Array.from({ length: o.blocks }, (_, b) => b).filter((b) => !o.shard || b % o.shard[1] === o.shard[0]);
  for (const b of mine) {
    if (state.done[b]) continue;
    if ((o.timeLimit && (Date.now() - t0) / 1000 > o.timeLimit) || (o.deadline && Date.now() > o.deadline)) break;
    const [X, Y] = pairs[b % pairs.length];
    try { const r = await playBlock(o.S, { X, Y, seed: o.seed + ':' + b, A: o.A, B: o.B, record: o.record }); state.done[b] = { score: r.score, games: r.games, turns: r.turns, illegal: r.illegal, fallbacks: r.fallbacks }; }
    catch (e) { state.done[b] = { error: e.message, score: null, games: [], turns: 0, illegal: 0, fallbacks: 0 }; }
    save();
    if (o.onBlock) await o.onBlock(b, state.done[b]);
  }
  const done = Object.values(state.done); return { complete: mine.every((b) => state.done[b]), done: mine.filter((b) => state.done[b]).length, total: mine.length, summary: summarise(done), state };
}
/** Statistics over the blocks of several shard state files (a missing file counts as no blocks). */
function mergeStates(files) { const all = []; files.forEach((f) => { if (fs.existsSync(f)) all.push(...Object.values(readJson(f).done)); }); return { blocks: all.length, summary: summarise(all) }; }
function summarise(blocks) {
  const ok = blocks.filter((b) => b.score != null), games = ok.flatMap((b) => b.games), W = games.filter((x) => x === 1).length, T = games.filter((x) => x === 0.5).length;
  const s = stats.summarise(ok.map((b) => b.score), 0.5);
  const blockW = ok.filter((b) => b.score > 0.5).length, blockT = ok.filter((b) => b.score === 0.5).length;
  return { blocks: ok.length, failedBlocks: blocks.length - ok.length, games: games.length, W, L: games.length - W - T, T, blockW, blockL: ok.length - blockW - blockT, blockT, score: s.mean, lo: s.lo, hi: s.hi, p: s.p, elo: stats.elo(Math.min(0.999, Math.max(0.001, s.mean))), illegal: blocks.reduce((a, b) => a + (b.illegal || 0), 0), fallbacks: blocks.reduce((a, b) => a + (b.fallbacks || 0), 0), turns: stats.mean(ok.map((b) => b.turns / 4)) };
}
const pc = (x) => (Number.isFinite(x) ? (100 * x).toFixed(1) + '%' : '-');
const clamp01 = (x) => Math.max(0, Math.min(1, x));
function describe(sm) { return `${pc(sm.score)} [${pc(clamp01(sm.lo))}, ${pc(clamp01(sm.hi))}] over ${sm.games} games (${sm.blocks} blocks; W-L-T ${sm.W}-${sm.L}-${sm.T}); illegal choices ${sm.illegal}, fallbacks ${sm.fallbacks}`; }

module.exports = { loadAI, agentOf, loadTeams, splitTeams, poolOf, playGame, playBlock, pairsOf, runMatch, mergeStates, summarise, describe, pc, aiRootOf, hash, rnd, root, createGpuScorer };
