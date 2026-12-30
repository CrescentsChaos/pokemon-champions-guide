'use strict';
/** Singles (3v3 and 6v6): the engine keeps one Pokemon per side on the field, and the setup / preview / replay screens follow. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim, slot, battle, mv, turn } = require('./helpers.js');
const S = loadSim(); const VM = require('../../js/sim/ui/viewmodel.js'); const App = require('../../js/sim/ui/app.js');

const PASS = { kind: 'pass' };
const three = () => ['Garchomp', 'Snorlax', 'Blissey'].map((n) => slot(n, { moves: ['Protect', 'Earthquake'] }));
const onField = (bt) => bt.sides.map((s) => s.active.filter(Boolean).length);
const randomBattle = (type, seed, pick) => {
    const r = new S.PRNG('singles:' + seed); const rules = S.Team.battleTypeRules(type);
    const teams = [0, 1].map((i) => ({ name: 'P' + i, slots: VM.randomLegalTeam(S.data, (n) => r.int(n), 6, rules) }));
    const bt = new S.Engine.Battle(S.env, S.data, { seed, rules, teams });
    let guard = 0;
    while (!bt.ended && guard++ < 2000) for (const s of [0, 1]) {
        if (!bt.getRequest(s)) continue;
        const res = bt.choose(s, pick(bt, s, (n) => r.int(n))); assert.ok(res.ok, res.error);
        assert.ok(Math.max(...onField(bt)) <= 1, 'one Pokemon per side');
    }
    assert.ok(bt.ended, 'battle finishes'); return bt;
};

test('singles: nothing is sent into the second position after a turn', () => {
    const bt = battle(three(), three(), { rules: { format: 'singles' } });
    assert.equal(bt.rules.bring, 3); assert.equal(bt.rules.leads, 1); assert.equal(bt.activeSlots, 1);
    turn(bt, [mv(0), PASS], [mv(0), PASS]);
    assert.equal(bt.pending.type, 'move'); assert.deepEqual(onField(bt), [1, 1]);
});

test('singles: the compact online rules field gives the full battle type', () => {
    const bt = new S.Engine.Battle(S.env, S.data, { seed: 1, rules: { tera: false, battle: 'singles6', skipValidation: true }, teams: [{ name: 'a', slots: three() }, { name: 'b', slots: three() }] });
    assert.equal(bt.rules.format, 'singles'); assert.equal(bt.rules.bring, 6); assert.equal(S.Team.battleTypeOf(bt.rules), 'singles6');
});

test('singles: Reflect halves damage (Doubles only cuts it by a third)', () => {
    const open = (format) => {
        const team = () => ['Garchomp', 'Snorlax', 'Blissey', 'Milotic'].map((n) => slot(n, { moves: ['Dragon Claw', 'Splash'] }));
        const size = format === 'singles' ? 3 : 4;
        const bt = battle(team().slice(0, size), team().slice(0, size), { seed: 7, rules: format === 'singles' ? { format, bring: 3 } : { format } });
        bt.sides[1].cond.reflect = 5;
        const target = bt.sides[1].active[0]; const hp = target.hp;
        turn(bt, format === 'singles' ? [mv(0, { side: 1, slot: 0 }), PASS] : [mv(0, { side: 1, slot: 0 }), mv(1)], format === 'singles' ? [mv(1), PASS] : [mv(1), mv(1)]);
        return hp - target.hp;
    };
    const singles = open('singles'), doubles = open('doubles');
    assert.ok(singles > 0 && singles < doubles, singles + ' should be less than ' + doubles);
});

for (const type of ['singles', 'singles6']) {
    test(type + ': random and Heuristic battles finish with no rejected choices', () => {
        for (let g = 0; g < 10; g++) randomBattle(type, g, (bt, s, rnd) => S.RandomBot.chooseRandom(bt, s, rnd));
        for (let g = 0; g < 3; g++) randomBattle(type, 100 + g, (bt, s, rnd) => S.HeuristicAI.choose(bt, s, rnd));
    });
}

class El {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this._text = ''; this.value = ''; this.checked = false; this.disabled = false; this.style = {}; }
    setAttribute(k, v) { this.attrs[k] = v; if (k === 'disabled') this.disabled = true; }
    getAttribute(k) { return this.attrs[k]; }
    appendChild(c) { this.children.push(c); return c; }
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
    set textContent(v) { this.children = []; this._text = String(v); }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
    focus() {}
    querySelector() { return null; }
    change(v) { this.value = v; (this.listeners.change || []).forEach((f) => f({ target: this })); }
    click() { if (this.disabled) return; (this.listeners.click || []).forEach((f) => f({ target: this })); }
}
const walk = (e) => [e].concat(...(e.children || []).map((c) => (c.children ? walk(c) : [c])));
const doc = { createElement: (t) => new El(t), createTextNode: (t) => ({ textContent: t }) };
const labeled = (root, label) => walk(root).find((e) => e instanceof El && e.attrs['aria-label'] === label);
const button = (root, text) => walk(root).find((e) => e instanceof El && e.tag === 'button' && e.textContent.startsWith(text));
function mkApp() {
    const root = new El('div');
    const app = new App({ doc, root, announce: new El('div'), env: S.env, data: S.data, library: [], win: {}, ai: S.HeuristicAI });
    app.seed = 'ui-singles'; app.render(); return { app, root };
}

for (const [type, bring] of [['singles', 3], ['singles6', 6]]) {
    test(type + ' UI: pick it on setup, play through the team sheet and battle, then replay it', () => {
        const { app, root } = mkApp();
        labeled(root, 'Battle type').change(type);
        assert.ok(app.lib.length && app.lib.every((b) => b.format === 'Singles'), 'Singles builds');
        app.start(); assert.deepEqual(app.errors, []);
        const bt = app.session.battle; assert.equal(S.Team.battleTypeOf(bt.rules), type);
        const req = bt.getRequest(0);
        if (type === 'singles6') {
            app.previewPick = [req.team[2].teamIdx]; app.render();
            button(root, 'Confirm').click(); // only the lead is picked
        } else {
            app.previewPick = req.team.slice(0, 3).map((t) => t.teamIdx); app.render();
            button(root, 'Confirm 3 / 3').click();
        }
        assert.deepEqual(onField(bt), [1, 1]);
        assert.equal(bt.getRequest(0).active[1], null);
        let guard = 0;
        const rng = new S.PRNG('ui:' + type);
        while (!app.session.ended && guard++ < 1000) {
            const r = app.session.submit(0, S.RandomBot.chooseRandom(bt, 0, (n) => rng.int(n))); assert.ok(r.ok, r.error); app.afterChange();
            assert.ok(Math.max(...onField(bt)) <= 1);
        }
        assert.ok(app.session.ended);
        assert.equal(bt.rules.bring, bring);
        const replay = JSON.parse(JSON.stringify(app.session.exportReplay()));
        app.loadReplay(JSON.stringify(replay)); assert.ok(app.replayer, 'replay loads');
        assert.equal(app.replayer.battle.activeSlots, 1);
    });
}

test('the battle type survives the Quick Battle hand-off and old snapshots stay Doubles', () => {
    const a = mkApp().app; a.setBattleType('singles6'); const b = mkApp().app;
    assert.equal(b.applyQuick(a.exportQuick()), true); assert.equal(b.formatRules().bring, 6);
    const old = a.exportQuick(); delete old.battleType; assert.equal(b.applyQuick(old), true); assert.equal(b.formatRules().format, 'doubles');
});
