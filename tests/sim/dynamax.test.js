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
        [slot('Salamence', { moves: ['Flamethrower', 'Air Slash', 'Protect'], evs: { spa: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blastoise', { moves: ['Splash'] }), slot('Venusaur', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: true } }
    ));
    const z = bt.sides[0].active[0];
    const baseMaxHp = z.maxHp;

    // Turn 1: Dynamax + Flamethrower -> Max Flare (Special) -> sets Sun
    const VM = require('../../js/sim/ui/viewmodel.js');
    turn(bt, [mv(0, T(1, 0), { dynamax: true }), mv(0)], [mv(0), mv(0)]);
    assert.equal(z.dynamaxed, true);
    assert.equal(z.maxHp, baseMaxHp * 2);
    assert.equal(z.dynamaxTurns, 2);
    assert.equal(VM.battleView(bt, 0).sides[0].active[0].dynamaxed, true);
    assert.equal(VM.battleView(bt, 0).sides[0].active[0].dynamaxTurns, 2);
    assert.equal(bt.field.weather, 'sun');
    assert.ok(bt.log.some((e) => e.kind === 'dynamax' && e.mon === z.uid));

    // Request exposes converted Max Moves while preserving Special class on Flamethrower/Air Slash
    const req = bt.getRequest(0).active[0];
    assert.equal(req.moves[0].name, 'Max Flare');
    assert.equal(req.moves[0].category, 'Special');
    assert.equal(req.moves[1].name, 'Max Airstream');
    assert.equal(req.moves[1].category, 'Special');
    assert.equal(req.moves[2].name, 'Max Guard');

    // Turn 2: Max Airstream boosts user and ally Speed +1 (target Blastoise so it doesn't OHKO Venusaur)
    turn(bt, [mv(1, T(1, 0)), mv(0)], [mv(0), mv(0)]);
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

test('Heuristic AI utilizes Dynamax when allowed and Tera when allowed', () => {
    const { HeuristicAI } = require('./helpers.js').loadSim();
    const dmaxBt = rig(battle(
        [slot('Charizard', { moves: ['Air Slash', 'Flamethrower', 'Protect', 'Solar Beam'], evs: { spa: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Venusaur', { moves: ['Splash'] }), slot('Rillaboom', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: true, tera: false } }
    ));
    const dChoice = HeuristicAI.choose(dmaxBt, 0, () => 0);
    assert.ok(dChoice.some((d) => d && d.dynamax === true), 'Expected Heuristic AI to Dynamax when allowed and favored');

    const teraBt = rig(battle(
        [slot('Ogerpon', { item: 'Hearthflame Mask', moves: ['Ivy Cudgel', 'Wood Hammer', 'Spiky Shield', 'Follow Me'], evs: { atk: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Rillaboom', { moves: ['Splash'] }), slot('Amoonguss', { moves: ['Splash'] }), ...filler()],
        { rules: { tera: true, dynamax: false } }
    ));
    const tChoice = HeuristicAI.choose(teraBt, 0, () => 0);
    assert.ok(tChoice.some((d) => d && d.tera === true), 'Expected Heuristic AI to Terastallize when allowed and favored');
});

test('All 19 Max Moves have custom animations in MoveFX.CUSTOM_MOVES', () => {
    const fs = require('node:fs');
    const vm = require('node:vm');
    const src = fs.readFileSync(require('node:path').join(__dirname, '..', '..', 'js', 'sim', 'ui', 'movefx.js'), 'utf8');
    const sandbox = { window: {}, globalThis: null, document: { createElement: () => ({ style: {}, appendChild() {}, animate() {} }) } };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(src, sandbox, { filename: 'movefx.js' });
    const CM = sandbox.window && sandbox.window.MoveFX && sandbox.window.MoveFX.CUSTOM_MOVES;
    assert.ok(CM, 'MoveFX.CUSTOM_MOVES missing');
    const expected = [
        'maxguard', 'maxflare', 'maxflutterby', 'maxlightning', 'maxstrike',
        'maxknuckle', 'maxphantasm', 'maxhailstorm', 'maxooze', 'maxgeyser',
        'maxairstream', 'maxstarfall', 'maxwyrmwind', 'maxmindstorm', 'maxrockfall',
        'maxquake', 'maxdarkness', 'maxovergrowth', 'maxsteelspike'
    ];
    for (const k of expected) {
        assert.equal(typeof CM[k], 'function', `Missing custom animation for ${k}`);
    }
});

test('Choice Specs Sylveon does not get locked into Struggle while Dynamaxed', () => {
    const bt = rig(battle(
        [slot('Sylveon', { item: 'Choice Specs', ability: 'Pixilate', moves: ['Hyper Voice', 'Moonblast', 'Shadow Ball', 'Tera Blast'], evs: { spa: 32, hp: 32 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] }), ...filler()],
        { rules: { dynamax: true } }
    ));
    const syl = bt.sides[0].active[0];
    turn(bt, [mv(0, null, { dynamax: true }), mv(0)], [mv(0), mv(0)]);
    assert.equal(syl.dynamaxed, true);
    assert.equal(syl.volatiles.choiceLock, undefined, 'Dynamax must not create a Choice lock on the Max Move name');
    const req2 = bt.getRequest(0).active[0];
    assert.equal(req2.struggle, null, 'Sylveon should not be forced into Struggle on turn 2 of Dynamax');
    assert.ok(req2.moves.every((m) => !m.disabledReason), 'All moves should remain selectable while Dynamaxed with Choice Specs');
    // Can freely switch to a different Max Move on turn 2
    turn(bt, [mv(2, T(1, 0)), mv(0)], [mv(0), mv(0)]);
    assert.equal(bt.getRequest(0).active[0].struggle, null);
});

test('Dynamax grants immunity to flinch, OHKO moves, Destiny Bond, and Disable', () => {
    const bt = rig(battle(
        [slot('Salamence', { moves: ['Flamethrower', 'Air Slash'], evs: { spa: 32, spe: 32, hp: 2 } }), slot('Snorlax', { moves: ['Splash'] }), ...filler()],
        [slot('Dugtrio', { moves: ['Fissure', 'Splash'] }), slot('Wobbuffet', { moves: ['Destiny Bond', 'Splash'] }), ...filler()],
        { rules: { dynamax: true } }
    ));
    const sal = bt.sides[0].active[0];
    turn(bt, [mv(0, T(1, 0), { dynamax: true }), mv(0)], [mv(0, T(0, 0)), mv(1)]); // Fissure fails on Dynamax
    assert.equal(sal.fainted, false);
    // Flinch & Disable are ignored while Dynamaxed
    sal.volatiles.flinch = true;
    sal.volatiles.disable = { move: 'Flamethrower', turns: 4 };
    assert.equal(bt._moveRestriction(sal, sal.moves[0]), null);
    assert.equal(bt._beforeMove(sal, sal.moves[0].rec), true);
    assert.equal(sal.volatiles.flinch, undefined);
    // Destiny Bond does not KO Dynamaxed attacker
    const wob = bt.sides[1].active[1];
    wob.hp = 1;
    wob.volatiles.destinyBond = true;
    turn(bt, [mv(0, T(1, 1)), mv(0)], [mv(1), mv(1)]);
    assert.equal(wob.fainted, true);
    assert.equal(sal.fainted, false);
});
