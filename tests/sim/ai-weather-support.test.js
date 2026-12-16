const assert = require('node:assert/strict'); // Archetype + abstract-search checks; synthetic data only, no assets/ needed
const H = require('../../js/sim/ai/heuristic.js');
const W_ = require('../../js/sim/ai/hybrid/searchWorker.js');
const A = H.Archetype;
// --- fake battle for profileOf: moveInfo reads effects
const EFF = {
  electroshot: { eff: { charge: { skipWeather: 'rain' } }, hand: {} },
  hurricane: { eff: {}, hand: { accWeather: { rain: 'always', sun: 50 } } },
  raindance: { eff: {}, hand: { weather: 'rain' } },
};
const b = { moveInfo: (r) => EFF[r.name.toLowerCase().replace(/[^a-z]/g, '')] || { eff: {}, hand: {} } };
const mv = (name, type, cls = 'Special', power = 90) => ({ name, type, damage_class: cls, power: cls === 'Status' ? null : power });
const pelipper = A.profileOf(b, 'Drizzle', ['Water', 'Flying'], [mv('Hurricane', 'Flying', 'Special', 110), mv('Surf', 'Water'), mv('Tailwind', 'Flying', 'Status'), mv('Protect', 'Normal', 'Status')]);
const swampert = A.profileOf(b, 'Swift Swim', ['Water', 'Ground'], [mv('Waterfall', 'Water', 'Physical'), mv('Earthquake', 'Ground', 'Physical'), mv('Ice Punch', 'Ice', 'Physical'), mv('Protect', 'Normal', 'Status')]);
const archaludon = A.profileOf(b, 'Stamina', ['Steel', 'Dragon'], [mv('Electro Shot', 'Electric', 'Special', 130), mv('Flash Cannon', 'Steel'), mv('Draco Meteor', 'Dragon', 'Special', 130)]);
const metagross = A.profileOf(b, 'Clear Body', ['Steel', 'Psychic'], [mv('Meteor Mash', 'Steel', 'Physical'), mv('Zen Headbutt', 'Psychic', 'Physical')]);
const sableye = A.profileOf(b, 'Prankster', ['Dark', 'Ghost'], [mv('Will-O-Wisp', 'Fire', 'Status'), mv('Taunt', 'Dark', 'Status'), mv('Encore', 'Normal', 'Status'), mv('Quash', 'Dark', 'Status')]);
const sinistcha = A.profileOf(b, 'Hospitality', ['Grass', 'Ghost'], [mv('Life Dew', 'Water', 'Status'), mv('Rage Powder', 'Bug', 'Status'), mv('Matcha Gotcha', 'Grass')]);
console.log('pelipper', pelipper.setter, 'swampert deps', swampert.deps.rain.toFixed(2), 'archaludon deps', archaludon.deps.rain.toFixed(2), 'metagross', metagross.deps.rain);
console.log('sableye util', sableye.util.toFixed(2), 'sinistcha util', sinistcha.util.toFixed(2));
assert.equal(pelipper.setter, 'rain'); assert(swampert.deps.rain >= 1.2); assert(archaludon.deps.rain >= 0.6); assert(sableye.util > 0.5);
const rainTeam = [pelipper, swampert, archaludon, metagross], noPeli = [swampert, archaludon, metagross, sableye];
const syn = A.weatherSynergy(rainTeam), synNo = A.weatherSynergy(noPeli);
console.log('team synergy with Pelipper', syn.toFixed(0), 'without', synNo.toFixed(0)); assert(syn > 150 && synNo < 0);
const leadGood = A.leadSynergy([pelipper, swampert], [archaludon, metagross]), leadBad = A.leadSynergy([swampert, archaludon], [pelipper, metagross]), leadWorse = A.leadSynergy([swampert, archaludon], [metagross, sableye]);
console.log('lead Peli+Swampert', leadGood.toFixed(0), '| Swampert+Archaludon (Pelipper back)', leadBad.toFixed(0), '| no setter', leadWorse.toFixed(0));
assert(leadGood > 0 && leadBad < 0 && leadWorse < leadBad);

// --- worker model
const wk = W_;
const mk = (o) => Object.assign({ off: false, draw: null, protect: false, tail: false, room: false, slow: false, para: false, pri: 0, acc: 1, spread: false, ty: 'Normal', cat: 'S', sup: false, accw: null, chg: null, wx: null, fo: false, first: false, scr: null, heal: null, taunt: false, enc: false, quash: false, brn: 0, pivot: null, dm: 0 }, o);
const unit = (o) => Object.assign({ spe: 100, swm: null, setter: null, prank: false, hosp: false, dark: false, noBrn: false, guts: false, phys: 0, dep: {}, anti: {}, util: 0, supN: 0, boost: 0, moves: [], noPar: false, worth: 1, pow: 0.5 }, o);
// my side: Pelipper(0, back), Swampert(1), Archaludon(2), Sableye(3, back). foes: two physical attackers + 1 hidden
const swim = unit({ spe: 60, swm: 'rain', phys: 1, dep: { rain: 1.44 }, moves: [mk({ ty: 'Water', cat: 'P' })] });
const peli = unit({ spe: 65, setter: 'rain', dep: { rain: 0.4 }, moves: [mk({ ty: 'Flying', accw: { rain: 1 }, acc: 0.7 }), mk({ ty: 'Water' })] });
const arch = unit({ spe: 85, dep: { rain: 0.6 }, moves: [mk({ ty: 'Electric', chg: 'rain' })] });
const sab = unit({ spe: 50, prank: true, dark: true, util: 0.6, worth: 1.1, supN: 4, moves: [mk({ sup: true, brn: 1, acc: 0.85, cat: 'X' }), mk({ sup: true, taunt: true, cat: 'X' }), mk({ sup: true, quash: true, cat: 'X' }), mk({ sup: true, enc: true, cat: 'X' })] });
const foeA = unit({ spe: 90, phys: 1, pow: 0.7, moves: [mk({ cat: 'P' }), mk({ fo: true, first: true, pri: 3, cat: 'P' })] }), foeB = unit({ spe: 70, phys: 1, pow: 0.5, moves: [mk({ cat: 'P' })] });
const blank = { spe: 0, boost: 0, moves: [] };
const world = (wx0) => ({ wx0, scr0: [{ P: false, S: false }, { P: false, S: false }], tw: [0, 0],
  units: [[peli, swim, arch, sab], [foeA, foeB, blank]],
  dmg: [[[[0.2, 0.2, 0], [0.4, 0.4, 0]], [[0.3, 0.3, 0]], [[0.5, 0.5, 0]], [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]]],
        [[[0.3, 0.3, 0.3, 0.3], [0.35, 0.35, 0.35, 0.35]], [[0.3, 0.3, 0.3, 0.3]], []]] });
const baseState = (on0, wx) => ({ hp: [[1, 1, 1, 1], [1, 1, 1]], on: [on0, [0, 1]], tr: false, tail: [false, false], mul: [{}, {}], par: [{}, {}], ply: 0, guard: [{}, {}], wx: { w: wx, t: wx ? 4 : 0 }, brn: [{}, {}], scr: [{}, {}], taunt: [{}, {}], enc: [{}, {}], used: [{}, {}], dm: [{}, {}], last: [{}, {}] });
const W = world(null);
// 1) Swift Swim speed doubles in rain: Swampert (60) vs foeB (70)
const s0 = baseState([1, 2], null), s1 = baseState([1, 2], 'rain');
const feat0 = wk.features(W, s0), feat1 = wk.features(W, s1);
console.log('edge no rain', feat0[2], 'rain', feat1[2]); assert(feat1[2] > feat0[2]);
// 2) Electro Shot (chg rain) leaf: with rain the leaf extra is higher than without
const e0 = wk.leafExtra(W, s0), e1 = wk.leafExtra(W, s1);
console.log('leafExtra no rain', e0.toFixed(2), 'rain', e1.toFixed(2)); assert(e1 > e0 + 0.4);
// 3) Pelipper switch-in is a top-ranked action when Swampert+Archaludon are on field and weather is missing, and it resets weather in step
const acts = wk.actions(W, s0, 0, 10);
const switchIdx = acts.findIndex((j) => j.a.some((x) => x.to === 0));
console.log('rank of a Pelipper switch-in among joint actions:', switchIdx, 'p', acts[switchIdx] && acts[switchIdx].p.toFixed(2));
assert(switchIdx >= 0 && switchIdx <= 3);
const nextS = wk.step(W, s0, { a: [{ slot: 0, i: 1, to: 0, p: 0 }, { slot: 1, i: 2, mi: 0, ts: 0, p: 0 }] }, { a: [{ slot: 0, i: 0, mi: 0, ts: 0 }, { slot: 1, i: 1, mi: 0, ts: 1 }] });
console.log('weather after Pelipper switch-in', JSON.stringify(nextS.wx)); assert(nextS.wx.w === 'rain' && nextS.wx.t === 4);
// value of the position after bringing Pelipper vs after staying in (both attacking)
const idle = wk.step(W, s0, { a: [{ slot: 0, i: 1, mi: 0, ts: 0 }, { slot: 1, i: 2, mi: 0, ts: 0 }] }, { a: [{ slot: 0, i: 0, mi: 0, ts: 0 }, { slot: 1, i: 1, mi: 0, ts: 1 }] });
const vSwitch = wk.value(W, wk.step(W, s0, { a: [{ slot: 0, i: 1, to: 0 }, { slot: 1, i: 2, mi: 0, ts: 0 }] }, { a: [{ slot: 0, i: 0, mi: 0, ts: 0 }, { slot: 1, i: 1, mi: 0, ts: 1 }] }));
console.log('value: Pelipper in', vSwitch.toFixed(2), '| keep attacking w/o rain', wk.value(W, idle).toFixed(2));
// 4) Sableye support actions are ranked (not 0): Will-O-Wisp on physical foes, Taunt, Quash
const sabState = baseState([3, 1], 'rain');
const sacts = wk.actions(W, sabState, 0, 30).filter((j) => j.a[0].i === 3);
const ps = {}; sacts.forEach((j) => { const x = j.a[0]; if (x.mi !== undefined && (ps[x.mi] === undefined || j.p > ps[x.mi])) ps[x.mi] = x.p; });
console.log('Sableye move priorities (WoW,Taunt,Quash,Encore):', [0, 1, 2, 3].map((k) => (ps[k] == null ? 'n/a' : ps[k].toFixed(2))).join(' | '));
assert(ps[0] > 0.3);
// 5) burn: step applies burn to foe A; its physical output is halved afterwards
const afterWoW = wk.step(W, sabState, { a: [{ slot: 0, i: 3, mi: 0, ts: 0 }, { none: true }] }, { a: [{ slot: 0, i: 0, mi: 0, ts: 0 }, { none: true }] });
console.log('burn prob on foe A:', afterWoW.brn[1][0], '| foe dmg factor:', (1 - 0.5 * afterWoW.brn[1][0]).toFixed(2)); assert(afterWoW.brn[1][0] > 0.8);
// 6) Prankster Taunt/WoW fail on a Dark foe
const dkW = world(null); dkW.units[1][0] = Object.assign({}, foeA, { dark: true });
const afterDk = wk.step(dkW, sabState, { a: [{ slot: 0, i: 3, mi: 0, ts: 0 }, { none: true }] }, { a: [{ slot: 0, i: 0, mi: 0, ts: 0 }, { none: true }] });
assert(!afterDk.brn[1][0]); console.log('Prankster vs Dark: no burn ✓');
// 7) Fake Out flinch: foe A uses Fake Out (pri 3) on Swampert -> Swampert loses its move
const fo = wk.step(W, s0, { a: [{ slot: 0, i: 1, mi: 0, ts: 0 }, { none: true }] }, { a: [{ slot: 0, i: 0, mi: 1, ts: 0 }, { none: true }] });
assert(fo.hp[1][0] === 1 && fo.hp[0][1] < 1); console.log('Fake Out flinch ✓ (Swampert dealt no damage, took', (1 - fo.hp[0][1]).toFixed(2) + ')');
// 8) full search runs and returns a distribution
const res = wk.search([world(null), world(null)], s0, 60); assert(res.p.length === res.mine.length && Math.abs(res.p.reduce((a, b) => a + b, 0) - 1) < 1e-6);
const top = res.mine[res.p.indexOf(Math.max(...res.p))]; console.log('search top choice:', JSON.stringify(top.a.map((x) => x.to !== undefined ? 'switch->' + x.to : 'move ' + x.mi)));
console.log('ALL OK');
// ---------------- counter-lead model: opponent plans, weather war, Mega abilities, public-only species profile
{
  const sp = (Name, Ability, Moves) => ({ Name, Ability, Moves });
  const torkoal = A.speciesProfile(sp('Torkoal', ['Drought'], ['Eruption', 'Protect']), {}), ninetales = A.speciesProfile(sp('Ninetales', ['Flash Fire', 'Drought'], ['Fake Out']), {});
  assert.equal(torkoal.setter, 'sun'); assert.equal(torkoal.setterStrength, 1); assert.equal(ninetales.setterStrength, 0.85);
  const peli = (spe) => ({ prof: pelipper, spe });
  // Drizzle (Speed 65) vs Drought (Speed 20): the slower setter activates last and keeps its weather
  const w1 = A.weatherWar([peli(65)], [{ prof: torkoal, spe: 20 }], false), w2 = A.weatherWar([peli(65)], [{ prof: torkoal, spe: 120 }], false), w3 = A.weatherWar([peli(65)], [{ prof: torkoal, spe: 20 }], true);
  console.log('war: slow Torkoal ->', w1.w, '| fast Torkoal ->', w2.w, '| Trick Room ->', w3.w);
  assert(w1.w === 'sun' && w1.side === 1 && w2.w === 'rain' && w2.side === 0 && w3.w === 'rain');
  assert.equal(A.weatherWar([{ prof: metagross, spe: 70 }], [{ prof: metagross, spe: 70 }], false).w, null);
  // foe plans: six foes, they bring four and open two. A sun pair (Torkoal + a Chlorophyll sweeper) with a strong score should be the likely opening
  const mkI = (score, prof, extra) => Object.assign({ score, prof, off: 110, spe: 80, fo: false, tw: false, redirect: false }, extra || {});
  const venusaur = A.profileOf(b, 'Chlorophyll', ['Grass'], [mv('Solar Beam', 'Grass', 'Special', 120)]);
  const infos = [mkI(95, torkoal), mkI(90, venusaur), mkI(70, metagross), mkI(65, sableye), mkI(60, swampert), mkI(55, archaludon)];
  const { plans, bring } = A.foePlans(infos, 4, 2);
  const totalW = plans.reduce((a, p) => a + p.w, 0), totalB = bring.reduce((a, b) => a + b, 0);
  console.log('plans', plans.length, 'sum w', totalW.toFixed(3), 'bring probs', bring.map((x) => x.toFixed(2)).join(' '));
  assert(Math.abs(totalW - 1) < 1e-9 && Math.abs(totalB - 4) < 1e-9 && plans.length === 15 * 6);
  const leadP = {}; plans.forEach((p) => { const k = p.leads.slice().sort().join('+'); leadP[k] = (leadP[k] || 0) + p.w; });
  const best = Object.entries(leadP).sort((x, y) => y[1] - x[1])[0]; console.log('most likely opening', best[0], best[1].toFixed(2));
  assert(best[0] === '0+1' && bring[0] > bring[5]);
  // Mega Stone holders count with the Mega ability (Mega Swampert is Swift Swim)
  const data = { megaFormeFor: (n, item) => (n === 'Swampert' && item === 'Swampertite' ? { Name: 'Swampert-Mega', Ability: ['Swift Swim'] } : null) };
  assert.equal(A.formAbility(data, { mega: false, item: 'Swampertite', baseRec: { Name: 'Swampert' }, ability: 'Torrent' }), 'Swift Swim');
  assert.equal(A.formAbility(data, { mega: false, item: 'Leftovers', baseRec: { Name: 'Swampert' }, ability: 'Torrent' }), 'Torrent');
  assert.equal(A.profileOf(b, 'Swift Swim', ['Water'], []).swim, 'rain');
  console.log('COUNTER-LEAD OK');
}


// ---------------- Intimidate-style entry drops: who profits, who suffers (by ability behaviour only, no species names)
{
  const dat = { ability: (n) => ({ Sneer: { name: 'Sneer', description: 'Lowers the Speed of all opposing foes when it enters battle.' }, Stubborn: { name: 'Stubborn', description: 'Not affected by Intimidate.' } })[n] || null };
  const R = (ab) => A.dropReactionOf(dat, ab), entry = A.entryDropOf(dat, 'Intimidate');
  assert.deepEqual(entry, { atk: -1 });
  const v = (ab, phys) => A.dropOutcome(R(ab), phys, entry);
  const table = { 'physical, no reaction': v('Blaze', 1), 'special, no reaction': v('Blaze', 0), 'Defiant physical': v('Defiant', 1), 'Competitive special': v('Competitive', 0), 'Contrary physical': v('Contrary', 1),
    'Clear Body physical': v('Clear Body', 1), 'Mirror Armor physical': v('Mirror Armor', 1), 'Guard Dog physical': v('Guard Dog', 1), 'Hyper Cutter physical': v('Hyper Cutter', 1), 'Competitive PHYSICAL (wasted)': v('Competitive', 1), 'text-detected blocker': v('Stubborn', 1) };
  Object.keys(table).forEach((k) => console.log('  ' + k.padEnd(32), table[k].toFixed(2)));
  assert(table['physical, no reaction'] < -0.2 && Math.abs(table['special, no reaction']) < 0.06);
  ['Defiant physical', 'Competitive special', 'Contrary physical', 'Guard Dog physical'].forEach((k) => assert(table[k] > 0.3, k));
  ['Clear Body physical', 'Hyper Cutter physical', 'text-detected blocker'].forEach((k) => assert(Math.abs(table[k]) < 1e-9, k));
  assert(table['Mirror Armor physical'] > 0.2 && table['Competitive PHYSICAL (wasted)'] < table['Competitive special']);
  // a foe species with an entry-drop ability is predicted to run it; a pair without one is not
  const intimSp = A.speciesProfile({ Name: 'X', Ability: ['Blaze', 'Intimidate'], Moves: ['Fake Out'] }, { ability: () => null }), plain = A.speciesProfile({ Name: 'Y', Ability: ['Pressure'], Moves: [] }, { ability: () => null });
  const ent = A.entryOf([intimSp, plain]); assert(ent && ent.p >= 0.85 && ent.map.atk === -1); assert.equal(A.entryOf([plain, plain]), null);
  // a lead pair is ranked by expected output change: with Intimidate likely, Defiant+Competitive leads beat two plain physical attackers
  const score = (leads) => leads.reduce((x, [ab, ph]) => x + A.dropOutcome(R(ab), ph, ent.map), 0) * ent.p;
  assert(score([['Defiant', 1], ['Competitive', 0]]) > score([['Blaze', 1], ['Blaze', 1]]) + 0.8);
  console.log('INTIMIDATE-RESPONSE OK');
}
