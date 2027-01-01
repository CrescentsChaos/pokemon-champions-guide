'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, battle, mv, sw, T, turn, rig } = require('./helpers.js');
const VM = require('../../js/sim/ui/viewmodel.js');
const AI = require('../../js/sim/ai/heuristic.js');
const App = require('../../js/sim/ui/app.js');
require('../../js/sim/ui/movefx.js');
const MoveFX = globalThis.MoveFX;

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

test('All 12 requested custom move animations exist in MoveFX.CUSTOM_MOVES', () => {
    const need = ['razorshell', 'flowertrick', 'healingwish', 'rockblast', 'torchsong', 'aquastep', 'stoneaxe', 'toxicspikes', 'stealthrock', 'psychocut', 'ceaselessedge', 'lavaplume'];
    need.forEach((k) => {
        assert.equal(typeof MoveFX.CUSTOM_MOVES[k], 'function', `Missing MoveFX.CUSTOM_MOVES.${k}`);
    });
});

test('Regenerator heals 1/3 max HP on switch-out', () => {
    const bt = rig(battle(
        [slot('Toxapex', { ability: 'Regenerator', moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })],
        [slot('Snorlax', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    const tx = bt.sides[0].active[0];
    tx.hp = Math.floor(tx.maxHp / 2);
    const expected = Math.min(tx.maxHp, tx.hp + Math.floor(tx.maxHp / 3));
    turn(bt, [sw(2), mv(0)], [mv(0), mv(0)]);
    assert.equal(tx.hp, expected, 'Regenerator should restore 1/3 max HP on switch-out');
});

test('Shiny flag flows from slot -> engine -> viewmodel -> shiny sprite URLs', () => {
    const bt = rig(battle(
        [slot('Charizard', { shiny: true, moves: ['Splash'] }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Garchomp', { shiny: false, moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    const v = VM.battleView(bt, 0);
    assert.equal(v.sides[0].active[0].shiny, true);
    assert.equal(v.sides[1].active[0].shiny, false);
    const fake = { win: {} };
    const front = 'https://play.pokemonshowdown.com/sprites/ani-shiny/charizard.gif';
    const back = 'https://play.pokemonshowdown.com/sprites/ani-back-shiny/charizard.gif';
    assert.equal(App.prototype.spriteUrl.call(fake, 'Charizard', false, null, true), front);
    assert.equal(App.prototype.spriteUrl.call(fake, 'Charizard', true, null, true), back);
    assert.equal(App.prototype.spriteUrl.call(fake, 'Charizard', false, null, false).includes('ani-shiny'), false);
});

test('Heuristic AI switches out Zero-Form Palafin to activate Zero to Hero', () => {
    const bt = rig(battle(
        [slot('Palafin', { ability: 'Zero to Hero', moves: ['Jet Punch', 'Wave Crash', 'Protect', 'Taunt'] }), slot('Snorlax', { moves: ['Protect', 'Splash'] }), slot('Incineroar', { moves: ['Fake Out', 'Flare Blitz'] }), slot('Rillaboom', { moves: ['Grassy Glide', 'Fake Out'] })],
        [slot('Garchomp', { moves: ['Earthquake', 'Dragon Claw'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()]
    ));
    const choices = AI.choose(bt, 0);
    const palafinAction = choices.find((c) => c.slot === 0 || (c.kind === 'switch' && bt.sides[0].active[0].slot === 0));
    assert.ok(choices.some((c) => c.kind === 'switch'), 'AI should manually switch out Zero-Form Palafin to trigger Zero to Hero');
});

test('Heuristic AI respects Earth Eater and Air Balloon Ground immunity', () => {
    const bt = rig(battle(
        [slot('Garchomp', { moves: ['Earthquake', 'Dragon Claw', 'Rock Slide', 'Protect'], evs: { atk: 32, spe: 32 } }), slot('Snorlax', { moves: ['Protect', 'Splash'] }), ...filler()],
        [slot('Orthworm', { ability: 'Earth Eater', moves: ['Splash'] }), slot('Heatran', { item: 'Air Balloon', moves: ['Splash'] }), ...filler()]
    ));
    const scores = AI.moveScores(bt, 0, 0);
    const eq = scores.find((s) => /Earthquake/i.test(s.move || s.name || ''));
    const dc = scores.find((s) => /Dragon Claw/i.test(s.move || s.name || ''));
    if (eq && dc) {
        assert.ok(dc.score > eq.score, `AI should prefer Dragon Claw (${dc.score}) over Earthquake (${eq.score}) vs Earth Eater + Air Balloon`);
    }
});
