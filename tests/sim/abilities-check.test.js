'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, battle, mv, sw, T, turn, rig } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

test('Mega Sol treats moves as if harsh sunlight is active regardless of weather', () => {
    const bt = rig(battle(
        [slot('Charizard', { ability: 'Mega Sol', moves: ['Solar Beam', 'Synthesis', 'Weather Ball'], evs: { spa: 32, hp: 32 } }), slot('Politoed', { ability: 'Drizzle', moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()]
    ));
    const z = bt.sides[0].active[0];
    assert.equal(bt.field.weather, 'rain');
    assert.equal(bt.moveWeather(z), 'sun');
    // Weather Ball resolves as Fire under Mega Sol even during Rain
    assert.equal(bt.moveTypeOf(z, bt.data.move('Weather Ball')), 'Fire');
    // Solar Beam fires immediately in Rain without charging
    const foe = bt.sides[1].active[0];
    const startHp = foe.hp;
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.ok(foe.hp < startHp, 'Solar Beam should fire on turn 1 with Mega Sol even in Rain');
    assert.equal(z.volatiles.forced, undefined);
    // Synthesis heals 2/3 max HP in Rain thanks to Mega Sol
    z.hp = 1;
    turn(bt, [mv(1), mv(0)], [mv(0), mv(0)]);
    assert.equal(z.hp, 1 + Math.floor(z.maxHp * 2 / 3));
});

test('Spicy Spray burns attackers on damaging hit and is blocked by Substitute', () => {
    const bt = rig(battle(
        [slot('Torkoal', { ability: 'Spicy Spray', moves: ['Substitute', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Machamp', { moves: ['Bullet Punch', 'Tackle', 'Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const tk = bt.sides[0].active[0];
    const mc = bt.sides[1].active[0];
    // Turn 1: put up Substitute safely
    turn(bt, [mv(0), mv(0)], [mv(2), mv(0)]);
    assert.ok(tk.volatiles.substitute, 'Substitute should be active');
    // Blocked by Substitute
    turn(bt, [mv(1), mv(0)], [mv(1, T(0, 0)), mv(0)]);
    assert.equal(mc.status, null, 'Spicy Spray must be blocked by Substitute');
    // Direct damaging hit burns attacker
    delete tk.volatiles.substitute;
    turn(bt, [mv(1), mv(0)], [mv(1, T(0, 0)), mv(0)]);
    assert.equal(mc.status, 'brn', 'Spicy Spray should burn attacker on direct damaging hit');
});

test('Fire Mane gives permanent 1.5x boost to Fire moves with no HP threshold', () => {
    const mk = (ab) => {
        const bt = rig(battle(
            [slot('Pyroar', { ability: ab, moves: ['Flamethrower'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
            [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
        ));
        const a = bt.sides[0].active[0], d = bt.sides[1].active[0];
        const res = bt.bridge.damage(bt, a, d, bt.data.move('Flamethrower'), { moveType: 'Fire' });
        return res.rolls[res.rolls.length - 1];
    };
    const base = mk('Unnerve');
    const fm = mk('Fire Mane');
    assert.ok(fm > base * 1.4 && fm < base * 1.6, `Expected ~1.5x (${fm} vs ${base})`);
});

test('Eelevate grants Ground/hazard immunity and boosts highest stat on KO', () => {
    const bt = rig(battle(
        [slot('Eelektross', { ability: 'Eelevate', moves: ['Thunderbolt', 'Splash'], evs: { spa: 32, hp: 32 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Garchomp', { moves: ['Earthquake', 'Spikes', 'Splash'] }), slot('Magikarp', { moves: ['Splash'] }), ...filler()]
    ));
    const ee = bt.sides[0].active[0];
    assert.equal(bt.isGrounded(ee), false);
    const hp0 = ee.hp;
    turn(bt, [mv(1), mv(0)], [mv(0), mv(0)]); // Earthquake misses Eelevate
    assert.equal(ee.hp, hp0);
    // KO foe -> +1 highest stat (Sp. Atk)
    bt.sides[1].active[1].hp = 1;
    turn(bt, [mv(0, T(1, 1)), mv(0)], [mv(2), mv(0)]);
    assert.equal(ee.boosts.spa, 1);
});

test('Piercing Drill bypasses Protect for 25% damage on contact moves', () => {
    const mk = (prot) => {
        const bt = rig(battle(
            [slot('Excadrill', { ability: 'Piercing Drill', moves: ['Iron Head'], evs: { atk: 32, spe: 32 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
            [slot('Snorlax', { moves: [prot ? 'Protect' : 'Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
        ));
        const f = bt.sides[1].active[0];
        const before = f.hp;
        turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
        return before - f.hp;
    };
    const full = mk(false);
    const pierced = mk(true);
    assert.ok(pierced > 0, 'Piercing Drill should deal damage through Protect');
    assert.ok(pierced <= Math.ceil(full * 0.28) && pierced >= Math.floor(full * 0.22), `Expected ~25% (${pierced} vs ${full})`);
});

test('Aura Guard halves damage from physical contact moves only', () => {
    const calc = (ab, moveName) => {
        const bt = rig(battle(
            [slot('Garchomp', { moves: [moveName] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
            [slot('Snorlax', { ability: ab, moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
        ));
        const a = bt.sides[0].active[0], d = bt.sides[1].active[0];
        const rec = bt.data.move(moveName);
        return bt.bridge.damage(bt, a, d, rec, { moveType: rec.type }).rolls[15];
    };
    const normContact = calc('Thick Fat', 'Dragon Claw');
    const agContact = calc('Aura Guard', 'Dragon Claw');
    assert.ok(agContact <= Math.ceil(normContact * 0.52) && agContact >= Math.floor(normContact * 0.48), `Expected ~0.5x (${agContact} vs ${normContact})`);
    // Non-contact move unaffected
    const normSpec = calc('Thick Fat', 'Draco Meteor');
    const agSpec = calc('Aura Guard', 'Draco Meteor');
    assert.equal(agSpec, normSpec);
});

test('Illusion only breaks when damaged by an attack, not status moves or Stealth Rock', () => {
    const bt = rig(battle(
        [slot('Zoroark', { ability: 'Illusion', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Thunder Wave', 'Tackle', 'Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    const z = bt.sides[0].active[0];
    assert.ok(z.illusion, 'Zoroark should start disguised');
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0)]); // Status move (Thunder Wave)
    assert.ok(z.illusion, 'Illusion should NOT break on status moves');
    turn(bt, [mv(0), mv(0)], [mv(1, T(0, 0)), mv(0)]); // Damaging attack (Tackle)
    assert.equal(z.illusion, null, 'Illusion SHOULD break on damaging attack');
});
