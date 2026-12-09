'use strict';
/**
 * Deliverable 2: the simulator's damage must equal BattleCalc.calculateDamage for the same inputs.
 * The reference side is built with the SITE's own builder (BattleCalc.buildCalcStateFromSlot) and getDefaultField,
 * not with the simulator's calc-bridge, so the two paths are independent.
 * Cases use all-31 IVs: utils.js calculateStat turns a 0 IV into 31, which the engine deliberately does not copy
 * (see the IV test below).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, battle, mv, T, turn, rig, slot } = require('./helpers.js');
const { legalBuildSlots } = require('./fuzz-lib.js');
const S = loadSim(); const BC = S.env.BC;
const N = parseInt(process.env.CONSISTENCY_N || '400', 10);

test(`engine damage == BattleCalc.calculateDamage over ${N} random attacker/move/defender cases`, () => {
    const slots = legalBuildSlots().map((s) => { const c = JSON.parse(JSON.stringify(s)); c.ivs = { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }; return c; });
    const rng = new S.PRNG('consistency'); let checked = 0, immune = 0, skipped = 0;
    for (let i = 0; i < N * 3 && checked + immune < N; i++) {
        const A = JSON.parse(JSON.stringify(slots[rng.int(slots.length)])), D = JSON.parse(JSON.stringify(slots[rng.int(slots.length)]));
        const dmgMoves = A.moves.map((m) => S.data.move(m)).filter((r) => r && r.damage_class !== 'Status' && r.power != null && !(r.battle && r.battle.multiHit) && !r.effects?.fixedDamage && !r.effects?.charge && !r.effects?.protection && r.name !== 'Expanding Force'); // Expanding Force: see dedicated test below
        if (!dmgMoves.length) { skipped++; continue; }
        const rec = dmgMoves[rng.int(dmgMoves.length)];
        const idx = rng.int(16);
        // reference: the site's own calc state builder + default Doubles field
        const spA = S.data.species(A.species), spD = S.data.species(D.species);
        const ref = (slotD) => {
            const a = BC.buildCalcStateFromSlot(A, 1, spA, S.data.uniqueMoves), d = BC.buildCalcStateFromSlot(slotD, 2, spD, S.data.uniqueMoves);
            const field = BC.getDefaultField('Doubles');
            // Abilities on the field that the engine maps into BattleCalc's field flags (the B2 clone shares D's ability):
            if (slotD.ability === 'Friend Guard') field.side2.friendGuard = true; // the clone ally has Friend Guard
            const onField = [A.ability, slotD.ability, slotD.ability];
            field.ruins = { tablets: onField.includes('Tablets of Ruin'), vessel: onField.includes('Vessel of Ruin'), sword: onField.includes('Sword of Ruin'), beads: onField.includes('Beads of Ruin') };
            return BC.calculateDamage(a, d, BC.MoveIndex.createMoveState(rec.name, { crit: false }), field);
        };
        const Didle = Object.assign(JSON.parse(JSON.stringify(D)), { moves: ['Tackle'] });
        const expected = ref(D);
        // engine: A1 uses the move on B1; B2 is a clone so spread moves really have two foes (ref assumes spread in Doubles)
        const fillerA = slot('Shuckle', { moves: ['Swords Dance'], item: '' });
        const bt = rig(battle([A, fillerA, slot('Blissey', { moves: ['Tackle'] }), slot('Chansey', { moves: ['Tackle'] })], [Didle, JSON.parse(JSON.stringify(Didle)), slot('Blissey', { moves: ['Tackle'] }), slot('Chansey', { moves: ['Tackle'] })], { seed: i }), null, (n, label) => (/damage roll/.test(label) ? idx : 0));
        const def = bt.sides[1].active[0]; const hpBefore = def.hp;
        const mi = bt.sides[0].active[0].moves.findIndex((m) => m.name === rec.name);
        const info = bt.moveInfo(rec); const target = bt.targetTypeFor(bt.sides[0].active[0], info);
        // Protect/redirect etc. cannot interfere; the move might need no explicit target
        const decision = mv(mi, (target === 'normal' || target === 'adjacentAlly') ? T(1, 0) : null);
        if (target === 'adjacentAlly' || target === 'self' || target === 'field' || target === 'allySide' || target === 'foeSide') { skipped++; continue; }
        turn(bt, [decision, mv(0)], [mv(0, T(0, 1)), mv(0, T(0, 1))]);
        // damage dealt by the move itself (end-of-turn residual such as binding/poison is logged separately as 'hurt by')
        const lost = bt.log.filter((e) => e.kind === 'damage' && e.mon === def.uid && / lost \d+ HP/.test(e.text)).reduce((a, e) => a + e.amount, 0);
        if (expected.maxDmg === undefined) { immune++; assert.equal(lost, 0, `${A.species} ${rec.name} vs ${D.species} should deal no damage (calc says immune), lost ${lost}`); continue; }
        const want = Math.min(hpBefore, expected.rolls[idx]);
        assert.equal(lost, want, `${A.species}(${A.item}/${A.ability}) ${rec.name} vs ${D.species}(${D.item}/${D.ability}) roll ${idx}: engine ${lost}, calc ${want}`);
        checked++;
    }
    assert.ok(checked >= Math.floor(N * 0.8), `only ${checked} comparable cases (immune ${immune}, skipped ${skipped})`);
    console.log(`# consistency: ${checked} damage comparisons + ${immune} immunity comparisons matched BattleCalc (skipped ${skipped} ineligible draws)`);
});

test('engine stat formula equals utils.js calculateStat for IV 1-31; 0 IV is handled correctly (utils.js bug reported)', (t) => {
    const { computeStat } = S.Engine;
    const nat = ['Hardy', 'Adamant', 'Timid', 'Modest', 'Bold', 'Jolly', 'Calm'];
    const keys = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
    for (let base = 1; base <= 255; base += 7) for (let iv = 1; iv <= 31; iv += 5) for (const ev of [0, 7, 32]) for (const n of nat) for (const k of keys) {
        if (k === 'hp' && base === 1) continue; // Shedinja special case handled the same way in the engine (1 HP)
        assert.equal(computeStat(base, iv, ev, 50, n, k), S.env.calculateStat(base, iv, ev, 50, n, k, true), `${k} base ${base} iv ${iv} ev ${ev} ${n}`);
    }
    const bad = S.env.calculateStat(100, 0, 0, 50, 'Hardy', 'spe', true) === S.env.calculateStat(100, 31, 0, 50, 'Hardy', 'spe', true);
    t.diagnostic('utils.js calculateStat treats a 0 IV as 31: ' + bad);
    assert.ok(computeStat(100, 0, 0, 50, 'Hardy', 'spe') < computeStat(100, 31, 0, 50, 'Hardy', 'spe'), 'engine honors 0 IV');
});

test('Expanding Force: single-target (no spread cut) outside Psychic Terrain; spread + boosted in Psychic Terrain (BattleCalc applies the spread cut in both cases)', () => {
    const mk = () => rig(battle([slot('Indeedee', { moves: ['Expanding Force'], ability: 'Psychic Surge', evs: { spa: 32 } }), slot('Shuckle', { moves: ['Swords Dance'] }), slot('Blissey', { moves: ['Tackle'] }), slot('Chansey', { moves: ['Tackle'] })],
        [slot('Snorlax', { moves: ['Tackle'] }), slot('Snorlax', { moves: ['Tackle'] }), slot('Blissey', { moves: ['Tackle'] }), slot('Chansey', { moves: ['Tackle'] })]), null, (n, l) => (/damage roll/.test(l) ? 9 : 0));
    const dealt = (bt, uid) => bt.log.filter((e) => e.kind === 'damage' && e.mon === uid && / lost \d+ HP/.test(e.text)).reduce((a, e) => a + e.amount, 0);
    let bt = mk(); const atk = bt.sides[0].active[0], d0 = bt.sides[1].active[0];
    const rec = S.data.move('Expanding Force');
    const solo = bt.bridge.damage(bt, atk, d0, rec, { crit: false, soloTarget: true }).rolls[9];
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0, T(0, 1)), mv(0, T(0, 1))]);
    assert.equal(dealt(bt, d0.uid), solo, 'no Psychic Terrain: one target, no spread reduction');
    bt = mk(); bt.field.terrain = 'psychic'; bt.field.terrainTurns = 5;
    const a2 = bt.sides[0].active[0], t0 = bt.sides[1].active[0], t1 = bt.sides[1].active[1];
    const spread = bt.bridge.damage(bt, a2, t0, rec, { crit: false, soloTarget: false }).rolls[9];
    turn(bt, [mv(0, T(1, 0)), mv(0)], [mv(0, T(0, 1)), mv(0, T(0, 1))]);
    assert.equal(dealt(bt, t0.uid), spread); assert.equal(dealt(bt, t1.uid), spread, 'both foes are hit in Psychic Terrain');
});
