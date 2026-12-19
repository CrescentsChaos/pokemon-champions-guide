/* Pokédex page logic */
(() => {
    const D = DexShared;
    const PAGE_SIZE = 24;
    const MOVES_PREVIEW = 8;

    let allPokemon = [], allMoves = [], abilitiesMap = {};
    let filtered = [], viewMode = 'grid', toolbar = null;

    const grid = document.getElementById('dex-grid');
    const meta = document.getElementById('dex-results-meta');
    const sentinel = document.getElementById('dex-sentinel');
    const modal = D.bindModal('dex-detail-modal', 'dex-close-modal');
    const pager = D.createPager(grid, sentinel, (p) => (viewMode === 'list' ? createRow(p) : createCard(p)), PAGE_SIZE);

    const $ = (id) => document.getElementById(id);
    const STATS = [
        { key: 'hp', label: 'HP', full: 'HP', get: p => p.HP },
        { key: 'atk', label: 'Atk', full: 'Attack', get: p => p.Attack },
        { key: 'def', label: 'Def', full: 'Defense', get: p => p.Defense },
        { key: 'spa', label: 'SpA', full: 'Sp. Attack', get: p => p['Sp.Atk'] },
        { key: 'spd', label: 'SpD', full: 'Sp. Defense', get: p => p['Sp.Def'] },
        { key: 'spe', label: 'Spe', full: 'Speed', get: p => p.Speed }
    ];

    async function init() {
        $('dex-nav-slot').innerHTML = D.renderNav('pokemon');
        D.fillTypeSelect($('filter-type'));
        const q = new URLSearchParams(location.search).get('q');
        if (q) $('dex-search').value = q;
        bindView();
        D.skeletons(grid, 8);
        try {
            const cb = '?v=10.0.1';
            const [pokemon, moves, abilities] = await Promise.all([
                D.fetchJson(D.ASSET_PREFIX + 'assets/pokemon.json' + cb),
                D.fetchJson(D.ASSET_PREFIX + 'assets/moves.json' + cb),
                D.fetchJson(D.ASSET_PREFIX + 'assets/abilities.json' + cb)
            ]);
            allPokemon = pokemon; allMoves = moves;
            abilities.forEach(a => { abilitiesMap[D.normalizeKey(a.name)] = a; });
        } catch (err) {
            console.error(err);
            D.errorState(grid, 'Pokémon', init);
            return;
        }
        D.clearBusy(grid);
        const genSel = $('filter-gen');
        [...new Set(allPokemon.map(p => p.Generation).filter(Boolean))].sort().forEach(g => {
            const o = document.createElement('option'); o.value = g; o.textContent = g; genSel.appendChild(o);
        });
        if (!toolbar) toolbar = D.initToolbar({ onChange: applyFilters });
        applyFilters();
    }

    function bindView() {
        const gridBtn = $('view-grid'), listBtn = $('view-list');
        const set = (mode) => {
            if (mode === viewMode) return;
            viewMode = mode;
            gridBtn.setAttribute('aria-pressed', mode === 'grid');
            listBtn.setAttribute('aria-pressed', mode === 'list');
            grid.classList.toggle('dex-grid--list', mode === 'list');
            if (allPokemon.length) applyFilters();
        };
        gridBtn.addEventListener('click', () => set('grid'));
        listBtn.addEventListener('click', () => set('list'));
    }

    function getFilters() {
        const v = (id) => $(id).value;
        return {
            q: v('dex-search').toLowerCase().trim(),
            type: v('filter-type'), gen: v('filter-gen'),
            ability: v('filter-ability').toLowerCase().trim(),
            move: v('filter-move').toLowerCase().trim(),
            champions: $('filter-champions').checked,
            legendary: $('filter-legendary').checked,
            sort: v('sort-primary'), dir: v('sort-dir'), group: v('sort-group')
        };
    }

    function applyFilters() {
        const f = getFilters();
        const base = f.champions ? allPokemon.filter(p => p.inChampions === true) : allPokemon;
        filtered = base.filter(p => {
            if (f.q) {
                const hay = [p.Name, p.id, p.Type_1, p.Type_2, p.Generation, ...(p.Ability || [])].join(' ').toLowerCase();
                if (!hay.includes(f.q)) return false;
            }
            if (f.type && p.Type_1?.toLowerCase() !== f.type && p.Type_2?.toLowerCase() !== f.type) return false;
            if (f.gen && p.Generation !== f.gen) return false;
            if (f.legendary && !p.Is_Legendary && !p.Is_Mythical && !p.Is_Pseudo_Legendary) return false;
            if (f.ability && !(Array.isArray(p.Ability) ? p.Ability : []).some(a => a.toLowerCase().includes(f.ability))) return false;
            if (f.move && !(Array.isArray(p.Moves) ? p.Moves : []).some(m => m.toLowerCase().includes(f.move))) return false;
            return true;
        });
        const getters = {
            id: p => p.id, name: p => p.Name, total: p => p.Total_Stats || 0,
            hp: p => p.HP || 0, atk: p => p.Attack || 0, def: p => p.Defense || 0,
            spa: p => p['Sp.Atk'] || 0, spd: p => p['Sp.Def'] || 0, spe: p => p.Speed || 0,
            weight: p => parseFloat(p['Weight{kg}']) || 0, height: p => parseFloat(p['Height(m)']) || 0,
            gen: p => p.Generation || '', type: p => p.Type_1 || ''
        };
        filtered = D.sortList(filtered, getters[f.sort] || getters.id, f.dir);
        D.setMeta(meta, { filtered: filtered.length, total: base.length, label: 'Pokémon' });

        if (!filtered.length) {
            pager.reset([]);
            D.emptyState(grid, { title: 'No Pokémon match', hint: 'Try a different search, or clear some filters.', onReset: () => toolbar.reset() });
            return;
        }
        const groupFn = f.group === 'type' ? p => p.Type_1 : f.group === 'gen' ? p => p.Generation || 'Unknown' : null;
        pager.reset(D.withGroups(filtered, groupFn));
    }

    const hasTypes = (p) => [p.Type_1, p.Type_2].filter(t => t && t !== 'None');
    function typeIcons(p, size) { return hasTypes(p).map(t => D.typeIconHtml(t, size)).join(''); }
    function stageHtml(p) {
        const types = hasTypes(p);
        return `<div class="dex-stage" style="--t1:${D.typeColor(types[0])}">${D.spriteImgHtml(p.Name)}</div>`;
    }
    function tagFor(p) {
        if (p.Is_Mythical) return 'Mythical';
        if (p.Is_Legendary) return 'Legendary';
        if (p.Is_Pseudo_Legendary) return 'Pseudo-legendary';
        return '';
    }
    function stripHtml(p) {
        const vals = STATS.map(s => Number(s.get(p)) || 0);
        const peak = Math.max(...vals);
        return `<div class="dex-strip" role="img" aria-label="${STATS.map((s, i) => `${s.full} ${vals[i]}`).join(', ')}">${STATS.map((s, i) =>
            `<div class="dex-strip__cell${vals[i] === peak ? ' is-peak' : ''}" style="--v:${Math.min(1, vals[i] / 255).toFixed(3)}"><span class="dex-strip__k">${s.label}</span><span class="dex-strip__v">${vals[i]}</span><i class="dex-strip__bar"></i></div>`
        ).join('')}</div>`;
    }

    function createCard(p) {
        const card = document.createElement('article');
        card.className = 'dex-card';
        const tag = tagFor(p);
        const showChamp = !$('filter-champions').checked && p.inChampions;
        card.innerHTML = `
            <div class="dex-card__top">
                <span class="dex-card__id">#${String(p.id).padStart(4, '0')}</span>
                <div class="dex-card__types">${typeIcons(p, 22)}</div>
            </div>
            ${stageHtml(p)}
            <h3 class="dex-card__name">${D.escapeHtml(D.formatPokemonName(p.Name))}</h3>
            <div class="dex-card__meta">
                <span class="dex-bst"><b>${p.Total_Stats || '—'}</b> BST</span>
                ${tag ? `<span class="dex-tag">${tag}</span>` : showChamp ? '<span class="dex-tag dex-tag--soft">Champions</span>' : ''}
            </div>
            ${stripHtml(p)}`;
        D.makeActivatable(card, `${D.formatPokemonName(p.Name)}, open details`, () => showDetail(p));
        return card;
    }

    function createRow(p) {
        const row = document.createElement('article');
        row.className = 'dex-row';
        const tag = tagFor(p);
        row.innerHTML = `
            ${stageHtml(p)}
            <div class="dex-row__main">
                <h3 class="dex-card__name">${D.escapeHtml(D.formatPokemonName(p.Name))}</h3>
                <div class="dex-row__sub"><span>#${String(p.id).padStart(4, '0')}</span>${typeIcons(p, 18)}${tag ? `<span class="dex-tag">${tag}</span>` : ''}</div>
            </div>
            ${stripHtml(p)}
            <div class="dex-row__bst" title="Base stat total">${p.Total_Stats || '—'}</div>`;
        D.makeActivatable(row, `${D.formatPokemonName(p.Name)}, open details`, () => showDetail(p));
        return row;
    }

    /* ───────── Detail ───────── */
    const findMove = (name) => { const k = D.normalizeKey(name); return allMoves.find(m => D.normalizeKey(m.name) === k); };
    function bstTier(total) {
        const v = Number(total) || 0;
        if (v >= 670) return 'Restricted / legendary tier';
        if (v >= 600) return 'Pseudo-legendary tier';
        if (v >= 535) return 'Strong competitive total';
        if (v >= 480) return 'Viable competitive total';
        if (v >= 420) return 'Support / niche total';
        return 'Below typical competitive total';
    }
    function matchupChip(e) {
        const label = e.mult === 0 ? '0×' : e.mult === 0.25 ? '¼×' : e.mult === 0.5 ? '½×' : e.mult >= 4 ? '4×' : `${e.mult}×`;
        return `<span class="pkd-matchup-chip" style="--chip:${D.typeColor(e.type)}" title="${D.escapeHtml(e.type)} deals ${label} damage">${D.typeIconHtml(e.type, 18, true)}<span>${D.escapeHtml(e.type)}</span><em>${label}</em></span>`;
    }
    function matchupGroup(title, entries) {
        if (!entries.length) return '';
        return `<div><div class="pkd-matchup-group__head"><span>${title}</span><span>${entries.length}</span></div><div class="pkd-matchup-chips">${entries.map(matchupChip).join('')}</div></div>`;
    }

    function showDetail(p) {
        const body = $('dex-modal-body');
        const abilities = Array.isArray(p.Ability) ? p.Ability : [];
        const moves = Array.isArray(p.Moves) ? p.Moves : [];
        const items = Array.isArray(p.Items) ? p.Items : [];
        const teammates = Array.isArray(p.Teammates) ? p.Teammates : [];
        const types = hasTypes(p);
        const c1 = D.typeColor(types[0]);
        const c2 = types[1] ? D.typeColor(types[1]) : c1;
        const matchups = D.getDefensiveMatchups(types);
        const enc = encodeURIComponent(p.Name);

        const badges = [];
        if (p.Is_Legendary) badges.push('Legendary');
        if (p.Is_Mythical) badges.push('Mythical');
        if (p.Is_Pseudo_Legendary) badges.push('Pseudo-legendary');
        if (p.Is_Baby) badges.push('Baby');
        if (p.Past_Type) badges.push(`Past type: ${p.Past_Type}`);
        if (p.inChampions) badges.unshift('In Champions');

        const vals = STATS.map(s => Number(s.get(p)) || 0);
        const peak = Math.max(...vals, 1);
        const statsHtml = STATS.map((s, i) => `
            <div class="pkd-stat${vals[i] === peak ? ' pkd-stat--peak' : ''}" title="${s.full}">
                <span class="pkd-stat__label">${s.label}</span>
                <div class="pkd-stat__bar"><span class="pkd-stat__fill" style="--v:${Math.min(1, vals[i] / 255).toFixed(3)}"></span></div>
                <span class="pkd-stat__val">${s.get(p) ?? '—'}</span>
            </div>`).join('');

        const abilityHtml = abilities.map((a, i) => {
            const m = abilitiesMap[D.normalizeKey(a)];
            const desc = m?.description || m?.short_description || 'No description available.';
            return `<article class="pkd-ability">${abilities.length > 1 ? `<span class="pkd-ability__slot">Ability ${i + 1}</span>` : ''}<h4>${D.escapeHtml(a)}</h4><p>${D.escapeHtml(desc)}</p></article>`;
        }).join('') || '<p class="pkd-empty-note">No ability data.</p>';

        const resolved = moves.map(n => {
            const m = findMove(n) || { name: n, type: 'Normal', damage_class: 'Status' };
            return { ...m, _name: m.name || n };
        }).sort((a, b) => {
            const sa = types.some(t => D.capitalizeType(t) === D.capitalizeType(a.type)) ? 1 : 0;
            const sb = types.some(t => D.capitalizeType(t) === D.capitalizeType(b.type)) ? 1 : 0;
            return sa !== sb ? sb - sa : (Number(b.power) || 0) - (Number(a.power) || 0);
        });
        const cls = (m) => (m.damage_class || 'Status').toLowerCase();
        const counts = { all: resolved.length, physical: 0, special: 0, status: 0 };
        resolved.forEach(m => { counts[cls(m)] = (counts[cls(m)] || 0) + 1; });

        const movesHtml = resolved.map(m => {
            const desc = m.short_descripton || m.short_description || m.description || '';
            const stab = types.some(t => D.capitalizeType(t) === D.capitalizeType(m.type));
            return `<article class="pkd-move" data-class="${cls(m)}" data-text="${D.escapeHtml(((m._name || '') + ' ' + (m.type || '')).toLowerCase())}">
                <div class="pkd-move__title"><h4>${D.escapeHtml(m._name)}</h4>${stab ? '<span class="pkd-stab">STAB</span>' : ''}</div>
                <div class="pkd-move__side">${D.typeIconHtml(m.type, 26)}${D.dmgClassIconHtml(m.damage_class, 22)}</div>
                <div class="pkd-move__nums"><span><em>Power</em>${m.power ?? '—'}</span><span><em>Acc</em>${m.accuracy ?? '—'}</span><span><em>PP</em>${m.pp ?? '—'}</span>${m.priority ? `<span><em>Priority</em>${m.priority > 0 ? '+' : ''}${m.priority}</span>` : ''}</div>
                ${desc ? `<p class="pkd-move__desc">${D.escapeHtml(desc)}</p>` : ''}
            </article>`;
        }).join('') || '<p class="pkd-empty-note">No move data.</p>';

        const itemsHtml = items.map(it => `<span class="pkd-pill"><img src="${D.getItemSpriteUrl(it)}" alt="" onerror="DexShared.handleItemError(this,'${D.escapeJs(it)}')">${D.escapeHtml(it)}</span>`).join('');
        const teamHtml = teammates.map(t => `<button type="button" class="pkd-pill" data-species="${D.escapeHtml(t)}">${D.spriteImgHtml(t, 'dex-sprite-mini')}${D.escapeHtml(t)}</button>`).join('');
        const eggGroups = [p.Egg_Group_1, p.Egg_Group_2].filter(Boolean).join(' / ') || '—';
        const tabs = [['all', 'All'], ['physical', 'Physical'], ['special', 'Special'], ['status', 'Status']];

        body.innerHTML = `
        <div class="pkd" style="--t1:${c1};--t2:${c2}">
            <div class="pkd-hero">
                <div class="pkd-hero__glow" aria-hidden="true"></div>
                <div class="pkd-hero__stage">${D.spriteImgHtml(p.Name, 'pkd-sprite')}</div>
                <div class="pkd-hero__copy">
                    <p class="pkd-hero__id">#${String(p.id).padStart(4, '0')}</p>
                    <h2 id="dex-sheet-title" class="pkd-hero__name">${D.escapeHtml(D.formatPokemonName(p.Name))}</h2>
                    <div class="pkd-hero__types">${types.map(t => `<span class="pkd-type-pill" style="--t:${D.typeColor(t)}">${D.typeIconHtml(t, 22, true)}${D.escapeHtml(t)}</span>`).join('')}</div>
                    ${badges.length ? `<div class="pkd-badges">${badges.map(b => `<span class="dex-tag dex-tag--soft">${D.escapeHtml(b)}</span>`).join('')}</div>` : ''}
                </div>
                <div class="pkd-hero__bst"><span>Base stat total</span><div><strong>${p.Total_Stats || '—'}</strong><small>${bstTier(p.Total_Stats)}</small></div></div>
            </div>
            <div class="pkd-actions">
                <a class="dex-btn dex-btn--primary" href="${D.ASSET_PREFIX}counter/?species=${enc}">Find counters</a>
                <a class="dex-btn" href="${D.ASSET_PREFIX}builds/?search=${enc}">Builds</a>
                <a class="dex-btn" href="${D.ASSET_PREFIX}calc/">Calc</a>
                <a class="dex-btn" href="${D.ASSET_PREFIX}compare/">Compare</a>
                ${p.inChampions ? `<a class="dex-btn" href="${D.ASSET_PREFIX}pokemon/${D.pokemonSlug(p.Name)}/">Full page</a>` : ''}
            </div>
            <div class="pkd-layout">
                <div class="pkd-col pkd-col--main">
                    <div class="pkd-panel pkd-panel--stats"><div class="pkd-panel__head"><h3 class="pkd-panel__title">Base stats</h3></div><div class="pkd-stats">${statsHtml}</div></div>
                    <div class="pkd-panel pkd-panel--defense"><div class="pkd-panel__head"><h3 class="pkd-panel__title">Type defense</h3><span class="pkd-panel__meta">Damage taken</span></div>
                        <div class="pkd-matchups">${matchupGroup('Takes 4×', matchups.quad)}${matchupGroup('Takes 2×', matchups.double)}${matchupGroup('Takes ½×', matchups.half)}${matchupGroup('Takes ¼×', matchups.quarter)}${matchupGroup('No damage', matchups.immune)}</div></div>
                    <div class="pkd-panel pkd-panel--moves" id="pkd-moves"><div class="pkd-panel__head"><h3 class="pkd-panel__title">Moves</h3><span class="pkd-panel__meta">${moves.length} · STAB first</span></div>
                        <div class="pkd-move-tools">
                            <input type="search" id="pkd-move-filter" class="dex-input" placeholder="Filter moves" aria-label="Filter moves" autocomplete="off" autocapitalize="off" spellcheck="false">
                            <div class="pkd-move-tabs" role="group" aria-label="Move category">${tabs.map(([k, l]) => `<button type="button" class="dex-chip" data-filter="${k}" aria-pressed="${k === 'all'}">${l} <em>${counts[k] || 0}</em></button>`).join('')}</div>
                        </div>
                        <div class="pkd-move-list" id="pkd-move-list">${movesHtml}</div>
                        <p class="pkd-empty-note" id="pkd-move-empty" hidden>No moves match.</p>
                        <button type="button" class="dex-btn pkd-more" id="pkd-more" hidden></button>
                    </div>
                </div>
                <div class="pkd-col pkd-col--side">
                    <div class="pkd-panel pkd-panel--live" id="pkd-live" aria-live="polite"><div class="pkd-panel__head"><h3 class="pkd-panel__title">Live ladder usage</h3><span class="pkd-panel__meta">Loading…</span></div></div>
                    <div class="pkd-panel pkd-panel--abilities"><div class="pkd-panel__head"><h3 class="pkd-panel__title">${abilities.length > 1 ? 'Abilities' : 'Ability'}</h3></div><div class="pkd-ability-list">${abilityHtml}</div></div>
                    ${items.length ? `<div class="pkd-panel pkd-panel--items"><div class="pkd-panel__head"><h3 class="pkd-panel__title">Common items</h3></div><div class="pkd-pills">${itemsHtml}</div></div>` : ''}
                    ${teammates.length ? `<div class="pkd-panel pkd-panel--team"><div class="pkd-panel__head"><h3 class="pkd-panel__title">Teammates</h3></div><div class="pkd-pills">${teamHtml}</div></div>` : ''}
                    <div class="pkd-panel pkd-panel--profile"><div class="pkd-panel__head"><h3 class="pkd-panel__title">Profile</h3></div>
                        <dl class="pkd-facts">
                            <div class="pkd-fact"><dt>Height</dt><dd>${p['Height(m)'] ?? '—'} m</dd></div>
                            <div class="pkd-fact"><dt>Weight</dt><dd>${p['Weight{kg}'] ?? '—'} kg</dd></div>
                            <div class="pkd-fact pkd-fact--wide"><dt>Generation</dt><dd>${D.escapeHtml(p.Generation || '—')}</dd></div>
                        </dl>
                        <details class="pkd-details"><summary>More details</summary>
                            <dl class="pkd-facts">
                                <div class="pkd-fact"><dt>Catch rate</dt><dd>${p.Capture_Rate ?? '—'}</dd></div>
                                <div class="pkd-fact"><dt>Base friendship</dt><dd>${p.Base_Happiness ?? '—'}</dd></div>
                                <div class="pkd-fact"><dt>Egg cycles</dt><dd>${p.Egg_Cycles ?? '—'}</dd></div>
                                <div class="pkd-fact"><dt>Egg groups</dt><dd>${D.escapeHtml(eggGroups)}</dd></div>
                            </dl>
                        </details>
                    </div>
                </div>
            </div>
        </div>`;

        /* Moves: filter by category / text, show a preview, expand on demand (no inner scroll box) */
        let activeClass = 'all', expanded = false;
        const list = $('pkd-move-list'), empty = $('pkd-move-empty'), more = $('pkd-more'), input = $('pkd-move-filter');
        const cards = Array.from(list.querySelectorAll('.pkd-move'));
        function refreshMoves() {
            const q = input.value.toLowerCase().trim();
            const matches = cards.filter(c => (activeClass === 'all' || c.dataset.class === activeClass) && (!q || c.dataset.text.includes(q)));
            const filtering = activeClass !== 'all' || q;
            const limit = expanded || filtering ? matches.length : MOVES_PREVIEW;
            cards.forEach(c => { c.hidden = true; });
            matches.slice(0, limit).forEach(c => { c.hidden = false; });
            empty.hidden = matches.length > 0 || !cards.length;
            more.hidden = filtering || matches.length <= MOVES_PREVIEW;
            more.textContent = expanded ? 'Show fewer moves' : `Show all ${matches.length} moves`;
        }
        more.addEventListener('click', () => { expanded = !expanded; refreshMoves(); });
        input.addEventListener('input', refreshMoves);
        body.querySelectorAll('.pkd-move-tabs .dex-chip').forEach(tab => tab.addEventListener('click', () => {
            activeClass = tab.dataset.filter;
            body.querySelectorAll('.pkd-move-tabs .dex-chip').forEach(t => t.setAttribute('aria-pressed', t === tab));
            refreshMoves();
        }));
        refreshMoves();

        body.querySelectorAll('button[data-species]').forEach(btn => btn.addEventListener('click', () => {
            const mon = allPokemon.find(x => x.Name === btn.dataset.species);
            if (mon) showDetail(mon);
        }));
        modal.open();
        loadLiveUsage(p);
    }

    /* ---------- live usage from the Champions Battle Data API (rankings + /api/battle rows) ---------- */
    const LIVE_SECTIONS = [
        { cat: 'move', title: 'Moves' },
        { cat: 'item', title: 'Items' },
        { cat: 'ability', title: 'Abilities' },
        { cat: 'nature', title: 'Natures' },
        { cat: 'teammate', title: 'Teammates' },
        { cat: 'spread', title: 'Spreads' }
    ];
    let liveToken = 0, liveFormat = 'Doubles';

    function liveRows(rows, limit) {
        return rows.slice(0, limit).map(r => {
            const pct = Number(r.percentage_value);
            const label = Number.isFinite(pct) ? pct.toFixed(pct % 1 ? 1 : 0) + '%' : (r.percentage || '');
            const w = Number.isFinite(pct) ? Math.max(2, Math.min(100, pct)) : 0;
            return `<li class="pkd-live__row"><span class="pkd-live__name">${D.escapeHtml(String(r.name || ''))}</span><span class="pkd-live__pct">${D.escapeHtml(label)}</span><span class="pkd-live__bar" style="--w:${w}%"></span></li>`;
        }).join('');
    }

    async function loadLiveUsage(p) {
        const panel = $('pkd-live');
        if (!panel || !window.ChampionsAPI) { if (panel) panel.remove(); return; }
        const token = ++liveToken;
        const api = window.ChampionsAPI;
        const fail = (msg) => {
            if (token !== liveToken || !$('pkd-live')) return;
            panel.innerHTML = `<div class="pkd-panel__head"><h3 class="pkd-panel__title">Live ladder usage</h3></div><p class="pkd-empty-note">${D.escapeHtml(msg)}</p>`;
        };
        try { await api.loadTopPokemons(); } catch (e) { /* rank badges are optional */ }
        const results = {};
        await Promise.all(api.FORMATS.map(async f => {
            try { results[f] = await api.getUsage(f, p.Name); } catch (e) { results[f] = null; }
        }));
        if (token !== liveToken || !$('pkd-live')) return;
        const have = api.FORMATS.filter(f => results[f] && (results[f].move.length || results[f].item.length || results[f].teammate.length));
        if (!have.length) { fail('No ladder data for this Pokémon in the current season.'); return; }
        if (!have.includes(liveFormat)) liveFormat = have[0];

        const render = () => {
            const u = results[liveFormat];
            const rank = api.getRankOf(p.Name, liveFormat);
            const sections = LIVE_SECTIONS.filter(sec => u[sec.cat] && u[sec.cat].length).map(sec => `
                <section class="pkd-live__sec"><h4>${sec.title}</h4><ul class="pkd-live__list">${liveRows(u[sec.cat], sec.cat === 'spread' ? 3 : 5)}</ul></section>`).join('');
            panel.innerHTML = `
                <div class="pkd-panel__head"><h3 class="pkd-panel__title">Live ladder usage</h3><span class="pkd-panel__meta">${D.escapeHtml(api.statusLabel())}</span></div>
                <div class="pkd-live__tabs" role="group" aria-label="Format">${have.map(f => `<button type="button" class="dex-chip" data-live-format="${f}" aria-pressed="${f === liveFormat}">${f}</button>`).join('')}${rank ? `<span class="pkd-live__rank" title="Ladder position in ${liveFormat}">#${rank} ${liveFormat}</span>` : ''}</div>
                ${sections}`;
            panel.querySelectorAll('[data-live-format]').forEach(btn => btn.addEventListener('click', () => { liveFormat = btn.dataset.liveFormat; render(); }));
        };
        render();
    }

    init();
})();
