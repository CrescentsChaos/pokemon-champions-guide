/**
 * Quick Battle (home page). Lazily loads the simulator's team/setup code, shows the same setup options as the Battle Simulator
 * (every team source, seed, opponent, Terastallization, Live Coach) in a compact "matchup" layout, then hands the choices to
 * /simulator/?quick=1, which opens straight on the team sheet.
 *
 * It reuses Sim.App (viewPicker, proMatches, randomPro, teamFor, ...) instead of copying it, so both pages stay in step.
 * Hand-off: App.exportQuick() -> sessionStorage 'pcg_quick_battle' -> boot.js applyQuick() + start().
 * Usage: QuickBattle.mount(document.getElementById('quick-battle-root'), { base: '' });
 */
(function (root) {
    'use strict';
    var DEPS = ['js/sim/prng.js', 'js/sim/data.js', 'js/sim/paste.js', 'js/sim/team.js', 'js/sim/ui/viewmodel.js', 'js/sim/ui/app.js'];
    var DATA = ['pokemon', 'moves', 'abilities', 'items', 'builds', 'best_teams', 'top_pokemons'];
    var STORE_KEY = 'pcg_quick_battle';

    function loadScript(src) {
        return new Promise(function (ok, bad) {
            var s = document.createElement('script'); s.src = src; s.async = false;
            s.onload = ok; s.onerror = function () { bad(new Error('Could not load ' + src)); };
            document.head.appendChild(s);
        });
    }
    function loadJson(url) { return fetch(url).then(function (r) { if (!r.ok) throw new Error(url + ' ' + r.status); return r.json(); }); }

    var QuickApp = null;
    function define() {
        if (QuickApp) return QuickApp;
        var Sim = root.Sim;
        QuickApp = class QuickApp extends Sim.App {
            constructor(o) {
                super(o);
                this.qbTarget = o.target || 'simulator/'; this.homeMode = 'quick'; this.qbOpen = false; this.qbGoing = false; this._qbSideEls = [null, null]; this._qbBuilding = false;
                // two different random Pro Teams to start with, so the page is ready to play in one click
                if (this.best.length) { this._qbRandomBest(0); this._qbRandomBest(1); }
            }
            _qbRandomBest(i) {
                var s = this.sel[i]; var legal = this.best.map(function (b, k) { return b.validation.ok ? k : -1; }).filter(function (k) { return k >= 0; });
                var pool = legal.length ? legal : this.best.map(function (b, k) { return k; });
                var other = i === 1 ? this.sel[0].best : -1; if (pool.length > 1) pool = pool.filter(function (k) { return k !== other; });
                s.mode = 'best'; s.best = pool[Math.floor(Math.random() * pool.length)]; s.proPage = Math.floor(s.best / 20);
            }
            // The home page lists the same opponents the simulator page offers; the engines themselves only run on the simulator page.
            aiChoices() { return [{ id: 'hybrid', name: 'Hybrid AI' }, { id: 'heuristic', name: 'Heuristic AI' }, { id: 'random', name: 'Random bot' }]; }

            oppKey() { return this.mode === 'ai' ? 'ai:' + this.aiKind : this.mode; }
            oppName() { return this.mode === 'hotseat' ? 'Hot-seat' : this.mode === 'random' ? 'Random bot' : this.aiKind === 'hybrid' ? 'Hybrid AI' : 'Heuristic AI'; }

            /** One side of the matchup banner: label, team name, the six Pokemon, legality and quick actions. */
            _qbSide(i) {
                var h = this.h.bind(this); var self = this; var t = this.teamFor(i); var ok = t.validation.ok; var s = this.sel[i];
                var label = i === 0 ? 'You' : (this.mode === 'hotseat' ? 'Player 2' : 'Opponent');
                var mons = [];
                for (var k = 0; k < 6; k++) {
                    var x = t.slots[k];
                    mons.push(x ? h('span', { class: 'qb-mon', title: x.species + (x.item ? ' @ ' + x.item : '') }, this.spriteImg(x.species, { class: 'qb-sprite', loading: 'lazy' }, x.item))
                        : h('span', { class: 'qb-mon qb-mon--empty', 'aria-hidden': 'true' }));
                }
                var status = t.slots.length === 0 ? h('span', { class: 'qb-legal qb-legal--bad', text: 'No team yet' })
                    : ok ? h('span', { class: 'qb-legal qb-legal--ok', text: 'Legal · ' + t.slots.length + ' Pokémon' })
                        : h('span', { class: 'qb-legal qb-legal--bad', title: t.validation.errors.slice(0, 3).join('; '), text: 'Not legal' });
                return h('section', { class: 'qb-side ' + (i === 0 ? 'qb-side--you' : 'qb-side--foe'), 'aria-label': label + ' team' }, [
                    h('div', { class: 'qb-side-head' }, [h('span', { class: 'qb-chip', text: label }), i === 1 ? h('span', { class: 'qb-ai', text: this.oppName() }) : h('span', { class: 'qb-ai', text: 'Your pick' })]),
                    h('h3', { class: 'qb-team-name', text: this.teamLabel(i) }),
                    h('div', { class: 'qb-mons' }, mons),
                    h('div', { class: 'qb-side-foot' }, [status, h('span', { class: 'qb-side-btns' }, [
                        this.btn('Randomize', function () { if (s.mode === 'random') self.roll(i); else self.randomPro(i); }, { class: 'sim-btn qb-mini', 'aria-label': 'Randomize ' + label.toLowerCase() + ' team' }),
                        this.btn('Change', function () { self.qbOpen = true; self.render(); var d = self.root.querySelector('.qb-teams'); if (d && d.scrollIntoView) d.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, { class: 'sim-btn qb-mini', 'aria-label': 'Change ' + label.toLowerCase() + ' team' })])])
                ]);
            }
            _qbRefresh(i) {
                if (this._qbBuilding) return;
                var old = this._qbSideEls[i]; if (!old || !old.parentNode) return;
                var fresh = this._qbSide(i); old.parentNode.replaceChild(fresh, old); this._qbSideEls[i] = fresh;
            }
            // Called by the pickers whenever the selection changes (also without a full redraw), so the banner never goes stale.
            teamSummary(i) { var el = super.teamSummary(i); try { this._qbRefresh(i); } catch (e) { /* banner only */ } return el; }

            homeModeTabs() {
                var self = this;
                return this.h('div', { class: 'qb-seg qb-mode-tabs', role: 'group', 'aria-label': 'Battle mode' }, [
                    ['quick', 'Quick Battle'], ['ranked', 'Ladder vs AI'], ['online', 'Online']
                ].map(function (mode) {
                    return self.btn(mode[1], function () { self.homeMode = mode[0]; self.render(); }, {
                        class: 'qb-seg-btn' + (self.homeMode === mode[0] ? ' on' : ''),
                        'aria-pressed': self.homeMode === mode[0] ? 'true' : 'false'
                    });
                }));
            }

            viewHomeMode() {
                var mode = this.homeMode;
                var ranked = mode === 'ranked';
                var title = ranked ? 'Ladder vs AI' : 'Online battles';
                var description = ranked
                    ? 'Bring your team against a ranked AI opponent. Wins and losses change your local rating.'
                    : 'Queue for ranked or casual matches, or create a private room to play a friend.';
                var action = ranked ? 'Open Ladder vs AI' : 'Open Online setup';
                var targetMode = ranked ? 'ranked' : 'online';
                var self = this;
                return this.h('div', { class: 'qb-mode-panel' }, [
                    this.h('div', {}, [this.h('h3', { text: title }), this.h('p', { text: description })]),
                    this.btn(action, function () { self.win.location.href = self.qbTarget + '?mode=' + targetMode; }, { class: 'qb-go' })
                ]);
            }

            qbBattleType() {
                var self = this; var types = this.battleTypes();
                var sel = this.h('select', { class: 'sim-input', 'aria-label': 'Battle type' }, Object.keys(types).map(function (id) { return self.h('option', { value: id, text: types[id].name }); }));
                sel.value = this.battleType; sel.addEventListener('change', function () { self.setBattleType(sel.value); self.render(); });
                return sel;
            }

            viewSetup() {
                var h = this.h.bind(this); var self = this; this._qbBuilding = true;
                var modeTabs = this.homeModeTabs();
                if (this.homeMode !== 'quick') {
                    this._qbBuilding = false;
                    return h('div', { class: 'qb' }, [modeTabs, this.viewHomeMode()]);
                }
                var s0 = this._qbSide(0), s1 = this._qbSide(1); this._qbSideEls = [s0, s1];
                var go = h('button', { type: 'button', class: 'qb-go', disabled: this.qbGoing, on: { click: function () { self.start(); } } }, [h('span', { text: this.qbGoing ? 'Opening team sheet…' : 'Start battle' })]);
                // the arrow is plain SVG markup (h() only makes HTML-namespace elements)
                go.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>');
                var mid = h('div', { class: 'qb-mid' }, [
                    h('div', { class: 'qb-vs' }, h('span', { 'aria-hidden': 'true', text: 'VS' })),
                    go
                ]);
                var arena = h('div', { class: 'qb-arena' }, [s0, mid, s1]);

                var opp = h('div', { class: 'qb-seg', role: 'group', 'aria-label': 'Opponent' }, [['ai:heuristic', 'Heuristic AI'], ['ai:hybrid', 'Hybrid AI'], ['random', 'Random bot'], ['hotseat', 'Hot-seat']].map(function (o) {
                    var on = self.oppKey() === o[0];
                    return self.btn(o[1], function () { var p = o[0].split(':'); self.mode = p[0]; if (p[1]) self.aiKind = p[1]; self.render(); }, { class: 'qb-seg-btn' + (on ? ' on' : ''), 'aria-pressed': on ? 'true' : 'false' });
                }));
                var format = h('select', { class: 'sim-input', 'aria-label': 'Battle format' }, [
                    h('option', { value: 'champions-doubles', text: 'Champions Doubles' }),
                    h('option', { value: 'anything-goes', text: 'Anything Goes' }),
                    h('option', { value: 'custom', text: 'Custom format' })
                ].concat(this.savedFormats.map(function (f) { return h('option', { value: 'saved:' + f.id, text: f.name }); })));
                format.value = this.formatId; format.addEventListener('change', function () {
                    self.formatId = format.value;
                    if (self.formatId !== 'custom') self.formatConfig = self.presetFormat(self.formatId);
                    else self.formatConfig.name = 'Custom format';
                    self.tera = self.formatConfig.tera; self.render();
                });
                var tera = h('input', { type: 'checkbox', checked: this.tera, 'aria-label': 'Terastallization allowed' }); tera.addEventListener('change', function () {
                    self.formatConfig.tera = tera.checked; self.markFormatCustom(); format.value = 'custom';
                });
                var seedIn = h('input', { type: 'text', class: 'sim-input qb-seed', value: this.seed, 'aria-label': 'Random seed' }); seedIn.addEventListener('input', function () { self.seed = seedIn.value; });
                var save = function (k, v) { try { if (self.win.localStorage) self.win.localStorage.setItem(k, v); } catch (e) { /* ignore */ } };
                var coach = h('select', { class: 'sim-input', 'aria-label': 'Live Coach mode' }, [h('option', { value: 'silent', text: 'Hidden (post-match analysis)' }), h('option', { value: 'hint', text: 'Optional in-battle hint' }), h('option', { value: 'off', text: 'Off' })]);
                coach.value = this.coachMode; coach.addEventListener('change', function () { self.coachMode = coach.value; save('sim_coach_mode', coach.value); });
                var eng = h('select', { class: 'sim-input', 'aria-label': 'Coach AI engine' }, [h('option', { value: 'auto', text: 'Hybrid AI (with Heuristic)' }), h('option', { value: 'heuristic', text: 'Heuristic AI only' })]);
                eng.value = this.coachEngine; eng.addEventListener('change', function () { self.coachEngine = eng.value; save('sim_coach_engine', eng.value); });
                var rules = h('div', { class: 'qb-rules' }, [
                    h('div', { class: 'qb-rule qb-rule--wide' }, [h('span', { class: 'qb-rule-label', text: 'Opponent' }), opp]),
                    h('label', { class: 'qb-rule' }, [h('span', { class: 'qb-rule-label', text: 'Battle type' }), this.qbBattleType()]),
                    h('label', { class: 'qb-rule' }, [h('span', { class: 'qb-rule-label', text: 'Format' }), format]),
                    h('label', { class: 'qb-rule qb-switch' }, [tera, h('span', { class: 'qb-switch-ui', 'aria-hidden': 'true' }), h('span', { class: 'qb-rule-label', text: 'Terastallization' })]),
                    h('label', { class: 'qb-rule' }, [h('span', { class: 'qb-rule-label', text: 'Live Coach' }), coach]),
                    h('label', { class: 'qb-rule' }, [h('span', { class: 'qb-rule-label', text: 'Coach AI' }), eng]),
                    h('div', { class: 'qb-rule' }, [h('span', { class: 'qb-rule-label', text: 'Seed' }), h('span', { class: 'qb-seed-row' }, [seedIn, this.btn('New', function () { self.seed = Sim.ViewModel.randomSeed(); self.render(); }, { class: 'sim-btn qb-mini', 'aria-label': 'New seed' })])])
                ]);

                var teams = h('details', { class: 'qb-teams' }, [h('summary', {}, [h('span', { text: 'Choose teams' }), h('small', { text: 'Pro Teams · Builds library · Saved · PokePaste · Random' })])]);
                if (this.qbOpen) teams.setAttribute('open', '');
                teams.addEventListener('toggle', function () { self.qbOpen = teams.open; if (teams.open && !teams.querySelector('.sim-grid2')) self.render(); });
                if (this.qbOpen) teams.appendChild(h('div', { class: 'sim-grid2 qb-pickers' }, [0, 1].map(function (i) { return self.viewPicker(i); })));

                var errs = this.errors.length ? h('div', { class: 'sim-errors qb-errors', role: 'alert' }, [h('strong', { text: 'Fix these first:' }), h('ul', {}, this.errors.map(function (e) { return h('li', { text: e }); }))]) : null;
                var cta = h('div', { class: 'qb-cta' }, [
                    h('p', { class: 'qb-note' }, ['You will land on the ', h('strong', { text: 'team sheet' }), ({ doubles: ' of the Battle Simulator to pick your four. ', singles: ' of the Battle Simulator to pick your three. ', singles6: ' of the Battle Simulator to pick your lead. ' })[this.battleType], h('a', { href: this.qbTarget, text: 'Open the full simulator' }), ' for batch simulation and replays.'])
                ]);
                this._qbBuilding = false;
                return h('div', { class: 'qb' }, [modeTabs, arena, rules, teams, errs, cta]);
            }

            start() {
                if (this.qbGoing) return;
                this.errors = [];
                var self = this; var teams = [0, 1].map(function (i) { return self.teamFor(i); });
                teams.forEach(function (t, i) { if (!t.validation.ok) t.validation.errors.slice(0, 8).forEach(function (e) { self.errors.push((i === 0 ? 'Your team: ' : 'Opponent team: ') + e); }); });
                if (this.errors.length) { this.qbOpen = true; this.say('Teams are not ready: ' + this.errors.length + ' problems.'); this.render(); return; }
                if (!String(this.seed || '').trim()) this.seed = Sim.ViewModel.randomSeed();
                try { this.win.sessionStorage.setItem(STORE_KEY, JSON.stringify(this.exportQuick())); } catch (e) { /* the simulator then opens on its normal setup screen */ }
                this.qbGoing = true; this.render();
                this.win.location.href = this.qbTarget + '?quick=1';
            }
        };
        return QuickApp;
    }

    function fail(rootEl, base, e) {
        rootEl.textContent = '';
        var p = document.createElement('p'); p.className = 'qb-fail';
        p.appendChild(document.createTextNode('Quick Battle could not load (' + (e && e.message ? e.message : 'unknown error') + '). '));
        var a = document.createElement('a'); a.href = (base || '') + 'simulator/'; a.textContent = 'Open the Battle Simulator instead'; p.appendChild(a);
        rootEl.appendChild(p); if (root.console) console.error(e);
    }

    function boot(rootEl, o) {
        var base = o.base || '';
        var scripts = DEPS.reduce(function (p, src) { return p.then(function () { return loadScript(base + src); }); }, Promise.resolve());
        return Promise.all([scripts, Promise.all(DATA.map(function (n) { return loadJson(base + 'assets/' + n + '.json'); }))]).then(function (r) {
            var a = r[1]; var Sim = root.Sim;
            var data = Sim.Data.create({ pokemon: a[0], moves: a[1], abilities: a[2], items: a[3], builds: a[4], best_teams: a[5], top_pokemons: a[6] });
            var library = []; try { library = JSON.parse(localStorage.getItem('pkm_library') || '[]'); } catch (e) { library = []; }
            var App = define();
            var app = new App({ doc: document, root: rootEl, announce: document.getElementById('quick-announce'), env: { BC: root.BattleCalc, calculateStat: root.calculateStat }, data: data, library: library, download: function () {}, ai: null, target: base + 'simulator/' });
            rootEl.removeAttribute('aria-busy'); rootEl.classList.add('qb-ready');
            root.quickApp = app; app.render();
        }).catch(function (e) { fail(rootEl, base, e); });
    }

    /** Loads everything when the section nears the viewport (or immediately when asked), so the home page stays light. */
    function mount(rootEl, o) {
        o = o || {}; if (!rootEl || rootEl._qbMounted) return; rootEl._qbMounted = true;
        var go = function () { return boot(rootEl, o); };
        if (o.eager || !('IntersectionObserver' in root)) { go(); return; }
        var io = new IntersectionObserver(function (es) { if (es.some(function (e) { return e.isIntersecting; })) { io.disconnect(); go(); } }, { rootMargin: '500px 0px' });
        io.observe(rootEl);
    }

    root.QuickBattle = { mount: mount, define: define };
})(typeof window !== 'undefined' ? window : globalThis);
