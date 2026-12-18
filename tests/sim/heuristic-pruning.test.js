'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { pruneCandidates, retargetedThreat, forecastIncoming, damageDistribution, addDamage, damageSummary } = require('./helpers.js').loadSim().HeuristicAI.Tactics;

test('pruning preserves roles and targets even when their solo scores are low', () => {
  const ctx = { battle: { moveInfo: (r) => ({ eff: { forceSwitch: r.name === 'U-turn' ? { target: 'user' } : null } }) } };
  const attack = (slot, self, name = 'Tackle', spread = false) => ({
    kind: 'move', tag: 'attack', target: spread ? null : { side: 1, slot }, self, hits: [], rec: { name }, spread
  });
  const a = [attack(0, 100), attack(0, 90), attack(0, 80), attack(1, 10),
    attack(0, 5, 'U-turn'), attack(0, 1, 'Surf', true)];
  const guards = ['protect', 'wideguard', 'quickguard', 'speed', 'redirect', 'setup', 'hh']
    .map((tag) => ({ kind: 'move', tag, self: -30, hits: [] }));
  const switches = [3, 2, 1].map((self) => ({ kind: 'switch', tag: 'switch', self, hits: [] }));
  const kept = pruneCandidates(ctx, a.concat(guards, switches));
  guards.forEach((c) => assert.ok(kept.includes(c), c.tag));
  [a[0], a[1], a[3], a[4], a[5], switches[0], switches[1]].forEach((c) => assert.ok(kept.includes(c)));
  assert.ok(!kept.includes(a[2]) && !kept.includes(switches[2]));
});

test('joint threat estimate rewards blocking spread and accounts for redirection', () => {
  const f = { uid: '1:0', atk: { spe: 100 } };
  const ctx = { foes: [f], pb: { effectiveSpeed: (m) => m.spe }, battle: { field: {} }, cache: new Map() };
  const unit = (frac, spread) => ({ mon: { uid: String(frac), spe: 90, hp: 100, maxHp: 100 }, thr: { [f.uid]: {
    options: [{ name: spread ? 'Surf' : 'Tackle', frac, ko: 0, hit: 1, priority: 0, spread, rolls: [frac] }]
  } } });
  const x = { tag: 'setup', u: unit(0.8, true) }, y = { tag: 'setup', u: unit(0.3, true) };
  assert.equal(retargetedThreat(ctx, [x, y]), 0);
  assert.ok(retargetedThreat(ctx, [x, { ...y, tag: 'wideguard' }]) > 0);
});

test('damage rolls combine into focus-fire KOs and respect move order', () => {
  const d = damageDistribution({ rolls: [0.7] }, 0.5);
  assert.equal(damageSummary(d).ko, 0);
  assert.equal(damageSummary(addDamage(d, d)).ko, 0.25);
  const foes = [0, 1].map((i) => ({ uid: '1:' + i, atk: { spe: 100 } }));
  const ctx = { foes, pb: { effectiveSpeed: (m) => m.spe }, battle: { field: {} }, cache: new Map() };
  const option = { name: 'Hit', frac: 0.7, ko: 0, hit: 1, priority: 0, spread: false, rolls: [0.7] };
  const unit = (spe) => ({ mon: { uid: '0:' + spe, spe }, thr: Object.fromEntries(foes.map((f) => [f.uid, { options: [option] }])) });
  assert.equal(forecastIncoming(ctx, [unit(90)], null, 0)[0].ko, 1);
  assert.equal(forecastIncoming(ctx, [unit(110)], null, 0)[0].ko, 0);
  assert.equal(forecastIncoming(ctx, [unit(90)], null, 1)[0].ko, 0);
});

test('Protect absorbs the predicted double-up without transferring it to the partner', () => {
  const foes = [0, 1].map((i) => ({ uid: '1:' + i, atk: { spe: 100 } }));
  const ctx = { foes, pb: { effectiveSpeed: (m) => m.spe }, battle: { field: {} }, cache: new Map() };
  const unit = (uid, damage) => ({ mon: { uid, spe: 90 }, thr: Object.fromEntries(foes.map((f) => [f.uid, {
    options: [{ name: 'Hit', frac: damage, ko: damage >= 1 ? 1 : 0, hit: 1, priority: 0, spread: false, rolls: [damage] }]
  }])) });
  const mine = [unit('0:0', 0.7), unit('0:1', 0.15)];
  const base = forecastIncoming(ctx, mine, null, null);
  const protectedBoard = forecastIncoming(ctx, mine, [{ tag: 'protect' }, { tag: 'attack' }], null);
  assert.ok(base[0].ko > base[1].ko);
  assert.equal(protectedBoard[0].inc, 0);
  assert.equal(protectedBoard[1].ko, base[1].ko);
});
