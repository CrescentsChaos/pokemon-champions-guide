/**
 * Player profile data layer (Firebase Realtime Database). One instance per signed-in member:
 *
 *   var store = PCGProfileStore.create({ db, uid, name, serverTs, analysis });
 *
 * Everything the profile shows is read from, and written to, these nodes (see database.rules.json):
 *   trainer/<uid>   public trainer card + privacy settings      summary/<uid>    lifetime counters      battles/<uid>/<id>  compact battle records
 *   replays/<uid>/<id>  packed replays (owner only)             teams/<uid>/<id> saved teams            shared/<CODE>       shared team snapshots
 *   boards/<scope>/<uid>  leaderboard rows                      settings/<uid>   notification choices   tids/<tid>         trainer id -> uid
 * The pure maths lives in analysis.js / achievements.js / intel.js; this file only moves data and keeps it consistent.
 * `db` is a Firebase compat Database (or the test double in tests/profile/mockdb.js).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('./analysis.js'), require('./achievements.js'));
    else root.PCGProfileStore = factory(root.PCGAnalysis, root.PCGAchievements);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (An, Ach) {
    'use strict';
    const MAX_RECORDS = 300, MAX_TEAMS = 40, STANDARD_FORMATS = ['champions-doubles', 'anything-goes'];
    const VIS_DEFAULT = { stats: 'public', history: 'friends', teams: 'public', friends: 'friends', achievements: 'public', online: 'friends', spectate: false };
    const NOTIF_DEFAULT = { friends: true, challenges: true, tournaments: true, season: true, achievements: true };
    const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

    function randInt(n) {
        const c = typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.getRandomValues;
        if (c) { const a = new Uint32Array(1); globalThis.crypto.getRandomValues(a); return a[0] % n; }
        return Math.floor(Math.random() * n);
    }
    const randCode = (len) => { let s = ''; for (let i = 0; i < len; i++) s += CODE_CHARS[randInt(CODE_CHARS.length)]; return s; };
    const genTid = () => String(1000000000 + randInt(9000000000));
    const fmtTid = (t) => (t && t.length === 10 ? t.slice(0, 4) + '-' + t.slice(4, 8) + '-' + t.slice(8) : t || '');
    const cleanName = (s) => String(s || '').replace(/[^A-Za-z0-9 _.\-]/g, '').trim().slice(0, 20);

    // ---- replay packing: gzip + base64 where the browser can, plain JSON otherwise (both are readable by unpack)
    const hasStreams = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function' && typeof Response === 'function';
    function toB64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return (typeof btoa === 'function' ? btoa(s) : Buffer.from(s, 'binary').toString('base64')); }
    function fromB64(b64) { const s = typeof atob === 'function' ? atob(b64) : Buffer.from(b64, 'base64').toString('binary'); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
    async function pack(obj) {
        const json = JSON.stringify(obj);
        if (!hasStreams()) return 'j0:' + json;
        try {
            const stream = new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'));
            const buf = new Uint8Array(await new Response(stream).arrayBuffer()); return 'z1:' + toB64(buf);
        } catch (e) { return 'j0:' + json; }
    }
    async function unpack(str) {
        if (typeof str !== 'string') throw new Error('Replay data is missing.');
        if (str.indexOf('j0:') === 0) return JSON.parse(str.slice(3));
        if (str.indexOf('z1:') === 0) {
            if (!hasStreams()) throw new Error('This browser cannot open compressed replays.');
            const stream = new Blob([fromB64(str.slice(3))]).stream().pipeThrough(new DecompressionStream('gzip'));
            return JSON.parse(await new Response(stream).text());
        }
        throw new Error('Unknown replay format.');
    }

    function create(o) {
        const db = o.db, uid = o.uid, TS = o.serverTs; let name = cleanName(o.name) || 'Trainer';
        const ref = (p) => db.ref(p);
        const get = (p) => ref(p).once('value').then((s) => s.val());
        const q = (r) => r.once('value');
        const rows = (snap) => { const out = []; snap.forEach((c) => { const v = c.val(); if (v && typeof v === 'object') v.id = c.key; out.push(v); }); return out; };
        const recRows = (snap) => rows(snap).map(An.fixRecord);
        const self = { uid, pack, unpack, fmtTid, genTid, randCode, VIS_DEFAULT, NOTIF_DEFAULT, MAX_RECORDS, MAX_TEAMS };
        self.setName = (n) => { name = cleanName(n) || name; };
        self.name = () => name;

        // ------------------------------------------------------------ trainer card
        self.ensureTrainer = async function () {
            let t = await get('trainer/' + uid);
            const lname = name.toLowerCase();
            if (t && t.tid) {
                const patch = {};
                if (t.lname !== lname) patch.lname = lname;
                patch.seen = TS; await ref('trainer/' + uid).update(patch); t.lname = lname; return t;
            }
            for (let i = 0; i < 12; i++) {
                const tid = genTid(); if (await get('tids/' + tid)) continue;
                const card = { tid, lname, joined: TS, seen: TS, vis: Object.assign({}, VIS_DEFAULT), avatar: { t: 'initial', id: '' }, title: 'Trainer', region: '', banner: 'dusk', frame: 'plain', deco: 'none', theme: 'default', fav: { mon: '', format: 'champions-doubles' }, bio: '' };
                try { await ref().update({ ['tids/' + tid]: uid, ['trainer/' + uid]: card }); return await get('trainer/' + uid); } catch (e) { if (e && e.code !== 'PERMISSION_DENIED') throw e; }
            }
            throw new Error('Could not reserve a trainer ID. Try again.');
        };
        self.getTrainer = (u) => get('trainer/' + (u || uid));
        self.getName = async (u) => (await get('profiles/' + (u || uid) + '/name').catch(() => null)) || (await get('trainer/' + (u || uid) + '/lname').catch(() => null)) || 'Trainer';
        self.getPresence = (u) => get('presence/' + u).catch(() => null);
        self.friendsOf = async (u) => Object.keys((await get('friends/' + u)) || {});
        const TRAINER_FIELDS = { title: 40, banner: 30, frame: 30, deco: 30, theme: 20, bio: 160, region: 2 };
        self.updateTrainer = async function (patch) {
            const up = {};
            Object.keys(patch || {}).forEach((k) => {
                const v = patch[k];
                if (k === 'avatar') { if (v && ['mon', 'trainer', 'initial'].includes(v.t)) { up['avatar/t'] = v.t; up['avatar/id'] = String(v.id || '').slice(0, 40); } }
                else if (k === 'fav') { if (v) { if (v.mon !== undefined) up['fav/mon'] = String(v.mon).slice(0, 40); if (v.format !== undefined) up['fav/format'] = String(v.format).slice(0, 30); } }
                else if (k === 'vis') { Object.keys(v || {}).forEach((x) => { if (x in VIS_DEFAULT) { if (x === 'spectate') up['vis/spectate'] = !!v[x]; else if (['public', 'friends', 'private'].indexOf(v[x]) >= 0) up['vis/' + x] = v[x]; } }); }
                else if (k in TRAINER_FIELDS) { if (k === 'region' && v && !/^[A-Za-z]{2}$/.test(String(v).trim())) throw new Error('Region must be a 2 letter country code.'); const s = k === 'region' ? String(v || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) : String(v == null ? '' : v).slice(0, TRAINER_FIELDS[k]); up[k] = s; }
            });
            if (!Object.keys(up).length) return;
            await ref('trainer/' + uid).update(up);
        };
        self.findByTid = async function (tid) { tid = String(tid || '').replace(/\D/g, ''); if (tid.length !== 10) return null; const u = await get('tids/' + tid); if (!u) return null; const t = await get('trainer/' + u); const p = await get('profiles/' + u); return t ? Object.assign({ uid: u, name: (p && p.name) || t.lname }, t) : null; };
        self.search = async function (text) {
            text = String(text || '').trim().toLowerCase(); if (text.length < 2) return [];
            const byId = /^[\d -]{10,14}$/.test(text) ? await self.findByTid(text) : null;
            const s = await q(ref('trainer').orderByChild('lname').startAt(text).endAt(text + '\uf8ff').limitToFirst(20));
            const list = rows(s).map((t) => ({ uid: t.id, name: t.lname, tid: t.tid, avatar: t.avatar, title: t.title, region: t.region }));
            const ids = new Set(list.map((x) => x.uid)); if (byId && !ids.has(byId.uid)) list.unshift({ uid: byId.uid, name: byId.name, tid: byId.tid, avatar: byId.avatar, title: byId.title, region: byId.region });
            const names = await Promise.all(list.map((x) => get('profiles/' + x.uid + '/name').catch(() => null)));
            list.forEach((x, i) => { if (names[i]) x.name = names[i]; });
            return list;
        };
        self.loadSettings = async function () { const s = await get('settings/' + uid); return { notif: Object.assign({}, NOTIF_DEFAULT, (s && s.notif) || {}) }; };
        self.saveSettings = async function (st) { const n = {}; Object.keys(NOTIF_DEFAULT).forEach((k) => { n[k] = !!(st.notif ? st.notif[k] : NOTIF_DEFAULT[k]); }); await ref('settings/' + uid).set({ notif: n }); };

        // ------------------------------------------------------------ battles
        self.loadSummary = async (u) => An.fixSummary(await get('summary/' + (u || uid)));
        self.loadRecords = async function (u, limit) {
            const s = await q(ref('battles/' + (u || uid)).orderByChild('ts').limitToLast(limit || 50));
            return recRows(s).sort((a, b) => b.ts - a.ts);
        };
        self.loadRecord = async (id, u) => { const r = await get('battles/' + (u || uid) + '/' + id); return r ? Object.assign(An.fixRecord(r), { id }) : null; };
        self.loadReplay = async function (id, u) { const s = await get('replays/' + (u || uid) + '/' + id); if (!s) return null; return unpack(s); };
        self.hasReplay = async (id) => !!(await get('replays/' + uid + '/' + id));

        /**
         * Stores one finished battle and updates every number derived from it, in one atomic write:
         * the record, the replay, the lifetime summary and (after) the leaderboard rows. Safe to call twice for the same id.
         */
        self.recordBattle = async function (id, rec, replay) {
            id = String(id || '').replace(/[.$#\[\]\/]/g, '_').slice(0, 60); if (!id) throw new Error('A battle needs an id.');
            if (await get('battles/' + uid + '/' + id)) return { duplicate: true, id };
            rec = JSON.parse(JSON.stringify(rec)); if (replay) rec.rp = 1;
            let summary = An.fixSummary(await get('summary/' + uid));
            if (!summary || !summary.v) { const old = await self.loadRecords(uid, MAX_RECORDS); summary = old.length ? An.rebuild(old) : An.emptySummary(); summary.rk = old.length; }
            summary = An.applyRecord(summary, Object.assign({ id }, rec)); summary.rk = (summary.rk == null ? summary.n - 1 : summary.rk) + 1;
            const up = {}; up['battles/' + uid + '/' + id] = rec; up['summary/' + uid] = summary;
            if (replay) up['replays/' + uid + '/' + id] = await pack(replay);
            let pruned = 0;
            if (summary.rk > MAX_RECORDS) {
                const old = rows(await q(ref('battles/' + uid).orderByChild('ts').limitToFirst(summary.rk - MAX_RECORDS)));
                old.forEach((r) => { if (r.id !== id) { up['battles/' + uid + '/' + r.id] = null; up['replays/' + uid + '/' + r.id] = null; pruned++; } });
                summary.rk -= pruned;
            }
            await ref().update(up);
            await self.publishBoards(summary, rec).catch(() => { /* boards are a mirror; the profile itself is already saved */ });
            const ach = await self.syncAchievements().catch(() => ({ fresh: [] }));
            return { id, summary, fresh: ach.fresh };
        };
        /** Rebuilds the lifetime counters from the stored records (used if the summary is missing or damaged). Only recent records remain, so older games are lost. */
        self.rebuildSummary = async function () {
            const recs = await self.loadRecords(uid, MAX_RECORDS); const s = An.rebuild(recs); s.rk = recs.length; await ref('summary/' + uid).set(s); return s;
        };

        // ------------------------------------------------------------ achievements
        self.loadLadder = async (u) => ({ pvp: await get('ladder/pvp/' + (u || uid)), ai: await get('ladder/ai/' + (u || uid)) });
        /** Highest ranked-ladder rank ever held in any format (index into the rank list, -1 if unplaced). Server-written data. */
        self.bestRank = async function (u) {
            const rows0 = await Promise.all(['vgc', 'singles', 'open'].map((f) => get('ranked/boards/' + f + '/' + (u || uid)).catch(() => null)));
            return rows0.reduce((m, r) => (r && r.best > m ? r.best : m), -1);
        };
        /** Everything the achievement rules need, read from the database. friends is only readable for yourself (or when public). */
        self.achievementContext = async function (u) {
            u = u || uid; const [summary, lad, trophies, fr, best] = await Promise.all([self.loadSummary(u), self.loadLadder(u), self.loadTrophies(u), get('friends/' + u).catch(() => null), self.bestRank(u)]);
            return { bestRank: best, summary, peak: lad.pvp ? lad.pvp.peak : 0, pvp: lad.pvp, trophies, friends: Object.keys(fr || {}).length };
        };
        /** Works out which achievements are earned, stamps the new ones with the time they were first seen, and returns { list, fresh, times }. */
        self.syncAchievements = async function () {
            const ctx = await self.achievementContext(uid); const list = Ach.evaluate(ctx); const have = (await get('achievements/' + uid)) || {};
            const fresh = list.filter((a) => a.done && !have[a.id] && !/^(rank|season)-/.test(a.id)); /* rank and season awards are written by the server only */ const times = Object.assign({}, have);
            if (fresh.length) { const up = {}; fresh.forEach((a) => { up['achievements/' + uid + '/' + a.id] = TS; times[a.id] = Date.now(); }); await ref().update(up); }
            return { list, fresh, times, ctx };
        };
        self.loadAchievementTimes = async (u) => (await get('achievements/' + (u || uid))) || {};

        // ------------------------------------------------------------ leaderboards
        const wrOf = (w, t, g) => (g >= 10 ? Math.round(1000 * (w + 0.5 * t) / g) : undefined);
        self.publishBoards = async function (summary, rec) {
            const trainer = await get('trainer/' + uid); const region = (trainer && trainer.region) || '';
            const up = {}; const clean = (o) => { Object.keys(o).forEach((k) => { if (o[k] === undefined) delete o[k]; }); return o; };
            const lad = await get('ladder/pvp/' + uid);
            if (lad && rec && rec.rt && rec.rt.k === 'pvp') {
                const sid = An.seasonId(rec.ts); const se = summary.seasons && summary.seasons[sid];
                up['boards/all/' + uid] = clean({ name, region, rating: lad.rating, peak: lad.peak, games: lad.games, wins: lad.wins, losses: lad.losses, ties: lad.ties, wr: wrOf(lad.wins, lad.ties, lad.games), streak: lad.streak || 0, updated: TS });
                if (se) up['boards/s-' + sid + '/' + uid] = clean({ name, region, rating: lad.rating, peak: Math.min(se.hi, lad.peak), games: se.n, wins: se.w, losses: se.l, ties: se.d, wr: wrOf(se.w, se.d, se.n), updated: TS });
            }
            const f = rec && rec.fmt; const fe = f && summary.fmts && summary.fmts[An.safeKey(f)];
            if (fe && STANDARD_FORMATS.indexOf(f) >= 0) up['boards/f-' + f + '/' + uid] = clean({ name, region, games: fe.n, wins: fe.w, losses: fe.l, ties: fe.d, wr: wrOf(fe.w, fe.d, fe.n), updated: TS });
            if (Object.keys(up).length) await ref().update(up);
        };
        /** Makes sure the leaderboard rows for this player exist and match the verified ladder (covers games played before profiles existed). */
        self.syncBoards = async function () {
            const [lad, summary] = await Promise.all([get('ladder/pvp/' + uid), self.loadSummary(uid)]); const trainer = await get('trainer/' + uid); const region = (trainer && trainer.region) || '';
            const up = {}; const clean = (o) => { Object.keys(o).forEach((k) => { if (o[k] === undefined) delete o[k]; }); return o; };
            if (lad) {
                const cur = await get('boards/all/' + uid);
                if (!cur || cur.rating !== lad.rating || cur.games !== lad.games || cur.peak !== lad.peak || (cur.region || '') !== region || cur.name !== name)
                    up['boards/all/' + uid] = clean({ name, region, rating: lad.rating, peak: lad.peak, games: lad.games, wins: lad.wins, losses: lad.losses, ties: lad.ties, wr: wrOf(lad.wins, lad.ties, lad.games), streak: lad.streak || 0, updated: TS });
                const sid = An.seasonId(Date.now()); const se = summary.seasons && summary.seasons[sid];
                if (se) { const cs = await get('boards/s-' + sid + '/' + uid); if (!cs || cs.games !== se.n || cs.rating !== lad.rating) up['boards/s-' + sid + '/' + uid] = clean({ name, region, rating: lad.rating, peak: Math.min(se.hi, lad.peak), games: se.n, wins: se.w, losses: se.l, ties: se.d, wr: wrOf(se.w, se.d, se.n), updated: TS }); }
            }
            STANDARD_FORMATS.forEach((f) => { const fe = summary.fmts && summary.fmts[An.safeKey(f)]; if (fe && fe.n) up['boards/f-' + f + '/' + uid] = clean({ name, region, games: fe.n, wins: fe.w, losses: fe.l, ties: fe.d, wr: wrOf(fe.w, fe.d, fe.n), updated: TS }); });
            if (Object.keys(up).length) await ref().update(up); return Object.keys(up).length;
        };
        /** scope: all | t | s-YYYY-MM | f-<format>. by: rating | peak | wr | wins | pts. Regional boards filter on the stored region. */
        self.leaderboard = async function (scope, by, n, region) {
            const base = ref('boards/' + scope); let list;
            if (region) { list = rows(await q(base.orderByChild('region').equalTo(region))); list.sort((a, b) => (b[by] || 0) - (a[by] || 0) || (b.games || 0) - (a.games || 0)); return list.slice(0, n || 50); }
            list = rows(await q(base.orderByChild(by).limitToLast(n || 50)));
            return list.filter((r) => r[by] !== undefined).sort((a, b) => (b[by] || 0) - (a[by] || 0) || (b.games || 0) - (a.games || 0));
        };
        self.rankIn = async function (scope, by, value, region) {
            if (value === undefined || value === null) return null;
            if (region) { const l = rows(await q(ref('boards/' + scope).orderByChild('region').equalTo(region))); return l.filter((r) => (r[by] || 0) > value).length + 1; }
            const s = await q(ref('boards/' + scope).orderByChild(by).startAt(value + 1)); return s.numChildren() + 1;
        };

        // ------------------------------------------------------------ teams
        self.listTeams = async function (u) {
            const s = await q(ref('teams/' + (u || uid)).orderByChild('updated'));
            return rows(s).sort((a, b) => (b.fav ? 1 : 0) - (a.fav ? 1 : 0) || b.updated - a.updated);
        };
        self.publicTeams = async function (u) {
            if (!u || u === uid) return (await self.listTeams()).filter((t) => t.public);
            return rows(await q(ref('pubteams/' + u))).sort((a, b) => b.updated - a.updated);
        };
        /** Public teams are mirrored to pubteams/<uid>, which is what other players can read (and only if the owner shows teams publicly). */
        const mirror = async (id) => { const t = await get('teams/' + uid + '/' + id); await ref('pubteams/' + uid + '/' + id).set(t && t.public && !t.arch ? t : null); };
        const teamData = (t, create) => {
            const d = { name: String(t.name || 'Untitled team').trim().slice(0, 40) || 'Untitled team', fmt: String(t.fmt || 'champions-doubles').slice(0, 30), paste: String(t.paste || '').slice(0, 8000), sp: String(t.sp || '').slice(0, 200),
                fav: !!t.fav, arch: !!t.arch, public: !!t.public, ok: !!t.ok, slot: Math.max(0, Math.min(99, t.slot | 0)), updated: TS };
            if (create) d.created = TS; return d;
        };
        self.saveTeam = async function (t) {
            if (!String(t.paste || '').trim()) throw new Error('A team needs at least one Pokémon.');
            if (t.id) { const cur = await get('teams/' + uid + '/' + t.id); if (!cur) throw new Error('That team no longer exists.'); await ref('teams/' + uid + '/' + t.id).set(Object.assign(teamData(Object.assign({}, cur, t), false), { created: cur.created })); await mirror(t.id); return t.id; }
            const all = await self.listTeams(); if (all.length >= MAX_TEAMS) throw new Error('You can keep up to ' + MAX_TEAMS + ' teams. Delete or archive one first.');
            const r = ref('teams/' + uid).push(); await r.set(teamData(t, true)); await mirror(r.key); return r.key;
        };
        self.patchTeam = async function (id, patch) { const up = { updated: TS }; ['name', 'fmt', 'fav', 'arch', 'public', 'ok', 'slot'].forEach((k) => { if (k in patch) up[k] = k === 'name' ? String(patch[k]).trim().slice(0, 40) || 'Untitled team' : (typeof patch[k] === 'boolean' || typeof patch[k] === 'number' ? patch[k] : String(patch[k]).slice(0, 30)); }); await ref('teams/' + uid + '/' + id).update(up); await mirror(id); };
        self.deleteTeam = (id) => ref().update({ ['teams/' + uid + '/' + id]: null, ['pubteams/' + uid + '/' + id]: null });
        self.duplicateTeam = async function (id) { const t = await get('teams/' + uid + '/' + id); if (!t) throw new Error('That team no longer exists.'); return self.saveTeam(Object.assign({}, t, { id: null, name: (t.name + ' copy').slice(0, 40), fav: false, public: false })); };
        self.shareTeam = async function (id) {
            const t = await get('teams/' + uid + '/' + id); if (!t) throw new Error('That team no longer exists.');
            for (let i = 0; i < 8; i++) {
                const code = randCode(8); if (await get('shared/' + code)) continue;
                try { await ref('shared/' + code).set({ uid, name: t.name, paste: t.paste, by: name, fmt: t.fmt, ts: TS }); return code; } catch (e) { if (!e || e.code !== 'PERMISSION_DENIED') throw e; }
            }
            throw new Error('Could not create a team code. Try again.');
        };
        self.importCode = async function (code) { code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); if (code.length !== 8) throw new Error('Team codes have 8 letters and numbers.'); const t = await get('shared/' + code); if (!t) throw new Error('No team with that code.'); return { name: t.name, paste: t.paste, by: t.by, fmt: t.fmt || 'champions-doubles', code }; };

        self.loadTrophies = async (u) => { const t = await get('trophies/' + (u || uid)); return Object.keys(t || {}).map((k) => Object.assign({ id: k }, t[k])).sort((a, b) => b.ts - a.ts); };
        return self;
    }
    return { create, pack, unpack, fmtTid, genTid, randCode, VIS_DEFAULT, NOTIF_DEFAULT, MAX_RECORDS, MAX_TEAMS, STANDARD_FORMATS };
});
