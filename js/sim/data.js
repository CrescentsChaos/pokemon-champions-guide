/**
 * Data loader/indexes for the simulator. Pure logic, no DOM, no fetch.
 * Feed it the parsed JSON arrays from assets/*.json (see Data.create).
 * UMD: Node (require) and browser (window.Sim.Data).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.Data = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const megaHolderKey = (name) => {
        const key = norm(name);
        return /^tatsugiri(?:droopy|stretchy|curly)$/.test(key) ? 'tatsugiri' : key;
    };

    const MEGA_SUFFIX_RE = /-Mega(-[XYZ])?$/;
    const PRIMAL_SUFFIX_RE = /-Primal$/;
    const PRIMAL_ORBS = {
        redorb: { species: 'groudon', forme: 'Groudon-Primal' },
        blueorb: { species: 'kyogre', forme: 'Kyogre-Primal' }
    };
    const MOVE_MEGA_RULES = {
        rayquaza: { move: 'dragonascent', forme: 'Rayquaza-Mega' }
    };
    // Data problems the stone description cannot resolve (see docs/missing-moves.md, "Other data issues").
    // Drampanite's description says "Mega Diancie" (data typo); Floettite says "Mega Eternal Floette".
    const MEGA_STONE_OVERRIDES = { drampanite: 'Drampa-Mega', floettite: 'Floette-Eternal-Mega' };

    // ---- Pro Team entries (best_teams.json) and trainer sprites ----
    const MAX_TEAM = 6;
    const TRAINER_BASE = 'https://play.pokemonshowdown.com/sprites/trainers/';

    /**
     * Trainer sprite id from what a person typed: "aaron", "Aaron", "aaron.png" or the full Showdown URL.
     * Anything else gives '' (only Showdown's trainer folder is ever loaded, so an online opponent cannot point you elsewhere).
     */
    function trainerSlug(value) {
        let s = String(value == null ? '' : value).trim().toLowerCase();
        s = s.replace(/^(?:https?:\/\/)?play\.pokemonshowdown\.com\/sprites\/trainers\//, '').replace(/\.png$/, '').replace(/\s+/g, '');
        return /^[a-z0-9_-]{1,60}$/.test(s) ? s : '';
    }
    const trainerUrl = (value) => { const s = trainerSlug(value); return s ? TRAINER_BASE + s + '.png' : ''; };

    /**
     * One best_teams.json entry, in either form:
     *   ["01", "02", ...]                                            (more than 6 ids = a pool, 6 are drawn)
     *   { "trainer": "aaron", "pokemon": [...], "mustBring": [...], "include": [...] }
     * mustBring: always among the 6 and must be picked at team preview. include: always among the 6, free to leave behind.
     */
    function teamEntry(raw) {
        const obj = raw && !Array.isArray(raw) && typeof raw === 'object' ? raw : { pokemon: raw };
        const list = (v) => Array.from(new Set((Array.isArray(v) ? v : v == null || v === '' ? [] : [v]).map(String)));
        const mustBring = list(obj.mustBring), include = list(obj.include).filter((id) => !mustBring.includes(id));
        // a plain list of up to 6 is kept exactly as written, so the team checks still report a repeated id
        const written = (Array.isArray(obj.pokemon) ? obj.pokemon : []).map(String);
        const pool = written.length && written.length <= MAX_TEAM ? written : list(obj.pokemon);
        mustBring.concat(include).forEach((id) => { if (!pool.includes(id)) pool.push(id); });
        return { pool, mustBring, include, trainer: trainerSlug(obj.trainer) };
    }

    /**
     * The ids (at most 6, in pool order) that make up a team drawn from a pool.
     * mustBring and include ids are always taken. The rest are random and respect the species and item clauses.
     * o: { rand(n), info(id) -> { species, item } | null (null = cannot be drawn), speciesClause, itemClause }
     */
    function drawTeam(entry, o) {
        const pool = entry.pool;
        if (pool.length <= MAX_TEAM) return pool.slice();
        o = o || {};
        const rand = o.rand || (() => 0), info = o.info || (() => ({}));
        const fixed = entry.mustBring.concat(entry.include);
        const rest = pool.filter((id) => !fixed.includes(id) && info(id));
        const want = Math.min(MAX_TEAM, fixed.length + rest.length);
        let best = fixed.slice();
        // greedy fill over a shuffled pool; retried because an early pick can block the clauses for later ones
        for (let attempt = 0; attempt < 200 && best.length < want; attempt++) {
            const order = rest.slice();
            for (let i = order.length - 1; i > 0; i--) { const j = rand(i + 1); const t = order[i]; order[i] = order[j]; order[j] = t; }
            const species = new Set(), items = new Set(), got = [];
            const take = (id, forced) => {
                const m = info(id) || {};
                if (!forced && ((o.speciesClause !== false && m.species && species.has(m.species)) || (o.itemClause !== false && m.item && items.has(m.item)))) return;
                if (m.species) species.add(m.species);
                if (m.item) items.add(m.item);
                got.push(id);
            };
            fixed.forEach((id) => take(id, true));
            order.forEach((id) => { if (got.length < MAX_TEAM) take(id, false); });
            if (got.length > best.length) best = got;
        }
        return pool.filter((id) => best.includes(id));
    }

    function create(raw, opts) {
        opts = opts || {};
        const warnings = [];
        const D = { warnings, norm };

        // ---- species ----
        const pokemon = raw.pokemon || [];
        const speciesByKey = new Map();
        pokemon.forEach((p) => { speciesByKey.set(norm(p.Name), p); });
        D.pokemon = pokemon;
        D.species = (name) => speciesByKey.get(norm(name)) || null;
        D.isMegaForme = (p) => !!p && MEGA_SUFFIX_RE.test(p.Name);
        D.isPrimalForme = (p) => !!p && PRIMAL_SUFFIX_RE.test(p.Name);
        D.isMegaOrPrimalForme = (p) => D.isMegaForme(p) || D.isPrimalForme(p);
        D.baseNameOfForme = (p) => p.Name.replace(MEGA_SUFFIX_RE, '').replace(PRIMAL_SUFFIX_RE, '');
        D.isChampionsSpecies = (p) => !!p && p.inChampions === true;

        // ---- moves (first row wins on duplicate names; warn) ----
        const movesByKey = new Map();
        (raw.moves || []).forEach((m) => {
            const k = norm(m.name);
            if (movesByKey.has(k)) { warnings.push('Duplicate move row ignored: ' + m.name + ' (id ' + m.id + '); using id ' + movesByKey.get(k).id); return; }
            movesByKey.set(k, m);
        });
        // moves.json rows sometimes give a single object where the engine expects an array (e.g. Aqua Step statChanges): wrap them
        (raw.moves || []).forEach((m) => { const e = m && m.effects; if (!e) return; ['statChanges', 'status'].forEach((k) => { if (e[k] !== undefined && e[k] !== null && !Array.isArray(e[k])) e[k] = [e[k]]; }); });
        D.moves = raw.moves || [];
        D.uniqueMoves = Array.from(movesByKey.values()); // duplicates removed (first row wins)
        D.move = (name) => movesByKey.get(norm(name)) || null;
        D.moveKey = norm;

        // ---- abilities / items ----
        const abilitiesByKey = new Map((raw.abilities || []).map((a) => [norm(a.name), a]));
        const itemsByKey = new Map((raw.items || []).map((i) => [norm(i.name), i]));
        D.abilities = raw.abilities || [];
        D.items = raw.items || [];
        D.ability = (name) => abilitiesByKey.get(norm(name)) || null;
        D.item = (name) => itemsByKey.get(norm(name)) || null;
        D.isChampionsItem = (name) => { const i = D.item(name); return !!i && i.inChampions === true; };

        // ---- Mega stones -> forme records ----
        // stoneKey -> { stone, formes: [formeRecord...] }  (Meowsticite maps to M/F by holder)
        const megaFormes = pokemon.filter((p) => D.isMegaForme(p) && p.inChampions);
        const formeByKey = new Map(megaFormes.map((p) => [norm(p.Name), p]));
        const stoneMap = new Map();
        D.unresolvedStones = [];
        D.items.filter((i) => i.inChampions === true).forEach((it) => {
            const m = /Mega Evolution of Mega (.+?)\.?$/.exec(it.description || '');
            if (!m) return;
            const key = norm(it.name);
            let formeName = MEGA_STONE_OVERRIDES[key];
            if (!formeName) {
                const parts = m[1].trim().split(/\s+/);
                const last = parts[parts.length - 1];
                if (/^[XYZ]$/.test(last) && parts.length > 1) formeName = parts.slice(0, -1).join('-') + '-Mega-' + last;
                else formeName = parts.join('-') + '-Mega';
            }
            let formes = [];
            if (formeByKey.has(norm(formeName))) formes = [formeByKey.get(norm(formeName))];
            else if (norm(formeName) === 'meowsticmega') formes = ['Meowstic-M-Mega', 'Meowstic-F-Mega'].map((n) => formeByKey.get(norm(n))).filter(Boolean);
            if (!formes.length) { D.unresolvedStones.push(it.name + ' -> ' + formeName); return; }
            stoneMap.set(key, { stone: it.name, formes });
        });
        /** Mega forme record for a holder species + item, or null. Verified: forme's base must be the holder. */
        D.megaFormeFor = (holderName, itemName) => {
            const e = stoneMap.get(norm(itemName));
            if (!e) return null;
            const holderKey = megaHolderKey(holderName);
            for (const f of e.formes) if (megaHolderKey(D.baseNameOfForme(f)) === holderKey) return f;
            return null;
        };
        D.megaStones = stoneMap;
        D.primalOrbs = new Set(Object.keys(PRIMAL_ORBS));
        /** Primal forme record for a holder species + orb item, or null. */
        D.primalFormeFor = (holderName, itemName) => {
            const rule = PRIMAL_ORBS[norm(itemName)];
            if (!rule || norm(holderName) !== rule.species) return null;
            return D.species(rule.forme) || null;
        };
        /** Move-based Mega forme record (e.g. Rayquaza knowing Dragon Ascent), or null. */
        D.moveMegaFormeFor = (holderName, moves) => {
            const rule = MOVE_MEGA_RULES[norm(holderName)];
            if (!rule || !Array.isArray(moves)) return null;
            const hasMove = moves.some((mv) => norm(typeof mv === 'string' ? mv : (mv && (mv.name || (mv.rec && mv.rec.name)))) === rule.move);
            return hasMove ? (D.species(rule.forme) || null) : null;
        };

        // ---- builds / teams ----
        D.builds = raw.builds || [];
        D.buildById = new Map(D.builds.map((b) => [String(b.id), b]));
        D.bestTeams = raw.best_teams || raw.bestTeams || {};
        D.topPokemons = raw.top_pokemons || raw.topPokemons || {};
        return D;
    }

    return { create, norm, MEGA_SUFFIX_RE, MAX_TEAM, trainerSlug, trainerUrl, teamEntry, drawTeam };
});
