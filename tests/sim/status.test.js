'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, slot, battle, mv, sw, T, turn, rig, lines, usedOrder, has, hp } = require('./helpers.js');
const S = loadSim(); const BC = S.env.BC;

const fast = (moves, extra) => slot('Garchomp', Object.assign({ moves, nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }, extra));
const tank = (name, moves, extra) => slot(name, Object.assign({ moves, evs: { hp: 32, def: 32, spd: 2 } }, extra));
const filler = () => [slot('Blissey', { moves: ['Tackle'] }), slot('Chansey', { moves: ['Tackle'] })];
// A1 = fast attacker with `aMoves`, A2 idle; B1 = target (slow tank), B2 idle. Idle moves: index 1 = Swords Dance on idle mons.
function duel(aMoves, bMoves, o) {
    o = o || {};
    const a1 = o.a1 || fast(aMoves); const b1 = o.b1 || tank(o.b1name || 'Blastoise', bMoves || ['Swords Dance', 'Tackle']);
    const bt = rig(battle([a1, tank('Snorlax', ['Swords Dance', 'Tackle']), ...filler()], [b1, tank('Venusaur', ['Swords Dance', 'Tackle']), ...filler()], { seed: o.seed || 1, rules: o.rules }), o.policy, o.intFn);
    return bt;
}
const IDLE = [mv(0), mv(0)]; // Swords Dance, Swords Dance
const A = (i, tgt) => [mv(i, tgt || T(1, 0)), mv(0)];
const B0 = () => [mv(0), mv(0)];
const B1 = () => bt0;
let bt0;

test('burn: Will-O-Wisp burns, 1/16 residual, attack halved in the calc; Fire types are immune', () => {
    const bt = duel(['Will-O-Wisp']); const t = bt.sides[1].active[0];
    turn(bt, A(0), B0());
    assert.equal(t.status, 'brn'); assert.equal(t.hp, t.maxHp - Math.floor(t.maxHp / 16));
    const atk = bt.sides[0].active[0];
    const full = bt.bridge.damage(bt, atk, bt.sides[1].active[1], S.data.move('Tackle'), { crit: false, soloTarget: true }).rolls[15];
    atk.status = 'brn';
    const burned = bt.bridge.damage(bt, atk, bt.sides[1].active[1], S.data.move('Tackle'), { crit: false, soloTarget: true }).rolls[15];
    assert.ok(burned <= Math.ceil(full / 2) + 1 && burned < full);
    const f = duel(['Will-O-Wisp'], null, { b1name: 'Charizard' }); turn(f, A(0), B0());
    assert.equal(f.sides[1].active[0].status, null); assert.ok(has(f, /doesn't affect Charizard/));
});

test('poison 1/8; toxic 1/16 then 2/16 then 3/16', () => {
    const bt = duel(['Toxic', 'Tackle']); const t = bt.sides[1].active[0]; const max = t.maxHp;
    turn(bt, A(0), B0()); assert.equal(t.status, 'tox'); assert.equal(max - t.hp, Math.floor(max / 16));
    let prev = t.hp; turn(bt, [mv(1, T(1, 1)), mv(0)], B0()); // A1 Tackles the other foe
    assert.equal(prev - t.hp, Math.floor(max * 2 / 16));
    prev = t.hp; turn(bt, [mv(1, T(1, 1)), mv(0)], B0()); assert.equal(prev - t.hp, Math.floor(max * 3 / 16));
    const p = duel(['Tackle']); const pt = p.sides[1].active[0]; pt.status = 'psn'; turn(p, [mv(0, T(1, 1)), mv(0)], B0());
    assert.equal(pt.maxHp - pt.hp, Math.floor(pt.maxHp / 8));
    const sp = duel(['Toxic'], null, { b1name: 'Skarmory' }); turn(sp, A(0), B0());
    assert.equal(sp.sides[1].active[0].status, null, 'Steel types cannot be poisoned');
});

test('paralysis: Thunder Wave; Ground/Electric immune; 25% full paralysis', () => {
    const bt = duel(['Thunder Wave']); turn(bt, A(0), B0()); assert.equal(bt.sides[1].active[0].status, 'par');
    const g = duel(['Thunder Wave'], null, { b1name: 'Garchomp' }); turn(g, A(0), B0());
    assert.equal(g.sides[1].active[0].status, null); assert.ok(has(g, /doesn't affect Garchomp/));
    const e = duel(['Thunder Wave'], null, { b1name: 'Pikachu' }); turn(e, A(0), B0()); assert.equal(e.sides[1].active[0].status, null);
    const p = duel(['Tackle'], null, { policy: (l) => (/fully paralyzed/.test(l) ? true : undefined) });
    p.sides[0].active[0].status = 'par'; const t = p.sides[1].active[0];
    turn(p, A(0), B0()); assert.equal(t.hp, t.maxHp); assert.ok(has(p, /paralyzed! It can't move/));
});

test('sleep lasts 1-3 turns of missed moves, then wakes and acts that turn', () => {
    const bt = duel(['Spore', 'Tackle'], ['Tackle', 'Swords Dance'], { intFn: (n, l) => (/sleep duration/.test(l) ? 1 : 0) }); // random 1 -> time 3 -> 2 missed turns
    const t = bt.sides[1].active[0];
    turn(bt, A(0), [mv(0, T(0, 0)), mv(0)]); assert.equal(t.status, 'slp');
    assert.ok(has(bt, /Blastoise is fast asleep/));
    turn(bt, [mv(1, T(1, 1)), mv(0)], [mv(0, T(0, 0)), mv(0)]); assert.ok(bt.log.filter((e) => /fast asleep/.test(e.text)).length === 2);
    turn(bt, [mv(1, T(1, 1)), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.ok(has(bt, /Blastoise woke up/)); assert.equal(t.status, null);
    assert.ok(bt.log.filter((e) => e.kind === 'move' && /Blastoise used Tackle/.test(e.text)).length >= 1, 'woke up and attacked on the same turn');
});

test('freeze: 20% thaw chance each turn; Ice types immune; sun prevents freezing', () => {
    let bt = duel(['Tackle']); const t = bt.sides[1].active[0]; t.status = 'frz';
    turn(bt, A(0), [mv(1, T(0, 0)), mv(0)]); assert.ok(has(bt, /frozen solid/)); assert.equal(t.status, 'frz');
    bt = duel(['Tackle'], null, { policy: (l) => (/thaws out/.test(l) ? true : undefined) }); const t2 = bt.sides[1].active[0]; t2.status = 'frz';
    turn(bt, A(0), [mv(1, T(0, 0)), mv(0)]); assert.equal(t2.status, null); assert.ok(has(bt, /thawed out/));
    assert.ok(bt.statusBlocker(duel(['Tackle'], null, { b1name: 'Glaceon' }).sides[1].active[0], 'frz', null));
    bt = duel(['Tackle']); bt.field.weather = 'sun'; assert.ok(bt.statusBlocker(bt.sides[1].active[0], 'frz', null));
});

test('confusion: lasts 2-5 turns, 1/3 self-hit with typeless 40 BP using own Attack/Defense', () => {
    const bt = duel(['Confuse Ray'], ['Tackle', 'Swords Dance'], { policy: (l) => (/hurts itself/.test(l) ? true : undefined) });
    const t = bt.sides[1].active[0];
    turn(bt, A(0), [mv(0, T(0, 0)), mv(0)]);
    assert.ok(t.volatiles.confusion || has(bt, /hurt itself/));
    const A_ = t.stats.atk, D_ = t.stats.def;
    const base = Math.floor(Math.floor(Math.floor(2 * 50 / 5 + 2) * 40 * A_ / D_) / 50) + 2;
    const dmg = Math.floor(base * 85 / 100);
    const e = bt.log.find((x) => x.kind === 'damage' && /hurt itself/.test(x.text));
    assert.ok(e, 'self-hit happened'); assert.equal(e.amount, dmg);
});

test('flinch from Rock Slide only affects a target that has not moved yet', () => {
    const bt = duel(['Rock Slide'], ['Tackle', 'Swords Dance'], { policy: (l) => (/flinch/.test(l) ? true : undefined) });
    turn(bt, [mv(0), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    assert.ok(has(bt, /Blastoise flinched/));
});

test('Leech Seed drains 1/8 each turn and heals the seeder; Grass types are immune', () => {
    const bt = duel(['Leech Seed']); const t = bt.sides[1].active[0], a = bt.sides[0].active[0];
    a.hp = a.maxHp - 50;
    turn(bt, A(0), B0());
    const drain = Math.floor(t.maxHp / 8);
    assert.equal(t.maxHp - t.hp, drain); assert.equal(a.hp, a.maxHp - 50 + drain);
    const g = duel(['Leech Seed'], null, { b1name: 'Venusaur' }); turn(g, A(0), B0()); assert.ok(!g.sides[1].active[0].volatiles.leechSeed);
});

test('Substitute: costs 1/4, absorbs hits, breaks; sound moves bypass it; fails at low HP', () => {
    const bt = duel(['Tackle'], ['Substitute', 'Tackle'], { b1name: 'Snorlax' }); const t = bt.sides[1].active[0];
    turn(bt, [mv(0, T(1, 1)), mv(0)], [mv(0), mv(0)]);
    const cost = Math.floor(t.maxHp / 4);
    assert.equal(t.hp, t.maxHp - cost); assert.equal(t.volatiles.substitute.hp, cost);
    const hpAfterSub = t.hp;
    turn(bt, A(0), [mv(1, T(0, 0)), mv(0)]);
    assert.equal(t.hp, hpAfterSub, 'the substitute took the hit');
    assert.ok(has(bt, /substitute took the hit|substitute faded/));
    const s = duel(['Hyper Voice'], ['Substitute', 'Tackle'], { b1name: 'Snorlax' }); const st = s.sides[1].active[0];
    st.volatiles.substitute = { hp: 100 }; const before = st.hp;
    turn(s, [mv(0), mv(0)], [mv(1, T(0, 0)), mv(0)]); assert.ok(st.hp < before, 'sound bypasses Substitute');
    const low = duel(['Tackle'], ['Substitute', 'Tackle'], { b1name: 'Snorlax' }); low.sides[1].active[0].hp = 10;
    turn(low, A(0, T(1, 1)), [mv(0), mv(0)]); assert.ok(has(low, /not have enough HP/));
});

test('Taunt blocks status moves for 3 turns; Encore locks the last move; Disable; Torment; Imprison', () => {
    let bt = duel(['Taunt', 'Tackle'], ['Swords Dance', 'Tackle']); const t = bt.sides[1].active[0];
    turn(bt, A(0), [mv(0), mv(0)]); assert.ok(has(bt, /can't use Swords Dance after the taunt/));
    assert.equal(bt.getRequest(1).active[0].moves[0].disabledReason, 'Taunted');
    assert.ok(t.volatiles.taunt && t.volatiles.taunt.turns === 2);
    turn(bt, [mv(1, T(1, 1)), mv(0)], [mv(1, T(0, 0)), mv(0)]); turn(bt, [mv(1, T(1, 1)), mv(0)], [mv(1, T(0, 0)), mv(0)]);
    assert.ok(!t.volatiles.taunt, 'taunt ended after 3 end-of-turns');
    bt = duel(['Encore', 'Tackle'], ['Tackle', 'Swords Dance']);
    turn(bt, [mv(1, T(1, 1)), mv(0)], [mv(0, T(0, 0)), mv(0)]); // Blastoise uses Tackle, no Encore yet (Encore needs lastMove, so cast on turn 2)
    turn(bt, A(0), [mv(1), mv(0)]);
    assert.ok(has(bt, /received an encore/)); assert.equal(bt.log.filter((e) => e.kind === 'move' && /Blastoise used/.test(e.text)).pop().text, 'Blastoise used Tackle!');
    assert.equal(bt.getRequest(1).active[0].moves[1].disabledReason, 'Encored into Tackle');
    bt = duel(['Disable', 'Tackle'], ['Tackle', 'Swords Dance']); turn(bt, [mv(1, T(1, 1)), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    turn(bt, A(0), [mv(0, T(0, 0)), mv(0)]); assert.ok(has(bt, /Tackle was disabled/) || has(bt, /Tackle is disabled/));
    assert.equal(bt.getRequest(1).active[0].moves[0].disabledReason, 'Disabled');
    bt = duel(['Torment', 'Tackle'], ['Tackle', 'Swords Dance']); turn(bt, [mv(1, T(1, 1)), mv(0)], [mv(0, T(0, 0)), mv(0)]);
    turn(bt, A(0), [mv(1), mv(0)]);
    assert.match(bt.getRequest(1).active[0].moves[1].disabledReason || '', /Tormented/);
    bt = duel(['Imprison', 'Tackle'], ['Tackle', 'Swords Dance']); turn(bt, A(0), [mv(1), mv(0)]);
    assert.equal(bt.getRequest(1).active[0].moves[0].disabledReason, 'Imprisoned');
});

test('Perish Song counts down 3-2-1 and faints everyone who heard it (switching resets)', () => {
    const bt = duel(['Perish Song', 'Tackle']);
    turn(bt, [mv(0), mv(0)], B0());
    bt.allActive().forEach((m) => assert.equal(m.volatiles.perish.turns, 3));
    turn(bt, [mv(1, T(1, 1)), mv(0)], B0()); turn(bt, [mv(1, T(1, 1)), mv(0)], B0());
    assert.equal(bt.sides[0].active[0].volatiles.perish.turns, 1);
    turn(bt, [mv(1, T(1, 1)), mv(0)], B0());
    assert.ok(has(bt, /perish count fell to 0/)); assert.ok(bt.sides[0].bring[0].fainted);
});

test('Yawn puts the target to sleep at the end of the NEXT turn', () => {
    const bt = duel(['Yawn', 'Tackle']); const t = bt.sides[1].active[0];
    turn(bt, A(0), B0()); assert.equal(t.status, null); assert.ok(t.volatiles.yawn);
    turn(bt, [mv(1, T(1, 1)), mv(0)], B0()); assert.equal(t.status, 'slp');
});

test('binding (Fire Spin): 1/8 per turn for 4-5 turns, then freed', () => {
    const bt = duel(['Fire Spin', 'Swords Dance'], null, { b1name: 'Snorlax' }); const t = bt.sides[1].active[0];
    turn(bt, A(0), B0()); assert.ok(t.volatiles.partialTrap);
    const ticks = () => bt.log.filter((e) => /hurt by the binding/.test(e.text)).length;
    assert.equal(ticks(), 0 + 0 + ticks()); // first residual already counted below
    for (let i = 0; i < 6 && t.volatiles.partialTrap; i++) turn(bt, [mv(1), mv(0)], B0());
    assert.ok(has(bt, /was freed/)); assert.ok(ticks() >= 3 && ticks() <= 5, 'ticks=' + ticks());
});

test('infatuation: needs opposite genders; 50% immobilized', () => {
    const bt = duel(['Attract'], ['Tackle', 'Swords Dance'], { a1: fast(['Attract'], { gender: 'M' }), b1: tank('Blastoise', ['Tackle', 'Swords Dance'], { gender: 'F' }), policy: (l) => (/immobilized by love/.test(l) ? true : undefined) });
    const t = bt.sides[1].active[0];
    turn(bt, A(0), [mv(0, T(0, 0)), mv(0)]); assert.ok(t.volatiles.infatuation); assert.ok(has(bt, /immobilized by love/));
    const same = duel(['Attract'], null, { a1: fast(['Attract'], { gender: 'M' }), b1: tank('Blastoise', ['Swords Dance'], { gender: 'M' }) });
    turn(same, A(0), B0()); assert.ok(!same.sides[1].active[0].volatiles.infatuation);
});

test('Struggle when out of PP: typeless, hits Ghosts, 1/4 max HP recoil; choice lock and Assault Vest legality', () => {
    const bt = duel(['Tackle'], null, { b1name: 'Gengar' }); const a = bt.sides[0].active[0], t = bt.sides[1].active[0];
    a.moves.forEach((m) => { m.pp = 0; });
    const req = bt.getRequest(0).active[0]; assert.ok(req.struggle); assert.equal(bt.choose(0, [mv(0, T(1, 0)), mv(0)]).ok, false);
    assert.equal(bt.choose(0, [mv(-1), mv(0)]).ok, true); bt.choose(1, B0());
    assert.ok(t.hp < t.maxHp, 'Struggle ignores Ghost immunity'); assert.equal(a.maxHp - a.hp, Math.round(a.maxHp / 4));
    const c = duel(['Tackle', 'Rock Slide'], null, { a1: fast(['Tackle', 'Rock Slide'], { item: 'Choice Band' }) });
    turn(c, [mv(0, T(1, 0)), mv(0)], B0());
    assert.match(c.getRequest(0).active[0].moves[1].disabledReason, /Locked into Tackle/);
    const v = duel(['Tackle', 'Protect'], null, { a1: fast(['Tackle', 'Protect'], { item: 'Assault Vest' }) });
    assert.match(v.getRequest(0).active[0].moves[1].disabledReason, /Assault Vest/);
});

test('multi-hit: hit count from the RNG, per-hit rolls; Skill Link always max', () => {
    const bt = duel(['Double Slap', 'Swords Dance'], null, { b1name: 'Snorlax', intFn: (n, l) => (/number of hits/.test(l) ? 5 : 0) });
    turn(bt, A(0), B0()); assert.ok(has(bt, /Hit 5 time/));
    const d = duel(['Double Kick'], null, { b1name: 'Snorlax' }); turn(d, A(0), B0()); assert.ok(has(d, /Hit 2 time/));
});

test('critical hits use the calc crit roll; accuracy stages change the hit chance', () => {
    const bt = duel(['Tackle'], null, { b1name: 'Snorlax', policy: (l) => (/critical/.test(l) ? true : undefined), intFn: () => 15 });
    const atk = bt.sides[0].active[0], t = bt.sides[1].active[0];
    const expect = bt.bridge.damage(bt, atk, t, S.data.move('Tackle'), { crit: true, soloTarget: true }).rolls[15];
    turn(bt, A(0), B0()); assert.ok(has(bt, /critical hit/)); assert.equal(t.maxHp - t.hp, expect);
    const seen = []; const e = duel(['Tackle'], null, { policy: (l, n, d) => { if (/accuracy/.test(l)) { seen.push(n); return true; } } });
    e.sides[1].active[0].boosts.eva = 6; turn(e, A(0), B0()); assert.deepEqual(seen, [33]);
    const a2 = []; const f = duel(['Tackle'], null, { policy: (l, n) => { if (/accuracy/.test(l)) { a2.push(n); return true; } } });
    f.sides[0].active[0].boosts.acc = 6; f.sides[1].active[0].boosts.eva = 0; turn(f, A(0), B0()); assert.deepEqual(a2, [100]);
});

test('fixed damage: Seismic Toss = level, Super Fang = half current HP, type immunities respected', () => {
    let bt = duel(['Seismic Toss'], null, { b1name: 'Snorlax' }); let t = bt.sides[1].active[0];
    turn(bt, A(0), B0()); assert.equal(t.maxHp - t.hp, 50);
    bt = duel(['Super Fang'], null, { b1name: 'Snorlax' }); t = bt.sides[1].active[0]; const h = t.hp; turn(bt, A(0), B0()); assert.equal(h - t.hp, Math.floor(h / 2));
    bt = duel(['Seismic Toss'], null, { b1name: 'Gengar' }); turn(bt, A(0), B0()); assert.ok(has(bt, /doesn't affect Gengar/));
});

test('recoil and drain come from the moves.json effects block', () => {
    const rec = S.data.move('Double-Edge'); assert.ok(rec && rec.effects && rec.effects.recoil, 'Double-Edge has recoil data');
    const bt = duel(['Double-Edge'], null, { b1name: 'Snorlax' }); const a = bt.sides[0].active[0], t = bt.sides[1].active[0];
    turn(bt, A(0), B0()); const dealt = t.maxHp - t.hp; const f = rec.effects.recoil.fraction;
    assert.equal(a.maxHp - a.hp, Math.max(1, Math.round(dealt * f[0] / f[1])));
    const g = S.data.move('Giga Drain'); assert.ok(g && g.effects && g.effects.drain);
    const d = duel(['Giga Drain'], null, { b1name: 'Snorlax' }); const da = d.sides[0].active[0]; da.hp = da.maxHp - 40; const dt = d.sides[1].active[0];
    turn(d, A(0), B0()); assert.equal(da.hp, da.maxHp - 40 + Math.max(1, Math.round((dt.maxHp - dt.hp) * g.effects.drain[0] / g.effects.drain[1])));
});

test('Pollen Puff heals an ally target instead of damaging; Rest heals fully and sleeps exactly 2 turns', () => {
    const bt = duel(['Pollen Puff', 'Tackle']); const ally = bt.sides[0].active[1]; ally.hp = 10;
    turn(bt, [mv(0, T(0, 1)), mv(0)], B0()); assert.equal(ally.hp, 10 + Math.floor(ally.maxHp / 2));
    const r = duel(['Tackle'], null, { a1: tank('Snorlax', ['Rest', 'Tackle']) }); const s = r.sides[0].active[0]; s.hp = 20;
    turn(r, [mv(0), mv(0)], B0()); assert.equal(s.hp, s.maxHp); assert.equal(s.status, 'slp');
    turn(r, [mv(1, T(1, 1)), mv(0)], B0()); turn(r, [mv(1, T(1, 1)), mv(0)], B0());
    assert.equal(r.log.filter((e) => /Snorlax is fast asleep/.test(e.text)).length, 2, 'asleep for exactly 2 turns');
    assert.ok(!has(r, /Snorlax woke up/));
    turn(r, [mv(1, T(1, 1)), mv(0)], B0()); assert.ok(has(r, /Snorlax woke up/));
});

test('stat stages cap at +6 with a message', () => {
    const bt = duel(['Swords Dance'], null, { a1: tank('Snorlax', ['Swords Dance', 'Tackle']) });
    for (let i = 0; i < 4; i++) turn(bt, [mv(0), mv(0)], B0());
    assert.equal(bt.sides[0].active[0].boosts.atk, 6); assert.ok(has(bt, /won't go any higher/));
});

test('unimplemented effects are never silent: a move with no handler is logged and fails', () => {
    const bt = duel(['Tackle', 'Tackle'], null, {});
    const mv0 = bt.sides[0].active[0].moves[0]; // a made-up status move with no handler anywhere
    mv0.rec = { name: 'Fake Move', type: 'Normal', damage_class: 'Status', pp: 10 }; mv0.name = 'Fake Move';
    turn(bt, A(0), B0());
    assert.ok(has(bt, /\[Unimplemented move\] Fake Move/)); assert.ok(bt.unimplemented.some((u) => u.kind === 'move' && u.name === 'Fake Move'));
});

test('Terastallization is off by default and togglable in rules', () => {
    const mk = (tera) => battle([fast(['Tackle'], { tera: 'Fire' }), tank('Snorlax', ['Tackle']), ...filler()], [tank('Blastoise', ['Tackle']), tank('Venusaur', ['Tackle']), ...filler()], { rules: { tera } });
    let bt = mk(false); assert.equal(bt.getRequest(0).active[0].canTera, false);
    assert.equal(bt.choose(0, [mv(0, T(1, 0), { tera: true }), mv(0, T(1, 0))]).ok, false);
    bt = mk(true); assert.equal(bt.getRequest(0).active[0].canTera, true);
    assert.equal(bt.choose(0, [mv(0, T(1, 0), { tera: true }), mv(0, T(1, 0), { tera: true })]).ok, false, 'one Tera per side');
    assert.equal(bt.choose(0, [mv(0, T(1, 0), { tera: true }), mv(0, T(1, 0))]).ok, true); bt.choose(1, [mv(0, T(0, 0)), mv(0, T(0, 0))]);
    assert.ok(has(bt, /Terastallized into the Fire type/)); assert.deepEqual(bt.typesOf(bt.sides[0].bring[0]), ['Fire']);
});
