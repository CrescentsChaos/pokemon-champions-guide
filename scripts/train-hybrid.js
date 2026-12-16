/* Self-play training of the Hybrid AI value net on assets/best_teams.json (Doubles).
 * node scripts/train-hybrid.js [games=600] [evalGames=100] */
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), dir = path.join(root, 'js/sim/ai/hybrid');
const { loadSim } = require('../tests/sim/helpers.js');
const S = loadSim(), W = require(path.join(dir, 'searchWorker.js'));
const cp = require('child_process'), os = require('os');
const GPU = process.argv.includes('--gpu'), CHILD = process.argv.includes('--child');
const nums = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
const GAMES = nums[0] || 600, EVAL = nums[1] || 100;
const JOBS = Math.max(1, Math.min(GAMES, os.cpus().length - 1));

let samples = null, useNet = null;
globalThis.Sim = { HeuristicAI: S.HeuristicAI };
globalThis.HYBRID_MS = 30;
globalThis.document = { currentScript: { src: 'file:///hybrid/hybrid.js' } };
globalThis.fetch = async (u) => ({ json: async () => JSON.parse(fs.readFileSync(path.join(dir, path.basename(u.pathname)), 'utf8')) });
globalThis.Worker = class {
  postMessage(d) {
    W.setNet(useNet);
    if (samples) samples.push(W.features(d.worlds[0], d.state));
    this.onmessage({ data: { id: d.id, result: W.search(d.worlds, d.state, d.ms) } });
  }
};
require(path.join(dir, 'usage.js')); require(path.join(dir, 'beliefTracker.js')); require(path.join(dir, 'hybrid.js'));

const L = (f) => JSON.parse(fs.readFileSync(path.join(root, 'assets', f + '.json'), 'utf8'));
const builds = new Map(L('builds').map((b) => [String(b.id), b]));
const teams = Object.entries(L('best_teams').Doubles).map(([name, ids]) => {
  const got = ids.map((id) => builds.has(id) && S.Team.buildStatus(S.data, builds.get(id), { tera: false }));
  const bad = ids.filter((_, i) => !got[i] || !got[i].legal);
  if (bad.length) { console.log('skipped', name, '- missing or illegal builds:', bad.join(', ')); return null; }
  return { name, slots: got.map((g) => g.slot) };
}).filter(Boolean);
if (teams.length < 2) throw new Error('need at least 2 usable teams');

const rnd = (seed) => { const p = new S.PRNG(seed); return (n) => p.int(n); };
/** agents: ['hybrid' | 'heuristic', same]. Returns { winner, rows:[side0 features, side1 features] }. */
async function play(seed, pair, agents, net, record) {
  const bt = new S.Engine.Battle(S.env, S.data, { seed, rules: { tera: false }, teams: pair });
  const r = [rnd(seed + ':0'), rnd(seed + ':1')], rows = [[], []];
  for (let guard = 0; !bt.ended && guard < 1000; guard++) {
    for (const side of bt.pending.sides.slice()) {
      if (bt.ended || !bt.pending || bt.pending.got[side] !== undefined) continue;
      // 10% heuristic moves while recording, so the net sees more varied positions
      const hybrid = agents[side] === 'hybrid' && !(record && r[side](10) === 0);
      samples = record ? rows[side] : null; useNet = net;
      let c = await (hybrid ? globalThis.Sim.HybridAI : S.HeuristicAI).choose(bt, side, r[side]);
      if (c == null) c = S.RandomBot.chooseRandom(bt, side, r[side]);
      const res = bt.choose(side, c); if (!res.ok) throw new Error(res.error);
    }
  }
  return { winner: bt.ended ? bt.winner : 'tie', rows };
}

function train(data) { // 5-8-1 ReLU net, plain SGD, target = outcome * 5
  const g = () => (Math.random() - 0.5) * 0.6;
  const a = { w: Array.from({ length: 8 }, () => Array.from({ length: 5 }, g)), b: Array(8).fill(0.1) }, o = { w: [Array.from({ length: 8 }, g)], b: [0] };
  for (let ep = 0; ep < 60; ep++) {
    data.sort(() => Math.random() - 0.5);
    for (const [x, y] of data) {
      const z = a.w.map((row, i) => row.reduce((s, v, j) => s + v * x[j], a.b[i])), h = z.map((v) => Math.max(0, v));
      const e = Math.max(-5, Math.min(5, o.w[0].reduce((s, v, i) => s + v * h[i], o.b[0]) - y)), lr = 0.003;
      for (let i = 0; i < 8; i++) {
        const back = z[i] > 0 ? e * o.w[0][i] : 0;
        o.w[0][i] -= lr * e * h[i];
        for (let j = 0; j < 5; j++) a.w[i][j] -= lr * back * x[j];
        a.b[i] -= lr * back;
      }
      o.b[0] -= lr * e;
    }
  }
  return { layers: [a, o] };
}

function forkJob(args) {
  return new Promise((resolve, reject) => {
    const kid = cp.fork(__filename, args);
    let got = null; kid.on('message', (m) => (got = m));
    kid.on('exit', () => (got ? resolve(got) : reject(new Error('a game process crashed'))));
  });
}

async function winRate(net) {
  const file = path.join(os.tmpdir(), 'hybrid-eval-' + process.pid + '.json');
  fs.writeFileSync(file, JSON.stringify(net));
  const parts = await Promise.all(Array.from({ length: JOBS }, (_, j) => forkJob(['--eval', file, String(j), String(JOBS), String(EVAL)])));
  const n = parts.reduce((a, p) => a + p.n, 0);
  return n ? parts.reduce((a, p) => a + p.score, 0) / n : 0;
}

async function evalSlice(net, first, step, total) { // same seeds and matchups for every net, sides alternate
  let score = 0, n = 0;
  for (let i = first; i < total; i += step) {
    const side = i % 2, k = Math.floor(i / 2), pair = [teams[k % teams.length], teams[(k * 7 + 3) % teams.length]];
    const agents = side ? ['heuristic', 'hybrid'] : ['hybrid', 'heuristic'];
    try { const g = await play('eval:' + k, pair, agents, net, false); n++; score += g.winner === side ? 1 : g.winner === 'tie' ? 0.5 : 0; }
    catch (e) { console.log('eval error:', e.message); }
  }
  return { score, n };
}

async function selfPlay(old) {
  const data = []; let errors = 0;
  for (let i = 0; i < GAMES; i++) {
    const pick = rnd('pick:' + i + ':' + Date.now()), pair = [teams[i % teams.length], teams[pick(teams.length)]];
    try {
      const g = await play('train:' + i + ':' + Date.now(), pair, ['hybrid', 'hybrid'], old, true);
      g.rows.forEach((rows, side) => rows.forEach((x) => data.push([x, g.winner === 'tie' ? 0 : g.winner === side ? 5 : -5])));
    } catch (e) { if (errors++ < 5) console.log('game error:', e.message); }
    if ((i + 1) % 25 === 0) console.log(`games ${i + 1}/${GAMES}, positions ${data.length}, errors ${errors}`);
  }
  return data;
}

function trainGpu(data) {
  const tmp = path.join(os.tmpdir(), 'hybrid-data.json'), out = path.join(os.tmpdir(), 'hybrid-net.json');
  fs.writeFileSync(tmp, JSON.stringify(data));
  cp.execFileSync(process.env.PYTHON || 'python', [path.join(__dirname, 'train_gpu.py'), tmp, out], { stdio: 'inherit' });
  return JSON.parse(fs.readFileSync(out, 'utf8'));
}

(async () => {
  await new Promise((r) => setTimeout(r, 100)); // priors load
  const file = path.join(dir, 'weights.json');
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
  const at = process.argv.indexOf('--eval');
  if (at > 0) {
    const [f, first, step, total] = process.argv.slice(at + 1);
    return process.send(await evalSlice(JSON.parse(fs.readFileSync(f, 'utf8')), +first, +step, +total), () => process.exit(0));
  }
  if (CHILD) return process.send(await selfPlay(old), () => process.exit(0));
  console.log(`playing ${GAMES} games on ${JOBS} CPU processes`);
  const parts = await Promise.all(Array.from({ length: JOBS }, (_, j) => new Promise((resolve, reject) => {
    const share = Math.floor(GAMES / JOBS) + (j < GAMES % JOBS ? 1 : 0);
    const kid = cp.fork(__filename, [String(share), '--child']);
    let got = null; kid.on('message', (m) => (got = m));
    kid.on('exit', () => (got ? resolve(got) : reject(new Error('a game process crashed'))));
  })));
  const data = parts.flat();
  console.log('positions', data.length);
  if (data.length < 200) throw new Error('too few positions to train on');
  console.log('fitting the network');
  const net = GPU ? trainGpu(data) : train(data);
  console.log(`evaluating ${EVAL} games per version on ${JOBS} CPU processes`);
  const before = await winRate(old), after = await winRate(net);
  console.log(`win rate vs heuristic: current ${(100 * before).toFixed(1)}%, new ${(100 * after).toFixed(1)}%`);
  if (after > before) { fs.writeFileSync(file, JSON.stringify(net)); console.log('saved', file); }
  else console.log('no improvement, weights.json left unchanged');
})();
