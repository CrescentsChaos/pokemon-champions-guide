'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const AI = H.loadSim().HeuristicAI;
const { comboIndices, leadPairTags, answerCoverage } = AI.Tactics;

test('lead spread risk requires the same attack to threaten both slots', () => {
  const risk = AI.Tactics.leadSpreadRisk;
  const attacks = [[{ weight: 1, hits: [0.8, 0.7, 0.1] }, { weight: 1, hits: [0.1, 0.2, 0.9] }]];
  assert.ok(risk(attacks, [0, 1], [0]) > 0.5);
  assert.equal(risk(attacks, [0, 2], [0]), 0);
});

test('combination indices are reused by size and cannot be mutated', () => {
  const rows = comboIndices(6, 4);
  assert.equal(rows.length, 15);
  assert.equal(rows, comboIndices(6, 4));
  assert.ok(Object.isFrozen(rows) && Object.isFrozen(rows[0]));
  assert.equal(comboIndices(8, 3).length, 56);
  assert.equal(comboIndices(2, 3).length, 0);
  assert.equal(comboIndices(4, 0).length, 1);
});

test('lead tags identify support and weather synergy', () => {
  const tags = leadPairTags([
    { tw: true, redirect: true, disrupt: true, setter: 'rain', off: 90 },
    { off: 120, deps: { rain: 0.8 } }
  ]);
  assert.ok(tags.speed && tags.redirect && tags.disruption);
  assert.deepEqual(tags.weather, ['rain']);
  assert.ok(tags.bonus > 0);
});

test('endgame coverage rewards separate answers to the opposing back two', () => {
  const table = [[0.9, 0.9], [-0.7, -0.7], [0.8, 0.8]];
  assert.ok(answerCoverage(table, [0, 2], [0, 1]) > answerCoverage(table, [0, 1], [0, 1]));
  assert.ok(answerCoverage(table, [1], [0, 1]) < 0);
});

test('opponent plans remain normalized with a different bring and lead count', () => {
  const prof = AI.Archetype.speciesProfile({ Ability: ['Pressure'], Moves: [] }, {});
  const infos = Array.from({ length: 8 }, (_, i) => ({ score: 60 + i, off: 100, prof }));
  const { plans, bring } = AI.Archetype.foePlans(infos, 3, 1);
  assert.equal(plans.length, 56 * 3);
  assert.ok(Math.abs(plans.reduce((s, p) => s + p.w, 0) - 1) < 1e-9);
  assert.ok(Math.abs(bring.reduce((a, b) => a + b, 0) - 3) < 1e-9);
});
'use strict';
