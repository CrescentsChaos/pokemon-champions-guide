/**
 * Battle engine for Doubles and Singles. Pure logic: no DOM, deterministic from a seed.
 * Damage always comes from BattleCalc (via calc-bridge.js). Stage 1a: core mechanics.
 * UMD: Node (require) and browser (window.Sim.Engine).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./prng.js'), require('./data.js'), require('./calc-bridge.js'), require('./effects.js'), require('./team.js'), require('./abilities.js'), require('./items.js'), require('./moves.js'));
    } else {
        root.Sim = root.Sim || {};
        root.Sim.Engine = factory(root.Sim.PRNG, root.Sim.Data, root.Sim.CalcBridge, root.Sim.Effects, root.Sim.Team, root.Sim.Abilities, root.Sim.Items, root.Sim.Moves);
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (PRNG, DataMod, CalcBridge, Effects, Team, Abilities, Items, Moves) {
    'use strict';
    const PIVOT = new Set(['uturn', 'voltswitch', 'flipturn']);
    const norm = DataMod.norm;

    const DEFAULT_RULES = {
        format: 'doubles', bring: 4, leads: 2, level: 50, tera: false, turnLimit: 100,
        itemClause: true, speciesClause: true
    };
    const { BATTLE_TYPES, battleTypeRules, battleTypeOf } = Team;
    const STAT_NAMES = { atk: 'Attack', def: 'Defense', spa: 'Sp. Atk', spd: 'Sp. Def', spe: 'Speed', acc: 'accuracy', eva: 'evasiveness' };
    const STATUS_TEXT = { brn: 'was burned', par: 'was paralyzed', psn: 'was poisoned', tox: 'was badly poisoned', slp: 'fell asleep', frz: 'was frozen solid', frb: 'was frostbitten' };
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
    // Forme records used when pokemon.json has no row for the form (stats / types from the main series).
    const FORMES = {
        'Aegislash-Blade': { HP: 60, Attack: 140, Defense: 50, 'Sp.Atk': 140, 'Sp.Def': 50, Speed: 60 },
        'Palafin-Hero': { HP: 100, Attack: 160, Defense: 97, 'Sp.Atk': 106, 'Sp.Def': 87, Speed: 100 },
        'Castform-Sunny': { Type_1: 'Fire', Type_2: 'None' }, 'Castform-Rainy': { Type_1: 'Water', Type_2: 'None' }, 'Castform-Snowy': { Type_1: 'Ice', Type_2: 'None' },
        'Cherrim-Sunshine': { Type_1: 'Grass', Type_2: 'None' },
        'Cramorant-Gulping': {}, 'Cramorant-Gorging': {},
        'Eiscue-Noice': { HP: 75, Attack: 80, Defense: 70, 'Sp.Atk': 65, 'Sp.Def': 50, Speed: 130 },
        'Morpeko-Hangry': {},
        'Darmanitan-Zen': { HP: 105, Attack: 30, Defense: 105, 'Sp.Atk': 140, 'Sp.Def': 105, Speed: 55, Type_1: 'Fire', Type_2: 'Psychic' },
        'Darmanitan-Galar-Zen': { HP: 105, Attack: 160, Defense: 55, 'Sp.Atk': 30, 'Sp.Def': 55, Speed: 135, Type_1: 'Ice', Type_2: 'Fire' },
        'Wishiwashi-School': { HP: 45, Attack: 140, Defense: 130, 'Sp.Atk': 140, 'Sp.Def': 135, Speed: 30 },
        'Minior-Core': { HP: 60, Attack: 100, Defense: 60, 'Sp.Atk': 100, 'Sp.Def': 60, Speed: 120 },
        'Zygarde-Complete': { HP: 216, Attack: 100, Defense: 121, 'Sp.Atk': 91, 'Sp.Def': 95, Speed: 85 },
        'Terapagos-Terastal': { HP: 95, Attack: 95, Defense: 110, 'Sp.Atk': 105, 'Sp.Def': 110, Speed: 85 },
        'Mimikyu-Busted': {}
    };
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
            // `battle` is the compact form online matches store; spelled-out fields are used as they are.
            const given = Object.assign({}, opts.rules && opts.rules.battle ? battleTypeRules(opts.rules.battle) : null, opts.rules);
            const singles = given.format === 'singles';
            this.rules = Object.assign({}, DEFAULT_RULES, singles ? battleTypeRules('singles') : null, given);
            /** Field positions per side. side.active always has two entries; in Singles the second stays null. */
            this.activeSlots = singles ? 1 : 2;
            if (singles) this.rules.leads = 1;
            this.seed = opts.seed == null ? 1 : opts.seed;
            this.rng = new PRNG(this.seed);
            this.bridge = CalcBridge.create(env, data);
            this.log = []; this.hitCalcs = []; this.turn = 0; this.phase = 'setup'; this.ended = false; this.winner = null;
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
            const side = { idx, name: team.name || ('Player ' + (idx + 1)), team: [], bring: [], active: [null, null], cond: {}, megaUsed: false, teraUsed: false, dynamaxUsed: false };
            side.team = team.slots.map((slot, i) => this._makeMon(slot, idx, i));
            side.mustBring = team.slots.map((slot, i) => (slot.mustBring ? i : -1)).filter((i) => i >= 0);
            return side;
        }

        /** Team indices a side has to pick at team preview (best_teams.json "mustBring"). */
        _mustBring(side) { return (side.mustBring || []); }

        _makeMon(slot, sideIdx, teamIdx) {
            let sp = this.data.species(slot.species);
            const level = this.rules.level;
            const evs = Object.assign({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, slot.evs || {});
            const ivs = Object.assign({ hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, slot.ivs || {});
            const itemName = slot.item && norm(slot.item) !== 'none' ? (this.data.item(slot.item) || { name: slot.item }).name : '';
            const itemKey = norm(itemName);
            const isOgerpon = /^Ogerpon/i.test(sp.Name);
            const OGERPON_BY_MASK = {
                wellspringmask: { species: 'Ogerpon-Wellspring', tera: 'Water', ability: 'Water Absorb', types: ['Grass', 'Water'] },
                hearthflamemask: { species: 'Ogerpon-Hearthflame', tera: 'Fire', ability: 'Mold Breaker', types: ['Grass', 'Fire'] },
                cornerstonemask: { species: 'Ogerpon-Cornerstone', tera: 'Rock', ability: 'Sturdy', types: ['Grass', 'Rock'] }
            };
            const ogerInfo = isOgerpon ? (OGERPON_BY_MASK[itemKey] || { species: 'Ogerpon', tera: 'Grass', ability: 'Defiant', types: ['Grass'] }) : null;
            if (ogerInfo) {
                const locked = this.data.species(ogerInfo.species);
                if (locked) sp = locked;
            }
            const abilities = Array.isArray(sp.Ability) ? sp.Ability : [sp.Ability];
            const ability = ogerInfo ? ogerInfo.ability : (slot.ability ? (abilities.find((a) => norm(a) === norm(slot.ability)) || slot.ability) : abilities[0]);
            const teraType = ogerInfo ? ogerInfo.tera : (slot.tera || sp.Type_1);
            const mon = {
                uid: sideIdx + ':' + teamIdx, side: sideIdx, teamIdx, name: slot.nickname || sp.Name,
                baseRec: sp, speciesRec: sp, level, nature: slot.nature || 'Hardy', evs, ivs, gender: slot.gender || null, shiny: !!slot.shiny,
                stats: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, maxHp: 1, hp: 1,
                types: ogerInfo ? ogerInfo.types.slice() : speciesTypes(sp), ability, baseAbility: ability,
                item: itemName, itemConsumed: false, itemSuppressed: false, abilitySuppressed: false,
                status: null, statusTurns: 0, toxicN: 0, boosts: NO_BOOSTS(), critStage: 0, volatiles: {},
                moves: (slot.moves || []).filter(Boolean).map((m) => { const rec = this.data.move(m); return { name: rec.name, rec, pp: rec.pp == null ? 5 : rec.pp, maxPp: rec.pp == null ? 5 : rec.pp }; }),
                fainted: false, slot: null, mega: false, primal: false, terastallized: false, teraType: this.rules.tera && teraType ? cap(String(teraType).toLowerCase()) : null,
                dynamaxed: false, dynamaxTurns: 0, preDynamaxMaxHp: null,
                moveActions: 0, movedThisTurn: false, activeTurns: 0, switchCount: 0, lastMove: null, moveHistory: [], usedMoves: new Set(), protectCount: 0, protectActions: 0, timesHit: 0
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
            // ability messages name their owner so the field can show a banner
            if (kind === 'ability' && !e.pop && this.sides) { const m = this.allActive().find((x) => e.text.indexOf(x.name) === 0); if (m && m.ability) e.pop = { side: m.side, name: m.name, ability: m.ability }; }
            // Field messages carry the weather and terrain at that moment, so the UI can change the sky mid-turn.
            if (kind === 'field' && this.field) Object.assign(e, { weather: this.field.weather || '', terrain: this.field.terrain || '' });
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
        /** Public appearance for an opposing viewer. Never expose the true set through a disguise. */
        visibleMon(mon, viewer, appearance) {
            if (!mon || mon.side === viewer || (!mon.illusion && !appearance)) return mon;
            const sp = this.data.species(appearance ? appearance.species : mon.displaySpecies) || mon.speciesRec;
            const volatiles = {};
            ['substitute', 'taunt', 'encore', 'perish', 'yawn', 'leechSeed', 'cursed', 'saltCure', 'commanding', 'commanded', 'invulnerable', 'followMe', 'ragePowder'].forEach((k) => {
                if (mon.volatiles[k]) volatiles[k] = mon.volatiles[k];
            });
            return { uid: mon.uid, side: mon.side, teamIdx: mon.teamIdx, slot: mon.slot, name: appearance && appearance.name || mon.name,
                speciesRec: sp, baseRec: sp, types: [sp.Type_1, sp.Type_2].filter((t) => t && t !== 'None'),
                hp: Math.max(1, Math.round(100 * mon.hp / mon.maxHp)), maxHp: 100, level: mon.level,
                fainted: mon.fainted, status: mon.status, boosts: { ...mon.boosts }, volatiles,
                mega: mon.mega, primal: mon.primal, terastallized: mon.terastallized, teraType: mon.terastallized ? mon.teraType : null,
                dynamaxed: !!mon.dynamaxed, dynamaxTurns: mon.dynamaxTurns || 0,
                moveActions: mon.moveActions, activeTurns: mon.activeTurns, protectCount: mon.protectCount,
                ability: '', item: '', moves: [], once: {} };
        }
        /** Infer a possible disguise using only the preview roster and observed moves. */
        inferIllusion(view, moves, side) {
            if (!view || !view.speciesRec || !moves || !moves.size) return null;
            const knows = (sp, move) => (sp.Moves || []).some((m) => norm(m) === norm(move));
            if ([...moves].every((m) => knows(view.speciesRec, m))) return null;
            const candidates = this.sides[side].team.map((m) => m.speciesRec).filter((sp) =>
                sp.Name !== view.speciesRec.Name && [].concat(sp.Ability || []).some((a) => norm(a) === 'illusion') && [...moves].every((m) => knows(sp, m)));
            const names = [...new Set(candidates.map((sp) => sp.Name))];
            return names.length === 1 ? { species: names[0], name: names[0] } : null;
        }
        foesOf(mon) { return this.sides[1 - mon.side].active.filter((m) => m && !m.fainted); }
        allyOf(mon) { const o = this.sides[mon.side].active[1 - mon.slot]; return o && !o.fainted ? o : null; }
        faintedCount(sideIdx) { return this.sides[sideIdx].bring.filter((m) => m.fainted).length; }
        isOgerponMask(mon, itemName) {
            if (!mon || !/^Ogerpon/i.test(mon.baseRec && mon.baseRec.Name)) return false;
            const k = norm(itemName == null ? mon.item : itemName);
            return k === 'wellspringmask' || k === 'hearthflamemask' || k === 'cornerstonemask';
        }
        itemActive(mon) {
            if (!mon.item || mon.itemConsumed || mon.itemSuppressed) return false;
            if (this.isOgerponMask(mon, mon.item)) return true;
            return !mon.volatiles.embargo && !this.field.magicRoom && this.abilityKey(mon) !== 'klutz';
        }
        /** Weather that is actually in effect (Cloud Nine / Air Lock suppress it). */
        effectiveWeather() {
            if (!this.field.weather) return null;
            return this.allActive().some((m) => ['cloudnine', 'airlock'].includes(this.abilityKey(m))) ? null : this.field.weather;
        }
        /** Weather seen by `user`'s own moves (Mega Sol treats harsh sunlight as active regardless of field weather). */
        moveWeather(user) {
            if (user && this.abilityKey(user) === 'megasol') return 'sun';
            return this.effectiveWeather();
        }
        /** Ability of `target` as seen by an attacker that may ignore it (Mold Breaker family). */
        defAbilityKey(target, user) {
            const k = this.abilityKey(target);
            if (Abilities.NO_SUPPRESS && Abilities.NO_SUPPRESS.has(k)) return k;
            const ignores = user && user !== target && (['moldbreaker', 'teravolt', 'turboblaze'].includes(this.abilityKey(user)) || this.ignoringMove);
            if (ignores && Abilities.BREAKABLE.has(k) && this.itemKey(target) !== 'abilityshield') return '';
            return k;
        }
        canEatBerry(mon) { return !this.foesOf(mon).some((f) => ['unnerve', 'asoneglastrier', 'asonespectrier'].includes(this.abilityKey(f))); }
        makesContact(user, info) { return info.contact && this.abilityKey(user) !== 'longreach' && this.itemKey(user) !== 'protectivepads' && !(this.itemKey(user) === 'punchingglove' && info.tags.includes('Punching')); }
        itemKey(mon) { return this.itemActive(mon) ? norm(mon.item) : ''; }
        abilityKey(mon) {
            const raw = norm(mon.ability);
            if (Abilities.NO_SUPPRESS && Abilities.NO_SUPPRESS.has(raw)) return raw;
            return mon.abilitySuppressed || mon.gasSuppressed ? '' : raw;
        }
        typesOf(mon) {
            if (mon.terastallized && mon.teraType && mon.teraType !== 'Stellar') return [mon.teraType];
            return mon.addedType && !mon.types.includes(mon.addedType) ? mon.types.concat(mon.addedType) : mon.types;
        }
        hasType(mon, t) { return this.typesOf(mon).includes(t); }
        isGrounded(mon) {
            if (this.field.gravity) return true;
            if (this.itemKey(mon) === 'ironball' || mon.volatiles.smackedDown || mon.volatiles.ingrain) return true;
            if (this.hasType(mon, 'Flying') || ['levitate', 'eelevate'].includes(this.abilityKey(mon)) || this.itemKey(mon) === 'airballoon' || mon.volatiles.magnetRise) return false;
            return true;
        }
        effectiveSpeed(mon) {
            let v = this.bridge.effectiveSpeed(mon, this); const it = this.itemKey(mon);
            if (it === 'quickpowder' && /^Ditto/.test(mon.baseRec.Name) && !mon.transformed) v *= 2;
            if (['machobrace', 'powerweight', 'powerbracer', 'powerbelt', 'powerlens', 'powerband', 'poweranklet'].includes(it)) v = Math.floor(v / 2);
            if (this.sides[mon.side] && this.sides[mon.side].cond.swamp) v = Math.floor(v / 4);
            return v;
        }
        label(mon) { return (mon.side === 0 ? '' : 'The opposing ') + mon.name; }
        sideName(i) { return this.sides[i].name; }

        moveTypeOf(user, rec) {
            if (!user) return rec.type;
            const t = this.bridge.moveType(this, user, rec);
            if (this.field.ionDeluge && t === 'Normal') return 'Electric';
            if (norm(rec.name) === 'revelationdance') return this.typesOf(user)[0];
            return t;
        }
        _itemUpdate(mon) { Items.update(this, mon); }
        /** Magic Bounce: the reflected status move is used by the bouncer on the original user. */
        bounceMove(bouncer, original, info) { this._statusMoveOn(bouncer, original, Object.assign({}, info, { bouncing: true })); }
        /** Is `mon` immune to this volatile (Own Tempo, Oblivious, Aroma Veil, Inner Focus...)? */
        volatileBlocked(mon, kind, source) {
            const k = this.defAbilityKey(mon, source);
            const aroma = this.allActive().some((m) => m.side === mon.side && this.defAbilityKey(m, source) === 'aromaveil');
            if (kind === 'confusion' && k === 'owntempo') return mon.ability + ' prevents confusion';
            if (kind === 'flinch' && k === 'innerfocus') return mon.ability;
            if (kind === 'infatuation' && (k === 'oblivious' || aroma)) return mon.ability;
            if (kind === 'taunt' && (k === 'oblivious' || aroma)) return mon.ability;
            if (['torment', 'encore', 'disable'].includes(kind) && aroma) return 'Aroma Veil';
            if ((kind === 'confusion' || kind === 'infatuation') && source && source !== mon && this.abilityKey(source) !== 'infiltrator' && this.sides[mon.side].cond.safeguard) return 'Safeguard';
            return null;
        }

        // ---------------------------------------------------------------- move metadata
        /** Merge moves.json record + `effects` + hand table into one description. */
        moveInfo(rec) {
            if (rec._info) return rec._info;
            const key = norm(rec.name);
            let eff = rec.effects || {};
            const hand = Effects.HAND[key] || {};
            const extraEff = { roaroftime: { recharge: true }, prismaticlaser: { recharge: true }, eternabeam: { recharge: true } }[key];
            const tags = rec.tags || [];
            if (extraEff) eff = Object.assign({}, eff, extraEff);
            // Pivot moves are defined here, not by moves.json, so a data gap can't break them: U-turn / Volt Switch / Flip Turn switch the USER out after hitting;
            // Parting Shot lowers the TARGET's Atk and SpA (the foe you picked), then switches the user out.
            if (PIVOT.has(key) && !(eff.forceSwitch && eff.forceSwitch.target === 'user')) eff = Object.assign({}, eff, { forceSwitch: { target: 'user' } });
            if (key === 'partingshot') eff = Object.assign({}, eff, { statChanges: [{ target: 'target', stat: 'atk', stages: -1 }, { target: 'target', stat: 'spa', stages: -1 }], forceSwitch: { target: 'user' } });
            if (key === 'secretpower') eff = Object.assign({}, eff, { status: undefined }); // terrain-dependent effect is in Moves.AFTER_HIT
            const isStatus = rec.damage_class === 'Status';
            const impl = Moves.IMPL[key];
            let target = hand.target || (impl && impl.target);
            if (!target && eff.fixedDamage && eff.fixedDamage.kind === 'counter') target = 'counterAuto';
            if (!target) {
                if (tags.includes('All Opponents')) target = 'allAdjacentFoes';
                else if (tags.includes('All Pokemon')) target = 'allAdjacent';
                else if (isStatus && (eff.protection || (eff.heal && ['user', 'replacement'].includes(eff.heal.target) && eff.heal.of === 'max_hp') || eff.charge)) target = 'self';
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
                bypassProtect: !!(hand.bypassProtect || Effects.BYPASS_PROTECT.has(key) || key === 'gmaxoneblow' || key === 'gmaxrapidflow'),
                ignoreImmunity: hand.ignoreImmunity !== undefined ? hand.ignoreImmunity : isStatus,
                critStage: eff.critStage || 0, alwaysCrit: !!eff.alwaysCrit,
                described: !Moves.UNIMPL[key] && !!(Moves.CALC.has(key) || rec.effects || Effects.HAND[key] || plain || impl || Moves.AFTER_HIT[key] || Moves.BEFORE[key] || Moves.POST[key] || Moves.POWER[key] || Moves.HITS[key] || Moves.DELAYED[key] || Moves.CALC.has(key) || (!isStatus && !(rec.short_descripton || '').trim())),
                impl,
                plainDamage: plain
            };
            const e2 = eff;
            info.secondaryTarget = !isStatus && (typeof e2.flinch === 'number' || (e2.status || []).some((x) => x.target !== 'user') || (e2.statChanges || []).some((x) => x.target === 'target'));
            info.secondaryUserChance = !isStatus && (e2.statChanges || []).some((x) => x.target === 'user' && x.chance != null && x.chance < 100);
            rec._info = info;
            return info;
        }
        /** Target type for a specific user (Expanding Force is only spread in Psychic Terrain). */
        targetTypeFor(mon, info) {
            if (info.key === 'curse') return this.hasType(mon, 'Ghost') ? 'normal' : 'self';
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
                const bring = Math.min(this.rules.bring, side.team.length), must = this._mustBring(side).slice(0, bring);
                return { type: 'preview', side: sideIdx, bring, leads: this.rules.leads, ...(must.length ? { must } : {}),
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

        _commanderLocked(mon) {
            return !!(mon && mon.volatiles && (mon.volatiles.commanding || mon.volatiles.commanded));
        }
        _isTrapped(mon) {
            // Commander prevents either partner leaving, including Ghost types
            // and Shed Shell holders.
            if (this._commanderLocked(mon)) return true;
            if (this.hasType(mon, 'Ghost') || this.itemKey(mon) === 'shedshell') return false;
            if (mon.volatiles.partialTrap || mon.volatiles.trapped || mon.volatiles.ingrain || this.field.fairyLock) return true;
            if (this.abilityKey(mon) !== 'shadowtag' && this.foesOf(mon).some((f) => this.abilityKey(f) === 'shadowtag')) return true;
            if (this.isGrounded(mon) && this.foesOf(mon).some((f) => this.abilityKey(f) === 'arenatrap')) return true;
            if (this.hasType(mon, 'Steel') && this.foesOf(mon).some((f) => this.abilityKey(f) === 'magnetpull')) return true;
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
            if (!mon.dynamaxed && v.choiceLock && v.choiceLock.move !== mv.name && this.itemActive(mon) && /^choice(band|scarf|specs)$/.test(this.itemKey(mon))) return 'Locked into ' + v.choiceLock.move + ' by ' + mon.item;
            if (!mon.dynamaxed && v.choiceLock && v.choiceLock.move !== mv.name && this.abilityKey(mon) === 'gorillatactics') return 'Locked into ' + v.choiceLock.move + ' by Gorilla Tactics';
            if (!mon.dynamaxed && v.encore && v.encore.move !== mv.name) return 'Encored into ' + v.encore.move;
            if (!mon.dynamaxed && v.disable && v.disable.move === mv.name) return 'Disabled';
            const info = this.moveInfo(mv.rec);
            if (v.taunt && info.isStatus) return 'Taunted';
            if (v.throatChop && info.sound) return 'Throat Chop';
            if (v.torment && mon.lastMove === mv.name) return 'Tormented (cannot repeat a move)';
            if (['gigatonhammer', 'bloodmoon'].includes(info.key) && mon.lastMove === mv.name) return "Can't be used twice in a row";
            if (this.itemKey(mon) === 'assaultvest' && info.isStatus) return 'Assault Vest blocks status moves';
            if (this.foesOf(mon).some((f) => f.volatiles.imprison && f.moves.some((m) => m.name === mv.name))) return 'Imprisoned';
            return null;
        }

        _megaFormeInfo(mon) {
            if (!mon || mon.mega || mon.primal) return null;
            const byStone = this.itemActive(mon) ? this.data.megaFormeFor(mon.baseRec.Name, mon.item) : null;
            if (byStone) return { forme: byStone, byMove: null };
            const byMove = this.data.moveMegaFormeFor ? this.data.moveMegaFormeFor(mon.baseRec.Name, mon.moves) : null;
            if (byMove) return { forme: byMove, byMove: true };
            return null;
        }

        _activeRequest(mon, slot) {
            const side = this.sides[mon.side];
            const forced = mon.volatiles.forced || (mon.volatiles.commanding ? { kind: 'commander', move: 'Commanding Dondozo' } : null);
            const bench = this._benchOf(mon.side);
            const moves = mon.moves.map((mv, i) => {
                const sigRec = this._signatureMoveRec(mon, mv.rec);
                const effRec = mon.dynamaxed ? this._maxMoveRec(mon, sigRec) : sigRec;
                const info = this.moveInfo(effRec);
                const tt = this.targetTypeFor(mon, info);
                const to = this._targetOptions(mon, tt);
                return { index: i, name: effRec.name, type: effRec.type, category: effRec.damage_class, power: effRec.power, accuracy: effRec.accuracy,
                    pp: mv.pp, maxPp: mv.maxPp, targetType: tt, needsTarget: to.needs, targets: to.targets, disabledReason: forced ? 'Locked in' : this._moveRestriction(mon, mv) };
            });
            const struggle = !forced && moves.every((m) => m.disabledReason);
            const megaInfo = !mon.mega && !mon.primal && !mon.dynamaxed && !side.megaUsed ? this._megaFormeInfo(mon) : null;
            const megaForme = megaInfo ? megaInfo.forme : null;
            return {
                slot, teamIdx: mon.teamIdx, name: mon.name, hp: mon.hp, maxHp: mon.maxHp, forced: forced ? { kind: forced.kind, move: forced.move } : null,
                moves, struggle: struggle ? { index: -1, name: 'Struggle', needsTarget: false, targets: [], targetType: 'randomNormal' } : null,
                canSwitch: !forced && !this._isTrapped(mon) && bench.length > 0, trapped: this._isTrapped(mon),
                canMega: !!megaForme, megaForme: megaForme ? megaForme.Name : null,
                canTera: !!(this.rules.tera && mon.teraType && !mon.terastallized && !mon.dynamaxed && !side.teraUsed && !mon.mega && !mon.primal),
                teraType: mon.teraType || null,
                canDynamax: !!(this.rules.dynamax && !mon.dynamaxed && !side.dynamaxUsed && !mon.mega && !mon.primal && !mon.terastallized),
                dynamaxed: !!mon.dynamaxed, dynamaxTurns: mon.dynamaxTurns || 0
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
                const missing = this._mustBring(side).slice(0, need).find((i) => !seen.has(i));
                if (missing !== undefined) return { ok: false, error: side.team[missing].name + ' must be brought' };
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
            const out = [null, null]; const switchTargets = new Set(); let megas = 0, teras = 0, dmaxes = 0;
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
                if (d.dynamax) { if (!ar.canDynamax) return { ok: false, error: ar.name + ' cannot Dynamax' }; dmaxes++; }
                if (d.mega && d.tera) return { ok: false, error: 'A Pokemon cannot Mega Evolve and Terastallize' };
                if (d.dynamax && (d.mega || d.tera)) return { ok: false, error: 'A Pokemon cannot combine Dynamax with Mega Evolution or Terastallization' };
                out[slot] = { kind: 'move', moveIndex: d.moveIndex, target, mega: !!d.mega, tera: !!d.tera, dynamax: !!d.dynamax };
            }
            if (megas > 1) return { ok: false, error: 'Only one Pokemon per side can Mega Evolve' };
            if (teras > 1) return { ok: false, error: 'Only one Pokemon per side can Terastallize' };
            if (dmaxes > 1) return { ok: false, error: 'Only one Pokemon per side can Dynamax' };
            return { ok: true, value: out };
        }

        // ---------------------------------------------------------------- main flow (generator)
        * _main() {
            this.addLog('start', 'Battle start. Seed: ' + this.seed + '. ' + this.sides[0].name + ' vs ' + this.sides[1].name);
            const pv = yield { type: 'preview', sides: [0, 1] };
            [0, 1].forEach((i) => {
                const side = this.sides[i];
                side.bring = pv[i].map((t) => side.team[t]);
                side.partyOrder = side.bring.slice();
                this.addLog('preview', side.name + ' locked in their team.');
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
                const empty = [0, 1].filter((s) => s < this.activeSlots && !this.sides[i].active[s]);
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
                const pos = side.partyOrder.indexOf(mon);
                if (pos >= 0 && pos !== slot) [side.partyOrder[pos], side.partyOrder[slot]] = [side.partyOrder[slot], mon];
                mon.slot = slot; side.active[slot] = mon;
                mon.activeTurns = 0; mon.moveActions = 0; mon.movedThisTurn = false;
                if (opts && opts.pass) { Object.assign(mon.boosts, opts.pass.boosts); mon.critStage = opts.pass.critStage; mon.volatiles = Object.assign({}, opts.pass.volatiles); }
                this._setupIllusion(mon);
                const hp = mon.illusion ? Math.max(1, Math.round(100 * mon.hp / mon.maxHp)) : mon.hp, maxHp = mon.illusion ? 100 : mon.maxHp;
                this.addLog('switch', (mode === 'lead' ? side.name + ' sent out ' : side.name + ' sent in ') + mon.name + '! (' + hp + '/' + maxHp + ' HP)', { mon: mon.uid, side: mon.side, slot: mon.slot, shown: mon.displaySpecies || '', species: mon.displaySpecies || mon.speciesRec.Name, name: mon.name });
            });
            this._resolvingEntry = true;
            try {
                this._orderBySpeed(list, (x) => x.mon).forEach(({ mon }) => { if (!mon.fainted && mon.slot !== null) this._onEnter(mon); });
            } finally { this._resolvingEntry = false; }
            this._checkCommander();
        }

        /** Commander activates once both partners are present, after entry effects. */
        _checkCommander() {
            this.allActive().forEach((mon) => {
                if (this.abilityKey(mon) === 'commander') Abilities.HOOKS.commander.onSwitchIn(this, mon);
            });
        }

        _onEnter(mon, o) {
            o = o || {};
            mon.enteredTurn = this.turn;
            this._setupIllusion(mon);
            const hw = this.sides[mon.side].cond;
            this._refreshGas();
            if (hw.healingWish && !mon.fainted) { if (hw.healingWish === 'lunar') mon.moves.forEach((m) => { m.pp = m.maxPp; }); delete hw.healingWish; mon.status = null; mon.statusTurns = 0; mon.toxicN = 0; delete mon.statusStartedTurn; mon.hp = mon.maxHp; this.addLog('heal', mon.name + ' was fully restored by the healing wish!'); }
            if (!o.skipHazards) this._applyHazards(mon);
            if (mon.fainted) return;
            this._doPrimal(mon);
            const ab = this.abilityKey(mon);
            const ah = Abilities.HOOKS[ab]; const st = Abilities.STATUS[ab];
            if (ah && ah.onSwitchIn) ah.onSwitchIn(this, mon);
            if (mon.ability && ab && (!st || st.state === 'unimplemented' || st.state === 'partial')) this.noteUnimplemented('ability', mon.ability, (st && st.note) || 'not classified');
            const ik = this.itemKey(mon);
            const ih = Items.HOOKS[ik]; const ist = Items.STATUS[ik];
            if (ih && ih.onSwitchIn) ih.onSwitchIn(this, mon);
            if (ik && !this.data.megaStones.has(ik) && !(this.data.primalOrbs && this.data.primalOrbs.has(ik)) && (!ist || ist.state === 'unimplemented' || ist.state === 'partial')) this.noteUnimplemented('item', mon.item, (ist && ist.note) || 'not classified');
            this._itemUpdate(mon);
            this._updateFormAbilities();
        }
        /** Fire entry/weather/terrain/stat/form hooks when a Pokemon gains an ability mid-battle (Skill Swap, Trace, Role Play, Entrainment, Doodle, Receiver, Mummy, etc.). */
        _onGainAbility(mon, opts) {
            if (!mon || mon.fainted || mon.slot === null) return;
            mon.abilitySuppressed = false;
            this._refreshGas();
            this._checkPrimal();
            const ab = this.abilityKey(mon);
            const ah = Abilities.HOOKS[ab];
            if (!(opts && opts.skipHook) && ah && ah.onSwitchIn) {
                if (!(opts && opts.from === 'trace' && ab === 'trace') && !(opts && opts.from === 'transform' && ab === 'imposter')) {
                    ah.onSwitchIn(this, mon);
                }
            }
            this._updateParadox(mon);
            this._updateFormAbilities();
        }

        _applyHazards(mon) {
            const c = this.sides[mon.side].cond;
            if (this.itemKey(mon) === 'heavydutyboots') return;
            if (c.stealthRock) {
                const mod = this.env.BC.getTypeModifier('Rock', this.typesOf(mon));
                this.damage(mon, Math.max(1, Math.floor(mon.maxHp * mod / 8)), 'Pointed stones dug into ' + mon.name + '!', { indirect: true });
                if (mon.fainted) return;
            }
            if (!this.isGrounded(mon)) return;
            if (c.spikes) {
                const d = c.spikes === 1 ? 8 : c.spikes === 2 ? 6 : 4;
                this.damage(mon, Math.max(1, Math.floor(mon.maxHp / d)), mon.name + ' was hurt by the spikes!', { indirect: true });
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
            mon.switchCount++;
            const sh = Abilities.HOOKS[this.abilityKey(mon)]; if (sh && sh.onSwitchOut) sh.onSwitchOut(this, mon);
            this._leaveFieldCleanup(mon, 'switch');
            this.addLog('switch', mon.name + ' was withdrawn.', { mon: mon.uid, side: mon.side, slot });
            // anything tied to this Pokemon on the field ends
            this.allActive().forEach((o) => {
                if (o.volatiles.partialTrap && o.volatiles.partialTrap.source === mon) delete o.volatiles.partialTrap;
                if (o.volatiles.trapped && o.volatiles.trapped.source === mon) delete o.volatiles.trapped;
                if (o.volatiles.octolock && o.volatiles.octolock.source === mon) delete o.volatiles.octolock;
                if (o.volatiles.syrupy && o.volatiles.syrupy.source === mon) delete o.volatiles.syrupy;
            });
            const passed = opts && opts.pass ? { boosts: Object.assign({}, mon.boosts), critStage: mon.critStage, volatiles: {} } : null;
            if (passed) ['substitute', 'leechSeed', 'confusion', 'perish', 'focusEnergy'].forEach((k) => { if (mon.volatiles[k]) passed.volatiles[k] = mon.volatiles[k]; });
            mon.slot = null; side.active[slot] = null; if (mon.mimicBackup) { mon.moves = mon.mimicBackup; mon.mimicBackup = null; } mon.gasSuppressed = false; this._refreshGas(); this._checkPrimal();
            mon.volatiles = {}; mon.boosts = NO_BOOSTS(); mon.critStage = 0; mon.toxicN = mon.status === 'tox' ? 1 : 0;
            mon.moveActions = 0; mon.lastMove = null; mon.lastMoveFailed = false; mon.protectCount = 0; mon.timesHit = 0; mon.abilitySuppressed = false; mon.usedMoves = new Set(); mon.metronome = null;
            if (mon.mega) { /* stays Mega until it faints */ }
            return passed;
        }

        _switchOutIn(mon, to, opts) {
            if (this._commanderLocked(mon)) {
                this.addLog('fail', mon.name + " can't switch while Commander is active!", { mon: mon.uid });
                return false;
            }
            const slot = mon.slot;
            const passed = this._switchOut(mon, opts);
            this._enter([{ mon: to, slot }], 'switch', passed ? { pass: passed } : null);
            return true;
        }

        _doPrimal(mon) {
            if (!mon || mon.fainted || mon.primal || mon.mega || !this.itemActive(mon)) return false;
            const forme = this.data.primalFormeFor ? this.data.primalFormeFor(mon.baseRec.Name, mon.item) : null;
            if (!forme) return false;
            mon.speciesRec = forme; mon.primal = true;
            mon.types = speciesTypes(forme);
            const ab = Array.isArray(forme.Ability) ? forme.Ability[0] : forme.Ability;
            if (ab) { mon.ability = ab; mon.abilitySuppressed = false; }
            this._recalcStats(mon, false);
            this.addLog('mega', mon.name + "'s Primal Reversion! It reverted to its primal form!", { mon: mon.uid, primal: true, species: forme.Name, ability: mon.ability, types: mon.types.slice() });
            return true;
        }

        _doMega(mon) {
            const side = this.sides[mon.side];
            const info = !side.megaUsed ? this._megaFormeInfo(mon) : null;
            const forme = info && info.forme;
            if (!forme || mon.mega || mon.primal || side.megaUsed) return;
            if (info.byMove) this.addLog('mega', mon.name + "'s fervent wish has reached its trainer!", { mon: mon.uid });
            else this.addLog('mega', mon.name + "'s " + mon.item + ' is reacting to the Mega Ring!', { mon: mon.uid });
            mon.speciesRec = forme; mon.mega = true; side.megaUsed = true;
            mon.types = speciesTypes(forme);
            const ab = Array.isArray(forme.Ability) ? forme.Ability[0] : forme.Ability;
            if (ab) { mon.ability = ab; mon.abilitySuppressed = false; }
            this._recalcStats(mon, false);
            this.addLog('mega', mon.name + ' Mega Evolved into ' + forme.Name + '!', { mon: mon.uid, species: forme.Name, ability: mon.ability, types: mon.types.slice() });
            const key = norm(ab);
            const ah = Abilities.HOOKS[key];
            if (ah && ah.onSwitchIn) ah.onSwitchIn(this, mon);
            else if (ab && !Effects.IMPLEMENTED_ABILITIES.has(key) && (!Abilities.STATUS[key] || Abilities.STATUS[key].state === 'unimplemented')) this.noteUnimplemented('ability', ab, 'non-damage effects not implemented yet (damage modifiers, if any, come from BattleCalc)');
        }

        _gmaxSpec(mon) {
            if (!mon || !mon.baseRec) return null;
            const n = norm(mon.baseRec.Name);
            const GMAX = {
                venusaur: { forme: 'venusaur-gmax', type: 'Grass', move: 'G-Max Vine Lash', power: 130, desc: 'Deals 1/6 max HP per turn to non-Grass foes for 4 turns.' },
                charizard: { forme: 'charizard-gmax', type: 'Fire', move: 'G-Max Wildfire', power: 130, desc: 'Deals 1/6 max HP per turn to non-Fire foes for 4 turns.' },
                blastoise: { forme: 'blastoise-gmax', type: 'Water', move: 'G-Max Cannonade', power: 130, desc: 'Deals 1/6 max HP per turn to non-Water foes for 4 turns.' },
                butterfree: { forme: 'butterfree-gmax', type: 'Bug', move: 'G-Max Befuddle', power: 130, desc: 'Poisons, paralyzes, or puts foes to sleep.' },
                pikachu: { forme: 'pikachu-gmax', type: 'Electric', move: 'G-Max Volt Crash', power: 130, desc: 'Paralyzes both foes.' },
                meowth: { forme: 'meowth-gmax', type: 'Normal', move: 'G-Max Gold Rush', power: 130, desc: 'Confuses both foes.' },
                machamp: { forme: 'machamp-gmax', type: 'Fighting', move: 'G-Max Chi Strike', power: 95, desc: 'Raises user and ally critical-hit ratio.' },
                gengar: { forme: 'gengar-gmax', type: 'Ghost', move: 'G-Max Terror', power: 130, desc: 'Traps both foes.' },
                kingler: { forme: 'kingler-gmax', type: 'Water', move: 'G-Max Foam Burst', power: 130, desc: 'Lowers foes Speed by 2 stages.' },
                lapras: { forme: 'lapras-gmax', type: 'Ice', move: 'G-Max Resonance', power: 130, desc: 'Sets Aurora Veil for 5 turns.' },
                eevee: { forme: 'eevee-gmax', type: 'Normal', move: 'G-Max Cuddle', power: 130, desc: 'Infatuates opposite-gender foes.' },
                snorlax: { forme: 'snorlax-gmax', type: 'Normal', move: 'G-Max Replenish', power: 130, desc: 'Restores consumed Berries on user side.' },
                garbodor: { forme: 'garbodor-gmax', type: 'Poison', move: 'G-Max Malodor', power: 95, desc: 'Poisons both foes.' },
                melmetal: { forme: 'melmetal-gmax', type: 'Steel', move: 'G-Max Meltdown', power: 130, desc: 'Torments both foes.' },
                rillaboom: { forme: 'rillaboom-gmax', type: 'Grass', move: 'G-Max Drum Solo', power: 160, desc: 'Ignores the target ability.' },
                cinderace: { forme: 'cinderace-gmax', type: 'Fire', move: 'G-Max Fireball', power: 160, desc: 'Ignores the target ability.' },
                inteleon: { forme: 'inteleon-gmax', type: 'Water', move: 'G-Max Hydrosnipe', power: 160, desc: 'Ignores the target ability.' },
                corviknight: { forme: 'corviknight-gmax', type: 'Flying', move: 'G-Max Wind Rage', power: 130, desc: 'Clears screens, terrain, and hazards.' },
                orbeetle: { forme: 'orbeetle-gmax', type: 'Psychic', move: 'G-Max Gravitas', power: 130, desc: 'Sets Gravity for 5 turns.' },
                drednaw: { forme: 'drednaw-gmax', type: 'Water', move: 'G-Max Stonesurge', power: 130, desc: 'Sets Stealth Rock on foe side.' },
                coalossal: { forme: 'coalossal-gmax', type: 'Rock', move: 'G-Max Volcalith', power: 130, desc: 'Deals 1/6 max HP per turn to non-Rock foes for 4 turns.' },
                flapple: { forme: 'flapple-gmax', type: 'Grass', move: 'G-Max Tartness', power: 130, desc: 'Lowers foes Evasiveness by 1 stage.' },
                appletun: { forme: 'appletun-gmax', type: 'Grass', move: 'G-Max Sweetness', power: 130, desc: 'Cures status conditions of user and ally.' },
                sandaconda: { forme: 'sandaconda-gmax', type: 'Ground', move: 'G-Max Sandblast', power: 130, desc: 'Binds both foes for 4-5 turns.' },
                toxtricity: { forme: 'toxtricity-gmax', type: 'Electric', move: 'G-Max Stun Shock', power: 130, desc: 'Poisons or paralyzes both foes.' },
                toxtricitylowkey: { forme: 'toxtricity-lowkeygmax', type: 'Electric', move: 'G-Max Stun Shock', power: 130, desc: 'Poisons or paralyzes both foes.' },
                centiskorch: { forme: 'centiskorch-gmax', type: 'Fire', move: 'G-Max Centiferno', power: 130, desc: 'Binds both foes for 4-5 turns.' },
                hatterene: { forme: 'hatterene-gmax', type: 'Fairy', move: 'G-Max Smite', power: 130, desc: 'Confuses both foes.' },
                grimmsnarl: { forme: 'grimmsnarl-gmax', type: 'Dark', move: 'G-Max Snooze', power: 130, desc: '50% chance to make the target drowsy.' },
                alcremie: { forme: 'alcremie-gmax', type: 'Fairy', move: 'G-Max Finale', power: 130, desc: 'Heals user and ally by 1/6 max HP.' },
                copperajah: { forme: 'copperajah-gmax', type: 'Steel', move: 'G-Max Steelsurge', power: 130, desc: 'Scatters steel hazards on foe side.' },
                duraludon: { forme: 'duraludon-gmax', type: 'Dragon', move: 'G-Max Depletion', power: 130, desc: 'Removes 2 PP from foes last used move.' },
                urshifu: { forme: 'urshifu-gmax', type: 'Dark', move: 'G-Max One Blow', power: 130, desc: 'Bypasses Protect and Max Guard.' },
                urshifurapidstrike: { forme: 'urshifu-rapidstrikegmax', type: 'Water', move: 'G-Max Rapid Flow', power: 130, desc: 'Bypasses Protect and Max Guard.' }
            };
            return GMAX[n] || null;
        }

        _signatureMoveRec(mon, rec) {
            if (!mon || !rec || norm(rec.name) !== 'ironhead') return rec;
            const n = norm((mon.speciesRec && mon.speciesRec.Name) || (mon.baseRec && mon.baseRec.Name) || '');
            if (n === 'zaciancrowned') {
                return { name: 'Behemoth Blade', type: 'Steel', power: 100, accuracy: 100, pp: rec.pp || 5, priority: 0, damage_class: 'Physical', tags: ['Contact'], short_descripton: 'Deals double damage to Dynamaxed targets.' };
            }
            if (n === 'zamazentacrowned') {
                return { name: 'Behemoth Bash', type: 'Steel', power: 100, accuracy: 100, pp: rec.pp || 5, priority: 0, damage_class: 'Physical', tags: ['Contact'], short_descripton: 'Deals double damage to Dynamaxed targets.' };
            }
            return rec;
        }

        _maxMoveRec(mon, rec) {
            if (!rec) return rec;
            if (rec.damage_class === 'Status') return this.data.move('Max Guard') || rec;
            const t = this.moveTypeOf(mon, rec) || rec.type || 'Normal';
            if (mon.gigantamaxed) {
                const gm = this._gmaxSpec(mon);
                if (gm && gm.type === t) {
                    return {
                        name: gm.move, type: gm.type, power: gm.power, accuracy: null, pp: 10, priority: 0,
                        damage_class: rec.damage_class || 'Physical', tags: [], short_descripton: gm.desc
                    };
                }
            }
            const MAP = {
                Fire: 'Max Flare', Water: 'Max Geyser', Electric: 'Max Lightning', Grass: 'Max Overgrowth',
                Ice: 'Max Hailstorm', Fighting: 'Max Knuckle', Poison: 'Max Ooze', Ground: 'Max Quake',
                Flying: 'Max Airstream', Psychic: 'Max Mindstorm', Bug: 'Max Flutterby', Rock: 'Max Rockfall',
                Ghost: 'Max Phantasm', Dragon: 'Max Wyrmwind', Dark: 'Max Darkness', Steel: 'Max Steelspike',
                Fairy: 'Max Starfall', Normal: 'Max Strike'
            };
            const base = this.data.move(MAP[t] || 'Max Strike');
            if (!base) return rec;
            return Object.assign({}, base, { damage_class: rec.damage_class || base.damage_class });
        }

        _doDynamax(mon) {
            const side = this.sides[mon.side];
            if (!this.rules.dynamax || mon.dynamaxed || side.dynamaxUsed || mon.mega || mon.primal || mon.terastallized || mon.fainted) return;
            mon.dynamaxed = true;
            side.dynamaxUsed = true;
            mon.dynamaxTurns = 3;
            mon.preDynamaxMaxHp = mon.maxHp;
            mon.maxHp = mon.maxHp * 2;
            mon.hp = mon.hp * 2;
            delete mon.volatiles.choiceLock;
            const gm = this._gmaxSpec(mon);
            if (gm) {
                mon.gigantamaxed = true;
                mon.gmaxForme = gm.forme;
                this.addLog('dynamax', mon.name + ' Gigantamaxed!', { mon: mon.uid, dynamaxTurns: mon.dynamaxTurns, gigantamax: true, forme: gm.forme, baseSpecies: mon.baseRec.Name });
            } else {
                this.addLog('dynamax', mon.name + ' Dynamaxed!', { mon: mon.uid, dynamaxTurns: mon.dynamaxTurns });
            }
        }

        _endDynamax(mon) {
            if (!mon || !mon.dynamaxed) return;
            const oldMax = mon.preDynamaxMaxHp || Math.max(1, Math.round(mon.maxHp / 2));
            const wasGmax = !!mon.gigantamaxed;
            mon.dynamaxed = false;
            mon.gigantamaxed = false;
            mon.gmaxForme = null;
            mon.dynamaxTurns = 0;
            mon.preDynamaxMaxHp = null;
            mon.maxHp = oldMax;
            mon.hp = mon.fainted || mon.hp <= 0 ? 0 : Math.max(1, Math.min(oldMax, Math.round(mon.hp / 2)));
            delete mon.volatiles.choiceLock;
            this.addLog('dynamaxEnd', mon.name + ' returned to normal size!', { mon: mon.uid, gigantamax: wasGmax, baseSpecies: mon.baseRec.Name });
        }

        _doTera(mon) {
            const side = this.sides[mon.side];
            if (!this.rules.tera || !mon.teraType || mon.terastallized || side.teraUsed || mon.mega || mon.primal) return;
            mon.terastallized = true; side.teraUsed = true;
            this.addLog('tera', mon.name + ' Terastallized into the ' + mon.teraType + ' type!', { mon: mon.uid, teraType: mon.teraType });
            if (/^Ogerpon/i.test(mon.baseRec.Name)) {
                const ik = norm(mon.item);
                const teraForme = ik === 'wellspringmask' ? 'Ogerpon-Wellspring-Tera'
                    : ik === 'hearthflamemask' ? 'Ogerpon-Hearthflame-Tera'
                    : ik === 'cornerstonemask' ? 'Ogerpon-Cornerstone-Tera'
                    : 'Ogerpon-Teal-Tera';
                mon.ogerponTera = true;
                mon.formeKey = 'tera';
                mon.ability = 'Embody Aspect';
                mon.baseAbility = 'Embody Aspect';
                mon.abilitySuppressed = false;
                mon.speciesRec = Object.assign({}, mon.baseRec, { Name: teraForme, Ability: ['Embody Aspect'] });
                this.addLog('ability', mon.name + ' shifted into its Tera Form and gained Embody Aspect!', { mon: mon.uid, forme: teraForme, ability: 'Embody Aspect' });
                if (Abilities.HOOKS.embodyaspect && Abilities.HOOKS.embodyaspect.onSwitchIn) Abilities.HOOKS.embodyaspect.onSwitchIn(this, mon);
            }
            if (/^Terapagos/.test(mon.baseRec.Name) && mon.formeKey !== 'stellar' && this.changeForme(mon, 'Terapagos-Stellar', { permanent: true })) {
                const oldHp = mon.hp, oldMax = mon.maxHp;
                mon.formeKey = 'stellar';
                mon.ability = 'Teraform Zero';
                mon.hp = Math.min(mon.maxHp, oldHp + (mon.maxHp - oldMax));
                this.addLog('ability', mon.name + ' transformed into Stellar Form!', { mon: mon.uid, forme: 'Terapagos-Stellar', ability: 'Teraform Zero' });
                if (Abilities.HOOKS.teraformzero && Abilities.HOOKS.teraformzero.onSwitchIn) Abilities.HOOKS.teraformzero.onSwitchIn(this, mon);
            }
        }

        // ---------------------------------------------------------------- fainting / damage / healing / boosts / status
        faint(mon) {
            if (mon.fainted) return;
            this._leaveFieldCleanup(mon, 'faint');
            mon.hp = 0; mon.fainted = true;
            this.addLog('faint', mon.name + ' fainted!', { mon: mon.uid });
            const slot = mon.slot;
            if (slot !== null) this.sides[mon.side].active[slot] = null;
            this.allActive().forEach((o) => {
                if (o.volatiles.partialTrap && o.volatiles.partialTrap.source === mon) delete o.volatiles.partialTrap;
                if (o.volatiles.trapped && o.volatiles.trapped.source === mon) delete o.volatiles.trapped;
            });
            mon.slot = null; mon.volatiles = {}; mon.boosts = NO_BOOSTS(); mon.status = null; mon.statusTurns = 0; mon.toxicN = 0; delete mon.statusStartedTurn;
            this._refreshGas(); this._checkPrimal();
            if (mon.mega || mon.primal) { // forme reverts on faint (the side keeps its used Mega Evolution)
                mon.speciesRec = mon.baseRec; mon.types = speciesTypes(mon.baseRec); mon.mega = false; mon.primal = false; mon.ability = mon.baseAbility;
                this._recalcStats(mon, false); mon.hp = 0;
            }
            if (!mon.ogerponTera) mon.terastallized = false;
            mon.gasSuppressed = false; this._refreshGas(); this._checkPrimal();
            if (mon.volatiles.grudge && mon.lastHitBy) { const a = this.allActive().find((o) => o.uid === mon.lastHitBy.uid); const mv = a && a.moves.find((x) => x.name === mon.lastHitBy.move); if (mv) { mv.pp = 0; this.addLog('volatile', a.name + "'s " + mv.name + ' lost all its PP due to the grudge!'); } }
            this.allActive().forEach((o) => { if (this.abilityKey(o) === 'soulheart') this.boost(o, { spa: 1 }, o, 'Soul-Heart'); });
            const fc = this.sides[mon.side]; fc.lastFaintTurn = this.turn;
            this._receiver(mon);
            this._updateFormAbilities();
        }

        /** Direct HP loss (not a move hit). Returns the HP actually lost. */
        damage(mon, amount, text, opts) {
            if (mon.fainted || amount <= 0) return 0;
            if (opts && opts.indirect && this.abilityKey(mon) === 'magicguard') return 0;
            const dealt = Math.min(mon.hp, amount);
            mon.hp -= dealt;
            mon.statTaken = (mon.statTaken || 0) + dealt / mon.maxHp * 100;
            if (text) this.addLog('damage', text + ' (' + mon.hp + '/' + mon.maxHp + ' HP)', { mon: mon.uid, amount: dealt });
            if (mon.hp <= 0) this.faint(mon);
            return dealt;
        }
        heal(mon, amount, text) {
            if (mon.fainted || amount <= 0 || mon.hp >= mon.maxHp) return 0;
            if (mon.volatiles.healBlock) { if (text) this.addLog('fail', mon.name + ' cannot heal (Heal Block)!'); return 0; }
            const got = Math.min(mon.maxHp - mon.hp, amount);
            mon.hp += got;
            if (text) this.addLog('heal', text + ' (' + mon.hp + '/' + mon.maxHp + ' HP)', { mon: mon.uid, amount: got });
            return got;
        }

        /** Stat stage changes. changes: { atk: +1, ... }. source: the acting Pokemon (or null). Returns true if any stat changed. */
        boost(mon, changes, source, cause, opts) {
            if (mon.fainted) return false;
            opts = opts || {};
            const ak = this.abilityKey(mon);
            const external = !!(source && source !== mon && source.side !== mon.side);
            const bk = (external && source) ? this.defAbilityKey(mon, source) : ak;
            let any = false; const applied = {};
            const packBefore = Object.values(mon.boosts).join();
            const ch = Object.assign({}, changes);
            if (external && this.sides[mon.side].cond.mist && this.abilityKey(source) !== 'infiltrator') { let blocked = false; Object.keys(ch).forEach((k) => { if (ch[k] < 0) { delete ch[k]; blocked = true; } }); if (blocked) this.addLog('fail', mon.name + ' is protected by the mist!'); }
            // Contrary reverses every change
            if (this.abilityKey(mon) === 'simple') Object.keys(ch).forEach((k) => { ch[k] = ch[k] * 2; });
            if (this.abilityKey(mon) === 'contrary') Object.keys(ch).forEach((k) => { ch[k] = -ch[k]; });
            // Mirror Armor bounces drops back at the source
            if (external && bk === 'mirrorarmor' && Object.values(ch).some((v) => v < 0)) {
                const bounce = {}; Object.keys(ch).forEach((k) => { if (ch[k] < 0) { bounce[k] = ch[k]; delete ch[k]; } });
                this.addLog('ability', mon.name + "'s Mirror Armor reflected the stat drop!");
                if (source && !source.fainted) this.boost(source, bounce, mon, 'Mirror Armor', { noReflect: true });
            }
            Object.keys(ch).forEach((k) => {
                if (k === 'crit' || ch[k] === 0) return;
                if (ch[k] < 0 && external) {
                    const blocks = Abilities.STAT_DROP_BLOCK[bk];
                    if (blocks && (blocks === 'all' || blocks.includes(k))) { if (!opts.quiet) this.addLog('ability', mon.name + "'s " + mon.ability + ' prevents stat loss!'); return; }
                    const side = this.sides[mon.side];
                    if (this.hasType(mon, 'Grass') && this.allActive().some((m) => m.side === mon.side && this.abilityKey(m) === 'flowerveil')) return;
                    if (this.itemKey(mon) === 'clearamulet') return;
                }
                const cur = mon.boosts[k];
                const next = Math.max(-6, Math.min(6, cur + ch[k]));
                const delta = next - cur;
                if (delta === 0) { this.addLog('boost', mon.name + "'s " + STAT_NAMES[k] + " won't go any " + (ch[k] > 0 ? 'higher' : 'lower') + '!'); return; }
                mon.boosts[k] = next; any = true; applied[k] = delta; if (delta > 0) mon.statsRaisedTurn = this.turn; else if (delta < 0) mon.statsLoweredTurn = this.turn;
                const mag = Math.abs(delta);
                this.addLog('boost', mon.name + "'s " + STAT_NAMES[k] + ' ' + (delta > 0 ? (mag >= 3 ? 'rose drastically' : mag === 2 ? 'rose sharply' : 'rose') : (mag >= 3 ? 'fell severely' : mag === 2 ? 'harshly fell' : 'fell')) + '!', { mon: mon.uid, stat: k, delta });
            });
            if (any && !opts.noTriggers) this._afterBoost(mon, applied, source, external);
            if (any && this.itemKey(mon) === 'ejectpack' && mon.slot !== null && packBefore !== Object.values(mon.boosts).join() && Object.values(ch).some((v) => v < 0) && this._benchOf(mon.side).length) { this.consumeItem(mon, 'used'); this.selfSwitches.push({ mon, pass: false }); }
            return any;
        }

        /** Reactions to stat changes: Defiant/Competitive, Opportunist, Mirror Herb, White Herb. */
        _afterBoost(mon, applied, source, external) {
            const drops = Object.keys(applied).filter((k) => applied[k] < 0), rises = Object.keys(applied).filter((k) => applied[k] > 0);
            const ak = this.abilityKey(mon);
            if (external && drops.length && !mon.fainted) {
                if (ak === 'defiant') this.boost(mon, { atk: 2 }, mon, 'Defiant', { noTriggers: true });
                if (ak === 'competitive') this.boost(mon, { spa: 2 }, mon, 'Competitive', { noTriggers: true });
            }
            if (drops.length && this.itemKey(mon) === 'whiteherb' && !mon.fainted) {
                const fix = {}; Object.keys(mon.boosts).forEach((k) => { if (mon.boosts[k] < 0) fix[k] = -mon.boosts[k]; });
                this.consumeItem(mon, 'used'); this.boost(mon, fix, mon, 'White Herb', { noTriggers: true });
            }
            if (rises.length && source === mon) {
                // opposing Opportunist / Mirror Herb copy the boosts
                this.foesOf(mon).forEach((f) => {
                    const copy = {}; rises.forEach((k) => { copy[k] = applied[k]; });
                    if (this.abilityKey(f) === 'opportunist') { this.addLog('ability', f.name + ' seized the opportunity!'); this.boost(f, copy, f, 'Opportunist', { noTriggers: true }); }
                    else if (this.itemKey(f) === 'mirrorherb') { this.consumeItem(f, 'used'); this.boost(f, copy, f, 'Mirror Herb', { noTriggers: true }); }
                });
            }
        }

        /** Can this Pokemon get this major status? Returns null if allowed or a reason string. */
        statusBlocker(mon, status, source) {
            if (mon.fainted) return 'fainted';
            if (mon.status) return 'already has a status condition';
            const types = this.typesOf(mon);
            const ak = this.defAbilityKey(mon, source);
            const corrosion = source && this.abilityKey(source) === 'corrosion';
            if (status === 'brn' && types.includes('Fire')) return 'Fire types cannot be burned';
            if (status === 'par' && types.includes('Electric')) return 'Electric types cannot be paralyzed';
            if ((status === 'psn' || status === 'tox') && (types.includes('Poison') || types.includes('Steel')) && !corrosion) return 'Poison and Steel types cannot be poisoned';
            if (status === 'frb' && types.includes('Ice')) return 'Ice types cannot be frostbitten';
            if (status === 'frz' && (types.includes('Ice') || this.effectiveWeather() === 'sun')) return types.includes('Ice') ? 'Ice types cannot be frozen' : 'it is too sunny to freeze';
            if (this.isGrounded(mon)) {
                if (this.field.terrain === 'misty') return 'Misty Terrain protects grounded Pokemon';
                if (status === 'slp' && this.field.terrain === 'electric') return 'Electric Terrain keeps grounded Pokemon awake';
            }
            const imm = Abilities.STATUS_IMMUNE[ak];
            if (imm && (imm === 'all' || imm.includes(status))) return mon.ability + ' prevents it';
            if (ak === 'shieldsdown' && /^Minior/.test(mon.baseRec.Name) && !mon.formeKey) return 'Shields Down protects Minior in Meteor Form';
            if (ak === 'leafguard' && this.effectiveWeather() === 'sun') return 'Leaf Guard in harsh sunlight';
            // ally-protecting abilities
            if (status === 'slp') {
                if (this.allActive().some((m) => m.side === mon.side && this.defAbilityKey(m, source) === 'sweetveil')) return 'Sweet Veil';
                if (this.allActive().some((m) => m.volatiles.uproar)) return 'an Uproar is going on';
            }
            if (this.hasType(mon, 'Grass') && this.allActive().some((m) => m.side === mon.side && this.defAbilityKey(m, source) === 'flowerveil')) return 'Flower Veil';
            if ((status === 'psn' || status === 'tox') && this.allActive().some((m) => m.side === mon.side && this.defAbilityKey(m, source) === 'pastelveil')) return 'Pastel Veil';
            if (source && source !== mon && this.abilityKey(source) !== 'infiltrator' && this.sides[mon.side].cond.safeguard) return 'Safeguard';
            if (mon.volatiles.substitute && source && source !== mon) return 'it has a substitute';
            return null;
        }

        setStatus(mon, status, source, cause, opts) {
            const why = this.statusBlocker(mon, status, source);
            if (why) { if (!(opts && opts.quiet)) this.addLog('fail', "It doesn't affect " + mon.name + ' (' + why + ').'); return false; }
            mon.status = status; mon.toxicN = status === 'tox' ? 1 : 0;
            if (status === 'slp' || status === 'frz') mon.statusStartedTurn = this.turn;
            if (status === 'slp') mon.statusTurns = 0;
            this.addLog('status', mon.name + ' ' + STATUS_TEXT[status] + '!', { mon: mon.uid, status });
            if (source && source !== mon && this.abilityKey(mon) === 'synchronize' && ['brn', 'par', 'psn', 'tox'].includes(status) && !(opts && opts.noSync)) {
                this.addLog('ability', mon.name + "'s Synchronize passed the status back!");
                this.setStatus(source, status, mon, 'Synchronize', { quiet: true, noSync: true });
            }
            if (source && source !== mon && (status === 'psn' || status === 'tox') && this.abilityKey(source) === 'poisonpuppeteer') this._applyConfusion(mon, source, true);
            this._itemUpdate(mon);
            return true;
        }
        cureStatus(mon, text) {
            if (!mon.status) return;
            mon.status = null; mon.statusTurns = 0; mon.toxicN = 0;
            delete mon.statusStartedTurn;
            this.addLog('status', text || (mon.name + ' was cured of its status condition.'), { mon: mon.uid, cured: true });
        }

        // ---------------------------------------------------------------- turn resolution
        * _resolveTurn(choices) {
            this.queue = []; this.selfSwitches = [];
            this.allActive().forEach((m) => { m.movedThisTurn = false; });
            [0, 1].forEach((si) => [0, 1].forEach((slot) => {
                const d = choices[si][slot]; const mon = this.sides[si].active[slot];
                if (!d || !mon) return;
                if (mon.volatiles.commanding) return; // Tatsugiri inside Dondozo's mouth does not act
                if (d.kind === 'switch') { this.queue.push({ type: 'switch', mon, to: this.sides[si].team[d.teamIdx] }); return; }
                if (d.mega) this.queue.push({ type: 'mega', mon });
                if (d.tera) this.queue.push({ type: 'tera', mon });
                if (d.dynamax) this.queue.push({ type: 'dynamax', mon });
                this.queue.push(this._moveAction(mon, d));
            }));
            this.queue.forEach((a) => { if (a.type === 'move' && a.rec && this.moveInfo(a.rec).key === 'beakblast' && !a.struggle) { a.mon.volatiles.beakBlast = true; this.addLog('volatile', a.mon.name + ' started heating up its beak!'); } });
            this.queue.forEach((a) => { a.tie = this.rng.next(); if (a.type === 'move' && !a.struggle && this.itemKey(a.mon) === 'quickclaw') a.qc = this.randomChance(20, 100, a.mon.name + "'s Quick Claw"); if (a.type === 'move' && !a.struggle && this.abilityKey(a.mon) === 'quickdraw' && !this.moveInfo(a.rec).isStatus) a.qc = this.randomChance(30, 100, a.mon.name + "'s Quick Draw") || a.qc;
                if (a.type === 'move' && a.rec && this.itemKey(a.mon) === 'custapberry' && a.mon.hp <= a.mon.maxHp / 4 && this.canEatBerry(a.mon)) { this.consumeItem(a.mon, 'eaten'); a.qc = true; } });
            this._sortQueue(true);
            while (this.queue.length) {
                this._sortQueue(false);
                const a = this.queue.shift();
                yield* this._runAction(a);
                this._symbiosis();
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
            // Grassy Glide gains +1 priority while grounded under Grassy Terrain.
            if (info.key === 'grassyglide' && this.field.terrain === 'grassy' && this.isGrounded(a.mon)) pri++;
            const h = Abilities.HOOKS[this.abilityKey(a.mon)];
            if (h && h.onModifyPriority) pri = h.onModifyPriority(this, a.mon, info, pri);
            const ih = Items.HOOKS[this.itemKey(a.mon)];
            if (ih && ih.onModifyPriority) pri = ih.onModifyPriority(this, a.mon, info, pri);
            if (a.qc) pri += 0.1;
            if (['laggingtail', 'fullincense'].includes(this.itemKey(a.mon))) pri -= 0.1;
            if (info.isStatus && this.abilityKey(a.mon) === 'myceliummight') pri -= 0.1;
            return pri;
        }

        _sortQueue(first) {
            const tr = !!this.field.trickRoom;
            this.queue.forEach((a) => {
                const rank = a.type === 'switch' ? 0 : (a.type === 'mega' || a.type === 'tera' || a.type === 'dynamax') ? 1 : 2;
                a.k = { rank, pri: rank === 2 ? (a.forcedPriority !== undefined ? a.forcedPriority : this._movePriority(a)) : 0, spe: this.effectiveSpeed(a.mon) };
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
            if (mon.fainted || mon.slot === null) {
                if (a.type === 'move' && a.rec) mon.moveHistory.push({ turn: this.turn, move: a.rec.name, outcome: 'skipped', reason: mon.fainted ? 'fainted' : 'left-field' });
                return;
            }
            if (a.type === 'switch') {
                if (a.to.fainted || a.to.slot !== null) return;
                this.queue.filter((x) => x.type === 'move' && x.rec && x.rec.name === 'Pursuit' && x.mon.side !== mon.side && !x.mon.fainted && x.mon.slot !== null).forEach((x) => {
                    if (mon.fainted) return;
                    this.queue.splice(this.queue.indexOf(x), 1); x.mon.volatiles.pursuing = true;
                    x.target = { side: mon.side, slot: mon.slot }; this._runMove(x); delete x.mon.volatiles.pursuing;
                });
                if (!mon.fainted) this._switchOutIn(mon, a.to);
                return;
            }
            if (a.type === 'mega') { this._doMega(mon); return; }
            if (a.type === 'tera') { this._doTera(mon); return; }
            if (a.type === 'dynamax') { this._doDynamax(mon); return; }
            this._runMove(a);
        }

        * _processSelfSwitches() {
            while (this.selfSwitches.length && !this.ended) {
                const s = this.selfSwitches.shift();
                const mon = s.mon;
                if (mon.fainted || mon.slot === null || this._commanderLocked(mon) || !this._benchOf(mon.side).length) continue;
                const got = yield { type: 'switch', sides: [mon.side], slots: { [mon.side]: [mon.slot] } };
                const to = this.sides[mon.side].team[got[mon.side][0]];
                this._switchOutIn(mon, to, s.pass ? { pass: true } : null);
                if (s.shedSub && !to.fainted && to.slot !== null) to.volatiles.substitute = { hp: s.shedSub };
            }
        }

        // ---------------------------------------------------------------- one move action
        _runMove(a) {
            const mon = a.mon;
            mon.movedThisTurn = true;
            delete mon.volatiles.destinyBond;
            if (mon.volatiles.glaiveRush) { delete mon.volatiles.glaiveRush; this.addLog('volatile', mon.name + ' is no longer wide open.'); }
            if (a.forced && a.forced.kind === 'recharge') {
                delete mon.volatiles.forced;
                this.addLog('move', mon.name + ' must recharge!'); return;
            }
            let rec = a.rec, mv = a.mv || null, target = a.target;
            const struggle = !!a.struggle;
            if (!struggle) rec = this._signatureMoveRec(mon, rec);
            if (mon.dynamaxed && !struggle) rec = this._maxMoveRec(mon, rec);
            const locked = !!(a.forced && (a.forced.kind === 'rampage' || a.forced.kind === 'charge'));
            if (!mon.dynamaxed && mon.volatiles.encore && !struggle && !locked && rec.name !== mon.volatiles.encore.move) {
                const m2 = mon.moves.find((m) => m.name === mon.volatiles.encore.move);
                if (m2 && m2.pp > 0) { mv = m2; rec = m2.rec; target = null; }
            }
            const history = { turn: this.turn, move: rec.name, target: target ? { ...target } : null, outcome: 'pending' };
            mon.moveHistory.push(history);
            if (!this._beforeMove(mon, rec)) { history.outcome = 'blocked'; if (locked) { delete mon.volatiles.forced; delete mon.volatiles.invulnerable; } return; }
            if (mv && !locked && !a.instructed) mv.pp = Math.max(0, mv.pp - 1);
            mon.moveActions++; mon.lastMove = rec.name; this.lastMoveUsed = rec.name;
            (mon.usedMoves = mon.usedMoves || new Set()).add(rec.name);
            if (!struggle && !mon.dynamaxed && ((this.itemActive(mon) && /^choice(band|scarf|specs)$/.test(this.itemKey(mon))) || this.abilityKey(mon) === 'gorillatactics')) mon.volatiles.choiceLock = { move: rec.name };
            const chargedNow = !!(a.forced && a.forced.kind === 'charge');
            if (chargedNow) { delete mon.volatiles.forced; delete mon.volatiles.invulnerable; }
            this._itemUpdate(mon);
            const prevFailed = mon.lastMoveFailed;
            if (mon.volatiles.powder && this.moveTypeOf(mon, rec) === 'Fire') { history.outcome = 'failed'; history.reason = 'powder'; mon.lastMoveFailed = true; this.addLog('move', 'The powder exploded on ' + mon.name + '!'); this.damage(mon, Math.max(1, Math.floor(mon.maxHp / 4)), mon.name + ' was hurt by the explosion', { indirect: true }); return; } mon.prevMoveFailed = !!prevFailed;
            const okMove = this._useMove(mon, rec, target, { struggle, mv, charged: chargedNow });
            history.outcome = okMove ? 'success' : 'failed';
            mon.lastMoveFailed = !okMove; delete mon.volatiles.beakBlast;
            if (!mon.metronome || mon.metronome.move !== rec.name) mon.metronome = { move: rec.name, count: 1 }; else mon.metronome.count++;
            return okMove;
        }

        /** Pre-move checks in Showdown's priority order. Returns false if the Pokemon cannot move. */
        _beforeMove(mon, rec) {
            const v = mon.volatiles; const info = this.moveInfo(rec);
            if (mon.status === 'slp') {
                const asleepTurn = mon.statusStartedTurn == null ? this.turn : mon.statusStartedTurn;
                const turnAge = this.turn - asleepTurn;
                if (turnAge >= 2 || (turnAge >= 1 && this.randomChance(1, 3, mon.name + ' wakes from sleep'))) this.cureStatus(mon, mon.name + ' woke up!');
                else if (!['sleeptalk', 'snore'].includes(info.key)) { this.addLog('cant', mon.name + ' is fast asleep.'); return false; }
            }
            if (mon.status === 'frz') {
                const frozenTurn = mon.statusStartedTurn == null ? this.turn : mon.statusStartedTurn;
                if (this.turn - frozenTurn >= 3 || this.randomChance(1, 4, mon.name + ' thaws out')) this.cureStatus(mon, mon.name + ' thawed out!');
                else { this.addLog('cant', mon.name + ' is frozen solid!'); return false; }
            }
            if (this.abilityKey(mon) === 'truant') { v.truant = !v.truant; if (!v.truant) { this.addLog('cant', mon.name + ' is loafing around!'); return false; } }
            if (v.flinch) { delete v.flinch; if (!mon.dynamaxed) { this.addLog('cant', mon.name + ' flinched and couldn\'t move!'); if (this.abilityKey(mon) === 'steadfast') this.boost(mon, { spe: 1 }, mon, 'Steadfast'); return false; } }
            if (v.throatChop && info.sound) { this.addLog('cant', mon.name + " can't use " + rec.name + ' because of Throat Chop!'); return false; }
            if (!mon.dynamaxed && v.disable && v.disable.move === rec.name) { this.addLog('cant', mon.name + "'s " + rec.name + ' is disabled!'); return false; }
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
            if (info.eff.charge && !ctx.charged) {
                if (this.itemKey(user) !== 'powerherb') return this._useCharge(user, rec, info, ttype, targetSpec, ctx);
                this.consumeItem(user, 'used');
                (info.eff.statChanges || []).filter((g) => g.timing === 'on_charge' && g.target === 'user').forEach((g) => this.boost(user, { [g.stat]: g.stages }, user, rec.name));
            }
            const ah = Abilities.HOOKS[this.abilityKey(user)];
            if (ah && ah.onBeforeMove && !ctx.struggle) ah.onBeforeMove(this, user, info);
            if (!ctx.skipLog) this._moveEntry = this.addLog('move', user.name + ' used ' + rec.name + '!', { mon: user.uid, move: rec.name, moveType: this.moveTypeOf(user, rec), category: rec.category || rec.damage_class });
            else if (!ctx.charged) this._moveEntry = null;
            if ((info.hand.firstTurnOnly || (info.eff.protection && info.eff.protection.firstTurnOnly)) &&
                (user.enteredTurn + 1 !== this.turn || user.moveActions !== 1)) return this._fail(user);
            if (info.hand.unimplemented) { this.noteUnimplemented('move', rec.name, info.hand.unimplemented); return this._fail(user, 'But it failed! (not implemented yet)'); }
            if (Moves.UNIMPL[info.key]) { this.noteUnimplemented('move', rec.name, Moves.UNIMPL[info.key]); if (info.isStatus) return this._fail(user, 'But it failed! (not implemented yet)'); }
            else if (!info.described) {
                this.noteUnimplemented('move', rec.name, 'no structured effect data in moves.json and no hand-written entry; description: "' + (rec.short_descripton || '') + '"');
                if (info.isStatus) return this._fail(user, 'But nothing happened! (not implemented yet)');
            }
            if (info.key === 'steelroller' && !this.field.terrain) return this._fail(user, 'But it failed! (no terrain active)');
            if (info.hand.selfDestruct && this.allActive().some((m) => this.abilityKey(m) === 'damp')) return this._fail(user, 'But it failed! (Damp prevents it)');
            if (Moves.DELAYED[info.key]) return this._useDelayed(user, rec, info, targetSpec, ttype);
            const primal = this.field.primal, mt = info.isStatus ? '' : this.moveTypeOf(user, rec);
            if ((primal === 'desolateland' && mt === 'Water' && this.effectiveWeather() === 'sun') || (primal === 'primordialsea' && mt === 'Fire' && this.effectiveWeather() === 'rain')) { this.addLog('fail', 'The ' + mt + '-type attack fizzled out in the extreme weather!'); return false; }
            this.ignoringMove = !!(info.hand.ignoreAbility || (info.isStatus && this.abilityKey(user) === 'myceliummight'));
            let ok;
            if (info.eff.protection) ok = this._doProtect(user, info);
            else if (['self', 'allySide', 'foeSide', 'field'].includes(ttype)) ok = this._useUntargeted(user, info, ttype);
            else ok = this._useTargeted(user, rec, info, ttype, targetSpec, ctx);
            if (info.hand.selfDestruct && !user.fainted && (ctx.resolved || ttype === 'self')) this.faint(user);
            this.ignoringMove = false;
            if ((info.key === 'surf' || info.key === 'dive') && !user.fainted && this.abilityKey(user) === 'gulpmissile' && /^Cramorant/.test(user.baseRec.Name) && !user.volatiles.gulp) {
                const prey = user.hp > user.maxHp / 2 ? 'arrokuda' : 'pikachu';
                const fName = prey === 'arrokuda' ? 'Cramorant-Gulping' : 'Cramorant-Gorging';
                user.volatiles.gulp = prey;
                this.changeForme(user, fName);
                this.addLog('ability', user.name + ' caught a ' + (prey === 'arrokuda' ? 'Arrokuda' : 'Pikachu') + '!', { mon: user.uid, forme: fName });
            }
            if (ok && info.tags.includes('Dance') && !ctx.dance) this.allActive().filter((m) => m !== user && this.abilityKey(m) === 'dancer').forEach((m) => { this.addLog('ability', m.name + " joined the dance with Dancer!"); this._useMove(m, rec, null, { nested: true, dance: true }); });
            return ok;
        }

        /** Two-turn moves (moves.json `effects.charge`): turn 1 charges (possibly semi-invulnerable), turn 2 is a forced attack. */
        _useCharge(user, rec, info, ttype, targetSpec, ctx) {
            const c = info.eff.charge; const w = this.moveWeather(user);
            if (c.skipWeather && w === c.skipWeather) {
                this.addLog('volatile', user.name + ' used the weather to skip its charge turn!');
                (info.eff.statChanges || []).filter((g) => g.timing === 'on_charge').forEach((g) => { if (g.target === 'user') this.boost(user, { [g.stat]: g.stages }, user, rec.name); }); // Electro Shot still raises Sp. Atk
                return this._useMove(user, rec, targetSpec, Object.assign({}, ctx, { charged: true, skipLog: false }));
            }
            const TEXT = { air: ' flew up high!', underground: ' burrowed its way under the ground!', underwater: ' hid underwater!', vanished: ' vanished instantly!' };
            this.addLog('move', user.name + ' used ' + rec.name + '!', { mon: user.uid, move: rec.name, moveType: this.moveTypeOf(user, rec), category: rec.category || rec.damage_class });
            this.addLog('volatile', user.name + (TEXT[c.invulnerable] || ' is charging up!'));
            if (info.key === 'dive' && !user.fainted && this.abilityKey(user) === 'gulpmissile' && /^Cramorant/.test(user.baseRec.Name) && !user.volatiles.gulp) {
                const prey = user.hp > user.maxHp / 2 ? 'arrokuda' : 'pikachu';
                const fName = prey === 'arrokuda' ? 'Cramorant-Gulping' : 'Cramorant-Gorging';
                user.volatiles.gulp = prey;
                this.changeForme(user, fName);
                this.addLog('ability', user.name + ' caught a ' + (prey === 'arrokuda' ? 'Arrokuda' : 'Pikachu') + '!', { mon: user.uid, forme: fName });
            }
            user.volatiles.forced = { kind: 'charge', move: rec.name, target: targetSpec || null };
            if (c.invulnerable) user.volatiles.invulnerable = c.invulnerable;
            (info.eff.statChanges || []).filter((g) => g.timing === 'on_charge').forEach((g) => { if (g.target === 'user') this.boost(user, { [g.stat]: g.stages }, user, rec.name); });
            return true;
        }

        _hitsInvulnerable(user, t, info, kind) {
            if (kind === 'commander') return false;
            if (this.abilityKey(user) === 'noguard' || this.abilityKey(t) === 'noguard') return true;
            if (user.volatiles.lockOn && user.volatiles.lockOn.uid === t.uid) return true;
            const ok = { air: ['gust', 'twister', 'thunder', 'skyuppercut', 'hurricane', 'smackdown', 'thousandarrows', 'whirlwind'], underground: ['earthquake', 'magnitude', 'fissure', 'bulldoze'], underwater: ['surf', 'whirlpool'], vanished: [] };
            return (ok[kind] || []).includes(info.key);
        }

        _stallCheck(mon) {
            const pending = this.queue.some((a) => a.type === 'move' || a.type === 'switch');
            if (!pending) return false;
            mon.protectActions++;
            const n = mon.protectCount;
            const ok = n === 0 ? true : this.randomChance(1, Math.pow(3, Math.min(n, 6)), mon.name + ' consecutive protection');
            mon.stallUsedTurn = this.turn;
            if (ok) { mon.protectCount++; return true; }
            mon.protectCount = 0; return false;
        }

        _doProtect(user, info) {
            const p = info.eff.protection;
            // This format does not apply the consecutive Protect failure roll to Wide Guard.
            const wideGuard = p.scope === 'team' && p.class === 'multi_target_only';
            if (!wideGuard && !this._stallCheck(user)) return this._fail(user);
            if (p.class === 'survive') { user.volatiles.endure = true; this.addLog('protect', user.name + ' braced itself!'); return true; }
            if (p.scope === 'team') {
                const c = this.sides[user.side].cond; c.guards = c.guards || [];
                c.guards.push({ cls: p.class, owner: user, name: info.rec.name });
                if (this._moveEntry) this._moveEntry.targets = this.sides[user.side].active.filter((x) => x && !x.fainted).map((x) => x.uid);
                this.addLog('protect', info.rec.name + ' protected ' + this.sides[user.side].name + "'s team!");
                return true;
            }
            user.volatiles.protect = { cls: p.class, onContact: p.onContact || null, name: info.rec.name };
            if (this._moveEntry) this._moveEntry.targets = [user.uid];
            this.addLog('protect', user.name + ' protected itself!', { mon: user.uid });
            return true;
        }

        /** Returns true if `target` is protected from this move (and applies on-contact punishments). */
        _checkProtect(user, target, info, ttype, ctx) {
            if (target === user) return false;
            if (info.bypassProtect) {
                if (info.hand.breaksProtect) this._breakProtect(target);
                return false;
            }
            const isStatus = info.isStatus; const spread = ttype === 'allAdjacentFoes' || ttype === 'allAdjacent';
            const guards = this.sides[target.side].cond.guards || [];
            const uk = this.abilityKey(user);
            const canPierceContact = info.contact && !isStatus && (uk === 'unseenfist' || uk === 'piercingdrill');
            for (const g of guards) {
                let blocks = false;
                if (g.cls === 'multi_target_only') blocks = spread && user.side !== target.side;
                else if (g.cls === 'priority_only') blocks = user.side !== target.side && this._movePriority({ mon: user, rec: info.rec }) > 0;
                else if (g.cls === 'damage_only') blocks = !isStatus;
                else if (g.cls === 'status_only') blocks = isStatus && user.side !== target.side;
                else if (g.cls === 'full') blocks = true;
                if (blocks) {
                    if (canPierceContact) {
                        if (ctx && uk === 'piercingdrill') { ctx._pierceMult = 0.25; if (ctx._pierceMap) ctx._pierceMap.set(target.uid, 0.25); }
                        this.addLog('ability', user.name + "'s " + user.ability + ' bypassed ' + g.name + '!');
                        return false;
                    }
                    this.addLog('protect', target.name + ' was protected by ' + g.name + '!', { mon: target.uid, blocked: true }); return true;
                }
            }
            const p = target.volatiles.protect;
            if (!p) return false;
            const blocks = p.cls === 'full' || (p.cls === 'damage_only' && !isStatus) || (p.cls === 'status_only' && isStatus);
            if (!blocks) return false;
            if (canPierceContact) {
                if (ctx && uk === 'piercingdrill') { ctx._pierceMult = 0.25; if (ctx._pierceMap) ctx._pierceMap.set(target.uid, 0.25); }
                this.addLog('ability', user.name + "'s " + user.ability + ' bypassed the protection!');
                return false;
            }
            this.addLog('protect', target.name + ' protected itself!', { mon: target.uid, blocked: true });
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
            if (['stalwart', 'propellertail'].includes(this.abilityKey(user)) || info.hand.noRedirect) return original;
            if (original.side !== user.side) {
                const cands = this.sides[original.side].active.filter((m) => m && !m.fainted && m !== user && (m.volatiles.followMe || (m.volatiles.ragePowder && !this.hasType(user, 'Grass'))));
                if (cands.length) {
                    cands.sort((a, b) => ((a.volatiles.followMe || a.volatiles.ragePowder).order - (b.volatiles.followMe || b.volatiles.ragePowder).order));
                    const r = cands[0];
                    if (r !== original) this.addLog('redirect', r.name + ' became the center of attention!');
                    return r;
                }
            }
            const ty = this.moveTypeOf(user, info.rec);
            const rod = this.allActive().find((m) => m !== user && m !== original && ((this.defAbilityKey(m, user) === 'lightningrod' && ty === 'Electric') || (this.defAbilityKey(m, user) === 'stormdrain' && ty === 'Water')));
            if (rod) { this.addLog('redirect', rod.name + "'s " + rod.ability + ' drew the attack!'); return rod; }
            return original;
        }

        _commanderTarget(target) {
            if (!target || !target.volatiles.commanding) return target;
            const d = this.allActive().find((m) => m.uid === target.volatiles.commanding);
            if (!d) return target;
            this.addLog('redirect', d.name + ' took the attack for ' + target.name + '.');
            return d;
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
                // A commanding Tatsugiri directs a targeted move to its Dondozo.
                // Spread moves retain their normal target list.
                if (t.volatiles.commanding) return { list: [this._commanderTarget(t)] };
                return { list: [this._redirect(user, info, t)] };
            }
            if (ttype === 'adjacentAlly') return ally ? { list: [this._commanderTarget(ally)] } : { fail: 'But it failed! (no ally)' };
            if (ttype === 'allAdjacentFoes') return foes.length ? { list: foes } : { fail: 'But there was no target...' };
            if (ttype === 'allAdjacent') { const l = foes.concat(ally ? [ally] : []); return l.length ? { list: l } : { fail: 'But there was no target...' }; }
            if (ttype === 'randomNormal') return foes.length ? { list: [this._commanderTarget(foes[this.random(foes.length, 'random foe')])] } : { fail: 'But there was no target...' };
            return { fail: 'But it failed!' };
        }

        _accuracyCheck(user, target, info) {
            const rec = info.rec;
            if (target === user) return true;
            const uk = this.abilityKey(user), tk = this.defAbilityKey(target, user);
            if (uk === 'noguard' || tk === 'noguard') return true;
            if (target.volatiles.telekinesis && !(info.eff.fixedDamage && info.eff.fixedDamage.kind === 'ohko')) return true;
            if (target.volatiles.glaiveRush) return true; // Wide Open: moves cannot miss
            if (user.volatiles.lockOn && user.volatiles.lockOn.uid === target.uid) { delete user.volatiles.lockOn; return true; }
            let acc = rec.accuracy;
            const w = this.moveWeather(user); const hw = info.hand.accWeather;
            if (hw && w && hw[w] !== undefined) { if (hw[w] === 'always') return true; acc = hw[w]; }
            if (acc == null) return true;
            const ignoreEva = uk === 'unaware' || uk === 'mindseye' || target.volatiles.identified;
            const accStage = tk === 'unaware' ? 0 : user.boosts.acc, evaStage = ignoreEva ? Math.min(0, target.boosts.eva) : target.boosts.eva;
            const stage = Math.max(-6, Math.min(6, accStage - evaStage));
            const table = [1, 4 / 3, 5 / 3, 2, 7 / 3, 8 / 3, 3];
            acc = stage >= 0 ? Math.floor(acc * table[stage]) : Math.floor(acc / table[-stage]);
            if (this.field.gravity) acc = Math.floor(acc * 5 / 3);
            let m = 1;
            if (uk === 'compoundeyes') m *= 1.3;
            if (uk === 'hustle' && rec.damage_class === 'Physical') m *= 0.8;
            const ui = this.itemKey(user); if (ui === 'widelens') m *= 1.1; if (ui === 'zoomlens' && target.movedThisTurn) m *= 1.2;
            if (tk === 'sandveil' && w === 'sand') m *= 0.8; if (tk === 'snowcloak' && (w === 'snow' || w === 'hail')) m *= 0.8;
            if (tk === 'tangledfeet' && target.volatiles.confusion) m *= 0.5;
            if (this.itemKey(target) === 'brightpowder') m *= 0.9;
            if (this.allActive().some((x) => x.side === user.side && this.abilityKey(x) === 'victorystar')) m *= 1.1;
            if (this.itemKey(target) === 'laxincense') m *= 0.9;
            if (user.volatiles.micle) { m *= 1.2; delete user.volatiles.micle; }
            acc = Math.min(100, Math.floor(acc * m));
            const hit = this.randomChance(acc, 100, 'accuracy of ' + rec.name + ' vs ' + target.name);
            if (!hit && this.itemKey(user) === 'blunderpolicy') { this.consumeItem(user, 'used'); this.boost(user, { spe: 2 }, user, 'Blunder Policy'); }
            return hit;
        }

        // ---------------------------------------------------------------- non-targeted moves (self / side / field)
        _setWeather(w, turns, user, text) { return this.setWeather(w, turns, user, text); }
        setWeather(w, turns, source, text) {
            if (this.field.weather === w) return false;
            if (this.field.primal) { this.addLog('fail', 'The extreme weather was not affected!'); return false; }
            const rock = { sun: 'heatrock', rain: 'damprock', sand: 'smoothrock', snow: 'icyrock', hail: 'icyrock' }[w];
            if (source && rock && this.itemKey(source) === rock) turns = 8;
            this.field.weather = w; this.field.weatherTurns = turns;
            this._updateFormAbilities(); this.allActive().forEach((m) => this._updateParadox(m));
            this.addLog('field', text || { sun: 'The sunlight turned harsh!', rain: 'It started to rain!', sand: 'A sandstorm kicked up!', snow: 'It started to snow!', hail: 'It started to hail!' }[w]);
            return true;
        }
        setTerrain(t, turns, source, text) {
            if (this.field.terrain === t) return false;
            if (source && this.itemKey(source) === 'terrainextender') turns = 8;
            this.field.terrain = t; this.field.terrainTurns = turns; this._updateFormAbilities(); this.allActive().forEach((m) => this._updateParadox(m));
            this.addLog('field', text || { electric: 'An electric current ran across the battlefield!', grassy: 'Grass grew to cover the battlefield!', misty: 'Mist swirled around the battlefield!', psychic: 'The battlefield got weird!' }[t]);
            this.allActive().forEach((m) => this._terrainSeed(m));
            return true;
        }
        setPrimalWeather(w, ability, text) {
            const f = this.field; f.primal = ability; f.weather = w; f.weatherTurns = 9999;
            this.addLog('field', text); this._updateFormAbilities();
        }
        _checkPrimal() {
            const f = this.field;
            if (f.primal && !this.allActive().some((m) => this.abilityKey(m) === f.primal)) { f.primal = null; f.weather = null; f.weatherTurns = 0; this.addLog('field', 'The extreme weather subsided.'); this._updateFormAbilities(); }
        }
        _refreshGas() {
            const gas = this.allActive().filter((m) => norm(m.ability) === 'neutralizinggas' && !m.abilitySuppressed);
            this.allActive().forEach((m) => {
                const raw = norm(m.ability);
                m.gasSuppressed = gas.length > 0 && raw !== 'neutralizinggas' && !(Abilities.NO_SUPPRESS && Abilities.NO_SUPPRESS.has(raw)) && !(m.item && norm(m.item) === 'abilityshield');
            });
        }
        _updateParadox(m) {
            const k = this.abilityKey(m);
            if (k !== 'protosynthesis' && k !== 'quarkdrive') return;
            const vk = k === 'protosynthesis' ? 'protosynthesis' : 'quarkDrive';
            const natural = k === 'protosynthesis' ? this.effectiveWeather() === 'sun' : this.field.terrain === 'electric';
            if (!natural && !m.volatiles[vk] && this.itemKey(m) === 'boosterenergy') { m.volatiles[vk] = true; this.consumeItem(m, 'used'); this.addLog('ability', m.name + "'s " + m.ability + ' was activated!'); }
        }
        _typeFromItem(m) {
            const k = norm(m.item || ''); const ak = this.abilityKey(m);
            const PLATES = { flameplate: 'Fire', splashplate: 'Water', zapplate: 'Electric', meadowplate: 'Grass', icicleplate: 'Ice', fistplate: 'Fighting', toxicplate: 'Poison', earthplate: 'Ground', skyplate: 'Flying', mindplate: 'Psychic', insectplate: 'Bug', stoneplate: 'Rock', spookyplate: 'Ghost', dracoplate: 'Dragon', dreadplate: 'Dark', ironplate: 'Steel', pixieplate: 'Fairy' };
            if (ak === 'rkssystem' && /^Silvally/.test(m.baseRec.Name)) {
                const want = /memory$/.test(k) ? cap(k.replace('memory', '')) : 'Normal';
                m.types = [want];
                const fName = want === 'Normal' ? 'Silvally' : 'Silvally-' + want;
                const rec = Object.assign({}, m.baseRec, { Name: fName, Type_1: want, Type_2: 'None' });
                m.speciesRec = rec;
                this.addLog('ability', m.name + ' is ' + want + ' type!', { mon: m.uid, forme: fName, types: [want] });
                return;
            }
            if (ak === 'multitype' && /^Arceus/.test(m.baseRec.Name)) {
                const want = PLATES[k] || 'Normal';
                m.types = [want];
                const fName = want === 'Normal' ? 'Arceus' : 'Arceus-' + want;
                const rec = Object.assign({}, m.baseRec, { Name: fName, Type_1: want, Type_2: 'None' });
                m.speciesRec = rec;
                this.addLog('ability', m.name + ' is ' + want + ' type!', { mon: m.uid, forme: fName, types: [want] });
                return;
            }
            const want = ak === 'multitype' ? PLATES[k] : (/memory$/.test(k) ? cap(k.replace('memory', '')) : null);
            if (want) m.types = [want];
        }
        _updateHpForme(m) {
            const k = this.abilityKey(m); const n = m.baseRec.Name; let want = null;
            if (k === 'zenmode' && /^Darmanitan/.test(n)) want = m.hp <= m.maxHp / 2 ? (/Galar/.test(n) ? 'Darmanitan-Galar-Zen' : 'Darmanitan-Zen') : null;
            else if (k === 'schooling' && /^Wishiwashi/.test(n)) want = m.level >= 20 && m.hp >= m.maxHp / 4 ? 'Wishiwashi-School' : null;
            else if (k === 'shieldsdown' && /^Minior/.test(n)) want = m.hp <= m.maxHp / 2 ? 'Minior-Core' : null;
            else return;
            if ((m.formeKey || null) === want) return;
            if (m.formeKey) this._revertForme(m);
            m.formeKey = null;
            if (want && this.changeForme(m, want)) { m.formeKey = want; this.addLog('ability', m.name + ' changed its forme!', { mon: m.uid, forme: want, types: m.types.slice() }); }
            else this.addLog('ability', m.name + ' returned to its original forme!', { mon: m.uid, forme: m.baseRec.Name, types: m.types.slice() });
        }
        _applyHealAmount(m, amt) {
            if (m.hp >= m.maxHp || m.volatiles.healBlock) return false;
            m.hp = Math.min(m.maxHp, m.hp + amt); this.addLog('heal', m.name + ' restored HP!', { mon: m.uid }); return true;
        }
        _terrainSeed(m) {
            const seed = { electric: ['electricseed', { def: 1 }], grassy: ['grassyseed', { def: 1 }], misty: ['mistyseed', { spd: 1 }], psychic: ['psychicseed', { spd: 1 }] }[this.field.terrain];
            if (seed && this.itemKey(m) === seed[0]) { this.boost(m, seed[1], m, m.item); this.consumeItem(m, 'used'); }
        }

        /** Item gets used up (Berries, Sash, seeds, gems...). Triggers Unburden. */
        consumeItem(mon, how) {
            if (!mon.item || mon.itemConsumed) return false;
            this.addLog('item', mon.name + "'s " + mon.item + ' was ' + (how || 'used up') + '.',
                { mon: mon.uid, berry: how === 'eaten' && /berry$/i.test(mon.item) ? mon.item : undefined });
            mon.itemConsumed = true; mon.lastItem = mon.item; if (how === 'eaten' || /Berry$/.test(mon.item)) mon.ateBerry = true;
            if (/Berry$/.test(mon.item) && this.abilityKey(mon) === 'cudchew') mon.cudChew = { item: mon.item, turn: this.turn };
            if (this.abilityKey(mon) === 'unburden') mon.volatiles.unburden = true;
            return true;
        }
        /** Item removed or swapped away (Knock Off, Thief...). */
        takeItem(mon, source, how) {
            if (!mon.item || mon.itemConsumed) return null;
            if (this.isOgerponMask(mon, mon.item)) return null;
            if (this.data.primalFormeFor && this.data.primalFormeFor(mon.baseRec.Name, mon.item)) return null;
            if (this.abilityKey(mon) === 'stickyhold' && source && source !== mon) return null;
            const it = mon.item; mon.item = ''; mon.itemConsumed = false;
            if (this.abilityKey(mon) === 'unburden') mon.volatiles.unburden = true;
            delete mon.volatiles.choiceLock;
            return it;
        }

        _useUntargeted(user, info, ttype) {
            const h = info.hand, eff = info.eff, rec = info.rec;
            const SNATCHABLE = /^(swordsdance|nastyplot|dragondance|calmmind|bulkup|agility|autotomize|rockpolish|irondefense|acidarmor|barrier|amnesia|cottonguard|quiverdance|shellsmash|shiftgear|coil|honeclaws|workup|growth|curse|meditate|sharpen|howl|harden|withdraw|defensecurl|doubleteam|minimize|cosmicpower|stockpile|bellydrum|filletaway|clangoroussoul|noretreat|tidyup|victorydance|takeheart|recover|roost|softboiled|milkdrink|slackoff|synthesis|moonlight|morningsun|shoreup|healorder|rest|wish|substitute|aquaring|ingrain|charge|focusenergy|laserfocus|magnetrise|refresh|healbell|aromatherapy|safeguard|mist|luckychant|reflect|lightscreen|auroraveil|tailwind|swallow|psychup|recycle)$/;
            const thief = info.isStatus && SNATCHABLE.test(info.key) && this.allActive().find((m) => m !== user && m.volatiles.snatch);
            if (thief) { delete thief.volatiles.snatch; this.addLog('move', thief.name + ' snatched ' + user.name + "'s move!"); this._useMove(thief, info.rec, null, { nested: true }); return true; }
            if (info.impl) return !!info.impl.run(this, user, user, info);
            const WEATHER_TEXT = { sun: 'The sunlight turned harsh!', rain: 'It started to rain!', sand: 'A sandstorm kicked up!', snow: 'It started to snow!', hail: 'It started to hail!' };
            const TERRAIN_TEXT = { electric: 'An electric current ran across the battlefield!', grassy: 'Grass grew to cover the battlefield!', misty: 'Mist swirled around the battlefield!', psychic: 'The battlefield got weird!' };
            if (h.weather) { if (!this.setWeather(h.weather, h.turns, user, WEATHER_TEXT[h.weather])) return this._fail(user); }
            else if (h.terrain) {
                if (!this.setTerrain(h.terrain, h.turns, user, TERRAIN_TEXT[h.terrain])) return this._fail(user);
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
                c[h.side] = (['reflect', 'lightScreen', 'auroraVeil'].includes(h.side) && this.itemKey(user) === 'lightclay') ? 8 : h.turns; this.addLog('field', rec.name + ' took effect on ' + this.sides[user.side].name + "'s side!", { mon: user.uid, side: user.side, cond: h.side });
            } else if (h.hazard) {
                const c = this.sides[1 - user.side].cond;
                if (h.max) { if ((c[h.hazard] || 0) >= h.max) return this._fail(user); c[h.hazard] = (c[h.hazard] || 0) + 1; }
                else { if (c[h.hazard]) return this._fail(user); c[h.hazard] = true; }
                this.addLog('field', rec.name + ' was set on ' + this.sides[1 - user.side].name + "'s side!", { mon: user.uid, side: 1 - user.side, cond: h.hazard, layers: c[h.hazard] });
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
            if (h.noop) { this.addLog('move', h.noop); return true; }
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
            if (!applied && eff.forceSwitch) return this._fail(user);
            if (!applied) { this.noteUnimplemented('move', rec.name, 'effect not covered by moves.json effects or the hand table'); return this._fail(user, 'But nothing happened! (not implemented yet)'); }
            if (this._moveEntry) {
                if (h.side) this._moveEntry.targets = this.sides[user.side].active.filter((x) => x && !x.fainted).map((x) => x.uid);
                else if (h.hazard) this._moveEntry.targets = this.sides[1 - user.side].active.filter((x) => x && !x.fainted).map((x) => x.uid);
                else if (h.room || h.weather || h.terrain || h.volatile === 'perish') this._moveEntry.targets = this.allActive().map((x) => x.uid);
                else this._moveEntry.targets = [user.uid];
            }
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
            if (h.timing === 'delayed') {
                const c = this.sides[user.side].cond;
                if (c.wish) return this._fail(user);
                c.wish = { turns: (h.delay || 1) + 1, amount: Math.max(1, Math.floor(user.maxHp * h.fraction[0] / h.fraction[1])), slot: user.slot, from: user.name };
                this.addLog('volatile', user.name + ' made a wish!'); return true;
            }
            if (h.timing === 'each_turn') {
                const key = info.key === 'ingrain' ? 'ingrain' : 'aquaRing';
                if (user.volatiles[key]) return this._fail(user);
                user.volatiles[key] = true; this.addLog('volatile', user.name + (key === 'ingrain' ? ' planted its roots!' : ' surrounded itself with a veil of water!')); return true;
            }
            if (h.target === 'replacement') {
                if (!this._benchOf(user.side).length) return this._fail(user);
                this.sides[user.side].cond.healingWish = info.key === 'lunardance' ? 'lunar' : true; this.addLog('volatile', user.name + ' became cloaked in a mystical moonlight!'); this.faint(user); return true;
            }
            if (h.of === 'target_atk_stat') {
                const amt = Math.max(1, this.env.BC.getBoostValue(target.stats.atk, target.boosts.atk));
                if (user.hp >= user.maxHp) { this.addLog('fail', user.name + "'s HP is full!"); return false; }
                this.heal(user, amt, user.name + ' drained energy from ' + target.name); return true;
            }
            if (h.byStockpile || h.timing || h.delay || h.target === 'replacement' || h.of !== 'max_hp' || h.chance) {
                this.noteUnimplemented('move', rec.name, 'heal variant not implemented (' + Object.keys(h).join(', ') + ')'); return false;
            }
            let frac = h.fraction;
            if (h.weather) { const map = { sun: 'sun', rain: 'rain', sand: 'sandstorm', snow: 'hail', hail: 'hail' }; const mw = this.moveWeather(user); const k = mw && map[mw]; if (k && h.weather[k]) frac = h.weather[k]; else if (mw && h.weather.sun && !h.weather.sandstorm) frac = [1, 4]; }
            if (h.terrain && this.field.terrain && h.terrain[this.field.terrain]) frac = h.terrain[this.field.terrain];
            let list = [];
            if (h.target === 'user') list = [user];
            else if (h.target === 'target' || h.target === 'ally') list = [target];
            else if (h.target === 'user_and_allies') list = [user].concat(this.allyOf(user) ? [this.allyOf(user)] : []);
            else { this.noteUnimplemented('move', rec.name, 'heal target ' + h.target); return false; }
            let any = false;
            list.forEach((m) => {
                if (m.volatiles.healBlock) { this.addLog('fail', m.name + ' cannot heal (Heal Block)!'); return; }
                if (m.hp >= m.maxHp) { this.addLog('fail', m.name + "'s HP is full!"); return; }
                this.heal(m, Math.max(1, Math.floor(m.maxHp * frac[0] / frac[1])), m.name + ' regained health!'); any = true;
            });
            return any;
        }

        // ---------------------------------------------------------------- targeted moves
        _priorityBlocked(user, t, info) {
            if (t.side === user.side || this._movePriority({ mon: user, rec: info.rec }) <= 0) return false;
            const g = this.sides[t.side].active.find((m) => m && !m.fainted && ['armortail', 'queenlymajesty', 'dazzling'].includes(this.defAbilityKey(m, user)));
            if (!g) return false;
            this.addLog('ability', g.name + "'s " + g.ability + ' blocks ' + info.rec.name + '!');
            return true;
        }

        _useTargeted(user, rec, info, ttype, spec, ctx) {
            const bf = Moves.BEFORE[info.key];
            if (bf) { const why = bf(this, user, info); if (why) return this._fail(user, why); }
            const r = this._useTargetedInner(user, rec, info, ttype, spec, ctx);
            const pf = Moves.POST[info.key];
            if (pf && !user.fainted) pf(this, user, info, !!r, { target: spec });
            return r;
        }

        _useTargetedInner(user, rec, info, ttype, spec, ctx) {
            if (info.eff.fixedDamage && info.eff.fixedDamage.kind === 'counter') {
                const fd = info.eff.fixedDamage;
                const h = (user.hitLog || []).filter((x) => x.turn === this.turn && (fd.category === 'any' || x.category === fd.category)).pop();
                const att = h && this.allActive().find((m) => m.uid === h.from);
                if (!h || !att) return this._fail(user);
                ttype = 'normal'; spec = { side: att.side, slot: att.slot }; ctx.counterAmount = Math.max(1, Math.floor(h.amount * fd.multiplier));
            }
            const tr = this._resolveTargets(user, info, ttype, ctx.struggle ? null : spec);
            if (tr.fail) return this._fail(user, tr.fail);
            if (this._moveEntry && this._moveEntry.mon === user.uid) this._moveEntry.targets = tr.list.map((t) => t.uid);
            ctx.resolved = true;
            const spreadType = ttype === 'allAdjacentFoes' || ttype === 'allAdjacent';
            if (ctx.mv) { // Pressure: each Pressure holder among the targets costs one more PP
                const seen = new Set();
                tr.list.forEach((t) => { if (t.side !== user.side && this.abilityKey(t) === 'pressure' && !seen.has(t.uid)) { seen.add(t.uid); ctx.mv.pp = Math.max(0, ctx.mv.pp - 1); } });
            }
            let hitList = [];
            if (ctx) ctx._pierceMap = new Map();
            tr.list.forEach((t) => {
                if (t.fainted) return;
                if (t !== user && t.volatiles.invulnerable && !this._hitsInvulnerable(user, t, info, t.volatiles.invulnerable)) { this.addLog('miss', t.name + ' avoided the attack!', { mon: t.uid }); return; }
                if (info.key === 'synchronoise' && !this.typesOf(t).some((x) => this.typesOf(user).includes(x))) { this.addLog('fail', "It doesn't affect " + t.name + '...'); return; }
                if (ctx) ctx._pierceMult = 1;
                if (this._checkProtect(user, t, info, ttype, ctx)) return;
                if (info.isStatus && t.side !== user.side && t.volatiles.substitute && !info.sound && !info.hand.bypassSub && this.abilityKey(user) !== 'infiltrator') { this.addLog('fail', 'But it failed! (' + t.name + ' has a substitute)'); return; }
                if (info.isStatus && t !== user && t.volatiles.magicCoat && !ctx.bounced && Abilities.REFLECTABLE.has(info.key)) { this.addLog('move', t.name + ' bounced the ' + info.rec.name + ' back!'); this._useMove(t, info.rec, { side: user.side, slot: user.slot }, { nested: true, bounced: true }); return; }
                if (t !== user && this.itemKey(t) === 'safetygoggles' && info.tags.includes('Powder')) { this.addLog('fail', t.name + "'s Safety Goggles block " + info.rec.name + '!'); return; }
                const ah = Abilities.HOOKS[this.defAbilityKey(t, user)];
                if (t !== user && ah && ah.onTryHit && ah.onTryHit(this, user, t, info, ttype)) return;
                if (t !== user && this._priorityBlocked(user, t, info)) return;
                if (t !== user && rec.damage_class !== 'Status' && info.key !== 'thousandarrows' && (this.itemKey(t) === 'airballoon' || t.volatiles.magnetRise) && !t.volatiles.smackedDown && !this.field.gravity && this.moveTypeOf(user, rec) === 'Ground') { this.addLog('fail', "It doesn't affect " + t.name + '... (it is floating)'); return; }
                if (info.isStatus && this.abilityKey(user) === 'prankster' && t.side !== user.side && this.hasType(t, 'Dark')) { this.addLog('fail', "It doesn't affect " + t.name + '...'); return; }
                if (!this._accuracyCheck(user, t, info)) { this.addLog('miss', user.name + "'s attack missed" + (t === user ? '' : ' ' + t.name) + '!', { mon: t.uid }); return; }
                hitList.push(t);
            });
            if (!hitList.length) { this._crash(user, info); return false; }
            if (info.isStatus) {
                let any = false;
                hitList.forEach((t) => { if (this._statusMoveOn(user, t, info)) any = true; });
                if (info.eff.forceSwitch && info.eff.forceSwitch.target === 'user' && !user.fainted && this._benchOf(user.side).length) this.selfSwitches.push({ mon: user, pass: !!info.eff.forceSwitch.passEffects });
                return any;
            }
            // damaging: drop immune targets first so the spread reduction counts only real targets
            if (spreadType && hitList.length > 1 && !info.eff.fixedDamage) {
                hitList = hitList.filter((t) => {
                    const pre = this.bridge.damage(this, user, t, rec, { crit: false, soloTarget: true, typeOverride: ctx.struggle ? '???' : undefined, basePower: rec.power || 1 });
                    if (pre.maxDmg === undefined) { this.addLog('fail', "It doesn't affect " + t.name + '...'); return false; }
                    return true;
                });
                if (!hitList.length) return false;
            }
            const spread = spreadType && hitList.length > 1;
            const mh = rec.battle && rec.battle.multiHit;
            let n = 1;
            const hitsFn = Moves.HITS[info.key];
            if (hitsFn) n = Math.max(1, hitsFn(this, user, info));
            else if (mh && info.hand.perHitAccuracy && !spreadType) n = mh.max;
            else if (mh && !spreadType) {
                if (mh.min === mh.max) n = mh.min;
                else if (this.abilityKey(user) === 'skilllink') n = mh.max;
                else if (this.itemKey(user) === 'loadeddice' && mh.max >= 4) n = 4 + this.random(mh.max - 3, 'number of hits (Loaded Dice)');
                else if (mh.min === 2 && mh.max === 5) n = [2, 2, 3, 3, 4, 5][this.random(6, 'number of hits')];
                else n = mh.min + this.random(mh.max - mh.min + 1, 'number of hits');
            }
            let total = 0, anyHit = false;
            this._userStatApplied = new Set();
            try {
            hitList.forEach((t) => {
                if (t.fainted) return;
                if (info.eff.heal && info.eff.heal.target === 'ally' && t.side === user.side) { if (this._applyHeal(user, t, info)) anyHit = true; return; }
                let hits = 0;
                const perHit = !!(hitsFn || info.hand.perHitAccuracy);
                for (let i = 0; i < n; i++) {
                    if (t.fainted || user.fainted) break;
                    if (i > 0 && info.hand.perHitAccuracy && this.abilityKey(user) !== 'skilllink' && !this._accuracyCheck(user, t, info)) { this.addLog('miss', user.name + "'s attack missed on hit " + (i + 1) + '!', { mon: t.uid }); break; }
                    const r = this._hit(user, t, info, { spread, n, perHit, hitIndex: i, struggle: ctx.struggle, counterAmount: ctx.counterAmount, _pierceMult: (ctx && ctx._pierceMap && ctx._pierceMap.get(t.uid)) || 1 });
                    if (r.immune) { if (i === 0 && !r.silent) this.addLog('fail', "It doesn't affect " + t.name + '...'); break; }
                    hits++; total += r.dealt; anyHit = true;
                }
                if (n > 1 && hits > 0) this.addLog('hit', 'Hit ' + hits + ' time(s)!');
            });
            } finally { this._userStatApplied = null; }
            if (!anyHit) this._crash(user, info);
            if (anyHit && info.eff.statChanges && info.eff.statChanges.some((s) => s.timing === 'after_multihit')) this._applyEffectBlock(user, hitList[0], info, { afterMulti: true });
            if (info.eff.recoil && !info.eff.recoil.onMiss && total > 0 && !user.fainted) {
                const rc = info.eff.recoil;
                const amount = rc.of === 'damage' ? Math.max(1, Math.round(total * rc.fraction[0] / rc.fraction[1])) : rc.of === 'max_hp' ? Math.max(1, Math.round(user.maxHp * rc.fraction[0] / rc.fraction[1])) : 0;
                const noRecoil = this.abilityKey(user) === 'rockhead' && !ctx.struggle && rc.of === 'damage';
                if (amount && !noRecoil) this.damage(user, amount, user.name + ' was damaged by the recoil!', { indirect: rc.of === 'damage' });
            }
            if (info.eff.forceSwitch && anyHit) {
                const fs = info.eff.forceSwitch;
                if (fs.target === 'user' && !user.fainted && this._benchOf(user.side).length) this.selfSwitches.push({ mon: user, pass: !!fs.passEffects });
                if (fs.target === 'target') hitList.forEach((t) => { if (!t.fainted && t.slot !== null && !(t.volatiles.substitute)) this._forceOut(t); });
            }
            if (anyHit && !user.fainted) { const ih = Items.HOOKS[this.itemKey(user)]; if (ih && ih.onUserAfterMove) ih.onUserAfterMove(this, user, info, total); }
            return anyHit;
        }

        /** Jump-Kick family / Supercell Slam: the user loses half its max HP when the move misses, is blocked or does not affect the target. */
        _crash(user, info) {
            const r = info.eff.recoil;
            if (!r || !r.onMiss || user.fainted) return;
            const frac = r.of === 'max_hp' && r.fraction ? r.fraction[0] / r.fraction[1] : 0.5; // 'intended_damage' rows crash for half max HP (main-series rule since Gen 5)
            this.damage(user, Math.max(1, Math.floor(user.maxHp * frac)), user.name + ' kept going and crashed!', { indirect: true });
        }

        _forceOut(t) {
            if (this._commanderLocked(t)) {
                this.addLog('fail', t.name + " can't switch while Commander is active!", { mon: t.uid });
                return;
            }
            const k = this.abilityKey(t);
            if (k === 'suctioncups' || k === 'guarddog' || t.volatiles.ingrain) { this.addLog('ability', t.name + "'s " + t.ability + ' kept it in place!'); return; }
            const bench = this._benchOf(t.side);
            if (!bench.length) { this.addLog('fail', 'But it failed!'); return; }
            const pick = bench[this.random(bench.length, 'forced switch replacement')];
            this.addLog('switch', t.name + ' was dragged out!', { mon: t.uid, side: t.side, slot: t.slot });
            this._switchOutIn(t, pick);
        }

        /** Status-category move on one target. */
        _statusMoveOn(user, t, info) {
            const rec = info.rec, h = info.hand;
            if (info.impl) return !!info.impl.run(this, user, t, info);
            if (info.hand.noop) { this.addLog('move', info.hand.noop); return true; }
            if (!info.ignoreImmunity && t !== user && this.env.BC.getTypeModifier(rec.type, this.typesOf(t)) === 0 && this.itemKey(t) !== 'ringtarget') { this.addLog('fail', "It doesn't affect " + t.name + '...'); return false; }
            let any = false;
            if (h.volatile) { if (!this._applyVolatile(user, t, h.volatile, info)) return false; any = true; }
            if (info.eff.heal) { if (this._applyHeal(user, t, info)) any = true; }
            if (info.eff.statChanges || info.eff.status) { this._applyEffectBlock(user, t, info, {}); any = true; }
            if (info.eff.forceSwitch && info.eff.forceSwitch.target === 'target' && !t.fainted) { this._forceOut(t); any = true; }
            if (!any && info.eff.heal) return this._fail(user);
            if (!any && !h.volatile && !info.eff.forceSwitch) { this.noteUnimplemented('move', rec.name, 'effect not covered by moves.json effects or the hand table'); this._fail(user, 'But nothing happened! (not implemented yet)'); }
            return any;
        }

        _applyVolatile(user, t, key, info) {
            const v = t.volatiles;
            if (['taunt', 'torment', 'encore', 'disable'].includes(key) && t !== user) {
                const why = this.volatileBlocked(t, key, user);
                if (why) { this.addLog('fail', "It doesn't affect " + t.name + ' (' + why + ').'); return false; }
            }
            switch (key) {
                case 'helpingHand':
                    if (t.movedThisTurn) { this._fail(user); return false; }
                    t.volatiles.helpingHand = true; this.addLog('volatile', user.name + ' is ready to help ' + t.name + '!'); return true;
                case 'taunt':
                    if (v.taunt) { this._fail(user); return false; }
                    v.taunt = { turns: (t.activeTurns > 0 && t.movedThisTurn) ? 4 : 3 }; this.addLog('volatile', t.name + ' fell for the taunt!'); this._itemUpdate(t); return true;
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
            if (info.key === 'poltergeist' && (!t.item || t.itemConsumed)) {
                this.addLog('fail', 'But it failed! (' + t.name + ' is not holding an item)', { mon: t.uid });
                return { immune: true, dealt: 0, silent: true };
            }
            if (info.key === 'psywave') { const d = Math.max(1, Math.floor(user.level * (50 + this.random(101, 'Psywave')) / 100)); return this._dealMoveDamage(user, t, d, info, ctx); }
            if (info.key === 'present' && user.volatiles.presentRoll >= 8) { if (!this._applyHealAmount(t, Math.floor(t.maxHp / 4))) this.addLog('fail', 'But it failed!'); return { dealt: 0, hitSub: false, disguise: true }; }
            if (info.eff.fixedDamage) return this._fixedHit(user, t, info, ctx);
            const mtype = ctx.struggle ? '???' : this.moveTypeOf(user, rec);
            const tk = this.defAbilityKey(t, user);
            if (mtype !== '???' && !info.ignoreImmunity && this.itemKey(t) !== 'ringtarget' && info.key !== 'thousandarrows' && BC.getTypeModifier(mtype, this.typesOf(t)) === 0) {
                this.addLog('fail', t.name + ' is immune to ' + mtype + '-type attacks!', { mon: t.uid, immune: true });
                return { immune: true, dealt: 0, silent: true };
            }
            if (mtype === 'Ground' && ['levitate', 'eelevate'].includes(tk)) {
                this.addLog('ability', t.name + "'s " + t.ability + ' made the Ground-type attack miss!', { mon: t.uid, immune: true });
                return { immune: true, dealt: 0, silent: true };
            }
            let crit = false;
            const forced = BC.MoveIndex.createMoveState(rec.name).crit || (this.abilityKey(user) === 'merciless' && (t.status === 'psn' || t.status === 'tox'));
            if (tk === 'battlearmor' || tk === 'shellarmor' || this.sides[t.side].cond.luckyChant) crit = false;
            else if (forced || user.volatiles.laserFocus) crit = true;
            else {
                let stage = info.critStage + user.critStage + (info.key === 'plasmafists' ? 1 : 0);
                if (this.abilityKey(user) === 'superluck') stage += 1;
                const ui = this.itemKey(user);
                if (ui === 'scopelens' || ui === 'razorclaw') stage += 1;
                if (ui === 'luckypunch' && /^Chansey/.test(user.baseRec.Name)) stage += 2;
                if (ui === 'leek' && /^(Farfetch|Sirfetch)/.test(user.baseRec.Name)) stage += 2;
                stage = Math.min(3, stage);
                crit = this.randomChance(CRIT_CHANCE[stage][0], CRIT_CHANCE[stage][1], 'critical hit chance (' + rec.name + ')');
            }
            const pw = Moves.POWER[info.key]; const bpOver = pw ? pw(this, user, t, info, ctx) : null;
            const saved = info.key === 'chipaway' ? { def: t.boosts.def, spd: t.boosts.spd, eva: t.boosts.eva } : null;
            if (saved) { t.boosts.def = 0; t.boosts.spd = 0; }
            const res = this.bridge.damage(this, user, t, rec, { crit, hits: (ctx.n > 1 && !ctx.perHit) ? ctx.n : undefined, soloTarget: !ctx.spread, typeOverride: ctx.struggle ? '???' : undefined, moveType: mtype,
                basePower: bpOver, roundBoosted: !!user.volatiles.roundBoost, postMult: t.volatiles.glaiveRush ? 2 : 1 });
            if (saved) Object.assign(t.boosts, saved);
            if (res.maxDmg === undefined || !res.rolls) return { immune: true, dealt: 0 };
            const idx = this.random(16, 'damage roll (' + rec.name + ')');
            const div = (ctx.n > 1 && !ctx.perHit) ? ctx.n : 1;
            const pierce = (ctx._pierceMult && ctx._pierceMult !== 1) ? ctx._pierceMult : 1;
            const amount = Math.max(1, Math.round(res.rolls[Math.min(idx, res.rolls.length - 1)] / div * pierce));
            let mod = ctx.struggle ? 1 : BC.getTypeModifier(mtype, this.typesOf(t));
            if (info.key === 'freezedry' && this.hasType(t, 'Water')) mod *= 4;
            if (mtype === 'Stellar') mod = t.terastallized ? 2 : 1;
            if (info.key === 'flyingpress' && !ctx.struggle) mod *= BC.getTypeModifier('Flying', this.typesOf(t));
            if (crit) this.addLog('hit', 'A critical hit!', { crit: true, mon: t.uid });
            if (mod > 1) this.addLog('hit', "It's super effective on " + t.name + '!', { mult: mod, mon: t.uid }); else if (mod < 1) this.addLog('hit', "It's not very effective on " + t.name + '...', { mult: mod, mon: t.uid });
            const bond = t.volatiles.destinyBond;
            const hpBefore = t.hp;
            const out = this._dealMoveDamage(user, t, amount, info, ctx);
            out.crit = crit; out.typeMod = mod; out.moveType = mtype;
            // profile replay viewer: what the damage calculator allowed for this hit and which roll was drawn (does not touch the log or the random stream)
            this.hitCalcs.push({ turn: this.turn, user: user.uid, target: t.uid, move: rec.name, min: Math.max(1, Math.round(res.rolls[0] / div)), max: Math.max(1, Math.round(res.rolls[res.rolls.length - 1] / div)), roll: idx, of: res.rolls.length, amount, dealt: out.dealt || 0, hp: hpBefore, maxHp: t.maxHp, crit: !!crit, mult: mod, hitSub: !!out.hitSub });
            if (bond && t.fainted && !user.fainted && !user.dynamaxed) { this.addLog('volatile', t.name + ' took its attacker down with it!'); this.faint(user); }
            const mah = Moves.AFTER_HIT[info.key]; if (mah && !user.fainted) mah(this, user, t, info, out);
            if (info.eff.drain && out.dealt > 0 && !user.fainted) {
                let amt = Math.max(1, Math.round(out.dealt * info.eff.drain[0] / info.eff.drain[1]));
                if (this.itemKey(user) === 'bigroot') amt = Math.floor(amt * 1.3);
                if (this.abilityKey(t) === 'liquidooze') this.damage(user, amt, user.name + ' sucked up liquid ooze', { indirect: false });
                else this.heal(user, amt, user.name + ' drained health!');
            }
            if (info.hand.trap && !t.fainted && !out.hitSub && !t.volatiles.partialTrap) {
                t.volatiles.partialTrap = { turns: this.itemKey(user) === 'gripclaw' ? 7 : 5 + this.random(2, 'binding duration (4-5 turns of damage)'), source: user, band: this.itemKey(user) === 'bindingband' };
                this.addLog('volatile', t.name + ' was trapped by ' + rec.name + '!');
            }
            if (t.fainted) {
                const uh = Abilities.HOOKS[this.abilityKey(user)]; if (uh && uh.onKo) uh.onKo(this, user, t, info);
                const th = Abilities.HOOKS[this.abilityKey(t)]; if (th && th.onKoByHit) th.onKoByHit(this, user, t, info, out);
            }
            this._runHitHooks(user, t, info, out);
            if (!out.hitSub && info.key === 'steelroller' && this.field.terrain) {
                const oldT = this.field.terrain;
                this.field.terrain = null; this.field.terrainTurns = 0;
                this._updateFormAbilities();
                this.addLog('field', 'The ' + oldT + ' terrain disappeared!');
            }
            if (!out.hitSub && info.key === 'scorchingsands') {
                if (user.status === 'frz') this.cureStatus(user, user.name + "'s frozen status was thawed!");
                if (!t.fainted && t.status === 'frz') this.cureStatus(t, t.name + ' thawed out!');
            }
            if (!out.hitSub && !t.fainted && info.key === 'eeriespell' && t.lastMove) {
                const mv = t.moves.find((x) => x.name === t.lastMove);
                if (mv && mv.pp > 0) {
                    const loss = Math.min(3, mv.pp);
                    mv.pp -= loss;
                    this.addLog('volatile', t.name + "'s " + mv.name + ' lost ' + loss + ' PP!', { mon: t.uid });
                }
            }
            if (!(info.eff.heal && info.eff.heal.target === 'ally')) {
                const sf = this.abilityKey(user) === 'sheerforce' && (info.secondaryTarget || info.secondaryUserChance);
                this._applyEffectBlock(user, t, info, { hitSub: out.hitSub, targetKo: t.fainted, noSecondary: sf, noTargetEffects: tk === 'shielddust' });
            }
            return { dealt: out.dealt, crit };
        }

        _runHitHooks(user, t, info, out) {
            const run = (tbl, key, name, ...args) => { const h = tbl[key]; if (h && h[name]) h[name](this, ...args); };
            run(Abilities.HOOKS, this.abilityKey(t), 'onDamagingHit', user, t, info, out);
            run(Items.HOOKS, this.itemKey(t), 'onDamagingHit', user, t, info, out);
            if (!user.fainted) { run(Abilities.HOOKS, this.abilityKey(user), 'onUserHit', user, t, info, out); run(Items.HOOKS, this.itemKey(user), 'onUserHit', user, t, info, out); }
            if (t.volatiles.beakBlast && !out.hitSub && !user.fainted && this.makesContact(user, info)) { this.addLog('volatile', user.name + ' was burned by the heated beak!'); this.setStatus(user, 'brn', t, 'Beak Blast', { quiet: true }); }
            if (out.dealt > 0 && !out.hitSub) this._itemUpdate(t);
        }

        _dealMoveDamage(user, t, amount, info, ctx) {
            const sub = t.volatiles.substitute;
            if (sub && user !== t && !info.sound && this.abilityKey(user) !== 'infiltrator') {
                const d = Math.min(sub.hp, amount); sub.hp -= d;
                this.addLog('damage', t.name + "'s substitute took the hit! (" + sub.hp + ' left)', { mon: t.uid, amount: d });
                if (sub.hp <= 0) { delete t.volatiles.substitute; this.addLog('volatile', t.name + "'s substitute faded!"); }
                return { dealt: d, hitSub: true };
            }
            const tk = this.defAbilityKey(t, user);
            if (tk === 'disguise' && amount > 0 && !(t.once && t.once.disguiseBusted) && info.rec.damage_class !== 'Status') {
                t.once = t.once || {}; t.once.disguiseBusted = true;
                const bustedName = /^Mimikyu/i.test(t.baseRec.Name) ? 'Mimikyu-Busted' : t.speciesRec.Name;
                this.changeForme(t, bustedName);
                this.addLog('ability', t.name + "'s Disguise was busted!", { mon: t.uid, forme: bustedName });
                const chip = Math.floor(t.maxHp / 8);
                const dealt = this.damage(t, chip, t.name + ' took damage from the busted disguise', { indirect: false });
                return { dealt, hitSub: false, disguise: true };
            }
            if (tk === 'iceface' && amount > 0 && info.rec.damage_class === 'Physical' && /^Eiscue/.test(t.baseRec.Name) && !(t.once && t.once.iceBroken)) {
                t.once = t.once || {}; t.once.iceBroken = true;
                this.changeForme(t, 'Eiscue-Noice');
                this.addLog('ability', t.name + "'s Ice Face broke!", { mon: t.uid, forme: 'Eiscue-Noice' });
                return { dealt: 0, hitSub: false, disguise: true };
            }
            const before = t.hp;
            if (user !== t) { t.lastHitBy = { uid: user.uid, move: info.rec.name }; if (t.volatiles.rage && amount > 0 && amount < t.hp) this.boost(t, { atk: 1 }, t, 'Rage'); }
            if (info.hand.leaveOne && amount >= t.hp) amount = t.hp - 1;
            if (amount >= t.hp) {
                const full = t.hp === t.maxHp;
                if (t.volatiles.endure) { amount = t.hp - 1; this.addLog('protect', t.name + ' endured the hit!'); }
                else if (tk === 'sturdy' && full) { amount = t.hp - 1; this.addLog('ability', t.name + ' endured the hit using Sturdy!'); }
                else if (this.itemKey(t) === 'focussash' && full) { amount = t.hp - 1; this.addLog('item', t.name + ' hung on using its Focus Sash!'); this.consumeItem(t, 'used'); }
                else if (this.itemKey(t) === 'focusband' && this.randomChance(1, 10, 'Focus Band')) { amount = t.hp - 1; this.addLog('item', t.name + ' hung on using its Focus Band!'); }
            }
            if (t.illusion && amount > 0) this._breakIllusion(t);
            const dealt = Math.min(t.hp, amount);
            t.hp -= dealt; t.timesHit++;
            t.statTaken = (t.statTaken || 0) + dealt / t.maxHp * 100;
            if (t.side !== user.side) { user.statDealt = (user.statDealt || 0) + dealt / t.maxHp * 100; if (t.hp <= 0 && dealt > 0) user.statKos = (user.statKos || 0) + 1; } if (dealt > 0) { t.damagedTurn = this.turn; (t.hitLog = t.hitLog || []).push({ turn: this.turn, amount: dealt, category: String(info.rec.damage_class).toLowerCase(), from: user.uid }); }
            this.addLog('damage', t.name + ' lost ' + dealt + ' HP! (' + t.hp + '/' + t.maxHp + ' HP)', { mon: t.uid, amount: dealt });
            if (t.hp <= 0) this.faint(t);
            else if (before > t.maxHp / 2 && t.hp <= t.maxHp / 2) { const h = Abilities.HOOKS[this.abilityKey(t)]; if (h && h.onHalfHp) h.onHalfHp(this, t); }
            return { dealt, hitSub: false };
        }

        _fixedHit(user, t, info, ctx) {
            const fd = info.eff.fixedDamage; const rec = info.rec;
            if (this.env.BC.getTypeModifier(rec.type, this.typesOf(t)) === 0 && this.itemKey(t) !== 'ringtarget') return { immune: true, dealt: 0 };
            let amount = null;
            if (fd.kind === 'constant') amount = fd.value;
            else if (fd.kind === 'user_level') amount = user.level;
            else if (fd.kind === 'user_level_scaled') amount = Math.max(1, Math.floor(user.level * (this.random(101, rec.name + ' multiplier') + 50) / 100));
            else if (fd.kind === 'target_current_hp') amount = Math.max(1, Math.floor(t.hp * fd.fraction[0] / fd.fraction[1]));
            else if (fd.kind === 'ohko') { if (t.dynamaxed || this.defAbilityKey(t, user) === 'sturdy' || t.level > user.level) { this.addLog('fail', "It doesn't affect " + t.name + '...'); return { immune: true, dealt: 0, silent: true }; } amount = t.hp; }
            else if (fd.kind === 'user_current_hp') amount = user.hp;
            else if (fd.kind === 'counter') amount = ctx.counterAmount;
            else if (fd.kind === 'match_user_hp') { if (t.hp <= user.hp) return { immune: true, dealt: 0 }; amount = t.hp - user.hp; }
            else { this.noteUnimplemented('move', rec.name, 'fixed damage kind ' + fd.kind); this._fail(user, 'But it failed! (not implemented yet)'); return { immune: true, dealt: 0, silent: true }; }
            const out = this._dealMoveDamage(user, t, amount, info, ctx);
            if (fd.kind === 'user_current_hp' && !user.fainted) this.faint(user);
            return { dealt: out.dealt };
        }

        _setSecondaryStatus(who, code, user, info, quiet) { return this.setStatus(who, code, user, info.rec.name, { quiet }); }

        _applyConfusion(who, user, quiet) {
            const why = this.volatileBlocked(who, 'confusion', user);
            if (why) { if (!quiet) this.addLog('fail', who.name + ' cannot be confused (' + why + ').'); return false; }
            if (who.volatiles.confusion) { if (!quiet) this.addLog('fail', who.name + ' is already confused!'); return false; }
            if (this.isGrounded(who) && this.field.terrain === 'misty') { if (!quiet) this.addLog('fail', 'Misty Terrain protects ' + who.name + '!'); return false; }
            if (who.volatiles.substitute && user && user !== who) return false;
            who.volatiles.confusion = { turns: 2 + this.random(4, 'confusion duration (2-5 turns)') };
            this.addLog('volatile', who.name + ' became confused!');
            this._itemUpdate(who);
            return true;
        }

        /**
         * Interpret the structured `effects` block of moves.json (statChanges / status / flinch).
         * o: { hitSub, targetKo, afterMulti }. Unsupported pieces are logged, never silently skipped.
         */
        _applyEffectBlock(user, target, info, o) {
            const eff = info.eff, rec = info.rec; const secondary = !info.isStatus;
            const bad = (what) => this.noteUnimplemented('move', rec.name, what);
            const grace = secondary ? (this.abilityKey(user) === 'serenegrace' ? 2 : 1) * (this.sides[user.side].cond.rainbow ? 2 : 1) : 1;
            const covert = secondary && target !== user && this.itemKey(target) === 'covertcloak';
            if (covert) o = Object.assign({}, o, { noTargetEffects: true });
            const roll = (chance, label) => (chance == null || chance * grace >= 100) ? true : this.randomChance(chance * grace, 100, rec.name + ' ' + label);
            if (eff.statChanges) {
                const groups = new Map();
                eff.statChanges.forEach((s) => { const k = [s.target, s.chance, s.condition || '', s.timing || ''].join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(s); });
                groups.forEach((list, gKey) => {
                    const g = list[0];
                    if (g.target === 'user' && g.condition !== 'per_target_hit' && this._userStatApplied) {
                        if (this._userStatApplied.has(gKey)) return;
                        this._userStatApplied.add(gKey);
                    }
                    if (g.timing === 'on_charge') return; // applied by _useCharge when the charge starts (or is skipped)
                    // 'after_charge' (Geomancy): the effect block only runs on the attack turn, so it applies normally
                    if ((g.timing === 'after_multihit') !== !!o.afterMulti) return;
                    if (g.target === 'all_grass' || g.target === 'allies_plus_minus') {
                        const whom = this.allActive().filter((m) => (g.target === 'all_grass' ? this.hasType(m, 'Grass') : m.side === user.side && ['plus', 'minus'].includes(this.abilityKey(m))));
                        const ch = {}; list.forEach((x) => { ch[x.stat] = (ch[x.stat] || 0) + x.stages; });
                        whom.forEach((m) => this.boost(m, ch, user, rec.name)); return;
                    }
                    const who = g.target === 'user' ? user : (g.target === 'target' || g.target === 'ally') ? target : null;
                    if (!who) return bad('stat change target ' + g.target);
                    if (g.duration === 'next_move') { user.volatiles.laserFocus = 2; this.addLog('volatile', user.name + ' concentrated intensely!'); return; }
                    if (g.duration) return bad('stat change duration ' + g.duration);
                    if (list.some((s) => s.stat === 'random')) return bad('random stat');
                    if (who === target && who !== user && (o.hitSub || (secondary && who.fainted))) return;
                    if (secondary && who === target && who !== user && (o.noSecondary || o.noTargetEffects)) return;
                    if (secondary && who === user && o.noSecondary && g.chance != null && g.chance < 100) return;
                    switch (g.condition) {
                        case undefined: case 'per_target_hit': break;
                        case 'target_poisoned': if (!(target.status === 'psn' || target.status === 'tox')) return; break;
                        case 'user_kos_target': if (!o.targetKo) return; break;
                        case 'user_stellar_tera': if (!(user.terastallized && user.teraType === 'Stellar')) return; break;
                        case 'target_is_dragon': case 'target_not_dragon': break;
                        case 'opposite_gender': if (!(user.gender && target.gender && user.gender !== target.gender)) return; break;
                        case 'user_not_ghost': if (this.hasType(user, 'Ghost')) return; break;
                        case 'hit_after_use': return;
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
            if (typeof eff.flinch === 'number' && target !== user && !o.hitSub && !target.fainted && !target.movedThisTurn && !o.noSecondary && !o.noTargetEffects && !this.volatileBlocked(target, 'flinch', user)) {
                if (roll(eff.flinch, 'flinch')) target.volatiles.flinch = true;
            }
            if (eff.status) {
                eff.status.forEach((s) => {
                    const who = s.target === 'user' ? user : target;
                    if (who === target && who !== user && (o.hitSub || (secondary && who.fainted))) return;
                    if (secondary && who === target && who !== user && (o.noSecondary || o.noTargetEffects)) return;
                    if (s.status === 'terrain_dependent') return bad('status ' + s.status);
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
                        if (who.volatiles.infatuation || this.volatileBlocked(who, 'infatuation', user)) return;
                        who.volatiles.infatuation = { sourceName: user.name, side: user.side, slot: user.slot };
                        this.addLog('volatile', who.name + ' fell in love with ' + user.name + '!');
                    } else {
                        const code = { burn: 'brn', freeze: 'frz', paralysis: 'par', poison: 'psn', toxic: 'tox', sleep: 'slp', frostbite: 'frb' }[st];
                        if (!code) return bad('status ' + st);
                        this.setStatus(who, code, user, rec.name, { quiet });
                    }
                });
            }
        }

        // ---------------------------------------------------------------- end of turn
        /** Active Pokemon in residual order: effective Speed (reversed under Trick Room); ties by side then slot (not random). */

        // ---------------------------------------------------------------- formes, Transform, Illusion, copied abilities
        changeForme(mon, name, opts) {
            let rec = this.data.species(name);
            if (!rec && FORMES[name]) rec = Object.assign({}, mon.baseRec, FORMES[name], { Name: name });
            if (!rec) return false;
            if (!(opts && opts.permanent) && !mon.altBase) mon.altBase = mon.speciesRec;
            mon.speciesRec = rec; mon.types = speciesTypes(rec); this._recalcStats(mon, false);
            return true;
        }
        _revertForme(mon) {
            if (!mon.altBase) return;
            mon.speciesRec = mon.altBase; mon.altBase = null; mon.formeKey = null; mon.types = speciesTypes(mon.speciesRec); this._recalcStats(mon, false);
        }
        /** Transform / Imposter: copy species, types, stats (not HP), stages, ability and moves (5 PP each). */
        transformInto(user, t) {
            if (user.transformed || t.transformed || t.volatiles.substitute || t.illusion || user.fainted || t.fainted) return false;
            user.transformed = { speciesRec: user.speciesRec, types: user.types.slice(), ability: user.ability, moves: user.moves, addedType: user.addedType };
            user.speciesRec = t.speciesRec; user.types = t.types.slice(); user.addedType = t.addedType || null;
            ['atk', 'def', 'spa', 'spd', 'spe'].forEach((k) => { user.stats[k] = t.stats[k]; });
            Object.assign(user.boosts, t.boosts); user.critStage = t.critStage;
            user.ability = t.ability; user.abilitySuppressed = false;
            user.moves = t.moves.map((m) => ({ name: m.name, rec: m.rec, pp: 5, maxPp: 5 }));
            this.addLog('volatile', user.name + ' transformed into ' + t.name + '!', { mon: user.uid });
            this._onGainAbility(user, { from: 'transform' });
            return true;
        }
        _revertTransform(mon) {
            const o = mon.transformed; if (!o) return;
            mon.transformed = null; mon.speciesRec = o.speciesRec; mon.types = o.types; mon.ability = o.ability; mon.moves = o.moves; mon.addedType = o.addedType || null;
            this._recalcStats(mon, false);
        }
        _leaveFieldCleanup(mon, why) {
            this._endDynamax(mon);
            this._revertTransform(mon);
            this._revertForme(mon);
            if (mon.mimicBase) { mon.types = mon.mimicBase; mon.mimicBase = null; }
            mon.addedType = null;
            if (why === 'switch' && !mon.fainted && this.abilityKey(mon) === 'zerotohero' && /^Palafin/.test(mon.baseRec.Name) && !mon.hero) {
                mon.hero = true; this.changeForme(mon, 'Palafin-Hero', { permanent: true });
                this.addLog('ability', mon.name + ' changed into its Hero Form!', { mon: mon.uid, forme: 'Palafin-Hero' });
            }
            if (mon.volatiles.commanding) { const d = this.allActive().find((x) => x.uid === mon.volatiles.commanding); if (d) delete d.volatiles.commanded; }
            if (mon.volatiles.commanded) { const tt = this.allActive().find((x) => x.volatiles.commanding === mon.uid); if (tt) { delete tt.volatiles.commanding; delete tt.volatiles.invulnerable; } }
            if (mon.illusion) { mon.name = mon.illusion.realName; mon.illusion = null; mon.displaySpecies = null; }
            mon.cudChew = null;
        }
        /** Forecast / Mimicry follow the weather / terrain. Idempotent. */
        _updateFormAbilities() {
            this.sides.forEach((sd) => sd.team.forEach((m) => {
                if (m.fainted || m.slot === null) return;
                const k = this.abilityKey(m);
                if (/^Castform/.test(m.baseRec.Name) && !m.transformed && (k === 'forecast' || m.formeKey)) {
                    const want = k === 'forecast' ? ({ sun: 'Castform-Sunny', rain: 'Castform-Rainy', snow: 'Castform-Snowy', hail: 'Castform-Snowy' }[this.effectiveWeather()] || null) : null;
                    if ((m.formeKey || null) !== want) {
                        if (m.formeKey) this._revertForme(m);
                        m.formeKey = want;
                        if (want && this.changeForme(m, want)) this.addLog('ability', m.name + ' transformed into ' + m.types[0] + ' type!', { mon: m.uid, forme: want, types: m.types.slice() });
                        else if (!want) this.addLog('ability', m.name + ' returned to its Normal Form!', { mon: m.uid, forme: m.baseRec.Name, types: m.types.slice() });
                    }
                }
                if (/^Cherrim/.test(m.baseRec.Name) && !m.transformed && (k === 'flowergift' || m.formeKey)) {
                    const want = k === 'flowergift' && this.effectiveWeather() === 'sun' ? 'Cherrim-Sunshine' : null;
                    if ((m.formeKey || null) !== want) {
                        if (m.formeKey) this._revertForme(m);
                        m.formeKey = want;
                        if (want && this.changeForme(m, want)) this.addLog('ability', m.name + ' transformed into Sunshine Form!', { mon: m.uid, forme: want });
                        else if (!want) this.addLog('ability', m.name + ' returned to Overcast Form!', { mon: m.uid, forme: m.baseRec.Name });
                    }
                }
                if (k === 'iceface' && /^Eiscue/.test(m.baseRec.Name) && !m.transformed && ['snow', 'hail'].includes(this.effectiveWeather()) && m.once && m.once.iceBroken) {
                    m.once.iceBroken = false;
                    this._revertForme(m);
                    this.addLog('ability', m.name + "'s Ice Face was restored!", { mon: m.uid, forme: m.speciesRec.Name });
                }
                const TT = { electric: 'Electric', grassy: 'Grass', misty: 'Fairy', psychic: 'Psychic' };
                if (!m.terastallized && !m.transformed) {
                    const want = k === 'mimicry' ? TT[this.field.terrain] : null;
                    if (want && !(m.types.length === 1 && m.types[0] === want)) { if (!m.mimicBase) m.mimicBase = m.types.slice(); m.types = [want]; this.addLog('ability', m.name + ' became ' + want + ' type!', { mon: m.uid }); }
                    else if (!want && m.mimicBase) { m.types = m.mimicBase; m.mimicBase = null; this.addLog('ability', m.name + ' returned to its original type.', { mon: m.uid }); }
                }
            }));
        }
        illusionDecoy(mon, slot) {
            const side = this.sides[mon.side], order = (side.partyOrder || side.bring).slice();
            const pos = order.indexOf(mon);
            if (slot != null && pos >= 0 && pos !== slot) [order[pos], order[slot]] = [order[slot], mon];
            const i = order.indexOf(mon);
            return order.slice(i + 1).reverse().find((x) => !x.fainted) || null;
        }
        _setupIllusion(mon) {
            if (this.abilityKey(mon) !== 'illusion' || mon.illusion) return;
            const last = this.illusionDecoy(mon);
            if (!last || last === mon) return;
            mon.illusion = { realName: mon.name, as: last.name, species: last.speciesRec.Name };
            mon.displaySpecies = last.speciesRec.Name; mon.name = last.name;
        }
        _breakIllusion(mon) {
            if (!mon.illusion) return;
            const real = mon.illusion.realName; this.addLog('ability', mon.name + "'s Illusion wore off! It was " + real + '!', { mon: mon.uid, illusionReveal: true, name: real, species: mon.speciesRec.Name, types: mon.types.slice(), ability: mon.ability });
            mon.name = real; mon.illusion = null; mon.displaySpecies = null;
        }
        _receiver(mon) {
            const a = this.sides[mon.side].active.find((x) => x && !x.fainted && x !== mon);
            if (!a || !['receiver', 'powerofalchemy'].includes(this.abilityKey(a)) || this.itemKey(a) === 'abilityshield' || !mon.ability || Abilities.NO_COPY.has(norm(mon.ability))) return;
            a.ability = mon.ability;
            this.addLog('ability', a.name + ' received ' + mon.name + "'s " + mon.ability + '!');
            this._onGainAbility(a);
        }
        /** Symbiosis: pass the holder's item to an ally whose item was used up. */
        _symbiosis() {
            this.allActive().forEach((m) => {
                if (this.abilityKey(m) !== 'symbiosis' || !m.item || m.itemConsumed) return;
                const a = this.allyOf(m);
                if (!a || !a.itemConsumed || a.item === '' || this.data.megaStones.has(norm(m.item)) || (this.data.primalOrbs && this.data.primalOrbs.has(norm(m.item)))) return;
                const it = m.item; m.item = ''; m.itemConsumed = false; a.item = it; a.itemConsumed = false; delete a.volatiles.unburden;
                this.addLog('ability', m.name + ' shared its ' + it + ' with ' + a.name + '!');
                this._itemUpdate(a);
            });
        }
        /** Forced Berry eating (Teatime, Bug Bite, Pluck, Cud Chew): applies the Berry's effect. */
        eatBerryNow(mon, itemName, alreadyLogged) {
            if (!alreadyLogged) this.addLog('item', mon.name + ' ate ' + itemName + '!', { mon: mon.uid, berry: itemName });
            return Items.berryEffect(this, mon, norm(itemName));
        }
        _useDelayed(user, rec, info, targetSpec, ttype) {
            const tr = this._resolveTargets(user, info, ttype, targetSpec);
            if (tr.fail || !tr.list.length) return this._fail(user, tr.fail);
            const t = tr.list[0];
            const fu = (this.sides[t.side].future = this.sides[t.side].future || {});
            if (fu[t.slot]) return this._fail(user);
            fu[t.slot] = { turns: 3, user, rec, name: rec.name };
            this.addLog('volatile', user.name + ' foresaw an attack!');
            return true;
        }
        _futureHit(f, t) {
            this.addLog('hit', t.name + ' took the ' + f.name + ' attack!');
            const res = this.bridge.damage(this, f.user, t, f.rec, { crit: false, soloTarget: true });
            if (res.maxDmg === undefined || !res.rolls) { this.addLog('fail', "It doesn't affect " + t.name + '...'); return; }
            const idx = this.random(16, 'damage roll (' + f.name + ')');
            this.damage(t, Math.max(1, res.rolls[Math.min(idx, res.rolls.length - 1)]), t.name + ' was hit by ' + f.name);
        }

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
                if (!f.primal) f.weatherTurns--;
                if (f.weatherTurns <= 0) { this.addLog('field', END_TEXT[f.weather]); f.weather = null; this._updateFormAbilities(); }
                else {
                    this.addLog('field', { strongwinds: 'The strong winds blow.', sun: 'The sunlight is strong.', rain: 'Rain continues to fall.', sand: 'The sandstorm rages.', snow: 'Snow continues to fall.', hail: 'Hail continues to fall.' }[f.weather]);
                    const ew = this.effectiveWeather();
                    this._residualOrder().forEach((m) => {
                        if (m.fainted || !ew) return;
                        const ak = this.abilityKey(m);
                        if (ew === 'sand' && !this.typesOf(m).some((t) => ['Rock', 'Ground', 'Steel'].includes(t)) && !['sandforce', 'sandrush', 'sandveil', 'overcoat'].includes(ak) && this.itemKey(m) !== 'safetygoggles') this.damage(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' is buffeted by the sandstorm', { indirect: true });
                        if (ew === 'hail' && !this.hasType(m, 'Ice') && !['icebody', 'snowcloak', 'slushrush', 'overcoat'].includes(ak) && this.itemKey(m) !== 'safetygoggles') this.damage(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' is pelted by hail', { indirect: true });
                    });
                }
            }
            this._residualOrder().forEach((m) => {
                if (m.fainted) return;
                if (m.volatiles.nightmare) { if (m.status === 'slp' || this.abilityKey(m) === 'comatose') this.damage(m, Math.max(1, Math.floor(m.maxHp / 4)), m.name + ' is locked in a nightmare', { indirect: true }); else delete m.volatiles.nightmare; }
                if (!m.fainted && this.sides[m.side].cond.seaOfFire && !this.hasType(m, 'Fire')) this.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' was hurt by the sea of fire', { indirect: true });
            });
            // Wish
            [0, 1].forEach((i) => { const w = this.sides[i].cond.wish; if (!w) return; w.turns--; if (w.turns <= 0) { const m = this.sides[i].active[w.slot]; delete this.sides[i].cond.wish; if (m && !m.fainted) this.heal(m, w.amount, w.from + "'s wish came true for " + m.name); } });
            [0, 1].forEach((i) => { const fu = this.sides[i].future; if (!fu) return; Object.keys(fu).forEach((slot) => { const f = fu[slot]; f.turns--; if (f.turns > 0) return; delete fu[slot]; const t = this.sides[i].active[slot]; if (t && !t.fainted) this._futureHit(f, t); }); });
            // 2. Grassy Terrain healing, item hooks
            this._residualOrder().forEach((m) => {
                if (f.terrain === 'grassy' && this.isGrounded(m) && !m.fainted) this.heal(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + "'s HP was restored by Grassy Terrain");
            });
            this._residualOrder().forEach((m) => { const ih = Items.HOOKS[this.itemKey(m)]; if (ih && ih.onResidual && !m.fainted) ih.onResidual(this, m); });
            this._residualOrder().forEach((m) => { if (!m.fainted && (m.volatiles.aquaRing || m.volatiles.ingrain)) this.heal(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' restored HP with its ' + (m.volatiles.ingrain ? 'roots' : 'Aqua Ring')); });
            // 3. Leech Seed
            this._residualOrder().forEach((m) => {
                const ls = m.volatiles.leechSeed; if (!ls || m.fainted) return;
                const seeder = this.sides[ls.side].active[ls.slot];
                if (!seeder || seeder.fainted) return;
                const d = this.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + "'s health is sapped by Leech Seed", { indirect: true });
                if (d && !seeder.fainted) this.heal(seeder, d, seeder.name + ' restored health');
            });
            this._residualOrder().forEach((m) => { if (!m.fainted && m.volatiles.cursed) this.damage(m, Math.max(1, Math.floor(m.maxHp / 4)), m.name + ' is afflicted by the curse', { indirect: true }); });
            // 4. poison / toxic, then burn
            this._residualOrder().forEach((m) => {
                if (m.fainted) return;
                if ((m.status === 'psn' || m.status === 'tox') && this.abilityKey(m) === 'poisonheal') { this.heal(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' was healed by Poison Heal'); return; }
                if (m.status === 'psn') this.damage(m, Math.max(1, Math.floor(m.maxHp / 8)), m.name + ' was hurt by poison', { indirect: true });
                else if (m.status === 'tox') { this.damage(m, Math.max(1, Math.floor(m.maxHp * m.toxicN / 16)), m.name + ' was hurt by poison', { indirect: true }); if (!m.fainted) m.toxicN = Math.min(15, m.toxicN + 1); }
            });
            this._residualOrder().forEach((m) => { if (!m.fainted && m.status === 'brn') this.damage(m, Math.max(1, Math.floor(m.maxHp / (this.abilityKey(m) === 'heatproof' ? 32 : 16))), m.name + ' was hurt by its burn', { indirect: true }); });
            this._residualOrder().forEach((m) => { if (!m.fainted && m.status === 'frb') this.damage(m, Math.max(1, Math.floor(m.maxHp / 16)), m.name + ' was hurt by its frostbite', { indirect: true }); });
            this._residualOrder().forEach((m) => { if (!m.fainted && m.volatiles.saltCure) this.damage(m, Math.max(1, Math.floor(m.maxHp / (this.hasType(m, 'Steel') || this.hasType(m, 'Water') ? 4 : 8))), m.name + ' is hurt by Salt Cure', { indirect: true }); });
            this._residualOrder().forEach((m) => { const ah = Abilities.HOOKS[this.abilityKey(m)]; if (ah && ah.onResidual && !m.fainted) ah.onResidual(this, m); });
            // 5. binding, timers
            this._residualOrder().forEach((m) => {
                if (m.fainted) return; const v = m.volatiles;
                if (v.partialTrap) {
                    v.partialTrap.turns--;
                    if (v.partialTrap.turns <= 0) { delete v.partialTrap; this.addLog('volatile', m.name + ' was freed!'); }
                    else this.damage(m, Math.max(1, Math.floor(m.maxHp / (v.partialTrap.band ? 6 : 8))), m.name + ' is hurt by the binding', { indirect: true });
                }
            });
            this._residualOrder().forEach((m) => {
                if (m.fainted) return;
                if (m.volatiles.octolock) this.boost(m, { def: -1, spd: -1 }, m.volatiles.octolock.source, 'Octolock');
                const sy = m.volatiles.syrupy;
                if (sy && !m.fainted) { this.boost(m, { spe: -1 }, sy.source, 'Syrupy'); sy.turns--; if (sy.turns <= 0) { delete m.volatiles.syrupy; this.addLog('volatile', m.name + ' is no longer covered in syrup.'); } }
            });
            this._residualOrder().forEach((m) => {
                if (m.fainted) return; const v = m.volatiles;
                ['taunt', 'encore', 'disable', 'magnetRise', 'throatChop', 'healBlock'].forEach((k) => {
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
            // Dynamax turn countdown (lasts 3 turns) + G-Max side DoT damage
            this._residualOrder().forEach((m) => {
                if (m.fainted || !m.dynamaxed) return;
                m.dynamaxTurns--;
                if (m.dynamaxTurns <= 0) this._endDynamax(m);
            });
            [0, 1].forEach((si) => {
                const dots = this.sides[si].cond.gmaxDots;
                if (!dots) return;
                Object.keys(dots).forEach((dk) => {
                    const d = dots[dk];
                    this.sides[si].active.filter((m) => m && !m.fainted).forEach((m) => {
                        if (!this.hasType(m, d.immuneType)) this.damage(m, Math.max(1, Math.floor(m.maxHp / 6)), m.name + ' is hurt by ' + d.name, { indirect: true });
                    });
                    if (--d.turns <= 0) delete dots[dk];
                });
            });
            // Hunger Switch / Cud Chew
            this._residualOrder().forEach((m) => {
                if (m.fainted) return;
                if (this.abilityKey(m) === 'hungerswitch' && /^Morpeko/.test(m.baseRec.Name) && !m.terastallized) {
                    m.volatiles.abilityActive = !m.volatiles.abilityActive;
                    if (m.volatiles.abilityActive) this.changeForme(m, 'Morpeko-Hangry'); else this._revertForme(m);
                    const fName = m.volatiles.abilityActive ? 'Morpeko-Hangry' : 'Morpeko';
                    this.addLog('ability', m.name + ' switched to ' + (m.volatiles.abilityActive ? 'Hangry' : 'Full Belly') + ' Mode!', { mon: m.uid, forme: fName });
                }
                if (m.cudChew && m.cudChew.turn < this.turn) { const it = m.cudChew.item; m.cudChew = null; if (this.abilityKey(m) === 'cudchew' && this.canEatBerry(m)) { this.addLog('ability', m.name + ' regurgitated its ' + it + '!'); this.eatBerryNow(m, it); } }
            });
            // 6. side conditions
            [0, 1].forEach((i) => {
                const c = this.sides[i].cond;
                [['tailwind', 'The tailwind petered out'], ['safeguard', 'Safeguard wore off'], ['reflect', 'Reflect wore off'], ['lightScreen', 'Light Screen wore off'], ['auroraVeil', 'Aurora Veil wore off']].forEach(([k, txt]) => {
                    if (typeof c[k] === 'number' && c[k] > 0) { c[k]--; if (c[k] <= 0) { delete c[k]; this.addLog('field', txt + ' on ' + this.sides[i].name + "'s side!", { side: i, cond: k, removed: true }); } }
                });
            });
            // 7. field conditions
            if (f.fairyLock) f.fairyLock--;
            if (f.terrain) { f.terrainTurns--; if (f.terrainTurns <= 0) { this.addLog('field', 'The ' + f.terrain + ' terrain disappeared.'); f.terrain = null; } }
            this.allActive().forEach((m) => this._itemUpdate(m));
            [['trickRoom', 'The twisted dimensions returned to normal!'], ['gravity', 'Gravity returned to normal!'], ['wonderRoom', 'Wonder Room wore off!'], ['magicRoom', 'Magic Room wore off!']].forEach(([k, txt]) => {
                if (f[k] > 0) { f[k]--; if (f[k] <= 0) this.addLog('field', txt); }
            });
        }

        _endTurn() {
            this.allActive().forEach((m) => {
                const v = m.volatiles;
                delete v.flinch; delete v.protect; delete v.endure; delete v.followMe; delete v.ragePowder; delete v.helpingHand; delete v.electrify; delete v.roundBoost; delete v.beakBlast; delete v.magicCoat; delete v.snatch; delete v.powder; delete v.rage;
                if (v.laserFocus && --v.laserFocus <= 0) delete v.laserFocus;
                if (v.embargo && --v.embargo.turns <= 0) delete v.embargo;
                if (v.telekinesis && --v.telekinesis.turns <= 0) delete v.telekinesis;
                if (m.stallUsedTurn !== this.turn) m.protectCount = 0;
                m.activeTurns++;
            });
            [0, 1].forEach((i) => { const c = this.sides[i].cond; c.guards = []; ['mist', 'luckyChant', 'rainbow', 'seaOfFire', 'swamp'].forEach((k) => { if (c[k] && --c[k] <= 0) delete c[k]; }); });
            ['mudSport', 'waterSport'].forEach((k) => { if (this.field[k]) this.field[k]--; });
            this.field.ionDeluge = false;
        }
    }

    Battle.FORMES = FORMES;
    Battle.DEFAULT_RULES = DEFAULT_RULES;
    Battle.computeStat = computeStat;
    return { Battle, DEFAULT_RULES, BATTLE_TYPES, battleTypeRules, battleTypeOf, computeStat };
});
