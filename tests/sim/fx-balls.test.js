'use strict';
/**
 * Battle log timing, pokeball variants / replaceable art, and the detailed move animations.
 * No browser and no assets/*.json needed: a tiny stub DOM stands in for the page (this is NOT a visual test).
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const Props = require('../../js/sim/props.js');
const App = require('../../js/sim/ui/app.js');

// ---------------------------------------------------------------- pokeballs (props.js)
test('balls: a Pokemon keeps its ball for the whole battle, the pick varies between Pokemon and seeds', () => {
    Props.reset();
    const a = Props.ballName('0:1', 1234); assert.equal(a, Props.ballName('0:1', 1234));
    assert.ok(Props.BALLS.includes(a));
    const picks = new Set(); for (let i = 0; i < 24; i++) picks.add(Props.ballName('0:' + i, 7)); assert.ok(picks.size >= 5, 'random pick: ' + picks.size + ' kinds across 24 Pokemon');
    const seeds = new Set(); for (let s = 0; s < 24; s++) seeds.add(Props.ballName('0:1', s)); assert.ok(seeds.size >= 5, 'a rematch with a new seed hands out different balls');
});

test('balls: props.json can set the pool or force one ball; reset() restores the defaults', () => {
    Props.reset().configure({ balls: ['greatball', 'mine.png'] });
    for (let i = 0; i < 20; i++) assert.ok(['greatball', 'mine.png'].includes(Props.ballName('u' + i, 1)));
    Props.configure({ ball: 'ultraball' }); assert.equal(Props.ballName('x', 1), 'ultraball');
    Props.reset(); assert.ok(Props.BALLS.includes(Props.ballName('x', 1)) && Props.ballName('x', 1) !== undefined);
    Props.configure({ balls: [] }); assert.ok(Props.BALLS.includes(Props.ballName('x', 1)), 'an empty pool is ignored');
    Props.reset();
});

test('balls: art is looked up in assets/props/ (png first, a name with an extension is one exact file) and every default ball has CSS colours', () => {
    Props.reset();
    assert.deepEqual(Props.ballCandidates('greatball').map((u) => u.split('/').pop()), [
        'greatball.png', 'greatball.webp', 'greatball.gif', 'greatball.jpg', 'greatball.svg',
        'great-ball.png', 'great-ball.webp', 'great-ball.gif', 'great-ball.jpg', 'great-ball.svg'
    ]);
    assert.equal(Props.ballCandidates('great-ball')[0].split('/').pop(), 'great-ball.png');
    assert.equal(Props.ballCandidates('poke-ball').find((u) => u.endsWith('pokeball.png')).split('/').pop(), 'pokeball.png');
    assert.deepEqual(Props.ballCandidates('mine.png').map((u) => u.split('/').pop()), ['mine.png']);
    Props.configure({ base: 'x/props' }); assert.equal(Props.ballCandidates('pokeball')[0], 'x/props/pokeball.png'); Props.reset();
    const looks = new Set(Props.BALLS.map((b) => Props.ballCss(b))); assert.equal(looks.size, Props.BALLS.length, 'each ball looks different without art');
    assert.ok(Props.ballCss('not-a-ball').includes('#e8453c'), 'unknown names fall back to the red pokeball');
});

test('balls: loadBall finds the first image that loads, remembers the answer, and resolves null when none exist', async () => {
    Props.reset(); const tried = [];
    globalThis.Image = class { set src(u) { tried.push(u); setTimeout(() => (/\.webp$/.test(u) ? this.onload() : this.onerror()), 0); } };
    try {
        assert.equal(Props.ballLoaded('greatball'), undefined);
        assert.equal(await Props.loadBall('greatball'), '../assets/props/greatball.webp'); assert.deepEqual(tried.map((u) => u.split('.').pop()), ['png', 'webp']);
        assert.equal(Props.ballLoaded('greatball'), '../assets/props/greatball.webp'); await Props.loadBall('greatball'); assert.equal(tried.length, 2, 'not requested again');
        globalThis.Image = class { set src(u) { setTimeout(() => this.onerror(), 0); } };
        assert.equal(await Props.loadBall('ultraball'), null); assert.equal(Props.ballLoaded('ultraball'), null);
    } finally { delete globalThis.Image; Props.reset(); }
});

// ---------------------------------------------------------------- live battle log (app.js)
class El {
    constructor(t) { this.tag = t; this.children = []; this.attrs = {}; this.listeners = {}; this.className = ''; this._text = ''; this.style = {}; }
    setAttribute(k, v) { this.attrs[k] = v; } getAttribute(k) { return this.attrs[k]; } appendChild(c) { this.children.push(c); return c; } addEventListener() { }
    set textContent(v) { this.children = []; this._text = String(v); } get textContent() { return this._text + this.children.map((c) => c.textContent).join(''); }
}
const doc = { createElement: (t) => new El(t), createTextNode: (t) => ({ textContent: t }) };
const mkApp = () => new App({ doc, root: new El('div'), env: {}, data: { builds: [], bestTeams: {} }, win: {} });

test('log: lines of the turn being played stay out of the log until revealLog shows them, one at a time, the moment each event starts', () => {
    const app = mkApp();
    const old = [{ kind: 'turn', turn: 1, text: 'Turn 1' }, { kind: 'move', turn: 1, text: 'A used Tackle!' }];
    const fresh = [{ kind: 'turn', turn: 2, text: 'Turn 2' }, { kind: 'move', turn: 2, text: 'B used Surf!' }, { kind: 'damage', turn: 2, text: 'A lost 40 HP!' }];
    const bt = { log: old.concat(fresh) };
    assert.equal(app.logTurns(bt).length, 2, 'without a hold-back everything shows');
    app._hidden = new Set(fresh);
    assert.deepEqual(app.logTurns(bt).map((g) => g.turn), [1], 'the new turn is not in the log yet');
    // wire a panel that records what it was replaced with
    let replaced = 0, scrolled = false; const lg = { scrollTop: 0, scrollHeight: 99 };
    const panel = { replaceWith() { replaced++; } }; app.root = { querySelector: (s) => (s === '.bx-log' ? panel : s === '[data-log]' ? lg : null) };
    app.session = { humanSides: () => [0] }; app.viewLog = () => ({});
    app.revealLog(bt, [fresh[0]]); assert.equal(replaced, 1); assert.deepEqual(app.logTurns(bt).map((g) => g.turn), [1, 2]); assert.equal(lg.scrollTop, 0, 'does not auto-scroll the log');
    assert.equal(app.logTurns(bt)[1].entries.length, 1);
    app.revealLog(bt, [fresh[1]]); assert.equal(replaced, 2); assert.equal(app.logTurns(bt)[1].entries.length, 2);
    app.revealLog(bt, [fresh[1]]); assert.equal(replaced, 2, 'revealing a line that is already shown does nothing');
    app.revealLog(bt, [fresh[2]]); assert.equal(app.logTurns(bt)[1].entries.length, 3); assert.equal(app._hidden.size, 0);
    app._hidden = null; app.revealLog(bt, fresh); assert.equal(replaced, 3, 'no hold-back active: no redraw');
});

test('log: ballOf gives the same ball for the same Pokemon and the same battle seed, using Sim.Props', () => {
    const app = mkApp(); assert.equal(app.ballOf('0:1'), 'pokeball', 'without Props the plain pokeball is used');
    app.win = { Sim: { Props } }; app.session = { battle: { seed: 'abc' } };
    assert.equal(app.ballOf('0:1'), app.ballOf('0:1')); assert.ok(Props.BALLS.includes(app.ballOf('0:1')));
    app.session = { battle: { seed: 'zzz' } }; const seen = new Set(); for (let i = 0; i < 10; i++) seen.add(app.ballOf('0:' + i)); assert.ok(seen.size > 2);
});

// ---------------------------------------------------------------- move animations (movefx.js) with a stub DOM
let anims = 0;
const mk = (tag, ns) => {
    const e = {
        tag, ns, children: [], attrs: {}, style: { cssText: '' }, className: '', parentNode: null, innerHTML: '', textContent: '', isConnected: true, classList: { contains: (c) => (e.className || '').split(' ').includes(c) },
        setAttribute(k, v) { e.attrs[k] = String(v); }, getAttribute(k) { return e.attrs[k] === undefined ? null : e.attrs[k]; }, removeAttribute(k) { delete e.attrs[k]; },
        appendChild(c) { c.parentNode = e; e.children.push(c); return c; }, insertBefore(c, ref) { c.parentNode = e; const i = e.children.indexOf(ref); e.children.splice(i < 0 ? e.children.length : i, 0, c); return c; },
        remove() { if (e._onRemove) e._onRemove(); if (e.parentNode) e.parentNode.children = e.parentNode.children.filter((x) => x !== e); },
        getContext(kind) { if (tag !== 'canvas' || kind !== '2d') return null; return { fillStyle: '', strokeStyle: '', globalAlpha: 1, imageSmoothingEnabled: false, clearRect() { }, fillRect() { anims++; }, beginPath() { }, moveTo() { }, lineTo() { }, closePath() { }, fill() { anims++; }, stroke() { } }; },
        animate() { anims++; return { finished: Promise.resolve(), cancel() { } }; }, getAnimations() { return []; }, getBoundingClientRect() { return e._rect || { left: 0, top: 0, width: 64, height: 64 }; },
        cloneNode() { const c = mk(tag, ns); c.style = Object.assign({}, e.style); return c; }, querySelector(sel) { return sel === '.bx-sprite' ? e._sprite || null : null; }, querySelectorAll() { return []; }
    };
    return e;
};
function stage() {
    const scene = mk('div'); scene._rect = { left: 0, top: 0, width: 640, height: 400 };
    const mon = (x, y, own, uid) => { const m = mk('div'); m._sprite = mk('img'); m._sprite._rect = { left: x, top: y, width: 80, height: 80 }; m.className = 'bx-mon ' + (own ? 'own' : 'foe'); m.attrs['data-uid'] = uid; scene.appendChild(m); return m; };
    return { scene, user: mon(100, 250, true, '0:0'), foe: mon(430, 80, false, '1:0') };
}
async function withDom(fn) {
    const had = { document: globalThis.document, Sim: globalThis.Sim }; globalThis.document = { createElement: (t) => mk(t), createElementNS: (n, t) => mk(t, n) };
    delete require.cache[require.resolve('../../js/sim/ui/movefx.js')]; require('../../js/sim/ui/movefx.js');
    try { return await fn(globalThis.MoveFX); } finally { globalThis.document = had.document; if (had.Sim === undefined) delete globalThis.Sim; else globalThis.Sim = had.Sim; }
}

test('moves: every type x category plays through; each effect layer is removed and carries real detail (40+ animated pieces)', async () => {
    await withDom(async (FX) => {
        const types = Object.keys(FX.FX); assert.equal(types.length, 18);
        for (const t of types) for (const cat of ['Physical', 'Special', 'Status']) {
            const { scene, user, foe } = stage(); anims = 0; let layers = 0, removed = 0;
            const ap = scene.appendChild; scene.appendChild = (c) => { if (c.style && /z-index:4/.test(c.style.cssText)) { layers++; c._onRemove = () => removed++; } return ap(c); };
            await FX.move({ scene, k: () => 0, name: 'Test Move', mult: 2 }, user, [foe], t[0].toUpperCase() + t.slice(1), cat);
            assert.ok(layers >= 1 && removed === layers, t + ' ' + cat + ': layer cleaned up'); assert.ok(anims >= 40, t + ' ' + cat + ': ' + anims + ' animations');
        }
    });
});

test('moves: effectiveness changes the impact (bigger camera punch + shake when super effective, smaller when resisted, plain otherwise)', async () => {
    await withDom(async (FX) => {
        const run = async (mult) => {
            const { scene, user, foe } = stage(); const calls = []; scene.animate = (frames) => { calls.push(frames); return { finished: Promise.resolve() }; };
            await FX.move({ scene, k: () => 0, name: 'X', mult }, user, [foe], 'Fire', 'Special'); return calls;
        };
        const zoom = (calls) => Math.max(...calls.flat().map((f) => Number(f.scale) || 0));
        const se = await run(2), nv = await run(.5), nm = await run(1);
        assert.ok(zoom(se) > zoom(nm) && zoom(nm) > zoom(nv), 'camera punch scales: ' + [zoom(se), zoom(nm), zoom(nv)]);
        assert.ok(se.length > nm.length, 'super effective adds a shake');
    });
});

test('swap: the send-out ball uses the Pokemon\'s own ball: art from assets/props when it loads, otherwise CSS in that ball\'s colours', async () => {
    await withDom(async (FX) => {
        for (const art of ['../assets/props/greatball.png', null]) {
            globalThis.Sim = { Props: { loadBall: async (n) => { assert.equal(n, 'greatball'); return art; }, ballCss: (n) => 'linear-gradient(css-' + n + ')' } };
            const { scene, user } = stage(); let ball = null;
            const ap = scene.appendChild; scene.appendChild = (c) => { if (c.style && /z-index:4/.test(c.style.cssText)) { const a = c.appendChild.bind(c); c.appendChild = (k) => { if (!ball) ball = k; return a(k); }; } return ap(c); };
            await FX.swap({ scene, k: () => 0, ball: (u) => { assert.equal(u, '0:0', 'asked for this Pokemon\'s ball'); return 'greatball'; } }, user, true);
            assert.ok(ball, 'a ball was thrown');
            if (art) assert.ok(ball.style.cssText.includes('url("../assets/props/greatball.png")') && ball.style.cssText.includes('border:0'), 'image ball: ' + ball.style.cssText);
            else assert.ok(ball.style.cssText.includes('css-greatball') && ball.style.cssText.includes('border-radius:50%'), 'drawn ball: ' + ball.style.cssText);
        }
        // recall uses the ball too, and works with no Props at all
        delete globalThis.Sim; const { scene, user } = stage(); await FX.swap({ scene, k: () => 0 }, user, false);
    });
});

test('protect: blocked hit shield never replays an attack move custom animation even if ctx.name was previously set', async () => {
    await withDom(async (FX) => {
        const { scene, user, foe } = stage();
        const calls = [];
        const origBodyPress = FX.CUSTOM_MOVES.bodypress;
        FX.CUSTOM_MOVES.bodypress = async (...args) => { calls.push('bodypress'); return origBodyPress(...args); };
        try {
            const ctx = { scene, k: () => 0, name: 'Body Press', mult: 1 };
            await FX.move(ctx, user, [foe], 'Fighting', 'Physical');
            await FX.protect(ctx, foe);
            assert.deepEqual(calls, ['bodypress'], 'FX.protect must play barrier, not replay Body Press');
        } finally {
            FX.CUSTOM_MOVES.bodypress = origBodyPress;
        }
    });
});
