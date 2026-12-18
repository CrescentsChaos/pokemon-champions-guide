'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const W = require('../../js/sim/ai/hybrid/searchWorker.js');
const { betterShadow, shouldPromote } = require('../../scripts/train-hybrid.js');
const Usage = require('../../js/sim/ai/hybrid/usage.js');
require('../../js/sim/ai/hybrid/beliefTracker.js');

test('HP-dependent attacks change damage as the simulated state changes', () => {
  const move = { hpMode: 'user', basePower: 150, cat: 'S', acc: 1 };
  const world = { units: [[{ moves: [move] }], [{ moves: [] }]], dmg: [[[[0.6]]], [[]]], refHp: [[1], [1]] };
  const state = { hp: [[1], [1]], on: [[0], [0]], wx: { w: null, t: 0 } };
  assert.equal(W.hitDmg(world, state, 0, 0, 0, 0), 0.6);
  state.hp[0][0] = 0.5;
  assert.ok(Math.abs(W.hitDmg(world, state, 0, 0, 0, 0) - 0.3) < 1e-9);
  move.hpMode = 'target'; move.basePower = 100;
  state.hp[1][0] = 0.25;
  assert.ok(Math.abs(W.hitDmg(world, state, 0, 0, 0, 0) - 0.15) < 1e-9);
});

test('pool sets retain item and spread correlations and condition on revealed moves', () => {
  const mon = { uid: '1:0', side: 1, speciesRec: { Name: 'Test', Ability: ['A'] }, types: ['Normal'] };
  const pool = { species: { test: { sets: [
    { item: 'Choice Scarf', ability: 'A', nature: 'Jolly', evs: { spe: 32 }, moves: ['Strike'], count: 2 },
    { item: 'Leftovers', ability: 'A', nature: 'Bold', evs: { def: 32 }, moves: ['Protect'], count: 1 }
  ] } } };
  const T = new globalThis.Sim.BeliefTracker({}, new Usage({ species: {} }), pool);
  assert.equal(T.get(mon).hyps[0].item, 'Choice Scarf');
  const bt = { log: [{ kind: 'move', mon: '1:0', move: 'Protect', turn: 1 }], sides: [{ team: [] }, { team: [mon] }], data: { move: () => null } };
  T.update(bt, 0);
  assert.equal(T.sample(mon, () => 0.5).item, 'Leftovers');
  assert.deepEqual(T.likelyMoves(mon, 1), ['Protect']);
});

test('ladder ability and move data work when item rows are absent', () => {
  const usage = new Usage({ species: { test: { name: 'Test', items: [], abilities: [['A', 100]], moves: [['Strike', 100]], spreads: [] } } });
  const mon = { uid: '1:0', side: 1, speciesRec: { Name: 'Test', Ability: ['A'] }, types: ['Normal'] };
  const T = new globalThis.Sim.BeliefTracker({ items: { Wrong: 1 } }, usage);
  assert.equal(T.get(mon).hyps[0].item, '');
  assert.equal(T.get(mon).hyps[0].ability, 'A');
});

test('shadow ranking accepts noisy results without relaxing the shipping gate', () => {
  const noisy = { blocks: 5, score: 0.6, lo: 0.4, elo: 70, illegal: 0, fallbacks: 0 };
  assert.equal(betterShadow(noisy, { elo: 20 }), true);
  assert.equal(betterShadow({ ...noisy, illegal: 1 }, null), false);
  assert.equal(shouldPromote(noisy, { minBlocks: 10, minLo: 0.5, minScore: 0.52 }), false);
});

test('Protect streaks decay after a different turn while history persists', () => {
  const world = { units: [[{ moves: [{ protect: true }] }], [{ moves: [] }]] };
  const state = { hp: [[1], [1]], on: [[0], [0]], guard: [{}, {}], switches: [[0], [0]], protects: [[0], [0]], streak: [{}, {}] };
  const protect = { a: [{ i: 0, mi: 0, slot: 0, protect: true }] }, pass = { a: [{ none: true }] };
  const first = W.step(world, state, protect, pass), second = W.step(world, first, protect, pass);
  assert.equal(first.guard[0][0], 1);
  assert.equal(second.guard[0][0], 1 / 3);
  const third = W.step(world, second, pass, pass);
  assert.equal(third.streak[0][0], undefined);
  assert.equal(third.protects[0][0], 2);
});

test('batched and synchronous search agree across differing sampled worlds', async () => {
  const unit = () => ({ spe: 100, boost: 0, moves: [{ cat: 'S', acc: 1, pri: 0 }, { cat: 'S', acc: 1, pri: 0 }] });
  const world = (a, b) => ({ units: [[unit()], [unit()]], dmg: [[[[a], [b]]], [[[0.2], [0.3]]]] });
  const state = { hp: [[1], [1]], on: [[0], [0]], guard: [{}, {}], switches: [[0], [0]], protects: [[0], [0]], wx: { w: null, t: 0 } };
  const worlds = [world(0.8, 0.1), world(0.1, 0.8)];
  W.setNet(null);
  const sync = W.search(worlds, state, 1000, 1);
  const batch = await W.searchBatched(worlds, state, 1000, 1, () => { throw Error('unexpected net'); });
  assert.deepEqual(batch.mine, sync.mine);
  batch.u.forEach((v, i) => assert.ok(Math.abs(v - sync.u[i]) < 1e-9));
});

test('sampled tree shares root visits across worlds and agrees with batched evaluation', async () => {
  const unit = () => ({ spe: 100, boost: 0, moves: [{ cat: 'S', acc: 1, pri: 0 }, { cat: 'S', acc: 1, pri: 0 }] });
  const world = (a, b) => ({ units: [[unit()], [unit()]], dmg: [[[[a], [b]]], [[[0.2], [0.3]]]] });
  const state = { hp: [[1], [1]], on: [[0], [0]], guard: [{}, {}], switches: [[0], [0]], protects: [[0], [0]], wx: { w: null, t: 0 } };
  const worlds = [world(0.8, 0.1), world(0.1, 0.8)];
  W.setNet(null);
  const sync = W.sampledSearch(worlds, state, 1000, 32);
  const batch = await W.sampledSearchBatched(worlds, state, 1000, 32, () => { throw Error('unexpected net'); });
  assert.deepEqual(batch, sync);
  assert.equal(sync.visits.reduce((a, b) => a + b, 0), 32);
  assert.ok(sync.p.every((p) => p >= 0));
  assert.ok(Math.abs(sync.p.reduce((a, b) => a + b, 0) - 1) < 1e-9);
});

test('learned value is independent of the hand-written leaf score', () => {
  const unit = () => ({ spe: 100, boost: 0, moves: [{ cat: 'S', acc: 1, pri: 0 }] });
  const world = { units: [[unit()], [unit()]], dmg: [[[[0.8]]], [[[0.2]]]] };
  const state = { hp: [[1], [0.5]], on: [[0], [0]], guard: [{}, {}], wx: { w: null, t: 0 } };
  W.setNet({ layers: [{ w: [[0]], b: [0.4] }] });
  try {
    assert.equal(W.value(world, state), 1);
    assert.equal(W.value(world, { ...state, hp: [[0.2], [1]] }), 1);
  } finally { W.setNet(null); }
});

test('ladder identifies speed control and offensive archetypes from public team data', () => {
  const { archetypes, report } = require('../../scripts/eval-ladder.js');
  const S = require('./helpers.js').loadSim();
  const team = { slots: ['Garchomp', 'Dragonite', 'Salamence'].map((species) => ({ species, moves: ['Trick Room', 'Tailwind'] })) };
  assert.equal(archetypes(S, team)['Trick Room'], true);
  assert.equal(archetypes(S, team).Tailwind, true);
  const r = report([{ score: 0.75, games: [1, 1, 1, 0], turns: 40 }, { score: 0.5, games: [1, 1, 0, 0], turns: 40 }]);
  assert.equal(r.games, 8);
  assert.equal(r.eloCI.length, 2);
});
