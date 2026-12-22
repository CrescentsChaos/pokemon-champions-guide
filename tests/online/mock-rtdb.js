'use strict';
/**
 * In-memory stand-in for the subset of the Firebase Realtime Database (compat) API that js/online/net.js uses.
 * It mimics the behaviours that matter for correctness:
 *   - null/undefined deletes, server timestamps ({'.sv':'timestamp'}), multi-path update()
 *   - 'value' listeners fire asynchronously, first with the current value, then on every change below the path
 *   - objects with dense integer keys read back as arrays (as the real database does)
 *   - onDisconnect actions, '.info/connected'
 *   - a rules function per client (write-once commits/reveals, owner-only writes) so the tests also check that the client
 *     never does anything the real rules would reject.
 */
const SV = { '.sv': 'timestamp' };

function clone(v) { return v === undefined ? undefined : JSON.parse(JSON.stringify(v)); }
function split(path) { return String(path || '').split('/').filter(Boolean); }

function toReadable(v) {
    if (v === null || typeof v !== 'object') return v;
    if (Array.isArray(v)) return v.map(toReadable);
    const keys = Object.keys(v); const out = {};
    keys.forEach((k) => { out[k] = toReadable(v[k]); });
    const nums = keys.every((k) => /^\d+$/.test(k));
    if (nums && keys.length) {
        const max = Math.max(...keys.map(Number));
        if (max < 2 * keys.length) { const arr = []; for (let i = 0; i <= max; i++) arr.push(out[i] === undefined ? null : out[i]); return arr; }
    }
    return out;
}

class MockServer {
    constructor(opts) {
        opts = opts || {};
        this.root = {}; this.listeners = []; this.latency = opts.latency || 0; this.clock = opts.clock || (() => Date.now()); this.pushN = 0;
        this.disconnectActions = new Map(); this.log = []; this.denied = [];
        this.rules = opts.rules === undefined ? MockServer.defaultRules : opts.rules;
    }
    client(uid) { return new MockDb(this, uid); }
    get(parts) { let n = this.root; for (const p of parts) { if (n === null || typeof n !== 'object' || !(p in n)) return undefined; n = n[p]; } return n; }
    _resolve(v) {
        if (v && typeof v === 'object') {
            if (v['.sv'] === 'timestamp') return this.clock();
            const o = Array.isArray(v) ? [] : {};
            Object.keys(v).forEach((k) => { const r = this._resolve(v[k]); if (r !== null && r !== undefined) o[k] = r; });
            return o;
        }
        return v;
    }
    _setAt(parts, value) {
        value = this._resolve(value);
        if (!parts.length) { this.root = value && typeof value === 'object' ? value : {}; return; }
        let n = this.root;
        for (let i = 0; i < parts.length - 1; i++) { if (typeof n[parts[i]] !== 'object' || n[parts[i]] === null) n[parts[i]] = {}; n = n[parts[i]]; }
        const last = parts[parts.length - 1];
        if (value === null || value === undefined) delete n[last]; else n[last] = value;
        // prune empty parents
        for (let d = parts.length - 1; d > 0; d--) { const par = this.get(parts.slice(0, d)); if (par && typeof par === 'object' && !Object.keys(par).length) this._setAt(parts.slice(0, d), null); else break; }
    }
    write(uid, writes) {
        // writes: [[pathParts, value]] applied atomically after every one passes the rules
        if (this.rules) for (const [parts, value] of writes) {
            const why = this.rules(uid, parts, clone(this.get(parts)), value, this);
            if (why) { const err = new Error('PERMISSION_DENIED: ' + why + ' at /' + parts.join('/')); err.code = 'PERMISSION_DENIED'; this.denied.push(err.message); throw err; }
        }
        writes.forEach(([parts, value]) => { this._setAt(parts, value === undefined ? null : clone(value)); this.log.push(['write', uid, parts.join('/')]); });
        this._notify(writes.map((w) => w[0]));
    }
    _notify(changed) {
        this.listeners.slice().forEach((l) => {
            const rel = changed.some((c) => { const n = Math.min(c.length, l.parts.length); for (let i = 0; i < n; i++) if (c[i] !== l.parts[i]) return false; return true; });
            if (rel) this._fire(l, false);
        });
    }
    _fire(l, force) {
        const cur = clone(this.get(l.parts)); const key = JSON.stringify(cur === undefined ? null : cur);
        if (!force && key === l.last) return;
        l.last = key;
        const deliver = () => { if (l.dead) return; l.cb(snapshot(l.parts, cur === undefined ? null : cur)); };
        if (this.latency) setTimeout(deliver, this.latency); else setImmediate(deliver);
    }
    disconnect(uid) {
        const acts = this.disconnectActions.get(uid) || []; this.disconnectActions.delete(uid);
        acts.forEach((a) => { try { this.write(uid, [[a.parts, a.value]]); } catch (e) { /* denied */ } });
        this.listeners = this.listeners.filter((l) => l.uid !== uid);
    }
}

function snapshot(parts, v) {
    const readable = toReadable(v);
    return { key: parts[parts.length - 1] || null, val: () => clone(readable), exists: () => v !== null && v !== undefined, forEach: (fn) => { Object.keys(v || {}).forEach((k) => fn(snapshot(parts.concat(k), v[k]))); } };
}

class MockDb {
    constructor(server, uid) { this.server = server; this.uid = uid; }
    ref(path) { return new MockRef(this, split(path)); }
}
class MockRef {
    constructor(db, parts) { this.db = db; this.parts = parts; this.key = parts[parts.length - 1] || null; }
    child(p) { return new MockRef(this.db, this.parts.concat(split(p))); }
    _await(fn) { const s = this.db.server; return new Promise((res, rej) => { const run = () => { try { res(fn()); } catch (e) { rej(e); } }; if (s.latency) setTimeout(run, s.latency); else setImmediate(run); }); }
    set(v) { return this._await(() => { this.db.server.write(this.db.uid, [[this.parts, v]]); }); }
    remove() { return this.set(null); }
    update(obj) { return this._await(() => { this.db.server.write(this.db.uid, Object.keys(obj).map((k) => [this.parts.concat(split(k)), obj[k]])); }); }
    push() { const id = '-M' + String(++this.db.server.pushN).padStart(6, '0') + Math.random().toString(36).slice(2, 6); const r = this.child(id); r.key = id; return r; }
    once() { return this._await(() => { const v = this._read(); return snapshot(this.parts, v); }); }
    _read() {
        const p = this.parts.join('/');
        if (p === '.info/connected') return true;
        if (p === '.info/serverTimeOffset') return 0;
        const v = this.db.server.get(this.parts); return v === undefined ? null : clone(v);
    }
    on(event, cb) {
        if (event !== 'value') throw new Error('mock supports value only');
        const l = { parts: this.parts, cb, uid: this.db.uid, last: undefined, dead: false, ref: this };
        this.db.server.listeners.push(l);
        const p = this.parts.join('/');
        if (p.startsWith('.info')) { setImmediate(() => { if (!l.dead) cb(snapshot(this.parts, this._read())); }); return cb; }
        this.db.server._fire(l, true);
        return cb;
    }
    off(event, cb) { const s = this.db.server; s.listeners = s.listeners.filter((l) => { const hit = l.cb === cb && l.parts.join('/') === this.parts.join('/') && l.uid === this.db.uid; if (hit) l.dead = true; return !hit; }); }
    onDisconnect() {
        const s = this.db.server; const uid = this.db.uid; const parts = this.parts;
        const add = (value) => { const a = s.disconnectActions.get(uid) || []; a.push({ parts, value }); s.disconnectActions.set(uid, a); return Promise.resolve(); };
        return { set: (v) => add(v), remove: () => add(null) };
    }
}

/** A deliberately strict version of database.rules.json, written as code, for the tests. Returns a reason string to deny. */
MockServer.defaultRules = function (uid, parts, old, value, server) {
    const [a, b, c, d] = parts;
    const exists = old !== undefined && old !== null;
    if (a === 'matches' && parts.length >= 2) {
        const mid = b; const m = server.get(['matches', mid]);
        if (parts.length === 2) {
            if (exists) return 'match already exists';
            if (!value || !value.players || (value.players[0] !== uid && value.players[1] !== uid)) return 'creator must be a player';
            return null;
        }
        const players = m && m.players; if (!players || (players[0] !== uid && players[1] !== uid)) return 'not a player';
        if (c === 'c' || c === 'r') { // c/<round>/<uid>
            if (parts.length >= 5 && parts[4] !== uid) return 'not your commit/reveal';
            if (parts.length >= 5 && exists) return 'write-once';
            if (c === 'r' && parts.length >= 5) { const cm = server.get(['matches', mid, 'c', d, uid]); if (!cm) return 'reveal before commit'; }
            return null;
        }
        if (c === 'teams') { if (parts[3] !== uid) return 'not your team'; if (exists) return 'write-once'; return null; }
        if (c === 'reports') { if (parts[3] !== uid) return 'not your report'; if (exists) return 'write-once'; return null; }
        if (c === 'presence') { if (parts[3] !== uid) return 'not your presence'; return null; }
        if (c === 'joined') { if (parts[3] !== uid) return 'not your join'; return null; }
        if (c === 'status') return null;
        return 'unknown match field ' + c;
    }
    if (a === 'queue') return c === uid ? null : 'queue entries are owner-only';
    if (a === 'invites') {
        if (value === null) return b === uid ? null : 'only the owner clears an invite';
        const m = server.get(['matches', value]); if (!m) return 'invite needs an existing match';
        const ok = (m.players[0] === uid && m.players[1] === b) || (m.players[1] === uid && m.players[0] === b);
        return ok ? null : 'invite must come from the other player of that match';
    }
    if (a === 'users') return b === uid ? null : 'users/<uid> is owner-only';
    if (a === 'rooms') {
        if (parts.length === 2) { if (value === null) return exists && old.host === uid ? null : 'only the host closes a room'; if (exists) return 'room exists'; return value.host === uid ? null : 'host must be you'; }
        if (c === 'guest') { const room = server.get(['rooms', b]); if (!room) return 'no room'; if (value === null) return null; return value.uid === uid && !room.guest ? null : 'room is full'; }
        return 'room fields are fixed';
    }
    if (a === 'ladder') {
        if (b !== 'pvp' && b !== 'ai') return 'unknown ladder';
        if (c !== uid) return 'ladder entries are owner-only';
        if (b === 'ai') return null;
        const last = value && value.last; const m = last && server.get(['matches', last]);
        if (!m || m.mode !== 'ranked') return 'needs a ranked match';
        const mine = m.reports && m.reports[uid]; if (!mine) return 'needs your own report';
        const oppUid = m.players[0] === uid ? m.players[1] : m.players[0]; const opp = m.reports && m.reports[oppUid];
        if (opp && opp.winner !== mine.winner) return 'reports disagree';
        if (server.get(['applied', uid, last])) return 'already applied';
        if (exists && Math.abs(value.rating - old.rating) > 40) return 'rating step too large';
        if (!exists && (value.rating < 1150 || value.rating > 1250)) return 'bad first rating';
        return null;
    }
    if (a === 'ranked') return b === 'queue' && parts[3] === uid ? null : 'ranked data is server-only';
    if (a === 'applied') return b === uid ? null : 'applied/<uid> is owner-only';
    if (a === 'profiles') return b === uid ? null : 'profiles are owner-only';
    return 'no rule for /' + parts.join('/');
};

module.exports = { MockServer, SV };
