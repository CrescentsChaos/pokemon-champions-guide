/** Battle History, Teams and Statistics. */
(function (root) {
    'use strict';
    var U = root.PCGPUI, h = U.h, App = root.PCGProfileApp, An = root.PCGAnalysis;
    var priv = function (what) { return U.empty('Private', 'This player keeps their ' + what + ' private.'); };

    // ================================================================== Battle History
    App.register('history', function (ctx) {
        return ctx.records(300).then(function (recs) {
            if (recs === null) return priv('battle history');
            if (!recs.length) return U.empty('No battles yet', 'Battles are recorded automatically when they finish: ranked and casual online, private rooms, and games against the AI.', ctx.self ? U.link('Play a battle', '../simulator/', 'primary') : null);
            var f = { res: 'all', mode: 'all', fmt: 'all', q: '' }, shown = 25, list = h('div', { class: 'pf-hist' }), more = h('div', { class: 'pf-more' });
            var fmts = Array.from(new Set(recs.map(function (r) { return r.fmt; })));
            var bar = h('div', { class: 'pf-filters' }, [
                U.field('Result', U.select([['all', 'All'], ['w', 'Wins'], ['l', 'Losses'], ['d', 'Draws']], 'all', function (v) { f.res = v; shown = 25; draw(); })),
                U.field('Mode', U.select([['all', 'All modes'], ['ranked', 'Ranked online'], ['casual', 'Casual online'], ['private', 'Private rooms'], ['ai-ranked', 'Ranked vs AI'], ['practice', 'Practice']], 'all', function (v) { f.mode = v; shown = 25; draw(); })),
                U.field('Format', U.select([['all', 'All formats']].concat(fmts.map(function (x) { return [x, U.formatName(x)]; })), 'all', function (v) { f.fmt = v; shown = 25; draw(); })),
                U.field('Opponent', (function () { var i = h('input', { class: 'pf-input', type: 'search', placeholder: 'Search by name', 'aria-label': 'Search by opponent name' }); i.addEventListener('input', function () { f.q = i.value.trim().toLowerCase(); shown = 25; draw(); }); return i; })())]);
            function draw() {
                var rows = recs.filter(function (r) { return (f.res === 'all' || r.res === f.res) && (f.mode === 'all' || r.mode === f.mode) && (f.fmt === 'all' || r.fmt === f.fmt) && (!f.q || r.opp.n.toLowerCase().indexOf(f.q) >= 0); });
                U.clear(list); U.clear(more);
                if (!rows.length) { list.appendChild(U.empty('No battles match', 'Try clearing a filter.')); return; }
                rows.slice(0, shown).forEach(function (r) { list.appendChild(row(r)); });
                more.appendChild(h('p', { class: 'pf-muted', text: 'Showing ' + Math.min(shown, rows.length) + ' of ' + rows.length + ' (the most recent ' + recs.length + ' battles are kept; lifetime totals are on the Statistics tab).' }));
                if (rows.length > shown) more.appendChild(U.btn('Show more', function () { shown += 25; draw(); }));
            }
            function row(r) {
                var det = h('div', { class: 'pf-hist-det', hidden: true }); var open = false;
                var head = h('button', { type: 'button', class: 'pf-hist-row', 'aria-expanded': 'false', on: { click: function () { open = !open; head.setAttribute('aria-expanded', open ? 'true' : 'false'); det.hidden = !open; if (open && !det.firstChild) detail(det, r); } } }, [
                    App.resultChip(r.res), h('span', { class: 'pf-hist-opp' }, [h('strong', { text: 'vs ' + r.opp.n }), h('small', { text: (r.opp.r ? r.opp.r + ' rated \u00b7 ' : '') + U.modeName(r.mode) + ' \u00b7 ' + U.formatName(r.fmt) })]),
                    h('span', { class: 'pf-hist-d' }, r.rt ? h('b', { class: r.rt.d >= 0 ? 'up' : 'down', text: U.signed(r.rt.d) }) : h('span', { class: 'pf-muted', text: 'unrated' })),
                    h('span', { class: 'pf-hist-m', text: U.dur(r.dur) + ' \u00b7 ' + r.turns + ' turns' }), h('span', { class: 'pf-hist-t', text: r.tm.nm }), h('time', { class: 'pf-hist-when', datetime: new Date(r.ts).toISOString(), title: U.date(r.ts, true), text: U.ago(r.ts) })]);
                return h('div', { class: 'pf-hist-item' }, [head, det, ctx.self && r.rp ? h('a', { class: 'pf-btn pf-mini pf-replay', href: '../simulator/?review=' + encodeURIComponent(r.id), 'aria-label': 'Open replay of the battle against ' + r.opp.n }, 'Replay') : null]);
            }
            function detail(box, r) {
                var mine = r.my.filter(function (m) { return m.b; }), theirs = r.op.filter(function (m) { return m.b; });
                var mons = function (arr, title) { return h('div', {}, [h('h4', { text: title }), h('ul', { class: 'pf-detmons' }, arr.map(function (m) { return h('li', { class: m.f ? 'ko' : '' }, [U.sprite(m.s, 'pf-spr sm'), h('span', {}, [h('strong', { text: m.s + (m.l ? ' (lead)' : '') }), h('small', { text: (m.k != null ? m.k + ' KO \u00b7 dealt ' + m.d + '% \u00b7 took ' + m.t + '%' : '') + (m.f ? ' \u00b7 fainted' : '') })])]); }))]); };
                box.appendChild(h('div', { class: 'pf-det2' }, [mons(mine, 'Your team'), mons(theirs, r.opp.n + '\u2019s team')]));
                var facts = []; if (r.cb) facts.push('Comeback win'); if (r.ff) facts.push('Forfeit'); if (r.why && r.why !== 'normal') facts.push('Ended by: ' + r.why); if (r.sw) facts.push(U.plural(r.sw.n, 'switch', 'switches') + (r.sw.bad ? ', ' + r.sw.bad + ' punished' : ''));
                facts.push('Opponent style: ' + r.tags.op.map(function (t) { return U.ARCH[t] || t; }).join(', '));
                if (r.fo.length) facts.push('Lost to: ' + r.fo.map(function (x) { return x.s + (x.by ? ' by ' + x.src + '\u2019s ' + x.by : ''); }).join('; '));
                box.appendChild(h('ul', { class: 'pf-facts' }, facts.map(function (x) { return h('li', { text: x }); })));
            }
            draw(); return h('div', {}, [bar, list, more]);
        });
    });

    // ================================================================== Teams
    function parse(text) { var P = root.Sim && root.Sim.Paste; return P ? P.parseTeam(text) : { slots: [], warnings: ['The team parser did not load.'] }; }
    var validatorP = null;
    /** Loads the game data once, only when a team is validated. */
    App.validator = function () {
        if (validatorP) return validatorP;
        var script = function (src) { return new Promise(function (ok, bad) { var s = root.document.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error('Could not load ' + src)); }; root.document.head.appendChild(s); }); };
        var names = ['pokemon', 'moves', 'abilities', 'items', 'builds', 'best_teams', 'top_pokemons'];
        validatorP = Promise.all([root.Sim && root.Sim.Data ? null : script('../js/sim/data.js'), root.Sim && root.Sim.Team ? null : script('../js/sim/team.js')]).then(function () {
            return Promise.all(names.map(function (n) { return root.fetch('../assets/' + n + '.json').then(function (r) { if (!r.ok) throw new Error(n + ' ' + r.status); return r.json(); }); }));
        }).then(function (a) { if (typeof root.setChampionsEvMode === 'function') root.setChampionsEvMode(true); else root.isChampionsMode = true; var data = root.Sim.Data.create({ pokemon: a[0], moves: a[1], abilities: a[2], items: a[3], builds: a[4], best_teams: a[5], top_pokemons: a[6] }); return function (slots) { return root.Sim.Team.validateTeam(data, slots); }; });
        validatorP.catch(function () { validatorP = null; }); return validatorP;
    };
    function recordFor(t, recs, summary) {
        var p = parse(t.paste), key = An.teamKey(p.slots), sk = An.speciesKey(p.slots);
        var mine = (recs || []).filter(function (r) { return (key && r.tm.id === key) || (!key || r.tm.id !== key) && sk && r.tm.sk === sk; });
        var exact = (recs || []).filter(function (r) { return key && r.tm.id === key; }).length;
        var w = mine.filter(function (r) { return r.res === 'w'; }).length, l = mine.filter(function (r) { return r.res === 'l'; }).length, d = mine.length - w - l;
        var life = summary && summary.teams && summary.teams[An.safeKey(key)];
        return { n: mine.length, w: w, l: l, d: d, winPct: mine.length ? An.pct(w, mine.length, d) : null, last: mine.length ? mine[0].ts : 0, exact: exact, life: life || null, recs: mine };
    }
    function teamCard(ctx, t, rec, reload) {
        var sp = String(t.sp || '').split(',').filter(Boolean); var s = ctx.self;
        var act = [];
        if (s) {
            act.push(U.btn('Edit', function () { editor(ctx, t, reload); }, 'pf-mini'), U.btn('Duplicate', function () { ctx.store.duplicateTeam(t.id).then(function () { U.toast('Team duplicated.'); reload(); }, function (e) { U.toast(e.message, true); }); }, 'pf-mini'),
                U.btn(t.fav ? 'Unfavorite' : 'Favorite', function () { ctx.store.patchTeam(t.id, { fav: !t.fav }).then(reload); }, 'pf-mini'), U.btn(t.arch ? 'Unarchive' : 'Archive', function () { ctx.store.patchTeam(t.id, { arch: !t.arch }).then(reload); }, 'pf-mini'),
                U.btn(t.public ? 'Make private' : 'Make public', function () { ctx.store.patchTeam(t.id, { public: !t.public }).then(reload); }, 'pf-mini'),
                U.btn('Share code', function () { ctx.store.shareTeam(t.id).then(function (c) { U.modal('Team code', h('div', {}, [h('p', { text: 'Anyone signed in can import this snapshot of the team with the code:' }), h('p', { class: 'pf-code', text: c }), h('p', { class: 'pf-muted', text: 'Later edits to your team do not change the shared copy.' })]), function (close) { return [U.btn('Copy code', function () { U.copy(c, 'Code copied.'); }, 'primary'), U.btn('Close', close)]; }); }, function (e) { U.toast(e.message, true); }); }, 'pf-mini'),
                U.btn('Delete', function () { U.modal('Delete team?', h('p', { text: 'Delete \u201c' + t.name + '\u201d? Battle history that used it is kept.' }), function (close) { return [U.btn('Delete', function () { ctx.store.deleteTeam(t.id).then(function () { close(); U.toast('Team deleted.'); reload(); }); }, 'danger'), U.btn('Cancel', close)]; }); }, 'pf-mini danger'));
        }
        act.push(U.btn('Copy / export', function () { U.modal('Export \u201c' + t.name + '\u201d', h('textarea', { class: 'pf-input pf-paste', readonly: true, rows: 14, 'aria-label': 'Team in Showdown format' }, t.paste), function (close) { return [U.btn('Copy', function () { U.copy(t.paste, 'Team copied.'); }, 'primary'), U.btn('Download .txt', function () { U.download(t.name.replace(/[^\w-]+/g, '_') + '.txt', t.paste); }), U.btn('Close', close)]; }, { wide: true }); }, 'pf-mini'));
        if (!s) act.push(U.btn('Save a copy', function () { ctx.rt && ctx.rt.store.saveTeam({ name: t.name, paste: t.paste, sp: t.sp, fmt: t.fmt }).then(function () { U.toast('Saved to your teams.'); }, function (e) { U.toast(e.message, true); }); }, 'pf-mini primary'));
        var r = rec;
        return h('article', { class: 'pf-team' + (t.arch ? ' arch' : '') }, [h('header', {}, [h('div', {}, [h('h3', { text: t.name }), h('small', { text: U.formatName(t.fmt) + (s && t.slot ? ' \u00b7 Slot ' + t.slot : '') })]), h('span', { class: 'pf-tags' }, [t.fav ? h('span', { class: 'pf-chip', text: '\u2605 Favorite' }) : null, t.arch ? h('span', { class: 'pf-chip', text: 'Archived' }) : null, s ? h('span', { class: 'pf-chip', text: t.public ? 'Public' : 'Private' }) : null, t.ok ? h('span', { class: 'pf-chip res-w', text: 'Format legal' }) : (s ? h('span', { class: 'pf-chip', title: 'Not checked or not legal yet. Open Edit and press Check legality.', text: 'Not verified' }) : null)])]),
            h('div', { class: 'pf-sprites big' }, sp.slice(0, 6).map(function (n) { return h('span', { class: 'pf-sp', title: n }, U.sprite(n.trim(), 'pf-spr')); })),
            r ? h('div', { class: 'pf-stats' }, [U.stat('Record', r.n ? r.w + '-' + r.l + '-' + r.d : 'Not used yet', r.n ? 'last ' + U.ago(r.last) : null), U.stat('Win rate', r.n ? U.pct(r.winPct) : '\u2013', r.n ? 'in ' + U.plural(r.n, 'battle') : null), r.life && r.life.n > r.exact ? U.stat('Lifetime (exact team)', r.life.w + '-' + r.life.l + '-' + r.life.d) : null]) : null,
            r && r.n >= 3 ? analytics(r) : null, h('div', { class: 'pf-actions' }, act)]);
    }
    function analytics(r) {
        var leads = {}, arch = {}; r.recs.forEach(function (x) { var l = x.my.filter(function (m) { return m.l; }).map(function (m) { return m.s; }).sort().join(' + '); if (l) { leads[l] = leads[l] || { n: 0, w: 0 }; leads[l].n++; if (x.res === 'w') leads[l].w++; } x.tags.op.forEach(function (t) { arch[t] = arch[t] || { n: 0, w: 0 }; arch[t].n++; if (x.res === 'w') arch[t].w++; }); });
        var bestLead = Object.keys(leads).sort(function (a, b) { return leads[b].n - leads[a].n; })[0]; var worst = Object.keys(arch).filter(function (k) { return arch[k].n >= 3; }).sort(function (a, b) { return arch[a].w / arch[a].n - arch[b].w / arch[b].n; })[0];
        return h('ul', { class: 'pf-facts' }, [bestLead ? h('li', { text: 'Most used lead: ' + bestLead + ' (' + leads[bestLead].w + '/' + leads[bestLead].n + ' wins)' }) : null, worst ? h('li', { text: 'Hardest matchup: ' + (U.ARCH[worst] || worst) + ' teams (' + arch[worst].w + '/' + arch[worst].n + ' wins)' }) : null]);
    }
    function editor(ctx, team, reload, preset) {
        var t = team || preset || {}; var name = h('input', { class: 'pf-input', type: 'text', maxlength: '40', value: t.name || '', placeholder: 'Team name', 'data-autofocus': '1' });
        var fmt = U.select([['champions-doubles', 'Champions Doubles'], ['anything-goes', 'Anything Goes']], t.fmt || 'champions-doubles');
        var paste = h('textarea', { class: 'pf-input pf-paste', rows: 16, placeholder: 'Paste a team in Pok\u00e9mon Showdown format (as exported by the Team Builder).' }, t.paste || '');
        var pub = h('input', { type: 'checkbox' }); pub.checked = !!t.public; var status = h('div', { class: 'pf-validate', 'aria-live': 'polite' }); var prev = h('div', { class: 'pf-sprites big' });
        var ok = !!t.ok; var lastChecked = t.paste || '';
        function preview() { var p = parse(paste.value); U.clear(prev); p.slots.slice(0, 6).forEach(function (s) { prev.appendChild(h('span', { class: 'pf-sp', title: s.species }, U.sprite(s.species, 'pf-spr'))); }); return p; }
        paste.addEventListener('input', function () { preview(); if (paste.value !== lastChecked) { ok = false; U.clear(status); } }); preview();
        function check() {
            var p = preview(); U.clear(status); if (!p.slots.length) { status.appendChild(h('p', { class: 'pf-error-text', text: 'No Pok\u00e9mon found in that text.' })); return Promise.resolve(false); }
            status.appendChild(h('p', { class: 'pf-muted', text: 'Checking against the game data\u2026' }));
            return App.validator().then(function (v) {
                var r = v(p.slots); U.clear(status); ok = r.ok; lastChecked = paste.value;
                status.appendChild(h('p', { class: r.ok ? 'pf-ok-text' : 'pf-error-text', text: r.ok ? 'Legal for the simulator format.' : 'Not legal yet:' }));
                if (r.errors.length) status.appendChild(h('ul', { class: 'pf-facts' }, r.errors.slice(0, 10).map(function (e) { return h('li', { text: e }); })));
                if (r.warnings.length) status.appendChild(h('ul', { class: 'pf-facts warn' }, r.warnings.slice(0, 6).map(function (e) { return h('li', { text: e }); })));
                return r.ok;
            }, function (e) { U.clear(status); status.appendChild(h('p', { class: 'pf-error-text', text: 'Could not load the game data to check this team (' + e.message + '). You can still save it.' })); return false; });
        }
        var body = h('div', { class: 'pf-form' }, [U.field('Name', name), U.field('Format', fmt), U.field('Team', paste), prev, h('label', { class: 'pf-check' }, [pub, ' Public: show this team on my profile']), status]);
        U.modal(team ? 'Edit team' : 'New team', body, function (close) {
            return [U.btn('Check legality', check), U.btn('Save team', function () {
                var p = parse(paste.value); if (!p.slots.length) { U.toast('Add at least one Pok\u00e9mon first.', true); return; }
                var go = ok || paste.value === lastChecked ? Promise.resolve(ok) : check();
                go.then(function (legal) {
                    var data = { id: team && team.id, name: name.value, fmt: fmt.value, paste: paste.value.trim(), sp: p.slots.map(function (x) { return x.species; }).join(','), fav: t.fav, arch: t.arch, public: pub.checked, ok: !!legal, slot: t.slot || 0 };
                    return ctx.store.saveTeam(data).then(function () { close(); U.toast('Team saved.'); reload(); });
                }).catch(function (e) { U.toast(e.message, true); });
            }, 'primary'), U.btn('Cancel', close)];
        }, { wide: true });
    }
    App.register('teams', function (ctx) {
        return Promise.all([ctx.teams(), ctx.records(300).catch(function () { return null; }), ctx.summary().catch(function () { return null; })]).then(function (x) {
            var teams = x[0], recs = x[1], summary = x[2]; if (teams === null) return priv('teams');
            var view = (root.sessionStorage && root.sessionStorage.getItem('pf_teamview')) || 'active';
            var page = h('div', {}); var grid = h('div', { class: 'pf-teams' });
            var reload = function () { ctx.refresh(['teams']); App.render(true); };
            if (ctx.self) {
                var tools = h('div', { class: 'pf-toolbar' }, [U.btn('New team', function () { editor(ctx, null, reload); }, 'primary'),
                    U.btn('Import from Team Builder', function () { importLibrary(ctx, reload); }), U.btn('Import with a code', function () { importCode(ctx, reload); }),
                    U.field('Show', U.select([['active', 'Active teams'], ['fav', 'Favorites'], ['arch', 'Archived'], ['all', 'All']], view, function (v) { root.sessionStorage && root.sessionStorage.setItem('pf_teamview', v); App.render(true); }))]);
                page.appendChild(tools); page.appendChild(h('p', { class: 'pf-muted', text: U.plural(teams.length, 'team') + ' saved (up to ' + root.PCGProfileStore.MAX_TEAMS + '). Records come from your recent battles with the same Pok\u00e9mon.' }));
            }
            var shown = teams.filter(function (t) { return !ctx.self || view === 'all' || (view === 'fav' ? t.fav && !t.arch : view === 'arch' ? t.arch : !t.arch); });
            if (!shown.length) grid.appendChild(U.empty(teams.length ? 'Nothing in this view' : 'No saved teams', ctx.self ? 'Create a team here, or import one from the Team Builder.' : 'This player has no public teams.', ctx.self ? U.btn('New team', function () { editor(ctx, null, reload); }, 'primary') : null));
            shown.forEach(function (t) { grid.appendChild(teamCard(ctx, t, ctx.self ? recordFor(t, recs, summary) : null, reload)); });
            page.appendChild(grid); return page;
        });
    });
    function importLibrary(ctx, reload) {
        var lib = []; try { lib = JSON.parse(root.localStorage.getItem('pkm_library') || '[]'); } catch (e) { lib = []; }
        if (!lib.length) { U.modal('Team Builder', h('div', {}, [h('p', { text: 'No teams are saved in the Team Builder on this device.' }), U.link('Open the Team Builder', '../teambuilder/', 'primary')]), function (c) { return [U.btn('Close', c)]; }); return; }
        var list = h('ul', { class: 'pf-pick' }, lib.map(function (t) { return h('li', {}, [h('span', {}, [h('strong', { text: t.name || 'Untitled' }), h('small', { text: ' ' + String(t.pokemon && t.pokemon.length || '') + ' Pok\u00e9mon' })]), U.btn('Import', function () { var p = parse(t.paste || ''); ctx.store.saveTeam({ name: t.name, paste: t.paste, sp: p.slots.map(function (s) { return s.species; }).join(',') }).then(function () { U.toast('Imported \u201c' + (t.name || 'team') + '\u201d.'); reload(); }, function (e) { U.toast(e.message, true); }); }, 'pf-mini')]); }));
        U.modal('Import from the Team Builder', list, function (c) { return [U.btn('Close', c)]; });
    }
    function importCode(ctx, reload) {
        var code = h('input', { class: 'pf-input', type: 'text', maxlength: '8', placeholder: 'ABCD2345', autocapitalize: 'characters', 'data-autofocus': '1', 'aria-label': 'Team code' });
        U.modal('Import with a code', U.field('Team code', code), function (close) { return [U.btn('Import', function () { ctx.store.importCode(code.value).then(function (t) { var p = parse(t.paste); return ctx.store.saveTeam({ name: t.name, paste: t.paste, fmt: t.fmt, sp: p.slots.map(function (s) { return s.species; }).join(',') }).then(function () { close(); U.toast('Imported \u201c' + t.name + '\u201d from ' + t.by + '.'); reload(); }); }).catch(function (e) { U.toast(e.message, true); }); }, 'primary'), U.btn('Cancel', close)]; });
    }
    App.editTeam = editor;

    // ================================================================== Statistics
    function mini(title, rows, fmt) { return U.card(title, rows.length ? U.bars(rows.map(fmt)) : h('p', { class: 'pf-muted', text: 'Not enough data yet.' })); }
    App.register('stats', function (ctx) {
        return ctx.summary().then(function (s) {
            if (s === null && ctx.hidden.stats) return priv('statistics');
            s = s || An.emptySummary(); var d = An.derive(s);
            if (!s.n) return U.empty('No statistics yet', 'Statistics are built from your recorded battles.', ctx.self ? U.link('Play a battle', '../simulator/', 'primary') : null);
            var page = h('div', {});
            page.appendChild(U.card('Battle statistics', h('div', { class: 'pf-stats wide' }, [U.stat('Total battles', U.num(d.total)), U.stat('Wins', U.num(d.wins)), U.stat('Losses', U.num(d.losses)), U.stat('Draws', U.num(d.draws)), U.stat('Win percentage', U.pct(d.winPct)), U.stat('Win/loss ratio', String(d.ratio)),
                U.stat('Longest win streak', U.num(d.bestStreak)), U.stat('Avg battle duration', U.dur(d.avgDur)), U.stat('Avg turns per battle', String(d.avgTurns)), U.stat('Forfeit rate', U.pct(d.forfeitRate)), U.stat('Comeback victories', U.num(d.comebacks), 'won after being 2 Pok\u00e9mon down'),
                U.stat('Vs higher-rated', d.vsHigher.n ? U.pct(d.vsHigher.pct) : '\u2013', d.vsHigher.n ? d.vsHigher.w + '/' + d.vsHigher.n + ' ranked wins' : 'ranked only'), U.stat('Vs similar rating', d.vsEqual.n ? U.pct(d.vsEqual.pct) : '\u2013', d.vsEqual.n ? d.vsEqual.w + '/' + d.vsEqual.n : null), U.stat('Vs lower-rated', d.vsLower.n ? U.pct(d.vsLower.pct) : '\u2013', d.vsLower.n ? d.vsLower.w + '/' + d.vsLower.n : null),
                U.stat('Avg damage dealt', d.avgDealt == null ? '\u2013' : d.avgDealt + '%', 'of the opposing team\u2019s HP per battle'), U.stat('Avg damage received', d.avgTaken == null ? '\u2013' : d.avgTaken + '%', 'of your team\u2019s HP per battle'), U.stat('Switches per battle', String(d.switchesPerBattle), d.badSwitchPct == null ? null : d.badSwitchPct + '% punished')])));
            var byMode = Object.keys(s.modes).map(function (k) { var m = s.modes[k]; return { k: An.unsafeKey(k), n: m.n, w: m.w, l: m.l, d: m.d }; }).sort(function (a, b) { return b.n - a.n; });
            var byFmt = Object.keys(s.fmts).map(function (k) { var m = s.fmts[k]; return { k: An.unsafeKey(k), n: m.n, w: m.w, l: m.l, d: m.d }; }).sort(function (a, b) { return b.n - a.n; });
            var table = function (rows, name, label) { return h('div', { class: 'pf-tablewrap' }, h('table', { class: 'pf-table' }, [h('thead', {}, h('tr', {}, [name, 'Battles', 'W', 'L', 'D', 'Win %'].map(function (c) { return h('th', { scope: 'col', text: c }); }))), h('tbody', {}, rows.map(function (r) { return h('tr', {}, [h('th', { scope: 'row', text: label(r.k) }), h('td', { text: r.n }), h('td', { text: r.w }), h('td', { text: r.l }), h('td', { text: r.d }), h('td', { text: U.pct(An.pct(r.w, r.n, r.d)) })]); }))])); };
            page.appendChild(h('div', { class: 'pf-grid' }, [U.card('Format statistics', table(byFmt, 'Format', U.formatName)), U.card('By mode', table(byMode, 'Mode', U.modeName))]));
            page.appendChild(h('h2', { class: 'pf-h2', text: 'Pok\u00e9mon statistics' }));
            var sp = function (m) { return h('span', {}, [U.sprite(m.species, 'pf-spr xs'), ' ' + m.species]); };
            page.appendChild(h('div', { class: 'pf-grid' }, [
                mini('Most used Pok\u00e9mon', d.mostUsed, function (m) { return { label: m.species, value: m.u, text: m.u + ' battles' }; }),
                mini('Highest win rate (3+ battles)', d.bestWinRate, function (m) { return { label: m.species, value: m.winPct, max: 100, text: m.winPct + '% of ' + m.u }; }),
                mini('Most successful (wins)', d.mostSuccessful, function (m) { return { label: m.species, value: m.w, text: m.w + ' wins' }; }),
                mini('Most knockouts', d.mostKos, function (m) { return { label: m.species, value: m.k, text: m.k + ' KOs' }; }),
                mini('Most used moves', d.moves, function (m) { return { label: m.key, value: m.n, text: String(m.n) }; }),
                mini('Most used abilities', d.abilities, function (m) { return { label: m.key, value: m.n, text: String(m.n) }; }),
                mini('Common held items', d.items, function (m) { return { label: m.key, value: m.n, text: String(m.n) }; }),
                U.card('Lead Pok\u00e9mon win rates', d.leadRates.length ? h('div', { class: 'pf-tablewrap' }, h('table', { class: 'pf-table' }, [h('thead', {}, h('tr', {}, ['Lead pair', 'Used', 'Win %'].map(function (c) { return h('th', { scope: 'col', text: c }); }))), h('tbody', {}, d.leadRates.map(function (l) { return h('tr', {}, [h('th', { scope: 'row', text: l.key }), h('td', { text: l.n }), h('td', { text: U.pct(l.winPct) })]); }))])) : h('p', { class: 'pf-muted', text: 'Not enough data yet.' })),
                mini('Common causes of defeat', d.causesOfDefeat, function (m) { return { label: m.label, value: m.n, text: String(m.n) }; }),
                mini('Pok\u00e9mon that knocked you out in losses', d.defeatedBy, function (m) { return { label: m.key, value: m.n, text: String(m.n) }; }),
                mini('Matchups by opposing style', d.archetypes.filter(function (a) { return a.n >= 2; }), function (m) { return { label: m.label + ' (' + m.n + ')', value: m.winPct, max: 100, text: m.winPct + '%' }; })]));
            if (ctx.self) page.appendChild(compare(ctx, s));
            else if (root.sessionStorage && root.sessionStorage.getItem('pf_compare') === ctx.uid) { root.sessionStorage.removeItem('pf_compare'); page.appendChild(h('p', { class: 'pf-note', text: 'Open your own Statistics tab and choose this player to compare.' })); }
            return page;
        });
    });
    // ---- compare your numbers with another player's
    function compare(ctx, mine) {
        var out = h('div', { class: 'pf-compare' }); var box = h('div', {});
        var input = h('input', { class: 'pf-input', type: 'search', placeholder: 'Search a player by name or trainer ID', 'aria-label': 'Search a player to compare with' }); var results = h('ul', { class: 'pf-pick' });
        function show(u, nm) {
            U.clear(box); box.appendChild(U.skeleton(1));
            Promise.all([ctx.store.loadSummary(u), ctx.store.loadLadder(u)]).then(function (x) {
                var o = x[0], lad = x[1]; U.clear(box);
                if (!o || !o.n) { box.appendChild(U.empty('No statistics to compare', nm + ' has no recorded battles.')); return; }
                var a = An.derive(mine), b = An.derive(o); var ml = ctx.memo.ladder; Promise.resolve(ml).then(function (my) {
                    var rows = [['Online rating', my && my.pvp ? my.pvp.rating : null, lad.pvp ? lad.pvp.rating : null], ['Peak rating', my && my.pvp ? my.pvp.peak : null, lad.pvp ? lad.pvp.peak : null], ['Battles', a.total, b.total], ['Win rate %', a.winPct, b.winPct], ['Win/loss ratio', a.ratio, b.ratio], ['Longest win streak', a.bestStreak, b.bestStreak], ['Avg turns', a.avgTurns, b.avgTurns], ['Avg duration (s)', a.avgDur, b.avgDur], ['Comebacks', a.comebacks, b.comebacks], ['Forfeit rate %', a.forfeitRate, b.forfeitRate, true], ['Avg damage dealt %', a.avgDealt, b.avgDealt], ['Avg damage taken %', a.avgTaken, b.avgTaken, true], ['Switches per battle', a.switchesPerBattle, b.switchesPerBattle]];
                    box.appendChild(h('div', { class: 'pf-tablewrap' }, h('table', { class: 'pf-table' }, [h('thead', {}, h('tr', {}, ['', 'You', nm].map(function (c) { return h('th', { scope: 'col', text: c }); }))), h('tbody', {}, rows.map(function (r) { var better = r[1] != null && r[2] != null && r[1] !== r[2] ? ((r[1] > r[2]) !== !!r[3] ? 0 : 1) : -1; return h('tr', {}, [h('th', { scope: 'row', text: r[0] }), h('td', { class: better === 0 ? 'best' : '', text: r[1] == null ? '\u2013' : String(r[1]) }), h('td', { class: better === 1 ? 'best' : '', text: r[2] == null ? '\u2013' : String(r[2]) })]); }))])));
                    var h2h = mine.rivals && mine.rivals[u]; box.appendChild(h('p', { class: 'pf-muted', text: h2h ? 'Head to head: you are ' + h2h.w + '-' + h2h.l + '-' + h2h.d + ' against ' + nm + ' (all recorded battles).' : 'You have not battled ' + nm + ' in a recorded online match yet.' }));
                });
            }, function (e) { U.clear(box); box.appendChild(App.isDenied(e) ? U.empty('Private', nm + ' keeps their statistics private.') : U.error(e.message)); });
        }
        input.addEventListener('input', function () {
            var q = input.value; clearTimeout(input._t); if (q.trim().length < 2) { U.clear(results); return; }
            input._t = setTimeout(function () { ctx.store.search(q).then(function (list) { U.clear(results); list.filter(function (p) { return p.uid !== ctx.uid; }).forEach(function (p) { results.appendChild(h('li', {}, [U.avatar(p.name, p.avatar, 30, p.uid), h('span', { text: p.name }), U.btn('Compare', function () { U.clear(results); show(p.uid, p.name); }, 'pf-mini')])); }); if (!results.firstChild) results.appendChild(h('li', { class: 'pf-muted', text: 'No players found.' })); }); }, 250);
        });
        var pre = root.sessionStorage && root.sessionStorage.getItem('pf_compare'); if (pre) { root.sessionStorage.removeItem('pf_compare'); ctx.store.getName(pre).then(function (n) { show(pre, n); }); }
        out.appendChild(U.card('Compare with another player', h('div', {}, [U.field('Player', input), results, box]))); return out;
    }
})(window);
