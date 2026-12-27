'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, battle, mv, T, turn, rig } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

const makeBattle = (moveName, allyName = 'Snorlax', foe0 = 'Blastoise', foe1 = 'Venusaur') => rig(battle(
    [slot('Charizard', { moves: [moveName, 'Splash'], evs: { atk: 32, spe: 32, hp: 2 } }), slot(allyName, { moves: ['Splash'] }), ...filler()],
    [slot(foe0, { moves: ['Tackle', 'Splash'] }), slot(foe1, { moves: ['Splash'] }), ...filler()]
));

test('Max Guard blocks incoming attacks', () => {
    const bt = makeBattle('Max Guard');
    const c = bt.sides[0].active[0];
    const startHp = c.hp;
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.equal(c.hp, startHp);
});

test('Weather Max Moves set weather for 5 turns', () => {
    const cases = [
        ['Max Flare', 'sun'],
        ['Max Geyser', 'rain'],
        ['Max Hailstorm', 'snow'],
        ['Max Rockfall', 'sand']
    ];
    for (const [move, weather] of cases) {
        const bt = makeBattle(move);
        turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(1), mv(0)]);
        assert.equal(bt.field.weather, weather, `${move} should set ${weather}`);
        assert.equal(bt.field.weatherTurns, 4, `${move} should have 4 turns left after turn end`);
    }
});

test('Terrain Max Moves set terrain for 5 turns', () => {
    const cases = [
        ['Max Lightning', 'electric'],
        ['Max Overgrowth', 'grassy'],
        ['Max Mindstorm', 'psychic'],
        ['Max Starfall', 'misty']
    ];
    for (const [move, terrain] of cases) {
        const bt = makeBattle(move);
        turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(1), mv(0)]);
        assert.equal(bt.field.terrain, terrain, `${move} should set ${terrain}`);
        assert.equal(bt.field.terrainTurns, 4, `${move} should have 4 turns left after turn end`);
    }
});

test('Ally-boosting Max Moves raise user and ally by +1', () => {
    const cases = [
        ['Max Knuckle', 'atk'],
        ['Max Ooze', 'spa'],
        ['Max Airstream', 'spe'],
        ['Max Steelspike', 'def'],
        ['Max Quake', 'spd']
    ];
    for (const [move, stat] of cases) {
        const bt = makeBattle(move);
        turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(1), mv(0)]);
        assert.equal(bt.sides[0].active[0].boosts[stat], 1, `${move} user +1 ${stat}`);
        assert.equal(bt.sides[0].active[1].boosts[stat], 1, `${move} ally +1 ${stat}`);
    }
});

test('Foe-lowering Max Moves lower both foes by -1', () => {
    const cases = [
        ['Max Strike', 'spe'],
        ['Max Flutterby', 'spa'],
        ['Max Wyrmwind', 'atk'],
        ['Max Phantasm', 'def'],
        ['Max Darkness', 'spd']
    ];
    for (const [move, stat] of cases) {
        const bt = makeBattle(move);
        turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(1), mv(0)]);
        assert.equal(bt.sides[1].active[0].boosts[stat], -1, `${move} foe0 -1 ${stat}`);
        assert.equal(bt.sides[1].active[1].boosts[stat], -1, `${move} foe1 -1 ${stat}`);
    }
});
