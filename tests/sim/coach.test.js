'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim } = require('./helpers.js');
const S = loadSim();
const VM = require('../../js/sim/ui/viewmodel.js');
const Coach = require('../../js/sim/ai/coach.js');
const App = require('../../js/sim/ui/app.js');

const setup = (mode, seed) => {
    const teams = VM.bestTeams(S.data, 'Doubles').filter((b) => b.validation.ok);
    return {
        seed: seed || 'coach-test-1',
        mode: mode || 'ai',
        rules: { tera: true },
        teams: [
            { name: 'You', slots: teams[0].slots },
            { name: 'Opponent', slots: teams[1].slots }
        ]
    };
};

test('Live Coach PRNG & Battle Isolation: Coach ON vs OFF produces byte-for-byte identical battle logs', async () => {
    const cfg = setup('ai', 'iso-seed-42');
    const sOff = new VM.Session(S.env, S.data, cfg, { ai: S.HeuristicAI });
    const sOn = new VM.Session(S.env, S.data, cfg, { ai: S.HeuristicAI });
    const coach = new Coach({ env: S.env, data: S.data, setup: cfg, side: 0, mode: 'hint', coachAi: S.HeuristicAI, oppAi: S.HeuristicAI });
    coach.startShadow();

    const rng1 = new S.PRNG('player:iso');
    const rng2 = new S.PRNG('player:iso');
    let guard = 0;
    while (!sOff.ended && guard++ < 500) {
        const c1 = S.RandomBot.chooseRandom(sOff.battle, 0, (n) => rng1.int(n));
        sOff.submit(0, c1);

        await coach.prepareDecision(sOn.battle.choiceHistory);
        const histBefore = sOn.battle.choiceHistory.slice();
        const c2 = S.RandomBot.chooseRandom(sOn.battle, 0, (n) => rng2.int(n));
        await coach.recordPlayerChoice(histBefore, c2);
        sOn.submit(0, c2);
        await coach.stepShadow(2);
    }

    assert.equal(sOn.exportLog(true), sOff.exportLog(true), 'live battle log must be identical whether Coach runs or not');
    const rep = await coach.finishAll();
    assert.equal(rep.shadow.finished, true, 'shadow battle completed on same seed');
    assert.ok(rep.totalDecisions > 0, 'evaluated player move decisions');
    assert.ok(rep.shadow.replay && rep.shadow.replay.choices.length > 0, 'exported Coach shadow replay');

    // Verify Coach shadow replay plays cleanly through ReplayPlayer on same seed
    const rp = new VM.ReplayPlayer(S.env, S.data, rep.shadow.replay);
    rp.finish();
    assert.equal(rp.battle.winner, rep.shadow.winner);
    coach.cancel();
});

test('Live Coach Shadow Route & Verdict Accuracy: Heuristic AI finds winning line vs Random Bot and flags poor vs top plays', async () => {
    const cfg = setup('random', 'coach-win-route-7');
    const coach = new Coach({ env: S.env, data: S.data, setup: cfg, side: 0, mode: 'silent', coachAi: S.HeuristicAI, oppAi: VM.randomAI });
    coach.startShadow();

    // Feed Coach's own recommended play on preview & Turn 1 -> must be classified Best with delta 0
    const s = new VM.Session(S.env, S.data, cfg, { ai: VM.randomAI });
    const pvAn = await coach.prepareDecision(s.battle.choiceHistory);
    assert.ok(pvAn && pvAn.bestDecision && pvAn.bestDecision.length === 4);
    const pvHist = s.battle.choiceHistory.slice();
    await coach.recordPlayerChoice(pvHist, pvAn.bestDecision);
    s.submit(0, pvAn.bestDecision);

    const t1An = await coach.prepareDecision(s.battle.choiceHistory);
    assert.ok(t1An && t1An.topOptions.length >= 1);
    const t1Hist = s.battle.choiceHistory.slice();
    await coach.recordPlayerChoice(t1Hist, t1An.bestDecision);
    s.submit(0, t1An.bestDecision);

    const rep = await coach.finishAll();
    assert.equal(rep.preview.verdict, 'Best');
    assert.equal(rep.turns[1].verdict, 'Best');
    assert.equal(rep.shadow.finished, true);
    assert.equal(rep.shadow.winner, 0, 'Coach AI on same seed beats Random Bot cleanly');
    coach.cancel();
});

test('Live Coach hidden-info parity: unrevealed foe moves/items/abilities do not alter Turn 1 Coach recommendation', async () => {
    const cfg1 = setup('ai', 'coach-hidden-1');
    const cfg2 = JSON.parse(JSON.stringify(cfg1));
    // Change opponent hidden item/EVs/moves legally while preserving species
    const altItems = S.data.items.filter((i) => i.inChampions === true && !S.data.megaStones.has(S.data.norm(i.name))).slice(0, 6).map((i) => i.name);
    cfg2.teams[1].slots.forEach((sl, idx) => {
        const sp = S.data.species(sl.species);
        const abs = Array.isArray(sp.Ability) ? sp.Ability : [sp.Ability];
        sl.ability = abs[abs.length - 1];
        sl.item = altItems[idx] || '';
        sl.evs = { hp: 32, atk: 0, def: 32, spa: 0, spd: 2, spe: 0 };
        sl.nature = 'Relaxed';
        sl.moves = [sl.moves[0]];
    });
    const bt1 = new S.Engine.Battle(S.env, S.data, { seed: cfg1.seed, rules: cfg1.rules, teams: cfg1.teams });
    const bt2 = new S.Engine.Battle(S.env, S.data, { seed: cfg2.seed, rules: cfg2.rules, teams: cfg2.teams });
    bt1.choose(0, [0, 1, 2, 3]); bt1.choose(1, [0, 1, 2, 3]);
    bt2.choose(0, [0, 1, 2, 3]); bt2.choose(1, [0, 1, 2, 3]);

    const c1 = new Coach({ env: S.env, data: S.data, setup: cfg1, side: 0, coachAi: S.HeuristicAI });
    const c2 = new Coach({ env: S.env, data: S.data, setup: cfg2, side: 0, coachAi: S.HeuristicAI });
    const a1 = await c1.prepareDecision(bt1.choiceHistory);
    const a2 = await c2.prepareDecision(bt2.choiceHistory);
    assert.equal(a1.bestKey, a2.bestKey, 'unrevealed opponent sets must not leak into Coach recommendation');
});

test('Live Coach Hybrid AI integration: HybridAI.analyze returns ranked candidates and Coach consumes them seamlessly', async () => {
    const fs = require('node:fs');
    const path = require('node:path');
    const hybDir = path.join(__dirname, '..', '..', 'js', 'sim', 'ai', 'hybrid');
    const WorkerSearch = require('../../js/sim/ai/hybrid/searchWorker.js');
    const prevDoc = global.document, prevFetch = global.fetch, prevWorker = global.Worker;
    global.window = global;
    global.Sim = global.Sim || {};
    global.Sim.HeuristicAI = S.HeuristicAI;
    global.Sim.BattleCalc = S.env.BC;
    global.Sim.Data = S.data;
    global.document = { currentScript: { src: 'http://localhost/js/sim/ai/hybrid/hybrid.js' } };
    global.fetch = async (url) => {
        const fname = path.basename(String(url));
        const body = fs.readFileSync(path.join(hybDir, fname), 'utf8');
        return { json: async () => JSON.parse(body) };
    };
    global.Worker = class {
        postMessage(d) {
            queueMicrotask(() => {
                WorkerSearch.setNet(d.net || null);
                const result = WorkerSearch.run(d);
                if (this.onmessage) this.onmessage({ data: { id: d.id, result } });
            });
        }
    };
    global.HYBRID_SEARCH = WorkerSearch;
    require('../../js/sim/ai/hybrid/usage.js');
    require('../../js/sim/ai/hybrid/beliefTracker.js');
    delete require.cache[require.resolve('../../js/sim/ai/hybrid/hybrid.js')];
    require('../../js/sim/ai/hybrid/hybrid.js');
    try {
        await new Promise((r) => setTimeout(r, 20)); // let mocked fetches resolve priors/weights/usage
        assert.equal(typeof global.Sim.HybridAI.analyze, 'function');

        const cfg = setup('ai', 'coach-hyb-1');
        const bt = new S.Engine.Battle(S.env, S.data, { seed: cfg.seed, rules: cfg.rules, teams: cfg.teams });
        const c = new Coach({ env: S.env, data: S.data, setup: cfg, side: 0, coachAi: global.Sim.HybridAI });
        const pv = await c.prepareDecision(bt.choiceHistory);
        assert.ok(pv && pv.bestDecision.length === 4, 'Hybrid Coach analyzes team preview');
        bt.choose(0, pv.bestDecision);
        bt.choose(1, [0, 1, 2, 3]);
        const mv = await c.prepareDecision(bt.choiceHistory);
        assert.ok(mv && mv.topOptions.length >= 1, 'Hybrid Coach analyzes turn 1 moves cleanly');
        assert.ok(mv.winProb > 0 && mv.winProb < 1, 'returns calibrated win probability: ' + mv.winProb);
        c.cancel();
    } finally {
        global.document = prevDoc; global.fetch = prevFetch; global.Worker = prevWorker;
    }
});

test('Live Coach UI visibility & post-match report: hidden in silent mode during play, collapsed toggle in hint mode, and full analysis on result', async () => {
    class El {
        constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this._text = ''; this.value = ''; this.checked = false; this.disabled = false; }
        setAttribute(k, v) { this.attrs[k] = v; if (k === 'disabled') this.disabled = true; }
        getAttribute(k) { return this.attrs[k]; }
        appendChild(c) { this.children.push(c); return c; }
        addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
        set textContent(v) { this.children = []; this._text = String(v); }
        get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
        focus() {}
        querySelector() { return null; }
        click() { if (!this.disabled) (this.listeners.click || []).forEach((f) => f({ target: this })); }
    }
    class Txt { constructor(t) { this.t = t; } get textContent() { return this.t; } }
    const walk = (e) => [e].concat(...(e.children || []).map((c) => (c.children ? walk(c) : [c])));
    const doc = { createElement: (t) => new El(t), createTextNode: (t) => new Txt(t) };

    const root = new El('div');
    const app = new App({ doc, root, announce: new El('div'), env: S.env, data: S.data, library: [], download: () => {}, win: {} });
    app.coachMode = 'silent';
    app.seed = 'coach-ui-1';
    app.start();
    // During Team Preview in silent mode -> NO coach hint UI
    assert.equal(walk(root).some((e) => e instanceof El && (e.className || '').includes('bx-coach-btn')), false, 'hidden in silent mode');
    app.go('setup');

    // Switch to hint mode -> Coach Hint button present, hint box collapsed until clicked
    app.coachMode = 'hint';
    app.start();
    const hintBtn = walk(root).find((e) => e instanceof El && e.tag === 'button' && (e.className || '').includes('bx-coach-btn'));
    assert.ok(hintBtn, 'Coach Hint button visible in optional hint mode');
    assert.equal(walk(root).some((e) => e instanceof El && (e.className || '').includes('bx-coach-hint')), false, 'hint drawer collapsed by default');
    hintBtn.click();
    assert.equal(walk(root).some((e) => e instanceof El && (e.className || '').includes('bx-coach-hint')), true, 'hint drawer opens when clicked');

    // Finish the game quickly & verify Coach post-match analysis panel renders on result screen
    app.submit(0, [0, 1, 2, 3]);
    let guard = 0;
    while (!app.session.ended && guard++ < 400) {
        const ch = S.RandomBot.chooseRandom(app.session.battle, 0, () => 0);
        app.submit(0, ch);
    }
    assert.equal(app.screen, 'result');
    await app.coach.finishAll();
    const reportEl = walk(root).find((e) => e instanceof El && (e.className || '').includes('sim-coach-report'));
    assert.ok(reportEl, 'post-match analysis panel rendered on result screen');
    assert.ok(reportEl.textContent.includes('Move Accuracy'), 'shows Move Accuracy KPI');
    const watchBtn = walk(reportEl).find((e) => e instanceof El && e.tag === 'button' && (e.textContent.includes('Watch Winning Route Replay') || e.textContent.includes('Watch Best Line Replay')));
    assert.ok(watchBtn, 'shows Coach replay button after search');
    watchBtn.click();
    assert.equal(app.screen, 'replay', 'clicking Coach replay button launches ReplayPlayer on Coach seed route');
    if (app.coach) app.coach.cancel();
});

test('Live Coach win-route search: when initial default rollout loses, Coach searches alternative leads/turns on the same seed and finds a win', async () => {
    const teams = VM.bestTeams(S.data, 'Doubles').filter((b) => b.validation.ok);
    const cfg = {
        seed: 'search-win-test-3',
        mode: 'ai',
        rules: { tera: true },
        teams: [{ name: 'You', slots: teams[0].slots }, { name: 'Opponent', slots: teams[1].slots }]
    };
    // Make a deterministic coach whose default Turn-0 preview / choice intentionally throws (switches to weak line) vs a Random/Heuristic opp,
    // verify _findWinningRoute overrides it and discovers a winning route!
    const throwingCoach = {
        name: 'Throwing-First',
        choose: (bt, side, rand) => {
            const req = bt.getRequest(side);
            if (req.type === 'preview') return [5, 4, 3, 2]; // worst default preview
            return S.RandomBot.chooseRandom(bt, side, rand);
        }
    };
    const coach = new Coach({ env: S.env, data: S.data, setup: cfg, side: 0, mode: 'silent', coachAi: throwingCoach, oppAi: VM.randomAI });
    coach.startShadow();
    const rep = await coach.finishAll();
    assert.equal(rep.shadow.finished, true);
    assert.equal(rep.shadow.won, true, 'win-route search must recover from a losing default line and find a winning route: ' + rep.shadow.comparison);
    assert.ok(rep.shadow.tried >= 2, 'explored alternative route(s): tried=' + rep.shadow.tried);
    const rp = new VM.ReplayPlayer(S.env, S.data, rep.shadow.replay);
    rp.finish();
    assert.equal(rp.battle.winner, 0, 'discovered Coach replay genuinely wins on the exact same seed');
    coach.cancel();
});
