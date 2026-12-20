'use strict';
/** Runs the real simulator UI (app.js + online-ui.js) in jsdom "browsers" that share one mock database. Needs jsdom (not a project dependency). */
const fs = require('fs'); const path = require('path');
const { JSDOM } = require('jsdom');
const nodeCrypto = require('node:crypto');
const H = require('./helpers.js');
const { SV } = require('./mock-rtdb.js');
const root = path.join(__dirname, '..', '..');
const FILES = ['js/utils.js', 'js/battle/type-chart.js', 'js/battle/move-index.js', 'js/battle/ability-effects.js', 'js/battle/stat-modifiers.js', 'js/battle/move-power.js', 'js/battle/field-effects.js', 'js/battle/damage-core.js', 'js/battle/ko-chance.js', 'js/battle/pokemon-state.js', 'js/damage-calc.js',
    'js/sim/prng.js', 'js/sim/data.js', 'js/sim/paste.js', 'js/sim/team.js', 'js/sim/calc-bridge.js', 'js/sim/effects.js', 'js/sim/abilities.js', 'js/sim/items.js', 'js/sim/moves.js', 'js/sim/engine.js', 'js/sim/ai/random-bot.js', 'js/sim/ai/heuristic.js', 'js/sim/ai/coach.js',
    'js/sim/ui/fieldfx.js', 'js/sim/ui/viewmodel.js', 'js/sim/ui/app.js', 'js/account/elo.js', 'js/online/net.js', 'js/sim/ui/online-ui.js'];
const SRC = FILES.map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]);
const RAW = (() => { const S = H.loadSim(); const d = H.makeData(S.Data); return null; })();

const opened = [];
function closeAll() { opened.splice(0).forEach((w) => { try { w.close(); } catch (e) { /* ignore */ } }); }
function makeBrowser(opts) {
    const dom = new JSDOM('<!DOCTYPE html><body><div id="sim-root"></div><div id="sim-announce"></div></body>', { url: 'https://example.test/simulator/', runScripts: 'outside-only', pretendToBeVisual: true });
    const w = dom.window; opened.push(w);
    Object.defineProperty(w, 'crypto', { configurable: true, value: {
        getRandomValues: (a) => { const b = nodeCrypto.randomBytes(a.length * (a.BYTES_PER_ELEMENT || 1)); for (let i = 0; i < a.length; i++) { let v = 0; for (let k = 0; k < (a.BYTES_PER_ELEMENT || 1); k++) v = v * 256 + b[i * (a.BYTES_PER_ELEMENT || 1) + k]; a[i] = v; } return a; },
        subtle: { digest: (alg, buf) => nodeCrypto.webcrypto.subtle.digest(alg, Buffer.from(buf)) } } });
    w.TextEncoder = class { encode(s) { return new Uint8Array(Buffer.from(String(s), 'utf8')); } };
    w.__bridge = { db: opts.db, serverTs: SV, uid: opts.uid, name: opts.name, confirm: opts.confirm || (() => true) };
    w.HTMLCanvasElement.prototype.getContext = () => null; // jsdom has no canvas: the battlefield effects layer simply stays off
    w.confirm = (m) => w.__bridge.confirm(m); w.prompt = () => null;
    SRC.forEach(([f, code]) => { try { w.eval(code + '\n//# sourceURL=' + f); } catch (e) { throw new Error('loading ' + f + ': ' + e.message); } });
    w.eval(`
      window.PCGAccount = { configured: () => true, init: () => Promise.resolve(), state: () => ({ status: 'in', user: { uid: __bridge.uid, name: __bridge.name, anonymous: false } }),
        handle: () => Promise.resolve({ db: __bridge.db, serverTs: __bridge.serverTs }), loadRating: (k) => __bridge.db.ref('ladder/' + k + '/' + __bridge.uid).once('value').then((s) => s.val()),
        friendly: (e) => e.message, publishAi: () => Promise.resolve(), onChange: () => () => {} };
      window.PCGAccountUI = { ensure: () => Promise.resolve({ uid: __bridge.uid, name: __bridge.name, anonymous: false }), toast: (t) => { (window.__toasts = window.__toasts || []).push(t); }, open: () => Promise.resolve(null), core: () => Promise.resolve() };
    `);
    const Sim = w.Sim;
    const S = H.loadSim(); const raw = H.makeRaw();
    const data = Sim.Data.create(JSON.parse(JSON.stringify(raw)));
    const app = new Sim.App({ doc: w.document, root: w.document.getElementById('sim-root'), announce: w.document.getElementById('sim-announce'), env: { BC: w.BattleCalc, calculateStat: w.calculateStat }, data, library: [], download() {}, reducedMotion: true, ai: Sim.HeuristicAI || null, win: w });
    // Pro Teams for the synthetic data
    app.best = [0, 3, 6, 9].map((o) => { const t = H.makeTeam(o, 'Pro Team ' + o); return { name: t.name, slots: JSON.parse(JSON.stringify(t.slots)), validation: Sim.Team.validateTeam(data, t.slots) }; });
    app.sel[0] = { mode: 'best', best: opts.team || 0 }; app.sel[1] = { mode: 'best', best: 1 };
    return { dom, w, app, Sim, data, text: () => w.document.body.textContent.replace(/\s+/g, ' ') };
}
module.exports = { makeBrowser, closeAll, H, SV };
