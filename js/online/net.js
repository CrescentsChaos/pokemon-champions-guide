/**
 * Online play core (no DOM). Works on any Firebase Realtime Database compatible handle, so the tests run it on an in-memory mock.
 * UMD: Node (require) and browser (window.PCGOnline).
 *
 * HOW A MATCH WORKS (lockstep)
 *   Both browsers run the same deterministic battle engine from the same seed and the same two teams, so they never have to
 *   send battle state, only decisions. Each decision round goes through a commit/reveal exchange so nobody can read the other
 *   player's pick before locking in their own:
 *     1. every side that must decide writes   c/<round>/<uid> = { h: sha256(round|uid|matchId|nonce|choice), t }
 *     2. once all of that round's commits are visible, each player writes   r/<round>/<uid> = { choice, nonce }
 *     3. each client verifies the hash of the other player's reveal, then feeds it to its own engine.
 *   A reveal that fails the hash or is rejected by the engine as illegal ends the match as a win for the other player.
 *   Rounds are numbered by the engine's own request sequence, so a reload can rebuild the whole battle by replaying the
 *   stored reveals (resume).
 *
 * DATA MODEL (see database.rules.json)
 *   queue/<mode>/<uid>     waiting for a match (mode: ranked | casual)
 *   invites/<uid>          match id the match creator wrote for you
 *   rooms/<CODE>           private room { host, guest, created, rules }
 *   matches/<id>           players, names, ratings (snapshot), seed, mode, rules, joined, teams, c, r, presence, reports
 *   users/<uid>/active     the match you are in (resume after reload)
 *   ladder/pvp/<uid>       public rating record;  applied/<uid>/<matchId> marks a result already counted
 *
 * TRUST MODEL: there is no game server. Results are only counted when both players report the same winner, and the rules
 * limit what a client may write. A determined cheater with two accounts can still trade wins; see docs/online-play.md.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory(require('../account/elo.js'));
    else root.PCGOnline = factory(root.PCGElo);
})(typeof globalThis !== 'undefined' ? globalThis : this, function (Elo) {
    'use strict';

    const CONST = {
        PREVIEW_SECONDS: 150, MOVE_SECONDS: 90, SWITCH_SECONDS: 60,
        OPP_GRACE: 45,          // seconds the opponent gets on top of the decision time before a timeout win can be claimed
        DISCONNECT_SECONDS: 30, // rejoin window: opponent offline this long while we are waiting for them => claim the win
        DISCONNECT_MARGIN: 2,   // extra seconds before claiming, so the server's clock agrees
        QUEUE_BEAT: 10000, QUEUE_STALE: 35000, SERVER_STALE: 12 * 60000,
        REPORT_GRACE: 12000, REVEAL_WAIT: 60, JOIN_TIMEOUT: 20000,    // ms the match creator waits for the other player to accept
        QUEUE_TICK: 2000, ROOM_TTL: 15 * 60 * 1000, MAX_NAME: 20,
        RANK_WINDOW_START: 100, RANK_WINDOW_STEP: 50, RANK_WINDOW_EVERY: 10, RANK_WINDOW_MAX: 800
    };

    // ------------------------------------------------------------------ small helpers
    class Emitter {
        constructor() { this._h = {}; }
        on(ev, fn) { (this._h[ev] = this._h[ev] || []).push(fn); return () => this.off(ev, fn); }
        off(ev, fn) { this._h[ev] = (this._h[ev] || []).filter((f) => f !== fn); }
        emit(ev, a) { (this._h[ev] || []).slice().forEach((f) => { try { f(a); } catch (e) { if (typeof console !== 'undefined') console.error('[online] handler for ' + ev + ' failed', e); } }); }
    }
    function getCrypto() {
        if (typeof globalThis !== 'undefined' && globalThis.crypto && globalThis.crypto.subtle) return globalThis.crypto;
        try { return require('node:crypto').webcrypto; } catch (e) { return null; }
    }
    async function sha256Hex(text) {
        const c = getCrypto(); if (!c) throw new Error('This browser has no Web Crypto, so online play is unavailable (use https).');
        const buf = await c.subtle.digest('SHA-256', new TextEncoder().encode(text));
        return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    function randomHex(bytes) {
        const c = getCrypto(); const a = new Uint8Array(bytes);
        if (c) c.getRandomValues(a); else for (let i = 0; i < bytes; i++) a[i] = Math.floor(Math.random() * 256);
        return Array.from(a).map((b) => b.toString(16).padStart(2, '0')).join('');
    }
    function randomInt(n) {
        const c = getCrypto(); if (!c) return Math.floor(Math.random() * n);
        const a = new Uint32Array(1); const limit = Math.floor(4294967296 / n) * n; let x;
        do { c.getRandomValues(a); x = a[0]; } while (x >= limit);
        return x % n;
    }
    const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
    function roomCode() { let s = ''; for (let i = 0; i < 6; i++) s += ROOM_ALPHABET[randomInt(ROOM_ALPHABET.length)]; return s; }
    const normCode = (s) => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    const jparse = (s) => { try { return JSON.parse(s); } catch (e) { return undefined; } };
    const hashInput = (round, uid, mid, nonce, choiceJson) => [round, uid, mid, nonce, choiceJson].join('|');
    const val = (snap) => (snap && typeof snap.val === 'function' ? snap.val() : undefined);

    /** The decision clock for a request: preview, a normal turn, or a forced replacement. */
    function limitFor(pending) {
        if (!pending) return CONST.MOVE_SECONDS;
        return pending.type === 'preview' ? CONST.PREVIEW_SECONDS : pending.type === 'switch' ? CONST.SWITCH_SECONDS : CONST.MOVE_SECONDS;
    }
    /** Allowed Elo gap between two waiting players: widens the longer either of them has waited. */
    function rankWindow(waitedSeconds) {
        return Math.min(CONST.RANK_WINDOW_MAX, CONST.RANK_WINDOW_START + CONST.RANK_WINDOW_STEP * Math.floor(Math.max(0, waitedSeconds) / CONST.RANK_WINDOW_EVERY));
    }

    // ------------------------------------------------------------------ lobby: quick match + private rooms
    /**
     * ctx: { db, uid, name, serverTs, now? }   (serverTs = firebase.database.ServerValue.TIMESTAMP)
     * Events: 'status' { state, waited, queued, window }, 'matched' { mid }, 'error' Error
     */
    /** Online rules carry `battle` only for Singles, so Doubles writes exactly what it always did. */
    function singlesType(battle) { return battle === 'singles' || battle === 'singles6' ? battle : null; }
    function matchRules(tera, battle) { const r = { tera: !!tera }; if (singlesType(battle)) r.battle = battle; return r; }

    class Lobby extends Emitter {
        constructor(ctx) {
            super();
            this.db = ctx.db; this.uid = ctx.uid; this.name = String(ctx.name || 'Trainer').slice(0, CONST.MAX_NAME); this.serverTs = ctx.serverTs;
            this.now = ctx.now || (() => Date.now()); this.offset = 0;
            this.mode = null; this.rating = Elo.START; this.queue = {}; this.since = 0; this._unsubs = []; this._timer = null; this._busy = false; this._closed = false; this._creating = false;
        }
        ref(p) { return this.db.ref(p); }
        _serverNow() { return this.now() + this.offset; }
        async _loadOffset() { try { const o = val(await this.ref('.info/serverTimeOffset').once('value')); if (Number.isFinite(o)) this.offset = o; } catch (e) { /* local clock is fine */ } }

        /** The match this account is still in (reload / crashed tab), or null. */
        async findActive() {
            const mid = val(await this.ref('users/' + this.uid + '/active').once('value'));
            if (!mid) return null;
            const meta = val(await this.ref('matches/' + mid).once('value'));
            if (!meta || !meta.players) { await this.ref('users/' + this.uid + '/active').remove().catch(() => {}); return null; }
            const side = String(meta.players[0]) === this.uid ? 0 : String(meta.players[1]) === this.uid ? 1 : -1;
            if (side < 0) { await this.ref('users/' + this.uid + '/active').remove().catch(() => {}); return null; }
            const reports = meta.reports || {};
            let done = !!(reports[this.uid]) && !!(reports[meta.players[1 - side]]);
            // server-run ranked matches are over once the server has ruled, whoever reported
            if (meta.server) done = !!val(await this.ref('ranked/results/' + mid).once('value').catch(() => null));
            if (done || meta.status === 'abandoned') { await this.ref('users/' + this.uid + '/active').remove().catch(() => {}); return null; }
            return { mid, side, mode: meta.mode, opponent: (meta.names || {})[1 - side] || 'Opponent' };
        }

        // ----- quick match
        async queueUp(mode, rating, battle) {
            if (mode !== 'ranked' && mode !== 'casual') throw new Error('Unknown queue ' + mode);
            await this._loadOffset();
            this.mode = mode; this.rating = Number.isFinite(rating) ? rating : Elo.START; this._closed = false;
            this.battle = mode === 'casual' ? singlesType(battle) : null; // ranked here is always Doubles
            const qref = this.ref('queue/' + mode + '/' + this.uid);
            await qref.set(this._queueEntry());
            try { qref.onDisconnect().remove(); } catch (e) { /* not supported on the mock */ }
            this.since = this._serverNow();
            const inv = this.ref('invites/' + this.uid); const qall = this.ref('queue/' + mode);
            const onInvite = (snap) => { const mid = val(snap); if (mid && !this._busy && !this._closed) this._acceptInvite(String(mid)); };
            const onQueue = (snap) => { this.queue = val(snap) || {}; this._evaluate(); };
            inv.on('value', onInvite); qall.on('value', onQueue);
            this._unsubs.push(() => inv.off('value', onInvite), () => qall.off('value', onQueue));
            this._seen = {}; let lastBeat = this.now();
            this._timer = setInterval(() => {
                if (!this._busy && !this._closed && this.now() - lastBeat >= CONST.QUEUE_BEAT) { lastBeat = this.now(); qref.set(this._queueEntry()).catch(() => {}); }
                this._evaluate();
            }, CONST.QUEUE_TICK); if (this._timer.unref) this._timer.unref();
            this.emit('status', { state: 'searching', waited: 0, queued: 1, window: rankWindow(0) });
        }
        _queueEntry() { const e = { name: this.name, rating: this.rating, ts: this.serverTs }; if (this.battle) e.battle = this.battle; return e; }
        _evaluate() {
            if (this._closed || this._busy || this._creating || !this.mode) return;
            const nowMs = this._serverNow(); const waited = Math.max(0, (nowMs - this.since) / 1000);
            const entries = Object.keys(this.queue).map((uid) => Object.assign({ uid }, this.queue[uid])).filter((e) => e && typeof e === 'object' && (e.battle || null) === (this.battle || null) && !(this._skip && this._skip[e.uid] > nowMs)
                // an entry that stopped refreshing is a closed or crashed tab: pairing with it would block the queue
                && (e.uid === this.uid || typeof e.ts !== 'number' || nowMs - e.ts < CONST.QUEUE_STALE));
            this.emit('status', { state: 'searching', waited, queued: entries.length, window: rankWindow(waited) });
            // Every player runs the same greedy pairing over the same queue (closest ratings first), so they agree on who plays whom.
            // Only the player with the smaller uid of a pair creates the match.
            const elig = [];
            for (let i = 0; i < entries.length; i++) for (let j = i + 1; j < entries.length; j++) {
                const x = entries[i], y = entries[j];
                if (!Number.isFinite(x.rating) || !Number.isFinite(y.rating)) continue;
                const gap = Math.abs(x.rating - y.rating);
                if (this.mode === 'ranked') {
                    const wx = this._waitedFor(x, waited, nowMs);
                    const wy = this._waitedFor(y, waited, nowMs);
                    if (gap > Math.max(rankWindow(wx), rankWindow(wy))) continue;
                }
                const lo = x.uid < y.uid ? x : y, hi = x.uid < y.uid ? y : x;
                elig.push({ lo, hi, gap });
            }
            elig.sort((p, q) => p.gap - q.gap || (p.lo.uid < q.lo.uid ? -1 : p.lo.uid > q.lo.uid ? 1 : p.hi.uid < q.hi.uid ? -1 : 1));
            const taken = new Set(); let mine = null;
            for (const pr of elig) {
                if (taken.has(pr.lo.uid) || taken.has(pr.hi.uid)) continue;
                taken.add(pr.lo.uid); taken.add(pr.hi.uid);
                if (pr.lo.uid === this.uid) mine = pr.hi;
            }
            if (mine) this._create(mine);
        }
        /** ts is refreshed by the heartbeat, so remember when each player was first seen to widen their rating range. */
        _waitedFor(e, mine, nowMs) {
            if (e.uid === this.uid) return mine;
            const seen = this._seen || (this._seen = {});
            if (seen[e.uid] === undefined) seen[e.uid] = typeof e.ts === 'number' ? e.ts : nowMs;
            return Math.max(0, (nowMs - seen[e.uid]) / 1000);
        }
        async _create(opp) {
            if (this._creating || this._busy || this._closed) return;
            this._creating = true; this._busy = true; // one transition at a time: invites that arrive meanwhile are ignored (the sender times out and re-queues)
            try {
                const mid = this.ref('matches').push().key; const iAmFirst = randomInt(2) === 0;
                const players = iAmFirst ? { 0: this.uid, 1: opp.uid } : { 0: opp.uid, 1: this.uid };
                const names = iAmFirst ? { 0: this.name, 1: String(opp.name || 'Trainer').slice(0, CONST.MAX_NAME) } : { 0: String(opp.name || 'Trainer').slice(0, CONST.MAX_NAME), 1: this.name };
                const ratings = iAmFirst ? { 0: this.rating, 1: opp.rating } : { 0: opp.rating, 1: this.rating };
                await this.ref('matches/' + mid).set({ players, names, ratings, seed: randomHex(8), mode: this.mode, rules: matchRules(false, this.battle), created: this.serverTs, status: 'open', joined: { [this.uid]: true } });
                await this.ref('invites/' + opp.uid).set(mid);
                await this._cleanupQueue();
                const ok = await this._waitJoined(mid, opp.uid);
                if (!ok) { (this._skip = this._skip || {})[opp.uid] = this._serverNow() + 30000; await this.ref('matches/' + mid + '/status').set('abandoned').catch(() => {}); this._busy = false; if (!this._closed) await this._requeue(); return; }
                await this.ref('users/' + this.uid + '/active').set(mid);
                this._finishMatched(mid);
            } catch (e) { (this._skip = this._skip || {})[opp.uid] = this._serverNow() + 30000; this._busy = false; this.emit('error', e); } finally { this._creating = false; }
        }
        _waitJoined(mid, oppUid) {
            return new Promise((resolve) => {
                const r = this.ref('matches/' + mid + '/joined/' + oppUid); let done = false;
                const fin = (v) => { if (done) return; done = true; clearTimeout(t); r.off('value', cb); resolve(v); };
                const cb = (snap) => { if (val(snap) === true) fin(true); };
                const t = setTimeout(() => fin(false), CONST.JOIN_TIMEOUT);
                r.on('value', cb);
            });
        }
        async _acceptInvite(mid) {
            this._busy = true;
            try {
                const meta = val(await this.ref('matches/' + mid).once('value'));
                const ok = meta && meta.players && (String(meta.players[0]) === this.uid || String(meta.players[1]) === this.uid) && meta.mode === this.mode && meta.status === 'open';
                await this.ref('invites/' + this.uid).remove().catch(() => {});
                if (!ok) { this._busy = false; return; }
                await this.ref('matches/' + mid + '/joined/' + this.uid).set(true);
                await this.ref('users/' + this.uid + '/active').set(mid);
                await this._cleanupQueue();
                this._finishMatched(mid);
            } catch (e) { this._busy = false; this.emit('error', e); }
        }
        async _requeue() { if (this.mode) { try { await this.ref('queue/' + this.mode + '/' + this.uid).set(this._queueEntry()); this.since = this._serverNow(); } catch (e) { this.emit('error', e); } } }
        _queuePath(mode) { return this.format ? 'ranked/queue/' + this.format + '/' + this.uid : 'queue/' + mode + '/' + this.uid; }
        async _cleanupQueue() { if (this.mode) await this.ref(this._queuePath(this.mode)).remove().catch(() => {}); }
        _finishMatched(mid) { this._stop(); this.emit('matched', { mid }); }
        _stop() { this._closed = true; this._unsubs.splice(0).forEach((f) => { try { f(); } catch (e) { /* ignore */ } }); if (this._timer) { clearInterval(this._timer); this._timer = null; } }
        /** Leave the queue / close the room. Safe to call at any time. */
        async cancel() {
            const mode = this.mode; const code = this._roomCode; this._stop();
            if (mode) await this.ref(this._queuePath(mode)).remove().catch(() => {});
            if (code) await this.ref('rooms/' + code).remove().catch(() => {});
            await this.ref('invites/' + this.uid).remove().catch(() => {});
        }

        /**
         * Server-run ranked queue (see server/ranked). We only say "I am waiting"; the server picks the opponent,
         * the seed and the rules, then delivers the match through invites/<uid>. The entry is refreshed as a heartbeat.
         */
        async queueRanked(format, everyMs) {
            await this._loadOffset();
            this.mode = 'ranked'; this.format = format; this._closed = false; this.since = this._serverNow();
            const qref = this.ref('ranked/queue/' + format + '/' + this.uid);
            await this.ref('invites/' + this.uid).remove().catch(() => {});
            const beat = () => qref.set({ ts: this.serverTs }).catch((e) => this.emit('error', e));
            await qref.set({ ts: this.serverTs });
            try { qref.onDisconnect().remove(); } catch (e) { /* mock */ }
            const inv = this.ref('invites/' + this.uid);
            const onInvite = (snap) => { const mid = val(snap); if (mid && !this._busy && !this._closed) this._acceptInvite(String(mid)); };
            inv.on('value', onInvite); this._unsubs.push(() => inv.off('value', onInvite));
            const tick = () => this.emit('status', { state: 'searching', ranked: true, waited: (this._serverNow() - this.since) / 1000 });
            const check = () => this._checkServer();
            check();
            let n = 0;
            this._timer = setInterval(() => { tick(); if (n % 15 === 14) check(); if (++n % Math.max(1, Math.round((everyMs || 10000) / 1000)) === 0 && !this._busy) beat(); }, 1000);
            if (this._timer.unref) this._timer.unref();
            tick();
        }

        /** Emits 'server' false when the ranked server has stopped writing its heartbeat. Silent if it cannot be read. */
        async _checkServer() {
            try {
                const [beat, slow] = await Promise.all(['ranked/config/heartbeat', 'ranked/config/lastSlow'].map((p) => this.ref(p).once('value').then(val, () => undefined)));
                if (beat === undefined && slow === undefined) return; // not allowed to read: unknown
                const last = Math.max(Number(beat) || 0, Number(slow) || 0);
                if (!this._closed) this.emit('server', this._serverNow() - last < CONST.SERVER_STALE);
            } catch (e) { /* unknown */ }
        }

        // ----- private rooms
        /** Host: opens a room and waits for one friend. Resolves with the code at once; 'matched' fires when the friend joins. */
        async createRoom(opts) {
            opts = opts || {};
            await this._loadOffset(); this._closed = false; this.mode = 'private';
            let code = null;
            for (let i = 0; i < 5 && !code; i++) {
                const c = roomCode(); const r = this.ref('rooms/' + c);
                const cur = val(await r.once('value'));
                if (cur && this._serverNow() - (cur.created || 0) < CONST.ROOM_TTL) continue;
                await r.set({ host: this.uid, hostName: this.name, created: this.serverTs, rules: matchRules(opts.tera, opts.battle), status: 'open' }); code = c;
            }
            if (!code) throw new Error('Could not open a room, try again');
            this._roomCode = code;
            try { this.ref('rooms/' + code).onDisconnect().remove(); } catch (e) { /* mock */ }
            const gref = this.ref('rooms/' + code + '/guest');
            const cb = (snap) => { const g = val(snap); if (g && g.uid && !this._busy && !this._closed) this._startRoomMatch(code, g, !!opts.tera, opts.battle); };
            gref.on('value', cb); this._unsubs.push(() => gref.off('value', cb));
            this.emit('status', { state: 'room', code });
            return code;
        }
        async _startRoomMatch(code, guest, tera, battle) {
            this._busy = true;
            try {
                const iAmFirst = randomInt(2) === 0; const mid = this.ref('matches').push().key;
                const gName = String(guest.name || 'Trainer').slice(0, CONST.MAX_NAME);
                const players = iAmFirst ? { 0: this.uid, 1: guest.uid } : { 0: guest.uid, 1: this.uid };
                const names = iAmFirst ? { 0: this.name, 1: gName } : { 0: gName, 1: this.name };
                await this.ref('matches/' + mid).set({ players, names, ratings: { 0: Elo.START, 1: Elo.START }, seed: randomHex(8), mode: 'private', rules: matchRules(tera, battle), created: this.serverTs, status: 'open', joined: { [this.uid]: true } });
                await this.ref('invites/' + guest.uid).set(mid);
                const ok = await this._waitJoined(mid, guest.uid);
                if (!ok) { await this.ref('matches/' + mid + '/status').set('abandoned').catch(() => {}); this._busy = false; await this.ref('rooms/' + code + '/guest').remove().catch(() => {}); return; }
                await this.ref('users/' + this.uid + '/active').set(mid);
                await this.ref('rooms/' + code).remove().catch(() => {});
                this._roomCode = null; this._finishMatched(mid);
            } catch (e) { this._busy = false; this.emit('error', e); }
        }
        /** Guest: knocks on a room by code. 'matched' fires when the host has created the match and we accepted. */
        async joinRoom(codeIn) {
            const code = normCode(codeIn); if (code.length !== 6) throw new Error('A room code has 6 letters and numbers');
            await this._loadOffset(); this._closed = false; this.mode = 'private';
            const room = val(await this.ref('rooms/' + code).once('value'));
            if (!room || !room.host) throw new Error('No room with that code. Ask your friend to create it again.');
            if (this._serverNow() - (room.created || 0) > CONST.ROOM_TTL) throw new Error('That room has expired.');
            if (room.host === this.uid) throw new Error('That is your own room. Send the code to a friend.');
            if (room.guest && room.guest.uid && room.guest.uid !== this.uid) throw new Error('That room is already full.');
            const inv = this.ref('invites/' + this.uid);
            const onInvite = (snap) => { const mid = val(snap); if (mid && !this._busy && !this._closed) this._acceptInvite(String(mid)); };
            inv.on('value', onInvite); this._unsubs.push(() => inv.off('value', onInvite));
            await this.ref('rooms/' + code + '/guest').set({ uid: this.uid, name: this.name });
            this.emit('status', { state: 'joining', code, host: room.hostName || 'Host', tera: !!(room.rules && room.rules.tera), battle: singlesType(room.rules && room.rules.battle) || 'doubles' });
            return { host: room.hostName || 'Host', tera: !!(room.rules && room.rules.tera), battle: singlesType(room.rules && room.rules.battle) || 'doubles' };
        }
    }

    // ------------------------------------------------------------------ match: lockstep + commit/reveal
    /**
     * ctx: { db, mid, uid, serverTs, storage?, timers?: bool, now? }
     * Events: 'teams' | 'tick' {mine, opp, ...} | 'presence' {online, since} | 'remote' | 'result' {winner, reason, ...} | 'error' | 'cheat'
     */
    class Match extends Emitter {
        constructor(ctx) {
            super();
            this.db = ctx.db; this.mid = ctx.mid; this.uid = ctx.uid; this.serverTs = ctx.serverTs; this.storage = ctx.storage || null;
            this.timersOn = ctx.timers !== false; this.now = ctx.now || (() => Date.now());
            this.meta = null; this.side = null; this.oppUid = null; this.session = null; this.disposed = false;
            this.c = {}; this.r = {}; this.mine = {}; this.round = 0; this._lastPending = null; this.roundStart = 0;
            this.reports = {}; this.finished = null; this._reported = false; this._q = Promise.resolve(); this._unsubs = []; this._tick = null;
            this.ready = false; this.selfOnline = true; this.oppOnline = true; this.oppOfflineSince = 0; this._settled = false; this.limitOverride = null; this._autoDone = {};
        }
        ref(p) { return this.db.ref('matches/' + this.mid + (p ? '/' + p : '')); }

        async load() {
            const meta = val(await this.ref().once('value'));
            if (!meta || !meta.players) throw new Error('That match no longer exists.');
            this.meta = meta;
            this.side = String(meta.players[0]) === this.uid ? 0 : String(meta.players[1]) === this.uid ? 1 : -1;
            if (this.side < 0) throw new Error('You are not a player in this match.');
            this.oppUid = String(meta.players[1 - this.side]);
            this.mode = meta.mode; this.ranked = meta.mode === 'ranked';
            this.names = [(meta.names || {})[0] || 'Player 1', (meta.names || {})[1] || 'Player 2'];
            this.ratings = [Number((meta.ratings || {})[0]) || Elo.START, Number((meta.ratings || {})[1]) || Elo.START];
            this.rules = Object.assign({ tera: false }, meta.rules || {});
            this._loadMine();
            return this;
        }
        get oppName() { return this.names[1 - this.side]; }

        // ----- teams
        async publishTeam(team) {
            const mine = val(await this.ref('teams/' + this.uid).once('value'));
            if (!mine) await this.ref('teams/' + this.uid).set(JSON.stringify({ name: team.name || 'Team', slots: team.slots, trainer: team.trainer || '' }));
        }
        /** Resolves with [teamForSide0, teamForSide1] once both players have published theirs. */
        waitTeams(timeoutMs) {
            return new Promise((resolve, reject) => {
                const r = this.ref('teams'); let done = false;
                const fin = (err, v) => { if (done) return; done = true; clearTimeout(t); r.off('value', cb); err ? reject(err) : resolve(v); };
                const cb = (snap) => {
                    const t = val(snap) || {}; const a = t[this.meta.players[0]], b = t[this.meta.players[1]];
                    if (a && b) { const A = jparse(a), B = jparse(b); if (!A || !B || !Array.isArray(A.slots) || !Array.isArray(B.slots)) return fin(new Error('The other team could not be read.')); fin(null, [A, B]); }
                };
                const t = setTimeout(() => fin(new Error('The other player did not pick a team in time.')), timeoutMs || 90000);
                r.on('value', cb);
            });
        }

        // ----- attach the engine session and start syncing
        /** session: VM.Session in 'online' mode (battle, localSide, onBot). Replays every stored reveal first (resume). */
        async attach(session) {
            this.session = session; const meta = this.meta;
            // presence
            const pref = this.ref('presence/' + this.uid);
            const conn = this.db.ref('.info/connected');
            const connCb = (snap) => { this.selfOnline = val(snap) !== false; if (val(snap) === true) { try { pref.onDisconnect().set({ on: false, t: this.serverTs }); } catch (e) { /* mock */ } pref.set({ on: true, t: this.serverTs }).catch(() => {}); } };
            conn.on('value', connCb); this._unsubs.push(() => conn.off('value', connCb));
            const oppPref = this.ref('presence/' + this.oppUid);
            const oppCb = (snap) => { const p = val(snap); const on = !p || p.on !== false; if (on !== this.oppOnline) { this.oppOnline = on; this.oppOfflineSince = on ? 0 : this.now(); this.emit('presence', { online: on }); } };
            oppPref.on('value', oppCb); this._unsubs.push(() => oppPref.off('value', oppCb));
            // reports (the other player may end the match: resign, timeout claim)
            const repRef = this.ref('reports'); const repCb = (snap) => { this.reports = val(snap) || {}; this._enqueue(() => this._checkReports()); };
            repRef.on('value', repCb); this._unsubs.push(() => repRef.off('value', repCb));
            // commits and reveals
            const cRef = this.ref('c'), rRef = this.ref('r');
            const cCb = (snap) => { this.c = val(snap) || {}; this._enqueue(() => this._pump()); };
            const rCb = (snap) => { this.r = val(snap) || {}; this._enqueue(() => this._pump()); };
            cRef.on('value', cCb); rRef.on('value', rCb); this._unsubs.push(() => cRef.off('value', cCb), () => rRef.off('value', rCb));
            // initial state (so a reload replays everything before the first user input)
            this.c = val(await cRef.once('value')) || {}; this.r = val(await rRef.once('value')) || {};
            this.reports = val(await repRef.once('value')) || {};
            this._syncRound();
            await this._enqueue(() => this._pump());
            await this._resumeClock();
            this.ready = true; // from here on the local player may choose (until now a resumed battle is still being rebuilt)
            await this._enqueue(() => this._checkReports());
            this._notify();
            if (this.timersOn) { this._tick = setInterval(() => this._onTick(), 1000); if (this._tick.unref) this._tick.unref(); }
            return this;
        }
        /** After a rejoin the turn clock continues from when the turn really began (never less than 15s left). */
        async _resumeClock() {
            const prev = this.c[this.round - 1]; if (!prev) return;
            const t = Math.max(0, ...Object.keys(prev).map((u) => Number(prev[u].t) || 0)); if (!t) return;
            let off = 0; try { off = Number(val(await this.db.ref('.info/serverTimeOffset').once('value'))) || 0; } catch (e) { /* local clock */ }
            const now = this.now();
            this.roundStart = Math.max(now - (this.limitSeconds() - 15) * 1000, Math.min(now, t - off));
        }
        _enqueue(fn) { this._q = this._q.then(() => (this.disposed ? null : fn())).catch((e) => { this.emit('error', e); }); return this._q; }

        /** Round number of the request the engine is on right now (the session reads this just before it applies a local choice). */
        currentRound() { this._syncRound(); return this.round; }
        _syncRound() {
            const b = this.session && this.session.battle; if (!b || b.ended || !b.pending) return;
            if (b.pending !== this._lastPending) { this._lastPending = b.pending; this.round++; this.roundStart = this.now(); this._autoDone[this.round] = false; }
        }

        /** The local player chose; the engine has already accepted it. Commit now, reveal when both commits are in. */
        localChose(round, choice) {
            const choiceJson = JSON.stringify(choice); const nonce = randomHex(12);
            const sides = this._sidesOfRound(round);
            this.mine[round] = { choiceJson, nonce, sides, revealed: false, committed: false };
            this._saveMine();
            this._syncRound();
            return this._enqueue(async () => {
                const h = await sha256Hex(hashInput(round, this.uid, this.mid, nonce, choiceJson));
                await this.ref('c/' + round + '/' + this.uid).set({ h, t: this.serverTs });
                this.mine[round].committed = true; this._saveMine();
                await this._pump();
                await this._afterProgress();
            });
        }
        _sidesOfRound(round) {
            if (round === this.round && this._lastPending) return this._lastPending.sides.slice();
            return this.mine[round] && this.mine[round].sides ? this.mine[round].sides : [0, 1];
        }
        _uidOf(side) { return String(this.meta.players[side]); }

        async _pump() {
            if (this.disposed || !this.session) return;
            let guard = 0;
            for (;;) {
                if (++guard > 400) throw new Error('Online sync loop did not settle');
                let progressed = false;
                // 1. publish my reveals as soon as every commit of that round is visible
                for (const k of Object.keys(this.mine)) {
                    const m = this.mine[k];
                    const cs = this.c[k] || {};
                    if (!m.committed && cs[this.uid] && cs[this.uid].h) m.committed = true; // the commit landed just before a reload cut the bookkeeping short
                    if (m.revealed || !m.committed) continue;
                    if (this.r[k] && this.r[k][this.uid]) { m.revealed = true; continue; }
                    if (m.sides.every((s) => cs[this._uidOf(s)] && cs[this._uidOf(s)].h)) {
                        await this.ref('r/' + k + '/' + this.uid).set({ choice: m.choiceJson, nonce: m.nonce });
                        m.revealed = true; this._saveMine(); progressed = true;
                    }
                }
                // 2. feed the engine with whatever the other player (and, after a reload, I) have revealed for the current request
                const b = this.session.battle;
                if (b.ended || !b.pending) break;
                this._syncRound();
                const p = b.pending; const rd = this.round; const rr = this.r[rd] || {}; const cc = this.c[rd] || {};
                let fed = false;
                for (const s of p.sides) {
                    if (p.got[s] !== undefined) continue;
                    const uid = this._uidOf(s);
                    const rev = rr[uid];
                    if (s === this.side) {
                        // only after a reload: my own choice is already revealed, or still held locally
                        const held = this.mine[rd] && this.mine[rd].choiceJson;
                        const src = rev ? rev.choice : held;
                        if (!src) continue;
                        if (!rev && !(this.c[rd] && this.c[rd][uid])) continue; // not committed yet: the UI will submit it
                        const choice = jparse(src); const res = b.choose(s, choice);
                        if (!res.ok) { this.emit('error', new Error('Your saved move was rejected: ' + res.error)); continue; }
                        if (!this.mine[rd]) this.mine[rd] = { choiceJson: src, nonce: rev ? rev.nonce : '', sides: p.sides.slice(), revealed: !!rev, committed: true };
                        fed = true; break;
                    }
                    if (!rev || !cc[uid]) continue;
                    const expect = await sha256Hex(hashInput(rd, uid, this.mid, rev.nonce, rev.choice));
                    if (expect !== cc[uid].h) { this._cheat('The other player\u2019s move did not match their commitment.'); return; }
                    const choice = jparse(rev.choice); const res = b.choose(s, choice);
                    if (!res.ok) { this._cheat('The other player sent an illegal move (' + res.error + ').'); return; }
                    fed = true; break;
                }
                if (fed) { progressed = true; this._syncRound(); this._notify(); if (b.ended) { await this._onEnded(); break; } }
                if (!progressed) break;
            }
            if (this.session.battle.ended) await this._onEnded();
        }
        _notify() { if (!this.ready) return; if (this.session && typeof this.session.onBot === 'function') { try { this.session.onBot(); } catch (e) { this.emit('error', e); } } this.emit('remote'); }
        async _afterProgress() { if (this.session && this.session.battle.ended) await this._onEnded(); }

        // ----- results
        _outcome() {
            const b = this.session.battle; if (!b.ended) return null;
            return b.winner === 'tie' ? -1 : b.winner;
        }
        async _onEnded() {
            if (this._reported || this.finished) return;
            const w = this._outcome(); if (w === null) return;
            await this._report(w, 'normal');
        }
        async _report(winner, reason) {
            if (this._reported) return; this._reported = true;
            try { await this.ref('reports/' + this.uid).set({ winner, reason, turns: this.session && this.session.battle ? this.session.battle.turn : 0, t: this.serverTs }); }
            catch (e) { this._reported = false; this.emit('error', e); return; }
            this.reports[this.uid] = { winner, reason };
            await this._checkReports();
        }
        async _checkReports() {
            if (this.finished || this.disposed || !this.session) return;
            const mine = this.reports[this.uid]; const opp = this.reports[this.oppUid];
            if (opp && !mine) { await this._answerClaim(opp); return; }
            if (mine && opp) {
                if (mine.winner === opp.winner) this._finish(mine.winner, mine.reason === 'normal' && opp.reason === 'normal' ? 'normal' : (opp.reason !== 'normal' ? opp.reason : mine.reason));
                else this._finish(null, 'disputed');
                return;
            }
            if (mine && !opp) {
                if (mine.reason === 'timeout' || mine.reason === 'disconnect' || mine.reason === 'illegal-move' || mine.reason === 'illegal-team') this._finish(mine.winner, mine.reason); // the other player is gone; their loss is counted when they come back
                else if (!this._lateTimer) this._lateTimer = setTimeout(() => { this._lateTimer = null; if (!this.finished && !this.reports[this.oppUid]) this._finish(mine.winner, 'normal', true); }, CONST.REPORT_GRACE); // they closed the tab right at the end
            }
        }
        /** The other player reported first and I have not: decide whether to agree. */
        async _answerClaim(opp) {
            const b = this.session.battle;
            if (b.ended) return; // my own report follows from _onEnded
            if (opp.reason === 'normal') return; // their engine finished first: my own is about to finish the same battle
            const iOweAMove = b.pending && b.pending.sides.includes(this.side) && b.pending.got[this.side] === undefined && !(this.mine[this.round] && this.mine[this.round].committed);
            if (opp.reason === 'resign' && opp.winner === this.side) { await this._report(this.side, 'opponent-resigned'); return; }
            if ((opp.reason === 'timeout' || opp.reason === 'disconnect') && opp.winner === 1 - this.side && iOweAMove) { await this._report(opp.winner, 'timeout-loss'); return; }
            // anything else (a claim I can see is false, an accusation of cheating, an unexpected reason) is disputed: no rating changes for either player
            await this._report(this.side, 'dispute');
        }
        _finish(winner, reason, unconfirmed) {
            if (this.finished) return;
            const youWon = winner === this.side; const tie = winner === -1; const disputed = winner === null;
            this.finished = { winner, reason, win: youWon, tie, disputed, unconfirmed: !!unconfirmed, score: disputed ? null : tie ? 0.5 : youWon ? 1 : 0 };
            this.db.ref('users/' + this.uid + '/active').remove().catch(() => {});
            this.emit('result', this.finished);
        }
        /** Give up. Counts as a loss in ranked. */
        async resign() { if (this.finished) return; await this._report(1 - this.side, 'resign'); }
        _cheat(msg) { this.emit('cheat', new Error(msg)); this._enqueue(async () => { if (!this._reported) await this._report(this.side, 'illegal-move'); }); }
        async illegalTeamClaim() { await this._report(this.side, 'illegal-team'); }

        /** Applies the Elo change for a finished ranked match (once). Resolves with the summary, or null if nothing to count. */
        async settle(extra) {
            if (this.meta && this.meta.server) return null; // the server rates these matches; clients never write ratings
            if (this._settled || !this.finished || this.finished.score === null || !this.ranked) return null;
            this._settled = true;
            const uid = this.uid; const oppRating = this.ratings[1 - this.side];
            const lref = this.db.ref('ladder/pvp/' + uid);
            const cur = val(await lref.once('value'));
            const base = cur && Number.isFinite(cur.rating) ? cur : null;
            if (val(await this.db.ref('applied/' + uid + '/' + this.mid).once('value'))) return { already: true };
            const res = Elo.applyResult(base || Elo.newRecord(), oppRating, this.finished.score);
            const rec = Object.assign({}, res.record, { name: (extra && extra.name) || this.names[this.side], last: this.mid, updated: this.serverTs });
            const up = {}; up['ladder/pvp/' + uid] = rec; up['applied/' + uid + '/' + this.mid] = true;
            await this.db.ref().update(up);
            return Object.assign({ kind: 'pvp', oppRating, score: this.finished.score, tier: Elo.tierOf(res.after), tierBefore: Elo.tierOf(res.before), oppName: this.oppName }, res);
        }

        // ----- clocks
        limitSeconds() { return this.limitOverride != null ? this.limitOverride : limitFor(this._lastPending); }
        _onTick() {
            if (this.disposed || this.finished || !this.session) return;
            const b = this.session.battle; if (b.ended || !b.pending) return;
            this._syncRound();
            const p = b.pending; const elapsed = (this.now() - this.roundStart) / 1000; const lim = this.limitSeconds();
            const iNeed = p.sides.includes(this.side) && p.got[this.side] === undefined;
            const oppNeed = p.sides.includes(1 - this.side) && p.got[1 - this.side] === undefined && !((this.c[this.round] || {})[this.oppUid]);
            const info = { round: this.round, elapsed, limit: lim, mine: iNeed ? Math.max(0, Math.ceil(lim - elapsed)) : null, opp: oppNeed ? Math.max(0, Math.ceil(lim + CONST.OPP_GRACE - elapsed)) : null, oppOnline: this.oppOnline,
                selfOnline: this.selfOnline, oppClock: oppNeed ? Math.max(0, Math.ceil(lim - elapsed)) : null,
                rejoin: !this.oppOnline && this.oppOfflineSince ? Math.max(0, Math.ceil(CONST.DISCONNECT_SECONDS - (this.now() - this.oppOfflineSince) / 1000)) : null };
            this.emit('tick', info);
            if (iNeed && elapsed >= lim && !this._autoDone[this.round]) { this._autoDone[this.round] = true; this.emit('my-timeout', { round: this.round }); }
            if (!this.selfOnline) return; // I am the one offline: never claim a win against the other player
            const oppOwes = p.sides.includes(1 - this.side) && p.got[1 - this.side] === undefined; // a move or its reveal
            if (!this.oppOnline && this.oppOfflineSince) { // the rejoin window replaces every other claim while they are away
                if (oppOwes && (this.now() - this.oppOfflineSince) / 1000 >= CONST.DISCONNECT_SECONDS + CONST.DISCONNECT_MARGIN && !this._reported) this._enqueue(() => this._report(this.side, 'disconnect'));
                return;
            }
            if (oppNeed && elapsed >= lim + CONST.OPP_GRACE && !this.finished && !this._reported) { this._enqueue(() => this._report(this.side, 'timeout')); return; }
            // both committed but the other player never reveals: they cannot gain anything by waiting, so treat it as a stall
            const cs = this.c[this.round] || {}; const allCommitted = p.sides.every((sd) => cs[this._uidOf(sd)] && cs[this._uidOf(sd)].h);
            if (allCommitted && p.got[1 - this.side] === undefined && p.sides.includes(1 - this.side)) {
                if (!this._allInAt || this._allInAt.round !== this.round) this._allInAt = { round: this.round, t: this.now() };
                if ((this.now() - this._allInAt.t) / 1000 >= CONST.REVEAL_WAIT && !this._reported) { this._enqueue(() => this._report(this.side, 'timeout')); return; }
            }
        }

        // ----- persistence of my own pending choices (so a reload can still reveal)
        _storeKey() { return 'pcg_online_mine_' + this.mid + '_' + this.uid; }
        _saveMine() { try { if (this.storage) this.storage.setItem(this._storeKey(), JSON.stringify(this.mine)); } catch (e) { /* ignore */ } }
        _loadMine() { try { const raw = this.storage && this.storage.getItem(this._storeKey()); const d = raw ? JSON.parse(raw) : null; if (d && typeof d === 'object') this.mine = d; } catch (e) { this.mine = {}; } }

        dispose() {
            this.disposed = true; if (this._lateTimer) { clearTimeout(this._lateTimer); this._lateTimer = null; } if (this._tick) { clearInterval(this._tick); this._tick = null; }
            this._unsubs.splice(0).forEach((f) => { try { f(); } catch (e) { /* ignore */ } });
            try { this.ref('presence/' + this.uid).set({ on: false, t: this.serverTs }).catch(() => {}); } catch (e) { /* ignore */ }
        }
        /** Forget stored data of a finished match. */
        forget() { try { if (this.storage) this.storage.removeItem(this._storeKey()); } catch (e) { /* ignore */ } }
    }

    return { Lobby, Match, CONST, limitFor, rankWindow, util: { sha256Hex, randomHex, randomInt, roomCode, normCode, hashInput } };
});
