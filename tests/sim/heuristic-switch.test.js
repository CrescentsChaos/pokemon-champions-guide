'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const AI = H.loadSim().HeuristicAI;
const { switchMargin, hazardFrac, entryConditionCost, positionValue } = AI.Tactics;

test('switch hysteresis increases after a recent withdrawal and on reversal', () => {
  const ctx = { me: 0, cache: new Map(), battle: { turn: 5, log: [] } };
  const slot = { slot: 0 }, a = { uid: '0:1' }, b = { uid: '0:2' };
  assert.equal(switchMargin(ctx, slot, a), 10);
  ctx.cache.clear();
  ctx.battle.log.push({ turn: 4, kind: 'switch', side: 0, slot: 0, mon: a.uid, text: 'A was withdrawn.' });
  assert.ok(switchMargin(ctx, slot, a) > switchMargin(ctx, slot, b));
  assert.ok(switchMargin(ctx, slot, b) > 10);
  ctx.cache.clear(); ctx.battle.turn = 6;
  assert.equal(switchMargin(ctx, slot, a), 10);
});

test('entry hazards lower switch position value and respect Boots and grounding', () => {
  const team = [H.slot('Charizard'), H.slot('Blastoise'), ...H.filler()];
  const bt = H.battle(team, [H.slot('Venusaur'), H.slot('Snorlax'), ...H.filler()]);
  const mon = bt.sides[0].active[0], grounded = bt.sides[0].active[1];
  const ctx = { battle: bt, me: 0, BC: bt.bridge.BC, foes: [] };
  bt.sides[0].cond.stealthRock = true; bt.sides[0].cond.spikes = 3;
  bt.sides[0].cond.stickyWeb = true;
  const hz = hazardFrac(ctx, mon);
  assert.equal(hz, 0.5);
  assert.ok(hazardFrac(ctx, grounded) > 0.25);
  assert.ok(entryConditionCost(ctx, grounded) > entryConditionCost(ctx, mon));
  const incoming = { inc: 0, ko: 0 };
  assert.ok(positionValue(ctx, mon, incoming, hz) < positionValue(ctx, mon, incoming, 0));
  mon.item = 'Heavy-Duty Boots';
  assert.equal(hazardFrac(ctx, mon), 0);
});

test('pivot positioning loses value when the destination takes entry damage', () => {
  const bt = H.battle([
    H.slot('Blastoise', { moves: ['U-turn', 'Tackle'] }), H.slot('Snorlax'),
    H.slot('Charizard', { moves: ['Flamethrower'] }), ...H.filler()
  ], [H.slot('Venusaur'), H.slot('Rillaboom'), ...H.filler()]);
  const score = () => {
    const rows = AI.moveScores(bt, 0, () => 0);
    const find = (index) => rows.find((r) => r.cs.every((c) => c.kind === 'move') &&
      r.cs[0].moveIndex === index && r.cs[0].target && r.cs[0].target.slot === 0 &&
      r.cs[1].moveIndex === 0 && r.cs[1].target && r.cs[1].target.slot === 0).v;
    return find(0) - find(1);
  };
  const clear = score();
  bt.sides[0].cond.stealthRock = true;
  assert.ok(score() < clear - 5);
});
