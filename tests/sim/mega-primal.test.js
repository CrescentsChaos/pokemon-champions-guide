'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, slot, battle, mv, sw, T, turn, rig } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

test('Rayquaza with Dragon Ascent can Mega Evolve without a Mega Stone', () => {
    const bt = rig(battle(
        [slot('Rayquaza', { item: 'Life Orb', ability: 'Air Lock', moves: ['Dragon Ascent', 'Protect'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const req = bt.getRequest(0).active[0];
    assert.equal(req.canMega, true);
    assert.equal(req.megaForme, 'Rayquaza-Mega');

    const baseAtk = bt.sides[0].active[0].stats.atk;
    const baseSpe = bt.sides[0].active[0].stats.spe;
    turn(bt, [mv(1, null, { mega: true }), mv(0)], [mv(0), mv(0)]);

    const ray = bt.sides[0].active[0];
    assert.equal(ray.mega, true);
    assert.equal(ray.speciesRec.Name, 'Rayquaza-Mega');
    assert.equal(ray.ability, 'Delta Stream');
    assert.ok(ray.stats.atk > baseAtk, 'Mega Rayquaza Attack should increase');
    assert.ok(ray.stats.spe > baseSpe, 'Mega Rayquaza Speed should increase');
    assert.equal(bt.sides[0].megaUsed, true);
    assert.equal(bt.field.primal, 'deltastream');
    assert.equal(bt.effectiveWeather(), 'strongwinds');
    assert.ok(bt.log.some((e) => e.kind === 'mega' && /Mega Evolved into Rayquaza-Mega!/.test(e.text)));
});

test('Rayquaza without Dragon Ascent cannot Mega Evolve', () => {
    const bt = rig(battle(
        [slot('Rayquaza', { item: 'Life Orb', ability: 'Air Lock', moves: ['Air Slash', 'Protect'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const req = bt.getRequest(0).active[0];
    assert.equal(req.canMega, false);
    assert.equal(req.megaForme, null);
});

test('Groudon holding Red Orb Primal Reverts on lead entry without using Mega slot', () => {
    const bt = rig(battle(
        [slot('Groudon', { item: 'Red Orb', ability: 'Drought', moves: ['Precipice Blades', 'Protect'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Water Gun'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const g = bt.sides[0].active[0];
    assert.equal(g.primal, true);
    assert.equal(g.mega, false);
    assert.equal(g.speciesRec.Name, 'Groudon-Primal');
    assert.deepEqual(g.types, ['Ground', 'Fire']);
    assert.equal(g.ability, 'Desolate Land');
    assert.equal(bt.sides[0].megaUsed, false);
    assert.equal(bt.field.primal, 'desolateland');
    assert.equal(bt.effectiveWeather(), 'sun');
    assert.ok(bt.log.some((e) => e.kind === 'mega' && e.primal === true && e.species === 'Groudon-Primal'));

    // Water-type attack should fizzle in Desolate Land
    turn(bt, [mv(1), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.ok(bt.log.some((e) => e.kind === 'fail' && /Water-type attack fizzled out/.test(e.text)));
});

test('Kyogre holding Blue Orb Primal Reverts on switch-in without using Mega slot', () => {
    const bt = rig(battle(
        [slot('Snorlax', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), slot('Kyogre', { item: 'Blue Orb', ability: 'Drizzle', moves: ['Water Spout', 'Protect'] }), slot('Blissey', { moves: ['Splash'] })],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    assert.equal(bt.field.primal || null, null);
    turn(bt, [sw(2), mv(0)], [mv(0), mv(0)]);

    const k = bt.sides[0].active[0];
    assert.equal(k.primal, true);
    assert.equal(k.mega, false);
    assert.equal(k.speciesRec.Name, 'Kyogre-Primal');
    assert.equal(k.ability, 'Primordial Sea');
    assert.equal(bt.sides[0].megaUsed, false);
    assert.equal(bt.field.primal, 'primordialsea');
    assert.equal(bt.effectiveWeather(), 'rain');
    assert.ok(bt.log.some((e) => e.kind === 'mega' && e.primal === true && e.species === 'Kyogre-Primal'));
});

test('Primal Orbs cannot be removed by takeItem and Primal + Dragon Ascent Mega can coexist', () => {
    const bt = rig(battle(
        [slot('Groudon', { item: 'Red Orb', ability: 'Drought', moves: ['Protect'] }), slot('Rayquaza', { item: 'Focus Sash', ability: 'Air Lock', moves: ['Dragon Ascent', 'Protect'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const g = bt.sides[0].active[0];
    const r = bt.sides[0].active[1];
    assert.equal(bt.takeItem(g, bt.sides[1].active[0], 'knockoff'), null);
    assert.equal(g.item, 'Red Orb');
    assert.equal(g.primal, true);
    assert.equal(bt.getRequest(0).active[1].canMega, true);
    assert.equal(bt.getRequest(0).active[1].megaForme, 'Rayquaza-Mega');

    turn(bt, [mv(0), mv(1, null, { mega: true })], [mv(0), mv(0)]);
    assert.equal(r.mega, true);
    assert.equal(r.speciesRec.Name, 'Rayquaza-Mega');
    assert.equal(g.primal, true);
});
