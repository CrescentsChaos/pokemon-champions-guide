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
            const slots = group[name].map((id) => { const b = data.buildById.get(String(id)); return b ? Team.slotsFromBuild(b).slot : null; }).filter(Boolean);
            return { name, slots, validation: Team.validateTeam(data, slots) };
        });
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
            this.autoPlay();
        }
        botSide(i) { return this.mode !== 'hotseat' && i === 1; }
        humanSides() { const p = this.battle.pending; return p ? p.sides.filter((s) => !this.botSide(s) && p.got[s] === undefined) : []; }
        /** Let bots answer every request they are asked. Called after any change. */
        autoPlay() {
            let guard = 0;
            while (!this.battle.ended && this.battle.pending && guard++ < 50) {
                const p = this.battle.pending; const botTurn = p.sides.filter((s) => this.botSide(s) && p.got[s] === undefined);
                if (!botTurn.length) break;
                botTurn.forEach((s) => {
                    let c = null;
                    if (this.mode === 'ai' && this.ai) c = this.ai.choose(this.battle, s, (n) => this.botRng.int(n));
                    if (c == null) c = RandomBot.chooseRandom(this.battle, s, (n) => this.botRng.int(n));
                    const r = this.battle.choose(s, c);
                    if (!r.ok) throw new Error('bot choice rejected: ' + r.error);
                });
            }
        }
        submit(side, choice) { const r = this.battle.choose(side, choice); if (r.ok) this.autoPlay(); return r; }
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
    function revealed(bt, m) {
        const text = bt.log.map((e) => e.text).join('\n');
        return {
            ability: !!m.ability && (text.includes(m.ability) || m.mega),
            item: !!m.item && (m.itemConsumed || text.includes(m.item) || m.mega)
        };
    }
    function monView(bt, m, viewerSide) {
        if (!m) return null;
        const own = viewerSide == null || m.side === viewerSide; const rv = own ? { ability: true, item: true } : revealed(bt, m);
        return {
            uid: m.uid, side: m.side, slot: m.slot, teamIdx: m.teamIdx, name: m.name, species: m.speciesRec.Name, spriteName: m.speciesRec.Name, mega: m.mega,
            hp: own ? m.hp : undefined, maxHp: own ? m.maxHp : undefined, hpPct: hpPct(m), fainted: m.fainted,
            status: m.status, boosts: Object.fromEntries(Object.entries(m.boosts).filter(([, v]) => v !== 0)),
            types: bt.typesOf(m).slice(), terastallized: m.terastallized, teraType: m.terastallized ? m.teraType : null,
            ability: rv.ability ? m.ability : null, item: rv.item ? (m.itemConsumed ? '(' + m.item + ' used)' : m.item) : null,
            volatiles: Object.keys(m.volatiles).filter((k) => !['forced', 'choiceLock', 'abilityActive'].includes(k)),
            moves: own ? m.moves.map((x) => ({ name: x.name, pp: x.pp, maxPp: x.maxPp })) : undefined
        };
    }
    function fieldBadges(bt) {
        const f = bt.field; const out = [];
        if (f.weather) out.push({ kind: 'weather', text: f.weather + ' (' + f.weatherTurns + ')' });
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
    function battleView(bt, viewerSide) {
        return {
            turn: bt.turn, phase: bt.phase, ended: bt.ended, winner: bt.winner, seed: bt.seed, badges: fieldBadges(bt),
            sides: bt.sides.map((s, i) => ({
                idx: i, name: s.name, megaUsed: s.megaUsed, teraUsed: s.teraUsed,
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
    function randomLegalTeam(data, rand, size) {
        const legal = libraryBuilds(data, 'Doubles').filter((b) => b.legal); const team = []; const sp = new Set(), it = new Set();
        for (let i = 0; i < 400 && team.length < (size || 6); i++) {
            const b = legal[rand(legal.length)]; const s = JSON.parse(JSON.stringify(b.slot)); const k = data.species(s.species).id; const ik = (s.item || '').toLowerCase();
            if (sp.has(k) || (ik && it.has(ik))) continue; sp.add(k); if (ik) it.add(ik); team.push(s);
        }
        return team;
    }

    function randomSeed() { return String(Math.floor(Math.random() * 4294967295)); }

    return { libraryBuilds, bestTeams, savedTeams, fromPaste, fromBuildIds, Session, ReplayPlayer, battleView, monView, fieldBadges, damagePreview, movePreviews, logByTurn, randomLegalTeam, randomSeed, REPLAY_VERSION };
});
