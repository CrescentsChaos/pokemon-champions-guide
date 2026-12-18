'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { shapedTarget, explorationAt, sprt } = require('../../scripts/train-hybrid.js');
const SW = require('../../js/sim/ai/hybrid/searchWorker.js');

test('shaped value targets stay normalized and retain terminal win/loss direction', () => {
  for (const features of [[4, 4, 1, 0, 10], [-4, -4, -1, 0, -10]]) {
    const win = shapedTarget(features, 1), loss = shapedTarget(features, -1);
    assert.ok(win >= 0.8 && win <= 1);
    assert.ok(loss >= -1 && loss <= -0.8);
  }
  assert.ok(shapedTarget([0, 0, 0, 0, 0], 0) === 0);
});

test('exploration anneals from its configured start to final rate', () => {
  const cfg = { rounds: 5, explore: 0.2, exploreFinal: 0.02 };
  assert.equal(explorationAt(cfg, 1), 0.2);
  assert.ok(Math.abs(explorationAt(cfg, 5) - 0.02) < 1e-12);
  assert.ok(explorationAt(cfg, 3) < 0.2 && explorationAt(cfg, 3) > 0.02);
});

test('SPRT evidence distinguishes progress from inconclusive results', () => {
  const strong = sprt({ W: 80, L: 20, T: 0 }), even = sprt({ W: 50, L: 50, T: 0 });
  assert.ok(strong.llr > even.llr);
  assert.equal(strong.decision, 'supports improvement');
  assert.equal(even.decision, 'inconclusive');
});

test('doubles features retain exact party HP and switch/protect history', () => {
  const unit = () => ({ spe: 100, pow: 0.5, worth: 1, moves: [{ spread: true, acc: 1, ty: 'Normal', cat: 'S' }], dep: {} });
  const W = {
    units: [[unit(), unit()], [unit(), unit()]], tw: [0, 0],
    dmg: Array.from({ length: 2 }, () => Array.from({ length: 2 }, () => [[0.2, 0.3]])),
    eff: Array.from({ length: 2 }, () => Array.from({ length: 2 }, () => [1, 1])),
    scr0: [{ P: false, S: false }, { P: false, S: false }], scrT: [{ P: 0, S: 0 }, { P: 0, S: 0 }]
  };
  const state = {
    hp: [[0.75, 0.5], [1, 0.25]], on: [[0, 1], [0, 1]], tr: false, tail: [false, false], mul: [{}, {}],
    wx: { w: null, t: 0 }, terr: null, tera: { ready: [false, false], on: [{}, {}] },
    guard: [{}, {}], switches: [[2, 1], [0, 3]], protects: [[1, 0], [0, 2]],
    scr: [{ P: 0, S: 0 }, { P: 0, S: 0 }], stat: [{}, {}], par: [{}, {}], brn: [{}, {}]
  };
  const x = SW.features(W, state), get = (name) => x[SW.FEATURE_NAMES.indexOf(name)];
  assert.equal(x.length, SW.NFEAT);
  assert.equal(get('hpMine1'), 0.75);
  assert.equal(get('hpFoe2'), 0.25);
  assert.equal(get('switchHistoryMine'), 3 / 8);
  assert.equal(get('protectHistoryFoe'), 2 / 8);
  assert.ok(get('spreadDamageMine') > 0);
});
