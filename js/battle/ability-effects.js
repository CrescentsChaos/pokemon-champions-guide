/**
 * ABILITY EFFECTS - every ability the damage calc knows about, in one place.
 * =========================================================================
 *
 * HOW TO EDIT (meta update checklist)
 * -----------------------------------
 *  - Change a number:      find the ability below and edit its `mult` (1.5 = +50%, 0.5 = halved).
 *  - Add a simple ability: add one line to the right table (see "WHICH TABLE?").
 *  - Remove / disable one: delete its line (or comment it out).
 *  - Ability keys are lowercase with no spaces or punctuation: "Tough Claws" -> toughclaws,
 *    "Well-Baked Body" -> wellbakedbody.
 *  - Multipliers are plain decimals. The engine converts them to the game's 4096 fixed-point
 *    values and chains them in the same order as before, so 1.3 -> 5325, 1.2 -> 4915, etc.
 *
 * WHICH TABLE?
 * ------------
 *   ATTACK_STAT      raises/lowers the user's Attack or Sp. Atk stat       (Huge Power, Guts)
 *   DEFENSE_STAT     raises the target's Defense or Sp. Def stat           (Fur Coat, Ice Scales)
 *   BASE_POWER       multiplies the move's base power                      (Technician, Tough Claws)
 *   DEFENDER_FINAL   multiplies the final damage the target TAKES          (Filter, Multiscale)
 *   ATTACKER_FINAL   multiplies the final damage the user DEALS            (Neuroforce, Sniper)
 *   IMMUNITIES       makes the target take no damage                       (Levitate, Water Absorb)
 *   LOW_HP_BOOST     "pinch" abilities (below 1/3 HP)                      (Blaze, Torrent)
 *   TYPE_CHANGE      changes the move's type                               (Pixilate, Normalize)
 *   OTHER MECHANICS  small special cases at the bottom of this file        (Parental Bond, Mold Breaker)
 *
 * Each rule is  { mult, when }:
 *   mult  a number, or a function (c) => number | null   (null / 1 = no effect)
 *   when  optional function (c) => boolean; omit it for "always"
 *
 * The `c` object passed to `when` / `mult` (only the fields that make sense for each table):
 *   c.moveType   type the move is actually using (after -ate abilities, items, etc.)
 *   c.basePower  base power of the move
 *   c.moveKey    move name, lowercase, no spaces (e.g. 'flareblitz')
 *   c.isContact, c.isPunch, c.isBite, c.isSlice, c.isPulse, c.isSound, c.isWind, c.isBallBomb
 *   c.isSpecial, c.isCrit
 *   c.typeMod    type effectiveness (2 = super effective, 0.5 = resisted)
 *   c.attacker, c.defender, c.attackerSide, c.field
 *   c.defenderFullHp   true when the target is at 100% HP
 *
 * Abilities handled in OTHER files (not in this table):
 *   stat-modifiers.js  Quick Feet (speed), Protosynthesis / Quark Drive (boosted stat)
 *   field-effects.js   Magic Guard (no hazard damage), Levitate (grounded check), Ruin abilities
 *   ko-chance.js       Skill Link (multi-hit always max)
 *   move-power.js      Heavy Metal / Light Metal (weight), Mega Sol / Desolate Land / Primordial Sea (weather)
 *   damage-core.js     Strength Sap target checks (Liquid Ooze, Contrary, Clear Body family -> see below)
 */
(function (global) {
    const BC = global.BattleCalc = global.BattleCalc || {};

    const key = (name) => String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const toMod = (mult) => Math.round(mult * 4096);          // decimal -> 4096 fixed-point
    const isStatused = (pk) => !!pk && !!pk.status && pk.status !== 'Healthy';
    const isPoisoned = (pk) => /poison/i.test((pk && pk.status) || '');

    /* ------------------------------------------------------------------
     * ATTACK_STAT - multiplies the attacking stat before stat stages.
     *   side:   'physical' | 'special' | 'both'   (which attack stat it affects)
     *   status: optional; 'any' = needs a status condition, 'poison' = Poisoned / Badly Poisoned
     * ------------------------------------------------------------------ */
    const ATTACK_STAT = {
        hugepower:  { mult: 2,   side: 'physical' },
        purepower:  { mult: 2,   side: 'physical' },
        guts:       { mult: 1.5, side: 'physical', status: 'any' },     // also cancels the burn Attack drop
        toxicboost: { mult: 2,   side: 'physical', status: 'poison' },  // Champions: 2x while poisoned
        hustle:     { mult: 1.5, side: 'physical' },
        slowstart:  { mult: 0.5, side: 'physical' },
    };

    /* ------------------------------------------------------------------
     * DEFENSE_STAT - multiplies the defending stat. Ignored by Mold Breaker.
     * ------------------------------------------------------------------ */
    const DEFENSE_STAT = {
        furcoat:    { mult: 2,   side: 'physical' },
        marvelscale:{ mult: 1.5, side: 'physical', status: 'any' },
        icescales:  { mult: 2,   side: 'special' },
    };

    /* ------------------------------------------------------------------
     * BASE_POWER - the attacker's ability multiplies the move's base power.
     * ------------------------------------------------------------------ */
    // Move lists for abilities that boost "moves with a secondary effect / recoil".
    // (Approximation - edit these lists when the roster or move data changes.)
    const RECKLESS_MOVES = new Set(['takedown', 'doubleedge', 'submission', 'struggle', 'volttackle', 'flareblitz', 'bravebird', 'woodhammer', 'headsmash', 'wildcharge', 'headcharge', 'lightofruin', 'wavecrash', 'chloroblast', 'jumpkick', 'highjumpkick', 'axekick']);
    const SHEER_FORCE_MOVES = new Set(['ironhead', 'playrough', 'crunch', 'scald', 'flamethrower', 'thunderbolt', 'icebeam', 'earthpower', 'darkpulse', 'shadowball', 'sludgebomb', 'dragonpulse', 'airslash', 'rockslide', 'waterfall', 'poisonjab', 'zenheadbutt', 'firepunch', 'thunderpunch', 'icepunch']);

    // Supreme Overlord: power bonus by number of fainted allies (index = allies, max 5)
    const SUPREME_OVERLORD_BONUS = [1, 1.1, 1.2, 1.3, 1.4, 1.5];

    const BASE_POWER = {
        technician:       [{ mult: 1.5, when: c => c.basePower <= 60 }],
        toughclaws:       [{ mult: 1.3, when: c => c.isContact }],
        ironfist:         [{ mult: 1.2, when: c => c.isPunch }],
        strongjaw:        [{ mult: 1.5, when: c => c.isBite }],
        sharpness:        [{ mult: 1.5, when: c => c.isSlice }],
        megalauncher:     [{ mult: 1.5, when: c => c.isPulse }],
        reckless:         [{ mult: 1.2, when: c => RECKLESS_MOVES.has(c.moveKey) }],
        sheerforce:       [{ mult: 1.3, when: c => SHEER_FORCE_MOVES.has(c.moveKey) }],
        steelyspirit:     [{ mult: 1.5, when: c => c.moveType === 'Steel' }],
        waterbubble:      [{ mult: 2,   when: c => c.moveType === 'Water' }],
        dragonsmaw:       [{ mult: 1.5, when: c => c.moveType === 'Dragon' }],
        transistor:       [{ mult: 1.3, when: c => c.moveType === 'Electric' }],
        rockypayload:     [{ mult: 1.5, when: c => c.moveType === 'Rock' }],
        // "Activated" abilities: the Active checkbox in the calc sets attacker.abilityActive
        flashfire:        [{ mult: 1.5, when: c => c.attacker.abilityActive && c.moveType === 'Fire' }],
        electromorphosis: [{ mult: 2,   when: c => c.attacker.abilityActive && c.moveType === 'Electric' }],
        supremeoverlord:  [{ mult: c => {
            const fallen = Math.min(5, Math.max(0, parseInt(c.attacker.alliesFainted, 10) || 0));
            return fallen > 0 ? SUPREME_OVERLORD_BONUS[fallen] : null;
        } }],
    };

    // Boosts that come from the attacker's SIDE of the field instead of its own ability.
    const BASE_POWER_FROM_SIDE = [
        // Steely Spirit on an ally (skipped when the attacker has Steely Spirit itself: no double dip)
        { mult: 1.5, when: c => c.attackerSide.steelySpirit && c.atkKey !== 'steelyspirit' && c.moveType === 'Steel' },
    ];

    /* ------------------------------------------------------------------
     * DEFENDER_FINAL - target's ability changes the damage it takes.
     * Ignored when the attacker has Mold Breaker / Teravolt / Turboblaze.
     * ------------------------------------------------------------------ */
    const DEFENDER_FINAL = {
        filter:      [{ mult: 0.75, when: c => c.typeMod > 1 }],
        solidrock:   [{ mult: 0.75, when: c => c.typeMod > 1 }],
        prismarmor:  [{ mult: 0.75, when: c => c.typeMod > 1 }],
        multiscale:  [{ mult: 0.5,  when: c => c.defenderFullHp }],
        shadowshield:[{ mult: 0.5,  when: c => c.defenderFullHp }],
        fluffy:      [{ mult: 0.5,  when: c => c.isContact },
                      { mult: 2,    when: c => c.moveType === 'Fire' }],
        punkrock:    [{ mult: 0.5,  when: c => c.isSound }],
        thickfat:    [{ mult: 0.5,  when: c => c.moveType === 'Fire' || c.moveType === 'Ice' }],
        heatproof:   [{ mult: 0.5,  when: c => c.moveType === 'Fire' }],
        waterbubble: [{ mult: 0.5,  when: c => c.moveType === 'Fire' }],
        dryskin:     [{ mult: 1.25, when: c => c.moveType === 'Fire' }],
    };

    /* ------------------------------------------------------------------
     * ATTACKER_FINAL - attacker's ability changes the damage it deals.
     * ------------------------------------------------------------------ */
    const ATTACKER_FINAL = {
        neuroforce: [{ mult: 1.25, when: c => c.typeMod > 1 }],
        punkrock:   [{ mult: 1.3,  when: c => c.isSound }],
        sniper:     [{ mult: 1.5,  when: c => c.isCrit }],
    };

    /* ------------------------------------------------------------------
     * IMMUNITIES - the target takes no damage. Each entry is a test (c) => boolean.
     * Ignored when the attacker has Mold Breaker / Teravolt / Turboblaze.
     * ------------------------------------------------------------------ */
    const immuneToType = (...types) => (c) => types.includes(c.moveType);
    const IMMUNITIES = {
        wonderguard:   c => c.typeMod <= 1 && c.moveType !== 'None',     // only super-effective hits land
        levitate:      c => c.moveType === 'Ground' && !c.field.gravity,
        eelevate:      c => c.moveType === 'Ground' && !c.field.gravity,
        flashfire:     immuneToType('Fire'),
        wellbakedbody: immuneToType('Fire'),
        waterabsorb:   immuneToType('Water'),
        stormdrain:    immuneToType('Water'),
        voltabsorb:    immuneToType('Electric'),
        lightningrod:  immuneToType('Electric'),
        sapsipper:     immuneToType('Grass'),
        eartheater:    immuneToType('Ground'),
        // move-flag based
        bulletproof:   c => c.isBallBomb,
        soundproof:    c => c.isSound,
        windrider:     c => c.isWind,
    };

    /* ------------------------------------------------------------------
     * LOW_HP_BOOST - 1.5x base power for this type at or below 1/3 HP.
     * ------------------------------------------------------------------ */
    const LOW_HP_THRESHOLD_PERCENT = 33.33;
    const LOW_HP_BOOST = {
        overgrow: { type: 'Grass', mult: 1.5 },
        blaze:    { type: 'Fire',  mult: 1.5 },
        torrent:  { type: 'Water', mult: 1.5 },
        swarm:    { type: 'Bug',   mult: 1.5 },
    };

    /* ------------------------------------------------------------------
     * TYPE_CHANGE
     *   NORMAL_TO_TYPE: "-ate" abilities turn Normal moves into `type` and boost base power.
     *   FORCE_TYPE:     abilities that rewrite the type outright (applied last).
     * ------------------------------------------------------------------ */
    const NORMAL_TO_TYPE = {
        pixilate:    { type: 'Fairy',    mult: 1.2 },
        aerilate:    { type: 'Flying',   mult: 1.2 },
        refrigerate: { type: 'Ice',      mult: 1.2 },
        galvanize:   { type: 'Electric', mult: 1.2 },
        dragonize:   { type: 'Dragon',   mult: 1.2 },
    };
    const FORCE_TYPE = {
        liquidvoice: { type: 'Water',  when: c => c.isSound },   // sound moves become Water
        normalize:   { type: 'Normal' },                        // every move becomes Normal
    };

    /* ------------------------------------------------------------------
     * OTHER MECHANICS (single-purpose constants)
     * ------------------------------------------------------------------ */
    // These ignore the target's ability (immunities, Filter, Fur Coat, ...)
    const IGNORES_TARGET_ABILITY = ['moldbreaker', 'teravolt', 'turboblaze'];
    // Ignore Reflect / Light Screen / Aurora Veil
    const IGNORES_SCREENS = ['infiltrator'];
    // Burn normally halves physical damage; these abilities ignore that penalty
    const IGNORES_BURN_DROP = ['guts'];
    // Adaptability: STAB multipliers. normal = no Tera; tera* = Tera type matches the move.
    const ADAPTABILITY_STAB = { normal: 2.0, teraOriginalType: 2.25, teraNewType: 2.0 };
    // Parental Bond: second hit deals this fraction of the first
    const PARENTAL_BOND_SECOND_HIT = 0.25;
    // Hits through Protect on contact moves: damage fraction that gets through
    const PROTECT_BYPASS_CONTACT = { unseenfist: 1, piercingdrill: 0.25 };
    // Strength Sap: target abilities that stop the Attack drop (Contrary reverses it)
    const STAT_DROP_BLOCKERS = ['clearbody', 'hypercutter', 'whitesmoke', 'fullmetalbody'];
    const STAT_DROP_REVERSERS = ['contrary'];

    /* ================================================================
     * ENGINE - applies the tables above. Normally no need to edit below.
     * ================================================================ */
    function ruleMults(rules, c) {
        const out = [];
        for (const rule of rules || []) {
            if (rule.when && !rule.when(c)) continue;
            const m = typeof rule.mult === 'function' ? rule.mult(c) : rule.mult;
            if (m != null && m !== 1) out.push(toMod(m));
        }
        return out;
    }

    function statusOk(rule, pk) {
        if (!rule.status) return true;
        return rule.status === 'poison' ? isPoisoned(pk) : isStatused(pk);
    }

    function sideOk(rule, isSpecial) {
        return rule.side === 'both' || (isSpecial ? rule.side === 'special' : rule.side === 'physical');
    }

    /** Apply an ability's Attack / Sp. Atk stat multiplier. */
    function attackStat(abKey, value, pokemon, isSpecial) {
        const rule = ATTACK_STAT[abKey];
        if (!rule || !sideOk(rule, isSpecial) || !statusOk(rule, pokemon)) return value;
        return Math.floor(value * rule.mult);
    }

    /** Apply an ability's Defense / Sp. Def stat multiplier. */
    function defenseStat(abKey, value, pokemon, isSpecial) {
        const rule = DEFENSE_STAT[abKey];
        if (!rule || !sideOk(rule, isSpecial) || !statusOk(rule, pokemon)) return value;
        return Math.floor(value * rule.mult);
    }

    /** Base-power modifiers (4096 fixed-point) from the attacker's ability and its side. */
    function basePowerMods(c) {
        return ruleMults(BASE_POWER[c.atkKey], c).concat(ruleMults(BASE_POWER_FROM_SIDE, c));
    }

    /** Final-damage modifiers from the target's ability (caller skips this when abilities are ignored). */
    function defenderFinalMods(c) {
        return ruleMults(DEFENDER_FINAL[c.defKey], c);
    }

    /** Final-damage modifiers from the attacker's ability. */
    function attackerFinalMods(c) {
        return ruleMults(ATTACKER_FINAL[c.atkKey], c);
    }

    /** True if the target's ability makes it immune to this move. */
    function isImmune(c) {
        if (IGNORES_TARGET_ABILITY.includes(c.atkKey)) return false;
        const test = IMMUNITIES[c.defKey];
        return !!(test && test(c));
    }

    /** 1.5x pinch boost for the attacker's type at low HP (1 when it does not apply). */
    function lowHpMult(abKey, moveType, hpPercent) {
        const rule = LOW_HP_BOOST[abKey];
        if (!rule || !(hpPercent <= LOW_HP_THRESHOLD_PERCENT) || rule.type !== moveType) return 1;
        return rule.mult;
    }

    /** Describe a move's flags once so rules can read c.isContact etc. */
    function describeMove(move) {
        const MI = BC.MoveIndex;
        return {
            moveKey: key(move && move.name),
            isContact: MI.isContact(move),
            isPunch: MI.isPunching(move),
            isBite: MI.isBiting(move),
            isSlice: MI.isSlicing(move),
            isPulse: MI.isPulse(move),
            isSound: MI.isSound(move),
            isWind: MI.isWind(move),
            isBallBomb: MI.isBallBomb(move),
        };
    }

    function adaptabilityStab(isOriginalType, teraState) {
        // teraState: 'none' | 'teraMatch'
        if (teraState === 'teraMatch') return isOriginalType ? ADAPTABILITY_STAB.teraOriginalType : ADAPTABILITY_STAB.teraNewType;
        return ADAPTABILITY_STAB.normal;
    }

    /* ------------------------------------------------------------------
     * FORMS - abilities that change the holder's stats / types in the calc.
     *   Stance Change (Aegislash)  attacking with a damaging move = Blade Forme; as a target = Shield Forme
     *                              unless the "Active" toggle (Blade) is on
     *   Zero to Hero (Palafin)     "Active" toggle = Hero Form
     *   Battle Bond (Greninja)     "Active" toggle = Ash-Greninja
     *   Forecast (Castform)        type follows the weather
     *   Mimicry                    type follows the terrain
     *   Special Order              "Active" toggle = +1 Sp. Atk (the data does not give the size; main-series style +1 assumed)
     *   Commander                  the Dondozo side flag `commanded` = Tatsugiri inside: +2 to every stat
     * Base stats are the new form's; the holder's IVs / EVs / nature / level are kept.
     * If the page already uses a separate form entry (name contains Blade, Shield, Hero or Ash) nothing is changed.
     * ------------------------------------------------------------------ */
    const FORMS = {
        stancechange: { species: /^Aegislash/, skip: /Blade|Shield/i, blade: { atk: 140, def: 50, spa: 140, spd: 50, spe: 60 }, shield: { atk: 50, def: 140, spa: 50, spd: 140, spe: 60 } },
        zerotohero:   { species: /^Palafin/, skip: /Hero/i, hero: { atk: 160, def: 97, spa: 106, spd: 87, spe: 100 } },
        battlebond:   { species: /^Greninja/, skip: /Ash/i, ash: { atk: 145, def: 67, spa: 153, spd: 71, spe: 132 } },
    };
    const WEATHER_TYPE = { Sun: 'Fire', 'Harsh Sun': 'Fire', Rain: 'Water', 'Heavy Rain': 'Water', Snow: 'Ice', Hail: 'Ice' };
    const TERRAIN_TYPE = { Electric: 'Electric', Grassy: 'Grass', Misty: 'Fairy', Psychic: 'Psychic' };
    const STAT_KEYS = ['atk', 'def', 'spa', 'spd', 'spe'];

    function withBaseStats(pk, base) {
        const champs = (typeof isChampionsEvMode === 'function') ? isChampionsEvMode() : true;
        const stats = Object.assign({}, pk.stats);
        STAT_KEYS.forEach(k => {
            if (typeof calculateStat === 'function') stats[k] = calculateStat(base[k], (pk.ivs || {})[k], (pk.evs || {})[k], pk.level || 50, pk.nature || 'Hardy', k, champs);
            else if (pk.baseStats && pk.baseStats[k]) stats[k] = Math.floor(pk.stats[k] * base[k] / pk.baseStats[k]);
        });
        return Object.assign({}, pk, { stats, baseStats: Object.assign({}, pk.baseStats, base) });
    }

    /** Returns the Pokemon as the calc should see it (a copy when a form / type rule applies, the same object otherwise). */
    function applyForms(pk, role, move, field) {
        if (!pk) return pk;
        const ab = key(pk.ability); let out = pk;
        const f = FORMS[ab];
        if (f && f.species.test(pk.name || '') && !(f.skip && f.skip.test(pk.name || ''))) {
            if (ab === 'stancechange') {
                const category = move && (move.category || (BC.MoveIndex.get(move.name) || {}).category);
                const blade = role === 'attacker' ? (category && category !== 'Status') : !!pk.abilityActive;
                out = withBaseStats(out, blade ? f.blade : f.shield);
            } else if (pk.abilityActive) out = withBaseStats(out, f.hero || f.ash);
        }
        if (ab === 'forecast' && /^Castform/.test(pk.name || '') && !pk.tera) {
            const t = WEATHER_TYPE[field && field.weather] || 'Normal'; out = Object.assign({}, out, { type1: t, type2: 'None', type3: 'None' });
        }
        if (ab === 'mimicry' && !pk.tera && field && TERRAIN_TYPE[field.terrain]) out = Object.assign({}, out, { type1: TERRAIN_TYPE[field.terrain], type2: 'None', type3: 'None' });
        const side = field && (pk.id === 1 ? field.side1 : field.side2);
        if (side && side.commanded && /^Dondozo/.test(pk.name || '')) out = Object.assign({}, out, { boosts: Object.assign({}, out.boosts, { atk: Math.min(6, (out.boosts.atk || 0) + 2), def: Math.min(6, (out.boosts.def || 0) + 2), spa: Math.min(6, (out.boosts.spa || 0) + 2), spd: Math.min(6, (out.boosts.spd || 0) + 2), spe: Math.min(6, (out.boosts.spe || 0) + 2) }) });
        if (ab === 'specialorder' && pk.abilityActive) out = Object.assign({}, out, { boosts: Object.assign({}, out.boosts, { spa: Math.min(6, (out.boosts.spa || 0) + 1) }) });
        return out;
    }

    BC.AbilityEffects = {
        key, toMod, applyForms,
        tables: {
            ATTACK_STAT, DEFENSE_STAT, BASE_POWER, BASE_POWER_FROM_SIDE, DEFENDER_FINAL, ATTACKER_FINAL,
            IMMUNITIES, LOW_HP_BOOST, NORMAL_TO_TYPE, FORCE_TYPE, FORMS,
        },
        constants: {
            IGNORES_TARGET_ABILITY, IGNORES_SCREENS, ADAPTABILITY_STAB, PARENTAL_BOND_SECOND_HIT,
            PROTECT_BYPASS_CONTACT, STAT_DROP_BLOCKERS, STAT_DROP_REVERSERS, LOW_HP_THRESHOLD_PERCENT,
            IGNORES_BURN_DROP,
        },
        ignoresTargetAbility: (atkKey) => IGNORES_TARGET_ABILITY.includes(atkKey),
        ignoresScreens: (atkKey) => IGNORES_SCREENS.includes(atkKey),
        ignoresBurnDrop: (atkKey) => IGNORES_BURN_DROP.includes(atkKey),
        /** Fraction of damage that gets through Protect for a contact move (0 = blocked). */
        protectBypass: (atkKey, isContact) => (isContact && PROTECT_BYPASS_CONTACT[atkKey]) || 0,
        attackStat, defenseStat, basePowerMods, defenderFinalMods, attackerFinalMods,
        isImmune, lowHpMult, describeMove, adaptabilityStab,
    };
})(typeof globalThis !== 'undefined' ? globalThis : this);
