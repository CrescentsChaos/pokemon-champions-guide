'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, slot, battle } = require('./helpers.js');

const filler = () => [slot('Blissey', { moves: ['Splash'] }), slot('Chansey', { moves: ['Splash'] })];

function pick(bt, side) {
    const { HeuristicAI } = loadSim();
    return HeuristicAI.choose(bt, side, (n) => Math.floor(n / 2));
}

test('Heuristic AI selects Commander + Dondozo together in team preview', () => {
    const bt = battle(
        [
            slot('Dondozo', { ability: 'Unaware', moves: ['Wave Crash', 'Protect'] }),
            slot('Tatsugiri', { ability: 'Commander', moves: ['Draco Meteor', 'Protect'] }),
            slot('Snorlax', { moves: ['Body Slam', 'Protect'] }),
            slot('Blissey', { moves: ['Soft-Boiled', 'Protect'] }),
            slot('Chansey', { moves: ['Seismic Toss', 'Protect'] }),
            slot('Garchomp', { moves: ['Earthquake', 'Protect'] })
        ],
        [
            slot('Incineroar', { ability: 'Intimidate', moves: ['Fake Out', 'Flare Blitz'] }),
            slot('Rillaboom', { ability: 'Grassy Surge', moves: ['Fake Out', 'Wood Hammer'] }),
            ...filler()
        ],
        { preview: false }
    );
    const brings = pick(bt, 0);
    assert.ok(brings.includes(0), 'AI should bring Dondozo');
    assert.ok(brings.includes(1), 'AI should bring Tatsugiri with Commander');
});

test('Heuristic AI switches in Costar when partner has big positive boosts', () => {
    const bt = battle(
        [
            slot('Dondozo', { ability: 'Unaware', moves: ['Wave Crash', 'Protect'] }),
            slot('Snorlax', { moves: ['Splash'] }),
            slot('Flamigo', { ability: 'Costar', moves: ['Brave Bird', 'Close Combat'] }),
            slot('Blissey', { moves: ['Splash'] })
        ],
        [
            slot('Incineroar', { moves: ['Splash'] }),
            slot('Rillaboom', { moves: ['Splash'] }),
            ...filler()
        ]
    );
    bt.sides[0].active[0].boosts = { atk: 4, def: 2, spa: 2, spd: 2, spe: 2, acc: 0, eva: 0 };
    const dec = pick(bt, 0);
    assert.equal(dec[1].kind, 'switch');
    assert.equal(dec[1].teamIdx, 2, 'AI should switch in Flamigo (Costar) to copy +4/+2/+2/+2/+2 boosts');
});

test('Heuristic AI uses Fake Tears / Charm / Tickle on Contrary ally to boost it', () => {
    const bt = battle(
        [
            slot('Whimsicott', { ability: 'Prankster', moves: ['Fake Tears', 'Splash'] }),
            slot('Serperior', { ability: 'Contrary', moves: ['Leaf Storm', 'Protect'], evs: { spa: 32, spe: 32, hp: 2 } }),
            ...filler()
        ],
        [
            slot('Snorlax', { moves: ['Splash'] }),
            slot('Blissey', { moves: ['Splash'] }),
            ...filler()
        ]
    );
    const dec = pick(bt, 0);
    assert.equal(dec[0].kind, 'move');
    assert.equal(dec[0].moveIndex, 0, 'Whimsicott should use Fake Tears');
    assert.deepEqual(dec[0].target, { side: 0, slot: 1 }, 'Fake Tears should target Contrary Serperior');
});

test('Heuristic AI prioritizes Prankster Tailwind + attacker in team preview', () => {
    const bt = battle(
        [
            slot('Whimsicott', { ability: 'Prankster', moves: ['Tailwind', 'Moonblast'] }),
            slot('Garchomp', { moves: ['Earthquake', 'Dragon Claw'], evs: { atk: 32, spe: 32, hp: 2 } }),
            slot('Snorlax', { moves: ['Splash'] }),
            slot('Blissey', { moves: ['Splash'] }),
            slot('Chansey', { moves: ['Splash'] }),
            slot('Magikarp', { moves: ['Splash'] })
        ],
        [
            slot('Blastoise', { moves: ['Splash'] }),
            slot('Venusaur', { moves: ['Splash'] }),
            ...filler()
        ],
        { preview: false }
    );
    const brings = pick(bt, 0);
    assert.ok(brings.slice(0, 2).includes(0), 'AI should lead Prankster Tailwind Whimsicott');
});

test('Heuristic AI brings No Guard + Entrainment + OHKO combo in team preview', () => {
    const bt = battle(
        [
            slot('Machamp', { ability: 'No Guard', moves: ['Entrainment', 'Dynamic Punch'] }),
            slot('Ting-Lu', { moves: ['Fissure', 'Protect'] }),
            slot('Snorlax', { moves: ['Splash'] }),
            slot('Blissey', { moves: ['Splash'] }),
            slot('Chansey', { moves: ['Splash'] }),
            slot('Magikarp', { moves: ['Splash'] })
        ],
        [
            slot('Blastoise', { moves: ['Splash'] }),
            slot('Venusaur', { moves: ['Splash'] }),
            ...filler()
        ],
        { preview: false }
    );
    const brings = pick(bt, 0);
    assert.ok(brings.includes(0), 'AI should bring No Guard Entrainment user');
    assert.ok(brings.includes(1), 'AI should bring OHKO user');
});

test('Heuristic AI uses Entrainment (No Guard) on OHKO ally and OHKO on foe', () => {
    const bt = battle(
        [
            slot('Machamp', { ability: 'No Guard', moves: ['Entrainment', 'Splash'] }),
            slot('Ting-Lu', { moves: ['Fissure', 'Splash'] }),
            ...filler()
        ],
        [
            slot('Blissey', { moves: ['Splash'] }),
            slot('Snorlax', { moves: ['Splash'] }),
            ...filler()
        ]
    );
    const dec = pick(bt, 0);
    assert.equal(dec[0].kind, 'move');
    assert.equal(dec[0].moveIndex, 0, 'Machamp should use Entrainment');
    assert.deepEqual(dec[0].target, { side: 0, slot: 1 }, 'Entrainment should target OHKO ally');
    assert.equal(dec[1].kind, 'move');
    assert.equal(dec[1].moveIndex, 0, 'Ting-Lu should use Fissure');
});
