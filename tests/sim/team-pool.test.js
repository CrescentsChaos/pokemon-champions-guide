'use strict';
/** best_teams.json object entries: trainer sprite, pools of more than 6 and must-bring Pokemon. Needs assets/. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const Data = require('../../js/sim/data.js');
const VM = require('../../js/sim/ui/viewmodel.js');
const S = H.loadSim();

/** Ten legal Doubles builds with distinct species and items. */
function tenIds() {
    const species = new Set(), items = new Set(), ids = [];
    for (const b of S.data.builds) {
        if (b.format !== 'Doubles') continue;
        const st = S.Team.buildStatus(S.data, b); if (!st.legal) continue;
        const sp = S.data.species(st.slot.species).id, it = Data.norm(st.slot.item);
        if (species.has(sp) || (it && items.has(it))) continue;
        species.add(sp); items.add(it); ids.push(String(b.id));
        if (ids.length === 10) return ids;
    }
    throw new Error('not enough builds');
}
const withEntry = (entry) => Object.assign({}, S.data, { bestTeams: { Doubles: { T: entry } } });

test('trainer names: plain, file name and Showdown URL are accepted; anything else is not', () => {
    const url = 'https://play.pokemonshowdown.com/sprites/trainers/aaron.png';
    ['aaron', 'Aaron', 'aaron.png', url].forEach((v) => assert.equal(Data.trainerSlug(v), 'aaron', v));
    assert.equal(Data.trainerUrl('aaron'), url);
    ['https://evil.example/x.png', '../x', 'a"b', '', null].forEach((v) => assert.equal(Data.trainerUrl(v), '', String(v)));
});

test('plain arrays behave as before', () => {
    const ids = tenIds().slice(0, 6);
    const team = VM.bestTeams(withEntry(ids), 'Doubles')[0];
    assert.equal(team.isPool, false); assert.equal(team.trainer, ''); assert.equal(team.slots.length, 6);
    assert.ok(team.slots.every((s) => !s.mustBring)); assert.equal(team.validation.ok, true);
});

test('pool: always 6, required ones included, same key same draw, different keys vary', () => {
    const ids = tenIds();
    const d = withEntry({ trainer: 'aaron', pokemon: ids, mustBring: [ids[9]], include: ids[8] });
    const team = VM.bestTeams(d, 'Doubles')[0];
    assert.equal(team.trainer, 'aaron'); assert.equal(team.isPool, true);
    const required = [ids[8], ids[9]].map((id) => S.Team.slotsFromBuild(S.data.buildById.get(id)).slot.species);
    const seen = new Set();
    for (let k = 0; k < 40; k++) {
        const slots = VM.proSlots(d, team.entry, null, 'k' + k);
        assert.equal(slots.length, 6);
        required.forEach((sp) => assert.ok(slots.some((s) => s.species === sp), sp + ' missing'));
        assert.equal(S.Team.validateTeam(S.data, slots).ok, true);
        assert.deepEqual(VM.proSlots(d, team.entry, null, 'k' + k), slots);
        seen.add(slots.map((s) => s.species).join());
    }
    assert.ok(seen.size > 5, 'draws vary: ' + seen.size);
    assert.equal(VM.proPool(d, team.entry).length, 10);
});

test('too many must-bring Pokemon for the battle type is reported', () => {
    const ids = tenIds();
    const team = VM.bestTeams(withEntry({ pokemon: ids.slice(0, 6), mustBring: ids.slice(0, 4) }), 'Doubles')[0];
    assert.equal(team.validation.ok, true);
    assert.match(S.Team.validateTeam(S.data, team.slots, { bring: 3 }).errors.join(), /must bring/);
});

test('team preview: must-bring is enforced and every AI obeys it', () => {
    const ids = tenIds();
    const mk = () => VM.bestTeams(withEntry({ pokemon: ids.slice(0, 6), mustBring: [ids[4], ids[5]] }), 'Doubles')[0].slots;
    const start = (seed) => new S.Engine.Battle(S.env, S.data, { seed, teams: [{ name: 'A', slots: mk() }, { name: 'B', slots: mk() }] });
    const bt = start(1);
    assert.deepEqual(bt.getRequest(0).must, [4, 5]);
    assert.match(bt.choose(0, [0, 1, 2, 3]).error, /must be brought/);
    assert.equal(bt.choose(0, [4, 5, 0, 1]).ok, true);
    const agents = { random: S.RandomBot.chooseRandom, heuristic: (b, side, rand) => S.HeuristicAI.choose(b, side, rand) };
    for (const [name, agent] of Object.entries(agents)) {
        for (let seed = 1; seed <= 4; seed++) {
            const b = start(seed); const r = new S.PRNG(seed + name);
            const pick = agent(b, 0, (n) => r.int(n));
            assert.ok(pick.includes(4) && pick.includes(5), name + ' ' + pick);
            assert.equal(b.choose(0, pick).ok, true);
        }
    }
});
