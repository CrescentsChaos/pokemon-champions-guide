'use strict';
/** AI-vs-AI batch simulation: the headless BatchRun (viewmodel.js) and the "Batch simulation" card on the setup screen (fake DOM, no browser). */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim } = require('./helpers.js');
const S = loadSim(); const VM = require('../../js/sim/ui/viewmodel.js'); const App = require('../../js/sim/ui/app.js');

class El {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this._text = ''; this.value = ''; this.checked = false; this.disabled = false; }
    setAttribute(k, v) { this.attrs[k] = v; if (k === 'disabled') this.disabled = true; }
    appendChild(c) { this.children.push(c); return c; }
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
    set textContent(v) { this.children = []; this._text = String(v); }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
    focus() {}
    querySelector() { return null; }
    click() { if (this.disabled) return; (this.listeners.click || []).forEach((f) => f({ target: this })); }
}
class Txt { constructor(t) { this.t = t; } get textContent() { return this.t; } }
const walk = (e) => [e].concat(...(e.children || []).map((c) => (c.children ? walk(c) : [c])));
const doc = { createElement: (t) => new El(t), createTextNode: (t) => new Txt(t) };
const button = (root, text) => walk(root).find((e) => e instanceof El && e.tag === 'button' && e.textContent.includes(text));
const labeled = (root, label) => walk(root).find((e) => e instanceof El && e.attrs['aria-label'] === label);
const mkTeam = (k) => VM.randomLegalTeam(S.data, (n) => (k = (k * 1103515245 + 12345) & 0x7fffffff) % n, 6);
const mkRun = (o) => new VM.BatchRun(S.env, S.data, Object.assign({ team: { name: 'Mine', slots: mkTeam(1) }, opponents: [{ name: 'A', slots: mkTeam(2) }, { name: 'B', slots: mkTeam(3) }], n: 12, seed: 'b1', ai: S.HeuristicAI }, o || {}));

test('batch: plays exactly n matches, results add up, sides alternate, opponents split evenly', () => {
    const run = mkRun({ n: 12 }); run.step(1e9); const sm = run.summary();
    assert.equal(run.finished, true); assert.equal(sm.done, 12); assert.equal(sm.firstError, null);
    assert.equal(sm.overall.wins + sm.overall.losses + sm.overall.ties, 12);
    sm.rows.forEach((r) => { assert.equal(r.played, 6); assert.equal(r.wins + r.losses + r.ties, 6); });
    const sides = run.matches.filter((m) => m.opponent === 'A').map((m) => m.ourSide); assert.deepEqual(sides.slice(0, 4), [0, 1, 0, 1]);
    assert.ok(sm.overall.avgTurns > 1);
});

test('batch: reproducible from the seed; different seed differs; n is clamped; step() is incremental', () => {
    const a = mkRun({ n: 8 }); a.step(1e9); const b = mkRun({ n: 8 }); while (!b.finished) b.step(0);
    assert.deepEqual(a.matches, b.matches);
    const c = mkRun({ n: 8, seed: 'other' }); c.step(1e9); assert.notDeepEqual(a.matches.map((m) => m.turns), c.matches.map((m) => m.turns));
    assert.equal(mkRun({ n: 99999 }).total, 99999); assert.equal(mkRun({ n: 0 }).total, 1); assert.equal(mkRun({ n: 'x' }).total, 1);
    const d = mkRun({ n: 5 }); assert.equal(d.step(0), 1); assert.equal(d.done, 1);
});

test('batch: refuses to start without the AI, an empty team or no opponents', () => {
    assert.throws(() => mkRun({ ai: null }), /not loaded/);
    assert.throws(() => mkRun({ team: { name: 'x', slots: [] } }), /empty/);
    assert.throws(() => mkRun({ opponents: [] }), /No opponent/);
});

function mkApp(withAi) {
    const root = new El('div'); const announce = new El('div');
    const app = new App({ doc, root, announce, env: S.env, data: S.data, library: [], win: {}, ai: withAi === false ? null : S.HeuristicAI });
    app.seed = 'ui-batch'; app.render(); return { app, root, announce };
}

test('batch UI: the setup screen has the card; running N matches fills the results table and announces the result', () => {
    const { app, root, announce } = mkApp(); assert.ok(root.textContent.includes('Batch simulation (AI vs AI)'));
    assert.ok(app.best.length > 0, 'needs best teams in the data');
    app.sel[0].mode = 'random'; app.roll(0); app.batch.n = 10; app.batch.opp = 'all';
    button(root, 'Run simulation').click(); assert.equal(app.batch.running, true);
    let guard = 0; while (!app.stepBatch(1e9) && guard++ < 100);
    assert.equal(app.batch.running, false);
    app.batch.oppSort = { key: 'played', dir: -1 }; app.renderBatch();
    const txt = app.batchEl.textContent; const played = app.batch.run.summary().rows.filter((r) => r.played > 0);
    assert.match(txt, /Finished: 10 \/ 10 matches/); assert.ok(txt.includes('Win rate') && txt.includes('Avg turns'));
    played.forEach((r) => assert.ok(txt.includes(r.name), r.name + ' missing from the results'));
    assert.equal(played.reduce((n, r) => n + r.played, 0), 10);
    assert.match(announce.textContent, /Batch finished: \d+ wins, \d+ losses, \d+ ties/);
    assert.equal(app.batch.run.summary().overall.played, 10);
});

test('opponent Pro Team titles provide a trainer name and batch opponents are searchable', () => {
    const { app: searchApp, root } = mkApp();
    assert.equal(searchApp.trainerName("treinadorzard's team (Intimidators Champions Challenge #11)"), 'treinadorzard');
    assert.equal(searchApp.trainerName('Pasted team'), 'Opponent');
    const query = labeled(root, 'Search opponent teams');
    assert.ok(query, 'batch setup should provide an opponent search field');
    query.value = 'treinadorzard';
    query.listeners.input[0]();
    const select = labeled(root, 'Opponent Pro Teams');
    assert.ok(select.children.some((option) => option.value === String(searchApp.best.findIndex((team) => team.name === "treinadorzard's team (Intimidators Champions Challenge #11)"))));
    assert.equal(select.children.filter((option) => option.tag === 'option').length, 2, 'search filters the list to its matching team plus All');

    const { app } = mkApp();
    const legalIdx = app.best.findIndex((team) => team.validation.ok);
    assert.ok(legalIdx >= 0);
    app.best[legalIdx].name = "treinadorzard's team (Intimidators Champions Challenge #11)";
    app.sel[1].best = legalIdx;
    app.sel[0].mode = 'random'; app.roll(0);
    app.coachMode = 'off';
    app.start();
    assert.equal(app.session.battle.sides[1].name, 'treinadorzard');
});

test('batch UI: one chosen best team; cancel stops early; bad team and missing AI show a message instead of running', () => {
    const { app } = mkApp(); app.sel[0].mode = 'random'; app.roll(0); app.batch.n = 6; app.batch.opp = '0';
    app.startBatch(); app.stepBatch(1e9); assert.equal(app.batch.run.opps.length, 1); assert.equal(app.batch.run.summary().done, 6);
    app.batch.opp = 'all'; app.batch.n = 40; app.startBatch(); app.stepBatch(0); app.cancelBatch();
    assert.equal(app.batch.running, false); assert.ok(app.batch.run.summary().done < 40 && app.batch.run.summary().finished);
    const bad = mkApp(); bad.app.sel[0].mode = 'paste'; bad.app.sel[0].paste = ''; bad.app.startBatch();
    assert.equal(bad.app.batch.running, false); assert.match(bad.app.batch.error, /Your team is not ready/);
    const noAi = mkApp(false); noAi.app.startBatch(); assert.match(noAi.app.batch.error, /not loaded/);
    assert.ok(noAi.root.textContent.includes('not loaded'));
});

test('batch: team statistics add up and random seeds differ per battle', () => {
    const run = mkRun({ n: 8, randomSeeds: true }); run.step(1e9);
    assert.equal(new Set(run.matches.map((m) => m.seed)).size, 8);
    const mine = run.teamStats[0]; const sum = (k) => mine.mons.reduce((s, m) => s + m[k], 0);
    assert.equal(mine.games, 8); assert.equal(sum('led'), 16); assert.equal(sum('brought'), 32); assert.equal(sum('benched'), 16);
    assert.ok(sum('dealt') > 0 && sum('taken') > 0);
});
