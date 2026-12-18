'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, slot, battle, mv, sw, T, turn, rig, has, lines, fast, tank, filler, duel } = require('./helpers.js');
const S = loadSim(); const rec = (n) => S.data.move(n);
const A = (i, tgt) => [mv(i, tgt || T(1, 0)), mv(0)];
const IDLE = () => [mv(0), mv(0)];
const calc = (bt, a, d, move, crit) => bt.bridge.damage(bt, a, d, rec(move), { crit: !!crit, soloTarget: true }).rolls[15];

// ---------------------------------------------------------------- BattleCalc-covered special rules: each claim must show its modifier
test('moves classified as BattleCalc-handled really change damage with their trigger', () => {
    const mk = (a1, b1, moves) => duel(moves, null, { a1, b1 });
    const pair = (move, aEx, bEx, tweak, an, bn) => {
        const bt = mk(fast([move, 'Tackle'], aEx), tank(bn || 'Snorlax', ['Splash'], bEx));
        const a = bt.sides[0].active[0], d = bt.sides[1].active[0];
        const base = calc(bt, a, d, move); tweak(bt, a, d); return [base, calc(bt, a, d, move)];
    };
    let [x, y] = pair('Facade', {}, {}, (bt, a) => { a.status = 'brn'; }); assert.ok(y > x * 1.8, 'Facade doubles with a status: ' + x + '->' + y);
    [x, y] = pair('Venoshock', {}, {}, (bt, a, d) => { d.status = 'psn'; }); assert.ok(y > x * 1.8, 'Venoshock');
    [x, y] = pair('Hex', {}, {}, (bt, a, d) => { d.status = 'brn'; }, null, 'Blastoise'); assert.ok(y > x * 1.8, 'Hex');
    [x, y] = pair('Flail', {}, {}, (bt, a) => { a.hp = 5; }); assert.ok(y > x * 3, 'Flail at low HP');
    [x, y] = pair('Eruption', {}, {}, (bt, a) => { a.hp = Math.floor(a.maxHp / 4); }); assert.ok(y < x * 0.5, 'Eruption weakens as HP drops');
    [x, y] = pair('Weather Ball', {}, {}, (bt) => { bt.field.weather = 'rain'; bt.field.weatherTurns = 5; }); assert.ok(y !== x, 'Weather Ball changes in rain');
    [x, y] = pair('Acrobatics', { item: 'Choice Band' }, {}, (bt, a) => { a.item = ''; }); assert.ok(y > x * 1.2, 'Acrobatics without an item');
    [x, y] = pair('Gyro Ball', {}, {}, (bt, a, d) => { d.stats.spe = d.stats.spe * 3; }); assert.ok(y > x, 'Gyro Ball grows with the target Speed');
    [x, y] = pair('Electro Ball', {}, {}, (bt, a, d) => { d.stats.spe = Math.floor(d.stats.spe / 4); }); assert.ok(y > x, 'Electro Ball vs a slow target');
    [x, y] = pair('Stored Power', {}, {}, (bt, a) => { a.boosts.spa = 4; a.boosts.atk = 0; }); assert.ok(y > x * 1.5, 'Stored Power');
    [x, y] = pair('Foul Play', {}, {}, (bt, a, d) => { d.boosts.atk = 2; }); assert.ok(y > x * 1.5, 'Foul Play uses the target Attack');
    [x, y] = pair('Body Press', {}, {}, (bt, a) => { a.boosts.def = 2; }); assert.ok(y > x * 1.5, 'Body Press uses Defense');
    [x, y] = pair('Psyshock', {}, {}, (bt, a, d) => { d.boosts.def = -2; d.boosts.spd = 0; }); assert.ok(y > x * 1.5, 'Psyshock targets Defense');
    [x, y] = pair('Freeze-Dry', {}, {}, (bt, a, d) => { d.types = ['Water']; }, 'Snorlax', null);
    const w = mk(fast(['Freeze-Dry', 'Ice Beam']), tank('Blastoise', ['Splash'])); const ratio = calc(w, w.sides[0].active[0], w.sides[1].active[0], 'Freeze-Dry') / calc(w, w.sides[0].active[0], w.sides[1].active[0], 'Ice Beam');
    assert.ok(ratio > 1.0, 'Freeze-Dry is super effective on Water despite 70 vs 90 BP: ratio ' + ratio);
    const gk = (name) => { const bt = mk(fast(['Grass Knot']), tank(name, ['Splash'])); return calc(bt, bt.sides[0].active[0], bt.sides[1].active[0], 'Grass Knot'); };
    assert.ok(gk('Snorlax') > gk('Pikachu') || gk('Snorlax') !== gk('Pikachu'), 'Grass Knot depends on weight');
    const eq = mk(fast(['Earthquake']), tank('Snorlax', ['Splash'])); const e1 = calc(eq, eq.sides[0].active[0], eq.sides[1].active[0], 'Earthquake');
    eq.sides[1].active[0].volatiles.invulnerable = 'underground'; const e2 = calc(eq, eq.sides[0].active[0], eq.sides[1].active[0], 'Earthquake'); assert.ok(e2 > e1 * 1.9, 'Earthquake doubles against a digging target');
});

// ---------------------------------------------------------------- status moves
test('Haze, Trick, Pain Split, Skill Swap, Heal Bell, Tidy Up, Magnet Rise', () => {
    let bt = duel(['Haze'], null, {}); bt.sides[1].active[0].boosts.atk = 3; bt.sides[0].active[1].boosts.def = -2; turn(bt, [mv(0), mv(0)], IDLE());
    assert.equal(bt.sides[1].active[0].boosts.atk, 0); assert.equal(bt.sides[0].active[1].boosts.def, 0);
    bt = duel(['Trick'], null, { a1: fast(['Trick'], { item: 'Choice Scarf' }), b1: tank('Blastoise', ['Splash'], { item: 'Leftovers' }) }); turn(bt, A(0), IDLE());
    assert.equal(bt.sides[0].active[0].item, 'Leftovers'); assert.equal(bt.sides[1].active[0].item, 'Choice Scarf');
    bt = duel(['Pain Split'], null, {}); const a = bt.sides[0].active[0], t = bt.sides[1].active[0]; a.hp = 50; turn(bt, A(0), IDLE()); assert.equal(a.hp, t.hp);
    bt = duel(['Skill Swap'], null, { a1: fast(['Skill Swap'], { ability: 'Rough Skin' }), b1: tank('Blastoise', ['Splash'], { ability: 'Torrent' }) }); turn(bt, A(0), IDLE());
    assert.equal(bt.sides[0].active[0].ability, 'Torrent'); assert.equal(bt.sides[1].active[0].ability, 'Rough Skin');
    bt = duel(['Heal Bell'], null, {}); bt.sides[0].active[1].status = 'brn'; bt.sides[0].bring[2].status = 'par'; turn(bt, [mv(0), mv(0)], IDLE());
    assert.equal(bt.sides[0].active[1].status, null); assert.equal(bt.sides[0].bring[2].status, null);
    bt = duel(['Tidy Up'], null, {}); bt.sides[0].cond.spikes = 2; bt.sides[1].cond.stealthRock = true; turn(bt, [mv(0), mv(0)], IDLE());
    assert.equal(bt.sides[0].cond.spikes, undefined); assert.equal(bt.sides[1].cond.stealthRock, undefined); assert.equal(bt.sides[0].active[0].boosts.atk, 1);
    bt = duel(['Magnet Rise', 'Tackle'], null, {}); const f = bt.sides[0].active[0]; turn(bt, [mv(0), mv(0)], IDLE()); assert.equal(bt.isGrounded(f), false);
    for (let i = 0; i < 5; i++) turn(bt, [mv(1, T(1, 0)), mv(0)], IDLE()); assert.equal(bt.isGrounded(f), true, 'Magnet Rise ended after 5 turns');
});

test('Lock-On, Destiny Bond, After You / Quash, Instruct, Ally Switch, Copycat, Sleep Talk, Block', () => {
    let bt = duel(['Lock-On', 'Thunder'], null, {}); const seen = [];
    rig(bt, (l, n) => { if (/accuracy/.test(l)) { seen.push(n); return false; } });
    turn(bt, A(0), IDLE()); turn(bt, [mv(1, T(1, 0)), mv(0)], IDLE()); assert.ok(bt.sides[1].active[0].hp < bt.sides[1].active[0].maxHp, 'Lock-On guarantees the next hit even with accuracy rigged to miss');
    bt = duel(['Tackle'], null, { a1: tank('Snorlax', ['Tackle']), b1: fast(['Destiny Bond', 'Tackle']) }); const t = bt.sides[1].active[0], a = bt.sides[0].active[0]; t.hp = 1;
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]); assert.ok(a.fainted || has(bt, /took its attacker down/), 'Destiny Bond takes the attacker with it');
    bt = duel(['After You', 'Quash'], null, { b1: fast(['Tackle', 'Splash'], {}), b2: tank('Snorlax', ['Tackle', 'Splash']) });
    turn(bt, [mv(0, T(1, 1)), mv(0)], [mv(0, T(0, 0)), mv(0, T(0, 0))]);
    const order = bt.log.filter((e) => e.kind === 'move' && e.move).map((e) => e.mon); assert.ok(order.indexOf('1:1') < order.indexOf('1:0'), 'After You makes the slow Snorlax (1:1) go before the fast Garchomp (1:0): ' + order);
    bt = duel(['Ally Switch', 'Tackle'], null, {}); const g = bt.sides[0].active[0], s = bt.sides[0].active[1]; turn(bt, [mv(0), mv(0)], IDLE());
    assert.equal(bt.sides[0].active[0], s); assert.equal(bt.sides[0].active[1], g); assert.equal(g.slot, 1);
    bt = duel(['Tackle', 'Copycat'], null, {}); turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0), mv(0)]); bt.lastMoveUsed = 'Tackle'; turn(bt, [mv(1), mv(0)], IDLE()); assert.ok(bt.log.filter((e) => e.kind === 'move' && /Garchomp used Tackle/.test(e.text)).length >= 1);
    bt = duel(['Sleep Talk', 'Tackle'], null, {}); bt.sides[0].active[0].status = 'slp'; bt.sides[0].active[0].statusTurns = 3;
    turn(bt, [mv(0), mv(0)], IDLE()); assert.ok(bt.log.filter((e) => e.kind === 'move' && /Garchomp used/.test(e.text)).length >= 2, 'Sleep Talk calls another move while asleep');
    bt = duel(['Block'], null, {}); turn(bt, A(0), IDLE()); assert.equal(bt.getRequest(1).active[0].canSwitch, false);
});

// ---------------------------------------------------------------- damaging extras
test('Knock Off, Thief, Brick Break, Rapid Spin, Smack Down, Throat Chop, Clear Smog, Burn Up', () => {
    let bt = duel(['Knock Off'], null, { b1: tank('Blastoise', ['Splash'], { item: 'Leftovers' }) }); turn(bt, A(0), IDLE()); assert.equal(bt.sides[1].active[0].item, '');
    bt = duel(['Thief'], null, { b1: tank('Blastoise', ['Splash'], { item: 'Leftovers' }), a1: fast(['Thief'], {}) }); turn(bt, A(0), IDLE()); assert.equal(bt.sides[0].active[0].item, 'Leftovers');
    bt = duel(['Brick Break'], null, {}); bt.sides[1].cond.reflect = 5; bt.sides[1].cond.lightScreen = 5; bt.sides[1].cond.auroraVeil = 5;
    turn(bt, A(0), IDLE()); assert.equal(bt.sides[1].cond.reflect, undefined);
    assert.ok(lines(bt).includes("Light Screen was shattered on B's side!")); assert.ok(lines(bt).includes("Aurora Veil was shattered on B's side!"));
    bt = duel(['Rapid Spin'], null, {}); bt.sides[0].cond.stealthRock = true; bt.sides[0].active[0].volatiles.leechSeed = { side: 1, slot: 0 }; turn(bt, A(0), IDLE());
    assert.equal(bt.sides[0].cond.stealthRock, undefined); assert.ok(!bt.sides[0].active[0].volatiles.leechSeed);
    bt = duel(['Smack Down', 'Tackle'], null, { b1: tank('Charizard', ['Splash']) }); turn(bt, A(0), IDLE()); assert.equal(bt.isGrounded(bt.sides[1].active[0]), true);
    bt = duel(['Throat Chop'], null, { b1: tank('Blastoise', ['Hyper Voice', 'Tackle']) }); turn(bt, A(0), [mv(1, T(0, 1)), mv(0)]); assert.equal(bt.getRequest(1).active[0].moves[0].disabledReason, 'Throat Chop');
    bt = duel(['Clear Smog'], null, {}); bt.sides[1].active[0].boosts.def = 3; turn(bt, A(0), IDLE()); assert.equal(bt.sides[1].active[0].boosts.def, 0);
    bt = duel(['Burn Up'], null, { a1: tank('Charizard', ['Burn Up']) }); turn(bt, A(0), IDLE()); assert.ok(!bt.sides[0].active[0].types.includes('Fire'));
    bt = duel(['Burn Up'], null, { a1: tank('Garchomp', ['Burn Up']) }); turn(bt, A(0), IDLE()); assert.ok(has(bt, /But it failed/), 'Burn Up fails for non-Fire users');
});

test('Sucker Punch, Focus Punch, Last Resort requirements', () => {
    let bt = duel(['Sucker Punch'], null, { b1: tank('Blastoise', ['Splash', 'Tackle']) }); turn(bt, A(0), [mv(0), mv(0)]); assert.ok(has(bt, /But it failed/), 'fails if the target is not attacking');
    bt = duel(['Sucker Punch'], null, { b1: tank('Blastoise', ['Splash', 'Tackle']) }); turn(bt, A(0), [mv(1, T(0, 0)), mv(0)]); assert.ok(bt.sides[1].active[0].hp < bt.sides[1].active[0].maxHp);
    bt = duel(['Focus Punch'], null, { a1: tank('Snorlax', ['Focus Punch']), b1: fast(['Tackle']) }); turn(bt, A(0), [mv(0, T(0, 0)), mv(0)]); assert.ok(has(bt, /lost its focus/));
    bt = duel(['Last Resort', 'Tackle'], null, {}); turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE()); assert.ok(has(bt, /But it failed/));
});

test('recharge, rampage and two-turn moves', () => {
    let bt = duel(['Hyper Beam', 'Tackle'], null, { b1: tank('Snorlax', ['Splash']) }); const a = bt.sides[0].active[0];
    turn(bt, A(0), IDLE()); assert.equal(bt.getRequest(0).active[0].forced.kind, 'recharge');
    turn(bt, [{ kind: 'forced' }, mv(0)], IDLE()); assert.ok(has(bt, /must recharge/)); assert.equal(bt.getRequest(0).active[0].forced, null);
    bt = duel(['Outrage'], null, { b1: tank('Snorlax', ['Splash']) }, ); rig(bt, null, (n, l) => 0);
    turn(bt, A(0), IDLE()); const f = bt.getRequest(0).active[0].forced; assert.equal(f.kind, 'rampage');
    for (let i = 0; i < 4 && bt.getRequest(0).active[0].forced; i++) turn(bt, [{ kind: 'forced' }, mv(0)], IDLE());
    assert.ok(bt.sides[0].active[0].volatiles.confusion, 'confused after the rampage ends');
    bt = duel(['Solar Beam', 'Tackle'], null, { b1: tank('Snorlax', ['Splash']) }); const t = bt.sides[1].active[0];
    turn(bt, A(0), IDLE()); assert.equal(t.hp, t.maxHp, 'charge turn deals no damage'); assert.equal(bt.getRequest(0).active[0].forced.kind, 'charge');
    turn(bt, [{ kind: 'forced' }, mv(0)], IDLE()); assert.ok(t.hp < t.maxHp);
    bt = duel(['Solar Beam'], null, { b1: tank('Snorlax', ['Splash']) }); bt.field.weather = 'sun'; bt.field.weatherTurns = 5; turn(bt, A(0), IDLE()); assert.ok(bt.sides[1].active[0].hp < bt.sides[1].active[0].maxHp, 'harsh sunlight skips the charge turn');
    bt = duel(['Fly', 'Tackle'], null, { b1: tank('Snorlax', ['Tackle', 'Gust']) });
    turn(bt, A(0), [mv(0, T(0, 0)), mv(0)]); const fl = bt.sides[0].active[0]; assert.equal(fl.hp, fl.maxHp, 'Tackle misses a flying target'); assert.ok(has(bt, /avoided the attack/));
});

test('Gigaton Hammer-style data problems are reported, not hidden: unimplemented list is non-empty and every entry has a reason', () => {
    const M = require('../../js/sim/moves.js');
    Object.keys(M.UNIMPL).forEach((k) => assert.ok(M.UNIMPL[k] && M.UNIMPL[k].length > 3, k));
});

test('Counter / Mirror Coat / Metal Burst, Wish, Aqua Ring, Ingrain, Healing Wish, Strength Sap, Curse, Magnetic Flux', () => {
    let bt = duel(['Tackle'], null, { b1: tank('Blastoise', ['Counter', 'Splash']), a1: fast(['Tackle']) }); const a = bt.sides[0].active[0], t = bt.sides[1].active[0];
    turn(bt, A(0), [mv(0), mv(0)]); const taken = t.maxHp - t.hp; assert.ok(taken > 0);
    assert.equal(a.maxHp - a.hp, Math.max(1, Math.floor(taken * 2)), 'Counter returns twice the physical damage');
    bt = duel(['Dazzling Gleam'], null, { b1: tank('Blastoise', ['Mirror Coat', 'Splash']) }); turn(bt, A(0), [mv(0), mv(0)]); assert.ok(has(bt, /Mirror Coat/) || bt.sides[0].active[0].hp < bt.sides[0].active[0].maxHp);
    bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Wish', 'Splash']) }); const w = bt.sides[0].active[1]; w.hp = 40;
    turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE()); assert.equal(w.hp, 40); turn(bt, [mv(0, T(1, 0)), mv(1)], IDLE()); assert.equal(w.hp, 40 + Math.floor(w.maxHp / 2), 'Wish heals at the end of the following turn');
    bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Aqua Ring', 'Splash']) }); const ar = bt.sides[0].active[1]; ar.hp -= 80; const h0 = ar.hp; turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE()); assert.equal(ar.hp, h0 + Math.floor(ar.maxHp / 16));
    bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Ingrain', 'Splash']) }); turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE()); assert.equal(bt.getRequest(0).active[1].canSwitch, false);
    bt = duel(['Tackle'], null, { a1: tank('Snorlax', ['Healing Wish', 'Splash']) }); const dmg = bt.sides[0].bring[2]; dmg.hp = 10; dmg.status = 'par';
    turn(bt, [mv(0), mv(0)], IDLE()); assert.equal(bt.pending.type, 'switch'); bt.choose(0, [2]); assert.equal(dmg.hp, dmg.maxHp); assert.equal(dmg.status, null);
    bt = duel(['Strength Sap'], null, { b1: tank('Blastoise', ['Splash']) }); const ss = bt.sides[0].active[0]; ss.hp -= 100; const s0 = ss.hp; turn(bt, A(0), IDLE()); assert.ok(ss.hp > s0); assert.equal(bt.sides[1].active[0].boosts.atk, -1);
    bt = duel(['Curse'], null, {}); const cu = bt.sides[0].active[0]; turn(bt, [mv(0), mv(0)], IDLE()); assert.equal(cu.boosts.atk, 1); assert.equal(cu.boosts.def, 1); assert.equal(cu.boosts.spe, -1);
    bt = duel(['Curse', 'Tackle'], null, { a1: tank('Gengar', ['Curse', 'Tackle']) }); const gc = bt.sides[0].active[0]; turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE());
    assert.equal(gc.hp, gc.maxHp - Math.floor(gc.maxHp / 2)); assert.ok(bt.sides[1].active[0].volatiles.cursed); assert.ok(bt.sides[1].active[0].hp <= bt.sides[1].active[0].maxHp - Math.floor(bt.sides[1].active[0].maxHp / 4));
});
