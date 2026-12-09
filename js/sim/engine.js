/**
 * Doubles battle engine (Singles-ready data model). Pure logic: no DOM, deterministic from a seed.
 * Damage always comes from BattleCalc (via calc-bridge.js). Stage 1a: core mechanics.
 * UMD: Node (require) and browser (window.Sim.Engine).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./prng.js'), require('./data.js'), require('./calc-bridge.js'), require('./effects.js'), require('./team.js'));
    } else {
        root.Sim = root.Sim || {};
        root.Sim.Engine = factory(root.Sim.PRNG, root.Sim.Data, root.Sim.CalcBridge, root.Sim.Effects, root.Sim.Team);
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PRNG, DataMod, CalcBridge, Effects, Team) {
    'use strict';
    const norm = DataMod.norm;

    const DEFAULT_RULES = {
        format: 'doubles', bring: 4, leads: 2, level: 50, tera: false, turnLimit: 100,
        itemClause: true, speciesClause: true
    };
    const STAT_NAMES = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed', acc: 'accuracy', eva: 'evasiveness' };
    const STATUS_TEXT = { brn: 'was burned', par: 'was paralyzed', psn: 'was poisoned', tox: 'was badly poisoned', slp: 'fell asleep', frz: 'was frozen solid' };
    const NO_BOOSTS = () => ({ atk: 0, def: 0, spa: 0, spd: 0, spe: 0, acc: 0, eva: 0 });
    const CRIT_CHANCE = [[1, 24], [1, 8], [1, 2], [1, 1]];

    /** Same formula as utils.js calculateStat (Champions mode) but a 0 IV stays 0 (utils.js turns 0 into 31). */
    function computeStat(base, iv, ev, level, nature, key) {
        const natureMap = {
            Adamant: ['atk', 'spa'], Bold: ['def', 'atk'], Brave: ['atk', 'spe'], Calm: ['spd', 'atk'], Careful: ['spd', 'spa'],
            Gentle: ['spd', 'def'], Hasty: ['spe', 'def'], Impish: ['def', 'spa'], Jolly: ['spe', 'spa'], Lax: ['def', 'spd'],
            Lonely: ['atk', 'def'], Mild: ['spa', 'def'], Modest: ['spa', 'atk'], Naive: ['spe', 'spd'], Naughty: ['atk', 'spd'],
            Quiet: ['spa', 'spe'], Rash: ['spa', 'spd'], Relaxed: ['def', 'spe'], Sassy: ['spd', 'spe'], Timid: ['spe', 'atk']
        };
        const b = parseInt(base, 10);
        if (key === 'hp') {
            if (b === 1) return 1;
            return Math.floor(((2 * b + iv) * level) / 100) + level + 10 + ev;
        }
        let val = Math.floor(((2 * b + iv) * level) / 100) + 5 + ev;
        const n = natureMap[nature];
        if (n) { if (n[0] === key) val = Math.floor(val * 1.1); if (n[1] === key) val = Math.floor(val * 0.9); }
        return val;
    }

    function speciesStats(rec) {
        return { hp: +rec.HP, atk: +rec.Attack, def: +rec.Defense, spa: +rec['Sp.Atk'], spd: +rec['Sp.Def'], spe: +rec.Speed };
    }
    function speciesTypes(rec) {
        return [rec.Type_1, rec.Type_2].filter((t) => t && t !== 'None');
    }
    function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

    class Battle {
        /**
         * env: { BC, calculateStat }  (BattleCalc namespace; both loaded by the host page or tests)
         * data: Data.create(...) result
         * opts: { seed, teams: [{ name, slots: [...] }, { name, slots: [...] }], rules, skipValidation }
         */
        constructor(env, data, opts) {
            opts = opts || {};
            this.env = env; this.data = data;
            this.rules = Object.assign({}, DEFAULT_RULES, opts.rules || {});
            this.seed = opts.seed == null ? 1 : opts.seed;
            this.rng = new PRNG(this.seed);
            this.bridge = CalcBridge.create(env, data);
            this.log = []; this.turn = 0; this.phase = 'setup'; this.ended = false; this.winner = null;
            this.field = { weather: null, weatherTurns: 0, terrain: null, terrainTurns: 0, trickRoom: 0, gravity: 0, wonderRoom: 0, magicRoom: 0 };
            this.unimplementedSeen = new Set(); this.unimplemented = [];
            this.choiceHistory = []; // [{ side, choice }] in submission order => replay
            this.queue = []; this.currentActor = null; this.pending = null;
            this.sides = [0, 1].map((i) => this._makeSide(i, opts.teams && opts.teams[i]));
            this.gen = this._main();
            this._advance(undefined);
        }

        // ---------------------------------------------------------------- setup
        _makeSide(idx, team) {
            if (!team || !Array.isArray(team.slots)) throw new Error('Side ' + (idx + 1) + ' has no team');
            if (!this.rules.skipValidation) {
                const v = Team.validateTeam(this.data, team.slots, this.rules);
                if (!v.ok) { const e = new Error('Illegal team for side ' + (idx + 1) + ': ' + v.errors.join('; ')); e.errors = v.errors; throw e; }
            }
            const side = { idx, name: team.name || ('Player ' + (idx + 1)), team: [], bring: [], active: [null, null], cond: {}, megaUsed: false, teraUsed: false };
            side.team = team.slots.map((slot, i) => this._makeMon(slot, idx, i));
            return side;
        }

        _makeMon(slot, sideIdx, teamIdx) {
            const sp = this.data.species(slot.species);
            const level = this.rules.level;
            const evs = Object.assign({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, slot.evs || {});
            const ivs = Object.assign({ hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, slot.ivs || {});
            const abilities = Array.isArray(sp.Ability) ? sp.Ability : [sp.Ability];
            const ability = slot.ability ? (abilities.find((a) => norm(a) === norm(slot.ability)) || slot.ability) : abilities[0];
            const mon = {
                uid: sideIdx + ':' + teamIdx, side: sideIdx, teamIdx, name: slot.nickname || sp.Name,
                baseRec: sp, speciesRec: sp, level, nature: slot.nature || 'Hardy', evs, ivs, gender: slot.gender || null,
                stats: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, maxHp: 1, hp: 1,
                types: speciesTypes(sp), ability, baseAbility: ability,
                item: slot.item && norm(slot.item) !== 'none' ? (this.data.item(slot.item) || { name: slot.item }).name : '', itemConsumed: false, itemSuppressed: false, abilitySuppressed: false,
                status: null, statusTurns: 0, toxicN: 0, boosts: NO_BOOSTS(), critStage: 0, volatiles: {},
                moves: (slot.moves || []).filter(Boolean).map((m) => { const rec = this.data.move(m); return { name: rec.name, rec, pp: rec.pp == null ? 5 : rec.pp, maxPp: rec.pp == null ? 5 : rec.pp }; }),
                fainted: false, slot: null, mega: false, terastallized: false, teraType: this.rules.tera && slot.tera ? cap(slot.tera.toLowerCase()) : null,
                moveActions: 0, movedThisTurn: false, activeTurns: 0, lastMove: null, protectCount: 0, timesHit: 0
            };
            this._recalcStats(mon, true);
            return mon;
        }

        _recalcStats(mon, full) {
            const b = speciesStats(mon.speciesRec);
            const oldMax = mon.maxHp;
            ['atk', 'def', 'spa', 'spd', 'spe'].forEach((k) => { mon.stats[k] = computeStat(b[k], mon.ivs[k], mon.evs[k], mon.level, mon.nature, k); });
            mon.maxHp = computeStat(b.hp, mon.ivs.hp, mon.evs.hp, mon.level, mon.nature, 'hp');
            if (full) mon.hp = mon.maxHp;
            else if (mon.maxHp !== oldMax) mon.hp = Math.max(mon.hp > 0 ? 1 : 0, Math.min(mon.maxHp, Math.round(mon.hp * mon.maxHp / oldMax)));
        }

        // ---------------------------------------------------------------- log / rng
        addLog(kind, text, extra) {
            const e = Object.assign({ turn: this.turn, kind, text }, extra || {});
            this.log.push(e);
            return e;
        }
        /** Random integer in [0,n), logged. */
        random(n, label) {
            const v = this.rng.int(n);
            this.addLog('rng', '[random] ' + label + ': ' + v + ' of ' + n, { rng: { label, value: v, n } });
            return v;
        }
        /** num/den chance, logged. Returns boolean. */
        randomChance(num, den, label) {
            const hit = num >= den ? (this.rng.next(), true) : this.rng.int(den) < num;
            this.addLog('rng', '[random] ' + label + ': ' + (hit ? 'yes' : 'no') + ' (' + num + '/' + den + ')', { rng: { label, num, den, hit } });
            return hit;
        }
        logText(includeRng) {
            return this.log.filter((e) => includeRng || e.kind !== 'rng').map((e) => e.text).join('\n');
        }
        noteUnimplemented(kind, name, detail) {
            const key = kind + ':' + norm(name);
            if (this.unimplementedSeen.has(key)) return;
            this.unimplementedSeen.add(key);
            this.unimplemented.push({ kind, name, detail });
            this.addLog('unimplemented', '[Unimplemented ' + kind + '] ' + name + (detail ? ' - ' + detail : ''), { unimplemented: { kind, name, detail } });
        }

        // ---------------------------------------------------------------- helpers
        allActive() { return [].concat(this.sides[0].active, this.sides[1].active).filter((m) => m && !m.fainted); }
        foesOf(mon) { return this.sides[1 - mon.side].active.filter((m) => m && !m.fainted); }
        allyOf(mon) { const o = this.sides[mon.side].active[1 - mon.slot]; return o && !o.fainted ? o : null; }
        faintedCount(sideIdx) { return this.sides[sideIdx].bring.filter((m) => m.fainted).length; }
        itemActive(mon) { return !!mon.item && !mon.itemConsumed && !mon.itemSuppressed && !this.field.magicRoom; }
        itemKey(mon) { return this.itemActive(mon) ? norm(mon.item) : ''; }
        abilityKey(mon) { return mon.abilitySuppressed ? '' : norm(mon.ability); }
        typesOf(mon) { return mon.terastallized && mon.teraType && mon.teraType !== 'Stellar' ? [mon.teraType] : mon.types; }
        hasType(mon, t) { return this.typesOf(mon).includes(t); }
        isGrounded(mon) {
            if (this.field.gravity) return true;
            if (this.hasType(mon, 'Flying') || this.abilityKey(mon) === 'levitate' || this.itemKey(mon) === 'airballoon') return false;
            return true;
        }
        effectiveSpeed(mon) { return this.bridge.effectiveSpeed(mon, this); }
        label(mon) { return (mon.side === 0 ? '' : 'The opposing ') + mon.name; }
        sideName(i) { return this.sides[i].name; }

        // ---------------------------------------------------------------- move metadata
        /** Merge moves.json record + `effects` + hand table into one description. */
        moveInfo(rec) {
            if (rec._info) return rec._info;
            const key = norm(rec.name);
            const eff = rec.effects || {};
            const hand = Effects.HAND[key] || {};
            const tags = rec.tags || [];
            const isStatus = rec.damage_class === 'Status';
            let target = hand.target;
            if (!target) {
                if (tags.includes('All Opponents')) target = 'allAdjacentFoes';
                else if (tags.includes('All Pokemon')) target = 'allAdjacent';
                else if (isStatus && (eff.protection || (eff.heal && eff.heal.target === 'user') || eff.charge)) target = 'self';
                else if (isStatus && eff.statChanges && eff.statChanges.every((s) => s.target === 'user')) target = 'self';
                else if (isStatus && eff.forceSwitch && eff.forceSwitch.target === 'user') target = 'self';
                else if (isStatus && eff.heal && (eff.heal.target === 'user_and_allies')) target = 'self';
                else if (isStatus && eff.statChanges && eff.statChanges.every((s) => s.target === 'ally')) target = 'adjacentAlly';
                else target = 'normal';
            }
            const plain = /^Inflicts regular damage with no additional effect\.?$/.test(rec.short_descripton || '');
            const info = {
                rec, key, eff, hand, tags, isStatus, target,
                spread: target === 'allAdjacentFoes' || target === 'allAdjacent',
                contact: tags.includes('Contact'), sound: tags.includes('Sound-Based'),
                priority: rec.priority || 0,
                bypassProtect: !!(hand.bypassProtect || Effects.BYPASS_PROTECT.has(key)),
                ignoreImmunity: hand.ignoreImmunity !== undefined ? hand.ignoreImmunity : isStatus,
                critStage: eff.critStage || 0, alwaysCrit: !!eff.alwaysCrit,
                described: !!(rec.effects || Effects.HAND[key] || plain || (!isStatus && !(rec.short_descripton || '').trim())),
                plainDamage: plain
            };
            rec._info = info;
            return info;
        }
        /** Target type for a specific user (Expanding Force is only spread in Psychic Terrain). */
        targetTypeFor(mon, info) {
            if (info.key === 'expandingforce') return (this.field.terrain === 'psychic' && this.isGrounded(mon)) ? 'allAdjacentFoes' : 'normal';
            return info.target;
        }

        // ---------------------------------------------------------------- requests & choices
        _advance(input) {
            const r = this.gen.next(input);
            if (r.done) { this.pending = null; this.phase = 'ended'; return; }
            this.pending = Object.assign({ got: {} }, r.value);
            this.phase = r.value.type;
        }

        getRequest(sideIdx) {
            const p = this.pending;
            if (!p || this.ended || !p.sides.includes(sideIdx) || p.got[sideIdx] !== undefined) return null;
            const side = this.sides[sideIdx];
            if (p.type === 'preview') {
                return { type: 'preview', side: sideIdx, bring: Math.min(this.rules.bring, side.team.length), leads: this.rules.leads,
                    team: side.team.map((m) => ({ teamIdx: m.teamIdx, name: m.name, species: m.baseRec.Name, item: m.item, ability: m.ability, types: m.types.slice() })) };
            }
            if (p.type === 'switch') return this._switchRequest(sideIdx, p.slots[sideIdx]);
            return this._moveRequest(sideIdx);
        }

        _benchOf(sideIdx) { return this.sides[sideIdx].bring.filter((m) => !m.fainted && m.slot === null); }

        _switchRequest(sideIdx, slots) {
            const bench = this._benchOf(sideIdx);
            return { type: 'switch', side: sideIdx, slots: slots.slice(), count: Math.min(slots.length, bench.length),
                bench: bench.map((m) => ({ teamIdx: m.teamIdx, name: m.name, hp: m.hp, maxHp: m.maxHp })) };
        }

        _isTrapped(mon) {
            if (mon.volatiles.partialTrap || mon.volatiles.trapped) {
                if (this.hasType(mon, 'Ghost') || this.itemKey(mon) === 'shedshell') return false;
                return true;
            }
            return false;
        }

        _targetOptions(mon, ttype) {
            const foes = this.sides[1 - mon.side].active.map((m, slot) => (m && !m.fainted ? { side: 1 - mon.side, slot } : null)).filter(Boolean);
            const ally = this.allyOf(mon);
            if (ttype === 'normal') return { needs: true, targets: foes.concat(ally ? [{ side: mon.side, slot: ally.slot }] : []) };
            if (ttype === 'adjacentAlly') return { needs: true, targets: ally ? [{ side: mon.side, slot: ally.slot }] : [] };
            return { needs: false, targets: [] };
        }

        _moveRestriction(mon, mv, bench) {
            const v = mon.volatiles;
            if (mv.pp <= 0) return 'No PP left';
            if (v.choiceLock && v.choiceLock.move !== mv.name && this.itemActive(mon) && /^choice(band|scarf|specs)$/.test(this.itemKey(mon))) return 'Locked into ' + v.choiceLock.move + ' by ' + mon.item;
            if (v.encore && v.encore.move !== mv.name) return 'Encored into ' + v.encore.move;
            if (v.disable && v.disable.move === mv.name) return 'Disabled';
            const info = this.moveInfo(mv.rec);
            if (v.taunt && info.isStatus) return 'Taunted';
            if (v.torment && mon.lastMove === mv.name) return 'Tormented (cannot repeat a move)';
            if (this.itemKey(mon) === 'assaultvest' && info.isStatus) return 'Assault Vest blocks status moves';
            if (this.foesOf(mon).some((f) => f.volatiles.imprison && f.moves.some((m) => m.name === mv.name))) return 'Imprisoned';
            return null;
        }

        _activeRequest(mon, slot) {
            const side = this.sides[mon.side];
            const forced = mon.volatiles.forced || null;
            const bench = this._benchOf(mon.side);
            const moves = mon.moves.map((mv, i) => {
                const info = this.moveInfo(mv.rec);
                const tt = this.targetTypeFor(mon, info);
                const to = this._targetOptions(mon, tt);
                return { index: i, name: mv.name, type: mv.rec.type, category: mv.rec.damage_class, power: mv.rec.power, accuracy: mv.rec.accuracy,
                    pp: mv.pp, maxPp: mv.maxPp, targetType: tt, needsTarget: to.needs, targets: to.targets, disabledReason: forced ? 'Locked in' : this._moveRestriction(mon, mv) };
            });
            const struggle = !forced && moves.every((m) => m.disabledReason);
            const megaForme = !mon.mega && !side.megaUsed && this.data.megaFormeFor(mon.baseRec.Name, mon.item) && this.itemActive(mon) ? this.data.megaFormeFor(mon.baseRec.Name, mon.item) : null;
            return {
                slot, teamIdx: mon.teamIdx, name: mon.name, hp: mon.hp, maxHp: mon.maxHp, forced: forced ? { kind: forced.kind, move: forced.move } : null,
                moves, struggle: struggle ? { index: -1, name: 'Struggle', needsTarget: false, targets: [], targetType: 'randomNormal' } : null,
                canSwitch: !forced && !this._isTrapped(mon) && bench.length > 0, trapped: this._isTrapped(mon),
                canMega: !!megaForme, megaForme: megaForme ? megaForme.Name : null,
                canTera: !!(this.rules.tera && mon.teraType && !mon.terastallized && !side.teraUsed && !mon.mega)
            };
        }

        _moveRequest(sideIdx) {
            const side = this.sides[sideIdx];
            return { type: 'move', side: sideIdx, turn: this.turn,
                active: side.active.map((m, slot) => (m && !m.fainted ? this._activeRequest(m, slot) : null)),
                bench: this._benchOf(sideIdx).map((m) => ({ teamIdx: m.teamIdx, name: m.name, hp: m.hp, maxHp: m.maxHp, status: m.status })) };
        }

        choose(sideIdx, choice) {
            if (this.ended) return { ok: false, error: 'The battle is over' };
            const p = this.pending;
            if (!p || !p.sides.includes(sideIdx)) return { ok: false, error: 'Not waiting for a choice from side ' + sideIdx };
            if (p.got[sideIdx] !== undefined) return { ok: false, error: 'Side ' + sideIdx + ' already chose' };
            let v;
            try { v = this._validate(p, sideIdx, choice); } catch (e) { return { ok: false, error: 'Invalid choice: ' + e.message }; }
            if (!v.ok) return v;
            p.got[sideIdx] = v.value;
            this.choiceHistory.push({ side: sideIdx, choice: JSON.parse(JSON.stringify(choice)) });
            if (p.sides.every((s) => p.got[s] !== undefined)) this._advance(p.got);
            return { ok: true };
        }

        _validate(p, sideIdx, choice) {
            const side = this.sides[sideIdx];
            if (p.type === 'preview') {
                const order = Array.isArray(choice) ? choice : choice && choice.order;
                const need = Math.min(this.rules.bring, side.team.length);
                if (!Array.isArray(order) || order.length !== need) return { ok: false, error: 'Choose exactly ' + need + ' Pokemon (first ' + this.rules.leads + ' lead)' };
                const seen = new Set();
                for (const i of order) {
                    if (!Number.isInteger(i) || i < 0 || i >= side.team.length) return { ok: false, error: 'Invalid team index ' + i };
                    if (seen.has(i)) return { ok: false, error: 'Duplicate team index ' + i };
                    seen.add(i);
                }
                return { ok: true, value: order.slice() };
            }
            if (p.type === 'switch') {
                const slots = p.slots[sideIdx]; const req = this._switchRequest(sideIdx, slots);
                const arr = Array.isArray(choice) ? choice : choice && choice.picks;
                if (!Array.isArray(arr)) return { ok: false, error: 'Expected an array of team indexes' };
                const picks = slots.map((s, i) => { const c = arr[i]; return c == null ? null : (typeof c === 'object' ? c.teamIdx : c); });
                const chosen = picks.filter((x) => x != null);
                if (chosen.length !== req.count) return { ok: false, error: 'Must send in exactly ' + req.count + ' Pokemon' };
                if (new Set(chosen).size !== chosen.length) return { ok: false, error: 'Duplicate replacement' };
                for (const t of chosen) if (!req.bench.some((b) => b.teamIdx === t)) return { ok: false, error: 'Team index ' + t + ' cannot be sent in' };
                return { ok: true, value: picks };
            }
            // move phase
            const req = this._moveRequest(sideIdx);
            const arr = Array.isArray(choice) ? choice : choice && choice.decisions;
            if (!Array.isArray(arr)) return { ok: false, error: 'Expected one decision per active slot' };
            const out = [null, null]; const switchTargets = new Set(); let megas = 0, teras = 0;
            for (let slot = 0; slot < 2; slot++) {
                const ar = req.active[slot]; const d = arr[slot];
                if (!ar) { if (d && d.kind && d.kind !== 'pass') return { ok: false, error: 'Slot ' + slot + ' has no active Pokemon' }; continue; }
                if (!d || !d.kind || d.kind === 'pass') return { ok: false, error: 'Slot ' + slot + ' needs a decision' };
                if (d.kind === 'switch') {
                    if (!ar.canSwitch) return { ok: false, error: ar.name + ' cannot switch' + (ar.trapped ? ' (trapped)' : '') };
                    if (!req.bench.some((b) => b.teamIdx === d.teamIdx)) return { ok: false, error: 'Cannot switch to ' + d.teamIdx };
                    if (switchTargets.has(d.teamIdx)) return { ok: false, error: 'Both slots switch to the same Pokemon' };
                    switchTargets.add(d.teamIdx); out[slot] = { kind: 'switch', teamIdx: d.teamIdx }; continue;
                }
                if (d.kind === 'forced') {
                    if (!ar.forced) return { ok: false, error: ar.name + ' is not locked into a move' };
                    out[slot] = { kind: 'forced' }; continue;
                }
                if (d.kind !== 'move') return { ok: false, error: 'Unknown decision kind ' + d.kind };
                if (ar.forced) return { ok: false, error: ar.name + ' must use its locked move' };
                let mvReq;
                if (d.moveIndex === -1) { if (!ar.struggle) return { ok: false, error: ar.name + ' still has usable moves' }; mvReq = ar.struggle; }
                else {
                    mvReq = ar.moves[d.moveIndex];
                    if (!mvReq) return { ok: false, error: 'No move at index ' + d.moveIndex };
                    if (mvReq.disabledReason) return { ok: false, error: mvReq.name + ' cannot be used: ' + mvReq.disabledReason };
                }
                let target = null;
                if (mvReq.needsTarget && mvReq.targets.length) {
                    if (!d.target || !mvReq.targets.some((t) => t.side === d.target.side && t.slot === d.target.slot)) return { ok: false, error: mvReq.name + ' needs a valid target' };
                    target = { side: d.target.side, slot: d.target.slot };
                }
                if (d.mega) { if (!ar.canMega) return { ok: false, error: ar.name + ' cannot Mega Evolve' }; megas++; }
                if (d.tera) { if (!ar.canTera) return { ok: false, error: ar.name + ' cannot Terastallize' }; teras++; }
                if (d.mega && d.tera) return { ok: false, error: 'A Pokemon cannot Mega Evolve and Terastallize' };
                out[slot] = { kind: 'move', moveIndex: d.moveIndex, target, mega: !!d.mega, tera: !!d.tera };
            }
            if (megas > 1) return { ok: false, error: 'Only one Pokemon per side can Mega Evolve' };
            if (teras > 1) return { ok: false, error: 'Only one Pokemon per side can Terastallize' };
            return { ok: true, value: out };
        }

        // ---------------------------------------------------------------- main flow (generator)
        * _main() {
            this.addLog('start', 'Battle start. Seed: ' + this.seed + '. ' + this.sides[0].name + ' vs ' + this.sides[1].name);
            const pv = yield { type: 'preview', sides: [0, 1] };
            [0, 1].forEach((i) => {
                const side = this.sides[i];
                side.bring = pv[i].map((t) => side.team[t]);
                this.addLog('preview', side.name + ' brings: ' + side.bring.map((m) => m.name).join(', ') + ' (leads: ' + side.bring.slice(0, this.rules.leads).map((m) => m.name).join(', ') + ')');
            });
            const entering = [];
            for (let slot = 0; slot < this.rules.leads; slot++) [0, 1].forEach((i) => { const m = this.sides[i].bring[slot]; if (m) entering.push({ mon: m, slot }); });
            this._enter(entering, 'lead');
            if (this._checkWin()) return;
            while (!this.ended) {
                this.turn++;
                this.addLog('turn', '=== Turn ' + this.turn + ' ===');
                const choices = yield { type: 'move', sides: [0, 1] };
                yield* this._resolveTurn(choices);
                if (this.ended) return;
                yield* this._replacementPhase();
                if (this.ended) return;
                if (this.turn >= this.rules.turnLimit) {
                    this.addLog('end', 'Turn limit (' + this.rules.turnLimit + ') reached. The battle ends in a tie.');
                    this._end('tie');
                    return;
                }
            }
        }

        _end(winner) {
            this.ended = true; this.winner = winner;
            if (winner === 'tie') this.addLog('win', 'The battle ended in a tie.');
            else this.addLog('win', this.sides[winner].name + ' won the battle!');
        }

        _checkWin() {
            if (this.ended) return true;
            if (this.phase === 'preview' || !this.sides[0].bring.length) return false;
            const alive = [0, 1].map((i) => this.sides[i].bring.some((m) => !m.fainted));
            if (alive[0] && alive[1]) return false;
            if (!alive[0] && !alive[1]) this._end('tie'); else this._end(alive[0] ? 0 : 1);
            return true;
        }

        * _replacementPhase() {
            const slotsBySide = {}; const sides = [];
            [0, 1].forEach((i) => {
                const empty = [0, 1].filter((s) => !this.sides[i].active[s]);
                if (empty.length && this._benchOf(i).length) { slotsBySide[i] = empty; sides.push(i); }
            });
            if (!sides.length) return;
            const got = yield { type: 'switch', sides, slots: slotsBySide };
            const entering = [];
            sides.forEach((i) => slotsBySide[i].forEach((slot, k) => { const t = got[i][k]; if (t != null) entering.push({ mon: this.sides[i].team[t], slot }); }));
            this._enter(entering, 'replace');
            this._checkWin();
        }

        // ---------------------------------------------------------------- entering / leaving the field
        /** Order mons by effective speed (Trick Room reverses). Exact ties are resolved with the seeded RNG and logged. */
        _orderBySpeed(items, monOf) {
            const tr = !!this.field.trickRoom;
            const withSpeed = items.map((it) => ({ it, spe: this.effectiveSpeed(monOf(it)) }));
            withSpeed.sort((a, b) => (tr ? a.spe - b.spe : b.spe - a.spe));
            const out = [];
            for (let i = 0; i < withSpeed.length;) {
                let j = i; while (j < withSpeed.length && withSpeed[j].spe === withSpeed[i].spe) j++;
                let grp = withSpeed.slice(i, j).map((x) => x.it);
                if (grp.length > 1) {
                    grp = this.rng.shuffle(grp);
                    this.addLog('rng', '[random] speed tie (' + withSpeed[i].spe + '): order ' + grp.map((g) => monOf(g).name).join(' > '), { rng: { label: 'speed tie', order: grp.map((g) => monOf(g).uid) } });
                }
                out.push(...grp); i = j;
            }
            return out;
        }

        /** Put several Pokemon on the field at once (leads, replacements), then run their entry effects in speed order. */
        _enter(list, mode, opts) {
            list.forEach(({ mon, slot }) => {
                const side = this.sides[mon.side];
                mon.slot = slot; side.active[slot] = mon;
                mon.activeTurns = 0; mon.moveActions = 0; mon.movedThisTurn = false;
                if (opts && opts.pass) { Object.assign(mon.boosts, opts.pass.boosts); mon.critStage = opts.pass.critStage; mon.volatiles = Object.assign({}, opts.pass.volatiles); }
                this.addLog('switch', (mode === 'lead' ? side.name + ' sent out ' : side.name + ' sent in ') + mon.name + '! (' + mon.hp + '/' + mon.maxHp + ' HP)', { mon: mon.uid });
            });
            this._orderBySpeed(list, (x) => x.mon).forEach(({ mon }) => { if (!mon.fainted && mon.slot !== null) this._onEnter(mon); });
        }

        _onEnter(mon) {
            this._applyHazards(mon);
            if (mon.fainted) return;
            const ab = this.abilityKey(mon);
            const ah = Effects.ABILITY_HOOKS[ab];
            if (ah && ah.onSwitchIn) ah.onSwitchIn(this, mon);
            else if (mon.ability && !Effects.IMPLEMENTED_ABILITIES.has(ab)) this.noteUnimplemented('ability', mon.ability, 'non-damage effects not implemented yet (damage modifiers, if any, come from BattleCalc)');
            const ik = this.itemKey(mon);
            const ih = Effects.ITEM_HOOKS[ik];
            if (ih && ih.onSwitchIn) ih.onSwitchIn(this, mon);
            else if (ik && !Effects.IMPLEMENTED_ITEMS.has(ik) && !this.data.megaStones.has(ik)) this.noteUnimplemented('item', mon.item, 'effects not implemented yet (damage modifiers, if any, come from BattleCalc)');
        }

        _applyHazards(mon) {
            const c = this.sides[mon.side].cond;
            if (c.stealthRock) {
                const mod = this.env.BC.getTypeModifier('Rock', this.typesOf(mon));
                this.damage(mon, Math.max(1, Math.floor(mon.maxHp * mod / 8)), 'Pointed stones dug into ' + mon.name + '!');
                if (mon.fainted) return;
            }
            if (!this.isGrounded(mon)) return;
            if (c.spikes) {
                const d = c.spikes === 1 ? 8 : c.spikes === 2 ? 6 : 4;
                this.damage(mon, Math.max(1, Math.floor(mon.maxHp / d)), mon.name + ' was hurt by the spikes!');
                if (mon.fainted) return;
            }
            if (c.toxicSpikes) {
                if (this.hasType(mon, 'Poison')) { c.toxicSpikes = 0; this.addLog('field', mon.name + ' absorbed the Toxic Spikes!'); }
                else this.setStatus(mon, c.toxicSpikes >= 2 ? 'tox' : 'psn', null, 'toxic spikes');
            }
            if (c.stickyWeb) { this.addLog('field', mon.name + ' was caught in a sticky web!'); this.boost(mon, { spe: -1 }, null, 'sticky web'); }
        }

        _switchOut(mon, opts) {
            const side = this.sides[mon.side];
            const slot = mon.slot;
            this.addLog('switch', mon.name + ' was withdrawn.', { mon: mon.uid });
            // anything tied to this Pokemon on the field ends
            this.allActive().forEach((o) => {
                if (o.volatiles.partialTrap && o.volatiles.partialTrap.source === mon) delete o.volatiles.partialTrap;
                if (o.volatiles.trapped && o.volatiles.trapped.source === mon) delete o.volatiles.trapped;
            });
            const passed = opts && opts.pass ? { boosts: Object.assign({}, mon.boosts), critStage: mon.critStage, volatiles: {} } : null;
            if (passed) ['substitute', 'leechSeed', 'confusion', 'perish', 'focusEnergy'].forEach((k) => { if (mon.volatiles[k]) passed.volatiles[k] = mon.volatiles[k]; });
            mon.slot = null; side.active[slot] = null;
            mon.volatiles = {}; mon.boosts = NO_BOOSTS(); mon.critStage = 0; mon.toxicN = mon.status === 'tox' ? 1 : 0;
            mon.moveActions = 0; mon.lastMove = null; mon.protectCount = 0; mon.timesHit = 0; mon.abilitySuppressed = false;
            if (mon.mega) { /* stays Mega until it faints */ }
            return passed;
        }

        _switchOutIn(mon, to, opts) {
            const slot = mon.slot;
            const passed = this._switchOut(mon, opts);
            this._enter([{ mon: to, slot }], 'switch', passed ? { pass: passed } : null);
        }

        _doMega(mon) {
            const side = this.sides[mon.side];
            const forme = this.data.megaFormeFor(mon.baseRec.Name, mon.item);
            if (!forme || mon.mega || side.megaUsed || !this.itemActive(mon)) return;
            this.addLog('mega', mon.name + "'s " + mon.item + ' is reacting to the Mega Ring!', { mon: mon.uid });
            mon.speciesRec = forme; mon.mega = true; side.megaUsed = true;
            mon.types = speciesTypes(forme);
            const ab = Array.isArray(forme.Ability) ? forme.Ability[0] : forme.Ability;
            if (ab) { mon.ability = ab; mon.abilitySuppressed = false; }
            this._recalcStats(mon, false);
            this.addLog('mega', mon.name + ' Mega Evolved into ' + forme.Name + '!', { mon: mon.uid });
            const key = norm(ab);
            const ah = Effects.ABILITY_HOOKS[key];
            if (ah && ah.onSwitchIn) ah.onSwitchIn(this, mon);
            else if (ab && !Effects.IMPLEMENTED_ABILITIES.has(key)) this.noteUnimplemented('ability', ab, 'non-damage effects not implemented yet (damage modifiers, if any, come from BattleCalc)');
        }

        _doTera(mon) {
            const side = this.sides[mon.side];
            if (!this.rules.tera || !mon.teraType || mon.terastallized || side.teraUsed || mon.mega) return;
            mon.terastallized = true; side.teraUsed = true;
            this.addLog('tera', mon.name + ' Terastallized into the ' + mon.teraType + ' type!', { mon: mon.uid });
        }

        // ---------------------------------------------------------------- fainting / damage / healing / boosts / status
        faint(mon) {
            if (mon.fainted) return;
            mon.hp = 0; mon.fainted = true;
            this.addLog('faint', mon.name + ' fainted!', { mon: mon.uid });
            const slot = mon.slot;
            if (slot !== null) this.sides[mon.side].active[slot] = null;
            this.allActive().forEach((o) => {
                if (o.volatiles.partialTrap && o.volatiles.partialTrap.source === mon) delete o.volatiles.partialTrap;
                if (o.volatiles.trapped && o.volatiles.trapped.source === mon) delete o.volatiles.trapped;
            });
            mon.slot = null; mon.volatiles = {}; mon.boosts = NO_BOOSTS(); mon.status = null; mon.statusTurns = 0; mon.toxicN = 0;
            if (mon.mega) { // forme reverts on faint (the side keeps its used Mega Evolution)
                mon.speciesRec = mon.baseRec; mon.types = speciesTypes(mon.baseRec); mon.mega = false; mon.ability = mon.baseAbility;
                this._recalcStats(mon, false); mon.hp = 0;
            }
            mon.terastallized = false;
        }

        /** Direct HP loss (not a move hit). Returns the HP actually lost. */
        damage(mon, amount, text) {
            if (mon.fainted || amount <= 0) return 0;
            const dealt = Math.min(mon.hp, amount);
            mon.hp -= dealt;
            if (text) this.addLog('damage', text + ' (' + mon.hp + '/' + mon.maxHp + ' HP)', { mon: mon.uid, amount: dealt });
            if (mon.hp <= 0) this.faint(mon);
            return dealt;
        }
        heal(mon, amount, text) {
            if (mon.fainted || amount <= 0 || mon.hp >= mon.maxHp) return 0;
            const got = Math.min(mon.maxHp - mon.hp, amount);
            mon.hp += got;
            if (text) this.addLog('heal', text + ' (' + mon.hp + '/' + mon.maxHp + ' HP)', { mon: mon.uid, amount: got });
            return got;
        }

        /** Stat stage changes. changes: { atk: +1, ... }. source: the acting Pokemon (or null). Returns true if any stat changed. */
        boost(mon, changes, source, cause) {
            if (mon.fainted) return false;
            let any = false;
            Object.keys(changes).forEach((k) => {
                if (k === 'crit') return;
                const cur = mon.boosts[k];
                const next = Math.max(-6, Math.min(6, cur + changes[k]));
                const delta = next - cur;
                if (changes[k] === 0) return;
                if (delta === 0) { this.addLog('boost', mon.name + "'s " + STAT_NAMES[k] + " won't go any " + (changes[k] > 0 ? 'higher' : 'lower') + '!'); return; }
                mon.boosts[k] = next; any = true; if (delta > 0) mon.statsRaisedTurn = this.turn;
                const mag = Math.abs(delta);
                this.addLog('boost', mon.name + "'s " + STAT_NAMES[k] + ' ' + (delta > 0 ? (mag >= 3 ? 'rose drastically' : mag === 2 ? 'rose sharply' : 'rose') : (mag >= 3 ? 'fell severely' : mag === 2 ? 'harshly fell' : 'fell')) + '!', { mon: mon.uid, stat: k, delta });
            });
            return any;
        }

        /** Can this Pokemon get this major status? Returns null if allowed or a reason string. */
        statusBlocker(mon, status, source) {
            if (mon.fainted) return 'fainted';
            if (mon.status) return 'already has a status condition';
            const types = this.typesOf(mon);
            if (status === 'brn' && types.includes('Fire')) return 'Fire types cannot be burned';
            if (status === 'par' && types.includes('Electric')) return 'Electric types cannot be paralyzed';
            if ((status === 'psn' || status === 'tox') && (types.includes('Poison') || types.includes('Steel'))) return 'Poison and Steel types cannot be poisoned';
            if (status === 'frz' && (types.includes('Ice') || this.field.weather === 'sun')) return types.includes('Ice') ? 'Ice types cannot be frozen' : 'it is too sunny to freeze';
            if (this.isGrounded(mon)) {
                if (this.field.terrain === 'misty') return 'Misty Terrain protects grounded Pokemon';
                if (status === 'slp' && this.field.terrain === 'electric') return 'Electric Terrain keeps grounded Pokemon awake';
            }
            if (mon.volatiles.substitute && source && source !== mon) return 'it has a substitute';
            return null;
        }

        setStatus(mon, status, source, cause, opts) {
            const why = this.statusBlocker(mon, status, source);
            if (why) { if (!(opts && opts.quiet)) this.addLog('fail', "It doesn't affect " + mon.name + ' (' + why + ').'); return false; }
            mon.status = status; mon.toxicN = status === 'tox' ? 1 : 0;
            if (status === 'slp') mon.statusTurns = (opts && opts.turns) ? opts.turns + 1 : 1 + this.random(3, 'sleep duration (1-3 turns)') + 1; // time = 2..4 (Showdown); counts down on each move attempt
            this.addLog('status', mon.name + ' ' + STATUS_TEXT[status] + '!', { mon: mon.uid, status });
            return true;
        }
        cureStatus(mon, text) {
            if (!mon.status) return;
            mon.status = null; mon.statusTurns = 0; mon.toxicN = 0;
            this.addLog('status', text || (mon.name + ' was cured of its status condition.'), { mon: mon.uid });
        }

        // ---------------------------------------------------------------- turn resolution
        * _resolveTurn(choices) {
            this.queue = []; this.selfSwitches = [];
            this.allActive().forEach((m) => { m.movedThisTurn = false; });
            [0, 1].forEach((si) => [0, 1].forEach((slot) => {
                const d = choices[si][slot]; const mon = this.sides[si].active[slot];
                if (!d || !mon) return;
                if (d.kind === 'switch') { this.queue.push({ type: 'switch', mon, to: this.sides[si].team[d.teamIdx] }); return; }
                if (d.mega) this.queue.push({ type: 'mega', mon });
                if (d.tera) this.queue.push({ type: 'tera', mon });
                this.queue.push(this._moveAction(mon, d));
            }));
            this.queue.forEach((a) => { a.tie = this.rng.next(); });
            this._sortQueue(true);
            while (this.queue.length) {
                this._sortQueue(false);
                const a = this.queue.shift();
                yield* this._runAction(a);
                yield* this._processSelfSwitches();
                if (this._checkWin()) return;
            }
            this._residual();
            if (this._checkWin()) return;
            this._endTurn();
        }

        _moveAction(mon, d) {
            if (d.kind === 'forced') { const f = mon.volatiles.forced; return { type: 'move', mon, forced: f, rec: this.data.move(f.move) || this.data.move('Struggle'), mv: mon.moves.find((m) => m.name === f.move) || null, target: f.target || null }; }
            if (d.moveIndex === -1) return { type: 'move', mon, struggle: true, rec: this.data.move('Struggle'), target: null };
            const mv = mon.moves[d.moveIndex];
            return { type: 'move', mon, mv, rec: mv.rec, target: d.target };
        }

        _movePriority(a) {
            const info = this.moveInfo(a.rec);
            let pri = info.priority;
            const h = Effects.ABILITY_HOOKS[this.abilityKey(a.mon)];
            if (h && h.onModifyPriority) pri = h.onModifyPriority(this, a.mon, info, pri);
            const ih = Effects.ITEM_HOOKS[this.itemKey(a.mon)];
            if (ih && ih.onModifyPriority) pri = ih.onModifyPriority(this, a.mon, info, pri);
            return pri;
        }

        _sortQueue(first) {
            const tr = !!this.field.trickRoom;
            this.queue.forEach((a) => {
                const rank = a.type === 'switch' ? 0 : (a.type === 'mega' || a.type === 'tera') ? 1 : 2;
                a.k = { rank, pri: rank === 2 ? this._movePriority(a) : 0, spe: this.effectiveSpeed(a.mon) };
            });
            this.queue.sort((a, b) => {
                const x = a.k, y = b.k;
                if (x.rank !== y.rank) return x.rank - y.rank;
                if (x.pri !== y.pri) return y.pri - x.pri;
                if (x.spe !== y.spe) return tr ? x.spe - y.spe : y.spe - x.spe;
                return a.tie - b.tie;
            });
            if (first) {
                for (let i = 0; i + 1 < this.queue.length; i++) {
                    const x = this.queue[i].k, y = this.queue[i + 1].k;
                    if (x.rank === y.rank && x.pri === y.pri && x.spe === y.spe && x.rank !== 1) {
                        this.addLog('rng', '[random] speed tie (' + x.spe + '): ' + this.queue[i].mon.name + ' acts before ' + this.queue[i + 1].mon.name, { rng: { label: 'speed tie' } });
                    }
                }
            }
        }

        * _runAction(a) {
            const mon = a.mon;
            if (mon.fainted || mon.slot === null) return;
            if (a.type === 'switch') {
                if (a.to.fainted || a.to.slot !== null) return;
                this._switchOutIn(mon, a.to); return;
            }
            if (a.type === 'mega') { this._doMega(mon); return; }
            if (a.type === 'tera') { this._doTera(mon); return; }
            this._runMove(a);
        }

        * _processSelfSwitches() {
            while (this.selfSwitches.length && !this.ended) {
                const s = this.selfSwitches.shift();
                const mon = s.mon;
                if (mon.fainted || mon.slot === null || !this._benchOf(mon.side).length) continue;
                const got = yield { type: 'switch', sides: [mon.side], slots: { [mon.side]: [mon.slot] } };
                const to = this.sides[mon.side].team[got[mon.side][0]];
                this._switchOutIn(mon, to, s.pass ? { pass: true } : null);
            }
        }

        // ---------------------------------------------------------------- one move action
        _runMove(a) {
            const mon = a.mon;
            mon.movedThisTurn = true;
            if (a.forced && a.forced.kind === 'recharge') {
                delete mon.volatiles.forced;
                this.addLog('move', mon.name + ' must recharge!'); return;
            }
            let rec = a.rec, mv = a.mv || null, target = a.target;
            const struggle = !!a.struggle;
            if (mon.volatiles.encore && !struggle && rec.name !== mon.volatiles.encore.move) {
                const m2 = mon.moves.find((m) => m.name === mon.volatiles.encore.move);
                if (m2 && m2.pp > 0) { mv = m2; rec = m2.rec; target = null; }
            }
            if (!this._beforeMove(mon, rec)) return;
            if (mv) mv.pp = Math.max(0, mv.pp - 1);
            mon.moveActions++; mon.lastMove = rec.name;
            if (!struggle && this.itemActive(mon) && /^choice(band|scarf|specs)$/.test(this.itemKey(mon))) mon.volatiles.choiceLock = { move: rec.name };
            this._useMove(mon, rec, target, { struggle });
        }

        /** Pre-move checks in Showdown's priority order. Returns false if the Pokemon cannot move. */
        _beforeMove(mon, rec) {
            const v = mon.volatiles; const info = this.moveInfo(rec);
            if (mon.status === 'slp') {
                mon.statusTurns--;
                if (mon.statusTurns <= 0) { this.cureStatus(mon, mon.name + ' woke up!'); }
                else { this.addLog('cant', mon.name + ' is fast asleep.'); return false; }
            }
            if (mon.status === 'frz') {
                if (this.randomChance(1, 5, mon.name + ' thaws out')) this.cureStatus(mon, mon.name + ' thawed out!');
                else { this.addLog('cant', mon.name + ' is frozen solid!'); return false; }
            }
            if (v.flinch) { delete v.flinch; this.addLog('cant', mon.name + ' flinched and couldn\'t move!'); return false; }
            if (v.disable && v.disable.move === rec.name) { this.addLog('cant', mon.name + "'s " + rec.name + ' is disabled!'); return false; }
            if (v.taunt && info.isStatus) { this.addLog('cant', mon.name + ' can\'t use ' + rec.name + ' after the taunt!'); return false; }
            if (this.foesOf(mon).some((f) => f.volatiles.imprison && f.moves.some((m) => m.name === rec.name))) { this.addLog('cant', mon.name + " can't use the sealed " + rec.name + '!'); return false; }
            if (v.confusion) {
                v.confusion.turns--;
                if (v.confusion.turns <= 0) { delete v.confusion; this.addLog('status', mon.name + ' snapped out of its confusion!'); }
                else {
                    this.addLog('status', mon.name + ' is confused!');
                    if (this.randomChance(1, 3, mon.name + ' hurts itself in confusion')) {
                        this._confusionHit(mon);
                        return false;
                    }
                }
            }
            if (v.infatuation) {
                this.addLog('status', mon.name + ' is in love with ' + v.infatuation.sourceName + '!');
                if (this.randomChance(1, 2, mon.name + ' is immobilized by love')) { this.addLog('cant', mon.name + ' is immobilized by love!'); return false; }
            }
            if (mon.status === 'par') {
                if (this.randomChance(1, 4, mon.name + ' is fully paralyzed')) { this.addLog('cant', mon.name + " is paralyzed! It can't move!"); return false; }
            }
            return true;
        }

        /** Confusion self-hit: typeless 40 BP physical, own Attack/Defense with stages, no crit, no STAB/type, 85-100% roll. */
        _confusionHit(mon) {
            const A = this.env.BC.getBoostValue(mon.stats.atk, mon.boosts.atk), D = this.env.BC.getBoostValue(mon.stats.def, mon.boosts.def);
            let base = Math.floor(Math.floor(Math.floor(2 * mon.level / 5 + 2) * 40 * A / D) / 50) + 2;
            const r = this.random(16, 'confusion damage roll');
            const dmg = Math.max(1, Math.floor(base * (85 + r) / 100));
            this.damage(mon, dmg, mon.name + ' hurt itself in its confusion!');
        }

        _fail(user, text) { this.addLog('fail', text || 'But it failed!'); return false; }

        _defaultTarget(user, ttype) {
            const foes = this.foesOf(user);
            if (!foes.length) return null;
            return foes.length === 1 ? { side: foes[0].side, slot: foes[0].slot } : (() => { const f = foes[this.random(foes.length, 'random target')]; return { side: f.side, slot: f.slot }; })();
        }

        _useMove(user, rec, targetSpec, ctx) {
            const info = this.moveInfo(rec);
            const ttype = ctx.struggle ? 'randomNormal' : this.targetTypeFor(user, info);
            this.addLog('move', user.name + ' used ' + rec.name + '!', { mon: user.uid, move: rec.name });
            if ((info.hand.firstTurnOnly || (info.eff.protection && info.eff.protection.firstTurnOnly)) && user.moveActions !== 1) return this._fail(user);
            if (info.hand.unimplemented) { this.noteUnimplemented('move', rec.name, info.hand.unimplemented); return this._fail(user, 'But it failed! (not implemented yet)'); }
            if (!info.described) {
                this.noteUnimplemented('move', rec.name, 'no structured effect data in moves.json and no hand-written entry; description: "' + (rec.short_descripton || '') + '"');
                if (info.isStatus) return this._fail(user, 'But nothing happened! (not implemented yet)');
            }
            if (info.eff.charge) { this.noteUnimplemented('move', rec.name, 'two-turn (charge) moves are not implemented yet'); return this._fail(user, 'But it failed! (not implemented yet)'); }
            if (info.eff.protection) return this._doProtect(user, info);
            if (['self', 'allySide', 'foeSide', 'field'].includes(ttype)) return this._useUntargeted(user, info, ttype);
            return this._useTargeted(user, rec, info, ttype, targetSpec, ctx);
        }

        _stallCheck(mon) {
            const pending = this.queue.some((a) => a.type === 'move' || a.type === 'switch');
            if (!pending) return false;
            const n = mon.protectCount;
            const ok = n === 0 ? true : this.randomChance(1, Math.pow(3, Math.min(n, 6)), mon.name + ' consecutive protection');
            mon.stallUsedTurn = this.turn;
            if (ok) { mon.protectCount++; return true; }
            mon.protectCount = 0; return false;
        }

        _doProtect(user, info) {
            const p = info.eff.protection;
            if (!this._stallCheck(user)) return this._fail(user);
            if (p.class === 'survive') { user.volatiles.endure = true; this.addLog('protect', user.name + ' braced itself!'); return true; }
            if (p.scope === 'team') {
                const c = this.sides[user.side].cond; c.guards = c.guards || [];
                c.guards.push({ cls: p.class, owner: user, name: info.rec.name });
                this.addLog('protect', info.rec.name + ' protected ' + this.sides[user.side].name + "'s team!");
                return true;
            }
            user.volatiles.protect = { cls: p.class, onContact: p.onContact || null, name: info.rec.name };
            this.addLog('protect', user.name + ' protected itself!');
            return true;
        }

        /** Returns true if `target` is protected from this move (and applies on-contact punishments). */
        _checkProtect(user, target, info, ttype) {
            if (target === user) return false;
            if (info.bypassProtect) {
                if (info.hand.breaksProtect) this._breakProtect(target);
                return false;
            }
            const isStatus = info.isStatus; const spread = ttype === 'allAdjacentFoes' || ttype === 'allAdjacent';
            const guards = this.sides[target.side].cond.guards || [];
            for (const g of guards) {
                let blocks = false;
                if (g.cls === 'multi_target_only') blocks = spread && user.side !== target.side;
                else if (g.cls === 'priority_only') blocks = user.side !== target.side && this._movePriority({ mon: user, rec: info.rec }) > 0;
                else if (g.cls === 'damage_only') blocks = !isStatus;
                else if (g.cls === 'status_only') blocks = isStatus && user.side !== target.side;
                else if (g.cls === 'full') blocks = true;
                if (blocks) { this.addLog('protect', target.name + ' was protected by ' + g.name + '!'); return true; }
            }
            const p = target.volatiles.protect;
            if (!p) return false;
            const blocks = p.cls === 'full' || (p.cls === 'damage_only' && !isStatus) || (p.cls === 'status_only' && isStatus);
            if (!blocks) return false;
            this.addLog('protect', target.name + ' protected itself!');
            if (info.contact && p.onContact) {
                const oc = p.onContact;
                if (oc.statChanges) oc.statChanges.forEach((s) => this.boost(user, { [s.stat]: s.stages }, target, p.name));
                if (oc.damage && oc.damage.of === 'attacker_max_hp') this.damage(user, Math.max(1, Math.floor(user.maxHp * oc.damage.fraction[0] / oc.damage.fraction[1])), user.name + ' was hurt by ' + p.name);
                if (oc.status === 'poison') this.setStatus(user, 'psn', target, p.name);
            }
            return true;
        }

        _breakProtect(target) {
            const p = target.volatiles.protect; const g = this.sides[target.side].cond.guards;
            if (p) { delete target.volatiles.protect; this.addLog('protect', target.name + "'s protection was broken!"); }
            if (g && g.length) { this.sides[target.side].cond.guards = []; this.addLog('protect', "The team's protection was broken!"); }
        }

        _redirect(user, info, original) {
            if (original.side === user.side) return original;
            const cands = this.sides[original.side].active.filter((m) => m && !m.fainted && m !== user && (m.volatiles.followMe || (m.volatiles.ragePowder && !this.hasType(user, 'Grass'))));
            if (!cands.length) return original;
            cands.sort((a, b) => ((a.volatiles.followMe || a.volatiles.ragePowder).order - (b.volatiles.followMe || b.volatiles.ragePowder).order));
            const r = cands[0];
            if (r !== original) this.addLog('redirect', r.name + ' became the center of attention!');
            return r;
        }

        _resolveTargets(user, info, ttype, spec) {
            const foes = this.foesOf(user).sort((a, b) => a.slot - b.slot);
            const ally = this.allyOf(user);
            if (ttype === 'normal') {
                let t = spec ? this.sides[spec.side].active[spec.slot] : null;
                if (!t || t.fainted) {
                    if (!foes.length) return { fail: 'But there was no target...' };
                    t = foes.length === 1 ? foes[0] : foes[this.random(foes.length, 'retarget')];
                    if (spec) this.addLog('retarget', user.name + ' switched targets to ' + t.name + '.');
                }
                return { list: [this._redirect(user, info, t)] };
            }
            if (ttype === 'adjacentAlly') return ally ? { list: [ally] } : { fail: 'But it failed! (no ally)' };
            if (ttype === 'allAdjacentFoes') return foes.length ? { list: foes } : { fail: 'But there was no target...' };
            if (ttype === 'allAdjacent') { const l = foes.concat(ally ? [ally] : []); return l.length ? { list: l } : { fail: 'But there was no target...' }; }
            if (ttype === 'randomNormal') return foes.length ? { list: [foes[this.random(foes.length, 'random foe')]] } : { fail: 'But there was no target...' };
            return { fail: 'But it failed!' };
        }

        _accuracyCheck(user, target, info) {
            const rec = info.rec;
            if (rec.accuracy == null || target === user) return true;
            let acc = rec.accuracy;
            const stage = Math.max(-6, Math.min(6, user.boosts.acc - target.boosts.eva));
            const table = [1, 4 / 3, 5 / 3, 2, 7 / 3, 8 / 3, 3];
            acc = stage >= 0 ? Math.floor(acc * table[stage]) : Math.floor(acc / table[-stage]);
            if (this.field.gravity) acc = Math.floor(acc * 5 / 3);
            acc = Math.min(100, acc);
            return this.randomChance(acc, 100, 'accuracy of ' + rec.name + ' vs ' + target.name);
        }

        // ---------------------------------------------------------------- non-targeted moves (self / side / field)
        _setWeather(w, turns, user, text) {
            if (this.field.weather === w) return false;
            this.field.weather = w; this.field.weatherTurns = turns;
            this.addLog('field', text);
            return true;
        }

        _useUntargeted(user, info, ttype) {
            const h = info.hand, eff = info.eff, rec = info.rec;
            const WEATHER_TEXT = { sun: 'The sunlight turned harsh!', rain: 'It started to rain!', sand: 'A sandstorm kicked up!', snow: 'It started to snow!', hail: 'It started to hail!' };
            const TERRAIN_TEXT = { electric: 'An electric current ran across the battlefield!', grassy: 'Grass grew to cover the battlefield!', misty: 'Mist swirled around the battlefield!', psychic: 'The battlefield got weird!' };
            if (h.weather) { if (!this._setWeather(h.weather, h.turns, user, WEATHER_TEXT[h.weather])) return this._fail(user); }
            else if (h.terrain) {
                if (this.field.terrain === h.terrain) return this._fail(user);
                this.field.terrain = h.terrain; this.field.terrainTurns = h.turns; this.addLog('field', TERRAIN_TEXT[h.terrain]);
            } else if (h.room) {
                const f = this.field;
                if (f[h.room]) {
                    if (!h.toggle) return this._fail(user);
                    f[h.room] = 0; this.addLog('field', 'The ' + rec.name + ' effect ended.');
                } else { f[h.room] = h.turns; this.addLog('field', user.name + ' used ' + rec.name + '! (' + h.turns + ' turns)'); }
            } else if (h.side) {
                const c = this.sides[user.side].cond;
                if (c[h.side]) return this._fail(user);
                if (h.requires === 'snow' && this.field.weather !== 'snow' && this.field.weather !== 'hail') return this._fail(user);
                c[h.side] = h.turns; this.addLog('field', rec.name + ' took effect on ' + this.sides[user.side].name + "'s side!");
            } else if (h.hazard) {
                const c = this.sides[1 - user.side].cond;
                if (h.max) { if ((c[h.hazard] || 0) >= h.max) return this._fail(user); c[h.hazard] = (c[h.hazard] || 0) + 1; }
                else { if (c[h.hazard]) return this._fail(user); c[h.hazard] = true; }
                this.addLog('field', rec.name + ' was set on ' + this.sides[1 - user.side].name + "'s side!");
            } else if (h.volatile === 'followMe' || h.volatile === 'ragePowder') {
                this.redirectCounter = (this.redirectCounter || 0) + 1;
                user.volatiles[h.volatile] = { order: this.redirectCounter };
                this.addLog('redirect', user.name + ' became the center of attention!');
            } else if (h.volatile === 'substitute') {
                const cost = Math.floor(user.maxHp / 4);
                if (user.volatiles.substitute) return this._fail(user, 'But it already has a substitute!');
                if (user.hp <= cost) return this._fail(user, 'But it does not have enough HP to make a substitute!');
                this.damage(user, cost); user.volatiles.substitute = { hp: cost };
                this.addLog('volatile', user.name + ' put in a substitute!');
            } else if (h.volatile === 'imprison') {
                if (user.volatiles.imprison) return this._fail(user);
                user.volatiles.imprison = true; this.addLog('volatile', user.name + ' sealed any moves its target shares with it!');
            } else if (h.volatile === 'perish') {
                const all = this.allActive(); let any = false;
                all.forEach((m) => { if (!m.volatiles.perish) { m.volatiles.perish = { turns: 4 }; any = true; } });
                if (!any) return this._fail(user);
                this.addLog('volatile', 'All Pokemon that heard the song will faint in three turns!');
            }
            if (info.key === 'rest') return this._rest(user);
            let applied = !!(h.weather || h.terrain || h.room || h.side || h.hazard || h.volatile);
            if (eff.statChanges || eff.status || eff.heal) {
                if (eff.heal) {
                    if (!this._applyHeal(user, user, info)) { if (!eff.statChanges && !eff.status) return this._fail(user); }
                    else applied = true;
                }
                this._applyEffectBlock(user, user, info, {}); applied = true;
            }
            if (eff.recoil && eff.recoil.of === 'max_hp' && info.key !== 'substitute') this.damage(user, Math.max(1, Math.round(user.maxHp * eff.recoil.fraction[0] / eff.recoil.fraction[1])), user.name + ' lost HP');
            if (eff.forceSwitch && eff.forceSwitch.target === 'user' && !user.fainted && this._benchOf(user.side).length) { this.selfSwitches.push({ mon: user, pass: !!eff.forceSwitch.passEffects }); applied = true; }
            if (!applied) { this.noteUnimplemented('move', rec.name, 'effect not covered by moves.json effects or the hand table'); return this._fail(user, 'But nothing happened! (not implemented yet)'); }
            return true;
        }

        _rest(user) {
            if (user.status === 'slp' || user.hp >= user.maxHp) return this._fail(user);
            if (user.status) this.cureStatus(user, user.name + ' was cured.');
            this.setStatus(user, 'slp', user, 'Rest', { turns: 2, force: true });
            this.heal(user, user.maxHp, user.name + ' slept and became healthy!');
            return true;
        }

        _applyHeal(user, target, info) {
            const h = info.eff.heal; const rec = info.rec;
            if (h.byStockpile || h.timing || h.delay || h.target === 'replacement' || h.of !== 'max_hp' || h.chance) {
                this.noteUnimplemented('move', rec.name, 'heal variant not implemented (' + Object.keys(h).join(', ') + ')'); return false;
            }
            let frac = h.fraction;
            if (h.weather) { const map = { sun: 'sun', rain: 'rain', sand: 'sandstorm', snow: 'hail', hail: 'hail' }; const k = this.field.weather && map[this.field.weather]; if (k && h.weather[k]) frac = h.weather[k]; else if (this.field.weather && h.weather.sun && !h.weather.sandstorm) frac = [1, 4]; }
            if (h.terrain && this.field.terrain && h.terrain[this.field.terrain]) frac = h.terrain[this.field.terrain];
            let list = [];
            if (h.target === 'user') list = [user];
            else if (h.target === 'target' || h.target === 'ally') list = [target];
            else if (h.target === 'user_and_allies') list = [user].concat(this.allyOf(user) ? [this.allyOf(user)] : []);
            else { this.noteUnimplemented('move', rec.name, 'heal target ' + h.target); return false; }
            let any = false;
            list.forEach((m) => {
                if (m.hp >= m.maxHp) { this.addLog('fail', m.name + "'s HP is full!"); return; }
                this.heal(m, Math.max(1, Math.floor(m.maxHp * frac[0] / frac[1])), m.name + ' regained health!'); any = true;
            });
            return any;
        }

        // ---------------------------------------------------------------- targeted moves
        _useTargeted(user, rec, info, ttype, spec, ctx) {
            const BC = this.env.BC;
            const tr = this._resolveTargets(user, info, ttype, ctx.struggle ? null : spec);
            if (tr.fail) return this._fail(user, tr.fail);
            const spreadType = ttype === 'allAdjacentFoes' || ttype === 'allAdjacent';
            let hitList = [];
            tr.list.forEach((t) => {
                if (t.fainted) return;
                if (this._checkProtect(user, t, info, ttype)) return;
                if (info.isStatus && t.side !== user.side && t.volatiles.substitute && !info.sound && !info.hand.bypassSub) { this.addLog('fail', 'But it failed! (' + t.name + ' has a substitute)'); return; }
                if (!this._accuracyCheck(user, t, info)) { this.addLog('miss', user.name + "'s attack missed" + (t === user ? '' : ' ' + t.name) + '!'); return; }
                hitList.push(t);
            });
            if (!hitList.length) {
                if (info.eff.recoil && info.eff.recoil.onMiss) this.noteUnimplemented('move', rec.name, 'crash damage on miss is defined as "intended_damage" in moves.json; the exact amount is not specified');
                return false;
            }
            if (info.isStatus) {
                let any = false;
                hitList.forEach((t) => { if (this._statusMoveOn(user, t, info)) any = true; });
                if (info.eff.forceSwitch && info.eff.forceSwitch.target === 'user' && !user.fainted && this._benchOf(user.side).length) this.selfSwitches.push({ mon: user, pass: !!info.eff.forceSwitch.passEffects });
                return any;
            }
            // damaging: drop immune targets first so the spread reduction counts only real targets
            if (spreadType && hitList.length > 1 && !info.eff.fixedDamage) {
                hitList = hitList.filter((t) => {
                    const pre = this.bridge.damage(this, user, t, rec, { crit: false, soloTarget: true, typeOverride: ctx.struggle ? '???' : undefined });
                    if (pre.maxDmg === undefined) { this.addLog('fail', "It doesn't affect " + t.name + '...'); return false; }
                    return true;
                });
                if (!hitList.length) return false;
            }
            const spread = spreadType && hitList.length > 1;
            const mh = rec.battle && rec.battle.multiHit;
            let n = 1;
            if (mh && !spreadType) {
                if (mh.min === mh.max) n = mh.min;
                else if (this.abilityKey(user) === 'skilllink') n = mh.max;
                else if (mh.min === 2 && mh.max === 5) n = [2, 2, 3, 3, 4, 5][this.random(6, 'number of hits')];
                else n = mh.min + this.random(mh.max - mh.min + 1, 'number of hits');
            }
            let total = 0, anyHit = false;
            hitList.forEach((t) => {
                if (t.fainted) return;
                if (info.eff.heal && info.eff.heal.target === 'ally' && t.side === user.side) { if (this._applyHeal(user, t, info)) anyHit = true; return; }
                let hits = 0;
                for (let i = 0; i < n; i++) {
                    if (t.fainted || user.fainted) break;
                    const r = this._hit(user, t, info, { spread, n, struggle: ctx.struggle });
                    if (r.immune) { if (i === 0) this.addLog('fail', "It doesn't affect " + t.name + '...'); break; }
                    hits++; total += r.dealt; anyHit = true;
                }
                if (n > 1 && hits > 0) this.addLog('hit', 'Hit ' + hits + ' time(s)!');
            });
            if (n > 1 || info.eff.statChanges) { /* after-multihit stat changes */ }
            if (anyHit && info.eff.statChanges && info.eff.statChanges.some((s) => s.timing === 'after_multihit')) this._applyEffectBlock(user, hitList[0], info, { afterMulti: true });
            if (info.eff.recoil && !info.eff.recoil.onMiss && total > 0 && !user.fainted) {
                const rc = info.eff.recoil;
                const amount = rc.of === 'damage' ? Math.max(1, Math.round(total * rc.fraction[0] / rc.fraction[1])) : rc.of === 'max_hp' ? Math.max(1, Math.round(user.maxHp * rc.fraction[0] / rc.fraction[1])) : 0;
                if (amount) this.damage(user, amount, user.name + ' was damaged by the recoil!');
            }
            if (info.eff.forceSwitch && anyHit) {
                const fs = info.eff.forceSwitch;
                if (fs.target === 'user' && !user.fainted && this._benchOf(user.side).length) this.selfSwitches.push({ mon: user, pass: !!fs.passEffects });
                if (fs.target === 'target') hitList.forEach((t) => { if (!t.fainted && t.slot !== null && !(t.volatiles.substitute)) this._forceOut(t); });
            }
            return anyHit;
        }

        _forceOut(t) {
            const bench = this._benchOf(t.side);
            if (!bench.length) { this.addLog('fail', 'But it failed!'); return; }
            const pick = bench[this.random(bench.length, 'forced switch replacement')];
            this.addLog('switch', t.name + ' was dragged out!');
            this._switchOutIn(t, pick);
        }

        /** Status-category move on one target. */
        _statusMoveOn(user, t, info) {
            const rec = info.rec, h = info.hand;
            if (!info.ignoreImmunity && t !== user && this.env.BC.getTypeModifier(rec.type, this.typesOf(t)) === 0) { this.addLog('fail', "It doesn't affect " + t.name + '...'); return false; }
            let any = false;
            if (h.volatile) { if (!this._applyVolatile(user, t, h.volatile, info)) return false; any = true; }
            if (info.eff.heal) { if (this._applyHeal(user, t, info)) any = true; }
            if (info.eff.statChanges || info.eff.status) { this._applyEffectBlock(user, t, info, {}); any = true; }
            if (info.eff.forceSwitch && info.eff.forceSwitch.target === 'target' && !t.fainted) { this._forceOut(t); any = true; }
            if (!any && !h.volatile && !info.eff.forceSwitch) { this.noteUnimplemented('move', rec.name, 'effect not covered by moves.json effects or the hand table'); this._fail(user, 'But nothing happened! (not implemented yet)'); }
            return any;
        }

        _applyVolatile(user, t, key, info) {
            const v = t.volatiles;
            switch (key) {
                case 'helpingHand':
                    if (t.movedThisTurn) { this._fail(user); return false; }
                    t.volatiles.helpingHand = true; this.addLog('volatile', user.name + ' is ready to help ' + t.name + '!'); return true;
                case 'taunt':
                    if (v.taunt) { this._fail(user); return false; }
                    v.taunt = { turns: (t.activeTurns > 0 && t.movedThisTurn) ? 4 : 3 }; this.addLog('volatile', t.name + ' fell for the taunt!'); return true;
                case 'encore': {
                    const lm = t.lastMove && t.moves.find((m) => m.name === t.lastMove);
                    if (v.encore || !lm || lm.pp <= 0 || ['Encore', 'Struggle'].includes(t.lastMove)) { this._fail(user); return false; }
                    v.encore = { move: t.lastMove, turns: 3 }; this.addLog('volatile', t.name + ' received an encore!'); return true;
                }
                case 'disable': {
                    const lm = t.lastMove && t.moves.find((m) => m.name === t.lastMove);
                    if (v.disable || !lm || lm.pp <= 0) { this._fail(user); return false; }
                    v.disable = { move: t.lastMove, turns: 5 }; this.addLog('volatile', t.name + "'s " + t.lastMove + ' was disabled!'); return true;
                }
                case 'torment':
                    if (v.torment) { this._fail(user); return false; }
                    v.torment = true; this.addLog('volatile', t.name + ' was subjected to torment!'); return true;
                case 'leechSeed':
                    if (v.leechSeed || this.hasType(t, 'Grass')) { this._fail(user); return false; }
                    v.leechSeed = { side: user.side, slot: user.slot }; this.addLog('volatile', t.name + ' was seeded!'); return true;
                case 'yawn':
                    if (v.yawn || this.statusBlocker(t, 'slp', user)) { this._fail(user); return false; }
                    v.yawn = { turns: 2 }; this.addLog('volatile', t.name + ' grew drowsy!'); return true;
                default:
                    this.noteUnimplemented('move', info.rec.name, 'volatile ' + key); this._fail(user, 'But it failed! (not implemented yet)'); return false;
            }
        }

        /** One damaging hit (crit roll, damage roll, apply, secondaries). */
        _hit(user, t, info, ctx) {
            const BC = this.env.BC; const rec = info.rec;
            if (info.eff.fixedDamage) return this._fixedHit(user, t, info, ctx);
            const forced = BC.MoveIndex.createMoveState(rec.name).crit;
            const stage = Math.min(3, info.critStage + user.critStage);
            const crit = forced ? true : this.randomChance(CRIT_CHANCE[stage][0], CRIT_CHANCE[stage][1], 'critical hit chance (' + rec.name + ')');
            const res = this.bridge.damage(this, user, t, rec, { crit, hits: ctx.n > 1 ? ctx.n : undefined, soloTarget: !ctx.spread, typeOverride: ctx.struggle ? '???' : undefined });
            if (res.maxDmg === undefined || !res.rolls) return { immune: true, dealt: 0 };
            const idx = this.random(16, 'damage roll (' + rec.name + ')');
            const div = ctx.n > 1 ? ctx.n : 1;
            const amount = Math.max(1, Math.round(res.rolls[Math.min(idx, res.rolls.length - 1)] / div));
            const mod = ctx.struggle ? 1 : BC.getTypeModifier(rec.type, this.typesOf(t));
            if (crit) this.addLog('hit', 'A critical hit!');
            if (mod > 1) this.addLog('hit', "It's super effective on " + t.name + '!'); else if (mod < 1) this.addLog('hit', "It's not very effective on " + t.name + '...');
            const out = this._dealMoveDamage(user, t, amount, info, ctx);
            if (info.eff.drain && out.dealt > 0 && !user.fainted) this.heal(user, Math.max(1, Math.round(out.dealt * info.eff.drain[0] / info.eff.drain[1])), user.name + ' drained health!');
            if (info.hand.trap && !t.fainted && !out.hitSub && !t.volatiles.partialTrap) {
                t.volatiles.partialTrap = { turns: 5 + this.random(2, 'binding duration (4-5 turns of damage)'), source: user };
                this.addLog('volatile', t.name + ' was trapped by ' + rec.name + '!');
            }
            this._runHitHooks(user, t, info, out);
            if (!(info.eff.heal && info.eff.heal.target === 'ally')) this._applyEffectBlock(user, t, info, { hitSub: out.hitSub, targetKo: t.fainted });
            return { dealt: out.dealt, crit };
        }

        _runHitHooks(user, t, info, out) {
            const ah = Effects.ABILITY_HOOKS[this.abilityKey(t)];
            if (ah && ah.onDamagingHit) ah.onDamagingHit(this, user, t, info, out);
            const ih = Effects.ITEM_HOOKS[this.itemKey(t)];
            if (ih && ih.onDamagingHit) ih.onDamagingHit(this, user, t, info, out);
        }

        _dealMoveDamage(user, t, amount, info, ctx) {
            const sub = t.volatiles.substitute;
            if (sub && user !== t && !info.sound) {
                const d = Math.min(sub.hp, amount); sub.hp -= d;
                this.addLog('damage', t.name + "'s substitute took the hit! (" + sub.hp + ' left)', { mon: t.uid, amount: d });
                if (sub.hp <= 0) { delete t.volatiles.substitute; this.addLog('volatile', t.name + "'s substitute faded!"); }
                return { dealt: d, hitSub: true };
            }
            if (amount >= t.hp && t.volatiles.endure) { amount = t.hp - 1; this.addLog('protect', t.name + ' endured the hit!'); }
            const dealt = Math.min(t.hp, amount);
            t.hp -= dealt; t.timesHit++;
            this.addLog('damage', t.name + ' lost ' + dealt + ' HP! (' + t.hp + '/' + t.maxHp + ' HP)', { mon: t.uid, amount: dealt });
            if (t.hp <= 0) this.faint(t);
            return { dealt, hitSub: false };
        }

        _fixedHit(user, t, info, ctx) {
            const fd = info.eff.fixedDamage; const rec = info.rec;
            if (this.env.BC.getTypeModifier(rec.type, this.typesOf(t)) === 0) return { immune: true, dealt: 0 };
            let amount = null;
            if (fd.kind === 'constant') amount = fd.value;
            else if (fd.kind === 'user_level') amount = user.level;
            else if (fd.kind === 'target_current_hp') amount = Math.max(1, Math.floor(t.hp * fd.fraction[0] / fd.fraction[1]));
            else if (fd.kind === 'ohko') { if (t.level > user.level) { this.addLog('fail', "It doesn't affect " + t.name + '...'); return { immune: true, dealt: 0 }; } amount = t.hp; }
            else if (fd.kind === 'user_current_hp') amount = user.hp;
            else if (fd.kind === 'match_user_hp') { if (t.hp <= user.hp) return { immune: true, dealt: 0 }; amount = t.hp - user.hp; }
            else { this.noteUnimplemented('move', rec.name, 'fixed damage kind ' + fd.kind); this._fail(user, 'But it failed! (not implemented yet)'); return { immune: true, dealt: 0, silent: true }; }
            const out = this._dealMoveDamage(user, t, amount, info, ctx);
            if (fd.kind === 'user_current_hp' && !user.fainted) this.faint(user);
            return { dealt: out.dealt };
        }

        _setSecondaryStatus(who, code, user, info, quiet) { return this.setStatus(who, code, user, info.rec.name, { quiet }); }

        _applyConfusion(who, user, quiet) {
            if (who.volatiles.confusion) { if (!quiet) this.addLog('fail', who.name + ' is already confused!'); return false; }
            if (this.isGrounded(who) && this.field.terrain === 'misty') { if (!quiet) this.addLog('fail', 'Misty Terrain protects ' + who.name + '!'); return false; }
            if (who.volatiles.substitute && user && user !== who) return false;
            who.volatiles.confusion = { turns: 2 + this.random(4, 'confusion duration (2-5 turns)') };
            this.addLog('volatile', who.name + ' became confused!');
            return true;
        }

        /**
         * Interpret the structured `effects` block of moves.json (statChanges / status / flinch).
         * o: { hitSub, targetKo, afterMulti }. Unsupported pieces are logged, never silently skipped.
         */
        _applyEffectBlock(user, target, info, o) {
            const eff = info.eff, rec = info.rec; const secondary = !info.isStatus;
            const bad = (what) => this.noteUnimplemented('move', rec.name, what);
            const roll = (chance, label) => (chance == null || chance >= 100) ? true : this.randomChance(chance, 100, rec.name + ' ' + label);
            if (eff.statChanges) {
                const groups = new Map();
                eff.statChanges.forEach((s) => { const k = [s.target, s.chance, s.condition || '', s.timing || ''].join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
                groups.forEach((list) => {
                    const g = list[0];
                    if (g.timing === 'on_charge' || g.timing === 'after_charge') return bad('charge timing');
                    if ((g.timing === 'after_multihit') !== !!o.afterMulti) return;
                    const who = g.target === 'user' ? user : (g.target === 'target' || g.target === 'ally') ? target : null;
                    if (!who) return bad('stat change target ' + g.target);
                    if (g.duration) return bad('stat change duration ' + g.duration);
                    if (list.some((s) => s.stat === 'random')) return bad('random stat');
                    if (who === target && who !== user && (o.hitSub || (secondary && who.fainted))) return;
                    switch (g.condition) {
                        case undefined: case 'per_target_hit': break;
                        case 'target_poisoned': if (!(target.status === 'psn' || target.status === 'tox')) return; break;
                        case 'user_kos_target': if (!o.targetKo) return; break;
                        case 'target_stats_raised': if (target.statsRaisedTurn !== this.turn) return; break;
                        default: return bad('condition ' + g.condition);
                    }
                    if (!roll(g.chance, 'secondary effect')) return;
                    const changes = {};
                    list.forEach((s) => {
                        if (s.stat === 'crit') { who.critStage = Math.min(3, who.critStage + s.stages); this.addLog('volatile', who.name + ' is getting pumped!'); }
                        else changes[s.stat] = (changes[s.stat] || 0) + s.stages;
                    });
                    if (Object.keys(changes).length) this.boost(who, changes, user, rec.name);
                });
            }
            if (o.afterMulti) return;
            if (typeof eff.flinch === 'number' && target !== user && !o.hitSub && !target.fainted && !target.movedThisTurn) {
                if (roll(eff.flinch, 'flinch')) target.volatiles.flinch = true;
            }
            if (eff.status) {
                eff.status.forEach((s) => {
                    const who = s.target === 'user' ? user : target;
                    if (who === target && who !== user && (o.hitSub || (secondary && who.fainted))) return;
                    if (['terrain_dependent', 'frostbite'].includes(s.status)) return bad('status ' + s.status);
                    if (s.condition === 'opposite_gender') {
                        if (!(user.gender && target.gender && user.gender !== target.gender)) { this.addLog('fail', 'But it failed! (genders unknown or not opposite)'); return; }
                    } else if (s.condition === 'target_stats_raised') { if (target.statsRaisedTurn !== this.turn) return; }
                    else if (s.condition) return bad('condition ' + s.condition);
                    if (s.turns && info.key === 'rest') return;
                    if (!roll(s.chance, 'status chance')) return;
                    let st = s.status;
                    if (st === 'random') st = s.pool[this.random(s.pool.length, rec.name + ' status pick')];
                    const quiet = secondary;
                    if (s.delay) { /* Yawn is a hand volatile */ return; }
                    if (st === 'confusion') this._applyConfusion(who, user, quiet);
                    else if (st === 'infatuation') {
                        if (who.volatiles.infatuation) return;
                        who.volatiles.infatuation = { sourceName: user.name, side: user.side, slot: user.slot };
                        this.addLog('volatile', who.name + ' fell in love with ' + user.name + '!');
                    } else {
                        const code = { burn: 'brn', freeze: 'frz', paralysis: 'par', poison: 'psn', toxic: 'tox', sleep: 'slp' }[st];
                        if (!code) return bad('status ' + st);
                        this.setStatus(who, code, user, rec.name, { quiet });
                    }
                });
            }
        }

        // ---------------------------------------------------------------- end of turn
        /** Active Pokemon in residual order: effective Speed (reversed under Trick Room); ties by side then slot (not random). */
        _residualOrder() {
            const tr = !!this.field.trickRoom;
            return this.allActive().map((m) => ({ m, spe: this.effectiveSpeed(m) }))
                .sort((a, b) => (a.spe !== b.spe ? (tr ? a.spe - b.spe : b.spe - a.spe) : (a.m.side - b.m.side) || (a.m.slot - b.m.slot))).map((x) => x.m);
        }

        _residual() {
            const f = this.field;
            const END_TEXT = { sun: 'The sunlight faded.', rain: 'The rain stopped.', sand: 'The sandstorm subsided.', snow: 'The snow stopped.', hail: 'The hail stopped.' };
            // 1. weather (counts down first, deals damage only if it is still active)
            if (f.weather) {
                f.weatherTurns--;
                if (f.weatherTurns <= 0) { this.addLog('field', END_TEXT[f.weather]); f.weather = null; }
                else {
                    this.addLog('field', { sun: 'The sunlight is strong.', rain: 'Rain continues to fall.', sand: 'The sandstorm rages.', snow: 'Snow continues to fall.', hail: 'Hail continues to fall.' }[f.weather]);
                    this._residualOrder().forEach((m) => {
                        if (m.fainted) return;
                        if (f.weather === 'sand' && !this.typesOf(m).some((t) => ['Rock', 'Ground', 'Steel'].includes(t))) this.damage(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' is buffeted by the sandstorm');
                        if (f.weather === 'hail' && !this.hasType(m, 'Ice')) this.damage(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' is pelted by hail');
                    });
                }
            }
            // 2. Grassy Terrain healing, item hooks
            this._residualOrder().forEach((m) => {
                if (f.terrain === 'grassy' && this.isGrounded(m) && !m.fainted) this.heal(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + "'s HP was restored by Grassy Terrain");
            });
            this._residualOrder().forEach((m) => { const ih = Effects.ITEM_HOOKS[this.itemKey(m)]; if (ih && ih.onResidual && !m.fainted) ih.onResidual(this, m); });
            // 3. Leech Seed
            this._residualOrder().forEach((m) => {
                const ls = m.volatiles.leechSeed; if (!ls || m.fainted) return;
                const seeder = this.sides[ls.side].active[ls.slot];
                if (!seeder || seeder.fainted) return;
                const d = this.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + "'s health is sapped by Leech Seed");
                if (d && !seeder.fainted) this.heal(seeder, d, seeder.name + ' restored health');
            });
            // 4. poison / toxic, then burn
            this._residualOrder().forEach((m) => {
                if (m.fainted) return;
                if (m.status === 'psn') this.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' was hurt by poison');
                else if (m.status === 'tox') { this.damage(m, Math.max(1, Math.floor(m.maxHp * m.toxicN / 16)), m.name + ' was hurt by poison'); if (!m.fainted) m.toxicN = Math.min(15, m.toxicN + 1); }
            });
            this._residualOrder().forEach((m) => { if (!m.fainted && m.status === 'brn') this.damage(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' was hurt by its burn'); });
            this._residualOrder().forEach((m) => { const ah = Effects.ABILITY_HOOKS[this.abilityKey(m)]; if (ah && ah.onResidual && !m.fainted) ah.onResidual(this, m); });
            // 5. binding, timers
            this._residualOrder().forEach((m) => {
                if (m.fainted) return; const v = m.volatiles;
                if (v.partialTrap) {
                    v.partialTrap.turns--;
                    if (v.partialTrap.turns <= 0) { delete v.partialTrap; this.addLog('volatile', m.name + ' was freed!'); }
                    else this.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' is hurt by the binding');
                }
            });
            this._residualOrder().forEach((m) => {
                if (m.fainted) return; const v = m.volatiles;
                ['taunt', 'encore', 'disable'].forEach((k) => {
                    if (!v[k]) return; v[k].turns--;
                    if (v[k].turns <= 0) { delete v[k]; this.addLog('volatile', m.name + "'s " + k + ' ended!'); }
                });
            });
            this._residualOrder().forEach((m) => {
                if (m.fainted) return; const v = m.volatiles;
                if (v.yawn) { v.yawn.turns--; if (v.yawn.turns <= 0) { delete v.yawn; this.setStatus(m, 'slp', null, 'yawn'); } }
            });
            this._residualOrder().forEach((m) => {
                if (m.fainted) return; const v = m.volatiles;
                if (v.perish) {
                    v.perish.turns--;
                    this.addLog('volatile', m.name + "'s perish count fell to " + v.perish.turns + '!');
                    if (v.perish.turns <= 0) this.faint(m);
                }
            });
            // 6. side conditions
            [0, 1].forEach((i) => {
                const c = this.sides[i].cond;
                [['tailwind', 'The tailwind petered out'], ['reflect', 'Reflect wore off'], ['lightScreen', 'Light Screen wore off'], ['auroraVeil', 'Aurora Veil wore off']].forEach(([k, txt]) => {
                    if (typeof c[k] === 'number' && c[k] > 0) { c[k]--; if (c[k] <= 0) { delete c[k]; this.addLog('field', txt + ' on ' + this.sides[i].name + "'s side!"); } }
                });
            });
            // 7. field conditions
            if (f.terrain) { f.terrainTurns--; if (f.terrainTurns <= 0) { this.addLog('field', 'The ' + f.terrain + ' terrain disappeared.'); f.terrain = null; } }
            [['trickRoom', 'The twisted dimensions returned to normal!'], ['gravity', 'Gravity returned to normal!'], ['wonderRoom', 'Wonder Room wore off!'], ['magicRoom', 'Magic Room wore off!']].forEach(([k, txt]) => {
                if (f[k] > 0) { f[k]--; if (f[k] <= 0) this.addLog('field', txt); }
            });
        }

        _endTurn() {
            this.allActive().forEach((m) => {
                const v = m.volatiles;
                delete v.flinch; delete v.protect; delete v.endure; delete v.followMe; delete v.ragePowder; delete v.helpingHand;
                if (m.stallUsedTurn !== this.turn) m.protectCount = 0;
                m.activeTurns++;
            });
            [0, 1].forEach((i) => { this.sides[i].cond.guards = []; });
        }
    }

    Battle.DEFAULT_RULES = DEFAULT_RULES;
    Battle.computeStat = computeStat;
    return { Battle, DEFAULT_RULES, computeStat };
});
