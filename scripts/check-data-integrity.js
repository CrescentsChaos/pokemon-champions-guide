#!/usr/bin/env node
'use strict';
/**
 * Data Integrity Check Script for Pokémon Champions Guide.
 * Validates:
 *   1. assets/moves.json   (duplicates, multi-hit metadata, tag sanity, effect shapes)
 *   2. assets/pokemon.json (duplicates, stats, types, inChampions completeness, learnset refs, key formes)
 *   3. assets/best_teams.json (legality across all pro teams via js/sim/team.js)
 *
 * Usage:
 *   node scripts/check-data-integrity.js
 *   node scripts/check-data-integrity.js --strict   # exit 1 on warnings too
 *   node scripts/check-data-integrity.js --json     # print JSON report
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');
const args = new Set(process.argv.slice(2));
const STRICT = args.has('--strict');
const AS_JSON = args.has('--json');

const DataMod = require('../js/sim/data.js');
const TeamMod = require('../js/sim/team.js');
const norm = DataMod.norm;

const load = (name) => JSON.parse(fs.readFileSync(path.join(ASSETS, name + '.json'), 'utf8'));

const VALID_TYPES = new Set(['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy', 'Stellar']);
const VALID_CLASSES = new Set(['Physical', 'Special', 'Status']);
const REQUIRED_STATS = ['HP', 'Attack', 'Defense', 'Sp.Atk', 'Sp.Def', 'Speed'];

// Canonical move-tag checks to catch missing tags that affect abilities (Sharpness, Iron Fist, Wind Rider, etc.)
const EXPECTED_TAGS = {
    Slicing: [
        'aquacutter', 'aircutter', 'airslash', 'behemothblade', 'bitterblade', 'ceaselessedge',
        'crosspoison', 'cut', 'furycutter', 'kowtowcleave', 'leafblade', 'mightycleave',
        'nightslash', 'populationbomb', 'psychocut', 'razorleaf', 'razorshell', 'sacredsword',
        'secretsword', 'shadowclaw', 'solarblade', 'stoneaxe', 'tachyoncutter', 'xscissor'
    ],
    Punching: [
        'bulletpunch', 'cometpunch', 'dizzypunch', 'doubleironbash', 'drainpunch', 'dynamicpunch',
        'firepunch', 'focuspunch', 'hammerarm', 'headlongrush', 'icehammer', 'icepunch',
        'jetpunch', 'machpunch', 'megapunch', 'meteormash', 'plasmafists', 'poweruppunch',
        'ragefist', 'shadowpunch', 'skyuppercut', 'surgingstrikes', 'thunderpunch', 'wickedblow'
    ],
    Wind: [
        'aeroblast', 'aircutter', 'bleakwindstorm', 'blizzard', 'fairywind', 'gust',
        'heatwave', 'hurricane', 'icywind', 'petalblizzard', 'sandsearstorm', 'sandstorm',
        'springtidestorm', 'tailwind', 'twister', 'whirlwind', 'wildboltstorm'
    ]
};

const REQUIRED_FORMES = [
    'Rayquaza-Mega', 'Groudon-Primal', 'Kyogre-Primal',
    'Aegislash-Blade', 'Palafin-Hero', 'Wishiwashi-School',
    'Zygarde-Complete', 'Terapagos-Terastal', 'Terapagos-Stellar'
];

function main() {
    const raw = {
        pokemon: load('pokemon'),
        moves: load('moves'),
        abilities: load('abilities'),
        items: load('items'),
        builds: load('builds'),
        best_teams: load('best_teams'),
        top_pokemons: load('top_pokemons')
    };

    const data = DataMod.create(raw);
    const errors = [];
    const warnings = [];
    const addErr = (section, msg) => errors.push({ section, msg });
    const addWarn = (section, msg) => warnings.push({ section, msg });

    // ---------------------------------------------------------------- 1. moves.json
    const seenMoveNames = new Map();
    const seenMoveIds = new Map();
    raw.moves.forEach((m) => {
        const k = norm(m.name);
        if (!m.name) { addErr('moves', 'Move entry missing name: ' + JSON.stringify(m)); return; }
        if (seenMoveNames.has(k)) addWarn('moves', `Duplicate move name "${m.name}" (id ${m.id}, first id ${seenMoveNames.get(k)})`);
        else seenMoveNames.set(k, m.id);
        if (m.id != null) {
            if (seenMoveIds.has(m.id) && seenMoveIds.get(m.id) !== m.name) {
                addWarn('moves', `Duplicate move id ${m.id}: "${seenMoveIds.get(m.id)}" vs "${m.name}"`);
            } else seenMoveIds.set(m.id, m.name);
        }
        if (!VALID_TYPES.has(m.type)) addErr('moves', `Move "${m.name}" has invalid type "${m.type}"`);
        if (!VALID_CLASSES.has(m.damage_class)) addErr('moves', `Move "${m.name}" has invalid damage_class "${m.damage_class}"`);

        const desc = String(m.short_descripton || m.short_description || '');
        const hasMulti = !!(m.battle && m.battle.multiHit);
        if (!hasMulti && m.damage_class !== 'Status' && !/\bfor\s+(2\s*[-–]\s*5|two to five|2 to 5)\s+turns?\b/i.test(desc)) {
            if (/\b(2\s*[-–]\s*5|two to five|2 to 5)\s+times\b|\bhits?\s+(?:twice|2\s+times|two\s+times|three\s+times|3\s+times|ten\s+times|10\s+times)\b|\binflicting damage (?:two|2)\s+to\s+(?:five|5)\s+times\b/i.test(desc)) {
                addErr('moves', `Multi-hit move "${m.name}" is missing battle.multiHit (desc: "${desc}")`);
            }
        }
        if (m.battle && m.battle.multiHit) {
            const mh = m.battle.multiHit;
            if (typeof mh.min !== 'number' || typeof mh.max !== 'number' || mh.min < 1 || mh.max < mh.min) {
                addErr('moves', `Move "${m.name}" has invalid battle.multiHit: ${JSON.stringify(mh)}`);
            }
        }

        // Damaging move secondary effect sanity check
        if (m.damage_class !== 'Status' && !m.effects && /may (burn|paralyze|freeze|poison|flinch|confuse|lower|raise|boost)/i.test(desc)) {
            addWarn('moves', `Move "${m.name}" mentions secondary effect without effects metadata (desc: "${desc}")`);
        }

        if (m.effects) {
            if (m.effects.statChanges != null && !Array.isArray(m.effects.statChanges)) {
                addWarn('moves', `Move "${m.name}" effects.statChanges is not an array`);
            }
            if (m.effects.status != null && !Array.isArray(m.effects.status)) {
                addWarn('moves', `Move "${m.name}" effects.status is not an array`);
            }
        }
    });

    // Expected tags check
    Object.entries(EXPECTED_TAGS).forEach(([tag, keys]) => {
        keys.forEach((k) => {
            const m = data.move(k);
            if (!m) return;
            const tags = Array.isArray(m.tags) ? m.tags : [];
            if (!tags.includes(tag)) {
                addWarn('moves', `Move "${m.name}" is missing expected tag "${tag}" (has: [${tags.join(', ')}])`);
            }
        });
    });

    // ---------------------------------------------------------------- 2. pokemon.json
    const seenPoke = new Set();
    raw.pokemon.forEach((p) => {
        const k = norm(p.Name);
        if (!p.Name) { addErr('pokemon', 'Pokemon entry missing Name'); return; }
        if (seenPoke.has(k)) addErr('pokemon', `Duplicate species/forme Name "${p.Name}"`);
        seenPoke.add(k);

        REQUIRED_STATS.forEach((st) => {
            if (typeof p[st] !== 'number' || p[st] <= 0) {
                addErr('pokemon', `Species "${p.Name}" has invalid ${st}: ${p[st]}`);
            }
        });
        if (!VALID_TYPES.has(p.Type_1)) addErr('pokemon', `Species "${p.Name}" has invalid Type_1 "${p.Type_1}"`);
        if (p.Type_2 && p.Type_2 !== 'None' && !VALID_TYPES.has(p.Type_2)) {
            addErr('pokemon', `Species "${p.Name}" has invalid Type_2 "${p.Type_2}"`);
        }

        if (p.inChampions) {
            const abs = Array.isArray(p.Ability) ? p.Ability : (p.Ability ? [p.Ability] : []);
            if (!abs.length) addWarn('pokemon', `inChampions species "${p.Name}" has no Ability`);
            if (!Array.isArray(p.Moves) || !p.Moves.length) {
                addWarn('pokemon', `inChampions species "${p.Name}" has no Moves`);
            }
        }
        if (Array.isArray(p.Moves)) {
            p.Moves.forEach((mvName) => {
                if (!data.move(mvName)) {
                    addErr('pokemon', `Species "${p.Name}" learnset references unknown move "${mvName}"`);
                }
            });
        }
    });

    REQUIRED_FORMES.forEach((name) => {
        if (!data.species(name)) addErr('pokemon', `Missing required forme record "${name}"`);
    });

    // ---------------------------------------------------------------- 3. best_teams.json (Pro Teams)
    let teamsChecked = 0;
    let teamsIllegal = 0;
    const formatNames = Object.keys(raw.best_teams || {});
    formatNames.forEach((fmt) => {
        const group = raw.best_teams[fmt] || {};
        Object.entries(group).forEach(([teamName, raw]) => {
            teamsChecked++;
            const slots = [];
            let missingBuild = false;
            const DataLib = require('../js/sim/data.js');
            const entry = DataLib.teamEntry(raw);
            if (raw && !Array.isArray(raw)) {
                if (raw.trainer && !entry.trainer) addWarn('teams', `[${fmt}] "${teamName}": "${raw.trainer}" is not a trainer sprite name`);
                const written = (raw.pokemon || []).map(String);
                [].concat(raw.mustBring || [], raw.include || []).map(String).filter((id) => !written.includes(id))
                    .forEach((id) => addWarn('teams', `[${fmt}] "${teamName}": ${id} is in mustBring/include but not in pokemon`));
                if (entry.mustBring.length + entry.include.length > 6) addErr('teams', `[${fmt}] "${teamName}": more than 6 Pokemon are mustBring/include`);
            }
            // every pool member is checked on its own; the species/item rules apply to one drawn team
            const isPool = entry.pool.length > 6;
            entry.pool.forEach((id) => {
                const b = data.buildById.get(String(id));
                if (!b) {
                    addErr('teams', `[${fmt}] "${teamName}": missing build id ${id}`);
                    missingBuild = true;
                    return;
                }
                const bs = TeamMod.buildStatus(data, b);
                if (!bs.slot) {
                    addWarn('teams', `[${fmt}] "${teamName}": build id ${id} unreadable (${bs.errors.join('; ')})`);
                    missingBuild = true;
                    return;
                }
                if (isPool && !bs.legal) addWarn('teams', `[${fmt}] "${teamName}": build id ${id} cannot be drawn (${bs.errors.join('; ')})`);
                if (entry.mustBring.includes(id)) bs.slot.mustBring = true;
                slots.push(bs.slot);
            });
            if (missingBuild || !slots.length) { teamsIllegal++; return; }
            let team = slots;
            if (isPool) {
                const byId = new Map(entry.pool.map((id, i) => [id, slots[i]]));
                const ids = DataLib.drawTeam(entry, { info: (id) => {
                    const s = byId.get(id); const sp = data.species(s.species);
                    return sp && !TeamMod.validateSlot(data, s, {}).errors.length ? { species: 'n' + sp.id, item: DataLib.norm(s.item) } : null;
                } });
                team = ids.map((id) => byId.get(id));
            }
            const v = TeamMod.validateTeam(data, team);
            if (!v.ok) {
                teamsIllegal++;
                v.errors.forEach((e) => addWarn('teams', `[${fmt}] "${teamName}": ${e}`));
            }
        });
    });

    const summary = {
        movesCount: raw.moves.length,
        pokemonCount: raw.pokemon.length,
        teamsChecked,
        teamsIllegal,
        errorCount: errors.length,
        warningCount: warnings.length
    };

    if (AS_JSON) {
        console.log(JSON.stringify({ summary, errors, warnings }, null, 2));
    } else {
        console.log(`Data Integrity Check`);
        console.log(`  moves.json:      ${summary.movesCount} moves`);
        console.log(`  pokemon.json:    ${summary.pokemonCount} entries`);
        console.log(`  best_teams.json: ${summary.teamsChecked} teams (${summary.teamsIllegal} illegal)`);
        console.log(`  errors:          ${summary.errorCount}`);
        console.log(`  warnings:        ${summary.warningCount}`);
        if (errors.length) {
            console.log('\nERRORS:');
            errors.forEach((e) => console.log(`  [${e.section}] ${e.msg}`));
        }
        if (warnings.length) {
            console.log('\nWARNINGS:');
            warnings.forEach((w) => console.log(`  [${w.section}] ${w.msg}`));
        }
        if (!errors.length && !warnings.length) console.log('\nAll checks passed with 0 errors and 0 warnings.');
    }

    if (errors.length || (STRICT && warnings.length)) process.exitCode = 1;
}

main();
