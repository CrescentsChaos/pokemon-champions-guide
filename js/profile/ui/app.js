/**
 * Player profile page: sign-in gate, data loading, navigation and the trainer card. Sections register themselves in PCGProfileApp.sections
 * (see sections-*.js). Everything on screen is read from the database through PCGProfileStore / PCGSocial / PCGTournaments; nothing is sample data.
 *   profile/            your own profile (members only)
 *   profile/?u=<uid>    another player's public profile (what they allow you to see)
 */
(function (root) {
    'use strict';
    var U = root.PCGPUI, h = U.h, An = root.PCGAnalysis, Ach = root.PCGAchievements;
    var SECTIONS = [['overview', 'Overview'], ['history', 'Battle History'], ['teams', 'Teams'], ['stats', 'Statistics'], ['intel', 'Competitive Intelligence'], ['achievements', 'Achievements'], ['leaderboards', 'Leaderboards'], ['tournaments', 'Tournaments'], ['friends', 'Friends'], ['settings', 'Settings']];
    var PUBLIC_SECTIONS = ['overview', 'history', 'teams', 'stats', 'achievements'];
    var App = { sections: {}, SECTIONS: SECTIONS, ctx: null };
    App.register = function (name, fn) { App.sections[name] = fn; };

    function A() { return root.PCGAccount && root.PCGAccount.configured() ? root.PCGAccount : null; }
    function isDenied(e) { return e && (e.code === 'PERMISSION_DENIED' || /permission_denied/i.test(e.message || '')); }
    App.isDenied = isDenied;
    function regionName(code) { if (!code) return ''; try { return new Intl.DisplayNames(undefined, { type: 'region' }).of(code) || code; } catch (e) { return code; } }
    App.regionName = regionName;
    App.REGIONS = 'AR AU AT BD BE BR CA CL CN CO CZ DK EG FI FR DE GR HK HU IN ID IE IL IT JP KE KR MY MX NL NZ NG NO PK PE PH PL PT RO RU SA SG ZA ES LK SE CH TW TH TR UA AE GB US VN'.split(' ');

    // ------------------------------------------------------------------ context: lazy, cached data for the profile being viewed
    function makeCtx(o) {
        var c = { rt: o.rt, store: o.store, social: o.rt ? o.rt.social : null, tour: o.rt ? o.rt.tour : null, uid: o.uid, viewer: o.viewer, self: o.self, member: !!o.rt, hidden: {}, memo: {}, host: null };
        c.once = function (k, fn) { if (!c.memo[k]) c.memo[k] = Promise.resolve().then(fn); return c.memo[k]; };
        c.refresh = function (keys) { (keys || Object.keys(c.memo)).forEach(function (k) { delete c.memo[k]; }); };
        c.guard = function (kind, p) { return p.then(function (v) { return v; }, function (e) { if (isDenied(e)) { c.hidden[kind] = true; return null; } throw e; }); };
        c.trainer = function () { return c.once('trainer', function () { return c.store.getTrainer(c.uid).then(function (t) { if (c.self && c.rt && c.rt.trainer) return Object.assign(t || {}, c.rt.trainer, t); return t; }); }); };
        c.name = function () { return c.once('name', function () { return c.store.getName ? c.store.getName(c.uid) : null; }); };
        c.summary = function () { return c.once('summary', function () { return c.guard('stats', c.store.loadSummary(c.uid)); }); };
        c.derived = function () { return c.summary().then(function (s) { return An.derive(s || An.emptySummary()); }); };
        c.ladder = function () { return c.once('ladder', function () { return c.store.loadLadder(c.uid).catch(function () { return { pvp: null, ai: null }; }); }); };
        c.records = function (n) { return c.once('records' + (n || 300), function () { return c.guard('history', c.store.loadRecords(c.uid, n || 300)); }); };
        c.teams = function () { return c.once('teams', function () { return c.guard('teams', c.store.publicTeams(c.self ? null : c.uid).then(function (pub) { return c.self ? c.store.listTeams() : pub; })); }); };
        c.trophies = function () { return c.once('trophies', function () { return c.store.loadTrophies(c.uid).catch(function () { return []; }); }); };
        c.achievementCtx = function () { return c.once('achctx', function () { return c.store.achievementContext(c.uid); }); };
        c.achievements = function () { return c.once('ach', function () { return Promise.all([c.achievementCtx(), c.store.loadAchievementTimes(c.uid).catch(function () { return {}; })]).then(function (x) { return { ctx: x[0], times: x[1], list: Ach.evaluate(x[0]), unlocked: Ach.unlocked(x[0]) }; }); }); };
        c.friends = function () { return c.once('friends', function () { return c.guard('friends', c.social ? c.social.friends(c.uid) : (c.store.friendsOf ? c.store.friendsOf(c.uid) : Promise.resolve([]))); }); };
        c.entitled = function (kind, id) { return c.achievements().then(function (a) { return Ach.entitled(a.ctx, kind, id); }); };
        c.season = function () { var sid = An.seasonId(Date.now()), b = An.seasonBounds(sid); return { id: sid, start: b.start, end: b.end, daysLeft: Math.max(0, Math.ceil((b.end - Date.now()) / 86400000)) }; };
        c.rerender = function () { if (App.render) App.render(true); };
        return c;
    }
    App.makeCtx = makeCtx;

    // ------------------------------------------------------------------ page chrome
    var host;
    function gate(title, text, actions) { U.clear(host); host.appendChild(h('section', { class: 'pf-gate' }, [h('h1', { text: title }), h('p', { text: text }), h('div', { class: 'pf-gate-actions' }, actions || [])])); }
    function section() { var m = /^#([a-z]+)/.exec(root.location.hash || ''); return m ? m[1] : 'overview'; }
    App.go = function (name) { root.location.hash = '#' + name; };
    App.href = function (name, uid) { return root.location.pathname + (uid ? '?u=' + encodeURIComponent(uid) : '') + '#' + name; };

    App.render = function (force) {
        var ctx = App.ctx; if (!ctx) return; var name = section(); var allowed = ctx.self ? SECTIONS.map(function (s) { return s[0]; }) : PUBLIC_SECTIONS;
        if (allowed.indexOf(name) < 0) name = 'overview';
        var shell = host.querySelector('.pf-shell'); if (!shell || force === 'shell') { drawShell(ctx); shell = host.querySelector('.pf-shell'); }
        Array.prototype.forEach.call(shell.querySelectorAll('.pf-tab'), function (t) { var on = t.getAttribute('data-s') === name; t.classList.toggle('on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); if (on) t.setAttribute('aria-current', 'page'); else t.removeAttribute('aria-current'); });
        (ctx.cleanup || []).forEach(function (f) { try { f(); } catch (e) { /* listener already gone */ } }); ctx.cleanup = [];
        var body = shell.querySelector('.pf-body'); var token = {}; App.token = token; U.clear(body); body.appendChild(U.skeleton(3));
        var fn = App.sections[name]; if (!fn) { U.clear(body); body.appendChild(U.empty('Not available', 'This section is not available.')); return; }
        ctx.host = body; root.document.title = (ctx.self ? 'My profile' : 'Player profile') + ' \u00b7 ' + (SECTIONS.filter(function (s) { return s[0] === name; })[0] || [0, ''])[1] + ' | Pokemon Champions Guide';
        Promise.resolve().then(function () { return fn(ctx, body); }).then(function (node) { if (App.token !== token) return; U.clear(body); if (node) body.appendChild(node); }, function (e) { if (App.token !== token) return; U.clear(body); body.appendChild(U.error(isDenied(e) ? 'The database refused this request. If you run this site, publish database.rules.json (docs/online-setup.md).' : (e && e.message) || 'Could not load this section.', function () { App.render(true); })); console.warn('[profile]', e); });
    };
    function drawShell(ctx) {
        U.clear(host); var tabs = (ctx.self ? SECTIONS : SECTIONS.filter(function (s) { return PUBLIC_SECTIONS.indexOf(s[0]) >= 0; }));
        var nav = h('nav', { class: 'pf-tabs', 'aria-label': 'Profile sections', role: 'tablist' }, tabs.map(function (s) { return h('a', { class: 'pf-tab', 'data-s': s[0], role: 'tab', href: App.href(s[0], ctx.self ? null : ctx.uid) }, s[1]); }));
        host.appendChild(h('div', { class: 'pf-shell' }, [nav, h('div', { class: 'pf-body', 'aria-live': 'polite' })]));
    }

    // ------------------------------------------------------------------ the trainer card (used on Overview and public profiles)
    var ICONS = {
        copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'], check: ['M5 12.5l4.5 4.5L19 7.5'],
        battles: ['M4 4l11 11M13 17l4-4M16 16l4 4', 'M20 4L9 15M7 13l4 4M8 16l-4 4'],
        rating: ['M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z', 'M9 12l3-3 3 3'],
        wins: ['M8 4h8v5a4 4 0 0 1-8 0z', 'M8 6H5c0 3 1 4 3 4M16 6h3c0 3-1 4-3 4M12 13v4M8 20h8'],
        streak: ['M12 3c1 4 6 5 6 11a6 6 0 0 1-12 0c0-3 2-4 2-6 2 1 2 3 2 3 2-2 3-5 2-8z'],
        other: ['M12 4l2.4 5 5.6.7-4 3.9 1 5.5-5-2.7-5 2.7 1-5.5-4-3.9 5.6-.7z']
    };
    function icon(name) {
        return U.svg('svg', { viewBox: '0 0 24 24', width: 14, height: 14, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.8', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
            (ICONS[name] || ICONS.other).map(function (d) { return U.svg('path', { d: d }); }));
    }
    function badgeChip(b) {
        var kind = b.id.split('-')[0];
        var tone = kind === 'rating' ? b.id.split('-')[1] : kind === 'battles' ? 'amber' : kind === 'streak' ? 'crimson' : kind === 'wins' || kind === 'tour' ? 'gold' : 'steel';
        return h('li', { class: 'pf-badge pf-tone-' + tone, title: b.name + ': ' + b.desc, tabindex: '0' }, [icon(kind === 'tour' ? 'wins' : kind), b.name]);
    }
    function copyButton(text) {
        var timer, live = h('span', { class: 'pf-sr', role: 'status' });
        var btn = h('button', { type: 'button', class: 'pf-copy', 'aria-label': 'Copy trainer ID', title: 'Copy trainer ID' }, icon('copy'));
        function show(name) { U.clear(btn); btn.appendChild(icon(name)); btn.classList.toggle('done', name === 'check'); live.textContent = name === 'check' ? 'Trainer ID copied.' : ''; }
        btn.addEventListener('click', function () {
            var n = root.navigator, manual = function () { root.prompt('Copy this:', text); };
            if (!n || !n.clipboard || !n.clipboard.writeText) return manual();
            n.clipboard.writeText(text).then(function () { clearTimeout(timer); show('check'); timer = setTimeout(function () { show('copy'); }, 1600); }, manual);
        });
        return [btn, live];
    }
    function rankPod(rating, seasonTier) {
        var E = root.PCGElo, tier = U.tier(rating), next = E ? E.TIERS[E.TIERS.map(function (x) { return x.name; }).indexOf(tier.name) + 1] : null;
        var pct = next ? Math.max(0, Math.min(100, Math.round((rating - tier.min) / (next.min - tier.min) * 100))) : 100;
        var goal = next ? (next.min - rating) + ' to ' + next.name : 'Top tier reached';
        return h('div', { class: 'pf-hero-rank', style: '--tier:' + tier.color + (next ? ';--next:' + next.color : ';--next:' + tier.color) }, [
            h('div', { class: 'pf-rank-top' }, [U.crest(rating, 62), h('div', {}, [h('strong', { class: 'pf-rating', text: String(rating) }), h('small', { text: 'Online rating' })])]),
            h('div', { class: 'pf-rank-bar', role: 'progressbar', 'aria-label': next ? 'Progress toward ' + next.name : 'Rank progress', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct }, h('i', { style: 'width:' + pct + '%' })),
            h('div', { class: 'pf-rank-foot' }, [h('span', { text: tier.name }), h('span', { text: goal })]),
            seasonTier && seasonTier.name !== tier.name ? h('small', { class: 'pf-rank-peak', text: 'Season peak: ' + seasonTier.name }) : null]);
    }

    App.hero = function (ctx, d) {
        var t = d.trainer || {}, a = d.ach, name = d.name, pvp = d.ladder && d.ladder.pvp, s = d.summary;
        var ent = function (k, id, fallback) { return a && id && Ach.entitled(a.ctx, k, id) ? id : fallback; };
        var title = ent('title', t.title, 'Trainer'), frame = ent('frame', t.frame, 'plain'), deco = ent('deco', t.deco, 'none');
        var sid = ctx.season().id, se = s && s.seasons && s.seasons[sid]; var seasonTier = se ? U.tier(se.hi) : null;
        var online = d.presence && d.presence.on;
        var seen = online ? null : d.presence && d.presence.t ? 'Seen ' + U.ago(d.presence.t) : t.seen ? 'Seen ' + U.ago(t.seen) : 'Offline';
        var badges = a ? a.list.filter(function (x) { return x.done; }).slice(-5) : [];
        var themeCls = t.theme && t.theme !== 'default' ? ' pf-theme-' + t.theme : '';
        var avatar = h('div', { class: 'pf-avwrap pf-frame-' + frame }, [U.avatar(name, t.avatar, 88, ctx.uid), deco !== 'none' ? h('span', { class: 'pf-deco pf-deco-' + deco, title: Ach.DECOS[deco] ? Ach.DECOS[deco].name : '' }) : null]);
        var fav = t.fav && t.fav.mon ? h('div', { class: 'pf-fav', title: 'Favorite Pok\u00e9mon' }, [U.sprite(t.fav.mon, 'pf-fav-spr'), h('small', { text: t.fav.mon })]) : null;
        var tid = root.PCGProfileStore.fmtTid(t.tid);
        var meta = ['Joined ' + U.date(t.joined), t.region ? regionName(t.region) : null, seen].filter(Boolean);
        return h('section', { class: 'pf-hero' + themeCls }, [
            h('div', { class: 'pf-banner pf-banner-' + (Ach.BANNERS[t.banner] ? t.banner : 'dusk'), 'aria-hidden': 'true' }),
            h('div', { class: 'pf-hero-main' }, [avatar, h('div', { class: 'pf-id' }, [
                h('div', { class: 'pf-name' }, [h('h1', { text: name || 'Trainer' }), online ? h('span', { class: 'pf-online', title: 'Online now' }, 'Online') : null, h('span', { class: 'pf-title', text: title })]),
                h('div', { class: 'pf-tidchip' }, [h('span', { class: 'pf-tid', title: 'Trainer ID' }, 'ID ' + tid), t.tid ? copyButton(tid) : null]),
                h('p', { class: 'pf-meta' }, meta.join(' \u00b7 ')),
                t.bio ? h('p', { class: 'pf-bio', text: t.bio }) : null,
                h('p', { class: 'pf-meta pf-format' }, ['Favorite format: ', h('b', { text: U.formatName((t.fav && t.fav.format) || 'champions-doubles') })]),
                badges.length ? h('ul', { class: 'pf-badges', 'aria-label': 'Achievement badges' }, badges.map(badgeChip)) : null]),
                pvp || fav ? h('div', { class: 'pf-hero-side' }, [fav, pvp ? rankPod(pvp.rating, seasonTier) : null]) : null])]);
    };

    // ------------------------------------------------------------------ boot
    function loadViewData(ctx) {
        return Promise.all([ctx.trainer(), ctx.summary(), ctx.ladder(), ctx.achievements().catch(function () { return null; }), ctx.store.getName(ctx.uid), ctx.store.getPresence(ctx.uid)]).then(function (x) { return { trainer: x[0], summary: x[1], ladder: x[2], ach: x[3], name: x[4], presence: x[5] }; });
    }
    App.viewData = function (ctx) { return ctx.once('viewdata', function () { return loadViewData(ctx); }); };

    App.start = function (el) {
        host = el; U.clear(host); host.appendChild(U.skeleton(3)); var Acc = root.PCGAccountUI;
        var target = (/[?&]u=([A-Za-z0-9_-]{1,64})(&|$)/.exec(root.location.search) || [])[1];
        var boot = function () {
            var acct = A(); if (!acct) { gate('Player profiles are not switched on yet', 'Profiles, ranked history and friends need the shared database. The site owner can enable it by following docs/online-setup.md. Practice and Ranked vs AI still work and keep a local rating.', [U.link('Open the simulator', '../simulator/', 'primary')]); return; }
            acct.init().then(function () { return route(acct); }).catch(function (e) { gate('Could not start', (e && e.message) || 'Try reloading the page.', [U.btn('Reload', function () { root.location.reload(); })]); });
            if (!App._sub) { App._sub = true; acct.onChange(function () { if (App._routing) return; route(acct); }); root.addEventListener('hashchange', function () { App.render(); }); }
        };
        if (Acc && Acc.core) Acc.core().then(boot, function () { gate('Could not load sign-in', 'Check your connection and reload.', [U.btn('Reload', function () { root.location.reload(); })]); }); else boot();
        function route(acct) {
            var st = acct.state();
            if (st.status === 'loading') return; // session still being restored: keep the skeleton, not the sign-in gate
            App._routing = true;
            var done = function () { App._routing = false; };
            if (st.status !== 'in') {
                done(); App.ctx = null;
                return gate(target ? 'Sign in to view player profiles' : 'Your player profile', 'Create an account to track your ranked rating, battle history, teams and achievements, play friends and join tournaments. It is free.', [U.btn('Sign in or create an account', function () { if (Acc) Acc.open({ tab: 'up', message: 'Sign in to open your profile.' }); }, 'primary'), U.link('Play without an account', '../simulator/')]);
            }
            var user = st.user; var guest = user.anonymous;
            if (guest && !target) { done(); App.ctx = null; return gate('Profiles are for full accounts', 'You are playing as a guest. Guests can play casual and private matches; create an account to get a profile with ratings, history and friends.', [U.btn('Create an account', function () { Acc.open({ tab: 'up', message: 'Upgrade your guest session to keep your progress.' }); }, 'primary'), U.link('Keep playing', '../simulator/')]); }
            var rtp = guest ? Promise.resolve(null) : root.PCGProfileRuntime.get();
            return rtp.then(function (rt) {
                if (!guest && !rt) throw new Error('Your profile could not be loaded. Sign in again, or check your connection.');
                if (rt && rt.error) throw rt.error;
                var uid = target || user.uid; var self = uid === user.uid;
                return (rt ? Promise.resolve(rt.store) : acct.handle().then(function (hd) { return root.PCGProfileStore.create({ db: hd.db, uid: user.uid, name: user.name, serverTs: hd.serverTs }); })).then(function (store) {
                    if (!store.getName) throw new Error('Profile code is out of date. Reload the page.');
                    App.ctx = makeCtx({ rt: rt, store: store, uid: uid, viewer: user, self: self });
                    return store.getTrainer(uid).then(function (t) {
                        if (!t) { done(); if (self) return gate('Setting up your profile\u2026', 'Your trainer card is being created. Reload in a moment.', [U.btn('Reload', function () { root.location.reload(); })]); return gate('Player not found', 'There is no trainer with that link.', [U.link('Back to my profile', App.href('overview'))]); }
                        done(); if (!root.location.hash) root.history.replaceState(null, '', root.location.pathname + root.location.search + '#overview'); App.render('shell');
                    });
                });
            }).catch(function (e) { done(); App.ctx = null; gate('Your profile could not be opened', isDenied(e) ? 'The database refused the request. The site owner needs to publish the latest database.rules.json (see docs/online-setup.md).' : ((e && e.message) || 'Unknown error.'), [U.btn('Try again', function () { route(acct); })]); });
        }
    };
    root.PCGProfileApp = App;
})(window);
