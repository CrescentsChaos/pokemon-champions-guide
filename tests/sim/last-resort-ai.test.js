'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const AI = H.loadSim().HeuristicAI;
const W = require('../../js/sim/ai/hybrid/searchWorker.js');

test('two-move Kangaskhan opens with Fake Out and follows with Last Resort', () => {
  const bt = H.rig(H.battle([
    H.slot('Kangaskhan', { moves: ['Fake Out', 'Last Resort'] }),
    H.slot('Snorlax', { moves: ['Splash'] })
  ], [H.slot('Blastoise', { moves: ['Splash'] }), H.slot('Venusaur', { moves: ['Splash'] })], { rules: { bring: 2 } }));
  const choose = () => AI.choose(bt, 0, () => 0);
  let c = choose();
  assert.equal(c[0].moveIndex, 0);
  H.turn(bt, c, [H.mv(0), H.mv(0)]);
  c = choose();
  assert.equal(c[0].moveIndex, 1);
  H.turn(bt, c, [H.mv(0), H.mv(0)]);
  assert.ok(bt.log.some((e) => e.move === 'Last Resort'));
});

test('Last Resort unlocks after a Fake Out attempt against a Ghost', () => {
  const bt = H.rig(H.battle([
    H.slot('Kangaskhan', { moves: ['Fake Out', 'Last Resort'] }), H.slot('Snorlax', { moves: ['Splash'] })
  ], [H.slot('Gengar', { moves: ['Splash'] }), H.slot('Gholdengo', { moves: ['Splash'] })], { rules: { bring: 2 } }));
  H.turn(bt, [H.mv(0, H.T(1, 0)), H.mv(0)], [H.mv(0), H.mv(0)]);
  assert.equal(AI.choose(bt, 0, () => 0)[0].moveIndex, 1);
});

test('search unlocks Last Resort after an attempt and resets it on switching', () => {
  const world = {
    units: [[{ spe: 100, moves: [{ first: true, pri: 3, acc: 1 }, { lr: true, pri: 0, acc: 1 }] }, { spe: 90, moves: [{ pri: 0, acc: 1 }] }],
      [{ spe: 80, moves: [{ pri: 0, acc: 1 }] }]],
    dmg: [[[[0.1], [0.5]], [[0.1]]], [[[0.1, 0.1]]]]
  };
  const state = { hp: [[1, 1], [1]], on: [[0], [0]], switches: [[0, 0], [0]], protects: [[0, 0], [0]] };
  const indices = (s) => W.actions(world, s, 0, 100).flatMap((j) => j.a).map((a) => a.mi);
  const pass = { a: [{ none: true }] };
  assert.ok(!indices(state).includes(1));
  const after = W.step(world, state, { a: [{ slot: 0, i: 0, mi: 0, ts: 0 }] }, pass);
  assert.ok(indices(after).includes(1));
  assert.ok(!indices(after).includes(0));
  const switched = W.step(world, after, { a: [{ slot: 0, i: 0, to: 1 }] }, pass);
  const returned = W.step(world, switched, { a: [{ slot: 0, i: 1, to: 0 }] }, pass);
  assert.ok(!indices(returned).includes(1));
  assert.ok(indices(returned).includes(0));
});
