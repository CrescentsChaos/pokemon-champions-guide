/**
 * Shared Team Analysis Logic — Champions Guide / VGC
 */

(function injectAnalysisStyles() {
    const sub = ['/builds/', '/teambuilder/', '/calc/', '/compare/', '/counter/', '/pokedex/', '/movedex/', '/abilitydex/', '/itemdex/'];
    const isSub = sub.some(d => window.location.pathname.toLowerCase().includes(d));
    const prefix = isSub ? '../' : '';
    if (!document.getElementById('analysis-css')) {
        const link = document.createElement('link');
        link.id = 'analysis-css';
        link.rel = 'stylesheet';
        link.href = prefix + 'css/analysis.css?v=4';
        document.head.appendChild(link);
    }
    if (!document.getElementById('team-report-css')) {
        const link = document.createElement('link');
        link.id = 'team-report-css';
        link.rel = 'stylesheet';
        link.href = prefix + 'css/team-report.css?v=1';
        document.head.appendChild(link);
    }
})();

function getAssetPrefix() {
    const sub = ['/builds/', '/teambuilder/', '/calc/', '/compare/', '/counter/', '/pokedex/', '/movedex/', '/abilitydex/', '/itemdex/'];
    return sub.some(d => window.location.pathname.toLowerCase().includes(d)) ? '../' : '';
}

function typeIconSrc(type) {
    return `${getAssetPrefix()}assets/type-icons/${(type || 'normal').toLowerCase()}_type.png`;
}

const TYPE_CHART = {
    'Normal': { 'Rock': 0.5, 'Ghost': 0, 'Steel': 0.5 },
    'Fire': { 'Fire': 0.5, 'Water': 0.5, 'Grass': 2, 'Ice': 2, 'Bug': 2, 'Rock': 0.5, 'Dragon': 0.5, 'Steel': 2 },
    'Water': { 'Fire': 2, 'Water': 0.5, 'Grass': 0.5, 'Ground': 2, 'Rock': 2, 'Dragon': 0.5 },
    'Electric': { 'Water': 2, 'Electric': 0.5, 'Grass': 0.5, 'Ground': 0, 'Flying': 2, 'Dragon': 0.5 },
    'Grass': { 'Fire': 0.5, 'Water': 2, 'Grass': 0.5, 'Poison': 0.5, 'Ground': 2, 'Flying': 0.5, 'Bug': 0.5, 'Rock': 2, 'Dragon': 0.5, 'Steel': 0.5 },
    'Ice': { 'Fire': 0.5, 'Water': 0.5, 'Grass': 2, 'Ice': 0.5, 'Ground': 2, 'Flying': 2, 'Dragon': 2, 'Steel': 0.5 },
    'Fighting': { 'Normal': 2, 'Ice': 2, 'Poison': 0.5, 'Flying': 0.5, 'Psychic': 0.5, 'Bug': 0.5, 'Rock': 2, 'Ghost': 0, 'Dark': 2, 'Steel': 2, 'Fairy': 0.5 },
    'Poison': { 'Grass': 2, 'Poison': 0.5, 'Ground': 0.5, 'Rock': 0.5, 'Ghost': 0.5, 'Steel': 0, 'Fairy': 2 },
    'Ground': { 'Fire': 2, 'Water': 1, 'Electric': 2, 'Grass': 0.5, 'Ice': 1, 'Poison': 2, 'Flying': 0, 'Bug': 0.5, 'Rock': 2, 'Steel': 2 },
    'Flying': { 'Electric': 0.5, 'Grass': 2, 'Fighting': 2, 'Bug': 2, 'Rock': 0.5, 'Steel': 0.5 },
    'Psychic': { 'Fighting': 2, 'Poison': 2, 'Psychic': 0.5, 'Dark': 0, 'Steel': 0.5 },
    'Bug': { 'Fire': 0.5, 'Grass': 2, 'Fighting': 0.5, 'Poison': 0.5, 'Flying': 0.5, 'Psychic': 2, 'Ghost': 0.5, 'Dark': 2, 'Steel': 0.5, 'Fairy': 0.5 },
    'Rock': { 'Fire': 2, 'Ice': 2, 'Fighting': 0.5, 'Ground': 0.5, 'Flying': 2, 'Bug': 2, 'Steel': 0.5 },
    'Ghost': { 'Normal': 0, 'Psychic': 2, 'Ghost': 2, 'Dark': 0.5 },
    'Dragon': { 'Dragon': 2, 'Steel': 0.5, 'Fairy': 0 },
    'Dark': { 'Fighting': 0.5, 'Psychic': 2, 'Ghost': 2, 'Dark': 0.5, 'Fairy': 0.5 },
    'Steel': { 'Fire': 0.5, 'Water': 0.5, 'Electric': 0.5, 'Ice': 2, 'Rock': 2, 'Steel': 0.5, 'Fairy': 2 },
    'Fairy': { 'Fire': 0.5, 'Fighting': 2, 'Poison': 0.5, 'Dragon': 2, 'Dark': 2, 'Steel': 0.5 },
    'Stellar': { 'Stellar': 2 }
};

const roleDescriptions = {
    'Physical Sweeper': 'Fast, high physical damage output designed to clean up late-game.',
    'Special Sweeper': 'Fast, high special damage output designed to clean up late-game.',
    'Wallbreaker': 'Extreme damage output meant to break through defensive cores.',
    'Setup Sweeper': 'Uses stat-boosting moves before sweeping the opposing team.',
    'Revenge Killer': 'Extremely fast (often Choice Scarf) to outspeed and KO weakened threats.',
    'Trick Room Abuser': 'Slow and powerful; thrives when Trick Room is active.',
    'Physical Wall': 'High HP and Defense to absorb physical attacks.',
    'Special Wall': 'High HP and Sp. Defense to absorb special attacks.',
    'Generalist': 'Balanced stats with no single extreme specialization.',
    'Pivot': 'Uses U-turn, Volt Switch, etc., to safely bring in teammates.',
    'Hazard Setter': 'Deploys Stealth Rock, Spikes, or Sticky Web to wear down foes.',
    'Hazard Control': 'Removes field hazards using Rapid Spin or Defog.',
    'Cleric/Healer': 'Provides team support via Wish, Aromatherapy, or Heal Bell.',
    'Screener': 'Sets Reflect and Light Screen to halve incoming damage.',
    'Disruptor': 'Spreads status conditions (Burn, Paralysis, Sleep) to cripple foes.',
    'Phazer/Hazer': 'Forces switches or removes stat boosts to stop sweeps.',
    'Weather Setter': 'Automatically or manually establishes weather conditions.',
    'Weather Abuser': 'Gains massive benefits (Speed, Power) in specific weather.',
    'Contrary Abuser': 'Turns self-inflicted or allied stat drops into boosts with Contrary.',
    'Terrain Setter': 'Automatically or manually establishes terrain conditions.',
    'Terrain Abuser': 'Gains massive benefits in specific terrain.',
    'Damage Amplification': 'Boosts ally damage via Helping Hand or specific abilities.',
    'Fake Out Pressure': 'Provides free turns and chip damage using Fake Out.',
    'Priority Denial': 'Blocks priority moves to protect fast frail teammates.',
    'Redirection': 'Draws attacks away from allies using Follow Me or Rage Powder.',
    'Damage Mitigation': 'Lowers enemy damage output via Intimidate, Parting Shot, or screens.',
    'Trick Room Setter': 'Reliably sets Trick Room to reverse turn order.',
    'Speed Control': 'Alters speed dynamics using Tailwind, Icy Wind, or Electroweb.',
    'Restricted Legendary': 'Extremely high Base Stat Total (670+), defining the metagame.'
};

function capitalize(s) { return s.charAt(0).toUpperCase() + s.slice(1).toLowerCase(); }

function getEffectiveness(attackType, defenseTypes) {
    let mult = 1;
    defenseTypes.forEach(t => {
        if (!t) return;
        const chart = TYPE_CHART[capitalize(attackType)];
        if (chart && chart[capitalize(t)] !== undefined) {
            mult *= chart[capitalize(t)];
        }
    });
    return mult;
}

function getWeaknesses(types) {
    if (!types || types.length === 0) return [];
    const result = [];
    Object.keys(TYPE_CHART).forEach(atkType => {
        const eff = getEffectiveness(atkType, types);
        if (eff > 1) result.push(atkType.toLowerCase());
    });
    return result;
}

function normalizeMoveKey(name) {
    return (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function getMonDb(p) {
    if (typeof allPokemon === 'undefined' || !p?.species) return null;
    if (typeof getEffectivePokemonData === 'function') {
        return getEffectivePokemonData(p, allPokemon) || null;
    }
    const key = normalizeSpeciesKey(p.species);
    return allPokemon.find(x => normalizeSpeciesKey(x.Name) === key) || null;
}

function getMonSpeed(p, db, format = 'Singles') {
    if (!db) return null;
    if (typeof buildCalcStateFromSlot === 'function' && typeof getEffectiveSpeed === 'function' && typeof getDefaultField === 'function') {
        const movesDb = (typeof allMoves !== 'undefined') ? allMoves : [];
        const state = buildCalcStateFromSlot(p, 1, db, movesDb);
        return getEffectiveSpeed(state, getDefaultField(format));
    }
    if (typeof calculateStat === 'function') {
        return calculateStat(db.Speed || 0, p.ivs?.spe, p.evs?.spe, p.level, p.nature, 'spe');
    }
    return parseInt(db.Speed, 10) || 0;
}

function checkSlotChampionsEligible(p) {
    const db = getMonDb(p);
    const reasons = [];
    if (!db) {
        reasons.push('Species not in dataset');
        return { eligible: false, reasons };
    }
    if (db.inChampions !== true) reasons.push('Pokémon not Champions-eligible');

    const itemName = (p.item || '').trim();
    if (itemName && itemName.toLowerCase() !== 'none' && typeof allItems !== 'undefined') {
        const itemKey = normalizeMoveKey(itemName);
        const itemData = allItems.find(i => normalizeMoveKey(i.name || i.Name) === itemKey);
        if (!itemData || itemData.inChampions !== true) reasons.push(`Item: ${itemName}`);
    }

    const allowedMoves = new Set((db.Moves || []).map(m => normalizeMoveKey(m)));
    (p.moves || []).filter(Boolean).forEach(m => {
        if (!allowedMoves.has(normalizeMoveKey(m))) reasons.push(`Move: ${m}`);
    });

    return { eligible: reasons.length === 0, reasons };
}

function escapeAnalysisHtml(value) {
    return (value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatAnalysisSpecies(name) {
    return typeof MegaSprites !== 'undefined' && MegaSprites.formatPokemonName
        ? MegaSprites.formatPokemonName(name)
        : String(name || '');
}

function scoreLeadFitness(mon, monRoles, ctx, format) {
    const moves = (mon.moves || []).map(m => normalizeMoveKey(m));
    const speed = getMonSpeed(mon, getMonDb(mon), ctx.format) || 0;
    let score = 0;

    if (monRoles.includes('Fake Out Pressure') || moves.includes('fakeout')) score += 42;
    if (monRoles.includes('Redirection') || moves.includes('followme') || moves.includes('ragepowder')) score += 38;
    if (monRoles.includes('Trick Room Setter') || moves.includes('trickroom')) score += ctx.utils?.tr ? 48 : 12;
    if (monRoles.includes('Speed Control') || moves.includes('tailwind')) score += 36;
    if (monRoles.includes('Hazard Setter') && format === 'Singles') score += 34;
    if (moves.includes('protect')) score += 10;
    if (monRoles.includes('Disruptor')) score += 18;
    if (speed >= 110) score += 14;
    else if (speed >= 85) score += 8;

    if (monRoles.includes('Setup Sweeper')) score -= 28;
    if (monRoles.includes('Restricted Legendary') && !monRoles.includes('Redirection') && !monRoles.includes('Fake Out Pressure')) score -= 18;
    if (monRoles.includes('Trick Room Abuser') && !monRoles.includes('Trick Room Setter')) score -= 22;
    if (monRoles.includes('Revenge Killer')) score -= 15;
    if (speed < 50 && !ctx.utils?.tr && format === 'Doubles') score -= 12;

    if (format === 'Singles') {
        if (monRoles.includes('Physical Sweeper') || monRoles.includes('Special Sweeper')) score += 12;
        if (monRoles.includes('Wallbreaker')) score += 8;
    }

    return score;
}

function explainLeadReason(mon, monRoles, ctx, format) {
    const moves = (mon.moves || []).map(m => normalizeMoveKey(m));
    if (moves.includes('fakeout')) return 'Fake Out disrupts the fastest threat Turn 1.';
    if (moves.includes('followme') || moves.includes('ragepowder')) return 'Redirects attacks so your partner attacks freely.';
    if (moves.includes('trickroom')) return 'Sets Trick Room to flip speed matchups.';
    if (moves.includes('tailwind')) return 'Tailwind doubles team speed for four turns.';
    if (monRoles.includes('Hazard Setter')) return 'Strong singles opener — lays hazards before pivoting.';
    if (monRoles.includes('Physical Sweeper') || monRoles.includes('Special Sweeper')) return 'Offensive ace — apply immediate pressure.';
    if (monRoles.includes('Setup Sweeper')) return 'Late-game sweeper — keep in back until supports set up.';
    if (monRoles.includes('Physical Wall') || monRoles.includes('Special Wall')) return 'Defensive pivot — safe switch-in after scouting.';
    return format === 'Doubles' ? 'Flexible lead based on matchup.' : 'Predicted lead based on role and speed.';
}

function predictLineup(activeMons, roles, format, ctx) {
    if (!activeMons.length) {
        return { leadIndices: [], backIndices: [], leads: [], backMons: [], leadReasons: [] };
    }

    const scores = activeMons.map((mon, i) => ({
        i,
        species: mon.species,
        score: scoreLeadFitness(mon, roles[i] || [], ctx, format)
    }));

    if (format === 'Doubles' && activeMons.length >= 2) {
        scores.sort((a, b) => b.score - a.score);
        const leadIndices = [scores[0].i];
        const second = scores.find(s => s.i !== leadIndices[0]) || scores[1];
        if (second) leadIndices.push(second.i);
        const backIndices = activeMons.map((_, idx) => idx).filter(idx => !leadIndices.includes(idx));
        return {
            leadIndices,
            backIndices,
            leads: leadIndices.map(i => activeMons[i]),
            backMons: backIndices.map(i => activeMons[i]),
            leadReasons: leadIndices.map(i => explainLeadReason(activeMons[i], roles[i] || [], ctx, format))
        };
    }

    scores.sort((a, b) => b.score - a.score);
    const leadIdx = scores[0].i;
    const backIndices = activeMons.map((_, i) => i).filter(i => i !== leadIdx);
    return {
        leadIndices: [leadIdx],
        backIndices,
        leads: [activeMons[leadIdx]],
        backMons: backIndices.map(i => activeMons[i]),
        leadReasons: [explainLeadReason(activeMons[leadIdx], roles[leadIdx] || [], ctx, format)]
    };
}

function buildTeamContext(activeMons, format, coverage, weaknesses, resistances, roles) {
    const moves = activeMons.flatMap(p => (p.moves || []).map(m => normalizeMoveKey(m)));
    const hasMove = (list) => list.some(m => moves.includes(m));
    const speciesList = activeMons.map(p => normalizeSpeciesKey(p.species));
    const abilities = activeMons.map(p => {
        const db = getMonDb(p);
        const dbAbilities = typeof getPokemonAbilities === 'function' ? getPokemonAbilities(db) : [];
        const isBattleForm = (db?.Name || '').toLowerCase().includes('-mega');
        const activeAbility = isBattleForm ? dbAbilities[0] : (p.ability || dbAbilities[0] || '');
        return (activeAbility || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    });
    const flatRoles = roles.flat();
    const activeTypes = new Set(activeMons.flatMap(p => {
        const db = getMonDb(p);
        return [db?.Type_1, db?.Type_2].filter(Boolean);
    }));
    const teraTypes = activeMons.map(p => (p.tera || 'Normal').toLowerCase());
    const items = activeMons.map(p => (p.item || '').toLowerCase().replace(/[^a-z0-9]/g, '')).filter(i => i && i !== 'none');
    const duplicateItems = [...new Set(items.filter((item, idx) => items.indexOf(item) !== idx))];
    const restrictedCount = activeMons.filter((p, i) => {
        const db = getMonDb(p);
        const bst = parseInt(db?.Total_Stats, 10) || 0;
        return bst >= 670 || (roles[i] || []).includes('Restricted Legendary');
    }).length;
    const championsChecks = activeMons.map(p => checkSlotChampionsEligible(p));
    const championsEligible = championsChecks.filter(c => c.eligible).length;
    const speeds = activeMons.map(p => getMonSpeed(p, getMonDb(p), format)).filter(s => s != null);
    const speedTiers = { fast: 0, mid: 0, slow: 0, trAbuser: 0 };
    activeMons.forEach((p, i) => {
        const speed = getMonSpeed(p, getMonDb(p), format);
        const monRoles = roles[i] || [];
        if (monRoles.includes('Trick Room Abuser') || (speed != null && speed < 55)) speedTiers.trAbuser++;
        else if (speed != null && speed >= 100) speedTiers.fast++;
        else if (speed != null && speed >= 55) speedTiers.mid++;
        else speedTiers.slow++;
    });

    const spreadMoveKeys = ['earthquake', 'heatwave', 'rockslide', 'dazzlinggleam', 'makeitrain', 'bleakwindstorm', 'expandingforce', 'hypervoice', 'snarl', 'muddywater', 'surf', 'discharge', 'bulldoze', 'electroweb', 'breakingswipe', 'precipiceblades', 'originpulse', 'glaciate', 'dragonenergy', 'hypervoice'];

    let physicalMoveCount = 0;
    let specialMoveCount = 0;
    activeMons.forEach(p => {
        (p.moves || []).filter(Boolean).forEach(m => {
            const key = normalizeMoveKey(m);
            const ref = (typeof movesMap !== 'undefined' && movesMap[key]) ? movesMap[key]
                : (typeof allMoves !== 'undefined' ? allMoves.find(x => normalizeMoveKey(x.name) === key) : null);
            if (!ref) return;
            const dc = (ref.damage_class || ref.category || '').toLowerCase();
            if (dc === 'physical') physicalMoveCount++;
            else if (dc === 'special') specialMoveCount++;
        });
    });

    const ctxBase = {
        coverage, weaknesses, resistances, format,
        flatRoles, moves, abilities, activeTypes, speciesList, teraTypes,
        items, duplicateItems, restrictedCount, championsEligible, championsChecks,
        speeds, speedTiers,
        teamSize: activeMons.length, physicalMoveCount, specialMoveCount,
        hasSpecies: (names) => names.some(n => speciesList.includes(normalizeSpeciesKey(n))),
        hasAbility: (list) => list.some(a => abilities.includes(a.toLowerCase().replace(/[^a-z0-9]/g, ''))),
        roleCount: (role) => flatRoles.filter(r => r === role).length,
        utils: null
    };

    const spreadMoveKeysRef = spreadMoveKeys;
    ctxBase.utils = {
        hazards: hasMove(['stealthrock', 'spikes', 'toxicspikes', 'stickyweb', 'ceaselessedge', 'stoneaxe']),
        removal: hasMove(['rapidspin', 'defog', 'mortalspin', 'tidypup', 'courtchange']),
        tailwind: hasMove(['tailwind']),
        tr: hasMove(['trickroom']),
        fakeout: hasMove(['fakeout']),
        redirection: hasMove(['followme', 'ragepowder', 'allyswitch']),
        helpinghand: hasMove(['helpinghand']),
        protect: hasMove(['protect', 'detect', 'spikyshield', 'banefulbunker', 'kingsshield', 'silktrap', 'burningbulwark']),
        wideguard: hasMove(['wideguard']),
        quickguard: hasMove(['quickguard']),
        spread: hasMove(spreadMoveKeysRef),
        priority: hasMove(['extremespeed', 'suckerpunch', 'aquajet', 'machpunch', 'bulletpunch', 'iceshard', 'shadowsneak', 'vacuumwave', 'watershuriken', 'grassyglide', 'firstimpression', 'accelerock', 'thunderclap']),
        intimidate: abilities.includes('intimidate') || speciesList.includes('incineroar') || speciesList.includes('landorustherian'),
        drizzle: abilities.some(ability => ['drizzle', 'primordialsea'].includes(ability)) || hasMove(['raindance']),
        drought: abilities.some(ability => ['drought', 'desolateland', 'orichalcumpulse'].includes(ability)) || hasMove(['sunnyday']),
        snow: abilities.includes('snowwarning') || hasMove(['snowscape', 'chillyreception']),
        sand: abilities.includes('sandstream') || hasMove(['sandstorm']),
        psychicterrain: abilities.includes('psychicsurge') || hasMove(['psychicterrain']),
        grassyterrain: abilities.includes('grassysurge') || hasMove(['grassyterrain']),
        electricterrain: abilities.includes('electricsurge') || hasMove(['electricterrain']),
        expandingforce: hasMove(['expandingforce']),
        makeitrain: hasMove(['makeitrain']),
        partingshot: hasMove(['partingshot']),
        icywind: hasMove(['icywind', 'electroweb', 'bulldoze']),
        screens: hasMove(['reflect', 'lightscreen', 'auroraveil']),
        sleep: hasMove(['spore', 'sleeppowder', 'hypnosis', 'yawn', 'darkvoid']),
        ragepowder: hasMove(['ragepowder']),
        followme: hasMove(['followme'])
    };

    const lineup = predictLineup(activeMons, roles, format, ctxBase);
    return {
        ...ctxBase,
        leadMons: lineup.leads,
        backMons: lineup.backMons,
        leadIndices: lineup.leadIndices,
        backIndices: lineup.backIndices,
        leadReasons: lineup.leadReasons
    };
}

function detectRole(p, dbList) {
    const allRoles = new Set();
    const dbs = Array.isArray(dbList) ? dbList : [dbList];

    dbs.forEach(db => {
        if (!db || !db.Name) return;
        const stats = {
            hp: calculateStat(db.HP || 0, p.ivs.hp, p.evs.hp, p.level, p.nature, 'hp'),
            atk: calculateStat(db.Attack || 0, p.ivs.atk, p.evs.atk, p.level, p.nature, 'atk'),
            def: calculateStat(db.Defense || 0, p.ivs.def, p.evs.def, p.level, p.nature, 'def'),
            spa: calculateStat(db['Sp.Atk'] || 0, p.ivs.spa, p.evs.spa, p.level, p.nature, 'spa'),
            spd: calculateStat(db['Sp.Def'] || 0, p.ivs.spd, p.evs.spd, p.level, p.nature, 'spd'),
            spe: calculateStat(db.Speed || 0, p.ivs.spe, p.evs.spe, p.level, p.nature, 'spe')
        };

        const ability = (p.ability || '').toLowerCase();
        const item = (p.item || '').toLowerCase();
        const moves = p.moves.map(m => m.toLowerCase());
        const bst = db.Total_Stats || parseInt(db.Total_Stats) || 0;

        const hasMove = (list) => list.some(m => moves.includes(m));

        const dbAbilities = getPokemonAbilities(db);
        const activeAbility = (db.Name.toLowerCase().includes('-mega')) ? (dbAbilities[0] || 'None') : (p.ability || dbAbilities[0] || 'None');
        const ab = activeAbility.toLowerCase();

        if (ab === 'huge power' || ab === 'pure power') stats.atk *= 2;
        if (item === 'choice band') stats.atk *= 1.5;
        if (item === 'choice specs') stats.spa *= 1.5;
        if (item === 'choice scarf') stats.spe *= 1.5;
        if (item === 'life orb' || ['sheer force', 'adaptability'].includes(ab)) { stats.atk *= 1.3; stats.spa *= 1.3; }
        if (['flame orb', 'toxic orb'].includes(item) && ['guts', 'toxic boost'].includes(ab)) stats.atk *= (ab === 'toxic boost' ? 2 : 1.5);
        if (['flame orb'].includes(item) && ['flare boost'].includes(ab)) stats.spa *= 1.5;
        if (stats.atk > 150 && stats.spe > 130) allRoles.add('Physical Sweeper');
        if (stats.spa > 150 && stats.spe > 130) allRoles.add('Special Sweeper');
        if (stats.atk > 180 || stats.spa > 180) allRoles.add('Wallbreaker');
        if ((stats.atk > 140 || stats.spa > 140) && stats.spe < 60) allRoles.add('Trick Room Abuser');
        if (item === 'choice scarf' || stats.spe > 150) allRoles.add('Revenge Killer');
        if (stats.hp > 180 && stats.def > 130) allRoles.add('Physical Wall');
        if (stats.hp > 180 && stats.spd > 130) allRoles.add('Special Wall');
        if (hasMove(['fake out'])) allRoles.add('Fake Out Pressure');
        if (hasMove(['helping hand', 'decorate', "coaching"]) || ['commander', 'sword of ruin', "beads of ruin", "vessel of ruin"].includes(ab)) allRoles.add('Damage Amplification');
        if (['armor tail', 'queenly majesty', 'psychic surge'].includes(ab)) allRoles.add('Priority Denial');
        if (hasMove(['follow me', 'rage powder', 'ally switch'])) allRoles.add('Redirection');
        if (hasMove(['parting shot', 'memento', 'light screen', 'reflect', 'aurora veil', 'snarl', 'breaking swipe', 'struggle bug']) || ['intimidate', 'vessel of ruin'].includes(ab)) allRoles.add('Damage Mitigation');
        if (hasMove(['trick room'])) allRoles.add('Trick Room Setter');
        if (hasMove(['tailwind', 'icy wind', 'electroweb', 'string shot', 'toxic thread', 'bulldoze', 'glaciate', 'low sweep', 'nuzzle', 'glare', 'thunder wave', 'scary face', 'cotton spore'])) allRoles.add('Speed Control');
        if (hasMove(['u-turn', 'volt switch', 'parting shot', 'flip turn', "teleport", 'shed tail', 'baton pass', 'chilly reception'])) allRoles.add('Pivot');
        if (hasMove(['reflect', 'light screen', 'aurora veil', 'safeguard'])) allRoles.add('Screener');
        if (hasMove(['stealth rock', 'spikes', 'toxic spikes', 'sticky web', 'ceaseless edge', 'stone axe']) || ['toxic debris'].includes(ab)) allRoles.add('Hazard Setter');
        if (hasMove(['rapid spin', 'defog', 'mortal spin', 'court change', 'tidy up']) || ['magic bounce'].includes(ab)) allRoles.add('Hazard Control');
        if (hasMove(['swords dance', 'calm mind', 'nasty plot', 'dragon dance', 'quiver dance', 'bulk up', 'iron defense', 'focus energy', 'shell smash'])) allRoles.add('Setup Sweeper');
        if (hasMove(['will-o-wisp', 'thunder wave', 'spore', 'toxic', 'yawn', 'sleep powder']) || ['spicy spray'].includes(ab)) allRoles.add('Disruptor');
        if (hasMove(['wish', 'heal bell', 'aromatherapy', 'life dew', 'pollen puff', 'heal pulse', 'floral healing'])) allRoles.add('Cleric/Healer');
        if (hasMove(['roar', 'whirlwind', 'dragon tail', 'circle throw', 'haze', 'clear smog'])) allRoles.add('Phazer/Hazer');
        if (['drought', 'drizzle', 'sand stream', 'snow warning', 'sand spit', 'orichalcum pulse', 'desolate land', 'primordial sea'].includes(ab) || hasMove(['sunny day', 'rain dance', 'sandstorm', 'hail', 'snowscape', 'chilly reception'])) allRoles.add('Weather Setter');
        if (['psychic surge', 'grassy surge', 'misty surge', 'electric surge', 'hadron engine'].includes(ab) || hasMove(['psychic terrain', 'grassy terrain', 'misty terrain', 'electric terrain'])) allRoles.add('Terrain Setter');
        if (['solar power', 'sand rush', 'slush rush', 'swift swim', 'chlorophyll', 'snow cloak', 'sand veil', 'protosynthesis'].includes(ab) || hasMove(['weather ball', 'hydro steam', 'solar beam', 'solar blade', 'electro shot'])) allRoles.add('Weather Abuser');
        if (ab === 'contrary' && hasMove(['leaf storm', 'overheat', 'draco meteor', 'superpower', 'close combat', 'v-create', 'make it rain', 'fleur cannon', 'psycho boost', 'armor cannon', 'headlong rush', 'hammer arm', 'spin out'])) allRoles.add('Contrary Abuser');
        if (['quark drive', 'surge surfer'].includes(ab) || hasMove(['expanding force', 'terrain pulse', 'rising voltage', 'grassy glide']) || ['psychic seed', 'electric seed', 'grassy seed', 'misty seed'].includes(item)) allRoles.add('Terrain Abuser');
        if (bst >= 670) allRoles.add('Restricted Legendary');
    });

    const result = Array.from(allRoles);
    return result.length > 0 ? result : ['Generalist'];
}

function linkMon(name) {
    const label = typeof MegaSprites !== 'undefined' && MegaSprites.formatPokemonName
        ? MegaSprites.formatPokemonName(name)
        : (name || 'Pokémon');
    return `<span class="build-prose-link">${escapeAnalysisHtml(label)}</span>`;
}

function clearAnalysisUI(message = 'Add Pokemon to see analysis.') {
    if (typeof TeamReport !== 'undefined') TeamReport.clear(message);
    const prosePanel = document.getElementById('build-prose-panel');
    if (prosePanel) prosePanel.style.display = 'none';
}

function renderBuildProseAnalysis(mainMon, activeMons, format, ctx, roles) {
    if (typeof BuildNarrative !== 'undefined' && BuildNarrative.renderFullAnalysis) {
        BuildNarrative.renderFullAnalysis(mainMon, activeMons, format, ctx, roles, {
            buildId: typeof window !== 'undefined' ? window._currentMainBuildId : null
        });
        window._lastProseRoles = roles;
    }
}

function renderAnalysis(coverage, weaknesses, resistances, roles, activeMons, format = 'Singles') {
    if (typeof TeamReport !== 'undefined') TeamReport.render(activeMons, format);
    window._lastProseMainMon = activeMons[0];
    window._lastProseActiveMons = activeMons;

    // The Builds page also shows set-level notes for the main build.
    const panel = document.getElementById('build-prose-panel');
    if (panel && panel.dataset.analysisMode === 'build') {
        const ctx = buildTeamContext(activeMons, format, coverage, weaknesses, resistances, roles);
        renderBuildProseAnalysis(activeMons[0], activeMons, format, ctx, roles);
    } else if (panel) {
        panel.style.display = 'none';
    }
}

function sharedAnalyzeTeam(activeMons, format = 'Singles') {
    if (!activeMons || activeMons.length === 0) {
        clearAnalysisUI();
        return;
    }

    const weaknesses = {};
    const resistances = {};
    const coverage = {};
    const roles = [];

    const types = Object.keys(TYPE_CHART);
    types.forEach(t => { weaknesses[t] = 0; resistances[t] = 0; coverage[t] = 0; });

    activeMons.forEach((p) => {
        // Find effective DB
        let dbEffective = null;
        if (typeof getEffectivePokemonData !== 'undefined' && typeof allPokemon !== 'undefined') {
            dbEffective = getEffectivePokemonData(p, allPokemon) || {};
        }

        const pTypes = [dbEffective?.Type_1, dbEffective?.Type_2].filter(x => x);

        // Offensive Coverage
        const moveTypes = (p.moves || []).filter(m => m).map(m => resolveMoveType(m, p)).filter(t => t);

        types.forEach(defType => {
            if (moveTypes.some(mt => getEffectiveness(mt, [defType]) > 1)) {
                coverage[defType]++;
            }
        });

        // Defensive Analysis
        types.forEach(atkType => {
            const eff = getEffectiveness(atkType, pTypes);
            if (eff > 2) weaknesses[atkType] += 2;
            else if (eff > 1) weaknesses[atkType]++;

            if (eff === 0) resistances[atkType] += 2;
            else if (eff < 1) resistances[atkType]++;
        });

        // Roles
        roles.push(detectRole(p, dbEffective));
    });

    renderAnalysis(coverage, weaknesses, resistances, roles, activeMons, format);

    // Trigger meta threat analysis asynchronously
    analyzeMetaThreats(activeMons, format);
}


function formatEvLine(evs) {
    const labels = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };
    const parts = Object.entries(evs || {})
        .filter(([, v]) => v > 0)
        .map(([k, v]) => `${v} ${labels[k] || k}`);
    return parts.join(' / ') || 'No EVs listed';
}

function updateBuildProseMeta(threatResults, format) {
    if (typeof BuildNarrative !== 'undefined' && BuildNarrative.updateMetaSection) {
        BuildNarrative.updateMetaSection(threatResults, format, window._lastProseMainMon, window._lastProseActiveMons, window._lastProseRoles || []);
    }
}

function normalizeSpeciesKey(name) {
    return (name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Live ladder rankings (ChampionsAPI -> /api/rankings), cached so we only ask the API once per page
let _topPokemonsCache = null;
let _metaThreatRequestId = 0;

async function loadTopPokemonsForFormat(format) {
    if (!_topPokemonsCache && typeof globalThis !== 'undefined' && globalThis._topPokemonsCache) {
        _topPokemonsCache = globalThis._topPokemonsCache;
    }
    if (!_topPokemonsCache || !((_topPokemonsCache.Singles || []).length || (_topPokemonsCache.Doubles || []).length)) {
        try {
            _topPokemonsCache = await globalThis.ChampionsAPI.loadTopPokemons();
        } catch (e) {
            _topPokemonsCache = {};
        }
    }
    const base = _topPokemonsCache[format] || _topPokemonsCache['Singles'] || [];
    const buildsArr = (typeof allBuilds !== 'undefined') ? allBuilds : [];
    const fmt = (format || 'Singles').toLowerCase();
    const merged = [...base];
    buildsArr.forEach(b => {
        if ((b.format || 'Singles').toLowerCase() !== fmt) return;
        const name = b.pokemon;
        if (!name) return;
        if (!merged.some(m => normalizeSpeciesKey(m) === normalizeSpeciesKey(name))) {
            merged.push(name);
        }
    });
    return merged.slice(0, 28);
}

function findLatestBuildForSpecies(speciesName, format, buildsArr) {
    if (typeof findMetaBuildForSpecies === 'function') {
        return findMetaBuildForSpecies(speciesName, format, buildsArr);
    }
    const key = normalizeSpeciesKey(speciesName);
    const fmt = (format || 'Singles').toLowerCase();
    const matches = buildsArr.filter(b =>
        normalizeSpeciesKey(b.pokemon) === key &&
        (b.format || 'Singles').toLowerCase() === fmt
    );
    if (matches.length === 0) return null;
    const metaTagged = matches.filter(b => b && (b.isMeta === true || b.isMeta === 1 || b.isMeta === 'true'));
    const pool = metaTagged.length ? metaTagged : matches;
    return pool.reduce((best, cur) => {
        const bestId = parseInt(best.id, 10) || 0;
        const curId = parseInt(cur.id, 10) || 0;
        return curId > bestId ? cur : best;
    }, pool[0]);
}

function resolveMoveType(moveName, mon = null) {
    const clean = (moveName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!clean) return null;
    let moveRef = null;
    if (typeof movesMap !== 'undefined' && movesMap[clean]) moveRef = movesMap[clean];
    else if (typeof allMoves !== 'undefined') {
        moveRef = allMoves.find(x => (x.name || '').toLowerCase().replace(/[^a-z0-9]/g, '') === clean) || null;
    }
    if (!moveRef) return null;

    if (mon && typeof BattleCalc !== 'undefined' && typeof BattleCalc.resolveMoveType === 'function') {
        try {
            const resolved = BattleCalc.resolveMoveType(
                { ability: mon.ability || '', tera: !!mon.tera, teraType: mon.tera || null },
                { name: moveName, type: moveRef.type, basePower: moveRef.power || 0 },
                moveRef,
                (mon.item || '').toLowerCase(),
                { weather: 'None' }
            );
            if (resolved?.moveType) return resolved.moveType;
        } catch (e) { /* keep base type */ }
    }
    return moveRef.type || null;
}

function buildTeamMatchupData(activeMons, format = 'Singles') {
    const movesDb = (typeof allMoves !== 'undefined') ? allMoves : [];
    const field = (typeof getDefaultField === 'function') ? getDefaultField(format) : null;
    const hasSpeed = typeof buildCalcStateFromSlot === 'function' && typeof getEffectiveSpeed === 'function';

    return activeMons.map(p => {
        let db = null;
        if (typeof getEffectivePokemonData !== 'undefined' && typeof allPokemon !== 'undefined') {
            db = getEffectivePokemonData(p, allPokemon);
        }
        const pTypes = [db?.Type_1, db?.Type_2].filter(x => x);
        const moveTypes = (p.moves || []).filter(m => m).map(m => resolveMoveType(m, p)).filter(t => t);
        let speed = null;
        if (hasSpeed && db && field) {
            const state = buildCalcStateFromSlot(p, 1, db, movesDb);
            speed = getEffectiveSpeed(state, field);
        }
        return { species: p.species, types: pTypes, moveTypes, db, slot: p, speed };
    });
}

/**
 * Parse a Showdown paste string into a simplified Pokemon object.
 * Self-contained so analysis.js doesn't depend on page-specific parsePaste.
 */
function parseAnalysisBuild(text) {
    const lines = text.trim().split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const slot = {
        species: '', item: '', ability: '', level: 50, shiny: false,
        tera: 'Normal', evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
        ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
        nature: 'Serious', moves: [], nickname: '', gender: ''
    };
    if (lines.length === 0) return slot;

    const head = lines[0];
    const itemSplit = head.split('@');
    if (itemSplit[1]) slot.item = itemSplit[1].trim();
    const speciesPart = itemSplit[0].trim();
    slot.species = speciesPart.includes('(') ? speciesPart.split('(')[1].split(')')[0].trim() : speciesPart;

    lines.slice(1).forEach(l => {
        const line = l.trim();
        if (line.match(/^Ability\s*:/i)) slot.ability = line.split(':')[1].trim();
        else if (line.match(/^Level\s*:/i)) slot.level = parseInt(line.split(':')[1].trim());
        else if (line.match(/^Tera Type\s*:/i)) slot.tera = line.split(':')[1].trim();
        else if (line.match(/^EVs\s*:/i)) {
            line.split(':')[1].split('/').forEach(p => {
                const match = p.trim().match(/(\d+)\s*([a-zA-Z]+)/);
                if (match) {
                    let key = match[2].toLowerCase();
                    if (key === 'hp') key = 'hp';
                    else if (key === 'atk') key = 'atk';
                    else if (key === 'def') key = 'def';
                    else if (key === 'spa' || key === 'spatk' || key === 'satk') key = 'spa';
                    else if (key === 'spd' || key === 'spdef' || key === 'sdef') key = 'spd';
                    else if (key === 'spe' || key === 'speed') key = 'spe';
                    if (slot.evs[key] !== undefined) slot.evs[key] = parseInt(match[1]);
                }
            });
        } else if (line.match(/^IVs\s*:/i)) {
            line.split(':')[1].split('/').forEach(p => {
                const match = p.trim().match(/(\d+)\s*([a-zA-Z]+)/);
                if (match) {
                    let key = match[2].toLowerCase();
                    if (key === 'hp') key = 'hp';
                    else if (key === 'atk') key = 'atk';
                    else if (key === 'def') key = 'def';
                    else if (key === 'spa' || key === 'spatk' || key === 'satk') key = 'spa';
                    else if (key === 'spd' || key === 'spdef' || key === 'sdef') key = 'spd';
                    else if (key === 'spe' || key === 'speed') key = 'spe';
                    if (slot.ivs[key] !== undefined) slot.ivs[key] = parseInt(match[1]);
                }
            });
        } else if (line.toLowerCase().endsWith('nature')) {
            slot.nature = line.substring(0, line.length - 6).trim();
        } else if (line.startsWith('-')) {
            slot.moves.push(line.substring(1).trim());
        }
    });
    while (slot.moves.length < 4) slot.moves.push('');
    if (typeof coerceEvsForMode === 'function') {
        slot.evs = coerceEvsForMode(slot.evs, typeof isChampionsEvMode === 'function' ? isChampionsEvMode() : true);
    }
    return slot;
}

/**
 * Main meta threat analysis function.
 * Dynamically loads the live ladder rankings (ChampionsAPI), finds the latest build for each threat,
 * and renders matchup analysis against the player's team.
 */
async function analyzeMetaThreats(activeMons, format = 'Singles') {
    const requestId = ++_metaThreatRequestId;


    if (!activeMons || activeMons.length === 0) {
        return;
    }


    const topList = await loadTopPokemonsForFormat(format);
    if (requestId !== _metaThreatRequestId) return;

    if (topList.length === 0) {
        if (typeof TeamReport !== 'undefined') TeamReport.setThreats([]);
        return;
    }

    const buildsArr = (typeof allBuilds !== 'undefined') ? allBuilds : [];
    const teamData = buildTeamMatchupData(activeMons, format);
    const movesDb = (typeof allMoves !== 'undefined') ? allMoves : [];
    const hasDamageCalc = typeof buildCalcStateFromSlot === 'function'
        && typeof findBestDamage === 'function'
        && typeof getDefaultField === 'function';
    const calcField = hasDamageCalc ? getDefaultField(format) : null;
    const threatResults = [];

    for (let rank = 0; rank < topList.length; rank++) {
        const threatName = topList[rank];
        const threatNameClean = normalizeSpeciesKey(threatName);

        const isOnTeam = activeMons.some(p => normalizeSpeciesKey(p.species) === threatNameClean);
        if (isOnTeam) continue;

        const latestBuild = findLatestBuildForSpecies(threatName, format, buildsArr);

        let threatDb = null;
        if (typeof allPokemon !== 'undefined') {
            threatDb = allPokemon.find(x => normalizeSpeciesKey(x.Name) === threatNameClean);
        }

        if (!threatDb) continue;

        let threatParsed = latestBuild ? parseAnalysisBuild(latestBuild.build) : null;
        let threatDbEffective = threatDb;
        if (threatParsed && typeof getEffectivePokemonData !== 'undefined') {
            threatDbEffective = getEffectivePokemonData(threatParsed, allPokemon) || threatDb;
        }

        const threatTypes = [threatDbEffective.Type_1, threatDbEffective.Type_2].filter(x => x);

        let threatMoveTypes = [];
        let threatMoves = [];
        if (latestBuild && threatParsed) {
            threatMoves = threatParsed.moves.filter(m => m);
            threatMoveTypes = threatMoves.map(m => resolveMoveType(m, threatParsed)).filter(t => t);
        }

        // === OFFENSIVE: Can team hit this threat super-effectively? ===
        let teamCanHitSE = 0; // count of team members who can hit it SE
        let bestSEMult = 1;
        teamData.forEach(td => {
            let canHit = false;
            td.moveTypes.forEach(mt => {
                const eff = getEffectiveness(mt, threatTypes);
                if (eff > 1) { canHit = true; bestSEMult = Math.max(bestSEMult, eff); }
            });
            if (canHit) teamCanHitSE++;
        });

        // === DEFENSIVE: Can threat hit team members super-effectively? ===
        let threatCanHitSE = 0; // count of team members the threat hits SE
        let worstSEMult = 1;
        teamData.forEach(td => {
            let isHit = false;
            // Check by threat's move types (from build)
            threatMoveTypes.forEach(mt => {
                const eff = getEffectiveness(mt, td.types);
                if (eff > 1) { isHit = true; worstSEMult = Math.max(worstSEMult, eff); }
            });
            // Also check STAB types if no build moves data
            if (threatMoveTypes.length === 0) {
                threatTypes.forEach(tt => {
                    const eff = getEffectiveness(tt, td.types);
                    if (eff > 1) { isHit = true; worstSEMult = Math.max(worstSEMult, eff); }
                });
            }
            if (isHit) threatCanHitSE++;
        });

        // === IMMUNITIES: Can anyone wall this threat? ===
        let hasImmunity = false;
        teamData.forEach(td => {
            threatMoveTypes.forEach(mt => {
                if (getEffectiveness(mt, td.types) === 0) hasImmunity = true;
            });
            if (threatMoveTypes.length === 0) {
                threatTypes.forEach(tt => {
                    if (getEffectiveness(tt, td.types) === 0) hasImmunity = true;
                });
            }
        });

        // === DAMAGE CALC: Offensive checks & defensive pressure (full team) ===
        let offensiveChecks = [];
        let defensiveHits = [];
        let teammateCounters = [];
        let bestTeamAnswer = null;
        let worstThreatHit = null;
        let threatSpeed = null;
        let speedOutpacesCount = 0;
        let speedLosesToCount = 0;

        if (hasDamageCalc && threatParsed && movesDb.length > 0) {
            const threatDefender = buildCalcStateFromSlot(threatParsed, 2, threatDbEffective, movesDb);
            const threatAttacker = buildCalcStateFromSlot(threatParsed, 1, threatDbEffective, movesDb);
            threatSpeed = getEffectiveSpeed(threatAttacker, calcField);

            activeMons.forEach(mon => {
                let monDb = null;
                if (typeof getEffectivePokemonData !== 'undefined' && typeof allPokemon !== 'undefined') {
                    monDb = getEffectivePokemonData(mon, allPokemon);
                }
                if (!monDb) return;

                const teamAttacker = buildCalcStateFromSlot(mon, 1, monDb, movesDb);
                const teamDefender = buildCalcStateFromSlot(mon, 2, monDb, movesDb);
                const teamSpeed = getEffectiveSpeed(teamAttacker, calcField);
                const speedTier = compareSpeedTier(teamSpeed, threatSpeed);

                if (speedTier === 'faster') speedLosesToCount++;
                else if (speedTier === 'slower') speedOutpacesCount++;

                const bestOffense = findBestDamage(teamAttacker, threatDefender, calcField);
                if (bestOffense && parseFloat(bestOffense.maxPercent) > 0) {
                    const entry = {
                        species: mon.species,
                        move: bestOffense.move,
                        minPercent: bestOffense.minPercent,
                        maxPercent: bestOffense.maxPercent,
                        koLabel: bestOffense.koLabel,
                        teamSpeed,
                        threatSpeed,
                        speedTier,
                        outspeedsThreat: speedTier === 'faster',
                        underspeedsThreat: speedTier === 'slower'
                    };
                    offensiveChecks.push(entry);
                    if (!bestTeamAnswer || parseFloat(bestOffense.maxPercent) > parseFloat(bestTeamAnswer.maxPercent)) {
                        bestTeamAnswer = entry;
                    }
                }

                const bestDefense = findBestDamage(threatAttacker, teamDefender, calcField);
                if (bestDefense && parseFloat(bestDefense.maxPercent) > 0) {
                    const entry = {
                        species: mon.species,
                        move: bestDefense.move,
                        minPercent: bestDefense.minPercent,
                        maxPercent: bestDefense.maxPercent,
                        koLabel: bestDefense.koLabel,
                        teamSpeed,
                        threatSpeed,
                        speedTier,
                        threatOutspeeds: speedTier === 'slower',
                        threatUnderspeeds: speedTier === 'faster'
                    };
                    defensiveHits.push(entry);
                    if (!worstThreatHit || parseFloat(bestDefense.maxPercent) > parseFloat(worstThreatHit.maxPercent)) {
                        worstThreatHit = entry;
                    }
                }
            });

            // Threat can remove teammates before they act — especially your checks
            defensiveHits.forEach(hit => {
                const isPressure = hit.threatOutspeeds && (
                    (typeof isStrongAnswer === 'function' && isStrongAnswer(hit.koLabel)) ||
                    parseFloat(hit.maxPercent) >= 75
                );
                if (!isPressure) return;

                const wasCheck = offensiveChecks.some(c =>
                    c.species === hit.species &&
                    typeof isStrongAnswer === 'function' &&
                    isStrongAnswer(c.koLabel)
                );
                const coversOthers = offensiveChecks.some(c =>
                    c.species === hit.species &&
                    parseFloat(c.maxPercent) >= 50
                );

                teammateCounters.push({
                    victim: hit.species,
                    move: hit.move,
                    maxPercent: hit.maxPercent,
                    koLabel: hit.koLabel,
                    neutralizesCheck: wasCheck,
                    removesCoverage: coversOthers && !wasCheck
                });
            });
        }

        const strongAnswers = offensiveChecks.filter(c => typeof isStrongAnswer === 'function' && isStrongAnswer(c.koLabel));
        const fastAnswers = offensiveChecks.filter(c => c.outspeedsThreat && typeof isStrongAnswer === 'function' && isStrongAnswer(c.koLabel));
        const slowAnswers = strongAnswers.filter(c => c.underspeedsThreat);
        const ohkoVictims = defensiveHits.filter(d => d.koLabel && (d.koLabel.includes('Guaranteed OHKO') || d.koLabel.startsWith('100')));
        const speedPressureVictims = defensiveHits.filter(d => d.threatOutspeeds && parseFloat(d.maxPercent) >= 50);
        const typeOnlyChecks = teamData.filter(td => {
            let canHit = false;
            td.moveTypes.forEach(mt => {
                if (getEffectiveness(mt, threatTypes) > 1) canHit = true;
            });
            return canHit;
        }).map(td => td.species);

        // Determine threat level (type chart + damage calc + speed tier when available)
        const teamSize = activeMons.length;
        let dangerLevel = 'safe';
        if (hasDamageCalc && offensiveChecks.length === 0 && (threatCanHitSE > 0 || defensiveHits.length > 0)) {
            dangerLevel = 'critical';
        } else if (teamCanHitSE === 0 && threatCanHitSE > 0) {
            dangerLevel = 'critical';
        } else if (hasDamageCalc && fastAnswers.length === 0 && strongAnswers.length > 0 && speedOutpacesCount >= Math.ceil(teamSize * 0.5)) {
            dangerLevel = 'critical';
        } else if (hasDamageCalc && teammateCounters.some(t => t.neutralizesCheck)) {
            dangerLevel = 'critical';
        } else if (hasDamageCalc && strongAnswers.length === 0 && offensiveChecks.length > 0) {
            dangerLevel = 'warning';
        } else if (hasDamageCalc && ohkoVictims.length >= 2) {
            dangerLevel = 'critical';
        } else if (hasDamageCalc && speedPressureVictims.length >= Math.ceil(teamSize * 0.5)) {
            dangerLevel = 'warning';
        } else if (hasDamageCalc && strongAnswers.length >= 1 && ohkoVictims.length === 0 && slowAnswers.length === 0) {
            dangerLevel = 'covered';
        } else if (hasDamageCalc && strongAnswers.length >= 1 && slowAnswers.length > 0) {
            dangerLevel = 'warning';
        } else if (teamCanHitSE === 0) {
            dangerLevel = 'warning';
        } else if (threatCanHitSE >= Math.ceil(teamSize * 0.6) && teamCanHitSE <= 1) {
            dangerLevel = 'critical';
        } else if (threatCanHitSE >= Math.ceil(teamSize * 0.5)) {
            dangerLevel = 'warning';
        } else if (teamCanHitSE >= 2 && threatCanHitSE <= 1) {
            dangerLevel = 'covered';
        } else {
            dangerLevel = 'safe';
        }

        threatResults.push({
            name: threatName,
            rank: rank + 1,
            types: threatTypes,
            teamCanHitSE,
            threatCanHitSE,
            bestSEMult,
            worstSEMult,
            hasImmunity,
            dangerLevel,
            threatMoves,
            item: latestBuild ? (threatParsed?.item || '') : '',
            ability: (/-Mega(?:-[XYZ])?$|-Primal$/i.test(threatDbEffective?.Name || '') && threatDbEffective?.Ability?.[0])
                ? threatDbEffective.Ability[0]
                : (latestBuild ? (threatParsed?.ability || '') : (threatDb?.Ability?.[0] || '')),
            buildId: latestBuild ? latestBuild.id : null,
            offensiveChecks,
            defensiveHits,
            strongAnswers,
            fastAnswers,
            slowAnswers,
            typeOnlyChecks,
            bestTeamAnswer,
            worstThreatHit,
            teammateCounters,
            threatSpeed,
            speedOutpacesCount,
            speedLosesToCount,
            hasDamageCalc
        });
    }

    if (requestId !== _metaThreatRequestId) return;

    const dangerOrder = { critical: 0, warning: 1, safe: 2, covered: 3 };
    threatResults.sort((a, b) => dangerOrder[a.dangerLevel] - dangerOrder[b.dangerLevel] || a.rank - b.rank);

    if (typeof TeamReport !== 'undefined') TeamReport.setThreats(threatResults);
    updateBuildProseMeta(threatResults, format);
}

/**
 * Inject top-meta threat warnings into synergy insights and strategy overview.
 */
/**
 * Render the threat matchup results into the container.
 */
// =============================================
// PAGE ENTRY POINTS (teambuilder + builds)
// =============================================

let _teamAnalysisFormat = 'Singles';
let _builderTeamGetter = null;

function registerTeamBuilderSource(getTeamFn) {
    _builderTeamGetter = getTeamFn;
}

function updateAnalysisFormatToggle(format, singlesBtnId, doublesBtnId) {
    const singlesBtn = document.getElementById(singlesBtnId);
    const doublesBtn = document.getElementById(doublesBtnId);
    if (singlesBtn) singlesBtn.classList.toggle('active', format === 'Singles');
    if (doublesBtn) doublesBtn.classList.toggle('active', format === 'Doubles');
}

function setTeamAnalysisFormat(format) {
    _teamAnalysisFormat = format;
    updateAnalysisFormatToggle(format, 'analysis-toggle-singles', 'analysis-toggle-doubles');
    if (typeof setOpponentPrepFormat === 'function') {
        setOpponentPrepFormat(format);
    }
    const view = document.getElementById('analysis-view');
    if (view && view.style.display !== 'none' && _builderTeamGetter) {
        runTeamBuilderAnalysis(_builderTeamGetter());
    }
}

function runTeamBuilderAnalysis(team) {
    const activeMons = (team || []).filter(p => p && p.species);
    sharedAnalyzeTeam(activeMons, _teamAnalysisFormat);
}

function normalizeLibraryBuild(entry) {
    if (!entry) return null;
    // Scored synergy slot from builds page: { build: { id, pokemon, build: "paste..." }, score }
    if (entry.build && typeof entry.build === 'object' && typeof entry.build.build === 'string') {
        return entry.build;
    }
    // Raw build record from allBuilds: { id, pokemon, build: "paste..." }
    if (typeof entry.build === 'string') {
        return entry;
    }
    return null;
}

function buildsToActiveMons(buildEntries) {
    return (buildEntries || [])
        .map(normalizeLibraryBuild)
        .filter(b => b && typeof b.build === 'string' && b.build.trim())
        .map(b => parseAnalysisBuild(b.build))
        .filter(p => p.species);
}

function analyzeLibraryTeam(mainBuild, synergyBuilds, format = 'Singles') {
    window._currentMainBuildId = mainBuild?.id || null;
    sharedAnalyzeTeam(buildsToActiveMons([mainBuild, ...(synergyBuilds || [])]), format);
}

if (typeof globalThis !== 'undefined') {
    globalThis.parseAnalysisBuild = parseAnalysisBuild;
    globalThis.findLatestBuildForSpecies = findLatestBuildForSpecies;
    globalThis.findMetaBuildForSpecies = typeof findMetaBuildForSpecies === 'function'
        ? findMetaBuildForSpecies
        : findLatestBuildForSpecies;
    globalThis.isBuildMarkedMeta = typeof isBuildMarkedMeta === 'function'
        ? isBuildMarkedMeta
        : (b) => !!(b && (b.isMeta === true || b.isMeta === 1 || b.isMeta === 'true'));
    globalThis.normalizeSpeciesKey = normalizeSpeciesKey;
    globalThis.loadTopPokemonsForFormat = loadTopPokemonsForFormat;
    globalThis.formatEvLine = formatEvLine;
}
