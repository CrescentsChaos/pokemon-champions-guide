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

    const STATUS_TO_CALC = { brn: 'Burned', par: 'Paralyzed', psn: 'Poisoned', tox: 'Badly Poisoned', slp: 'Asleep', frz: 'Frozen' };
    const WEATHER_TO_CALC = { sun: 'Sun', rain: 'Rain', sand: 'Sand', snow: 'Snow', hail: 'Hail', harshsun: 'Harsh Sun', heavyrain: 'Heavy Rain' };
    const TERRAIN_TO_CALC = { electric: 'Electric', grassy: 'Grassy', misty: 'Misty', psychic: 'Psychic' };

    function create(env, data) {
        const BC = env.BC || env.BattleCalc;
        if (!BC || !BC.calculateDamage) throw new Error('BattleCalc is not loaded');
        if (!BC.MoveIndex) throw new Error('BattleCalc.MoveIndex missing');
        BC.MoveIndex.init(data.uniqueMoves);

        const abilityOf = (m) => (m && m.ability) || '';
        const hasAbility = (m, name) => !!m && !m.fainted && norm(m.ability) === norm(name) && !m.abilitySuppressed;

        function calcState(mon, battle) {
            const sp = mon.speciesRec;
            const itemOn = !!mon.item && !mon.itemSuppressed;
            return {
                id: mon.side + 1,
                name: mon.name,
                level: mon.level,
                baseStats: { hp: sp.HP, atk: sp.Attack, def: sp.Defense, spa: sp['Sp.Atk'], spd: sp['Sp.Def'], spe: sp.Speed, weight: parseFloat(sp['Weight{kg}']) || 10.0 },
                stats: { hp: mon.maxHp, atk: mon.stats.atk, def: mon.stats.def, spa: mon.stats.spa, spd: mon.stats.spd, spe: mon.stats.spe },
                evs: Object.assign({}, mon.evs), ivs: Object.assign({}, mon.ivs),
                nature: mon.nature,
                boosts: { atk: mon.boosts.atk, def: mon.boosts.def, spa: mon.boosts.spa, spd: mon.boosts.spd, spe: mon.boosts.spe },
                ability: abilityOf(mon),
                item: mon.item || 'None',
                itemEnabled: itemOn,
                status: mon.status ? STATUS_TO_CALC[mon.status] : 'Healthy',
                type1: mon.types[0] || 'None',
                type2: mon.types[1] || 'None',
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
            return {
                format: 'Doubles',
                weather: fl.weather ? (WEATHER_TO_CALC[fl.weather] || 'None') : 'None',
                terrain: fl.terrain ? (TERRAIN_TO_CALC[fl.terrain] || 'None') : 'None',
                gravity: !!fl.gravity, magicRoom: !!fl.magicRoom, wonderRoom: !!fl.wonderRoom, trickRoom: !!fl.trickRoom,
                ruins,
                side1: sideFlags(battle, 0, ctx), side2: sideFlags(battle, 1, ctx)
            };
        }

        function effectiveSpeed(mon, battle) {
            return BC.getEffectiveSpeed(calcState(mon, battle), calcField(battle, { attacker: mon }));
        }

        /**
         * One calculateDamage call. opts: { crit, hits, soloTarget (suppress spread reduction), typeOverride, basePowerOverride }.
         * Returns the raw BattleCalc result.
         */
        function damage(battle, attacker, defender, rec, opts) {
            opts = opts || {};
            const mv = BC.MoveIndex.createMoveState(rec.name, { crit: !!opts.crit, hits: opts.hits });
            if (opts.typeOverride) mv.type = opts.typeOverride;
            const A = calcState(attacker, battle), Dn = calcState(defender, battle);
            const field = calcField(battle, { attacker, defender });
            if (opts.soloTarget && BC.MoveIndex.isSpread(rec.name)) {
                // BattleCalc applies the x0.75 spread reduction whenever a spread move is used in Doubles.
                // The real rule only applies it when the move actually has several targets, so suppress it here.
                const orig = BC.MoveIndex.isSpread;
                BC.MoveIndex.isSpread = () => false;
                try { return BC.calculateDamage(A, Dn, mv, field); } finally { BC.MoveIndex.isSpread = orig; }
            }
            return BC.calculateDamage(A, Dn, mv, field);
        }

        return { BC, calcState, calcField, effectiveSpeed, damage, hasAbility, STATUS_TO_CALC };
    }
    return { create, STATUS_TO_CALC, WEATHER_TO_CALC };
});
