'use strict';
/** Pivot moves: U-turn / Volt Switch / Flip Turn switch the user out; Parting Shot lowers the TARGET's Atk+SpA and then switches the user out. */
const test = require('node:test');
const assert = require('node:assert/strict');
const Engine = require('../../js/sim/engine.js');
const info = (rec) => Engine.Battle.prototype.moveInfo.call({}, rec);

test('Flip Turn / U-turn / Volt Switch switch the user out even when moves.json has no effects for them', () => {
    [['Flip Turn', 'Water'], ['U-turn', 'Bug'], ['Volt Switch', 'Electric']].forEach(([name, type]) => {
        const i = info({ name, type, damage_class: 'Physical', power: 60 });
        assert.deepEqual(i.eff.forceSwitch, { target: 'user' }, name);
        assert.equal(i.isStatus, false);
    });
});

test('an existing user-side forceSwitch from moves.json is kept as is', () => {
    const i = info({ name: 'Volt Switch', type: 'Electric', damage_class: 'Special', effects: { forceSwitch: { target: 'user', passEffects: false } } });
    assert.deepEqual(i.eff.forceSwitch, { target: 'user', passEffects: false });
});

test('Parting Shot targets a chosen foe, debuffs the target (not the user) and switches the user', () => {
    // worst case data: stat drops attributed to the user, as the bug showed
    const bad = info({ name: 'Parting Shot', type: 'Dark', damage_class: 'Status', effects: { statChanges: [{ target: 'user', stat: 'atk', stages: -1 }, { target: 'user', stat: 'spa', stages: -1 }] } });
    // and the data-gap case
    const none = info({ name: 'Parting Shot', type: 'Dark', damage_class: 'Status' });
    [bad, none].forEach((i) => {
        assert.equal(i.target, 'normal', 'must ask for a target, not self');
        assert.deepEqual(i.eff.statChanges.map((s) => [s.target, s.stat, s.stages]), [['target', 'atk', -1], ['target', 'spa', -1]]);
        assert.deepEqual(i.eff.forceSwitch, { target: 'user' });
    });
});
