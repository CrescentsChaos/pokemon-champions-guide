'use strict';
/** Shared test setup: loads the site's real BattleCalc into a vm sandbox (as scripts/test-damage-calc.js does) + the simulator modules. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..', '..');
let cached = null;

function loadSim() {
    if (cached) return cached;
    const sandbox = { console };
    vm.createContext(sandbox);
    ['js/utils.js', 'js/battle/type-chart.js', 'js/battle/move-index.js', 'js/battle/ability-effects.js', 'js/battle/stat-modifiers.js',
        'js/battle/move-power.js', 'js/battle/field-effects.js', 'js/battle/damage-core.js', 'js/battle/ko-chance.js', 'js/battle/pokemon-state.js', 'js/damage-calc.js']
        .forEach((p) => vm.runInContext(fs.readFileSync(path.join(root, p), 'utf8'), sandbox, { filename: p }));
    const L = (f) => JSON.parse(fs.readFileSync(path.join(root, 'assets', f + '.json'), 'utf8'));
    const Data = require('../../js/sim/data.js');
    const data = Data.create({ pokemon: L('pokemon'), moves: L('moves'), abilities: L('abilities'), items: L('items'), builds: L('builds'), best_teams: L('best_teams'), top_pokemons: L('top_pokemons') });
    sandbox.initMoveIndex(data.uniqueMoves);
    cached = {
        env: { BC: sandbox.BattleCalc, calculateStat: sandbox.calculateStat, sandbox },
        data, Engine: require('../../js/sim/engine.js'), Team: require('../../js/sim/team.js'), Paste: require('../../js/sim/paste.js'),
        PRNG: require('../../js/sim/prng.js'), RandomBot: require('../../js/sim/ai/random-bot.js'), HeuristicAI: require('../../js/sim/ai/heuristic.js')
    };
    return cached;
}

/** Build a slot quickly (no legality checks; use with rules.skipValidation). */
function slot(species, o) {
    o = o || {};
    return Object.assign({ species, item: '', ability: '', level: 50, nature: 'Hardy', evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, moves: ['Tackle'], gender: null, tera: '' }, o);
}

/** Create a battle with both sides' previews already chosen (first N in order). */
function battle(a, b, opts) {
    const { env, data, Engine } = loadSim();
    opts = opts || {};
    const rules = Object.assign({ skipValidation: true }, opts.rules || {});
    const bt = new Engine.Battle(env, data, { seed: opts.seed == null ? 1 : opts.seed, rules, teams: [{ name: 'A', slots: a }, { name: 'B', slots: b }] });
    if (opts.preview !== false) {
        const n = Math.min(rules.bring || 4, a.length);
        const r0 = bt.choose(0, a.map((_, i) => i).slice(0, n)); const r1 = bt.choose(1, b.map((_, i) => i).slice(0, Math.min(rules.bring || 4, b.length)));
        if (!r0.ok || !r1.ok) throw new Error('preview failed: ' + JSON.stringify([r0, r1]));
    }
    return bt;
}

const mv = (i, target, extra) => Object.assign({ kind: 'move', moveIndex: i, target: target || null }, extra || {});
const sw = (teamIdx) => ({ kind: 'switch', teamIdx });
const T = (side, slot_) => ({ side, slot: slot_ });

/** Submit decisions for both sides, asserting acceptance. */
function turn(bt, d0, d1) {
    const r0 = bt.choose(0, d0), r1 = bt.choose(1, d1);
    if (!r0.ok) throw new Error('side0 rejected: ' + r0.error);
    if (!r1.ok) throw new Error('side1 rejected: ' + r1.error);
}

module.exports = { loadSim, slot, battle, mv, sw, T, turn };

/** Replace the battle's random sources with deterministic ones. policy(label,n,d) -> true/false/undefined (default: crits off, accuracy checks pass, everything else off). */
function rig(bt, policy, intFn) {
    bt.randomChance = (n, d, label) => {
        let v = policy ? policy(label, n, d) : undefined;
        if (v === undefined) v = /critical/.test(label) ? false : /accuracy/.test(label) ? true : false;
        bt.addLog('rng', '[rigged] ' + label + ': ' + v);
        return v;
    };
    bt.random = (n, label) => { const v = intFn ? intFn(n, label) : 0; bt.addLog('rng', '[rigged] ' + label + ': ' + v); return v; };
    return bt;
}
const lines = (bt) => bt.log.filter((e) => e.kind !== 'rng').map((e) => e.text);
const usedOrder = (bt) => bt.log.filter((e) => e.kind === 'move' && e.move).map((e) => e.text.replace(/ used .*/, ''));
const has = (bt, re) => bt.log.some((e) => e.kind !== 'rng' && re.test(e.text));
const hp = (bt, side, slotIdx) => bt.sides[side].active[slotIdx].hp;
module.exports.rig = rig; module.exports.lines = lines; module.exports.usedOrder = usedOrder; module.exports.has = has; module.exports.hp = hp;

const fast = (moves, extra) => slot('Garchomp', Object.assign({ moves, nature: 'Jolly', evs: { atk: 32, spe: 32, hp: 2 } }, extra));
const tank = (name, moves, extra) => slot(name, Object.assign({ moves, evs: { hp: 32, def: 32, spd: 2 } }, extra));
const filler = () => [slot('Blissey', { moves: ['Tackle'] }), slot('Chansey', { moves: ['Tackle'] })];
/** A1 = fast attacker, A2 = Snorlax; B1 = target (default Blastoise), B2 = Venusaur. Idle move index 0 on idle mons is Swords Dance. */
function duel(aMoves, bMoves, o) {
    o = o || {};
    const a1 = o.a1 || fast(aMoves); const b1 = o.b1 || tank(o.b1name || 'Blastoise', bMoves || ['Splash', 'Tackle']);
    const a2 = o.a2 || tank('Snorlax', ['Splash', 'Tackle']), b2 = o.b2 || tank(o.b2name || 'Venusaur', ['Splash', 'Tackle']);
    return rig(battle([a1, a2, ...filler()], [b1, b2, ...filler()], { seed: o.seed || 1, rules: o.rules }), o.policy, o.intFn);
}
Object.assign(module.exports, { fast, tank, filler, duel });
