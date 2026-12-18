'use strict';
// Compare the exact legal Doubles pool used by the arena with the installed priors.
const fs = require('fs'), path = require('path');
const { loadSim } = require('../tests/sim/helpers.js');
const A = require('./lib/arena.js');
const Usage = require('../js/sim/ai/hybrid/usage.js');
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function coverage(teams, usage, data) {
  const species = new Map(), moves = new Map();
  teams.forEach((team) => team.slots.forEach((slot) => {
    const rec = data.species(slot.species);
    const name = rec ? rec.Name : slot.species;
    if (!species.has(norm(name))) species.set(norm(name), name);
    (slot.moves || []).forEach((m) => { const name = typeof m === 'string' ? m : m.name; if (name) moves.set(norm(name), { name, species: new Set([...(moves.get(norm(name)) || { species: [] }).species, norm(rec ? rec.Name : slot.species)]) }); });
  }));
  const missing = [], fields = { items: 0, abilities: 0, moves: 0, spreads: 0, natures: 0, teammates: 0, lead: 0 };
  species.forEach((name) => {
    const e = usage.entry(name); if (!e) { missing.push(name); return; }
    Object.keys(fields).forEach((k) => { if (k === 'lead' ? e.lead != null : (e[k] || []).length > 0) fields[k]++; });
  });
  let coveredMoves = 0;
  moves.forEach((m, key) => { if ([...m.species].some((s) => (usage.list(species.get(s), 'moves')).some(([n]) => norm(n) === key))) coveredMoves++; });
  return { teams: teams.length, species: species.size, coveredSpecies: species.size - missing.length, missing: missing.sort(), fields, distinctMoves: moves.size, movesSeenInUsageForSameSpecies: coveredMoves };
}

if (require.main === module) {
  const S = loadSim(), file = path.join(__dirname, '../js/sim/ai/hybrid/usage.json'), raw = JSON.parse(fs.readFileSync(file, 'utf8')), usage = new Usage(raw);
  const pool = JSON.parse(fs.readFileSync(path.join(__dirname, '../js/sim/ai/hybrid/pool-priors.json'), 'utf8'));
  const regenerated = require('./build-pool-priors.js').buildPools(S);
  const poolCurrent = JSON.stringify(pool) === JSON.stringify(regenerated), report = {};
  [false, true].forEach((tera) => {
    const split = A.splitTeams(A.loadTeams(S, { tera }));
    report[tera ? 'teraAllowed' : 'standard'] = Object.fromEntries(['all', 'train', 'held'].map((k) => [k, coverage(split[k], usage, S.data)]));
  });
  console.log(JSON.stringify({ format: raw.format, season: raw.season, poolCurrent, poolSpecies: Object.keys(pool.species).length, ...report }, null, 2));
  if (raw.format !== 'Doubles' || !poolCurrent) process.exitCode = 1;
}
module.exports = { coverage };
