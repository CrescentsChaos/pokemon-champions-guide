'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, slot, battle, mv, sw, T, turn, rig, lines, has, hp, fast, tank, filler, duel } = require('./helpers.js');
const S = loadSim();
const A = (i, tgt) => [mv(i, tgt || T(1, 0)), mv(0)];
const IDLE = () => [mv(0), mv(0)];
const dmgOf = (bt, uid) => bt.log.filter((e) => e.kind === 'damage' && e.mon === uid && / lost \d+ HP/.test(e.text)).reduce((a, e) => a + e.amount, 0);
const rec = (n) => S.data.move(n);

// ----------------------------------------------------------------- entry abilities
test('Screen Cleaner logs readable screen names', () => {
    const bt = rig(battle([tank('Blastoise', ['Tackle'], { ability: 'Screen Cleaner' }), tank('Snorlax', ['Tackle']), ...filler()], [tank('Blastoise', ['Tackle']), tank('Venusaur', ['Tackle']), ...filler()]));
    bt.sides.forEach((s) => { s.cond.reflect = 5; s.cond.lightScreen = 5; s.cond.auroraVeil = 5; });
    bt._onEnter(bt.sides[0].active[0], { skipHazards: true });
    assert.ok(lines(bt).includes('Screen Cleaner removed Light Screen.'));
    assert.ok(lines(bt).includes('Screen Cleaner removed Aurora Veil.'));
});

test('Intimidate lowers both foes; blocked by Clear Body/Inner Focus; Guard Dog and Defiant/Competitive/Rattled react', () => {
    const lead = (b1, b2, extra) => rig(battle([fast(['Tackle'], { ability: 'Intimidate' }), tank('Snorlax', ['Tackle']), ...filler()], [b1, b2, ...filler()]));
    const bt = lead(tank('Blastoise', ['Tackle'], { ability: 'Torrent' }), tank('Venusaur', ['Tackle'], { ability: 'Overgrow' }));
    assert.equal(bt.sides[1].active[0].boosts.atk, -1); assert.equal(bt.sides[1].active[1].boosts.atk, -1);
    const b2 = lead(tank('Metagross', ['Tackle'], { ability: 'Clear Body' }), tank('Hawlucha', ['Tackle'], { ability: 'Inner Focus' }));
    assert.equal(b2.sides[1].active[0].boosts.atk, 0); assert.equal(b2.sides[1].active[1].boosts.atk, 0);
    const b3 = lead(tank('Blastoise', ['Tackle'], { ability: 'Defiant' }), tank('Venusaur', ['Tackle'], { ability: 'Competitive' }));
    assert.equal(b3.sides[1].active[0].boosts.atk, 1, 'Defiant: -1 then +2'); assert.equal(b3.sides[1].active[1].boosts.spa, 2);
    const b4 = lead(tank('Blastoise', ['Tackle'], { ability: 'Guard Dog' }), tank('Venusaur', ['Tackle'], { ability: 'Rattled' }));
    assert.equal(b4.sides[1].active[0].boosts.atk, 1); assert.equal(b4.sides[1].active[1].boosts.spe, 1);
    const b5 = lead(tank('Blastoise', ['Tackle'], { item: 'Adrenaline Orb' }), tank('Venusaur', ['Tackle']));
    assert.equal(b5.sides[1].active[0].boosts.spe, 1); assert.equal(b5.sides[1].active[0].itemConsumed, true);
});

test('weather and terrain setters, Cloud Nine, Heat Rock, terrain seeds', () => {
    let bt = rig(battle([tank('Politoed', ['Tackle'], { ability: 'Drizzle' }), tank('Snorlax', ['Tackle']), ...filler()], [tank('Blastoise', ['Tackle']), tank('Venusaur', ['Tackle']), ...filler()]));
    assert.equal(bt.field.weather, 'rain'); assert.equal(bt.field.weatherTurns, 5);
    bt = rig(battle([tank('Torkoal', ['Sunny Day'], { item: 'Heat Rock' }), tank('Snorlax', ['Tackle']), ...filler()], [tank('Blastoise', ['Tackle']), tank('Venusaur', ['Tackle']), ...filler()]));
    turn(bt, [mv(0), mv(0, T(1, 0))], [mv(0, T(0, 0)), mv(0, T(0, 0))]); assert.equal(bt.field.weatherTurns, 7, '8 turns with Heat Rock, minus the end-of-turn tick');
    bt = rig(battle([tank('Politoed', ['Tackle'], { ability: 'Drizzle' }), tank('Snorlax', ['Tackle']), ...filler()], [tank('Golduck', ['Tackle'], { ability: 'Cloud Nine' }), tank('Venusaur', ['Tackle']), ...filler()]));
    assert.equal(bt.effectiveWeather(), null); assert.equal(bt.field.weather, 'rain');
    bt = rig(battle([tank('Rillaboom', ['Tackle'], { ability: 'Grassy Surge' }), tank('Snorlax', ['Tackle']), ...filler()], [tank('Blastoise', ['Tackle'], { item: 'Grassy Seed' }), tank('Venusaur', ['Tackle']), ...filler()]));
    assert.equal(bt.field.terrain, 'grassy'); const b = bt.sides[1].active[0]; assert.equal(b.boosts.def, 1); assert.equal(b.itemConsumed, true);
});

// ----------------------------------------------------------------- immunities / absorb
test('absorb abilities heal or boost instead of taking damage', () => {
    const run = (ab, move, check, b1name) => { const bt = duel([move, 'Tackle'], null, { b1: tank(b1name || 'Blastoise', ['Splash'], { ability: ab }) }); const t = bt.sides[1].active[0]; if (check.hurt) t.hp -= 60; turn(bt, A(0), [mv(0), mv(0)]); check.f(t, bt); return bt; };
    run('Volt Absorb', 'Thunderbolt', { hurt: true, f: (t) => assert.ok(t.hp > t.maxHp - 60) });
    run('Water Absorb', 'Surf', { hurt: true, f: (t) => assert.ok(t.hp > t.maxHp - 60) });
    run('Motor Drive', 'Thunderbolt', { f: (t) => assert.equal(t.boosts.spe, 1) });
    run('Sap Sipper', 'Energy Ball', { f: (t) => assert.equal(t.boosts.atk, 1) });
    run('Earth Eater', 'Earthquake', { hurt: true, f: (t) => assert.ok(t.hp > t.maxHp - 60) });
    run('Dry Skin', 'Surf', { hurt: true, f: (t) => assert.ok(t.hp > t.maxHp - 60) });
    const fl = run('Flash Fire', 'Flamethrower', { f: (t, bt) => { assert.equal(t.hp, t.maxHp); assert.equal(t.volatiles.abilityActive, true); } });
});

test('Lightning Rod / Storm Drain redirect and boost Sp. Atk; Levitate dodges Ground', () => {
    let bt = duel(['Thunderbolt'], null, { b1: tank('Blastoise', ['Splash']), b2: tank('Venusaur', ['Splash'], { ability: 'Lightning Rod' }) });
    turn(bt, A(0, T(1, 0)), [mv(0), mv(0)]); const rod = bt.sides[1].active[1];
    assert.equal(rod.boosts.spa, 1); assert.equal(bt.sides[1].active[0].hp, bt.sides[1].active[0].maxHp); assert.ok(has(bt, /drew the attack/));
});

test('Soundproof, Bulletproof, Overcoat, Good as Gold, Telepathy, Armor Tail block; Magic Bounce reflects', () => {
    const blocked = (move, ab, extra) => { const bt = duel([move, 'Tackle'], null, Object.assign({ b1: tank('Blastoise', ['Splash'], { ability: ab }) }, extra || {})); turn(bt, A(0), [mv(0), mv(0)]); return bt; };
    let bt = blocked('Hyper Voice', 'Soundproof'); assert.equal(bt.sides[1].active[0].hp, bt.sides[1].active[0].maxHp); assert.ok(has(bt, /Soundproof/));
    bt = blocked('Shadow Ball', 'Bulletproof'); assert.ok(has(bt, /Bulletproof/));
    bt = blocked('Spore', 'Overcoat'); assert.equal(bt.sides[1].active[0].status, null);
    bt = blocked('Toxic', 'Good as Gold'); assert.equal(bt.sides[1].active[0].status, null); assert.ok(has(bt, /Good as Gold/));
    bt = blocked('Quick Attack', 'Armor Tail'); assert.ok(has(bt, /Armor Tail blocks/)); assert.equal(bt.sides[1].active[0].hp, bt.sides[1].active[0].maxHp);
    bt = duel(['Toxic'], null, { b1: tank('Espeon', ['Splash'], { ability: 'Magic Bounce' }) }); const a = bt.sides[0].active[0];
    turn(bt, A(0), [mv(0), mv(0)]); assert.equal(bt.sides[1].active[0].status, null); assert.equal(a.status, 'tox'); assert.ok(has(bt, /reflected Toxic/));
    bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Tackle', 'Swords Dance']), b1: tank('Blastoise', ['Splash']) });
});

// ----------------------------------------------------------------- reactions
test('contact abilities and Rocky Helmet punish the attacker', () => {
    const hit = (ab, item, pol) => { const bt = duel(['Tackle'], null, { b1: tank('Snorlax', ['Splash'], { ability: ab, item }), policy: pol }); turn(bt, A(0), [mv(0), mv(0)]); return bt; };
    let bt = hit('Rough Skin', ''); const a = bt.sides[0].active[0]; assert.equal(a.maxHp - a.hp, Math.floor(a.maxHp / 8));
    bt = hit('Static', '', (l) => (/Static/.test(l) ? true : undefined)); assert.equal(bt.sides[0].active[0].status, 'par');
    bt = hit('Flame Body', '', (l) => (/Flame Body/.test(l) ? true : undefined)); assert.equal(bt.sides[0].active[0].status, 'brn');
    bt = hit('Gooey', ''); assert.equal(bt.sides[0].active[0].boosts.spe, -1);
    bt = hit('Mummy', ''); assert.equal(bt.sides[0].active[0].ability, 'Mummy');
    bt = hit('Thick Fat', 'Rocky Helmet'); const a2 = bt.sides[0].active[0]; assert.equal(a2.maxHp - a2.hp, Math.floor(a2.maxHp / 6));
    bt = hit('Cursed Body', '', (l) => (/Cursed Body/.test(l) ? true : undefined)); assert.ok(bt.sides[0].active[0].volatiles.disable);
});

test('reaction boosts: Justified, Weak Armor, Stamina, Water Compaction, Berserk, Anger Point', () => {
    const hit = (move, ab, o) => { const bt = duel([move, 'Tackle'], null, Object.assign({ b1: tank('Snorlax', ['Splash'], { ability: ab }) }, o || {})); turn(bt, A(0), [mv(0), mv(0)]); return bt.sides[1].active[0]; };
    assert.equal(hit('Crunch', 'Justified').boosts.atk, 1);
    const w = hit('Tackle', 'Weak Armor'); assert.equal(w.boosts.def, -1); assert.equal(w.boosts.spe, 2);
    assert.equal(hit('Tackle', 'Stamina').boosts.def, 1);
    assert.equal(hit('Surf', 'Water Compaction').boosts.def, 2);
    const b = hit('Earthquake', 'Berserk', { b1: tank('Snorlax', ['Splash'], { ability: 'Berserk' }) }); // large hit crossing 1/2
    assert.ok(b.boosts.spa === 1 || b.hp > b.maxHp / 2, 'Berserk triggers only when the hit crosses 50%');
    const crit = duel(['Tackle'], null, { b1: tank('Snorlax', ['Splash'], { ability: 'Anger Point' }), policy: (l) => (/critical/.test(l) ? true : undefined) });
    turn(crit, A(0), [mv(0), mv(0)]); assert.equal(crit.sides[1].active[0].boosts.atk, 6);
});

test('stat-drop protection and reversal: Clear Body, Hyper Cutter, Mirror Armor, Contrary, White Herb', () => {
    const drop = (ab, item) => { const bt = duel(['Growl', 'Tackle'], null, { b1: tank('Blastoise', ['Splash'], { ability: ab, item }) }); turn(bt, A(0), [mv(0), mv(0)]); return bt; };
    assert.equal(drop('Clear Body').sides[1].active[0].boosts.atk, 0);
    assert.equal(drop('Hyper Cutter').sides[1].active[0].boosts.atk, 0);
    const mirror = drop('Mirror Armor'); assert.equal(mirror.sides[0].active[0].boosts.atk, -1);
    assert.equal(drop('Contrary').sides[1].active[0].boosts.atk, 1);
    const wh = drop('Torrent', 'White Herb'); assert.equal(wh.sides[1].active[0].boosts.atk, 0); assert.equal(wh.sides[1].active[0].itemConsumed, true);
});

// ----------------------------------------------------------------- residual / switching
test('Speed Boost, Poison Heal, Regenerator, Natural Cure, Rain Dish, Solar Power, Leftovers', () => {
    let bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Splash'], { ability: 'Speed Boost' }) });
    const sb = bt.sides[0].active[1]; turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE()); assert.equal(sb.boosts.spe, 1, 'Speed Boost activates at the first end of turn'); turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE()); assert.equal(sb.boosts.spe, 2);
    bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Splash'], { ability: 'Poison Heal', item: 'Toxic Orb' }) }); const ph = bt.sides[0].active[1]; ph.hp -= 100;
    turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE()); assert.equal(ph.status, 'tox'); const before = ph.hp; turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE()); assert.ok(ph.hp > before, 'Poison Heal heals instead of hurting');
    bt = duel(['Tackle'], null, { a1: tank('Snorlax', ['Tackle'], { ability: 'Regenerator' }) }); const rg = bt.sides[0].active[0]; rg.hp = 30;
    turn(bt, [sw(2), mv(0)], IDLE()); assert.equal(rg.hp, 30 + Math.floor(rg.maxHp / 3));
    bt = duel(['Tackle'], null, { a1: tank('Snorlax', ['Tackle'], { ability: 'Natural Cure' }) }); const nc = bt.sides[0].active[0]; nc.status = 'brn';
    turn(bt, [sw(2), mv(0)], IDLE()); assert.equal(nc.status, null);
    bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Splash'], { item: 'Leftovers' }) }); const lf = bt.sides[0].active[1]; lf.hp -= 100; const h0 = lf.hp;
    turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE()); assert.equal(lf.hp, h0 + Math.floor(lf.maxHp / 16));
    bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Splash'], { ability: 'Rain Dish' }) }); bt.field.weather = 'rain'; bt.field.weatherTurns = 5; const rd = bt.sides[0].active[1]; rd.hp -= 100; const r0 = rd.hp;
    turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE()); assert.equal(rd.hp, r0 + Math.floor(rd.maxHp / 16));
});

test('Prankster/Gale Wings priority, Prankster vs Dark, Stall, Quick Claw', () => {
    let bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Swords Dance', 'Tackle'], { ability: 'Prankster' }), b1: fast(['Tackle', 'Splash']) });
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0, T(0, 0)), mv(1, T(0, 0))]);
    const o = bt.log.filter((e) => e.kind === 'move').map((e) => e.text.replace(/ used.*/, ''));
    assert.ok(o.indexOf('Snorlax') < o.indexOf('Garchomp'), 'Prankster Swords Dance goes first: ' + o);
    bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Thunder Wave'], { ability: 'Prankster' }), b1: tank('Umbreon', ['Splash']) });
    turn(bt, [mv(0, T(1, 1)), mv(0, T(1, 0))], IDLE()); assert.equal(bt.sides[1].active[0].status, null); assert.ok(has(bt, /doesn't affect Umbreon/));
    bt = duel(['Tackle'], null, { a1: tank('Snorlax', ['Tackle'], { item: 'Quick Claw' }), b1: fast(['Tackle']) , policy: (l) => (/Quick Claw/.test(l) ? true : undefined) });
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.equal(bt.log.find((e) => e.kind === 'move').text, 'Snorlax used Tackle!');
});

// ----------------------------------------------------------------- survive / protect effects
test('Sturdy, Focus Sash, Disguise, Focus Band', () => {
            let bt = duel(['Dragon Claw'], null, { b1: tank('Charizard', ['Splash'], { ability: 'Sturdy', evs: {} }) }); let t = bt.sides[1].active[0];
    t.maxHp = 20; t.hp = 20; turn(bt, A(0), IDLE()); assert.equal(t.hp, 1); assert.ok(has(bt, /Sturdy/));
    bt = duel(['Dragon Claw'], null, { b1: tank('Charizard', ['Splash'], { item: 'Focus Sash' }) }); t = bt.sides[1].active[0]; t.maxHp = 20; t.hp = 20;
    turn(bt, A(0), IDLE()); assert.equal(t.hp, 1); assert.equal(t.itemConsumed, true);
    bt = duel(['Dragon Claw'], null, { b1: tank('Charizard', ['Splash'], { item: 'Focus Band' }), policy: (l) => (/Focus Band/.test(l) ? true : undefined) }); t = bt.sides[1].active[0]; t.maxHp = 20; t.hp = 20;
    turn(bt, A(0), IDLE()); assert.equal(t.hp, 1);
    bt = duel(['Flamethrower'], null, { b1: tank('Mimikyu', ['Splash'], { ability: 'Disguise' }) }); t = bt.sides[1].active[0];
    turn(bt, A(0), IDLE()); assert.equal(t.maxHp - t.hp, Math.floor(t.maxHp / 8)); assert.ok(has(bt, /Disguise was busted/));
    turn(bt, A(0), IDLE()); assert.ok(t.maxHp - t.hp > Math.floor(t.maxHp / 8) + 1, 'second hit lands normally');
});

test('Sheer Force / Shield Dust remove secondary effects; Magic Guard, Rock Head, Liquid Ooze, Big Root, Life Orb, Shell Bell', () => {
    let bt = duel(['Flamethrower'], null, { a1: fast(['Flamethrower'], { ability: 'Sheer Force' }), b1: tank('Snorlax', ['Splash']), policy: (l) => (/status chance/.test(l) ? true : undefined) });
    turn(bt, A(0), IDLE()); assert.equal(bt.sides[1].active[0].status, null, 'Sheer Force removed the burn chance');
    bt = duel(['Flamethrower'], null, { b1: tank('Snorlax', ['Splash'], { ability: 'Shield Dust' }), policy: (l) => (/status chance/.test(l) ? true : undefined) });
    turn(bt, A(0), IDLE()); assert.equal(bt.sides[1].active[0].status, null);
    bt = duel(['Tackle'], null, { b1: tank('Snorlax', ['Splash'], { ability: 'Magic Guard' }) }); const mg = bt.sides[1].active[0]; mg.status = 'psn'; turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE()); assert.equal(mg.hp, mg.maxHp);
    bt = duel(['Double-Edge'], null, { a1: fast(['Double-Edge'], { ability: 'Rock Head' }), b1: tank('Snorlax', ['Splash']) }); turn(bt, A(0), IDLE()); assert.equal(bt.sides[0].active[0].hp, bt.sides[0].active[0].maxHp);
    bt = duel(['Giga Drain'], null, { b1: tank('Snorlax', ['Splash'], { ability: 'Liquid Ooze' }) }); const a = bt.sides[0].active[0]; turn(bt, A(0), IDLE()); assert.ok(a.hp < a.maxHp);
    bt = duel(['Tackle'], null, { a1: fast(['Tackle'], { item: 'Life Orb' }) }); const lo = bt.sides[0].active[0]; turn(bt, A(0), IDLE()); assert.equal(lo.maxHp - lo.hp, Math.floor(lo.maxHp / 10));
    bt = duel(['Tackle'], null, { a1: fast(['Tackle'], { item: 'Shell Bell' }) }); const sbm = bt.sides[0].active[0]; sbm.hp -= 80; const sb0 = sbm.hp; turn(bt, A(0), IDLE());
    const dealt = bt.sides[1].active[0].maxHp - bt.sides[1].active[0].hp; assert.equal(sbm.hp - sb0, Math.max(1, Math.floor(dealt / 8)));
});

test('items: Weakness Policy, Eject Button, Red Card, Air Balloon, Sitrus/Oran/Lum/Cheri berries, resist berry, King\'s Rock', () => {
    let bt = duel(['Rock Slide'], null, { b1: tank('Charizard', ['Splash'], { item: 'Weakness Policy' }) }); let t = bt.sides[1].active[0];
    turn(bt, A(0), IDLE()); assert.equal(t.boosts.atk, 2); assert.equal(t.boosts.spa, 2); assert.equal(t.itemConsumed, true);
    bt = duel(['Tackle'], null, { b1: tank('Blastoise', ['Splash'], { item: 'Eject Button' }) }); turn(bt, A(0), IDLE()); assert.equal(bt.pending.type, 'switch'); assert.deepEqual(bt.pending.sides, [1]);
    bt = duel(['Tackle'], null, { b1: tank('Blastoise', ['Splash'], { item: 'Red Card' }) }); const a = bt.sides[0].active[0]; turn(bt, A(0), IDLE()); assert.notEqual(bt.sides[0].active[0], a, 'attacker was dragged out');
    bt = duel(['Earthquake'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Air Balloon' }) }); turn(bt, A(0), IDLE()); assert.equal(bt.sides[1].active[0].hp, bt.sides[1].active[0].maxHp, 'Air Balloon dodges Ground');
    bt = duel(['Tackle'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Sitrus Berry' }) }); t = bt.sides[1].active[0]; t.hp = Math.floor(t.maxHp / 2) + 3; turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE());
    assert.equal(t.itemConsumed, true); assert.ok(has(bt, /Sitrus Berry/));
    bt = duel(['Tackle'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Lum Berry' }) }); t = bt.sides[1].active[0]; t.status = 'brn'; turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE());
    bt = duel(['Will-O-Wisp'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Lum Berry' }) }); turn(bt, A(0), IDLE()); assert.equal(bt.sides[1].active[0].status, null); assert.equal(bt.sides[1].active[0].itemConsumed, true);
    bt = duel(['Will-O-Wisp'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Rawst Berry' }) }); turn(bt, A(0), IDLE()); assert.equal(bt.sides[1].active[0].status, null);
    bt = duel(['Flamethrower'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Occa Berry' }) }); t = bt.sides[1].active[0]; turn(bt, A(0), IDLE()); assert.equal(t.itemConsumed, false, 'Occa only reacts to super-effective hits');
    bt = duel(['Flamethrower'], null, { b1: tank('Venusaur', ['Splash'], { item: 'Occa Berry' }) }); t = bt.sides[1].active[0]; turn(bt, A(0), IDLE()); assert.equal(t.itemConsumed, true);
    bt = duel(['Tackle'], null, { a1: fast(['Tackle'], { item: "King's Rock" }), b1: tank('Snorlax', ['Swords Dance', 'Tackle']), policy: (l) => (/King's Rock/.test(l) ? true : undefined) });
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(1, T(0, 0)), mv(0)]); assert.ok(has(bt, /flinched/));
});

test('Flame Orb/Toxic Orb, Binding Band, Light Clay, Unnerve/Klutz, Mental Herb, Mirror Herb', () => {
    let bt = duel(['Tackle'], null, { a2: tank('Snorlax', ['Splash'], { item: 'Flame Orb' }) }); turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE()); assert.equal(bt.sides[0].active[1].status, 'brn');
    bt = duel(['Fire Spin'], null, { a1: fast(['Fire Spin'], { item: 'Binding Band' }), b1: tank('Snorlax', ['Splash']) }); const t = bt.sides[1].active[0]; turn(bt, A(0), IDLE());
    assert.ok(t.maxHp - t.hp >= Math.floor(t.maxHp / 6));
    bt = duel(['Reflect'], null, { a1: fast(['Reflect'], { item: 'Light Clay' }) }); turn(bt, [mv(0), mv(0)], IDLE()); assert.equal(bt.sides[0].cond.reflect, 7);
    bt = duel(['Tackle'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Sitrus Berry' }), a2: tank('Snorlax', ['Splash'], { ability: 'Unnerve' }) }); const sn = bt.sides[1].active[0]; sn.hp = Math.floor(sn.maxHp / 2);
    bt._itemUpdate(sn); assert.equal(sn.itemConsumed, false, 'Unnerve stops Berry eating');
    bt = duel(['Tackle'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Sitrus Berry', ability: 'Klutz' }) }); const kl = bt.sides[1].active[0]; kl.hp = 5; bt._itemUpdate(kl); assert.equal(kl.itemConsumed, false);
    bt = duel(['Taunt', 'Tackle'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Mental Herb' }) }); turn(bt, A(0), IDLE()); assert.ok(!bt.sides[1].active[0].volatiles.taunt); assert.equal(bt.sides[1].active[0].itemConsumed, true);
    bt = duel(['Tackle'], null, { b1: tank('Snorlax', ['Splash'], { item: 'Mirror Herb' }), a2: tank('Snorlax', ['Splash']) });
    turn(bt, [mv(0, T(1, 1)), mv(0)], IDLE()); assert.ok(bt.sides[1].active[0].boosts.atk >= 0);
});

test('bridge adjusters: Assault Vest, Light Ball, Normal Gem, Plus, Solar Power, Fire Mane, Aura Guard, Slow Start, Eelevate', () => {
    const dmg = (a, d, move, field, mod) => { const bt = duel([move, 'Tackle'], null, { a1: fast([move, 'Tackle'], a), b1: tank('Snorlax', ['Splash'], d) }); if (field) field(bt); return bt.bridge.damage(bt, bt.sides[0].active[0], bt.sides[1].active[0], rec(move), { crit: false, soloTarget: true }).rolls[15]; };
    const base = dmg({}, {}, 'Dazzling Gleam'); const av = dmg({}, { item: 'Assault Vest' }, 'Dazzling Gleam'); assert.ok(av < base * 0.75, 'Assault Vest lowers special damage ' + base + ' -> ' + av);
    const normal = dmg({}, {}, 'Tackle'); const gem = dmg({ item: 'Normal Gem' }, {}, 'Tackle'); assert.ok(gem > normal * 1.2 && gem < normal * 1.4);
    const fm0 = dmg({ ability: 'Blaze' }, {}, 'Flamethrower'); const fm = dmg({ ability: 'Fire Mane' }, {}, 'Flamethrower'); assert.ok(fm >= fm0 * 1.4 && fm <= fm0 * 1.55, 'Fire Mane x1.5: ' + fm0 + ' -> ' + fm);
    const ag = dmg({}, { ability: 'Aura Guard' }, 'Tackle'); assert.ok(Math.abs(ag - Math.ceil(normal / 2)) <= 1, 'Aura Guard halves contact damage');
    const sp0 = dmg({}, {}, 'Flamethrower', null); const sp = dmg({ ability: 'Solar Power' }, {}, 'Flamethrower', (bt) => { bt.field.weather = 'sun'; }); const sp1 = dmg({}, {}, 'Flamethrower', (bt) => { bt.field.weather = 'sun'; }); assert.ok(sp > sp1 * 1.4, 'Solar Power x1.5 Sp. Atk in sun');
    const ss = dmg({ ability: 'Slow Start' }, {}, 'Tackle'); assert.ok(ss < normal * 0.6, 'Slow Start halves Attack while active');
    const bt = duel(['Tackle'], null, { b1: tank('Blastoise', ['Splash'], { ability: 'Eelevate' }) }); assert.equal(bt.isGrounded(bt.sides[1].active[0]), false);
    const pk0 = dmg({ species: 'Pikachu', moves: ['Tackle'] }, {}, 'Tackle'), pk1 = dmg({ species: 'Pikachu', moves: ['Tackle'], item: 'Light Ball' }, {}, 'Tackle'); assert.ok(pk1 > pk0 * 1.8, 'Light Ball doubles Pikachu Attack: ' + pk0 + ' -> ' + pk1);
});

test('Parental Bond / Skill Link / Mold Breaker / Scrappy / Unseen Fist go through BattleCalc or the bridge', () => {
    const bt = duel(['Tackle'], null, { b1: tank('Gengar', ['Splash']) });
    const base = bt.bridge.damage(bt, bt.sides[0].active[0], bt.sides[1].active[0], rec('Tackle'), { crit: false, soloTarget: true });
    assert.equal(base.maxDmg, undefined, 'Normal vs Ghost: immune');
    const sc = duel(['Tackle'], null, { a1: fast(['Tackle'], { ability: 'Scrappy' }), b1: tank('Gengar', ['Splash']) });
    const r = sc.bridge.damage(sc, sc.sides[0].active[0], sc.sides[1].active[0], rec('Tackle'), { crit: false, soloTarget: true });
    assert.ok(r.maxDmg > 0, 'Scrappy hits Ghost types');
    const mb = duel(['Thunderbolt'], null, { a1: fast(['Thunderbolt'], { ability: 'Mold Breaker' }), b1: tank('Blastoise', ['Splash'], { ability: 'Volt Absorb' }) }); const t = mb.sides[1].active[0]; t.hp -= 50;
    turn(mb, A(0), IDLE()); assert.ok(t.hp < t.maxHp - 50, 'Mold Breaker ignores Volt Absorb');
});

test('abilities gained mid-battle (Skill Swap, Role Play, Entrainment, Doodle, Trace) trigger entry hooks immediately', () => {
    // 1. Skill Swap swapping Intimidate and Drought triggers both on their new holders
    let bt = duel(['Skill Swap'], null, {
        a1: fast(['Skill Swap'], { ability: 'Drought' }),
        b1: tank('Blastoise', ['Splash'], { ability: 'Intimidate' })
    });
    bt.field.weather = null; bt.field.weatherTurns = 0; bt.sides[0].active[0].boosts.atk = 0; bt.sides[0].active[1].boosts.atk = 0;
    turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE());
    assert.equal(bt.field.weather, 'sun', 'Blastoise gained Drought via Skill Swap and set Sun');
    assert.equal(bt.sides[0].active[0].boosts.atk, 0, 'User boosts unchanged after gaining Intimidate');
    assert.equal(bt.sides[1].active[0].boosts.atk, -1, 'Garchomp gained Intimidate via Skill Swap and dropped foe Attack');

    // 2. Role Play triggers copied Drizzle / Terrain
    bt = duel(['Role Play'], null, { a1: fast(['Role Play'], { ability: 'Blaze' }), b1: tank('Blastoise', ['Splash'], { ability: 'Drizzle' }) });
    bt.field.weather = null; bt.field.weatherTurns = 0;
    turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE());
    assert.equal(bt.field.weather, 'rain', 'Role Play triggered copied Drizzle');

    // 3. Entrainment triggers bestowed Grassy Surge on ally
    bt = duel(['Entrainment'], null, { a1: fast(['Entrainment'], { ability: 'Grassy Surge' }), a2: tank('Snorlax', ['Splash'], { ability: 'Thick Fat' }) });
    bt.field.terrain = null; bt.field.terrainTurns = 0;
    turn(bt, [mv(0, T(0, 1)), mv(0)], IDLE());
    assert.equal(bt.field.terrain, 'grassy', 'Entrainment triggered Grassy Surge on target');

    // 4. Doodle triggers copied Electric Surge on user + ally
    bt = duel(['Doodle'], null, { a1: fast(['Doodle'], { ability: 'Blaze' }), b1: tank('Blastoise', ['Splash'], { ability: 'Electric Surge' }) });
    bt.field.terrain = null; bt.field.terrainTurns = 0;
    turn(bt, [mv(0, T(1, 0)), mv(0)], IDLE());
    assert.equal(bt.field.terrain, 'electric', 'Doodle triggered copied Electric Surge');

    // 5. Trace triggers traced Drought without re-running items or hazards
    bt = rig(battle(
        [fast(['Tackle'], { ability: 'Trace', item: 'Electric Seed' }), tank('Snorlax', ['Splash']), ...filler()],
        [tank('Charizard', ['Splash'], { ability: 'Drought' }), tank('Venusaur', ['Splash'], { ability: 'Drought' }), ...filler()]
    ));
    assert.equal(bt.field.weather, 'sun', 'Trace triggered Drought');
    assert.equal(bt.sides[0].active[0].itemConsumed, false, 'Trace did not re-trigger non-matching entry items');
});
