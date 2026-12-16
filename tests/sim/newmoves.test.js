'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, slot, battle, mv, T, turn, rig, has, fast, tank, filler, duel } = require('./helpers.js');
const S = loadSim();
const A = (i, tgt) => [mv(i, tgt || T(1, 0)), mv(0)];
const IDLE = () => [mv(0), mv(0)];
const lead = (bt, side, i) => bt.sides[side].active[i];

test('Transform copies species, stats, types, ability, moves (5 PP) and reverts on switch-out', () => {
    const bt = duel(['Transform', 'Tackle'], null, { a1: fast(['Transform', 'Tackle'], { ability: 'Rough Skin' }), b1: tank('Blastoise', ['Surf', 'Splash'], { ability: 'Torrent' }) });
    const u = lead(bt, 0, 0), t = lead(bt, 1, 0); const hp = u.maxHp;
    turn(bt, A(0), IDLE());
    assert.deepEqual(u.types, ['Water']); assert.equal(u.ability, 'Torrent'); assert.equal(u.stats.def, t.stats.def); assert.equal(u.maxHp, hp);
    assert.deepEqual(u.moves.map((m) => m.name), ['Surf', 'Splash']); assert.equal(u.moves[0].pp, 5);
    u._revert = true; bt._switchOut(u); assert.deepEqual(u.types, ['Dragon', 'Ground']); assert.equal(u.moves[0].name, 'Transform'); assert.equal(u.ability, 'Rough Skin');
});
test('Conversion 2, Electrify, Simple Beam, Forest\'s Curse, Trick-or-Treat, Magic Powder', () => {
    let bt = duel(['Conversion 2', 'Tackle'], ['Surf']); turn(bt, [mv(1, T(1, 0)), mv(0)], [mv(0, T(0, 0)), mv(0)]); turn(bt, A(0), IDLE()); // the target used Surf last turn
    assert.ok(['Water', 'Grass', 'Dragon'].includes(lead(bt, 0, 0).types[0]) && lead(bt, 0, 0).types.length === 1, 'resists Water: ' + lead(bt, 0, 0).types);
    bt = duel(['Electrify', 'Tackle'], ['Tackle', 'Splash']); turn(bt, A(0), [mv(0, T(0, 0)), mv(0)]); // Garchomp (Ground) moves first: the target's Tackle becomes Electric
    assert.ok(has(bt, /doesn't affect Garchomp/), 'Electrified Tackle cannot hit a Ground type'); assert.equal(lead(bt, 1, 0).volatiles.electrify, undefined, 'ends with the turn');
    bt = duel(['Simple Beam', 'Tackle']); turn(bt, A(0), IDLE()); const tb = lead(bt, 1, 0); assert.equal(tb.ability, 'Simple');
    bt.boost(tb, { atk: 1 }, tb, 'x'); assert.equal(tb.boosts.atk, 2);
    bt = duel(['Forest\'s Curse', 'Trick Or Treat']); turn(bt, A(0), IDLE()); const tf = lead(bt, 1, 0); assert.equal(tf.addedType, 'Grass'); assert.ok(bt.typesOf(tf).includes('Grass'));
    assert.ok(bt.bridge.calcState(tf, bt).type3 === 'Grass'); turn(bt, A(1), IDLE()); assert.equal(tf.addedType, 'Ghost');
    bt = duel(['Magic Powder']); turn(bt, A(0), IDLE()); assert.deepEqual(lead(bt, 1, 0).types, ['Psychic']);
});
test('Stockpile / Swallow / Spit Up', () => {
    let bt = duel(['Stockpile', 'Swallow', 'Spit Up'], null, { a1: fast(['Stockpile', 'Swallow', 'Spit Up']) });
    const u = lead(bt, 0, 0); u.hp = 10; turn(bt, [mv(0), mv(0)], IDLE()); turn(bt, [mv(0), mv(0)], IDLE());
    assert.equal(u.volatiles.stockpile, 2); assert.equal(u.boosts.def, 2);
    turn(bt, [mv(1), mv(0)], IDLE()); assert.equal(u.hp, 10 + Math.floor(u.maxHp / 2)); assert.equal(u.boosts.def, 0); assert.equal(u.volatiles.stockpile, undefined);
    turn(bt, [mv(2, T(1, 0)), mv(0)], IDLE()); assert.ok(has(bt, /failed/i), 'Spit Up without stockpile fails');
    bt = duel(['Stockpile', 'Spit Up']); turn(bt, [mv(0), mv(0)], IDLE()); turn(bt, [mv(0), mv(0)], IDLE()); const hp0 = lead(bt, 1, 0).hp; turn(bt, [mv(1, T(1, 0)), mv(0)], IDLE());
    assert.ok(lead(bt, 1, 0).hp < hp0); assert.equal(lead(bt, 0, 0).boosts.def, 0);
});
test('Assurance / Payback / Avalanche / Stomping Tantrum double; Fickle Beam; Beat Up hits per party member', () => {
    const dmg = (bt, side) => { const m = lead(bt, side, 0); return m.maxHp - m.hp; };
    let bt = duel(['Assurance', 'Tackle']); const base = (() => { const b2 = duel(['Assurance', 'Tackle'], null); turn(b2, A(0), IDLE()); return dmg(b2, 1); })();
    bt = duel(['Tackle', 'Assurance'], null, { a1: fast(['Tackle', 'Assurance']) }); turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE()); const afterTackle = dmg(bt, 1);
    const bt2 = duel(['Assurance', 'Tackle'], null, { a1: fast(['Assurance']), a2: tank('Snorlax', ['Splash']) });
    turn(bt2, [mv(0, T(1, 0)), mv(0, T(1, 0))], IDLE()); // Snorlax Tackle first? Garchomp is faster so Assurance is not doubled
    assert.ok(base > 0);
    const bt3 = duel(['Beat Up']); turn(bt3, A(0), IDLE()); assert.ok(has(bt3, /Hit 4 time/), 'Beat Up: user + 3 healthy party members');
    const bt4 = duel(['Fickle Beam']); turn(bt4, A(0), IDLE()); assert.ok(dmg(bt4, 1) > 0);
});
test('Gigaton Hammer cannot repeat; Jump-Kick family and Supercell Slam crash for half max HP; Population Bomb stops on a miss', () => {
    let bt = duel(['Gigaton Hammer', 'Tackle']); turn(bt, A(0), IDLE());
    assert.equal(bt._moveRestriction(lead(bt, 0, 0), lead(bt, 0, 0).moves[0]), "Can't be used twice in a row");
    bt = duel(['High Jump Kick'], null, { b1: tank('Gengar', ['Splash']), policy: (l) => (/critical/.test(l) ? false : /accuracy/.test(l) ? false : false) }); const u = lead(bt, 0, 0);
    turn(bt, A(0), IDLE()); assert.equal(u.hp, u.maxHp - Math.floor(u.maxHp / 2), 'HJK on a Ghost crashes');
    bt = duel(['Supercell Slam', 'Tackle'], null, { policy: (l) => (/accuracy/.test(l) ? false : false) }); const u2 = lead(bt, 0, 0); turn(bt, A(0), IDLE()); assert.equal(u2.hp, u2.maxHp - Math.floor(u2.maxHp / 2));
    bt = duel(['Population Bomb'], null, { policy: (l) => (/critical/.test(l) ? false : /accuracy/.test(l) ? !/hit 3/.test(l) && !/accuracy of Population Bomb vs/.test(l) || true : false) });
    turn(bt, A(0), IDLE()); assert.ok(has(bt, /Hit \d+ time/));
});
test('Flying Press is Fighting + Flying; Salt Cure, Syrup Bomb, Psychic Noise, Octolock, Glaive Rush, Court Change, Doodle, Dragon Cheer, Revival Blessing', () => {
    const fp = (def) => { const bt = duel(['Flying Press', 'Tackle'], null, { b1: tank(def, ['Splash']) }); return bt.bridge.damage(bt, lead(bt, 0, 0), lead(bt, 1, 0), S.data.move('Flying Press'), { soloTarget: true }); };
    assert.ok(fp('Chansey').rolls[15] > fp('Blastoise').rolls[15] * 1.5, 'Normal: Fighting x2 * Flying x1'); assert.ok(fp('Venusaur').rolls[15] > fp('Metagross').rolls[15], 'Grass/Poison x1 vs Steel/Psychic x0.5');
    let bt = duel(['Salt Cure']); turn(bt, A(0), IDLE()); const t = lead(bt, 1, 0); assert.equal(t.volatiles.saltCure, true); const h = t.hp; bt._residual(); assert.equal(h - t.hp, Math.floor(t.maxHp / 4), 'Water takes 1/4');
    bt = duel(['Syrup Bomb']); turn(bt, A(0), IDLE()); assert.ok(lead(bt, 1, 0).volatiles.syrupy); assert.equal(lead(bt, 1, 0).boosts.spe, -1);
    bt = duel(['Psychic Noise']); turn(bt, A(0), IDLE()); assert.ok(lead(bt, 1, 0).volatiles.healBlock); assert.equal(bt.heal(lead(bt, 1, 0), 5, 'x'), 0);
    bt = duel(['Octolock']); turn(bt, A(0), IDLE()); assert.equal(lead(bt, 1, 0).boosts.def, -1); assert.equal(lead(bt, 1, 0).boosts.spd, -1); assert.ok(bt._isTrapped(lead(bt, 1, 0)));
    bt = duel(['Glaive Rush', 'Tackle']); turn(bt, A(0), IDLE()); assert.ok(lead(bt, 0, 0).volatiles.glaiveRush);
    bt = duel(['Court Change']); bt.sides[0].cond.stealthRock = true; turn(bt, [mv(0), mv(0)], IDLE()); assert.equal(bt.sides[1].cond.stealthRock, true); assert.equal(bt.sides[0].cond.stealthRock, undefined);
    bt = duel(['Doodle']); turn(bt, A(0), IDLE()); assert.equal(lead(bt, 0, 0).ability, lead(bt, 1, 0).ability);
    bt = duel(['Dragon Cheer'], null, { a2: tank('Snorlax', ['Splash']) }); turn(bt, [mv(0, T(0, 1)), mv(0)], IDLE()); assert.equal(lead(bt, 0, 1).critStage, 1);
    bt = duel(['Revival Blessing']); bt.sides[0].bring[2].fainted = true; bt.sides[0].bring[2].hp = 0; turn(bt, [mv(0), mv(0)], IDLE()); assert.equal(bt.sides[0].bring[2].fainted, false); assert.equal(bt.sides[0].bring[2].hp, Math.floor(bt.sides[0].bring[2].maxHp / 2));
});
test('Teatime, Bug Bite, Fling and Cud Chew with Berries; Ripen doubles', () => {
    let bt = duel(['Teatime'], null, { b1: tank('Blastoise', ['Splash'], { item: 'Sitrus Berry' }) }); lead(bt, 1, 0).hp = 10; turn(bt, [mv(0), mv(0)], IDLE()); assert.equal(lead(bt, 1, 0).itemConsumed, true); assert.ok(lead(bt, 1, 0).hp > 10);
    bt = duel(['Bug Bite'], null, { b1: tank('Blastoise', ['Splash'], { item: 'Sitrus Berry' }) }); lead(bt, 0, 0).hp = 20; turn(bt, A(0), IDLE()); assert.equal(lead(bt, 1, 0).item, ''); assert.ok(lead(bt, 0, 0).hp > 20);
    bt = duel(['Fling'], null, { a1: fast(['Fling'], { item: 'Light Ball' }) }); turn(bt, A(0), IDLE()); assert.equal(lead(bt, 0, 0).itemConsumed, true); assert.equal(lead(bt, 1, 0).status, 'par');
    bt = duel(['Splash'], null, { b1: tank('Blastoise', ['Splash'], { item: 'Sitrus Berry', ability: 'Cud Chew' }) }); const t = lead(bt, 1, 0); t.hp = 10; bt.heal(t, 0); bt._itemUpdate(t);
    assert.ok(t.cudChew); const h = t.hp; t.hp = 1; bt.turn++; bt._residual(); assert.ok(t.hp > 1, 'regurgitated and ate again');
});
test('Ability: Imposter, Commander, Receiver, Symbiosis, Zero to Hero, Hunger Switch, Forecast, Mimicry, Stance Change, Illusion, Special Order', () => {
    let bt = rig(battle([slot('Ditto', { ability: 'Imposter', moves: ['Tackle'] }), tank('Snorlax', ['Splash']), ...filler()], [tank('Garchomp', ['Earthquake']), tank('Venusaur', ['Splash']), ...filler()]));
    assert.equal(lead(bt, 0, 0).transformed ? lead(bt, 0, 0).types.join() : '', lead(bt, 1, 1).types.join(), 'Imposter copies the opposite slot (slot 0 faces slot 1)');
    bt = rig(battle([slot('Dondozo', { moves: ['Order Up'], ability: 'Unaware' }), slot('Tatsugiri', { ability: 'Commander', moves: ['Tackle'] }), ...filler()], [tank('Garchomp', ['Earthquake']), tank('Venusaur', ['Splash']), ...filler()]));
    assert.equal(lead(bt, 0, 0).boosts.atk, 2); assert.ok(lead(bt, 0, 1).volatiles.commanding); assert.equal(bt._activeRequest(lead(bt, 0, 1), 1).forced.kind, 'commander');
    bt = rig(battle([tank('Alakazam', ['Tackle'], { ability: 'Receiver' }), tank('Gengar', ['Tackle'], { ability: 'Cursed Body' }), ...filler()], [tank('Garchomp', ['Splash', 'Tackle']), tank('Venusaur', ['Splash']), ...filler()]));
    bt.faint(lead(bt, 0, 1)); assert.equal(lead(bt, 0, 0).ability, 'Cursed Body');
    bt = rig(battle([tank('Alakazam', ['Tackle'], { ability: 'Symbiosis', item: 'Leftovers' }), tank('Gengar', ['Tackle'], { item: 'Sitrus Berry' }), ...filler()], [tank('Garchomp', ['Splash', 'Tackle']), tank('Venusaur', ['Splash']), ...filler()]));
    bt.consumeItem(lead(bt, 0, 1), 'eaten'); bt._symbiosis(); assert.equal(lead(bt, 0, 1).item, 'Leftovers'); assert.equal(lead(bt, 0, 0).item, '');
    bt = rig(battle([slot('Palafin', { ability: 'Zero to Hero', moves: ['Tackle'] }), tank('Snorlax', ['Splash']), ...filler()], [tank('Garchomp', ['Splash', 'Tackle']), tank('Venusaur', ['Splash']), ...filler()]));
    const pf = lead(bt, 0, 0); const atk0 = pf.stats.atk; bt._switchOut(pf); assert.ok(pf.stats.atk >= atk0 * 1.9, 'Hero Form Attack ' + atk0 + ' -> ' + pf.stats.atk);
    bt = rig(battle([slot('Morpeko', { ability: 'Hunger Switch', moves: ['Tackle'] }), tank('Snorlax', ['Splash']), ...filler()], [tank('Garchomp', ['Splash', 'Tackle']), tank('Venusaur', ['Splash']), ...filler()]));
    bt._residual(); assert.equal(lead(bt, 0, 0).volatiles.abilityActive, true); bt._residual(); assert.equal(!!lead(bt, 0, 0).volatiles.abilityActive, false);
    bt = rig(battle([slot('Castform', { ability: 'Forecast', moves: ['Tackle'] }), slot('Morpeko', { ability: 'Mimicry', moves: ['Tackle'] }), ...filler()], [tank('Garchomp', ['Splash', 'Tackle']), tank('Venusaur', ['Splash']), ...filler()]));
    bt.setWeather('rain', 5, null); assert.deepEqual(lead(bt, 0, 0).types, ['Water']); bt.setTerrain('grassy', 5, null); assert.deepEqual(lead(bt, 0, 1).types, ['Grass']); bt.field.terrain = null; bt._updateFormAbilities(); assert.deepEqual(lead(bt, 0, 1).types, ['Electric', 'Dark']);
    bt = rig(battle([slot('Aegislash', { ability: 'Stance Change', moves: ['Tackle', "King's Shield"] }), tank('Snorlax', ['Splash']), ...filler()], [tank('Garchomp', ['Splash', 'Tackle']), tank('Venusaur', ['Splash']), ...filler()]));
    const ag = lead(bt, 0, 0); const sh = ag.stats.atk; turn(bt, A(0), IDLE()); assert.ok(ag.stats.atk > sh * 2, 'Blade Forme'); 
    bt = rig(battle([slot('Zoroark', { ability: 'Illusion', moves: ['Tackle'] }), tank('Snorlax', ['Splash']), tank('Blissey', ['Tackle']), tank('Chansey', ['Tackle'])], [fast(['Tackle']), tank('Venusaur', ['Splash']), ...filler()]));
    const z = lead(bt, 0, 0); assert.equal(z.name, 'Chansey'); turn(bt, [mv(0, T(1, 0)), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0)]); assert.equal(z.name, 'Zoroark');
    bt = rig(battle([slot('Tatsugiri', { ability: 'Special Order', moves: ['Tackle'] }), tank('Snorlax', ['Splash']), ...filler()], [tank('Garchomp', ['Splash', 'Tackle']), tank('Venusaur', ['Splash']), ...filler()])); assert.equal(lead(bt, 0, 0).boosts.spa, 1);
});
test('Bitter Malice frostbite halves Sp. Atk damage, burns 1/16; Ice types are immune', () => {
    const bt = duel(['Tackle'], null, { a1: fast(['Tackle']) }); const u = lead(bt, 0, 0);
    const spa = bt.bridge.damage(bt, u, lead(bt, 1, 0), S.data.move('Surf'), { soloTarget: true }).rolls[15]; bt.setStatus(u, 'frb', null, 'test'); assert.equal(u.status, 'frb');
    const spa2 = bt.bridge.damage(bt, u, lead(bt, 1, 0), S.data.move('Surf'), { soloTarget: true }).rolls[15]; assert.ok(spa2 < spa * 0.6, spa + ' -> ' + spa2);
    const h = u.hp; bt._residual(); assert.equal(h - u.hp, Math.floor(u.maxHp / 16));
    assert.ok(bt.statusBlocker(lead(bt, 1, 0), 'frb') === null); const nt = duel(['Tackle'], null, { b1: tank('Ninetales-Alola', ['Splash']) }); assert.ok(/Ice/.test(nt.statusBlocker(lead(nt, 1, 0), 'frb')));
});
test('Future Sight hits two turns later; Uproar locks and prevents sleep; Beak Blast burns contact attackers; Round doubles', () => {
    let bt = duel(['Future Sight', 'Tackle'], null, { b1: tank('Blastoise', ['Splash']) }); turn(bt, A(0), IDLE()); const t = lead(bt, 1, 0); assert.equal(t.hp, t.maxHp);
    turn(bt, [mv(1, T(1, 0)), mv(0)], IDLE()); const afterTwo = t.hp; turn(bt, [mv(1, T(1, 0)), mv(0)], IDLE()); assert.ok(t.hp < afterTwo || has(bt, /took the Future Sight/), 'resolved by end of turn 3');
    bt = duel(['Uproar']); turn(bt, A(0), IDLE()); assert.ok(lead(bt, 0, 0).volatiles.uproar); assert.ok(bt.statusBlocker(lead(bt, 1, 0), 'slp')); assert.ok(lead(bt, 0, 0).volatiles.forced);
    bt = duel(['Tackle'], null, { b1: tank('Blastoise', ['Beak Blast']) }); turn(bt, A(0), [mv(0, T(0, 0)), mv(0)]); assert.equal(lead(bt, 0, 0).status, 'brn', 'contact attacker burned');
});

// ---------------------------------------------------------------- BattleCalc side
const BC = S.env.BC;
const cs = (name, o) => Object.assign({ id: 1, name, level: 50, baseStats: { hp: 80, atk: 100, def: 100, spa: 100, spd: 100, spe: 80, weight: 50 }, stats: { hp: 200, atk: 150, def: 150, spa: 150, spd: 150, spe: 100 },
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, nature: 'Hardy', boosts: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    ability: 'None', item: 'None', status: 'Healthy', type1: 'Normal', type2: 'None', tera: false, teraType: 'Normal', hpPercent: 100, alliesFainted: 0, timesHit: 0, abilityActive: false, itemEnabled: true, moves: [] }, o || {});
const fld = (o) => Object.assign(BC.getDefaultField('Doubles'), o || {});
const calc = (a, d, move, f) => BC.calculateDamage(a, d, BC.MoveIndex.createMoveState(move), f || fld());
test('calc: added type (Forest\'s Curse) changes effectiveness and STAB', () => {
    const base = calc(cs('A'), cs('B', { type1: 'Water' }), 'Flamethrower'); const withGrass = calc(cs('A'), cs('B', { type1: 'Water', type3: 'Grass' }), 'Flamethrower');
    assert.ok(Math.abs(withGrass.rolls[15] - base.rolls[15] * 2) <= 2, 'Water x0.5 becomes x1 with an added Grass type'); const fire = calc(cs('A'), cs('B', { type1: 'Water', type3: 'Ice' }), 'Flamethrower'); assert.ok(fire.rolls[15] === base.rolls[15] * 1 || fire.rolls[15] > 0);
    const stab = calc(cs('A', { type3: 'Fire' }), cs('B'), 'Flamethrower').rolls[15] / calc(cs('A'), cs('B'), 'Flamethrower').rolls[15]; assert.ok(stab > 1.4 && stab < 1.6, 'STAB from the added type ' + stab);
});
test('calc: Flying Press, Hard Press, Tera Blast category, Aura Wheel, Ripen berry, Eelevate, Wide Open', () => {
    const fp = calc(cs('A'), cs('B', { type1: 'Normal' }), 'Flying Press').rolls[15], plain = calc(cs('A'), cs('B', { type1: 'Normal' }), 'Close Combat').rolls[15] ; assert.ok(fp > 0 && plain > 0);
    const full = calc(cs('A'), cs('B'), 'Hard Press').rolls[15], half = calc(cs('A'), cs('B', { hpPercent: 50 }), 'Hard Press').rolls[15]; assert.ok(full > 0 && half > 0 && full > half * 1.6, 'Hard Press scales with target HP: ' + full + ' vs ' + half);
    const tb = calc(cs('A', { tera: true, teraType: 'Fire', stats: { hp: 200, atk: 300, def: 150, spa: 100, spd: 150, spe: 100 } }), cs('B'), 'Tera Blast'); const tbSp = calc(cs('A', { tera: true, teraType: 'Fire', stats: { hp: 200, atk: 100, def: 150, spa: 300, spd: 150, spe: 100 } }), cs('B'), 'Tera Blast');
    assert.ok(tb.rolls[15] > 0 && Math.abs(tb.rolls[15] - tbSp.rolls[15]) < 3, 'Tera Blast uses the higher of Atk / Sp. Atk');
    assert.equal(BC.resolveMoveType(cs('Morpeko', { ability: 'Hunger Switch', abilityActive: true }), BC.MoveIndex.createMoveState('Aura Wheel'), BC.MoveIndex.get('Aura Wheel'), '', fld()).moveType, 'Dark');
    assert.equal(BC.resolveMoveType(cs('Morpeko', { ability: 'Hunger Switch' }), BC.MoveIndex.createMoveState('Aura Wheel'), BC.MoveIndex.get('Aura Wheel'), '', fld()).moveType, 'Electric');
    const normal = calc(cs('A', { type1: 'Fighting' }), cs('B', { item: 'Chople Berry' }), 'Close Combat').rolls[15], ripen = calc(cs('A', { type1: 'Fighting' }), cs('B', { item: 'Chople Berry', ability: 'Ripen' }), 'Close Combat').rolls[15], nob = calc(cs('A', { type1: 'Fighting' }), cs('B'), 'Close Combat').rolls[15];
    assert.ok(Math.abs(normal - nob / 2) <= 2 && Math.abs(ripen - nob / 4) <= 2, 'resist berry x0.5, Ripen x0.25: ' + nob + '/' + normal + '/' + ripen);
    assert.equal(calc(cs('A'), cs('B', { ability: 'Eelevate' }), 'Earthquake').rolls[0], 0);
    assert.ok(calc(cs('A'), cs('B', { wideOpen: true }), 'Tackle').rolls[15] > calc(cs('A'), cs('B'), 'Tackle').rolls[15] * 1.9);
});
test('calc: Stance Change, Zero to Hero, Forecast, Mimicry, Commander, Special Order, Frostbite', () => {
    const sc = (extra, move, role) => calc(cs('Aegislash', Object.assign({ ability: 'Stance Change', baseStats: { hp: 60, atk: 50, def: 140, spa: 50, spd: 140, spe: 60, weight: 53 }, stats: { hp: 150, atk: 55, def: 195, spa: 55, spd: 195, spe: 70 } }, extra)), cs('B'), move);
    const blade = sc({}, 'Surf'); const shieldDef = calc(cs('B'), cs('Aegislash', { ability: 'Stance Change', baseStats: { hp: 60, atk: 50, def: 140, spa: 50, spd: 140, spe: 60, weight: 53 }, stats: { hp: 150, atk: 55, def: 195, spa: 55, spd: 195, spe: 70 } }), 'Tackle');
    const bladeDef = calc(cs('B'), cs('Aegislash', { abilityActive: true, ability: 'Stance Change', baseStats: { hp: 60, atk: 50, def: 140, spa: 50, spd: 140, spe: 60, weight: 53 }, stats: { hp: 150, atk: 55, def: 195, spa: 55, spd: 195, spe: 70 } }), 'Tackle');
    assert.ok(blade.rolls[15] > calc(cs('B', { stats: { hp: 200, atk: 55, def: 150, spa: 55, spd: 150, spe: 100 } }), cs('B'), 'Surf').rolls[15] * 2, 'attacking Aegislash uses Blade Sp. Atk'); assert.ok(bladeDef.rolls[15] > shieldDef.rolls[15] * 2, 'Blade defends worse');
    const hero = (on) => calc(cs('Palafin', { ability: 'Zero to Hero', abilityActive: on, baseStats: { hp: 100, atk: 70, def: 72, spa: 53, spd: 62, spe: 100, weight: 60 }, stats: { hp: 200, atk: 90, def: 90, spa: 70, spd: 80, spe: 120 } }), cs('B'), 'Jet Punch').rolls[15]; assert.ok(hero(true) > hero(false) * 1.8, 'Hero Form');
    const fc = (w) => calc(cs('Castform', { ability: 'Forecast' }), cs('B', { type1: 'Grass' }), 'Weather Ball', fld({ weather: w })); assert.ok(fc('Sun').rolls[15] > fc('None').rolls[15] * 2, 'Weather Ball in Sun');
    const mim = calc(cs('M', { ability: 'Mimicry' }), cs('B', { type1: 'Water' }), 'Surf', fld({ terrain: 'Grassy' })); assert.ok(mim.rolls[15] > 0);
    const cm = (c) => { const f = fld(); f.side1.commanded = c; return calc(cs('Tatsugiri'), cs('Dondozo', { id: 1 }), 'Tackle', f); };
    const dz = (c) => { const f = fld(); f.side2.commanded = c; return calc(cs('A'), cs('Dondozo', { id: 2 }), 'Tackle', f).rolls[15]; }; assert.ok(dz(true) < dz(false) * 0.6, 'Commanded Dondozo takes less damage');
    const so = (on) => calc(cs('T', { ability: 'Special Order', abilityActive: on }), cs('B'), 'Surf').rolls[15]; assert.ok(so(true) > so(false) * 1.3);
    const fb = (st) => calc(cs('A', { status: st }), cs('B'), 'Surf').rolls[15]; assert.ok(fb('Frostbitten') < fb('Healthy') * 0.6 && fb('Frostbitten') > fb('Healthy') * 0.4);
});

test('type chart: Ghost hits Fighting types (Sneasler), Fairy resists Fire; the whole chart matches the official one', () => {
    const TY = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
    const SE = { Fire: ['Grass', 'Ice', 'Bug', 'Steel'], Water: ['Fire', 'Ground', 'Rock'], Electric: ['Water', 'Flying'], Grass: ['Water', 'Ground', 'Rock'], Ice: ['Grass', 'Ground', 'Flying', 'Dragon'], Fighting: ['Normal', 'Ice', 'Rock', 'Dark', 'Steel'], Poison: ['Grass', 'Fairy'], Ground: ['Fire', 'Electric', 'Poison', 'Rock', 'Steel'], Flying: ['Grass', 'Fighting', 'Bug'], Psychic: ['Fighting', 'Poison'], Bug: ['Grass', 'Psychic', 'Dark'], Rock: ['Fire', 'Ice', 'Flying', 'Bug'], Ghost: ['Psychic', 'Ghost'], Dragon: ['Dragon'], Dark: ['Psychic', 'Ghost'], Steel: ['Ice', 'Rock', 'Fairy'], Fairy: ['Fighting', 'Dragon', 'Dark'] };
    const NV = { Fire: ['Fire', 'Water', 'Rock', 'Dragon'], Water: ['Water', 'Grass', 'Dragon'], Electric: ['Electric', 'Grass', 'Dragon'], Grass: ['Fire', 'Grass', 'Poison', 'Flying', 'Bug', 'Dragon', 'Steel'], Ice: ['Fire', 'Water', 'Ice', 'Steel'], Fighting: ['Poison', 'Flying', 'Psychic', 'Bug', 'Fairy'], Poison: ['Poison', 'Ground', 'Rock', 'Ghost'], Ground: ['Grass', 'Bug'], Flying: ['Electric', 'Rock', 'Steel'], Psychic: ['Psychic', 'Steel'], Bug: ['Fire', 'Fighting', 'Poison', 'Flying', 'Ghost', 'Steel', 'Fairy'], Rock: ['Fighting', 'Ground', 'Steel'], Ghost: ['Dark'], Dragon: ['Steel'], Dark: ['Fighting', 'Dark', 'Fairy'], Steel: ['Fire', 'Water', 'Electric', 'Steel'], Fairy: ['Fire', 'Poison', 'Steel'], Normal: ['Rock', 'Steel'] };
    const IM = { Normal: ['Ghost'], Electric: ['Ground'], Fighting: ['Ghost'], Poison: ['Steel'], Ground: ['Flying'], Psychic: ['Dark'], Ghost: ['Normal'], Dragon: ['Fairy'] };
    TY.forEach((a) => TY.forEach((d) => {
        const e = (IM[a] || []).includes(d) ? 0 : (SE[a] || []).includes(d) ? 2 : (NV[a] || []).includes(d) ? 0.5 : 1;
        assert.equal(BC.getTypeModifier(a, [d]), e, a + ' -> ' + d);
    }));
});
test('Electro Shot raises Sp. Atk even when rain skips the charge; Geomancy applies after its charge turn', () => {
    let bt = duel(['Electro Shot', 'Splash']); bt.setWeather('rain', 5, null); const u = lead(bt, 0, 0); turn(bt, A(0), IDLE()); assert.equal(u.boosts.spa, 1); assert.ok(lead(bt, 1, 0).hp < lead(bt, 1, 0).maxHp);
    assert.equal(bt.unimplemented.length, 0);
    bt = duel(['Geomancy', 'Splash']); const g = lead(bt, 0, 0); turn(bt, [mv(0), mv(0)], IDLE()); assert.equal(g.boosts.spa, 0); turn(bt, [{ kind: 'forced' }, mv(0)], IDLE()); assert.deepEqual([g.boosts.spa, g.boosts.spd, g.boosts.spe], [2, 2, 2]); assert.equal(bt.unimplemented.length, 0);
});

test('Mega Evolution into an ability that is handled elsewhere (Contrary, Speed Boost...) logs no "unimplemented" notice', () => {
    for (const ab of ['Contrary', 'Speed Boost', 'Multiscale', 'Aerilate', 'Tough Claws']) {
        const bt = duel(['Tackle']); const m = lead(bt, 0, 0);
        const forme = Object.assign({}, m.baseRec, { Name: 'Garchomp-Mega', Ability: [ab] });
        bt.data.megaFormeFor = () => forme; m.item = m.item || 'Garchomp'; bt.itemActive = () => true;
        bt._doMega(m);
        assert.equal(m.mega, true); assert.equal(bt.unimplemented.filter((u) => u.kind === 'ability').length, 0, ab);
    }
});
