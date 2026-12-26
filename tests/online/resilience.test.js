'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { S, H, MockServer, SV, Online, Client, matchTwo, until, sleep } = require('./harness.js');

const noBad = (c) => assert.equal(c.events.filter((e) => e[0] === 'error' || e[0] === 'cheat').length, 0, JSON.stringify(c.events.filter((e) => e[0] === 'error' || e[0] === 'cheat').map((e) => String(e[1] && e[1].message || e[1]))));

test('reload in the middle of a match: the battle is rebuilt from the stored reveals and finishes identically', async () => {
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice', { teamOffset: 0 }); const b = new Client(server, 'uidB', 'Bob', { teamOffset: 7, rngSeed: 'b1' });
    const mid = await matchTwo(server, a, b, 'ranked', 1200, 1200);
    await Promise.all([a.openMatch(mid), b.openMatch(mid)]);
    await until(() => b.session.battle.turn >= 3 || b.session.battle.ended, 8000, 'turn 3');
    if (b.session.battle.ended) return; // unlucky short battle: nothing to reload
    b.autoplay = false; b.match.dispose(); server.disconnect('uidB');
    const b2 = new Client(server, 'uidB', 'Bob', { teamOffset: 7, rngSeed: 'b2', storage: b.storage });
    const lob = b2.lobby(); const active = await lob.findActive();
    assert.equal(active.mid, mid); assert.equal(active.side, b.match.side);
    await b2.openMatch(mid);
    await until(() => a.match.finished && b2.match.finished, 12000, 'finish after reload');
    assert.equal(JSON.stringify(a.session.battle.log), JSON.stringify(b2.session.battle.log));
    assert.equal(a.match.finished.winner, b2.match.finished.winner);
    noBad(a); noBad(b2); assert.deepEqual(server.denied, []);
    assert.equal(await lob.findActive(), null, 'no active match once it is over');
});

test('resigning ends the match for both and ranked Elo moves the right way', async () => {
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice', { autoplay: false }); const b = new Client(server, 'uidB', 'Bob', { teamOffset: 2, autoplay: false });
    const mid = await matchTwo(server, a, b, 'ranked', 1200, 1200);
    await Promise.all([a.openMatch(mid), b.openMatch(mid)]);
    await a.match.resign();
    await until(() => a.match.finished && b.match.finished, 4000, 'both finished');
    assert.equal(a.match.finished.win, false); assert.equal(b.match.finished.win, true);
    assert.equal(b.match.finished.reason, 'resign');
    const [ra, rb] = await Promise.all([a.match.settle(), b.match.settle()]);
    assert.equal(ra.delta, -20); assert.equal(rb.delta, 20);
    assert.deepEqual(server.denied, []);
});

test('a player who stops answering and does not rejoin in time loses; when they come back the loss is accepted and counted', async () => {
    Online.CONST.OPP_GRACE = 0.2; Online.CONST.DISCONNECT_SECONDS = 0.5; Online.CONST.DISCONNECT_MARGIN = 0;
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice'); const b = new Client(server, 'uidB', 'Bob', { teamOffset: 3, autoplay: false });
    const mid = await matchTwo(server, a, b, 'ranked', 1200, 1200);
    await Promise.all([a.openMatch(mid, { timers: true }), b.openMatch(mid)]);
    a.match.limitOverride = 0.2;
    b.match.dispose(); server.disconnect('uidB'); // Bob's tab goes to sleep before Alice's clock runs out
    await until(() => a.match.finished, 8000, 'disconnect win');
    assert.equal(a.match.finished.reason, 'disconnect'); assert.equal(a.match.finished.win, true);
    const ra = await a.match.settle(); assert.equal(ra.delta, 20);
    // Bob never saw it (his tab was asleep). He returns:
    const b2 = new Client(server, 'uidB', 'Bob', { teamOffset: 3, autoplay: false, storage: b.storage });
    const act = await b2.lobby().findActive(); assert.equal(act && act.mid, mid, 'the unfinished match is offered for resume');
    await b2.openMatch(mid);
    await until(() => b2.match.finished, 4000, 'Bob accepts the result');
    assert.equal(b2.match.finished.win, false);
    const rb = await b2.match.settle(); assert.equal(rb.delta, -20);
    assert.deepEqual(server.denied, []);
});

test('a reveal that does not match its commitment ends the match in the honest player\u2019s favour', async () => {
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice', { autoplay: false }); const bRaw = new Client(server, 'uidB', 'Mallory', { teamOffset: 4 });
    const mid = await matchTwo(server, a, bRaw, 'casual');
    const meta = server.get(['matches', mid]); const aSide = meta.players[0] === 'uidA' ? 0 : 1;
    server.write('uidB', [[['matches', mid, 'teams', 'uidB'], JSON.stringify(bRaw.team)]]);
    await a.openMatch(mid);
    const req = a.session.battle.getRequest(aSide);
    assert.equal(a.session.submit(aSide, [0, 1, 2, 3]).ok, true);
    const nonce = 'abcd', honest = JSON.stringify([0, 1, 2, 3]), lie = JSON.stringify([2, 3, 4, 5]);
    const h = await Online.util.sha256Hex(Online.util.hashInput(1, 'uidB', mid, nonce, honest));
    server.write('uidB', [[['matches', mid, 'c', '1', 'uidB'], { h, t: 1 }]]);
    await until(() => (server.get(['matches', mid, 'r', '1']) || {}).uidA, 3000, 'Alice reveals');
    server.write('uidB', [[['matches', mid, 'r', '1', 'uidB'], { choice: lie, nonce }]]);
    await until(() => a.match.finished, 4000, 'Alice finishes');
    assert.ok(a.events.some((e) => e[0] === 'cheat'));
    assert.equal(a.match.finished.win, true); assert.equal(a.match.finished.reason, 'illegal-move');
    void req;
});

test('an illegal move with a valid hash is rejected by the engine', async () => {
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice', { autoplay: false }); const bRaw = new Client(server, 'uidB', 'Mallory', { teamOffset: 4 });
    const mid = await matchTwo(server, a, bRaw, 'casual');
    const aSide = server.get(['matches', mid, 'players'])[0] === 'uidA' ? 0 : 1;
    server.write('uidB', [[['matches', mid, 'teams', 'uidB'], JSON.stringify(bRaw.team)]]);
    await a.openMatch(mid);
    a.session.submit(aSide, [0, 1, 2, 3]);
    const nonce = 'n1', bad = JSON.stringify([0, 1, 2, 3, 4, 5]); // brings six
    const h = await Online.util.sha256Hex(Online.util.hashInput(1, 'uidB', mid, nonce, bad));
    server.write('uidB', [[['matches', mid, 'c', '1', 'uidB'], { h, t: 1 }]]);
    await until(() => (server.get(['matches', mid, 'r', '1']) || {}).uidA, 3000, 'Alice reveals');
    server.write('uidB', [[['matches', mid, 'r', '1', 'uidB'], { choice: bad, nonce }]]);
    await until(() => a.match.finished, 4000, 'Alice finishes');
    assert.ok(a.events.some((e) => e[0] === 'cheat'));
});

test('contradicting reports void the match: no rating change for anybody', async () => {
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice', { autoplay: false }); const bRaw = new Client(server, 'uidB', 'Liar', { teamOffset: 4 });
    const mid = await matchTwo(server, a, bRaw, 'ranked', 1200, 1200);
    const aSide = server.get(['matches', mid, 'players'])[0] === 'uidA' ? 0 : 1;
    server.write('uidB', [[['matches', mid, 'teams', 'uidB'], JSON.stringify(bRaw.team)]]);
    await a.openMatch(mid);
    server.write('uidB', [[['matches', mid, 'reports', 'uidB'], { winner: 1 - aSide, reason: 'illegal-move' }]]);
    await until(() => a.match.finished, 4000, 'Alice finishes');
    assert.equal(a.match.finished.disputed, true);
    assert.equal(await a.match.settle(), null);
    assert.equal(server.get(['ladder']), undefined);
});

test('the rules deny a forged ladder write (no match, or a huge jump)', async () => {
    const server = new MockServer();
    const db = server.client('uidX');
    await assert.rejects(db.ref('ladder/pvp/uidX').set({ rating: 1240, last: 'nope', games: 1 }), /PERMISSION_DENIED/);
    await assert.rejects(server.client('uidY').ref('ladder/pvp/uidX').set({ rating: 1240 }), /PERMISSION_DENIED/);
});
