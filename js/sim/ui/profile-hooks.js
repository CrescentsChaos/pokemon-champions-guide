/**
 * Records every finished battle to the player's profile (see js/profile/recorder.js). Loaded after online-ui.js; only wraps existing methods.
 * Covers: ranked vs AI (finished or forfeited), practice vs AI/random bots, and online ranked / casual / private matches (including resign, timeout, disconnect).
 * Hot-seat games are not recorded. Nothing happens for visitors and guests.
 */
(function (root) {
    'use strict';
    var Sim = root.Sim; if (!Sim || !Sim.App || !root.PCGRecorder) return;
    var P = Sim.App.prototype; var started = typeof WeakMap === 'function' ? new WeakMap() : null;
    function wrap(name, make) { var orig = P[name]; P[name] = make(orig || function () {}); }
    function waitFor(fn, ms) { return new Promise(function (ok) { var t0 = Date.now(); (function poll() { if (fn() || Date.now() - t0 > ms) return ok(); setTimeout(poll, 250); })(); }); }
    function fmtOf(app) {
        var type = app.session && root.Sim.Team && root.Sim.Team.battleTypeOf(app.session.battle.rules);
        if (type === 'singles' || type === 'singles6') return type === 'singles' ? 'singles' : 'singles-6v6';
        return (app.formatId && /^[a-z0-9-]{1,30}$/.test(app.formatId) && ['champions-doubles', 'anything-goes'].indexOf(app.formatId) >= 0) ? app.formatId : (app.formatId ? 'custom' : 'champions-doubles'); }
    function mineName(app) { return (app.teamNames && app.teamNames[0]) || ''; }

    wrap('onStarted', function (orig) { return function () { if (started && this.session) started.set(this.session, Date.now()); return orig.apply(this, arguments); }; });
    wrap('afterAiRecord', function (orig) { return function (sum) { this._lastAiSum = sum; return orig.apply(this, arguments); }; });

    function recordLocal(app, s, ranked, forfeit) {
        var bt = s.battle; var result = forfeit ? 'loss' : bt.winner === 'tie' ? 'draw' : bt.winner === 0 ? 'win' : 'loss'; var sum = app._lastAiSum; app._lastAiSum = null;
        var opp = ranked ? { name: ranked.oppName, ai: ranked.aiKind, rating: ranked.oppRating } : { name: (bt.sides[1] && bt.sides[1].name) || 'Opponent', ai: app.aiKind || 'bot' };
        var rating = ranked && sum && sum.record ? { kind: 'ai', before: sum.record.rating - sum.delta, after: sum.record.rating } : null;
        var startedAt = (started && started.get(s)) || 0;
        root.PCGRecorder.record({ id: 'ai-' + String(app.seed || s.seed || '') + '-' + (startedAt || Date.now()).toString(36), session: s, side: 0, result: result, why: forfeit ? 'resign' : 'normal', forfeit: forfeit, startedAt: startedAt,
            mode: ranked ? 'ai-ranked' : 'practice', fmt: fmtOf(app), opp: opp, rating: rating, teamName: mineName(app) });
    }
    wrap('onMatchEnd', function (orig) { return function (s) {
        var ranked = this.ranked && this.ranked.kind === 'ai' && !this.ranked.settled ? Object.assign({}, this.ranked) : null;
        var out = orig.apply(this, arguments);
        try { if (s === this.session && s.mode !== 'hotseat' && s.mode !== 'online') recordLocal(this, s, ranked, false); } catch (e) { console.warn('[profile]', e); }
        return out;
    }; });
    wrap('guardLeave', function (orig) { return function () {
        var s = this.session; var live = s && !s.ended && (this.screen === 'battle' || this.screen === 'preview'); var ranked = this.ranked && this.ranked.kind === 'ai' && !this.ranked.settled && live ? Object.assign({}, this.ranked) : null;
        var out = orig.apply(this, arguments);
        try { if (ranked && out !== false) recordLocal(this, s, ranked, true); } catch (e) { console.warn('[profile]', e); }
        return out;
    }; });

    wrap('onOnlineResult', function (orig) { return function (r) {
        var o = this.online; var first = !!(o && o.match && !o.result); var m = o && o.match; var s = this.session; var app = this;
        var out = orig.apply(this, arguments);
        if (first && m && s && !r.disputed) {
            waitFor(function () { return !m.ranked || o.rating; }, 15000).then(function () {
                var sum = o.rating && !o.rating.already ? o.rating : null; var side = m.side;
                var startedAt = (m.meta && m.meta.created) || (started && started.get(s)) || Date.now();
                return root.PCGRecorder.record({ id: m.mid, session: s, side: side, result: r.tie ? 'draw' : r.win ? 'win' : 'loss', why: r.reason || 'normal', forfeit: !r.win && !r.tie && r.reason === 'resign', startedAt: startedAt,
                    mode: m.mode === 'ranked' ? 'ranked' : m.mode === 'private' ? 'private' : 'casual', fmt: (m.meta && m.meta.server) ? (m.meta.format === 'open' ? 'anything-goes' : m.meta.format === 'vgc' ? 'champions-doubles' : 'singles') : fmtOf(app),
                    opp: { name: m.oppName, uid: m.oppUid, rating: m.ratings ? m.ratings[1 - side] : null }, rating: sum ? { kind: sum.server ? 'rp' : 'pvp', before: sum.before, after: sum.after } : null, teamName: (o.team && o.team.name) || mineName(app) });
            }).catch(function (e) { console.warn('[profile]', e); });
        }
        return out;
    }; });

    // ---- a challenge link (?challenge=<uid>): once the private room exists, its code is delivered to that friend
    wrap('paintLobby', function (orig) { return function (host) {
        var out = orig.apply(this, arguments); var pc = this.pendingChallenge; var o = this.online;
        if (pc && !pc.sent && o && o.state === 'room' && o.info && o.info.code && root.PCGProfileRuntime) {
            pc.sent = true; var self = this;
            root.PCGProfileRuntime.get().then(function (rt) {
                if (!rt) throw new Error('Sign in with an account to challenge a friend.');
                return rt.social.sendChallenge(pc.uid, o.info.code, '', !!o.info.tera).then(function () { if (root.PCGAccountUI) root.PCGAccountUI.toast('Challenge sent. Waiting for your friend to accept.'); self.say('Challenge sent.'); });
            }).catch(function (e) { pc.sent = false; if (root.PCGAccountUI) root.PCGAccountUI.toast('Could not send the challenge: ' + e.message, true); });
        }
        return out;
    }; });
    wrap('teardownOnline', function (orig) { return function () {
        var o = this.online; var m = o && o.match;
        if (m && root.PCGProfileRuntime) root.PCGProfileRuntime.get().then(function (rt) { if (rt && m.mid) rt.social.endLive(m.mid).catch(function () { /* ignore */ }); });
        return orig.apply(this, arguments);
    }; });

    // ---- spectating: when the player allows it, the match is listed as live (both players must opt in before anyone else can read it)
    wrap('enterMatch', function (orig) { return function (mid) {
        var p = orig.apply(this, arguments); var self = this; var o = this.online;
        return Promise.resolve(p).then(function (x) {
            var m = o && o.match; if (!m || !root.PCGProfileRuntime) return x;
            root.PCGProfileRuntime.get().then(function (rt) {
                if (!rt || !rt.trainer || !rt.trainer.vis || !rt.trainer.vis.spectate || m.finished) return;
                return rt.social.setSpectate(m.mid, true).then(function () {
                    if (m.side === 0) return rt.social.publishLive(m.mid, { mode: m.mode, n0: m.names[0], n1: m.names[1], r0: m.ratings[0], r1: m.ratings[1], p0: m.meta.players[0], p1: m.meta.players[1] });
                });
            }).catch(function () { /* spectating is optional */ });
            return x;
        });
    }; });
})(window);
