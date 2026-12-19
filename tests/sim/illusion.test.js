'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const VM = require('../../js/sim/ui/viewmodel.js');
require('../../js/sim/ai/hybrid/beliefTracker.js');
const Tracker = globalThis.Sim.BeliefTracker;

test('Illusion appears as the last healthy teammate until direct damage', () => {
  const bt = H.rig(H.battle([
    H.slot('Zoroark', { ability: 'Illusion', moves: ['Night Daze', 'Protect'] }),
    H.slot('Snorlax', { moves: ['Splash'] }), H.slot('Blastoise'), H.slot('Incineroar')
  ], [H.slot('Blissey', { moves: ['Tackle', 'Splash'] }), H.slot('Venusaur', { moves: ['Splash'] })], { rules: { bring: 4 } }));
  const z = bt.sides[0].active[0], view = () => bt.visibleMon(z, 1);
  assert.equal(view().speciesRec.Name, 'Incineroar');
  const entry = bt.log.find((e) => e.kind === 'switch' && e.mon === z.uid);
  assert.equal(entry.species, 'Incineroar');
  assert.ok(!entry.text.includes('Zoroark'));
  const tracker = new Tracker({}); tracker.update(bt, 1);
  assert.equal(tracker.get(view()).species, 'Incineroar');
  H.turn(bt, [H.mv(0, H.T(1, 0)), H.mv(0)], [H.mv(1), H.mv(0)]);
  assert.ok(z.illusion);
  tracker.update(bt, 1);
  assert.equal(tracker.get(tracker.view(bt, z, 1)).species, 'Zoroark');
  H.turn(bt, [H.mv(0, H.T(1, 0)), H.mv(0)], [H.mv(0, H.T(0, 0)), H.mv(0)]);
  assert.equal(z.illusion, null);
  assert.equal(view().speciesRec.Name, 'Zoroark');
  assert.ok(bt.log.some((e) => e.illusionReveal && e.mon === z.uid));
  tracker.update(bt, 1);
  assert.equal(tracker.get(tracker.view(bt, z, 1)).species, 'Zoroark');
});

test('Illusion survives indirect damage and resets on switching', () => {
  const bt = H.battle([H.slot('Zoroark', { ability: 'Illusion', moves: ['Protect'] }), H.slot('Snorlax'),
    H.slot('Blastoise'), H.slot('Incineroar')], [H.slot('Gengar'), H.slot('Venusaur')], { rules: { bring: 4 } });
  const z = bt.sides[0].active[0];
  bt.damage(z, 1, 'chip', { indirect: true });
  assert.ok(z.illusion);
  H.turn(bt, [H.sw(2), H.mv(0, H.T(1, 0))], [H.mv(0, H.T(0, 1)), H.mv(0, H.T(0, 1))]);
  assert.equal(z.illusion, null);
  assert.equal(z.name, 'Zoroark');
});

test('switching swaps party positions before selecting the Illusion disguise', () => {
  const bt = H.battle([H.slot('Snorlax'), H.slot('Blastoise'), H.slot('Zoroark', { ability: 'Illusion' })],
    [H.slot('Gengar'), H.slot('Venusaur')], { rules: { bring: 3 } });
  H.turn(bt, [H.sw(2), H.mv(0, H.T(1, 0))], [H.mv(0, H.T(0, 1)), H.mv(0, H.T(0, 1))]);
  assert.equal(bt.sides[0].active[0].illusion.species, 'Snorlax');
});

test('Illusion uses the disguise Pokemon current forme for its sprite', () => {
  const bt = H.battle([
    H.slot('Garchomp', { moves: ['Tackle'] }), H.slot('Snorlax', { moves: ['Tackle'] }),
    H.slot('Zoroark', { ability: 'Illusion', moves: ['Night Daze'] }),
    H.slot('Castform', { ability: 'Forecast', moves: ['Tackle'] })
  ], [H.slot('Blissey', { moves: ['Splash'] }), H.slot('Venusaur', { moves: ['Splash'] })], { rules: { bring: 4 } });
  const castform = bt.sides[0].team.find((mon) => mon.baseRec.Name === 'Castform');
  assert.ok(bt.changeForme(castform, 'Castform-Sunny'));

  H.turn(bt, [H.sw(2), H.mv(0, H.T(1, 0))], [H.mv(0), H.mv(0)]);
  const zoroark = bt.sides[0].active[0];
  assert.equal(zoroark.illusion.species, 'Castform-Sunny');
  assert.equal(VM.monView(bt, zoroark, 1).spriteName, 'Castform-Sunny');
});
