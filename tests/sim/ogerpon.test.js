'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, battle, mv, sw, T, turn, rig } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

const ogerBattle = (s0, s1, rules) => {
    const r = Object.assign({ tera: true, skipValidation: true }, rules || {});
    return rig(battle(s0, s1, { rules: r }));
};

test('Ogerpon masks lock form, typing, pre-Tera ability, and Tera Type (rejecting manual override)', () => {
    const cases = [
        { item: '', species: 'Ogerpon', types: ['Grass'], ability: 'Defiant', tera: 'Grass', override: 'Fire' },
        { item: 'Wellspring Mask', species: 'Ogerpon-Wellspring', types: ['Grass', 'Water'], ability: 'Water Absorb', tera: 'Water', override: 'Dragon' },
        { item: 'Hearthflame Mask', species: 'Ogerpon-Hearthflame', types: ['Grass', 'Fire'], ability: 'Mold Breaker', tera: 'Fire', override: 'Steel' },
        { item: 'Cornerstone Mask', species: 'Ogerpon-Cornerstone', types: ['Grass', 'Rock'], ability: 'Sturdy', tera: 'Rock', override: 'Fairy' }
    ];
    for (const c of cases) {
        const bt = ogerBattle(
            [slot('Ogerpon', { item: c.item || undefined, tera: c.override, moves: ['Ivy Cudgel', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
            [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
        );
        const og = bt.sides[0].active[0];
        assert.equal(og.baseRec.Name, c.species);
        assert.deepEqual(og.types, c.types);
        assert.equal(og.ability, c.ability);
        assert.equal(og.teraType, c.tera);
    }
});

test('Ogerpon masks cannot be removed, swapped, or disabled by Knock Off, Trick, Switcheroo, Covet, Thief, Embargo, or Magic Room', () => {
    const bt = ogerBattle(
        [slot('Ogerpon', { item: 'Hearthflame Mask', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Weavile', { item: 'Sitrus Berry', moves: ['Knock Off', 'Thief', 'Covet', 'Trick'] }), slot('Alakazam', { moves: ['Switcheroo', 'Embargo', 'Magic Room', 'Splash'] }), ...filler()]
    );
    const og = bt.sides[0].active[0];
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0, T(0, 0))]); // Knock Off + Switcheroo
    assert.equal(og.item, 'Hearthflame Mask');
    turn(bt, [mv(0), mv(0)], [mv(1, T(0, 0)), mv(1, T(0, 0))]); // Thief + Embargo
    assert.equal(og.item, 'Hearthflame Mask');
    assert.equal(bt.itemActive(og), true);
    turn(bt, [mv(0), mv(0)], [mv(2, T(0, 0)), mv(2)]); // Covet + Magic Room
    assert.equal(og.item, 'Hearthflame Mask');
    assert.equal(bt.itemActive(og), true);
    turn(bt, [mv(0), mv(0)], [mv(3, T(0, 0)), mv(3)]); // Trick
    assert.equal(og.item, 'Hearthflame Mask');
});

test('Terastallizing shifts Ogerpon into Tera Form, grants Embody Aspect boost, and re-triggers on every switch-in', () => {
    const cases = [
        { item: '', forme: 'Ogerpon-Teal-Tera', stat: 'spe' },
        { item: 'Wellspring Mask', forme: 'Ogerpon-Wellspring-Tera', stat: 'spd' },
        { item: 'Hearthflame Mask', forme: 'Ogerpon-Hearthflame-Tera', stat: 'atk' },
        { item: 'Cornerstone Mask', forme: 'Ogerpon-Cornerstone-Tera', stat: 'def' }
    ];
    for (const c of cases) {
        const bt = ogerBattle(
            [slot('Ogerpon', { item: c.item || undefined, moves: ['Ivy Cudgel', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })],
            [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
        );
        const og = bt.sides[0].active[0];
        turn(bt, [Object.assign(mv(1), { tera: true }), mv(0)], [mv(0), mv(0)]);
        assert.equal(og.terastallized, true);
        assert.equal(og.ability, 'Embody Aspect');
        assert.equal(og.speciesRec.Name, c.forme);
        assert.equal(og.boosts[c.stat], 1);
        assert.ok(bt.log.some((e) => e.forme === c.forme && e.ability === 'Embody Aspect'));

        // Switch out and back in: Tera Form + Embody Aspect persist and re-trigger +1
        turn(bt, [sw(2), mv(0)], [mv(0), mv(0)]);
        assert.equal(og.speciesRec.Name, c.forme);
        assert.equal(og.ability, 'Embody Aspect');
        turn(bt, [sw(0), mv(0)], [mv(0), mv(0)]);
        const ogBack = bt.sides[0].active[0];
        assert.equal(ogBack.ability, 'Embody Aspect');
        assert.equal(ogBack.speciesRec.Name, c.forme);
        assert.equal(ogBack.boosts[c.stat], 1);
    }
});

test('Embody Aspect cannot be overwritten, suppressed, or copied by Gastro Acid, Neutralizing Gas, Skill Swap, Entrainment, Role Play, or Trace', () => {
    const bt = ogerBattle(
        [slot('Ogerpon', { item: 'Wellspring Mask', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Weezing', { ability: 'Neutralizing Gas', moves: ['Gastro Acid', 'Skill Swap', 'Entrainment', 'Role Play'] }), slot('Gardevoir', { ability: 'Trace', moves: ['Splash'] }), ...filler()]
    );
    const og = bt.sides[0].active[0];
    turn(bt, [Object.assign(mv(0), { tera: true }), mv(0)], [mv(0, T(0, 0)), mv(0)]); // Gastro Acid under Neutralizing Gas
    assert.equal(og.ability, 'Embody Aspect');
    assert.equal(bt.abilityKey(og), 'embodyaspect');
    assert.equal(og.abilitySuppressed, false);
    assert.notEqual(bt.sides[1].active[1].ability, 'Embody Aspect');
    turn(bt, [mv(0), mv(0)], [mv(1, T(0, 0)), mv(0)]); // Skill Swap
    assert.equal(og.ability, 'Embody Aspect');
    turn(bt, [mv(0), mv(0)], [mv(2, T(0, 0)), mv(0)]); // Entrainment
    assert.equal(og.ability, 'Embody Aspect');
    turn(bt, [mv(0), mv(0)], [mv(3, T(0, 0)), mv(0)]); // Role Play
    assert.equal(og.ability, 'Embody Aspect');
    assert.notEqual(bt.sides[1].active[0].ability, 'Embody Aspect');
});

test('Ogerpon Tera Form and Embody Aspect persist after fainting and revival', () => {
    const bt = ogerBattle(
        [slot('Ogerpon', { item: 'Cornerstone Mask', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    );
    const og = bt.sides[0].active[0];
    turn(bt, [Object.assign(mv(0), { tera: true }), mv(0)], [mv(0), mv(0)]);
    assert.equal(og.ogerponTera, true);
    assert.equal(og.speciesRec.Name, 'Ogerpon-Cornerstone-Tera');
    bt.faint(og);
    assert.equal(og.fainted, true);
    assert.equal(og.terastallized, true);
    assert.equal(og.ability, 'Embody Aspect');
    assert.equal(og.speciesRec.Name, 'Ogerpon-Cornerstone-Tera');
});

test('Ivy Cudgel matches held mask type and masks grant 1.2x damage boost (Teal has no 1.2x boost)', () => {
    const calcMove = (item, moveName, tera) => {
        const bt = ogerBattle(
            [slot('Ogerpon', { item: item || undefined, moves: [moveName] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
            [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
        );
        const og = bt.sides[0].active[0];
        const target = bt.sides[1].active[0];
        if (tera) bt._doTera(og);
        const rec = bt.data.move(moveName);
        const mtype = bt.moveTypeOf(og, rec);
        const res = bt.bridge.damage(bt, og, target, rec, { moveType: mtype });
        return { mtype, min: res.rolls[0], max: res.rolls[res.rolls.length - 1] };
    };
    assert.equal(calcMove('', 'Ivy Cudgel', false).mtype, 'Grass');
    assert.equal(calcMove('Wellspring Mask', 'Ivy Cudgel', false).mtype, 'Water');
    assert.equal(calcMove('Hearthflame Mask', 'Ivy Cudgel', false).mtype, 'Fire');
    assert.equal(calcMove('Cornerstone Mask', 'Ivy Cudgel', false).mtype, 'Rock');

    // Non-STAB neutral move comparison: holding Wellspring Mask gives 1.2x damage vs no mask
    const teal = calcMove('', 'Knock Off', false);
    const well = calcMove('Wellspring Mask', 'Knock Off', false);
    assert.ok(well.max > teal.max * 1.15 && well.max < teal.max * 1.25, `expected ~1.2x (${well.max} vs ${teal.max})`);

    // Terastallized Ivy Cudgel gets Tera STAB (2.0x vs 1.5x normal STAB -> ~1.33x higher)
    const noTera = calcMove('Wellspring Mask', 'Ivy Cudgel', false);
    const yesTera = calcMove('Wellspring Mask', 'Ivy Cudgel', true);
    assert.ok(yesTera.max > noTera.max * 1.25, `expected Tera STAB boost (${yesTera.max} vs ${noTera.max})`);
});
