/** Overview: the logged-in dashboard for your own profile, and the public profile card for other players. */
(function (root) {
    'use strict';
    var U = root.PCGPUI, h = U.h, App = root.PCGProfileApp, An = root.PCGAnalysis, Ach = root.PCGAchievements, T = root.PCGTournaments;

    function lazy(title, load, build, opts) {
        var body = h('div', { class: 'pf-lazy' }, U.skeleton(1)); var card = U.card(title, body, opts);
        Promise.resolve().then(load).then(function (v) { U.clear(body); var n = build(v); if (n) body.appendChild(n); }, function (e) { U.clear(body); body.appendChild(h('p', { class: 'pf-muted', text: 'Could not load this: ' + ((e && e.message) || 'error') })); });
        return card;
    }
    function resultChip(r) { return h('span', { class: 'pf-chip res-' + r, text: U.resName(r) }); }
    App.resultChip = resultChip;
    function weekStart(ts) { var d = new Date(ts); var day = (d.getUTCDay() + 6) % 7; return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day); }
    /** [{week, delta, games}] from the rating points kept in the summary, newest last */
    App.weeklyChanges = function (rc) { var m = {}; (rc || []).forEach(function (p) { var w = weekStart(p[0]); m[w] = m[w] || { week: w, delta: 0, games: 0 }; m[w].delta += p[2] || 0; m[w].games++; }); return Object.keys(m).map(Number).sort().map(function (k) { return m[k]; }); };

    function cta() {
        return h('section', { class: 'pf-cta', 'aria-label': 'Play' }, [
            h('a', { class: 'pf-btn primary pf-findranked', href: '../simulator/?mode=online&kind=ranked' }, [h('strong', { text: 'Find Ranked Match' }), h('small', { text: 'Online ladder \u00b7 rating changes' })]),
            h('div', { class: 'pf-cta-side' }, [U.link('Casual battle', '../simulator/?mode=online&kind=casual'), U.link('Private match', '../simulator/?mode=online&kind=create'), U.link('Join with a code', '../simulator/?mode=online&kind=join'), U.link('Ranked vs AI', '../simulator/?mode=ranked')])]);
    }

    var RANK_MIN = 5; // ranked games before a leaderboard position is shown (with a tiny board, a 0-win player can be '#1')

    function competitive(ctx, d) {
        var pvp = d.ladder.pvp, s = d.summary || An.emptySummary(), t = d.trainer;
        if (!pvp || !pvp.games) return U.card('Competitive overview', U.empty('No ranked online games yet', 'Play a ranked match to get a rating, a tier and a place on the leaderboard.', U.link('Find Ranked Match', '../simulator/?mode=online&kind=ranked', 'primary')));
        var tier = U.tier(pvp.rating), pctNext = tier.next ? Math.round((pvp.rating - tier.min) / (tier.next.min - tier.min) * 100) : 100;
        var rankBox = h('div', { class: 'pf-ranks' }, [U.stat('Global rank', '\u2026'), U.stat('Regional rank', t && t.region ? '\u2026' : 'Set a region in Settings')]);
        var fill = function (i, v) { var n = U.stat(i ? 'Regional rank' : 'Global rank', v === null ? '\u2013' : '#' + v, i ? App.regionName(t.region) : 'All players'); rankBox.replaceChild(n, rankBox.children[i]); };
        var placed = pvp.games >= RANK_MIN;
        if (!placed) { var need = 'After ' + U.plural(RANK_MIN - pvp.games, 'more ranked game'); rankBox.replaceChild(U.stat('Global rank', 'Unranked', need), rankBox.children[0]); if (t && t.region) rankBox.replaceChild(U.stat('Regional rank', 'Unranked', need), rankBox.children[1]); }
        if (placed) ctx.store.rankIn('all', 'rating', pvp.rating).then(function (v) { fill(0, v); }, function () { fill(0, null); });
        if (placed && t && t.region) ctx.store.rankIn('all', 'rating', pvp.rating, t.region).then(function (v) { fill(1, v); }, function () { fill(1, null); });
        var sid = ctx.season().id, se = s.seasons && s.seasons[sid];
        var top = h('div', { class: 'pf-comp-top' }, [U.crest(pvp.rating, 96), h('div', { class: 'pf-comp-r' }, [h('strong', { class: 'pf-big', text: String(pvp.rating) }), U.tierBadge(pvp.rating), h('div', { class: 'pf-progress', role: 'progressbar', 'aria-valuenow': pctNext, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': tier.next ? 'Progress to ' + tier.next.name : 'Top tier' }, h('i', { style: 'width:' + pctNext + '%;background:' + tier.color })), h('small', { text: tier.next ? tier.name + ' is ' + tier.min + '\u2013' + (tier.next.min - 1) + ' \u00b7 ' + (tier.next.min - pvp.rating) + ' points to ' + tier.next.name : 'Highest tier reached' })])]);
        var stats = h('div', { class: 'pf-stats' }, [U.stat('Peak rating', U.num(pvp.peak)), U.stat('Ranked online', U.num(pvp.games), pvp.wins + 'W ' + pvp.losses + 'L ' + (pvp.ties || 0) + 'D'), U.stat('Current streak', s.streak > 0 ? s.streak + ' wins' : s.streak < 0 ? Math.abs(s.streak) + ' losses' : '\u2013', 'Longest win streak ' + (s.best || 0)),
            U.stat('Season ' + sid, se ? se.w + '-' + se.l + '-' + se.d : 'No games yet', se ? U.signed(se.end - se.lo) + ' rating this season' : null)]);
        return U.card('Competitive overview', h('div', {}, [top, rankBox, stats]));
    }
    function progression(ctx, d) {
        var s = d.summary; var pts = (s && s.rc || []).map(function (p) { return { x: p[0], y: p[1], label: p[1] + (p[2] ? ' (' + U.signed(p[2]) + ')' : '') }; });
        var chart = U.lineChart(pts, { label: 'Online rating over your last ' + pts.length + ' ranked games', fmtX: function (v) { return U.date(v); } });
        var weeks = App.weeklyChanges(s && s.rc).slice(-6);
        var body = h('div', {}, [chart || h('p', { class: 'pf-muted', text: 'The rating graph appears after your second ranked online game.' }),
            weeks.length ? h('div', { class: 'pf-weeks' }, [h('h4', { text: 'Weekly rating change' }), U.bars(weeks.map(function (w) { return { label: 'Week of ' + U.date(w.week), value: Math.abs(w.delta), text: U.signed(w.delta) + ' (' + U.plural(w.games, 'game') + ')', color: w.delta >= 0 ? '#30a46c' : '#e5484d' }; }))]) : null]);
        return U.card('Rating progression', body);
    }
    function battleSummary(d) {
        var s = d.summary || An.emptySummary(), x = An.derive(s);
        if (!s.n) return U.card('Battle record', U.empty('No battles recorded yet', 'Every battle you finish, against players or the AI, is recorded here automatically.', U.link('Start a battle', '../simulator/', 'primary')));
        return U.card('Battle record', h('div', { class: 'pf-rec' }, [U.donut(s.w, s.l, s.d, 120), h('div', { class: 'pf-stats' }, [U.stat('Win rate', U.pct(x.winPct), x.wins + 'W ' + x.losses + 'L ' + x.draws + 'D'), U.stat('All battles', U.num(x.total), 'Ranked, casual and vs AI'), U.stat('Win/loss ratio', String(x.ratio)), U.stat('Avg turns', String(x.avgTurns))])]));
    }
    function recent(ctx) {
        return lazy('Recent battles', function () { return ctx.store.loadRecords(ctx.uid, 6).catch(function (e) { if (App.isDenied(e)) return null; throw e; }); }, function (rs) {
            if (rs === null) return h('p', { class: 'pf-muted', text: 'This player keeps their battle history private.' });
            if (!rs.length) return U.empty('Nothing yet', 'Your latest results show up here.');
            return h('ul', { class: 'pf-recent' }, rs.slice(0, 5).map(function (r) {
                return h('li', {}, [resultChip(r.res), h('div', { class: 'pf-recent-main' }, [h('strong', { text: 'vs ' + r.opp.n }), h('small', { text: U.modeName(r.mode) + ' \u00b7 ' + U.ago(r.ts) + (r.rt ? ' \u00b7 ' + U.signed(r.rt.d) + ' rating' : '') })]),
                    ctx.self && r.rp ? h('a', { class: 'pf-link', href: '../simulator/?review=' + encodeURIComponent(r.id) }, 'Replay') : null]);
            }));
        }, { actions: ctx.self ? h('a', { class: 'pf-link', href: App.href('history') }, 'All battles') : null });
    }
    function seasonCard(ctx, d) {
        var se = ctx.season(), s = d.summary, mine = s && s.seasons && s.seasons[se.id]; var pos = h('span', { text: '\u2026' });
        if (d.ladder.pvp) ctx.store.rankIn('s-' + se.id, 'rating', d.ladder.pvp.rating).then(function (v) { pos.textContent = mine && mine.n >= RANK_MIN ? '#' + v : '\u2013'; }, function () { pos.textContent = '\u2013'; });
        var pct = Math.round((Date.now() - se.start) / (se.end - se.start) * 100);
        return U.card('Active season', h('div', {}, [h('p', {}, [h('strong', { text: 'Season ' + se.id }), ' \u00b7 ' + U.plural(se.daysLeft, 'day') + ' left']), h('div', { class: 'pf-progress', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Season progress' }, h('i', { style: 'width:' + pct + '%' })),
            h('div', { class: 'pf-stats' }, [U.stat('Season record', mine ? mine.w + '-' + mine.l + '-' + mine.d : '\u2013', mine ? U.plural(mine.n, 'game') : 'Play ranked to enter'), U.stat('Season peak', mine ? String(mine.hi) : '\u2013', mine ? U.tier(mine.hi).name : null), h('div', { class: 'pf-stat' }, [h('span', { class: 'pf-stat-l', text: 'Season position' }), h('strong', {}, pos)])]),
            h('p', { class: 'pf-muted', text: 'Seasons run for one calendar month (UTC). Your online rating carries over; the season board and your season record start fresh.' })]));
    }
    function teamsCard(ctx) {
        return lazy('Saved teams', function () { return ctx.teams(); }, function (ts) {
            if (ts === null) return h('p', { class: 'pf-muted', text: 'This player keeps their teams private.' });
            ts = (ts || []).filter(function (t) { return !t.arch; }).slice(0, 4);
            if (!ts.length) return U.empty('No saved teams', ctx.self ? 'Save a team to track its record and share it with a code.' : 'No public teams.', ctx.self ? U.link('Manage teams', App.href('teams'), 'primary') : null);
            return h('div', { class: 'pf-teamrow' }, ts.map(function (t) { return h('a', { class: 'pf-teammini', href: App.href('teams', ctx.self ? null : ctx.uid) }, [h('strong', { text: t.name }), h('span', { class: 'pf-sprites' }, String(t.sp || '').split(',').filter(Boolean).slice(0, 6).map(function (n) { return U.sprite(n.trim(), 'pf-spr sm'); }))]); }));
        }, { actions: ctx.self ? h('a', { class: 'pf-link', href: App.href('teams') }, 'Manage') : null });
    }
    function achCard(ctx, d) {
        var a = d.ach; if (!a) return null;
        var done = a.list.filter(function (x) { return x.done; }).sort(function (x, y) { return (a.times[y.id] || 0) - (a.times[x.id] || 0); }).slice(0, 4);
        var next = a.list.filter(function (x) { return !x.done && x.progress > 0; }).sort(function (x, y) { return y.progress / y.goal - x.progress / x.goal; }).slice(0, 2);
        return U.card('Achievements', h('div', {}, [h('p', { class: 'pf-muted', text: a.list.filter(function (x) { return x.done; }).length + ' of ' + a.list.length + ' earned' }),
            done.length ? h('ul', { class: 'pf-ach-mini' }, done.map(function (x) { return h('li', {}, [h('strong', { text: x.name }), h('small', { text: x.desc + (a.times[x.id] ? ' \u00b7 ' + U.ago(a.times[x.id]) : '') })]); })) : h('p', { class: 'pf-muted', text: 'Win a battle to earn your first one.' }),
            next.length ? h('div', {}, [h('h4', { text: 'Closest to unlocking' })].concat(next.map(function (x) { return h('div', { class: 'pf-ach-next' }, [h('span', { text: x.name + ' (' + x.progress + '/' + x.goal + ')' }), h('div', { class: 'pf-progress' }, h('i', { style: 'width:' + Math.round(x.progress / x.goal * 100) + '%' }))]); }))) : null]), { actions: h('a', { class: 'pf-link', href: App.href('achievements', ctx.self ? null : ctx.uid) }, 'All') });
    }
    function tournamentsCard(ctx) {
        return lazy('Upcoming tournaments', function () { return ctx.tour.list(); }, function (list) {
            var up = list.filter(function (t) { return t.status !== 'done'; }).slice(0, 3);
            if (!up.length) return U.empty('No tournaments scheduled', 'Hosts create tournaments on the Tournaments tab.', h('a', { class: 'pf-link', href: App.href('tournaments') }, 'Browse tournaments'));
            return h('ul', { class: 'pf-recent' }, up.map(function (t) { var mine = t.players && t.players[ctx.uid]; return h('li', {}, [h('span', { class: 'pf-chip', text: t.status === 'live' ? 'Live' : 'Open' }), h('div', { class: 'pf-recent-main' }, [h('strong', { text: t.name }), h('small', { text: U.date(t.start, true) + ' \u00b7 ' + t.count + '/' + t.max + ' players' + (mine ? ' \u00b7 You are in' : '') })]), h('a', { class: 'pf-link', href: App.href('tournaments') }, 'Open')]); }));
        }, { actions: h('a', { class: 'pf-link', href: App.href('tournaments') }, 'All') });
    }
    function friendsCard(ctx) {
        var body = h('div', {}, U.skeleton(1)); var card = U.card('Friends online', body, { actions: h('a', { class: 'pf-link', href: App.href('friends') }, 'All friends') });
        ctx.friends().then(function (ids) {
            U.clear(body); if (!ids || !ids.length) { body.appendChild(U.empty('No friends yet', 'Add friends from the Friends tab to see when they are online.')); return; }
            var list = h('ul', { class: 'pf-recent' }); body.appendChild(list); var names = {};
            Promise.all(ids.map(function (u) { return ctx.store.getName(u).then(function (n) { names[u] = n; }); })).then(function () {
                var off = ctx.social.watchPresence(ids, function (st) {
                    var on = st.filter(function (x) { return x.on; }); U.clear(list);
                    if (!on.length) list.appendChild(h('li', {}, h('span', { class: 'pf-muted', text: 'None of your friends are online right now (friends who hide their status do not appear).' })));
                    on.forEach(function (x) { list.appendChild(h('li', {}, [h('span', { class: 'pf-dot on' }), h('div', { class: 'pf-recent-main' }, h('strong', { text: names[x.uid] })), h('a', { class: 'pf-link', href: '../simulator/?challenge=' + encodeURIComponent(x.uid) }, 'Challenge')])); });
                }); ctx.cleanup = (ctx.cleanup || []).concat([off]);
            });
        }, function () { U.clear(body); body.appendChild(h('p', { class: 'pf-muted', text: 'Friends are private to their owner.' })); });
        return card;
    }
    function notices(ctx) {
        var box = h('div', { class: 'pf-notices' });
        Promise.all([ctx.social.challenges().catch(function () { return []; }), ctx.social.incomingRequests().catch(function () { return []; })]).then(function (x) {
            x[0].forEach(function (c) { var row = h('div', { class: 'pf-notice' }, [h('span', {}, [h('strong', { text: c.name }), ' challenged you to a private battle.']), h('span', {}, [U.link('Accept', '../simulator/?room=' + encodeURIComponent(c.code), 'primary pf-mini'), U.btn('Decline', function () { ctx.social.declineChallenge(c.from).then(function () { row.remove(); }); }, 'pf-mini')])]); box.appendChild(row); });
            if (x[1].length) box.appendChild(h('div', { class: 'pf-notice' }, [h('span', {}, [h('strong', { text: U.plural(x[1].length, 'friend request') }), ' waiting.']), U.link('Review', App.href('friends'), 'pf-mini')]));
        }); return box;
    }

    App.register('overview', function (ctx) {
        return App.viewData(ctx).then(function (d) {
            var page = h('div', { class: 'pf-overview' }); page.appendChild(App.hero(ctx, d));
            if (ctx.self) {
                ctx.store.syncBoards().catch(function () { /* leaderboard mirror is best effort */ });
                page.appendChild(notices(ctx)); page.appendChild(cta());
                var last = h('p', { class: 'pf-welcome' }); page.appendChild(last);
                ctx.records(6).then(function (rs) { var r = rs && rs[0]; last.textContent = 'Welcome back, ' + d.name + '.' + (r ? ' Your last battle was a ' + U.resName(r.res).toLowerCase() + ' against ' + r.opp.n + ' ' + U.ago(r.ts) + '.' : ' Your battles will be recorded here as you play.'); }, function () { last.textContent = 'Welcome back, ' + d.name + '.'; });
            } else page.appendChild(publicActions(ctx, d));
            var grid = h('div', { class: 'pf-grid' }); page.appendChild(grid);
            grid.appendChild(competitive(ctx, d)); grid.appendChild(progression(ctx, d)); grid.appendChild(battleSummary(d)); grid.appendChild(recent(ctx));
            if (ctx.self) grid.appendChild(seasonCard(ctx, d)); grid.appendChild(teamsCard(ctx)); var ac = achCard(ctx, d); if (ac) grid.appendChild(ac);
            if (ctx.self) { grid.appendChild(tournamentsCard(ctx)); grid.appendChild(friendsCard(ctx)); }
            if (ctx.hidden.stats) page.insertBefore(h('p', { class: 'pf-note' }, 'This player keeps their statistics private.'), grid);
            return page;
        });
    });

    // ---- another player's profile: what you can do with them
    function publicActions(ctx, d) {
        var box = h('div', { class: 'pf-pubact' }); var me = ctx.rt; if (!me) return h('p', { class: 'pf-note', text: 'Create an account to add friends, follow and challenge players.' });
        var uid = ctx.uid; var status = h('span', { class: 'pf-muted' });
        Promise.all([me.social.isFriend(uid), me.social.hasRequestTo(uid), me.social.isFollowing(uid)]).then(function (x) {
            var friend = x[0], asked = x[1], following = x[2];
            if (friend) box.appendChild(U.btn('Remove friend', function () { me.social.removeFriend(uid).then(function () { ctx.rerender(); }); }));
            else if (asked) box.appendChild(U.btn('Cancel friend request', function () { me.social.cancelRequest(uid).then(function () { ctx.rerender(); }); }));
            else box.appendChild(U.btn('Add friend', function () { me.social.sendRequest(uid).then(function (r) { U.toast(r === 'friends' ? 'You are now friends.' : 'Friend request sent.'); ctx.rerender(); }, function (e) { U.toast(e.message, true); }); }, 'primary'));
            box.appendChild(U.btn(following ? 'Unfollow' : 'Follow', function () { (following ? me.social.unfollow(uid) : me.social.follow(uid)).then(function () { ctx.rerender(); }); }));
            box.appendChild(U.link('Challenge', '../simulator/?challenge=' + encodeURIComponent(uid)));
            box.appendChild(U.btn('Compare statistics', function () { App.go('stats'); root.sessionStorage && root.sessionStorage.setItem('pf_compare', uid); }));
            box.appendChild(U.btn('Set as rival', function () { me.social.addRival(uid, d.name).then(function () { U.toast('Added to your rivals.'); }); }));
            var live = h('span', {}); box.appendChild(live);
            me.social.listLive().then(function (l) { var m = l.filter(function (x) { return x.p0 === uid || x.p1 === uid; })[0]; if (m) live.appendChild(U.link('Watch live', '../simulator/?spectate=' + encodeURIComponent(m.mid), 'primary')); }).catch(function () { });
        }); return box;
    }
})(window);
