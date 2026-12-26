'use strict';
/**
 * The ranked server: matchmaking, result processing, seasons, decay, standings, admin actions.
 * Host-independent. `store` is { get(path), update({path: value}), transaction(path, fn) } (see store-*.js).
 *
 * Exactly-once and no lost updates: every change to a player happens while holding that player's lock, and the
 * rating, history, leaderboard rows and the "this match is done" record are written in ONE atomic update.
 */
const crypto = require('crypto');
const Core = require('../../js/ranked/core.js');
const DEFAULT = require('../../js/ranked/config.js');

const DAY = 86400000;
const keys = (o) => Object.keys(o || {});

function createService({ store, referee, config, now, log, lockMs, sleep }) {
    const cfg = config || DEFAULT, core = Core.create(cfg);
    const clock = now || (() => Date.now());
    const wait = sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
    const say = log || (() => {});
    const get = (p) => store.get(p);
    const newId = () => clock().toString(36).padStart(9, '0') + crypto.randomBytes(6).toString('hex');

    // ------------------------------------------------------------------ locks
    async function acquire(names) {
        const owner = newId(), held = [];
        const sorted = Array.from(new Set(names)).sort(); // fixed order: no deadlocks
        for (const n of sorted) {
            let ok = false;
            for (let i = 0; i < 80 && !ok; i++) {
                const res = await store.transaction('ranked/locks/' + n, (cur) => (cur && cur.until > clock() && cur.owner !== owner ? undefined : { owner, until: clock() + (lockMs || 60000) }));
                ok = res.committed && res.value && res.value.owner === owner;
                if (!ok) await wait(10 + Math.floor(Math.random() * 40));
            }
            if (!ok) { await release({ owner, held }); throw new Error('busy: could not lock ' + n); }
            held.push(n);
        }
        return { owner, held };
    }
    async function release(lock) {
        for (const n of lock.held) await store.transaction('ranked/locks/' + n, (cur) => (cur && cur.owner === lock.owner ? null : cur === null ? null : undefined));
    }
    async function locked(names, fn) { const l = await acquire(names); try { return await fn(); } finally { await release(l); } }

    // ------------------------------------------------------------------ player documents
    const seasonNow = () => core.seasonAt(clock());
    async function identity(uid) {
        const [name, region] = await Promise.all([get('profiles/' + uid + '/name'), get('trainer/' + uid + '/region')]);
        return { name: String(name || 'Trainer').slice(0, 20), region: /^[A-Z]{2}$/.test(region || '') ? region : '' };
    }
    async function loadPlayer(format, uid) {
        const season = seasonNow().id;
        const raw = await get('ranked/players/' + format + '/' + uid);
        if (raw) return core.softReset(core.normalize(raw, raw.season ? raw.season.id : season), season);
        // Players of the old client-rated Elo ladder start a little closer to where they belong (they still place).
        const old = format === 'vgc' ? await get('ladder/pvp/' + uid) : null;
        const seed = old && old.games >= 5 ? Math.max(800, Math.min(1200, cfg.rating.startRp + (old.rating - 1200) * 0.5)) : undefined;
        return core.newPlayer(season, seed);
    }
    const row = (p, id) => ({ name: id.name, region: id.region || null, rp: p.rp, peak: p.peakRp, best: p.best, games: p.games, w: p.w, l: p.l, d: p.d, streak: p.streak, season: p.season.id, updated: clock() });
    const seasonRow = (p, id) => ({ name: id.name, region: id.region || null, rp: p.rp, peak: p.season.peakRp, best: p.season.best, games: p.season.games, w: p.season.w, l: p.season.l, d: p.season.d, updated: clock() });
    function writePlayer(up, format, uid, p, id) {
        up['ranked/players/' + format + '/' + uid] = p;
        // unplaced players never appear on a leaderboard
        up['ranked/boards/' + format + '/' + uid] = p.placed ? row(p, id) : null;
        if (p.placed && p.season.games) up['ranked/seasonBoards/' + p.season.id + '/' + format + '/' + uid] = seasonRow(p, id);
    }
    const notice = (up, uid, type, format, extra) => { up['ranked/notices/' + uid + '/' + newId()] = Object.assign({ type, format, ts: clock() }, extra || {}); };
    const flag = (up, uid, type, extra) => { up['ranked/flags/' + uid + '/' + newId()] = Object.assign({ type, ts: clock() }, extra || {}); };

    // ------------------------------------------------------------------ results
    async function processMatch(mid) {
        const prior = await get('ranked/results/' + mid);
        if (prior) return { status: 'duplicate', result: prior };
        const reg = await get('ranked/serverMatches/' + mid);
        if (!reg) return { status: 'ignored' }; // only matches this server created can ever move a rating
        const match = await get('matches/' + mid);
        if (!match) return { status: 'ignored' };
        // the server's own record of who plays what wins over anything in the match node
        const trusted = Object.assign({}, match, { players: reg.players, seed: reg.seed, rules: cfg.formats[reg.format].rules, created: reg.created });
        const uids = [reg.players[0], reg.players[1]];
        const verdict = referee.judge(mid, trusted, clock());
        if (verdict.status === 'pending') return { status: 'pending' };

        return locked(uids.map((u) => 'u-' + u), async () => {
            const done = await get('ranked/results/' + mid);
            if (done) return { status: 'duplicate', result: done };
            const t = clock(), format = reg.format, season = seasonNow().id, up = {};
            const result = { format, season, status: verdict.status, reason: verdict.reason, turns: verdict.turns || 0, ts: t, players: { 0: uids[0], 1: uids[1] }, names: reg.names };
            verdict.flags.forEach((f) => flag(up, f.uid, f.type, { mid }));
            up['ranked/serverMatches/' + mid] = null; // the list holds only undecided matches
            for (const u of uids) {
                if ((await get('ranked/active/' + u)) === mid) up['ranked/active/' + u] = null;
                if ((await get('invites/' + u)) === mid) up['invites/' + u] = null;
            }
            if (verdict.status === 'void') {
                for (const u of verdict.dodgers || []) {
                    const d = (await get('ranked/dodges/' + u)) || {};
                    const recent = keys(d).map((k) => d[k]).filter((x) => t - x < cfg.abuse.dodgeWindow).concat([t]).slice(-cfg.abuse.dodgeLimit);
                    up['ranked/dodges/' + u] = Object.assign({}, recent);
                    if (recent.length >= cfg.abuse.dodgeLimit) up['ranked/cooldown/' + u] = t + cfg.abuse.dodgeCooldown;
                }
            } else {
                result.winner = verdict.winner;
                const [a, b] = await Promise.all(uids.map((u) => loadPlayer(format, u)));
                const pre = [a, b];
                const pair = uids.slice().sort().join('_');
                const log0 = (await get('ranked/pairs/' + format + '/' + pair)) || {};
                const recent = keys(log0).map((k) => log0[k]).filter((x) => t - x.ts < cfg.abuse.pairWindow).sort((x, y) => x.ts - y.ts);
                const factor = core.pairFactor(recent.filter((x) => x.f > 0).length);
                const early = verdict.reason === 'resign' && verdict.turns <= cfg.abuse.earlyForfeitTurns;
                result.sides = {};
                for (const s of [0, 1]) {
                    const uid = uids[s];
                    const score = verdict.winner === -1 ? 0.5 : verdict.winner === s ? 1 : 0;
                    const out = core.rate(pre[s], pre[1 - s], score, { now: t, factor, winFactor: early ? cfg.abuse.earlyForfeitFactor : 1 });
                    const c = out.change, id = await identity(uid);
                    result.sides[uid] = c;
                    writePlayer(up, format, uid, out.player, id);
                    up['ranked/history/' + format + '/' + uid + '/' + mid] = { ts: t, kind: 'match', mid, season, before: c.before, after: c.after, delta: c.delta, bonus: c.bonus, score, factor, reason: verdict.reason, opp: reg.names[1 - s], oppUid: uids[1 - s], oppRp: pre[1 - s].rp, rankBefore: c.rankBefore, rankAfter: c.rankAfter };
                    for (const i of c.newRanks) {
                        up['achievements/' + uid + '/rank-' + format + '-' + cfg.ranks[i].id] = t;
                        if (i > 0) notice(up, uid, 'rank-milestone', format, { rank: i });
                    }
                    if (c.promoted || c.demoted || c.placedNow) notice(up, uid, c.placedNow ? 'placed' : c.promoted ? 'promotion' : 'demotion', format, { rank: c.rankAfter, rp: c.after });
                }
                // rewritten as one node so old entries drop out
                const keep = recent.concat([{ ts: t, f: factor, w: verdict.winner === -1 ? '' : uids[verdict.winner] }]).slice(-12);
                up['ranked/pairs/' + format + '/' + pair] = Object.assign({}, keep);
                if (keep.length >= 4) uids.forEach((u) => flag(up, u, 'repeated-opponent', { mid, games: keep.length }));
                if (early) flag(up, uids[1 - verdict.winner], 'instant-forfeit', { mid });
            }
            up['ranked/results/' + mid] = result;
            await store.update(up);
            say('match ' + mid + ': ' + result.status + ' ' + result.reason);
            return { status: result.status, result };
        });
    }

    // ------------------------------------------------------------------ matchmaking
    const windowFor = (ms) => Math.min(cfg.queue.windowMax, cfg.queue.windowStart + cfg.queue.windowStep * Math.floor(Math.max(0, ms) / 1000 / cfg.queue.windowEverySeconds));

    async function matchmake(format) {
        if (!cfg.formats[format]) return [];
        return locked(['queue-' + format], async () => {
            const t = clock(), q = (await get('ranked/queue/' + format)) || {}, waiting = (await get('ranked/waiting/' + format)) || {};
            const up = {}, list = [];
            for (const uid of keys(q)) {
                const e = q[uid];
                if (!e || t - (e.ts || 0) > cfg.queue.staleSeconds * 1000) { up['ranked/queue/' + format + '/' + uid] = null; up['ranked/waiting/' + format + '/' + uid] = null; continue; }
                const [ban, cool, active] = await Promise.all([get('ranked/bans/' + uid), get('ranked/cooldown/' + uid), get('ranked/active/' + uid)]);
                if (ban || cool > t || active) continue;
                // waiting time is measured by the server; a gap longer than the heartbeat means they left and came back
                const w = waiting[uid] && t - waiting[uid].seen <= cfg.queue.staleSeconds * 1000 ? waiting[uid] : { since: t };
                up['ranked/waiting/' + format + '/' + uid] = { since: w.since, seen: t };
                const p = await loadPlayer(format, uid);
                list.push({ uid, rp: p.rp, window: windowFor(t - w.since), since: w.since });
            }
            const pairs = [];
            for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
                const x = list[i], y = list[j], gap = Math.abs(x.rp - y.rp);
                if (gap > Math.min(cfg.queue.windowMax, Math.max(x.window, y.window))) continue;
                const hist = (await get('ranked/pairs/' + format + '/' + [x.uid, y.uid].sort().join('_'))) || {};
                if (keys(hist).some((k) => t - hist[k].ts < cfg.abuse.rematchCooldown)) continue;
                pairs.push({ x, y, gap, since: Math.min(x.since, y.since) });
            }
            pairs.sort((a, b) => a.gap - b.gap || a.since - b.since);
            const taken = new Set(), made = [];
            for (const pr of pairs) {
                if (taken.has(pr.x.uid) || taken.has(pr.y.uid)) continue;
                taken.add(pr.x.uid); taken.add(pr.y.uid);
                const flip = crypto.randomBytes(1)[0] & 1, two = flip ? [pr.y, pr.x] : [pr.x, pr.y];
                const ids = await Promise.all(two.map((s) => identity(s.uid)));
                const mid = newId(), players = { 0: two[0].uid, 1: two[1].uid }, names = { 0: ids[0].name, 1: ids[1].name };
                const seed = crypto.randomBytes(8).toString('hex'), rules = cfg.formats[format].rules, season = seasonNow().id;
                up['matches/' + mid] = { players, names, ratings: { 0: two[0].rp, 1: two[1].rp }, seed, mode: 'ranked', server: true, format, season, rules, created: t, status: 'open' };
                up['ranked/serverMatches/' + mid] = { players, names, seed, format, created: t, open: true };
                two.forEach((s) => { up['invites/' + s.uid] = mid; up['ranked/active/' + s.uid] = mid; up['ranked/queue/' + format + '/' + s.uid] = null; up['ranked/waiting/' + format + '/' + s.uid] = null; });
                made.push(mid);
            }
            if (keys(up).length) await store.update(up);
            return made;
        });
    }

    // ------------------------------------------------------------------ maintenance
    async function sweep() {
        const all = (await get('ranked/serverMatches')) || {}; let n = 0;
        for (const mid of keys(all)) {
            let r; // one broken match must not stop the others
            try { r = await processMatch(mid); } catch (e) { say('match ' + mid + ' failed: ' + e.message); r = { status: 'pending' }; }
            if (r.status !== 'pending') { n++; continue; }
            if (clock() - all[mid].created > 6 * 3600000) { // nothing decidable after hours: release both players, no rating change
                const up = { ['ranked/serverMatches/' + mid]: null, ['ranked/results/' + mid]: { status: 'void', reason: 'expired', ts: clock(), format: all[mid].format, players: all[mid].players } };
                for (const s of [0, 1]) if ((await get('ranked/active/' + all[mid].players[s])) === mid) up['ranked/active/' + all[mid].players[s]] = null;
                await store.update(up); n++;
            }
        }
        return n;
    }

    /** Close the previous season (final placements, rewards) and soft-reset everyone. Safe to repeat or resume. */
    async function rollover() {
        const cur = seasonNow(), stored = await get('ranked/config/season');
        if (stored && stored.id === cur.id) return false;
        return locked(['season'], async () => {
            const prev = await get('ranked/config/season');
            if (prev && prev.id === cur.id) return false;
            for (const format of keys(cfg.formats)) {
                if (prev) await finalize(prev.id, format);
                const players = (await get('ranked/players/' + format)) || {};
                for (const uid of keys(players)) {
                    await locked(['u-' + uid], async () => {
                        const raw = await get('ranked/players/' + format + '/' + uid);
                        if (!raw || (raw.season && raw.season.id === cur.id)) return;
                        const up = {}; writePlayer(up, format, uid, core.softReset(core.normalize(raw, raw.season.id), cur.id), await identity(uid));
                        await store.update(up);
                    });
                }
            }
            await store.update({ 'ranked/config/season': { id: cur.id, name: cur.name, start: cur.start, end: cur.end } });
            return true;
        });
    }
    /** Final placements come from the season's own board, which later matches never touch. */
    async function finalize(sid, format) {
        const board = (await get('ranked/seasonBoards/' + sid + '/' + format)) || {};
        const list = keys(board).map((uid) => Object.assign({ uid }, board[uid])).filter((r) => r.games >= cfg.season.minGamesForReward)
            .sort((a, b) => b.rp - a.rp || b.peak - a.peak || (a.uid < b.uid ? -1 : 1));
        const up = {}, t = clock();
        list.forEach((r, i) => {
            const pos = i + 1;
            up['ranked/seasonArchive/' + r.uid + '/' + sid + '/' + format] = { finalRp: r.rp, peakRp: r.peak, best: r.best, finalRank: core.rankIndex(r.rp), position: pos, total: list.length, percentile: core.percentile(pos, list.length), games: r.games, w: r.w, l: r.l, d: r.d };
            const give = (what) => { up['achievements/' + r.uid + '/season-' + sid + '-' + format + '-' + what] = t; };
            give('played'); if (pos <= 100) give('top100'); if (pos <= 10) give('top10'); if (pos === 1) give('first');
            if (r.best >= cfg.ranks.length - 1) give('legend');
            notice(up, r.uid, 'season-end', format, { season: sid, position: pos });
        });
        if (keys(up).length) await store.update(up);
    }

    async function runDecay() {
        let n = 0; const season = seasonNow().id;
        for (const format of keys(cfg.formats)) {
            const players = (await get('ranked/players/' + format)) || {};
            for (const uid of keys(players)) {
                const p0 = core.normalize(players[uid], season);
                const due = core.decay(p0, clock()); // cheap pre-check before taking the lock
                if (!due.delta && !due.notice) continue;
                await locked(['u-' + uid], async () => {
                    const p = await loadPlayer(format, uid), out = core.decay(p, clock());
                    if (!out.delta && !out.notice) return;
                    const up = {}; writePlayer(up, format, uid, out.player, await identity(uid));
                    if (out.delta) {
                        up['ranked/history/' + format + '/' + uid + '/' + newId()] = { ts: clock(), kind: 'decay', season, before: p.rp, after: out.player.rp, delta: out.delta, rankBefore: core.rankIndex(p.rp), rankAfter: core.rankIndex(out.player.rp) };
                        n++;
                    }
                    if (out.notice) notice(up, uid, out.notice.type, format, { at: out.notice.at });
                    await store.update(up);
                });
            }
        }
        return n;
    }

    /** Positions and percentiles (global and regional) for everyone who is placed. */
    async function standings() {
        const up = {};
        for (const format of keys(cfg.formats)) {
            const board = (await get('ranked/boards/' + format)) || {};
            const list = keys(board).map((uid) => Object.assign({ uid }, board[uid])).sort((a, b) => b.rp - a.rp || b.peak - a.peak || (a.uid < b.uid ? -1 : 1));
            const regionTotal = {}; list.forEach((r) => { if (r.region) regionTotal[r.region] = (regionTotal[r.region] || 0) + 1; });
            const seen = {};
            list.forEach((r, i) => {
                const pos = i + 1, v = { position: pos, total: list.length, percentile: core.percentile(pos, list.length), top10: pos <= 10 };
                if (r.region) { seen[r.region] = (seen[r.region] || 0) + 1; v.regionPosition = seen[r.region]; v.regionTotal = regionTotal[r.region]; }
                up['ranked/position/' + format + '/' + r.uid] = v;
            });
            up['ranked/totals/' + format] = list.length;
        }
        await store.update(up);
    }

    async function setLive(live) {
        const s = seasonNow();
        const up = { 'ranked/config/live': !!live };
        if (!(await get('ranked/config/season'))) up['ranked/config/season'] = { id: s.id, name: s.name, start: s.start, end: s.end };
        await store.update(up);
    }

    async function maintenance() {
        await store.update({ 'ranked/config/heartbeat': clock() }); // browsers use this to tell that the server is up
        await rollover();
        for (const f of keys(cfg.formats)) await matchmake(f); // first: players are waiting
        await sweep();
        const last = (await get('ranked/config/lastSlow')) || 0;
        if (clock() - last >= 5 * 60000) { await runDecay(); await standings(); await store.update({ 'ranked/config/lastSlow': clock() }); }
    }

    // ------------------------------------------------------------------ admin
    /** Reverses a rated match (confirmed cheating, a server bug). The record of it stays, marked as voided. */
    async function voidMatch(mid, why) {
        const res = await get('ranked/results/' + mid);
        if (!res || !res.sides || res.voided) return false;
        const uids = keys(res.sides);
        return locked(uids.map((u) => 'u-' + u), async () => {
            const fresh = await get('ranked/results/' + mid);
            if (fresh.voided) return false;
            const up = { ['ranked/results/' + mid + '/voided']: String(why || 'admin').slice(0, 80) };
            for (const uid of uids) {
                const c = res.sides[uid], p = await loadPlayer(res.format, uid);
                const same = p.season.id === res.season, delta = same ? c.delta : Math.round(c.delta * cfg.season.resetKeep);
                const key = c.score === 1 ? 'w' : c.score === 0 ? 'l' : 'd';
                const before = p.rp;
                p.rp = Math.max(cfg.rating.floorRp, p.rp - delta); p.games = Math.max(0, p.games - 1); p[key] = Math.max(0, p[key] - 1); p.streak = 0;
                if (same) { p.season.games = Math.max(0, p.season.games - 1); p.season[key] = Math.max(0, p.season[key] - 1); }
                // peaks that only existed because of this match are withdrawn
                const h = (await get('ranked/history/' + res.format + '/' + uid)) || {};
                const others = keys(h).filter((k) => k !== mid).map((k) => h[k]);
                const peakOf = (rows) => rows.filter((x) => x.rankAfter >= 0).reduce((m, x) => Math.max(m, x.after), p.placed ? p.rp : 0);
                if (c.delta > 0) {
                    p.peakRp = peakOf(others); p.season.peakRp = peakOf(others.filter((x) => x.season === p.season.id));
                    p.best = p.placed ? core.rankIndex(p.peakRp) : -1; p.season.best = p.season.peakRp ? core.rankIndex(p.season.peakRp) : -1;
                    for (const i of c.newRanks || []) if (i > p.best) up['achievements/' + uid + '/rank-' + res.format + '-' + cfg.ranks[i].id] = null;
                }
                writePlayer(up, res.format, uid, p, await identity(uid));
                up['ranked/history/' + res.format + '/' + uid + '/' + newId()] = { ts: clock(), kind: 'void', mid, season: p.season.id, before, after: p.rp, delta: p.rp - before };
                notice(up, uid, 'match-voided', res.format, { mid });
            }
            await store.update(up);
            return true;
        });
    }
    async function ban(uid, reason) {
        const up = { ['ranked/bans/' + uid]: { reason: String(reason || 'cheating').slice(0, 120), ts: clock() } };
        for (const f of keys(cfg.formats)) { up['ranked/boards/' + f + '/' + uid] = null; up['ranked/queue/' + f + '/' + uid] = null; up['ranked/seasonBoards/' + seasonNow().id + '/' + f + '/' + uid] = null; }
        await store.update(up);
    }

    return { processMatch, matchmake, sweep, rollover, finalize, runDecay, standings, maintenance, setLive, voidMatch, ban, windowFor, loadPlayer, core };
}
module.exports = { createService, DAY };
