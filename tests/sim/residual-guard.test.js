'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const residual = H.loadSim().HeuristicAI.Tactics.residualOutcome;
const W = require('../../js/sim/ai/hybrid/searchWorker.js');

test('weather can KO before Leftovers heals, and expires on its final turn', () => {
  const bt = H.battle([H.slot('Blissey', { item: 'Leftovers' }), H.slot('Snorlax')],
    [H.slot('Gengar'), H.slot('Blastoise')], { rules: { bring: 2 } });
  const m = bt.sides[0].active[0];
  bt.field.weather = 'sand'; bt.field.weatherTurns = 3;
  assert.equal(residual(bt, m, 1, false), 0);
  bt.field.weatherTurns = 1;
  assert.ok(residual(bt, m, 1, false) > 1);
});

test('search applies entry hazards and residual KOs to switches', () => {
  const world = { units: [[{ moves: [], res: {} }, { moves: [], res: { entry: 0.25, sand: false, heal: true } }],
    [{ moves: [], res: { sand: true } }]] };
  const state = { hp: [[1, 0.3], [1]], on: [[0], [0]], switches: [[0, 0], [0]], protects: [[0, 0], [0]], wx: { w: 'sand', t: 3 } };
  const next = W.step(world, state, { a: [{ slot: 0, i: 0, to: 1 }] }, { a: [{ none: true }] });
  assert.equal(next.hp[0][1], 0);
});

test('search prefers the unguarded target when damage is equal', () => {
  const world = { units: [[{ moves: [{ pri: 0, acc: 1 }] }],
    [{ moves: [{ protect: true, sup: true }] }, { moves: [] }]],
    dmg: [[[[0.5, 0.5]]], [[], []]] };
  const state = { hp: [[1], [1, 1]], on: [[0], [0, 1]], streak: [{}, {}] };
  const rows = W.actions(world, state, 0, 20);
  assert.equal(rows[0].a[0].ts, 1);
});
