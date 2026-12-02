/* Item Dex page logic */
(() => {
    const D = DexShared;
    let allItems = [], allPokemon = [], allBuilds = [], filtered = [], toolbar = null;
    let usageMap = {}, buildMap = {};
    const $ = (id) => document.getElementById(id);
    const grid = $('dex-grid'), meta = $('dex-results-meta'), sentinel = $('dex-sentinel');
    const modal = D.bindModal('dex-detail-modal', 'dex-close-modal');
    const pager = D.createPager(grid, sentinel, createCard, 30);

    async function init() {
        $('dex-nav-slot').innerHTML = D.renderNav('item');
        D.skeletons(grid, 6);
        try {
            const cb = '?v=10.0.1';
            [allItems, allPokemon, allBuilds] = await Promise.all([
                D.fetchJson(D.ASSET_PREFIX + 'assets/items.json' + cb),
                D.fetchJson(D.ASSET_PREFIX + 'assets/pokemon.json' + cb),
                D.fetchJson(D.ASSET_PREFIX + 'assets/builds.json' + cb)
            ]);
        } catch (err) { console.error(err); D.errorState(grid, 'items', init); return; }
        D.clearBusy(grid);
        buildMaps();
        if (!toolbar) toolbar = D.initToolbar({ onChange: applyFilters });
        applyFilters();
    }
    function buildMaps() {
        usageMap = {}; buildMap = {};
        allPokemon.forEach(p => {
            const items = Array.isArray(p.Items) ? p.Items : (p.Items ? [p.Items] : []);
            items.forEach(item => { const k = D.normalizeKey(item); (usageMap[k] = usageMap[k] || new Set()).add(p.Name); });
        });
        allBuilds.forEach(b => {
            const m = ((b.build || '').split('\n')[0] || '').match(/@\s*(.+)$/);
            if (!m) return;
            const k = D.normalizeKey(m[1].trim());
            (buildMap[k] = buildMap[k] || new Set()).add(b.pokemon || 'Unknown');
        });
    }
    function enrich(item) {
        const name = item.name || item.Name || 'Unknown';
        const key = D.normalizeKey(name);
        return { item, name, users: Array.from(new Set([...(usageMap[key] || []), ...(buildMap[key] || [])])).sort(), buildCount: (buildMap[key] || new Set()).size };
    }
    function inferCategory(item) {
        const n = (item.name || '').toLowerCase(), d = (item.description || '').toLowerCase();
        if (n.includes('ite') && !n.includes('eviolite')) return 'Mega Stone';
        if (n.includes('z') || d.includes('z-move') || d.includes('z-power')) return 'Z-Crystal';
        if (n.includes('plate') || n.includes('memory') || n.includes('mask')) return 'Type Item';
        if (n.includes('berry') || d.includes('berry')) return 'Berry';
        if (d.includes('held by')) return 'Held Item';
        return 'Other';
    }
    function applyFilters() {
        const q = $('dex-search').value.toLowerCase().trim();
        const sort = $('sort-primary').value, dir = $('sort-dir').value, group = $('sort-group').value;
        const champions = $('filter-champions').checked, category = $('filter-category').value;
        const base = (champions ? allItems.filter(i => i.inChampions === true) : allItems);
        filtered = base.map(enrich).filter(e => {
            if (category && inferCategory(e.item) !== category) return false;
            if (!q) return true;
            return [e.name, e.item.description, e.users.join(' ')].join(' ').toLowerCase().includes(q);
        });
        const getters = {
            name: e => e.name, pokemon: e => e.users.length, builds: e => e.buildCount,
            category: e => inferCategory(e.item), champions: e => (e.item.inChampions === true ? 1 : 0)
        };
        filtered = D.sortList(filtered, getters[sort] || getters.name, dir);
        D.setMeta(meta, { filtered: filtered.length, total: base.length, label: 'items' });
        if (!filtered.length) {
            pager.reset([]);
            D.emptyState(grid, { title: 'No items match', hint: 'Try a different search or category.', onReset: () => toolbar.reset() });
            return;
        }
        pager.reset(D.withGroups(filtered, group === 'category' ? e => inferCategory(e.item) : null));
    }
    const iconHtml = (name, size) => `<span class="dex-item-icon"><img src="${D.getItemSpriteUrl(name)}" width="${size}" height="${size}" alt="" onerror="DexShared.handleItemError(this,'${D.escapeJs(name)}')"></span>`;

    function createCard(e) {
        const card = document.createElement('article');
        card.className = 'dex-card dex-card--item';
        card.innerHTML = `
            <div class="dex-card__head">
                ${iconHtml(e.name, 32)}
                <div><h3 class="dex-card__name">${D.escapeHtml(e.name)}</h3><span class="dex-count-line">${D.escapeHtml(inferCategory(e.item))}</span></div>
            </div>
            <p class="dex-desc">${D.escapeHtml(e.item.description || '')}</p>
            <span class="dex-count-line">${e.users.length} Pokémon · ${e.buildCount} builds</span>
            ${D.spriteRowHtml(e.users, 6)}`;
        D.makeActivatable(card, `${e.name}, open details`, () => showDetail(e));
        return card;
    }
    function showDetail(e) {
        $('dex-modal-body').innerHTML = `
            <div class="dex-detail">
                <div class="dex-detail__head">
                    ${iconHtml(e.name, 40)}
                    <div>
                        <h2 id="dex-sheet-title">${D.escapeHtml(e.name)}</h2>
                        <p class="dex-detail__sub">${D.escapeHtml(inferCategory(e.item))}${e.item.inChampions ? ' · In Champions' : ''}</p>
                    </div>
                </div>
                <div class="dex-facts">
                    <div class="dex-fact"><span>Pokémon</span><strong>${e.users.length}</strong></div>
                    <div class="dex-fact"><span>Builds</span><strong>${e.buildCount}</strong></div>
                </div>
                <p class="dex-desc">${D.escapeHtml(e.item.description || 'No description.')}</p>
                <div class="dex-detail__section"><h3>Used by</h3>${D.rosterHtml(e.users, 'No Pokémon in the dataset use this item.')}</div>
            </div>`;
        modal.open();
    }
    init();
})();
