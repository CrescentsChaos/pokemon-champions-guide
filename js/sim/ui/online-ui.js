/**
 * Ranked ladder (vs AI) and online play screens for the simulator. Adds methods to Sim.App (loaded after app.js);
 * app.js calls them through small optional hooks, so the simulator still works if this file or the account scripts are missing.
 *
 *   playMode 'practice'  the original setup screen
 *   playMode 'ranked'    ranked game against an AI: opponent brings a random Pro Team, Elo vs the AI's fixed rating
 *   playMode 'online'    ranked / casual quick match, or a private room, against another person (js/online/net.js)
 */
(function (root) {
    'use strict';
    var Sim = root.Sim; if (!Sim || !Sim.App) return;
    var App = Sim.App; var VM = Sim.ViewModel; var P = App.prototype;
    var Elo = root.PCGElo; var Online = root.PCGOnline;
    if (!Elo) return;
    var LS = function () { try { return root.localStorage; } catch (e) { return null; } };
    var AI_ORDER = ['hybrid', 'fast', 'heuristic', 'random'];
    var fmtTime = function (s) { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
    var REASONS = {
        normal: '', resign: 'The other player resigned.', 'opponent-resigned': 'The other player resigned.', timeout: 'Decided on time.', 'timeout-loss': 'You ran out of time.',
        disconnect: 'The other player left the match.', 'illegal-move': 'The other player sent an invalid move.', 'illegal-team': 'The other player\u2019s team was not legal.',
        disputed: 'The two browsers disagreed about the result, so nothing was counted.'
    };

    // ------------------------------------------------------------------ mode tabs
    P.viewModeTabs = function () {
        var self = this, h = this.h.bind(this); var cur = this.playMode || 'practice';
        var tabs = [['practice', 'Practice'], ['ranked', 'Ranked vs AI'], ['online', 'Online']];
        return h('div', { class: 'pm-tabs', role: 'tablist', 'aria-label': 'Play mode' }, tabs.map(function (t) {
            return h('button', { type: 'button', role: 'tab', class: 'pm-tab' + (cur === t[0] ? ' on' : ''), 'aria-selected': cur === t[0] ? 'true' : 'false', on: { click: function () { self.setPlayMode(t[0]); } } }, t[1]);
        }));
    };
    P.setPlayMode = function (m) {
        this.playMode = m; this.errors = [];
        try { var ls = LS(); if (ls) ls.setItem('sim_play_mode', m); } catch (e) { /* ignore */ }
        if (m === 'online') this.refreshOnlineInfo();
        this.render();
    };
    P.viewPlayMode = function () {
        var h = this.h.bind(this); var m = this.playMode;
        var errs = this.errors.length ? h('div', { class: 'sim-errors', role: 'alert' }, [h('strong', { text: 'Fix these first:' }), h('ul', {}, this.errors.map(function (e) { return h('li', { text: e }); }))]) : null;
        var body = m === 'ranked' ? this.viewRankedSetup() : this.viewOnlineSetup();
        return h('div', { class: 'sim-screen' }, [h('section', { class: 'sim-card sim-setup-card pm-card' }, [h('h2', { text: 'Battle setup' }), this.viewModeTabs(), body, errs])]);
    };
    P.localRecord = function (kind) { var st = Elo.LocalLadder.load(LS()); return st[kind] || Elo.newRecord(); };
    P.ratingStrip = function (kind, rec, label) {
        var h = this.h.bind(this); var t = Elo.tierOf(rec.rating);
        return h('div', { class: 'pm-rating', style: '--tier:' + t.color }, [
            h('div', { class: 'pm-rating-main' }, [h('span', { class: 'pm-rating-label', text: label }), h('strong', { text: String(rec.rating) }), h('span', { class: 'acct-tier', style: '--tier:' + t.color, text: t.name })]),
            h('div', { class: 'pm-rating-sub', text: rec.games ? rec.wins + 'W \u00b7 ' + rec.losses + 'L \u00b7 ' + rec.ties + 'T \u00b7 peak ' + rec.peak : 'No ranked games yet. Everyone starts at ' + Elo.START + '.' })]);
    };

    // ------------------------------------------------------------------ ranked vs AI
    P.viewRankedSetup = function () {
        var self = this, h = this.h.bind(this); var rec = this.localRecord('ai');
        var choices = this.aiChoices().filter(function (c) { return Elo.AI_RATINGS[c.id] != null; }).sort(function (a, b) { return AI_ORDER.indexOf(a.id) - AI_ORDER.indexOf(b.id); });
        if (!choices.some(function (c) { return c.id === self.rankedAiKind; })) this.rankedAiKind = (choices.find(function (c) { return c.id === 'heuristic'; }) || choices[0] || {}).id || 'heuristic';
        var sel = h('select', { class: 'sim-input', 'aria-label': 'Ranked opponent' }, choices.map(function (c) { return h('option', { value: c.id, text: c.name + ' \u00b7 ' + Elo.AI_RATINGS[c.id] }); }));
        sel.value = this.rankedAiKind; sel.addEventListener('change', function () { self.rankedAiKind = sel.value; self.render(); });
        var opp = Elo.AI_RATINGS[this.rankedAiKind]; var win = Elo.winChanceText(rec.rating, opp);
        var step = Elo.applyResult(rec, opp, 1).delta, lose = Elo.applyResult(rec, opp, 0).delta;
        var acct = root.PCGAccount && root.PCGAccount.configured() ? h('p', { class: 'sim-muted', text: 'Sign in (top right) to keep this rating across devices and appear on the vs-AI leaderboard.' }) : null;
        return h('div', { class: 'pm-body' }, [
            this.ratingStrip('ai', rec, 'Your rating vs AI'),
            h('p', { class: 'sim-muted', text: 'The AI brings a random Pro Team and you bring yours. Win to climb, lose to drop. Terastallization is off, the seed is random, and leaving a game early counts as a loss. Hints from the Live Coach are disabled.' }),
            h('div', { class: 'sim-rules' }, [h('label', { class: 'sim-field' }, ['Opponent ', sel]),
                h('div', { class: 'pm-odds' }, [h('span', { text: 'Win chance ' + win }), h('span', { class: 'up', text: 'Win ' + (step >= 0 ? '+' : '') + step }), h('span', { class: 'down', text: 'Loss ' + lose })])]),
            acct,
            h('div', { class: 'sim-actions sim-setup-cta sim-setup-cta-top' }, [this.btn('Start ranked game', function () { self.startRankedAi(); }, { class: 'sim-btn primary', 'data-autofocus': '1' }),
                this.btn('Leaderboard', function () { root.location.href = '../ladder/'; })]),
            h('div', { class: 'sim-chosen-box pm-one' }, [h('div', { class: 'sim-chosen-lbl', text: 'Your team' }), h('div', { class: 'sim-summary-host', 'data-chosen-host': '0' }, [this.teamSummary(0)])]),
            h('div', { class: 'sim-grid2 pm-one' }, [this.viewPicker(0)])]);
    };
    /** Ranked and online games always use the standard Champions Doubles rules, whatever format the practice setup has selected. */
    P.standardFormat = function (battle) {
        if (battle && this.setBattleType) this.setBattleType(battle);
        if (this.formatId !== 'champions-doubles' && this.presetFormat) { this.formatId = 'champions-doubles'; this.formatConfig = this.presetFormat('champions-doubles'); }
    };
    P.startRankedAi = function () {
        var kind = this.rankedAiKind; var oppRating = Elo.AI_RATINGS[kind]; if (oppRating == null) return;
        this.errors = []; this.standardFormat('doubles'); // the vs-AI rating is Doubles only
        var mine = this.teamFor(0);
        if (!mine.validation.ok) { mine.validation.errors.slice(0, 8).forEach(function (e) { this.errors.push('Your team: ' + e); }, this); this.say('Your team is not legal yet.'); this.render(); return; }
        var legal = this.best.map(function (b, k) { return b.validation.ok ? k : -1; }).filter(function (k) { return k >= 0; });
        if (!legal.length) { this.errors.push('No legal Pro Teams are available for the AI to use.'); this.render(); return; }
        var pick = legal[Math.floor(Math.random() * legal.length)];
        this.sel[1].mode = 'best'; this.sel[1].best = pick; this.sel[1].drawSeed = VM.randomSeed();
        this.mode = 'ai'; this.aiKind = kind; this.tera = false; this.seed = VM.randomSeed();
        this.ranked = { kind: 'ai', aiKind: kind, oppRating: oppRating, oppName: Elo.AI_NAMES[kind] || kind, settled: false }; this.ratingResult = null;
        this.start();
        if (this.errors.length) { this.ranked = null; this.render(); }
    };
    /** start() calls this once the session exists: a ranked game that is closed mid-way is scored as a loss on the next visit. */
    P.onStarted = function () {
        if (this.ranked && this.ranked.kind === 'ai') Elo.LocalLadder.markPending(LS(), { oppRating: this.ranked.oppRating, ai: this.ranked.aiKind, oppName: this.ranked.oppName });
    };
    P.checkPending = function () {
        var p = Elo.LocalLadder.takePending(LS()); if (!p) return;
        var sum = Elo.LocalLadder.record(LS(), 'ai', p.oppRating, 0, { ai: p.ai, opp: p.oppName || null, abandoned: true });
        this.afterAiRecord(sum);
        this.say('A ranked game against ' + (p.oppName || 'the AI') + ' was left unfinished and counted as a loss (' + sum.delta + ').');
        this.errors = ['Your unfinished ranked game against ' + (p.oppName || 'the AI') + ' was counted as a loss (' + sum.delta + ' rating).'];
        this.render();
    };
    P.afterAiRecord = function (sum) {
        if (root.PCGAccount && root.PCGAccount.configured() && root.localStorage && root.localStorage.getItem('pcg_acct_hint') && root.PCGAccount.publishAi) root.PCGAccount.publishAi(sum.record);
    };

    // ------------------------------------------------------------------ result hooks (both modes)
    P.onMatchEnd = function (s) {
        if (this.ranked && this.ranked.kind === 'ai' && !this.ranked.settled && s === this.session) {
            this.ranked.settled = true; var w = s.battle.winner;
            var score = w === 'tie' ? 0.5 : (w === 0 ? 1 : 0);
            var sum = Elo.LocalLadder.record(LS(), 'ai', this.ranked.oppRating, score, { ai: this.ranked.aiKind, opp: this.ranked.oppName, turns: s.battle.turn });
            Elo.LocalLadder.clearPending(LS()); this.ratingResult = sum; this.afterAiRecord(sum);
        }
    };
    P.guardLeave = function () {
        var s = this.session; var live = s && !s.ended && (this.screen === 'battle' || this.screen === 'preview');
        if (this.ranked && this.ranked.kind === 'ai' && !this.ranked.settled && live) {
            if (!root.confirm('Leave this ranked game? It will count as a loss.')) return false;
            this.ranked.settled = true; var sum = Elo.LocalLadder.record(LS(), 'ai', this.ranked.oppRating, 0, { ai: this.ranked.aiKind, opp: this.ranked.oppName, forfeit: true });
            Elo.LocalLadder.clearPending(LS()); this.afterAiRecord(sum); this.say('Forfeited. ' + sum.delta + ' rating.');
        }
        if (this.online && this.online.match && !this.online.match.finished && (live || this.screen === 'lobby')) {
            var ranked = this.online.match.ranked;
            if (!root.confirm(ranked ? 'Resign this ranked match? It counts as a loss.' : 'Leave this match? Your opponent wins.')) return false;
            this.online.match.resign().catch(function () { /* the other side times out instead */ });
        }
        this.teardownOnline(); if (this.ranked && this.screen !== 'result') this.ranked = null;
        if (this.screen === 'result') this.ranked = null;
        return true;
    };

    P.ratingCard = function (sum, pending) {
        var h = this.h.bind(this);
        if (!sum) return h('div', { class: 'rc rc-wait' }, h('span', { text: pending || 'Updating your rating\u2026' }));
        if (sum.already) return h('div', { class: 'rc rc-wait' }, h('span', { text: 'This match was already counted.' }));
        var up = sum.delta > 0, same = sum.delta === 0; var t = sum.tier, tb = sum.tierBefore;
        var promo = t.name !== tb.name ? (sum.after > sum.before ? 'Promoted to ' + t.name + '!' : 'Moved down to ' + t.name) : null;
        var pctNext = t.next ? Math.max(0, Math.min(100, Math.round((sum.after - t.min) / (t.next.min - t.min) * 100))) : 100;
        return h('div', { class: 'rc ' + (same ? 'rc-flat' : up ? 'rc-up' : 'rc-down'), style: '--tier:' + t.color, 'aria-live': 'polite' }, [
            h('div', { class: 'rc-top' }, [h('span', { class: 'rc-kind', text: sum.kind === 'pvp' ? 'Online ladder' : 'Ladder vs AI' }), h('span', { class: 'acct-tier', style: '--tier:' + t.color, text: t.name })]),
            h('div', { class: 'rc-main' }, [h('strong', { class: 'rc-num', text: String(sum.after) }), h('span', { class: 'rc-delta', text: (same ? '\u00b1' : up ? '+' : '\u2212') + Math.abs(sum.delta) })]),
            h('div', { class: 'rc-bar', role: 'img', 'aria-label': t.next ? pctNext + ' percent of the way to ' + t.next.name : 'Top tier' }, h('i', { style: 'width:' + pctNext + '%' })),
            h('div', { class: 'rc-sub', text: (t.next ? (t.next.min - sum.after) + ' to ' + t.next.name + ' \u00b7 ' : '') + 'you were ' + Math.round(sum.expected * 100) + '% to win against ' + (sum.oppName || 'this opponent') + ' (' + sum.oppRating + ')' }),
            promo ? h('div', { class: 'rc-promo', text: promo }) : null]);
    };
    P.viewMatchExtras = function (b, own) {
        var h = this.h.bind(this); var host = h('div', { class: 'rc-host' });
        if (this.ranked && this.ranked.kind === 'ai') { host.appendChild(this.ratingCard(this.ratingResult)); return host; }
        if (this.online && this.online.match) {
            var m = this.online.match; var bits = [];
            var why = m.finished && REASONS[m.finished.reason]; if (why) bits.push(h('p', { class: 'on-why', text: why }));
            if (m.finished && m.finished.unconfirmed) bits.push(h('p', { class: 'sim-muted', text: 'Your opponent left before confirming; the result is counted from your battle.' }));
            if (m.ranked) { this._ratingHost = host; bits.push(this.ratingCard(this.online.rating, m.finished ? (m.finished.disputed ? 'No rating change.' : 'Updating your rating\u2026') : 'Confirming the result with your opponent\u2026')); }
            else bits.push(h('p', { class: 'sim-muted', text: m.mode === 'private' ? 'Private room: no rating change.' : 'Casual match: no rating change.' }));
            bits.forEach(function (x) { host.appendChild(x); }); return host;
        }
        return null;
    };
    P.refreshRatingCard = function () { var host = this._ratingHost; if (host && host.isConnected) { host.textContent = ''; var m = this.online && this.online.match; host.appendChild(this.ratingCard(this.online.rating, m && m.finished && m.finished.disputed ? 'No rating change.' : null)); } };
    P.resultActions = function (actions) {
        var self = this, h = this.h.bind(this); var s = this.session;
        if (this.ranked && this.ranked.kind === 'ai') {
            return h('div', { class: 'sim-actions' }, [this.btn('Play another ranked game', function () { self.startRankedAi(); }, { class: 'sim-btn primary' }),
                this.btn('Watch replay', function () { self.loadReplay(JSON.stringify(s.exportReplay())); }), this.btn('Export replay', function () { self.download('battle-replay.json', JSON.stringify(s.exportReplay()), 'application/json'); }),
                this.btn('Leaderboard', function () { root.location.href = '../ladder/'; }), this.btn('Back to setup', function () { self.go('setup'); })]);
        }
        if (this.online && this.online.match) {
            var kind = this.online.kind;
            var again = (kind === 'ranked' || kind === 'casual') ? this.btn('Find another match', function () { self.go('setup'); self.setPlayMode('online'); self.onlineKind = kind; self.startOnline(kind); }, { class: 'sim-btn primary' }) : this.btn('Back to the lobby', function () { self.go('setup'); self.setPlayMode('online'); }, { class: 'sim-btn primary' });
            var list = [again];
            if (s.ended) { list.push(this.btn('Watch replay', function () { self.loadReplay(JSON.stringify(s.exportReplay())); })); list.push(this.btn('Export replay', function () { self.download('battle-replay.json', JSON.stringify(s.exportReplay()), 'application/json'); })); }
            list.push(this.btn('Leaderboard', function () { root.location.href = '../ladder/'; })); list.push(this.btn('Back to setup', function () { self.go('setup'); }));
            return h('div', { class: 'sim-actions' }, list);
        }
        return actions;
    };

    // ------------------------------------------------------------------ online: setup panel
    P.refreshOnlineInfo = function () {
        var self = this; var UI = root.PCGAccountUI;
        if (UI && UI.core && !root.PCGAccount) { UI.core().then(function () { if (root.PCGAccount) self.refreshOnlineInfo(); }, function () { /* offline */ }); return; }
        if (!UI || !root.PCGAccount || !root.PCGAccount.configured()) return;
        var hint = null; try { hint = root.localStorage.getItem('pcg_acct_hint'); } catch (e) { /* ignore */ }
        if (!hint) return;
        root.PCGAccount.init().then(function () {
            var st = root.PCGAccount.state(); if (st.status !== 'in') return;
            var tasks = [];
            if (!st.user.anonymous) tasks.push(root.PCGAccount.loadRating('pvp').then(function (r) { self._pvpRec = r || null; }));
            if (Online) tasks.push(self.withLobby().then(function (lob) { return lob.findActive(); }).then(function (a) { self._active = a; }));
            return Promise.all(tasks).then(function () {
                if (self.screen !== 'setup' || self.playMode !== 'online') return;
                self.render();
                var live = null; try { live = root.localStorage.getItem('pcg_online_live'); } catch (e) { /* ignore */ }
                if (live && self._active && self._active.mid === live && !self.online) self.resumeOnline();
                else if (live && !self._active) { try { root.localStorage.removeItem('pcg_online_live'); } catch (e) { /* ignore */ } }
            });
        }).catch(function () { /* offline: the panel still works for casual/private */ });
    };
    P.withLobby = function () {
        var A = root.PCGAccount; return A.handle().then(function (hd) {
            var u = A.state().user; return new Online.Lobby({ db: hd.db, uid: u.uid, name: u.name, serverTs: hd.serverTs });
        });
    };
    P.viewOnlineSetup = function () {
        var self = this, h = this.h.bind(this); var A = root.PCGAccount; var UI = root.PCGAccountUI;
        var kind = this.onlineKind || 'ranked';
        if (!Online) return h('p', { class: 'sim-muted', text: 'Online play could not be loaded.' });
        if (!A && UI && UI.core) { UI.core().then(function () { if (self.screen === 'setup' && self.playMode === 'online') self.render(); }, function () { /* shown as not available */ }); return h('div', { class: 'pm-body' }, h('p', { class: 'sim-muted', text: 'Loading\u2026' })); }
        if (!A || !A.configured()) {
            return h('div', { class: 'pm-body' }, [h('div', { class: 'acct-note' }, [h('strong', { text: 'Online play is not switched on for this site yet.' }),
                h('p', { text: 'The site owner needs to connect a free Firebase project (docs/online-setup.md). Until then, Practice and Ranked vs AI work as usual.' })])]);
        }
        var st = A.state(); var signed = st.status === 'in' && st.user; var member = signed && !st.user.anonymous;
        var who = signed ? h('div', { class: 'pm-who' }, [h('span', { class: 'acct-avatar', 'aria-hidden': 'true', text: (st.user.name || '?')[0].toUpperCase() }), h('div', {}, [h('strong', { text: st.user.name }), h('small', { text: member ? 'Signed in' : 'Guest: casual and private matches only' })])])
            : h('div', { class: 'pm-who' }, [h('div', {}, [h('strong', { text: 'Not signed in' }), h('small', { text: 'Create an account for ranked play, or continue as a guest for casual matches.' })]), this.btn('Sign in / Sign up', function () { UI.open({ tab: 'in', guest: true, message: 'Sign in to play other people online.' }).then(function () { self.refreshOnlineInfo(); self.render(); }); }, { class: 'sim-btn primary' })]);
        var opts = [['ranked', 'Ranked match', 'Matched by rating. Counts for your online Elo.'], ['casual', 'Casual match', 'Quick match, no rating change.'], ['create', 'Create private room', 'Get a code for a friend.'], ['join', 'Join with a code', 'Enter your friend\u2019s code.']];
        var radios = h('div', { class: 'pm-opts', role: 'radiogroup', 'aria-label': 'Online match type' }, opts.map(function (o) {
            return h('button', { type: 'button', role: 'radio', 'aria-checked': kind === o[0] ? 'true' : 'false', class: 'pm-opt' + (kind === o[0] ? ' on' : ''), on: { click: function () { self.onlineKind = o[0]; self.render(); } } }, [h('strong', { text: o[1] }), h('small', { text: o[2] })]);
        }));
        var extra = null;
        if (kind === 'create') { var c = h('input', { type: 'checkbox', checked: !!this.roomTera, 'aria-label': 'Terastallization allowed in this room' }); c.addEventListener('change', function () { self.roomTera = c.checked; }); extra = h('label', { class: 'sim-field sim-check' }, [c, ' Terastallization allowed']); }
        if (kind === 'join') { var inp = h('input', { type: 'text', class: 'sim-input pm-code', maxlength: '6', placeholder: 'ABC123', 'aria-label': 'Room code', value: this.joinCode || '', autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' }); inp.addEventListener('input', function () { inp.value = inp.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); self.joinCode = inp.value; }); extra = h('label', { class: 'sim-field' }, ['Room code ', inp]); }
        var rating = member && kind === 'ranked' ? this.ratingStrip('pvp', this._pvpRec || Elo.newRecord(), 'Your online rating') : null;
        var resume = this._active ? h('div', { class: 'pm-resume' }, [h('span', { text: 'You have an unfinished match against ' + this._active.opponent + '.' }), this.btn('Resume match', function () { self.resumeOnline(); }, { class: 'sim-btn primary' })]) : null;
        var label = { ranked: 'Find ranked match', casual: 'Find casual match', create: 'Create room', join: 'Join room' }[kind];
        var battle = (kind === 'casual' || kind === 'create') && this.battleTypeSelect ? this.battleTypeSelect() : null;
        var picks = kind === 'join' ? 'The host chooses the battle type. Both players lock in their team' : 'Both players ' + ({ singles: 'pick 3 of 6', singles6: 'pick a lead' }[battle && this.battleType] || 'pick 4 of 6');
        return h('div', { class: 'pm-body' }, [who, resume, radios, rating, battle, extra,
            h('p', { class: 'sim-muted', text: picks + ' secretly at team preview, and every move is hidden until both have locked in. ' + (kind === 'ranked' || kind === 'casual' ? 'Terastallization is off.' : '') + ' Decision clock: ' + Online.CONST.PREVIEW_SECONDS + 's at preview, ' + Online.CONST.MOVE_SECONDS + 's per turn.' }),
            h('div', { class: 'sim-grid2 pm-one' }, [this.viewPicker(0)]),
            h('div', { class: 'sim-actions sim-setup-cta' }, [this.btn(label, function () { self.startOnline(kind); }, { class: 'sim-btn primary', 'data-autofocus': '1' }), this.btn('Leaderboard', function () { root.location.href = '../ladder/'; })])]);
    };

    // ------------------------------------------------------------------ online: lobby
    P.teardownOnline = function () {
        var o = this.online; if (!o) return;
        try { if (o.lobby) o.lobby.cancel(); } catch (e) { /* ignore */ }
        try { if (o.match) { o.match.dispose(); if (o.match.finished) o.match.forget(); } } catch (e) { /* ignore */ }
        this.online = null; this._barEl = null; this._ratingHost = null;
    };
    P.startOnline = function (kind) {
        var self = this; this.errors = []; this.standardFormat(kind === 'ranked' ? 'doubles' : null);
        if (!Online) return;
        var mine = this.teamFor(0);
        var needTeam = kind !== 'join' || true;
        if (needTeam && !mine.validation.ok) { mine.validation.errors.slice(0, 8).forEach(function (e) { self.errors.push('Your team: ' + e); }); this.say('Your team is not legal yet.'); this.render(); return; }
        if (kind === 'join' && !this.joinCode) { this.errors.push('Type the 6 character room code first.'); this.render(); return; }
        var UI = root.PCGAccountUI;
        if (!UI || !root.PCGAccount) { this.errors = ['Sign-in is still loading. Try again in a moment.']; if (UI && UI.core) UI.core(); this.render(); return; }
        var ranked = kind === 'ranked';
        UI.ensure({ guest: !ranked, member: ranked, message: ranked ? 'Ranked matches need an account so your rating is saved.' : 'Sign in or continue as a guest to play online.' }).then(function (user) {
            if (!user) return; return root.PCGAccount.handle().then(function (hd) {
                var A = root.PCGAccount; var st = A.state(); var name = st.user.name;
                var lobby = new Online.Lobby({ db: hd.db, uid: user.uid, name: name, serverTs: hd.serverTs });
                self.teardownOnline();
                self.online = { lobby: lobby, kind: kind, state: 'connecting', info: {}, name: name, uid: user.uid, hd: hd, team: { name: self.teamLabel(0), slots: mine.slots, trainer: self.trainerFor(0) } };
                self.screen = 'lobby'; self.render();
                lobby.on('status', function (s) { if (self.online && self.online.lobby === lobby) { self.online.state = s.state; self.online.info = s; self.updateLobby(); } });
                lobby.on('error', function (e) { if (self.online && self.online.lobby === lobby) { self.online.error = A.friendly(e); self.updateLobby(); } });
                lobby.on('matched', function (x) { if (self.online && self.online.lobby === lobby) self.enterMatch(x.mid); });
                return lobby.findActive().then(function (act) {
                    if (act) { self._active = act; self.online.state = 'resume'; self.render(); return; }
                    if (kind === 'ranked') return A.loadRating('pvp').then(function (rec) { self._pvpRec = rec; return lobby.queueUp('ranked', rec ? rec.rating : Elo.START); });
                    if (kind === 'casual') return lobby.queueUp('casual', Elo.START, self.battleType);
                    if (kind === 'create') return lobby.createRoom({ tera: !!self.roomTera, battle: self.battleType });
                    return lobby.joinRoom(self.joinCode);
                });
            });
        }).catch(function (e) {
            if (self.online) { self.online.error = (e && e.message) || 'Could not start online play.'; self.updateLobby(); }
            else { self.errors = [(e && e.message) || 'Could not start online play.']; self.render(); }
        });
    };
    P.resumeOnline = function () {
        var self = this; var A = root.PCGAccount; var UI = root.PCGAccountUI; var act = this._active; if (!act) return;
        UI.ensure({ guest: true }).then(function (user) {
            if (!user) return; return A.handle().then(function (hd) {
                self.teardownOnline();
                self.online = { lobby: null, kind: act.mode, state: 'loading', info: {}, name: user.name, uid: user.uid, hd: hd, team: null };
                self.screen = 'lobby'; self.render(); return self.enterMatch(act.mid, true);
            });
        }).catch(function (e) { if (self.online) { self.online.error = e.message; self.updateLobby(); } });
    };
    P.viewLobby = function () {
        var self = this, h = this.h.bind(this); var o = this.online;
        if (!o) { return h('section', { class: 'sim-card' }, [h('p', { text: 'Nothing to show.' }), this.btn('Back to setup', function () { self.go('setup'); })]); }
        var title = { ranked: 'Ranked match', casual: 'Casual match', create: 'Private room', join: 'Joining a room' }[o.kind] || 'Online match';
        var host = h('div', { class: 'lobby-status', 'aria-live': 'polite' }); this._lobbyEl = host; this.paintLobby(host);
        var actions = h('div', { class: 'sim-actions' }, [this.btn(o.state === 'loading' || o.state === 'matched' ? 'Leave' : 'Cancel', function () { self.go('setup'); }, { class: 'sim-btn' })]);
        return h('div', { class: 'sim-screen' }, [h('section', { class: 'sim-card pm-card lobby' }, [h('h2', { text: title }), host, actions])]);
    };
    P.updateLobby = function () { if (this.screen !== 'lobby') return; if (this._lobbyEl && this._lobbyEl.isConnected) this.paintLobby(this._lobbyEl); else this.render(); };
    P.paintLobby = function (host) {
        var self = this, h = this.h.bind(this); var o = this.online; host.textContent = '';
        var add = function (x) { if (x) host.appendChild(x); };
        var spin = function () { return h('span', { class: 'lobby-spin', 'aria-hidden': 'true' }); };
        if (o.error) { add(h('p', { class: 'sim-error', role: 'alert', text: o.error })); return; }
        var info = o.info || {}; var st = o.state;
        if (st === 'resume') { add(h('p', { text: 'You are still in a match against ' + (this._active && this._active.opponent) + '.' })); add(this.btn('Resume it', function () { self.resumeOnline(); }, { class: 'sim-btn primary' })); return; }
        if (st === 'connecting') { add(h('p', {}, [spin(), ' Connecting\u2026'])); return; }
        if (st === 'searching') {
            var win = o.kind === 'ranked' ? ' Rating range \u00b1' + info.window + (info.window >= 800 ? ' (widest)' : ', widening every ' + Online.CONST.RANK_WINDOW_EVERY + 's') + '.' : '';
            add(h('p', { class: 'lobby-big' }, [spin(), ' Searching for an opponent\u2026'])); add(h('p', { class: 'sim-muted', text: 'Waiting ' + fmtTime(info.waited || 0) + ' \u00b7 ' + (info.queued || 1) + ' trainer' + ((info.queued || 1) === 1 ? '' : 's') + ' in the queue.' + win }));
            return;
        }
        if (st === 'room') {
            var code = info.code; var link = root.location.origin + root.location.pathname + '?room=' + code;
            add(h('p', {}, 'Send this code to your friend:')); add(h('div', { class: 'lobby-code', 'aria-label': 'Room code ' + code.split('').join(' ') }, code));
            add(h('div', { class: 'sim-actions' }, [this.btn('Copy link', function () { self.copyText(link, 'Link copied.'); }), this.btn('Copy code', function () { self.copyText(code, 'Code copied.'); })]));
            add(h('p', { class: 'sim-muted' }, [spin(), ' Waiting for your friend to join\u2026 The room closes after 15 minutes.'])); return;
        }
        if (st === 'joining') { add(h('p', { class: 'lobby-big' }, [spin(), ' Joined ' + (info.host || 'the host') + '\u2019s room. Waiting for them to start\u2026'])); add(h('p', { class: 'sim-muted', text: (info.battle && root.Sim.Team ? root.Sim.Team.BATTLE_TYPES[info.battle].name + '. ' : '') + (info.tera ? 'Terastallization is allowed in this room.' : 'Terastallization is off in this room.') })); return; }
        add(h('p', {}, [spin(), st === 'loading' ? ' Loading the match\u2026' : ' Opponent found. Getting ready\u2026']));
    };
    P.copyText = function (text, ok) {
        var done = function () { if (root.PCGAccountUI) root.PCGAccountUI.toast(ok); }; var nav = root.navigator;
        if (nav && nav.clipboard && nav.clipboard.writeText) nav.clipboard.writeText(text).then(done, function () { root.prompt('Copy this:', text); }); else root.prompt('Copy this:', text);
    };
    /** Deep link ?room=CODE (see boot.js): opens the online tab on "Join with a code". */
    P.openJoin = function (code) { this.playMode = 'online'; this.onlineKind = 'join'; this.joinCode = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6); this.refreshOnlineInfo(); this.render(); };

    // ------------------------------------------------------------------ online: the match itself
    P.enterMatch = function (mid, resuming) {
        var self = this; var o = this.online; if (!o) return Promise.resolve(); var hd = o.hd; var A = root.PCGAccount;
        o.state = 'loading'; this.updateLobby();
        var match = new Online.Match({ db: hd.db, mid: mid, uid: o.uid, serverTs: hd.serverTs, storage: LS(), timers: true });
        return match.load().then(function () {
            o.match = match; o.kind = match.mode === 'ranked' ? 'ranked' : match.mode === 'private' ? 'private' : 'casual';
            var mine = o.team;
            var ready = mine ? match.publishTeam(mine) : Promise.resolve();
            return ready.then(function () { return match.waitTeams(resuming ? 15000 : 90000); });
        }).then(function (teams) {
            var setup = { seed: match.meta.seed, mode: 'online', localSide: match.side, rules: match.rules, teams: [{ name: match.names[0], slots: teams[0].slots, trainer: teams[0].trainer }, { name: match.names[1], slots: teams[1].slots, trainer: teams[1].trainer }] };
            self.teamNames = [teams[0].name || match.names[0], teams[1].name || match.names[1]]; self.tera = !!match.rules.tera;
            var session;
            try { session = new VM.Session(self.env, self.data, setup, { net: match }); }
            catch (err) { // the other player's team failed the legality check
                if (match.side === 0 || true) match.illegalTeamClaim().catch(function () { /* ignore */ });
                throw new Error('The other player\u2019s team is not legal, so you win by default.');
            }
            self.session = session; self.coach = null; self.coachHintOpen = false; self.draft = null; self.previewPick = []; self.pass = null; self.passed1 = false; self.flash = null; self.ranked = null; self.ratingResult = null; self.sheet = 'closed';
            o.rating = null; o.result = null; o.bar = null; o.opp = { name: match.oppName, rating: match.ratings[1 - match.side], online: true };
            match.on('tick', function (t) { o.bar = t; self.paintBar(); });
            match.on('presence', function (p) { o.opp.online = p.online; self.paintBar(); if (!p.online) self.say('Your opponent lost their connection. They have ' + Online.CONST.DISCONNECT_SECONDS + ' seconds to rejoin.'); else self.say('Your opponent is back.'); });
            match.on('my-timeout', function () { var r = session.autoChoose(); if (r && r.ok) { self.say('Time ran out, so a random choice was made for you.'); if (root.PCGAccountUI) root.PCGAccountUI.toast('Time ran out: a random choice was made for you.', true); self.afterChange(); } });
            match.on('cheat', function (e) { if (root.PCGAccountUI) root.PCGAccountUI.toast(e.message, true); });
            match.on('error', function (e) { if (root.console) console.warn('[online]', e); });
            match.on('result', function (r) { self.onOnlineResult(r); });
            try { LS().setItem('pcg_online_live', mid); } catch (e) { /* ignore */ }
            return match.attach(session).then(function () {
                session.onBot = function () { self.afterChange(); };
                self.lastLogLen = session.battle.log.length; // a resumed battle does not replay its animations
                if (match.finished) { self.onOnlineResult(match.finished); return; }
                self.finishChange();
            });
        }).catch(function (e) {
            if (self.online === o) { o.error = (A && A.friendly ? A.friendly(e) : e.message); self.screen = 'lobby'; self.updateLobby(); if (self.screen !== 'lobby') self.render(); }
        });
    };
    P.onlineBar = function () {
        var o = this.online; if (!o || !o.match || !this.session || this.session.mode !== 'online') return null;
        var h = this.h.bind(this); var el = h('span', { class: 'on-bar' }); this._barEl = el; this.fillBar(el); return el;
    };
    P.paintBar = function () {
        var self = this, doc = root.document; var all = doc && doc.querySelectorAll ? doc.querySelectorAll('.on-bar') : [];
        if (all.length) Array.prototype.forEach.call(all, function (el) { self.fillBar(el); });
        else if (this._barEl) this.fillBar(this._barEl);
    };
    P.fillBar = function (el) {
        var o = this.online; if (!o || !o.match) return;
        var t = o.bar || {}; var m = o.match; el.textContent = '';
        var add = function (cls, text) { var s = el.ownerDocument.createElement('span'); s.className = cls; s.textContent = text; el.appendChild(s); };
        add('on-tag ' + (m.ranked ? 'ranked' : 'casual'), m.ranked ? 'RANKED' : m.mode === 'private' ? 'PRIVATE' : 'CASUAL');
        add('on-vs', 'vs ' + o.opp.name + (m.ranked ? ' (' + o.opp.rating + ')' : ''));
        if (t.selfOnline === false) add('on-warn', 'You are offline, reconnecting\u2026');
        if (!o.opp.online) add('on-warn', t.rejoin != null ? o.opp.name + ' disconnected, rejoin ' + t.rejoin + 's' : 'disconnected');
        var s = this.session; if (!s || s.ended || m.finished) return;
        var p = s.battle.pending; var full = p ? Online.limitFor(p) : Online.CONST.MOVE_SECONDS;
        // both clocks, on both screens
        var mine = t.mine, opp = t.oppClock;
        if (t.round == null) { mine = full; opp = full; }
        add('on-clock' + (mine != null && mine <= 15 ? ' low' : ''), mine != null ? 'You ' + fmtTime(mine) : 'You: locked in');
        add('on-clock opp' + (opp != null && opp <= 15 ? ' low' : ''), opp != null ? o.opp.name + ' ' + fmtTime(opp) : o.opp.name + ': locked in');
    };
    P.waitingPanel = function () {
        var h = this.h.bind(this); var o = this.online;
        if (o && o.match) return h('div', { class: 'on-wait', role: 'status' }, [h('span', { class: 'lobby-spin', 'aria-hidden': 'true' }), h('div', {}, [h('strong', { text: 'Waiting for ' + o.opp.name + '\u2026' }), h('small', { text: 'Your move is locked in and hidden until they choose.' })])]);
        return h('p', { text: 'Waiting\u2026' });
    };
    P.viewWaiting = function (kind) {
        var h = this.h.bind(this); var s = this.session;
        var picked = kind === 'preview' ? h('p', { class: 'sim-muted', text: 'Your team is locked in. The leads stay secret until both players are ready.' }) : null;
        return h('section', { class: 'sheet on-waiting' }, [h('div', { class: 'sheet-tabs' }, [this.onlineBar ? this.onlineBar() : null]), h('h2', { text: s && s.mode === 'online' ? 'Waiting for your opponent' : 'Waiting\u2026' }), this.waitingPanel(), picked,
            h('div', { class: 'sim-actions' }, [this.btn('Resign', function () { /* replaced below */ }, { class: 'sim-btn', style: 'display:none' })])]);
    };
    P.onOnlineResult = function (r) {
        var self = this; var o = this.online; if (!o || !o.match || o.result) return; o.result = r;
        try { LS().removeItem('pcg_online_live'); } catch (e) { /* ignore */ }
        var m = o.match; var A = root.PCGAccount;
        if (m.ranked && !r.disputed) {
            m.settle({ name: o.name }).then(function (sum) {
                if (!sum) return; if (sum.already) { o.rating = sum; self.refreshRatingCard(); return; }
                o.rating = sum;
                var rec = Elo.LocalLadder.record(LS(), 'pvp', sum.oppRating, sum.score, { opp: sum.oppName, mode: 'ranked' }); void rec;
                Elo.LocalLadder.setRecord(LS(), 'pvp', sum.record); self._pvpRec = sum.record; self.refreshRatingCard();
            }).catch(function (e) { o.rating = null; self._ratingHost && self._ratingHost.isConnected && (self._ratingHost.textContent = 'Could not save your rating: ' + (A && A.friendly ? A.friendly(e) : e.message)); });
        }
        m.forget();
        if (this.session.ended) { if (this.screen !== 'result') { this.finishChange(); } else this.refreshRatingCard(); return; }
        this.earlyEnd(this.session);
    };
    /** The match was decided without the engine finishing (resign, timeout, forfeit): show the result screen. */
    P.earlyEnd = function (s) {
        var o = this.online; if (!o || !o.result || s.ended || s !== this.session) return false;
        if (this.busy) return false; this.screen = 'result'; this.render(); return true;
    };
    P.viewEarlyEnd = function () {
        var h = this.h.bind(this); var o = this.online; var r = o.result; var m = o.match;
        var kind = r.disputed ? 'tie' : r.tie ? 'tie' : r.win ? 'win' : 'loss';
        var text = r.disputed ? 'Match voided' : r.tie ? 'It\u2019s a tie.' : r.win ? 'You won!' : 'You lost';
        var kicker = r.disputed ? 'NO CONTEST' : r.tie ? 'DRAW MATCH' : r.win ? 'VICTORY' : 'DEFEAT';
        var card = h('div', { class: 'bx-end ' + (kind === 'loss' ? 'lost' : kind === 'tie' ? 'tie' : 'won') + ' on-end' }, [h('span', { class: 'bx-end-kicker', text: kicker }), h('h2', { text: text, 'data-autofocus': '1', tabindex: '-1' }), h('div', { class: 'bx-end-meta' }, [h('span', { class: 'bx-end-pill', text: 'Turns: ' + this.session.battle.turn })])]);
        var extras = this.viewMatchExtras(this.session.battle, m.side); var acts = this.resultActions(null);
        return h('div', { class: 'sim-screen' }, [h('section', { class: 'sim-card pm-card' }, [card, extras, acts])]);
    };
    // The Resign button on the waiting screen goes through go('setup'), which asks first (see guardLeave).
    var origViewWaiting = P.viewWaiting; P.viewWaiting = function (k) {
        var node = origViewWaiting.call(this, k); var self = this; var b = node.querySelector && node.querySelector('button');
        if (b) { b.style.display = ''; b.textContent = this.online && this.online.match && this.online.match.ranked ? 'Resign' : 'Leave match'; b.onclick = function () { self.go('setup'); }; }
        return node;
    };

    // restore the last play mode
    try { var saved = LS() && (LS().getItem('pcg_online_live') ? 'online' : LS().getItem('sim_play_mode')); var origCtor = P.viewSetup; void origCtor; if (saved === 'ranked' || saved === 'online') { var origRender = P.render; var applied = false; P.render = function () { if (!applied && this.playMode === undefined) { applied = true; this.playMode = saved; if (saved === 'online') this.refreshOnlineInfo(); } return origRender.apply(this, arguments); }; } } catch (e) { /* ignore */ }
})(window);
