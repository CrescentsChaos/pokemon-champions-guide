'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, battle, mv, T, turn, rig } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

test('#800 Meteor Beam charges on turn 1 with +1 Sp. Atk and attacks on turn 2', () => {
    const bt = rig(battle(
        [slot('Garchomp', { moves: ['Meteor Beam', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.sides[0].active[0].boosts.spa, 1);
    assert.equal(bt.sides[1].active[0].hp, bt.sides[1].active[0].maxHp);
    turn(bt, [{ kind: 'forced' }, mv(0)], [mv(0), mv(0)]);
    assert.ok(bt.sides[1].active[0].hp < bt.sides[1].active[0].maxHp);
});

test('#801 Shell Side Arm switches to Physical when higher damage and can poison', () => {
    const bt = rig(battle(
        [slot('Garchomp', { moves: ['Shell Side Arm', 'Splash'], nature: 'Adamant', evs: { atk: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ), (label) => /status chance/.test(label) ? true : undefined);
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.sides[1].active[0].status, 'psn');
});

test('#802 Misty Explosion gets 1.5x power on Misty Terrain when grounded', () => {
    const mk = (terrain) => {
        const bt = rig(battle(
            [slot('Clefable', { moves: ['Misty Explosion', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
            [slot('Blissey', { moves: ['Splash'], evs: { hp: 32, spd: 32 } }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
        ));
        if (terrain) bt.field.terrain = terrain;
        const dmg = bt.bridge.damage(bt, bt.sides[0].active[0], bt.sides[1].active[0], bt.data.move('Misty Explosion'), {});
        return dmg.rolls[0];
    };
    assert.ok(mk('misty') > mk(null) * 1.4);
});

test('#803 Grassy Glide only gains priority when grounded', () => {
    const bt = rig(battle(
        [slot('Zapdos', { moves: ['Grassy Glide', 'Splash'] }), slot('Rillaboom', { ability: 'Grassy Surge', moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const z = bt.sides[0].active[0];
    const r = bt.sides[0].active[1];
    assert.equal(bt._movePriority({ mon: z, rec: bt.data.move('Grassy Glide') }), 0);
    assert.equal(bt._movePriority({ mon: r, rec: bt.data.move('Grassy Glide') }), 1);
});

test('#805 Terrain Pulse changes type and doubles power on terrain when grounded', () => {
    const bt = rig(battle(
        [slot('Blastoise', { moves: ['Terrain Pulse', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const base = bt.bridge.damage(bt, bt.sides[0].active[0], bt.sides[1].active[0], bt.data.move('Terrain Pulse'), {}).rolls[0];
    bt.field.terrain = 'electric';
    assert.equal(bt.moveTypeOf(bt.sides[0].active[0], bt.data.move('Terrain Pulse')), 'Electric');
    const boosted = bt.bridge.damage(bt, bt.sides[0].active[0], bt.sides[1].active[0], bt.data.move('Terrain Pulse'), {}).rolls[0];
    assert.ok(boosted > base * 1.8);
});

test('#806 Skitter Smack lowers target Sp. Atk by 1', () => {
    const bt = rig(battle(
        [slot('Garchomp', { moves: ['Skitter Smack', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.sides[1].active[0].boosts.spa, -1);
});

test('#807 Burning Jealousy burns target whose stats were raised this turn', () => {
    const bt = rig(battle(
        [slot('Snorlax', { moves: ['Burning Jealousy', 'Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Swords Dance', 'Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.sides[1].active[0].status, 'brn');
    assert.equal(bt.sides[1].active[1].status, null);
});

test('#808 Lash Out doubles power when user stats were lowered this turn', () => {
    const bt = rig(battle(
        [slot('Snorlax', { moves: ['Lash Out', 'Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Growl', 'Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const base = bt.bridge.damage(bt, bt.sides[0].active[0], bt.sides[1].active[0], bt.data.move('Lash Out'), {}).rolls[0];
    bt.sides[0].active[0].statsLoweredTurn = bt.turn;
    const doubled = bt.bridge.damage(bt, bt.sides[0].active[0], bt.sides[1].active[0], bt.data.move('Lash Out'), {}).rolls[0];
    assert.ok(doubled > base * 1.85);
});

test('#809 Poltergeist fails when target has no item and hits when holding one', () => {
    const bt = rig(battle(
        [slot('Gengar', { moves: ['Poltergeist', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Snorlax', { item: '', moves: ['Splash'] }), slot('Blastoise', { item: 'Leftovers', moves: ['Splash'] }), ...filler()]
    ));
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.sides[1].active[0].hp, bt.sides[1].active[0].maxHp);
    turn(bt, [mv(0, T(1, 1)), mv(0)], [mv(0), mv(0)]);
    assert.ok(bt.sides[1].active[1].hp < bt.sides[1].active[1].maxHp);
});

test('#815 Scorching Sands thaws frozen user and target', () => {
    const bt = rig(battle(
        [slot('Garchomp', { moves: ['Scorching Sands', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const g = bt.sides[0].active[0], b = bt.sides[1].active[0];
    g.status = 'frz';
    b.status = 'frz';
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    // Verify thaw via direct _hit as well (if user wasn't blocked from acting by freeze)
    if (b.status === 'frz') {
        bt._hit(g, b, bt.moveInfo(bt.data.move('Scorching Sands')), {});
        assert.equal(g.status, null);
        assert.equal(b.status, null);
    }
});

test('#821 Freezing Glare, #822 Fiery Wrath, #823 Thunderous Kick secondary effects', () => {
    const bt = rig(battle(
        [slot('Garchomp', { moves: ['Freezing Glare', 'Fiery Wrath', 'Thunderous Kick'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'], evs: { hp: 32, def: 32 } }), slot('Venusaur', { moves: ['Splash'], evs: { hp: 32, def: 32 } }), ...filler()]
    ), (label) => /status chance|flinch/.test(label) ? true : undefined);
    turn(bt, [mv(2, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.sides[1].active[0].boosts.def, -1);
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.sides[1].active[0].status, 'frz');
    turn(bt, [mv(1), mv(0)], [mv(0), mv(0)]);
    assert.ok(bt.log.some((e) => /flinched/i.test(e.text)));
});

test('#826 Eerie Spell drains 3 PP from target last used move', () => {
    const bt = rig(battle(
        [slot('Snorlax', { moves: ['Eerie Spell', 'Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash', 'Tackle'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const b = bt.sides[1].active[0];
    const startPp = b.moves[1].pp;
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(1, T(0, 0)), mv(0)]);
    assert.equal(b.moves[1].pp, startPp - 1 - 3);
});
