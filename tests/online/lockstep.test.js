'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { S, MockServer, Client, matchTwo, until, sleep } = require('./harness.js');
const Elo = require('../../js/account/elo.js');

test('two browsers play a full ranked match in lockstep and agree on everything', async () => {
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice', { teamOffset: 0 }); const b = new Client(server, 'uidB', 'Bob', { teamOffset: 5 });
    const mid = await matchTwo(server, a, b, 'ranked', 1200, 1230);
    await Promise.all([a.openMatch(mid), b.openMatch(mid)]);
    assert.notEqual(a.match.side, b.match.side);
    await until(() => a.match.finished && b.match.finished, 10000, 'both clients to finish');
    const [ba, bb] = [a.session.battle, b.session.battle];
    assert.ok(ba.ended && bb.ended);
    assert.equal(JSON.stringify(ba.log), JSON.stringify(bb.log), 'identical battle logs');
    assert.equal(ba.winner, bb.winner);
    assert.deepEqual(a.match.finished.winner, b.match.finished.winner);
    assert.equal(a.match.finished.disputed, false);
    assert.equal(a.events.filter((e) => e[0] === 'error' || e[0] === 'cheat').length, 0, JSON.stringify(a.events));
    assert.equal(b.events.filter((e) => e[0] === 'error' || e[0] === 'cheat').length, 0);
    assert.deepEqual(server.denied, [], 'the client never wrote anything the rules would deny');
    // the replay of the online battle is a normal replay
    const replay = a.session.exportReplay(); assert.equal(replay.choices.length, ba.choiceHistory.length);
});

test('ranked result is settled into Elo for both players, once, and the winner gains what the loser loses (equal ratings)', async () => {
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice', { teamOffset: 0 }); const b = new Client(server, 'uidB', 'Bob', { teamOffset: 3 });
    const mid = await matchTwo(server, a, b, 'ranked', 1200, 1200);
    await Promise.all([a.openMatch(mid), b.openMatch(mid)]);
    await until(() => a.match.finished && b.match.finished, 10000, 'finish');
    const [ra, rb] = await Promise.all([a.match.settle(), b.match.settle()]);
    const winner = a.match.finished.win ? ra : rb, loser = a.match.finished.win ? rb : ra;
    if (a.match.finished.tie) { assert.equal(ra.delta, 0); assert.equal(rb.delta, 0); } else { assert.equal(winner.delta, 20); assert.equal(loser.delta, -20); }
    const lad = server.get(['ladder', 'pvp']);
    assert.equal(lad.uidA.games, 1); assert.equal(lad.uidB.games, 1);
    assert.equal(lad.uidA.rating, ra.after); assert.equal(lad.uidB.rating, rb.after);
    assert.equal(server.get(['applied', 'uidA', mid]), true);
    // second settle is a no-op
    assert.equal(await a.match.settle(), null);
    const again = new (require('../../js/online/net.js').Match)({ db: a.db, mid, uid: 'uidA', serverTs: require('./mock-rtdb.js').SV }); await again.load(); again.finished = a.match.finished; again.session = a.session;
    assert.deepEqual(await again.settle(), { already: true });
    assert.deepEqual(server.denied, []);
});

test('casual matches never touch the ladder', async () => {
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice'); const b = new Client(server, 'uidB', 'Bob', { teamOffset: 4 });
    const mid = await matchTwo(server, a, b, 'casual');
    await Promise.all([a.openMatch(mid), b.openMatch(mid)]);
    await until(() => a.match.finished && b.match.finished, 10000, 'finish');
    assert.equal(await a.match.settle(), null);
    assert.equal(server.get(['ladder']), undefined);
    assert.deepEqual(server.denied, []);
});

test('the other player\u2019s choice stays hidden until both have committed (commit/reveal)', async () => {
    const server = new MockServer();
    const a = new Client(server, 'uidA', 'Alice', { autoplay: false }); const b = new Client(server, 'uidB', 'Bob', { teamOffset: 2, autoplay: false });
    const mid = await matchTwo(server, a, b, 'casual');
    await Promise.all([a.openMatch(mid), b.openMatch(mid)]);
    // preview round: only A decides
    const pick = (c) => { const q = c.session.battle.getRequest(c.match.side); return [0, 1, 2, 3].map((i) => q.team[i].teamIdx); };
    assert.equal(a.session.submit(a.match.side, pick(a)).ok, true);
    await until(() => (server.get(['matches', mid, 'c', '1']) || {})[a.uid], 2000, 'A commit');
    await sleep(40);
    const r1 = server.get(['matches', mid, 'r', '1']);
    assert.equal(r1, undefined, 'no reveal while only one side has committed');
    assert.equal(b.session.battle.pending.got[a.match.side], undefined, 'B does not know A\u2019s pick yet');
    assert.equal(b.session.submit(b.match.side, pick(b)).ok, true);
    await until(() => a.session.battle.pending && a.session.battle.pending.type === 'move' && b.session.battle.pending && b.session.battle.pending.type === 'move', 3000, 'both reach the first turn');
    assert.deepEqual(a.session.battle.sides[0].bring.map((m) => m.name), b.session.battle.sides[0].bring.map((m) => m.name));
    assert.deepEqual(server.denied, []);
});
