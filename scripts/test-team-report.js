/**
 * Tests for js/team-report.js (Team Analysis).
 * Run: node scripts/test-team-report.js
 * Uses mock species/move data, the real battle engine, and the real analysis.js helpers.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const sandbox = {
    console,
    document: { getElementById: () => null, createElement: () => ({}), head: { appendChild() {} } },
    window: { location: { pathname: '/teambuilder/' } },
    calculateStat(base, iv, ev, level, nature, statKey) {
        const lvl = parseInt(level) || 50;
        const b = parseInt(base) || 0;
        const evPts = parseInt(ev) || 0;
        if (statKey === 'hp') return Math.floor(((2 * b + 31) * lvl) / 100) + lvl + 10 + evPts;
        let v = Math.floor(((2 * b + 31) * lvl) / 100) + 5 + evPts;
        const up = { Jolly: 'spe', Timid: 'spe', Adamant: 'atk', Modest: 'spa', Bold: 'def', Calm: 'spd' };
        const down = { Jolly: 'spa', Timid: 'atk', Adamant: 'spa', Modest: 'atk', Bold: 'atk', Calm: 'atk', Brave: 'spe', Quiet: 'spe', Relaxed: 'spe', Sassy: 'spe' };
        if (up[nature] === statKey) v = Math.floor(v * 1.1);
        if (down[nature] === statKey) v = Math.floor(v * 0.9);
        return v;
    },
    getPokemonAbilities: db => (Array.isArray(db.Ability) ? db.Ability : [db.Ability]).filter(Boolean)
};
vm.createContext(sandbox);
const load = rel => vm.runInContext(fs.readFileSync(path.join(root, rel), 'utf8'), sandbox, { filename: rel });

[
    'js/battle/type-chart.js', 'js/battle/move-index.js', 'js/battle/ability-effects.js', 'js/battle/stat-modifiers.js',
    'js/battle/move-power.js', 'js/battle/field-effects.js', 'js/battle/damage-core.js', 'js/battle/ko-chance.js',
    'js/battle/pokemon-state.js', 'js/damage-calc.js', 'js/analysis.js', 'js/team-report.js'
].forEach(load);

/* ---- mock data ---- */
const mk = (Name, t1, t2, hp, atk, def, spa, spd, spe, ab) => ({
    Name, Type_1: t1, Type_2: t2 || 'None', HP: hp, Attack: atk, Defense: def, 'Sp.Atk': spa, 'Sp.Def': spd, Speed: spe,
    Ability: ab, Total_Stats: hp + atk + def + spa + spd + spe, inChampions: true,
    Moves: ['Tailwind', 'Moonblast', 'Helping Hand', 'Protect', 'Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot', 'Trick Room', 'Dazzling Gleam', 'Psychic', 'Heat Wave', 'Solar Beam', 'Air Slash', 'Earthquake', 'Facade', 'Headlong Rush', 'Dragon Claw', 'Rock Slide', 'Follow Me', 'Icy Wind']
});
const pokemon = [
    mk('Whimsicott', 'Grass', 'Fairy', 60, 67, 85, 77, 75, 116, ['Prankster']),
    mk('Incineroar', 'Fire', 'Dark', 95, 115, 90, 80, 90, 60, ['Intimidate']),
    mk('Hatterene', 'Psychic', 'Fairy', 57, 90, 95, 136, 103, 29, ['Magic Bounce']),
    mk('Charizard', 'Fire', 'Flying', 78, 84, 78, 109, 85, 100, ['Blaze']),
    mk('Charizard-Mega-Y', 'Fire', 'Flying', 78, 104, 78, 159, 115, 100, ['Drought']),
    mk('Ursaluna', 'Ground', 'Normal', 130, 140, 105, 45, 80, 50, ['Guts']),
    mk('Garchomp', 'Dragon', 'Ground', 108, 130, 95, 80, 85, 102, ['Rough Skin']),
    mk('Garchomp-Mega', 'Dragon', 'Ground', 108, 170, 115, 120, 95, 92, ['Sand Force']),
    mk('Amoonguss', 'Grass', 'Poison', 114, 85, 70, 85, 80, 30, ['Regenerator'])
];
const moveRows = [
    ['Tailwind', 'Flying', 0, 'status', 0], ['Moonblast', 'Fairy', 95, 'special', 0], ['Helping Hand', 'Normal', 0, 'status', 5],
    ['Protect', 'Normal', 0, 'status', 4], ['Fake Out', 'Normal', 40, 'physical', 3], ['Flare Blitz', 'Fire', 120, 'physical', 0],
    ['Knock Off', 'Dark', 65, 'physical', 0], ['Parting Shot', 'Dark', 0, 'status', 0], ['Trick Room', 'Psychic', 0, 'status', -7],
    ['Dazzling Gleam', 'Fairy', 80, 'special', 0, ['All Opponents']], ['Psychic', 'Psychic', 90, 'special', 0],
    ['Heat Wave', 'Fire', 95, 'special', 0, ['All Opponents']], ['Solar Beam', 'Grass', 120, 'special', 0], ['Air Slash', 'Flying', 75, 'special', 0],
    ['Earthquake', 'Ground', 100, 'physical', 0, ['All Pokemon']], ['Facade', 'Normal', 70, 'physical', 0], ['Headlong Rush', 'Ground', 120, 'physical', 0],
    ['Dragon Claw', 'Dragon', 80, 'physical', 0], ['Rock Slide', 'Rock', 75, 'physical', 0, ['All Opponents']], ['Follow Me', 'Normal', 0, 'status', 2],
    ['Icy Wind', 'Ice', 55, 'special', 0, ['All Opponents']]
];
sandbox.allPokemon = pokemon;
sandbox.allMoves = moveRows.map(([name, type, power, damage_class, priority, tags]) => ({ name, type, power, damage_class, category: damage_class, priority, tags: tags || [] }));
sandbox.movesMap = {};
sandbox.allMoves.forEach(m => { sandbox.movesMap[m.name.toLowerCase().replace(/[^a-z0-9]/g, '')] = m; });
sandbox.initMoveIndex(sandbox.allMoves);
sandbox.allItems = [];
sandbox.getEffectivePokemonData = (p, list) => {
    const find = n => list.find(x => x.Name.toLowerCase().replace(/[^a-z0-9]/g, '') === n.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (p.item === 'Charizardite Y' && p.species === 'Charizard') return find('Charizard-Mega-Y');
    if (p.item === 'Garchompite' && p.species === 'Garchomp') return find('Garchomp-Mega');
    return find(p.species);
};

const mon = (species, item, ability, moves, extra = {}) => ({
    species, item, ability, level: 50, nature: 'Serious', tera: '', moves,
    evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, ...extra
});

let passed = 0, failed = 0;
const assert = (c, m) => { if (c) passed++; else { failed++; console.error('FAIL:', m); } };
const TR = sandbox.TeamReport;

/* ---- row balancing ---- */
const sizes = n => TR.rowSizes(n, 3);
assert(JSON.stringify(sizes(5)) === '[3,2]', '5 cards -> 3+2');
assert(JSON.stringify(sizes(4)) === '[2,2]', '4 cards -> 2+2');
assert(JSON.stringify(sizes(6)) === '[3,3]', '6 cards -> 3+3');
assert(JSON.stringify(TR.rowSizes(7, 4)) === '[4,3]', '7 cards (max 4) -> 4+3');
assert([1, 2, 3, 4, 5, 6, 7, 8].every(n => sizes(n).every(s => s >= 2 || n === 1)), 'no orphan rows for n>=2');

/* ---- KO parsing ---- */
assert(TR.koInfo('Guaranteed OHKO').n === 1 && TR.koInfo('Guaranteed OHKO').pct === 100, 'parses Guaranteed OHKO');
assert(TR.koInfo('62.5% chance to 2HKO').n === 2 && TR.koInfo('62.5% chance to 2HKO').pct === 62.5, 'parses chance 2HKO');
assert(TR.koInfo('No immediate KO').n === 0, 'no KO');

/* ---- Doubles team: Tailwind + Trick Room tension, two Megas, Tera ignored ---- */
const team = [
    mon('Whimsicott', 'Focus Sash', 'Prankster', ['Tailwind', 'Moonblast', 'Helping Hand', 'Protect'], { nature: 'Timid' }),
    mon('Incineroar', 'Sitrus Berry', 'Intimidate', ['Fake Out', 'Flare Blitz', 'Knock Off', 'Parting Shot']),
    mon('Hatterene', 'Sitrus Berry', 'Magic Bounce', ['Trick Room', 'Dazzling Gleam', 'Psychic', 'Protect'], { nature: 'Quiet', tera: 'Fairy' }),
    mon('Charizard', 'Charizardite Y', 'Blaze', ['Heat Wave', 'Solar Beam', 'Air Slash', 'Protect']),
    mon('Ursaluna', 'Flame Orb', 'Guts', ['Earthquake', 'Facade', 'Headlong Rush', 'Protect'], { nature: 'Brave' }),
    mon('Garchomp', 'Garchompite', 'Rough Skin', ['Earthquake', 'Dragon Claw', 'Rock Slide', 'Protect'], { nature: 'Jolly' })
];
const rep = TR.analyze(team, 'Doubles');
assert(rep.size === 6, 'analyzes 6 mons');
assert(rep.megas.length === 2, 'detects two Mega Stones');
assert(rep.mons[3].isMega && rep.mons[3].ability === 'Drought', 'Mega Charizard uses Mega ability');
assert(rep.mons[3].preMegaSpeed != null, 'keeps pre-Mega speed');
assert(rep.modes.both, 'Tailwind + Trick Room both present');
assert(rep.flags.some(f => /only one can Mega Evolve/.test(f.text)), 'flags multiple Megas');
assert(rep.flags.some(f => /Tera Type set on Hatterene — ignored/.test(f.text)), 'Tera ignored in Champions');
assert(rep.flags.some(f => /Item clause/.test(f.text)), 'duplicate Sitrus Berry flagged');
assert(rep.gaps.some(g => /reverse each other/.test(g.text)), 'TW/TR tension called out');
assert(rep.leads.options.length >= 3, 'lead options generated');
const bad = rep.leads.options.find(o => o.pair.some(m => m.tools.tailwind) && o.pair.some(m => m.tools.trickroom));
assert(!bad || rep.leads.options.indexOf(bad) > 0, 'Tailwind+TR pair is not the top lead');
const top = rep.leads.options[0];
assert(!/conflict/.test(top.mode), 'top lead is not the conflicting pair');
assert(top.backs.length === 2, 'each lead has two backs');
assert(top.backs.every(b => !top.pair.includes(b)), 'backs differ from leads');
assert(!(top.pair.some(m => m.isMega) && top.backs.some(m => m.isMega)), 'does not plan a second Mega');
assert(rep.winCons.length >= 1 && rep.winCons.length <= 4, 'win conditions bounded');

/* ---- rendering ---- */
const html = TR.renderHtml(rep, null);
assert(/data-tr-tab="overview"/.test(html) && /data-tr-tab="roster"/.test(html), 'renders tabs');
assert(!/Terastallize/i.test(html), 'no Terastallize advice in Champions');
assert(!/\bTailwind doubles\b|Snow boosts|Trick Room reverses/i.test(html), 'no rules explanations');
assert((html.match(/class="tr-row/g) || []).length >= 6, 'renders grid rows');

/* ---- threats ---- */
const threats = [
    { name: 'Dragapult', rank: 1, dangerLevel: 'critical', threatSpeed: 170, teamCanHitSE: 1, offensiveChecks: [{ species: 'Garchomp', move: 'Dragon Claw', minPercent: 80, maxPercent: 95, koLabel: '62.5% chance to 2HKO', outspeedsThreat: false, underspeedsThreat: true }],
        defensiveHits: [{ species: 'Whimsicott', move: 'Dragon Darts', maxPercent: 110, koLabel: 'Guaranteed OHKO', threatOutspeeds: true }],
        bestTeamAnswer: { species: 'Garchomp', move: 'Dragon Claw', minPercent: 80, maxPercent: 95, koLabel: '62.5% chance to 2HKO', underspeedsThreat: true }, typeOnlyChecks: [] },
    { name: 'Amoonguss', rank: 4, dangerLevel: 'covered', threatSpeed: 30, teamCanHitSE: 3, offensiveChecks: [{ species: 'Charizard', move: 'Heat Wave', minPercent: 110, maxPercent: 130, koLabel: 'Guaranteed OHKO', outspeedsThreat: true }],
        defensiveHits: [], bestTeamAnswer: { species: 'Charizard', move: 'Heat Wave', minPercent: 110, maxPercent: 130, koLabel: 'Guaranteed OHKO', outspeedsThreat: true }, typeOnlyChecks: [] },
    { name: 'Rotom-Wash', rank: 6, dangerLevel: 'warning', threatSpeed: 86, teamCanHitSE: 0, offensiveChecks: [], defensiveHits: [], bestTeamAnswer: null, typeOnlyChecks: [] }
];
const agg = TR.aggregateThreats(rep, threats);
assert(agg && agg.groups.critical.length === 1 && agg.groups.covered.length === 1, 'groups threats by danger');
assert(agg.per[3].ohko.some(e => e.name === 'Amoonguss'), 'Charizard OHKOs Amoonguss');
assert(agg.per[0].diesTo.some(e => e.name === 'Dragapult' && e.faster), 'Whimsicott dies to faster Dragapult');
assert(agg.per[5].twohko.length === 1, 'Garchomp 2HKO recorded');
const html2 = TR.renderHtml(rep, threats);
assert(/Dragapult/.test(html2) && /Critical meta gaps/.test(html2), 'threat data reaches overview and threats');
for (const t of ['leads', 'speed', 'damage', 'threats', 'roster']) {
    TR.state.tab = t;
    assert(TR.renderHtml(rep, threats).includes(`data-tr-panel="${t}"`), `renders ${t}`);
}
TR.state.speedMode = 'room';
assert(/Trick Room: slowest moves first/.test(TR.renderHtml(rep, threats)), 'Trick Room ladder note');
TR.state.speedMode = 'tailwind';
assert(/×2/.test(TR.renderHtml(rep, threats)), 'Tailwind ladder note');

/* ---- Trick Room with no payoff is not a win condition ---- */
const lonelyRoom = TR.analyze([
    mon('Hatterene', 'Sitrus Berry', 'Magic Bounce', ['Trick Room', 'Psychic', 'Protect', 'Dazzling Gleam'], { nature: 'Quiet' }),
    mon('Whimsicott', 'Focus Sash', 'Prankster', ['Moonblast', 'Helping Hand', 'Protect', 'Icy Wind'], { nature: 'Timid' }),
    mon('Garchomp', 'Life Orb', 'Rough Skin', ['Earthquake', 'Dragon Claw', 'Rock Slide', 'Protect'], { nature: 'Jolly' }),
    mon('Charizard', 'Leftovers', 'Blaze', ['Heat Wave', 'Solar Beam', 'Air Slash', 'Protect'])
], 'Doubles');
assert(lonelyRoom.modes.tr.length === 1, 'one Trick Room setter');
assert(lonelyRoom.modes.trState === 'thin', 'only one slow attacker -> thin room');
assert(!lonelyRoom.winCons.some(w => w.title === 'Trick Room' && !w.weak), 'thin room is not sold as a clean win condition');
assert(lonelyRoom.winCons.some(w => w.title === 'Trick Room' && w.weak), 'thin room is shown as weak');

/* ---- Singles ---- */
const singles = TR.analyze(team.slice(0, 4), 'Singles');
assert(singles.leads.kind === 'singles' && singles.leads.options.length === 3, 'singles openers');
assert(!/Tailwind offense/.test(TR.renderHtml(singles, null)), 'singles has no doubles speed plans');

/* ---- empty ---- */
assert(/Add Pokémon/.test(TR.renderHtml(TR.analyze([], 'Doubles'), null)), 'empty state');

console.log(`team-report: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
