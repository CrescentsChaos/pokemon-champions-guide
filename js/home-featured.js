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
 * FORMAT: every part of this file follows window.HomeFormat (js/home-hub.js). Changing Singles/Doubles re-picks the
 * hero matchups, Build of the day and tier list together, so the whole page shows one meta.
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
    var TYPE_COLORS = {
        normal: '#A8A878', fire: '#F08030', water: '#6890F0', electric: '#F8D030',
        grass: '#78C850', ice: '#98D8D8', fighting: '#C03028', poison: '#A040A0',
        ground: '#E0C068', flying: '#A890F0', psychic: '#F85888', bug: '#A8B820',
        rock: '#B8A038', ghost: '#705898', dragon: '#7038F8', dark: '#705848',
        steel: '#B8B8D0', fairy: '#EE99AC'
    };

    function $(id) { return document.getElementById(id); }
    function currentFormat() { return window.HomeFormat ? window.HomeFormat.get() : 'Doubles'; }
    function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
            return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
        });
    }
    function speciesLabel(name) {
        return window.MegaSprites && window.MegaSprites.formatPokemonName
            ? window.MegaSprites.formatPokemonName(name)
            : String(name || '');
    }
    function isMeta(b) { return b && (b.isMeta === true || b.isMeta === 1 || b.isMeta === 'true'); }
    function fmtKey(b) { return String(b.format || 'Singles').toLowerCase() === 'doubles' ? 'Doubles' : 'Singles'; }
    function typeTagHtml(type) {
        if (!type || type === 'None' || type === '???') return '';
        var slug = String(type).toLowerCase().replace(/[^a-z]/g, '');
        return '<span class="type-tag type-' + slug + '">' + esc(type) + '</span>';
    }
    function catFile(damageClass) {
        var dc = String(damageClass || 'Status').toLowerCase();
        return dc === 'physical' ? 'move-physical' : dc === 'special' ? 'move-special' : 'move-status';
    }
    function speciesTypes(species, item) {
        var db = effectiveData(species, item);
        if (!db) return [];
        return [db.Type_1, db.Type_2].filter(function (t) { return t && t !== 'None'; });
    }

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
    var movesMap = {};
    var movesList = [];
    var allBuilds = [];

    function indexCoreData(data) {
        pokemonMap = {};
        movesMap = {};
        (data.pokemon || []).forEach(function (p) { if (p && p.Name) pokemonMap[norm(p.Name)] = p; });
        (data.moves || []).forEach(function (m) { if (m && m.name) movesMap[norm(m.name)] = m; });
        movesList = data.moves || [];
    }

    function initEngine(data) {
        indexCoreData(data);
        var g = typeof globalThis !== 'undefined' ? globalThis : window;
        var bc = g.BattleCalc;
        if (!bc || !bc.calculateDamage || !bc.buildCalcStateFromSlot || !bc.MoveIndex || typeof g.calculateStat !== 'function') return false;
        if (!data.pokemon.length || !data.moves.length) return false;
        try { bc.initMoveIndex(data.moves); } catch (e) { return false; }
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
            if ((/ite$/.test(it) || /itex$/.test(it) || /itey$/.test(it) || /itez$/.test(it)) && it !== 'eviolite' && it !== 'meteorite') {
                var suffix = /itex$/.test(it) ? 'megax' : /itey$/.test(it) ? 'megay' : /itez$/.test(it) ? 'megaz' : 'mega';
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
                var rec = movesMap[norm(mv.name)] || {};
                best = {
                    idx: idx, move: mv.name,
                    moveType: rec.type || mv.type || 'Normal',
                    moveCat: rec.damage_class || mv.damage_class || 'Physical',
                    min: parseFloat(res.minPercent) || 0, max: max, rolls: res.rolls
                };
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
                        threats.map(function (t) { return '<option value="' + esc(t.name) + '">#' + t.rank + ' ' + esc(speciesLabel(t.name)) + '</option>'; }).join('') +
                    '</select>' +
                '</label>' +
                '<span class="feat__foe" id="feat-foe" aria-hidden="true"></span>' +
                '<p class="feat__calcline" id="feat-calcline" aria-live="polite"></p>' +
                '<a class="home-btn home-btn--ghost feat__calcbtn" id="feat-calc" href="calc/">Calc this</a>' +
            '</div>'
            : '';

        var evTotal = p.evs.reduce(function (sum, e) { return sum + (parseInt(e.value, 10) || 0); }, 0);
        var evMax = p.evs.reduce(function (mx, e) { return Math.max(mx, parseInt(e.value, 10) || 0); }, 0);
        var isChampPts = evTotal <= 66 && evMax <= 32;
        var evLabelTitle = isChampPts ? 'Stat points (66/32 rule)' : 'EV spread (508/252)';
        var evLabelCap = isChampPts ? (evTotal + '/66 pts') : (evTotal + '/508 EVs');
        var evs = p.evs.map(function (e) {
            var fill = Math.max(0, Math.min(100, Math.round((parseInt(e.value, 10) || 0) / (isChampPts ? 32 : 252) * 100)));
            return '<li style="--fill:' + fill + '%"><span>' + esc(e.label) + '</span><b>' + e.value + '</b>' + (isChampPts ? '<small>/32</small>' : '') + '</li>';
        }).join('');
        var moves = p.moves.slice(0, 4).map(function (m) {
            var rec = movesMap[norm(m)];
            var mType = rec && rec.type ? rec.type : '';
            var mCat = rec && rec.damage_class ? rec.damage_class : '';
            var tc = mType ? (TYPE_COLORS[mType.toLowerCase()] || '') : '';
            var styleAttr = tc ? ' style="--move-tc:' + tc + '"' : '';
            return '<li class="feat__move"' + styleAttr + '>' +
                '<span class="feat__move-main">' +
                    (mCat ? '<img class="feat__move-cat" src="assets/' + catFile(mCat) + '.png" alt="' + esc(mCat) + '" width="19" height="19" decoding="async">' : '') +
                    '<span class="feat__move-name">' + esc(m) + '</span>' +
                '</span>' +
                (mType ? typeTagHtml(mType) : '') +
            '</li>';
        }).join('');
        var typesHtml = speciesTypes(species, item).map(typeTagHtml).join('');
        var facts = [
            p.ability ? ['Ability', p.ability] : null,
            p.nature ? ['Nature', p.nature] : null,
            p.tera ? ['Tera Type', p.tera] : null,
            item ? ['Held Item', item] : null
        ].filter(Boolean).map(function (f) {
            return '<div><dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd></div>';
        }).join('');

        host.setAttribute('aria-busy', 'false');
        host.classList.remove('feat--loading', 'feat--empty');
        host.innerHTML =
            '<div class="feat__mon">' +
                '<div class="feat__sprite">' +
                    '<img src="' + esc(spriteUrl(species, item)) + '" alt="' + esc(speciesLabel(species)) + '" width="156" height="156" decoding="async">' +
                    (itemUrl(item) ? '<img class="feat__item" src="' + esc(itemUrl(item)) + '" alt="' + esc(item) + '" width="36" height="36" decoding="async">' : '') +
                '</div>' +
                '<div class="feat__id">' +
                    '<div class="feat__badges">' +
                        '<span class="feat__badge feat__badge--' + fmt.toLowerCase() + '">' + fmt + '</span>' +
                        (rank ? '<span class="feat__badge feat__badge--rank">#' + rank + ' in ' + fmt + ' meta</span>' : (isMeta(build) ? '<span class="feat__badge feat__badge--rank">Meta set</span>' : '')) +
                    '</div>' +
                    '<h3 class="feat__name">' + esc(speciesLabel(species)) + '</h3>' +
                    '<div class="feat__types">' +
                        typesHtml +
                        (p.tera ? '<span class="feat__tera">Tera ' + esc(p.tera) + '</span>' : '') +
                    '</div>' +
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
                    (evs ? '<div class="feat__evhead"><span class="feat__evhead-tag">' + evLabelTitle + '</span><span class="feat__evhead-cap">' + evLabelCap + '</span></div><ul class="feat__evs" aria-label="Stat point spread">' + evs + '</ul>' : '') +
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
                    ? '<b>' + esc(m.best.move) + '</b> deals ' + pct(m.best.min) + '–' + pct(m.best.max) + '% to ' + esc(speciesLabel(m.defBuild.pokemon)) + ' · <span class="feat__ko">' + esc(koText(m.best.ko)) + '</span>'
                    : 'No damaging move in this set affects ' + esc(speciesLabel(m.defBuild.pokemon)) + '.';
            };
            sel.addEventListener('change', update);
            update();
        }

        host.querySelector('[data-copy]').addEventListener('click', function () {
            var text = String(build.build).replace(/\r\n/g, '\n').trim() + '\n';
            copyText(text).then(function (ok) { toast(ok ? speciesLabel(species) + ' paste copied' : 'Copy failed. Check browser permissions'); });
        });

        var label = $('featured-date');
        if (label) {
            label.textContent = isDaily
                ? new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })
                : 'Random pick';
        }
    }

    var feat = { pool: [], idx: 0, top: null, bound: false };

    function renderFeaturedEmpty(format) {
        var host = $('featured-card');
        if (!host) return;
        host.setAttribute('aria-busy', 'false');
        host.classList.remove('feat--loading');
        host.classList.add('feat--empty');
        host.innerHTML = '<p class="feat__empty">No ' + esc(format) + ' builds in the library yet. Switch format above, or <a href="builds/">browse every build</a>.</p>';
        var label = $('featured-date');
        if (label) label.textContent = '';
    }

    /** Picks today's build for one format (a different day, a different build) and wires the "Another build" shuffle once. */
    function initFeatured(builds, top, format) {
        feat.top = top;
        var inFormat = builds.filter(function (b) { return b && fmtKey(b) === format; });
        var pool = buildPool(inFormat, top);
        feat.pool = pool;
        if (!pool.length) { renderFeaturedEmpty(format); return pool; }
        feat.idx = dayIndex(pool.length);
        pool._start = feat.idx;
        renderFeatured(pool[feat.idx], top, true);

        var host = $('featured-card');
        if (host && !feat.bound) {
            feat.bound = true;
            host.addEventListener('click', function (e) {
                if (!e.target.closest('[data-shuffle]') || !feat.pool.length) return;
                if (feat.pool.length > 1) {
                    var next = feat.idx;
                    while (next === feat.idx) next = Math.floor(Math.random() * feat.pool.length);
                    feat.idx = next;
                }
                renderFeatured(feat.pool[feat.idx], feat.top, false);
                var btn = host.querySelector('[data-shuffle]');
                if (btn) btn.focus();
            });
        }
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

    function buildCountsFor(format) {
        var counts = {};
        allBuilds.forEach(function (b) {
            if (fmtKey(b) !== format) return;
            var k = norm(b.pokemon);
            counts[k] = (counts[k] || 0) + 1;
        });
        return counts;
    }

    /* Tier rows are grids whose column count is chosen per row, so a row never ends in a lone card or a pair
       (B tier had 10 Pokémon and wrapped 9 + 1). Tile size is shared by all rows so the columns line up. */
    var TILE_GAP = 9;
    function pickColumns(n, max) {
        max = Math.max(1, Math.min(max, n));
        function fill(c) { return (n % c || c) / c; }                 // how full the last row is
        var cols = Math.ceil(n / Math.ceil(n / max));                 // evenly split, e.g. 10 -> 5 + 5
        if (fill(cols) >= 0.66) return cols;
        for (var c = max; c >= 2; c--) if (fill(c) >= 0.66) return c;
        var best = cols, bf = fill(cols);
        for (var k = max; k >= 2; k--) if (fill(k) > bf) { best = k; bf = fill(k); }
        return best;
    }
    function balanceTiers() {
        var host = $('tier-rows');
        if (!host) return;
        var rows = host.querySelectorAll('.tier__chips');
        if (!rows.length) return;
        var cs = window.getComputedStyle(rows[0]);
        var w = rows[0].clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
        if (!(w > 0)) return;
        var min = w < 420 ? 76 : 88;
        var max = Math.max(1, Math.floor((w + TILE_GAP) / (min + TILE_GAP)));
        var tile = Math.max(min, Math.min(124, Math.floor((w - TILE_GAP * (max - 1)) / max)));
        host.style.setProperty('--tile', tile + 'px');
        Array.prototype.forEach.call(rows, function (c) { c.style.setProperty('--cols', pickColumns(c.children.length, max)); });
    }

    function renderTiers(top, format) {
        var host = $('tier-rows');
        if (!host) return [];
        var names = (top[format] || []).filter(Boolean).slice(0, TIER_LIMIT);
        var rows = tierRows(names);
        if (!rows.length) {
            host.innerHTML = '<p class="tier__empty">No ranking data for ' + esc(format) + ' yet.</p>';
            return [];
        }
        var counts = buildCountsFor(format);
        host.innerHTML = rows.map(function (r) {
            var chips = r.items.map(function (it) {
                var nBuilds = counts[norm(it.name)] || 0;
                var buildLabel = nBuilds === 1 ? '1 build' : nBuilds > 1 ? nBuilds + ' builds' : 'Ranked';
                var name = speciesLabel(it.name);
                var ariaLabel = esc(name) + ', #' + it.rank + ' ' + format + ', ' + buildLabel + '. See builds';
                return '<a class="tier__mon" href="builds/?search=' + encodeURIComponent(it.name) + '" title="' + esc(name) + ' · #' + it.rank + ' (' + buildLabel + ')" aria-label="' + ariaLabel + '">' +
                    '<span class="tier__art"><img src="' + esc(spriteUrl(it.name)) + '" alt="" width="52" height="52" loading="lazy" decoding="async" data-species="' + esc(it.name) + '"></span>' +
                    '<span class="tier__mon-name">' + esc(name) + '</span>' +
                    '<span class="tier__mon-builds">' + buildLabel + '</span>' +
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
        balanceTiers();
        return rows;
    }

    function updateTierNote(rows, totalShown) {
        var note = $('tier-note');
        if (!note) return;
        var prefix = window.ChampionsAPI ? window.ChampionsAPI.statusLabel() + '. ' : '';
        if (!rows.length || !totalShown) {
            note.textContent = prefix + 'Showing ladder-ranked Pokémon when data is available.';
            return;
        }
        var summary = rows.map(function (r) {
            var first = r.items[0].rank;
            var last = r.items[r.items.length - 1].rank;
            var span = first === last ? '#' + first : '#' + first + ' to #' + last;
            return r.tier.label + ' (' + span + ')';
        }).join(', ');
        note.textContent = prefix + 'Showing top ' + totalShown + ' ranked Pokémon: ' + summary + '.';
    }

    function initTiers(top) {
        var section = $('tier-section');
        if (!(top.Singles || []).length && !(top.Doubles || []).length) { if (section) section.hidden = true; return null; }
        var tabs = Array.prototype.slice.call(document.querySelectorAll('[data-tier-format]'));

        function select(format, focus) {
            tabs.forEach(function (t) {
                var on = t.getAttribute('data-tier-format') === format;
                t.setAttribute('aria-selected', on ? 'true' : 'false');
                t.tabIndex = on ? 0 : -1;
                if (on && focus) t.focus();
            });
            var panel = $('tier-rows');
            if (panel) panel.setAttribute('aria-labelledby', 'tier-tab-' + format.toLowerCase());
            var rows = renderTiers(top, format);
            var shown = Math.min(TIER_LIMIT, (top[format] || []).length);
            var count = $('tier-count');
            if (count) count.textContent = shown ? 'Top ' + shown + ' ' + format.toLowerCase() : '';
            updateTierNote(rows, shown);
        }

        // the tabs are a second handle on the page-wide format, not a separate setting
        function choose(format) { if (window.HomeFormat) window.HomeFormat.set(format); else select(format); }
        tabs.forEach(function (t, i) {
            t.addEventListener('click', function () { choose(t.getAttribute('data-tier-format')); });
            t.addEventListener('keydown', function (e) {
                if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
                e.preventDefault();
                var n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
                choose(n.getAttribute('data-tier-format'));
                n.focus();
            });
        });

        var grid = $('tier-rows');
        if (grid && 'ResizeObserver' in window) {
            var raf = 0;
            new ResizeObserver(function () { cancelAnimationFrame(raf); raf = requestAnimationFrame(balanceTiers); }).observe(grid);
        } else window.addEventListener('resize', balanceTiers);

        select(currentFormat());
        return select;
    }

    /* ---------- live hero ---------- */
    var STATIC_SAMPLES = [
        {
            atk: 'Garchomp', def: 'Incineroar', move: 'Earthquake', moveType: 'Ground', moveCat: 'Physical',
            field: 'Doubles', min: 112.1, max: 132.5, verdict: 'Guaranteed OHKO',
            atkTypes: ['Dragon', 'Ground'], defTypes: ['Fire', 'Dark'],
            atkItem: 'Choice Band', defItem: 'Safety Goggles',
            atkSub: 'Choice Band · Jolly', defSub: 'Safety Goggles · Careful'
        },
        {
            atk: 'Dragonite', def: 'Rillaboom', move: 'Ice Spinner', moveType: 'Ice', moveCat: 'Physical',
            field: 'Doubles', min: 58.6, max: 69.1, verdict: 'Guaranteed 2HKO',
            atkTypes: ['Dragon', 'Flying'], defTypes: ['Grass'],
            atkItem: 'Clear Amulet', defItem: 'Assault Vest',
            atkSub: 'Clear Amulet · Adamant', defSub: 'Assault Vest · Adamant'
        },
        {
            atk: 'Kingambit', def: 'Gholdengo', move: 'Sucker Punch', moveType: 'Dark', moveCat: 'Physical',
            field: 'Singles', min: 84.3, max: 99.4, verdict: 'Guaranteed 2HKO',
            atkTypes: ['Dark', 'Steel'], defTypes: ['Steel', 'Ghost'],
            atkItem: 'Black Glasses', defItem: 'Leftovers',
            atkSub: 'Black Glasses · Adamant', defSub: 'Leftovers · Modest'
        },
        {
            atk: 'Dragapult', def: 'Sinistcha', move: 'Shadow Ball', moveType: 'Ghost', moveCat: 'Special',
            field: 'Doubles', min: 91.8, max: 108.0, verdict: '50% chance to OHKO',
            atkTypes: ['Dragon', 'Ghost'], defTypes: ['Grass', 'Ghost'],
            atkItem: 'Choice Specs', defItem: 'Sitrus Berry',
            atkSub: 'Choice Specs · Timid', defSub: 'Sitrus Berry · Calm'
        }
    ];

    var heroRaf = 0, heroToken = 0, heroTimers = { start: 0, interval: 0 };
    function staticFor(format) {
        var own = STATIC_SAMPLES.filter(function (s) { return s.field === format; });
        return own.length ? own : STATIC_SAMPLES;
    }

    function pickBestLiveMatchup(pool, top, minMaxPct) {
        var out = [], seen = {};
        var start = pool._start || 0;
        for (var step = 0; step < pool.length && out.length < HERO_ROLLS; step++) {
            var a = pool[(start + step) % pool.length];
            var fmt = fmtKey(a);
            if (seen[norm(a.pokemon)]) continue;
            var list = top[fmt] || [];
            var bestForAtk = null;
            for (var r = 0; r < list.length && r < 14; r++) {
                if (norm(list[r]) === norm(a.pokemon)) continue;
                var d = findMetaBuildForSpecies(list[r], fmt, allBuilds);
                if (!d) continue;
                var m = calcMatchup(a, d);
                if (!m || !m.best || m.best.max < minMaxPct) continue;
                if (!bestForAtk || (m.best.max <= 150 && bestForAtk.best.max > 150) || m.best.max > bestForAtk.best.max) {
                    bestForAtk = m;
                    if (m.best.max >= 55 && m.best.max <= 140) break;
                }
            }
            if (bestForAtk) { seen[norm(a.pokemon)] = true; out.push(bestForAtk); }
        }
        return out;
    }

    /** Matchups for the hero: prefer decisive meta calcs (45%+ damage) rather than 1% resisted hits. */
    function liveMatchups(pool, top) {
        var out = pickBestLiveMatchup(pool, top, 45);
        if (out.length < 2) out = pickBestLiveMatchup(pool, top, 25);
        if (!out.length) out = pickBestLiveMatchup(pool, top, 1);
        return out;
    }

    function setRollItemSub(hostId, subId, item, subText) {
        var host = $(hostId);
        if (!host) return;
        host.innerHTML = '';
        var url = itemUrl(item);
        if (url) {
            var icon = document.createElement('img');
            icon.className = 'roll__item-icon';
            icon.src = url;
            icon.alt = '';
            icon.width = 18;
            icon.height = 18;
            icon.decoding = 'async';
            icon.addEventListener('error', function () { itemError(icon, item); });
            host.appendChild(icon);
        }
        var role = document.createElement('span');
        role.className = 'roll__role';
        if (subId) role.id = subId;
        role.textContent = subText || 'Meta set';
        host.appendChild(role);
    }

    function initHero(matchups, format) {
        var maxEl = $('roll-max'), minEl = $('roll-min');
        if (!maxEl || !minEl) return;
        var token = ++heroToken;
        cancelAnimationFrame(heroRaf); clearTimeout(heroTimers.start); clearInterval(heroTimers.interval);
        var live = matchups.length > 0;
        var samples = live ? matchups.map(function (m) {
            var atkDbTypes = [m.atk.type1, m.atk.type2].filter(function (t) { return t && t !== 'None'; });
            var defDbTypes = [m.def.type1, m.def.type2].filter(function (t) { return t && t !== 'None'; });
            return {
                atk: m.atkBuild.pokemon, def: m.defBuild.pokemon,
                atkTypes: atkDbTypes.length ? atkDbTypes : speciesTypes(m.atkBuild.pokemon, m.atk.item),
                defTypes: defDbTypes.length ? defDbTypes : speciesTypes(m.defBuild.pokemon, m.def.item),
                move: m.best.move, moveType: m.best.moveType, moveCat: m.best.moveCat,
                field: m.fmt, min: m.best.min, max: m.best.max, verdict: koText(m.best.ko),
                atkItem: m.atk.item, defItem: m.def.item,
                atkSub: [m.atk.item !== 'None' ? m.atk.item : '', m.atk.nature].filter(Boolean).join(' · '),
                defSub: [m.def.item !== 'None' ? m.def.item : '', m.def.nature].filter(Boolean).join(' · '),
                link: calcLink(m)
            };
        }) : staticFor(format);

        if (live) {
            $('roll-chip').textContent = 'Live calc';
            $('roll-foot').textContent = 'Real spreads from the build library, Champions stat rules, default field.';
            $('roll-link').hidden = false;
        } else {
            $('roll-link').hidden = true;
            $('roll-chip').textContent = 'Meta calc';
            $('roll-foot').textContent = 'Illustrative Champions calcs. Open the calculator for exact rolls.';
        }

        var i = 0;
        var reduced = function () { return document.documentElement.getAttribute('data-motion') === 'off'; };

        function show(s, animate) {
            $('roll-atk').textContent = s.atk;
            $('roll-def').textContent = s.def;
            buildSpriteInto($('roll-atk-sprite'), s.atk, s.atkItem);
            buildSpriteInto($('roll-def-sprite'), s.def, s.defItem);
            var atkTypesEl = $('roll-atk-types'), defTypesEl = $('roll-def-types');
            if (atkTypesEl) atkTypesEl.innerHTML = (s.atkTypes || speciesTypes(s.atk, s.atkItem)).map(typeTagHtml).join('');
            if (defTypesEl) defTypesEl.innerHTML = (s.defTypes || speciesTypes(s.def, s.defItem)).map(typeTagHtml).join('');
            setRollItemSub('roll-atk-item', 'roll-atk-sub', s.atkItem, s.atkSub || 'Attacker');
            setRollItemSub('roll-def-item', 'roll-def-sub', s.defItem, s.defSub || 'Defender');

            $('roll-move').textContent = s.move;
            var catEl = $('roll-move-cat');
            if (catEl && s.moveCat) {
                catEl.src = 'assets/' + catFile(s.moveCat) + '.png';
                catEl.alt = s.moveCat + ' move';
                catEl.hidden = false;
            }
            var typeEl = $('roll-move-type');
            if (typeEl) {
                var mvType = s.moveType || 'Normal';
                typeEl.className = 'type-tag type-' + mvType.toLowerCase().replace(/[^a-z]/g, '') + ' roll__move-type';
                typeEl.textContent = mvType;
            }
            document.querySelector('.roll__field').textContent = s.field;
            $('roll-verdict').textContent = s.verdict;
            if (s.link) $('roll-link').href = s.link;
            var remMax = Math.max(0, 100 - Math.min(100, s.min));
            var remMin = Math.max(0, 100 - Math.min(100, s.max));
            var dur = animate ? 1100 : 0;
            maxEl.style.transition = minEl.style.transition = animate ? 'transform 1.1s cubic-bezier(0.22,1,0.36,1)' : 'none';
            maxEl.style.transform = 'scaleX(' + remMax / 100 + ')';
            minEl.style.transform = 'scaleX(' + remMin / 100 + ')';
            var start = performance.now();
            cancelAnimationFrame(heroRaf);
            (function tick(now) {
                var t = dur ? Math.min(1, (now - start) / dur) : 1;
                var e = 1 - Math.pow(1 - t, 3);
                $('roll-range').textContent = (s.min * e).toFixed(1) + '% – ' + (s.max * e).toFixed(1) + '%';
                if (t < 1) heroRaf = requestAnimationFrame(tick);
            })(start);
        }

        maxEl.style.transform = minEl.style.transform = 'scaleX(1)';
        heroTimers.start = setTimeout(function () { if (token === heroToken) show(samples[0], !reduced()); }, reduced() ? 0 : 500);
        if (samples.length > 1 && !reduced()) {
            heroTimers.interval = setInterval(function () {
                if (document.hidden || reduced() || token !== heroToken) return;
                maxEl.style.transition = minEl.style.transition = 'transform 0.35s ease-in';
                maxEl.style.transform = minEl.style.transform = 'scaleX(1)';
                setTimeout(function () { if (token !== heroToken) return; i = (i + 1) % samples.length; show(samples[i], true); }, 380);
            }, 5200);
        }
    }

    /* ---------- boot ---------- */
    window.HomeData.then(function (data) {
        allBuilds = data.builds;
        var engine = initEngine(data);
        var selectTier = null;
        var started = false;

        /** Everything that depends on the format, in one place so the sections can never disagree. */
        function applyFormat(format) {
            var pool = [];
            if (data.builds.length) pool = initFeatured(data.builds, data.top, format);
            else if ($('featured-section')) $('featured-section').hidden = true;
            if (started && selectTier) selectTier(format);
            var matchups = [];
            if (engine && pool.length) {
                try { matchups = liveMatchups(pool, data.top); } catch (e) { console.warn('Home: live hero failed', e); }
            }
            initHero(matchups, format);
        }

        selectTier = initTiers(data.top);
        applyFormat(currentFormat());
        started = true;
        if (window.HomeFormat) window.HomeFormat.onChange(applyFormat);
    });
})();
