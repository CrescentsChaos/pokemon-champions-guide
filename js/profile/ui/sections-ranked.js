/** Ranked seasons on the profile: a panel on the Overview and rank decoration on the trainer card. Load after sections-overview.js. */
(function (root) {
    'use strict';
    var U = root.PCGPUI, h = U && U.h, App = root.PCGProfileApp, CFG = root.PCGRankedConfig, Core = root.PCGRankedCore, Em = root.PCGEmblems;
    if (!App || !CFG || !root.PCGRanked) return;
    var overview = App.sections.overview; if (!overview) return;

    function row(format, d, self) {
        var p = d.player, name = CFG.formats[format].name;
        if (!p) return null;
        var idx = p.placed ? Core.rankIndex(p.rp) : -1, r = p.placed ? Core.rankOf(p.rp) : null, pos = d.position;
        var last = d.history.slice(-5).map(function (x) { return (x.delta > 0 ? '+' : '') + x.delta; }).join(' ');
        var s = p.season;
        return h('div', { class: 'rk-strip' }, [Em.svg(idx, 56), h('div', {}, [
            h('strong', { text: name + ': ' + (r ? r.name + ' \u00b7 ' + p.rp + ' RP' : 'Provisional, placement ' + p.pm + '/' + CFG.placement.matches) }),
            r ? h('div', { class: 'rk-bar', role: 'progressbar', 'aria-label': r.next ? 'Progress to ' + r.next.name : 'Highest rank', 'aria-valuenow': Math.round(r.progress * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: 'width:' + r.progress * 100 + '%;background:' + r.color })) : null,
            h('small', { text: [p.placed ? 'Peak ' + p.peakRp + ' (' + CFG.ranks[Math.max(0, p.best)].name + ')' : null, pos ? '#' + pos.position + ' global, ' + pos.percentile + ' percentile' : null, pos && pos.regionPosition ? '#' + pos.regionPosition + ' regional' : null,
                self && s ? 'Season ' + s.w + '-' + s.l + '-' + s.d : null, self && last ? 'Recent ' + last : null].filter(Boolean).join(' \u00b7 ') })])]);
    }
    /** Swaps the trainer card's Elo pod for the player's strongest ranked format (same layout classes as profile.css). */
    function heroPod(head, formats, all) {
        var main = head.querySelector('.pf-hero-main'), side = head.querySelector('.pf-hero-side'), old = head.querySelector('.pf-hero-rank');
        var best = null;
        all.forEach(function (d, i) { if (d.player && d.player.placed && (!best || d.player.rp > best.p.rp)) best = { p: d.player, format: formats[i] }; });
        if (old) old.remove();
        if (!best) { if (side && !side.children.length) side.remove(); return; }
        if (!side) { side = h('div', { class: 'pf-hero-side' }); main.appendChild(side); }
        var r = Core.rankOf(best.p.rp), pct = Math.round(r.progress * 100);
        side.appendChild(h('div', { class: 'pf-hero-rank', style: '--tier:' + r.color + ';--next:' + (r.next ? r.next.color : r.color) }, [
            h('div', { class: 'pf-rank-top' }, [Em.svg(r.index, 62), h('div', {}, [h('strong', { class: 'pf-rating', text: String(best.p.rp) }), h('small', { text: 'RP \u00b7 ' + CFG.formats[best.format].name })])]),
            h('div', { class: 'pf-rank-bar', role: 'progressbar', 'aria-label': r.next ? 'Progress toward ' + r.next.name : 'Highest rank', 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-valuenow': pct }, h('i', { style: 'width:' + pct + '%' })),
            h('div', { class: 'pf-rank-foot' }, [h('span', { text: r.name }), h('span', { text: r.next ? r.toNext + ' to ' + r.next.name : 'Top rank' })])]));
    }
    App.sections.overview = function (body, ctx) {
        var args = arguments, out = overview.apply(this, args);
        Promise.resolve(out).then(function (node) {
            if (!node) return;
            return root.PCGRanked.live().then(function (on) {
                if (!on) return;
                return root.PCGRanked.api().then(function (api) {
                    var formats = Object.keys(CFG.formats);
                    return Promise.all(formats.map(function (f) { return api.player(f, ctx.uid, ctx.self); })).then(function (all) {
                        var rows = all.map(function (d, i) { return row(formats[i], d, ctx.self); }).filter(Boolean);
                        var best = all.reduce(function (m, d) { return d.player && d.player.best > m ? d.player.best : m; }, -1);
                        var head = node.querySelector('.pf-hero');
                        if (head && best >= 5) head.classList.add('rk-deco-' + CFG.ranks[best].id);
                        // the trainer card shows ranked RP in place of the old Elo pod, and monthly-season panels are replaced
                        if (head) heroPod(head, formats, all);
                        Array.prototype.forEach.call(node.querySelectorAll('.pf-card'), function (c) { var t = c.querySelector('h3'); if (t && /^(Competitive overview|Active season)$/.test(t.textContent)) c.remove(); });
                        var card = U.card('Ranked seasons', rows.length ? h('div', { class: 'rk-box' }, rows) : h('p', { class: 'pf-muted', text: 'No ranked season games yet.' }), { actions: h('a', { class: 'pf-link', href: '../ranked/' }, 'Ranked dashboard') });
                        if (head && head.parentNode) head.parentNode.insertBefore(card, head.nextSibling); else node.appendChild(card);
                    });
                });
            });
        }).catch(function (e) { console.warn('[ranked]', e); });
        return out;
    };
})(window);
