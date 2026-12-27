'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { slot, battle, mv, T, turn, rig, loadSim } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

test('Charizard Gigantamaxes into charizard-gmax and uses G-Max Wildfire with 4-turn DoT', () => {
    const VM = require('../../js/sim/ui/viewmodel.js');
    const bt = rig(battle(
        [slot('Charizard', { moves: ['Flamethrower', 'Air Slash', 'Protect'], evs: { spa: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: true } }
    ));
    const z = bt.sides[0].active[0];
    turn(bt, [mv(0, T(1, 0), { dynamax: true }), mv(0)], [mv(0), mv(0)]);
    assert.equal(z.dynamaxed, true);
    assert.equal(z.gigantamaxed, true);
    assert.equal(z.gmaxForme, 'charizard-gmax');
    assert.equal(bt.getRequest(0).active[0].moves[0].name, 'G-Max Wildfire');
    assert.equal(VM.battleView(bt, 0).sides[0].active[0].spriteName, 'charizard-gmax');
    assert.ok(bt.sides[1].cond.gmaxDots && bt.sides[1].cond.gmaxDots.wildfire);
    assert.ok(bt.sides[1].active[0].hp < bt.sides[1].active[0].maxHp);
    assert.ok(bt.log.some((e) => e.kind === 'dynamax' && e.gigantamax === true && e.forme === 'charizard-gmax'));
    // When Gigantamax ends, VM reverts spriteName back to original base species
    bt._endDynamax(z);
    assert.equal(z.gigantamaxed, false);
    assert.equal(z.gmaxForme, null);
    assert.equal(VM.battleView(bt, 0).sides[0].active[0].spriteName, 'Charizard');
    assert.ok(bt.log.some((e) => e.kind === 'dynamaxEnd' && e.gigantamax === true && e.baseSpecies === 'Charizard'));
});

test('Urshifu Single Strike and Rapid Strike Gigantamax with exact formes and bypass Protect', () => {
    const single = rig(battle(
        [slot('Urshifu', { moves: ['Wicked Blow', 'Protect'], evs: { atk: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Protect', 'Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: true } }
    ));
    const u1 = single.sides[0].active[0];
    const f1 = single.sides[1].active[0];
    const f1Hp = f1.hp;
    turn(single, [mv(0, T(1, 0), { dynamax: true }), mv(0)], [mv(0), mv(0)]);
    assert.equal(u1.gmaxForme, 'urshifu-gmax');
    assert.equal(single.getRequest(0).active[0].moves[0].name, 'G-Max One Blow');
    assert.ok(f1.hp < f1Hp, 'G-Max One Blow should bypass Protect');

    const rapid = rig(battle(
        [slot('Urshifu-Rapid-Strike', { moves: ['Surging Strikes', 'Protect'], evs: { atk: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Protect', 'Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: true } }
    ));
    const u2 = rapid.sides[0].active[0];
    const f2 = rapid.sides[1].active[0];
    const f2Hp = f2.hp;
    turn(rapid, [mv(0, T(1, 0), { dynamax: true }), mv(0)], [mv(0), mv(0)]);
    assert.equal(u2.gmaxForme, 'urshifu-rapidstrikegmax');
    assert.equal(rapid.getRequest(0).active[0].moves[0].name, 'G-Max Rapid Flow');
    assert.ok(f2.hp < f2Hp, 'G-Max Rapid Flow should bypass Protect');
});

test('G-Max spriteUrl resolves exact Showdown front/back URLs including Urshifu forms', () => {
    const App = require('../../js/sim/ui/app.js');
    const { data, env } = loadSim();
    const fakeDoc = { createElement: () => ({ style: {}, appendChild() {}, addEventListener() {}, setAttribute() {} }), addEventListener() {} };
    const app = new App({ doc: fakeDoc, root: fakeDoc.createElement('div'), env, data, win: {} });
    assert.equal(app.spriteUrl('charizard-gmax', false), 'https://play.pokemonshowdown.com/sprites/ani/charizard-gmax.gif');
    assert.equal(app.spriteUrl('charizard-gmax', true), 'https://play.pokemonshowdown.com/sprites/ani-back/charizard-gmax.gif');
    assert.equal(app.spriteUrl('urshifu-gmax', true), 'https://play.pokemonshowdown.com/sprites/ani-back/urshifu-gmax.gif');
    assert.equal(app.spriteUrl('urshifu-rapidstrikegmax', true), 'https://play.pokemonshowdown.com/sprites/ani-back/urshifu-rapidstrikegmax.gif');
    assert.equal(app.spriteUrl('urshifu-rapidstrikegmax', false), 'https://play.pokemonshowdown.com/sprites/ani/urshifu-rapidstrikegmax.gif');
});

test('All 33 G-Max Moves have custom animations in MoveFX.CUSTOM_MOVES', () => {
    const fs = require('node:fs');
    const vm = require('node:vm');
    const src = fs.readFileSync(require('node:path').join(__dirname, '..', '..', 'js', 'sim', 'ui', 'movefx.js'), 'utf8');
    const sandbox = { window: {}, globalThis: null, document: { createElement: () => ({ style: {}, appendChild() {}, animate() {} }) } };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(src, sandbox, { filename: 'movefx.js' });
    const CM = sandbox.window && sandbox.window.MoveFX && sandbox.window.MoveFX.CUSTOM_MOVES;
    assert.ok(CM, 'MoveFX.CUSTOM_MOVES missing');
    const expected = [
        'gmaxvinelash', 'gmaxwildfire', 'gmaxcannonade', 'gmaxbefuddle', 'gmaxvoltcrash',
        'gmaxgoldrush', 'gmaxchistrike', 'gmaxterror', 'gmaxfoamburst', 'gmaxresonance',
        'gmaxcuddle', 'gmaxreplenish', 'gmaxmalodor', 'gmaxmeltdown', 'gmaxdrumsolo',
        'gmaxfireball', 'gmaxhydrosnipe', 'gmaxwindrage', 'gmaxgravitas', 'gmaxstonesurge',
        'gmaxvolcalith', 'gmaxtartness', 'gmaxsweetness', 'gmaxsandblast', 'gmaxstunshock',
        'gmaxcentiferno', 'gmaxsmite', 'gmaxsnooze', 'gmaxfinale', 'gmaxsteelsurge',
        'gmaxdepletion', 'gmaxoneblow', 'gmaxrapidflow'
    ];
    for (const k of expected) {
        assert.equal(typeof CM[k], 'function', `Missing custom animation for ${k}`);
    }
});
