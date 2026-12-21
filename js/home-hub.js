/**
 * Home page hub: one format for the whole page, the Quick Launch bar and the data-trust badge.
 *
 * FORMAT
 *   window.HomeFormat.get()            -> 'Singles' | 'Doubles'
 *   window.HomeFormat.set(format)      -> saves it (localStorage 'pcg.format'), updates every control and label, calls listeners
 *   window.HomeFormat.onChange(fn)     -> fn(format) whenever it changes
 *   The hero damage roll, Build of the day, tier list and the Builds card all follow this value (js/home-featured.js
 *   subscribes). "/?format=singles" opens the page in that format.
 *
 * QUICK LAUNCH
 *   Format toggle + optional team import + one button. The team (Showdown text or a pokepast.es link) is checked here,
 *   stored in sessionStorage 'pcg_quick_import' and handed to simulator/?import=1 (js/sim/ui/boot.js puts it in Team 1's
 *   PokePaste box). With no team the button just opens simulator/.
 *
 * HOW TO EDIT
 *   - DEFAULT_FORMAT: the format first-time visitors see.
 *   - SIM_FORMATS: formats the simulator can play. Singles is not supported yet, so choosing it shows a note
 *     (add 'Singles' here once the simulator can run it and the note disappears).
 */
(function () {
    'use strict';

    var FORMATS = ['Singles', 'Doubles'];
    var DEFAULT_FORMAT = 'Doubles';
    var SIM_FORMATS = ['Doubles'];
    var STORE_KEY = 'pcg.format';
    var HANDOFF_KEY = 'pcg_quick_import';
    var MAX_TEAM_CHARS = 20000;

    function $(id) { return document.getElementById(id); }

    /* ---------- shared format ---------- */
    function readFormat() {
        var fromUrl = null;
        try {
            var q = new URLSearchParams(window.location.search).get('format');
            if (q) fromUrl = FORMATS.filter(function (f) { return f.toLowerCase() === q.toLowerCase(); })[0] || null;
        } catch (e) { /* ignore */ }
        if (fromUrl) return fromUrl;
        try {
            var v = window.localStorage.getItem(STORE_KEY);
            if (FORMATS.indexOf(v) > -1) return v;
        } catch (e) { /* ignore */ }
        return DEFAULT_FORMAT;
    }

    var current = readFormat();
    var listeners = [];
    var hubState = { names: [], link: false, error: '' };

    function setFormat(f) {
        if (FORMATS.indexOf(f) < 0 || f === current) return;
        current = f;
        try { window.localStorage.setItem(STORE_KEY, f); } catch (e) { /* ignore */ }
        applyFormat();
        listeners.slice().forEach(function (fn) { try { fn(f); } catch (e) { console.warn('format listener failed', e); } });
    }

    window.HomeFormat = {
        FORMATS: FORMATS,
        get: function () { return current; },
        set: setFormat,
        onChange: function (fn) { listeners.push(fn); }
    };

    /* ---------- labels that follow the format ---------- */
    var buildCounts = { Singles: null, Doubles: null };

    function applyFormat() {
        document.documentElement.setAttribute('data-home-format', current.toLowerCase());
        Array.prototype.forEach.call(document.querySelectorAll('#format-toggle .seg__btn'), function (b) {
            var on = b.getAttribute('data-format') === current;
            b.setAttribute('aria-checked', on ? 'true' : 'false');
            b.tabIndex = on ? 0 : -1;
        });
        Array.prototype.forEach.call(document.querySelectorAll('[data-format-chip]'), function (c) { c.textContent = current; });
        var badge = $('badge-format');
        if (badge) badge.textContent = current;
        var link = $('stat-link-builds');
        if (link) {
            link.href = 'builds/?format=' + encodeURIComponent(current);
            var n = buildCounts[current];
            var sub = link.querySelector('.home-stat__go');
            if (sub) sub.textContent = n != null ? 'Open ' + n.toLocaleString('en-US') + ' ' + current + ' builds' : 'Open ' + current + ' builds';
        }
        renderHint();
    }

    function initToggle() {
        var group = $('format-toggle');
        if (!group) return;
        var btns = Array.prototype.slice.call(group.querySelectorAll('.seg__btn'));
        btns.forEach(function (b, i) {
            b.addEventListener('click', function () { setFormat(b.getAttribute('data-format')); });
            b.addEventListener('keydown', function (e) {
                var dir = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
                if (!dir) return;
                e.preventDefault();
                var next = btns[(i + dir + btns.length) % btns.length];
                setFormat(next.getAttribute('data-format'));
                next.focus();
            });
        });
    }

    /* ---------- Quick Launch ---------- */
    function speciesFromHead(line) {
        var head = String(line || '').split('@')[0].trim();
        head = head.replace(/\s*\((?:M|F)\)\s*$/i, '');
        var m = head.match(/^(.*?)\s*\(([^()]+)\)$/);
        if (m && m[2]) head = m[2];
        return head.trim();
    }
    /** Pokémon found in a Showdown/PokéPaste export (a block only counts when it has set lines, so stray text is ignored). */
    function teamNames(text) {
        var blocks = String(text || '').replace(/\r/g, '').split(/\n\s*\n/);
        var names = [];
        blocks.forEach(function (block) {
            var lines = block.split('\n').map(function (l) { return l.trim(); }).filter(Boolean);
            if (!lines.length) return;
            var isSet = lines.slice(1).some(function (l) { return /^(ability|evs|ivs|level|tera type|shiny|happiness)\s*:/i.test(l) || /\bnature$/i.test(l) || l.charAt(0) === '-'; });
            if (!isSet) return;
            var name = speciesFromHead(lines[0]);
            if (name) names.push(name);
        });
        return names;
    }
    function pasteId(text) {
        var t = String(text || '').trim();
        if (/\n/.test(t)) return '';
        var m = t.match(/pokepast\.es\/([a-zA-Z0-9]+)/);
        return m ? m[1] : '';
    }

    function renderHint() {
        var hint = $('ql-hint');
        if (!hint) return;
        var msg = '', tone = '';
        if (hubState.error) { msg = hubState.error; tone = 'error'; }
        else if (hubState.link) { msg = 'pokepast.es link ready. It is loaded when you open the simulator.'; tone = 'ok'; }
        else if (hubState.names.length) {
            var n = hubState.names.length;
            msg = n + ' Pokémon found: ' + hubState.names.slice(0, 6).join(', ') + (n > 6 ? ' (the simulator uses the first 6)' : '');
            tone = 'ok';
        } else if (SIM_FORMATS.indexOf(current) < 0) {
            msg = 'The simulator plays ' + SIM_FORMATS.join(' and ') + ' for now. Your ' + current + ' choice still applies to builds, the calculator and this page.';
            tone = 'note';
        }
        hint.textContent = msg;
        hint.setAttribute('data-tone', tone);
        hint.hidden = !msg;
    }

    function fitTextarea(ta) {
        ta.style.height = 'auto';
        var max = 176;
        ta.style.height = Math.min(ta.scrollHeight + 2, max) + 'px';
        ta.style.overflowY = ta.scrollHeight + 2 > max ? 'auto' : 'hidden';
    }

    function fetchPaste(id) {
        var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = ctl ? setTimeout(function () { ctl.abort(); }, 9000) : null;
        return fetch('https://pokepast.es/' + id + '/json', ctl ? { signal: ctl.signal } : undefined).then(function (r) {
            if (!r.ok) throw new Error('pokepast.es answered ' + r.status);
            return r.json();
        }).then(function (data) {
            var text = data && data.paste ? String(data.paste) : '';
            if (!text) throw new Error('that paste is empty');
            return text;
        }).finally(function () { if (timer) clearTimeout(timer); });
    }

    function initQuickLaunch() {
        var form = $('ql-form'), ta = $('ql-import'), go = $('ql-go');
        if (!form || !ta || !go) return;
        var busy = false;

        function onInput() {
            fitTextarea(ta);
            hubState.error = '';
            var raw = ta.value.trim();
            hubState.link = !!pasteId(raw);
            hubState.names = hubState.link ? [] : teamNames(raw);
            renderHint();
        }
        ta.addEventListener('input', onInput);
        ta.addEventListener('paste', function () { setTimeout(onInput, 0); });
        ta.addEventListener('keydown', function (e) {
            /* Enter launches; Shift+Enter adds a line (needed for pasting by hand) */
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (pasteId(ta.value) || !/\n/.test(ta.value.trim()))) {
                e.preventDefault();
                form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true }));
            }
        });

        function fail(msg) {
            hubState.error = msg;
            renderHint();
            ta.setAttribute('aria-invalid', 'true');
            ta.focus();
        }
        function setBusy(on, label) {
            busy = on;
            go.disabled = on;
            go.textContent = on ? label : 'Open simulator';
            form.setAttribute('aria-busy', on ? 'true' : 'false');
        }

        form.addEventListener('submit', function (e) {
            e.preventDefault();
            if (busy) return;
            ta.removeAttribute('aria-invalid');
            hubState.error = '';
            var raw = ta.value.trim();
            if (!raw) { window.location.href = 'simulator/'; return; }
            if (raw.length > MAX_TEAM_CHARS) { fail('That is too long to be a team. Paste one export of up to 6 Pokémon.'); return; }

            var id = pasteId(raw);
            setBusy(true, id ? 'Loading paste…' : 'Opening…');
            var getText = id ? fetchPaste(id) : Promise.resolve(raw);
            getText.then(function (text) {
                var names = teamNames(text);
                if (!names.length) throw new Error('no Pokémon found. Use the Showdown export format (name, ability, EVs, moves).');
                try {
                    window.sessionStorage.setItem(HANDOFF_KEY, JSON.stringify({ v: 1, paste: text, format: current, at: Date.now() }));
                } catch (err) {
                    throw new Error('your browser blocked saving the team. Open the simulator and paste it there.');
                }
                window.location.href = 'simulator/?import=1';
            }).catch(function (err) {
                setBusy(false);
                var msg = String(err && err.message || err);
                if (id && /Failed to fetch|NetworkError|aborted|pokepast\.es answered/i.test(msg)) {
                    msg = 'Could not load that link from pokepast.es. Open it, choose Raw, and paste the text here instead.';
                    fail(msg);
                } else {
                    fail('Could not import: ' + msg.replace(/^./, function (c) { return c.toLowerCase(); }));
                }
            });
        });

        /* Back/forward cache: never come back to a stuck button */
        window.addEventListener('pageshow', function (e) { if (e.persisted) setBusy(false); });
    }

    /* ---------- data-trust badge ---------- */
    function parseStamp(v) {
        if (v == null || v === '') return 0;
        var t = typeof v === 'number' ? (v < 1e12 ? v * 1000 : v) : Date.parse(v);
        if (!Number.isFinite(t)) return 0;
        var now = Date.now();
        return t > Date.UTC(2020, 0, 1) && t < now + 864e5 ? t : 0;
    }
    /** The API's own "data as of" time when the rankings response carries one (top-level keys only). */
    function apiStamp(raw) {
        if (!raw || typeof raw !== 'object') return 0;
        var best = 0;
        Object.keys(raw).forEach(function (k) {
            if (!/(updated|generated|as_?of|refreshed|snapshot|date)/i.test(k)) return;
            var t = parseStamp(raw[k]);
            if (t > best) best = t;
        });
        return best;
    }
    function rel(ts) {
        var s = Math.max(0, (Date.now() - ts) / 1000);
        if (s < 45) return 'just now';
        var m = Math.round(s / 60);
        if (m < 60) return m + ' min ago';
        var h = Math.round(m / 60);
        if (h < 24) return h + ' h ago';
        var d = Math.round(h / 24);
        return d + (d === 1 ? ' day ago' : ' days ago');
    }

    var stampCache = { ts: 0, from: 'sync' };

    function renderBadge() {
        var patch = $('badge-patch'), upd = $('badge-updated');
        if (patch) patch.textContent = 'Champions · ' + (window.PCG_PATCH || '');
        if (!upd) return;
        var api = window.ChampionsAPI;
        var st = api && api.status ? api.status() : null;
        if (!st || st.state === 'idle') { upd.textContent = 'Checking ladder data…'; return; }
        if (st.state === 'offline') { upd.textContent = 'Live ladder unavailable · showing the saved build library'; return; }
        var season = (st.season && st.season !== 'Current') ? st.season : 'Current season';
        var ts = stampCache.ts || st.fetchedAt;
        var verb = stampCache.ts ? 'updated' : 'synced';
        var lead = st.state === 'cached' ? 'Saved ladder' : 'Live ladder';
        upd.textContent = lead + ' · ' + season + (ts ? ' · ' + verb + ' ' + rel(ts) : '');
        if (ts) upd.title = new Date(ts).toLocaleString();
    }

    function initBadge() {
        renderBadge();
        var api = window.ChampionsAPI;
        if (api && api.getRankings) {
            /* cached by the API client, so this costs nothing extra; used only to read the API's own timestamp if it sends one */
            api.getRankings(current).then(function (raw) { stampCache.ts = apiStamp(raw); renderBadge(); }, function () { renderBadge(); });
        }
        window.addEventListener('champions:rankings', renderBadge);
        if (window.HomeData) window.HomeData.then(renderBadge, renderBadge);
        setInterval(function () { if (!document.hidden) renderBadge(); }, 60000);
    }

    function initCounts() {
        if (!window.HomeData) return;
        window.HomeData.then(function (d) {
            var c = { Singles: 0, Doubles: 0 };
            (d.builds || []).forEach(function (b) { c[String(b && b.format || 'Singles').toLowerCase() === 'doubles' ? 'Doubles' : 'Singles']++; });
            buildCounts = c;
            applyFormat();
        });
    }

    function init() {
        initToggle();
        initQuickLaunch();
        applyFormat();
        initBadge();
        initCounts();
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

    window.HomeHub = { teamNames: teamNames, pasteId: pasteId, apiStamp: apiStamp, rel: rel };
})();
