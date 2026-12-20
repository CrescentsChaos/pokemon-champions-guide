'use strict';
/** UI smoke tests: the real simulator screens in jsdom. Skipped when jsdom is not installed (npm i -D jsdom). */
let JSDOM = null; try { JSDOM = require('jsdom').JSDOM; } catch (e) { /* optional */ }
const test = require('node:test');
const assert = require('node:assert/strict');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms, what) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t0 > (ms || 5000)) throw new Error('timed out waiting for ' + what); await sleep(10); } }
const skip = JSDOM ? false : 'jsdom is not installed';
if (JSDOM) test.after(() => require('./ui-harness.js').closeAll());

/** Plays whatever the local player has to decide, like a person clicking, until the app reaches the result screen. */
function autopilot(b, label) {
    const { app, Sim } = b; const rng = new Sim.PRNG('ui:' + label); let stop = false;
    (async () => {
        while (!stop) {
            const s = app.session;
            if (s && !s.ended && s.humanSides && s.humanSides().length && !app.busy) {
                const side = s.humanSides()[0]; const c = Sim.RandomBot.chooseRandom(s.battle, side, (n) => rng.int(n));
                const r = s.submit(side, c); if (!r.ok) throw new Error('rejected: ' + r.error);
                if (app.afterChange) app.afterChange();
            }
            await sleep(5);
        }
    })();
    return () => { stop = true; };
}

test('ranked vs AI: play a whole game, the rating card appears and the Elo is stored', { skip }, async () => {
    const { makeBrowser } = require('./ui-harness.js'); const { MockServer } = require('./mock-rtdb.js');
    const b = makeBrowser({ db: new MockServer().client('u1'), uid: 'u1', name: 'Ann' });
    b.app.setPlayMode('ranked'); b.app.rankedAiKind = 'random'; b.app.render();
    assert.match(b.text(), /Your rating vs AI/);
    b.app.startRankedAi();
    assert.equal(b.app.errors.length, 0, b.app.errors.join('; '));
    assert.ok(b.app.ranked, 'ranked flag set');
    assert.ok(b.w.localStorage.getItem('pcg_elo_pending_v1'), 'an unfinished ranked game is marked');
    const stop = autopilot(b, 'ranked');
    await until(() => b.app.screen === 'result', 20000, 'result screen');
    stop();
    assert.match(b.text(), /Ladder vs AI/);
    const st = JSON.parse(b.w.localStorage.getItem('pcg_elo_v1'));
    assert.equal(st.ai.games, 1); assert.equal(st.history.length, 1);
    assert.equal(b.w.localStorage.getItem('pcg_elo_pending_v1'), null, 'pending marker cleared');
    assert.equal(st.history[0].oppRating, 870);
    assert.match(b.text(), /VICTORY|DEFEAT|DRAW|won|lost/i);
    b.dom.window.close();
});

test('leaving a ranked game early (after confirming) is recorded as a loss; closing the tab is scored on the next visit', { skip }, async () => {
    const { makeBrowser } = require('./ui-harness.js'); const { MockServer } = require('./mock-rtdb.js');
    const b = makeBrowser({ db: new MockServer().client('u1'), uid: 'u1', name: 'Ann' });
    b.app.setPlayMode('ranked'); b.app.rankedAiKind = 'heuristic'; b.app.startRankedAi();
    assert.equal(b.app.screen, 'preview');
    b.app.go('setup'); // confirm() answers yes in the harness
    const st = JSON.parse(b.w.localStorage.getItem('pcg_elo_v1')); assert.equal(st.ai.losses, 1); assert.ok(st.ai.rating < 1200);
    assert.equal(b.app.screen, 'setup');
    // declining keeps the game going
    b.app.startRankedAi(); b.w.__bridge.confirm = () => false; b.app.go('setup'); assert.equal(b.app.screen, 'preview');
    // "closing the tab": the marker is still there, a new page load scores it
    const before = JSON.parse(b.w.localStorage.getItem('pcg_elo_v1')).ai.games;
    const b2 = makeBrowser({ db: new MockServer().client('u1'), uid: 'u1', name: 'Ann' });
    b.w.localStorage.getItem('pcg_elo_pending_v1') && b2.w.localStorage.setItem('pcg_elo_pending_v1', b.w.localStorage.getItem('pcg_elo_pending_v1'));
    b2.w.localStorage.setItem('pcg_elo_v1', b.w.localStorage.getItem('pcg_elo_v1'));
    b2.app.checkPending();
    assert.equal(JSON.parse(b2.w.localStorage.getItem('pcg_elo_v1')).ai.games, before + 1);
    assert.match(b2.text(), /counted as a loss/);
});

test('practice setup is unchanged and has no ranked leftovers', { skip }, async () => {
    const { makeBrowser } = require('./ui-harness.js'); const { MockServer } = require('./mock-rtdb.js');
    const b = makeBrowser({ db: new MockServer().client('u1'), uid: 'u1', name: 'Ann' });
    b.app.render(); assert.match(b.text(), /Battle setup/); assert.match(b.text(), /Hot-seat/);
    b.app.start(); assert.equal(b.app.screen, 'preview'); assert.equal(b.app.ranked, undefined);
    assert.equal(b.w.localStorage.getItem('pcg_elo_pending_v1'), null);
});

test('online: two browsers find each other, play a ranked match through the UI and both see their Elo update', { skip }, async () => {
    const { makeBrowser } = require('./ui-harness.js'); const { MockServer } = require('./mock-rtdb.js');
    const server = new MockServer();
    const a = makeBrowser({ db: server.client('uA'), uid: 'uA', name: 'Alice', team: 0 }); const c = makeBrowser({ db: server.client('uB'), uid: 'uB', name: 'Bob', team: 2 });
    for (const b of [a, c]) { b.app.setPlayMode('online'); b.app.onlineKind = 'ranked'; b.app.render(); assert.match(b.text(), /Ranked match/); }
    a.app.startOnline('ranked'); c.app.startOnline('ranked');
    await until(() => a.app.session && c.app.session && a.app.session.mode === 'online' && c.app.session.mode === 'online', 12000, 'both enter the match');
    assert.notEqual(a.app.session.localSide, c.app.session.localSide);
    const stops = [autopilot(a, 'A'), autopilot(c, 'B')];
    await until(() => a.app.screen === 'result' && c.app.screen === 'result', 40000, 'both reach the result screen');
    await until(() => /Online ladder/.test(a.text()) && /Online ladder/.test(c.text()) && !/Updating your rating|Confirming/.test(a.text() + c.text()), 8000, 'rating cards');
    stops.forEach((f) => f());
    const lad = server.get(['ladder', 'pvp']); assert.equal(lad.uA.games, 1); assert.equal(lad.uB.games, 1);
    assert.equal(lad.uA.rating + lad.uB.rating, 2400, 'equal ratings: what one gains the other loses');
    assert.deepEqual(server.denied, []);
    assert.match(a.text() + c.text(), /VICTORY/); assert.match(a.text() + c.text(), /DEFEAT/);
    a.dom.window.close(); c.dom.window.close();
});

test('online: resigning from the UI ends the match for both and shows the early-end screen', { skip }, async () => {
    const { makeBrowser } = require('./ui-harness.js'); const { MockServer } = require('./mock-rtdb.js');
    const server = new MockServer();
    const a = makeBrowser({ db: server.client('uA'), uid: 'uA', name: 'Alice', team: 0 }); const c = makeBrowser({ db: server.client('uB'), uid: 'uB', name: 'Bob', team: 2 });
    a.app.startOnline('casual'); c.app.startOnline('casual');
    await until(() => a.app.session && c.app.session && a.app.session.mode === 'online' && c.app.session.mode === 'online', 12000, 'both enter the match');
    await until(() => a.app.screen === 'preview' && c.app.screen === 'preview', 6000, 'preview screens');
    assert.match(a.text(), /CASUAL/); assert.match(a.text() + c.text(), /Your time/);
    a.app.go('setup'); // confirm => yes: resign
    await until(() => c.app.screen === 'result', 8000, 'Bob sees the result');
    assert.match(c.text(), /VICTORY/); assert.match(c.text(), /resigned/);
    assert.equal(a.app.screen, 'setup');
});

test('online: private room by code from the UI', { skip }, async () => {
    const { makeBrowser } = require('./ui-harness.js'); const { MockServer } = require('./mock-rtdb.js');
    const server = new MockServer();
    const a = makeBrowser({ db: server.client('uA'), uid: 'uA', name: 'Alice', team: 0 }); const c = makeBrowser({ db: server.client('uB'), uid: 'uB', name: 'Bob', team: 2 });
    a.app.startOnline('create');
    const code = await until(() => a.app.online && a.app.online.info && a.app.online.info.code, 6000, 'room code');
    assert.match(a.text(), new RegExp(code));
    c.app.openJoin(code.toLowerCase()); assert.match(c.text(), /Room code/);
    c.app.startOnline('join');
    await until(() => a.app.session && c.app.session && a.app.session.mode === 'online' && c.app.session.mode === 'online', 12000, 'both enter the room match');
    assert.match(a.text(), /PRIVATE/);
});
