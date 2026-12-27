'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, slot, battle, mv, sw, T, turn, rig } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

test('Battle Bond boosts Atk/SpA/Spe once on opposing KO and persists across switch', () => {
    const bt = rig(battle(
        [slot('Greninja', { ability: 'Battle Bond', moves: ['Dark Pulse', 'Splash'], evs: { spa: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })],
        [slot('Magikarp', { moves: ['Splash'] }), slot('Magikarp', { moves: ['Splash'] }), slot('Magikarp', { moves: ['Splash'] }), slot('Magikarp', { moves: ['Splash'] })]
    ));
    bt.sides[1].active[0].hp = 1;
    bt.sides[1].active[1].hp = 1;
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    const g = bt.sides[0].active[0];
    assert.equal(g.boosts.atk, 1);
    assert.equal(g.boosts.spa, 1);
    assert.equal(g.boosts.spe, 1);
    assert.equal(g.once.bond, true);
    // Replace fainted foe on side 1, then verify second KO does NOT trigger Battle Bond again
    bt.choose(1, [sw(2)]);
    turn(bt, [mv(0, T(1, 1)), mv(0)], [mv(0), mv(0)]);
    assert.equal(g.boosts.atk, 1);
    assert.equal(g.boosts.spa, 1);
    assert.equal(g.boosts.spe, 1);
});

test('Flower Gift transforms Cherrim in Sun and reverts when suppressed by Air Lock', () => {
    const bt = rig(battle(
        [slot('Cherrim', { ability: 'Flower Gift', moves: ['Splash'] }), slot('Ninetales', { ability: 'Drought', moves: ['Splash'] }), ...filler()],
        [slot('Snorlax', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), slot('Rayquaza', { ability: 'Air Lock', moves: ['Splash'] }), slot('Blissey', { moves: ['Splash'] })]
    ));
    const ch = bt.sides[0].active[0];
    assert.equal(ch.speciesRec.Name, 'Cherrim-Sunshine');
    assert.ok(bt.log.some((e) => e.forme === 'Cherrim-Sunshine'));
    turn(bt, [mv(0), mv(0)], [sw(2), mv(0)]);
    assert.equal(ch.speciesRec.Name, 'Cherrim');
    assert.ok(bt.log.some((e) => e.forme === 'Cherrim'));
});

test('Forecast shifts Castform type and forme with weather', () => {
    const bt = rig(battle(
        [slot('Castform', { ability: 'Forecast', moves: ['Rain Dance', 'Sunny Day', 'Snowscape'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const cf = bt.sides[0].active[0];
    assert.deepEqual(cf.types, ['Normal']);
    turn(bt, [mv(1), mv(0)], [mv(0), mv(0)]);
    assert.equal(cf.speciesRec.Name, 'Castform-Sunny');
    assert.deepEqual(cf.types, ['Fire']);
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(cf.speciesRec.Name, 'Castform-Rainy');
    assert.deepEqual(cf.types, ['Water']);
    turn(bt, [mv(2), mv(0)], [mv(0), mv(0)]);
    assert.equal(cf.speciesRec.Name, 'Castform-Snowy');
    assert.deepEqual(cf.types, ['Ice']);
});

test('Gulp Missile loads Arrokuda (>50% HP) on Surf and retaliates with Def -1', () => {
    const bt = rig(battle(
        [slot('Cramorant', { ability: 'Gulp Missile', moves: ['Surf', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Venusaur', { moves: ['Tackle'] }), slot('Blastoise', { moves: ['Splash'] }), ...filler()]
    ));
    const cr = bt.sides[0].active[0];
    const v = bt.sides[1].active[0];
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    // Cramorant was faster? Check whether Gulp Missile triggered on hit or loaded
    if (cr.volatiles.gulp) {
        assert.equal(cr.volatiles.gulp, 'arrokuda');
        assert.equal(cr.speciesRec.Name, 'Cramorant-Gulping');
        turn(bt, [mv(1), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    }
    assert.equal(cr.volatiles.gulp, undefined);
    assert.equal(cr.speciesRec.Name, 'Cramorant');
    assert.equal(v.boosts.def, -1);
    assert.ok(v.hp < v.maxHp);
});

test('Gulp Missile loads Pikachu (<=50% HP) and paralyzes attacker', () => {
    const bt = rig(battle(
        [slot('Cramorant', { ability: 'Gulp Missile', moves: ['Surf', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Tackle'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const cr = bt.sides[0].active[0];
    const b = bt.sides[1].active[0];
    cr.hp = Math.floor(cr.maxHp / 2);
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    if (cr.volatiles.gulp) {
        assert.equal(cr.volatiles.gulp, 'pikachu');
        assert.equal(cr.speciesRec.Name, 'Cramorant-Gorging');
        turn(bt, [mv(1), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    }
    assert.equal(b.status, 'par');
});

test('Hunger Switch alternates Morpeko each turn and resets on switch-out', () => {
    const bt = rig(battle(
        [slot('Morpeko', { ability: 'Hunger Switch', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const m = bt.sides[0].active[0];
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(m.speciesRec.Name, 'Morpeko-Hangry');
    assert.equal(m.volatiles.abilityActive, true);
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(m.speciesRec.Name, 'Morpeko');
    assert.equal(m.volatiles.abilityActive, false);
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(m.speciesRec.Name, 'Morpeko-Hangry');
    turn(bt, [sw(2), mv(0)], [mv(0), mv(0)]);
    assert.equal(m.speciesRec.Name, 'Morpeko');
});

test('Ice Face blocks first physical hit, shifts to Noice, and restores in Snow', () => {
    const bt = rig(battle(
        [slot('Eiscue-ice', { ability: 'Ice Face', moves: ['Snowscape', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Garchomp', { moves: ['Dragon Claw', 'Splash'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const e = bt.sides[0].active[0];
    const startSpe = e.stats.spe;
    turn(bt, [mv(1), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.equal(e.hp, e.maxHp);
    assert.equal(e.speciesRec.Name, 'Eiscue-Noice');
    assert.ok(e.stats.spe > startSpe);
    // Setting Snow restores Ice Face automatically
    turn(bt, [mv(0), mv(0)], [mv(1), mv(0)]);
    assert.equal(e.once.iceBroken, false);
    assert.equal(e.speciesRec.Name, 'Eiscue-ice');
});

test('Power Construct permanently transforms Zygarde and adds flat HP difference', () => {
    const bt = rig(battle(
        [slot('Zygarde', { ability: 'Power Construct', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const z = bt.sides[0].active[0];
    const oldMax = z.maxHp;
    z.hp = Math.floor(oldMax / 2);
    const oldHp = z.hp;
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(z.speciesRec.Name, 'Zygarde-Complete');
    assert.equal(z.hp, oldHp + (z.maxHp - oldMax));
});

test('RKS System changes Silvally type/forme to match Memory and is non-suppressible', () => {
    const bt = rig(battle(
        [slot('Silvally', { ability: 'RKS System', item: 'Fire Memory', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Weezing', { ability: 'Neutralizing Gas', moves: ['Gastro Acid'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const s = bt.sides[0].active[0];
    assert.deepEqual(s.types, ['Fire']);
    assert.equal(s.speciesRec.Name, 'Silvally-Fire');
    assert.equal(bt.abilityKey(s), 'rkssystem');
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.equal(s.abilitySuppressed, false);
    assert.equal(bt.abilityKey(s), 'rkssystem');
});

test('Schooling shifts Wishiwashi at >=25% HP and drops below 25% HP', () => {
    const bt = rig(battle(
        [slot('Wishiwashi', { level: 50, ability: 'Schooling', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const w = bt.sides[0].active[0];
    assert.equal(w.speciesRec.Name, 'Wishiwashi-School');
    w.hp = Math.floor(w.maxHp / 4) - 1;
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(w.speciesRec.Name, 'Wishiwashi');
});

test('Shields Down blocks status in Meteor Form, drops to Core <=50%, and is non-suppressible', () => {
    const bt = rig(battle(
        [slot('Minior', { ability: 'Shields Down', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Gengar', { moves: ['Will-O-Wisp'], ability: 'Mold Breaker' }), slot('Weezing', { ability: 'Neutralizing Gas', moves: ['Splash'] }), ...filler()]
    ));
    const m = bt.sides[0].active[0];
    assert.equal(bt.abilityKey(m), 'shieldsdown');
    assert.equal(bt.defAbilityKey(m, bt.sides[1].active[0]), 'shieldsdown');
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.equal(m.status, null, 'Meteor Form must resist status even against Mold Breaker / Neutralizing Gas');
    m.hp = Math.floor(m.maxHp / 2);
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.equal(m.speciesRec.Name, 'Minior-Core');
});

test('Stance Change shifts Aegislash to Blade on attack and Shield on Kings Shield', () => {
    const bt = rig(battle(
        [slot('Aegislash', { ability: 'Stance Change', moves: ['Iron Head', "King's Shield", 'Swords Dance'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const a = bt.sides[0].active[0];
    assert.equal(a.speciesRec.Name, 'Aegislash');
    turn(bt, [mv(2), mv(0)], [mv(0), mv(0)]);
    assert.equal(a.speciesRec.Name, 'Aegislash', 'Status move should not trigger Blade Forme');
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(a.speciesRec.Name, 'Aegislash-Blade');
    turn(bt, [mv(1), mv(0)], [mv(0), mv(0)]);
    assert.equal(a.speciesRec.Name, 'Aegislash');
});

test('Tera Shift transforms Terapagos on entry and Terastallizing shifts to Stellar Form', () => {
    const bt = rig(battle(
        [slot('Terapagos', { ability: 'Tera Shift', tera: 'Stellar', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Ninetales', { ability: 'Drought', moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ), null, null);
    // Recreate with tera enabled
    const bt2 = rig(battle(
        [slot('Terapagos', { ability: 'Tera Shift', tera: 'Stellar', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Ninetales', { ability: 'Drought', moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    , { rules: { tera: true } }));
    const tp = bt2.sides[0].active[0];
    assert.equal(tp.speciesRec.Name, 'Terapagos-Terastal');
    assert.equal(tp.ability, 'Tera Shell');
    turn(bt2, [mv(0, null, { tera: true }), mv(0)], [mv(0), mv(0)]);
    assert.equal(tp.speciesRec.Name, 'Terapagos-Stellar');
    assert.equal(tp.ability, 'Teraform Zero');
    assert.equal(bt2.field.weather, null);
});

test('Zen Mode shifts Darmanitan <=50% HP and reverts when healed >50%', () => {
    const bt = rig(battle(
        [slot('Darmanitan', { ability: 'Zen Mode', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const d = bt.sides[0].active[0];
    d.hp = Math.floor(d.maxHp / 2);
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(d.speciesRec.Name, 'Darmanitan-Zen');
    assert.deepEqual(d.types, ['Fire', 'Psychic']);
    d.hp = d.maxHp;
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(d.speciesRec.Name, 'Darmanitan');
    assert.deepEqual(d.types, ['Fire']);
});

test('Zero to Hero permanently transforms Palafin on first switch-out', () => {
    const bt = rig(battle(
        [slot('Palafin', { ability: 'Zero to Hero', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const p = bt.sides[0].active[0];
    assert.equal(p.speciesRec.Name, 'Palafin');
    const baseAtk = p.stats.atk;
    turn(bt, [sw(2), mv(0)], [mv(0), mv(0)]);
    assert.equal(p.speciesRec.Name, 'Palafin-Hero');
    assert.ok(p.stats.atk > baseAtk);
    turn(bt, [sw(0), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.sides[0].active[0].speciesRec.Name, 'Palafin-Hero');
});

test('Arceus and Silvally dynamically change forme, sprite, type, and Judgment/Multi-Attack without renaming', () => {
    const bt = rig(battle(
        [
            slot('Arceus', { ability: 'Multitype', item: 'Spooky Plate', moves: ['Judgment', 'Splash'] }),
            slot('Arceus', { ability: 'Multitype', item: 'Mind Plate', moves: ['Judgment', 'Splash'] }),
            slot('Silvally', { ability: 'RKS System', item: 'Fire Memory', moves: ['Multi-Attack', 'Splash'] }),
            slot('Chansey', { moves: ['Splash'] })
        ],
        [slot('Blissey', { moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()]
    ));
    const arcGhost = bt.sides[0].active[0];
    const arcPsy = bt.sides[0].active[1];
    assert.equal(arcGhost.name, 'Arceus');
    assert.equal(arcGhost.speciesRec.Name, 'Arceus-Ghost');
    assert.deepEqual(arcGhost.types, ['Ghost']);
    assert.equal(bt.moveTypeOf(arcGhost, bt.data.move('Judgment')), 'Ghost');
    assert.ok(bt.log.some((e) => e.mon === arcGhost.uid && e.forme === 'Arceus-Ghost'));

    assert.equal(arcPsy.name, 'Arceus');
    assert.equal(arcPsy.speciesRec.Name, 'Arceus-Psychic');
    assert.deepEqual(arcPsy.types, ['Psychic']);
    assert.equal(bt.moveTypeOf(arcPsy, bt.data.move('Judgment')), 'Psychic');

    turn(bt, [sw(2), mv(1)], [mv(0), mv(0)]);
    const sil = bt.sides[0].active[0];
    assert.equal(sil.name, 'Silvally');
    assert.equal(sil.speciesRec.Name, 'Silvally-Fire');
    assert.deepEqual(sil.types, ['Fire']);
    assert.equal(bt.moveTypeOf(sil, bt.data.move('Multi-Attack')), 'Fire');
    assert.ok(bt.log.some((e) => e.mon === sil.uid && e.forme === 'Silvally-Fire'));
});
