/**
 * Shared utilities for Pokedex, Movedex, Abilitydex, Itemdex
 */
const DexShared = (() => {
    const ASSET_PREFIX = (() => {
        if (window.PCG_ROOT) return window.PCG_ROOT;
        const sub = ['/pokedex/', '/movedex/', '/abilitydex/', '/itemdex/', '/calc/', '/builds/', '/teambuilder/', '/compare/', '/counter/', '/simulator/'];
        return sub.some(d => window.location.pathname.toLowerCase().includes(d)) ? '../' : '';
    })();

    const POKEMON_TYPES = [
        'Normal', 'Fire', 'Water', 'Grass', 'Electric', 'Ice', 'Fighting', 'Poison',
        'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'
    ];

    const MOVE_TAGS = [
        'Contact', 'Sound-Based', 'Punching', 'Biting', 'Pulse', 'Wind', 'Dance',
        'Healing', 'Mental', 'Slicing', 'Ball & Bomb', 'All Opponents', 'All Pokemon'
    ];

    const DAMAGE_CLASSES = ['Physical', 'Special', 'Status'];

    /* Keep in sync with slugify() in scripts/build-seo.js (URLs of the generated pokemon/<slug>/ pages). */
    function pokemonSlug(name) {
        return String(name || '')
            .replace(/\u2640/g, '-f').replace(/\u2642/g, '-m')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/['\u2019.:%]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    function normalizeKey(value) {
        return (value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    }

    function escapeHtml(value) {
        return (value || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function escapeJs(value) {
        return (value || '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '\\"');
    }

    function formatPokemonName(name) {
        return typeof MegaSprites !== 'undefined' && MegaSprites.formatPokemonName
            ? MegaSprites.formatPokemonName(name)
            : String(name || '');
    }

    function normalizeSpriteName(name) {
        let clean = (name || '').toLowerCase()
            .replace(/ /g, '-').replace(/\./g, '').replace(/'/g, '').replace(/:/g, '').replace(/%/g, '')
            .replace(/[^a-z0-9-]/g, '');
        if (clean === 'giratina-altered') clean = 'giratina-origin';
        if (clean === 'mimikyu-disguised') clean = 'mimikyu';
        if (clean.includes('noctowl')) clean = 'noctowl';
        return clean;
    }

    function getSpriteUrl(name, shiny = false, item = '') {
        // Same resolver and fallback order as the Builds page (local mega GIF -> Showdown -> Smogon -> base species)
        if (typeof MegaSprites !== 'undefined' && MegaSprites.spriteUrl) {
            return MegaSprites.spriteUrl(name, { shiny, item, prefix: ASSET_PREFIX });
        }
        const clean = normalizeSpriteName(name);
        const base = shiny ? 'ani-shiny' : 'ani';
        return `https://play.pokemonshowdown.com/sprites/${base}/${clean}.gif`;
    }

    function handleSpriteError(img, species, shiny = false, item = '') {
        if (!species) return;
        if (typeof MegaSprites !== 'undefined' && MegaSprites.spriteError) {
            MegaSprites.spriteError(img, species, { shiny, item, prefix: ASSET_PREFIX });
            return;
        }
        if (img.dataset.fallbackState === 'dead') return;

        const clean = normalizeSpriteName(species);
        const isMegaURL = img.src && (img.src.includes('mega') || img.src.includes('primal')) && !img.src.includes('assets/');

        if (!img.dataset.fallbackState && isMegaURL) {
            img.dataset.fallbackState = 'mega-local';
            if (typeof MegaSprites !== 'undefined' && MegaSprites.applyLocalMegaFallback(img, species)) {
                return;
            }
            let suffix = 'mega';
            if (img.src.includes('mega-x') || img.src.includes('megax')) suffix = 'mega-x';
            else if (img.src.includes('mega-y') || img.src.includes('megay')) suffix = 'mega-y';
            else if (img.src.includes('mega-z') || img.src.includes('megaz')) suffix = 'mega-z';

            const hasSuffix = clean.endsWith(suffix) || clean.endsWith(suffix.replace('-', ''));
            const fileName = hasSuffix ? clean : `${clean.split('-mega')[0]}-${suffix}`;
            img.src = `${ASSET_PREFIX}assets/mega-sprites/${fileName}.gif`;
            if (img.classList.contains('mega-toggle')) img.dataset.mega = img.src;
            return;
        }

        if (img.dataset.fallbackState === 'mega-local') {
            img.dataset.fallbackState = 'smogon';
            const folder = shiny ? 'xy-shiny' : 'xy';
            img.src = `https://www.smogon.com/dex/media/sprites/${folder}/${clean}.gif`;
            return;
        }

        if (!img.dataset.fallbackState) {
            if (typeof MegaSprites !== 'undefined') {
                const formSuffix = MegaSprites.megaFormSuffixFromSpecies(species) || 'mega';
                if (MegaSprites.hasLocalMegaSprite(species, formSuffix)
                    && MegaSprites.applyLocalMegaFallback(img, species, formSuffix)) {
                    img.dataset.fallbackState = 'mega-local';
                    return;
                }
            }
            img.dataset.fallbackState = 'smogon';
            const folder = shiny ? 'xy-shiny' : 'xy';
            img.src = `https://www.smogon.com/dex/media/sprites/${folder}/${clean}.gif`;
            if (img.classList.contains('mega-toggle') && img.dataset.currentSrc === 'base') {
                img.dataset.base = img.src;
            }
            return;
        }

        if (img.dataset.fallbackState === 'smogon') {
            img.dataset.fallbackState = 'alt-showdown';
            let altClean = clean;
            if (altClean.includes('-paldea-')) altClean = altClean.replace('-paldea-', '-');
            else if (altClean.includes('-')) altClean = altClean.replace(/-/g, '');
            img.src = `https://play.pokemonshowdown.com/sprites/${shiny ? 'ani-shiny' : 'ani'}/${altClean}.gif`;
            return;
        }

        img.dataset.fallbackState = 'dead';
        img.src = 'https://play.pokemonshowdown.com/sprites/ani/substitute.gif';
    }

    function getItemSpriteUrl(item) {
        if (!item || item.toLowerCase() === 'none') return '';
        const clean = item.toLowerCase().replace(/[^a-z0-9-]/g, '');
        return `https://www.serebii.net/itemdex/sprites/sv/${clean}.png`;
    }

    function handleItemError(img, item) {
        if (img.dataset.fallback === 'true' || !item) {
            img.style.display = 'none';
            return;
        }
        img.dataset.fallback = 'true';
        const clean = item.toLowerCase().replace(/[^a-z0-9]/g, '');
        img.src = `https://www.serebii.net/itemdex/sprites/${clean}.png`;
        img.style.display = 'block';
    }

    function typeIconHtml(type, size = 28, decorative = false) {
        if (!type || type === 'None') return '';
        const t = type.toLowerCase();
        const alt = decorative ? '' : escapeHtml(type);
        const title = decorative ? '' : ` title="${escapeHtml(type)}"`;
        return `<img src="${ASSET_PREFIX}assets/type-icons/${t}_type.png" class="dex-type-icon" width="${size}" height="${size}" style="width:${size}px;height:${size}px;" alt="${alt}"${title} decoding="async">`;
    }

    function dmgClassBadge(damageClass) {
        const dc = (damageClass || 'Status').toLowerCase();
        const label = dc.charAt(0).toUpperCase() + dc.slice(1);
        return `<span class="dex-dmg-badge dex-dmg-${dc}">${label}</span>`;
    }

    function dmgClassIconHtml(damageClass, size = 20, decorative = false) {
        const dc = (damageClass || 'Status').toLowerCase();
        const fileMap = { physical: 'move-physical', special: 'move-special', status: 'move-status' };
        const file = fileMap[dc] || 'move-status';
        const label = (damageClass || 'Status');
        const alt = decorative ? '' : `${escapeHtml(label)} move`;
        return `<img src="${ASSET_PREFIX}assets/${file}.png" class="dex-dmg-icon" width="${size}" height="${size}" style="width:${size}px;height:${size}px;" alt="${alt}" decoding="async">`;
    }

    function dmgClassIconOnlyHtml(damageClass, size = 24) {
        return dmgClassIconHtml(damageClass, size);
    }

    function dmgClassHtml(damageClass, iconSize = 20) {
        return `<span class="dex-dmg-wrap" title="${escapeHtml(damageClass || 'Status')} category">${dmgClassIconHtml(damageClass, iconSize, true)}<span class="dex-dmg-badge dex-dmg-${(damageClass || 'Status').toLowerCase()}">${escapeHtml(damageClass || 'Status')}</span></span>`;
    }

    function moveTagsHtml(tags) {
        if (!tags || !tags.length) return '';
        return `<div class="dex-tag-row">${tags.map(t =>
            `<span class="dex-tag-chip">${escapeHtml(t)}</span>`
        ).join('')}</div>`;
    }

    function spriteImgHtml(name, className = 'dex-sprite', shiny = false, item = '') {
        const safe = escapeHtml(formatPokemonName(name));
        const js = escapeHtml(escapeJs(name));
        const jsItem = escapeHtml(escapeJs(item));
        return `<img src="${escapeHtml(getSpriteUrl(name, shiny, item))}" alt="${safe}" class="${className}" loading="lazy" decoding="async" onerror="DexShared.handleSpriteError(this,'${js}',${shiny},'${jsItem}')">`;
    }

    function spriteCellHtml(name, title) {
        const safe = escapeHtml(formatPokemonName(title || name));
        return `<div class="dex-sprite-cell" title="${safe}">${spriteImgHtml(name, 'dex-sprite-mini')}</div>`;
    }

    function statBarHtml(label, value, statClass, max = 255) {
        const pct = Math.min(100, (Number(value) / max) * 100);
        return `
            <div class="dex-stat-row">
                <span class="dex-stat-label">${label}</span>
                <div class="dex-stat-bar"><div class="dex-stat-fill stat-${statClass}" style="width:${pct}%"></div></div>
                <span class="dex-stat-val">${value}</span>
            </div>`;
    }

    const TYPE_COLORS = {
        Normal: '#A8A878', Fire: '#F08030', Water: '#6890F0', Grass: '#78C850', Electric: '#F8D030',
        Ice: '#98D8D8', Fighting: '#C03028', Poison: '#A040A0', Ground: '#E0C068', Flying: '#A890F0',
        Psychic: '#F85888', Bug: '#A8B820', Rock: '#B8A038', Ghost: '#705898', Dragon: '#7038F8',
        Dark: '#705848', Steel: '#B8B8D0', Fairy: '#EE99AC'
    };

    /** Attack-type → defender-type multipliers (Gen 6+) */
    const TYPE_CHART = {
        Normal: { Rock: 0.5, Ghost: 0, Steel: 0.5 },
        Fire: { Fire: 0.5, Water: 0.5, Grass: 2, Ice: 2, Bug: 2, Rock: 0.5, Dragon: 0.5, Steel: 2 },
        Water: { Fire: 2, Water: 0.5, Grass: 0.5, Ground: 2, Rock: 2, Dragon: 0.5 },
        Electric: { Water: 2, Electric: 0.5, Grass: 0.5, Ground: 0, Flying: 2, Dragon: 0.5 },
        Grass: { Fire: 0.5, Water: 2, Grass: 0.5, Poison: 0.5, Ground: 2, Flying: 0.5, Bug: 0.5, Rock: 2, Dragon: 0.5, Steel: 0.5 },
        Ice: { Fire: 0.5, Water: 0.5, Grass: 2, Ice: 0.5, Ground: 2, Flying: 2, Dragon: 2, Steel: 0.5 },
        Fighting: { Normal: 2, Ice: 2, Poison: 0.5, Flying: 0.5, Psychic: 0.5, Bug: 0.5, Rock: 2, Ghost: 0, Dark: 2, Steel: 2, Fairy: 0.5 },
        Poison: { Grass: 2, Poison: 0.5, Ground: 0.5, Rock: 0.5, Ghost: 0.5, Steel: 0, Fairy: 2 },
        Ground: { Fire: 2, Electric: 2, Grass: 0.5, Poison: 2, Flying: 0, Bug: 0.5, Rock: 2, Steel: 2 },
        Flying: { Electric: 0.5, Grass: 2, Fighting: 2, Bug: 2, Rock: 0.5, Steel: 0.5 },
        Psychic: { Fighting: 2, Poison: 2, Psychic: 0.5, Dark: 0, Steel: 0.5 },
        Bug: { Fire: 0.5, Grass: 2, Fighting: 0.5, Poison: 0.5, Flying: 0.5, Psychic: 2, Ghost: 0.5, Dark: 2, Steel: 0.5, Fairy: 0.5 },
        Rock: { Fire: 2, Ice: 2, Fighting: 0.5, Ground: 0.5, Flying: 2, Bug: 2, Steel: 0.5 },
        Ghost: { Normal: 0, Psychic: 2, Ghost: 2, Dark: 0.5 },
        Dragon: { Dragon: 2, Steel: 0.5, Fairy: 0 },
        Dark: { Fighting: 0.5, Psychic: 2, Ghost: 2, Dark: 0.5, Fairy: 0.5 },
        Steel: { Fire: 0.5, Water: 0.5, Electric: 0.5, Ice: 2, Rock: 2, Steel: 0.5, Fairy: 2 },
        Fairy: { Fighting: 2, Poison: 0.5, Dragon: 2, Dark: 2, Steel: 0.5 }
    };

    function capitalizeType(t) {
        if (!t) return '';
        return t.charAt(0).toUpperCase() + t.slice(1).toLowerCase();
    }

    function getTypeEffectiveness(attackType, defenseTypes) {
        let mult = 1;
        (defenseTypes || []).forEach((t) => {
            if (!t || t === 'None') return;
            const chart = TYPE_CHART[capitalizeType(attackType)];
            const key = capitalizeType(t);
            if (chart && chart[key] !== undefined) mult *= chart[key];
        });
        return mult;
    }

    function getDefensiveMatchups(types) {
        const buckets = { immune: [], quarter: [], half: [], neutral: [], double: [], quad: [] };
        POKEMON_TYPES.forEach((atk) => {
            const m = getTypeEffectiveness(atk, types);
            const entry = { type: atk, mult: m };
            if (m === 0) buckets.immune.push(entry);
            else if (m === 0.25) buckets.quarter.push(entry);
            else if (m === 0.5) buckets.half.push(entry);
            else if (m === 1) buckets.neutral.push(entry);
            else if (m === 2) buckets.double.push(entry);
            else if (m >= 4) buckets.quad.push(entry);
            else if (m > 1) buckets.double.push(entry);
            else buckets.half.push(entry);
        });
        return buckets;
    }

    function typeColor(type) {
        return TYPE_COLORS[capitalizeType(type)] || '#888';
    }

    function compareValues(a, b, dir) {
        const d = dir === 'asc' ? 1 : -1;
        if (typeof a === 'string' && typeof b === 'string') return a.localeCompare(b) * d;
        return ((a ?? 0) - (b ?? 0)) * d;
    }

    function sortList(list, getter, dir = 'asc') {
        return [...list].sort((a, b) => compareValues(getter(a), getter(b), dir));
    }

    function groupList(list, groupFn) {
        const groups = new Map();
        list.forEach(item => {
            const key = groupFn(item) || 'Other';
            if (!groups.has(key)) groups.set(key, []);
            groups.get(key).push(item);
        });
        return groups;
    }

    /* ───────────────────────── Icons (inline, one stroke style) ───────────────────────── */
    const ICONS = {
        search: '<path d="M11 19a8 8 0 1 1 5.3-14A8 8 0 0 1 11 19zM21 21l-4.3-4.3"/>',
        sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
        close: '<path d="M6 6l12 12M18 6L6 18"/>',
        grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/>',
        list: '<path d="M8 6h12M8 12h12M8 18h12"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
        sortDown: '<path d="M12 5v14M6 13l6 6 6-6"/>',
        chevron: '<path d="M6 9l6 6 6-6"/>'
    };
    function icon(name, size = 18) {
        return `<svg class="dex-icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`;
    }

    const $ = (id) => document.getElementById(id);
    const reduceMotion = () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    /* Page-level scroll lock: PCGScrollLock (js/main.js) pins the body so nothing behind scrolls */
    function setLock(key, on) {
        if (window.PCGScrollLock) { on ? window.PCGScrollLock.acquire(key) : window.PCGScrollLock.release(key); }
        else document.body.style.overflow = on ? 'hidden' : '';
    }

    function focusables(root) {
        return Array.from(root.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])'))
            .filter(el => !el.hidden && el.offsetParent !== null);
    }
    function trapTab(e, root) {
        const items = focusables(root);
        if (!items.length) { e.preventDefault(); root.focus(); return; }
        const first = items[0], last = items[items.length - 1];
        if (e.shiftKey && (document.activeElement === first || document.activeElement === root)) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }

    /* ───────────────────────── Dex section tabs ───────────────────────── */
    function renderNav(active) {
        const pages = [
            { id: 'pokemon', label: 'Pokémon', href: `${ASSET_PREFIX}pokedex/` },
            { id: 'move', label: 'Moves', href: `${ASSET_PREFIX}movedex/` },
            { id: 'ability', label: 'Abilities', href: `${ASSET_PREFIX}abilitydex/` },
            { id: 'item', label: 'Items', href: `${ASSET_PREFIX}itemdex/` }
        ];
        return `<div class="dex-tabs" role="navigation" aria-label="Dex sections">${pages.map(p =>
            `<a href="${p.href}" class="dex-tab${p.id === active ? ' active' : ''}"${p.id === active ? ' aria-current="page"' : ''}>${p.label}</a>`
        ).join('')}</div>`;
    }

    /* ───────────────────────── Detail sheet ─────────────────────────
       Bottom sheet on phones, centred dialog on desktop. One scroll container (.dex-sheet__scroll),
       the page behind is locked, Back / Esc / backdrop / swipe-down all close it, focus is trapped
       and returned to the card that opened it. */
    function bindModal(overlayId, closeBtnId) {
        const overlay = $(overlayId);
        const closeBtn = $(closeBtnId);
        if (!overlay || !closeBtn) return null;
        const sheet = overlay.querySelector('.dex-sheet');
        const scroller = overlay.querySelector('.dex-sheet__scroll');
        const bar = overlay.querySelector('.dex-sheet__bar');
        let isOpen = false, pushed = false, lastFocus = null, prevRestoration = null;

        function open() {
            if (!isOpen) {
                lastFocus = document.activeElement;
                isOpen = true;
                overlay.classList.add('active');
                overlay.setAttribute('aria-hidden', 'false');
                overlay.removeAttribute('inert');
                setLock('dex-sheet', true);
                if ('scrollRestoration' in history) { prevRestoration = history.scrollRestoration; history.scrollRestoration = 'manual'; }
                try { history.pushState({ dexSheet: true }, ''); pushed = true; } catch (_) { pushed = false; }
            }
            if (scroller) scroller.scrollTop = 0;
            sheet.focus({ preventScroll: true });
        }
        function close(fromPopstate) {
            if (!isOpen) return;
            isOpen = false;
            overlay.classList.remove('active');
            overlay.setAttribute('aria-hidden', 'true');
            overlay.setAttribute('inert', '');
            setLock('dex-sheet', false);
            if (prevRestoration !== null && 'scrollRestoration' in history) { history.scrollRestoration = prevRestoration; prevRestoration = null; }
            if (pushed && !fromPopstate) { pushed = false; try { history.back(); } catch (_) {} }
            pushed = false;
            if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (_) {} }
        }

        closeBtn.addEventListener('click', () => close());
        overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
        document.addEventListener('keydown', (e) => {
            if (!isOpen) return;
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            else if (e.key === 'Tab') trapTab(e, sheet);
        });
        window.addEventListener('popstate', () => { if (isOpen) { pushed = false; close(true); } });

        /* Swipe down on the grab bar to dismiss */
        if (bar) {
            let startY = null, dy = 0;
            bar.addEventListener('touchstart', (e) => { startY = e.touches[0].clientY; dy = 0; sheet.style.transition = 'none'; }, { passive: true });
            bar.addEventListener('touchmove', (e) => {
                if (startY == null) return;
                dy = Math.max(0, e.touches[0].clientY - startY);
                sheet.style.transform = `translateY(${dy}px)`;
            }, { passive: true });
            const end = () => {
                if (startY == null) return;
                sheet.style.transition = ''; sheet.style.transform = '';
                const shouldClose = dy > 110;
                startY = null; dy = 0;
                if (shouldClose) close();
            };
            bar.addEventListener('touchend', end);
            bar.addEventListener('touchcancel', end);
        }
        return { open, close, isOpen: () => isOpen };
    }

    /* ───────────────────────── Toolbar ─────────────────────────
       Controls opt in through attributes:
         data-filter  counted in the "Filters" badge and cleared by Reset
         data-quick   lives outside the panel (type chips, primary toggle); cleared by Reset, not counted
         data-sort    sort / group controls; cleared by Reset
       The page only supplies onChange(); everything else (debounce, badge, sheet, reset) lives here. */
    /* Chip rail built from a (hidden) <select>'s options: recognition over recall.
       Tapping the active chip clears it. The select stays the single source of truth for filtering. */
    function buildRail(rail, select, withTypeIcons) {
        if (!rail || !select) return { sync() {} };
        const opts = Array.from(select.options).map((o, i) => ({ value: o.value, label: i === 0 ? 'All' : o.textContent }));
        rail.innerHTML = opts.map(o => `
            <button type="button" class="dex-chip" data-value="${escapeHtml(o.value)}" aria-pressed="${o.value === select.value ? 'true' : 'false'}">
                ${withTypeIcons && o.value ? typeIconHtml(o.label, 20, true) : ''}<span>${escapeHtml(o.label)}</span>
            </button>`).join('');
        const sync = () => {
            rail.querySelectorAll('.dex-chip').forEach(chip => {
                chip.setAttribute('aria-pressed', chip.dataset.value === select.value ? 'true' : 'false');
            });
        };
        rail.addEventListener('click', (e) => {
            const chip = e.target.closest('.dex-chip');
            if (!chip) return;
            select.value = (chip.dataset.value && chip.dataset.value === select.value) ? '' : chip.dataset.value;
            sync();
            select.dispatchEvent(new Event('change', { bubbles: true }));
            if (chip.scrollIntoView && !reduceMotion()) chip.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
        });
        return { sync };
    }

    function fillTypeSelect(select) {
        if (!select) return;
        POKEMON_TYPES.forEach(t => {
            const o = document.createElement('option');
            o.value = t.toLowerCase(); o.textContent = t;
            select.appendChild(o);
        });
    }

    function initToolbar({ onChange }) {
        const search = $('dex-search');
        const panel = $('dex-filters');
        const scrim = $('dex-filters-scrim');
        const toggleBtn = $('dex-filters-toggle');
        const countEl = toggleBtn ? toggleBtn.querySelector('.dex-count') : null;
        const filters = Array.from(document.querySelectorAll('[data-filter]'));
        const quick = Array.from(document.querySelectorAll('[data-quick]'));
        const sorts = Array.from(document.querySelectorAll('[data-sort]'));
        const all = filters.concat(quick, sorts);
        const defaults = new Map(all.map(el => [el, el.type === 'checkbox' ? el.checked : el.value]));
        const valueOf = (el) => (el.type === 'checkbox' ? el.checked : el.value);
        let timer = null, lastFocus = null;

        const railSelect = document.querySelector('[data-rail]');
        const rail = buildRail($('dex-type-rail'), railSelect, !!(railSelect && railSelect.dataset.rail === 'types'));
        const dirSelect = $('sort-dir');
        const dirBtn = $('dex-sort-dir-btn');

        function syncDir() {
            if (!dirBtn || !dirSelect) return;
            const desc = dirSelect.value === 'desc';
            dirBtn.classList.toggle('is-desc', desc);
            dirBtn.setAttribute('aria-label', desc ? 'Sorted high to low. Switch to low to high' : 'Sorted low to high. Switch to high to low');
        }
        function updateCount() {
            if (!countEl) return;
            const n = filters.filter(el => valueOf(el) !== defaults.get(el)).length;
            countEl.textContent = n;
            countEl.hidden = n === 0;
            if (toggleBtn) toggleBtn.classList.toggle('has-active', n > 0);
        }
        function fire(immediate) {
            updateCount(); syncDir();
            clearTimeout(timer);
            if (immediate) onChange(); else timer = setTimeout(onChange, 140);
        }

        if (search) {
            search.addEventListener('input', () => fire(false));
            search.addEventListener('keydown', (e) => { if (e.key === 'Enter') search.blur(); });
        }
        all.forEach(el => {
            const isInstant = el.tagName === 'SELECT' || el.type === 'checkbox';
            el.addEventListener(isInstant ? 'change' : 'input', () => { rail.sync(); fire(isInstant); });
        });
        if (dirBtn && dirSelect) dirBtn.addEventListener('click', () => {
            dirSelect.value = dirSelect.value === 'asc' ? 'desc' : 'asc';
            fire(true);
        });

        /* Filters panel (bottom sheet on phones, side drawer on desktop) */
        function openPanel() {
            if (!panel) return;
            lastFocus = document.activeElement;
            panel.classList.add('is-open'); scrim.classList.add('is-open');
            panel.removeAttribute('inert'); panel.setAttribute('aria-hidden', 'false');
            toggleBtn.setAttribute('aria-expanded', 'true');
            setLock('dex-filters', true);
            panel.focus({ preventScroll: true });
        }
        function closePanel() {
            if (!panel || !panel.classList.contains('is-open')) return;
            panel.classList.remove('is-open'); scrim.classList.remove('is-open');
            panel.setAttribute('inert', ''); panel.setAttribute('aria-hidden', 'true');
            toggleBtn.setAttribute('aria-expanded', 'false');
            setLock('dex-filters', false);
            if (lastFocus && lastFocus.focus) { try { lastFocus.focus({ preventScroll: true }); } catch (_) {} }
        }
        function reset() {
            all.forEach(el => { if (el.type === 'checkbox') el.checked = defaults.get(el); else el.value = defaults.get(el); });
            rail.sync(); updateCount(); syncDir();
            onChange();
        }
        if (panel && toggleBtn && scrim) {
            toggleBtn.addEventListener('click', () => (panel.classList.contains('is-open') ? closePanel() : openPanel()));
            scrim.addEventListener('click', closePanel);
            const closeBtn = $('dex-filters-close'); if (closeBtn) closeBtn.addEventListener('click', closePanel);
            const applyBtn = $('dex-filters-apply'); if (applyBtn) applyBtn.addEventListener('click', closePanel);
            const resetBtn = $('dex-filters-reset'); if (resetBtn) resetBtn.addEventListener('click', reset);
            document.addEventListener('keydown', (e) => {
                if (!panel.classList.contains('is-open')) return;
                if (e.key === 'Escape') { e.preventDefault(); closePanel(); }
                else if (e.key === 'Tab') trapTab(e, panel);
            });
        }
        updateCount(); syncDir();
        return { reset, openPanel, closePanel };
    }

    /* ───────────────────────── Results ───────────────────────── */
    function setMeta(el, { filtered, total, label }) {
        const text = filtered === total
            ? `${total.toLocaleString()} ${label}`
            : `${filtered.toLocaleString()} of ${total.toLocaleString()} ${label}`;
        if (el) el.textContent = text;
        const apply = $('dex-filters-apply');
        if (apply) apply.textContent = filtered === 1 ? 'Show 1 result' : `Show ${filtered.toLocaleString()} results`;
    }

    /* Incremental rendering: entries are nodes' data (or {__group: 'Label'} headers). Renders a page at a
       time as the sentinel nears the viewport, so 900 moves never mean 900 cards in the DOM at once. */
    function createPager(grid, sentinel, renderEntry, size = 24) {
        let entries = [], idx = 0, filling = false;
        function next() {
            const end = Math.min(idx + size, entries.length);
            const frag = document.createDocumentFragment();
            for (; idx < end; idx++) {
                const e = entries[idx];
                if (e && e.__group !== undefined) {
                    const h = document.createElement('h2');
                    h.className = 'dex-group-header';
                    h.textContent = e.__group;
                    frag.appendChild(h);
                } else frag.appendChild(renderEntry(e));
            }
            grid.appendChild(frag);
            if (sentinel) sentinel.hidden = idx >= entries.length;
        }
        function fill() {
            if (filling) return;
            filling = true;
            requestAnimationFrame(() => {
                filling = false;
                if (idx < entries.length && sentinel && sentinel.getBoundingClientRect().top < window.innerHeight + 700) { next(); fill(); }
            });
        }
        if (sentinel && 'IntersectionObserver' in window) {
            new IntersectionObserver((es) => { if (es[0].isIntersecting && idx < entries.length) { next(); fill(); } }, { rootMargin: '700px 0px' }).observe(sentinel);
        }
        return {
            reset(list) { entries = list; idx = 0; grid.replaceChildren(); grid.scrollTop = 0; next(); fill(); },
            get count() { return entries.length; }
        };
    }

    /* Flatten a list into entries, inserting group headers when grouping is on */
    function withGroups(list, groupFn) {
        if (!groupFn) return list;
        const out = [];
        groupList(list, groupFn).forEach((items, label) => { out.push({ __group: label }); items.forEach(i => out.push(i)); });
        return out;
    }

    function skeletons(grid, n = 8, className = 'dex-card') {
        grid.setAttribute('aria-busy', 'true');
        grid.innerHTML = Array.from({ length: n }, () =>
            `<div class="${className} dex-skeleton" aria-hidden="true"><i class="skeleton dex-skeleton__stage"></i><i class="skeleton dex-skeleton__line"></i><i class="skeleton dex-skeleton__line dex-skeleton__line--short"></i></div>`
        ).join('');
    }
    function clearBusy(grid) { grid.removeAttribute('aria-busy'); }

    function emptyState(grid, { title, hint, onReset }) {
        grid.innerHTML = `<div class="dex-empty"><strong>${escapeHtml(title)}</strong><p>${escapeHtml(hint)}</p>${onReset ? '<button type="button" class="dex-btn dex-btn--primary" data-act="reset">Reset filters</button>' : ''}</div>`;
        const btn = grid.querySelector('[data-act="reset"]');
        if (btn && onReset) btn.addEventListener('click', onReset);
    }
    function errorState(grid, what, retry) {
        clearBusy(grid);
        grid.innerHTML = `<div class="dex-empty"><strong>Couldn’t load ${escapeHtml(what)}</strong><p>Check your connection, then try again.</p><button type="button" class="dex-btn dex-btn--primary" data-act="retry">Try again</button></div>`;
        grid.querySelector('[data-act="retry"]').addEventListener('click', retry);
    }

    async function fetchJson(url) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${url}: ${res.status}`);
        return res.json();
    }

    /* Keyboard + pointer activation for non-button cards */
    function makeActivatable(el, label, handler) {
        el.tabIndex = 0;
        el.setAttribute('role', 'button');
        el.setAttribute('aria-label', label);
        el.addEventListener('click', handler);
        el.addEventListener('keydown', (e) => {
            if (e.target !== el) return;
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); handler(); }
        });
    }

    /* Sprites of the Pokémon that use something: a short row on cards, a labelled grid in the sheet */
    function spriteRowHtml(names, max = 6) {
        if (!names.length) return '';
        const shown = names.slice(0, max).map(n => `<span class="dex-sprite-cell">${spriteImgHtml(n, 'dex-sprite-mini')}</span>`).join('');
        const rest = names.length - max;
        return `<div class="dex-sprites" aria-hidden="true">${shown}${rest > 0 ? `<span class="dex-sprite-more">+${rest}</span>` : ''}</div>`;
    }
    function rosterHtml(names, emptyText) {
        if (!names.length) return `<p class="dex-desc">${escapeHtml(emptyText)}</p>`;
        return `<div class="dex-roster">${names.map(n =>
            `<a class="dex-roster__item" href="${ASSET_PREFIX}pokedex/?q=${encodeURIComponent(n)}">${spriteImgHtml(n, 'dex-sprite-mini')}<span>${escapeHtml(formatPokemonName(n))}</span></a>`
        ).join('')}</div>`;
    }

    function sheetBodyClass() { return 'dex-sheet__content'; }

    window.DexShared = {
        ASSET_PREFIX, pokemonSlug, POKEMON_TYPES, MOVE_TAGS, DAMAGE_CLASSES, TYPE_COLORS,
        normalizeKey, escapeHtml, escapeJs, formatPokemonName,
        normalizeSpriteName, getSpriteUrl, handleSpriteError,
        getItemSpriteUrl, handleItemError,
        typeIconHtml, dmgClassBadge, dmgClassIconHtml, dmgClassIconOnlyHtml, dmgClassHtml, moveTagsHtml,
        spriteImgHtml, spriteCellHtml, statBarHtml,
        getTypeEffectiveness, getDefensiveMatchups, typeColor, capitalizeType,
        compareValues, sortList, groupList, withGroups,
        icon, renderNav, bindModal, initToolbar, fillTypeSelect, setMeta, createPager,
        spriteRowHtml, rosterHtml, skeletons, clearBusy, emptyState, errorState, fetchJson, makeActivatable, sheetBodyClass
    };
    return window.DexShared;
})();
