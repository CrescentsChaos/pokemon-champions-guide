/* Move Dex page logic */
(() => {
    const D = DexShared;
    let allMoves = [], allPokemon = [], filtered = [], toolbar = null;
    const $ = (id) => document.getElementById(id);
    const grid = $('dex-grid'), meta = $('dex-results-meta'), sentinel = $('dex-sentinel');
    const modal = D.bindModal('dex-detail-modal', 'dex-close-modal');
    const pager = D.createPager(grid, sentinel, createCard, 30);

    async function init() {
        const qParam = new URLSearchParams(location.search).get('q');
        if (qParam && $('dex-search')) $('dex-search').value = qParam;   // from global search / links
        $('dex-nav-slot').innerHTML = D.renderNav('move');
        D.fillTypeSelect($('filter-type'));
        D.skeletons(grid, 6);
        try {
            const cb = '?v=10.0.1';
            [allMoves, allPokemon] = await Promise.all([
                D.fetchJson(D.ASSET_PREFIX + 'assets/moves.json' + cb),
                D.fetchJson(D.ASSET_PREFIX + 'assets/pokemon.json' + cb)
            ]);
        } catch (err) { console.error(err); D.errorState(grid, 'moves', init); return; }
        D.clearBusy(grid);
        buildLearners();
        fillSelect($('filter-tag'), D.MOVE_TAGS);
        fillSelect($('filter-gen'), [...new Set(allMoves.map(m => m.generation).filter(Boolean))].sort());
        if (!toolbar) toolbar = D.initToolbar({ onChange: applyFilters });
        applyFilters();
    }
    function fillSelect(sel, values) {
        values.forEach(v => { const o = document.createElement('option'); o.value = v; o.textContent = v; sel.appendChild(o); });
    }
    function buildLearners() {
        const byMove = new Map();
        allPokemon.forEach(p => (Array.isArray(p.Moves) ? p.Moves : []).forEach(m => {
            const k = D.normalizeKey(m);
            if (!byMove.has(k)) byMove.set(k, []);
            byMove.get(k).push(p);
        }));
        allMoves.forEach(m => { m.learners = byMove.get(D.normalizeKey(m.name)) || []; });
    }
    function getFilters() {
        const v = (id) => $(id).value;
        return { q: v('dex-search').toLowerCase().trim(), type: v('filter-type'), dmg: v('filter-dmg'), tag: v('filter-tag'), gen: v('filter-gen'),
            damaging: $('filter-damaging').checked, sort: v('sort-primary'), dir: v('sort-dir'), group: v('sort-group') };
    }
    function applyFilters() {
        const f = getFilters();
        filtered = allMoves.filter(m => {
            if (f.q && ![m.name, m.type, m.damage_class, m.short_descripton, ...(m.tags || [])].join(' ').toLowerCase().includes(f.q)) return false;
            if (f.type && (m.type || '').toLowerCase() !== f.type) return false;
            if (f.dmg && (m.damage_class || '').toLowerCase() !== f.dmg.toLowerCase()) return false;
            if (f.tag && !(m.tags || []).includes(f.tag)) return false;
            if (f.gen && m.generation !== f.gen) return false;
            if (f.damaging && !m.power) return false;
            return true;
        });
        const getters = {
            name: m => m.name, type: m => m.type || '', power: m => (m.power != null ? Number(m.power) : -1),
            accuracy: m => (m.accuracy != null ? Number(m.accuracy) : -1), pp: m => (m.pp != null ? Number(m.pp) : -1),
            priority: m => Number(m.priority) || 0, dmg: m => m.damage_class || '', gen: m => m.generation || '',
            learners: m => (m.learners || []).length, id: m => m.id || 0
        };
        filtered = D.sortList(filtered, getters[f.sort] || getters.name, f.dir);
        D.setMeta(meta, { filtered: filtered.length, total: allMoves.length, label: 'moves' });
        if (!filtered.length) {
            pager.reset([]);
            D.emptyState(grid, { title: 'No moves match', hint: 'Try a different search, or clear some filters.', onReset: () => toolbar.reset() });
            return;
        }
        const groupFn = f.group === 'type' ? m => m.type || 'Unknown' : f.group === 'dmg' ? m => m.damage_class || 'Status' : f.group === 'gen' ? m => m.generation || 'Unknown' : null;
        pager.reset(D.withGroups(filtered, groupFn));
    }
    const priorityText = (m) => (m.priority > 0 ? '+' + m.priority : String(m.priority || 0));
    const descOf = (m) => m.short_descripton || m.short_description || '';

    function createCard(move) {
        const card = document.createElement('article');
        card.className = 'dex-card dex-card--move';
        const learners = (move.learners || []).map(p => p.Name);
        const tags = (move.tags || []).slice(0, 3);
        card.innerHTML = `
            <div class="dex-card__head">
                <h3 class="dex-card__name">${D.escapeHtml(move.name)}</h3>
                <div class="dex-card__icons">${D.typeIconHtml(move.type, 26)}${D.dmgClassIconHtml(move.damage_class, 24)}</div>
            </div>
            <div class="dex-facts">
                <div class="dex-fact"><span>Power</span><strong>${move.power ?? '—'}</strong></div>
                <div class="dex-fact"><span>Acc</span><strong>${move.accuracy ?? '—'}</strong></div>
                <div class="dex-fact"><span>PP</span><strong>${move.pp ?? '—'}</strong></div>
                ${move.priority ? `<div class="dex-fact"><span>Priority</span><strong>${priorityText(move)}</strong></div>` : ''}
            </div>
            ${descOf(move) ? `<p class="dex-desc">${D.escapeHtml(descOf(move))}</p>` : ''}
            ${tags.length ? `<div class="dex-tag-row">${tags.map(t => `<span class="dex-tag-chip">${D.escapeHtml(t)}</span>`).join('')}</div>` : ''}
            ${D.spriteRowHtml(learners, 6)}`;
        D.makeActivatable(card, `${move.name}, open details`, () => showDetail(move));
        return card;
    }

    function showDetail(move) {
        const learners = (move.learners || []).map(p => p.Name);
        $('dex-modal-body').innerHTML = `
            <div class="dex-detail">
                <div class="dex-detail__head">
                    ${D.typeIconHtml(move.type, 52)}
                    <div>
                        <h2 id="dex-sheet-title">${D.escapeHtml(move.name)}</h2>
                        <p class="dex-detail__sub">${D.escapeHtml([move.type, move.damage_class, move.generation].filter(Boolean).join(' · '))}</p>
                    </div>
                </div>
                <div class="dex-facts">
                    <div class="dex-fact"><span>Power</span><strong>${move.power ?? '—'}</strong></div>
                    <div class="dex-fact"><span>Accuracy</span><strong>${move.accuracy ?? '—'}</strong></div>
                    <div class="dex-fact"><span>PP</span><strong>${move.pp ?? '—'}</strong></div>
                    <div class="dex-fact"><span>Priority</span><strong>${priorityText(move)}</strong></div>
                </div>
                <p class="dex-desc">${D.escapeHtml(descOf(move) || 'No description.')}</p>
                ${move.tags && move.tags.length ? D.moveTagsHtml(move.tags) : ''}
                <div class="dex-detail__section">
                    <h3>Learned by ${learners.length} Pokémon</h3>
                    ${D.rosterHtml(learners, 'No Pokémon in the dataset learn this move.')}
                </div>
            </div>`;
        modal.open();
    }
    init();
})();
