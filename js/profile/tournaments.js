/**
 * Tournaments (single elimination, run by the host). UMD (window.PCGTournaments).
 * Pure bracket maths (makeBracket / setWinner / placements) plus the database operations.
 * The host reports match results; trophies are written for the top finishers when the final is decided. Without a game server a host is trusted for results,
 * which is why a tournament page always shows who the host is.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PCGTournaments = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const POINTS = { 1: 10, 2: 6, 3: 3 };
    const pow2 = (n) => { let s = 2; while (s < n) s *= 2; return s; };
    /** Standard seeding order for a bracket of `size` slots (1 plays size, 2 plays size-1, ...), top seeds on opposite halves. */
    function seedOrder(size) { let order = [1, 2]; while (order.length < size) { const m = order.length * 2 + 1; order = [].concat.apply([], order.map((x) => [x, m - x])); } return order; }
    /** players: [{uid,name}] in seed order (best first). Returns { size, rounds:[[{a,b,w}]] } with byes already advanced. */
    function makeBracket(players) {
        if (players.length < 2) throw new Error('A tournament needs at least 2 players.');
        const size = pow2(players.length); const slots = seedOrder(size).map((s) => (s <= players.length ? players[s - 1].uid : null));
        const rounds = []; let cur = []; for (let i = 0; i < size; i += 2) cur.push({ a: slots[i], b: slots[i + 1], w: null });
        rounds.push(cur); while (cur.length > 1) { const nx = []; for (let i = 0; i < cur.length; i += 2) nx.push({ a: null, b: null, w: null }); rounds.push(nx); cur = nx; }
        const br = { size, rounds, names: {} }; players.forEach((p) => { br.names[p.uid] = p.name; });
        return settleByes(br);
    }
    function settleByes(br) {
        let changed = true;
        while (changed) {
            changed = false;
            br.rounds.forEach((rd, r) => rd.forEach((m, i) => {
                if (m.w) return;
                // a round-0 match with one empty side is a bye; later rounds only decide when both feeders are done
                const ready = r === 0 || (br.rounds[r - 1][i * 2].w !== null && br.rounds[r - 1][i * 2 + 1].w !== null);
                if (ready && ((m.a && !m.b) || (!m.a && m.b))) { setW(br, r, i, m.a || m.b); changed = true; }
            }));
        }
        return br;
    }
    function setW(br, r, i, uid) {
        br.rounds[r][i].w = uid;
        if (r + 1 < br.rounds.length) { const nx = br.rounds[r + 1][i >> 1]; if (i % 2 === 0) nx.a = uid; else nx.b = uid; }
    }
    /** Host reports a result. Returns a new bracket. */
    function setWinner(br, r, i, uid) {
        br = JSON.parse(JSON.stringify(br)); const m = br.rounds[r] && br.rounds[r][i];
        if (!m) throw new Error('No such match.'); if (m.w) throw new Error('That match already has a result.');
        if (!m.a || !m.b) throw new Error('That match is not ready yet.'); if (uid !== m.a && uid !== m.b) throw new Error('The winner must be one of the two players.');
        setW(br, r, i, uid); return settleByes(br);
    }
    const champion = (br) => br.rounds[br.rounds.length - 1][0].w;
    /** After the final: [{uid,name,place}]. Place 3 is shared by the two semifinal losers. Players knocked out earlier are not listed. */
    function placements(br) {
        const fin = br.rounds[br.rounds.length - 1][0]; if (!fin.w) return null; const out = []; const nm = (u) => br.names[u] || 'Player';
        out.push({ uid: fin.w, name: nm(fin.w), place: 1 }); const loser = fin.a === fin.w ? fin.b : fin.a; out.push({ uid: loser, name: nm(loser), place: 2 });
        if (br.rounds.length >= 2) br.rounds[br.rounds.length - 2].forEach((m) => { const l = m.a && m.b ? (m.w === m.a ? m.b : m.a) : null; if (l) out.push({ uid: l, name: nm(l), place: 3 }); });
        return out;
    }
    const nextMatch = (br, uid) => { for (let r = 0; r < br.rounds.length; r++) for (let i = 0; i < br.rounds[r].length; i++) { const m = br.rounds[r][i]; if (!m.w && m.a && m.b && (m.a === uid || m.b === uid)) return { r, i, m, opp: m.a === uid ? m.b : m.a }; } return null; };
    const eliminated = (br, uid) => br.rounds.some((rd) => rd.some((m) => m.w && m.w !== uid && (m.a === uid || m.b === uid)));

    function create(o) {
        const db = o.db, uid = o.uid, TS = o.serverTs; let name = o.name || 'Trainer';
        const ref = (p) => db.ref(p); const get = (p) => ref(p).once('value').then((s) => s.val());
        const t = { setName: (n) => { name = n; } };
        const row = (id, v) => Object.assign({ id, count: Object.keys(v.players || {}).length }, v);
        t.create = async function (d) {
            const nm = String(d.name || '').trim(); if (nm.length < 3) throw new Error('Give the tournament a name of at least 3 characters.');
            const max = Math.max(4, Math.min(64, d.max | 0 || 16)); const start = Number(d.start); if (!Number.isFinite(start)) throw new Error('Pick a start time.');
            const r = ref('tournaments').push();
            await r.set({ name: nm.slice(0, 40), host: uid, hostName: name, fmt: String(d.fmt || 'champions-doubles').slice(0, 30), max, start, status: 'open', created: TS, desc: String(d.desc || '').slice(0, 200) });
            return r.key;
        };
        t.get = async (id) => { const v = await get('tournaments/' + id); return v ? row(id, v) : null; };
        t.list = async function () {
            const snap = await ref('tournaments').orderByChild('start').limitToLast(60).once('value'); const out = [];
            snap.forEach((c) => { const v = c.val(); if (v) out.push(row(c.key, v)); }); return out.sort((a, b) => a.start - b.start);
        };
        t.join = async function (id) {
            const tt = await t.get(id); if (!tt) throw new Error('That tournament no longer exists.'); if (tt.status !== 'open') throw new Error('Registration is closed.'); if (tt.count >= tt.max) throw new Error('This tournament is full.');
            await ref('tournaments/' + id + '/players/' + uid).set({ name, ts: TS });
        };
        t.leave = async function (id) { const tt = await t.get(id); if (tt && tt.status !== 'open') throw new Error('You cannot leave once the tournament has started.'); await ref('tournaments/' + id + '/players/' + uid).remove(); };
        /** Host starts it: players are seeded by their current online rating (unrated players last), bracket is stored as JSON. */
        t.start = async function (id) {
            const tt = await t.get(id); if (!tt) throw new Error('That tournament no longer exists.'); if (tt.host !== uid) throw new Error('Only the host can start it.'); if (tt.status !== 'open') throw new Error('Already started.');
            const ids = Object.keys(tt.players || {}); if (ids.length < 2) throw new Error('At least 2 players have to register first.');
            const ratings = await Promise.all(ids.map((u) => get('ladder/pvp/' + u + '/rating').catch(() => null)));
            const players = ids.map((u, i) => ({ uid: u, name: tt.players[u].name, r: ratings[i] || 0 })).sort((a, b) => b.r - a.r || a.name.localeCompare(b.name));
            const br = makeBracket(players); await ref('tournaments/' + id).update({ status: 'live', bracket: JSON.stringify(br) });
            const fin = br.rounds[br.rounds.length - 1][0]; if (fin.w) await t.finish(id, br, tt);
            return br;
        };
        t.bracket = (tt) => (tt && tt.bracket ? JSON.parse(tt.bracket) : null);
        t.report = async function (id, r, i, winner) {
            const tt = await t.get(id); if (!tt || tt.host !== uid) throw new Error('Only the host can report results.'); if (tt.status !== 'live') throw new Error('The tournament is not running.');
            const br = setWinner(t.bracket(tt), r, i, winner); const done = !!br.rounds[br.rounds.length - 1][0].w;
            if (done) return t.finish(id, br, tt); await ref('tournaments/' + id + '/bracket').set(JSON.stringify(br)); return br;
        };
        t.finish = async function (id, br, tt) {
            const pl = placements(br); const up = {}; up['tournaments/' + id + '/bracket'] = JSON.stringify(br); up['tournaments/' + id + '/status'] = 'done'; up['tournaments/' + id + '/results'] = JSON.stringify(pl);
            const of = Object.keys(tt.players || {}).length;
            pl.forEach((p) => { up['trophies/' + p.uid + '/' + id] = { place: p.place, name: tt.name, ts: TS, of }; });
            await ref().update(up); return br;
        };
        t.cancel = async function (id) { const tt = await t.get(id); if (!tt || tt.host !== uid) throw new Error('Only the host can cancel.'); if (tt.status === 'done') throw new Error('Finished tournaments stay on record.'); await ref('tournaments/' + id).remove(); };
        /** Own leaderboard row from the trophies the hosts wrote for you. */
        t.syncBoard = async function (trophies, playedCount) {
            if (!trophies.length && !playedCount) return null;
            const pts = trophies.reduce((n, x) => n + (POINTS[x.place] || 0), 0), first = trophies.filter((x) => x.place === 1).length;
            const row = { name, pts, first, played: Math.max(playedCount || 0, trophies.length), updated: TS };
            const cur = await get('boards/t/' + uid); if (cur && cur.pts === pts && cur.first === first && cur.played === row.played) return cur;
            const reg = await get('trainer/' + uid + '/region'); if (reg) row.region = reg; await ref('boards/t/' + uid).set(row); return row;
        };
        /** Tournaments I entered and that are finished (for the "played" count and history). */
        t.mine = function (list) { return list.filter((x) => x.players && x.players[uid]); };
        return t;
    }
    return { create, makeBracket, setWinner, placements, champion, nextMatch, eliminated, seedOrder, POINTS };
});
