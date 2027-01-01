/**
 * Replay review and live spectating for the simulator page (loaded after online-ui.js and profile-hooks.js).
 *   openReview(replay, { side, title, back })   turn-by-turn review of a replay: board, decisions, damage calculations, teams, key moments, full log
 *   openReviewRemote(battleId)                  loads one of the signed-in player's stored replays (?review=<id>)
 *   openSpectate(matchId)                       follows a live match whose players both allowed spectators (?spectate=<id>)
 * All numbers come from js/profile/review.js, which re-plays the real battle with the real engine.
 */
(function (root) {
    'use strict';
    var Sim = root.Sim; if (!Sim || !Sim.App || !root.PCGReview) return;
    var P = Sim.App.prototype; var VM = Sim.ViewModel;
    var ICON = { 'ko-opp': ['\u2714', 'You knocked out a Pok\u00e9mon'], 'ko-me': ['\u2716', 'You lost a Pok\u00e9mon'], switch: ['\u21c4', 'A switch'], tera: ['T', 'Terastallization'], mega: ['M', 'Mega Evolution'], fail: ['!', 'One of your moves failed or was blocked'] };

    function fmtDate(ts) { try { return new Date(ts).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); } catch (e) { return ''; } }
    function logText(d) {
        var out = [];
        d.frames.forEach(function (f) { out.push('=== ' + f.label + ' ==='); f.decisions.forEach(function (x) { out.push('  [' + (x.side === d.side ? 'you' : 'opponent') + '] ' + x.text); }); f.events.forEach(function (e) { if (e.kind !== 'turn') out.push(e.text); }); });
        return out.join('\n');
    }

    P.openReview = function (replay, info) {
        info = info || {}; var data;
        try { data = root.PCGReview.analyze(VM, this.env, this.data, replay, info.side === 1 ? 1 : 0); }
        catch (e) { this.review = { error: 'This replay could not be opened: ' + e.message }; this.screen = 'review'; this.render(); return; }
        this.review = { replay: replay, data: data, info: info, frame: data.frames.length > 1 ? 1 : 0, tab: 'turn', filter: '' }; this.screen = 'review'; this.render();
        this.say('Reviewing a battle with ' + (data.frames.length - 1) + ' turns.');
    };
    P.openReviewRemote = function (id) {
        var self = this; this.review = { loading: true }; this.screen = 'review'; this.render();
        var RT = root.PCGProfileRuntime; if (!RT) { this.review = { error: 'Profiles are not available on this page.' }; this.render(); return; }
        RT.get().then(function (rt) {
            if (!rt) throw new Error('Sign in with your account to open your saved replays.');
            return Promise.all([rt.store.loadReplay(id), rt.store.loadRecord(id)]).then(function (x) {
                if (!x[0]) throw new Error('That replay is no longer stored. Only your most recent battles keep a replay.');
                var rec = x[1] || {};
                self.openReview(x[0], { side: rec.sd || 0, title: 'vs ' + ((rec.opp && rec.opp.n) || 'Opponent'), when: rec.ts, result: rec.res, back: '../profile/#history' });
            });
        }).catch(function (e) { self.review = { error: e.message || 'Could not load the replay.' }; self.render(); });
    };

    // ------------------------------------------------------------------ spectating
    function toReplay(m) {
        var pl = m.players || []; var names = m.names || {};
        var teams = [0, 1].map(function (i) { var s = m.teams && m.teams[pl[i]]; var o = null; try { o = s ? JSON.parse(s) : null; } catch (e) { o = null; } return o && Array.isArray(o.slots) ? { name: o.name || names[i] || 'Player ' + (i + 1), slots: o.slots, trainer: o.trainer } : null; });
        if (!teams[0] || !teams[1]) return null;
        var r = m.r || {}, rounds = Object.keys(r).map(Number).sort(function (a, b) { return a - b; }), choices = [];
        rounds.forEach(function (k) {
            // a reveal only appears once both players have locked in, so every stored reveal is safe to show
            [0, 1].forEach(function (side) { var c = r[k][pl[side]] && r[k][pl[side]].choice; if (c) { try { choices.push({ side: side, choice: JSON.parse(c) }); } catch (e) { /* skip */ } } });
        });
        return { version: 1, seed: m.seed, rules: Object.assign({ tera: false }, m.rules || {}), mode: 'online', teams: teams, choices: choices };
    }
    P.openSpectate = function (mid) {
        var self = this; var A = root.PCGAccount, UI = root.PCGAccountUI;
        this.review = { loading: true, text: 'Joining the match as a spectator\u2026' }; this.screen = 'review'; this.render();
        if (!A || !A.configured() || !UI) { this.review = { error: 'Spectating needs the online features, which are not available here.' }; this.render(); return; }
        UI.ensure({ guest: true, message: 'Sign in or continue as a guest to watch live matches.' }).then(function (user) {
            if (!user) throw new Error('Sign in to spectate.');
            return A.handle();
        }).then(function (hd) {
            var ref = hd.db.ref('matches/' + mid);
            return ref.once('value').then(function (snap) {
                var m = snap.val(); if (!m) throw new Error('That match no longer exists.');
                var rp = toReplay(m); if (!rp) throw new Error('The players have not locked in their teams yet. Try again in a moment.');
                self.spectate = { mid: mid, ref: ref, count: rp.choices.length, names: [rp.teams[0].name, rp.teams[1].name] };
                self.loadReplay(JSON.stringify(rp)); self.review = null;
                var tick = function () {
                    var sp = self.spectate; if (!sp || sp.mid !== mid) return;
                    ref.once('value').then(function (s2) {
                        var m2 = s2.val(); if (!m2) return; var done = !!(m2.reports && Object.keys(m2.reports).length);
                        var rp2 = toReplay(m2); if (!rp2 || !self.replayer) return;
                        var have = self.replayer.replay.choices.length;
                        if (rp2.choices.length > have) { rp2.choices.slice(have).forEach(function (c) { self.replayer.replay.choices.push(c); }); if (self.screen === 'replay' && !self.busy) self.render(); }
                        sp.done = done && self.replayer.atEnd;
                    }).catch(function () { /* transient */ }).then(function () { if (self.spectate === sp && !sp.done) sp.timer = setTimeout(tick, 3500); else if (sp.done) self.render(); });
                };
                self.spectate.timer = setTimeout(tick, 3500);
            });
        }).catch(function (e) { self.review = { error: (A && A.friendly ? A.friendly(e) : e.message) }; self.screen = 'review'; self.render(); });
    };
    var origViewReplay = P.viewReplay;
    P.viewReplay = function () {
        var node = origViewReplay.apply(this, arguments); var sp = this.spectate;
        if (sp && node && node.insertBefore) {
            var h = this.h.bind(this);
            var banner = h('div', { class: 'rv-live', role: 'status' }, [h('span', { class: 'rv-dot' }), h('strong', { text: sp.done ? 'MATCH OVER' : 'LIVE' }), h('span', { text: ' ' + sp.names.join(' vs ') + (sp.done ? '' : ' \u00b7 new turns appear as both players lock in their moves') })]);
            node.insertBefore(banner, node.firstChild);
        }
        return node;
    };
    var origGo = P.go; P.go = function (screen) { if (screen !== 'replay' && this.spectate) { if (this.spectate.timer) clearTimeout(this.spectate.timer); this.spectate = null; } return origGo.apply(this, arguments); };

    // ------------------------------------------------------------------ the review screen
    P.viewReview = function () {
        var self = this, h = this.h.bind(this); var rv = this.review;
        var back = function () { if (rv && rv.info && rv.info.back) root.location.href = rv.info.back; else self.go('setup'); };
        if (!rv || rv.loading) return h('section', { class: 'sim-card rv-card' }, [h('p', { class: 'sim-muted', role: 'status', text: (rv && rv.text) || 'Loading the replay\u2026' })]);
        if (rv.error) return h('section', { class: 'sim-card rv-card' }, [h('p', { class: 'sim-error', role: 'alert', text: rv.error }), this.btn('Back', function () { self.go('setup'); })]);
        var d = rv.data, f = d.frames[rv.frame], me = d.side, foe = 1 - me;
        var verdict = { win: 'Victory', loss: 'Defeat', draw: 'Draw', unfinished: 'Unfinished' }[d.result];
        var head = h('div', { class: 'rv-head' }, [h('div', {}, [h('h2', { text: (rv.info.title || ('vs ' + d.names[foe])) }), h('p', { class: 'sim-muted', text: verdict + ' \u00b7 ' + d.turns + ' turns' + (rv.info.when ? ' \u00b7 ' + fmtDate(rv.info.when) : '') })]),
            h('div', { class: 'sim-actions' }, [this.btn('Watch animated replay', function () { self.loadReplay(JSON.stringify(rv.replay)); }), this.btn('Export replay', function () { self.download('battle-replay.json', JSON.stringify(rv.replay), 'application/json'); }), this.btn('Export log', function () { self.download('battle-log.txt', logText(d)); }), this.btn('Back', back)])]);
        // timeline
        var chips = h('div', { class: 'rv-timeline', role: 'tablist', 'aria-label': 'Turns' }, d.frames.map(function (fr) {
            var cls = 'rv-chip' + (fr.i === rv.frame ? ' on' : '') + (fr.swing >= 15 ? ' good' : fr.swing <= -15 ? ' bad' : '');
            var marks = fr.keys.map(function (k) { return ICON[k] ? ICON[k][0] : ''; }).join('');
            return h('button', { type: 'button', role: 'tab', 'aria-selected': fr.i === rv.frame ? 'true' : 'false', class: cls, title: fr.label + (fr.keys.length ? ': ' + fr.keys.map(function (k) { return ICON[k] ? ICON[k][1] : k; }).join(', ') : ''), on: { click: function () { rv.frame = fr.i; self.render(); } } }, [h('b', { text: fr.i === 0 ? 'P' : String(fr.turn) }), h('i', { text: marks })]);
        }));
        var nav = h('div', { class: 'rv-nav' }, [this.btn('\u25c0 Previous', function () { if (rv.frame > 0) { rv.frame--; self.render(); } }, { disabled: rv.frame === 0 }), h('strong', { text: f.label }), this.btn('Next \u25b6', function () { if (rv.frame < d.frames.length - 1) { rv.frame++; self.render(); } }, { disabled: rv.frame === d.frames.length - 1 })]);
        // board
        var side = function (s, title) {
            var rows = f.hp.sides[s].slice().sort(function (a, b) { return (b.brought ? 1 : 0) - (a.brought ? 1 : 0) || (b.active ? 1 : 0) - (a.active ? 1 : 0); }).map(function (m) {
                var cls = 'rv-mon' + (m.active ? ' active' : '') + (m.fainted ? ' ko' : '') + (!m.brought ? ' out' : '');
                return h('li', { class: cls }, [self.spriteImg(m.species, { class: 'rv-spr', loading: 'lazy' }), h('div', { class: 'rv-mon-main' }, [h('div', { class: 'rv-mon-top' }, [h('strong', { text: self.displaySpeciesName ? self.displaySpeciesName(m.species) : m.species }), h('span', { class: 'rv-st', text: !m.brought ? 'not brought' : m.fainted ? 'fainted' : (m.status ? m.status.toUpperCase() + ' \u00b7 ' : '') + m.pct + '%' })]),
                    m.brought ? h('div', { class: 'rv-bar', role: 'img', 'aria-label': m.species + ' ' + m.pct + ' percent HP' }, h('span', { class: m.pct <= 25 ? 'low' : m.pct <= 50 ? 'mid' : '', style: 'width:' + Math.max(0, m.pct) + '%' })) : null,
                    m.boosts.length ? h('small', { class: 'rv-boost', text: m.boosts.join(' ') }) : null])]);
            });
            var conds = (f.hp.sideConds[s] || []).map(function (c) { return h('span', { class: 'rv-chipx', text: c }); });
            return h('section', { class: 'rv-side' }, [h('h3', { text: title }), h('ul', { class: 'rv-mons' }, rows), conds.length ? h('div', { class: 'rv-conds' }, conds) : null]);
        };
        var field = f.hp.field.length ? h('div', { class: 'rv-field' }, f.hp.field.map(function (c) { return h('span', { class: 'rv-chipx fld', text: c }); })) : null;
        var board = h('div', { class: 'rv-board' }, [side(me, d.names[me] === 'You' ? 'You' : 'You (' + d.names[me] + ')'), side(foe, d.names[foe]), field]);
        // tabs
        var tabs = [['turn', 'This turn'], ['teams', 'Teams'], ['moments', 'Key moments (' + d.moments.length + ')'], ['log', 'Full log']];
        var tabbar = h('div', { class: 'rv-tabs', role: 'tablist' }, tabs.map(function (t) { return h('button', { type: 'button', role: 'tab', class: 'rv-tab' + (rv.tab === t[0] ? ' on' : ''), 'aria-selected': rv.tab === t[0] ? 'true' : 'false', on: { click: function () { rv.tab = t[0]; self.render(); } }, text: t[1] }); }));
        var body = rv.tab === 'turn' ? this.reviewTurn(f, d) : rv.tab === 'teams' ? this.reviewTeams(d) : rv.tab === 'moments' ? this.reviewMoments(d) : this.reviewLog(d);
        if (!this._rvKeys) { this._rvKeys = true; root.addEventListener('keydown', function (e) { var r = self.review; if (self.screen !== 'review' || !r || !r.data || /INPUT|TEXTAREA|SELECT/.test((e.target && e.target.tagName) || '')) return; if (e.key === 'ArrowRight' && r.frame < r.data.frames.length - 1) { r.frame++; self.render(); } else if (e.key === 'ArrowLeft' && r.frame > 0) { r.frame--; self.render(); } }); }
        return h('div', { class: 'sim-screen rv' }, [h('section', { class: 'sim-card rv-card' }, [head, chips, h('p', { class: 'sim-muted rv-hint', text: 'P = team preview. \u2714 you knocked one out \u00b7 \u2716 you lost one \u00b7 \u21c4 switch \u00b7 ! a move of yours failed. Left and right arrow keys move between turns.' }), nav, h('div', { class: 'rv-grid' }, [board, h('div', { class: 'rv-detail' }, [tabbar, body])])])]);
    };
    P.reviewTurn = function (f, d) {
        var h = this.h.bind(this), me = d.side; var out = [];
        var who = function (s) { return s === me ? 'You' : 'Opponent'; };
        if (f.decisions.length) out.push(h('div', { class: 'rv-block' }, [h('h4', { text: 'Decisions' }), h('ul', { class: 'rv-list' }, f.decisions.map(function (x) { return h('li', { class: x.side === me ? 'mine' : 'theirs' }, [h('b', { text: who(x.side) + ': ' }), x.text]); }))]));
        if (f.calcs.length) out.push(h('div', { class: 'rv-block' }, [h('h4', { text: 'Damage calculations' }), h('p', { class: 'sim-muted', text: 'Range = lowest to highest damage the calculator allowed for that hit (16 possible rolls). The roll shows which one was drawn.' }),
            h('div', { class: 'rv-tablewrap' }, h('table', { class: 'rv-table' }, [h('thead', {}, h('tr', {}, ['Attacker', 'Move', 'Target', 'Dealt', 'Range', 'Roll', 'Notes'].map(function (c) { return h('th', { scope: 'col', text: c }); }))),
                h('tbody', {}, f.calcs.map(function (c) {
                    var notes = []; if (c.crit) notes.push('critical hit'); if (c.mult > 1) notes.push('super effective \u00d7' + c.mult); if (c.mult < 1) notes.push('resisted \u00d7' + c.mult); if (c.hitSub) notes.push('hit a substitute'); if (c.ko) notes.push('knockout');
                    return h('tr', { class: c.attackerSide === me ? 'mine' : 'theirs' }, [h('td', { text: c.attacker }), h('td', { text: c.move }), h('td', { text: c.target }), h('td', { text: c.dealt + ' HP (' + c.pct + '%)' }), h('td', { text: c.minPct + '\u2013' + c.maxPct + '%' }), h('td', { text: (c.roll + 1) + '/' + c.of }), h('td', { text: notes.join(', ') || '\u2013' })]);
                }))]))]));
        out.push(h('div', { class: 'rv-block' }, [h('h4', { text: 'What happened' }), h('ol', { class: 'rv-events' }, f.events.filter(function (e) { return e.kind !== 'turn'; }).map(function (e) { return h('li', { class: 'ev-' + e.kind + (e.side === me ? ' mine' : e.side === 1 - me ? ' theirs' : ''), text: e.text }); }))]));
        return h('div', { class: 'rv-body' }, out);
    };
    P.reviewTeams = function (d) {
        var self = this, h = this.h.bind(this); var last = d.frames[d.frames.length - 1].hp;
        var card = function (s, title) {
            return h('section', { class: 'rv-team' }, [h('h3', { text: title }), h('div', { class: 'rv-teamgrid' }, d.teams[s].map(function (m, j) {
                var end = last.sides[s][j]; var evs = Object.keys(m.evs || {}).filter(function (k) { return m.evs[k]; }).map(function (k) { return m.evs[k] + ' ' + k.toUpperCase(); }).join(' / ');
                return h('article', { class: 'rv-tm' + (m.brought ? '' : ' out') }, [self.spriteImg(m.species, { class: 'rv-spr', loading: 'lazy' }, m.item), h('div', {}, [h('strong', { text: m.species + (m.nickname ? ' (' + m.nickname + ')' : '') }),
                    h('div', { class: 'rv-tags' }, [m.lead ? h('span', { class: 'rv-chipx fld', text: 'Lead' }) : null, m.brought ? h('span', { class: 'rv-chipx', text: end.fainted ? 'Fainted' : 'Survived (' + end.pct + '%)' }) : h('span', { class: 'rv-chipx', text: 'Not brought' })]),
                    h('dl', { class: 'rv-dl' }, [h('dt', { text: 'Ability' }), h('dd', { text: m.ability || '\u2013' }), h('dt', { text: 'Item' }), h('dd', { text: m.item || '\u2013' }), h('dt', { text: 'Nature' }), h('dd', { text: m.nature || '\u2013' }), h('dt', { text: 'Spread' }), h('dd', { text: evs || '\u2013' }), h('dt', { text: 'Moves' }), h('dd', { text: m.moves.join(', ') || '\u2013' })])])]);
            }))]);
        };
        return h('div', { class: 'rv-body' }, [card(d.side, 'Your team'), card(1 - d.side, d.names[1 - d.side] + '\u2019s team')]);
    };
    P.reviewMoments = function (d) {
        var self = this, h = this.h.bind(this), rv = this.review;
        if (!d.moments.length) return h('div', { class: 'rv-body' }, h('p', { class: 'sim-muted', text: 'No standout turns in this battle.' }));
        return h('div', { class: 'rv-body' }, h('ul', { class: 'rv-moments' }, d.moments.map(function (m) { return h('li', { class: 'mo-' + m.kind }, [h('div', {}, [h('strong', { text: m.title }), h('p', { text: m.detail })]), self.btn('Go to turn ' + m.turn, function () { rv.frame = m.frame; rv.tab = 'turn'; self.render(); })]); })));
    };
    P.reviewLog = function (d) {
        var self = this, h = this.h.bind(this), rv = this.review;
        var input = h('input', { type: 'search', class: 'sim-input', placeholder: 'Search the log (a Pok\u00e9mon, a move\u2026)', 'aria-label': 'Search the battle log', value: rv.filter || '' });
        var list = h('div', { class: 'rv-log' }); var q = (rv.filter || '').toLowerCase();
        d.frames.forEach(function (f) {
            var lines = f.events.filter(function (e) { return e.kind !== 'turn' && (!q || e.text.toLowerCase().indexOf(q) >= 0); }); if (!lines.length) return;
            list.appendChild(h('h4', { text: f.label })); lines.forEach(function (e) { list.appendChild(h('p', { class: 'ev-' + e.kind + (e.side === d.side ? ' mine' : e.side === 1 - d.side ? ' theirs' : ''), text: e.text })); });
        });
        if (!list.firstChild) list.appendChild(h('p', { class: 'sim-muted', text: 'No lines match.' }));
        input.addEventListener('input', function () { rv.filter = input.value; var pos = input.selectionStart; self.render(); var again = self.root.querySelector('input[type=search]'); if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } });
        return h('div', { class: 'rv-body' }, [input, list]);
    };

    // result screen: a way into the review
    var origRA = P.resultActions;
    P.resultActions = function () {
        var node = origRA.apply(this, arguments); var s = this.session; var self = this;
        try {
            if (node && node.appendChild && s && s.ended && s.mode !== 'hotseat') {
                var side = this.online && this.online.match ? this.online.match.side : 0;
                node.appendChild(this.btn('Review turn by turn', function () { self.openReview(s.exportReplay(), { side: side, title: 'This battle', back: null }); }));
            }
        } catch (e) { /* the result screen still works without it */ }
        return node;
    };
})(window);
