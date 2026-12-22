'use strict';
/** firebase-admin Realtime Database adapter. Admin access bypasses security rules, so only server code may use it. */
function createAdminStore(db) {
    return {
        async get(p) { return (await db.ref(p).once('value')).val(); },
        async update(up) { await db.ref().update(up); },
        async transaction(p, fn) { const r = await db.ref(p).transaction(fn, undefined, false); return { committed: r.committed, value: r.snapshot.val() }; }
    };
}
module.exports = { createAdminStore };
