'use strict';
/** Pro Teams picker (search by team name / Pokemon, team visible in every row, Randomize), default Heuristic opponent, and heuristic target choice. */
const test = require('node:test');
const assert = require('node:assert/strict');
const H = require('./helpers.js');
const S = H.loadSim(); const App = require('../../js/sim/ui/app.js');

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
    fire(ev) { (this.listeners[ev] || []).forEach((f) => f({ target: this })); }
    click() { if (this.disabled) return; this.fire('click'); }
}
class Txt { constructor(t) { this.t = t; } get textContent() { return this.t; } }
const walk = (e) => [e].concat(...(e.children || []).map((c) => (c.children ? walk(c) : [c])));
const doc = { createElement: (t) => new El(t), createTextNode: (t) => new Txt(t) };
const find = (root, pred) => walk(root).filter((e) => e instanceof El && pred(e));
const cls = (e, c) => (e.className || '').split(' ').includes(c);
function mkApp() {
    const root = new El('div');
    const app = new App({ doc, root, announce: new El('div'), env: S.env, data: S.data, library: [], download() {}, win: {}, ai: S.HeuristicAI });
    app.render(); return { app, root };
}
const searchBox = (root, n) => find(root, (e) => e.tag === 'input' && e.attrs.type === 'search' && e.attrs['aria-label'] === 'Search Pro Teams')[n || 0];
const search = (root, text, n) => { const b = searchBox(root, n); b.value = text; b.fire('input'); };

test('setup: the source is called "Pro Teams" and the opponent defaults to the Heuristic AI', () => {
    const { app, root } = mkApp();
    assert.ok(root.textContent.includes('Pro Teams')); assert.ok(!/best team/i.test(root.textContent), 'no "best team" wording left in the setup screen');
    assert.equal(app.mode, 'ai'); assert.equal(app.aiKind, 'heuristic');
    const opp = find(root, (e) => e.tag === 'select' && e.attrs['aria-label'] === 'Opponent type')[0];
    assert.equal(opp.value, 'ai:heuristic');
    app.start(); assert.equal(app.screen, 'preview', app.errors.join('; '));
});

test('Pro Teams list: paginated by 20 per page, shows sprites and names, and search filters by team name and by Pokemon', () => {
    const { app, root } = mkApp(); const total = app.best.length; assert.ok(total > 5);
    const pageRows = Math.min(20, total);
    let r = find(root, (e) => cls(e, 'sim-pro-row')); assert.equal(r.length, pageRows * 2, 'both pickers list one page of Pro Teams (up to 20)');
    const first = r[0]; assert.ok(find(first, (e) => e.tag === 'img').length >= 4, 'sprites are shown in the row');
    assert.ok(app.best[0].slots.every((x) => first.textContent.includes(x.species)), 'species names are shown in the row');
    if (total > 20) {
        const nextBtn = find(root, (e) => e.tag === 'button' && e.attrs['aria-label'] === 'Pro Teams page next')[0];
        assert.ok(nextBtn, 'next page button is rendered when teams exceed page size');
        nextBtn.click();
        assert.equal(find(root, (e) => cls(e, 'sim-pro-row')).length, Math.min(20, total - 20) + pageRows, 'side 0 shows page 2 teams');
        const prevBtn = find(root, (e) => e.tag === 'button' && e.attrs['aria-label'] === 'Pro Teams page previous')[0];
        prevBtn.click();
    }
    // by Pokemon
    const sp = app.best.map((b) => b.slots.map((x) => x.species)).flat().find((x) => app.best.filter((b) => b.slots.some((y) => y.species === x)).length < total);
    search(root, sp.toLowerCase(), 0);
    r = find(root, (e) => cls(e, 'sim-pro-row'));
    const expect = Math.min(20, app.best.filter((b) => b.slots.some((x) => x.species === sp) || b.name.toLowerCase().includes(sp.toLowerCase())).length);
    assert.equal(r.length, expect + pageRows, 'side 0 filtered to the teams with ' + sp + ', side 1 untouched');
    // by team name (case / punctuation ignored)
    search(root, 'BIG six', 0); r = find(root, (e) => cls(e, 'sim-pro-row'));
    assert.ok(r.some((x) => x.textContent.includes('Big Six')));
    // no match
    search(root, 'zzzzqqqq', 0); assert.ok(root.textContent.includes('No Pro Teams match'));
    // several words must all match
    search(root, 'big six zzzz', 0); assert.ok(root.textContent.includes('No Pro Teams match'));
    search(root, '', 0); assert.equal(find(root, (e) => cls(e, 'sim-pro-row')).length, pageRows * 2);
});

test('Pro Teams list: choosing a row selects that team, updates the preview below and the battle uses it', () => {
    const { app, root } = mkApp();
    const k = app.best.findIndex((b, i) => i > 0 && b.validation.ok);
    const radio = find(root, (e) => e.tag === 'input' && e.attrs.type === 'radio' && e.attrs.name === 'pro-team-0' && e.value === String(k))[0];
    radio.checked = true; radio.fire('change');
    assert.equal(app.sel[0].best, k);
    assert.ok(find(root, (e) => cls(e, 'sim-pro-row') && cls(e, 'selected')).some((e) => e.textContent.includes(app.best[k].name)));
    assert.ok(root.textContent.includes(app.best[k].slots[0].species));
    app.start(); assert.equal(app.screen, 'preview'); assert.equal(app.teamNames[0], app.best[k].name);
});

test('Randomize: picks a legal Pro Team different from the current one, clears the search and works for both sides', () => {
    const { app, root } = mkApp();
    const btn = (n) => find(root, (e) => e.tag === 'button' && e.attrs['aria-label'] === 'Pick a random Pro Team')[n];
    assert.equal(find(root, (e) => e.tag === 'button' && e.attrs['aria-label'] === 'Pick a random Pro Team').length, 2);
    const seen = new Set();
    for (let i = 0; i < 25; i++) {
        const before = app.sel[0].best; search(root, 'zz', 0); btn(0).click();
        assert.notEqual(app.sel[0].best, before); assert.ok(app.best[app.sel[0].best].validation.ok); assert.equal(app.sel[0].proq, ''); seen.add(app.sel[0].best);
    }
    assert.ok(seen.size > 3, 'varies');
    btn(1).click(); assert.ok(app.best[app.sel[1].best].validation.ok);
    app.start(); assert.equal(app.screen, 'preview', app.errors.join('; '));
});

test('heuristic AI: does not fire a move that Lightning Rod / Storm Drain would pull onto an absorbing foe', () => {
    const ev = { hp: 2, atk: 32, spa: 32, def: 0, spd: 0, spe: 32 }; const mk = (sp, moves) => H.slot(sp, { moves, nature: 'Hardy', evs: ev });
    const fill = () => [mk('Blissey', ['Tackle']), mk('Chansey', ['Tackle'])];
    const bt = H.battle([mk('Jolteon', ['Thunderbolt', 'Shadow Ball']), mk('Snorlax', ['Splash']), ...fill()], [mk('Gyarados', ['Tackle']), mk('Sceptile-Mega', ['Tackle']), ...fill()], { seed: 3 });
    const d = S.HeuristicAI.choose(bt, 0, () => 0); const req = bt.getRequest(0);
    assert.equal(req.active[0].moves[d[0].moveIndex].name, 'Shadow Ball');
    S.HeuristicAI.withFlags({ targeting: false }, () => { const o = S.HeuristicAI.choose(bt, 0, () => 0); assert.equal(req.active[0].moves[o[0].moveIndex].name, 'Thunderbolt', 'the old scoring walked into it'); });
});

test('heuristic AI: aims a single-target move at the foe it hurts most and finishes a nearly dead foe with the other attacker', () => {
    const ev = { hp: 2, atk: 32, spa: 32, def: 0, spd: 0, spe: 32 }; const mk = (sp, moves) => H.slot(sp, { moves, nature: 'Hardy', evs: ev });
    const fill = () => [mk('Blissey', ['Tackle']), mk('Chansey', ['Tackle'])];
    const aim = (foes, hp) => { const bt = H.battle([mk('Blastoise', ['Hydro Pump']), mk('Snorlax', ['Splash']), ...fill()], [...foes, ...fill()], { seed: 3, rules: { bring: 2 } }); if (hp) bt.sides[1].active[0].hp = hp; return S.HeuristicAI.choose(bt, 0, () => 0)[0].target.slot; };
    assert.equal(aim([mk('Charizard', ['Tackle']), mk('Venusaur', ['Tackle'])]), 0, 'Water into the Fire type in slot 0');
    assert.equal(aim([mk('Venusaur', ['Tackle']), mk('Charizard', ['Tackle'])]), 1, 'Water into the Fire type in slot 1');
    const bt = H.battle([mk('Garchomp', ['Dragon Claw']), mk('Salamence', ['Dragon Claw']), ...fill()], [mk('Dragonite', ['Tackle']), mk('Dragonite', ['Tackle']), ...fill()], { seed: 3, rules: { bring: 2 } });
    bt.sides[1].active[0].hp = 10; const d = S.HeuristicAI.choose(bt, 0, () => 0);
    assert.deepEqual(d.map((x) => x.target.slot).sort(), [0, 1], 'one attacker finishes the weak foe, the other hits the healthy one');
});
