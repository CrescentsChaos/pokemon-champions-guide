/**
 * Home page: live damage hero, "Build of the day" with Calc this, and the tier list.
 *
 * Data (same files the other pages use):
 *   assets/builds.json        [{ id, pokemon, format, build (Showdown paste), isMeta? }, ...]
 *   ChampionsAPI.loadTopPokemons()  live ladder from /api/rankings: { Singles: [names in rank order], Doubles: [...] }
 *   assets/pokemon.json, assets/moves.json   (for the damage engine)
 *
 * The damage numbers come from the same engine as the calculator page (js/battle/*),
 * using the real spreads from builds.json and Champions stat rules.
 *
 * HOW TO EDIT
 *   - TIERS / TIER_LIMIT: how many ranks each tier covers, and how many Pokémon the list shows per format (30). Ranks come straight from the live ladder order (championsbattledata.com /api/rankings).
 *   - FEATURED_TOP_N: builds of Pokémon ranked this high (or tagged isMeta) are eligible for Build of the day.
 *   - CURATED_IDS: optional. Put build ids here to feature only those (e.g. ['12', '48']). Empty = automatic.
 *   - HERO_ROLLS: how many live matchups the hero card cycles through.
 *   - THREAT_CHOICES: how many top threats the "vs" menu on the featured card offers.
 */
(function () {
    'use strict';

    var TIERS = [
        { label: 'S', name: 'Top threats', upTo: 5 },
        { label: 'A', name: 'Strong picks', upTo: 12 },
        { label: 'B', name: 'Solid', upTo: 22 },
        { label: 'C', name: 'Situational', upTo: 30 }
    ];
    var TIER_LIMIT = 30;     // Pokémon shown per format in the tier list (keep equal to the last tier's upTo)
    var FEATURED_TOP_N = 10;
    var CURATED_IDS = [];
    var HERO_ROLLS = 4;
    var THREAT_CHOICES = 8;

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

    /* ---------- data: fetched once, shared with the inline stats script in index.html ---------- */
    function fetchJson(url, fallback) {
        return fetch(url).then(function (r) {
            if (!r.ok) throw new Error(url + ' ' + r.status);
            return r.json();
        }).catch(function (e) { console.warn('Home: could not load ' + url, e); return fallback; });
    }
    window.HomeData = Promise.all([
        fetchJson('assets/pokemon.json', []),
        fetchJson('assets/moves.json', []),
        fetchJson('assets/builds.json', []),
        (window.ChampionsAPI ? window.ChampionsAPI.loadTopPokemons() : Promise.resolve({})).catch(function (e) { console.warn('Home: live rankings unavailable', e); return {}; })
    ]).then(function (r) {
        var top = r[3] || {};
        return {
            pokemon: Array.isArray(r[0]) ? r[0] : [],
            moves: Array.isArray(r[1]) ? r[1] : [],
            builds: Array.isArray(r[2]) ? r[2] : [],
            top: { Singles: Array.isArray(top.Singles) ? top.Singles : [], Doubles: Array.isArray(top.Doubles) ? top.Doubles : [] }
        };
    });

    /* ---------- damage engine glue ---------- */
    var BC = null;          // BattleCalc, once data is loaded and the engine is usable
    var pokemonMap = {};
    var movesList = [];
    var allBuilds = [];

    function initEngine(data) {
        var g = typeof globalThis !== 'undefined' ? globalThis : window;
        var bc = g.BattleCalc;
        if (!bc || !bc.calculateDamage || !bc.buildCalcStateFromSlot || !bc.MoveIndex || typeof g.calculateStat !== 'function') return false;
        if (!data.pokemon.length || !data.moves.length) return false;
        try { bc.initMoveIndex(data.moves); } catch (e) { return false; }
        data.pokemon.forEach(function (p) { pokemonMap[norm(p.Name)] = p; });
        movesList = data.moves;
        BC = bc;
        return true;
    }

    function permanentForm(species, item) {
        var it = norm(item), sp = norm(species);
        var map = {
            rustedsword: ['zacian', 'zaciancrowned'], rustedshield: ['zamazenta', 'zamazentacrowned'],
            wellspringmask: ['ogerpon', 'ogerponwellspring'], hearthflamemask: ['ogerpon', 'ogerponhearthflame'],
            cornerstonemask: ['ogerpon', 'ogerponcornerstone'], adamantcrystal: ['dialga', 'dialgaorigin'],
            lustrousglobe: ['palkia', 'palkiaorigin'], griseouscore: ['giratina', 'giratinaorigin']
        };
        return map[it] && map[it][0] === sp ? map[it][1] : null;
    }
    /** Species record for a build, honouring Mega Stones and permanent forms (same rules as the counter tool). */
    function effectiveData(species, item) {
        var base = pokemonMap[norm(species)];
        if (!base) return null;
        if (item) {
            var perm = permanentForm(species, item);
            if (perm && pokemonMap[perm]) return pokemonMap[perm];
            var it = norm(item);
            if ((/ite$/.test(it) || /itex$/.test(it) || /itey$/.test(it)) && it !== 'eviolite' && it !== 'meteorite') {
                var suffix = /itex$/.test(it) ? 'megax' : /itey$/.test(it) ? 'megay' : 'mega';
                var mega = pokemonMap[norm(species) + suffix];
                if (mega) return mega;
            }
        }
        return base;
    }

    function parseSlot(text) {
        var slot = {
            item: '', ability: '', level: 50, tera: 'Normal', nature: 'Serious', moves: [],
            evs: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
            ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 }
        };
        var keyMap = { hp: 'hp', atk: 'atk', def: 'def', spa: 'spa', spatk: 'spa', satk: 'spa', spd: 'spd', spdef: 'spd', sdef: 'spd', spe: 'spe', speed: 'spe' };
        function spread(str, target) {
            str.split('/').forEach(function (part) {
                var m = part.trim().match(/(\d+)\s*([a-zA-Z.]+)/);
                if (!m) return;
                var k = keyMap[m[2].toLowerCase().replace('.', '')];
                if (k) target[k] = parseInt(m[1], 10);
            });
        }
        var lines = String(text || '').replace(/\r/g, '').split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
        if (!lines.length) return slot;
        var at = lines[0].indexOf('@');
        if (at > -1) slot.item = lines[0].slice(at + 1).trim();
        lines.slice(1).forEach(function (line) {
            var m;
            if ((m = line.match(/^Ability\s*:\s*(.+)$/i))) slot.ability = m[1].trim();
            else if ((m = line.match(/^Level\s*:\s*(\d+)/i))) slot.level = parseInt(m[1], 10) || 50;
            else if ((m = line.match(/^Tera Type\s*:\s*(.+)$/i))) slot.tera = m[1].trim();
            else if ((m = line.match(/^EVs\s*:\s*(.+)$/i))) spread(m[1], slot.evs);
            else if ((m = line.match(/^IVs\s*:\s*(.+)$/i))) spread(m[1], slot.ivs);
            else if (/nature$/i.test(line)) slot.nature = line.replace(/\s*nature$/i, '').trim();
            else if (line.charAt(0) === '-') slot.moves.push(line.slice(1).trim());
        });
        if (typeof coerceEvsForMode === 'function') slot.evs = coerceEvsForMode(slot.evs, true);
        return slot;
    }

    function stateFromBuild(build, id) {
        var slot = parseSlot(build.build);
        var db = effectiveData(build.pokemon, slot.item);
        if (!db) return null;
        try { return BC.buildCalcStateFromSlot(slot, id, db, movesList); } catch (e) { return null; }
    }

    /** One real calculation: the attacker's strongest move against the defender, default field. */
    function calcMatchup(atkBuild, defBuild) {
        if (!BC || !atkBuild || !defBuild) return null;
        var atk = stateFromBuild(atkBuild, 1), def = stateFromBuild(defBuild, 2);
        if (!atk || !def || !def.stats.hp) return null;
        var fmt = fmtKey(atkBuild);
        var field = BC.getDefaultField(fmt);
        var best = null;
        atk.moves.forEach(function (mv, idx) {
            if (!mv || mv.name === 'None') return;
            var res;
            try { res = BC.calculateDamage(atk, def, mv, field); } catch (e) { return; }
            var max = parseFloat(res.maxPercent) || 0;
            if (max > 0 && (!best || max > best.max)) {
                best = { idx: idx, move: mv.name, min: parseFloat(res.minPercent) || 0, max: max, rolls: res.rolls };
            }
        });
        if (best) {
            var hp = BC.getEffectiveDefenderHp ? BC.getEffectiveDefenderHp(def, field) : def.stats.hp;
            best.ko = BC.getKOChance(best.rolls, hp);
        }
        return { atk: atk, def: def, atkBuild: atkBuild, defBuild: defBuild, fmt: fmt, field: field, best: best };
    }

    /** Same token format the calculator page reads from #calc=... */
    function calcLink(m) {
        function ser(pk) {
            return {
                n: pk.name, l: pk.level, a: pk.ability, i: pk.item, nat: pk.nature, t1: pk.type1, t2: pk.type2,
                tera: false, tt: pk.teraType, st: 'Healthy', hp: 100, af: 0, th: 0, aa: false, ie: true,
                ev: Object.assign({}, pk.evs), iv: Object.assign({}, pk.ivs), b: Object.assign({}, pk.boosts),
                m: pk.moves.map(function (mv) { return { n: mv.name, c: !!mv.crit }; }), shiny: false
            };
        }
        var f = m.field;
        var payload = {
            v: 1, p1: ser(m.atk), p2: ser(m.def),
            field: { f: f.format, w: f.weather, t: f.terrain, g: !!f.gravity, mr: !!f.magicRoom, wr: !!f.wonderRoom, tr: !!f.trickRoom, r: Object.assign({}, f.ruins), s1: Object.assign({}, f.side1), s2: Object.assign({}, f.side2) },
            sm1: m.best ? m.best.idx : -1, sm2: -1, champs: true
        };
        var token;
        try { token = btoa(unescape(encodeURIComponent(JSON.stringify(payload)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
        catch (e) { return 'calc/'; }
        return 'calc/#calc=' + token;
    }

    function koText(label) {
        if (!label) return '';
        var m = label.match(/^([\d.]+)% chance to (\dHKO|OHKO)$/);
        if (m) return m[1] + '% to ' + m[2];
        return label === 'No immediate KO' ? '4HKO or worse' : label;
    }
    function pct(n) { return (Math.round(n * 10) / 10).toFixed(1); }

    /** Top threats of a format that have a library build and are not the attacker's own species. */
    function threatsFor(top, fmt, species, limit) {
        var out = [];
        (top[fmt] || []).forEach(function (name, i) {
            if (out.length >= limit || norm(name) === norm(species)) return;
            if (!findMetaBuildForSpecies(name, fmt, allBuilds)) return;
            out.push({ name: name, rank: i + 1 });
        });
        return out;
    }

    /* ---------- sprites (same resolver + fallback order as the Builds page: js/mega-sprites.js) ---------- */
    var SUBSTITUTE = 'https://play.pokemonshowdown.com/sprites/ani/substitute.gif';
    function spriteOpts(item) { return { item: item && String(item).toLowerCase() !== 'none' ? item : '' }; }
    function spriteUrl(species, item) {
        if (typeof MegaSprites !== 'undefined' && MegaSprites.spriteUrl) return MegaSprites.spriteUrl(species, spriteOpts(item));
        return 'https://play.pokemonshowdown.com/sprites/ani/' + String(species || '').toLowerCase().replace(/ /g, '-').replace(/\./g, '').replace(/[^a-z0-9-]/g, '') + '.gif';
    }
    function spriteError(img, species, item) {
        if (typeof MegaSprites !== 'undefined' && MegaSprites.spriteError) { MegaSprites.spriteError(img, species, spriteOpts(item)); return; }
        if (img.dataset.failed) { img.style.visibility = 'hidden'; return; }
        img.dataset.failed = '1';
        img.src = SUBSTITUTE;
    }
    /** <img> for a Pokémon with the full fallback chain attached. */
    function spriteEl(species, item, cls, size) {
        var img = document.createElement('img');
        if (cls) img.className = cls;
        img.alt = species || '';
        img.decoding = 'async';
        if (size) { img.width = size; img.height = size; }
        img.addEventListener('error', function () { spriteError(img, species, item); });
        img.src = spriteUrl(species, item);
        return img;
    }
    function itemUrl(item) {
        if (!item || String(item).toLowerCase() === 'none') return '';
        return 'https://www.serebii.net/itemdex/sprites/sv/' + String(item).toLowerCase().replace(/[^a-z0-9-]/g, '') + '.png';
    }
    function itemError(img, item) {
        if (img.dataset.failed || !item) { img.style.display = 'none'; return; }
        img.dataset.failed = '1';
        img.src = 'https://www.serebii.net/itemdex/sprites/' + String(item).toLowerCase().replace(/[^a-z0-9]/g, '') + '.png';
    }
    function itemEl(item, cls, size) {
        var src = itemUrl(item);
        if (!src) return null;
        var img = document.createElement('img');
        img.className = cls;
        img.alt = item;
        img.title = item;
        img.decoding = 'async';
        img.width = size; img.height = size;
        img.addEventListener('error', function () { itemError(img, item); });
        img.src = src;
        return img;
    }
    /** Sprite with its held item badge, for a build (calc builds on the hero card and the matchup strip). */
    function buildSpriteInto(host, species, item) {
        if (!host) return;
        host.textContent = '';
        if (!species) return;
        host.appendChild(spriteEl(species, item, 'mon__sprite', 64));
        var it = itemEl(item && String(item).toLowerCase() !== 'none' ? item : '', 'mon__item', 24);
        if (it) host.appendChild(it);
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
    var CTX = { top: { Singles: [], Doubles: [] } };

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
        CTX.top = top;
        var host = $('featured-card');
        if (!host) return;
        var p = parsePaste(build.build);
        var fmt = fmtKey(build);
        var rank = rankOf(top, build);
        var item = p.item;
        var species = build.pokemon;

        var threats = BC ? threatsFor(CTX.top, fmt, species, THREAT_CHOICES) : [];
        var calcHtml = threats.length
            ? '<div class="feat__calc">' +
                '<label class="feat__vs"><span>Matchup vs</span>' +
                    '<select id="feat-vs" aria-label="Top threat to calculate against">' +
                        threats.map(function (t) { return '<option value="' + esc(t.name) + '">#' + t.rank + ' ' + esc(t.name) + '</option>'; }).join('') +
                    '</select>' +
                '</label>' +
                '<span class="feat__foe" id="feat-foe" aria-hidden="true"></span>' +
                '<p class="feat__calcline" id="feat-calcline" aria-live="polite"></p>' +
                '<a class="home-btn home-btn--ghost feat__calcbtn" id="feat-calc" href="calc/">Calc this</a>' +
            '</div>'
            : '';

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
                    '<img src="' + esc(spriteUrl(species, item)) + '" alt="' + esc(species) + '" width="120" height="120" decoding="async">' +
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
            calcHtml +
            '<div class="feat__actions">' +
                '<a class="home-btn home-btn--primary" href="builds/?id=' + encodeURIComponent(build.id) + '">Open in builds</a>' +
                '<button type="button" class="home-btn home-btn--ghost" data-copy>Copy paste</button>' +
                '<button type="button" class="feat__shuffle" data-shuffle title="Show a different build">' +
                    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/></svg>Another build' +
                '</button>' +
            '</div>';

        var imgs = host.querySelectorAll('img');
        imgs[0].addEventListener('error', function () { spriteError(this, species, item); });
        if (imgs[1]) imgs[1].addEventListener('error', function () { itemError(this, item); });

        if (threats.length) {
            var sel = $('feat-vs');
            var update = function () {
                var defBuild = findMetaBuildForSpecies(sel.value, fmt, allBuilds);
                var m = calcMatchup(build, defBuild);
                var line = $('feat-calcline'), link = $('feat-calc');
                buildSpriteInto($('feat-foe'), m ? m.defBuild.pokemon : sel.value, m ? m.def.item : '');
                if (!m) { line.textContent = 'Could not calculate this matchup.'; link.href = 'calc/'; return; }
                link.href = calcLink(m);
                line.innerHTML = m.best
                    ? '<b>' + esc(m.best.move) + '</b> deals ' + pct(m.best.min) + '–' + pct(m.best.max) + '% to ' + esc(m.defBuild.pokemon) + ' · <span class="feat__ko">' + esc(koText(m.best.ko)) + '</span>'
                    : 'No damaging move in this set affects ' + esc(m.defBuild.pokemon) + '.';
            };
            sel.addEventListener('change', update);
            update();
        }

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
        if (!pool.length) { if (section) section.hidden = true; return pool; }
        var idx = dayIndex(pool.length);
        renderFeatured(pool[idx], top, true);
        pool._start = idx;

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
        return pool;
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
        var names = (top[format] || []).filter(Boolean).slice(0, TIER_LIMIT);
        var rows = tierRows(names);
        if (!rows.length) {
            host.innerHTML = '<p class="tier__empty">No ranking data for ' + esc(format) + ' yet.</p>';
            return;
        }
        host.innerHTML = rows.map(function (r) {
            var chips = r.items.map(function (it) {
                var label = esc(it.name) + ', #' + it.rank + ' ' + format + '. See builds';
                return '<a class="tier__mon" href="builds/?search=' + encodeURIComponent(it.name) + '" title="' + esc(it.name) + '" aria-label="' + label + '">' +
                    '<img src="' + esc(spriteUrl(it.name)) + '" alt="" width="64" height="64" loading="lazy" decoding="async" data-species="' + esc(it.name) + '">' +
                '</a>';
            }).join('');
            return '<div class="tier__row tier__row--' + r.tier.label.toLowerCase() + '">' +
                '<div class="tier__label" title="' + esc(r.tier.name) + '"><b>' + r.tier.label + '</b><span>' + esc(r.tier.name) + '</span></div>' +
                '<div class="tier__chips">' + chips + '</div>' +
            '</div>';
        }).join('');
        host.querySelectorAll('img').forEach(function (img) {
            img.addEventListener('error', function () { spriteError(this, this.getAttribute('data-species')); });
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
            if (count) count.textContent = 'Top ' + Math.min(TIER_LIMIT, (top[format] || []).length) + ' ' + format.toLowerCase();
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
            note.textContent = (window.ChampionsAPI ? window.ChampionsAPI.statusLabel() + '. ' : '') + 'Tiers follow ladder rank order: ' + TIERS.map(function (t) {
                var r = prev + 1 === t.upTo ? '#' + t.upTo : '#' + (prev + 1) + ' to #' + t.upTo;
                prev = t.upTo;
                return t.label + ' is ' + r;
            }).join(', ') + '.';
        }
        select(current);
    }

    /* ---------- live hero ---------- */
    var STATIC_SAMPLES = [
        { atk: 'Garchomp', def: 'Corviknight', move: 'Earthquake', field: 'Singles', min: 31.4, max: 37.2, verdict: '3HKO' },
        { atk: 'Dragonite', def: 'Rillaboom', move: 'Ice Spinner', field: 'Doubles', min: 58.6, max: 69.1, verdict: '2HKO' },
        { atk: 'Kingambit', def: 'Gholdengo', move: 'Sucker Punch', field: 'Singles', min: 84.3, max: 99.4, verdict: 'Possible 2HKO' },
        { atk: 'Dragapult', def: 'Sinistcha', move: 'Shadow Ball', field: 'Doubles', min: 91.8, max: 108.0, verdict: 'Chance to OHKO' }
    ];

    /** Matchups for the hero: today's featured build vs #1, then the next builds vs #2, #3, ... */
    function liveMatchups(pool, top) {
        var out = [], seen = {};
        var start = pool._start || 0;
        for (var step = 0; step < pool.length && out.length < HERO_ROLLS; step++) {
            var a = pool[(start + step) % pool.length];
            var fmt = fmtKey(a);
            if (seen[norm(a.pokemon)]) continue;
            var list = top[fmt] || [];
            for (var r = out.length; r < list.length && r < out.length + 6; r++) {
                if (norm(list[r]) === norm(a.pokemon)) continue;
                var d = findMetaBuildForSpecies(list[r], fmt, allBuilds);
                if (!d) continue;
                var m = calcMatchup(a, d);
                if (m && m.best) { seen[norm(a.pokemon)] = true; out.push(m); break; }
            }
        }
        return out;
    }

    function initHero(matchups) {
        var maxEl = $('roll-max'), minEl = $('roll-min');
        if (!maxEl || !minEl) return;
        var live = matchups.length > 0;
        var samples = live ? matchups.map(function (m) {
            return {
                atk: m.atkBuild.pokemon, def: m.defBuild.pokemon, move: m.best.move, field: m.fmt,
                min: m.best.min, max: m.best.max, verdict: koText(m.best.ko),
                atkItem: m.atk.item, defItem: m.def.item,
                atkSub: [m.atk.item !== 'None' ? m.atk.item : '', m.atk.nature].filter(Boolean).join(' · '),
                defSub: [m.def.item !== 'None' ? m.def.item : '', m.def.nature].filter(Boolean).join(' · '),
                link: calcLink(m)
            };
        }) : STATIC_SAMPLES;

        if (live) {
            $('roll-chip').textContent = 'Live calc';
            $('roll-foot').textContent = 'Real spreads from the build library, Champions stat rules, default field.';
            $('roll-link').hidden = false;
        }

        var i = 0, raf = 0;
        var reduced = function () { return document.documentElement.getAttribute('data-motion') === 'off'; };

        function show(s, animate) {
            $('roll-atk').textContent = s.atk;
            $('roll-def').textContent = s.def;
            buildSpriteInto($('roll-atk-sprite'), s.atk, s.atkItem);
            buildSpriteInto($('roll-def-sprite'), s.def, s.defItem);
            $('roll-atk-sub').textContent = s.atkSub || 'Attacker';
            $('roll-def-sub').textContent = s.defSub || 'Defender';
            $('roll-move').textContent = s.move;
            document.querySelector('.roll__field').textContent = s.field;
            $('roll-verdict').textContent = s.verdict;
            if (s.link) $('roll-link').href = s.link;
            var remMax = Math.max(0, 100 - s.min), remMin = Math.max(0, 100 - s.max);
            var dur = animate ? 1100 : 0;
            maxEl.style.transition = minEl.style.transition = animate ? 'transform 1.1s cubic-bezier(0.22,1,0.36,1)' : 'none';
            maxEl.style.transform = 'scaleX(' + remMax / 100 + ')';
            minEl.style.transform = 'scaleX(' + remMin / 100 + ')';
            var start = performance.now();
            cancelAnimationFrame(raf);
            (function tick(now) {
                var t = dur ? Math.min(1, (now - start) / dur) : 1;
                var e = 1 - Math.pow(1 - t, 3);
                $('roll-range').textContent = (s.min * e).toFixed(1) + '% – ' + (s.max * e).toFixed(1) + '%';
                if (t < 1) raf = requestAnimationFrame(tick);
            })(start);
        }

        maxEl.style.transform = minEl.style.transform = 'scaleX(1)';
        setTimeout(function () { show(samples[0], !reduced()); }, reduced() ? 0 : 500);
        if (samples.length > 1 && !reduced()) {
            setInterval(function () {
                if (document.hidden || reduced()) return;
                maxEl.style.transition = minEl.style.transition = 'transform 0.35s ease-in';
                maxEl.style.transform = minEl.style.transform = 'scaleX(1)';
                setTimeout(function () { i = (i + 1) % samples.length; show(samples[i], true); }, 380);
            }, 5200);
        }
    }

    /* ---------- boot ---------- */
    window.HomeData.then(function (data) {
        allBuilds = data.builds;
        var engine = initEngine(data);
        var pool = [];
        if (data.builds.length) pool = initFeatured(data.builds, data.top);
        else if ($('featured-section')) $('featured-section').hidden = true;
        initTiers(data.top);
        var matchups = [];
        if (engine && pool.length) {
            try { matchups = liveMatchups(pool, data.top); } catch (e) { console.warn('Home: live hero failed', e); }
        }
        initHero(matchups);
    });
})();
