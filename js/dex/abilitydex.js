/* Ability Dex page logic */
(() => {
    const D = DexShared;
    let allAbilities = [], allPokemon = [], filtered = [], toolbar = null;
    const $ = (id) => document.getElementById(id);
    const grid = $('dex-grid'), meta = $('dex-results-meta'), sentinel = $('dex-sentinel');
    const modal = D.bindModal('dex-detail-modal', 'dex-close-modal');
    const pager = D.createPager(grid, sentinel, createCard, 30);

    async function init() {
        $('dex-nav-slot').innerHTML = D.renderNav('ability');
        D.skeletons(grid, 6);
        try {
            const cb = '?v=10.0.1';
            [allAbilities, allPokemon] = await Promise.all([
                D.fetchJson(D.ASSET_PREFIX + 'assets/abilities.json' + cb),
                D.fetchJson(D.ASSET_PREFIX + 'assets/pokemon.json' + cb)
            ]);
        } catch (err) { console.error(err); D.errorState(grid, 'abilities', init); return; }
        D.clearBusy(grid);
        const byAbility = new Map();
        allPokemon.forEach(p => {
            const list = Array.isArray(p.Ability) ? p.Ability : (p.Ability ? [p.Ability] : []);
            list.forEach(a => { const k = D.normalizeKey(a); if (!byAbility.has(k)) byAbility.set(k, []); byAbility.get(k).push(p); });
        });
        allAbilities.forEach(ab => { ab.learners = byAbility.get(D.normalizeKey(ab.name)) || []; });
        if (!toolbar) toolbar = D.initToolbar({ onChange: applyFilters });
        applyFilters();
    }
    function applyFilters() {
        const q = $('dex-search').value.toLowerCase().trim();
        const sort = $('sort-primary').value, dir = $('sort-dir').value, group = $('sort-group').value;
        filtered = allAbilities.filter(ab => {
            if ($('filter-popular').checked && ab.learners.length < 5) return false;
            if (!q) return true;
            return (ab.name || '').toLowerCase().includes(q) || (ab.description || '').toLowerCase().includes(q) ||
                ab.learners.some(p => p.Name.toLowerCase().includes(q));
        });
        const getters = { name: ab => ab.name || '', learners: ab => ab.learners.length, desc: ab => (ab.description || '').length };
        filtered = D.sortList(filtered, getters[sort] || getters.name, dir);
        D.setMeta(meta, { filtered: filtered.length, total: allAbilities.length, label: 'abilities' });
        if (!filtered.length) {
            pager.reset([]);
            D.emptyState(grid, { title: 'No abilities match', hint: 'Try a different search.', onReset: () => toolbar.reset() });
            return;
        }
        const rarity = ab => { const n = ab.learners.length; return n >= 20 ? 'Very common (20+)' : n >= 10 ? 'Common (10–19)' : n >= 3 ? 'Uncommon (3–9)' : 'Rare (1–2)'; };
        pager.reset(D.withGroups(filtered, group === 'rarity' ? rarity : null));
    }
    function createCard(ab) {
        const card = document.createElement('article');
        card.className = 'dex-card dex-card--ability';
        const names = ab.learners.map(p => p.Name);
        card.innerHTML = `
            <div class="dex-card__head"><h3 class="dex-card__name">${D.escapeHtml(ab.name)}</h3><span class="dex-count-line">${names.length} Pokémon</span></div>
            <p class="dex-desc">${D.escapeHtml(ab.description || 'No description available.')}</p>
            ${D.spriteRowHtml(names, 6)}`;
        D.makeActivatable(card, `${ab.name}, open details`, () => showDetail(ab));
        return card;
    }
    function showDetail(ab) {
        const names = ab.learners.map(p => p.Name);
        $('dex-modal-body').innerHTML = `
            <div class="dex-detail">
                <div class="dex-detail__head"><div><h2 id="dex-sheet-title">${D.escapeHtml(ab.name)}</h2><p class="dex-detail__sub">${names.length} Pokémon can have this ability</p></div></div>
                <p class="dex-desc">${D.escapeHtml(ab.description || 'No description.')}</p>
                <div class="dex-detail__section"><h3>Pokémon with ${D.escapeHtml(ab.name)}</h3>${D.rosterHtml(names, 'No Pokémon in the dataset have this ability.')}</div>
            </div>`;
        modal.open();
    }
    init();
})();
