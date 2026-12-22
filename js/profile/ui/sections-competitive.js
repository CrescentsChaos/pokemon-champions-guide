/** Competitive Intelligence, Achievements and Leaderboards. */
(function (root) {
    'use strict';
    var U = root.PCGPUI, h = U.h, App = root.PCGProfileApp, An = root.PCGAnalysis, Ach = root.PCGAchievements, Intel = root.PCGIntel;

    // ================================================================== Competitive Intelligence
    function reviewLinks(ctx, recs, pick) {
        var rs = recs.filter(pick).filter(function (r) { return r.rp; }).slice(0, 3); if (!rs.length) return null;
        return h('p', { class: 'pf-reviewlinks' }, ['Review: '].concat(rs.map(function (r) { return h('a', { class: 'pf-link', href: '../simulator/?review=' + encodeURIComponent(r.id) }, U.resName(r.res) + ' vs ' + r.opp.n + ' (' + U.ago(r.ts) + ')'); })));
    }
    function pickFor(i) {
        var id = i.id; var leadOf = function (r) { return r.my.filter(function (m) { return m.l; }).map(function (m) { return m.s; }).sort().join(' + '); };
        if (id.indexOf('arch-good-') === 0) { var g = id.slice(10); return function (r) { return r.res === 'w' && r.tags.op.indexOf(g) >= 0; }; }
        if (id.indexOf('arch-') === 0) { var t = id.slice(5); return function (r) { return r.res === 'l' && r.tags.op.indexOf(t) >= 0; }; }
        if (id.indexOf('lead-good-') === 0) { var lg = id.slice(10); return function (r) { return r.res === 'w' && leadOf(r) === lg; }; }
        if (id.indexOf('lead-') === 0) { var l = id.slice(5); return function (r) { return r.res === 'l' && leadOf(r) === l; }; }
        if (id.indexOf('mon-') === 0) { var m = id.slice(4); return function (r) { return r.res === 'l' && r.my.some(function (x) { return x.b && x.s === m; }); }; }
        if (id.indexOf('killer-') === 0) { var k = id.slice(7); return function (r) { return r.res === 'l' && r.fo.some(function (f) { return f.src === k; }); }; }
        if (id.indexOf('move-') === 0) { var mv = id.slice(5); return function (r) { return r.res === 'l' && r.fo.some(function (f) { return f.by === mv; }); }; }
        if (id === 'bad-switch') return function (r) { return r.sw && r.sw.bad > 0; };
        if (id === 'forfeits') return function (r) { return r.ff; };
        if (id === 'timeouts') return function (r) { return r.why === 'timeout-loss'; };
        return function (r) { return r.res === 'l'; };
    }
    function table(cols, rows) { return h('div', { class: 'pf-tablewrap' }, h('table', { class: 'pf-table' }, [h('thead', {}, h('tr', {}, cols.map(function (c) { return h('th', { scope: 'col', text: c }); }))), h('tbody', {}, rows.map(function (r) { return h('tr', {}, r.map(function (c, i) { return i ? h('td', { text: String(c) }) : h('th', { scope: 'row', text: String(c) }); })); }))])); }
    App.register('intel', function (ctx) {
        return ctx.records(300).then(function (recs) {
            if (recs === null) return U.empty('Private', 'Battle history is private.');
            var r = Intel.analyze(recs); var page = h('div', {});
            if (!recs.length) return U.empty('Nothing to analyse yet', 'Competitive Intelligence reads your recorded battles. Play a few games and come back.', U.link('Play a battle', '../simulator/', 'primary'));
            var oldest = recs[recs.length - 1].ts, newest = recs[0].ts;
            page.appendChild(U.card('Your performance report', h('div', {}, [h('p', { class: 'pf-muted', text: 'Based on your ' + U.plural(recs.length, 'most recent recorded battle') + ' (' + U.date(oldest) + ' to ' + U.date(newest) + '). Every point below is calculated from those battles; nothing is estimated.' }),
                !r.enough ? h('div', { class: 'pf-progress', role: 'progressbar', 'aria-valuenow': recs.length, 'aria-valuemin': 0, 'aria-valuemax': r.need, 'aria-label': 'Battles needed for pattern detection' }, h('i', { style: 'width:' + Math.round(recs.length / r.need * 100) + '%' })) : null,
                h('ul', { class: 'pf-report' }, r.report.map(function (l) { return h('li', { text: l }); }))])));
            var groups = [['warn', 'Weaknesses and recurring mistakes'], ['info', 'Worth knowing'], ['good', 'Strengths']];
            groups.forEach(function (g) {
                var list = r.insights.filter(function (i) { return i.sev === g[0]; }); if (!list.length) return;
                page.appendChild(h('h2', { class: 'pf-h2', text: g[1] }));
                page.appendChild(h('div', { class: 'pf-insights' }, list.map(function (i) {
                    return h('article', { class: 'pf-insight sev-' + i.sev }, [h('h3', { text: i.title }), h('p', { text: i.detail }), h('p', { class: 'pf-tip' }, [h('b', { text: 'Suggestion: ' }), i.tip]), reviewLinks(ctx, recs, pickFor(i))]);
                })));
            });
            if (r.enough && !r.insights.length) page.appendChild(U.empty('No clear patterns', 'Your results are balanced across the matchups and habits that were checked.'));
            var s = r.sections, grid = h('div', { class: 'pf-grid' }); page.appendChild(h('h2', { class: 'pf-h2', text: 'The numbers behind it' })); page.appendChild(grid);
            if (s.archetypes && s.archetypes.length) grid.appendChild(U.card('Matchups by opposing style', table(['Opponent style', 'Battles', 'Wins', 'Win %'], s.archetypes.map(function (a) { return [a.label, a.n, a.w, U.pct(a.winPct)]; }))));
            if (s.leads && s.leads.length) grid.appendChild(U.card('Your lead pairs', table(['Lead pair', 'Battles', 'Win %'], s.leads.slice(0, 12).map(function (l) { return [l.lead, l.n, U.pct(l.winPct)]; }))));
            if (s.leadMatchups && s.leadMatchups.length) grid.appendChild(U.card('Lead against lead (2+ battles)', table(['Matchup', 'Battles', 'Win %'], s.leadMatchups.map(function (l) { return [l.matchup, l.n, U.pct(l.winPct)]; }))));
            if (s.turn1 && s.turn1.length) grid.appendChild(U.card('Your most common opening turns', table(['Turn 1 plan', 'Times'], s.turn1.map(function (t) { return [t.plan, t.n]; }))));
            if (s.switching) grid.appendChild(U.card('Switching', h('div', { class: 'pf-stats' }, [U.stat('Voluntary switches', U.num(s.switching.switches)), U.stat('Per battle', String(s.switching.perBattle)), U.stat('Punished', s.switching.punishedPct == null ? '\u2013' : U.pct(s.switching.punishedPct), 'incoming Pok\u00e9mon lost 50%+ HP the same turn'), s.switchingByResult ? U.stat('Switches in wins vs losses', s.switchingByResult.win + ' vs ' + s.switchingByResult.loss) : null])));
            if (s.losses) grid.appendChild(U.card('How you lose', h('div', {}, [h('p', { class: 'pf-muted', text: U.plural(s.losses.battles, 'loss', 'losses') + ' and ' + U.plural(s.losses.faints, 'fainted Pok\u00e9mon') + ' analysed.' }), s.losses.moves.length ? U.bars(s.losses.moves.map(function (m) { return { label: m.move, value: m.n }; })) : null, s.losses.pokemon.length ? h('div', {}, [h('h4', { text: 'Pok\u00e9mon that knocked you out' }), U.bars(s.losses.pokemon.map(function (m) { return { label: m.species, value: m.n }; }))]) : null, s.closeLosses ? h('p', { text: s.closeLosses.close + ' of ' + s.closeLosses.total + ' losses were close (you had knocked out 2+ of their Pok\u00e9mon).' }) : null, s.damageInLosses ? h('p', { text: 'In your losses you dealt about ' + s.damageInLosses.dealt + '% of the opposing team\u2019s HP and took about ' + s.damageInLosses.taken + '% of yours, per battle.' }) : null])));
            if (s.higher && s.higher.n) grid.appendChild(U.card('Higher-rated opponents', h('p', { text: 'You won ' + s.higher.w + ' of ' + s.higher.n + ' ranked battles (' + U.pct(s.higher.winPct) + ') against opponents rated 50+ above you.' })));
            return page;
        });
    });

    // ================================================================== Achievements and collectibles
    var CATS = ['Milestones', 'Win streaks', 'Rating', 'Higher-rated opponents', 'Comebacks', 'Specialization', 'Participation', 'Tournaments', 'Social'];
    App.register('achievements', function (ctx) {
        return Promise.all([ctx.achievements(), ctx.trainer(), ctx.trophies(), ctx.summary().catch(function () { return null; })]).then(function (x) {
            var a = x[0], t = x[1] || {}, trophies = x[2], s = x[3]; var page = h('div', {}); var done = a.list.filter(function (q) { return q.done; }).length;
            page.appendChild(U.card('Progress', h('div', {}, [h('div', { class: 'pf-stats' }, [U.stat('Achievements', done + ' / ' + a.list.length), U.stat('Titles unlocked', String(a.unlocked.titles.size)), U.stat('Frames unlocked', String(a.unlocked.frames.size)), U.stat('Trophies', String(trophies.length))]), h('div', { class: 'pf-progress' }, h('i', { style: 'width:' + Math.round(done / a.list.length * 100) + '%' }))])));
            if (trophies.length) page.appendChild(U.card('Trophies', h('ul', { class: 'pf-trophies' }, trophies.map(function (tr) { return h('li', { class: 'place-' + tr.place }, [h('span', { class: 'pf-medal', 'aria-hidden': 'true', text: tr.place === 1 ? '\ud83e\udd47' : tr.place === 2 ? '\ud83e\udd48' : '\ud83e\udd49' }), h('div', {}, [h('strong', { text: tr.name }), h('small', { text: (tr.place === 1 ? 'Champion' : tr.place === 2 ? 'Runner-up' : 'Semifinalist (3rd)') + ' \u00b7 ' + tr.of + ' players \u00b7 ' + U.date(tr.ts) })])]); }))));
            var rew = Ach.seasonRewards(s, ctx.season().id, 5, function (r) { return U.tier(r); });
            if (rew.length) page.appendChild(U.card('Seasonal rewards', h('ul', { class: 'pf-trophies' }, rew.slice().reverse().map(function (r) { return h('li', {}, [U.crest(r.peak, 44), h('div', {}, [h('strong', { text: 'Season ' + r.season + ': ' + r.tier }), h('small', { text: 'Peak rating ' + r.peak + ' \u00b7 ' + r.wins + ' wins in ' + U.plural(r.games, 'game') })])]); }))));
            CATS.forEach(function (c) {
                var items = a.list.filter(function (q) { return q.cat === c; }); if (!items.length) return;
                page.appendChild(h('h2', { class: 'pf-h2', text: c }));
                page.appendChild(h('div', { class: 'pf-achs' }, items.map(function (q) {
                    var reward = q.reward ? Object.keys(q.reward).map(function (k) { return k + ': ' + q.reward[k]; }).join(', ') : null;
                    return h('article', { class: 'pf-ach' + (q.done ? ' done' : '') }, [h('div', { class: 'pf-ach-ico', 'aria-hidden': 'true', text: q.done ? '\u2713' : '\u25cb' }), h('div', {}, [h('strong', { text: q.name }), h('p', { text: q.desc }), h('div', { class: 'pf-progress', role: 'progressbar', 'aria-valuenow': q.progress, 'aria-valuemin': 0, 'aria-valuemax': q.goal, 'aria-label': q.name + ' progress' }, h('i', { style: 'width:' + Math.round(q.progress / q.goal * 100) + '%' })),
                        h('small', { text: q.done ? 'Earned' + (a.times[q.id] ? ' ' + U.date(a.times[q.id]) : '') : q.have + ' / ' + q.goal }), reward ? h('small', { class: 'pf-reward', text: 'Unlocks ' + reward }) : null])]);
                })));
            });
            if (ctx.self) page.appendChild(collectibles(ctx, a, t));
            return page;
        }, function (e) { if (App.isDenied(e)) return U.empty('Private', 'This player keeps their achievements private.'); throw e; });
    });
    function reqText(kind, id, a) {
        var by = (kind === 'title' ? Ach.TITLES : kind === 'frame' ? Ach.FRAMES : Ach.DECOS)[id]; var q = by && by.by && a.list.filter(function (x) { return x.id === by.by; })[0]; return q ? 'Earn \u201c' + q.name + '\u201d' : '';
    }
    function collectibles(ctx, a, t) {
        var wrap = h('div', {}); wrap.appendChild(h('h2', { class: 'pf-h2', text: 'Collectibles' }));
        var group = function (title, kind, catalog, set, field, none) {
            var cur = t[field] || none;
            return U.card(title, h('div', { class: 'pf-collect' }, Object.keys(catalog).map(function (id) {
                var have = set.has(id); var on = cur === id || (id === none && !t[field]);
                return h('button', { type: 'button', class: 'pf-coll' + (on ? ' on' : '') + (have ? '' : ' locked'), 'aria-pressed': on ? 'true' : 'false', disabled: have ? null : true, title: have ? '' : reqText(kind, id, a), on: { click: function () { var p = {}; p[field] = id; ctx.store.updateTrainer(p).then(function () { ctx.refresh(['trainer', 'viewdata']); ctx.rt.trainer = null; U.toast(title.replace(/s$/, '') + ' equipped.'); App.render(true); }, function (e) { U.toast(e.message, true); }); } } }, [h('strong', { text: catalog[id].name }), h('small', { text: have ? (on ? 'Equipped' : 'Unlocked') : reqText(kind, id, a) || 'Locked' })]);
            })));
        };
        wrap.appendChild(h('div', { class: 'pf-grid' }, [group('Titles', 'title', Ach.TITLES, a.unlocked.titles, 'title', 'Trainer'), group('Trainer card frames', 'frame', Ach.FRAMES, a.unlocked.frames, 'frame', 'plain'), group('Profile decorations', 'deco', Ach.DECOS, a.unlocked.decos, 'deco', 'none')]));
        return wrap;
    }

    // ================================================================== Leaderboards
    App.register('leaderboards', function (ctx) {
        var K = 'pf_board'; var st = { tab: 'global', season: ctx.season().id, fmt: 'champions-doubles', fsort: 'wr' }; try { Object.assign(st, JSON.parse(root.sessionStorage.getItem(K) || '{}')); } catch (e) { /* defaults */ }
        var save = function () { try { root.sessionStorage.setItem(K, JSON.stringify(st)); } catch (e) { /* ignore */ } };
        return ctx.trainer().then(function (t) {
            var region = t && t.region; var tabs = [['global', 'Global'], ['regional', 'Regional'], ['season', 'Seasonal'], ['elo', 'Highest ELO'], ['wr', 'Win rate'], ['tour', 'Tournaments'], ['format', 'By format']];
            var page = h('div', {}); var out = h('div', {});
            page.appendChild(h('div', { class: 'pf-subtabs', role: 'tablist' }, tabs.map(function (x) { return h('button', { type: 'button', role: 'tab', class: 'pf-subtab' + (st.tab === x[0] ? ' on' : ''), 'aria-selected': st.tab === x[0] ? 'true' : 'false', on: { click: function () { st.tab = x[0]; save(); App.render(true); } }, text: x[1] }); })));
            var months = []; for (var i = 0; i < 6; i++) { var d = new Date(); d.setUTCMonth(d.getUTCMonth() - i, 1); months.push(An.seasonId(d.getTime())); }
            var opts = h('div', { class: 'pf-toolbar' });
            if (st.tab === 'season') opts.appendChild(U.field('Season', U.select(months.map(function (m) { return [m, m + (m === ctx.season().id ? ' (current)' : '')]; }), st.season, function (v) { st.season = v; save(); App.render(true); })));
            if (st.tab === 'format') { opts.appendChild(U.field('Format', U.select([['champions-doubles', 'Champions Doubles'], ['anything-goes', 'Anything Goes']], st.fmt, function (v) { st.fmt = v; save(); App.render(true); }))); opts.appendChild(U.field('Rank by', U.select([['wr', 'Win rate (10+ games)'], ['wins', 'Total wins']], st.fsort, function (v) { st.fsort = v; save(); App.render(true); }))); }
            if (st.tab === 'regional' && !region) { page.appendChild(U.empty('Choose your region first', 'Regional rankings group players by the country they pick in Settings.', U.link('Open Settings', App.href('settings'), 'primary'))); return page; }
            page.appendChild(opts); page.appendChild(out); out.appendChild(U.skeleton(1));
            var cfg = { global: ['all', 'rating', null, 'Top rated players'], regional: ['all', 'rating', region, 'Top rated players in ' + App.regionName(region)], season: ['s-' + st.season, 'rating', null, 'Season ' + st.season], elo: ['all', 'peak', null, 'Highest peak rating'], wr: ['all', 'wr', null, 'Best win rate (10+ ranked games)'], tour: ['t', 'pts', null, 'Tournament points (1st 10, 2nd 6, semifinal 3)'], format: ['f-' + st.fmt, st.fsort, null, U.formatName(st.fmt) + ' by ' + (st.fsort === 'wr' ? 'win rate' : 'wins')] }[st.tab];
            ctx.store.leaderboard(cfg[0], cfg[1], 50, cfg[2]).then(function (rows) {
                U.clear(out); out.appendChild(h('h2', { class: 'pf-h2', text: cfg[3] }));
                if (!rows.length) { out.appendChild(U.empty('Nobody here yet', 'Rankings fill in as players finish ranked battles.')); return; }
                var tour = st.tab === 'tour', fmtTab = st.tab === 'format';
                var head = tour ? ['#', 'Player', 'Points', 'Titles', 'Played'] : fmtTab ? ['#', 'Player', 'Wins', 'W-L-T', 'Win %'] : ['#', 'Player', 'Rank', 'Rating', 'Peak', 'W-L-T', 'Win %', 'Region'];
                out.appendChild(h('div', { class: 'pf-tablewrap' }, h('table', { class: 'pf-table pf-board' }, [h('caption', { class: 'sr-only', text: cfg[3] }), h('thead', {}, h('tr', {}, head.map(function (c) { return h('th', { scope: 'col', text: c }); }))), h('tbody', {}, rows.map(function (r, i) {
                    var me = r.id === ctx.viewer.uid; var name = h('a', { class: 'pf-link', href: App.href('overview', r.id), text: r.name }); var winp = r.games ? U.pct(An.pct(r.wins || 0, r.games, r.ties || 0)) : '\u2013'; var wlt = (r.wins || 0) + '-' + (r.losses || 0) + '-' + (r.ties || 0);
                    var cells = tour ? [String(r.pts || 0), String(r.first || 0), String(r.played || 0)] : fmtTab ? [String(r.wins || 0), wlt, winp] : [null, String(r.rating), String(r.peak || r.rating), wlt, winp, r.region ? App.regionName(r.region) : '\u2013'];
                    return h('tr', { class: me ? 'is-me' : '' }, [h('td', { class: 'pf-rk', text: String(i + 1) }), h('th', { scope: 'row' }, name)].concat(cells.map(function (c, j) { return h('td', {}, c === null ? U.tierBadge(r.rating) : c); })));
                }))])));
                out.appendChild(h('p', { class: 'pf-muted', text: 'Ratings on these boards are tied to the verified online ladder. ' + (st.tab === 'wr' ? 'Only players with 10+ ranked games are listed. ' : '') + 'Looking for the vs-AI ladder? It is on the ' }, [])); out.lastChild.appendChild(h('a', { class: 'pf-link', href: '../ladder/#ai', text: 'ladder page' })); out.lastChild.appendChild(doc('.'));
            }, function (e) { U.clear(out); out.appendChild(U.error(App.isDenied(e) ? 'The leaderboards are not available until the latest database rules are published.' : e.message, function () { App.render(true); })); });
            return page;
        });
        function doc(t) { return root.document.createTextNode(t); }
    });
})(window);
