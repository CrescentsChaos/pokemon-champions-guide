'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim } = require('./helpers.js');
const S = loadSim(); const { Team, Paste, data } = S;

const GARCH = `Garchomp @ Choice Scarf
Ability: Rough Skin
Level: 50
EVs: 32 Atk / 32 Spe / 2 HP
Jolly Nature
IVs: 0 SpA
- Earthquake
- Dragon Claw
- Rock Slide
- Protect`;

test('PokePaste parser: species, item, ability, level, EVs, IVs, nature, moves, nickname/gender', () => {
    const r = Paste.parseTeam(GARCH + '\n\nBob (Incineroar) (M) @ Sitrus Berry\nAbility: Intimidate\nEVs: 1 HP\n- Fake Out\n');
    assert.equal(r.slots.length, 2);
    const g = r.slots[0];
    assert.deepEqual([g.species, g.item, g.ability, g.level, g.nature], ['Garchomp', 'Choice Scarf', 'Rough Skin', 50, 'Jolly']);
    assert.deepEqual(g.evs, { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 }); assert.equal(g.ivs.spa, 0); assert.equal(g.ivs.atk, 31);
    assert.deepEqual(g.moves, ['Earthquake', 'Dragon Claw', 'Rock Slide', 'Protect']);
    const b = r.slots[1]; assert.deepEqual([b.nickname, b.species, b.gender], ['Bob', 'Incineroar', 'M']);
});

test('parser tolerates garbage: bad level, stray nature text, unknown lines produce warnings, never NaN', () => {
    const r = Paste.parseTeam('Pikachu\nLevel: abc\nTimid Nature   / 0 Atk\nFoo: bar\n- Thunderbolt');
    assert.equal(r.slots[0].level, 50); assert.equal(r.slots[0].nature, 'Timid'); assert.ok(r.warnings.length >= 2);
});

test('legal team passes; each rule violation is reported with a clear message', () => {
    const base = () => Paste.parseTeam(GARCH.replace('Choice Scarf', 'Leftovers')).slots[0];
    const v = (slot, extra) => Team.validateSlot(data, slot).errors.join(' | ') + (extra || '');
    assert.equal(Team.validateSlot(data, base()).errors.length, 0, v(base()));
    let s = base(); s.evs.hp = 40; assert.match(v(s), /max 32/);
    s = base(); s.evs = { hp: 32, atk: 32, def: 32, spa: 0, spd: 0, spe: 0 }; assert.match(v(s), /total stat points/);
    s = base(); s.moves = ['Earthquake', 'Hidden Power Fire']; assert.match(v(s), /Hidden Power/);
    s = base(); s.moves = ['Splash']; assert.match(v(s), /not in .*move pool|no row in moves.json/);
    s = base(); s.ability = 'Levitate'; assert.match(v(s), /ability "Levitate" is not legal/);
    s = base(); s.ability = ''; assert.match(v(s), /no Ability line/);
    s = base(); s.item = 'Not An Item'; assert.match(v(s), /not in items.json/);
    s = base(); s.species = 'Flutter Mane'; assert.match(v(s), /not available in Champions|not in pokemon.json/);
    s = base(); s.species = 'Venusaur-Mega'; assert.match(v(s), /Mega forme/);
    s = base(); s.nature = 'Silly'; assert.match(v(s), /unknown nature/);
    s = base(); s.moves = []; assert.match(v(s), /at least one move/);
    s = base(); s.moves = ['Earthquake', 'Earthquake']; assert.match(v(s), /duplicate move/);
});

test('Anything Goes accepts non-Champions species with globally defined sets and items', () => {
    const bulbasaur = Paste.parseTeam('Bulbasaur @ Ability Shield\nAbility: Overgrow\n- Tackle').slots[0];
    const championsErrors = Team.validateSlot(data, bulbasaur).errors.join(' | ');
    assert.match(championsErrors, /not available in Champions/);
    assert.match(championsErrors, /no abilities in the data/);
    assert.match(championsErrors, /no move pool in the data/);
    assert.match(championsErrors, /item "Ability Shield" is not available in Champions/);

    const rules = { allowNonChampions: true, availablePokemon: ['Bulbasaur'], itemClause: false, speciesClause: false };
    const validation = Team.validateTeam(data, Array.from({ length: 4 }, () => Object.assign({}, bulbasaur)), rules);
    assert.equal(validation.ok, true, validation.errors.join(' | '));

    const battle = new S.Engine.Battle(S.env, data, {
        rules,
        teams: [{ slots: Array.from({ length: 4 }, () => Object.assign({}, bulbasaur)) }, { slots: Array.from({ length: 4 }, () => Object.assign({}, bulbasaur)) }]
    });
    assert.equal(battle.sides[0].team[0].speciesRec.Name, 'Bulbasaur');
    assert.equal(battle.sides[0].team[0].ability, 'Overgrow');
});

test('team rules: species clause, item clause, team size', () => {
    const mk = (sp, item, moves, ab) => ({ species: sp, item, ability: ab, level: 50, nature: 'Hardy', evs: {}, ivs: {}, moves });
    const t = [mk('Garchomp', 'Leftovers', ['Protect'], 'Rough Skin'), mk('Incineroar', 'Leftovers', ['Protect'], 'Intimidate'), mk('Garchomp', '', ['Protect'], 'Rough Skin'), mk('Venusaur', '', ['Protect'], 'Overgrow')];
    const r = Team.validateTeam(data, t); const e = r.errors.join(' | ');
    assert.match(e, /Item clause/); assert.match(e, /Species clause/);
    assert.match(Team.validateTeam(data, t.slice(0, 2)).errors.join(' '), /at least 4/);
    const anythingGoes = Team.validateTeam(data, t, { itemClause: false, speciesClause: false, availablePokemon: ['Garchomp', 'Incineroar', 'Venusaur'] });
    assert.equal(anythingGoes.ok, true, anythingGoes.errors.join(' | '));
    const restricted = Team.validateTeam(data, t, { availablePokemon: ['Garchomp'] });
    assert.match(restricted.errors.join(' | '), /not allowed in this format/);
});

test('library builds: status split into legal / disabled with reasons', () => {
    const dbl = data.builds.filter((b) => b.format === 'Doubles');
    const st = dbl.map((b) => Team.buildStatus(data, b));
    const legal = st.filter((s) => s.legal).length;
    assert.ok(legal > 250 && legal < dbl.length, 'legal=' + legal + ' of ' + dbl.length);
    st.filter((s) => !s.legal).forEach((s) => assert.ok(s.errors.length > 0));
    // best_teams
    Object.values(data.bestTeams.Doubles).forEach((raw) => require('../../js/sim/data.js').teamEntry(raw).pool.forEach((id) => assert.ok(data.buildById.get(String(id)), 'best team build ' + id + ' exists')));
});

test('engine rejects illegal teams with the validator messages', () => {
    const bad = Paste.parseTeam(GARCH.replace('Jolly', 'Silly')).slots;
    assert.throws(() => new S.Engine.Battle(S.env, data, { teams: [{ slots: bad }, { slots: bad }] }), /Illegal team/);
});
