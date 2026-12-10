/**
 * Pokémon Champions Battle Data API client (live data for the whole site).
 *
 * Reference: pokemon_champions_battle_data_api.md   Base URL: https://championsbattledata.com
 *
 * This file replaces assets/top_pokemons.json. Every page that used to read that file now calls
 * ChampionsAPI.loadTopPokemons(), which builds the same { Singles: [names], Doubles: [names] } shape
 * from GET /api/rankings, so existing code (meta ranks, tier list, threat lists, counters) keeps working.
 *
 * PUBLIC API (window.ChampionsAPI)
 *   loadTopPokemons()                   -> Promise<{ Singles: string[], Doubles: string[] }>  (also sets globalThis._topPokemonsCache)
 *   getRankings(format, opts)           -> raw /api/rankings response ({ season, format, total, rankings: [...] })
 *   getRankOf(name, format)             -> 1-based ladder position from the loaded rankings, or null
 *   getPokemon(name, opts)              -> /api/pokemon/:name       (opts: format, season, days)
 *   getBattle(format, name, opts)       -> /api/battle/:format/:name (opts: season, days)
 *   getUsage(format, name, opts)        -> battle rows grouped by category: { move: [], item: [], ability: [], nature: [], teammate: [], spread: [] }
 *   getMetadata(baseName)               -> /api/metadata/:name
 *   getIndex()                          -> /api (index of every Pokémon, seasons, daily folders)
 *   spriteUrl(savedName) / typeIconUrl(type) / assetUrl(path)
 *   status()                            -> { state: 'idle'|'live'|'cached'|'offline', season, fetchedAt, error }
 *   clearCache()
 *
 * HOW TO EDIT
 *   - SEASON: which season the site follows ('Current' = live ladder).
 *   - TTL: how long each kind of response is reused before the site asks the API again.
 *   - Responses are cached in memory and in localStorage; if the API is unreachable the last good copy is used.
 */
(function (global) {
    'use strict';

    var API_BASE = 'https://championsbattledata.com';
    var SEASON = 'Current';
    var FORMATS = ['Singles', 'Doubles'];
    var CACHE_PREFIX = 'pcg.champapi.v1:';
    var MIN = 60 * 1000;
    var TTL = { rankings: 10 * MIN, index: 60 * MIN, battle: 30 * MIN, pokemon: 30 * MIN, metadata: 24 * 60 * MIN };
    var REQUEST_TIMEOUT = 12000;

    var mem = {};          // key -> { t, data }
    var inflight = {};     // key -> Promise
    var state = { state: 'idle', season: SEASON, fetchedAt: 0, error: null };
    var topPromise = null;
    var rankInfo = { Singles: {}, Doubles: {} };   // format -> normalizedName -> position

    function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, ''); }

    function fmtKey(format) {
        return String(format || 'Singles').toLowerCase() === 'doubles' ? 'Doubles' : 'Singles';
    }

    /* Root of the site (so sprites/assets resolve from /builds/, /calc/, ... and from the home page). */
    var ROOT = (function () {
        try {
            var s = document.currentScript && document.currentScript.src;
            if (s) return s.replace(/js\/champions-api\.js.*$/, '');
        } catch (e) { /* ignore */ }
        return global.PCG_ROOT || '';
    })();

    /* ---------- storage ---------- */
    function readStore(key) {
        try {
            var raw = global.localStorage.getItem(CACHE_PREFIX + key);
            return raw ? JSON.parse(raw) : null;
        } catch (e) { return null; }
    }
    function writeStore(key, entry) {
        try { global.localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry)); }
        catch (e) { /* quota or private mode: memory cache still works */ }
    }
    function clearCache() {
        mem = {}; inflight = {}; topPromise = null;
        try {
            Object.keys(global.localStorage).forEach(function (k) {
                if (k.indexOf(CACHE_PREFIX) === 0) global.localStorage.removeItem(k);
            });
        } catch (e) { /* ignore */ }
    }

    /* ---------- fetching ---------- */
    function fetchJson(path) {
        var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
        var timer = ctl ? setTimeout(function () { ctl.abort(); }, REQUEST_TIMEOUT) : null;
        return fetch(API_BASE + path, ctl ? { signal: ctl.signal } : undefined).then(function (res) {
            if (!res.ok) throw new Error('API ' + res.status + ' ' + path);
            return res.json();
        }).finally(function () { if (timer) clearTimeout(timer); });
    }

    /**
     * GET with a cache. Fresh copy -> returned straight away. Stale or missing -> asks the API;
     * if that fails, falls back to the stale copy (state becomes 'cached'), otherwise rejects.
     */
    function apiGet(path, ttl) {
        var now = Date.now();
        var hit = mem[path] || (mem[path] = readStore(path));
        if (hit && now - hit.t < ttl) return Promise.resolve(hit.data);
        if (inflight[path]) return inflight[path];
        var p = fetchJson(path).then(function (data) {
            var entry = { t: Date.now(), data: data };
            mem[path] = entry;
            writeStore(path, entry);
            state.state = 'live'; state.fetchedAt = entry.t; state.error = null;
            return data;
        }).catch(function (err) {
            if (hit) {
                state.state = 'cached'; state.fetchedAt = hit.t; state.error = String(err && err.message || err);
                return hit.data;
            }
            state.state = 'offline'; state.error = String(err && err.message || err);
            throw err;
        }).finally(function () { delete inflight[path]; });
        inflight[path] = p;
        return p;
    }

    function qs(params) {
        var out = [];
        Object.keys(params || {}).forEach(function (k) {
            var v = params[k];
            if (v !== undefined && v !== null && v !== '') out.push(encodeURIComponent(k) + '=' + encodeURIComponent(v));
        });
        return out.length ? '?' + out.join('&') : '';
    }

    /* ---------- endpoints ---------- */
    function getIndex() { return apiGet('/api', TTL.index); }

    function getRankings(format, opts) {
        opts = opts || {};
        return apiGet('/api/rankings' + qs({
            format: fmtKey(format), season: opts.season || SEASON, limit: opts.limit, offset: opts.offset, name: opts.name
        }), TTL.rankings);
    }

    function getPokemon(name, opts) {
        opts = opts || {};
        return apiGet('/api/pokemon/' + encodeURIComponent(norm(name) ? showdownId(name) : name) + qs({
            format: opts.format ? fmtKey(opts.format) : undefined, season: opts.season, days: opts.days
        }), TTL.pokemon);
    }

    function getBattle(format, name, opts) {
        opts = opts || {};
        return apiGet('/api/battle/' + fmtKey(format) + '/' + encodeURIComponent(showdownId(name)) + qs({
            season: opts.season, days: opts.days
        }), TTL.battle);
    }

    function getMetadata(baseName) {
        return apiGet('/api/metadata/' + encodeURIComponent(norm(baseName)), TTL.metadata);
    }

    /** Showdown internal id: lowercase letters and digits only ("Rotom-Wash" -> "rotomwash"). */
    function showdownId(name) { return norm(name); }

    /** Battle rows grouped by category (move, item, ability, nature, teammate, spread, ...), each sorted by rank. */
    function getUsage(format, name, opts) {
        return getBattle(format, name, opts).then(function (res) {
            var out = { move: [], item: [], ability: [], nature: [], teammate: [], spread: [] };
            (res && res.rows || []).forEach(function (row) {
                var cat = String(row.category || '').toLowerCase().replace(/s$/, '');
                if (!out[cat]) out[cat] = [];
                out[cat].push(row);
            });
            Object.keys(out).forEach(function (cat) {
                out[cat].sort(function (a, b) {
                    return (Number(a.rank) || 0) - (Number(b.rank) || 0) || (Number(b.percentage_value) || 0) - (Number(a.percentage_value) || 0);
                });
            });
            out._raw = res;
            return out;
        });
    }

    /* ---------- assets ---------- */
    function assetUrl(path) {
        return API_BASE + '/' + String(path || '').split('/').map(encodeURIComponent).join('/');
    }
    function spriteUrl(savedName) { return assetUrl('pokemon_champions_assets/pokemon/' + savedName + '.png'); }
    function typeIconUrl(type) { return assetUrl('pokemon_champions_assets/types/' + type + '.png'); }

    /* ---------- rankings -> the { Singles, Doubles } lists the site already understands ---------- */
    var localNamesPromise = null;
    function loadLocalNames() {
        if (!localNamesPromise) {
            localNamesPromise = fetch(ROOT + 'assets/pokemon.json').then(function (r) {
                return r.ok ? r.json() : [];
            }).then(function (list) {
                var map = {};
                (Array.isArray(list) ? list : []).forEach(function (p) {
                    var n = p && (p.Name || p.name);
                    if (n) map[norm(n)] = n;
                });
                return map;
            }).catch(function () { return {}; });
        }
        return localNamesPromise;
    }

    /** Picks the spelling the rest of the site uses (pokemon.json) so names match builds, calc and counters. */
    function displayName(entry, local) {
        var tries = [entry.battleName, entry.name, entry.showdownId, entry.slug];
        for (var i = 0; i < tries.length; i++) {
            var hit = tries[i] && local[norm(tries[i])];
            if (hit) return hit;
        }
        return entry.battleName || entry.name || entry.showdownId || '';
    }

    function loadTopPokemons(force) {
        if (force) { topPromise = null; }
        if (topPromise) return topPromise;
        topPromise = Promise.all([
            loadLocalNames(),
            Promise.all(FORMATS.map(function (f) {
                return getRankings(f).then(function (r) { return r; }, function () { return null; });
            }))
        ]).then(function (res) {
            var local = res[0], lists = res[1];
            var out = { Singles: [], Doubles: [] };
            FORMATS.forEach(function (f, i) {
                var r = lists[i];
                rankInfo[f] = {};
                if (!r || !Array.isArray(r.rankings)) return;
                if (r.season) state.season = r.season;
                r.rankings.slice().sort(function (a, b) { return (a.position || 0) - (b.position || 0); }).forEach(function (e) {
                    var n = displayName(e, local);
                    if (!n) return;
                    out[f].push(n);
                    rankInfo[f][norm(n)] = e.position || out[f].length;
                });
            });
            var g = global;
            g._topPokemonsCache = out;
            g._topPokemonsMeta = { season: state.season, status: state.state, fetchedAt: state.fetchedAt };
            try { global.dispatchEvent(new CustomEvent('champions:rankings', { detail: out })); } catch (e) { /* ignore */ }
            return out;
        });
        return topPromise;
    }

    function getRankOf(name, format) {
        var p = rankInfo[fmtKey(format)][norm(name)];
        return p || null;
    }

    function status() { return { state: state.state, season: state.season, fetchedAt: state.fetchedAt, error: state.error }; }

    /** Short label for UI notes, e.g. "Live ladder · Current season · updated 3:42 PM". */
    function statusLabel() {
        var s = status();
        if (s.state === 'offline') return 'Live ladder data unavailable right now';
        var when = s.fetchedAt ? new Date(s.fetchedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';
        var base = (s.state === 'cached' ? 'Saved ladder data' : 'Live ladder data') + ' · ' + (s.season || SEASON) + ' season';
        return when ? base + ' · updated ' + when : base;
    }

    global.ChampionsAPI = {
        API_BASE: API_BASE,
        FORMATS: FORMATS,
        loadTopPokemons: loadTopPokemons,
        getIndex: getIndex,
        getRankings: getRankings,
        getRankOf: getRankOf,
        getPokemon: getPokemon,
        getBattle: getBattle,
        getUsage: getUsage,
        getMetadata: getMetadata,
        showdownId: showdownId,
        assetUrl: assetUrl,
        spriteUrl: spriteUrl,
        typeIconUrl: typeIconUrl,
        status: status,
        statusLabel: statusLabel,
        clearCache: clearCache
    };
})(typeof globalThis !== 'undefined' ? globalThis : window);
