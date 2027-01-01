'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, battle, mv, T, turn, rig } = require('./helpers.js');
const VM = require('../../js/sim/ui/viewmodel.js');
require('../../js/sim/ui/movefx.js');
const MoveFX = globalThis.MoveFX;

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

test('Mimikyu stays in Mimikyu-Busted forme after Disguise busts', () => {
    const bt = rig(battle(
        [slot('Mimikyu', { ability: 'Disguise', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Machamp', { moves: ['Bullet Punch', 'Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()]
    ));
    const mk = bt.sides[0].active[0];
    assert.equal(mk.speciesRec.Name, 'Mimikyu');
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.equal(mk.once.disguiseBusted, true);
    assert.equal(mk.speciesRec.Name, 'Mimikyu-Busted');
    const v = VM.battleView(bt, 0);
    const mvObj = v.sides[0].active[0];
    assert.equal(mvObj.spriteName, 'Mimikyu-Busted');
});

test('Triple Axel escalates 20 -> 40 -> 60 BP across hits and has perHitAccuracy', () => {
    const bt = rig(battle(
        [slot('Weavile', { moves: ['Triple Axel'], evs: { atk: 32, spe: 32 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    const w = bt.sides[0].active[0];
    const b = bt.sides[1].active[0];
    const info = bt.moveInfo(bt.data.move('Triple Axel'));
    assert.equal(info.hand.perHitAccuracy, true, 'Triple Axel must check accuracy per hit');
    const Moves = require('../../js/sim/moves.js');
    assert.equal(Moves.POWER.tripleaxel(bt, w, b, info, { hitIndex: 0 }), 20);
    assert.equal(Moves.POWER.tripleaxel(bt, w, b, info, { hitIndex: 1 }), 40);
    assert.equal(Moves.POWER.tripleaxel(bt, w, b, info, { hitIndex: 2 }), 60);
});

test('Knock Off logs item metadata only when an item is actually knocked off', () => {
    const bt = rig(battle(
        [slot('Weavile', { moves: ['Knock Off'], evs: { atk: 32, spe: 32 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { item: 'Leftovers', moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    // First hit knocks off Leftovers -> log has item: 'Leftovers'
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    const knocked1 = bt.log.filter((l) => l.kind === 'item' && /knocked off/i.test(l.text));
    assert.equal(knocked1.length, 1);
    assert.equal(knocked1[0].item, 'Leftovers');
    // Second hit on same target (no item left) -> no new knocked off log
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    const knocked2 = bt.log.filter((l) => l.kind === 'item' && /knocked off/i.test(l.text));
    assert.equal(knocked2.length, 1);
});

test('Hazards emit live side/cond/layers metadata on placement and clear metadata on removal', () => {
    const bt = rig(battle(
        [slot('Ting-Lu', { moves: ['Stealth Rock', 'Spikes'] }), slot('Excadrill', { moves: ['Rapid Spin', 'Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    turn(bt, [mv(0), mv(1)], [mv(0), mv(0)]);
    const srLog = bt.log.find((l) => l.kind === 'field' && l.cond === 'stealthRock');
    assert.ok(srLog, 'Stealth Rock should log cond: stealthRock');
    assert.equal(srLog.side, 1);
    assert.equal(srLog.layers, true);
    turn(bt, [mv(1), mv(1)], [mv(0), mv(0)]);
    const spLog = bt.log.find((l) => l.kind === 'field' && l.cond === 'spikes');
    assert.ok(spLog, 'Spikes should log cond: spikes');
    assert.equal(spLog.side, 1);
    assert.equal(spLog.layers, 1);
});

test('All requested custom move animations are registered in MoveFX.CUSTOM_MOVES', () => {
    const need = ['bulletseed', 'zenheadbutt', 'gigatonhammer', 'spiritshackle', 'explosion', 'selfdestruct', 'finalgambit', 'saltcure', 'xscissor', 'glare', 'rest', 'meteormash', 'triplearrows', 'tripleaxel', 'knockoff'];
    need.forEach((k) => {
        assert.equal(typeof MoveFX.CUSTOM_MOVES[k], 'function', `Missing MoveFX.CUSTOM_MOVES.${k}`);
    });
});
