/**
 * Heuristic AI (stage 3). Answers every request type the engine can ask (team preview, move, forced switch) and never
 * returns an illegal choice. Pure logic, deterministic for a given battle + rand stream. UMD: Node + window.Sim.HeuristicAI.
 *
 * Public API: Sim.HeuristicAI = { choose(battle, side, rand) }   (rand(n) -> integer in [0,n); same contract as RandomBot)
 *
 * HIDDEN INFORMATION. The AI plays like a player at the table: for its OWN side it reads everything (it knows its own sets);
 * for the OPPONENT it reads only what a player can see:
 *   species, typing, health-bar ratio (hp/maxHp, never an absolute number), status, stat stages, Mega/Tera state, side conditions,
 *   field state, and moves / abilities / items that were revealed in the battle log.
 * It never reads the opponent's team array, moves, stats, EVs/IVs, nature, unrevealed ability or item. Everything else is PREDICTED:
 * every opposing Pokemon is modelled as a stand-in built from its species' base stats with a typical spread, and its likely
 * attacks are guessed from its typing (STAB), its revealed moves and its species' public move pool. Damage always goes through
 * the same BattleCalc bridge the engine uses (battle.bridge.damage), against those stand-ins. tests/sim/heuristic.test.js
 * proves the rule by running the AI while every hidden opponent field throws on access.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.HeuristicAI = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const KEEP = 110, DANGER = 0.35; // weights for preserving my own Pokemon and for targeting cleaners
    const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const STATE = new WeakMap(); // battle -> knowledge gathered from the public log
    const GENERIC = new WeakMap(); // data -> generic attack lookup
    const ALL_TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
    const NATURE_FOR = { atk: 'Adamant', spa: 'Modest' };
    const IMMUNITY_ABILITIES = { Ground: ['levitate', 'eartheater'], Fire: ['flashfire', 'wellbakedbody'], Water: ['waterabsorb', 'stormdrain', 'dryskin'], Electric: ['voltabsorb', 'lightningrod', 'motordrive'], Grass: ['sapsipper'] };
    const WEATHER_SETTERS = new Set(['drought', 'drizzle', 'sandstream', 'snowwarning', 'orichalcumpulse', 'desolateland', 'primordialsea']);

    // ================================================================== knowledge from the public log
    function knowledge(battle, me) {
        let K = STATE.get(battle);
        if (!K) { K = { cursor: 0, names: new Map(), foes: new Map() }; STATE.set(battle, K); }
        const log = battle.log; const data = battle.data;
        for (; K.cursor < log.length; K.cursor++) {
            const e = log[K.cursor];
            if (e.kind === 'rng') continue;
            if (e.kind === 'switch' && e.mon) { const m = /(?:sent out|sent in) (.+?)! \(/.exec(e.text); if (m) K.names.set(e.mon, m[1]); continue; }
            if (e.kind === 'move' && e.mon && e.move) {
                if (String(e.mon).split(':')[0] !== String(me)) { const f = foeInfo(K, e.mon); f.moves.add(e.move); f.lastMove = e.move; f.lastTurn = e.turn; }
                continue;
            }
            if (e.kind === 'ability' || e.kind === 'item') {
                const hit = [...K.names].filter(([, n]) => e.text.includes(n));
                if (hit.length !== 1 || String(hit[0][0]).split(':')[0] === String(me)) continue;
                const list = e.kind === 'ability' ? data.abilities : data.items; let best = null;
                list.forEach((x) => { if (x.name && e.text.includes(x.name) && (!best || x.name.length > best.length)) best = x.name; });
                if (best) foeInfo(K, hit[0][0])[e.kind] = best;
            }
        }
        return K;
    }
    function foeInfo(K, uid) { let f = K.foes.get(uid); if (!f) { f = { moves: new Set(), lastMove: null, lastTurn: -1, ability: null, item: null }; K.foes.set(uid, f); } return f; }

    // ================================================================== context (public view + stand-ins)
    function genericAttack(data, type, cat) {
        let g = GENERIC.get(data); if (!g) { g = new Map(); GENERIC.set(data, g); }
        const key = type + '|' + cat; if (g.has(key)) return g.get(key);
        let best = null; const score = (m) => (m.accuracy == null ? 100 : m.accuracy) * 1000 + (m.power || 0);
        data.uniqueMoves.forEach((m) => {
            if (m.type !== type || m.damage_class !== cat || !(m.power >= 70 && m.power <= 100) || (m.tags || []).some((t) => /All /.test(t))) return;
            const plain = /^Inflicts regular damage with no additional effect\.?$/.test(m.short_descripton || '');
            const s = score(m) + (plain ? 1e6 : 0);
            if (!best || s > best.s) best = { s, m };
        });
        const r = best ? best.m : null; g.set(key, r); return r;
    }

    function makeCtx(battle, me, rand) {
        const K = knowledge(battle, me); const foeSide = 1 - me; const real = battle.sides[foeSide];
        const ctx = { battle, me, foeSide, rand, K, data: battle.data, BC: battle.bridge.BC, cache: new Map() };
        const fainted = battle.faintedCount(foeSide);
        const realFoes = real.active.filter((m) => m && !m.fainted);
        ctx.foes = realFoes.map((m) => ({ real: m, def: null, atk: null, uid: m.uid, slot: m.slot, kn: foeInfo(K, m.uid) }));
        const fake = { idx: foeSide, name: real.name, team: [], bring: Array.from({ length: fainted }, () => ({ fainted: true, slot: null })), active: [null, null], cond: real.cond, megaUsed: real.megaUsed, teraUsed: real.teraUsed };
        const pb = Object.create(battle);
        pb.sides = me === 0 ? [battle.sides[0], fake] : [fake, battle.sides[1]];
        ctx.pb = pb;
        ctx.foes.forEach((f) => { f.def = standIn(ctx, f, 'def'); f.atk = standIn(ctx, f, 'atk'); fake.active[f.slot] = f.atk; });
        ctx.reserve = Math.max(0, battle.rules.bring - fainted - realFoes.length);
        return ctx;
    }

    /** A stand-in for an opposing Pokemon built only from public information + typical-spread assumptions. */
    function standIn(ctx, f, variant) {
        const b = ctx.battle, m = f.real, sp = m.speciesRec; // species and form are visible on the field
        const offKey = sp.Attack >= sp['Sp.Atk'] ? 'atk' : 'spa';
        let evs, nature = 'Hardy';
        if (variant === 'def') evs = { hp: 22, def: 22, spd: 22 };
        else { const spe = sp.Speed >= 75 ? 32 : sp.Speed >= 50 ? 16 : 0; evs = { [offKey]: 32, spe, hp: 66 - 32 - spe }; nature = NATURE_FOR[offKey]; }
        const s = b._makeMon({ species: sp.Name, ability: '', item: '', level: m.level, nature, evs, moves: [] }, m.side, m.teamIdx);
        s.uid = m.uid; s.slot = m.slot; s.side = m.side; s.name = m.name; s.speciesRec = sp; s.mega = m.mega;
        s.ability = f.kn.ability || ''; s.baseAbility = s.ability; s.item = f.kn.item || '';
        s.types = b.typesOf(m).slice(); s.terastallized = m.terastallized; s.teraType = m.terastallized ? m.teraType : null;
        s.status = m.status; s.boosts = Object.assign({}, m.boosts); s.enteredTurn = m.enteredTurn; s.moveActions = m.moveActions; s.activeTurns = m.activeTurns;
        s.hp = Math.max(1, Math.round(s.maxHp * (m.hp / m.maxHp))); // only the health-bar ratio is taken from the real Pokemon
        return s;
    }

    // ================================================================== small helpers
    const eff = (ctx, type, types) => { const v = ctx.BC.getTypeModifier(type, types); return v == null ? 1 : v; };
    const info = (ctx, rec) => ctx.battle.moveInfo(rec);
    const accOf = (rec) => (rec.accuracy == null || rec.accuracy > 100 ? 1 : rec.accuracy / 100);
    const frac = (x) => (Array.isArray(x) ? x[0] / x[1] : typeof x === 'number' ? x : 0);
    const hpFrac = (m) => m.hp / m.maxHp;
    const isDamaging = (rec) => rec.damage_class !== 'Status' && rec.power != null;
    const priorityOf = (rec) => rec.priority || 0;
    const speedOf = (ctx, m) => ctx.pb.effectiveSpeed(m);
    /** Does speed a beat speed b (Trick Room reverses; ties count half)? */
    function outspeeds(ctx, sa, sb) { if (sa === sb) return 0.5; const tr = !!ctx.battle.field.trickRoom; return (tr ? sa < sb : sa > sb) ? 1 : 0; }
    function actsBefore(ctx, u, rec, foe) {
        const pu = priorityOf(rec); if (pu > 0) return 1; if (pu < 0) return 0;
        return outspeeds(ctx, speedOf(ctx, u), speedOf(ctx, foe.atk));
    }
    function poolHas(sp, keys) { const set = sp._poolKeys || (sp._poolKeys = new Set((sp.Moves || []).map(norm))); return keys.some((k) => set.has(k)); }

    function calc(ctx, att, def, rec, solo) {
        const key = att.uid + '|' + def.uid + '|' + rec.name + '|' + (solo ? 1 : 0) + '|' + att.hp + '|' + def.hp + '|' + (def.slot == null ? 'b' : 'a');
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        let out = null;
        try {
            const r = ctx.pb.bridge.damage(ctx.pb, att, def, rec, { crit: false, soloTarget: !!solo });
            if (r && r.rolls && r.rolls.length && Math.max(...r.rolls) > 0) {
                const rolls = r.rolls; const hp = Math.max(1, def.hp);
                const mean = rolls.reduce((a, b) => a + b, 0) / rolls.length;
                out = { mean: mean / hp, min: Math.min(...rolls) / hp, max: Math.max(...rolls) / hp, ko: rolls.filter((x) => x >= hp).length / rolls.length };
            }
        } catch (e) { out = null; }
        ctx.cache.set(key, out); return out;
    }
    /** Chance an unrevealed ability of this foe species makes the move useless (Levitate vs Ground, Flash Fire vs Fire...). */
    function abilityImmunity(f, type) {
        if (f.kn.ability) return IMMUNITY_ABILITIES[type] && IMMUNITY_ABILITIES[type].includes(norm(f.kn.ability)) ? 1 : 0;
        const list = (Array.isArray(f.real.speciesRec.Ability) ? f.real.speciesRec.Ability : [f.real.speciesRec.Ability]).filter(Boolean);
        const bad = IMMUNITY_ABILITIES[type]; if (!bad || !list.length) return 0;
        return list.filter((a) => bad.includes(norm(a))).length / list.length;
    }
    function pProtect(ctx, f) {
        const k = f.kn; const prot = (n) => { const r = ctx.data.move(n); return !!r && !!info(ctx, r).eff.protection; };
        if (k.lastMove && prot(k.lastMove)) return 0.04;
        if ([...k.moves].some(prot)) return 0.3;
        return poolHas(f.real.speciesRec, ['protect', 'detect', 'kingsshield', 'spikyshield', 'banefulbunker']) ? 0.18 : 0;
    }
    const hasRevealed = (f, keys) => [...f.kn.moves].some((m) => keys.includes(norm(m)));

    /** Best predicted attack of foe f against my Pokemon d: { frac, ko } (fractions of d's current HP). */
    function threat(ctx, f, d) {
        const key = 'thr|' + f.uid + '|' + d.uid + '|' + d.hp; if (ctx.cache.has(key)) return ctx.cache.get(key);
        const recs = []; [...f.kn.moves].forEach((n) => { const r = ctx.data.move(n); if (r && isDamaging(r)) recs.push({ r, w: 1 }); });
        const sp = f.real.speciesRec; const cat = sp.Attack >= sp['Sp.Atk'] ? 'Physical' : 'Special';
        const other = cat === 'Physical' ? 'Special' : 'Physical'; const close = Math.min(sp.Attack, sp['Sp.Atk']) >= 0.85 * Math.max(sp.Attack, sp['Sp.Atk']);
        if (recs.length < 4) ctx.battle.typesOf(f.real).forEach((t) => {
            [cat].concat(close ? [other] : []).forEach((c) => { const g = genericAttack(ctx.data, t, c); if (g) recs.push({ r: g, w: 0.9 }); });
        });
        let best = { frac: 0, ko: 0 };
        recs.forEach(({ r, w }) => {
            const c = calc(ctx, f.atk, d, r, false); if (!c) return;
            const imm = 1 - abilityImmunity(f, ctx.pb.moveTypeOf(f.atk, r));
            const v = c.mean * accOf(r) * w * imm; if (v > best.frac) best = { frac: v, ko: c.ko * accOf(r) * w * imm };
        });
        ctx.cache.set(key, best); return best;
    }

    // ================================================================== slot analysis
    function analyseMine(ctx, mine) {
        const n = mine.length;
        mine.forEach((u) => {
            u.inc = 0; u.pKill = 0; u.thr = {};
            let live = 1;
            ctx.foes.forEach((f) => {
                const t = threat(ctx, f, u.mon); u.thr[f.uid] = t;
                const aim = n > 1 ? 0.5 : 0.85; u.inc += aim * t.frac;
                if (outspeeds(ctx, speedOf(ctx, f.atk), speedOf(ctx, u.mon)) >= 0.5) live *= 1 - aim * Math.min(1, t.ko) * 0.9;
            });
            u.pKill = 1 - live;
            u.pFake = ctx.foes.reduce((s, f) => s + (f.real.moveActions === 0 && (hasRevealed(f, ['fakeout']) || (!f.kn.moves.size && poolHas(f.real.speciesRec, ['fakeout']))) ? 0.35 : 0), 0);
        });
    }
    const surv = (u, rec) => (rec && priorityOf(rec) > 3 ? 1 : (1 - u.pKill) * (1 - Math.min(0.6, u.pFake)));

    function foeShare(ctx, mine) {
        const tot = ctx.foes.map((f) => mine.reduce((s, u) => s + u.thr[f.uid].frac, 0)); const sum = tot.reduce((a, b) => a + b, 0) || 1;
        ctx.foes.forEach((f, i) => { f.share = tot[i] / sum; f.threatTotal = tot[i]; });
    }

    /** How much a Pokemon is still worth: the damage it can do to the foes now on the field (0.5 .. 1.5). */
    function worth(ctx, mon) {
        let sum = 0;
        ctx.foes.forEach((f) => { let off = 0; mon.moves.forEach((mv) => { if (!isDamaging(mv.rec)) return; const c = calc(ctx, mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(mv.rec)); }); sum += Math.min(1, off); });
        return 0.5 + sum / Math.max(1, ctx.foes.length);
    }
    /** A foe that can remove many of my remaining Pokemon (or has boosted) is a cleaner and should be dealt with first. */
    function dangerOf(ctx) {
        const alive = ctx.battle.sides[ctx.me].team.filter((m) => !m.fainted && ctx.battle.sides[ctx.me].bring.includes(m));
        ctx.foes.forEach((f) => {
            const hit = alive.filter((m) => threat(ctx, f, m).frac >= 0.6).length / Math.max(1, alive.length);
            const boosts = ['atk', 'spa', 'spe'].reduce((x, k) => x + Math.max(0, f.real.boosts[k] || 0), 0);
            f.danger = 1 + DANGER * hit + 0.12 * Math.min(4, boosts);
        });
    }

    // ================================================================== candidate generation
    function moveCandidates(ctx, mine, u) {
        const a = u.req, out = []; const b = ctx.battle; const mon = u.mon; const ally = mine.find((x) => x !== u);
        const allyReal = ally ? ally.mon : null;
        const push = (c) => { c.u = u; out.push(c); };
        const moves = a.moves.filter((m) => !m.disabledReason);
        if (!moves.length && a.struggle) { push({ kind: 'move', moveIndex: -1, target: null, self: -20, hits: [], tag: 'struggle' }); }
        moves.forEach((mq) => {
            const mv = mon.moves[mq.index]; const rec = mv.rec; const inf = info(ctx, rec); const key = inf.key;
            if (inf.hand.noop) { push({ kind: 'move', moveIndex: mq.index, target: mq.needsTarget ? mq.targets[0] || null : null, self: -30, hits: [], tag: 'noop' }); return; }
            if ((inf.hand.firstTurnOnly || (inf.eff.protection && inf.eff.protection.firstTurnOnly)) && mon.moveActions > 0) return; // would fail
            if (!inf.described && inf.isStatus) return; // engine would log "unimplemented" and fail
            const targets = mq.needsTarget ? mq.targets : [null];
            if (isDamaging(rec) && !inf.eff.fixedDamage || (inf.eff.fixedDamage && !inf.isStatus)) {
                damagingCandidates(ctx, mine, u, mq, rec, inf, targets, allyReal, push);
            } else statusCandidates(ctx, mine, u, mq, rec, inf, targets, allyReal, push);
        });
        return out;
    }

    function damagingCandidates(ctx, mine, u, mq, rec, inf, targets, allyReal, push) {
        const mon = u.mon; const spread = inf.spread; const type = ctx.pb.moveTypeOf(mon, rec); const acc = accOf(rec);
        const prio = priorityOf(rec); const live = ctx.foes;
        const mults = (() => { let m = 1; const d = rec.short_descripton || '';
            if (/recharge|cannot move on the next turn|can't move on the next turn/i.test(d)) m *= 0.55;
            if (inf.eff.charge) m *= 0.6; if (/rampage|for two to three turns|2-3 turns/i.test(d)) m *= 0.85; return m; })();
        let selfPart = 0;
        if (inf.hand.selfDestruct) selfPart -= hpFrac(mon) < 0.35 ? 5 : hpFrac(mon) * 70;
        const sec = (f, c, acc2) => { // secondary effects, in score points
            let s = 0; const e = inf.eff;
            if (inf.key === 'fakeout') s += 8 + 70 * Math.min(1, f.threatTotal || 0.4); // the flinch denies the target's whole turn
            (e.statChanges || []).forEach((g) => { const ch = (g.chance == null ? 100 : g.chance) / 100;
                if (g.target === 'target' && g.stages < 0) s += debuffValue(ctx, mon, f, g) * ch;
                if (g.target === 'user') s += (g.stages < 0 ? 2.5 : 3) * g.stages * ch; });
            (e.status || []).forEach((g) => { if (g.target !== 'user') s += statusValue(ctx, f, g.status, rec) * ((g.chance == null ? 100 : g.chance) / 100) * 0.6; });
            if (typeof e.flinch === 'number' && actsBefore(ctx, mon, rec, f) >= 1) s += 12 * e.flinch / 100;
            if (e.drain && c) s += c.mean * 100 * frac(e.drain) * 0.5;
            if (e.recoil && e.recoil.of !== 'max_hp' && c) s -= c.mean * 100 * frac(e.recoil.fraction || [1, 4]) * 0.6;
            return s * acc2;
        };
        const hitOn = (f, solo) => {
            const c = calc(ctx, mon, f.def, rec, solo); const im = 1 - abilityImmunity(f, type);
            if (!c || im <= 0) return { f, mean: 0, min: 0, max: 0, ko: 0, p: 0, sec: 0 };
            const p = acc * surv(u, rec) * (1 - pProtect(ctx, f)) * im * mults * redirectMod(ctx, f, spread);
            return { f, mean: c.mean, min: c.min * im, max: c.max * im, ko: c.ko, p, sec: sec(f, c, p) };
        };
        const finish = (hits, target, extra) => {
            const exp = hits.reduce((s, h) => s + h.mean * h.p, 0);
            let selfP = selfPart + hits.reduce((s, h) => s + h.sec, 0) + (extra || 0);
            if (inf.eff.forceSwitch && inf.eff.forceSwitch.target === 'user') selfP += u.inc > 0.6 ? 14 : 4;
            if (!hits.length || hits.every((h) => h.p === 0)) selfP -= 25; // blocked / immune everywhere
            push({ kind: 'move', moveIndex: mq.index, target, self: selfP, hits, tag: 'attack', exp, prio, rec });
        };
        if (spread || inf.target === 'allAdjacent') {
            const solo = live.length < 2;
            const hits = live.map((f) => hitOn(f, solo)); let ff = 0;
            if (inf.target === 'allAdjacent' && allyReal) { const c = calc(ctx, mon, allyReal, rec, false); if (c) ff = -(Math.min(1, c.mean) * 100 * 1.25 + c.ko * 40); }
            finish(hits, null, ff); return;
        }
        if (!targets.length || !mq.needsTarget) { finish(live.map((f) => hitOn(f, true)), null); return; }
        targets.filter((t) => t.side === ctx.foeSide).forEach((t) => {
            const f = live.find((x) => x.slot === t.slot); if (!f) return;
            finish([hitOn(f, true)], { side: t.side, slot: t.slot });
        });
    }
    function redirectMod(ctx, f, spread) {
        if (spread) return 1;
        const other = ctx.foes.find((g) => g !== f && hasRevealed(g, ['followme', 'ragepowder']) && g.kn.lastTurn >= ctx.battle.turn - 2);
        return other ? 0.45 : 1;
    }

    function debuffValue(ctx, user, f, g) {
        const sp = f.real.speciesRec; const st = Math.abs(g.stages); const tr = !!ctx.battle.field.trickRoom;
        if (g.stat === 'atk') return (sp.Attack >= sp['Sp.Atk'] ? 13 : 3) * st;
        if (g.stat === 'spa') return (sp['Sp.Atk'] > sp.Attack ? 13 : 3) * st;
        if (g.stat === 'spe') { if (tr) return 2; const flips = outspeeds(ctx, speedOf(ctx, f.atk), speedOf(ctx, user)) >= 0.5; return (flips ? 16 : 5) * st; }
        if (g.stat === 'def' || g.stat === 'spd') return 5 * st;
        return 3 * st;
    }
    function statusValue(ctx, f, status, rec) {
        const m = f.def; if (m.status) return 0; const t = m.types; const F = ctx.battle.field;
        const grounded = !t.includes('Flying');
        if (F.terrain === 'misty' && grounded) return 0; if (F.terrain === 'electric' && grounded && status === 'slp') return 0;
        const sp = f.real.speciesRec; const phys = sp.Attack >= sp['Sp.Atk'];
        if (status === 'slp') return 55; if (status === 'par') { if (t.includes('Electric') || (norm(rec.name) === 'thunderwave' && t.includes('Ground'))) return 0; return 30 + (sp.Speed >= 80 ? 8 : 0); }
        if (status === 'brn') return t.includes('Fire') ? 0 : (phys ? 38 : 14); if (status === 'psn' || status === 'tox') return t.includes('Poison') || t.includes('Steel') ? 0 : 18;
        if (status === 'confusion') return 12; return 6;
    }

    function statusCandidates(ctx, mine, u, mq, rec, inf, targets, allyReal, push) {
        const mon = u.mon; const key = inf.key; const e = inf.eff; const h = inf.hand; const b = ctx.battle; const F = b.field;
        const base = { kind: 'move', moveIndex: mq.index, hits: [], rec };
        const add = (target, self, tag, extra) => push(Object.assign({}, base, { target, self, tag }, extra || {}));
        const s = surv(u, rec); const myCond = b.sides[ctx.me].cond;
        const firstTurn = mon.moveActions === 0;
        // ---- protection
        if (e.protection && e.protection.scope !== 'team' && e.protection.class !== 'survive') {
            if (mon.protectCount > 0) return; // never twice in a row
            const pAtk = ctx.foes.map((f) => (f.kn.lastMove && info(ctx, ctx.data.move(f.kn.lastMove) || rec).eff.protection ? 0.95 : 0.78));
            const risk = ctx.foes.reduce((sum, f, i) => sum + pAtk[i] * (u.thr[f.uid] ? u.thr[f.uid].frac : 0) * (ctx.foes.length > 1 && mine.length > 1 ? 0.5 : 0.85), 0);
            let v = 3 + 42 * Math.min(1, risk) * (0.8 + 0.4 * (1 - hpFrac(mon))) + 30 * u.pKill + (u.pFake > 0 ? 25 * u.pFake : 0); // protecting only delays damage, so it is worth well under the damage it avoids
            if (F.trickRoom && !oursTR(ctx, mine)) v += 10; if (ctx.battle.sides[1 - ctx.me].cond.tailwind) v += 8;
            if (firstTurn && ctx.foes.some((f) => f.real.moveActions === 0 && hasRevealed(f, ['fakeout']))) v += 15;
            if (ctx.battle.sides[ctx.me].team.some((m) => m !== mon && !m.fainted)) v += 0.6 * KEEP * u.pKill * worth(ctx, mon);
            add(null, v, 'protect'); return;
        }
        if (e.protection) { add(null, 3, 'noop'); return; }
        // ---- Fake Out
        // (damaging; handled in damagingCandidates, special value added there via flinch)
        // ---- speed control
        if (key === 'tailwind') {
            if (myCond.tailwind) return; const flips = speedFlips(ctx, mine, 2);
            add(null, flips * 26 * (F.trickRoom ? 0.2 : 1) * (1 - u.pKill * 0.7) + (b.turn <= 2 ? 6 : 0), 'speed'); return;
        }
        if (key === 'trickroom') {
            const before = orderScore(ctx, mine, !!F.trickRoom), after = orderScore(ctx, mine, !F.trickRoom);
            add(null, Math.max(-5, (after - before) * 11) * (1 - u.pKill * 0.8) - (u.pFake > 0 ? 10 : 0), 'speed'); return;
        }
        // ---- doubles support
        if (key === 'helpinghand') { if (allyReal) add({ side: ctx.me, slot: allyReal.slot }, 0, 'hh'); return; }
        if (h.volatile === 'followMe' || h.volatile === 'ragePowder') {
            if (!allyReal) return;
            let v = 10 + 4 * Math.min(1, ctx.foes.reduce((x, f) => x + f.threatTotal, 0));
            v -= 40 * Math.max(0, u.inc - 0.45); add(null, v * (1 - u.pKill * 0.5), 'redirect'); return;
        }
        // ---- screens, weather, terrain, hazards
        if (h.side && ['reflect', 'lightScreen', 'auroraVeil'].includes(h.side)) {
            if (myCond[h.side]) return; if (h.requires && !['snow', 'hail'].includes(F.weather)) return;
            const phys = ctx.foes.reduce((x, f) => x + (f.real.speciesRec.Attack >= f.real.speciesRec['Sp.Atk'] ? 1 : 0), 0); const nf = ctx.foes.length || 1;
            const share = h.side === 'reflect' ? phys / nf : h.side === 'lightScreen' ? 1 - phys / nf : 1;
            add(null, (8 + 26 * share) * (1 - u.pKill * 0.6), 'screen'); return;
        }
        if (h.weather || h.terrain) {
            const cur = h.weather ? F.weather : F.terrain; const want = h.weather || h.terrain; if (cur === want) return;
            let v = 7; const types = mine.map((x) => x.mon.moves.filter((m) => isDamaging(m.rec)).map((m) => m.rec.type));
            const boost = { sun: 'Fire', rain: 'Water', electric: 'Electric', grassy: 'Grass', psychic: 'Psychic' }[want];
            if (boost) mine.forEach((x, i) => { if (types[i].includes(boost)) v += 8; }); if (want === 'sand' || want === 'snow') v += 3;
            add(null, v * (1 - u.pKill * 0.6), 'field'); return;
        }
        if (h.hazard) { const have = h.hazard === 'spikes' ? myCond.spikes : 0; const fc = b.sides[1 - ctx.me].cond; if ((h.hazard !== 'spikes' && fc[h.hazard]) || (h.hazard === 'spikes' && (fc.spikes || 0) >= 3)) return; add(null, 5 + 5 * ctx.reserve, 'hazard'); return; }
        // ---- self buffs
        const sc = (e.statChanges || []).filter((g) => g.timing !== 'on_charge');
        if (sc.length && sc.every((g) => g.target === 'user')) {
            let v = 0; const bestPhys = bestPower(mon, 'Physical'), bestSpec = bestPower(mon, 'Special');
            sc.forEach((g) => {
                const cur = mon.boosts[g.stat] || 0; const room = g.stages > 0 ? (cur >= 4 ? 0 : cur >= 2 ? 0.5 : 1) : 1;
                if (g.stat === 'atk') v += g.stages * (bestPhys > 0 ? 18 : 1) * room; else if (g.stat === 'spa') v += g.stages * (bestSpec > 0 ? 18 : 1) * room;
                else if (g.stat === 'spe') v += g.stages * (F.trickRoom ? -4 : speedFlips(ctx, [u], 1) > 0 ? 17 : 6) * room;
                else if (g.stat === 'def' || g.stat === 'spd') v += g.stages * 8 * room; else v += g.stages * 3;
            });
            v *= s * (hpFrac(mon) >= 0.5 ? 1 : 0.6) * (u.inc >= 0.7 ? 0.4 : 1); add(null, v, 'setup'); return;
        }
        // ---- healing
        if (e.heal && (e.heal.target === 'user' || e.heal.target === 'replacement' || e.heal.target === 'user_and_allies') && !e.status) {
            const miss = 1 - hpFrac(mon); const f = frac(e.heal.fraction) || 0.5; const gain = Math.min(f, miss);
            add(null, gain * 100 * (u.inc > hpFrac(mon) + gain ? 0.5 : 1) * (miss > 0.12 ? 1 : 0), 'heal'); return;
        }
        // ---- opponent-targeting status
        const foeTargets = targets.filter((t) => t && t.side === ctx.foeSide);
        const eachFoe = (fn) => (inf.spread || inf.target === 'allAdjacentFoes') ? add(null, ctx.foes.reduce((x, f) => x + fn(f), 0) * accOf(rec) * s, 'status') : foeTargets.forEach((t) => { const f = ctx.foes.find((x) => x.slot === t.slot); if (f) add({ side: t.side, slot: t.slot }, fn(f) * accOf(rec) * s * (1 - pProtect(ctx, f)), 'status'); });
        const inflicts = (e.status || []).filter((g) => g.target !== 'user'); const debuffs = sc.filter((g) => g.target === 'target' && g.stages < 0);
        if (inflicts.length || debuffs.length) {
            eachFoe((f) => inflicts.reduce((x, g) => x + statusValue(ctx, f, g.status, rec), 0) + debuffs.reduce((x, g) => x + debuffValue(ctx, mon, f, g), 0)); return;
        }
        if (h.volatile === 'taunt') { eachFoe((f) => (hasRevealed(f, ['tailwind', 'trickroom', 'followme', 'ragepowder', 'fakeout', 'reflect', 'lightscreen']) || poolHas(f.real.speciesRec, ['tailwind', 'trickroom']) ? 24 : 5)); return; }
        if (h.volatile === 'encore') { eachFoe((f) => { const l = f.kn.lastMove && ctx.data.move(f.kn.lastMove); return l && l.damage_class === 'Status' ? 28 : 3; }); return; }
        if (h.volatile === 'leechSeed') { eachFoe((f) => (f.def.types.includes('Grass') ? 0 : 16)); return; }
        if (h.volatile === 'yawn') { eachFoe((f) => (f.def.status ? 0 : 14)); return; }
        if (key === 'haze') { const th = ctx.foes.reduce((x, f) => x + Object.values(f.real.boosts).reduce((p, q) => p + Math.max(0, q), 0), 0); add(null, th >= 3 ? 14 * th : 0, 'misc'); return; }
        if (e.forceSwitch) { add(targets[0] || null, 6, 'misc'); return; }
        add(targets.length && targets[0] && targets[0].side === ctx.foeSide ? targets[0] : null, 2, 'misc');
    }
    const bestPower = (mon, cat) => Math.max(0, ...mon.moves.filter((m) => m.rec.damage_class === cat && isDamaging(m.rec)).map((m) => m.rec.power || 0));
    /** Pairs (my mon, foe) where I move first under the given room state. */
    function orderScore(ctx, mine, tr) {
        let sc = 0;
        mine.forEach((u) => ctx.foes.forEach((f) => { const a = speedOf(ctx, u.mon), b = speedOf(ctx, f.atk); sc += a === b ? 0.5 : (tr ? a < b : a > b) ? 1 : 0; }));
        return sc;
    }
    const oursTR = (ctx, mine) => orderScore(ctx, mine, true) >= orderScore(ctx, mine, false);
    /** How many (my mon, foe) pairs flip from "foe first" to "me first" if my speed doubles (Tailwind) - weighted by my mons counted. */
    function speedFlips(ctx, group, mult) {
        let n = 0;
        group.forEach((u) => ctx.foes.forEach((f) => { const a = speedOf(ctx, u.mon), b = speedOf(ctx, f.atk); if (!(a > b) && a * 2 > b) n++; }));
        return n / Math.max(1, ctx.foes.length) * (mult === 2 ? Math.min(2, group.length) / Math.max(1, group.length) : 1) * 1.0;
    }

    // ================================================================== switching
    function matchup(ctx, mon, threatFn) {
        let sc = 0;
        ctx.foes.forEach((f) => {
            let off = 0;
            mon.moves.forEach((mv) => { if (!isDamaging(mv.rec)) return; const c = calc(ctx, mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(mv.rec) * (1 - abilityImmunity(f, mv.rec.type))); });
            const t = threatFn ? threatFn(f) : threat(ctx, f, mon).frac;
            const first = outspeeds(ctx, speedOf(ctx, mon), speedOf(ctx, f.atk));
            sc += Math.min(1.2, off) - 0.9 * Math.min(1.2, t) + (first - 0.5) * 0.3;
        });
        return sc;
    }
    function hazardFrac(ctx, mon) {
        const c = ctx.battle.sides[ctx.me].cond; let h = 0;
        if (c.stealthRock) h += eff(ctx, 'Rock', mon.types) / 8;
        if (c.spikes && !mon.types.includes('Flying') && ctx.battle.abilityKey(mon) !== 'levitate') h += [0, 1 / 8, 1 / 6, 1 / 4][Math.min(3, c.spikes)];
        return h;
    }
    function switchCandidates(ctx, mine, u, req, cands, force) {
        const a = u.req; if (!a.canSwitch) return;
        const stay = cands.reduce((m, c) => Math.max(m, c.self + c.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0)), 0);
        const myMatch = matchup(ctx, u.mon);
        const trouble = u.pKill >= 0.45 || u.inc >= 0.65 || myMatch < -0.5 || u.mon.status === 'slp' || u.mon.status === 'frz' || (u.mon.boosts.atk <= -2 && bestPower(u.mon, 'Physical') > bestPower(u.mon, 'Special')) || (u.mon.boosts.spa <= -2 && bestPower(u.mon, 'Special') > bestPower(u.mon, 'Physical')) || (stay < 18 && myMatch < 0);
        if (!trouble && !force) return;
        const posBoost = Object.values(u.mon.boosts).reduce((s, v) => s + Math.max(0, v), 0);
        req.bench.filter((b) => b.hp / b.maxHp >= 0.3).forEach((bq) => {
            const bm = ctx.battle.sides[ctx.me].team[bq.teamIdx];
            const hz = hazardFrac(ctx, bm); const bInc = ctx.foes.reduce((s, f) => s + (mine.length > 1 ? 0.5 : 0.85) * threat(ctx, f, bm).frac, 0);
            const absorb = Math.max(0, u.inc - bInc) * 80;
            let v = absorb + 32 * (matchup(ctx, bm) - myMatch) + 30 * u.pKill - 100 * hz - 30 - 0.3 * stay - 12 * posBoost - (u.mon.activeTurns <= 0 ? 14 : 0);
            if (u.mon.moveActions === 0 && u.mon.activeTurns <= 0) v -= 6;
            v += KEEP * u.pKill * worth(ctx, u.mon); // saving a threatened Pokemon for later
            v -= 35 * Math.max(0, Math.min(1, bInc * (mine.length > 1 ? 2 : 1.2)) - 0.7 * hpFrac(bm)); // do not pivot into something that just dies
            cands.push({ kind: 'switch', teamIdx: bq.teamIdx, u, self: v, hits: [], tag: 'switch' });
        });
    }

    // ================================================================== joint choice
    function pairScore(ctx, cs) {
        let total = 0; const real = cs.filter(Boolean);
        const hh = real.filter((c) => c.tag === 'hh');
        real.forEach((c) => { total += c.self; });
        // Helping Hand / redirection depend on what the partner does
        real.forEach((c) => {
            const p = real.find((x) => x !== c); const attack = p && p.tag === 'attack' ? p.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0) : 0;
            if (c.tag === 'hh') total += p && p.tag === 'attack' ? 0.5 * attack - 4 : -25;
            if (c.tag === 'redirect' && p) total += p.tag === 'attack' ? 0.2 * attack + 8 : p.tag === 'setup' || p.tag === 'speed' ? 18 : 0;
            if (c.tag === 'attack' && c.rec && norm(c.rec.name) === 'fakeout' && p && (p.tag === 'setup' || p.tag === 'speed')) total += 14;
        });
        if (real.length === 2) {
            const [x, y] = real;
            if (x.tag === 'protect' && y.tag === 'protect') total -= 55;
            if (x.tag === 'switch' && y.tag === 'switch') total -= 18;
            if (x.tag === 'speed' && y.tag === 'speed') total -= 45;
            if (x.kind === 'switch' && y.kind === 'switch' && x.teamIdx === y.teamIdx) return -1e9;
        }
        // damage on each foe, with diminishing returns once it is dead and a bonus for jointly securing the KO
        ctx.foes.forEach((f) => {
            const hs = []; real.forEach((c) => c.hits.forEach((h) => { if (h.f === f && h.p > 0) hs.push(h); }));
            if (!hs.length) return;
            const sumMean = hs.reduce((s, h) => s + h.mean * h.p, 0), sumMin = hs.reduce((s, h) => s + h.min, 0), sumMax = hs.reduce((s, h) => s + h.max, 0);
            let pKo = 1 - hs.reduce((s, h) => s * (1 - Math.min(1, h.ko) * h.p), 1);
            if (hs.length > 1 && sumMax > sumMin) { const joint = Math.max(0, Math.min(1, (sumMax - 1) / (sumMax - sumMin))) * hs.reduce((s, h) => s * Math.min(1, h.p + 0.15), 1); pKo = Math.max(pKo, joint); }
            const share = f.share == null ? 0.5 : f.share;
            total += (0.8 + 0.4 * share) * (f.danger || 1) * (100 * Math.min(1, sumMean) + 45 * pKo * (1 + share));
        });
        return total;
    }

    function chooseMove(ctx, req) {
        const mine = req.active.map((a, i) => (a ? { req: a, slot: i, mon: ctx.battle.sides[ctx.me].active[i] } : null)).filter(Boolean);
        analyseMine(ctx, mine); foeShare(ctx, mine); dangerOf(ctx);
        const slotsOut = [null, null]; const perSlot = [];
        mine.forEach((u) => {
            if (u.req.forced) { u.cands = [{ kind: 'forced', u, self: 0, hits: [], tag: 'forced' }]; return; }
            const cands = moveCandidates(ctx, mine, u);
            if (!cands.length && u.req.canSwitch) switchCandidates(ctx, mine, u, req, cands, true); // every move would fail (e.g. only Protect left after using it): leaving is the only useful play
            if (!cands.length) cands.push(u.req.struggle ? { kind: 'move', moveIndex: -1, target: null, self: -20, hits: [], tag: 'struggle', u } : { kind: 'move', moveIndex: (u.req.moves.find((m) => !m.disabledReason) || { index: 0 }).index, target: null, self: -50, hits: [], tag: 'noop', u });
            switchCandidates(ctx, mine, u, req, cands);
            const clean = cands.filter(Boolean);
            const solo = (c) => c.self + c.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0);
            clean.sort((p, q) => solo(q) - solo(p));
            const keep = clean.filter((c) => c.kind !== 'switch').slice(0, 9).concat(clean.filter((c) => c.kind === 'switch').slice(0, 2));
            // helpers (Helping Hand etc.) are cheap to keep and only valued jointly
            clean.filter((c) => (c.tag === 'hh' || c.tag === 'redirect' || c.tag === 'protect') && !keep.includes(c)).forEach((c) => keep.push(c));
            u.cands = keep;
        });
        let best = [], bestV = -Infinity;
        const A = mine[0] ? mine[0].cands : [null], B = mine[1] ? mine[1].cands : [null];
        (mine.length === 1 ? [[null]] : [[null]]).length; // (kept for clarity)
        const lists = mine.map((u) => u.cands);
        const combos = [];
        if (mine.length === 1) lists[0].forEach((c) => combos.push([c])); else lists[0].forEach((c0) => lists[1].forEach((c1) => combos.push([c0, c1])));
        combos.forEach((cs) => { const v = pairScore(ctx, cs); if (v > bestV + 2.5) { bestV = v; best = [cs]; } else if (v > bestV - 2.5) { if (v > bestV) bestV = v; best.push(cs); } });
        const pick = best.filter((cs) => pairScore(ctx, cs) >= bestV - 2.5);
        const chosen = pick[pick.length > 1 ? ctx.rand(pick.length) : 0];
        // Mega / Tera
        const decisions = [null, null]; let megaDone = false, teraDone = false;
        const order = mine.map((u, k) => ({ u, c: chosen[k] })).sort((p, q) => (q.u.req.canMega ? bestBst(ctx, q.u) : 0) - (p.u.req.canMega ? bestBst(ctx, p.u) : 0));
        order.forEach(({ u, c }) => {
            let d;
            if (c.kind === 'forced') d = { kind: 'forced' };
            else if (c.kind === 'switch') d = { kind: 'switch', teamIdx: c.teamIdx };
            else {
                d = { kind: 'move', moveIndex: c.moveIndex, target: c.target || null, mega: false, tera: false };
                if (u.req.canMega && !megaDone) { d.mega = true; megaDone = true; }
                else if (u.req.canTera && !teraDone && !d.mega && wantTera(ctx, u, c)) { d.tera = true; teraDone = true; }
            }
            decisions[u.slot] = d;
        });
        return decisions;
    }
    const bestBst = (ctx, u) => { const f = u.req.megaForme && ctx.data.species(u.req.megaForme); return f ? ['HP', 'Attack', 'Defense', 'Sp.Atk', 'Sp.Def', 'Speed'].reduce((s, k) => s + (+f[k] || 0), 0) : 0; };
    function wantTera(ctx, u, c) {
        const mon = u.mon; const tt = mon.teraType; if (!tt || !c.rec) return false;
        if (c.tag === 'attack' && c.rec.type === tt && (c.exp || 0) >= 0.3) return true;
        if (u.inc >= 0.9 && ctx.foes.some((f) => { const t = threat(ctx, f, mon); return t.frac >= 0.6 && eff(ctx, ctx.pb.moveTypeOf(f.atk, genericAttack(ctx.data, ctx.battle.typesOf(f.real)[0], 'Physical') || c.rec), [tt]) < 1; })) return true;
        return false;
    }

    // ================================================================== forced switch-in
    function chooseSwitch(ctx, req) {
        const out = req.slots.map(() => null); const used = new Set();
        const pool = req.bench.slice();
        for (let k = 0; k < req.count; k++) {
            let best = null, bv = -Infinity;
            pool.forEach((bq) => {
                if (used.has(bq.teamIdx)) return; const bm = ctx.battle.sides[ctx.me].team[bq.teamIdx];
                const v = ctx.foes.length ? matchup(ctx, bm) * 40 : 0;
                const val = v + 25 * (bq.hp / bq.maxHp) - 100 * hazardFrac(ctx, bm) - (bm.status ? 8 : 0) + 0.001 * (100 - bq.teamIdx);
                if (val > bv) { bv = val; best = bq; }
            });
            used.add(best.teamIdx); out[k] = best.teamIdx;
        }
        return out;
    }

    // ================================================================== team preview
    function chooseSubset(arr, k) { const res = []; (function rec(i, cur) { if (cur.length === k) { res.push(cur.slice()); return; } if (i >= arr.length) return; cur.push(arr[i]); rec(i + 1, cur); cur.pop(); rec(i + 1, cur); })(0, []); return res; }
    function analyseOwn(ctx, mon) {
        const keys = new Set(mon.moves.map((m) => norm(m.name))); const dmg = mon.moves.filter((m) => isDamaging(m.rec));
        const types = new Set(); ALL_TYPES.forEach((t) => { if (dmg.some((m) => eff(ctx, m.rec.type, [t]) >= 2)) types.add(t); });
        const effs = mon.moves.map((m) => info(ctx, m.rec).eff);
        const ab = norm(mon.ability); const st = mon.stats;
        const o = { mon, off: Math.max(st.atk, st.spa), spe: st.spe, bulk: Math.sqrt(mon.maxHp * (st.def + st.spd) / 2), cover: types,
            has: (k) => keys.has(k), fakeout: keys.has('fakeout'), tailwind: keys.has('tailwind'), tr: keys.has('trickroom'), redirect: keys.has('followme') || keys.has('ragepowder'), hh: keys.has('helpingphand') || keys.has('helpinghand'),
            speedDrop: effs.some((e) => (e.statChanges || []).some((g) => g.target === 'target' && g.stat === 'spe' && g.stages < 0)) || keys.has('thunderwave'),
            setup: effs.some((e) => (e.statChanges || []).some((g) => g.target === 'user' && g.stages > 0 && (g.stat === 'atk' || g.stat === 'spa'))), protect: effs.some((e) => e.protection && e.protection.scope !== 'team'),
            intimidate: ab === 'intimidate', weather: WEATHER_SETTERS.has(ab), screens: keys.has('reflect') || keys.has('lightscreen') || keys.has('auroraveil'),
            mega: !!ctx.data.megaFormeFor(mon.baseRec.Name, mon.item), prio: dmg.some((m) => (m.rec.priority || 0) > 0 && norm(m.name) !== 'fakeout') };
        o.base = 0.45 * o.off + 0.25 * o.bulk + 0.2 * o.spe;
        o.role = (o.fakeout ? 14 : 0) + (o.tailwind ? 12 : 0) + (o.tr ? 8 : 0) + (o.redirect ? 11 : 0) + (o.hh ? 4 : 0) + (o.speedDrop ? 7 : 0) + (o.intimidate ? 9 : 0) + (o.mega ? 8 : 0) + (o.setup ? 4 : 0) + (o.screens ? 5 : 0) + (o.weather ? 6 : 0) + (o.protect ? 4 : 0) + (o.prio ? 3 : 0);
        return o;
    }
    function teamScore(ctx, set) {
        let s = set.reduce((x, o) => x + o.base + o.role, 0);
        const cov = new Set(); set.forEach((o) => o.cover.forEach((t) => cov.add(t))); s += cov.size * 2.2;
        ALL_TYPES.forEach((t) => {
            let weak = 0, res = 0; set.forEach((o) => { const m = eff(ctx, t, o.mon.types); if (m >= 2) weak += m >= 4 ? 1.5 : 1; else if (m < 1) res++; });
            if (weak >= 3) s -= 18 * (weak - 2); else if (weak >= 2 && res === 0) s -= 5; if (res >= 2) s += 2;
        });
        const trs = set.filter((o) => o.tr).length; const slow = set.filter((o) => o.spe <= 85 && o.off >= 100).length;
        if (trs) s += 6 * Math.min(2, slow); else s -= 2 * Math.max(0, slow - 2);
        if (trs > 1) s -= 8 * (trs - 1); if (set.filter((o) => o.fakeout).length > 1) s -= 6; if (set.filter((o) => o.mega).length > 1) s -= 4;
        if (set.filter((o) => o.off >= 110).length < 2) s -= 10;
        return s;
    }
    function leadScore(ctx, set) {
        let s = set.reduce((x, o) => x + 0.5 * o.base + 0.5 * o.role, 0); const [p, q] = set;
        const attacker = (o) => o.off >= 105;
        if (p && q) {
            [[p, q], [q, p]].forEach(([x, y]) => {
                if (x.fakeout && attacker(y)) s += 14; if ((x.tailwind || x.tr) && attacker(y)) s += 10; if (x.redirect && (attacker(y) || y.setup)) s += 10; if (x.hh && attacker(y)) s += 4;
            });
            if ((p.tailwind || p.tr) && (q.tailwind || q.tr)) s -= 10; if (p.intimidate || q.intimidate) s += 5;
            if (p.tr && q.tr) s -= 12; if (p.mega && !p.fakeout && !p.tailwind && q.mega) s -= 3;
        }
        return s;
    }
    /** How each of my Pokemon fares against each previewed species. Only species are read from the opponent. */
    function matchTable(ctx, own) {
        const foes = ctx.battle.sides[ctx.foeSide].team.map((m) => {
            const f = { real: m, uid: m.uid, kn: foeInfo(ctx.K, m.uid) }; f.def = standIn(ctx, f, 'def'); f.atk = standIn(ctx, f, 'atk'); return f;
        });
        return own.map((o) => foes.map((f) => {
            let off = 0;
            o.mon.moves.forEach((mv) => { if (!isDamaging(mv.rec)) return; const c = calc(ctx, o.mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(mv.rec) * (1 - abilityImmunity(f, mv.rec.type))); });
            const first = outspeeds(ctx, speedOf(ctx, o.mon), speedOf(ctx, f.atk));
            return Math.min(1, off) - 0.85 * Math.min(1, threat(ctx, f, o.mon).frac) + 0.3 * (first - 0.5);
        }));
    }
    function choosePreview(ctx, req) {
        const team = ctx.battle.sides[ctx.me].team; const all = team.map((m) => analyseOwn(ctx, m));
        const k = Math.min(req.bring, all.length); const L = Math.min(req.leads, k);
        const table = matchTable(ctx, all); const idx = new Map(all.map((o, i) => [o, i])); const nf = table[0].length;
        const options = [];
        chooseSubset(all, k).forEach((set) => {
            // every previewed foe should have a good answer, and preferably a second one
            let cover = 0;
            for (let j = 0; j < nf; j++) { const v = set.map((o) => table[idx.get(o)][j]).sort((p, q) => q - p); cover += v[0] + 0.4 * (v.length > 1 ? v[1] : v[0]); }
            const bring = 0.45 * teamScore(ctx, set) + 260 * cover / nf;
            chooseSubset(set, L).forEach((leads) => {
                let open = 0; leads.forEach((o) => { open += table[idx.get(o)].reduce((x, y) => x + y, 0) / nf; });
                options.push({ set, leads, v: bring + 0.7 * leadScore(ctx, leads) + 45 * open });
            });
        });
        // weighted pick among the near-best plans, so one matchup does not always open the same way
        const top = Math.max(...options.map((o) => o.v));
        const near = options.filter((o) => o.v >= top - 45);
        const weights = near.map((o) => Math.exp((o.v - top) / 16)); let roll = ctx.rand(1000000) / 1000000 * weights.reduce((x, y) => x + y, 0);
        let pick = near[near.length - 1];
        for (let i = 0; i < near.length; i++) { roll -= weights[i]; if (roll < 0) { pick = near[i]; break; } }
        const byPower = (p, q) => (q.base + q.role) - (p.base + p.role);
        return pick.leads.slice().sort(byPower).concat(pick.set.filter((o) => !pick.leads.includes(o)).sort(byPower)).map((o) => o.mon.teamIdx);
    }

    // ================================================================== legality net
    /** Validates a choice against the request and repairs anything illegal, so the AI can never be rejected. */
    function sanitize(req, choice, ctx) {
        if (req.type === 'preview') {
            const ok = Array.isArray(choice) && choice.length === req.bring && new Set(choice).size === choice.length && choice.every((i) => req.team.some((t) => t.teamIdx === i));
            if (ok) return choice;
            const rest = req.team.map((t) => t.teamIdx); return (Array.isArray(choice) ? choice.filter((i, p) => rest.includes(i) && choice.indexOf(i) === p) : []).concat(rest).filter((i, p, a) => a.indexOf(i) === p).slice(0, req.bring);
        }
        if (req.type === 'switch') {
            const valid = new Set(req.bench.map((b) => b.teamIdx)); const out = req.slots.map(() => null); const used = new Set(); let n = 0;
            (Array.isArray(choice) ? choice : []).forEach((c, i) => { if (c != null && valid.has(c) && !used.has(c) && n < req.count && i < out.length) { out[i] = c; used.add(c); n++; } });
            req.bench.forEach((b) => { if (n >= req.count || used.has(b.teamIdx)) return; const i = out.findIndex((x, ix) => x == null && ix < req.slots.length); if (i >= 0) { out[i] = b.teamIdx; used.add(b.teamIdx); n++; } });
            return out;
        }
        const benchIds = new Set(req.bench.map((b) => b.teamIdx)); const used = new Set(); let megas = 0, teras = 0;
        return req.active.map((a, i) => {
            if (!a) return null; if (a.forced) return { kind: 'forced' };
            const d = Array.isArray(choice) ? choice[i] : null;
            if (d && d.kind === 'switch' && a.canSwitch && benchIds.has(d.teamIdx) && !used.has(d.teamIdx)) { used.add(d.teamIdx); return { kind: 'switch', teamIdx: d.teamIdx }; }
            let mq = d && d.kind === 'move' ? (d.moveIndex === -1 ? a.struggle : a.moves[d.moveIndex]) : null;
            if (!mq || mq.disabledReason) mq = a.moves.find((m) => !m.disabledReason) || a.struggle;
            const out = { kind: 'move', moveIndex: mq.index === undefined ? -1 : mq.index, target: null, mega: false, tera: false };
            if (mq.needsTarget && mq.targets.length) { const want = d && d.target; out.target = mq.targets.find((t) => want && t.side === want.side && t.slot === want.slot) || mq.targets.find((t) => t.side === 1 - req.side) || mq.targets[0]; }
            if (d && d.mega && a.canMega && megas < 1) { out.mega = true; megas++; } else if (d && d.tera && a.canTera && teras < 1) { out.tera = true; teras++; }
            return out;
        });
    }

    // ================================================================== entry point
    function choose(battle, side, rand) {
        const req = battle.getRequest(side); if (!req) return null;
        let choice = null;
        try {
            const ctx = makeCtx(battle, side, rand);
            if (req.type === 'preview') choice = choosePreview(ctx, req);
            else if (req.type === 'switch') choice = chooseSwitch(ctx, req);
            else choice = chooseMove(ctx, req);
            return sanitize(req, choice, ctx);
        } catch (err) {
            if (HeuristicAI.debug) throw err;
            return sanitize(req, null, null);
        }
    }
    const HeuristicAI = { choose, name: 'Heuristic AI', debug: false };
    return HeuristicAI;
});
