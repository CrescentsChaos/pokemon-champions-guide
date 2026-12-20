'use strict';
/** Loads the simulator in Node with a small synthetic dataset (the real assets/*.json are not needed for the online tests). */
const path = require('path');
const root = path.join(__dirname, '..', '..');
const req = (p) => require(path.join(root, p));

function loadSim() {
    globalThis.isChampionsMode = true;
    ['js/utils.js', 'js/battle/type-chart.js', 'js/battle/move-index.js', 'js/battle/ability-effects.js', 'js/battle/stat-modifiers.js', 'js/battle/move-power.js',
        'js/battle/field-effects.js', 'js/battle/damage-core.js', 'js/battle/ko-chance.js', 'js/battle/pokemon-state.js', 'js/damage-calc.js'].forEach(req);
    const PRNG = req('js/sim/prng.js'), Data = req('js/sim/data.js'), Paste = req('js/sim/paste.js'), Team = req('js/sim/team.js');
    const Engine = req('js/sim/engine.js'); const RandomBot = req('js/sim/ai/random-bot.js');
    return { PRNG, Data, Paste, Team, Engine, RandomBot, env: { BC: globalThis.BattleCalc, calculateStat: globalThis.calculateStat } };
}

const SPECIES = [
    ['Aqualing', 'Water', 'None', 80, 70, 70, 80, 70, 60], ['Blazeon', 'Fire', 'None', 70, 90, 60, 90, 60, 95], ['Leafox', 'Grass', 'None', 75, 80, 75, 70, 75, 70],
    ['Zapper', 'Electric', 'None', 60, 60, 55, 100, 70, 110], ['Rockhorn', 'Rock', 'Ground', 95, 100, 110, 50, 60, 40], ['Frostfin', 'Ice', 'Water', 85, 75, 80, 85, 80, 65],
    ['Shadowpaw', 'Dark', 'None', 70, 105, 65, 60, 65, 100], ['Fairywing', 'Fairy', 'Flying', 75, 60, 70, 105, 90, 80], ['Steelback', 'Steel', 'None', 90, 85, 120, 55, 80, 45],
    ['Dragonet', 'Dragon', 'None', 85, 110, 80, 80, 80, 75], ['Ghostie', 'Ghost', 'None', 65, 60, 65, 110, 80, 90], ['Brawler', 'Fighting', 'None', 90, 115, 85, 45, 70, 70]
];
const MOVES = [['Tackle', 'Normal', 'Physical', 80], ['Flamethrower', 'Fire', 'Special', 90], ['Surf', 'Water', 'Special', 90], ['Thunderbolt', 'Electric', 'Special', 90], ['Earthquake', 'Ground', 'Physical', 100],
    ['Ice Beam', 'Ice', 'Special', 90], ['Close Combat', 'Fighting', 'Physical', 100], ['Shadow Ball', 'Ghost', 'Special', 80], ['Moonblast', 'Fairy', 'Special', 95], ['Dragon Claw', 'Dragon', 'Physical', 80], ['Energy Ball', 'Grass', 'Special', 90], ['Crunch', 'Dark', 'Physical', 80]];

function makeRaw() {
    const names = SPECIES.map((s) => s[0]);
    const pokemon = SPECIES.map((s, i) => ({ id: i + 1, Name: s[0], Type_1: s[1], Type_2: s[2], HP: s[3], Attack: s[4], Defense: s[5], 'Sp.Atk': s[6], 'Sp.Def': s[7], Speed: s[8], Ability: ['Illuminate'], Moves: MOVES.map((m) => m[0]), inChampions: true }));
    const moves = MOVES.map((m, i) => ({ id: i + 1, name: m[0], accuracy: 100, pp: 16, power: m[3], priority: 0, type: m[1], generation: 'Generation IX', short_descripton: 'Inflicts regular damage with no additional effect.', damage_class: m[2], tags: [] }));
    const abilities = [{ name: 'Illuminate', description: 'Does nothing in battle.' }];
    const items = [{ name: 'Leftovers', inChampions: true, description: '' }, { name: 'Sitrus Berry', inChampions: true, description: '' }, { name: 'Focus Sash', inChampions: true, description: '' },
        { name: 'Lum Berry', inChampions: true, description: '' }, { name: 'Choice Scarf', inChampions: true, description: '' }, { name: 'Safety Goggles', inChampions: true, description: '' }];
    return { pokemon, moves, abilities, items, builds: [], best_teams: {}, top_pokemons: {} };
}
function makeData(Data) { return Data.create(makeRaw()); }
/** Six legal slots; `offset` rotates which species are used so two teams differ. */
function makeTeam(offset, name) {
    const items = ['Leftovers', 'Sitrus Berry', 'Focus Sash', 'Lum Berry', 'Choice Scarf', 'Safety Goggles'];
    const slots = [];
    for (let i = 0; i < 6; i++) {
        const sp = SPECIES[(offset + i) % SPECIES.length]; const mv = [];
        for (let k = 0; k < 4; k++) mv.push(MOVES[(offset + i * 2 + k) % MOVES.length][0]);
        slots.push({ species: sp[0], ability: 'Illuminate', item: items[i], nature: 'Hardy', moves: Array.from(new Set(mv)), evs: { hp: 32, atk: 17, spe: 17 } });
    }
    return { name: name || 'Team ' + offset, slots };
}
module.exports = { loadSim, makeRaw, makeData, makeTeam, SPECIES, MOVES };
