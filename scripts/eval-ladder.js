/* Paired, fixed-seed evaluation of a Hybrid checkpoint against a bot ladder.
 * Each block plays both teams on both seats. Archetype blocks include one
 * matching team, which each agent pilots twice.
 */
'use strict';
const fs = require('fs');
const A = require('./lib/arena.js'), stats = require('./lib/ab-stats.js');
const { loadSim } = require('../tests/sim/helpers.js');
const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 && i + 1 < argv.length && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
function archetypes(S, team) {
  const moves = new Set(team.slots.flatMap((m) => m.moves.map(norm)));
  const base = team.slots.map((m) => S.data.species(m.species));
  const bulk = base.map((s) => s.HP + s.Defense + s['Sp.Def']);
  const attackers = base.filter((s) => Math.max(s.Attack, s['Sp.Atk']) >= 120).length;
  return {
    'Trick Room': moves.has('trickroom'),
    Tailwind: moves.has('tailwind'),
    'Hyper Offense': attackers >= 3 && bulk.reduce((a, b) => a + b, 0) / bulk.length < 305,
    'Bulky Balance': bulk.filter((v) => v >= 310).length >= 3 && attackers >= 1
  };
}
const eloBound = (x) => x <= 0 ? '-inf' : x >= 1 ? '+inf' : Math.round(stats.elo(x));
function report(blocks) {
  const s = A.summarise(blocks);
  return { ...s, elo: eloBound(s.score), eloCI: [eloBound(s.lo), eloBound(s.hi)] };
}
async function main() {
  const blocks = +opt('blocks', 30), nodes = +opt('nodes', 60), seed = opt('seed', 'ladder1');
  if (!Number.isInteger(blocks) || blocks < 2 || !Number.isInteger(nodes) || nodes < 1) throw new Error('--blocks must be >= 2 and --nodes >= 1');
  const teams = opt('teams', 'held');
  if (!['held', 'train', 'all'].includes(teams)) throw new Error('--teams must be held, train or all');
  const S = loadSim(), pool = A.poolOf(A.splitTeams(A.loadTeams(S)), teams);
  if (pool.length < 2) throw new Error('need at least two legal teams');
  const weights = opt('weights', undefined), checkpoint = opt('checkpoint', weights);
  const candidate = await A.loadAI('current', { nodes, weights });
  const policy = await A.loadAI('current', { nodes, weights, mode: 'policy' });
  const mirror = await A.loadAI('current', { nodes, weights: checkpoint });
  if (!policy.G.Sim.HybridAI.hasPolicy()) throw new Error('checkpoint has no policy head');
  const player = A.agentOf(candidate, 'hybrid');
  const opponents = {
    RandomBot: { kind: 'random', inst: { record: null }, choose: (bt, side, rand) => S.RandomBot.chooseRandom(bt, side, rand) },
    HeuristicAI: A.agentOf(candidate, 'heuristic'),
    'Policy only': A.agentOf(policy, 'hybrid'),
    'Mirror checkpoint': A.agentOf(mirror, 'hybrid')
  };
  const pairs = A.pairsOf(pool, seed), result = {};
  const run = async (label, pairsForArm, opponent) => {
    const played = [];
    for (let i = 0; i < blocks; i++) {
      const [X, Y] = pairsForArm[i % pairsForArm.length];
      const r = await A.playBlock(S, { X, Y, seed: seed + ':' + i, A: player, B: opponent });
      played.push(r);
    }
    const sm = report(played); result[label] = sm;
    console.log(label + ': ' + A.describe(sm) + ' | Elo ' + sm.elo + ' [' + sm.eloCI.join(', ') + ']');
    if (sm.illegal || sm.fallbacks || sm.failedBlocks) throw new Error(label + ' failed integrity checks');
    return played;
  };
  for (const [name, opponent] of Object.entries(opponents)) await run(name, pairs, opponent);
  for (const name of ['Trick Room', 'Tailwind', 'Hyper Offense', 'Bulky Balance']) {
    const eligible = pool.filter((t) => archetypes(S, t)[name]);
    if (!eligible.length) { console.log(name + ': no matching teams in selected pool'); result[name] = { skipped: true }; continue; }
    const fixtures = A.pairsOf(pool, seed + ':' + name).filter(([x, y]) => eligible.includes(x) || eligible.includes(y))
      .map(([x, y]) => eligible.includes(x) ? [x, y] : [y, x]);
    const played = await run(name, fixtures, opponents['Mirror checkpoint']);
    // X is the archetype team. The first two games have A piloting X,
    // and the last two have the checkpoint piloting X.
    const a = played.map((b) => stats.mean(b.games.slice(0, 2)));
    const b = played.map((b) => 1 - stats.mean(b.games.slice(2, 4)));
    const delta = stats.pairedDiff(a, b), score = stats.summarise(a, 0.5);
    result[name].archetype = { candidate: { ...score, elo: eloBound(score.mean), eloCI: [eloBound(score.lo), eloBound(score.hi)] }, checkpoint: stats.summarise(b, 0.5), pairedDelta: delta };
    console.log('  Candidate piloting ' + name + ': ' + (100 * score.mean).toFixed(1) +
      '% | Elo ' + stats.elo(score.mean).toFixed(1) + ' [' + [eloBound(score.lo), eloBound(score.hi)].join(', ') + ']' +
      ' | checkpoint ' + (100 * stats.mean(b)).toFixed(1) + '% | paired delta ' +
      (100 * delta.mean).toFixed(1) + ' pts [' + (100 * delta.lo).toFixed(1) + ', ' + (100 * delta.hi).toFixed(1) + ']');
  }
  const out = opt('out', null);
  if (out) fs.writeFileSync(out, JSON.stringify({ seed, nodes, blocks, teams: opt('teams', 'held'), weights, checkpoint, result }, null, 2));
}
if (require.main === module) main().catch((e) => { console.error(e.stack || e.message); process.exitCode = 1; });
module.exports = { archetypes, report };
