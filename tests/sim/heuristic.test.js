'use strict';
/** Stage 3: Heuristic AI. HEUR_N = battles for the legality fuzz (default 1200); HEUR_WIN_N = battles for the strength check (default 200). */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const { legalBuildSlots, randomTeam } = require('./fuzz-lib.js');
const S = H.loadSim(); const AI = S.HeuristicAI; const slots = legalBuildSlots();
const N = parseInt(process.env.HEUR_N || '1200', 10), WIN_N = parseInt(process.env.HEUR_WIN_N || '200', 10);
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

function newBattle(seed, rules) {
    const r = new S.PRNG('team' + seed); const f = (n) => r.int(n);
    const a = randomTeam(slots, f, S), b = randomTeam(slots, f, S);
    return new S.Engine.Battle(S.env, S.data, { seed, rules: rules || {}, teams: [{ name: 'A', slots: a }, { name: 'B', slots: b }] });
}
/** Play a whole battle. who[i] = 'ai' | 'random'. `inspect(bt, side, choice)` runs after each AI decision. */
function play(seed, who, o) {
    o = o || {}; const bt = newBattle(seed, o.rules);
    const rb = new S.PRNG('bot' + seed), ra = new S.PRNG('ai' + seed);
    const seen = { preview: 0, move: 0, switch: 0 }; let guard = 0;
    while (!bt.ended) {
        if (++guard > 2000) throw new Error('stuck');
        const p = bt.pending;
        p.sides.forEach((si) => {
            let c;
            if (who[si] === 'ai') {
                const req = bt.getRequest(si); seen[req.type]++;
                c = o.wrap ? o.wrap(bt, si, (n) => ra.int(n)) : AI.choose(bt, si, (n) => ra.int(n));
                if (o.inspect) o.inspect(bt, si, c, req);
            } else c = S.RandomBot.chooseRandom(bt, si, (n) => rb.int(n));
            const r = bt.choose(si, c);
            assert.ok(r.ok, 'seed ' + seed + ' side ' + si + ' illegal: ' + r.error + ' ' + JSON.stringify(c));
        });
    }
    bt.seen = seen; return bt;
}

test('heuristic AI: exports choose() and answers all three request types', () => {
    assert.equal(typeof AI.choose, 'function');
    const seen = { preview: 0, move: 0, switch: 0 };
    for (let s = 1; s <= 30; s++) { const bt = play(s, ['ai', 'random']); Object.keys(seen).forEach((k) => { seen[k] += bt.seen[k]; }); }
    assert.ok(seen.preview >= 30 && seen.move > 100 && seen.switch > 0, JSON.stringify(seen));
    assert.equal(AI.choose(newBattle(1), 0, () => 0) !== null, true);
});

test(`heuristic AI: never illegal across ${N} seeded battles (both sides, tera on/off) and obeys its own rules`, { timeout: 30 * 60 * 1000 }, () => {
    const stat = { fakeOut: 0, protect: 0, mega: 0, tera: 0, helpingHand: 0, switches: 0, decisions: 0 };
    AI.debug = true; // a swallowed internal error would hide behind the legality net, so fail loudly here
    try {
        for (let i = 0; i < N; i++) {
            const seed = 5000 + i; const who = i % 10 === 9 ? ['ai', 'ai'] : i % 2 ? ['random', 'ai'] : ['ai', 'random'];
            play(seed, who, {
                rules: i % 3 === 0 ? { tera: true } : {},
                inspect(bt, si, c, req) {
                    if (req.type !== 'move') return;
                    c.forEach((d, k) => {
                        if (!d) return; stat.decisions++;
                        if (d.kind === 'switch') { stat.switches++; return; }
                        if (d.kind !== 'move') return;
                        const mon = bt.sides[si].active[k]; const mv = d.moveIndex >= 0 ? mon.moves[d.moveIndex] : null; if (!mv) return;
                        const info = bt.moveInfo(mv.rec); const name = norm(mv.name);
                        if (d.mega) stat.mega++; if (d.tera) stat.tera++;
                        if (info.eff.protection && info.eff.protection.scope !== 'team') { stat.protect++; const alt = req.active[k].moves.some((m) => { if (m.disabledReason) return false; const ii = bt.moveInfo(mon.moves[m.index].rec); return !(ii.eff.protection && ii.eff.protection.scope !== 'team') && !(ii.hand.firstTurnOnly && mon.moveActions > 0); });
                            assert.ok(!(mon.protectCount > 0 && alt), 'seed ' + seed + ': Protect twice in a row'); }
                        if (name === 'fakeout') {
                            stat.fakeOut++;
                            const alternative = req.active[k].moves.some((m) => {
                                if (m.disabledReason || m.index === d.moveIndex) return false;
                                const ii = bt.moveInfo(mon.moves[m.index].rec);
                                return !(ii.hand.firstTurnOnly || (ii.eff.protection && ii.eff.protection.firstTurnOnly));
                            });
                            assert.ok(mon.moveActions === 0 || !alternative, 'seed ' + seed + ': Fake Out chosen despite a usable alternative');
                        }
                        if (name === 'helpinghand') {
                            stat.helpingHand++; const pd = c[1 - k]; const pm = pd && pd.kind === 'move' ? bt.sides[si].active[1 - k].moves[pd.moveIndex] : null;
                            const forcedHere = !req.active[1 - k] || req.active[k].moves.filter((m) => !m.disabledReason).length < 2; // no partner / locked into it: nothing else to do
                            assert.ok(forcedHere || (pm && pm.rec.damage_class !== 'Status'), 'seed ' + seed + ': Helping Hand without an attacking partner');
                        }
                        if (mv.rec.damage_class !== 'Status' && !info.spread && info.target === 'normal' && d.target && d.target.side === si) {
                            const ally = bt.sides[si].active[d.target.slot];
                            // Mega Evolution happens before attacks, including allied attacks.
                            const allyReq = req.active[d.target.slot], allyChoice = c[d.target.slot];
                            const mega = allyChoice && allyChoice.mega && allyReq && allyReq.megaForme ? S.data.species(allyReq.megaForme) : null;
                            const ability = mega ? norm(Array.isArray(mega.Ability) ? mega.Ability[0] : mega.Ability) : bt.abilityKey(ally);
                            const type = bt.moveTypeOf(mon, mv.rec);
                            const absorbed = { Fire: ['flashfire', 'wellbakedbody'], Water: ['stormdrain', 'waterabsorb', 'dryskin', 'watercompaction', 'steamengine'], Electric: ['lightningrod', 'motordrive', 'voltabsorb'], Grass: ['sapsipper'], Dark: ['justified', 'rattled'], Ghost: ['rattled'], Bug: ['rattled'] };
                            const reactive = ['stamina', 'weakarmor', 'thermalexchange', 'angerpoint'].includes(ability);
                            const weaknessPolicy = norm(ally.item) === 'weaknesspolicy' && S.env.BC.getTypeModifier(type, bt.typesOf(ally)) > 1;
                            assert.ok((absorbed[type] || []).includes(ability) || reactive || weaknessPolicy || norm(mv.name) === 'beatup' || norm(mv.name) === 'pollenpuff', 'seed ' + seed + ': ' + mon.name + ' used ' + mv.name + ' (' + type + ') on ally ' + ally.name + ' (' + ability + ', ' + ally.item + ')');
                        }
                    });
                }
            });
        }
    } finally { AI.debug = false; }
    console.log('# heuristic fuzz: ' + JSON.stringify(stat));
    assert.ok(stat.decisions > N * 3, 'AI made decisions'); assert.ok(stat.protect > 0 && stat.fakeOut > 0, 'support moves are being used: ' + JSON.stringify(stat));
});

test(`heuristic AI: beats the random bot clearly (${WIN_N} battles, sides alternate)`, { timeout: 30 * 60 * 1000 }, () => {
    let wins = 0, losses = 0;
    for (let i = 0; i < WIN_N; i++) {
        const aiSide = i % 2; const bt = play(9000 + i, aiSide === 0 ? ['ai', 'random'] : ['random', 'ai']);
        if (bt.winner === aiSide) wins++; else if (bt.winner !== 'tie') losses++;
    }
    console.log('# heuristic vs random: ' + wins + '-' + losses + ' of ' + WIN_N);
    assert.ok(wins / WIN_N >= 0.8, 'win rate ' + (wins / WIN_N).toFixed(3));
    assert.ok(wins > losses * 4);
});

test('heuristic AI: deterministic - same seed gives an identical battle, different seeds differ', () => {
    const run = (seed) => { const bt = play(seed, ['ai', 'ai']); return JSON.stringify({ h: bt.choiceHistory, w: bt.winner, t: bt.turn }); };
    for (const seed of [3, 77, 4242]) assert.equal(run(seed), run(seed));
    assert.notEqual(run(3), run(4));
});

test('heuristic AI: never reads hidden opponent data (team data, moves, stats, spread, unrevealed ability/item)', { timeout: 10 * 60 * 1000 }, () => {
    const HIDDEN = ['moves', 'stats', 'evs', 'ivs', 'nature', 'ability', 'baseAbility', 'item', 'baseRec', 'gender'];
    const violations = [];
    function taint(bt, foeSide) {
        const undo = [];
        bt.sides[foeSide].team.forEach((m) => HIDDEN.forEach((k) => {
            const own = Object.getOwnPropertyDescriptor(m, k); if (!own) return;
            Object.defineProperty(m, k, { configurable: true, get() { violations.push(m.name + '.' + k); throw new Error('AI read hidden opponent field ' + k); }, set() { throw new Error('AI wrote hidden field'); } });
            undo.push(() => Object.defineProperty(m, k, own));
        }));
        return () => undo.forEach((f) => f());
    }
    function guarded(bt, si, rand) {
        const orig = bt.getRequest; let release = null;
        // the engine builds the request (it legitimately knows everything); the taint covers only what the AI does with it afterwards
        bt.getRequest = function (s) { const r = orig.call(bt, s); if (!release) release = taint(bt, 1 - si); return r; };
        try { return AI.choose(bt, si, rand); } finally { delete bt.getRequest; if (release) release(); }
    }
    // negative control: the taint really throws on a direct read
    const probe = newBattle(1); const rel = taint(probe, 1); assert.throws(() => probe.sides[1].team[0].moves); assert.throws(() => probe.sides[1].team[0].ability); rel(); violations.length = 0;
    AI.debug = true;
    try { for (let i = 0; i < 60; i++) play(7000 + i, i % 2 ? ['random', 'ai'] : ['ai', 'random'], { wrap: guarded, rules: i % 3 === 0 ? { tera: true } : {} }); }
    finally { AI.debug = false; }
    assert.deepEqual(violations, []);
});

test('heuristic AI: result does not depend on the opponent\'s unrevealed sets (moves/spread/item/ability swapped)', () => {
    // Same visible situation, different hidden sets -> same decision on turn 1 (nothing has been revealed yet).
    const decide = (variant) => {
        const a = [H.slot('Garchomp', { moves: ['Fake Out', 'Tackle', 'Protect', 'Splash'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }), H.slot('Snorlax', { moves: ['Tackle', 'Protect', 'Splash', 'Swords Dance'] }), ...H.filler()];
        const foeMoves = variant ? ['Tackle', 'Splash', 'Protect', 'Swords Dance'] : ['Splash', 'Swords Dance', 'Tackle', 'Protect'];
        const b = [H.tank('Blastoise', foeMoves, variant ? { item: 'Leftovers', nature: 'Bold' } : { item: '', evs: { hp: 2, spe: 32, spa: 32 } }), H.tank('Venusaur', foeMoves), ...H.filler()];
        const bt = H.battle(a, b, { seed: 5 }); return JSON.stringify(AI.choose(bt, 0, () => 0));
    };
    assert.equal(decide(true), decide(false));
});

test('heuristic AI: Fake Out on the first turn only', () => {
    const a = [H.slot('Garchomp', { moves: ['Fake Out', 'Tackle', 'Protect', 'Splash'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }), H.tank('Snorlax', ['Tackle', 'Splash', 'Protect', 'Swords Dance']), ...H.filler()];
    const b = [H.tank('Blastoise', ['Tackle', 'Splash']), H.tank('Venusaur', ['Tackle', 'Splash']), ...H.filler()];
    const bt = H.rig(H.battle(a, b));
    const c1 = AI.choose(bt, 0, () => 0); assert.equal(bt.sides[0].active[0].moves[c1[0].moveIndex].name, 'Fake Out'); assert.equal(c1[0].target.side, 1);
    H.turn(bt, c1, [H.mv(0, H.T(0, 0)), H.mv(0, H.T(0, 1))]);
    const c2 = AI.choose(bt, 0, () => 0); assert.notEqual(bt.sides[0].active[0].moves[c2[0].moveIndex].name, 'Fake Out');

    const flinched = H.rig(H.battle(a, b));
    flinched.sides[0].active[0].volatiles.flinch = true;
    H.turn(flinched, [H.mv(0, H.T(1, 0)), H.mv(0, H.T(1, 0))], [H.mv(0, H.T(0, 0)), H.mv(0, H.T(0, 1))]);
    assert.equal(flinched.sides[0].active[0].moveActions, 0);
    const c3 = AI.choose(flinched, 0, () => 0);
    assert.notEqual(flinched.sides[0].active[0].moves[c3[0].moveIndex].name, 'Fake Out');
});

test('heuristic AI: Protect is never used twice in a row by the same Pokemon', () => {
    const a = [H.tank('Snorlax', ['Protect', 'Splash', 'Tackle', 'Swords Dance']), H.tank('Blastoise', ['Protect', 'Splash', 'Tackle', 'Swords Dance']), ...H.filler()];
    const b = [H.slot('Garchomp', { moves: ['Tackle', 'Splash'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }), H.slot('Garchomp', { moves: ['Tackle', 'Splash'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }), ...H.filler()];
    const bt = H.rig(H.battle(a, b)); const last = [null, null];
    for (let t = 0; t < 6 && !bt.ended; t++) {
        if ([0, 1].some((si) => { const r = bt.getRequest(si); return !r || r.type !== 'move'; })) { // a faint: only replacements are due
            [0, 1].forEach((si) => { if (bt.getRequest(si)) assert.ok(bt.choose(si, AI.choose(bt, si, () => 0)).ok); });
            continue;
        }
        const c = AI.choose(bt, 0, () => 0);
        c.forEach((d, k) => { if (!d || d.kind !== 'move') { last[k] = null; return; } const p = /protect/i.test(bt.sides[0].active[k].moves[d.moveIndex].name); assert.ok(!(p && last[k]), 'Protect twice, turn ' + t); last[k] = p; });
        H.turn(bt, c, [H.mv(0, H.T(0, 0)), H.mv(0, H.T(0, 1))]);
    }
});

test('heuristic AI: Tailwind when it flips the Speed order, Trick Room when the team is slower', () => {
    const fastFoes = () => [H.slot('Garchomp', { moves: ['Tackle', 'Splash'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }), H.slot('Garchomp', { moves: ['Tackle', 'Splash'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }), ...H.filler()];
    const tw = H.battle([H.tank('Venusaur', ['Tailwind', 'Tackle', 'Splash', 'Protect']), H.tank('Blastoise', ['Tackle', 'Splash', 'Protect', 'Swords Dance']), ...H.filler()], fastFoes());
    const c = AI.choose(tw, 0, () => 0); assert.equal(tw.sides[0].active[0].moves[c[0].moveIndex].name, 'Tailwind');
    const tr = H.battle([H.tank('Snorlax', ['Trick Room', 'Tackle', 'Splash', 'Protect']), H.tank('Snorlax', ['Tackle', 'Splash', 'Protect', 'Swords Dance']), ...H.filler()], fastFoes());
    const d = AI.choose(tr, 0, () => 0); assert.equal(tr.sides[0].active[0].moves[d[0].moveIndex].name, 'Trick Room');
});

test('heuristic AI: uses Mega Evolution when available', (t) => {
    let pair = null; S.data.megaStones.forEach((e) => { if (pair) return; const base = S.data.baseNameOfForme(e.formes[0]); if (S.data.species(base)) pair = { sp: base, item: e.stone }; });
    if (!pair) return t.skip('no mega stone in data');
    const a = [H.slot(pair.sp, { item: pair.item, moves: ['Tackle', 'Splash', 'Protect', 'Swords Dance'] }), H.tank('Snorlax', ['Tackle', 'Splash']), ...H.filler()];
    const b = [H.tank('Blastoise', ['Tackle', 'Splash']), H.tank('Venusaur', ['Tackle', 'Splash']), ...H.filler()];
    const bt = H.battle(a, b); const req = bt.getRequest(0); if (!req.active[0].canMega) return t.skip('stone not usable in this ruleset');
    const c = AI.choose(bt, 0, () => 0); assert.equal(c[0].mega, true);
});

test('heuristic AI: Protects a threatened asset for a partner KO and respects special ability damage rules', () => {
    const own = [
        H.slot('Blastoise', { moves: ['Protect', 'Surf', 'Ice Beam', 'Tackle'] }),
        H.slot('Garchomp', { moves: ['Earthquake', 'Dragon Claw', 'Protect', 'Swords Dance'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }),
        H.slot('Snorlax', { moves: ['Tackle', 'Splash'] }), H.slot('Blissey', { moves: ['Tackle', 'Splash'] })
    ];
    const foe = [
        H.slot('Garchomp', { moves: ['Earthquake', 'Dragon Claw', 'Protect', 'Swords Dance'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }),
        H.slot('Blastoise', { moves: ['Surf', 'Ice Beam', 'Protect', 'Tackle'] }),
        H.slot('Snorlax', { moves: ['Tackle', 'Splash'] }), H.slot('Blissey', { moves: ['Tackle', 'Splash'] })
    ];
    const bt = H.battle(own, foe, { rules: { bring: 2 } });
    bt.sides[0].active[0].hp = 30; bt.sides[1].active[0].hp = 35;
    const choice = AI.choose(bt, 0, () => 0);
    assert.equal(bt.sides[0].active[0].moves[choice[0].moveIndex].name, 'Protect');
    const attacker = bt.sides[0].active[1], move = attacker.moves[choice[1].moveIndex];
    assert.ok(['Dragon Claw', 'Earthquake'].includes(move.name));
    if (move.name === 'Dragon Claw') assert.equal(choice[1].target.slot, 0);
    else {
        // The partner's Protect also makes the spread attack safe.
        const rolls = bt.bridge.damage(bt, attacker, bt.sides[1].active[0], move.rec, { crit: false, soloTarget: false }).rolls;
        assert.ok(rolls.every((damage) => damage >= bt.sides[1].active[0].hp));
    }

    const wonderGuard = H.battle([
        H.slot('Garchomp', { moves: ['Tackle', 'Fire Fang'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }),
        H.tank('Blastoise', ['Splash']), ...H.filler()
    ], [
        H.slot('Shedinja', { ability: 'Wonder Guard', moves: ['Shadow Sneak', 'Will-O-Wisp'] }),
        H.tank('Blissey', ['Splash']), ...H.filler()
    ], { rules: { bring: 2 } });
    const wgChoice = AI.choose(wonderGuard, 0, () => 0);
    assert.equal(wonderGuard.sides[0].active[0].moves[wgChoice[0].moveIndex].name, 'Fire Fang');
    assert.equal(wgChoice[0].target.slot, 0);

    const dragonize = H.battle([
        H.slot('Garchomp', { ability: 'Dragonize', moves: ['Body Slam', 'Dragon Claw', 'Protect', 'Swords Dance'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }),
        H.tank('Snorlax', ['Tackle', 'Splash']), ...H.filler()
    ], [
        H.tank('Dragonite', ['Tackle', 'Splash']), H.tank('Blissey', ['Tackle', 'Splash']), ...H.filler()
    ]);
    const dragonizeChoice = AI.choose(dragonize, 0, () => 0);
    assert.equal(dragonize.sides[0].active[0].moves[dragonizeChoice[0].moveIndex].name, 'Body Slam');
    assert.equal(dragonizeChoice[0].target.slot, 0);

    const megaSolChoice = (ability) => {
        const battle = H.battle([
            H.slot('Blastoise', { ability, moves: ['Fire Blast', 'Hydro Pump', 'Tackle', 'Splash'], nature: 'Modest', evs: { spa: 32, spe: 32, hp: 2 } }),
            H.tank('Snorlax', ['Tackle', 'Protect', 'Splash', 'Swords Dance']), ...H.filler()
        ], [
            H.tank('Blissey', ['Tackle', 'Splash']), H.tank('Snorlax', ['Tackle', 'Splash']), ...H.filler()
        ]);
        return battle.sides[0].active[0].moves[AI.choose(battle, 0, () => 0)[0].moveIndex].name;
    };
    assert.equal(megaSolChoice('Mega Sol'), 'Fire Blast');
    assert.equal(megaSolChoice(''), 'Hydro Pump');
});

test('heuristic AI: avoids Commander while Tatsugiri is invulnerable; only scores it after a faster guaranteed Dondozo KO', () => {
    const own = [
        H.slot('Blastoise', { moves: ['Hydro Pump', 'Protect', 'Surf', 'Ice Beam'], nature: 'Modest', evs: { spa: 32, hp: 32 } }),
        H.slot('Garchomp', { moves: ['Earthquake', 'Dragon Claw', 'Protect', 'Swords Dance'], nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }),
        H.slot('Snorlax', { moves: ['Tackle', 'Splash'] }), H.slot('Blissey', { moves: ['Tackle', 'Splash'] })
    ];
    const foe = [
        H.slot('Dondozo', { ability: 'Unaware', moves: ['Tackle', 'Protect', 'Order Up', 'Wave Crash'] }),
        H.slot('Tatsugiri', { ability: 'Commander', moves: ['Muddy Water', 'Protect'] }),
        H.slot('Snorlax', { moves: ['Tackle', 'Splash'] }), H.slot('Blissey', { moves: ['Tackle', 'Splash'] })
    ];
    const battleAt = (dondozoHp, slowAlly) => {
        const bt = H.battle(own, foe, { rules: { bring: 2 } });
        const dondozo = bt.sides[1].active[0];
        dondozo.hp = Math.round(dondozo.maxHp * dondozoHp);
        if (slowAlly) bt.sides[0].active[1].stats.spe = 1;
        return bt;
    };
    const fullHp = battleAt(1, false);
    const commanderSlot = fullHp.sides[1].active[1].slot;
    const choice = AI.choose(fullHp, 0, () => 0);
    assert.ok(choice.every((d) => !d || !d.target || d.target.side !== 1 || d.target.slot !== commanderSlot));

    const koSetup = (bt) => AI.moveScores(bt, 0, () => 0)
        .filter((entry) => entry.cs.some((c) => c.slot === 0 && c.target && c.target.side === 1 && c.target.slot === commanderSlot) &&
            entry.cs.some((c) => c.slot === 1 && c.target && c.target.side === 1 && c.target.slot === 0 &&
                bt.sides[0].active[1].moves[c.moveIndex].name === 'Dragon Claw'))
        .sort((a, b) => b.v - a.v)[0];
    const fast = koSetup(battleAt(0.12, false));
    const slow = koSetup(battleAt(0.12, true));
    assert.ok(fast && slow);
    assert.ok(fast.v > slow.v + 20, 'Commander target should only gain value when the faster partner can remove Dondozo');
});

test('heuristic AI: team preview picks `bring` distinct Pokemon with a sensible lead pair, and does not need the opponent team', () => {
    const bt = H.battle([H.slot('Garchomp', { moves: ['Tackle'] }), H.slot('Snorlax', { moves: ['Tackle'] }), H.slot('Blastoise', { moves: ['Tackle'] }), H.slot('Venusaur', { moves: ['Tackle'] }), H.slot('Blissey', { moves: ['Tackle'] }), H.slot('Chansey', { moves: ['Tackle'] })], [H.slot('Garchomp', { moves: ['Tackle'] })], { preview: false });
    const req = bt.getRequest(0); const pick = AI.choose(bt, 0, () => 0);
    assert.equal(pick.length, req.bring); assert.equal(new Set(pick).size, pick.length); assert.ok(pick.every((i) => i >= 0 && i < 6));
    assert.ok(bt.choose(0, pick).ok);
});
