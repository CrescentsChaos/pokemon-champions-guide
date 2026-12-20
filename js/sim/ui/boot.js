/** Browser bootstrap for /simulator/: loads the JSON data, wires BattleCalc and starts the app. */
(function () {
    'use strict';
    var root = document.getElementById('sim-root'); var inline0 = !!window.__SIM_DATA__;
    function j(name) { return fetch('../assets/' + name + '.json').then(function (r) { if (!r.ok) throw new Error(name + ' ' + r.status); return r.json(); }); }
    function fail(e) { root.textContent = ''; var p = document.createElement('p'); p.className = 'sim-error'; p.textContent = 'The simulator could not start: ' + e.message; root.appendChild(p); if (window.console) console.error(e); }
    if (typeof setChampionsEvMode === 'function') setChampionsEvMode(true); else window.isChampionsMode = true;
    var inline = window.__SIM_DATA__; // set by simulator-standalone.html (all data inlined, works from file://)
    var names = ['pokemon', 'moves', 'abilities', 'items', 'builds', 'best_teams', 'top_pokemons'];
    Promise.resolve().then(function () { return inline ? names.map(function (n) { return inline[n]; }) : Promise.all(names.map(j)); }).then(function (a) {
        var data = Sim.Data.create({ pokemon: a[0], moves: a[1], abilities: a[2], items: a[3], builds: a[4], best_teams: a[5], top_pokemons: a[6] });
        var library = []; try { library = JSON.parse(localStorage.getItem('pkm_library') || '[]'); } catch (e) { library = []; }
        function download(name, text, type) { var b = new Blob([text], { type: type || 'text/plain' }); var u = URL.createObjectURL(b); var l = document.createElement('a'); l.href = u; l.download = name; document.body.appendChild(l); l.click(); l.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 1000); }
        var app = new Sim.App({ doc: document, root: root, announce: document.getElementById('sim-announce'), env: { BC: window.BattleCalc, calculateStat: window.calculateStat }, data: data, library: library, download: download,
            reducedMotion: window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches, ai: (Sim.HybridAI || Sim.HeuristicAI || null) });
        // Optional battlefield/pokeball config: window.SIM_PROPS (works from disk) and assets/props/props.json (see js/sim/props.js). A missing file is fine.
        if (window.Sim && Sim.Props) { if (window.SIM_PROPS) Sim.Props.configure(window.SIM_PROPS); if (!inline && window.fetch) fetch('../assets/props/props.json').then(function (r) { return r.ok ? r.json() : null; }).then(function (c) { if (c) Sim.Props.configure(c); }).catch(function () { /* no props.json */ }); }
        window.simApp = app;
        // Quick Battle hand-off from the home page: restore its setup and go straight to the team sheet. Anything unusable falls back to the normal setup screen.
        var quick = null;
        try { if (/[?&]quick=1(&|$)/.test(location.search)) { quick = JSON.parse(sessionStorage.getItem('pcg_quick_battle') || 'null'); sessionStorage.removeItem('pcg_quick_battle'); if (history.replaceState) history.replaceState(null, '', location.pathname); } } catch (e) { quick = null; }
        var room = (/[?&]room=([A-Za-z0-9]{6})(&|$)/.exec(location.search) || [])[1]; // shared private-room link
        var mode = (/[?&]mode=(ranked|online)(&|$)/.exec(location.search) || [])[1];
        if (mode && history.replaceState) history.replaceState(null, '', location.pathname);
        if (quick && app.applyQuick(quick)) app.start();
        else if (room && app.openJoin) app.openJoin(room);
        else if (mode && app.setPlayMode) app.setPlayMode(mode);
        else app.render();
        if (app.checkPending) app.checkPending(); // a ranked game closed mid-way counts as a loss
    }).catch(fail);
})();
