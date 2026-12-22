'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { RulesServer } = require('./mockdb.js');
const { SV } = require('../online/mock-rtdb.js');
const { playBattle, slotsOf } = require('./helpers.js');
const A = require('../../js/profile/analysis.js');
const Store = require('../../js/profile/store.js');
const Social = require('../../js/profile/social.js');
const Tour = require('../../js/profile/tournaments.js');

const mk = (server, uid, name) => { server.root.profiles = server.root.profiles || {}; server.root.profiles[uid] = { name, created: 1 };
    const db = server.client(uid); return { db, store: Store.create({ db, uid, name, serverTs: SV, analysis: A }), social: Social.create({ db, uid, name, serverTs: SV, now: () => server.now }), tour: Tour.create({ db, uid, name, serverTs: SV }) }; };
function battleRec(seed, ts, extra) {
    const { battle, teams } = playBattle(seed, seed % 7, (seed * 3 + 2) % 12);
    return A.summarizeBattle(battle, 0, Object.assign({ ts, mode: 'ranked', fmt: 'champions-doubles', opp: { name: 'Bob', uid: 'uidB', rating: 1200 }, rating: { kind: 'pvp', before: 1200, after: 1212 }, team: { id: 'T1', name: 'Alice team' }, durationSec: 240, slots: slotsOf(teams) }, extra || {}));
}
const deny = (p) => assert.rejects(p, /PERMISSION_DENIED/);

test('ensureTrainer creates a unique trainer card once and keeps it', async () => {
    const s = new RulesServer(); const a = mk(s, 'a', 'Alice'), b = mk(s, 'b', 'Bob');
    const ta = await a.store.ensureTrainer(); const tb = await b.store.ensureTrainer();
    assert.match(ta.tid, /^\d{10}$/); assert.notEqual(ta.tid, tb.tid); assert.equal(ta.lname, 'alice'); assert.equal(ta.vis.spectate, false); assert.equal(ta.vis.history, 'friends');
    assert.equal(s.get(['tids', ta.tid]), 'a');
    assert.equal((await a.store.ensureTrainer()).tid, ta.tid);
    assert.equal((await b.store.findByTid(Store.fmtTid(ta.tid))).uid, 'a');
    const found = await b.store.search('ali'); assert.deepEqual(found.map((x) => x.name), ['Alice']);
    assert.deepEqual(await b.store.search('a'), []);
    await a.store.updateTrainer({ title: 'Trainer', bio: 'hi', region: 'bd', avatar: { t: 'mon', id: 'Pikachu' }, vis: { stats: 'private', spectate: true, bogus: 'x' }, fav: { mon: 'Pikachu' } });
    const t = await a.store.getTrainer(); assert.equal(t.region, 'BD'); assert.equal(t.vis.stats, 'private'); assert.equal(t.vis.spectate, true); assert.equal(t.avatar.id, 'Pikachu');
    await assert.rejects(a.store.updateTrainer({ region: 'XYZ' }), /2 letter/);
    await a.social.goOnline('private'); await a.store.saveSettings({ notif: { friends: false } });
    assert.deepEqual(await a.store.loadSettings(), { notif: { friends: false, challenges: false, tournaments: false, season: false, achievements: false } });
    assert.deepEqual(s.denied, []);
});

test('recordBattle stores the record, the replay, the summary and the leaderboard rows, once', async () => {
    const s = new RulesServer(); const a = mk(s, 'a', 'Alice'); await a.store.ensureTrainer();
    s.root.ladder = { pvp: { a: { name: 'Alice', rating: 1212, games: 1, wins: 1, losses: 0, ties: 0, peak: 1212, last: 'm1', updated: 1 } } };
    const rec = battleRec(3, s.now); const replay = { version: 1, seed: 'x', teams: [{ name: 'A' }], choices: [{ side: 0, choice: [1, 2] }] };
    const out = await a.store.recordBattle('m1', rec, replay);
    assert.equal(out.summary.n, 1); assert.equal((await a.store.loadSummary()).n, 1);
    assert.ok(out.fresh.some((x) => x.id === 'battles-1'), 'first battle unlocks an achievement'); assert.ok(s.get(['achievements', 'a', 'battles-1']));
    const again = await a.store.syncAchievements(); assert.deepEqual(again.fresh, [], 'nothing is stamped twice'); assert.ok(again.times['battles-1']);
    assert.equal((await mk(s, 'z', 'Zed').store.loadAchievementTimes('a'))['battles-1'] > 0, true);
    const hist = await a.store.loadRecords('a', 10); assert.equal(hist.length, 1); assert.equal(hist[0].id, 'm1'); assert.ok(Array.isArray(hist[0].fo) && Array.isArray(hist[0].t1), 'empty arrays restored after the database dropped them');
    assert.deepEqual(await a.store.loadReplay('m1'), replay);
    assert.equal((await a.store.recordBattle('m1', rec, replay)).duplicate, true); assert.equal((await a.store.loadSummary()).n, 1);
    assert.equal(s.get(['boards', 'all', 'a', 'rating']), 1212); assert.equal(s.get(['boards', 'f-champions-doubles', 'a', 'games']), 1);
    assert.ok(s.get(['boards', 's-' + A.seasonId(s.now), 'a']));
    assert.deepEqual(s.denied, []);
});
test('many battles: summary stays equal to a rebuild, old records are pruned, lifetime totals stay', async () => {
    const s = new RulesServer(); const a = mk(s, 'a', 'Alice'); await a.store.ensureTrainer();
    const total = Store.MAX_RECORDS + 6; const recs = [];
    const base = battleRec(1, 0);
    for (let i = 0; i < total; i++) { const r = JSON.parse(JSON.stringify(base)); r.ts = 1e12 + i * 1000; r.res = i % 3 === 0 ? 'l' : 'w'; r.rt.b = 1200; r.rt.a = 1200; r.rt.d = 0; recs.push(r); await a.store.recordBattle('b' + i, r, null); }
    const sum = await a.store.loadSummary(); assert.equal(sum.n, total); assert.equal(sum.w + sum.l, total);
    assert.equal(Object.keys(s.get(['battles', 'a'])).length, Store.MAX_RECORDS);
    assert.ok(!s.get(['battles', 'a', 'b0']) && s.get(['battles', 'a', 'b' + (total - 1)]));
    const exp = A.rebuild(recs.map((r, i) => Object.assign({ id: 'b' + i }, r))); assert.equal(sum.w, exp.w); assert.equal(sum.best, exp.best);
    assert.deepEqual(s.denied, []);
}, { timeout: 60000 });

test('visibility: another player sees stats or history only as the owner allows', async () => {
    const s = new RulesServer(); const a = mk(s, 'a', 'Alice'), x = mk(s, 'x', 'Xena'), f = mk(s, 'f', 'Fay');
    for (const p of [a, x, f]) await p.store.ensureTrainer();
    await a.store.recordBattle('m1', battleRec(2, s.now), null);
    assert.equal((await x.store.loadSummary('a')).n, 1);
    await deny(x.store.loadRecords('a', 5));
    await f.social.sendRequest('a'); assert.equal(await a.social.accept('f'), 'friends'); assert.equal((await f.store.loadRecords('a', 5)).length, 1);
    await a.store.updateTrainer({ vis: { stats: 'friends' } }); await deny(x.store.loadSummary('a')); assert.equal((await f.store.loadSummary('a')).n, 1);
});

test('teams: save, edit, duplicate, favourite, archive, share by code, import, public listing, delete, limit', async () => {
    const s = new RulesServer(); const a = mk(s, 'a', 'Alice'), b = mk(s, 'b', 'Bob'); await a.store.ensureTrainer(); await b.store.ensureTrainer();
    await assert.rejects(a.store.saveTeam({ name: 'Empty', paste: ' ' }), /at least one/);
    const id = await a.store.saveTeam({ name: 'Rain', paste: 'Pelipper\nAbility: Drizzle\n- Surf', sp: 'Pelipper', ok: true });
    await a.store.saveTeam({ id, name: 'Rain v2', paste: 'Pelipper\n- Surf\n- Hurricane', sp: 'Pelipper', public: true, ok: true });
    const t = (await a.store.listTeams())[0]; assert.equal(t.name, 'Rain v2'); assert.equal(t.public, true); assert.ok(t.created);
    const copy = await a.store.duplicateTeam(id); assert.equal((await a.store.listTeams()).length, 2);
    await a.store.patchTeam(copy, { fav: true }); assert.equal((await a.store.listTeams())[0].id, copy, 'favourites first');
    await a.store.patchTeam(copy, { arch: true, name: 'Old rain' }); await a.store.patchTeam(id, { public: false }); assert.deepEqual(await b.store.publicTeams('a'), []); await a.store.patchTeam(id, { public: true }); assert.equal((await a.store.listTeams()).find((x) => x.id === copy).arch, true);
    assert.deepEqual((await b.store.publicTeams('a')).map((x) => x.name), ['Rain v2']); await deny(b.store.listTeams('a')); await deny(b.db.ref('teams/a/' + id).once('value'));
    const code = await a.store.shareTeam(copy); assert.match(code, /^[A-Z2-9]{8}$/);
    const imp = await b.store.importCode(code.toLowerCase()); assert.equal(imp.name, 'Old rain'); assert.equal(imp.by, 'Alice');
    await assert.rejects(b.store.importCode('ZZZZZZZZ'), /No team/); await assert.rejects(b.store.importCode('abc'), /8 letters/);
    await b.store.saveTeam({ name: imp.name, paste: imp.paste });
    await a.store.deleteTeam(copy); assert.equal((await a.store.listTeams()).length, 1);
    for (let i = 0; i < Store.MAX_TEAMS - 1; i++) await a.store.saveTeam({ name: 'T' + i, paste: 'Pikachu' });
    await assert.rejects(a.store.saveTeam({ name: 'one too many', paste: 'Pikachu' }), /up to/);
    assert.deepEqual(s.denied, []);
}, { timeout: 60000 });

test('leaderboards: global, regional, seasonal, win rate; own rank', async () => {
    const s = new RulesServer(); const ps = {};
    const rows = { a: [1500, 'BD', 40, 30], b: [1400, 'BD', 30, 21], c: [1300, 'US', 12, 9], d: [1250, 'US', 8, 7], e: [1100, 'BD', 20, 5] };
    s.root.ladder = { pvp: {} };
    for (const k of Object.keys(rows)) { const [r, reg, g, w] = rows[k]; ps[k] = mk(s, k, 'Player' + k); s.root.ladder.pvp[k] = { name: 'Player' + k, rating: r, games: g, wins: w, losses: g - w, ties: 0, peak: r, last: 'm', updated: 1 };
        await ps[k].store.ensureTrainer(); await ps[k].store.updateTrainer({ region: reg }); const wr = g >= 10 ? Math.round(1000 * w / g) : undefined;
        await ps[k].db.ref('boards/all/' + k).set({ name: 'Player' + k, region: reg, rating: r, peak: r, games: g, wins: w, losses: g - w, ties: 0, wr, updated: SV }); }
    const x = ps.a.store;
    assert.deepEqual((await x.leaderboard('all', 'rating', 3)).map((r) => r.id), ['a', 'b', 'c']);
    assert.deepEqual((await x.leaderboard('all', 'rating', 10, 'US')).map((r) => r.id), ['c', 'd']);
    assert.deepEqual((await x.leaderboard('all', 'wr', 10)).map((r) => r.id), ['d', 'a', 'b', 'c', 'e'].sort((p, q) => (rows[q][3] / rows[q][2]) - (rows[p][3] / rows[p][2]) || 0).filter((id) => rows[id][2] >= 10 && true));
    assert.equal(await x.rankIn('all', 'rating', 1300), 3); assert.equal(await x.rankIn('all', 'rating', 1300, 'US'), 1); assert.equal(await x.rankIn('all', 'rating', undefined), null);
    assert.deepEqual(await x.leaderboard('s-2026-12', 'rating', 5), []);
});

test('friends, followers, rivals, challenges, presence and live matches', async () => {
    const s = new RulesServer(); const a = mk(s, 'a', 'Alice'), b = mk(s, 'b', 'Bob'), c = mk(s, 'c', 'Cyd'); for (const p of [a, b, c]) await p.store.ensureTrainer();
    await assert.rejects(a.social.sendRequest('a'), /yourself/);
    assert.equal(await a.social.sendRequest('b'), 'sent'); assert.equal((await b.social.incomingRequests())[0].name, 'Alice'); assert.equal(await a.social.hasRequestTo('b'), true);
    await a.social.cancelRequest('b'); assert.equal((await b.social.incomingRequests()).length, 0);
    await a.social.sendRequest('b'); assert.equal(await b.social.sendRequest('a'), 'friends', 'asking someone who already asked you makes you friends');
    assert.deepEqual(await a.social.friends(), ['b']); assert.deepEqual(await b.social.friends(), ['a']); await assert.rejects(a.social.sendRequest('b'), /already/);
    await a.social.follow('c'); assert.deepEqual(await c.social.followers('c'), ['a']); assert.equal(await a.social.isFollowing('c'), true); await a.social.unfollow('c'); assert.deepEqual(await a.social.following(), []);
    await a.social.addRival('c', 'Cyd'); assert.deepEqual((await a.social.rivals()).map((r) => r.uid), ['c']); await a.social.removeRival('c');
    // presence: friends see it, strangers do not; hidden status publishes nothing
    await a.social.goOnline('friends'); const seen = []; const off = b.social.watchPresence(['a'], (l) => seen.push(l)); await new Promise((r) => setImmediate(r)); await new Promise((r) => setImmediate(r));
    assert.equal(seen[seen.length - 1][0].on, true); off();
    await deny(c.db.ref('presence/a').once('value'));
    // challenge a friend with a private room code, they see it, decline it; expired ones vanish
    await a.social.sendChallenge('b', 'abc123', 'bo3?', true); const ch = await b.social.challenges(); assert.equal(ch[0].code, 'ABC123'); assert.equal(ch[0].from, 'a');
    s.advance(16 * 60 * 1000); assert.deepEqual(await b.social.challenges(), []); await b.social.declineChallenge('a');
    // spectating needs both players
    s.root.matches = { m9: { players: ['a', 'b'], names: ['Alice', 'Bob'], ratings: [1200, 1200], seed: 's', mode: 'casual', rules: {}, created: 1 } };
    await a.social.setSpectate('m9', true); await a.social.publishLive('m9', { mode: 'casual', n0: 'Alice', n1: 'Bob', p0: 'a', p1: 'b' });
    await deny(c.db.ref('matches/m9').once('value')); await b.social.setSpectate('m9', true); assert.ok((await c.db.ref('matches/m9').once('value')).exists());
    assert.equal((await c.social.listLive())[0].mid, 'm9'); await a.social.endLive('m9'); assert.deepEqual(await c.social.listLive(), []);
    assert.deepEqual(s.denied, []);
});

test('bracket maths for every size: byes, advancing, champion, placements', () => {
    for (let n = 2; n <= 20; n++) {
        const players = Array.from({ length: n }, (_, i) => ({ uid: 'p' + (i + 1), name: 'P' + (i + 1) }));
        let br = Tour.makeBracket(players);
        assert.equal(br.size, Math.pow(2, Math.ceil(Math.log2(n))));
        // top seed gets a bye whenever there is one
        if (n < br.size) { assert.ok(br.rounds[0].some((m) => m.w === 'p1' && (!m.a || !m.b)), 'seed 1 has a bye for n=' + n); }
        let guard = 0;
        while (!Tour.champion(br) && guard++ < 100) { outer: for (let r = 0; r < br.rounds.length; r++) for (let i = 0; i < br.rounds[r].length; i++) { const m = br.rounds[r][i]; if (!m.w && m.a && m.b) { br = Tour.setWinner(br, r, i, m.a < m.b ? m.a : m.b); break outer; } } }
        assert.ok(Tour.champion(br), 'finished n=' + n);
        const pl = Tour.placements(br); assert.equal(pl[0].place, 1); assert.equal(pl[1].place, 2); assert.equal(new Set(pl.map((p) => p.uid)).size, pl.length);
        assert.equal(pl.filter((p) => p.place === 3).length, n === 2 ? 0 : n === 3 ? 1 : 2);
    }
    const br = Tour.makeBracket([{ uid: 'a', name: 'A' }, { uid: 'b', name: 'B' }, { uid: 'c', name: 'C' }, { uid: 'd', name: 'D' }]);
    assert.throws(() => Tour.setWinner(br, 1, 0, 'a'), /not ready/); assert.throws(() => Tour.setWinner(br, 0, 0, 'z'), /one of the two/);
    const b2 = Tour.setWinner(br, 0, 0, 'a'); assert.throws(() => Tour.setWinner(b2, 0, 0, 'a'), /already/); assert.equal(br.rounds[0][0].w, null, 'input is not modified');
    assert.deepEqual(Tour.seedOrder(8), [1, 8, 4, 5, 2, 7, 3, 6]);
});

test('tournament lifecycle through the real rules: join, start, report, trophies, board', async () => {
    const s = new RulesServer(); s.root.ladder = { pvp: {} };
    const ps = {}; for (const k of ['h', 'p1', 'p2', 'p3', 'p4']) { ps[k] = mk(s, k, 'Name' + k); await ps[k].store.ensureTrainer(); }
    const id = await ps.h.tour.create({ name: 'Winter Cup', max: 8, start: s.now + 60000 });
    await assert.rejects(ps.h.tour.create({ name: 'x', start: 1 }), /name/);
    for (const k of ['p1', 'p2', 'p3', 'p4']) await ps[k].tour.join(id);
    await assert.rejects(ps.p1.tour.start(id), /Only the host/); await assert.rejects(ps.h.tour.report(id, 0, 0, 'p1'), /not running/);
    const br = await ps.h.tour.start(id); assert.equal(br.rounds.length, 2);
    await assert.rejects(ps.p5 ? ps.p5.tour.join(id) : ps.p1.tour.join(id), /closed/);
    const m0 = br.rounds[0][0], m1 = br.rounds[0][1];
    await ps.h.tour.report(id, 0, 0, m0.a); await ps.h.tour.report(id, 0, 1, m1.a);
    const live = await ps.h.tour.get(id); assert.equal(live.status, 'live'); const mid = ps.h.tour.bracket(live); assert.equal(Tour.nextMatch(mid, m0.a).opp, m1.a);
    await ps.h.tour.report(id, 1, 0, m0.a);
    const done = await ps.p1.tour.get(id); assert.equal(done.status, 'done'); const tr = await ps.p1.store.loadTrophies(m0.a); assert.equal(tr[0].place, 1); assert.equal(tr[0].of, 4);
    const champ = ps[m0.a]; const row = await champ.tour.syncBoard(await champ.store.loadTrophies(), 1); assert.equal(row.pts, 10); assert.equal((await champ.store.leaderboard('t', 'pts', 5))[0].id, m0.a);
    assert.equal((await ps.p1.tour.list())[0].id, id); assert.deepEqual(s.denied, []);
});
