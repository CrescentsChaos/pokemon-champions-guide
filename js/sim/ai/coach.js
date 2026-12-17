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
                        this.shadow.finished = true;
                        this.shadow.running = false;
                        this.shadow.winner = sb.ended ? sb.winner : 'tie';
                        this.shadow.turns = sb.turn;
                        this.shadow.ourLeads = sb.sides[this.side].bring.slice(0, sb.rules.leads || 2).map((m) => m.baseRec.Name);
                        this.shadow.oppLeads = sb.sides[1 - this.side].bring.slice(0, sb.rules.leads || 2).map((m) => m.baseRec.Name);
                        this.shadow.replay = {
                            version: 1,
                            seed: this.setup.seed,
                            rules: cloneJson(this.setup.rules || {}),
                            mode: this.setup.mode,
                            teams: cloneJson(this.setup.teams),
                            choices: cloneJson(sb.choiceHistory),
                            result: sb.ended ? { winner: sb.winner, turns: sb.turn } : null,
                            unimplemented: cloneJson(sb.unimplemented || [])
                        };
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

        /** Finish all pending turn analyses and complete the parallel shadow battle immediately (for end-of-match UI & tests). */
        async finishAll() {
            if (!this.enabled || this.cancelled) return this.summary();
            if (!this.shadow.battle) this.startShadow();
            await Promise.all(this._shadowPromises.slice());
            if (!this.shadow.finished && !this.cancelled) {
                await this._stepShadowUntilPause(400);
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
            const busy = this.records.some((r) => r.pending) || (this.shadow.running && !this.shadow.finished);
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
                    winner: this.shadow.winner,
                    turns: this.shadow.turns,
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
        if (!sh.finished) return 'Simulating alternative Coach line…';
        const cw = sh.winner === 'tie' ? 'tied' : (sh.winner === side ? 'won' : 'lost');
        if (!playerResult) return `Coach AI ${cw} in ${sh.turns} turns on this seed.`;
        const pw = playerResult.winner === 'tie' ? 'tied' : (playerResult.winner === side ? 'won' : 'lost');
        if (cw === 'won' && pw !== 'won') return `Alternative win route found! Coach AI won in ${sh.turns} turns (leads: ${sh.ourLeads.join(' + ')}) on the exact same seed.`;
        if (cw === 'won' && pw === 'won' && sh.turns < playerResult.turns) return `Both routes won — Coach AI closed out ${playerResult.turns - sh.turns} turn(s) faster (${sh.turns} vs ${playerResult.turns} turns).`;
        if (cw === 'won' && pw === 'won') return `Both you and Coach AI won (${playerResult.turns} turns vs Coach ${sh.turns} turns).`;
        return `Coach AI ${cw} in ${sh.turns} turns on this seed (${sh.ourLeads.join(' + ')} lead).`;
    }

    return Coach;
});
