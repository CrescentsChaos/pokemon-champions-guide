/** Ladder page: leaderboards (needs the shared database) and your own rating (works offline for the vs-AI ladder). */
(function () {
    'use strict';
    var E = window.PCGElo; var doc = document; var kind = (location.hash === '#ai') ? 'ai' : 'pvp';
    var lb = doc.getElementById('lb-body'), me = doc.getElementById('me-body');
    function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
    function A() { return window.PCGAccount && window.PCGAccount.configured() ? window.PCGAccount : null; }
    var user = null;

    function tierBadge(r) { var t = E.tierOf(r); var b = el('span', 'acct-tier', t.name); b.style.setProperty('--tier', t.color); return b; }
    function renderTiers() {
        var box = doc.getElementById('tiers'); box.textContent = '';
        E.TIERS.slice().reverse().forEach(function (t) { var row = el('div'); row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;padding:.2rem 0'; var b = el('span', 'acct-tier', t.name); b.style.setProperty('--tier', t.color); row.appendChild(b); row.appendChild(el('span', '', t.min ? t.min + '+' : 'under 1000')); box.appendChild(row); });
    }
    function tabs() {
        Array.prototype.forEach.call(doc.querySelectorAll('.ladder-tab'), function (b) {
            var on = b.getAttribute('data-kind') === kind; b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false');
            b.onclick = function () { kind = b.getAttribute('data-kind'); history.replaceState(null, '', '#' + kind); tabs(); load(); };
        });
    }
    function spark(points) {
        var w = 300, h = 70, pad = 6; if (points.length < 2) return el('p', 'ladder-note', 'Play a few more games to see your rating curve.');
        var min = Math.min.apply(null, points), max = Math.max.apply(null, points); if (max === min) { max += 1; min -= 1; }
        var ns = 'http://www.w3.org/2000/svg'; var svg = doc.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h); svg.setAttribute('class', 'ladder-spark'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Rating over your last ' + points.length + ' games, from ' + points[0] + ' to ' + points[points.length - 1]);
        var d = points.map(function (v, i) { var x = pad + i * (w - 2 * pad) / (points.length - 1); var y = h - pad - (v - min) * (h - 2 * pad) / (max - min); return (i ? 'L' : 'M') + x.toFixed(1) + ' ' + y.toFixed(1); }).join(' ');
        var p = doc.createElementNS(ns, 'path'); p.setAttribute('d', d); p.setAttribute('fill', 'none'); p.setAttribute('stroke', 'var(--primary-red, #ff3e3e)'); p.setAttribute('stroke-width', '2.5'); p.setAttribute('stroke-linejoin', 'round'); svg.appendChild(p); return svg;
    }
    function statBox(n, l) { var d = el('div'); d.appendChild(el('b', '', String(n))); d.appendChild(el('span', '', l)); return d; }

    function renderMe(rec, rank, histKind) {
        me.textContent = '';
        if (!rec || !rec.games) {
            me.appendChild(el('p', 'ladder-note', kind === 'pvp' ? 'No ranked online games yet.' : 'No ranked games against the AI yet.'));
            var a = el('a', 'ladder-cta', 'Play a ranked game'); a.href = '../simulator/'; me.appendChild(a); return;
        }
        var t = E.tierOf(rec.rating); me.style.setProperty('--tier', t.color);
        var top = el('div', 'ladder-rating'); top.appendChild(el('strong', '', String(rec.rating))); top.appendChild(tierBadge(rec.rating)); if (rank) top.appendChild(el('span', 'ladder-note', 'Rank #' + rank)); me.appendChild(top);
        var pct = t.next ? Math.round((rec.rating - t.min) / (t.next.min - t.min) * 100) : 100; var bar = el('div', 'ladder-bar'); var i = el('i'); i.style.width = pct + '%'; bar.appendChild(i); me.appendChild(bar);
        if (t.next) me.appendChild(el('p', 'ladder-note', (t.next.min - rec.rating) + ' points to ' + t.next.name));
        var s = el('div', 'ladder-stats'); [[rec.games, 'Games'], [rec.wins, 'Wins'], [rec.losses, 'Losses'], [rec.peak, 'Peak']].forEach(function (x) { s.appendChild(statBox(x[0], x[1])); }); me.appendChild(s);
        var hist = E.LocalLadder.load(localStorage).history.filter(function (x) { return x.kind === histKind; });
        if (hist.length) {
            me.appendChild(spark([hist[0].before].concat(hist.map(function (x) { return x.after; }))));
            var ul = el('ul', 'ladder-history'); hist.slice(-12).reverse().forEach(function (x) {
                var li = el('li'); li.appendChild(el('span', '', (x.score === 1 ? 'Win' : x.score === 0 ? 'Loss' : 'Tie') + ' vs ' + (x.opp || x.ai || 'opponent') + (x.abandoned ? ' (left early)' : '')));
                li.appendChild(el('span', 'ladder-note', String(x.oppRating))); li.appendChild(el('span', 'd ' + (x.delta > 0 ? 'up' : x.delta < 0 ? 'down' : ''), (x.delta > 0 ? '+' : '') + x.delta)); ul.appendChild(li);
            }); me.appendChild(ul);
        }
    }
    function renderBoard(rows) {
        lb.textContent = '';
        if (!rows.length) { lb.appendChild(el('p', 'ladder-empty', 'Nobody is on this ladder yet. Be the first.')); return; }
        var table = el('table', 'ladder-table'); var cap = el('caption', 'sr-only', kind === 'pvp' ? 'Top online players' : 'Top players against the AI'); table.appendChild(cap);
        var thead = el('thead'); var hr = el('tr'); [['#', ''], ['Player', ''], ['Rank', ''], ['Rating', 'num'], ['W-L-T', 'num'], ['Win %', 'num']].forEach(function (c) { var th = el('th', c[1], c[0]); th.scope = 'col'; hr.appendChild(th); }); thead.appendChild(hr); table.appendChild(thead);
        var body = el('tbody'); rows.forEach(function (r, i) {
            var tr = el('tr', user && r.uid === user.uid ? 'is-me' : ''); tr.appendChild(el('td', 'ladder-rank', String(i + 1))); tr.appendChild(el('td', '', r.name || 'Trainer')); var td = el('td'); td.appendChild(tierBadge(r.rating)); tr.appendChild(td);
            tr.appendChild(el('td', 'num', String(r.rating))); tr.appendChild(el('td', 'num', (r.wins || 0) + '-' + (r.losses || 0) + '-' + (r.ties || 0))); tr.appendChild(el('td', 'num', r.games ? Math.round(((r.wins || 0) + 0.5 * (r.ties || 0)) / r.games * 100) + '%' : '\u2014')); body.appendChild(tr);
        }); table.appendChild(body); var wrap = el('div'); wrap.style.overflowX = 'auto'; wrap.appendChild(table); lb.appendChild(wrap);
        var note = el('p', 'ladder-note', kind === 'ai' ? 'The vs-AI ladder is played in your own browser, so it is for fun rather than a verified ranking.' : 'Showing the top ' + rows.length + '. Ratings update when both players confirm the result.'); note.style.marginTop = '.8rem'; lb.appendChild(note);
    }
    function notConfigured() {
        lb.textContent = ''; var n = el('div', 'acct-note'); n.appendChild(el('strong', '', 'The shared leaderboard is not switched on for this site yet.'));
        n.appendChild(el('p', '', 'The site owner can enable accounts, online play and leaderboards by following docs/online-setup.md. Your own vs-AI rating below is stored on this device.')); lb.appendChild(n);
    }
    function load() {
        var acct = A();
        if (kind === 'ai') renderMe(E.LocalLadder.load(localStorage).ai, null, 'ai');
        else if (!acct) { me.textContent = ''; me.appendChild(el('p', 'ladder-note', 'Online ranked play needs accounts, which are not switched on here yet.')); }
        if (!acct) { if (kind === 'pvp') notConfigured(); else notConfigured(); return; }
        lb.textContent = ''; lb.appendChild(el('p', 'ladder-note', 'Loading leaderboard\u2026'));
        if (kind === 'pvp') {
            acct.handle().then(function (h) { return h.db.ref('ranked/config/live').once('value'); }).then(function (s) {
                if (s.val() === true) seasonsNotice(); else loadBoard(acct);
            }, function () { loadBoard(acct); });
        } else loadBoard(acct);
    }
    function seasonsNotice() {
        if (kind !== 'pvp') return;
        [lb, me].forEach(function (box) { box.textContent = ''; var a = el('a', 'ladder-cta', 'Open Ranked Seasons'); a.href = '../ranked/'; box.appendChild(el('p', 'ladder-note', 'Online ranked play now uses Ranked Seasons.')); box.appendChild(a); });
    }
    function loadBoard(acct) {
        acct.init().then(function () { user = acct.state().user; return acct.leaderboard(kind, 50); }).then(function (rows) {
            renderBoard(rows);
            if (kind === 'pvp') {
                if (!user || user.anonymous) { me.textContent = ''; me.appendChild(el('p', 'ladder-note', 'Sign in with an account to play ranked online matches and get a rating.')); var b = el('button', 'ladder-cta', 'Sign in / Sign up'); b.type = 'button'; b.onclick = function () { window.PCGAccountUI.open({ tab: 'in' }); }; me.appendChild(b); return; }
                return acct.loadRating('pvp').then(function (rec) { return rec ? acct.rankOf('pvp', rec.rating).then(function (rk) { renderMe(rec, rk, 'pvp'); }) : renderMe(null); });
            }
            var rec = E.LocalLadder.load(localStorage).ai; if (user && !user.anonymous && rec.games) return acct.rankOf('ai', rec.rating).then(function (rk) { renderMe(rec, rk, 'ai'); });
        }).catch(function (e) {
            lb.textContent = ''; var p = el('p', 'sim-error', 'Could not load the leaderboard: ' + (acct.friendly ? acct.friendly(e) : e.message)); p.style.color = '#ff7a7a'; lb.appendChild(p);
        });
    }
    renderTiers(); tabs();
    var load0 = function () { load(); if (A()) window.PCGAccount.onChange(function (s) { if (s.status !== 'loading' && (s.user && s.user.uid) !== (user && user.uid)) { user = s.user; load(); } }); };
    if (window.PCGAccountUI) window.PCGAccountUI.core().then(load0, load0); else window.addEventListener('load', function () { if (window.PCGAccountUI) window.PCGAccountUI.core().then(load0, load0); else load0(); });
})();
