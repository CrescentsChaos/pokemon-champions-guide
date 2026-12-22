'use strict';
/** The real browser netcode (Lobby + Match) playing a server-made match, then the server rating it. */
const test = require('node:test');
const assert = require('node:assert');
const Hn = require('../online/harness.js');
const T = require('./helpers.js');

function adminStore(server) {
    const db = server.client('__server');
    const parts = (p) => String(p).split('/').filter(Boolean);
    const get = async (p) => (await db.ref(p).once('value')).val();
    const apply = (list) => { list.forEach(([p, v]) => server._setAt(parts(p), v === null ? null : JSON.parse(JSON.stringify(v)))); server._notify(list.map(([p]) => parts(p))); };
    return { get, async update(up) { apply(Object.entries(up)); }, async transaction(p, fn) { const next = fn(await get(p)); if (next === undefined) return { committed: false, value: await get(p) }; apply([[p, next]]); return { committed: true, value: next }; } };
}

test('queue, server match, lockstep battle, server verdict', async () => {
    const server = new Hn.MockServer();
    const w = T.world({ store: adminStore(server) });
    w.clock.t = Date.now();
    await w.service.setLive(true);
    const a = new Hn.Client(server, 'alice', 'Alice', { teamOffset: 0 }), b = new Hn.Client(server, 'bob', 'Bob', { teamOffset: 5 });
    const got = [], lobbies = [a, b].map((c) => { const l = c.lobby(); l.on('matched', (x) => got.push(x.mid)); l.on('error', (e) => { throw e; }); return l; });
    for (const l of lobbies) await l.queueRanked('vgc');
    w.clock.t = Date.now();
    const [mid] = await w.service.matchmake('vgc');
    assert.ok(mid);
    await Hn.until(() => got.length === 2, 6000, 'both invited');
    await Promise.all([a.openMatch(mid), b.openMatch(mid)]);
    await Hn.until(() => a.match.finished && b.match.finished, 20000, 'battle end');
    assert.strictEqual(await a.match.settle(), null, 'clients never write ratings for server matches');
    w.clock.t = Date.now();
    const res = await w.service.processMatch(mid);
    assert.strictEqual(res.status, 'final');
    assert.strictEqual(res.result.winner, a.match.finished.winner);
    assert.deepStrictEqual(server.denied, []);
    a.match.dispose(); b.match.dispose();
});
