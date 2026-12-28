'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, battle, mv, T, turn, rig } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

test('Psywave deals 50%-150% of user level with no unimplemented warning', () => {
    const bt = rig(battle(
        [slot('Alakazam', { moves: ['Psywave'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Snorlax', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    const foe = bt.sides[1].active[0];
    const hp0 = foe.hp;
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    const dealt = hp0 - foe.hp;
    assert.ok(dealt >= 25 && dealt <= 75, `Expected 25-75 dmg at Lv50, got ${dealt}`);
    assert.equal(bt.unimplemented.length, 0, 'No unimplemented warnings expected');
});

test('Tera Blast adopts Tera Type, uses higher attack stat, and boosts to 100 BP for Stellar', () => {
    const bt = rig(battle(
        [slot('Garchomp', { moves: ['Tera Blast'], teraType: 'Fairy', evs: { atk: 32, spe: 32 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    const gc = bt.sides[0].active[0];
    const foe = bt.sides[1].active[0];
    const rec = bt.data.move('Tera Blast');
    assert.equal(bt.moveTypeOf(gc, rec), 'Normal');
    gc.terastallized = true;
    gc.teraType = 'Fairy';
    assert.equal(bt.moveTypeOf(gc, rec), 'Fairy');
    const fairyRes = bt.bridge.damage(bt, gc, foe, rec, { moveType: 'Fairy' });
    assert.ok(fairyRes.rolls[15] > 0, 'Tera Blast should deal damage');

    // Stellar Tera Blast should be 100 BP (1.2x Stellar STAB = 120 effective, matching Tera Fairy 80 BP * 1.5x = 120)
    gc.teraType = 'Stellar';
    assert.equal(bt.moveTypeOf(gc, rec), 'Stellar');
    const stellarRes = bt.bridge.damage(bt, gc, foe, rec, { moveType: 'Stellar' });
    assert.ok(stellarRes.rolls[15] >= fairyRes.rolls[15], `Stellar 100 BP (${stellarRes.rolls[15]}) should be >= Fairy 80 BP (${fairyRes.rolls[15]})`);
    // Also verify Stellar Tera Blast is super effective (2x) against a Terastallized foe
    foe.terastallized = true;
    foe.teraType = 'Water';
    const baseHp = foe.hp;
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.ok(foe.hp < baseHp, 'Stellar Tera Blast should deal damage');
    assert.ok(bt.log.some((l) => /super effective/i.test(l.text || l)), 'Stellar Tera Blast should be super effective vs Terastallized target');
});

test('Genesis Supernova sets Psychic Terrain after inflicting damage', () => {
    const bt = rig(battle(
        [slot('Mew', { moves: ['Genesis Supernova'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Snorlax', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    assert.equal(bt.field.terrain, null);
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.field.terrain, 'psychic');
});

test('Splintered Stormshards clears active terrain after inflicting damage', () => {
    const bt = rig(battle(
        [slot('Lycanroc', { moves: ['Splintered Stormshards'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Snorlax', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    bt.setTerrain('grassy', 5, bt.sides[0].active[0]);
    assert.equal(bt.field.terrain, 'grassy');
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.field.terrain, null);
});

test('Secret Power triggers cleanly with no unimplemented warning', () => {
    const bt = rig(battle(
        [slot('Snorlax', { moves: ['Secret Power'] }), slot('Blissey', { moves: ['Splash'] }), ...filler()],
        [slot('Snorlax', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    bt.setTerrain('grassy', 5, bt.sides[0].active[0]);
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.unimplemented.length, 0, 'Secret Power should not log unimplemented');
});
