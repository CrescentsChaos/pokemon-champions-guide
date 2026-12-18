'use strict';
// Aggregate public species sets from the same legal Doubles pool used by training.
const fs = require('fs'), path = require('path');
const { loadSim } = require('../tests/sim/helpers.js');
const A = require('./lib/arena.js');
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
function build(teams, data) {
  const species = {};
  teams.forEach((team) => team.slots.forEach((slot) => {
    const rec = data.species(slot.species), name = rec ? rec.Name : slot.species, id = norm(name);
    const entry = species[id] || (species[id] = { name, sets: [] });
    const set = { item: slot.item || '', ability: slot.ability || '', nature: slot.nature || 'Hardy', evs: slot.evs || {}, moves: (slot.moves || []).slice().sort(), count: 1 };
    const key = (x) => JSON.stringify([x.item, x.ability, x.nature, x.evs, x.moves]);
    const prior = entry.sets.find((s) => key(s) === key(set)); if (prior) prior.count++; else entry.sets.push(set);
  }));
  return { format: 'Doubles', teams: teams.length, species };
}
function buildPools(S) {
  const standard = A.loadTeams(S, { tera: false }), tera = A.loadTeams(S, { tera: true });
  const out = build(standard, S.data), other = build(tera, S.data);
  if (JSON.stringify(out.species) !== JSON.stringify(other.species)) out.tera = other;
  return out;
}
if (require.main === module) {
  const S = loadSim(), pools = buildPools(S);
  const out = path.join(__dirname, '../js/sim/ai/hybrid/pool-priors.json');
  fs.writeFileSync(out, JSON.stringify(pools)); console.log(`Wrote ${pools.teams} standard teams to ${out}`);
}
module.exports = { build, buildPools };
