'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const AI = H.loadSim().HeuristicAI;

test('ally heals require a usable damaging option against the current foes', () => {
  const bt = H.battle([
    H.slot('Blissey', { moves: ['Heal Pulse', 'Splash'] }), H.slot('Snorlax', { moves: ['Tackle'] })
  ], [H.slot('Gengar'), H.slot('Gholdengo')], { rules: { bring: 2 } });
  const ally = bt.sides[0].active[1]; ally.hp = Math.floor(ally.maxHp / 2);
  const heals = () => AI.moveScores(bt, 0, () => 0).some((r) => r.cs[0].target && r.cs[0].target.side === 0 && r.cs[0].moveIndex === 0);
  assert.equal(heals(), false);
  ally.moves[0].rec = bt.data.move('Crunch'); ally.moves[0].name = 'Crunch';
  assert.equal(heals(), true);
  ally.moves[0].pp = 0;
  assert.equal(heals(), false);
});
