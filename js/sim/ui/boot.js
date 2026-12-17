/** Browser bootstrap for /simulator/: loads the JSON data, wires BattleCalc and starts the app. */
(function () {
    'use strict';
    var root = document.getElementById('sim-root'); var inline0 = !!window.__SIM_DATA__;
    function j(name) { return fetch('../assets/' + name + '.json').then(function (r) { if (!r.ok) throw new Error(name + ' ' + r.status); return r.json(); }); }
    function fail(e) { root.textContent = ''; var p = document.createElement('p'); p.className = 'sim-error'; p.textContent = 'The simulator could not start: ' + e.message; root.appendChild(p); if (window.console) console.error(e); }
    // Battlefield props: optional assets/props/props.json (ignored if absent / on file://) and window.SIM_PROPS (inline override)
    var propsReady = Promise.resolve();
    if (window.Sim && Sim.Props) {
        if (window.SIM_PROPS) Sim.Props.configure(window.SIM_PROPS);
        else if (!inline0) propsReady = fetch('../assets/props/props.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (c) { if (c) Sim.Props.configure(c); }).catch(function () { /* optional */ });
    }
    if (typeof setChampionsEvMode === 'function') setChampionsEvMode(true); else window.isChampionsMode = true;
    var inline = window.__SIM_DATA__; // set by simulator-standalone.html (all data inlined, works from file://)
    var names = ['pokemon', 'moves', 'abilities', 'items', 'builds', 'best_teams', 'top_pokemons'];
    propsReady.then(function () { return inline ? names.map(function (n) { return inline[n]; }) : Promise.all(names.map(j)); }).then(function (a) {
        var data = Sim.Data.create({ pokemon: a[0], moves: a[1], abilities: a[2], items: a[3], builds: a[4], best_teams: a[5], top_pokemons: a[6] });
        var library = []; try { library = JSON.parse(localStorage.getItem('pkm_library') || '[]'); } catch (e) { library = []; }
        function download(name, text, type) { var b = new Blob([text], { type: type || 'text/plain' }); var u = URL.createObjectURL(b); var l = document.createElement('a'); l.href = u; l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 1000); }
        var app = new Sim.App({ doc: document, root: root, announce: document.getElementById('sim-announce'), env: { BC: window.BattleCalc, calculateStat: window.calculateStat }, data: data, library: library, download: download,
            reducedMotion: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches, ai: (Sim.HybridAI || Sim.HeuristicAI || null) });
        window.simApp = app; app.render();
    }).catch(fail);
})();
