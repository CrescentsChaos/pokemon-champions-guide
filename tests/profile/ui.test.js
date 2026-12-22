'use strict';
/** The real simulator UI in jsdom, wired to the profile code and a database that enforces database.rules.json. Skipped when jsdom is not installed. */
let JSDOM = null; try { JSDOM = require('jsdom').JSDOM; } catch (e) { /* optional */ }
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const path = require('path');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > (ms || 5000)) throw new Error('timed out waiting for ' + what); await sleep(10); } }
const skip = JSDOM ? false : 'jsdom is not installed';
if (JSDOM) test.after(() => require('../online/ui-harness.js').closeAll());
const root = path.join(__dirname, '..', '..');
const EXTRA = ['js/profile/analysis.js', 'js/profile/achievements.js', 'js/profile/store.js', 'js/profile/social.js', 'js/profile/tournaments.js', 'js/profile/runtime.js', 'js/profile/recorder.js', 'js/profile/review.js', 'js/sim/ui/profile-hooks.js', 'js/sim/ui/review-ui.js'];

function browser(server, uid, name) {
    const { makeBrowser } = require('../online/ui-harness.js');
    server.root.profiles = server.root.profiles || {}; server.root.profiles[uid] = { name, created: 1 };
    const b = makeBrowser({ db: server.client(uid), uid, name });
    b.w.localStorage.setItem('pcg_acct_hint', '1');
    EXTRA.forEach((f) => { try { b.w.eval(fs.readFileSync(path.join(root, f), 'utf8') + '\n//# sourceURL=' + f); } catch (e) { throw new Error('loading ' + f + ': ' + e.message); } });
    return b;
}
function autopilot(b, label) {
    const { app, Sim } = b; const rng = new Sim.PRNG('ui:' + label); let stop = false;
    (async () => { while (!stop) { const s = app.session; if (s && !s.ended && s.humanSides && s.humanSides().length && !app.busy) { const side = s.humanSides()[0]; const c = Sim.RandomBot.chooseRandom(s.battle, side, (n) => rng.int(n)); const r = s.submit(side, c); if (!r.ok) throw new Error('rejected: ' + r.error); if (app.afterChange) app.afterChange(); } await sleep(5); } })();
    return () => { stop = true; };
}
const { RulesServer } = require('./mockdb.js');

let rv0;
test('a finished ranked-vs-AI game is saved to the profile, then reviewed turn by turn', { skip, timeout: 60000 }, async () => {
    const server = new RulesServer(); const b = browser(server, 'u1', 'Ann');
    b.app.setPlayMode('ranked'); b.app.rankedAiKind = 'random'; b.app.render(); b.app.startRankedAi(); assert.equal(b.app.errors.length, 0, b.app.errors.join('; '));
    const stop = autopilot(b, 'rec'); await until(() => b.app.screen === 'result', 30000, 'result screen'); stop();
    const sum = await until(() => server.get(['summary', 'u1']), 10000, 'the summary to be written');
    assert.equal(sum.n, 1); assert.equal(sum.w + sum.l + sum.d, 1);
    const recs = server.get(['battles', 'u1']); const id = Object.keys(recs)[0]; const rec = recs[id];
    assert.equal(rec.mode, 'ai-ranked'); assert.equal(rec.sd, 0); assert.equal(rec.rt.k, 'ai'); assert.ok(rec.turns > 0); assert.equal(rec.my.length, 6); assert.ok(rec.tm.id.startsWith('tk'), 'team fingerprint stored');
    assert.equal(rec.opp.ai, 'random'); assert.ok(server.get(['replays', 'u1', id]), 'replay stored');
    assert.ok(server.get(['trainer', 'u1', 'tid'])); assert.deepEqual(server.denied, [], 'no write was refused by the rules');
    // the result screen offers the review, and it renders every turn and tab
    const btn = Array.from(b.w.document.querySelectorAll('button')).find((x) => /Review turn by turn/.test(x.textContent)); assert.ok(btn, 'review button on the result screen');
    btn.click(); assert.equal(b.app.screen, 'review'); assert.match(b.text(), /Turn 1/); assert.match(b.text(), /Decisions/); rv0 = b.app.review; rv0.frame = 0; b.app.render(); assert.match(b.text(), /Team preview and leads/); assert.match(b.text(), /Brings/); rv0.frame = 1;
    const rv = b.app.review; const frames = rv.data.frames.length; assert.ok(frames > 2);
    for (const tab of ['turn', 'teams', 'moments', 'log']) { rv.tab = tab; for (let i = 0; i < frames; i++) { rv.frame = i; b.app.render(); assert.ok(b.text().length > 200, tab + ' ' + i); } }
    rv.tab = 'turn'; rv.frame = 1; b.app.render(); assert.match(b.text(), /Damage calculations/); assert.match(b.text(), /Range = lowest to highest/);
    rv.tab = 'teams'; b.app.render(); assert.match(b.text(), /Your team/); assert.match(b.text(), /Ability/);
    // opening the stored replay from the profile link works in a fresh page and shows the same battle
    const b2 = browser(server, 'u1', 'Ann'); b2.app.openReviewRemote(id);
    await until(() => b2.app.review && b2.app.review.data, 10000, 'remote review'); assert.equal(b2.app.review.data.turns, rec.turns); assert.equal(b2.app.review.data.side, 0);
    // another player cannot open it
    const b3 = browser(server, 'u2', 'Bob'); b3.app.openReviewRemote(id); await until(() => b3.app.review && b3.app.review.error, 10000, 'error for other player'); assert.match(b3.app.review.error, /no longer stored|replay/i);
});

test('forfeiting a ranked game is recorded as a loss with the forfeit flag', { skip, timeout: 30000 }, async () => {
    const server = new RulesServer(); const b = browser(server, 'u1', 'Ann');
    b.app.setPlayMode('ranked'); b.app.rankedAiKind = 'heuristic'; b.app.startRankedAi(); assert.equal(b.app.screen, 'preview');
    b.app.go('setup');
    const rec = await until(() => { const r = server.get(['battles', 'u1']); return r && r[Object.keys(r)[0]]; }, 10000, 'forfeit record');
    assert.equal(rec.res, 'l'); assert.equal(rec.ff, 1); assert.equal(rec.why, 'resign'); assert.equal(server.get(['summary', 'u1', 'l']), 1);
    assert.deepEqual(server.denied, []);
});

test('visitors and guests are not recorded, and a refused save is kept for the next visit', { skip, timeout: 40000 }, async () => {
    const server = new RulesServer(); const b = browser(server, 'u1', 'Ann');
    b.w.localStorage.removeItem('pcg_acct_hint');
    b.app.setPlayMode('ranked'); b.app.rankedAiKind = 'random'; b.app.startRankedAi(); const stop = autopilot(b, 'guest'); await until(() => b.app.screen === 'result', 30000, 'result'); stop(); await sleep(200);
    assert.equal(server.get(['battles']), undefined); assert.equal(server.get(['trainer']), undefined);
    // signed in, but the database refuses (rules not published yet): the result waits in the outbox
    const s2 = new RulesServer(); const b2 = browser(s2, 'u9', 'Zed'); await b2.w.PCGProfileRuntime.get(); s2.root.trainer.u9.vis.stats = 'private';
    const realWrite = s2.write.bind(s2); let refuse = true; s2.write = function (u, w) { if (refuse && w.some(([p]) => p[0] === 'battles')) { const e = new Error('PERMISSION_DENIED: test'); e.code = 'PERMISSION_DENIED'; throw e; } return realWrite(u, w); };
    b2.app.setPlayMode('ranked'); b2.app.rankedAiKind = 'random'; b2.app.startRankedAi(); const stop2 = autopilot(b2, 'outbox'); await until(() => b2.app.screen === 'result', 30000, 'result'); stop2();
    await until(() => JSON.parse(b2.w.localStorage.getItem('pcg_profile_outbox') || '[]').length === 1, 10000, 'outbox entry');
    refuse = false; const b3 = browser(s2, 'u9', 'Zed'); b3.w.localStorage.setItem('pcg_profile_outbox', b2.w.localStorage.getItem('pcg_profile_outbox')); await b3.w.PCGProfileRuntime.get();
    await until(() => s2.get(['summary', 'u9']), 10000, 'retry saved the battle'); assert.equal(s2.get(['summary', 'u9', 'n']), 1); assert.equal(JSON.parse(b3.w.localStorage.getItem('pcg_profile_outbox')).length, 0);
});
