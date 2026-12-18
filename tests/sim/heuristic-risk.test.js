'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require('./helpers.js').loadSim().HeuristicAI.Tactics;

test('weather switches cost more without payoff and when they amplify super-effective attacks', () => {
  assert.ok(T.weatherSwitchPenalty(0, 1, 0) > T.weatherSwitchPenalty(1, 1, 0));
  assert.ok(T.weatherSwitchPenalty(0, 1, 0.5) > T.weatherSwitchPenalty(0, 1, 0));
  assert.equal(T.weatherSwitchPenalty(0, 0, 0), 0);
});

test('priority danger favors preserving useful disruption with an expendable reserve', () => {
  assert.equal(T.priorityPressure([{ priority: 0, ko: 1, frac: 1 }]), 0);
  assert.equal(T.priorityPressure([{ priority: 1, ko: 1, frac: 1 }]), 1);
  assert.ok(T.priorityPressure([{ priority: 1, ko: 0, frac: 0.7 }]) > 0);
  assert.ok(T.sacrificeBonus(1, 1, 1, 1.5, 0.5) > 0);
  assert.equal(T.sacrificeBonus(1, 1, 0, 1.5, 0.5), 0);
  assert.equal(T.sacrificeBonus(1, 1, 1, 0.5, 1.5), 0);
});

test('follow-up risk distinguishes chip, two-hit ranges and immediate KOs', () => {
  const attack = [{ hit: 0.8, rolls: [0.45, 0.5, 0.55, 0.6] }];
  assert.equal(T.nextHitRisk(attack, 1), 0);
  assert.ok(Math.abs(T.nextHitRisk(attack, 0.5) - 0.6) < 1e-9);
  assert.equal(T.nextHitRisk(attack, 0.4), 0.8);
});
