/**
 * Global instant search (Cmd/Ctrl+K, or "/" outside a text field).
 *
 * Loaded on demand by js/main.js, so every page gets it. Searches Pokémon, moves and builds from the same
 * JSON files the rest of the site uses and jumps straight to the right page:
 *   Pokémon -> pokemon/<slug>/ (Champions pages) or pokedex/?q=<name>
 *   Moves   -> movedex/?q=<name>
 *   Builds  -> builds/?id=<id>
 *   Pages   -> the tool pages (calc, teambuilder, ...)
 *
 * PUBLIC API (window.PCGSearch)
 *   configure({ root })   -> path prefix back to the site root ('' on the home page, '../' in sub folders)
 *   preload()             -> starts loading the data without opening the palette
 *   open(trigger, query)  -> opens the palette; focus returns to `trigger` on close
 *   close()
 *   search(query)         -> grouped results (used by tests)
 *
 * HOW TO EDIT
 *   - LIMITS: how many results each group shows.
 *   - PAGES: the tool shortcuts that match by name and fill the empty state.
 */
(function (root) {
    'use strict';

    var LIMITS = { pokemon: 6, move: 5, build: 5, page: 4 };
    var RECENT_KEY = 'pcg.search.recent.v1';
    var RECENT_MAX = 5;
    var GROUP_LABEL = { pokemon: 'Pokémon', move: 'Moves', build: 'Builds', page: 'Pages' };
    var PAGES = [
        { name: 'Elite Pokédex', sub: 'Stats, typings and abilities', href: 'pokedex/', words: 'pokedex dex database stats' },
        { name: 'Move Dex', sub: 'Every move and its numbers', href: 'movedex/', words: 'moves movedex' },
        { name: 'Ability Dex', sub: 'Every ability', href: 'abilitydex/', words: 'abilities abilitydex' },
        { name: 'Item Dex', sub: 'Held items and berries', href: 'itemdex/', words: 'items itemdex' },
        { name: 'Competitive builds', sub: 'Meta sets for Singles and Doubles', href: 'builds/', words: 'builds sets meta library' },
        { name: 'Team builder', sub: 'Full rosters with 66/32 validation', href: 'teambuilder/', words: 'team builder roster' },
        { name: 'Damage calculator', sub: 'Rolls, KO chances, field effects', href: 'calc/', words: 'calc damage calculator' },
        { name: 'Compare builds', sub: 'Stats and speed tiers side by side', href: 'compare/', words: 'compare' },
        { name: 'Counter tool', sub: 'Answers to a threat', href: 'counter/', words: 'counter threats' },
        { name: 'Battle simulator', sub: 'Play out a battle', href: 'simulator/', words: 'simulator battle sim' },
        { name: 'Ranked ladder', sub: 'Elo ladder', href: 'ladder/', words: 'ladder ranked elo' }
    ];

    var cfg = { root: '' };
    var corpus = null, corpusPromise = null, loadError = null;
    var ui = null;
    var st = { open: false, query: '', rows: [], active: -1, trigger: null };

    /* ---------- text helpers ---------- */
    function norm(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, ''); }
    function fold(s) { return String(s == null ? '' : s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
    function slugify(name) {
        return String(name || '')
            .replace(/\u2640/g, '-f').replace(/\u2642/g, '-m')
            .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/['\u2019.:%]/g, '')
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }

    /* ---------- data ---------- */
    function fetchJson(url) {
        return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); });
    }
    function fetchAll() {
        var base = cfg.root || '';
        return Promise.all([
            fetchJson(base + 'assets/pokemon.json'),
            fetchJson(base + 'assets/moves.json'),
            fetchJson(base + 'assets/builds.json').catch(function () { return []; })
        ]).then(function (r) { return { pokemon: r[0], moves: r[1], builds: r[2] }; });
    }
    function loadRaw() {
        /* The home page already fetched these files for its own widgets: reuse them, unless that load came back empty */
        if (root.HomeData && typeof root.HomeData.then === 'function') {
            return root.HomeData.then(function (d) {
                if (d && ((d.pokemon || []).length || (d.moves || []).length)) return { pokemon: d.pokemon, moves: d.moves, builds: d.builds };
                return fetchAll();
            }, fetchAll);
        }
        return fetchAll();
    }

    function parseBuildHead(paste) {
        var lines = String(paste || '').replace(/\r/g, '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        var out = { item: '', ability: '', moves: [] };
        if (!lines.length) return out;
        var at = lines[0].indexOf('@');
        if (at > -1) out.item = lines[0].slice(at + 1).trim();
        lines.slice(1).forEach(function (line) {
            var m;
            if ((m = line.match(/^Ability\s*:\s*(.+)$/i))) out.ability = m[1].trim();
            else if (line.charAt(0) === '-') out.moves.push(line.slice(1).trim());
        });
        return out;
    }

    function buildCorpus(raw) {
        var items = [];
        (Array.isArray(raw.pokemon) ? raw.pokemon : []).forEach(function (p) {
            if (!p || !p.Name) return;
            var types = [p.Type_1, p.Type_2].filter(function (t) { return t && t !== 'None'; });
            items.push({
                kind: 'pokemon', title: p.Name, key: norm(p.Name), fold: fold(p.Name), extra: '',
                sub: types.join(' / ') + (p.inChampions === true ? '' : ' · Not in Champions'),
                href: p.inChampions === true ? 'pokemon/' + slugify(p.Name) + '/' : 'pokedex/?q=' + encodeURIComponent(p.Name),
                icon: norm(p.Name)
            });
        });
        (Array.isArray(raw.moves) ? raw.moves : []).forEach(function (m) {
            if (!m || !m.name) return;
            var bp = m.power != null ? m.power : (m.base_power != null ? m.base_power : null);
            items.push({
                kind: 'move', title: m.name, key: norm(m.name), fold: fold(m.name), extra: '',
                sub: [m.type, m.damage_class, bp ? bp + ' BP' : ''].filter(Boolean).join(' · '),
                href: 'movedex/?q=' + encodeURIComponent(m.name)
            });
        });
        (Array.isArray(raw.builds) ? raw.builds : []).forEach(function (b) {
            if (!b || !b.pokemon || b.id == null) return;
            var h = parseBuildHead(b.build);
            var fmt = String(b.format || 'Singles').toLowerCase() === 'doubles' ? 'Doubles' : 'Singles';
            items.push({
                kind: 'build', title: b.pokemon + (h.item ? ' @ ' + h.item : ''), key: norm(b.pokemon), fold: fold(b.pokemon), species: b.pokemon,
                extra: fold([h.item, h.ability].concat(h.moves).join(' ')),
                sub: fmt + (b.isMeta ? ' · Meta' : '') + (h.moves.length ? ' · ' + h.moves.slice(0, 3).join(', ') : ''),
                href: 'builds/?id=' + encodeURIComponent(b.id)
            });
        });
        PAGES.forEach(function (pg) {
            items.push({ kind: 'page', title: pg.name, key: norm(pg.name), fold: fold(pg.name), extra: fold(pg.words), sub: pg.sub, href: pg.href });
        });
        return items;
    }

    function ensureData() {
        if (corpus) return Promise.resolve(corpus);
        if (corpusPromise) return corpusPromise;
        corpusPromise = loadRaw().then(function (raw) {
            corpus = buildCorpus(raw); loadError = null; return corpus;
        }).catch(function (e) {
            loadError = e; corpusPromise = null; throw e;
        });
        return corpusPromise;
    }

    /* ---------- scoring ---------- */
    function subsequence(needle, hay) {
        var i = 0;
        for (var k = 0; k < hay.length && i < needle.length; k++) if (hay.charAt(k) === needle.charAt(i)) i++;
        return i === needle.length;
    }
    /** Score of one query token against one item (0 = no match). Name hits outrank move/item/ability hits. */
    function tokenScore(tok, item) {
        var name = item.fold, flat = item.key;
        if (name === tok || flat === tok) return 100;
        if (name.indexOf(tok) === 0 || flat.indexOf(tok) === 0) return 80;
        if (new RegExp('(^|[^a-z0-9])' + tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(name)) return 62;
        if (flat.indexOf(tok) > -1) return 42;
        if (item.extra && item.extra.indexOf(tok) > -1) return 28;
        if (tok.length >= 3 && item.kind !== 'build' && subsequence(tok, flat)) return 12;
        return 0;
    }
    function scoreItem(tokens, item) {
        var total = 0;
        for (var i = 0; i < tokens.length; i++) {
            var s = tokenScore(tokens[i], item);
            if (!s) return 0;
            total += s;
        }
        return total / tokens.length - Math.min(item.title.length, 40) * 0.05;   // shorter names first on ties
    }

    function search(query) {
        var q = fold(query).trim();
        var out = { pokemon: [], move: [], build: [], page: [] };
        if (!q || !corpus) return out;
        var tokens = q.split(/\s+/).filter(Boolean);
        var buckets = { pokemon: [], move: [], build: [], page: [] };
        for (var i = 0; i < corpus.length; i++) {
            var it = corpus[i];
            var s = scoreItem(tokens, it);
            if (s > 0) buckets[it.kind].push({ item: it, score: s });
        }
        Object.keys(buckets).forEach(function (kind) {
            buckets[kind].sort(function (a, b) { return b.score - a.score; });
            out[kind] = buckets[kind].slice(0, LIMITS[kind]);
        });
        return out;
    }

    /** Flat, ordered rows: groups ordered by their best hit so "earthquake" leads with the move and "garchomp" with the Pokémon. */
    function layout(grouped) {
        var kinds = Object.keys(grouped).filter(function (k) { return grouped[k].length; });
        kinds.sort(function (a, b) {
            var d = grouped[b][0].score - grouped[a][0].score;
            return d || (a === 'page' ? 1 : b === 'page' ? -1 : 0);
        });
        var rows = [];
        kinds.forEach(function (k) {
            rows.push({ heading: GROUP_LABEL[k] });
            grouped[k].forEach(function (r) { rows.push({ item: r.item }); });
        });
        return rows;
    }

    /* ---------- recents ---------- */
    function readRecent() {
        try { var r = JSON.parse(root.localStorage.getItem(RECENT_KEY) || '[]'); return Array.isArray(r) ? r : []; } catch (e) { return []; }
    }
    function pushRecent(item) {
        try {
            var list = readRecent().filter(function (r) { return r.href !== item.href; });
            list.unshift({ kind: item.kind, title: item.title, sub: item.sub, href: item.href, icon: item.icon || '' });
            root.localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, RECENT_MAX)));
        } catch (e) { /* private mode: recents are a nicety */ }
    }

    /* ---------- DOM ---------- */
    function el(tag, cls, text) {
        var n = document.createElement(tag);
        if (cls) n.className = cls;
        if (text != null) n.textContent = text;
        return n;
    }

    function build() {
        if (ui) return ui;
        var wrap = el('div', 'gs'); wrap.hidden = true; wrap.id = 'global-search';
        var panel = el('div', 'gs__panel');
        panel.setAttribute('role', 'dialog'); panel.setAttribute('aria-modal', 'true'); panel.setAttribute('aria-label', 'Search Pokémon, moves and builds');

        var bar = el('div', 'gs__bar');
        bar.insertAdjacentHTML('beforeend', '<svg class="gs__icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>');
        var input = el('input', 'gs__input');
        input.type = 'text'; input.id = 'global-search-input'; input.placeholder = 'Search Pokémon, moves, builds…';
        input.autocomplete = 'off'; input.autocapitalize = 'off'; input.spellcheck = false; input.enterKeyHint = 'go';
        input.setAttribute('role', 'combobox'); input.setAttribute('aria-expanded', 'true'); input.setAttribute('aria-controls', 'global-search-list');
        input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-label', 'Search');
        var esc = el('button', 'gs__esc', 'Esc'); esc.type = 'button'; esc.setAttribute('aria-label', 'Close search');
        bar.appendChild(input); bar.appendChild(esc);

        var list = el('div', 'gs__list'); list.id = 'global-search-list'; list.setAttribute('role', 'listbox'); list.setAttribute('aria-label', 'Results');
        var foot = el('div', 'gs__foot');
        foot.innerHTML = '<span><kbd>↑</kbd><kbd>↓</kbd> move</span><span><kbd>↵</kbd> open</span><span><kbd>Ctrl</kbd><kbd>↵</kbd> new tab</span><span><kbd>Esc</kbd> close</span>';
        var live = el('div', 'sr-only'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');

        panel.appendChild(bar); panel.appendChild(list); panel.appendChild(foot); panel.appendChild(live);
        wrap.appendChild(panel);
        document.body.appendChild(wrap);
        ui = { wrap: wrap, panel: panel, input: input, list: list, live: live };

        wrap.addEventListener('mousedown', function (e) { if (e.target === wrap) { e.preventDefault(); close(); } });
        esc.addEventListener('click', close);
        input.addEventListener('input', function () { st.query = input.value; refresh(); });
        input.addEventListener('keydown', onKey);
        list.addEventListener('mousemove', function (e) {
            var row = e.target.closest && e.target.closest('[data-row]');
            if (row) setActive(parseInt(row.getAttribute('data-row'), 10), false);
        });
        list.addEventListener('click', function (e) {
            var a = e.target.closest && e.target.closest('a[data-row]');
            if (!a) return;
            var row = st.rows[parseInt(a.getAttribute('data-row'), 10)];
            if (row && row.item) { pushRecent(row.item); }
            /* a plain left click follows the link; modified clicks open a tab and still count as a pick */
        });
        panel.addEventListener('keydown', function (e) {
            if (e.key === 'Tab') { e.preventDefault(); input.focus(); }
        });
        return ui;
    }

    function highlight(node, text, tokens) {
        var low = fold(text), spans = [];
        tokens.forEach(function (t) {
            var i = low.indexOf(t);
            if (i > -1) spans.push([i, i + t.length]);
        });
        if (!spans.length) { node.textContent = text; return; }
        spans.sort(function (a, b) { return a[0] - b[0]; });
        var merged = [spans[0]];
        for (var k = 1; k < spans.length; k++) {
            var last = merged[merged.length - 1];
            if (spans[k][0] <= last[1]) last[1] = Math.max(last[1], spans[k][1]); else merged.push(spans[k]);
        }
        var pos = 0;
        merged.forEach(function (s) {
            if (s[0] > pos) node.appendChild(document.createTextNode(text.slice(pos, s[0])));
            node.appendChild(el('mark', 'gs__mark', text.slice(s[0], s[1])));
            pos = s[1];
        });
        if (pos < text.length) node.appendChild(document.createTextNode(text.slice(pos)));
    }

    function rowNode(row, index, tokens) {
        var it = row.item;
        var a = el('a', 'gs__row');
        a.href = (cfg.root || '') + it.href; a.id = 'gs-opt-' + index; a.tabIndex = -1;
        a.setAttribute('role', 'option'); a.setAttribute('aria-selected', 'false'); a.setAttribute('data-row', String(index));
        var lead = el('span', 'gs__lead gs__lead--' + it.kind);
        if (it.kind === 'pokemon' && it.icon) {
            var img = document.createElement('img');
            img.alt = ''; img.width = 32; img.height = 32; img.loading = 'lazy'; img.decoding = 'async';
            img.src = 'https://play.pokemonshowdown.com/sprites/dex/' + it.icon + '.png';
            img.addEventListener('error', function () { img.remove(); lead.textContent = it.title.charAt(0); });
            lead.appendChild(img);
        } else {
            lead.textContent = it.kind === 'move' ? 'M' : it.kind === 'build' ? 'B' : '→';
        }
        var text = el('span', 'gs__text');
        var title = el('span', 'gs__title');
        if (tokens && tokens.length) highlight(title, it.kind === 'build' ? it.title : it.title, tokens.slice(0, 3)); else title.textContent = it.title;
        text.appendChild(title);
        if (it.sub) text.appendChild(el('span', 'gs__sub', it.sub));
        a.appendChild(lead); a.appendChild(text);
        a.appendChild(el('span', 'gs__kind', GROUP_LABEL[it.kind] ? GROUP_LABEL[it.kind].replace(/s$/, '') : ''));
        return a;
    }

    function paint(rows, tokens, announce) {
        var list = ui.list;
        list.textContent = '';
        st.rows = [];
        var idx = 0;
        rows.forEach(function (r) {
            if (r.heading) {
                var h = el('div', 'gs__group', r.heading); h.setAttribute('role', 'presentation'); list.appendChild(h);
                return;
            }
            st.rows[idx] = r;
            list.appendChild(rowNode(r, idx, tokens));
            idx++;
        });
        st.active = -1;
        if (st.rows.length) setActive(0, false);
        else ui.input.removeAttribute('aria-activedescendant');
        ui.live.textContent = announce || '';
    }

    function emptyState() {
        var rows = [];
        var recent = readRecent();
        if (recent.length) {
            rows.push({ heading: 'Recent' });
            recent.forEach(function (r) { rows.push({ item: r }); });
        }
        rows.push({ heading: 'Jump to' });
        PAGES.slice(0, 6).forEach(function (pg) {
            rows.push({ item: { kind: 'page', title: pg.name, sub: pg.sub, href: pg.href } });
        });
        paint(rows, [], recent.length ? 'Recent searches and shortcuts' : 'Shortcuts');
    }

    function message(text, tone) {
        ui.list.textContent = '';
        st.rows = []; st.active = -1;
        ui.input.removeAttribute('aria-activedescendant');
        var p = el('p', 'gs__msg' + (tone ? ' gs__msg--' + tone : ''), text);
        ui.list.appendChild(p);
        ui.live.textContent = text;
    }

    function refresh() {
        if (!ui) return;
        var q = st.query.trim();
        if (!q) { emptyState(); return; }
        if (!corpus) {
            if (loadError) {
                message('Search data could not load. Check your connection and try again.', 'error');
                return;
            }
            message('Loading search data…');
            ensureData().then(function () { if (st.open) refresh(); }).catch(function () { if (st.open) refresh(); });
            return;
        }
        var grouped = search(q);
        var rows = layout(grouped);
        if (!rows.length) {
            message('No Pokémon, moves or builds match “' + q + '”. Try fewer letters or a different spelling.');
            return;
        }
        var count = rows.filter(function (r) { return r.item; }).length;
        paint(rows, fold(q).split(/\s+/).filter(Boolean), count + (count === 1 ? ' result' : ' results'));
    }

    function setActive(i, scroll) {
        var nodes = ui.list.querySelectorAll('[data-row]');
        if (!nodes.length) return;
        if (i < 0) i = nodes.length - 1;
        if (i >= nodes.length) i = 0;
        if (st.active > -1 && nodes[st.active]) { nodes[st.active].classList.remove('is-active'); nodes[st.active].setAttribute('aria-selected', 'false'); }
        st.active = i;
        var n = nodes[i];
        n.classList.add('is-active'); n.setAttribute('aria-selected', 'true');
        ui.input.setAttribute('aria-activedescendant', n.id);
        if (scroll !== false && n.scrollIntoView) n.scrollIntoView({ block: 'nearest' });
    }

    function go(row, newTab) {
        if (!row || !row.item) return;
        pushRecent(row.item);
        var url = (cfg.root || '') + row.item.href;
        if (newTab) { root.open(url, '_blank', 'noopener'); return; }
        close(true);
        root.location.href = url;
    }

    function onKey(e) {
        if (e.key === 'ArrowDown') { e.preventDefault(); setActive(st.active + 1); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(st.active - 1); }
        else if (e.key === 'Home' && !st.query) { e.preventDefault(); setActive(0); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
        else if (e.key === 'Enter') {
            e.preventDefault();
            var row = st.rows[st.active];
            if (row) go(row, e.metaKey || e.ctrlKey);
            else if (st.query.trim()) {
                var url = (cfg.root || '') + 'pokedex/?q=' + encodeURIComponent(st.query.trim());
                close(true); root.location.href = url;
            }
        }
    }

    /* ---------- open / close ---------- */
    function open(trigger, query) {
        build();
        if (st.open) { ui.input.focus(); if (query != null) { ui.input.value = query; st.query = query; refresh(); } return; }
        st.open = true;
        st.trigger = trigger && trigger.focus ? trigger : null;
        ui.wrap.hidden = false;
        document.documentElement.classList.add('gs-open');
        if (root.PCGScrollLock) root.PCGScrollLock.acquire('search');
        ui.input.value = query != null ? query : '';
        st.query = ui.input.value;
        var trig = document.getElementById('global-search-btn');
        if (trig) trig.setAttribute('aria-expanded', 'true');
        refresh();
        ui.input.focus();
        ui.input.select();
        ensureData().then(function () { if (st.open) refresh(); }).catch(function () { if (st.open) refresh(); });
    }

    function close(skipFocus) {
        if (!ui || !st.open) return;
        st.open = false;
        ui.wrap.hidden = true;
        document.documentElement.classList.remove('gs-open');
        if (root.PCGScrollLock) root.PCGScrollLock.release('search');
        var trig = document.getElementById('global-search-btn');
        if (trig) trig.setAttribute('aria-expanded', 'false');
        if (skipFocus !== true && st.trigger && document.contains(st.trigger)) st.trigger.focus();
        st.trigger = null;
    }

    root.PCGSearch = {
        configure: function (o) { if (o && typeof o.root === 'string') cfg.root = o.root; },
        preload: function () { ensureData().catch(function () { /* surfaced when the palette opens */ }); },
        open: open,
        close: close,
        search: search,
        _corpus: function () { return corpus; },
        _load: ensureData,
        _slugify: slugify
    };
})(typeof window !== 'undefined' ? window : globalThis);
