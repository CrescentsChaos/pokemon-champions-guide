/** /ranked/ dashboard. Every number comes from the database; nothing is sample data. */
(function (root) {
    'use strict';
    var CFG = root.PCGRankedConfig, Core = root.PCGRankedCore, Em = root.PCGEmblems, doc = document;
    var box = doc.getElementById('rk-root');
    var format = CFG.formats[location.hash.slice(1)] ? location.hash.slice(1) : 'vgc', boardKind = 'global', run = 0;

    function h(tag, attrs, kids) {
        var e = doc.createElement(tag);
        Object.keys(attrs || {}).forEach(function (k) { var v = attrs[k]; if (v == null) return; if (k === 'text') e.textContent = v; else if (k === 'onclick') e.onclick = v; else e.setAttribute(k, v); });
        [].concat(kids == null ? [] : kids).forEach(function (c) { if (c != null) e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c); });
        return e;
    }
    var card = function (title, kids) { return h('section', { class: 'rk-card' }, [h('h2', { text: title })].concat(kids)); };
    var stat = function (label, value) { return h('div', {}, [h('b', { text: String(value) }), h('span', { text: label })]); };
    var signed = function (n) { return (n > 0 ? '+' : '') + n; };
    var note = function (t) { return h('p', { text: t }); };
    var date = function (t) { return new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
    function tabs(items, current, pick) { return h('div', { class: 'rk-tabs', role: 'tablist' }, items.map(function (x) { return h('button', { type: 'button', role: 'tab', 'aria-selected': String(x[0] === current), text: x[1], onclick: function () { pick(x[0]); } }); })); }

    function hero(p, pos) {
        if (!p || !p.placed) {
            var done = (p && p.pm) || 0;
            return card('Your rank', [h('div', { class: 'rk-hero' }, [Em.svg(-1, 110), h('div', {}, [h('strong', { class: 'rk-big', text: 'Provisional' }), note('Placement matches: ' + done + ' of ' + CFG.placement.matches),
                h('div', { class: 'rk-bar' }, h('i', { style: 'width:' + (100 * done / CFG.placement.matches) + '%;background:#8b93a3' })), h('a', { href: '../simulator/?mode=online&kind=ranked' }, 'Play a ranked match')])])]);
        }
        var r = Core.rankOf(p.rp);
        return card('Your rank', [h('div', { class: 'rk-hero' }, [Em.svg(r.index, 120), h('div', {}, [h('strong', { class: 'rk-big', text: r.name }), h('span', { text: p.rp + ' RP' }),
            h('div', { class: 'rk-bar', role: 'progressbar', 'aria-valuenow': Math.round(r.progress * 100), 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': 'Progress to next rank' }, h('i', { style: 'width:' + r.progress * 100 + '%;background:' + r.color })),
            h('small', { text: r.next ? r.toNext + ' RP to ' + r.next.name : 'Highest rank' })])]),
            h('div', { class: 'rk-stats' }, [stat('Peak RP', p.peakRp), stat('Highest rank', CFG.ranks[Math.max(0, p.best)].name), stat('Record', p.w + '-' + p.l + '-' + p.d), stat('Win streak', p.streak || 0),
                stat('Global position', pos ? '#' + pos.position + (pos.top10 ? ' \u2605 Top 10' : '') : '\u2013'), stat('Percentile', pos ? pos.percentile + '%' : '\u2013'), stat('Regional', pos && pos.regionPosition ? '#' + pos.regionPosition + ' of ' + pos.regionTotal : '\u2013')])]);
    }
    function chart(history) {
        var pts = history.map(function (x) { return x.after; });
        if (pts.length < 2) return note('The chart appears after your second rated match.');
        var W = 600, H = 180, P = 28, min = Math.min.apply(null, pts) - 20, max = Math.max.apply(null, pts) + 20;
        var x = function (i) { return P + i * (W - P - 6) / (pts.length - 1); }, y = function (v) { return H - 8 - (v - min) * (H - 16) / (max - min); };
        var lines = CFG.ranks.filter(function (r) { return r.min > min && r.min < max; }).map(function (r) { return '<line x1="' + P + '" x2="' + W + '" y1="' + y(r.min) + '" y2="' + y(r.min) + '" stroke="' + r.color + '" stroke-dasharray="4 4" opacity=".7"/><text x="0" y="' + (y(r.min) + 4) + '" font-size="10" fill="currentColor">' + r.min + '</text>'; }).join('');
        var d = pts.map(function (v, i) { return (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); }).join('');
        var wrap = h('div', {}); wrap.innerHTML = '<svg class="rk-chart" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="RP over your last ' + pts.length + ' entries, from ' + pts[0] + ' to ' + pts[pts.length - 1] + '">' + lines + '<path d="' + d + '" fill="none" stroke="var(--primary-red,#e5484d)" stroke-width="2.5"/></svg>';
        return wrap;
    }
    function recent(history) {
        if (!history.length) return note('No rated matches yet.');
        return h('ul', { class: 'rk-list' }, history.slice(-10).reverse().map(function (x) {
            var what = x.kind === 'decay' ? 'Inactivity decay' : x.kind === 'void' ? 'Voided match reversed' : (x.score === 1 ? 'Win' : x.score === 0 ? 'Loss' : 'Draw') + ' vs ' + x.opp + (x.bonus ? ' (+' + x.bonus + ' streak)' : '');
            var moved = x.rankBefore >= 0 && x.rankAfter !== x.rankBefore ? (x.rankAfter > x.rankBefore ? ' \u25b2 ' : ' \u25bc ') + CFG.ranks[x.rankAfter].name : '';
            return h('li', {}, [h('span', { text: what + moved }), h('span', { class: x.delta > 0 ? 'rk-up' : x.delta < 0 ? 'rk-down' : '', text: signed(x.delta) + ' \u2192 ' + x.after })]);
        }));
    }
    function seasonCard(season, p, archive) {
        var kids = [];
        if (season) {
            var left = Math.max(0, season.end - Date.now()), d = Math.floor(left / 86400000), hr = Math.floor(left / 3600000) % 24;
            kids.push(note(season.name + ' ends in ' + d + ' days ' + hr + ' hours (' + date(season.end) + ').'));
            var s = p && p.season && p.season.id === season.id ? p.season : null;
            kids.push(s ? h('div', { class: 'rk-stats' }, [stat('Season record', s.w + '-' + s.l + '-' + s.d), stat('Season peak', s.peakRp || '\u2013'), stat('Started at', s.startRp)]) : note('No season games yet.'));
        }
        var past = [];
        Object.keys(archive).sort().reverse().forEach(function (sid) { var a = archive[sid][format]; if (a) past.push(h('li', {}, [h('span', { text: sid.toUpperCase() + ' \u00b7 ' + CFG.ranks[a.finalRank].name + ' \u00b7 ' + a.finalRp + ' RP (peak ' + a.peakRp + ')' }), h('span', { text: '#' + a.position + ' of ' + a.total })])); });
        if (past.length) kids.push(h('h3', { text: 'Previous seasons' }), h('ul', { class: 'rk-list' }, past));
        return card('Season', kids);
    }
    function table(list, uid) {
        if (!list.length) return note('Nobody is on this leaderboard yet.');
        return h('div', { class: 'rk-scroll' }, h('table', { class: 'rk-table' }, [h('thead', {}, h('tr', {}, ['#', 'Trainer', 'Rank', 'RP', 'W-L-D', 'Peak'].map(function (t) { return h('th', { scope: 'col', text: t }); }))),
            h('tbody', {}, list.map(function (r, i) {
                var idx = Core.rankIndex(r.rp);
                return h('tr', { class: (r.id === uid ? 'me ' : '') + (i < 10 ? 'top10' : '') }, [h('td', { text: (i < 10 ? '\u2605 ' : '') + (i + 1) }), h('td', {}, h('a', { href: '../profile/?u=' + encodeURIComponent(r.id), text: r.name })), h('td', {}, [Em.svg(idx, 22), ' ' + CFG.ranks[idx].name]), h('td', { text: String(r.rp) }), h('td', { text: (r.w || 0) + '-' + (r.l || 0) + '-' + (r.d || 0) }), h('td', { text: String(r.peak) })]);
            }))]));
    }
    /** Animate a rank change since the last visit. */
    function rankBanner(uid, p) {
        if (!p || !p.placed) return null;
        var key = 'pcg_rank_seen_' + uid + '_' + format, now = Core.rankIndex(p.rp), before = null;
        try { before = localStorage.getItem(key); localStorage.setItem(key, String(now)); } catch (e) { /* private mode */ }
        if (before === null || Number(before) === now) return null;
        var up = now > Number(before), r = CFG.ranks[now];
        return h('div', { class: 'rk-result ' + (up ? 'rk-promo rk-tier-' + r.id : 'rk-demo'), role: 'status' }, [h('div', { class: 'rk-banner', text: (up ? 'Promoted to ' : 'Demoted to ') + r.name }), Em.svg(now, 110)]);
    }
    var NOTICE = { placed: 'Placement complete', promotion: 'You were promoted', demotion: 'You were demoted', 'rank-milestone': 'New highest rank', 'season-end': 'A season ended: your final placement is recorded',
        'decay-warning': 'Inactivity warning: play a ranked match to keep your RP', 'decay-started': 'Inactivity decay has started', 'match-voided': 'A match was voided and its RP reversed' };

    function draw() {
        var mine = ++run, A = root.PCGAccount;
        root.PCGRanked.live().then(function (on) {
            if (!on) { box.textContent = ''; box.appendChild(note('Ranked seasons are not switched on for this site yet.')); box.appendChild(h('a', { href: '../ladder/' }, 'View the ladder')); return null; }
            var st = A.state(), me = st.status === 'in' && !st.user.anonymous ? st.user.uid : null;
            return root.PCGRanked.api().then(function (api) {
                return Promise.all([api.season(), me ? api.player(format, me, true) : null, me ? api.notices(me) : [], me ? A.handle().then(function (hd) { return hd.db.ref('trainer/' + me + '/region').once('value'); }).then(function (s) { return s.val(); }) : null]).then(function (x) {
                    var season = x[0], data = x[1], notices = x[2], region = x[3];
                    var kinds = [['global', 'Top 100'], ['legend', 'Legend']];
                    if (region) kinds.push(['region', 'Region: ' + region]);
                    if (season) kinds.push(['season', 'This season']);
                    if (!kinds.some(function (k) { return k[0] === boardKind; })) boardKind = 'global';
                    var o = boardKind === 'legend' ? { legend: true } : boardKind === 'region' ? { region: region } : boardKind === 'season' ? { season: season.id } : {};
                    return api.leaderboard(format, o).then(function (list) {
                        if (mine !== run) return;
                        box.textContent = '';
                        box.appendChild(tabs(Object.keys(CFG.formats).map(function (f) { return [f, CFG.formats[f].name]; }), format, function (f) { format = f; history.replaceState(null, '', '#' + f); draw(); }));
                        var p = data && data.player;
                        var banner = me ? rankBanner(me, p) : null; if (banner) box.appendChild(banner);
                        if (me) box.appendChild(h('div', { class: 'rk-grid' }, [hero(p, data.position), seasonCard(season, p, data.archive), card('RP history', [chart(data.history)]), card('Recent matches', [recent(data.history)]),
                            notices.length ? card('Notifications', [h('ul', { class: 'rk-list' }, notices.slice(0, 8).map(function (n) { return h('li', {}, [h('span', { text: (NOTICE[n.type] || n.type) + ' \u00b7 ' + ((CFG.formats[n.format] || {}).name || '') + (n.at ? ' (decay from ' + date(n.at) + ')' : '') }), h('span', { text: date(n.ts) })]); }))]) : null]));
                        else box.appendChild(h('button', { type: 'button', text: 'Sign in to see your rank', onclick: function () { root.PCGAccountUI.open({ tab: 'in' }); } }));
                        box.appendChild(card('Leaderboards', [tabs(kinds, boardKind, function (k) { boardKind = k; draw(); }), table(list, me)]));
                    });
                });
            });
        }).catch(function (e) { box.textContent = ''; box.appendChild(note('Could not load the ladder: ' + ((e && e.message) || 'error'))); });
    }
    function start() {
        var A = root.PCGAccount;
        if (!A || !A.configured()) { box.textContent = ''; box.appendChild(note('Accounts are not set up on this site yet.')); return; }
        var last; A.init().then(function () { A.onChange(function (s) { var id = s.user ? s.user.uid : ''; if (s.status !== 'loading' && id !== last) { last = id; draw(); } }); }).catch(function (e) { box.textContent = ''; box.appendChild(note(e.message)); });
    }
    /** client.js can be missing (not published) or stale in a cache: fetch it again, and name the file if that fails too. */
    function ensureClient() {
        if (root.PCGRanked) return Promise.resolve();
        return new Promise(function (ok, bad) {
            var s = doc.createElement('script'); s.src = '../js/ranked/client.js?retry=' + Date.now();
            var fail = function () { bad(new Error('js/ranked/client.js did not load. Check that the file is published with the site.')); };
            s.onload = function () { if (root.PCGRanked) ok(); else fail(); };
            s.onerror = fail;
            doc.head.appendChild(s);
        });
    }
    var boot = function () { ensureClient().then(start, function (e) { box.textContent = ''; box.appendChild(note(e.message)); }); };
    var go = function () { if (root.PCGAccountUI) root.PCGAccountUI.core().then(boot, boot); else boot(); };
    if (root.PCGAccountUI) go(); else root.addEventListener('load', go);
})(window);
