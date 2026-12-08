/**
 * Home page: "Build of the day" + tier list.
 *
 * Data (same files the other pages use):
 *   assets/builds.json        [{ id, pokemon, format, build (Showdown paste), isMeta? }, ...]
 *   assets/top_pokemons.json  { Singles: [names in rank order], Doubles: [...] }
 *
 * HOW TO EDIT
 *   - TIERS: how many ranks each tier covers. Ranks come straight from the order in top_pokemons.json.
 *   - FEATURED_TOP_N: builds of Pokémon ranked this high (or tagged isMeta) are eligible for Build of the day.
 *   - CURATED_IDS: optional. Put build ids here to feature only those (e.g. ['12', '48']). Empty = automatic.
 */
(function () {
    'use strict';

    var TIERS = [
        { label: 'S', name: 'Top threats', upTo: 5 },
        { label: 'A', name: 'Strong picks', upTo: 12 },
        { label: 'B', name: 'Solid', upTo: 22 },
        { label: 'C', name: 'Situational', upTo: 35 },
        { label: 'D', name: 'Fringe', upTo: Infinity }
    ];
    var FEATURED_TOP_N = 10;
    var CURATED_IDS = [];

    var STAT_LABELS = { hp: 'HP', atk: 'Atk', def: 'Def', spa: 'SpA', spd: 'SpD', spe: 'Spe' };

    function $(id) { return document.getElementById(id); }
    function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function isMeta(b) { return b && (b.isMeta === true || b.isMeta === 1 || b.isMeta === 'true'); }
    function fmtKey(b) { return String(b.format || 'Singles').toLowerCase() === 'doubles' ? 'Doubles' : 'Singles'; }

    /* ---------- sprites ---------- */
    function spriteUrl(species) {
        if (typeof MegaSprites !== 'undefined') {
            var suffix = MegaSprites.megaFormSuffixFromSpecies(species);
            if (suffix) {
                var local = MegaSprites.getLocalMegaSpriteUrl(species, suffix);
                if (local) return local;
            }
        }
        var clean = String(species || '').toLowerCase().replace(/ /g, '-').replace(/\./g, '').replace(/[^a-z0-9-]/g, '');
        return 'https://play.pokemonshowdown.com/sprites/ani/' + clean + '.gif';
    }
    function itemUrl(item) {
        if (!item || String(item).toLowerCase() === 'none') return '';
        return 'https://www.serebii.net/itemdex/sprites/sv/' + String(item).toLowerCase().replace(/[^a-z0-9-]/g, '') + '.png';
    }
    function spriteError(img) {
        if (img.dataset.failed) { img.style.visibility = 'hidden'; return; }
        img.dataset.failed = '1';
        img.src = 'https://play.pokemonshowdown.com/sprites/ani/substitute.gif';
    }
    function itemError(img, item) {
        if (img.dataset.failed || !item) { img.style.display = 'none'; return; }
        img.dataset.failed = '1';
        img.src = 'https://www.serebii.net/itemdex/sprites/' + String(item).toLowerCase().replace(/[^a-z0-9]/g, '') + '.png';
    }

    /* ---------- paste parsing (display only) ---------- */
    function parsePaste(text) {
        var out = { item: '', ability: '', tera: '', nature: '', evs: [], moves: [] };
        var lines = String(text || '').replace(/\r/g, '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        if (!lines.length) return out;
        var at = lines[0].indexOf('@');
        if (at > -1) out.item = lines[0].slice(at + 1).trim();
        lines.slice(1).forEach(function (line) {
            var m;
            if ((m = line.match(/^Ability\s*:\s*(.+)$/i))) out.ability = m[1].trim();
            else if ((m = line.match(/^Tera Type\s*:\s*(.+)$/i))) out.tera = m[1].trim();
            else if ((m = line.match(/^EVs\s*:\s*(.+)$/i))) {
                m[1].split('/').forEach(function (part) {
                    var p = part.trim().match(/(\d+)\s*([a-zA-Z.]+)/);
                    if (!p || !parseInt(p[1], 10)) return;
                    var k = p[2].toLowerCase().replace('.', '');
                    var key = { hp: 'hp', atk: 'atk', def: 'def', spa: 'spa', spatk: 'spa', satk: 'spa', spd: 'spd', spdef: 'spd', sdef: 'spd', spe: 'spe', speed: 'spe' }[k];
                    if (key) out.evs.push({ label: STAT_LABELS[key], value: parseInt(p[1], 10) });
                });
            } else if (/nature$/i.test(line)) out.nature = line.replace(/\s*nature$/i, '').trim();
            else if (line.charAt(0) === '-') out.moves.push(line.slice(1).trim());
        });
        return out;
    }

    /* ---------- toast + clipboard ---------- */
    var toastTimer = 0;
    function toast(msg) {
        var el = $('home-toast');
        if (!el) return;
        el.textContent = msg;
        el.classList.add('active');
        clearTimeout(toastTimer);
        toastTimer = setTimeout(function () { el.classList.remove('active'); }, 2600);
    }
    function copyText(text) {
        function fallback() {
            var ta = document.createElement('textarea');
            ta.value = text;
            ta.setAttribute('readonly', '');
            ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
            document.body.appendChild(ta);
            ta.select();
            var ok = false;
            try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
            document.body.removeChild(ta);
            return ok;
        }
        if (navigator.clipboard && window.isSecureContext) {
            return navigator.clipboard.writeText(text).then(function () { return true; }, function () { return fallback(); });
        }
        return Promise.resolve(fallback());
    }

    /* ---------- build of the day ---------- */
    function dayIndex(len) {
        var d = new Date();
        var key = d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
        // small integer hash so consecutive days do not walk the list in order
        var h = key;
        h = ((h >>> 16) ^ h) * 0x45d9f3b; h = ((h >>> 16) ^ h) * 0x45d9f3b; h = (h >>> 16) ^ h;
        return Math.abs(h) % len;
    }

    function rankOf(top, build) {
        var list = top[fmtKey(build)] || [];
        var key = norm(build.pokemon);
        for (var i = 0; i < list.length; i++) if (norm(list[i]) === key) return i + 1;
        return 0;
    }

    function buildPool(builds, top) {
        var usable = builds.filter(function (b) { return b && b.pokemon && typeof b.build === 'string' && b.build.trim(); });
        if (CURATED_IDS.length) {
            var ids = CURATED_IDS.map(String);
            var curated = usable.filter(function (b) { return ids.indexOf(String(b.id)) > -1; });
            if (curated.length) return curated;
        }
        var pool = usable.filter(function (b) {
            var r = rankOf(top, b);
            return isMeta(b) || (r > 0 && r <= FEATURED_TOP_N);
        });
        return pool.length ? pool : usable;
    }

    function renderFeatured(build, top, isDaily) {
        var host = $('featured-card');
        if (!host) return;
        var p = parsePaste(build.build);
        var fmt = fmtKey(build);
        var rank = rankOf(top, build);
        var item = p.item;
        var species = build.pokemon;

        var evs = p.evs.map(function (e) {
            return '<li><span>' + esc(e.label) + '</span><b>' + e.value + '</b></li>';
        }).join('');
        var moves = p.moves.slice(0, 4).map(function (m) { return '<li>' + esc(m) + '</li>'; }).join('');
        var facts = [
            p.ability ? ['Ability', p.ability] : null,
            p.nature ? ['Nature', p.nature] : null,
            p.tera ? ['Tera', p.tera] : null,
            item ? ['Item', item] : null
        ].filter(Boolean).map(function (f) {
            return '<div><dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd></div>';
        }).join('');

        host.setAttribute('aria-busy', 'false');
        host.classList.remove('feat--loading');
        host.innerHTML =
            '<div class="feat__mon">' +
                '<div class="feat__sprite">' +
                    '<img src="' + esc(spriteUrl(species)) + '" alt="' + esc(species) + '" width="120" height="120" decoding="async">' +
                    (itemUrl(item) ? '<img class="feat__item" src="' + esc(itemUrl(item)) + '" alt="' + esc(item) + '" width="32" height="32" decoding="async">' : '') +
                '</div>' +
                '<div class="feat__id">' +
                    '<div class="feat__badges">' +
                        '<span class="feat__badge feat__badge--' + fmt.toLowerCase() + '">' + fmt + '</span>' +
                        (rank ? '<span class="feat__badge feat__badge--rank">#' + rank + ' in ' + fmt + ' meta</span>' : (isMeta(build) ? '<span class="feat__badge feat__badge--rank">Meta set</span>' : '')) +
                    '</div>' +
                    '<h3 class="feat__name">' + esc(species) + '</h3>' +
                    '<p class="feat__sub">Build #' + esc(build.id) + '</p>' +
                '</div>' +
            '</div>' +
            '<div class="feat__body">' +
                '<div class="feat__col">' +
                    '<h4>Moves</h4>' +
                    (moves ? '<ul class="feat__moves">' + moves + '</ul>' : '<p class="feat__sub">No moves listed.</p>') +
                '</div>' +
                '<div class="feat__col">' +
                    '<h4>Set</h4>' +
                    '<dl class="feat__facts">' + facts + '</dl>' +
                    (evs ? '<ul class="feat__evs" aria-label="EV spread">' + evs + '</ul>' : '') +
                '</div>' +
            '</div>' +
            '<div class="feat__actions">' +
                '<a class="home-btn home-btn--primary" href="builds/?id=' + encodeURIComponent(build.id) + '">Open in builds</a>' +
                '<button type="button" class="home-btn home-btn--ghost" data-copy>Copy paste</button>' +
                '<button type="button" class="feat__shuffle" data-shuffle title="Show a different build">' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>Another build' +
                '</button>' +
            '</div>';

        var imgs = host.querySelectorAll('img');
        imgs[0].addEventListener('error', function () { spriteError(this); });
        if (imgs[1]) imgs[1].addEventListener('error', function () { itemError(this, item); });

        host.querySelector('[data-copy]').addEventListener('click', function () {
            var text = String(build.build).replace(/\r\n/g, '\n').trim() + '\n';
            copyText(text).then(function (ok) { toast(ok ? species + ' paste copied' : 'Copy failed. Check browser permissions'); });
        });

        var label = $('featured-date');
        if (label) {
            label.textContent = isDaily
                ? new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
                : 'Random pick';
        }
    }

    function initFeatured(builds, top) {
        var section = $('featured-section');
        var pool = buildPool(builds, top);
        if (!pool.length) { if (section) section.hidden = true; return; }
        var idx = dayIndex(pool.length);
        renderFeatured(pool[idx], top, true);

        $('featured-card').addEventListener('click', function (e) {
            if (!e.target.closest('[data-shuffle]')) return;
            if (pool.length > 1) {
                var next = idx;
                while (next === idx) next = Math.floor(Math.random() * pool.length);
                idx = next;
            }
            renderFeatured(pool[idx], top, false);
            var btn = $('featured-card').querySelector('[data-shuffle]');
            if (btn) btn.focus();
        });
    }

    /* ---------- tier list ---------- */
    function tierRows(names) {
        var rows = TIERS.map(function (t) { return { tier: t, items: [] }; });
        names.forEach(function (name, i) {
            var rank = i + 1;
            for (var k = 0; k < TIERS.length; k++) {
                if (rank <= TIERS[k].upTo) { rows[k].items.push({ name: name, rank: rank }); break; }
            }
        });
        return rows.filter(function (r) { return r.items.length; });
    }

    function renderTiers(top, format) {
        var host = $('tier-rows');
        if (!host) return;
        var names = (top[format] || []).filter(Boolean);
        var rows = tierRows(names);
        if (!rows.length) {
            host.innerHTML = '<p class="tier__empty">No ranking data for ' + esc(format) + ' yet.</p>';
            return;
        }
        host.innerHTML = rows.map(function (r) {
            var chips = r.items.map(function (it) {
                return '<a class="tier__chip" href="builds/?search=' + encodeURIComponent(it.name) + '" title="#' + it.rank + ' · See ' + esc(it.name) + ' builds">' +
                    '<img src="' + esc(spriteUrl(it.name)) + '" alt="" width="40" height="40" loading="lazy" decoding="async">' +
                    '<span class="tier__name">' + esc(it.name) + '</span>' +
                    '<span class="tier__rank">#' + it.rank + '</span>' +
                '</a>';
            }).join('');
            return '<div class="tier__row tier__row--' + r.tier.label.toLowerCase() + '">' +
                '<div class="tier__label" title="' + esc(r.tier.name) + '"><b>' + r.tier.label + '</b><span>' + esc(r.tier.name) + '</span></div>' +
                '<div class="tier__chips">' + chips + '</div>' +
            '</div>';
        }).join('');
        host.querySelectorAll('img').forEach(function (img) {
            img.addEventListener('error', function () { spriteError(this); });
        });
    }

    function initTiers(top) {
        var section = $('tier-section');
        if (!(top.Singles || []).length && !(top.Doubles || []).length) { if (section) section.hidden = true; return; }
        var tabs = Array.prototype.slice.call(document.querySelectorAll('[data-tier-format]'));
        var current = (top.Singles || []).length ? 'Singles' : 'Doubles';

        function select(format, focus) {
            current = format;
            tabs.forEach(function (t) {
                var on = t.getAttribute('data-tier-format') === format;
                t.setAttribute('aria-selected', on ? 'true' : 'false');
                t.tabIndex = on ? 0 : -1;
                if (on && focus) t.focus();
            });
            var panel = $('tier-rows');
            if (panel) panel.setAttribute('aria-labelledby', 'tier-tab-' + format.toLowerCase());
            renderTiers(top, format);
            var count = $('tier-count');
            if (count) count.textContent = (top[format] || []).length + ' ranked Pokémon';
        }

        tabs.forEach(function (t, i) {
            t.addEventListener('click', function () { select(t.getAttribute('data-tier-format')); });
            t.addEventListener('keydown', function (e) {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                e.preventDefault();
                var n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
                select(n.getAttribute('data-tier-format'), true);
            });
        });
        var note = $('tier-note');
        if (note) {
            var prev = 0;
            note.textContent = 'Tiers follow rank order: ' + TIERS.map(function (t) {
                var r = t.upTo === Infinity ? 'everything after #' + prev : (prev + 1 === t.upTo ? '#' + t.upTo : '#' + (prev + 1) + ' to #' + t.upTo);
                prev = t.upTo;
                return t.label + ' is ' + r;
            }).join(', ') + '.';
        }
        select(current);
    }

    /* ---------- boot ---------- */
    function fetchJson(url) {
        return fetch(url).then(function (r) {
            if (!r.ok) throw new Error(url + ' ' + r.status);
            return r.json();
        });
    }

    Promise.all([
        fetchJson('assets/builds.json').catch(function () { return []; }),
        fetchJson('assets/top_pokemons.json').catch(function () { return { Singles: [], Doubles: [] }; })
    ]).then(function (res) {
        var builds = Array.isArray(res[0]) ? res[0] : [];
        var top = res[1] || {};
        top = { Singles: Array.isArray(top.Singles) ? top.Singles : [], Doubles: Array.isArray(top.Doubles) ? top.Doubles : [] };
        if (builds.length) initFeatured(builds, top);
        else if ($('featured-section')) $('featured-section').hidden = true;
        initTiers(top);
    });
})();
