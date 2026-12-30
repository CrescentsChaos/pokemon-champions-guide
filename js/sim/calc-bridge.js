/**
 * Adapter between simulator state and the site's BattleCalc (js/battle/*, js/damage-calc.js).
 * The engine never re-implements damage: it builds BattleCalc inputs from live battle state and calls
 * BattleCalc.calculateDamage / getEffectiveSpeed. Pure logic, no DOM.
 * UMD: Node (require) and browser (window.Sim.CalcBridge).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'));
    else { root.Sim = root.Sim || {}; root.Sim.CalcBridge = factory(root.Sim.Data); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DataMod) {
    'use strict';
    const norm = DataMod.norm;

    const STATUS_TO_CALC = { brn: 'Burned', par: 'Paralyzed', psn: 'Poisoned', tox: 'Badly Poisoned', slp: 'Asleep', frz: 'Frozen', frb: 'Frostbitten' };
    const WEATHER_TO_CALC = { strongwinds: 'None', sun: 'Sun', rain: 'Rain', sand: 'Sand', snow: 'Snow', hail: 'Hail', harshsun: 'Harsh Sun', heavyrain: 'Heavy Rain' };
    const TERRAIN_TO_CALC = { electric: 'Electric', grassy: 'Grassy', misty: 'Misty', psychic: 'Psychic' };

    function create(env, data) {
        const BC = env.BC || env.BattleCalc;
        if (!BC || !BC.calculateDamage) throw new Error('BattleCalc is not loaded');
        if (!BC.MoveIndex) throw new Error('BattleCalc.MoveIndex missing');
        BC.MoveIndex.init(data.uniqueMoves);

        // Abilities BattleCalc does not know, aliased to an equivalent it does know (Eelevate floats like Levitate).
        // Slow Start's x0.5 only applies while its 5-turn counter runs, so the calc sees no ability afterwards.
        const ALIAS = { eelevate: 'Levitate' };
        const abilityOf = (m) => {
            if (!m || !m.ability || m.abilitySuppressed || m.gasSuppressed) return '';
            const k = norm(m.ability);
            if (k === 'slowstart' && !m.volatiles.slowStart) return '';
            return ALIAS[k] || m.ability;
        };
        const hasAbility = (m, name) => !!m && !m.fainted && norm(m.ability) === norm(name) && !m.abilitySuppressed;

        function calcState(mon, battle) {
            const sp = mon.speciesRec;
            const itemOn = !!mon.item && !mon.itemSuppressed;
            return {
                id: mon.side + 1,
                name: mon.name,
                level: mon.level,
                baseStats: { hp: sp.HP, atk: sp.Attack, def: sp.Defense, spa: sp['Sp.Atk'], spd: sp['Sp.Def'], spe: sp.Speed, weight: (parseFloat(sp['Weight{kg}']) || 10.0) * (mon.item && !mon.itemConsumed && norm(mon.item) === 'floatstone' ? 0.5 : 1) },
                stats: { hp: mon.maxHp, atk: mon.stats.atk, def: mon.stats.def, spa: mon.stats.spa, spd: mon.stats.spd, spe: mon.volatiles.slowStart ? Math.floor(mon.stats.spe / 2) : mon.stats.spe },
                evs: Object.assign({}, mon.evs), ivs: Object.assign({}, mon.ivs),
                nature: mon.nature,
                boosts: { atk: mon.boosts.atk, def: mon.boosts.def, spa: mon.boosts.spa, spd: mon.boosts.spd, spe: mon.boosts.spe },
                ability: abilityOf(mon),
                item: mon.item || 'None',
                itemEnabled: itemOn,
                status: mon.status ? STATUS_TO_CALC[mon.status] : 'Healthy',
                type1: mon.types[0] || 'None',
                type2: mon.types[1] || 'None',
                type3: (mon.addedType && !mon.types.includes(mon.addedType)) ? mon.addedType : 'None', // Forest's Curse / Trick-or-Treat
                tera: !!mon.terastallized,
                teraType: mon.terastallized ? mon.teraType : (mon.teraType || 'Normal'),
                hpPercent: mon.maxHp > 0 ? (mon.hp * 100) / mon.maxHp : 0,
                unburdenActive: !!mon.volatiles.unburden,
                alliesFainted: battle ? battle.faintedCount(mon.side) : 0,
                timesHit: mon.timesHit || 0,
                weight: parseFloat(sp['Weight{kg}']) || 10.0,
                abilityActive: !!mon.volatiles.abilityActive,
                moves: []
            };
        }

        function sideFlags(battle, sideIdx, ctx) {
            const s = battle.sides[sideIdx];
            const c = s.cond;
            const f = {
                reflect: !!c.reflect, lightScreen: !!c.lightScreen, auroraVeil: !!c.auroraVeil,
                spikes: c.spikes || 0, stealthRock: !!c.stealthRock, tailwind: !!c.tailwind,
                protect: false, helpingHand: false, friendGuard: false, battery: false, powerSpot: false, steelySpirit: false,
                protosynthesis: false, quarkDrive: false
            };
            const actives = s.active.filter((m) => m && !m.fainted);
            if (ctx && ctx.attacker && ctx.attacker.side === sideIdx) {
                const a = ctx.attacker;
                f.helpingHand = !!a.volatiles.helpingHand;
                f.protosynthesis = !!a.volatiles.protosynthesis; f.quarkDrive = !!a.volatiles.quarkDrive;
                actives.filter((m) => m !== a).forEach((m) => {
                    if (hasAbility(m, 'Battery')) f.battery = true;
                    if (hasAbility(m, 'Power Spot')) f.powerSpot = true;
                    if (hasAbility(m, 'Steely Spirit')) f.steelySpirit = true;
                });
            }
            if (ctx && ctx.defender && ctx.defender.side === sideIdx) {
                const d = ctx.defender;
                f.protosynthesis = f.protosynthesis || !!d.volatiles.protosynthesis; f.quarkDrive = f.quarkDrive || !!d.volatiles.quarkDrive;
                actives.filter((m) => m !== d).forEach((m) => { if (hasAbility(m, 'Friend Guard')) f.friendGuard = true; });
            }
            return f;
        }

        function calcField(battle, ctx) {
            const fl = battle.field;
            const ruins = {};
            battle.allActive().forEach((m) => {
                if (hasAbility(m, 'Tablets of Ruin')) ruins.tablets = true;
                if (hasAbility(m, 'Vessel of Ruin')) ruins.vessel = true;
                if (hasAbility(m, 'Sword of Ruin')) ruins.sword = true;
                if (hasAbility(m, 'Beads of Ruin')) ruins.beads = true;
            });
            const rawW = (ctx && ctx.attacker && battle.abilityKey && battle.abilityKey(ctx.attacker) === 'megasol')
                ? 'sun'
                : (battle.effectiveWeather ? battle.effectiveWeather() : fl.weather);
            return {
                format: battle.rules && battle.rules.format === 'singles' ? 'Singles' : 'Doubles',
                weather: rawW ? (WEATHER_TO_CALC[rawW] || 'None') : 'None',
                terrain: fl.terrain ? (TERRAIN_TO_CALC[fl.terrain] || 'None') : 'None',
                gravity: !!fl.gravity, magicRoom: !!fl.magicRoom, wonderRoom: !!fl.wonderRoom, trickRoom: !!fl.trickRoom,
                ruins,
                side1: sideFlags(battle, 0, ctx), side2: sideFlags(battle, 1, ctx)
            };
        }

        function effectiveSpeed(mon, battle) {
            return BC.getEffectiveSpeed(calcState(mon, battle), calcField(battle, { attacker: mon }));
        }

        const rawKey = (m) => (m && !m.abilitySuppressed && !m.gasSuppressed ? norm(m.ability) : '');
        const PLATE_TYPES = { flameplate: 'Fire', splashplate: 'Water', zapplate: 'Electric', meadowplate: 'Grass', icicleplate: 'Ice', fistplate: 'Fighting', toxicplate: 'Poison', earthplate: 'Ground', skyplate: 'Flying', mindplate: 'Psychic', insectplate: 'Bug', stoneplate: 'Rock', spookyplate: 'Ghost', dracoplate: 'Dragon', dreadplate: 'Dark', ironplate: 'Steel', pixieplate: 'Fairy' };
        function moveType(battle, user, rec) {
            const mk = norm(rec.name);
            const ik = battle.itemKey ? battle.itemKey(user) : norm(user.item || '');
            if (mk === 'judgment' && PLATE_TYPES[ik]) {
                return user.volatiles && user.volatiles.electrify ? 'Electric' : PLATE_TYPES[ik];
            }
            if (mk === 'multiattack' && /memory$/.test(ik)) {
                const rawT = ik.replace('memory', '');
                const memT = rawT.charAt(0).toUpperCase() + rawT.slice(1);
                return user.volatiles && user.volatiles.electrify ? 'Electric' : memT;
            }
            if (mk === 'terrainpulse' && battle.field.terrain && battle.isGrounded && battle.isGrounded(user)) {
                const tt = { electric: 'Electric', grassy: 'Grass', misty: 'Fairy', psychic: 'Psychic' }[battle.field.terrain];
                if (tt) return tt;
            }
            if (mk === 'terablast' && user.terastallized && user.teraType) {
                return user.volatiles && user.volatiles.electrify ? 'Electric' : user.teraType;
            }
            const r = BC.resolveMoveType(calcState(user, battle), BC.MoveIndex.createMoveState(rec.name), BC.MoveIndex.get(rec.name), (user.item || '').toLowerCase(), calcField(battle, { attacker: user }));
            const t = (r && r.moveType) || rec.type;
            // Electrify makes the user's next move Electric (applied after the -ate abilities, as in the main series)
            if (user.volatiles && user.volatiles.electrify) return 'Electric';
            return t;
        }

        /**
         * Effects BattleCalc has no table for, applied to the calc INPUTS (stats / base power) or its OUTPUT rolls.
         * Listed in docs/sim-coverage.md. Base-power multipliers are applied before the calc's own chain, so rounding can differ
         * by 1 HP from a game that chains them (documented in docs/sim-assumptions.md).
         */
        function adjust(battle, attacker, defender, rec, A, Dn, mv, type) {
            const aK = rawKey(attacker), dK = rawKey(defender), aI = battle.itemKey(attacker), dI = battle.itemKey(defender);
            const weather = battle.effectiveWeather ? battle.effectiveWeather() : battle.field.weather;
            const ally = battle.allyOf ? battle.allyOf(attacker) : null;
            const mult = (obj, keys, f) => keys.forEach((k) => { obj.stats[k] = Math.floor(obj.stats[k] * f); });
            if ((aK === 'plus' || aK === 'minus') && ally && ['plus', 'minus'].includes(rawKey(ally))) mult(A, ['spa'], 1.5);
            if (aK === 'solarpower' && weather === 'sun') mult(A, ['spa'], 1.5);
            if (aI === 'lightball' && /^Pikachu/.test(attacker.baseRec.Name)) mult(A, ['atk', 'spa'], 2);
            if (aK === 'stakeout' && defender.enteredTurn === battle.turn) mult(A, ['atk', 'spa'], 2);
            if (dI === 'assaultvest') mult(Dn, ['spd'], 1.5);
            if (dK === 'grasspelt' && battle.field.terrain === 'grassy') mult(Dn, ['def'], 1.5);
            if (attacker.volatiles.slowStart && !abilityOf(attacker)) mult(A, ['atk'], 0.5);
            if (aK === 'scrappy' && (type === 'Normal' || type === 'Fighting')) { if (Dn.type1 === 'Ghost') Dn.type1 = 'None'; if (Dn.type2 === 'Ghost') Dn.type2 = 'None'; }
            let bp = 1;
            if (aK === 'firemane' && type === 'Fire') bp *= 1.5;
            if (norm(rec.name) === 'venoshock' && (defender.status === 'psn' || defender.status === 'tox')) bp *= 2; // moves.json has no battle metadata for Venoshock, so BattleCalc does not double it
            if (aK === 'rivalry' && attacker.gender && defender.gender) bp *= attacker.gender === defender.gender ? 1.25 : 0.75;
            if (aK === 'analytic' && !battle.queue.some((q) => q.type === 'move' && q.mon !== attacker)) bp *= 1.3;
            if (aK === 'sandforce' && weather === 'sand' && ['Rock', 'Ground', 'Steel'].includes(type)) bp *= 1.3;
            if (type === 'Fairy' && battle.allActive().some((m) => rawKey(m) === 'fairyaura')) bp *= 4 / 3;
            if (aI === 'normalgem' && type === 'Normal' && rec.damage_class !== 'Status') bp *= 1.3;
            if (aI === 'metronome' && attacker.metronome && attacker.metronome.move === rec.name) bp *= 1 + 0.2 * Math.min(5, attacker.metronome.count);
            const inv = defender.volatiles.invulnerable, k2 = norm(rec.name);
            if ((inv === 'underground' && ['earthquake', 'bulldoze', 'magnitude'].includes(k2)) || (inv === 'underwater' && ['surf', 'whirlpool'].includes(k2))) bp *= 2;
            const cat = rec.damage_class, phys = cat === 'Physical', spec = cat === 'Special';
            if (aK === 'gorillatactics') mult(A, ['atk'], 1.5);
            if (aK === 'hadronengine' && battle.field.terrain === 'electric') mult(A, ['spa'], 4 / 3);
            if (aK === 'orichalcumpulse' && weather === 'sun') mult(A, ['atk'], 4 / 3);
            if (aK === 'defeatist' && attacker.hp <= attacker.maxHp / 2) mult(A, ['atk', 'spa'], 0.5);
            const flower = (m) => weather === 'sun' && [m, battle.allyOf(m)].some((x) => x && rawKey(x) === 'flowergift' && /^Cherrim/.test(x.baseRec.Name));
            if (flower(attacker)) mult(A, ['atk'], 1.5);
            if (flower(defender)) mult(Dn, ['spd'], 1.5);
            if (aK === 'mindseye' && (type === 'Normal' || type === 'Fighting')) { if (Dn.type1 === 'Ghost') Dn.type1 = 'None'; if (Dn.type2 === 'Ghost') Dn.type2 = 'None'; }
            if (defender.volatiles.identified) { const lift = { ghost: ['Normal', 'Fighting'], dark: ['Psychic'] }[defender.volatiles.identified]; if (lift && lift.includes(type)) ['type1', 'type2'].forEach((k) => { if (Dn[k].toLowerCase() === defender.volatiles.identified) Dn[k] = 'None'; }); }
            if (aK === 'steelworker' && type === 'Steel') bp *= 1.5;
            if (aK === 'flareboost' && attacker.status === 'brn' && spec) bp *= 1.5;
            const aura = battle.allActive().some((m) => rawKey(m) === 'aurabreak');
            if (type === 'Dark' && battle.allActive().some((m) => rawKey(m) === 'darkaura')) bp *= aura ? 3 / 4 : 4 / 3;
            if (aura && type === 'Fairy' && battle.allActive().some((m) => rawKey(m) === 'fairyaura')) bp *= 9 / 16;
            const gem = /^(.+)gem$/.exec(aI);
            if (gem && gem[1] !== 'normal' && cat !== 'Status' && type.toLowerCase() === gem[1]) bp *= 1.3;
            const SPECIES_ITEM = { adamantorb: [/^Dialga/, ['Steel', 'Dragon']], adamantcrystal: [/^Dialga/, ['Steel', 'Dragon']], lustrousorb: [/^Palkia/, ['Water', 'Dragon']], lustrousglobe: [/^Palkia/, ['Water', 'Dragon']], griseousorb: [/^Giratina/, ['Ghost', 'Dragon']], griseouscore: [/^Giratina/, ['Ghost', 'Dragon']], souldew: [/^Lati[ao]s/, ['Psychic', 'Dragon']] };
            const si = SPECIES_ITEM[aI]; if (si && si[0].test(attacker.baseRec.Name) && si[1].includes(type)) bp *= 1.2;
            if ((aI === 'wellspringmask' || aI === 'hearthflamemask' || aI === 'cornerstonemask') && /^Ogerpon/i.test(attacker.baseRec.Name) && cat !== 'Status') bp *= 1.2;
            if ((aI === 'pinkbow' || aI === 'polkadotbow') && type === 'Normal') bp *= 1.1;
            if (aI === 'punchingglove' && rec.tags && rec.tags.includes('Punching')) bp *= 1.1;
            if (aI === 'thickclub' && /^(Cubone|Marowak)/.test(attacker.baseRec.Name)) mult(A, ['atk'], 2);
            if (aI === 'deepseatooth' && /^Clamperl/.test(attacker.baseRec.Name)) mult(A, ['spa'], 2);
            if (dI === 'deepseascale' && /^Clamperl/.test(defender.baseRec.Name)) mult(Dn, ['spd'], 2);
            if (dI === 'metalpowder' && /^Ditto/.test(defender.baseRec.Name) && !defender.transformed) mult(Dn, ['def'], 2);
            if (attacker.volatiles.charge && type === 'Electric') bp *= 2;
            if (dI === 'ringtarget') ['type1', 'type2'].forEach((k) => { if (Dn[k] && Dn[k] !== 'None' && battle.env.BC.getTypeModifier(type, [Dn[k]]) === 0) Dn[k] = 'None'; });
            if (norm(rec.name) === 'thousandarrows' && battle.env.BC.getTypeModifier(type, [Dn.type1, Dn.type2].filter((x) => x && x !== 'None')) === 0) { ['type1', 'type2'].forEach((k) => { if (Dn[k] === 'Flying') Dn[k] = 'None'; }); }
            if ((type === 'Electric' && battle.field.mudSport) || (type === 'Fire' && battle.field.waterSport)) bp *= 1 / 3;
            if (k2 === 'mistyexplosion' && battle.field.terrain === 'misty' && battle.isGrounded && battle.isGrounded(attacker)) bp *= 1.5;
            if (k2 === 'terrainpulse' && battle.field.terrain && battle.isGrounded && battle.isGrounded(attacker)) bp *= 2;
            if (k2 === 'lashout' && attacker.statsLoweredTurn === battle.turn) bp *= 2;
            if ((k2 === 'behemothblade' || k2 === 'behemothbash' || k2 === 'dynamaxcannon') && defender.dynamaxed) bp *= 2;
            if (bp !== 1 && mv.basePower) mv.basePower = Math.floor(mv.basePower * bp);
            let post = 1;
            if (dK === 'auraguard' && cat === 'Physical' && rec.tags && rec.tags.includes('Contact')) post *= 0.5;
            if (dK === 'purifyingsalt' && type === 'Ghost') post *= 0.5;
            // BattleCalc halves a burned attacker's damage even for Facade, which ignores the burn penalty (Guts is already handled by the calc)
            // Freeze-Dry is super effective on Water, but BattleCalc has no rule for it (moves.json has no battle metadata): x0.5 -> x2 means x4
            if (norm(rec.name) === 'freezedry' && (Dn.type1 === 'Water' || Dn.type2 === 'Water')) post *= 4;
            if (norm(rec.name) === 'facade' && attacker.status === 'brn' && aK !== 'guts') post *= 2;
            const eff = BC.getTypeModifier(type, [Dn.type1, Dn.type2].filter((x) => x && x !== 'None'));
            if (aK === 'tintedlens' && eff < 1 && eff > 0) post *= 2;
            if (battle.field.primal === 'deltastream' && battle.effectiveWeather() === 'strongwinds' && [Dn.type1, Dn.type2].includes('Flying') && BC.getTypeModifier(type, ['Flying']) > 1) post *= 0.5;
            if (dK === 'terashell' && defender.hp === defender.maxHp && eff >= 1) post *= 0.5 / eff;
            return post;
        }

        /**
         * One calculateDamage call. opts: { crit, hits, soloTarget (suppress spread reduction), typeOverride, basePowerOverride }.
         * Returns the raw BattleCalc result.
         */
        function damage(battle, attacker, defender, rec, opts) {
            opts = opts || {};
            const mv = BC.MoveIndex.createMoveState(rec.name, { crit: !!opts.crit, hits: opts.hits });
            if ((!mv.name || mv.name === 'None') && rec && rec.name) {
                mv.name = rec.name;
                mv.type = rec.type || mv.type;
                mv.category = rec.damage_class || mv.category;
                mv.priority = rec.priority || 0;
            }
            if (!mv.basePower && rec && rec.power) mv.basePower = rec.power;
            if (opts.typeOverride) mv.type = opts.typeOverride;
            if (attacker.volatiles && attacker.volatiles.electrify && !opts.typeOverride) mv.type = 'Electric'; // Electrify
            if (opts.basePower != null) mv.basePower = opts.basePower; // moves whose power the engine decides (Spit Up, Assurance, Beat Up...)
            if (opts.roundBoosted) mv.roundBoosted = true;
            const A = calcState(attacker, battle), Dn = calcState(defender, battle);
            const field = calcField(battle, { attacker, defender });
            if ((battle.itemKey(defender) === 'utilityumbrella' || battle.itemKey(attacker) === 'utilityumbrella') && (field.weather === 'Sun' || field.weather === 'Rain')) field.weather = 'None';
            const mtype = opts.typeOverride || opts.moveType || moveType(battle, attacker, rec);
            if (norm(rec.name) === 'shellsidearm') {
                const stage = (b) => b >= 0 ? (2 + b) / 2 : 2 / (2 - b);
                const physScore = (A.stats.atk * stage(A.boosts.atk)) / Math.max(1, Dn.stats.def * stage(Dn.boosts.def));
                const specScore = (A.stats.spa * stage(A.boosts.spa)) / Math.max(1, Dn.stats.spd * stage(Dn.boosts.spd));
                if (physScore > specScore) mv.category = 'Physical';
            }
            if (norm(rec.name) === 'terablast' && attacker.terastallized) {
                const stage = (b) => b >= 0 ? (2 + b) / 2 : 2 / (2 - b);
                const effAtk = A.stats.atk * stage(A.boosts.atk);
                const effSpa = A.stats.spa * stage(A.boosts.spa);
                mv.category = effAtk > effSpa ? 'Physical' : 'Special';
                if (attacker.teraType === 'Stellar' && opts.basePower == null) mv.basePower = 100;
            }
            const post = adjust(battle, attacker, defender, rec, A, Dn, mv, mtype) * (opts.postMult || 1);
            const run = () => {
                const r = BC.calculateDamage(A, Dn, mv, field);
                if (post !== 1 && r && r.rolls) r.rolls = r.rolls.map((x) => Math.max(1, Math.ceil(x * post - 0.5)));
                return r;
            };
            if (opts.soloTarget && BC.MoveIndex.isSpread(rec.name)) {
                // BattleCalc applies the x0.75 spread reduction whenever a spread move is used in Doubles.
                // The real rule only applies it when the move actually has several targets, so suppress it here.
                const orig = BC.MoveIndex.isSpread;
                BC.MoveIndex.isSpread = () => false;
                try { return run(); } finally { BC.MoveIndex.isSpread = orig; }
            }
            return run();
        }

        return { BC, calcState, calcField, effectiveSpeed, damage, moveType, hasAbility, STATUS_TO_CALC };
    }
    return { create, STATUS_TO_CALC, WEATHER_TO_CALC };
});
