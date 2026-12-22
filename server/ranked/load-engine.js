'use strict';
/** Loads the battle engine and the real assets/*.json in Node, the same way js/sim/ui/boot.js does in the browser. */
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..', '..');
const FILES = ['js/utils.js', 'js/battle/type-chart.js', 'js/battle/move-index.js', 'js/battle/ability-effects.js', 'js/battle/stat-modifiers.js', 'js/battle/move-power.js',
    'js/battle/field-effects.js', 'js/battle/damage-core.js', 'js/battle/ko-chance.js', 'js/battle/pokemon-state.js', 'js/damage-calc.js'];

function loadEngine() {
    globalThis.isChampionsMode = true;
    FILES.forEach((f) => require(path.join(root, f)));
    const Data = require(path.join(root, 'js/sim/data.js'));
    const json = (n) => JSON.parse(fs.readFileSync(path.join(root, 'assets', n + '.json'), 'utf8'));
    const data = Data.create({ pokemon: json('pokemon'), moves: json('moves'), abilities: json('abilities'), items: json('items'), builds: json('builds'), best_teams: json('best_teams'), top_pokemons: json('top_pokemons') });
    return { Engine: require(path.join(root, 'js/sim/engine.js')), Team: require(path.join(root, 'js/sim/team.js')), data, env: { BC: globalThis.BattleCalc, calculateStat: globalThis.calculateStat } };
}
module.exports = { loadEngine };
