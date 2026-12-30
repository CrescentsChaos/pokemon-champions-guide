'use strict';
/** Online Singles: the battle type travels in the match rules, casual players only meet the same type, Doubles writes what it always did. */
const test = require('node:test');
const assert = require('node:assert/strict');
const { MockServer, SV, Online, until, sleep } = require('./harness.js');

const mk = (server, uid) => new Online.Lobby({ db: server.client(uid), uid, name: 'P' + uid, serverTs: SV });
function watch(lobbies, got) { lobbies.forEach((l) => { l.on('matched', (x) => got.push([l.uid, x.mid])); l.on('error', (e) => { throw e; }); }); }

test('casual queue pairs only the same battle type', async () => {
    const server = new MockServer(); const lobbies = ['d1', 's1', 't1', 's2', 'd2', 't2'].map((u) => mk(server, u)); const got = []; watch(lobbies, got);
    const type = { d: undefined, s: 'singles', t: 'singles6' };
    for (const l of lobbies) await l.queueUp('casual', 1200, type[l.uid[0]]);
    await until(() => got.length === 6, 8000, 'three matches');
    const mid = Object.fromEntries(got);
    for (const k of ['d', 's', 't']) {
        assert.equal(mid[k + '1'], mid[k + '2'], k + ' players meet each other');
        assert.deepEqual(server.get(['matches', mid[k + '1'], 'rules']), type[k] ? { tera: false, battle: type[k] } : { tera: false });
    }
    await sleep(20); lobbies.forEach((l) => l._stop());
});

test('private room: the guest gets the host\u2019s battle type', async () => {
    const server = new MockServer(); const host = mk(server, 'uH'), guest = mk(server, 'uG'); const got = []; watch([host, guest], got);
    const code = await host.createRoom({ tera: false, battle: 'singles6' });
    const info = await guest.joinRoom(code); assert.equal(info.battle, 'singles6');
    await until(() => got.length === 2, 4000, 'room match');
    assert.equal(server.get(['matches', got[0][1], 'rules', 'battle']), 'singles6');
});
