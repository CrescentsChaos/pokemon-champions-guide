/**
 * Live Coach controller (DOM-free): evaluates player decisions on an isolated clone battle (Track A)
 * and plays a parallel shadow game on the exact same seed to discover alternative win routes (Track B).
 * Never mutates the live battle or consumes its PRNG.
 * UMD: Node (require) and browser (window.Sim.Coach).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('../engine.js'), require('../prng.js'), require('./heuristic.js'), require('./random-bot.js'));
    } else {
        root.Sim = root.Sim || {};
        root.Sim.Coach = factory(root.Sim.Engine, root.Sim.PRNG, root.Sim.HeuristicAI, root.Sim.RandomBot);
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Engine, PRNG, HeuristicAI, RandomBot) {
    'use strict';

    const pct = (p) => Math.round(Math.max(0, Math.min(1, p || 0)) * 100);
    const cloneJson = (x) => JSON.parse(JSON.stringify(x));

    function choiceKey(req, choice) {
        if (!req || !choice) return '';
        if (req.type === 'preview') return Array.isArray(choice) ? 'p:' + choice.join(',') : '';
        if (req.type === 'switch') return Array.isArray(choice) ? 'sw:' + choice.map((x) => (x == null ? '-' : x)).join(',') : '';
        return req.active.map((a, slot) => {
            if (!a) return null;
            const c = Array.isArray(choice) ? choice[slot] : null;
            if (!c || c.kind === 'pass') return null;
            if (a.forced || c.kind === 'forced') return 'F';
            if (c.kind === 'switch') return 's' + c.teamIdx;
            const t = c.target ? (c.target.side + '.' + c.target.slot) : '-';
            return 'm' + c.moveIndex + ':' + t;
        }).filter((x) => x !== null).join('|');
    }

    function describeChoice(bt, side, req, choice) {
        if (!req || !choice) return '—';
        const team = bt.sides[side].team;
        if (req.type === 'preview') {
            if (!Array.isArray(choice)) return '—';
            const names = choice.map((idx) => (team[idx] ? team[idx].name : '#' + idx));
            const leads = names.slice(0, req.leads || 2).join(' + ');
            const back = names.slice(req.leads || 2).join(', ');
            return back ? `Lead: ${leads} · Back: ${back}` : `Lead: ${leads}`;
        }
        if (req.type === 'switch') {
            if (!Array.isArray(choice)) return '—';
            return choice.filter((x) => x != null).map((idx) => 'Send in ' + (team[idx] ? team[idx].name : '#' + idx)).join(' | ') || '—';
        }
        const parts = [];
        req.active.forEach((a, slot) => {
            if (!a) return;
            const c = Array.isArray(choice) ? choice[slot] : null;
            if (!c) { parts.push(a.name + ': —'); return; }
            if (c.kind === 'forced' || a.forced) { parts.push(a.name + ': locked'); return; }
            if (c.kind === 'switch') {
                const to = team[c.teamIdx];
                parts.push(a.name + ' → ' + (to ? to.name : '#' + c.teamIdx));
                return;
            }
            const mv = c.moveIndex === -1 ? { name: 'Struggle' } : (a.moves && a.moves[c.moveIndex]) || { name: 'Move #' + c.moveIndex };
            let tgt = '';
            if (c.target && bt.sides[c.target.side]) {
                const tm = bt.sides[c.target.side].active[c.target.slot];
                if (tm) tgt = ' → ' + tm.name;
            }
            const flags = [c.mega ? 'Mega' : null, c.tera ? 'Tera' : null].filter(Boolean);
            parts.push(`${a.name}: ${mv.name}${tgt}${flags.length ? ' [' + flags.join('+') + ']' : ''}`);
        });
        return parts.join(' · ') || '—';
    }

    function boardSummary(bt, side) {
        const fmtSide = (s) => bt.sides[s].active.filter(Boolean).map((m) => {
            const hp = m.maxHp ? Math.round((m.hp / m.maxHp) * 100) : 0;
            const sp = (s !== side && m.displaySpecies) || m.speciesRec.Name;
            return `${sp} (${hp}%)`;
        }).join(' & ') || 'None';
        const tags = [];
        if (bt.field.weather) tags.push(bt.field.weather);
        if (bt.field.terrain) tags.push(bt.field.terrain + ' terrain');
        if (bt.field.trickRoom) tags.push('TR');
        return { own: fmtSide(side), foe: fmtSide(1 - side), field: tags.join(', ') };
    }

    function verdictFor(req, matchedTop, delta) {
        if (req.type === 'preview') {
            return matchedTop ? 'Best' : delta <= 0.04 ? 'Good' : 'Alternative';
        }
        if (matchedTop || delta <= 0.02) return 'Best';
        if (delta <= 0.08) return 'Inaccuracy';
        if (delta <= 0.20) return 'Mistake';
        return 'Blunder';
    }

    function normalizeDecision(choice) {
        if (choice && Array.isArray(choice.decisions)) return choice.decisions;
        return choice;
    }

    class Coach {
        constructor(o) {
            this.env = o.env;
            this.data = o.data;
            this.setup = cloneJson(o.setup);
            this.side = o.side || 0;
            this.mode = o.mode || 'silent'; // 'silent' | 'hint' | 'off'
            this.coachEngine = o.coachAi || HeuristicAI;
            this.fallbackEngine = o.fallbackAi || HeuristicAI;
            this.oppEngine = o.oppAi || HeuristicAI;
            this.coachName = o.coachName || (this.coachEngine && this.coachEngine.name) || 'Heuristic AI';
            this.onUpdate = typeof o.onUpdate === 'function' ? o.onUpdate : () => {};

            this.cancelled = false;
            this.records = [];
            this.previewRecord = null;
            this.currentHint = null;
            this._pendingKey = null;
            this._pendingPromise = null;
            this._analysisCache = new Map();

            // Track B state (parallel shadow battle on same seed)
            this.shadow = {
                battle: null,
                running: false,
                finished: false,
                searching: false,
                tried: 0,
                strategyNote: '',
                foesKo: 0,
                error: null,
                winner: null,
                turns: 0,
                ourLeads: [],
                oppLeads: [],
                replay: null
            };
            this._oppRng = new PRNG('bot:' + this.setup.seed);
            this._coachRng = new PRNG('coach:' + this.setup.seed);
            this._shadowPromises = [];
        }

        get enabled() { return this.mode !== 'off'; }

        cancel() {
            this.cancelled = true;
            this.shadow.running = false;
        }

        _cloneBattle(choiceHistory) {
            const bt = new Engine.Battle(this.env, this.data, {
                seed: this.setup.seed,
                rules: this.setup.rules || {},
                teams: cloneJson(this.setup.teams)
            });
            for (let i = 0; i < choiceHistory.length; i++) {
                const h = choiceHistory[i];
                const r = bt.choose(h.side, cloneJson(h.choice));
                if (!r.ok) break;
            }
            return bt;
        }

        async _analyzeState(bt, req, historyLen) {
            const randSeed = 'coach-a:' + this.setup.seed + ':' + bt.turn + ':' + req.type + ':' + historyLen;
            const rng = new PRNG(randSeed);
            const rand = (n) => rng.int(n);
            const engine = this.coachEngine;
            let raw = null;
            if (engine && typeof engine.analyze === 'function') {
                raw = await engine.analyze(bt, this.side, rand, { ms: 160 });
            } else if (engine && typeof engine.choose === 'function') {
                const ch = normalizeDecision(await engine.choose(bt, this.side, rand));
                raw = { kind: req.type, engine: this.coachName, winProb: 0.5, topValue: 0, best: ch, candidates: [{ decisions: ch, winProb: 0.5, delta: 0 }] };
            }
            if ((!raw || !raw.candidates || !raw.candidates.length) && this.fallbackEngine && this.fallbackEngine !== engine && typeof this.fallbackEngine.analyze === 'function') {
                raw = this.fallbackEngine.analyze(bt, this.side, rand);
            }
            if (!raw) return null;

            const topOptions = (raw.candidates || []).slice(0, 4).map((c) => {
                const dec = req.type === 'preview' ? c.order : c.decisions;
                return {
                    key: choiceKey(req, dec),
                    decision: dec,
                    desc: describeChoice(bt, this.side, req, dec),
                    winProb: c.winProb != null ? c.winProb : raw.winProb,
                    delta: c.delta || 0
                };
            });
            // Deduplicate top options by key (preserving highest rank)
            const seen = new Set();
            const uniqueTop = topOptions.filter((o) => {
                if (!o.key || seen.has(o.key)) return false;
                seen.add(o.key); return true;
            }).slice(0, 3);

            const bestDec = raw.best || (uniqueTop[0] && uniqueTop[0].decision);
            return {
                historyLen,
                turn: bt.turn,
                reqType: req.type,
                engine: raw.engine || this.coachName,
                winProb: raw.winProb != null ? raw.winProb : 0.5,
                board: boardSummary(bt, this.side),
                bestKey: choiceKey(req, bestDec),
                bestDesc: describeChoice(bt, this.side, req, bestDec),
                bestDecision: bestDec,
                topOptions: uniqueTop,
                rawCandidates: raw.candidates || []
            };
        }

        /** Start analyzing the player's currently pending decision in the background without blocking UI. */
        prepareDecision(choiceHistory) {
            if (!this.enabled || this.cancelled) return Promise.resolve(null);
            const len = choiceHistory.length;
            if (this._analysisCache.has(len)) {
                const existing = this._analysisCache.get(len);
                if (existing && typeof existing.then === 'function') return existing;
                this.currentHint = existing;
                return Promise.resolve(existing);
            }
            const bt = this._cloneBattle(choiceHistory);
            const req = bt.getRequest(this.side);
            if (!req) return Promise.resolve(null);
            const snap = cloneJson(choiceHistory);
            const run = Promise.resolve().then(() => {
                if (this.cancelled) return null;
                return this._analyzeState(bt, req, snap.length);
            }).then((res) => {
                if (this.cancelled || !res) return null;
                this._analysisCache.set(len, res);
                this.currentHint = res;
                this.onUpdate();
                return res;
            }).catch(() => null);
            this._analysisCache.set(len, run);
            return run;
        }

        /** Evaluate a choice the player just submitted against Coach's analysis at that exact state. */
        recordPlayerChoice(historyBefore, playerChoice) {
            if (!this.enabled || this.cancelled) return Promise.resolve(null);
            const snapHistory = cloneJson(historyBefore);
            const snapChoice = cloneJson(playerChoice);
            const len = snapHistory.length;
            const bt = this._cloneBattle(snapHistory);
            const req = bt.getRequest(this.side);
            if (!req) return Promise.resolve(null);

            const pKey = choiceKey(req, snapChoice);
            const pDesc = describeChoice(bt, this.side, req, snapChoice);
            const board = boardSummary(bt, this.side);
            const rec = {
                historyLen: len,
                turn: bt.turn,
                reqType: req.type,
                board,
                playerKey: pKey,
                playerDesc: pDesc,
                playerChoice: snapChoice,
                coachKey: '',
                coachDesc: 'Analyzing…',
                winProb: 0.5,
                playerWinProb: 0.5,
                delta: 0,
                verdict: 'Pending',
                topOptions: [],
                pending: true
            };
            if (req.type === 'preview') this.previewRecord = rec;
            this.records.push(rec);
            this.currentHint = null;

            const p = this.prepareDecision(snapHistory).then((an) => {
                if (this.cancelled) return rec;
                if (!an) {
                    rec.coachDesc = pDesc;
                    rec.verdict = 'Best';
                    rec.pending = false;
                    this.onUpdate();
                    return rec;
                }
                rec.coachKey = an.bestKey;
                rec.coachDesc = an.bestDesc;
                rec.winProb = an.winProb;
                rec.topOptions = an.topOptions;

                let match = an.rawCandidates.find((c) => choiceKey(req, req.type === 'preview' ? c.order : c.decisions) === pKey);
                let delta = 0;
                let matchedTop = pKey === an.bestKey;

                if (req.type === 'preview' && Array.isArray(snapChoice) && Array.isArray(an.bestDecision)) {
                    const leads = req.leads || 2;
                    const sEq = (a, b) => a.length === b.length && a.every((x) => b.includes(x));
                    const sameLeads = sEq(snapChoice.slice(0, leads), an.bestDecision.slice(0, leads));
                    const sameBring = sEq(snapChoice, an.bestDecision);
                    matchedTop = sameLeads && sameBring;
                    if (matchedTop) delta = 0;
                    else if (match) delta = match.delta || 0;
                    else if (sameBring) delta = 0.03;
                    else delta = 0.09;
                } else if (match) {
                    delta = match.delta || 0;
                    if (matchedTop) delta = 0;
                } else {
                    // Player chose a line outside top pruned candidates
                    const worstKnown = an.rawCandidates.length ? Math.max(...an.rawCandidates.map((c) => c.delta || 0)) : 0.12;
                    delta = Math.min(0.45, Math.max(0.14, worstKnown + 0.08));
                }

                rec.delta = Math.round(delta * 1000) / 1000;
                rec.playerWinProb = Math.max(0.02, Math.min(0.98, rec.winProb - rec.delta));
                rec.verdict = verdictFor(req, matchedTop, rec.delta);
                rec.pending = false;
                this.onUpdate();
                return rec;
            });
            this._shadowPromises.push(p);
            return p;
        }

        // ---------------------------------------------------------------- Track B: shadow battle on same seed
        startShadow() {
            if (!this.enabled || this.cancelled || this.shadow.battle) return;
            this.shadow.battle = new Engine.Battle(this.env, this.data, {
                seed: this.setup.seed,
                rules: this.setup.rules || {},
                teams: cloneJson(this.setup.teams)
            });
            this.shadow.running = true;
            this._shadowPromises.push(this._stepShadowUntilPause(4));
        }

        stepShadow(turnsToStep) {
            if (!this.enabled || this.cancelled || this.shadow.finished) return Promise.resolve();
            if (!this.shadow.battle) this.startShadow();
            const p = this._stepShadowUntilPause(turnsToStep || 4);
            this._shadowPromises.push(p);
            return p;
        }

        async _chooseForShadow(bt, s) {
            const isCoachSide = s === this.side;
            const agent = isCoachSide ? this.coachEngine : (this.setup.mode === 'hotseat' ? HeuristicAI : this.oppEngine);
            const rng = isCoachSide ? this._coachRng : this._oppRng;
            const rand = (n) => rng.int(n);
            let ch = null;
            if (agent && typeof agent.choose === 'function') {
                ch = normalizeDecision(await agent.choose(bt, s, rand, isCoachSide ? { ms: 120 } : undefined));
            }
            if (ch == null) ch = RandomBot.chooseRandom(bt, s, rand);
            return ch;
        }

        _scoreFinishedBattle(bt) {
            const sideStats = (s) => {
                const t = (bt.sides[s].bring && bt.sides[s].bring.length) ? bt.sides[s].bring : bt.sides[s].team;
                return t.reduce((acc, m) => ({ ko: acc.ko + (m.fainted ? 1 : 0), hp: acc.hp + (m.fainted ? 0 : (m.maxHp ? m.hp / m.maxHp : 0)) }), { ko: 0, hp: 0 });
            };
            const me = sideStats(this.side), opp = sideStats(1 - this.side);
            const win = bt.ended && bt.winner === this.side;
            return {
                win,
                foesKo: opp.ko,
                score: (win ? 1e6 - bt.turn * 1000 : (opp.ko - me.ko) * 2000) + (me.hp - opp.hp) * 150
            };
        }

        _packShadowResult(bt, strategyNote, tried) {
            const sc = this._scoreFinishedBattle(bt);
            return {
                winner: bt.ended ? bt.winner : 'tie',
                turns: bt.turn,
                foesKo: sc.foesKo,
                score: sc.score,
                strategyNote: strategyNote || '',
                tried: tried || 1,
                ourLeads: bt.sides[this.side].bring.slice(0, bt.rules.leads || 2).map((m) => m.baseRec.Name),
                oppLeads: bt.sides[1 - this.side].bring.slice(0, bt.rules.leads || 2).map((m) => m.baseRec.Name),
                replay: {
                    version: 1,
                    seed: this.setup.seed,
                    rules: cloneJson(this.setup.rules || {}),
                    mode: this.setup.mode,
                    teams: cloneJson(this.setup.teams),
                    choices: cloneJson(bt.choiceHistory),
                    result: bt.ended ? { winner: bt.winner, turns: bt.turn } : null,
                    unimplemented: cloneJson(bt.unimplemented || [])
                }
            };
        }

        _applyPackedShadow(packed) {
            this.shadow.finished = true;
            this.shadow.running = false;
            this.shadow.searching = false;
            this.shadow.winner = packed.winner;
            this.shadow.turns = packed.turns;
            this.shadow.foesKo = packed.foesKo || 0;
            this.shadow.strategyNote = packed.strategyNote || '';
            this.shadow.tried = Math.max(this.shadow.tried || 0, packed.tried || 1);
            this.shadow.ourLeads = packed.ourLeads;
            this.shadow.oppLeads = packed.oppLeads;
            this.shadow.replay = packed.replay;
        }

        async _runRoute(overridesByStep, useFastOpp) {
            const bt = new Engine.Battle(this.env, this.data, {
                seed: this.setup.seed,
                rules: this.setup.rules || {},
                teams: cloneJson(this.setup.teams)
            });
            const oppRng = new PRNG('bot:' + this.setup.seed);
            const coachRng = new PRNG('coach:' + this.setup.seed);
            const decisionLog = [];
            let coachStep = 0;
            let guard = 0;
            while (!bt.ended && bt.pending && bt.turn < 50 && guard++ < 350 && !this.cancelled) {
                const p = bt.pending;
                const todo = p.sides.filter((s) => p.got[s] === undefined);
                if (!todo.length) break;
                for (const s of todo) {
                    const isCoach = s === this.side;
                    let ch = null;
                    if (isCoach) {
                        const req = bt.getRequest(s);
                        const snapHist = cloneJson(bt.choiceHistory);
                        if (overridesByStep && overridesByStep.has(coachStep)) {
                            ch = cloneJson(overridesByStep.get(coachStep));
                        } else {
                            ch = normalizeDecision(await this.coachEngine.choose(bt, s, (n) => coachRng.int(n)));
                        }
                        if (req) decisionLog.push({ step: coachStep, turn: bt.turn, reqType: req.type, history: snapHist, choice: cloneJson(ch), overrides: new Map(overridesByStep || []) });
                        coachStep++;
                    } else {
                        const agent = this.setup.mode === 'hotseat' ? HeuristicAI : this.oppEngine;
                        const oppOpts = useFastOpp && agent && agent.isHybrid ? (agent.hasPolicy && agent.hasPolicy() ? { mode: 'policy' } : { ms: 60 }) : undefined;
                        if (agent && typeof agent.choose === 'function') {
                            ch = normalizeDecision(await agent.choose(bt, s, (n) => oppRng.int(n), oppOpts));
                        }
                        if (ch == null) ch = RandomBot.chooseRandom(bt, s, (n) => oppRng.int(n));
                    }
                    const r = bt.choose(s, ch);
                    if (!r.ok) {
                        const fb = RandomBot.chooseRandom(bt, s, (n) => (isCoach ? coachRng : oppRng).int(n));
                        bt.choose(s, fb);
                    }
                }
            }
            const packed = this._packShadowResult(bt);
            packed.decisionLog = decisionLog;
            return packed;
        }

        async _findWinningRoute(initialPacked) {
            if (this.cancelled || initialPacked.winner === this.side) return initialPacked;
            this.shadow.searching = true;
            let best = initialPacked;
            let tried = 1;
            const maxTries = (this.oppEngine && this.oppEngine.isHybrid) ? 5 : 14;
            const budgetMs = (this.oppEngine && this.oppEngine.isHybrid) ? 1800 : 1400;
            const t0 = Date.now();
            const tick = () => new Promise((r) => setTimeout(r, 0));

            // Stage 1: Try alternative Team Preview leads & bring-4 comps on the exact same seed
            try {
                const pvBt = this._cloneBattle([]);
                const pvReq = pvBt.getRequest(this.side);
                if (pvReq && pvReq.type === 'preview') {
                    const an = HeuristicAI.analyze(pvBt, this.side, () => 0);
                    const baseLeadKey = best.ourLeads.join(',');
                    const seenOrders = new Set();
                    const cands = (an && an.candidates ? an.candidates : []).filter((c) => {
                        const k = c.order.join(',');
                        if (seenOrders.has(k)) return false;
                        seenOrders.add(k); return true;
                    });
                    const leadDiff = cands.filter((c) => {
                        const leads = c.order.slice(0, pvReq.leads || 2).map((i) => pvBt.sides[this.side].team[i].baseRec.Name).join(',');
                        return leads !== baseLeadKey;
                    });
                    const leadPool = (leadDiff.length ? leadDiff : cands).slice(0, 8);
                    for (const c of leadPool) {
                        if (this.cancelled || tried >= maxTries || Date.now() - t0 > budgetMs) break;
                        tried++;
                        await tick();
                        const res = await this._runRoute(new Map([[0, c.order]]), true);
                        res.tried = tried;
                        res.strategyNote = 'Switched leads to ' + res.ourLeads.join(' + ');
                        if (res.score > best.score) best = res;
                        if (res.winner === this.side) {
                            this.shadow.tried = tried;
                            return res;
                        }
                    }
                }
            } catch (e) { /* continue to stage 2 */ }

            // Stage 2: Backtrack & branch-repair at early pivot turns (Turn 1..4) of closest attempt
            try {
                if (!best.decisionLog || !best.decisionLog.length) {
                    const seeded = await this._runRoute(new Map(), true);
                    if (seeded.winner === this.side) {
                        seeded.tried = ++tried;
                        seeded.strategyNote = 'Tactical route adjustment';
                        this.shadow.tried = tried;
                        return seeded;
                    }
                    if (seeded.score > best.score) best = seeded;
                    if (seeded.decisionLog) best.decisionLog = seeded.decisionLog;
                }
                const steps = (best.decisionLog || []).filter((d) => d.reqType !== 'preview' && d.turn >= 1 && d.turn <= 5);
                for (const d of steps) {
                    if (this.cancelled || tried >= maxTries || Date.now() - t0 > budgetMs) break;
                    const branchBt = this._cloneBattle(d.history);
                    const branchReq = branchBt.getRequest(this.side);
                    if (!branchReq) continue;
                    const an = HeuristicAI.analyze(branchBt, this.side, () => 0);
                    const chosenKey = choiceKey(branchReq, d.choice);
                    const alts = (an && an.candidates ? an.candidates : []).filter((c) => choiceKey(branchReq, c.decisions) !== chosenKey).slice(0, 2);
                    for (const alt of alts) {
                        if (this.cancelled || tried >= maxTries || Date.now() - t0 > budgetMs) break;
                        tried++;
                        await tick();
                        const ov = new Map(d.overrides);
                        ov.set(d.step, alt.decisions);
                        const res = await this._runRoute(ov, true);
                        res.tried = tried;
                        res.strategyNote = 'Adjusted Turn ' + d.turn + ' line (' + describeChoice(branchBt, this.side, branchReq, alt.decisions) + ')';
                        if (res.score > best.score) best = res;
                        if (res.winner === this.side) {
                            this.shadow.tried = tried;
                            return res;
                        }
                    }
                }
            } catch (e) { /* fall through with best attempt found */ }

            best.tried = tried;
            return best;
        }

        async _stepShadowUntilPause(maxSteps) {
            if (this._shadowStepping) return this._shadowStepping;
            this._shadowStepping = (async () => {
                const sb = this.shadow.battle;
                if (!sb || this.shadow.finished || this.cancelled) return;
                let steps = 0;
                try {
                    while (!sb.ended && sb.pending && steps++ < (maxSteps || 6) && sb.turn < 60 && !this.cancelled) {
                        const p = sb.pending;
                        const todo = p.sides.filter((s) => p.got[s] === undefined);
                        if (!todo.length) break;
                        for (const s of todo) {
                            const ch = await this._chooseForShadow(sb, s);
                            if (this.cancelled) return;
                            const r = sb.choose(s, ch);
                            if (!r.ok) {
                                const fb = RandomBot.chooseRandom(sb, s, (n) => (s === this.side ? this._coachRng : this._oppRng).int(n));
                                sb.choose(s, fb);
                            }
                        }
                    }
                    if (sb.ended || sb.turn >= 60) {
                        const packed = this._packShadowResult(sb, 'Default Coach line', 1);
                        this._applyPackedShadow(packed);
                        this.onUpdate();
                    }
                } catch (err) {
                    this.shadow.error = String(err && err.message || err);
                    this.shadow.finished = true;
                    this.shadow.running = false;
                    this.onUpdate();
                } finally {
                    this._shadowStepping = null;
                }
            })();
            return this._shadowStepping;
        }

        /** Finish all pending turn analyses, complete the shadow battle, and search same-seed alternatives if Coach's initial line didn't win. */
        async finishAll(playerBattle) {
            if (!this.enabled || this.cancelled) return this.summary();
            if (!this.shadow.battle) this.startShadow();
            await Promise.all(this._shadowPromises.slice());
            if (!this.shadow.finished && !this.cancelled) {
                await this._stepShadowUntilPause(400);
            }
            if (this.shadow.finished && this.shadow.winner !== this.side && !this.cancelled) {
                const initial = this._packShadowResult(this.shadow.battle, '', 1);
                this.shadow.searching = true;
                this.onUpdate();
                let best = await this._findWinningRoute(initial);
                // If player won the real game on this seed and search didn't beat it, verify player's winning line as baseline win route
                if (best.winner !== this.side && playerBattle && playerBattle.ended && playerBattle.winner === this.side) {
                    best = this._packShadowResult(playerBattle, 'Matched your winning line on this seed', best.tried);
                }
                if (!this.cancelled) {
                    this._applyPackedShadow(best);
                    this.onUpdate();
                }
            }
            return this.summary();
        }

        summary(playerResult) {
            const moveRecs = this.records.filter((r) => r.reqType !== 'preview' && !r.pending);
            const counts = { Best: 0, Inaccuracy: 0, Mistake: 0, Blunder: 0 };
            let scoreSum = 0;
            moveRecs.forEach((r) => {
                if (counts[r.verdict] !== undefined) counts[r.verdict]++;
                scoreSum += Math.max(0, Math.min(1, 1 - (r.delta || 0) * 2.5));
            });
            const accuracy = moveRecs.length ? Math.round((scoreSum / moveRecs.length) * 100) : 100;
            const turningPoints = moveRecs.filter((r) => r.verdict !== 'Best').slice().sort((a, b) => b.delta - a.delta).slice(0, 3);
            const busy = this.records.some((r) => r.pending) || ((this.shadow.running || this.shadow.searching) && !this.shadow.finished);
            return {
                mode: this.mode,
                coachName: this.coachName,
                busy,
                accuracy,
                counts,
                totalDecisions: moveRecs.length,
                preview: this.previewRecord,
                turns: this.records.slice(),
                turningPoints,
                shadow: {
                    finished: this.shadow.finished,
                    searching: this.shadow.searching,
                    won: this.shadow.winner === this.side,
                    winner: this.shadow.winner,
                    turns: this.shadow.turns,
                    foesKo: this.shadow.foesKo || 0,
                    tried: this.shadow.tried || 1,
                    strategyNote: this.shadow.strategyNote || '',
                    ourLeads: this.shadow.ourLeads,
                    oppLeads: this.shadow.oppLeads,
                    replay: this.shadow.replay,
                    error: this.shadow.error,
                    comparison: buildComparison(this.shadow, playerResult, this.side)
                }
            };
        }
    }

    function buildComparison(sh, playerResult, side) {
        if (!sh.finished || sh.searching) return 'Searching for the best winning route on this seed…';
        const cw = sh.winner === 'tie' ? 'tied' : (sh.winner === side ? 'won' : 'lost');
        const note = sh.strategyNote ? ` (${sh.strategyNote})` : '';
        if (cw === 'won') {
            if (!playerResult) return `Winning route found! Won in ${sh.turns} turns with leads ${sh.ourLeads.join(' + ')}${note}.`;
            const pw = playerResult.winner === side ? 'won' : 'lost';
            if (pw !== 'won') return `Winning route found!${note} Won in ${sh.turns} turns (leads: ${sh.ourLeads.join(' + ')}) on the exact same seed.`;
            if (sh.turns < playerResult.turns) return `Faster win route found!${note} Won in ${sh.turns} turns vs your ${playerResult.turns} turns.`;
            return `Winning route verified (${sh.turns} turns, leads: ${sh.ourLeads.join(' + ')}). Both you and Coach won on this seed.`;
        }
        return `Tested ${sh.tried || 1} route variation(s) on this seed — no forced win found against this line (best survival knocked out ${sh.foesKo || 0} foe(s) over ${sh.turns} turns).`;
    }

    return Coach;
});
