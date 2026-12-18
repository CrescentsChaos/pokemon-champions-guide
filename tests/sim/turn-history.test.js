'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');

test('Mega speed is applied before moves are ordered', () => {
  const bt = H.rig(H.battle([
    H.slot('Metagross', { item: 'Metagrossite' }), H.slot('Snorlax', { moves: ['Splash'] })
  ], [H.slot('Gyarados'), H.slot('Blissey', { moves: ['Splash'] })], { rules: { bring: 2 } }));
  const mega = bt.sides[0].active[0], foe = bt.sides[1].active[0];
  assert.ok(mega.stats.spe < foe.stats.spe);
  H.turn(bt, [H.mv(0, H.T(1, 0), { mega: true }), H.mv(0)], [H.mv(0, H.T(0, 0)), H.mv(0)]);
  assert.ok(mega.mega && mega.stats.spe > foe.stats.spe);
  const events = bt.log.filter((e) => e.kind === 'move' && e.move);
  assert.ok(events.findIndex((e) => e.mon === mega.uid) < events.findIndex((e) => e.mon === foe.uid));
  assert.equal(mega.moveHistory[0].outcome, 'success');
});

test('failed moves and fainted-before-action moves remain in battle history', () => {
  const bt = H.rig(H.battle([
    H.slot('Kangaskhan', { moves: ['Fake Out', 'Last Resort'] }), H.slot('Snorlax', { moves: ['Splash'] })
  ], [H.slot('Gengar'), H.slot('Blissey', { moves: ['Splash'] })], { rules: { bring: 2 } }));
  const mon = bt.sides[0].active[0];
  H.turn(bt, [H.mv(0, H.T(1, 0)), H.mv(0)], [H.mv(0, H.T(0, 0)), H.mv(0)]);
  assert.equal(mon.moveHistory[0].outcome, 'failed');
  mon.hp = 1;
  H.turn(bt, [H.mv(1, H.T(1, 0)), H.mv(0)], [H.mv(0, H.T(0, 0)), H.mv(0)]);
  assert.equal(mon.moveHistory[1].outcome, 'skipped');
  assert.equal(mon.moveHistory[1].reason, 'fainted');
});
