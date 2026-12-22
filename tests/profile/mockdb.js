'use strict';
/**
 * In-memory Realtime Database for the profile tests. State, listeners and onDisconnect come from tests/online/mock-rtdb.js; this file adds
 * what the profile code needs on top: queries (orderByChild/startAt/endAt/equalTo/limitToFirst/limitToLast), push keys, numChildren,
 * and, most importantly, the REAL database.rules.json evaluated for every read and write (tests/profile/rules-eval.js).
 */
const { MockServer } = require('../online/mock-rtdb.js');
const Rules = require('./rules-eval.js');
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const split = (p) => String(p || '').split('/').filter(Boolean);

class RulesServer extends MockServer {
    constructor(opts) { super(Object.assign({ rules: null }, opts || {})); this.providers = {}; this.deniedReads = []; this.enforce = true; this.now = (opts && opts.start) || 1760000000000; this.clock = () => this.now; }
    advance(ms) { this.now += ms; }
    /** Like the real database: server timestamps resolve, nulls vanish, and empty arrays/objects are not stored. */
    _resolve(v) {
        if (v && typeof v === 'object') {
            if (v['.sv'] === 'timestamp') return this.clock();
            const o = Array.isArray(v) ? [] : {}; let any = false;
            Object.keys(v).forEach((k) => { const r = this._resolve(v[k]); if (r !== null && r !== undefined) { o[k] = r; any = true; } });
            return any ? o : null;
        }
        return v;
    }
    auth(uid) { return uid ? { uid, token: { firebase: { sign_in_provider: this.providers[uid] || 'google.com' } } } : null; }
    write(uid, writes) {
        if (this.enforce) {
            const why = Rules.checkWrite(this.root, writes.map(([p, v]) => [p, v === undefined || v === null ? null : this._resolve(v)]), this.auth(uid), this.clock());
            if (why) { const err = new Error('PERMISSION_DENIED: ' + why); err.code = 'PERMISSION_DENIED'; this.denied.push(err.message); throw err; }
        }
        return super.write(uid, writes);
    }
    checkRead(uid, parts) { if (!this.enforce) return; const why = Rules.checkRead(this.root, parts, this.auth(uid), this.clock()); if (why) { const err = new Error('PERMISSION_DENIED: ' + why); err.code = 'PERMISSION_DENIED'; this.deniedReads.push(err.message); throw err; } }
    client(uid) { return new QDb(this, uid); }
}
function rank(v) { if (v === null || v === undefined) return 0; if (v === false) return 1; if (v === true) return 2; if (typeof v === 'number') return 3; if (typeof v === 'string') return 4; return 5; }
function cmp(a, b) { const ra = rank(a), rb = rank(b); if (ra !== rb) return ra - rb; if (ra === 3 || ra === 4) return a < b ? -1 : a > b ? 1 : 0; return 0; }
function mkSnap(key, v) {
    const val = v === undefined ? null : v;
    const s = { key, val: () => clone(val), exists: () => val !== null, numChildren: () => (val && typeof val === 'object' ? Object.keys(val).length : 0),
        child: (p) => { let n = val; for (const x of split(p)) { n = n && typeof n === 'object' ? n[x] : undefined; } return mkSnap(split(p).pop(), n); },
        forEach: (fn) => { const order = s._order || Object.keys(val || {}); for (const k of order) { if (fn(mkSnap(k, val[k])) === true) break; } return false; } };
    return s;
}
class QDb { constructor(server, uid) { this.server = server; this.uid = uid; this.inner = MockServer.prototype.client.call(server, uid); } ref(p) { return new QRef(this, split(p), null); } }
class QRef {
    constructor(db, parts, query) { this.db = db; this.parts = parts; this.q = query; this.key = parts[parts.length - 1] || null; this.inner = db.inner.ref(parts.join('/')); }
    child(p) { return new QRef(this.db, this.parts.concat(split(p)), null); }
    get parent() { return new QRef(this.db, this.parts.slice(0, -1), null); }
    set(v) { return this.inner.set(v); } remove() { return this.inner.remove(); } update(o) { return this.inner.update(o); }
    push() { const r = this.inner.push(); return new QRef(this.db, this.parts.concat(r.key), null); }
    onDisconnect() { return this.inner.onDisconnect(); }
    _q(patch) { return new QRef(this.db, this.parts, Object.assign({}, this.q || {}, patch)); }
    orderByChild(c) { return this._q({ by: c }); } orderByKey() { return this._q({ by: '$key' }); } startAt(v) { return this._q({ start: v }); } endAt(v) { return this._q({ end: v }); }
    equalTo(v) { return this._q({ eq: v }); } limitToFirst(n) { return this._q({ first: n }); } limitToLast(n) { return this._q({ last: n }); }
    once(ev) {
        return this.inner._await(() => {
            this.db.server.checkRead(this.db.uid, this.parts);
            const v = this.inner._read(); if (!this.q) return mkSnap(this.key, v);
            return this._applyQuery(v);
        }).then((x) => x);
    }
    _applyQuery(v) {
        const q = this.q; let keys = v && typeof v === 'object' ? Object.keys(v) : [];
        const sortVal = (k) => (q.by === '$key' ? k : (q.by ? (function () { let n = v[k]; for (const x of split(q.by)) n = n && typeof n === 'object' ? n[x] : undefined; return n === undefined ? null : n; })() : null));
        if (q.by) keys.sort((a, b) => cmp(sortVal(a), sortVal(b)) || (a < b ? -1 : a > b ? 1 : 0));
        if (q.eq !== undefined) keys = keys.filter((k) => cmp(sortVal(k), q.eq) === 0 && rank(sortVal(k)) === rank(q.eq));
        if (q.start !== undefined) keys = keys.filter((k) => rank(sortVal(k)) === rank(q.start) && cmp(sortVal(k), q.start) >= 0);
        if (q.end !== undefined) keys = keys.filter((k) => rank(sortVal(k)) === rank(q.end) && cmp(sortVal(k), q.end) <= 0);
        if (q.first) keys = keys.slice(0, q.first); if (q.last) keys = keys.slice(Math.max(0, keys.length - q.last));
        const sub = {}; keys.forEach((k) => { sub[k] = v[k]; });
        const s = mkSnap(this.key, keys.length ? sub : null); s._order = keys; return s;
    }
    on(ev, cb) {
        try { this.db.server.checkRead(this.db.uid, this.parts); } catch (e) { setImmediate(() => cb && cb.onError && cb.onError(e)); return cb; }
        if (!this.q) { const wrap = (snap) => { const s = mkSnap(snap.key, snap.val()); cb(s); }; cb.__w = wrap; this.inner.on('value', wrap); return cb; }
        const run = () => this.once().then((s) => cb(s)); this.inner.on('value', () => run()); return cb;
    }
    off(ev, cb) { if (cb && cb.__w) this.inner.off('value', cb.__w); }
}
module.exports = { RulesServer, QDb };
