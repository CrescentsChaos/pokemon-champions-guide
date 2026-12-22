/**
 * Battle analysis for the player profile. Pure logic: no DOM, no network.
 * UMD: Node (require) and browser (window.PCGAnalysis).
 *
 *   summarizeBattle(battle, side, meta)   engine Battle (finished or not) -> compact record stored at battles/<uid>/<id>
 *   emptySummary() / applyRecord(s, rec)  incremental lifetime counters stored at summary/<uid>
 *   derive(summary)                       display numbers computed from the counters (win %, averages, top lists, ...)
 *   rebuild(records)                      the same counters recomputed from a list of records (self-heal)
 *
 * Everything here is computed from what actually happened in the battle (the engine log and per-Pokemon counters);
 * nothing is estimated or invented. Keys that become database keys go through safeKey().
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PCGAnalysis = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const VERSION = 1;
    const CURVE_MAX = 240, LEADS_MAX = 60, RIVALS_MAX = 60, TEAMS_MAX = 80, SEASONS_MAX = 12, MON_MAX = 400, MOVE_MAX = 500;
    const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');

    // ------------------------------------------------------------------ keys
    /** Realtime Database keys cannot contain . $ # [ ] / or control characters. '%' is escaped too so the mapping is reversible. */
    function safeKey(s) {
        return String(s == null ? '' : s).replace(/[%.$#\[\]\/\u0000-\u001f\u007f]/g, (c) => '%' + ('0' + c.charCodeAt(0).toString(16)).slice(-2)).slice(0, 120) || '_';
    }
    function unsafeKey(s) { return String(s).replace(/%([0-9a-f]{2})/gi, (m, h) => String.fromCharCode(parseInt(h, 16))); }

    function seasonId(ts) {
        const d = new Date(ts); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
    }
    function seasonBounds(sid) {
        const m = /^(\d{4})-(\d{2})$/.exec(sid); if (!m) return null;
        const y = +m[1], mo = +m[2] - 1; return { start: Date.UTC(y, mo, 1), end: Date.UTC(y, mo + 1, 1) };
    }

    /** Stable id for a team's contents (species, item, ability, nature, moves, spread). The same sets give the same key everywhere, so battle records line up with saved teams. */
    function teamKey(slots) {
        const parts = (slots || []).filter(Boolean).map((s) => [norm(s.species), norm(s.item), norm(s.ability), norm(s.nature), (s.moves || []).map(norm).filter(Boolean).sort().join(','),
            ['hp', 'atk', 'def', 'spa', 'spd', 'spe'].map((k) => ((s.evs && s.evs[k]) || 0)).join('.')].join('|')).sort();
        let h = 2166136261; const str = parts.join('#');
        for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
        return parts.length ? 'tk' + h.toString(36) : '';
    }

    /** Looser id: just which Pokemon are on the team. Used to match a saved team to battles when small edits (moves, spread) changed the full key. */
    function speciesKey(slots) {
        const sp = (slots || []).filter(Boolean).map((s) => norm(s.species)).sort().join(',');
        return sp ? 'sk' + sp.length + '-' + sp.split('').reduce((h, c) => (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0, 7).toString(36) : '';
    }

    // ------------------------------------------------------------------ archetype tags
    const TAG_ABILITY = { drizzle: 'rain', primordialsea: 'rain', drought: 'sun', desolateland: 'sun', orichalcumpulse: 'sun', sandstream: 'sand', snowwarning: 'snow',
        electricsurge: 'terrain', grassysurge: 'terrain', mistysurge: 'terrain', psychicsurge: 'terrain', hadronengine: 'terrain', seedsower: 'terrain' };
    const TAG_MOVE = { raindance: 'rain', sunnyday: 'sun', sandstorm: 'sand', snowscape: 'snow', hail: 'snow', trickroom: 'trickroom', tailwind: 'tailwind',
        electricterrain: 'terrain', grassyterrain: 'terrain', mistyterrain: 'terrain', psychicterrain: 'terrain',
        followme: 'redirect', ragepowder: 'redirect', reflect: 'screens', lightscreen: 'screens', auroraveil: 'screens', fakeout: 'fakeout', icywind: 'speedcontrol', electroweb: 'speedcontrol' };
    const TAG_NAMES = { rain: 'Rain', sun: 'Sun', sand: 'Sand', snow: 'Snow', terrain: 'Terrain', trickroom: 'Trick Room', tailwind: 'Tailwind', redirect: 'Redirection', screens: 'Screens', fakeout: 'Fake Out', speedcontrol: 'Speed control', standard: 'No setup archetype' };
    /** Strategy tags found in a team's real sets (abilities and moves). Returns a sorted array, never empty ('standard' when none apply). */
    function tagsForSlots(slots) {
        const out = new Set();
        (slots || []).forEach((s) => {
            if (!s) return;
            const a = TAG_ABILITY[norm(s.ability)]; if (a) out.add(a);
            (s.moves || []).forEach((m) => { const t = TAG_MOVE[norm(m)]; if (t) out.add(t); });
        });
        // weather/terrain tags need real setters on the team, support moves alone (fakeout, speedcontrol, redirect) are listed too but never replace the archetype
        const arr = Array.from(out).sort();
        return arr.length ? arr : ['standard'];
    }

    // ------------------------------------------------------------------ one battle -> record
    function monName(m) { return (m && ((m.baseRec && m.baseRec.Name) || (m.speciesRec && m.speciesRec.Name))) || (m && m.name) || '?'; }
    const round1 = (x) => Math.round(x * 10) / 10;

    /**
     * battle: an engine Battle (finished or interrupted). side: the profile owner's seat (0 or 1).
     * meta: { ts, mode, fmt, why, result ('win'|'loss'|'draw', needed when the engine did not finish), opp: { name, uid, rating, ai },
     *         rating: { kind, before, after, delta }, team: { id, name }, durationSec, forfeit, slots: [mySlots, oppSlots] }
     */
    function summarizeBattle(battle, side, meta) {
        meta = meta || {}; const me = battle.sides[side], they = battle.sides[1 - side];
        const slots = meta.slots || [];
        const mySlots = slots[side] || [], oppSlots = slots[1 - side] || [];
        const byUid = new Map(); [me, they].forEach((sd) => sd.team.forEach((m) => byUid.set(m.uid, m)));
        const mine = (m) => m && m.side === side;
        const log = battle.log || [];

        let result = meta.result;
        if (!result) result = battle.ended ? (battle.winner === 'tie' ? 'draw' : battle.winner === side ? 'win' : 'loss') : null;
        if (!result) throw new Error('summarizeBattle needs meta.result when the battle did not finish');

        const per = new Map(); const pendingVoluntary = new Set();
        const stat = (m) => { let p = per.get(m.uid); if (!p) { p = { mv: {}, sw: 0 }; per.set(m.uid, p); } return p; };
        const lead = new Set(); const faints = []; const switches = { mine: 0, opp: 0, bad: 0 };
        let lastMove = null; const lastDamage = new Map(); let t1 = []; let sentIn = new Map();
        const alive = [me.bring.length, they.bring.length]; let minDiff = 0;

        log.forEach((e, i) => {
            const m = e.mon ? byUid.get(e.mon) : null;
            if (e.kind === 'switch' && m) {
                if (/ sent out /.test(e.text)) lead.add(m.uid);
                else if (/ sent in /.test(e.text)) { stat(m).sw++; sentIn.set(m.uid, { turn: e.turn, taken: 0, voluntary: false }); }
                else if (/ was withdrawn\./.test(e.text)) { if (mine(m)) switches.mine++; else switches.opp++; pendingVoluntary.add(m.side + ':' + e.slot); }
            }
            if (e.kind === 'switch' && m && / sent in /.test(e.text)) {
                const key = m.side + ':' + e.slot; const info = sentIn.get(m.uid);
                if (pendingVoluntary.has(key)) { info.voluntary = true; pendingVoluntary.delete(key); }
            }
            if (e.kind === 'move' && m && e.move) {
                lastMove = { uid: m.uid, move: e.move, i };
                const p = stat(m), mk = String(e.move).replace(/[.$#\[\]\/]/g, '_'); p.mv[mk] = (p.mv[mk] || 0) + 1;
                if (e.turn === 1 && mine(m)) t1.push(monName(m) + ': ' + e.move);
            }
            if (e.kind === 'damage' && m) {
                const hit = /^.* lost \d+ HP!/.test(e.text) && lastMove ? lastMove : null;
                lastDamage.set(m.uid, { move: hit ? hit.move : null, src: hit ? hit.uid : null, amount: e.amount || 0, i });
                const si = sentIn.get(m.uid);
                if (si && si.turn === e.turn && m.maxHp > 0) si.taken += (e.amount || 0) / m.maxHp;
            }
            if (e.kind === 'faint' && m) {
                const ld = lastDamage.get(m.uid); const att = ld && ld.src ? byUid.get(ld.src) : null;
                let k = 'r'; if (ld && ld.move && att) k = att.side === m.side ? 'a' : 'm';
                faints.push({ t: e.turn, s: monName(m), my: mine(m), by: k === 'm' ? ld.move : '', src: k === 'm' && att ? monName(att) : '', k });
                alive[m.side] = Math.max(0, alive[m.side] - 1);
                minDiff = Math.min(minDiff, alive[side] - alive[1 - side]);
                const si = sentIn.get(m.uid); if (si) si.taken = Math.max(si.taken, 1);
            }
        });
        // a voluntary switch that cost the incoming Pokemon half its HP (or its life) the same turn
        sentIn.forEach((si, uid) => { const m = byUid.get(uid); if (m && mine(m) && si.voluntary && si.taken >= 0.5) switches.bad++; });

        const describe = (sd, sl, isMine) => sd.team.map((m, j) => {
            const p = per.get(m.uid) || { mv: {}, sw: 0 }; const s = sl[j] || {}; const brought = sd.bring.indexOf(m) >= 0;
            const o = { s: monName(m), b: brought ? 1 : 0, l: lead.has(m.uid) ? 1 : 0, f: m.fainted ? 1 : 0, ab: s.ability || m.baseAbility || m.ability || '', it: s.item != null ? s.item : (m.item || ''), mv: p.mv };
            if (m.mega) o.mg = 1; if (m.terastallized) o.tr = 1;
            if (brought) { o.k = m.statKos || 0; o.d = round1(m.statDealt || 0); o.t = round1(m.statTaken || 0); o.sw = p.sw; }
            if (isMine && Array.isArray(s.moves)) o.ms = s.moves.filter(Boolean).slice(0, 4);
            return o;
        });
        const rec = {
            v: VERSION, sd: side, ts: meta.ts || Date.now(), mode: meta.mode || 'casual', fmt: meta.fmt || 'champions-doubles', res: result === 'win' ? 'w' : result === 'loss' ? 'l' : 'd',
            why: meta.why || 'normal', turns: battle.turn || 0, dur: Math.max(0, Math.round(meta.durationSec || 0)),
            opp: Object.assign({ n: String((meta.opp && meta.opp.name) || 'Opponent').slice(0, 20) }, meta.opp && meta.opp.uid ? { u: meta.opp.uid } : {}, meta.opp && meta.opp.rating != null ? { r: meta.opp.rating } : {}, meta.opp && meta.opp.ai ? { ai: meta.opp.ai } : {}),
            tm: { id: (meta.team && meta.team.id) || '', sk: (meta.team && meta.team.sk) || '', nm: String((meta.team && meta.team.name) || 'Unsaved team').slice(0, 40) },
            my: describe(me, mySlots, true), op: describe(they, oppSlots, false),
            tags: { my: tagsForSlots(mySlots), op: tagsForSlots(oppSlots) },
            sw: { n: switches.mine, bad: switches.bad }, osw: switches.opp,
            fo: faints.filter((f) => f.my).map(({ t, s, by, src, k }) => ({ t, s, by, src, k })), ok: faints.filter((f) => !f.my).map(({ t, s, by, src, k }) => ({ t, s, by, src, k })),
            cb: result === 'win' && minDiff <= -2 ? 1 : 0, md: minDiff, t1: t1.slice(0, 4), ff: meta.forfeit ? 1 : 0
        };
        if (meta.rating && meta.rating.after != null) rec.rt = { k: meta.rating.kind || 'pvp', b: meta.rating.before, a: meta.rating.after, d: meta.rating.after - meta.rating.before };
        return rec;
    }

    // ------------------------------------------------------------------ lifetime counters
    const wl = () => ({ n: 0, w: 0, l: 0, d: 0 });
    const bump = (o, res) => { o.n++; if (res === 'w') o.w++; else if (res === 'l') o.l++; else o.d++; return o; };
    function emptySummary() {
        return { v: VERSION, n: 0, w: 0, l: 0, d: 0, streak: 0, best: 0, turns: 0, dur: 0, durN: 0, dd: 0, dt: 0, ddN: 0, ff: 0, cb: 0, sw: 0, bsw: 0, osw: 0,
            hi: wl(), eq: wl(), lo: wl(), modes: {}, fmts: {}, mon: {}, mv: {}, ab: {}, it: {}, leads: {}, vs: {}, vsMon: {}, lc: {}, ls: {}, rivals: {}, teams: {}, seasons: {}, rc: [], first: 0, last: 0, ids: [] };
    }
    function trim(obj, max, score) {
        const keys = Object.keys(obj); if (keys.length <= max) return;
        keys.sort((a, b) => score(obj[b]) - score(obj[a])).slice(max).forEach((k) => { delete obj[k]; });
    }
    /** Returns a NEW summary with one more battle counted. Records are applied oldest first. */
    function applyRecord(prev, rec) {
        const s = fixSummary(JSON.parse(JSON.stringify(prev || emptySummary()))); if (!s.v) s.v = VERSION;
        const res = rec.res; s.n++; if (res === 'w') s.w++; else if (res === 'l') s.l++; else s.d++;
        if (res === 'w') { s.streak = s.streak > 0 ? s.streak + 1 : 1; s.best = Math.max(s.best, s.streak); } else if (res === 'l') s.streak = s.streak < 0 ? s.streak - 1 : -1; else s.streak = 0;
        s.turns += rec.turns || 0; if (rec.dur > 0) { s.dur += rec.dur; s.durN++; }
        s.ff += rec.ff ? 1 : 0; s.cb += rec.cb ? 1 : 0; s.sw += (rec.sw && rec.sw.n) || 0; s.bsw += (rec.sw && rec.sw.bad) || 0; s.osw += rec.osw || 0;
        s.last = Math.max(s.last || 0, rec.ts); s.first = s.first ? Math.min(s.first, rec.ts) : rec.ts;
        bump(s.modes[safeKey(rec.mode)] = s.modes[safeKey(rec.mode)] || wl(), res); bump(s.fmts[safeKey(rec.fmt)] = s.fmts[safeKey(rec.fmt)] || wl(), res);
        if (rec.mode === 'ranked' && rec.rt && rec.opp && rec.opp.r != null) {
            const gap = rec.opp.r - rec.rt.b; bump(gap > 50 ? s.hi : gap < -50 ? s.lo : s.eq, res);
        }
        let dealt = 0, taken = 0, any = false; const brought = rec.my.filter((m) => m.b);
        brought.forEach((m) => {
            const e = s.mon[safeKey(m.s)] = s.mon[safeKey(m.s)] || { u: 0, w: 0, l: 0, d: 0, k: 0, dd: 0, dt: 0, ld: 0, lw: 0, fn: 0 };
            e.u++; if (res === 'w') e.w++; else if (res === 'l') e.l++; else e.d++; e.k += m.k || 0; e.dd = round1(e.dd + (m.d || 0)); e.dt = round1(e.dt + (m.t || 0)); e.fn += m.f ? 1 : 0;
            if (m.l) { e.ld++; if (res === 'w') e.lw++; }
            dealt += m.d || 0; taken += m.t || 0; any = true;
            Object.keys(m.mv || {}).forEach((mv) => { s.mv[safeKey(mv)] = (s.mv[safeKey(mv)] || 0) + m.mv[mv]; });
            if (m.ab) s.ab[safeKey(m.ab)] = (s.ab[safeKey(m.ab)] || 0) + 1; if (m.it) s.it[safeKey(m.it)] = (s.it[safeKey(m.it)] || 0) + 1;
        });
        if (any) { s.dd = round1(s.dd + dealt); s.dt = round1(s.dt + taken); s.ddN++; }
        const leads = rec.my.filter((m) => m.l).map((m) => m.s).sort();
        if (leads.length === 2) bump(s.leads[safeKey(leads.join('+'))] = s.leads[safeKey(leads.join('+'))] || wl(), res);
        rec.tags.op.forEach((t) => bump(s.vs[t] = s.vs[t] || wl(), res));
        rec.op.filter((m) => m.b).forEach((m) => bump(s.vsMon[safeKey(m.s)] = s.vsMon[safeKey(m.s)] || wl(), res));
        if (res === 'l') {
            rec.fo.forEach((f) => { const k = f.k === 'm' ? 'm:' + f.by : f.k === 'a' ? 'ally' : 'residual'; s.lc[safeKey(k)] = (s.lc[safeKey(k)] || 0) + 1; if (f.src) s.ls[safeKey(f.src)] = (s.ls[safeKey(f.src)] || 0) + 1; });
        }
        if (rec.opp.u) { const r = s.rivals[rec.opp.u] = s.rivals[rec.opp.u] || { n: 0, w: 0, l: 0, d: 0, nm: '', last: 0 }; bump(r, res); r.nm = rec.opp.n; r.last = Math.max(r.last, rec.ts); }
        const tk = safeKey(rec.tm.id || ('x-' + rec.tm.nm)); const tm = s.teams[tk] = s.teams[tk] || { n: 0, w: 0, l: 0, d: 0, nm: '', last: 0, id: rec.tm.id || '' }; bump(tm, res); tm.nm = rec.tm.nm; tm.last = Math.max(tm.last, rec.ts);
        if (rec.rt && rec.rt.k === 'pvp') {
            s.rc.push([rec.ts, rec.rt.a, rec.rt.d]); if (s.rc.length > CURVE_MAX) s.rc = s.rc.slice(s.rc.length - CURVE_MAX);
            const sid = seasonId(rec.ts); const se = s.seasons[sid] = s.seasons[sid] || { n: 0, w: 0, l: 0, d: 0, lo: rec.rt.b, hi: rec.rt.b, end: rec.rt.b };
            bump(se, res); se.hi = Math.max(se.hi, rec.rt.a); se.lo = Math.min(se.lo, rec.rt.b); se.end = rec.rt.a;
        }
        s.ids = (s.ids || []).concat(rec.id ? [rec.id] : []).slice(-5);
        trim(s.mon, MON_MAX, (x) => x.u); trim(s.mv, MOVE_MAX, (x) => x); trim(s.leads, LEADS_MAX, (x) => x.n); trim(s.rivals, RIVALS_MAX, (x) => x.last); trim(s.teams, TEAMS_MAX, (x) => x.last);
        const sk = Object.keys(s.seasons).sort(); sk.slice(0, Math.max(0, sk.length - SEASONS_MAX)).forEach((k) => { delete s.seasons[k]; });
        return s;
    }
    /** The database drops empty arrays and objects, so records and summaries read back with holes. These put the defaults back. */
    function fixRecord(r) {
        if (!r) return r;
        r.my = r.my || []; r.op = r.op || []; r.fo = r.fo || []; r.ok = r.ok || []; r.t1 = r.t1 || [];
        r.my.concat(r.op).forEach((m) => { m.mv = m.mv || {}; });
        r.tags = r.tags || {}; r.tags.my = r.tags.my || ['standard']; r.tags.op = r.tags.op || ['standard']; r.sw = r.sw || { n: 0, bad: 0 }; r.opp = r.opp || { n: 'Opponent' }; r.tm = r.tm || { id: '', nm: 'Unsaved team' };
        return r;
    }
    function fixSummary(s) {
        if (!s) return s; const e = emptySummary();
        Object.keys(e).forEach((k) => { if (s[k] === undefined || s[k] === null) s[k] = e[k]; });
        ['hi', 'eq', 'lo'].forEach((k) => { ['n', 'w', 'l', 'd'].forEach((f) => { if (!s[k][f]) s[k][f] = 0; }); });
        return s;
    }
    function rebuild(records) {
        let s = emptySummary(); records.slice().sort((a, b) => a.ts - b.ts).forEach((r) => { s = applyRecord(s, r); }); return s;
    }

    // ------------------------------------------------------------------ display numbers
    const pct = (w, n, d) => n ? Math.round(((w + 0.5 * (d || 0)) / n) * 1000) / 10 : null;
    function top(obj, n, by) {
        return Object.keys(obj || {}).map((k) => Object.assign({ key: unsafeKey(k) }, typeof obj[k] === 'number' ? { n: obj[k] } : obj[k])).sort((a, b) => (by ? by(b) - by(a) : b.n - a.n) || String(a.key).localeCompare(b.key)).slice(0, n);
    }
    /** Numbers shown on the profile. minGames: how many uses before a win rate is trusted. */
    function derive(s, minGames) {
        s = s || emptySummary(); minGames = minGames || 3;
        const mons = top(s.mon, 400).map((m) => Object.assign(m, { species: m.key, winPct: pct(m.w, m.u, m.d), kPer: m.u ? round1(m.k / m.u) : 0, leadPct: pct(m.lw, m.ld) }));
        const moves = top(s.mv, 12), abilities = top(s.ab, 8), items = top(s.it, 8);
        const leads = top(s.leads, 50).map((l) => Object.assign(l, { winPct: pct(l.w, l.n, l.d) }));
        return {
            total: s.n, wins: s.w, losses: s.l, draws: s.d, winPct: pct(s.w, s.n, s.d), ratio: s.l ? Math.round((s.w / s.l) * 100) / 100 : (s.w ? s.w : 0),
            streak: s.streak, bestStreak: s.best, avgTurns: s.n ? round1(s.turns / s.n) : 0, avgDur: s.durN ? Math.round(s.dur / s.durN) : 0,
            forfeitRate: s.n ? pct(s.ff, s.n) : null, comebacks: s.cb, avgDealt: s.ddN ? round1(s.dd / s.ddN / 4) : null, avgTaken: s.ddN ? round1(s.dt / s.ddN / 4) : null, // per battle, as % of a whole 4-Pokemon team's HP
            switchesPerBattle: s.n ? round1(s.sw / s.n) : 0, badSwitchPct: s.sw ? pct(s.bsw, s.sw) : null,
            vsHigher: { n: s.hi.n, w: s.hi.w, pct: pct(s.hi.w, s.hi.n, s.hi.d) }, vsEqual: { n: s.eq.n, w: s.eq.w, pct: pct(s.eq.w, s.eq.n, s.eq.d) }, vsLower: { n: s.lo.n, w: s.lo.w, pct: pct(s.lo.w, s.lo.n, s.lo.d) },
            mostUsed: mons.slice().sort((a, b) => b.u - a.u || a.species.localeCompare(b.species)).slice(0, 10),
            bestWinRate: mons.filter((m) => m.u >= minGames).sort((a, b) => b.winPct - a.winPct || b.u - a.u).slice(0, 10),
            mostSuccessful: mons.slice().sort((a, b) => b.w - a.w || b.k - a.k).filter((m) => m.w > 0).slice(0, 10),
            mostKos: mons.slice().sort((a, b) => b.k - a.k).filter((m) => m.k > 0).slice(0, 10),
            moves, abilities, items,
            leadRates: leads.filter((l) => l.n >= 1).sort((a, b) => b.n - a.n).slice(0, 12),
            causesOfDefeat: top(s.lc, 10).map((c) => ({ key: c.key, n: c.n, label: c.key.indexOf('m:') === 0 ? c.key.slice(2) : c.key === 'ally' ? 'Friendly fire' : 'Status, weather or recoil' })),
            defeatedBy: top(s.ls, 8),
            modes: s.modes, formats: s.fmts, archetypes: top(s.vs, 12).map((a) => Object.assign(a, { label: TAG_NAMES[a.key] || a.key, winPct: pct(a.w, a.n, a.d) }))
        };
    }

    return { VERSION, safeKey, unsafeKey, seasonId, seasonBounds, tagsForSlots, teamKey, speciesKey, TAG_NAMES, summarizeBattle, emptySummary, applyRecord, rebuild, fixRecord, fixSummary, derive, pct, top, norm };
});
