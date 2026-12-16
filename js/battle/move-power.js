/**
 * Dynamic base power and move type resolution from moves.json metadata.
 */
(function (global) {
    const BC = global.BattleCalc = global.BattleCalc || {};
    const MoveIndex = BC.MoveIndex;

    const PLATE_TYPES = {
        flame: 'Fire', splash: 'Water', zap: 'Electric', meadow: 'Grass',
        icicle: 'Ice', fist: 'Fighting', toxic: 'Poison', earth: 'Ground',
        sky: 'Flying', psychic: 'Psychic', insect: 'Bug', stone: 'Rock',
        spooky: 'Ghost', draco: 'Dragon', dread: 'Dark', iron: 'Steel', pixie: 'Fairy'
    };

    function weatherFlags(field, attacker) {
        return {
            isSun: field.weather === 'Sun' || field.weather === 'Harsh Sun' || attacker.ability === 'Mega Sol' || attacker.ability === 'Desolate Land',
            isRain: field.weather === 'Rain' || field.weather === 'Heavy Rain' || attacker.ability === 'Primordial Sea',
            isSand: field.weather === 'Sand',
            isSnow: field.weather === 'Snow' || field.weather === 'Hail'
        };
    }

    function getEffectiveWeight(pokemon, field) {
        let weight = Math.max(0.1, Number(pokemon?.baseStats?.weight) || 10);
        const ability = (pokemon?.ability || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const itemsOn = pokemon?.itemEnabled !== false && !field?.magicRoom;
        const item = itemsOn ? (pokemon?.item || '').toLowerCase() : '';

        if (ability === 'heavymetal') weight *= 2;
        else if (ability === 'lightmetal') weight /= 2;
        if (item === 'float stone') weight /= 2;

        // In-game weight is stored in 0.1 kg increments and never drops below 0.1 kg.
        return Math.max(0.1, Math.floor(weight * 10) / 10);
    }

    function resolveMoveType(attacker, move, moveRecord, item, field) {
        let moveType = move.type;
        let basePower = move.basePower;
        let abilityBoost = 1.0;
        const dynamicType = moveRecord?.battle?.dynamicType || MoveIndex.getDynamicType(move.name);

        if (dynamicType === 'tera_blast' && attacker.tera) {
            if (attacker.teraType === 'Stellar') {
                moveType = 'Stellar';
                basePower = 100;
            } else {
                moveType = attacker.teraType;
            }
        }

        // Aura Wheel: Electric in Full Belly Mode, Dark in Hangry Mode (Hunger Switch "Active" = Hangry)
        if (dynamicType === 'aura_wheel') {
            moveType = (BC.AbilityEffects.key(attacker.ability) === 'hungerswitch' && attacker.abilityActive) ? 'Dark' : 'Electric';
        }

        if (dynamicType === 'weather_ball') {
            const w = weatherFlags(field || { weather: 'None' }, attacker);
            if (w.isSun) { moveType = 'Fire'; basePower = 100; }
            else if (w.isRain) { moveType = 'Water'; basePower = 100; }
            else if (w.isSand) { moveType = 'Rock'; basePower = 100; }
            else if (w.isSnow) { moveType = 'Ice'; basePower = 100; }
        }

        if (dynamicType === 'techno_blast' || dynamicType === 'multi_attack') {
            if (item.includes('shock') || item.includes('electric')) moveType = 'Electric';
            if (item.includes('burn') || item.includes('fire')) moveType = 'Fire';
            if (item.includes('chill') || item.includes('ice')) moveType = 'Ice';
            if (item.includes('douse') || item.includes('water')) moveType = 'Water';
        }

        if (dynamicType === 'judgment' && item.includes('plate')) {
            const pType = Object.keys(PLATE_TYPES).find(k => item.startsWith(k));
            if (pType) moveType = PLATE_TYPES[pType];
        }

        if (dynamicType === 'ivy_cudgel') {
            if (item === 'wellspring mask') moveType = 'Water';
            else if (item === 'hearthflame mask') moveType = 'Fire';
            else if (item === 'cornerstone mask') moveType = 'Rock';
        }

        if (moveType === 'Normal' || (moveType || '').toLowerCase() === 'normal') {
            // -ate abilities (Pixilate, Aerilate, ...): see NORMAL_TO_TYPE in ability-effects.js
            const ate = BC.AbilityEffects.tables.NORMAL_TO_TYPE[BC.AbilityEffects.key(attacker.ability)];
            if (ate) { moveType = ate.type; abilityBoost = ate.mult; }
        }

        // If the UI already shows the -ate result type (e.g. Fairy) but the catalog
        // move is Normal, still apply the 1.2× BP boost so damage matches Showdown.
        const catalogType = (moveRecord?.type || move.type || '').toLowerCase();
        if (abilityBoost === 1 && catalogType === 'normal') {
            const ate = BC.AbilityEffects.tables.NORMAL_TO_TYPE[BC.AbilityEffects.key(attacker.ability)];
            if (ate && (moveType === ate.type || (moveType || '').toLowerCase() === ate.type.toLowerCase())) {
                moveType = ate.type;
                abilityBoost = ate.mult;
            }
        }

        // Abilities that rewrite the type outright (Liquid Voice, Normalize): see FORCE_TYPE
        const forced = BC.AbilityEffects.tables.FORCE_TYPE[BC.AbilityEffects.key(attacker.ability)];
        if (forced && (!forced.when || forced.when({ isSound: MoveIndex.isSound(move.name) }))) {
            moveType = forced.type;
        }

        return { moveType, basePower, abilityBoost };
    }

    function resolveBasePower(attacker, defender, move, moveRecord, field) {
        let basePower = move.basePower;
        const variablePower = moveRecord?.battle?.variablePower || MoveIndex.getVariablePower(move.name);

        if (variablePower === 'status_user' && attacker.status !== 'Healthy') basePower = 140;
        if (variablePower === 'status_target' && defender.status !== 'Healthy') basePower = 130;

        if (variablePower === 'hp_ratio') {
            const moveKey = (move.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
            if (moveKey === 'hardpress') {
                // Hard Press: 100 x target HP fraction (1-100)
                const hpRatio = Math.max(0, Math.min(1, (defender.hpPercent ?? 100) / 100));
                basePower = Math.max(1, Math.floor(100 * hpRatio));
            } else if (moveKey === 'crushgrip' || moveKey === 'wringout') {
                const hpRatio = Math.max(0, Math.min(1, (defender.hpPercent ?? 100) / 100));
                basePower = Math.max(1, Math.floor(120 * hpRatio) + 1);
            } else {
                const hpRatio = Math.max(0, Math.min(1, (attacker.hpPercent ?? 100) / 100));
                basePower = Math.max(1, Math.floor(150 * hpRatio));
            }
        }

        if (variablePower === 'low_hp') {
            const hpRatio = attacker.hpPercent / 100;
            if (hpRatio <= 0.0417) basePower = 200;
            else if (hpRatio <= 0.1042) basePower = 150;
            else if (hpRatio <= 0.2083) basePower = 100;
            else if (hpRatio <= 0.3542) basePower = 80;
            else if (hpRatio <= 0.6875) basePower = 40;
            else basePower = 20;
        }

        if (variablePower === 'weight_ratio') {
            const atkWeight = getEffectiveWeight(attacker, field);
            const defWeight = getEffectiveWeight(defender, field);
            const ratio = atkWeight / defWeight;
            if (ratio >= 5) basePower = 120;
            else if (ratio >= 4) basePower = 100;
            else if (ratio >= 3) basePower = 80;
            else if (ratio >= 2) basePower = 60;
            else basePower = 40;
        }

        if (variablePower === 'defender_weight') {
            const defWeight = getEffectiveWeight(defender, field);
            if (defWeight > 200.0) basePower = 120;
            else if (defWeight > 100.0) basePower = 100;
            else if (defWeight > 50.0) basePower = 80;
            else if (defWeight > 25.0) basePower = 60;
            else if (defWeight > 10.0) basePower = 40;
            else basePower = 20;
        }

        if (variablePower === 'speed_ratio_def') {
            const userSpeed = BC.getEffectiveSpeed(attacker, field);
            const targetSpeed = BC.getEffectiveSpeed(defender, field);
            basePower = userSpeed <= 0
                ? 1
                : Math.min(150, Math.floor((25 * targetSpeed) / userSpeed) + 1);
        }

        if (variablePower === 'speed_ratio') {
            const userSpeed = BC.getEffectiveSpeed(attacker, field);
            const targetSpeed = BC.getEffectiveSpeed(defender, field);
            if (targetSpeed <= 0) basePower = 40;
            else if (userSpeed >= targetSpeed * 4) basePower = 150;
            else if (userSpeed >= targetSpeed * 3) basePower = 120;
            else if (userSpeed >= targetSpeed * 2) basePower = 80;
            else if (userSpeed >= targetSpeed) basePower = 60;
            else basePower = 40;
        }

        if (variablePower === 'positive_boosts') {
            let positiveBoosts = 0;
            for (const k in attacker.boosts) {
                if (attacker.boosts[k] > 0) positiveBoosts += attacker.boosts[k];
            }
            basePower = 20 + (20 * positiveBoosts);
        }

        // Last Respects: 50 × (1 + fainted allies on user's side)
        const moveKey = (move.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (variablePower === 'fallen_allies' || moveKey === 'lastrespects') {
            const fallen = Math.max(0, Math.min(100, parseInt(attacker.alliesFainted, 10) || 0));
            basePower = 50 * (1 + fallen);
        }

        // Rage Fist: 50 × (1 + times the user has been hit), max 350 (6 hits)
        if (variablePower === 'times_hit' || moveKey === 'ragefist') {
            const hits = Math.max(0, Math.min(6, parseInt(attacker.timesHit, 10) || 0));
            basePower = 50 * (1 + hits);
        }

        // Every Round after the first one used on the field that turn doubles in power.
        if (variablePower === 'round' || moveKey === 'round') {
            basePower = move.roundBoosted ? 120 : 60;
        }

        // Knock Off: 1.5× if target holds an item (and item effects are active)
        if (variablePower === 'knock_off' || moveKey === 'knockoff') {
            const defItem = (defender.item || '').toLowerCase();
            const defItemsOn = defender.itemEnabled !== false && !(field && field.magicRoom);
            if (defItemsOn && defItem && defItem !== 'none') basePower = Math.floor(basePower * 1.5);
        }

        // Acrobatics: 2× without a held item (or while item effects disabled / Magic Room)
        if (variablePower === 'acrobatics' || moveKey === 'acrobatics') {
            const atkItem = (attacker.item || '').toLowerCase();
            const atkItemsOn = attacker.itemEnabled !== false && !(field && field.magicRoom);
            if (!atkItemsOn || !atkItem || atkItem === 'none') basePower *= 2;
        }

        // Expanding Force: 1.5× BP on Psychic Terrain (spread handled separately when grounded)
        if (variablePower === 'expanding_force' || moveKey === 'expandingforce') {
            if ((field?.terrain || '') === 'Psychic' && BC.isGrounded?.(attacker, field) !== false) {
                basePower = Math.floor(basePower * 1.5);
            }
        }

        // Rising Voltage: 2× BP vs grounded target on Electric Terrain
        if (variablePower === 'rising_voltage' || moveKey === 'risingvoltage') {
            if ((field?.terrain || '') === 'Electric' && BC.isGrounded?.(defender, field)) {
                basePower *= 2;
            }
        }

        if (attacker.hpPercent <= 33.33) {
            const typeResolved = resolveMoveType(attacker, move, moveRecord, (attacker.item || '').toLowerCase(), field);
            const moveType = typeResolved.moveType;
            // Overgrow / Blaze / Torrent / Swarm: see LOW_HP_BOOST in ability-effects.js
            const pinch = BC.AbilityEffects.lowHpMult(BC.AbilityEffects.key(attacker.ability), moveType, attacker.hpPercent);
            if (pinch !== 1) basePower = Math.floor(basePower * pinch);
        }

        return basePower;
    }

    function applyTeraBpFloor(attacker, move, moveType, basePower) {
        if (attacker.tera && moveType === attacker.teraType && basePower < 60 && basePower > 0 && attacker.teraType !== 'Stellar') {
            const variablePower = MoveIndex.getVariablePower(move.name);
            if (!variablePower && !MoveIndex.isPriority(move.name) && !move.hits && !MoveIndex.getMultiHitInfo(move.name)) {
                return 60;
            }
        }
        return basePower;
    }

    BC.resolveMoveType = resolveMoveType;
    BC.resolveBasePower = resolveBasePower;
    BC.applyTeraBpFloor = applyTeraBpFloor;
    BC.weatherFlags = weatherFlags;
    BC.getEffectiveWeight = getEffectiveWeight;
})(typeof globalThis !== 'undefined' ? globalThis : this);
