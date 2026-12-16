'use strict'; // usage-driven opponent model + ablation switches; synthetic data only, no assets/ needed
const { test } = require('node:test');
const assert = require('node:assert/strict');
const H = require('../../js/sim/ai/heuristic.js'), A = H.Archetype;
globalThis.Sim = { HeuristicAI: H };
const U = require('../../js/sim/ai/hybrid/usage.js');
require('../../js/sim/ai/hybrid/beliefTracker.js');

const row = (category, name, v) => ({ category, name, percentage: v + '%', percentage_value: v });
const swampert = U.entryFromRows({ rows: [
  row('item', 'Swampertite', 60), row('item', 'Sitrus Berry', 25), row('item', 'Choice Band', 10), row('ability', 'Swift Swim', 70), row('ability', 'Torrent', 30),
  row('move', 'Waterfall', 90), row('move', 'Earthquake', 80), row('move', 'Protect', 70), row('move', 'Ice Punch', 55), row('move', 'Rain Dance', 5), row('nature', 'Adamant', 50), row('nature', 'Jolly', 30),
  row('spread', '32 HP / 32 Atk / 2 SpD', 40), row('spread', 'Jolly 0/32/0/0/2/32', 35), row('teammate', 'Pelipper', 55), row('teammate', 'Kingdra', 20)] });
const usage = new U({ species: { swampert: Object.assign({ name: 'Swampert', rank: 3 }, swampert), pelipper: { name: 'Pelipper', rank: 1, lead: 62, items: [['Focus Sash', 50]], moves: [['Hurricane', 90]], teammates: [['Swampert', 70]], spreads: [], abilities: [], natures: [] } } });
const sp = (n, ab, extra) => Object.assign({ Name: n, Ability: ab, Attack: 110, 'Sp.Atk': 85, Moves: [] }, extra || {});
const mon = (uid, side, s, types) => ({ uid, side, speciesRec: s, types: types || ['Water'] });

test('parseSpread understands the common spread notations', () => {
  assert.deepEqual(U.parseSpread('32 HP / 0 Atk / 2 Def / 0 SpA / 0 SpD / 32 Spe').evs, { hp: 32, atk: 0, def: 2, spa: 0, spd: 0, spe: 32 });
  assert.deepEqual(U.parseSpread('HP 32 / SpA 32 / Spe 2').evs, { hp: 32, atk: 0, def: 0, spa: 32, spd: 0, spe: 2 });
  const j = U.parseSpread('Jolly 0/32/0/0/2/32'); assert.equal(j.nature, 'Jolly'); assert.equal(j.evs.spe, 32); assert.equal(j.evs.atk, 32);
  assert.equal(U.parseSpread('not a spread'), null); assert.equal(U.parseSpread(''), null);
});
test('entryFromRows accepts rows, bare arrays and grouped categories and sorts by usage', () => {
  assert.equal(swampert.items[0][0], 'Swampertite'); assert.equal(swampert.spreads.length, 2); assert.equal(swampert.spreads[1].nature, 'Jolly');
  const grouped = U.entryFromRows({ move: [{ name: 'Surf', percentage_value: 40 }], item: [{ name: 'Leftovers', percentage: '12.5%' }] });
  assert.deepEqual(grouped.moves, [['Surf', 40]]); assert.deepEqual(grouped.items, [['Leftovers', 12.5]]);
  assert.equal(U.entryFromRows([row('lead', 'x', 33)]).lead, 33); assert.equal(U.entryFromRows(null).items.length, 0);
});
test('UsageModel accessors: names match by Showdown id, popularity, lead, affinity', () => {
  assert.ok(usage.has('Swampert') && usage.has('swampert') && !usage.has('Nope'));
  assert.ok(Math.abs(usage.list('Swampert', 'items', 1)[0][1] - 0.6) < 1e-9);
  assert.ok(usage.popularity('Pelipper') > usage.popularity('Swampert') && usage.popularity('Nope') === 0);
  assert.equal(usage.leadRate('Pelipper'), 0.62); assert.equal(usage.leadRate('Swampert'), null);
  assert.equal(usage.affinity('Swampert', 'Pelipper'), 1); assert.equal(usage.affinity('Pelipper', 'Swampert'), 1); assert.equal(usage.affinity('Swampert', 'Kingdra') < 1, true);
});

const priors = { items: { 'Sitrus Berry': 3, '': 1 }, spreads: [{ id: 'fast', w: 1, evs: { spe: 32 }, off: 32 }] };
test('belief starts from real sets when usage exists and from priors.json when it does not', () => {
  const m = mon('1:0', 1, sp('Swampert', ['Torrent', 'Swift Swim']));
  const real = new global.Sim.BeliefTracker(priors, usage), b = real.get(m);
  const w = (f) => b.hyps.filter(f).reduce((a, h) => a + h.w, 0);
  assert.ok(Math.abs(w(() => true) - 1) < 1e-9); assert.ok(b.hyps.length <= 96);
  assert.ok(w((h) => h.item === 'Swampertite') > w((h) => h.item === 'Sitrus Berry'), 'Swampertite is the most used item');
  assert.ok(w((h) => h.ability === 'Swift Swim') > w((h) => h.ability === 'Torrent'));
  assert.ok(b.hyps.every((h) => h.spread.off == null), 'real spreads carry every stat, no "offence" shortcut');
  const old = new global.Sim.BeliefTracker(priors, null).get(m); assert.ok(old.hyps.every((h) => h.spread.off === 32 && h.nature === 'Hardy'));
  const noData = new global.Sim.BeliefTracker(priors, usage).get(mon('1:1', 1, sp('Kingdra', ['Swift Swim']))); assert.ok(noData.hyps.every((h) => h.spread.off === 32), 'unknown species falls back to the priors');
});
test('teammates: a weather setter on their team makes the weather-speed ability likelier', () => {
  const m = mon('1:0', 1, sp('Swampert', ['Torrent', 'Swift Swim'])), peli = mon('1:1', 1, sp('Pelipper', ['Drizzle'], { Moves: ['Hurricane'] })), dud = mon('1:1', 1, sp('Gyarados', ['Intimidate']));
  const pSwim = (mate) => { const T = new global.Sim.BeliefTracker(priors, usage); T.bt = { sides: [{ team: [] }, { team: [m, mate] }] }; return T.get(m).hyps.filter((h) => h.ability === 'Swift Swim').reduce((a, h) => a + h.w, 0); };
  assert.ok(pSwim(peli) > pSwim(dud) + 0.05);
});
test('item clause: a revealed item leaves their teammates\' beliefs', () => {
  const T = new global.Sim.BeliefTracker(priors, usage), a = mon('1:0', 1, sp('Swampert', ['Swift Swim'])), b = mon('1:1', 1, sp('Swampert', ['Swift Swim']));
  const pItem = (x, it) => T.get(x).hyps.filter((h) => h.item === it).reduce((s, h) => s + h.w, 0), before = pItem(b, 'Sitrus Berry');
  T.get(a); T.revealItem(a, 'Sitrus Berry'); assert.ok(pItem(b, 'Sitrus Berry') < before * 0.1);
  const c = mon('1:2', 1, sp('Swampert', ['Swift Swim'])); assert.ok(pItem(c, 'Sitrus Berry') < before * 0.1, 'also for a Pokemon first looked at afterwards');
});
test('likelyMoves: revealed moves first, then the species\' most used', () => {
  const T = new global.Sim.BeliefTracker(priors, usage), m = mon('1:0', 1, sp('Swampert', ['Swift Swim'])); T.get(m).moves.add('Muddy Water');
  assert.deepEqual(T.likelyMoves(m, 4), ['Muddy Water', 'Waterfall', 'Earthquake', 'Protect']);
  assert.equal(new global.Sim.BeliefTracker(priors, null).likelyMoves(m, 4), null, 'no usage: caller guesses from base stats');
});

// ---- ablation switches
const EFF = { raindance: { eff: {}, hand: { weather: 'rain' } } }, bk = { moveInfo: (r) => EFF[r.name.toLowerCase().replace(/[^a-z]/g, '')] || { eff: {}, hand: {} } };
const mv = (name, type, cls = 'Special', power = 90) => ({ name, type, damage_class: cls, power: cls === 'Status' ? null : power });
test('weather flag off: no setters, no dependence, no weather war', () => {
  const on = A.profileOf(bk, 'Swift Swim', ['Water'], [mv('Waterfall', 'Water', 'Physical')]);
  assert.ok(on.deps.rain >= 1 && on.swim === 'rain');
  const off = H.withFlags({ weather: false }, () => ({ p: A.profileOf(bk, 'Swift Swim', ['Water'], [mv('Waterfall', 'Water', 'Physical')]), s: A.profileOf(bk, 'Drizzle', ['Water'], [mv('Rain Dance', 'Water', 'Status')]), sp: A.speciesProfile({ Ability: ['Drizzle'], Moves: ['Rain Dance'] }, { move() {} }) }));
  assert.equal(off.p.deps.rain, 0); assert.equal(off.p.swim, null); assert.equal(off.s.setter, null); assert.equal(off.sp.setter, null);
  assert.equal(A.weatherSynergy([off.s, off.p]), 0, 'nothing to be synergistic about');
  assert.equal(A.profileOf(bk, 'Drizzle', ['Water'], []).setter, 'rain', 'flags are restored afterwards');
});
test('support flag off: utility vanishes from profiles', () => {
  const full = A.profileOf(bk, 'Prankster', ['Dark'], [mv('Taunt', 'Dark', 'Status'), mv('Encore', 'Normal', 'Status')]), off = H.withFlags({ support: false }, () => A.profileOf(bk, 'Prankster', ['Dark'], [mv('Taunt', 'Dark', 'Status'), mv('Encore', 'Normal', 'Status')]));
  assert.ok(full.util > 0.3 && full.prank); assert.equal(off.util, 0); assert.equal(off.prank, false);
});
test('counterLead flag off: no plans, every foe equally likely; on: plans that sum to 1', () => {
  const info = (score) => ({ score, prof: A.speciesProfile({ Ability: ['Pressure'], Moves: [] }, {}), off: 100, spe: 90, fo: false, tw: false, redirect: false });
  const infos = [info(90), info(80), info(70), info(60), info(50), info(40)];
  const off = H.withFlags({ counterLead: false }, () => A.foePlans(infos, 4, 2)); assert.equal(off.plans.length, 0); assert.ok(off.bring.every((p) => Math.abs(p - 4 / 6) < 1e-9));
  const on = A.foePlans(infos, 4, 2); assert.ok(on.plans.length > 0 && Math.abs(on.plans.reduce((a, p) => a + p.w, 0) - 1) < 1e-9);
});
test('usage priors move the opponent plans: a high lead rate raises the chance of that opening', () => {
  const base = (lead) => ({ score: 60, prof: A.speciesProfile({ Ability: ['Pressure'], Moves: [] }, {}), off: 100, spe: 90, fo: false, tw: false, redirect: false, lead, pop: 0.5, aff: null });
  const plain = A.foePlans([base(0), base(0), base(0), base(0), base(0), base(0)], 4, 2), led = A.foePlans([base(0.9), base(0), base(0), base(0), base(0), base(0)], 4, 2);
  const open0 = (m) => m.plans.filter((p) => p.leads.includes(0)).reduce((a, p) => a + p.w, 0); assert.ok(open0(led) > open0(plain) + 0.1);
});
test('withFlags restores the previous flags even when the callback throws', () => {
  assert.throws(() => H.withFlags({ weather: false }, () => { assert.equal(H.flags.weather, false); throw new Error('x'); })); assert.equal(H.flags.weather, true);
});
