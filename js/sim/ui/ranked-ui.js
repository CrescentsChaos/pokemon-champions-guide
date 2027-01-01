/**
 * Server-run ranked play inside the simulator. Loaded after online-ui.js and only wraps its methods, so with the ranked
 * server switched off (or not set up) the old online screens behave exactly as before.
 */
(function (root) {
    'use strict';
    var Sim = root.Sim; if (!Sim || !Sim.App || !root.PCGRanked) return;
    var P = Sim.App.prototype, Online = root.PCGOnline, CFG = root.PCGRankedConfig, Core = root.PCGRankedCore, Em = root.PCGEmblems;
    function wrap(name, make) { P[name] = make(P[name]); }

    function load(app) {
        if (app._rankedLoad || !(root.PCGAccount || root.PCGAccountUI)) return;
        app._rankedLoad = root.PCGRanked.live().then(function (on) {
            app.rankedLive = on; if (!on) return null;
            return refresh(app);
        }).then(function () { if (app.screen === 'setup' && app.playMode === 'online') app.render(); }).catch(function (e) { console.warn('[ranked]', e); app._rankedLoad = null; });
    }
    function refresh(app) {
        if (!root.PCGAccount) return Promise.resolve();
        var st = root.PCGAccount.state(); if (st.status !== 'in' || st.user.anonymous) { app._rankedMe = null; return Promise.resolve(); }
        var format = app.rankedFormat || 'vgc';
        return root.PCGRanked.api().then(function (api) { return api.player(format, st.user.uid, true); }).then(function (d) { app._rankedMe = d.player || null; app._rankedMeFormat = format; });
    }

    wrap('viewOnlineSetup', function (orig) { return function () {
        load(this);
        var node = orig.apply(this, arguments);
        if (!this.rankedLive || (this.onlineKind || 'ranked') !== 'ranked') return node;
        var self = this, h = this.h.bind(this); var format = this.rankedFormat || 'vgc';
        var sel = h('select', { class: 'sim-input', 'aria-label': 'Ranked format' }, Object.keys(CFG.formats).map(function (f) { return h('option', { value: f, text: CFG.formats[f].name }); }));
        sel.value = format; sel.addEventListener('change', function () { self.rankedFormat = sel.value; self._rankedMe = null; refresh(self).then(function () { self.render(); }); });
        var p = this._rankedMeFormat === format ? this._rankedMe : null;
        var idx = p && p.placed ? Core.rankIndex(p.rp) : -1;
        var strip = h('div', { class: 'rk-strip' }, [Em.svg(idx, 44), h('div', {}, [
            h('strong', { text: idx >= 0 ? CFG.ranks[idx].name + ' \u00b7 ' + p.rp + ' RP' : 'Placement matches: ' + ((p && p.pm) || 0) + ' of ' + CFG.placement.matches }),
            h('small', { text: idx >= 0 ? (p.streak >= 3 ? p.streak + ' wins in a row' : p.w + 'W \u00b7 ' + p.l + 'L \u00b7 ' + p.d + 'D') : 'Your rank is revealed after placement.' })]),
            h('a', { class: 'rk-link', href: '../ranked/#' + format }, 'Ranked dashboard')]);
        var old = node.querySelector('.pm-rating'); if (old) old.remove(); // the old client-side Elo strip
        var opts = node.querySelector('.pm-opts');
        var box = h('div', { class: 'rk-box' }, [h('label', { class: 'sim-field' }, ['Format ', sel]), strip]);
        if (opts && opts.parentNode) opts.parentNode.insertBefore(box, opts.nextSibling); else node.appendChild(box);
        return node;
    }; });

    wrap('startOnline', function (orig) { return function (kind) {
        var self = this, args = arguments;
        if (kind !== 'ranked' || !this.rankedLive) {
            if (kind === 'ranked' && root.PCGRanked && this.rankedLive === undefined) return root.PCGRanked.live().then(function (on) { self.rankedLive = on; return on ? self.startOnline(kind) : orig.apply(self, args); });
            return orig.apply(this, args);
        }
        var format = this.rankedFormat || 'vgc', F = CFG.formats[format];
        this.errors = []; this.formatId = F.teamPreset; this.formatConfig = this.presetFormat(F.teamPreset);
        var mine = this.teamFor(0);
        var check = mine.slots ? root.Sim.Team.validateTeam(this.data, mine.slots, F.rules) : mine.validation;
        if (!check.ok) { check.errors.slice(0, 8).forEach(function (e) { self.errors.push('Your team: ' + e); }); this.say('Your team is not legal for this format.'); this.render(); return; }
        var UI = root.PCGAccountUI, A = root.PCGAccount;
        return UI.ensure({ member: true, message: 'Ranked matches need an account.' }).then(function (user) {
            if (!user) return; return A.handle().then(function (hd) {
                var name = A.state().user.name;
                var lobby = new Online.Lobby({ db: hd.db, uid: user.uid, name: name, serverTs: hd.serverTs });
                self.teardownOnline();
                self.online = { lobby: lobby, kind: 'ranked', state: 'connecting', info: {}, name: name, uid: user.uid, hd: hd, team: { name: self.teamLabel(0), slots: mine.slots, trainer: self.trainerFor(0) } };
                self.screen = 'lobby'; self.render();
                var here = function () { return self.online && self.online.lobby === lobby; };
                lobby.on('status', function (s) { if (here()) { self.online.state = s.state; self.online.info = s; self.updateLobby(); } });
                lobby.on('error', function (e) { if (here()) { self.online.error = A.friendly(e); self.updateLobby(); } });
                lobby.on('server', function (ok) { if (here()) { self.online.serverDown = !ok; self.updateLobby(); } });
                lobby.on('matched', function (x) { if (here()) self.enterMatch(x.mid); });
                return lobby.findActive().then(function (act) {
                    if (act) { self._active = act; self.online.state = 'resume'; self.render(); return; }
                    return lobby.queueRanked(format, CFG.queue.heartbeatSeconds * 1000);
                });
            });
        }).catch(function (e) { if (self.online) { self.online.error = (e && e.message) || 'Could not join the ranked queue.'; self.updateLobby(); } });
    }; });

    wrap('paintLobby', function (orig) { return function (host) {
        var o = this.online;
        if (!(o && o.state === 'searching' && o.info && o.info.ranked && !o.error)) return orig.apply(this, arguments);
        var h = this.h.bind(this), w = Math.floor(o.info.waited || 0); host.textContent = '';
        host.appendChild(h('p', { class: 'lobby-big' }, [h('span', { class: 'lobby-spin', 'aria-hidden': 'true' }), ' Searching for a ranked opponent\u2026']));
        host.appendChild(h('p', { class: 'sim-muted', text: 'Waiting ' + Math.floor(w / 60) + ':' + String(w % 60).padStart(2, '0') + '. The server widens the rating range the longer you wait.' }));
        if (o.serverDown) host.appendChild(h('p', { class: 'sim-error', role: 'alert', text: 'The ranked server is not responding, so no match can be made right now. You stay in the queue; casual matches and private rooms still work.' }));
    }; });

    wrap('onOnlineResult', function (orig) { return function (r) {
        var self = this, o = this.online, m = o && o.match, first = !!(m && !o.result);
        var out = orig.apply(this, arguments);
        if (first && m.meta && m.meta.server) {
            root.PCGRanked.api().then(function (api) {
                api.watchResult(m.mid, function (res) {
                    var side = res.sides && res.sides[o.uid];
                    o.verdict = res;
                    o.rating = side ? Object.assign({ server: true, format: res.format, reason: res.reason }, side) : { server: true, voided: true, reason: res.reason };
                    if (self.online === o) self.refreshRatingCard();
                });
            }).catch(function (e) { console.warn('[ranked]', e); });
        }
        return out;
    }; });

    wrap('ratingCard', function (orig) { return function (sum, pending) {
        var o = this.online, server = !!(o && o.match && o.match.meta && o.match.meta.server);
        if (!(sum && sum.server)) return orig.call(this, sum, server ? 'The server is checking the match\u2026' : pending);
        return root.PCGRankedCard(this.h.bind(this), sum);
    }; });

    /** Match result summary: verdict, RP change, progress, promotion / demotion. */
    root.PCGRankedCard = function (h, s) {
        if (s.voided) return h('div', { class: 'rk-result', role: 'status' }, [h('strong', { text: 'No contest' }), h('small', { text: 'No RP changed (' + s.reason + ').' })]);
        var placed = s.placed, idx = placed ? s.rankAfter : -1, r = placed ? Core.rankOf(s.after) : null;
        var word = s.score === 1 ? 'Victory' : s.score === 0 ? 'Defeat' : 'Draw';
        var banner = s.placedNow ? 'Placement complete: ' + CFG.ranks[s.rankAfter].name : s.promoted ? 'Promoted to ' + CFG.ranks[s.rankAfter].name + '!' : s.demoted ? 'Demoted to ' + CFG.ranks[s.rankAfter].name : '';
        var notes = [];
        if (s.bonus) notes.push('includes +' + s.bonus + ' streak bonus');
        if (s.factor === 0) notes.push('unrated: too many games against this opponent today');
        else if (s.factor < 1) notes.push('reduced: repeat opponent');
        if (s.reason && s.reason !== 'normal') notes.push('decided by ' + s.reason);
        return h('div', { class: 'rk-result' + (s.promoted || s.placedNow ? ' rk-promo rk-tier-' + CFG.ranks[idx].id : s.demoted ? ' rk-demo' : ''), 'aria-live': 'polite' }, [
            banner ? h('div', { class: 'rk-banner', text: banner }) : null,
            Em.svg(idx, banner ? 96 : 56),
            h('strong', { text: word + '  ' + (s.delta >= 0 ? '+' : '\u2212') + Math.abs(s.delta) + ' RP' }),
            h('span', { text: placed ? r.name + ' \u00b7 ' + s.after + ' RP' : 'Provisional \u00b7 placement ' + s.pm + ' of ' + CFG.placement.matches }),
            placed ? h('div', { class: 'rk-bar', role: 'progressbar', 'aria-valuenow': Math.round(r.progress * 100), 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { style: 'width:' + Math.round(r.progress * 100) + '%;background:' + r.color })) : null,
            notes.length ? h('small', { text: notes.join(' \u00b7 ') }) : null]);
    };
})(window);
