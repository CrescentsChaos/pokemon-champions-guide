/** Tournaments, Friends and Settings (your own profile only). */
(function (root) {
    'use strict';
    var U = root.PCGPUI, h = U.h, App = root.PCGProfileApp, An = root.PCGAnalysis, Ach = root.PCGAchievements, T = root.PCGTournaments;
    var fail = function (e) { U.toast((e && e.message) || 'Something went wrong.', true); };

    // ================================================================== Tournaments
    function bracketView(ctx, t, onChange) {
        var br = ctx.tour.bracket(t); if (!br) return h('p', { class: 'pf-muted', text: 'The bracket is created when the host starts the tournament.' });
        var me = ctx.viewer.uid, host = t.host === me && t.status === 'live';
        var nm = function (u) { return u ? (br.names[u] || 'Player') : 'TBD'; };
        var cols = br.rounds.map(function (rd, r) {
            var title = r === br.rounds.length - 1 ? 'Final' : r === br.rounds.length - 2 ? 'Semifinals' : 'Round ' + (r + 1);
            return h('div', { class: 'pf-round' }, [h('h4', { text: title })].concat(rd.map(function (m, i) {
                var ready = m.a && m.b && !m.w; var bye = r === 0 && ((m.a && !m.b) || (!m.a && m.b));
                var side = function (u) { return h('div', { class: 'pf-slot' + (m.w && m.w === u ? ' win' : m.w && u ? ' lose' : '') + (u === me ? ' me' : '') }, [h('span', { text: nm(u) }), host && ready && u ? U.btn('Winner', function () { ctx.tour.report(t.id, r, i, u).then(onChange, fail); }, 'pf-mini') : null]); };
                return h('div', { class: 'pf-match' + (bye ? ' bye' : '') }, [side(m.a), side(m.b), bye ? h('small', { text: 'Bye' }) : null]);
            })));
        });
        var out = h('div', {}, [h('div', { class: 'pf-bracket' }, cols)]); var nx = br && t.status === 'live' ? T.nextMatch(br, me) : null;
        if (nx) out.insertBefore(h('p', { class: 'pf-note' }, ['Your next match: ', h('strong', { text: nm(nx.opp) }), ' \u00b7 ', h('a', { class: 'pf-link', href: '../simulator/?challenge=' + encodeURIComponent(nx.opp) }, 'Send a challenge'), ' (the host enters results).']), out.firstChild);
        else if (br && t.status === 'live' && T.eliminated(br, me)) out.insertBefore(h('p', { class: 'pf-muted', text: 'You have been eliminated.' }), out.firstChild);
        return out;
    }
    function createDialog(ctx, reload) {
        var name = h('input', { class: 'pf-input', maxlength: '40', placeholder: 'Winter Cup', 'data-autofocus': '1', 'aria-label': 'Tournament name' });
        var max = U.select([['8', '8 players'], ['16', '16 players'], ['32', '32 players'], ['64', '64 players'], ['4', '4 players']], '8');
        var d = new Date(Date.now() + 86400000); d.setMinutes(0, 0, 0); var pad = function (n) { return (n < 10 ? '0' : '') + n; };
        var when = h('input', { class: 'pf-input', type: 'datetime-local', value: d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':00', 'aria-label': 'Start time' });
        var fmt = U.select([['champions-doubles', 'Champions Doubles'], ['anything-goes', 'Anything Goes']], 'champions-doubles'); var desc = h('textarea', { class: 'pf-input', rows: 3, maxlength: '200', 'aria-label': 'Description' });
        U.modal('Host a tournament', h('div', { class: 'pf-form' }, [U.field('Name', name), U.field('Format', fmt), U.field('Maximum players', max), U.field('Start time (your time zone)', when, 'Players register until you start it. Single elimination, seeded by online rating.'), U.field('Description (optional)', desc)]), function (close) {
            return [U.btn('Create', function () { var start = new Date(when.value).getTime(); ctx.tour.create({ name: name.value, fmt: fmt.value, max: +max.value, start: start, desc: desc.value }).then(function () { close(); U.toast('Tournament created.'); reload(); }, fail); }, 'primary'), U.btn('Cancel', close)];
        });
    }
    App.register('tournaments', function (ctx) {
        return Promise.all([ctx.tour.list(), ctx.trophies()]).then(function (x) {
            var list = x[0], trophies = x[1], me = ctx.viewer.uid; var reload = function () { ctx.refresh(['trophies']); App.render(true); };
            var page = h('div', {}); page.appendChild(h('div', { class: 'pf-toolbar' }, [U.btn('Host a tournament', function () { createDialog(ctx, reload); }, 'primary'), h('span', { class: 'pf-muted', text: 'Hosts enter match results, so join tournaments run by people you trust.' })]));
            var open = list.filter(function (t) { return t.status !== 'done'; }), done = list.filter(function (t) { return t.status === 'done'; }).reverse();
            var card = function (t) {
                var mine = t.players && t.players[me]; var host = t.host === me; var actions = [];
                if (t.status === 'open') { actions.push(mine ? U.btn('Leave', function () { ctx.tour.leave(t.id).then(reload, fail); }) : U.btn(t.count >= t.max ? 'Full' : 'Join', function () { ctx.tour.join(t.id).then(function () { U.toast('You are in.'); reload(); }, fail); }, 'primary', t.count >= t.max ? { disabled: true } : null)); if (host) actions.push(U.btn('Start', function () { ctx.tour.start(t.id).then(function () { U.toast('Bracket created.'); reload(); }, fail); }, 'primary'), U.btn('Cancel tournament', function () { ctx.tour.cancel(t.id).then(reload, fail); }, 'danger')); }
                actions.push(U.btn('Bracket and players', function () { var m = U.modal(t.name, h('div', {}, [h('p', { class: 'pf-muted', text: U.formatName(t.fmt) + ' \u00b7 hosted by ' + t.hostName + ' \u00b7 ' + U.date(t.start, true) }), t.desc ? h('p', { text: t.desc }) : null, t.status === 'open' ? h('ul', { class: 'pf-pick' }, Object.keys(t.players || {}).map(function (u) { return h('li', {}, [h('span', { text: t.players[u].name }), U.btn('Profile', function () { root.location.href = App.href('overview', u); }, 'pf-mini')]); })) : bracketView(ctx, t, function () { m.close(); reload(); })]), function (c) { return [U.btn('Close', c)]; }, { wide: true }); }));
                var res = t.results ? JSON.parse(t.results) : null;
                return h('article', { class: 'pf-tour' }, [h('header', {}, [h('div', {}, [h('h3', { text: t.name }), h('small', { text: U.formatName(t.fmt) + ' \u00b7 ' + U.date(t.start, true) + ' \u00b7 host ' + t.hostName })]), h('span', { class: 'pf-chip', text: t.status === 'open' ? 'Registration open' : t.status === 'live' ? 'In progress' : 'Finished' })]),
                    h('p', { text: t.count + ' / ' + t.max + ' players' + (mine ? ' \u00b7 you are registered' : '') }), res ? h('p', { class: 'pf-podium' }, res.filter(function (p) { return p.place <= 3; }).map(function (p) { return (p.place === 1 ? '\ud83e\udd47 ' : p.place === 2 ? '\ud83e\udd48 ' : '\ud83e\udd49 ') + p.name; }).join('   ')) : null, h('div', { class: 'pf-actions' }, actions)]);
            };
            page.appendChild(h('h2', { class: 'pf-h2', text: 'Upcoming and live' })); page.appendChild(open.length ? h('div', { class: 'pf-teams' }, open.map(card)) : U.empty('No tournaments right now', 'Host one and invite your friends.', U.btn('Host a tournament', function () { createDialog(ctx, reload); }, 'primary')));
            page.appendChild(h('h2', { class: 'pf-h2', text: 'Your tournament history' }));
            var played = done.filter(function (t) { return t.players && t.players[me]; });
            page.appendChild(played.length ? h('div', { class: 'pf-tablewrap' }, h('table', { class: 'pf-table' }, [h('thead', {}, h('tr', {}, ['Tournament', 'Date', 'Players', 'Placement'].map(function (c) { return h('th', { scope: 'col', text: c }); }))), h('tbody', {}, played.map(function (t) { var tr = trophies.filter(function (q) { return q.id === t.id; })[0]; return h('tr', {}, [h('th', { scope: 'row', text: t.name }), h('td', { text: U.date(t.start) }), h('td', { text: String(t.count) }), h('td', { text: tr ? (tr.place === 1 ? '1st (champion)' : tr.place === 2 ? '2nd' : '3rd') : 'Eliminated earlier' })]); }))])) : U.empty('No finished tournaments yet', 'Results and trophies appear here after you play in one.'));
            if (done.length > played.length) { page.appendChild(h('h2', { class: 'pf-h2', text: 'Recent results' })); page.appendChild(h('div', { class: 'pf-teams' }, done.filter(function (t) { return !(t.players && t.players[me]); }).slice(0, 6).map(card))); }
            ctx.tour.syncBoard(trophies, played.length).catch(function () { });
            return page;
        });
    });

    // ================================================================== Friends
    function personRow(ctx, p, actions, extra) { return h('li', { class: 'pf-person' }, [U.avatar(p.name, p.avatar, 38, p.uid), h('div', { class: 'pf-person-main' }, [h('a', { class: 'pf-link', href: App.href('overview', p.uid), text: p.name }), extra || null]), h('div', { class: 'pf-actions' }, actions)]); }
    App.register('friends', function (ctx) {
        var s = ctx.social, reload = function () { ctx.refresh(['friends']); App.render(true); };
        return Promise.all([s.friends(), s.incomingRequests(), s.following(), s.followers(), s.rivals(), s.challenges(), s.listLive().catch(function () { return []; }), ctx.summary().catch(function () { return null; })]).then(function (x) {
            var friends = x[0], reqs = x[1], following = x[2], followers = x[3], rivals = x[4], challenges = x[5], live = x[6], sum = x[7] || An.emptySummary(); var page = h('div', {}); var cache = {};
            var info = function (u) { if (!cache[u]) cache[u] = Promise.all([ctx.store.getName(u), ctx.store.getTrainer(u).catch(function () { return null; })]).then(function (r) { return { uid: u, name: r[0], avatar: r[1] && r[1].avatar }; }); return cache[u]; };
            var fill = function (ul, ids, build, emptyText) { if (!ids.length) { ul.appendChild(h('li', { class: 'pf-muted', text: emptyText })); return; } ids.forEach(function (u) { var li = h('li', { class: 'pf-person' }, h('span', { class: 'pf-muted', text: 'Loading\u2026' })); ul.appendChild(li); info(u).then(function (p) { ul.replaceChild(build(p), li); }); }); };
            // add
            var input = h('input', { class: 'pf-input', type: 'search', placeholder: 'Player name or trainer ID (1234-5678-90)', 'aria-label': 'Find a player' }); var found = h('ul', { class: 'pf-people' });
            input.addEventListener('input', function () { clearTimeout(input._t); var q = input.value; if (q.trim().length < 2) { U.clear(found); return; } input._t = setTimeout(function () { ctx.store.search(q).then(function (list) { U.clear(found); list = list.filter(function (p) { return p.uid !== ctx.uid; }); if (!list.length) found.appendChild(h('li', { class: 'pf-muted', text: 'No players found.' })); list.forEach(function (p) { var isF = friends.indexOf(p.uid) >= 0; found.appendChild(personRow(ctx, p, [isF ? h('span', { class: 'pf-chip', text: 'Friends' }) : U.btn('Add friend', function () { s.sendRequest(p.uid).then(function (r) { U.toast(r === 'friends' ? 'You are now friends.' : 'Friend request sent.'); if (r === 'friends') reload(); }, fail); }, 'primary pf-mini'), U.btn('Follow', function () { s.follow(p.uid).then(function () { U.toast('Following ' + p.name + '.'); reload(); }, fail); }, 'pf-mini')], h('small', { text: 'ID ' + root.PCGProfileStore.fmtTid(p.tid) }))); }); }, fail); }, 250); });
            page.appendChild(U.card('Find players', h('div', {}, [U.field('Search', input), found])));
            if (challenges.length) { var cl = h('ul', { class: 'pf-people' }); challenges.forEach(function (c) { cl.appendChild(h('li', { class: 'pf-person' }, [h('div', { class: 'pf-person-main' }, [h('strong', { text: c.name }), h('small', { text: ' challenged you ' + U.ago(c.ts) + (c.note ? ': ' + c.note : '') })]), h('div', { class: 'pf-actions' }, [U.link('Accept', '../simulator/?room=' + encodeURIComponent(c.code), 'primary pf-mini'), U.btn('Decline', function () { s.declineChallenge(c.from).then(reload); }, 'pf-mini')])])); }); page.appendChild(U.card('Battle challenges', cl)); }
            if (reqs.length) { var rl = h('ul', { class: 'pf-people' }); reqs.forEach(function (r) { rl.appendChild(h('li', { class: 'pf-person' }, [h('div', { class: 'pf-person-main' }, [h('a', { class: 'pf-link', href: App.href('overview', r.uid), text: r.name }), h('small', { text: ' wants to be friends \u00b7 ' + U.ago(r.ts) })]), h('div', { class: 'pf-actions' }, [U.btn('Accept', function () { s.accept(r.uid).then(function () { U.toast('You are now friends with ' + r.name + '.'); reload(); }, fail); }, 'primary pf-mini'), U.btn('Decline', function () { s.decline(r.uid).then(reload); }, 'pf-mini')])])); }); page.appendChild(U.card('Friend requests (' + reqs.length + ')', rl)); }
            // friends with live presence
            var fl = h('ul', { class: 'pf-people' }); var presence = {}; var dots = {};
            fill(fl, friends, function (p) {
                var dot = h('span', { class: 'pf-dot', title: 'Offline' }); dots[p.uid] = dot; var isR = rivals.some(function (r) { return r.uid === p.uid; });
                return h('li', { class: 'pf-person' }, [U.avatar(p.name, p.avatar, 38, p.uid), h('div', { class: 'pf-person-main' }, [dot, h('a', { class: 'pf-link', href: App.href('overview', p.uid), text: ' ' + p.name }), h('small', { class: 'pf-seen', 'data-u': p.uid })]),
                    h('div', { class: 'pf-actions' }, [U.link('Challenge', '../simulator/?challenge=' + encodeURIComponent(p.uid), 'pf-mini primary'), U.btn('Compare', function () { try { root.sessionStorage.setItem('pf_compare', p.uid); } catch (e) { /* ignore */ } App.go('stats'); }, 'pf-mini'), U.btn(isR ? 'Remove rival' : 'Rival', function () { (isR ? s.removeRival(p.uid) : s.addRival(p.uid, p.name)).then(reload); }, 'pf-mini'), U.btn('Unfriend', function () { U.modal('Remove ' + p.name + '?', h('p', { text: 'They will be removed from your friends and you from theirs.' }), function (c) { return [U.btn('Remove', function () { s.removeFriend(p.uid).then(function () { c(); reload(); }); }, 'danger'), U.btn('Cancel', c)]; }); }, 'pf-mini')])]);
            }, 'No friends yet. Search above to add someone.');
            page.appendChild(U.card('Friends (' + friends.length + ')', fl));
            if (friends.length) { var off = s.watchPresence(friends, function (st) { st.forEach(function (x) { var d = dots[x.uid]; if (!d) return; d.className = 'pf-dot' + (x.on ? ' on' : ''); d.title = x.on ? 'Online' : 'Offline'; var seen = page.querySelector('.pf-seen[data-u="' + x.uid + '"]'); if (seen) seen.textContent = x.on ? ' \u00b7 online now' : (x.t ? ' \u00b7 seen ' + U.ago(x.t) : ''); }); }); ctx.cleanup = (ctx.cleanup || []).concat([off]); }
            // live matches
            var ll = h('ul', { class: 'pf-people' }); if (!live.length) ll.appendChild(h('li', { class: 'pf-muted', text: 'No live matches right now. Players appear here when they allow spectators in Settings.' }));
            live.forEach(function (m) { ll.appendChild(h('li', { class: 'pf-person' }, [h('div', { class: 'pf-person-main' }, [h('strong', { text: m.n0 + ' vs ' + m.n1 }), h('small', { text: ' ' + U.modeName(m.mode) + (m.r0 && m.r1 ? ' \u00b7 ' + m.r0 + ' vs ' + m.r1 : '') + ' \u00b7 started ' + U.ago(m.ts) })]), h('div', { class: 'pf-actions' }, U.link('Spectate', '../simulator/?spectate=' + encodeURIComponent(m.mid), 'primary pf-mini'))])); });
            page.appendChild(U.card('Live battles', ll));
            // rivals
            var rv = h('ul', { class: 'pf-people' }); if (!rivals.length) rv.appendChild(h('li', { class: 'pf-muted', text: 'Mark a friend as a rival to track your head-to-head record against them.' }));
            rivals.forEach(function (r) { var rec = sum.rivals && sum.rivals[r.uid]; rv.appendChild(h('li', { class: 'pf-person' }, [h('div', { class: 'pf-person-main' }, [h('a', { class: 'pf-link', href: App.href('overview', r.uid), text: r.name }), h('small', { text: rec ? ' \u00b7 you are ' + rec.w + '-' + rec.l + '-' + rec.d + ' in ' + U.plural(rec.n, 'recorded battle') : ' \u00b7 no recorded battles yet' })]), h('div', { class: 'pf-actions' }, [U.link('Challenge', '../simulator/?challenge=' + encodeURIComponent(r.uid), 'pf-mini'), U.btn('Remove', function () { s.removeRival(r.uid).then(reload); }, 'pf-mini')])])); });
            page.appendChild(U.card('Rivals', rv));
            // follows
            var fo = h('ul', { class: 'pf-people' }), fw = h('ul', { class: 'pf-people' });
            fill(fo, following, function (p) { return personRow(ctx, p, U.btn('Unfollow', function () { s.unfollow(p.uid).then(reload); }, 'pf-mini')); }, 'You are not following anyone.');
            fill(fw, followers, function (p) { return personRow(ctx, p, following.indexOf(p.uid) >= 0 ? h('span', { class: 'pf-chip', text: 'You follow back' }) : U.btn('Follow back', function () { s.follow(p.uid).then(reload); }, 'pf-mini')); }, 'No followers yet.');
            page.appendChild(h('div', { class: 'pf-grid' }, [U.card('Following (' + following.length + ')', fo), U.card('Followers (' + followers.length + ')', fw)]));
            return page;
        });
    });

    // ================================================================== Settings
    App.register('settings', function (ctx) {
        return Promise.all([ctx.trainer(), ctx.store.loadSettings(), ctx.achievements(), ctx.summary().catch(function () { return null; })]).then(function (x) {
            var t = x[0], st = x[1], a = x[2], sum = x[3]; var page = h('div', { class: 'pf-settings' });
            var save = function (patch, msg) { return ctx.store.updateTrainer(patch).then(function () { ctx.refresh(['trainer', 'viewdata', 'ach']); if (ctx.rt) ctx.rt.trainer = null; U.toast(msg || 'Saved.'); return ctx.store.getTrainer().then(function (n) { if (ctx.rt) ctx.rt.trainer = n; if (patch.vis && ctx.rt && ctx.rt.social) ctx.rt.social.goOnline(n.vis.online).catch(function () { }); }); }, fail); };
            // --- card
            var avType = U.select([['initial', 'My initial'], ['mon', 'A Pok\u00e9mon'], ['trainer', 'A trainer']], (t.avatar && t.avatar.t) || 'initial'); var avId = h('input', { class: 'pf-input', maxlength: '40', value: (t.avatar && t.avatar.id) || '', placeholder: 'Pok\u00e9mon name, e.g. Garchomp', 'aria-label': 'Avatar Pok\u00e9mon' });
            var trainerPick = h('div', { class: 'pf-avpick' }); var preview = h('div', { class: 'pf-avprev' });
            var current = { t: (t.avatar && t.avatar.t) || 'initial', id: (t.avatar && t.avatar.id) || '' };
            function drawPrev() { U.clear(preview); preview.appendChild(U.avatar(ctx.viewer.name, current, 72, ctx.uid)); }
            function drawPick() { U.clear(trainerPick); if (avType.value === 'trainer') U.TRAINERS.forEach(function (id) { var b = h('button', { type: 'button', class: 'pf-avopt' + (current.id === id ? ' on' : ''), 'aria-label': 'Trainer ' + id, on: { click: function () { current = { t: 'trainer', id: id }; drawPick(); drawPrev(); } } }, U.avatar(id, { t: 'trainer', id: id }, 44, id)); trainerPick.appendChild(b); }); avId.parentNode && (avId.parentNode.hidden = avType.value !== 'mon'); }
            avType.addEventListener('change', function () { current = { t: avType.value, id: avType.value === 'mon' ? avId.value.trim() : avType.value === 'trainer' ? (current.t === 'trainer' ? current.id : U.TRAINERS[0]) : '' }; drawPick(); drawPrev(); });
            avId.addEventListener('input', function () { current = { t: 'mon', id: avId.value.trim() }; drawPrev(); });
            var sel = function (cat, set, cur, none, label) { var ids = Object.keys(cat).filter(function (k) { return set.has(k); }); return U.select(ids.map(function (k) { return [k, cat[k].name || cat[k]]; }), set.has(cur) ? cur : none, null, { 'aria-label': label }); };
            var banner = U.select(Object.keys(Ach.BANNERS).map(function (k) { return [k, Ach.BANNERS[k]]; }), Ach.BANNERS[t.banner] ? t.banner : 'dusk'); var theme = U.select(Object.keys(Ach.THEMES).map(function (k) { return [k, Ach.THEMES[k]]; }), Ach.THEMES[t.theme] ? t.theme : 'default');
            var title = sel(Ach.TITLES, a.unlocked.titles, t.title, 'Trainer', 'Title'), frame = sel(Ach.FRAMES, a.unlocked.frames, t.frame, 'plain', 'Frame'), deco = sel(Ach.DECOS, a.unlocked.decos, t.deco, 'none', 'Decoration');
            var favMon = h('input', { class: 'pf-input', maxlength: '40', value: (t.fav && t.fav.mon) || '', placeholder: 'Favorite Pok\u00e9mon', 'aria-label': 'Favorite Pok\u00e9mon' }); var favFmt = U.select([['champions-doubles', 'Champions Doubles'], ['anything-goes', 'Anything Goes']], (t.fav && t.fav.format) || 'champions-doubles');
            var region = U.select([['', 'Not set']].concat(App.REGIONS.map(function (c) { return [c, App.regionName(c)]; }).sort(function (p, q) { return p[1].localeCompare(q[1]); })), t.region || ''); var bio = h('textarea', { class: 'pf-input', rows: 3, maxlength: '160', 'aria-label': 'Bio' }, t.bio || '');
            var cardForm = h('div', { class: 'pf-form' }, [h('div', { class: 'pf-avrow' }, [preview, h('div', {}, [U.field('Trainer avatar', avType), h('div', {}, U.field('Pok\u00e9mon', avId)), trainerPick])]), U.field('Banner', banner), U.field('Profile theme', theme), U.field('Title', title, 'More titles unlock as you earn achievements.'), U.field('Card frame', frame), U.field('Decoration', deco), U.field('Favorite Pok\u00e9mon', favMon), U.field('Favorite battle format', favFmt), U.field('Region', region, 'Used for regional leaderboards.'), U.field('Bio', bio)]);
            page.appendChild(U.card('Trainer card', h('div', {}, [cardForm, U.btn('Save trainer card', function () { save({ avatar: current, banner: banner.value, theme: theme.value, title: title.value, frame: frame.value, deco: deco.value, fav: { mon: favMon.value.trim(), format: favFmt.value }, region: region.value, bio: bio.value.trim() }, 'Trainer card saved.'); }, 'primary')])));
            drawPick(); drawPrev();
            // --- privacy
            var V = t.vis || {}; var vsel = function (k) { return U.select([['public', 'Everyone'], ['friends', 'Friends only'], ['private', 'Only me']], V[k] || 'public'); };
            var vs = { stats: vsel('stats'), history: vsel('history'), teams: vsel('teams'), friends: vsel('friends'), achievements: vsel('achievements'), online: vsel('online') }; var spec = h('input', { type: 'checkbox' }); spec.checked = !!V.spectate;
            page.appendChild(U.card('Privacy', h('div', { class: 'pf-form' }, [U.field('Who can see my statistics', vs.stats), U.field('Who can see my battle history', vs.history, 'Replays are always private to you.'), U.field('Who can see my public teams', vs.teams), U.field('Who can see my friends list', vs.friends), U.field('Who can see my achievements', vs.achievements), U.field('Who can see when I am online', vs.online),
                h('label', { class: 'pf-check' }, [spec, ' Let others spectate my matches (listed in Live battles while a match runs; both players must allow it)']), U.btn('Save privacy settings', function () { var v = {}; Object.keys(vs).forEach(function (k) { v[k] = vs[k].value; }); v.spectate = spec.checked; save({ vis: v }, 'Privacy settings saved.'); }, 'primary')])));
            // --- notifications
            var nb = {}; var nl = [['friends', 'Friend requests'], ['challenges', 'Battle challenges'], ['tournaments', 'Tournament updates'], ['season', 'Season reminders'], ['achievements', 'Achievement unlocks']];
            page.appendChild(U.card('Notifications', h('div', { class: 'pf-form' }, nl.map(function (n) { var c = h('input', { type: 'checkbox' }); c.checked = !!st.notif[n[0]]; nb[n[0]] = c; return h('label', { class: 'pf-check' }, [c, ' ' + n[1]]); }).concat([h('p', { class: 'pf-muted', text: 'Notifications appear as messages while you are using the site.' }), U.btn('Save notifications', function () { var notif = {}; Object.keys(nb).forEach(function (k) { notif[k] = nb[k].checked; }); ctx.store.saveSettings({ notif: notif }).then(function () { U.toast('Notification settings saved.'); }, fail); }, 'primary')]))));
            // --- data
            page.appendChild(U.card('Your data', h('div', { class: 'pf-form' }, [h('p', { class: 'pf-muted', text: 'Your display name and email are changed from the account menu at the top of the page.' }), h('div', { class: 'pf-actions' }, [
                U.btn('Export my data (JSON)', function () { Promise.all([ctx.store.loadSummary(), ctx.store.loadRecords(ctx.uid, 300), ctx.store.listTeams()]).then(function (d) { U.download('pcg-profile-' + ctx.uid.slice(0, 6) + '.json', JSON.stringify({ exported: new Date().toISOString(), trainer: t, summary: d[0], battles: d[1], teams: d[2] }, null, 2), 'application/json'); }, fail); }),
                U.btn('Rebuild statistics from battle history', function () { U.modal('Rebuild statistics?', h('p', { text: 'Your lifetime totals are recalculated from the battles that are still stored (your most recent ' + root.PCGProfileStore.MAX_RECORDS + '). Older battles that were already pruned will no longer count. Use this only if your statistics look wrong.' }), function (c) { return [U.btn('Rebuild', function () { ctx.store.rebuildSummary().then(function (s) { c(); ctx.refresh(); U.toast('Rebuilt from ' + U.plural(s.n, 'battle') + '.'); App.render(true); }, fail); }, 'danger'), U.btn('Cancel', c)]; }); }, 'pf-mini')])])));
            return page;
        });
    });
})(window);
