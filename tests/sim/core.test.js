'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const { loadSim, slot, battle, mv, sw, T, turn, rig, lines, usedOrder, has, hp } = H;
const S = loadSim();

const fast = (extra) => slot('Garchomp', Object.assign({ moves: ['Tackle', 'Rock Slide', 'Earthquake', 'Protect'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }, extra));
const tank = (name, moves, extra) => slot(name || 'Snorlax', Object.assign({ moves: moves || ['Tackle', 'Protect', 'Swords Dance'], evs: { hp: 32, def: 32, spd: 2 } }, extra));
const bench = () => [slot('Blissey', { moves: ['Tackle'] }), slot('Chansey', { moves: ['Tackle'] })];
const teamA = (a, b) => [a || fast(), b || tank('Snorlax'), ...bench()];
const teamB = (a, b) => [a || tank('Blastoise'), b || tank('Venusaur'), ...bench()];

// ------------------------------------------------------------------ setup & choices
test('preview: must bring exactly N, no duplicates; first 2 are leads', () => {
    const bt = battle(teamA(), teamB(), { preview: false });
    assert.equal(bt.phase, 'preview');
    assert.equal(bt.getRequest(0).bring, 4);
    assert.equal(bt.choose(0, [0, 1, 2]).ok, false);
    assert.equal(bt.choose(0, [0, 0, 1, 2]).ok, false);
    assert.equal(bt.choose(0, [0, 1, 2, 9]).ok, false);
    assert.equal(bt.choose(0, [3, 2, 1, 0]).ok, true);
    assert.equal(bt.choose(1, [0, 1, 2, 3]).ok, true);
    assert.equal(bt.sides[0].active[0].name, 'Chansey');
    assert.equal(bt.sides[0].active[1].name, 'Blissey');
});

test('choice validation: bad move index, bad target, missing decision, same switch twice, disabled move', () => {
    const bt = battle(teamA(), teamB());
    assert.equal(bt.choose(0, [mv(9, T(1, 0)), mv(0, T(1, 0))]).ok, false);
    assert.equal(bt.choose(0, [mv(0, T(0, 0)), mv(0, T(1, 0))]).ok, false, 'Tackle cannot target self');
    assert.equal(bt.choose(0, [mv(0, T(1, 0))]).ok, false, 'missing second decision');
    assert.equal(bt.choose(0, [sw(2), sw(2)]).ok, false, 'both slots to the same Pokemon');
    bt.sides[0].active[0].moves[0].pp = 0;
    assert.equal(bt.choose(0, [mv(0, T(1, 0)), mv(0, T(1, 0))]).ok, false, 'no PP left');
    assert.equal(bt.choose(0, [mv(1), mv(0, T(1, 0))]).ok, true, 'Rock Slide needs no target');
});

test('determinism: same seed + same choices = identical log; different seed differs', () => {
    const run = (seed) => {
        const bt = battle(teamA(), teamB(), { seed });
        for (let i = 0; i < 3; i++) turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 1))], [mv(0, T(0, 0)), mv(0, T(0, 1))]);
        return bt.logText(true);
    };
    assert.equal(run(77), run(77));
    assert.notEqual(run(77), run(78));
});

test('replay: feeding choiceHistory into a fresh battle reproduces the log', () => {
    const { env, data, Engine } = S;
    const mk = () => new Engine.Battle(env, data, { seed: 5, rules: { skipValidation: true }, teams: [{ name: 'A', slots: teamA() }, { name: 'B', slots: teamB() }] });
    const a = mk(); const bot = new S.PRNG('x');
    let guard = 0;
    while (!a.ended && guard++ < 400) a.pending.sides.forEach((s) => a.choose(s, S.RandomBot.chooseRandom(a, s, (n) => bot.int(n))));
    const b = mk();
    a.choiceHistory.forEach((h) => assert.equal(b.choose(h.side, h.choice).ok, true));
    assert.equal(b.logText(true), a.logText(true));
    assert.equal(b.winner, a.winner);
});

// ------------------------------------------------------------------ speed / priority
test('action order follows effective Speed; Trick Room reverses it', () => {
    const mk = () => battle([fast(), tank('Incineroar'), ...bench()], [slot('Salamence', { moves: ['Tackle'], nature: 'Jolly' }), tank('Snorlax'), ...bench()]);
    let bt = rig(mk());
    const speeds = [[0, 0], [0, 1], [1, 0], [1, 1]].map(([s, i]) => ({ n: bt.sides[s].active[i].name, v: bt.effectiveSpeed(bt.sides[s].active[i]) }));
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 0))]);
    assert.deepEqual(usedOrder(bt), speeds.slice().sort((x, y) => y.v - x.v).map((x) => x.n));
    bt = rig(mk()); bt.field.trickRoom = 5;
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 0))]);
    assert.deepEqual(usedOrder(bt), speeds.slice().sort((x, y) => x.v - y.v).map((x) => x.n));
});

test('priority brackets beat Speed (Quick Attack, Fake Out, Protect +4)', () => {
    const bt = rig(battle(teamA(null, tank('Snorlax', ['Quick Attack'])), teamB()));
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(1)]);
    assert.deepEqual(usedOrder(bt).slice(0, 2), ['Venusaur', 'Snorlax'], 'Protect (+4) then Quick Attack (+1)');
});

test('Speed ties are broken by the seeded RNG: both orders occur, same seed repeats', () => {
    const order = (seed) => {
        const bt = battle([slot('Snorlax', { moves: ['Tackle'] }), slot('Snorlax', { moves: ['Tackle'] }), ...bench()], [slot('Snorlax', { moves: ['Tackle'] }), slot('Snorlax', { moves: ['Tackle'] }), ...bench()], { seed });
        turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 0))]);
        return bt.log.filter((e) => e.kind === 'move').map((e) => e.mon).join(',');
    };
    const seen = new Set(); for (let s = 1; s <= 40; s++) seen.add(order(s));
    assert.ok(seen.size > 1, 'tie order should vary with the seed');
    assert.equal(order(9), order(9));
});

test('paralysis halves Speed; Tailwind doubles it (via BattleCalc)', () => {
    const bt = battle(teamA(), teamB());
    const m = bt.sides[0].active[0]; const base = bt.effectiveSpeed(m);
    m.status = 'par'; assert.equal(bt.effectiveSpeed(m), Math.floor(base / 2));
    m.status = null; bt.sides[0].cond.tailwind = 3; assert.equal(bt.effectiveSpeed(m), base * 2);
});

test('order is recomputed mid-turn when Speed changes (Tailwind makes a slow ally outspeed a foe)', () => {
    const bt = rig(battle([fast({ moves: ['Tailwind'] }), tank('Snorlax', ['Tackle']), ...bench()], [tank('Incineroar', ['Tackle']), tank('Shuckle', ['Tackle']), ...bench()]));
    const slow = bt.sides[0].active[1], foe = bt.sides[1].active[0];
    assert.ok(bt.effectiveSpeed(slow) < bt.effectiveSpeed(foe) && bt.effectiveSpeed(slow) * 2 > bt.effectiveSpeed(foe), 'scenario needs Tailwind to flip the order');
    turn(bt, [mv(0), mv(0, T(1, 1))], [mv(0, T(0, 0)), mv(0, T(0, 0))]);
    const o = usedOrder(bt);
    assert.ok(o.indexOf('Snorlax') < o.indexOf('Incineroar'), 'Snorlax should act before Incineroar after Tailwind: ' + o);
});

// ------------------------------------------------------------------ targeting & damage
const rollsOf = (bt, atk, def, name, solo) => S.env.BC && bt.bridge.damage(bt, atk, def, S.data.move(name), { crit: false, soloTarget: solo }).rolls;

test('spread move: x0.75 only when 2+ targets are hit; solo target takes full damage', () => {
    let bt = rig(battle(teamA(), teamB()));
    const atk = bt.sides[0].active[0], t0 = bt.sides[1].active[0], t1 = bt.sides[1].active[1];
    const spreadRolls = rollsOf(bt, atk, t0, 'Rock Slide', false), soloRolls = rollsOf(bt, atk, t0, 'Rock Slide', true);
    assert.ok(Math.max(...spreadRolls) < Math.max(...soloRolls));
    const h0 = t0.hp, h1 = t1.hp;
    turn(bt, [mv(1), mv(2)], [mv(2), mv(2)]);
    assert.ok(spreadRolls.includes(h0 - t0.hp), 'dealt ' + (h0 - t0.hp) + ' not in spread rolls');
    assert.ok(h1 - t1.hp > 0);
    // one foe left
    bt = rig(battle(teamA(), teamB())); bt.faint(bt.sides[1].active[1]);
    const t = bt.sides[1].active[0]; const before = t.hp; const solo = rollsOf(bt, bt.sides[0].active[0], t, 'Rock Slide', true);
    turn(bt, [mv(1), mv(2)], [mv(2), null]);
    assert.ok(solo.includes(before - t.hp), 'solo target should use unreduced rolls');
});

test('Earthquake hits both foes and the ally; Protect only shields its user', () => {
    const bt = rig(battle(teamA(null, tank('Snorlax', ['Tackle', 'Protect'])), teamB()));
    const ally = bt.sides[0].active[1];
    turn(bt, [mv(2), mv(1)], [mv(2), mv(2)]);
    assert.ok(has(bt, /Snorlax protected itself/)); assert.equal(ally.hp, ally.maxHp);
    assert.ok(bt.sides[1].active[0].hp < bt.sides[1].active[0].maxHp);
});

test('Follow Me and Rage Powder redirect single-target moves; Grass types ignore Rage Powder', () => {
    let bt = rig(battle(teamA(), [tank('Blastoise'), tank('Clefable', ['Follow Me', 'Rage Powder']), ...bench()]));
    turn(bt, [mv(0, T(1, 0)), mv(2)], [mv(2), mv(0)]);
    assert.ok(has(bt, /Clefable became the center of attention/));
    assert.equal(hp(bt, 1, 0), bt.sides[1].active[0].maxHp, 'Blastoise untouched'); assert.ok(hp(bt, 1, 1) < bt.sides[1].active[1].maxHp);
    bt = rig(battle([slot('Venusaur', { moves: ['Tackle'], evs: { atk: 32 } }), tank('Snorlax'), ...bench()], [tank('Blastoise'), tank('Clefable', ['Follow Me', 'Rage Powder']), ...bench()]));
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(2), mv(1)]);
    assert.ok(hp(bt, 1, 0) < bt.sides[1].active[0].maxHp, 'Grass-type attacker ignores Rage Powder');
});

test('retargeting when the target faints; move fails when no target remains', () => {
    let bt = rig(battle(teamA(), teamB()));
    bt.sides[1].active[0].hp = 1;
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(2), mv(2)]);
    assert.ok(has(bt, /switched targets to/));
    bt = rig(battle([fast(), tank('Snorlax', ['Tackle']), ...bench()], teamB()));
    bt.sides[1].active[0].hp = 1; bt.sides[1].active[1].hp = 1;
    turn(bt, [mv(1), mv(0, T(1, 0))], [mv(2), mv(2)]);
    assert.ok(has(bt, /no target/));
});

// ------------------------------------------------------------------ protection family
const withB = (b0, b1, a0, a1) => rig(battle(teamA(a0, a1), teamB(b0, b1)));

test('Protect blocks; consecutive Protect can fail; Protect fails if the user moves last', () => {
    let bt = withB(tank('Blastoise', ['Protect']), null);
    const t = bt.sides[1].active[0];
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 1))], [mv(0), mv(1)]);
    assert.equal(t.hp, t.maxHp);
    rig(bt, (l) => (/consecutive/.test(l) ? false : undefined));
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 1))], [mv(0), mv(1)]);
    assert.ok(t.hp < t.maxHp, 'second Protect failed (rigged), attack landed');
    // last to move: only B1 left acting after A1's Helping Hand
    bt = withB(tank('Blastoise', ['Protect']), null, fast({ moves: ['Helping Hand'] }), null);
    bt.faint(bt.sides[0].active[1]); bt.faint(bt.sides[1].active[1]);
    turn(bt, [mv(0), null], [mv(0), null]);
    assert.ok(has(bt, /But it failed/));
});

test('Wide Guard stops spread moves, not single-target; Quick Guard stops priority moves', () => {
    let bt = withB(tank('Blastoise', ['Tackle']), tank('Venusaur', ['Wide Guard']), fast(), tank('Snorlax', ['Tackle']));
    turn(bt, [mv(1), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0)]);
    assert.ok(has(bt, /protected .*Wide Guard/) || has(bt, /Wide Guard/));
    const b0 = bt.sides[1].active[0];
    assert.ok(b0.hp < b0.maxHp, 'Tackle (single target) still hits through Wide Guard');
    bt = withB(tank('Blastoise', ['Tackle']), tank('Venusaur', ['Quick Guard']), tank('Snorlax', ['Quick Attack']), tank('Snorlax', ['Tackle']));
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0)]);
    assert.ok(has(bt, /Quick Guard/)); 
    const b = bt.sides[1].active[0]; const dmgLines = bt.log.filter((e) => e.kind === 'damage' && e.mon === b.uid).length;
    assert.equal(dmgLines, 1, 'only the non-priority Tackle landed');
});

test('Mat Block works on the first turn only; Fake Out works on the first turn only and flinches', () => {
    let bt = withB(tank('Blastoise', ['Tackle']), tank('Venusaur', ['Mat Block', 'Tackle']), fast({ moves: ['Fake Out', 'Tackle'] }), tank('Snorlax', ['Tackle']));
    turn(bt, [mv(1, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0)]);
    assert.ok(has(bt, /Mat Block/));
    turn(bt, [mv(1, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0)]);
    assert.ok(has(bt, /But it failed/), 'Mat Block fails on turn 2');
    bt = withB(tank('Blastoise', ['Tackle']), tank('Venusaur', ['Tackle']), fast({ moves: ['Fake Out'] }), tank('Snorlax', ['Tackle']));
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 1))], [mv(0, T(0, 0)), mv(0, T(0, 0))]);
    assert.ok(has(bt, /Blastoise flinched/), 'Fake Out flinches a target that has not moved');
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 1))], [mv(0, T(0, 0)), mv(0, T(0, 0))]);
    assert.ok(bt.log.filter((e) => e.kind === 'fail').length >= 1, 'Fake Out fails after the first turn');
});

test('Fake Out fails on the turn after entry, including when switching in during the previous turn', () => {
    let bt = withB(tank('Blastoise', ['Tackle']), tank('Venusaur', ['Tackle']),
        fast({ moves: ['Fake Out', 'Tackle'] }), tank('Snorlax', ['Tackle']));
    const user = bt.sides[0].active[0];
    user.volatiles.flinch = true;
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 1))]);
    assert.equal(user.moveActions, 0, 'flinching prevents a move action on entry turn');
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 1))]);
    assert.ok(has(bt, /But it failed/), 'Fake Out fails on the next turn even without a prior move action');

    bt = rig(battle([
        fast({ moves: ['Tackle'] }), tank('Snorlax', ['Tackle']),
        tank('Gengar', ['Fake Out', 'Tackle']), tank('Venusaur', ['Tackle'])
    ], [tank('Blastoise', ['Tackle']), tank('Venusaur', ['Tackle'])]));
    turn(bt, [sw(2), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 1))]);
    const switchedIn = bt.sides[0].active[0];
    assert.equal(switchedIn.enteredTurn, 1, 'the switch-in happened on turn 1');
    switchedIn.volatiles.flinch = true;
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 1))]);
    assert.equal(switchedIn.moveActions, 0, 'flinching prevents a move action on the first turn after switching in');
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 1))]);
    assert.ok(has(bt, /But it failed/), 'Fake Out fails on the turn after switching in');
});

test("Spiky Shield / King's Shield / Baneful Bunker punish contact (values from moves.json)", () => {
    let bt = withB(tank('Blastoise', ['Spiky Shield']), null, fast({ moves: ['Tackle'] }));
    const a = bt.sides[0].active[0]; turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 1))], [mv(0), mv(1)]);
    assert.equal(a.hp, a.maxHp - Math.floor(a.maxHp / 8));
    bt = withB(tank('Blastoise', ['Kings Shield']), null, fast({ moves: ['Tackle'] })); const a2 = bt.sides[0].active[0];
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 1))], [mv(0), mv(1)]);
    assert.equal(a2.boosts.atk, -2);
    bt = withB(tank('Blastoise', ['Baneful Bunker']), null, fast({ moves: ['Tackle'] })); const a3 = bt.sides[0].active[0];
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 1))], [mv(0), mv(1)]);
    assert.equal(a3.status, 'psn');
});

test('Feint hits through Protect and breaks it', () => {
    const bt = withB(tank('Blastoise', ['Protect']), null, fast({ moves: ['Feint'] }), tank('Snorlax', ['Tackle']));
    const t = bt.sides[1].active[0];
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0), mv(1)]);
    assert.ok(has(bt, /protection was broken/));
    assert.equal(bt.log.filter((e) => e.kind === 'damage' && e.mon === t.uid).length, 2, 'Feint and the following Tackle both land');
});

// ------------------------------------------------------------------ field
test('weather lasts 5 turns (4 sandstorm ticks) and Trick Room / Tailwind durations', () => {
    const bt = rig(battle([tank('Snorlax', ['Sandstorm', 'Tackle']), tank('Blissey', ['Trick Room', 'Tackle']), ...bench()], [tank('Snorlax', ['Tailwind', 'Tackle']), tank('Blissey', ['Tackle']), ...bench()]));
    const s = bt.sides[1].active[0]; const start = s.hp;
    turn(bt, [mv(0), mv(0)], [mv(0), mv(0, T(0, 0))]);
    assert.equal(bt.field.weather, 'sand'); assert.equal(bt.field.weatherTurns, 4); assert.equal(bt.field.trickRoom, 4); assert.equal(bt.sides[1].cond.tailwind, 3);
    for (let i = 0; i < 4; i++) turn(bt, [mv(1, T(1, 1)), mv(1, T(1, 1))], [mv(1, T(0, 1)), mv(0, T(0, 1))]);
    assert.equal(bt.field.weather, null, 'weather over after 5 end-of-turns');
    assert.equal(bt.field.trickRoom, 0); assert.equal(bt.sides[1].cond.tailwind, undefined);
    assert.ok(has(bt, /sandstorm rages/));
});

test('using Trick Room while active ends it', () => {
    const bt = rig(battle([tank('Snorlax', ['Trick Room']), tank('Blissey', ['Tackle']), ...bench()], teamB()));
    turn(bt, [mv(0), mv(0, T(1, 0))], [mv(0, T(0, 1)), mv(0, T(0, 1))]); assert.ok(bt.field.trickRoom > 0);
    turn(bt, [mv(0), mv(0, T(1, 0))], [mv(0, T(0, 1)), mv(0, T(0, 1))]); assert.equal(bt.field.trickRoom, 0);
});

test('Reflect halves physical damage through BattleCalc; Aurora Veil needs Snow', () => {
    const bt = rig(battle(teamA(), teamB()));
    const atk = bt.sides[0].active[0], def = bt.sides[1].active[0];
    const plain = bt.bridge.damage(bt, atk, def, S.data.move('Tackle'), { crit: false, soloTarget: true }).rolls[15];
    bt.sides[1].cond.reflect = 5;
    const screened = bt.bridge.damage(bt, atk, def, S.data.move('Tackle'), { crit: false, soloTarget: true }).rolls[15];
    assert.ok(screened < plain && screened >= Math.floor(plain / 2) - 1);
    const v = rig(battle([tank('Snorlax', ['Aurora Veil']), tank('Blissey', ['Tackle']), ...bench()], teamB()));
    turn(v, [mv(0), mv(0, T(1, 0))], [mv(0, T(0, 1)), mv(0, T(0, 1))]);
    assert.ok(has(v, /But it failed/), 'Aurora Veil fails without Snow');
});

test('hazards: Stealth Rock, Spikes (grounded only), Toxic Spikes, Sticky Web', () => {
    const bt = battle(teamA(), teamB(), { seed: 3 });
    const c = bt.sides[0].cond; c.stealthRock = true; c.spikes = 2; c.toxicSpikes = 2; c.stickyWeb = true;
    const m = bt.sides[0].bring[2]; // Blissey enters
    const hpBefore = m.hp;
    bt._enter([{ mon: m, slot: 0 }], 'switch');
    const rock = Math.floor(m.maxHp * S.env.BC.getTypeModifier('Rock', ['Normal']) / 8);
    assert.equal(m.hp, hpBefore - rock - Math.floor(m.maxHp / 6));
    assert.equal(m.status, 'tox'); assert.equal(m.boosts.spe, -1);
    const f = slot('Charizard', { moves: ['Tackle'] }); const bt2 = battle([f, tank('Snorlax'), ...bench()], teamB()); const fl = bt2.sides[0].active[0];
    assert.equal(bt2.isGrounded(fl), false);
});

test('Gravity grounds Flying types; terrain blocks sleep (Electric) and status (Misty)', () => {
    const bt = battle([slot('Charizard', { moves: ['Tackle'] }), tank('Snorlax'), ...bench()], teamB());
    const fl = bt.sides[0].active[0]; bt.field.gravity = 5; assert.equal(bt.isGrounded(fl), true);
    bt.field.gravity = 0; bt.field.terrain = 'electric'; assert.ok(!bt.statusBlocker(bt.sides[0].active[1], 'slp', null) === false);
    assert.equal(bt.statusBlocker(fl, 'slp', null), null, 'flying (ungrounded) is not protected');
    bt.field.terrain = 'misty'; assert.ok(bt.statusBlocker(bt.sides[0].active[1], 'brn', null));
});

// ------------------------------------------------------------------ Mega
test('Mega Evolution: after switches, before moves; Speed/ability/types update; one per side; reverts on faint', () => {
    const v = () => slot('Gengar', { item: 'Gengarite', ability: 'Cursed Body', moves: ['Tackle', 'Protect'], evs: { hp: 32, def: 32 } });
    const bt = rig(battle([v(), slot('Charizard', { item: 'Charizardite Y', moves: ['Tackle'] }), ...bench()], teamB()));
    const m = bt.sides[0].active[0]; const req = bt.getRequest(0);
    assert.equal(req.active[0].canMega, true); assert.equal(req.active[0].megaForme, 'Gengar-Mega');
    assert.equal(bt.choose(0, [mv(0, T(1, 0), { mega: true }), mv(0, T(1, 0), { mega: true })]).ok, false, 'only one Mega per side per turn');
    const spBefore = bt.effectiveSpeed(m); const typesBefore = m.types.join('/');
    assert.equal(bt.choose(0, [mv(0, T(1, 0), { mega: true }), mv(0, T(1, 0))]).ok, true); bt.choose(1, [mv(0, T(0, 0)), mv(0, T(0, 0))]);
    const mi = bt.log.findIndex((e) => e.kind === 'mega' && /Mega Evolved/.test(e.text)); const ui = bt.log.findIndex((e) => e.kind === 'move');
    assert.ok(mi >= 0 && mi < ui, 'Mega before the first move');
    assert.equal(m.speciesRec.Name, 'Gengar-Mega'); assert.equal(m.mega, true); assert.equal(bt.sides[0].megaUsed, true);
    assert.ok(bt.effectiveSpeed(m) > spBefore, 'Speed recalculated from Mega stats'); assert.equal(m.ability, 'Shadow Tag');
    assert.equal(bt.getRequest(0).active[1].canMega, false, 'side already used its Mega Evolution');
    bt.faint(m); assert.equal(m.speciesRec.Name, 'Gengar'); assert.equal(m.mega, false); assert.equal(bt.sides[0].megaUsed, true);
});

test('Mega Garchomp Z immediately replaces Rough Skin with Levitate and updates stats', () => {
    const garchomp = slot('Garchomp', { item: 'Garchompite Z', ability: 'Rough Skin', moves: ['Tackle'] });
    const bt = rig(battle([garchomp, tank('Snorlax'), ...bench()],
        [tank('Blastoise', ['Earthquake']), tank('Venusaur'), ...bench()]));
    const m = bt.sides[0].active[0];
    const speedBefore = m.stats.spe;
    const spAtkBefore = m.stats.spa;

    turn(bt, [mv(0, T(1, 0), { mega: true }), mv(0, T(1, 0))], [mv(0), mv(0, T(0, 0))]);

    assert.equal(m.speciesRec.Name, 'Garchomp-Mega-Z');
    assert.equal(m.ability, 'Levitate');
    assert.equal(bt.isGrounded(m), false);
    assert.ok(m.stats.spe > speedBefore && m.stats.spa > spAtkBefore);
    assert.ok(has(bt, /doesn't affect Garchomp/), 'Levitate applies to attacks in the Mega Evolution turn');
});

test('Mega stone resolution: X/Y formes, gender formes, wrong holder', () => {
    const d = S.data;
    assert.equal(d.megaFormeFor('Charizard', 'Charizardite X').Name, 'Charizard-Mega-X');
    assert.equal(d.megaFormeFor('Charizard', 'Charizardite Y').Name, 'Charizard-Mega-Y');
    assert.equal(d.megaFormeFor('Meowstic-F', 'Meowsticite').Name, 'Meowstic-F-Mega');
    for (const species of ['Tatsugiri', 'Tatsugiri-Droopy', 'Tatsugiri-Stretchy']) {
        assert.equal(d.megaFormeFor(species, 'Tatsugirinite').Name, 'Tatsugiri-Mega');
    }
    assert.equal(d.megaFormeFor('Venusaur', 'Charizardite X'), null);
});

test('all Tatsugiri formes can Mega Evolve into Tatsugiri-Mega in battle', () => {
    for (const species of ['Tatsugiri', 'Tatsugiri-Droopy', 'Tatsugiri-Stretchy']) {
        const bt = battle([
            slot(species, { item: 'Tatsugirinite' }),
            tank('Snorlax'),
            ...bench()
        ], teamB());
        const active = bt.getRequest(0).active[0];
        assert.equal(active.canMega, true, `${species} can Mega Evolve`);
        assert.equal(active.megaForme, 'Tatsugiri-Mega');
    }
});

// ------------------------------------------------------------------ switching
test('voluntary switch happens before moves and the incoming Pokemon takes the hit', () => {
    const bt = rig(battle(teamA(), teamB()));
    const incoming = bt.sides[0].bring[2];
    turn(bt, [sw(2), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 1))]);
    assert.equal(bt.sides[0].active[0], incoming);
    assert.ok(incoming.hp < incoming.maxHp);
    const o = bt.log.findIndex((e) => e.kind === 'switch' && /was withdrawn/.test(e.text)); const u = bt.log.findIndex((e) => e.kind === 'move');
    assert.ok(o < u);
});

test('fainted Pokemon are replaced at end of turn, both sides asked simultaneously', () => {
    const bt = rig(battle(teamA(), teamB()));
    [0, 1].forEach((i) => { const m = bt.sides[i].active[0]; m.hp = 1; m.status = 'psn'; });
    turn(bt, [mv(2), mv(2)], [mv(2), mv(2)]);
    assert.equal(bt.pending.type, 'switch');
    assert.deepEqual(bt.pending.sides, [0, 1]);
    assert.equal(bt.choose(0, [null]).ok, false, 'must fill the empty slot when a Pokemon is available');
    assert.equal(bt.choose(0, [2]).ok, true); assert.equal(bt.choose(1, [3]).ok, true);
    assert.equal(bt.pending.type, 'move');
    assert.equal(bt.sides[0].active[0].name, 'Blissey'); assert.equal(bt.sides[1].active[0].name, 'Chansey');
    assert.equal(bt.turn, 2, 'turn 2 starts right after the replacements');
});

test('U-turn asks for a switch mid-turn; Baton Pass passes boosts; Roar drags a Pokemon out', () => {
    let bt = rig(battle([fast({ moves: ['U-turn'] }), tank('Snorlax'), ...bench()], teamB()));
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(2), mv(2)]);
    assert.equal(bt.pending.type, 'switch'); assert.deepEqual(bt.pending.sides, [0]);
    assert.equal(bt.choose(0, [2]).ok, true); assert.equal(bt.sides[0].active[0].name, 'Blissey');
    bt = rig(battle([tank('Snorlax', ['Swords Dance', 'Baton Pass']), tank('Blissey'), ...bench()], teamB()));
    turn(bt, [mv(0), mv(0, T(1, 0))], [mv(2), mv(2)]);
    turn(bt, [mv(1), mv(0, T(1, 0))], [mv(2), mv(2)]);
    assert.equal(bt.pending.type, 'switch'); bt.choose(0, [2]);
    assert.equal(bt.sides[0].active[0].boosts.atk, 2, 'Attack boost passed');
    bt = rig(battle(teamA(null, tank('Snorlax', ['Tackle'])), [tank('Blastoise'), tank('Venusaur'), ...bench()]));
    bt.sides[0].active[0].moves = [{ name: 'Roar', rec: S.data.move('Roar'), pp: 5, maxPp: 5 }];
    const target = bt.sides[1].active[0];
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 1))], [mv(2), mv(2)]);
    assert.notEqual(bt.sides[1].active[0], target); assert.ok(has(bt, /dragged out/));
});

test('trapping prevents switching (Ghost types excepted)', () => {
    const bt = rig(battle([fast({ moves: ['Fire Spin'] }), tank('Snorlax'), ...bench()], [tank('Blastoise'), slot('Gengar', { moves: ['Tackle'] }), ...bench()]));
    turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(2), mv(0, T(0, 0))]);
    assert.equal(bt.getRequest(1).active[0].canSwitch, false);
    bt.sides[1].active[1].volatiles.partialTrap = { turns: 3, source: bt.sides[0].active[0] };
    assert.equal(bt.getRequest(1).active[1].canSwitch, true, 'Ghost type can still switch');
});

// ------------------------------------------------------------------ end conditions
test('simultaneous last faints = tie; turn limit = tie', () => {
    let bt = rig(battle([tank('Snorlax'), tank('Blissey'), ...bench()], teamB()));
    [0, 1].forEach((s) => { bt.sides[s].bring.slice(2).forEach((m) => { m.hp = 0; m.fainted = true; }); bt.sides[s].active.forEach((m) => { m.hp = 1; m.status = 'psn'; }); });
    turn(bt, [mv(1), mv(1)], [mv(1), mv(1)]);
    assert.equal(bt.ended, true); assert.equal(bt.winner, 'tie');
    bt = rig(battle(teamA(), teamB(), { rules: { turnLimit: 3 } }));
    for (let i = 0; i < 3 && !bt.ended; i++) turn(bt, [mv(3), mv(1)], [mv(1), mv(1)]);
    assert.equal(bt.ended, true); assert.equal(bt.winner, 'tie'); assert.ok(has(bt, /Turn limit/));
});

test('a side with no Pokemon left loses', () => {
    const bt = rig(battle([fast(), tank('Snorlax'), ...bench()], teamB()));
    bt.sides[1].bring.forEach((m, i) => { if (i > 1) { m.hp = 0; m.fainted = true; } });
    bt.sides[1].active.forEach((m) => { m.hp = 1; });
    turn(bt, [mv(1), mv(2)], [mv(2), mv(2)]);
    assert.equal(bt.winner, 0);
});
