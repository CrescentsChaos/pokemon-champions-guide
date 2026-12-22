'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { RulesServer } = require('./mockdb.js');
const { SV } = require('../online/mock-rtdb.js');

// The existing online flow must still work under the real, extended rules file.
test('ranked online match still works under the extended rules (no write is denied)', async () => {
    const { Client, matchTwo, until } = require('../online/harness.js');
    const server = new RulesServer();
    const a = new Client(server, 'uidA', 'Alice', { teamOffset: 0 }); const b = new Client(server, 'uidB', 'Bob', { teamOffset: 5 });
    const mid = await matchTwo(server, a, b, 'ranked', 1200, 1200);
    await Promise.all([a.openMatch(mid), b.openMatch(mid)]);
    await until(() => a.match.finished && b.match.finished, 15000, 'both finish');
    const [ra, rb] = await Promise.all([a.match.settle({ name: 'Alice' }), b.match.settle({ name: 'Bob' })]);
    assert.ok(ra && rb);
    assert.deepEqual(server.denied, []);
    assert.equal(server.get(['ladder', 'pvp', 'uidA', 'games']), 1);
});

const T = (n) => ({ tid: String(1000000000 + n), lname: 'user' + n, joined: SV, vis: { stats: 'public', history: 'friends', teams: 'public', friends: 'friends', achievements: 'public', online: 'friends', spectate: true } });
async function expectDenied(p) { await assert.rejects(p, /PERMISSION_DENIED/); }

test('trainer card: owner-only, members only, tid is write-once and unique, validation applies', async () => {
    const s = new RulesServer(); s.providers.guest = 'anonymous';
    const a = s.client('a').ref('trainer/a');
    await a.set(T(1));
    await expectDenied(s.client('b').ref('trainer/a/title').set('Hacked'));           // not the owner
    await expectDenied(s.client('guest').ref('trainer/guest').set(T(2)));               // guests have no profile
    await expectDenied(s.client('a').ref('trainer/a/tid').set('1234567890'));            // tid cannot change
    await expectDenied(s.client('a').ref('trainer/a/vis/stats').set('everyone'));        // enum
    await expectDenied(s.client('a').ref('trainer/a/bio').set('x'.repeat(200)));         // length
    await expectDenied(s.client('a').ref('trainer/a/rank').set('Champion'));             // unknown field
    await s.client('a').ref('trainer/a').update({ title: 'Rookie', bio: 'hello', region: 'BD', 'avatar/t': 'mon', 'avatar/id': 'pikachu' });
    await s.client('a').ref().update({ ['tids/' + T(1).tid]: 'a' });                     // claim the id that is in the card
    await expectDenied(s.client('b').ref().update({ ['tids/' + T(1).tid]: 'b', 'trainer/b': Object.assign(T(1), { lname: 'user2' }) })); // already taken / not theirs
    const b = T(3); await s.client('b').ref().update({ ['tids/' + b.tid]: 'b', 'trainer/b': b });
    await expectDenied(s.client('b').ref('tids/9999999999').set('b'));                   // must match own card
});

test('stats, history and teams respect the visibility the player chose', async () => {
    const s = new RulesServer();
    await s.client('a').ref('trainer/a').set(T(1)); await s.client('f').ref('trainer/f').set(T(2)); await s.client('x').ref('trainer/x').set(T(3));
    await s.client('a').ref('summary/a').set({ v: 1, n: 3, w: 2, l: 1, d: 0 });
    const rec = { ts: 5, res: 'w', mode: 'ranked', my: [1], op: [1], opp: { n: 'x' } };
    await s.client('a').ref('battles/a/b1').set(rec);
    await s.client('a').ref('replays/a/b1').set('zzz');
    await s.client('a').ref('teams/a/t1').set({ name: 'Mine', paste: 'Pikachu', updated: 1, public: false });
    await s.client('a').ref('teams/a/t2').set({ name: 'Open', paste: 'Pikachu', updated: 1, public: true });
    // stats are public; history is friends only; replays and private teams are owner only
    assert.equal((await s.client('x').ref('summary/a').once('value')).val().n, 3);
    await expectDenied(s.client('x').ref('battles/a').once('value'));
    await expectDenied(s.client('x').ref('replays/a/b1').once('value'));
    await expectDenied(s.client('x').ref('teams/a/t1').once('value'));
    await s.client('a').ref('pubteams/a/t2').set({ name: 'Open', paste: 'Pikachu', updated: 1, public: true });
    await expectDenied(s.client('a').ref('pubteams/a/t1').set({ name: 'Mine', paste: 'Pikachu', updated: 1, public: false })); // only public teams can be mirrored
    assert.equal((await s.client('x').ref('pubteams/a').once('value')).val().t2.name, 'Open');
    await expectDenied(s.client('x').ref('teams/a/t2').once('value')); await expectDenied(s.client('x').ref('teams/a').once('value'));
    await s.client('a').ref('trainer/a/vis/teams').set('private'); await expectDenied(s.client('x').ref('pubteams/a').once('value')); await s.client('a').ref('trainer/a/vis/teams').set('public');
    // becoming friends opens the history
    await s.client('a').ref('friends/a/f').set(true).then(() => assert.fail('cannot friend without a request'), () => {});
    await s.client('f').ref('requests/a/f').set({ name: 'user2', ts: SV });
    await s.client('a').ref().update({ 'friends/a/f': true, 'friends/f/a': true, 'requests/a/f': null });
    assert.ok((await s.client('f').ref('battles/a').once('value')).exists());
    await expectDenied(s.client('x').ref('battles/a').once('value'));
    // the owner can hide stats completely
    await s.client('a').ref('trainer/a/vis/stats').set('private');
    await expectDenied(s.client('x').ref('summary/a').once('value'));
    assert.ok((await s.client('a').ref('summary/a').once('value')).exists());
    // nobody writes someone else's data
    await expectDenied(s.client('x').ref('summary/a/w').set(999)); await expectDenied(s.client('x').ref('battles/a/b2').set(rec));
    // a summary whose totals do not add up is rejected
    await expectDenied(s.client('a').ref('summary/a').set({ v: 1, n: 5, w: 2, l: 1, d: 0 }));
});

test('friend requests: only the sender asks, only the receiver accepts, both sides are written together, unfriending works both ways', async () => {
    const s = new RulesServer(); s.providers.guest = 'anonymous';
    for (const u of ['a', 'b', 'c']) await s.client(u).ref('trainer/' + u).set(T(u.charCodeAt(0)));
    await expectDenied(s.client('c').ref('requests/b/a').set({ name: 'user1', ts: SV }));        // c cannot pretend to be a
    await expectDenied(s.client('guest').ref('requests/b/guest').set({ name: 'guest1', ts: SV })); // guests cannot befriend
    await s.client('a').ref('requests/b/a').set({ name: 'user97', ts: SV });
    await expectDenied(s.client('a').ref().update({ 'friends/a/b': true, 'friends/b/a': true }));  // the sender cannot accept their own request
    await expectDenied(s.client('c').ref('requests/b/a').remove());                                 // third parties cannot cancel
    await s.client('b').ref().update({ 'friends/b/a': true, 'friends/a/b': true, 'requests/b/a': null });
    assert.equal(s.get(['friends', 'a', 'b']), true); assert.equal(s.get(['friends', 'b', 'a']), true);
    await expectDenied(s.client('c').ref().update({ 'friends/c/a': true, 'friends/a/c': true }));   // no request: cannot add
    await s.client('a').ref().update({ 'friends/a/b': null, 'friends/b/a': null });                  // either side can remove both entries
    assert.equal(s.get(['friends', 'a']), undefined);
    await expectDenied(s.client('a').ref('requests/a/a').set({ name: 'user97', ts: SV }));        // not yourself
});

test('followers, challenges, presence and rivals', async () => {
    const s = new RulesServer();
    for (const u of ['a', 'b']) await s.client(u).ref('trainer/' + u).set(T(u.charCodeAt(0)));
    await s.client('a').ref().update({ 'following/a/b': true, 'followers/b/a': true });
    await expectDenied(s.client('a').ref('followers/b/b').set(true));                               // cannot add followers for others
    await expectDenied(s.client('a').ref().update({ 'following/a/a': true, 'followers/a/a': true })); // not yourself
    await s.client('a').ref('challenges/b/a').set({ name: 'user97', code: 'ABC123', ts: SV });
    await expectDenied(s.client('a').ref('challenges/b/a').set({ name: 'user97', code: 'abc', ts: SV })); // bad code
    await expectDenied(s.client('b').ref('challenges/b/a').set({ name: 'user98', code: 'ABC123', ts: SV })); // receiver cannot create one
    assert.ok((await s.client('b').ref('challenges/b').once('value')).exists());
    await expectDenied(s.client('x').ref('challenges/b').once('value'));
    await s.client('b').ref('challenges/b/a').remove();                                              // receiver declines
    await s.client('a').ref('presence/a').set({ on: true, t: SV });
    await expectDenied(s.client('b').ref('presence/a').once('value'));                              // online is friends-only and they are not friends
    await s.client('a').ref('rivals/a/b').set({ name: 'user98', ts: 1 });
    await expectDenied(s.client('b').ref('rivals/a').once('value'));
});

test('leaderboard rows cannot claim a rating the verified ladder does not hold', async () => {
    const s = new RulesServer();
    s.root.ladder = { pvp: { a: { name: 'Alice', rating: 1300, games: 10, wins: 6, losses: 4, ties: 0, peak: 1320, last: 'm', updated: 1 } } };
    const row = { name: 'Alice', region: 'BD', rating: 1300, peak: 1320, games: 10, wins: 6, losses: 4, ties: 0, wr: 600, updated: SV };
    await s.client('a').ref('boards/all/a').set(row);
    await expectDenied(s.client('a').ref('boards/all/a').set(Object.assign({}, row, { rating: 2500 })));
    await expectDenied(s.client('a').ref('boards/all/a').set(Object.assign({}, row, { peak: 2500 })));
    await expectDenied(s.client('b').ref('boards/all/a').set(row));
    await expectDenied(s.client('a').ref('boards/hacks/a').set(row));
    await s.client('a').ref('boards/s-2026-12/a').set(row);
    await s.client('a').ref('boards/f-champions-doubles/a').set({ name: 'Alice', games: 5, wins: 3, losses: 2, ties: 0, wr: 600 });
    assert.ok((await s.client('zz').ref('boards/all').orderByChild('rating').limitToLast(5).once('value')).exists());
});

test('shared team codes and trophies', async () => {
    const s = new RulesServer();
    for (const u of ['a', 'b']) await s.client(u).ref('trainer/' + u).set(T(u.charCodeAt(0)));
    await s.client('a').ref('shared/ABCD2345').set({ uid: 'a', name: 'Team', paste: 'Pikachu', by: 'user97', ts: SV });
    await expectDenied(s.client('b').ref('shared/ABCD2345').remove());
    await expectDenied(s.client('b').ref('shared/ZZZZ9999').set({ uid: 'a', name: 'x', paste: 'p', by: 'user97', ts: SV })); // cannot attribute to someone else
    assert.equal((await s.client('b').ref('shared/ABCD2345').once('value')).val().name, 'Team');
    await s.client('a').ref('shared/ABCD2345').remove();
});

test('spectating needs both players to opt in, and only players can list a match as live', async () => {
    const s = new RulesServer();
    s.root.matches = { m1: { players: ['a', 'b'], names: ['A', 'B'], ratings: [1200, 1200], seed: 's', mode: 'casual', rules: { tera: false }, created: 1 } };
    await expectDenied(s.client('x').ref('matches/m1').once('value'));
    await s.client('a').ref('spectate/m1/a').set(true);
    await expectDenied(s.client('x').ref('matches/m1').once('value'));                              // only one player opted in
    await expectDenied(s.client('x').ref('spectate/m1/x').set(true));                                // not a player
    await s.client('b').ref('spectate/m1/b').set(true);
    assert.ok((await s.client('x').ref('matches/m1').once('value')).exists());
    await expectDenied(s.client('x').ref('matches/m1/status').set('over'));                          // spectators can read, never write
    await s.client('a').ref('live/m1').set({ mode: 'casual', n0: 'A', n1: 'B', ts: SV, p0: 'a', p1: 'b' });
    await expectDenied(s.client('x').ref('live/m1').set({ mode: 'casual', n0: 'A', n1: 'B', ts: SV, p0: 'a', p1: 'b' }));
    assert.ok((await s.client('x').ref('live').orderByChild('ts').limitToLast(10).once('value')).exists());
});

test('tournaments: host-run, players join while open, trophies only from the host of a finished tournament', async () => {
    const s = new RulesServer();
    for (const u of ['h', 'p1', 'p2']) await s.client(u).ref('trainer/' + u).set(T(u.charCodeAt(0) + u.length));
    const meta = { name: 'Winter Cup', host: 'h', hostName: 'host', fmt: 'champions-doubles', max: 8, start: s.now + 1e6, status: 'open', created: SV };
    await expectDenied(s.client('p1').ref('tournaments/t1').set(meta));                              // host must be the creator
    await s.client('h').ref('tournaments/t1').set(meta);
    await s.client('p1').ref('tournaments/t1/players/p1').set({ name: 'p1', ts: SV });
    await expectDenied(s.client('p1').ref('tournaments/t1/players/p2').set({ name: 'p2', ts: SV })); // only yourself
    await expectDenied(s.client('p2').ref('tournaments/t1/status').set('live'));                     // only the host changes it
    await expectDenied(s.client('p2').ref('trophies/p2/t1').set({ place: 1, name: 'Winter Cup', ts: SV, of: 2 }));
    await s.client('h').ref('tournaments/t1').update({ status: 'live', bracket: '{}' });
    await expectDenied(s.client('p2').ref('tournaments/t1/players/p2').set({ name: 'p2', ts: SV })); // closed once live
    await expectDenied(s.client('h').ref('trophies/p1/t1').set({ place: 1, name: 'Winter Cup', ts: SV, of: 2 })); // not finished yet
    await s.client('h').ref().update({ 'tournaments/t1/status': 'done', 'tournaments/t1/results': '[]', 'trophies/p1/t1': { place: 1, name: 'Winter Cup', ts: SV, of: 2 } });
    assert.equal(s.get(['trophies', 'p1', 't1', 'place']), 1);
    await expectDenied(s.client('p1').ref('trophies/p1/t2').set({ place: 1, name: 'Fake', ts: SV, of: 2 })); // cannot award yourself
});
