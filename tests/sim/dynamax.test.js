'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, battle, mv, sw, T, turn, rig } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

test('Dynamax is gated by rules.dynamax and cannot be used twice per side', () => {
    const off = rig(battle(
        [slot('Charizard', { moves: ['Flamethrower', 'Protect'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: false } }
    ));
    assert.equal(off.getRequest(0).active[0].canDynamax, false);
    const bad = off.choose(0, [mv(0, T(1, 0), { dynamax: true }), mv(0)]);
    assert.equal(bad.ok, false);

    const on = rig(battle(
        [slot('Charizard', { moves: ['Flamethrower', 'Protect'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: true } }
    ));
    assert.equal(on.getRequest(0).active[0].canDynamax, true);
    const dbl = on.choose(0, [mv(0, T(1, 0), { dynamax: true }), mv(0, null, { dynamax: true })]);
    assert.equal(dbl.ok, false);
});

test('Dynamax doubles HP, converts moves to Max Moves (preserving category), and ends after 3 turns', () => {
    const bt = rig(battle(
        [slot('Charizard', { moves: ['Flamethrower', 'Air Slash', 'Protect'], evs: { spa: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: true } }
    ));
    const z = bt.sides[0].active[0];
    const baseMaxHp = z.maxHp;

    // Turn 1: Dynamax + Flamethrower -> Max Flare (Special) -> sets Sun
    turn(bt, [mv(0, T(1, 0), { dynamax: true }), mv(0)], [mv(0), mv(0)]);
    assert.equal(z.dynamaxed, true);
    assert.equal(z.maxHp, baseMaxHp * 2);
    assert.equal(z.dynamaxTurns, 2);
    assert.equal(bt.field.weather, 'sun');
    assert.ok(bt.log.some((e) => e.kind === 'dynamax' && e.mon === z.uid));

    // Request exposes converted Max Moves while preserving Special class on Flamethrower/Air Slash
    const req = bt.getRequest(0).active[0];
    assert.equal(req.moves[0].name, 'Max Flare');
    assert.equal(req.moves[0].category, 'Special');
    assert.equal(req.moves[1].name, 'Max Airstream');
    assert.equal(req.moves[1].category, 'Special');
    assert.equal(req.moves[2].name, 'Max Guard');

    // Turn 2: Max Airstream boosts user and ally Speed +1
    turn(bt, [mv(1, T(1, 1)), mv(0)], [mv(0), mv(0)]);
    assert.equal(z.boosts.spe, 1);
    assert.equal(bt.sides[0].active[1].boosts.spe, 1);
    assert.equal(z.dynamaxTurns, 1);

    // Turn 3: Dynamax ends at end of turn and HP/maxHp revert
    turn(bt, [mv(2), mv(0)], [mv(0), mv(0)]);
    assert.equal(z.dynamaxed, false);
    assert.equal(z.maxHp, baseMaxHp);
    assert.ok(bt.log.some((e) => e.kind === 'dynamaxEnd' && e.mon === z.uid));
});

test('Switching out ends Dynamax early and reverts HP proportionally', () => {
    const bt = rig(battle(
        [slot('Charizard', { moves: ['Flamethrower', 'Splash'] }), slot('Snorlax', { moves: ['Splash'] }), slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: true } }
    ));
    const z = bt.sides[0].active[0];
    const baseMaxHp = z.maxHp;
    turn(bt, [mv(1, null, { dynamax: true }), mv(0)], [mv(0), mv(0)]);
    assert.equal(z.dynamaxed, true);
    assert.equal(z.maxHp, baseMaxHp * 2);

    turn(bt, [sw(2), mv(0)], [mv(0), mv(0)]);
    assert.equal(z.dynamaxed, false);
    assert.equal(z.maxHp, baseMaxHp);
    assert.equal(z.hp, baseMaxHp);
});
