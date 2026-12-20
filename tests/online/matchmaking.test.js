'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { MockServer, SV, Online, until, sleep } = require('./harness.js');

const mk = (server, uid, name, clock) => new Online.Lobby({ db: server.client(uid), uid, name, serverTs: SV, now: clock || undefined });

test('many players queue at once: everybody gets exactly one match and nobody is matched twice', async () => {
    const server = new MockServer();
    const ids = ['u1', 'u2', 'u3', 'u4', 'u5', 'u6'];
    const lobbies = ids.map((u) => mk(server, u, 'P' + u)); const got = {};
    lobbies.forEach((l, i) => { l.on('matched', (x) => { (got[ids[i]] = got[ids[i]] || []).push(x.mid); }); l.on('error', (e) => { throw e; }); });
    await Promise.all(lobbies.map((l) => l.queueUp('casual', 1200)));
    await until(() => ids.every((u) => got[u] && got[u].length >= 1), 8000, 'everyone matched');
    await sleep(60);
    ids.forEach((u) => assert.equal(got[u].length, 1, u + ' matched once'));
    const byMid = {}; ids.forEach((u) => { (byMid[got[u][0]] = byMid[got[u][0]] || []).push(u); });
    assert.equal(Object.keys(byMid).length, 3); Object.values(byMid).forEach((g) => assert.equal(g.length, 2));
    assert.equal(server.get(['queue', 'casual']), undefined, 'queue is empty afterwards');
    assert.deepEqual(server.denied, []);
});

test('ranked: far-apart ratings only meet after the search window has widened', async () => {
    let t = 1_000_000; const clock = () => t; const server = new MockServer({ clock });
    const a = mk(server, 'uA', 'Low', clock), b = mk(server, 'uB', 'High', clock); const got = [];
    [a, b].forEach((l) => l.on('matched', (x) => got.push(x.mid)));
    await a.queueUp('ranked', 1200); await b.queueUp('ranked', 1900);
    await sleep(60); a._evaluate(); b._evaluate(); await sleep(60);
    assert.equal(got.length, 0, 'a 700 point gap is outside the opening window');
    t += 60_000; a._evaluate(); b._evaluate(); await sleep(60);
    assert.equal(got.length, 0, 'still too far apart after one minute');
    t += 120_000; a._evaluate(); b._evaluate();
    await until(() => got.length === 2, 3000, 'match once the window is wide enough');
    const m = server.get(['matches', got[0]]);
    assert.equal(m.mode, 'ranked'); assert.deepEqual(new Set([m.ratings[0], m.ratings[1]]), new Set([1200, 1900]));
    a._stop(); b._stop();
});

test('ranked: similar ratings match straight away and the rating snapshot is stored', async () => {
    const server = new MockServer(); const a = mk(server, 'uA', 'A'), b = mk(server, 'uB', 'B'); const got = [];
    [a, b].forEach((l) => l.on('matched', (x) => got.push(x.mid)));
    await a.queueUp('ranked', 1210); await b.queueUp('ranked', 1190);
    await until(() => got.length === 2, 4000, 'match');
    const m = server.get(['matches', got[0]]); assert.deepEqual(new Set([m.ratings[0], m.ratings[1]]), new Set([1210, 1190]));
    assert.equal(m.names[0] === 'A' ? m.players[0] : m.players[1], 'uA');
});

test('cancel leaves the queue', async () => {
    const server = new MockServer(); const a = mk(server, 'uA', 'A');
    await a.queueUp('casual', 1200); assert.ok(server.get(['queue', 'casual', 'uA']));
    await a.cancel(); assert.equal(server.get(['queue', 'casual', 'uA']), undefined);
});

test('private room: host creates, friend joins by code, both get the same match with the host\u2019s Tera rule', async () => {
    const server = new MockServer(); const host = mk(server, 'uH', 'Host'), guest = mk(server, 'uG', 'Guest'); const got = [];
    [host, guest].forEach((l) => { l.on('matched', (x) => got.push(x.mid)); l.on('error', (e) => { throw e; }); });
    const code = await host.createRoom({ tera: true });
    assert.match(code, /^[A-HJ-NP-Z2-9]{6}$/);
    const info = await guest.joinRoom(code.toLowerCase()); assert.equal(info.host, 'Host'); assert.equal(info.tera, true);
    await until(() => got.length === 2, 4000, 'room match');
    const m = server.get(['matches', got[0]]); assert.equal(m.mode, 'private'); assert.equal(m.rules.tera, true);
    assert.equal(server.get(['rooms', code]), undefined, 'room is gone once the match starts');
    assert.deepEqual(server.denied, []);
});

test('private room errors: bad code, your own room, a full room', async () => {
    const server = new MockServer(); const host = mk(server, 'uH', 'Host'), g1 = mk(server, 'uG1', 'G1'), g2 = mk(server, 'uG2', 'G2');
    await assert.rejects(g1.joinRoom('abc'), /6 letters/);
    await assert.rejects(g1.joinRoom('ZZZZZZ'), /No room/);
    const code = await host.createRoom({});
    await assert.rejects(host.joinRoom(code), /your own room/);
    server.write('uG1', [[['rooms', code, 'guest'], { uid: 'uG1', name: 'G1' }]]);
    await assert.rejects(g2.joinRoom(code), /already full/);
    host._stop();
});

test('a match nobody joins is abandoned and the creator goes back to searching', async () => {
    Online.CONST.JOIN_TIMEOUT = 150;
    const server = new MockServer(); const a = mk(server, 'uA', 'A'); const got = [];
    a.on('matched', (x) => got.push(x.mid));
    await a.queueUp('casual', 1200);
    // a ghost entry that never answers its invite (uZ > uA, so A is the creator)
    server.write('uZ', [[['queue', 'casual', 'uZ'], { name: 'Ghost', rating: 1200, ts: Date.now() }]]);
    await sleep(400);
    const mids = Object.keys(server.get(['matches']) || {}); assert.equal(mids.length, 1, 'the unresponsive player is not retried right away');
    assert.equal(server.get(['matches', mids[0], 'status']), 'abandoned');
    assert.equal(got.length, 0);
    assert.ok(server.get(['queue', 'casual', 'uA']), 'A is searching again');
    a._stop();
});
