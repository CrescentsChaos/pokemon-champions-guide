/**
 * Team construction + legality validation. Pure logic.
 * Champions legality uses pokemon.json inChampions + Ability[] + Moves[] and items.json inChampions.
 * Formats allowing non-Champions use global move/ability/item rows where species data is unavailable.
 * All formats use moves.json rows and the Champions stat-point rules (66 total / 32 per stat).
 * UMD: Node (require) and browser (window.Sim.Team).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./data.js'), require('./paste.js'));
    else { root.Sim = root.Sim || {}; root.Sim.Team = factory(root.Sim.Data, root.Sim.Paste); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DataMod, Paste) {
    'use strict';
    const norm = DataMod.norm;
    const EV_TOTAL = 66, EV_PER_STAT = 32;
    const NATURES = ['Hardy', 'Lonely', 'Brave', 'Adamant', 'Naughty', 'Bold', 'Docile', 'Relaxed', 'Impish', 'Lax', 'Timid', 'Hasty', 'Serious', 'Jolly', 'Naive', 'Modest', 'Mild', 'Quiet', 'Bashful', 'Rash', 'Calm', 'Gentle', 'Sassy', 'Careful', 'Quirky'];
    const TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy', 'Stellar'];
    const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
    const HIDDEN_POWER_RE = /^hidden\s*power/i;

    /** Battle types. `format` sets how many Pokemon each side has on the field; bring / leads set Team Preview. */
    const BATTLE_TYPES = {
        doubles: { name: 'Doubles (bring 6, use 4)', format: 'doubles', bring: 4, leads: 2, turnLimit: 100 },
        singles: { name: 'Singles 3v3 (bring 6, use 3)', format: 'singles', bring: 3, leads: 1, turnLimit: 100 },
        singles6: { name: 'Singles 6v6 (casual)', format: 'singles', bring: 6, leads: 1, turnLimit: 300 }
    };
    /** Rules fields for a battle type id (unknown ids mean Doubles). */
    function battleTypeRules(id) {
        const t = BATTLE_TYPES[id] || BATTLE_TYPES.doubles;
        return { format: t.format, bring: t.bring, leads: t.leads, turnLimit: t.turnLimit };
    }
    /** The battle type id a rules object describes. */
    function battleTypeOf(rules) {
        if (!rules || rules.format !== 'singles') return 'doubles';
        return rules.bring > 3 ? 'singles6' : 'singles';
    }
    /** Validate one slot. Returns { errors: [], warnings: [] }. */
    function validateSlot(data, slot, rules) {
        rules = rules || {};
        const allowNonChampions = rules.allowNonChampions === true;
        const errors = []; const warnings = [];
        const label = (slot && (slot.nickname || slot.species)) || 'Pokemon';
        const sp = data.species(slot.species);
        if (!sp) { errors.push(label + ': species "' + slot.species + '" is not in pokemon.json'); return { errors, warnings }; }
        if (!allowNonChampions && !data.isChampionsSpecies(sp)) errors.push(label + ': ' + sp.Name + ' is not available in Champions');
        if (Array.isArray(rules.availablePokemon) && !rules.availablePokemon.map(norm).includes(norm(sp.Name))) {
            errors.push(label + ': ' + sp.Name + ' is not allowed in ' + (rules.formatName || 'this format'));
        }
        if (data.isMegaForme(sp)) errors.push(label + ': ' + sp.Name + ' is a Mega forme; bring the base species holding its Mega Stone');
        const abilities = Array.isArray(sp.Ability) ? sp.Ability : (sp.Ability ? [sp.Ability] : []);
        if (!abilities.length && !allowNonChampions) errors.push(label + ': ' + sp.Name + ' has no abilities in the data, so it cannot battle yet');
        if ((!Array.isArray(sp.Moves) || !sp.Moves.length) && !allowNonChampions) errors.push(label + ': ' + sp.Name + ' has no move pool in the data, so it cannot battle yet');
        if (slot.ability) {
            if (abilities.length && !abilities.map(norm).includes(norm(slot.ability))) errors.push(label + ': ability "' + slot.ability + '" is not legal for ' + sp.Name + ' (' + (abilities.join(', ') || 'none') + ')');
            else if (!abilities.length && allowNonChampions && !data.ability(slot.ability)) errors.push(label + ': ability "' + slot.ability + '" has no row in abilities.json');
            else if (!data.ability(slot.ability)) warnings.push(label + ': ability "' + slot.ability + '" has no row in abilities.json');
        } else if (abilities.length || allowNonChampions) {
            errors.push(label + ': no Ability line (the simulator does not guess a default ability)');
        }
        if (slot.item) {
            const it = data.item(slot.item);
            if (!it) errors.push(label + ': item "' + slot.item + '" is not in items.json');
            else if (!allowNonChampions && it.inChampions !== true) errors.push(label + ': item "' + it.name + '" is not available in Champions');
        }
        const moves = (slot.moves || []).filter(Boolean);
        if (moves.length < 1) errors.push(label + ': needs at least one move');
        if (moves.length > 4) errors.push(label + ': has more than 4 moves');
        const seen = new Set();
        moves.forEach((m) => {
            const key = norm(m);
            if (seen.has(key)) errors.push(label + ': duplicate move ' + m);
            seen.add(key);
            if (HIDDEN_POWER_RE.test(m)) { errors.push(label + ': ' + m + ' is not allowed (Hidden Power is treated as illegal)'); return; }
            if (!data.move(m)) { errors.push(label + ': move "' + m + '" has no row in moves.json'); return; }
            if (Array.isArray(sp.Moves) && sp.Moves.length && !sp.Moves.map(norm).includes(key)) errors.push(label + ': ' + m + ' is not in ' + sp.Name + "'s move pool");
        });
        const evs = Object.assign({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }, slot.evs || {});
        let total = 0;
        STATS.forEach((k) => {
            const v = evs[k];
            if (!Number.isInteger(v) || v < 0) errors.push(label + ': invalid ' + k + ' stat points (' + v + ')');
            else { total += v; if (v > EV_PER_STAT) errors.push(label + ': ' + k + ' has ' + v + ' stat points (max ' + EV_PER_STAT + ')'); }
        });
        if (total > EV_TOTAL) errors.push(label + ': ' + total + ' total stat points (max ' + EV_TOTAL + ')');
        const ivs = Object.assign({ hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }, slot.ivs || {});
        STATS.forEach((k) => { if (!Number.isInteger(ivs[k]) || ivs[k] < 0 || ivs[k] > 31) errors.push(label + ': invalid ' + k + ' IV (' + ivs[k] + ')'); });
        if (slot.nature && !NATURES.map(norm).includes(norm(slot.nature))) errors.push(label + ': unknown nature "' + slot.nature + '"');
        if (slot.tera && !TYPES.map(norm).includes(norm(slot.tera))) errors.push(label + ': unknown Tera type "' + slot.tera + '"');
        if (slot.level != null && slot.level !== 50) warnings.push(label + ': level ' + slot.level + ' will be set to 50');
        const stone = slot.item && data.megaStones.get(norm(slot.item));
        if (stone && !data.megaFormeFor(sp.Name, slot.item)) warnings.push(label + ': ' + slot.item + ' cannot Mega Evolve ' + sp.Name);
        return { errors, warnings };
    }

    /** Validate a whole team (array of slots). rules: { bring, itemClause, speciesClause, availablePokemon, allowNonChampions } */
    function validateTeam(data, slots, rules) {
        rules = Object.assign({ bring: 4, itemClause: true, speciesClause: true }, rules || {});
        const errors = []; const warnings = [];
        if (!Array.isArray(slots) || !slots.length) return { ok: false, errors: ['Team is empty'], warnings };
        if (slots.length > 6) errors.push('A team has at most 6 Pokemon (got ' + slots.length + ')');
        if (slots.length < rules.bring) errors.push('Need at least ' + rules.bring + ' Pokemon to bring (got ' + slots.length + ')');
        const species = new Map(); const items = new Map();
        slots.forEach((s) => {
            const r = validateSlot(data, s, rules);
            errors.push(...r.errors); warnings.push(...r.warnings);
            const sp = data.species(s.species);
            if (sp && rules.speciesClause) {
                const key = sp.id != null ? 'id' + sp.id : norm(sp.Name);
                if (species.has(key)) errors.push('Species clause: ' + sp.Name + ' and ' + species.get(key) + ' share a Pokedex number');
                else species.set(key, sp.Name);
            }
            if (s.item && rules.itemClause) {
                const key = norm(s.item);
                if (items.has(key)) errors.push('Item clause: ' + s.item + ' is held by both ' + items.get(key) + ' and ' + s.species);
                else items.set(key, s.species);
            }
        });
        const musts = slots.filter((s) => s.mustBring).length;
        if (musts > rules.bring) errors.push(musts + ' Pokemon are marked must bring, but only ' + rules.bring + ' are brought in this battle type');
        return { ok: errors.length === 0, errors, warnings };
    }

    /** Build a slot from a builds.json record (PokePaste text). */
    function slotsFromBuild(build) {
        const r = Paste.parseTeam(build.build);
        const slot = r.slots[0] || null;
        if (slot && build.pokemon && norm(slot.species) !== norm(build.pokemon)) slot.warnings.push('paste header "' + slot.species + '" differs from record "' + build.pokemon + '"');
        return { slot, warnings: r.warnings };
    }

    /** Status of a library build: { legal, errors, slot } (used to disable illegal builds in the picker). */
    function buildStatus(data, build, rules) {
        const { slot } = slotsFromBuild(build);
        if (!slot) return { legal: false, errors: ['Build has no readable Pokemon'], slot: null };
        // For a lone build, species/item clauses cannot trigger and the team-size rule does not apply.
        const r = validateSlot(data, slot, rules);
        return { legal: r.errors.length === 0, errors: r.errors, slot };
    }
    return { BATTLE_TYPES, battleTypeRules, battleTypeOf, validateSlot, validateTeam, slotsFromBuild, buildStatus, EV_TOTAL, EV_PER_STAT, NATURES, TYPES };
});
