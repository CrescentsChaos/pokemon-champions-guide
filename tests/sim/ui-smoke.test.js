'use strict';
/**
 * Renders every Simulator screen with a minimal fake DOM and plays whole battles by CLICKING the rendered buttons.
 * This catches runtime errors and unreachable controls; it is NOT a visual test (no browser is available in the test environment).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadSim } = require('./helpers.js');
const S = loadSim(); const App = require('../../js/sim/ui/app.js');

class El {
    constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this._text = ''; this.value = ''; this.checked = false; this.disabled = false; }
    setAttribute(k, v) { this.attrs[k] = v; if (k === 'disabled') this.disabled = true; }
    getAttribute(k) { return this.attrs[k]; }
    appendChild(c) { this.children.push(c); return c; }
    addEventListener(ev, fn) { (this.listeners[ev] = this.listeners[ev] || []).push(fn); }
    set textContent(v) { this.children = []; this._text = String(v); }
    get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
    insertAdjacentHTML() {}
    focus() { this.focused = true; }
    querySelector(sel) { const m = /^\[([a-z-]+)\]$/.exec(sel); return m ? walk(this).find((e) => e.attrs && e.attrs[m[1]] !== undefined) || null : null; }
    click() { if (this.disabled) return; (this.listeners.click || []).forEach((f) => f({ target: this })); if (this.tag === 'input' && this.attrs.type === 'checkbox') { this.checked = !this.checked; (this.listeners.change || []).forEach((f) => f({ target: this })); } }
}
class Txt { constructor(t) { this.t = t; } get textContent() { return this.t; } }
const walk = (e) => [e].concat(...(e.children || []).map((c) => (c.children ? walk(c) : [c])));
const doc = { createElement: (t) => new El(t), createTextNode: (t) => new Txt(t) };
const find = (root, pred) => walk(root).filter((e) => e instanceof El && pred(e));
const buttons = (root, cls) => find(root, (e) => e.tag === 'button' && (e.className || '').split(' ').includes(cls) && !e.disabled);
const byText = (root, text) => find(root, (e) => e.tag === 'button' && e.textContent.includes(text) && !e.disabled)[0];

function mkApp(mode) {
    const root = new El('div'); const announce = new El('div'); const downloads = [];
    const app = new App({ doc, root, announce, env: S.env, data: S.data, library: [{ id: 1, name: 'Test team', paste: 'Garchomp @ Leftovers\nAbility: Rough Skin\n- Protect' }], download: (n, t) => downloads.push([n, t]), win: {} });
    app.mode = mode; app.seed = 'smoke-' + mode; app.sel.forEach((s) => { s.mode = 'random'; }); app.roll(0); app.roll(1);
    return { app, root, announce, downloads };
}
function playUi(app, root, guard) {
    let n = 0;
    while (app.screen !== 'result' && n++ < (guard || 800)) {
        if (app.screen === 'preview') {
            if (app.session.mode === 'hotseat' && byText(root, 'show my team')) byText(root, 'show my team').click();
            for (let k = 0; k < 4; k++) buttons(root, 'sim-pick').filter((b) => b.attrs['aria-pressed'] === 'false')[0].click();
            find(root, (e) => e.tag === 'button' && e.textContent.startsWith('Confirm'))[0].click();
        } else if (app.screen === 'battle') {
            const pass = find(root, (e) => e.tag === 'button' && e.textContent.startsWith('I am '))[0]; if (pass) { pass.click(); continue; }
            const slots = find(root, (e) => e.tag === 'fieldset' && (e.className || '') === 'sim-slot');
            for (let i = 0; i < slots.length; i++) {
                const cur = find(root, (e) => e.tag === 'fieldset' && (e.className || '') === 'sim-slot')[i];
                const mv = buttons(cur, 'move-btn')[0] || buttons(cur, 'bench-btn')[0]; assert.ok(mv, 'every slot must offer an enabled action');
                mv.click(); const t = buttons(root, 'target-btn')[0]; if (t) t.click();
            }
            const c = buttons(root, 'confirm-btn')[0]; assert.ok(c, 'confirm button must become enabled'); c.click();
        } else assert.fail('unexpected screen ' + app.screen);
    }
    assert.equal(app.screen, 'result', 'battle should end');
}

test('setup screen renders both pickers, every source mode, and start validates', () => {
    const { app, root } = mkApp('random'); app.render();
    assert.ok(root.textContent.includes('Battle setup')); assert.ok(root.textContent.includes('Your team'));
    assert.equal(app.formatConfig.tera, false, 'Terastallization should be off by default');
    const format = find(root, (e) => e.tag === 'select' && e.attrs['aria-label'] === 'Battle format')[0];
    format.value = 'anything-goes'; format.listeners.change[0]();
    assert.equal(app.formatConfig.tera, false); assert.equal(app.formatConfig.itemClause, false); assert.equal(app.formatConfig.speciesClause, false);
    assert.equal(app.formatConfig.allowNonChampions, true);
    assert.ok(app.formatConfig.availablePokemon.includes('Bulbasaur'));
    assert.equal(app.exportQuick().formatConfig.allowNonChampions, true);
    app.start(); assert.equal(app.session.setup.rules.tera, false); assert.equal(app.session.setup.rules.itemClause, false);
    app.go('setup');
    ['library', 'saved', 'paste', 'best', 'random'].forEach((m) => { app.sel[0].mode = m; app.render(); assert.ok(root.textContent.length > 100, m); });
    app.sel[0].mode = 'paste'; app.sel[0].paste = 'nonsense'; app.start(); assert.equal(app.screen, 'setup'); assert.ok(app.errors.length > 0); app.render(); assert.ok(root.textContent.includes('Fix these first'));
    app.sel[0].mode = 'library'; app.sel[0].ids = [String(S.data.builds.find((b) => S.Team.buildStatus(S.data, b).legal).id)]; app.render();
    assert.ok(find(root, (e) => e.tag === 'input' && e.attrs.type === 'checkbox' && e.disabled).length > 0, 'illegal builds are shown disabled');
});

test('homepage battle mode picker opens the matching Ranked vs AI and Online setup', () => {
    const App = require('../../js/sim/ui/app.js');
    const previousSim = globalThis.Sim;
    globalThis.Sim = { App, ViewModel: require('../../js/sim/ui/viewmodel.js') };
    try {
        require('../../js/sim/ui/quick-battle.js');
        const QuickApp = globalThis.QuickBattle.define();
        const root = { children: [], replaceChildren(child) { this.children = [child]; }, querySelector() { return null; } };
        const win = { location: { href: '' } };
        const app = new QuickApp({ doc, root, env: S.env, data: S.data, win });
        app.homeMode = 'ranked'; app.render();
        assert.ok(root.children[0].textContent.includes('Ladder vs AI'));
        byText(root.children[0], 'Open Ladder vs AI').click();
        assert.equal(win.location.href, 'simulator/?mode=ranked');

        byText(root.children[0], 'Online').click();
        assert.ok(root.children[0].textContent.includes('Online battles'));
        byText(root.children[0], 'Open Online setup').click();
        assert.equal(win.location.href, 'simulator/?mode=online');
        byText(root.children[0], 'Quick Battle').click();
        assert.ok(root.children[0].textContent.includes('Start battle'));
    } finally {
        if (previousSim === undefined) delete globalThis.Sim; else globalThis.Sim = previousSim;
    }
});

test('custom battle formats persist their rules and available Pokemon', () => {
    const { app, root } = mkApp('random');
    const saved = new Map();
    app.win.localStorage = { getItem: (key) => saved.get(key) || null, setItem: (key, value) => saved.set(key, value) };
    app.formatConfig = { name: 'Custom format', tera: true, itemClause: false, speciesClause: false, allowNonChampions: true, availablePokemon: ['Bulbasaur'] };
    app.saveFormat('Test Anything Goes');
    const restored = new App({ doc, root: new El('div'), announce: new El('div'), env: S.env, data: S.data, win: app.win });
    const format = restored.savedFormats[0];
    assert.equal(format.name, 'Test Anything Goes');
    assert.equal(format.tera, true);
    assert.equal(format.allowNonChampions, true);
    assert.deepEqual(format.availablePokemon, ['Bulbasaur']);
    assert.deepEqual(restored.presetFormat('saved:' + format.id).availablePokemon, ['Bulbasaur']);
});

test('Terastallization can be enabled explicitly and displays a usable control', () => {
    const { app, root } = mkApp('random');
    assert.equal(app.formatConfig.tera, false);
    const tera = find(root, (e) => e.tag === 'input' && e.attrs['aria-label'] === 'Terastallization allowed')[0];
    tera.checked = true; tera.listeners.change[0]();
    app.start();
    assert.equal(app.session.setup.rules.tera, true);
    for (let i = 0; i < 4; i++) buttons(root, 'sim-pick').filter((b) => b.attrs['aria-pressed'] === 'false')[0].click();
    find(root, (e) => e.tag === 'button' && e.textContent.startsWith('Confirm'))[0].click();
    assert.equal(app.screen, 'battle');
    assert.ok(root.textContent.includes('Terastallize'));
    assert.ok(app.session.battle.sides[0].team.every((m) => m.teraType), 'missing set Tera Types receive defaults');
});

test('full battle vs the random bot, clicking only rendered buttons, ends on the result screen', () => {
    const { app, root, announce, downloads } = mkApp('random'); app.render(); app.start(); assert.equal(app.screen, 'preview');
    playUi(app, root); assert.ok(/won!|tie/.test(root.textContent)); assert.ok(announce.textContent.length > 0, 'live region received log text');
    byText(root, 'Export replay').click(); byText(root, 'Export log').click(); assert.equal(downloads.length, 2); assert.ok(JSON.parse(downloads[0][1]).choices.length > 0);
    byText(root, 'Watch replay').click(); assert.equal(app.screen, 'replay');
    while (!app.replayer.atEnd) byText(root, 'Next turn').click(); assert.ok(root.textContent.includes('(end)'));
    byText(root, 'Previous turn').click(); byText(root, 'To start').click(); assert.equal(app.replayer.turn, 0);
});

test('hot-seat battle (one person controls both sides) plays through, with damage preview on and a Mega/Tera-capable team', () => {
    const { app, root } = mkApp('hotseat'); app.tera = true; app.showPreview = true; app.start();
    playUi(app, root); assert.equal(app.screen, 'result');
});

test('render does not auto-scroll and randomPro/roll are not tied to app.seed', () => {
    const { app, root } = mkApp('random');
    let focusOpts = null, scrolledIntoView = 0;
    const fakeAf = { focus(o) { focusOpts = o; } };
    const fakeLg = { scrollTop: 12, scrollHeight: 400 };
    const fakeRow = { scrollIntoView() { scrolledIntoView++; } };
    const origQs = root.querySelector.bind(root);
    root.querySelector = (s) => (s === '[data-autofocus]' ? fakeAf : s === '[data-log]' ? fakeLg : s.includes('.selected') ? fakeRow : origQs(s));
    app.render();
    assert.deepEqual(focusOpts, { preventScroll: true });
    assert.equal(fakeLg.scrollTop, 12);
    if (app.best.length > 2) {
        const origNow = Date.now; Date.now = () => 1234567890;
        try {
            app.seed = 'fixed-seed';
            const picks = new Set();
            for (let k = 0; k < 12; k++) { app.randomPro(0); picks.add(app.sel[0].best); }
            assert.ok(picks.size >= 2, 'randomPro should vary even with fixed seed and timestamp');
            assert.equal(scrolledIntoView, 0, 'randomPro must not call scrollIntoView');
            app.roll(0); const first = app.sel[0].random.map((s) => s.species).join(',');
            let differed = false;
            for (let k = 0; k < 6; k++) { app.roll(0); if (app.sel[0].random.map((s) => s.species).join(',') !== first) differed = true; }
            assert.ok(differed, 'roll should vary even with fixed seed and timestamp');
        } finally { Date.now = origNow; }
    }
});

test('animation speed changes update the live battle scene without rerendering', () => {
    const { app } = mkApp('random');
    let speedStyle = null;
    const screen = { style: { setProperty: (name, value) => { speedStyle = [name, value]; } } };
    app.root.querySelector = (selector) => selector === '.sim-screen.sim-bt' ? screen : null;
    let renders = 0;
    app.render = () => { renders++; };
    const speedButton = app.dock(null, null)[1].children[2];

    speedButton.listeners.click[0]({ currentTarget: speedButton });

    assert.equal(app.speed, 1);
    assert.equal(speedButton.textContent, '1\u00d7');
    assert.equal(speedButton.attrs['aria-label'], 'Animation speed 1x');
    assert.deepEqual(speedStyle, ['--bx-spd', '1']);
    assert.equal(renders, 0, 'speed changes must not replace the field during playback');
});
