/**
 * Simulator UI logic with no DOM access (so it is unit-tested in Node): team sources, battle session controller
 * (hot-seat / random bot / AI plug-in), per-viewer battle view models, damage preview, replay export/import.
 * UMD: Node (require) and browser (window.Sim.ViewModel).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../data.js'), require('../team.js'), require('../paste.js'), require('../engine.js'), require('../prng.js'), require('../ai/random-bot.js'));
    else { root.Sim = root.Sim || {}; root.Sim.ViewModel = factory(root.Sim.Data, root.Sim.Team, root.Sim.Paste, root.Sim.Engine, root.Sim.PRNG, root.Sim.RandomBot); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (DataMod, Team, Paste, Engine, PRNG, RandomBot) {
    'use strict';
    const norm = DataMod.norm;
    const REPLAY_VERSION = 1;

    // ------------------------------------------------------------------ team sources
    /** All Doubles library builds with their legality (illegal ones are listed but flagged disabled). */
    function libraryBuilds(data, format) {
        return data.builds.filter((b) => !format || b.format === format).map((b) => {
            const st = Team.buildStatus(data, b);
            return { id: b.id, pokemon: b.pokemon, isMeta: !!b.isMeta, format: b.format, legal: st.legal, errors: st.errors, slot: st.slot };
        });
    }
    function bestTeams(data, format) {
        const group = (data.bestTeams && data.bestTeams[format]) || {};
        return Object.keys(group).map((name) => {
            const entry = DataMod.teamEntry(group[name]);
            const slots = proSlots(data, entry, null, name);
            return { name, entry, trainer: entry.trainer, isPool: entry.pool.length > DataMod.MAX_TEAM, slots, validation: Team.validateTeam(data, slots) };
        });
    }
    const proSlot = (data, entry, id) => {
        const b = data.buildById.get(String(id)); const slot = b ? Team.slotsFromBuild(b).slot : null;
        if (slot && entry.mustBring.includes(String(id))) slot.mustBring = true;
        return slot;
    };
    /** The (at most 6) slots a Pro Team entry fields under `rules`. The same drawKey always draws the same Pokemon. */
    function proSlots(data, entry, rules, drawKey) {
        const rng = new PRNG('pool:' + drawKey); const slots = new Map();
        const get = (id) => { if (!slots.has(id)) slots.set(id, proSlot(data, entry, id)); return slots.get(id); };
        const opts = {
            rand: (n) => rng.int(n), speciesClause: !rules || rules.speciesClause !== false, itemClause: !rules || rules.itemClause !== false,
            info: (id) => {
                const s = get(id); if (!s || Team.validateSlot(data, s, rules || {}).errors.length) return null;
                const sp = data.species(s.species); return { species: sp ? 'n' + (sp.id != null ? sp.id : norm(sp.Name)) : '', item: norm(s.item) };
            }
        };
        let ids = DataMod.drawTeam(entry, opts);
        // too few usable Pokemon: field the first six anyway, so the team check can say what is wrong with them
        if (entry.pool.length > DataMod.MAX_TEAM && ids.length < ((rules && rules.bring) || 4)) ids = entry.pool.slice(0, DataMod.MAX_TEAM);
        return ids.map(get).filter(Boolean);
    }
    /** Every Pokemon of a Pro Team's pool (for lists and search), flagged with mustBring / include. */
    function proPool(data, entry) {
        return entry.pool.map((id) => { const s = proSlot(data, entry, id); if (s && entry.include.includes(id)) s.include = true; return s; }).filter(Boolean);
    }
    /** Teams saved by the Team Builder (localStorage 'pkm_library': [{id, name, pokemon, paste}]). */
    function savedTeams(data, library) {
        return (Array.isArray(library) ? library : []).map((e) => {
            const r = Paste.parseTeam(e.paste || '');
            return { id: e.id, name: e.name || e.pokemon || 'Saved team', slots: r.slots, parseWarnings: r.warnings, validation: Team.validateTeam(data, r.slots) };
        });
    }
    function fromPaste(data, text) {
        const r = Paste.parseTeam(text);
        return { slots: r.slots, parseWarnings: r.warnings, validation: Team.validateTeam(data, r.slots) };
    }
    /** Build a team from chosen library build ids. */
    function fromBuildIds(data, ids) {
        const slots = ids.map((id) => { const b = data.buildById.get(String(id)); return b ? Team.slotsFromBuild(b).slot : null; }).filter(Boolean);
        return { slots, validation: Team.validateTeam(data, slots) };
    }

    // ------------------------------------------------------------------ session controller
    /**
     * mode: 'hotseat' (one person controls both sides), 'random' (side 1 is the random legal bot), 'ai' (side 1 is Sim.HeuristicAI when loaded)
     * The human always controls side 0 unless mode is 'hotseat'.
     */
    class Session {
        constructor(env, data, setup, extra) {
            this.env = env; this.data = data; this.setup = JSON.parse(JSON.stringify(setup));
            this.mode = setup.mode || 'hotseat';
            this.botRng = new PRNG('bot:' + setup.seed);
            this.ai = extra && extra.ai || null; // { choose(battle, side, rand) }
            this.battle = new Engine.Battle(env, data, { seed: setup.seed, rules: setup.rules || {}, teams: setup.teams });
            // 'online': two humans on two browsers. localSide is this browser's seat; net (js/online/net.js Match) delivers the other
            // player's decisions into battle.choose() and receives ours through submit().
            this.localSide = this.mode === 'online' ? (setup.localSide === 1 ? 1 : 0) : 0;
            this.net = this.mode === 'online' ? ((extra && extra.net) || null) : null;
            this.autoPlay();
        }
        botSide(i) { return this.mode !== 'hotseat' && this.mode !== 'online' && i === 1; }
        humanSides() {
            const p = this.battle.pending;
            if (this.mode === 'online') return p && (!this.net || this.net.ready) && p.sides.includes(this.localSide) && p.got[this.localSide] === undefined ? [this.localSide] : [];
            return p ? p.sides.filter((s) => !this.botSide(s) && p.got[s] === undefined) : [];
        }
        /** The seat drawn at the bottom of the screen: yours online, side 0 against a bot, nobody's in hot-seat. */
        viewerSide() { return this.mode === 'hotseat' ? null : this.localSide; }
        /** Let bots answer every request they are asked. Called after any change. */
        autoPlay() {
            let guard = 0;
            if (this.thinking || this.mode === 'online') return;
            while (!this.battle.ended && this.battle.pending && guard++ < 50) {
                const p = this.battle.pending; const botTurn = p.sides.filter((s) => this.botSide(s) && p.got[s] === undefined);
                if (!botTurn.length) break;
                if (this.thinking) break;
                botTurn.forEach((s) => {
                    let c = null;
                    if (this.mode === 'ai' && this.ai) c = this.ai.choose(this.battle, s, (n) => this.botRng.int(n));
                    if (c == null) c = RandomBot.chooseRandom(this.battle, s, (n) => this.botRng.int(n));
                    const apply = (x) => { const r = this.battle.choose(s, x); if (!r.ok) throw new Error('bot choice rejected: ' + r.error); };
                    if (typeof c.then === 'function') { this.thinking = true; c.then((x) => { this.thinking = false; apply(x); this.autoPlay(); if (this.onBot) this.onBot(); }); } else apply(c);
                });
            }
        }
        submit(side, choice) {
            if (this.mode === 'online') {
                if (side !== this.localSide) return { ok: false, error: 'That is not your side.' };
                if (this.net && !this.net.ready) return { ok: false, error: 'Still reconnecting to the match, try again in a moment.' };
                const round = this.net ? this.net.currentRound() : 0; // the round must be read before the engine moves on
                const r = this.battle.choose(side, choice);
                if (r.ok && this.net) this.net.localChose(round, choice);
                return r;
            }
            const r = this.battle.choose(side, choice); if (r.ok) this.autoPlay(); return r;
        }
        /** Picks a random legal answer for this browser's seat (used when the decision clock runs out online). */
        autoChoose() {
            if (this.mode !== 'online' || this.battle.ended) return null;
            const side = this.localSide; const req = this.battle.getRequest(side); if (!req) return null;
            const c = RandomBot.chooseRandom(this.battle, side, (n) => this.botRng.int(n));
            return this.submit(side, c);
        }
        get ended() { return this.battle.ended; }
        exportReplay() {
            const b = this.battle;
            return { version: REPLAY_VERSION, seed: this.setup.seed, rules: this.setup.rules || {}, mode: this.mode, teams: this.setup.teams, choices: b.choiceHistory, result: b.ended ? { winner: b.winner, turns: b.turn } : null, unimplemented: b.unimplemented };
        }
        exportLog(includeRng) { return this.battle.logText(!!includeRng); }
    }

    /** Re-creates a battle from a replay and lets the UI step through it turn by turn. */
    class ReplayPlayer {
        constructor(env, data, replay) {
            if (!replay || replay.version !== REPLAY_VERSION) throw new Error('Unsupported replay file');
            this.env = env; this.data = data; this.replay = replay; this.cursor = 0; this.battle = null; this._rebuild(0);
        }
        _mk() { return new Engine.Battle(this.env, this.data, { seed: this.replay.seed, rules: this.replay.rules, teams: this.replay.teams }); }
        _rebuild(n) {
            this.battle = this._mk(); this.cursor = 0;
            while (this.cursor < n && this.cursor < this.replay.choices.length) this._feed();
        }
        _feed() { const h = this.replay.choices[this.cursor++]; const r = this.battle.choose(h.side, h.choice); if (!r.ok) throw new Error('Replay is out of sync at choice ' + this.cursor + ': ' + r.error); }
        get turn() { return this.battle.turn; }
        get atEnd() { return this.cursor >= this.replay.choices.length; }
        /** Advance until the next turn starts (or the replay ends). */
        stepTurn() {
            const start = this.battle.turn;
            while (!this.atEnd && !(this.battle.turn > start && this.battle.pending && this.battle.pending.type === 'move' && this._allBefore())) this._feed();
            return this.battle;
        }
        _allBefore() { return this.battle.pending.sides.every((s) => this.battle.pending.got[s] === undefined); }
        toTurn(t) { this._rebuild(0); while (!this.atEnd && this.battle.turn < t) this.stepTurn(); return this.battle; }
        finish() { while (!this.atEnd) this._feed(); return this.battle; }
    }

    // ------------------------------------------------------------------ view models
    const hpPct = (m) => (m.maxHp ? Math.max(0, Math.round((m.hp / m.maxHp) * 1000) / 10) : 0);
    function revealed(bt, m, logEntries) {
        const entries = logEntries || bt.log;
        const monLines = entries.filter((e) => e.mon === m.uid || (e.pop && e.pop.side === m.side && e.pop.name === m.name) || (m.name && e.text && e.text.includes(m.name)));
        const monText = monLines.map((e) => e.text).join('\n');
        const uses = new Map();
        entries.forEach((e) => {
            if (e.kind === 'move' && e.mon === m.uid && e.move) uses.set(e.move, (uses.get(e.move) || 0) + 1);
        });
        if (!logEntries && m.usedMoves) {
            m.usedMoves.forEach((mvName) => { if (!uses.has(mvName)) uses.set(mvName, 1); });
        }
        const moves = Array.from(uses.entries()).map(([name, usedCount]) => {
            const mv = (m.moves || []).find((x) => x.name === name);
            const rec = (mv && mv.rec) || (bt.data && bt.data.move && bt.data.move(name));
            const maxPp = mv ? mv.maxPp : (rec && rec.pp != null ? rec.pp : null);
            return {
                name,
                type: rec ? rec.type : null,
                category: rec ? (rec.damage_class || rec.category) : null,
                power: rec ? rec.power : null,
                accuracy: rec ? rec.accuracy : null,
                priority: rec ? (rec.priority || 0) : 0,
                maxPp,
                pp: maxPp != null ? Math.max(0, maxPp - usedCount) : null,
                used: usedCount
            };
        });
        const abRevealed = !!m.ability && (m.mega || m.primal || monText.includes(m.ability) || entries.some((e) => e.pop && e.pop.side === m.side && e.pop.name === m.name && e.pop.ability === m.ability));
        const itRevealed = !!m.item && (m.mega || m.primal || m.itemConsumed || monText.includes(m.item));
        const itemRemoved = !m.item && /(knocked off|stole|incinerated|destroyed)/i.test(monText);
        return { ability: abRevealed, item: itRevealed, itemRemoved, moves };
    }
    function monView(bt, m, viewerSide, logEntries) {
        if (!m) return null;
        const own = viewerSide == null || m.side === viewerSide; const rv = own ? { ability: true, item: true, itemRemoved: false, moves: [] } : revealed(bt, m, logEntries);
        const visSpecies = (!own && m.displaySpecies) || (m.gigantamaxed && m.gmaxForme ? m.gmaxForme : m.speciesRec.Name);
        const visRec = (bt.data && bt.data.species && bt.data.species(visSpecies)) || m.speciesRec;
        const abName = rv.ability ? m.ability : null;
        const itName = rv.item ? m.item : null;
        const abRec = abName && bt.data && bt.data.ability ? bt.data.ability(abName) : null;
        const itRec = itName && bt.data && bt.data.item ? bt.data.item(itName) : null;
        const visTypes = (!own && m.displaySpecies && visRec) ? [visRec.Type_1, visRec.Type_2].filter((t) => t && t !== 'None') : bt.typesOf(m).slice();
        return {
            uid: m.uid, side: m.side, slot: m.slot, teamIdx: m.teamIdx, own, name: own && m.illusion ? m.illusion.realName : m.name, species: visSpecies, spriteName: visSpecies, mega: m.mega, primal: m.primal, shiny: !!m.shiny,
            level: m.level, gender: m.gender,
            hp: own ? m.hp : undefined, maxHp: own ? m.maxHp : undefined, hpPct: hpPct(m), fainted: m.fainted,
            status: m.status, boosts: Object.fromEntries(Object.entries(m.boosts).filter(([, v]) => v !== 0)),
            types: (!own && m.displaySpecies) ? [] : bt.typesOf(m).slice(), visTypes,
            terastallized: m.terastallized, teraType: m.terastallized ? m.teraType : null, declaredTeraType: own ? m.teraType : null,
            dynamaxed: !!m.dynamaxed, gigantamaxed: !!m.gigantamaxed, gmaxForme: m.gmaxForme || null, dynamaxTurns: m.dynamaxTurns || 0,
            ability: abName, abilityDesc: abRec && abRec.description ? abRec.description : '',
            item: itName ? (m.itemConsumed ? '(' + itName + ' used)' : itName) : null,
            itemDesc: itRec && itRec.description ? itRec.description : '',
            itemRemoved: !own && !!rv.itemRemoved,
            nature: own ? m.nature : null,
            evs: own ? Object.assign({}, m.evs) : null,
            stats: own ? Object.assign({ hp: m.maxHp }, m.stats) : null,
            baseStats: visRec ? { hp: visRec.HP, atk: visRec.Attack, def: visRec.Defense, spa: visRec['Sp.Atk'], spd: visRec['Sp.Def'], spe: visRec.Speed } : null,
            volatiles: Object.keys(m.volatiles).filter((k) => !['forced', 'choiceLock', 'abilityActive', 'stockpileBoosts', 'flingItem', '_fickle'].includes(k)),
            moveCount: !own && m.illusion ? 4 : m.moves ? m.moves.length : 4,
            moves: own ? m.moves.map((x) => ({
                name: x.name, pp: x.pp, maxPp: x.maxPp,
                type: x.rec ? x.rec.type : null, category: x.rec ? (x.rec.damage_class || x.rec.category) : null,
                power: x.rec ? x.rec.power : null, accuracy: x.rec ? x.rec.accuracy : null, priority: x.rec ? (x.rec.priority || 0) : 0
            })) : undefined,
            revealedMoves: own ? undefined : rv.moves
        };
    }
    function fieldBadges(bt) {
        const f = bt.field; const out = [];
        if (f.weather) {
            if (f.primal === 'desolateland' && f.weather === 'sun') out.push({ kind: 'weather', text: 'extremely harsh sunlight' });
            else if (f.primal === 'primordialsea' && f.weather === 'rain') out.push({ kind: 'weather', text: 'heavy rain' });
            else out.push({ kind: 'weather', text: f.weather + ' (' + f.weatherTurns + ')' });
        }
        if (f.terrain) out.push({ kind: 'terrain', text: f.terrain + ' terrain (' + f.terrainTurns + ')' });
        ['trickRoom', 'gravity', 'wonderRoom', 'magicRoom'].forEach((k) => { if (f[k]) out.push({ kind: 'room', text: k.replace(/([A-Z])/g, ' $1').toLowerCase() + ' (' + f[k] + ')' }); });
        const sides = bt.sides.map((s, i) => {
            const c = s.cond; const b = [];
            ['tailwind', 'reflect', 'lightScreen', 'auroraVeil', 'safeguard'].forEach((k) => { if (c[k]) b.push(k.replace(/([A-Z])/g, ' $1').toLowerCase() + ' (' + c[k] + ')'); });
            if (c.stealthRock) b.push('stealth rock'); if (c.spikes) b.push('spikes x' + c.spikes); if (c.toxicSpikes) b.push('toxic spikes x' + c.toxicSpikes); if (c.stickyWeb) b.push('sticky web');
            return b;
        });
        return { field: out, sides };
    }
    /** Raw field state for the battlefield renderer (js/sim/ui/fieldfx.js, app.js): keys, not text. */
    function fieldState(bt) {
        const f = bt.field; const ew = bt.effectiveWeather ? bt.effectiveWeather() : f.weather;
        const visWeather = (f.primal === 'desolateland' && ew === 'sun') ? 'harshsun'
            : (f.primal === 'primordialsea' && ew === 'rain') ? 'heavyrain'
            : (ew || null);
        return {
            weather: visWeather, terrain: f.terrain || null, primal: f.primal || null,
            rooms: ['trickRoom', 'gravity', 'wonderRoom', 'magicRoom'].filter((k) => f[k]),
            sides: bt.sides.map((s) => { const c = {}; Object.keys(s.cond || {}).forEach((k) => { if (s.cond[k]) c[k] = s.cond[k]; }); return c; })
        };
    }
    function battleView(bt, viewerSide) {
        const fs = fieldState(bt);
        return {
            field: { weather: fs.weather, terrain: fs.terrain, primal: fs.primal, rooms: fs.rooms },
            turn: bt.turn, phase: bt.phase, ended: bt.ended, winner: bt.winner, seed: bt.seed, badges: fieldBadges(bt), singles: bt.activeSlots === 1,
            sides: bt.sides.map((s, i) => ({
                idx: i, name: s.name, megaUsed: s.megaUsed, teraUsed: s.teraUsed, conds: fs.sides[i],
                active: s.active.map((m) => monView(bt, m, viewerSide)),
                bench: s.bring.filter((m) => m.slot === null).map((m) => monView(bt, m, viewerSide))
            }))
        };
    }

    // ------------------------------------------------------------------ damage preview
    /** Damage range and KO chance for one move on one target (reuses BattleCalc through the bridge). */
    function damagePreview(bt, user, move, target) {
        const rec = move.rec || move; const info = bt.moveInfo(rec);
        if (info.isStatus || info.eff.fixedDamage) return info.eff.fixedDamage ? { fixed: true, kind: info.eff.fixedDamage.kind } : null;
        const foes = bt.foesOf(user); const spread = (info.spread) && foes.length > 1;
        const res = bt.bridge.damage(bt, user, target, rec, { crit: false, soloTarget: !spread });
        if (res.maxDmg === undefined || !res.rolls) return { immune: true };
        const rolls = res.rolls; const hp = target.hp; const min = Math.min(...rolls), max = Math.max(...rolls);
        const koRolls = rolls.filter((r) => r >= hp).length;
        const hitsToKo = max > 0 ? Math.ceil(hp / max) : null;
        return { min, max, minPct: Math.round(min / target.maxHp * 1000) / 10, maxPct: Math.round(max / target.maxHp * 1000) / 10, koChance: koRolls / rolls.length, hitsToKo, ohko: koRolls === rolls.length };
    }
    /** Preview rows for every usable move of an active Pokemon against each possible target. */
    function movePreviews(bt, mon) {
        return mon.moves.map((mv, i) => {
            const info = bt.moveInfo(mv.rec); const tt = bt.targetTypeFor(mon, info); const to = bt._targetOptions(mon, tt);
            const foes = bt.foesOf(mon).filter((f) => to.needs ? to.targets.some((t) => t.side === f.side && t.slot === f.slot) : true);
            return { index: i, name: mv.name, targets: foes.map((f) => ({ side: f.side, slot: f.slot, name: f.name, preview: damagePreview(bt, mon, mv, f) })) };
        });
    }


    // ------------------------------------------------------------------ batch simulation (AI vs AI)
    const MATCH_LOG_LIMIT = 300; // match records kept for the on-screen list; totals cover every match
    /**
     * Plays `n` headless battles between one team and a list of opponent teams, the AI on both sides.
     * Match i faces opponent (i mod k); our side alternates every full round so seat order cancels out.
     * Everything derives from `seed`, so a batch is reproducible. Drive it with step(budgetMs) so a UI can stay responsive.
     * o: { team: {name, slots}, opponents: [{name, slots}], n, seed, rules, tera, ai, ais? }
     * ais = [our team's AI, the opponents' AI]. An AI may return a Promise; playOne() and step() then return Promises too.
     */
    /** Runs a generator that yields Promises: synchronous (returns the value) unless it yields at least once. */
    function drive(gen) {
        const next = (method, value) => { const s = gen[method](value); return s.done ? s.value : s.value.then((v) => next('next', v), (e) => next('throw', e)); };
        return next('next');
    }
    const randomAI = { name: 'Random bot', choose: (bt, side, rand) => RandomBot.chooseRandom(bt, side, rand) };

    class BatchRun {
        constructor(env, data, o) {
            const one = (globalThis.Sim && globalThis.Sim.HeuristicAI) || o.ai;
            this.ais = o.ais || [one, one];
            if (!this.ais.every((a) => a && typeof a.choose === 'function')) throw new Error('The AI is not loaded');
            this.env = env; this.data = data; this.seed = String(o.seed == null ? 'batch' : o.seed); this.rules = Object.assign({}, o.rules || {}, { tera: o.rules ? !!o.rules.tera : !!o.tera });
            this.team = { name: (o.team && o.team.name) || 'Your team', slots: o.team.slots };
            this.opps = (o.opponents || []).filter((x) => x && x.slots && x.slots.length);
            if (!this.team.slots || !this.team.slots.length) throw new Error('Your team is empty');
            if (!this.opps.length) throw new Error('No opponent teams to play against');
            this.total = Math.max(1, Math.floor(Number(o.n)) || 1); this.randomSeeds = !!o.randomSeeds; this.firstError = null;
            const blank = (name, slots) => ({ name, games: 0, wins: 0, dealt: 0, taken: 0, kos: 0, remainSum: 0, megaUsed: 0, teraUsed: 0, mons: slots.map((s) => ({ name: s.species, brought: 0, led: 0, leadWins: 0, benched: 0, wins: 0, dealt: 0, taken: 0, kos: 0, fainted: 0, megas: 0, teras: 0 })), pairs: {} });
            this.teamStats = [blank(this.team.name + ' (yours)', this.team.slots)].concat(this.opps.map((x) => blank(x.name, x.slots)));
            this.done = 0; this.matches = [];
            this.rows = this.opps.map((x) => ({ name: x.name, played: 0, wins: 0, losses: 0, ties: 0, errors: 0, turns: 0, minTurns: null, maxTurns: 0, dealt: 0, taken: 0, kos: 0, remain: 0 }));
            this.seats = [{ played: 0, wins: 0, losses: 0, ties: 0 }, { played: 0, wins: 0, losses: 0, ties: 0 }];
            this.turnFreq = {};
            this.turnBuckets = [
                { key: '1-4', label: '1–4', min: 1, max: 4, total: 0, wins: 0, losses: 0, ties: 0 },
                { key: '5-7', label: '5–7', min: 5, max: 7, total: 0, wins: 0, losses: 0, ties: 0 },
                { key: '8-10', label: '8–10', min: 8, max: 10, total: 0, wins: 0, losses: 0, ties: 0 },
                { key: '11-15', label: '11–15', min: 11, max: 15, total: 0, wins: 0, losses: 0, ties: 0 },
                { key: '16+', label: '16+', min: 16, max: Infinity, total: 0, wins: 0, losses: 0, ties: 0 }
            ];
        }
        get finished() { return this.done >= this.total; }
        playOne(i) { return drive(this.playGen(i)); }
        *playGen(i) {
            const k = this.opps.length; const oi = i % k; const opp = this.opps[oi]; const ourSide = Math.floor(i / k) % 2;
            const teams = []; teams[ourSide] = { name: 'You', slots: this.team.slots }; teams[1 - ourSide] = { name: opp.name, slots: opp.slots };
            const seed = this.randomSeeds ? randomSeed() : this.seed + ':' + i; const rngs = [0, 1].map((side) => new PRNG('batch:' + seed + ':' + side));
            const row = this.rows[oi]; const rec = { index: i, opponent: opp.name, ourSide, seed, outcome: 'error', turns: 0, error: null, ourLeads: [], oppLeads: [], remain: [0, 0], ourDealt: 0, oppDealt: 0, ourKos: 0, mega: '', tera: '' };
            try {
                const bt = new Engine.Battle(this.env, this.data, { seed, rules: this.rules, teams }); let guard = 0;
                while (!bt.ended) {
                    if (++guard > 3000) throw new Error('battle did not finish');
                    const p = bt.pending; if (!p) throw new Error('no pending request');
                    for (const side of p.sides.slice()) {
                        if (p.got[side] !== undefined) continue;
                        let c = this.ais[side === ourSide ? 0 : 1].choose(bt, side, (n) => rngs[side].int(n));
                        if (c && typeof c.then === 'function') c = yield c;
                        if (this.cancelled) return null;
                        if (c == null) c = RandomBot.chooseRandom(bt, side, (n) => rngs[side].int(n));
                        const r = bt.choose(side, c); if (!r.ok) throw new Error('choice rejected: ' + r.error);
                    }
                }
                rec.turns = bt.turn; rec.outcome = bt.winner === 'tie' ? 'tie' : bt.winner === ourSide ? 'win' : 'loss';
                const ours = bt.sides[ourSide], foes = bt.sides[1 - ourSide];
                const ourStat = this.collect(this.teamStats[0], bt, ourSide);
                const oppStat = this.collect(this.teamStats[1 + oi], bt, 1 - ourSide);
                rec.ourLeads = ours.bring.slice(0, bt.rules.leads).map((m) => m.name);
                rec.oppLeads = foes.bring.slice(0, bt.rules.leads).map((m) => m.name);
                rec.remain = [ourStat.remain, oppStat.remain];
                rec.ourDealt = Math.round(ourStat.dealt);
                rec.oppDealt = Math.round(oppStat.dealt);
                rec.ourKos = ourStat.kos;
                rec.mega = ourStat.mega;
                rec.tera = ourStat.tera;
                row.dealt += ourStat.dealt; row.taken += ourStat.taken; row.kos += ourStat.kos; row.remain += ourStat.remain;
                if (row.minTurns == null || rec.turns < row.minTurns) row.minTurns = rec.turns;
                if (rec.turns > row.maxTurns) row.maxTurns = rec.turns;
                this.turnFreq[rec.turns] = (this.turnFreq[rec.turns] || 0) + 1;
                const tb = this.turnBuckets.find((b) => rec.turns >= b.min && rec.turns <= b.max) || this.turnBuckets[this.turnBuckets.length - 1];
                tb.total++; if (rec.outcome === 'win') tb.wins++; else if (rec.outcome === 'loss') tb.losses++; else if (rec.outcome === 'tie') tb.ties++;
                const seat = this.seats[ourSide];
                seat.played++; if (rec.outcome === 'win') seat.wins++; else if (rec.outcome === 'loss') seat.losses++; else if (rec.outcome === 'tie') seat.ties++;
            } catch (e) { rec.error = e && e.message ? e.message : String(e); }
            row.played++; row.turns += rec.turns;
            if (rec.outcome === 'win') row.wins++; else if (rec.outcome === 'loss') row.losses++; else if (rec.outcome === 'tie') row.ties++; else row.errors++;
            if (rec.error && !this.firstError) this.firstError = rec.error;
            if (this.matches.length < MATCH_LOG_LIMIT) this.matches.push(rec);
            this.done++; return rec;
        }
        /** Adds one finished battle to a team's lead / bench / damage totals. Damage is in % of the target's max HP. */
        collect(ts, bt, side) {
            const s = bt.sides[side]; const won = bt.winner === side ? 1 : 0; const leads = s.bring.slice(0, bt.rules.leads);
            let dealt = 0, taken = 0, kos = 0, remain = 0, mega = '', tera = '';
            ts.games++; ts.wins += won;
            s.team.forEach((m) => {
                const x = ts.mons[m.teamIdx];
                if (!s.bring.includes(m)) { x.benched++; return; }
                const isLead = leads.includes(m);
                const d = m.statDealt || 0, tk = m.statTaken || 0, k = m.statKos || 0;
                x.brought++; x.wins += won;
                if (isLead) { x.led++; x.leadWins += won; }
                if (m.fainted) x.fainted++; else remain++;
                if (m.mega) { x.megas++; mega = mega || m.name; }
                if (m.terastallized) { x.teras++; tera = tera || m.name; }
                x.dealt += d; x.taken += tk; x.kos += k;
                dealt += d; taken += tk; kos += k;
            });
            ts.dealt += dealt; ts.taken += taken; ts.kos += kos; ts.remainSum += remain;
            if (mega) ts.megaUsed++;
            if (tera) ts.teraUsed++;
            const key = leads.map((m) => m.teamIdx).sort((a, b) => a - b).join('+');
            const p = ts.pairs[key] || (ts.pairs[key] = { name: key.split('+').map((k) => ts.mons[+k].name).join(' + '), games: 0, wins: 0 });
            p.games++; p.wins += won;
            return { dealt, taken, kos, remain, mega, tera };
        }
        /** Play matches until the time budget (ms) is used up or the batch is finished; returns how many were played. */
        step(budgetMs) {
            const t0 = Date.now(); let n = 0;
            while (!this.finished) { const r = this.playOne(this.done); n++; if (r && typeof r.then === 'function') return r.then(() => n); if (Date.now() - t0 >= (budgetMs == null ? 40 : budgetMs)) break; }
            return n;
        }
        summary() {
            const add = (f) => this.rows.reduce((s, r) => s + r[f], 0);
            const t = { name: 'All', played: add('played'), wins: add('wins'), losses: add('losses'), ties: add('ties'), errors: add('errors'), turns: add('turns'), dealt: add('dealt'), taken: add('taken'), kos: add('kos'), remain: add('remain') };
            const rate = (r) => { const ok = r.played - r.errors; return ok > 0 ? r.wins / ok : 0; };
            const perOk = (r, f) => { const ok = r.played - r.errors; return ok > 0 ? r[f] / ok : 0; };
            const wilson = (w, n) => {
                if (!n) return { low: 0, high: 0 };
                const z = 1.96, z2 = z * z, p = w / n, den = 1 + z2 / n;
                const center = (p + z2 / (2 * n)) / den;
                const half = (z * Math.sqrt((p * (1 - p) + z2 / (4 * n)) / n)) / den;
                return { low: Math.max(0, center - half), high: Math.min(1, center + half) };
            };
            const turnKeys = Object.keys(this.turnFreq).map(Number).sort((a, b) => a - b);
            const turnTotal = turnKeys.reduce((s, k) => s + this.turnFreq[k], 0);
            let medianTurns = 0, seen = 0;
            for (let i = 0; i < turnKeys.length; i++) {
                seen += this.turnFreq[turnKeys[i]];
                if (seen >= turnTotal / 2) { medianTurns = turnKeys[i]; break; }
            }
            const minAll = turnKeys.length ? turnKeys[0] : 0, maxAll = turnKeys.length ? turnKeys[turnKeys.length - 1] : 0;
            const enrich = (r, extra) => {
                const ok = r.played - r.errors;
                const ci = wilson(r.wins, ok);
                const avgDealt = perOk(r, 'dealt'), avgTaken = perOk(r, 'taken');
                return Object.assign({
                    winRate: rate(r), ciLow: ci.low, ciHigh: ci.high,
                    avgTurns: perOk(r, 'turns'), avgDealt, avgTaken, dmgDiff: avgDealt - avgTaken,
                    avgKos: perOk(r, 'kos'), avgRemain: perOk(r, 'remain')
                }, extra, r);
            };
            const seats = this.seats.map((s, idx) => ({ side: idx + 1, played: s.played, wins: s.wins, losses: s.losses, ties: s.ties, winRate: s.played > 0 ? s.wins / s.played : 0 }));
            return {
                total: this.total, done: this.done, finished: this.finished,
                overall: enrich(t, { medianTurns, minTurns: minAll, maxTurns: maxAll }),
                rows: this.rows.map((r) => enrich(r, { minTurns: r.minTurns == null ? 0 : r.minTurns, maxTurns: r.maxTurns })),
                turnBuckets: this.turnBuckets.map((b) => Object.assign({}, b)),
                seats,
                firstError: this.firstError
            };
        }
    }

    // ------------------------------------------------------------------ log grouping
    function logByTurn(bt, includeRng) {
        const turns = [];
        bt.log.forEach((e) => {
            if (e.kind === 'rng' && !includeRng) return;
            const t = e.turn || 0; let g = turns[turns.length - 1];
            if (!g || g.turn !== t) { g = { turn: t, lines: [] }; turns.push(g); }
            g.lines.push({ kind: e.kind, text: e.text });
        });
        return turns;
    }

    /** A random legal team (library builds, distinct Pokedex numbers and items). rand(n) -> int. */
    function randomLegalTeam(data, rand, size, rules) {
        rules = rules || {};
        const buildFormat = rules.format === 'singles' ? 'Singles' : 'Doubles';
        const legal = data.builds.filter((b) => b.format === buildFormat && Team.buildStatus(data, b, rules).legal); const team = []; const sp = new Set(), it = new Set();
        for (let i = 0; i < 400 && team.length < (size || 6); i++) {
            if (!legal.length) break;
            const b = legal[rand(legal.length)]; const s = JSON.parse(JSON.stringify(Team.slotsFromBuild(b).slot)); const k = data.species(s.species).id; const ik = (s.item || '').toLowerCase();
            if ((rules.speciesClause !== false && sp.has(k)) || (rules.itemClause !== false && ik && it.has(ik))) continue;
            sp.add(k); if (ik) it.add(ik); team.push(s);
        }
        return team;
    }

    function randomSeed() { return String(Math.floor(Math.random() * 4294967295)); }

    return { libraryBuilds, bestTeams, proSlots, proPool, savedTeams, fromPaste, fromBuildIds, Session, ReplayPlayer, BatchRun, randomAI, battleView, fieldState, revealed, monView, fieldBadges, damagePreview, movePreviews, logByTurn, randomLegalTeam, randomSeed, REPLAY_VERSION };
});
