'use strict';
/** Every move, ability and item in assets/ is classified and survives a live doubles battle. */
const test = require('node:test');
const assert = require('node:assert');
const { loadSim, slot, battle } = require('./helpers.js');
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
const Abilities = require('../../js/sim/abilities.js'), Items = require('../../js/sim/items.js');
const NOT_SIMULATED = (m) => /  (Physical|Special)$|^Max /.test(m.name) || (m.pp === 1 && !['Struggle', 'Sketch'].includes(m.name)); // Z-Moves / Max Moves

function play(seed, a, b) {
    const { RandomBot, PRNG } = loadSim();
    const mk = (o) => [slot('Garchomp', o), slot('Snorlax', { moves: ['Tackle', 'Protect', 'Splash', 'Surf'] }), slot('Blastoise', { moves: ['Water Gun', 'Splash'] }), slot('Venusaur', { moves: ['Vine Whip', 'Sleep Powder'] })];
    const bt = battle(mk(a), mk(b), { seed });
    const rng = new PRNG(seed);
    for (let n = 0; n < 60 && !bt.ended; n++) bt.pending.sides.forEach((s) => { const r = bt.choose(s, RandomBot.chooseRandom(bt, s, (k) => rng.int(k))); assert.ok(r.ok, r.error); });
    bt.allActive().forEach((m) => assert.ok(Number.isFinite(m.hp) && m.hp >= 0 && m.hp <= m.maxHp, 'bad HP ' + m.hp + ' on ' + m.name));
    return bt;
}
function sweep(list, build) {
    const bad = [];
    list.forEach((x, i) => {
        try { for (let k = 0; k < 3; k++) { const bt = play(i * 7 + k + 1, build(x), build(x)); bt.unimplemented.forEach((u) => bad.push(x.name + ': unimplemented ' + u.kind + ' ' + u.name)); } }
        catch (e) { bad.push(x.name + ': ' + e.message.split('\n')[0]); }
    });
    assert.deepStrictEqual([...new Set(bad)], []);
}
test('every ability and item row is classified', () => {
    const { data } = loadSim();
    const raw = (f) => require('../../assets/' + f + '.json');
    assert.deepStrictEqual(raw('abilities').filter((a) => !Abilities.STATUS[norm(a.name)]).map((a) => a.name), []);
    assert.deepStrictEqual(raw('items').filter((a) => !Items.STATUS[norm(a.name)]).map((a) => a.name), []);
    assert.ok(data.uniqueMoves.length);
});
test('every move runs', () => sweep(loadSim().data.uniqueMoves.filter((m) => !NOT_SIMULATED(m)), (m) => ({ moves: [m.name, 'Tackle'] })));
test('every ability runs', () => sweep(require('../../assets/abilities.json'), (a) => ({ ability: a.name, moves: ['Tackle', 'Surf', 'Swords Dance', 'U-turn'] })));
test('every item runs', () => sweep(require('../../assets/items.json'), (i) => ({ item: i.name, moves: ['Tackle', 'Surf', 'Fly', 'Close Combat'] })));
