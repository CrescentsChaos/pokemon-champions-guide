/**
 * Social layer: friends, followers, rivals, presence, direct challenges, live matches (spectating). UMD (window.PCGSocial).
 *   var social = PCGSocial.create({ db, uid, name, serverTs, now });
 * All writes follow database.rules.json: a friendship is created by the receiver of a request, in one update that writes both lists and removes the request.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.PCGSocial = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const CHALLENGE_TTL = 15 * 60 * 1000, LIVE_TTL = 60 * 60 * 1000;
    function create(o) {
        const db = o.db, uid = o.uid, TS = o.serverTs, now = o.now || (() => Date.now()); let name = o.name || 'Trainer';
        const ref = (p) => db.ref(p); const get = (p) => ref(p).once('value').then((s) => s.val());
        const keys = (v) => Object.keys(v || {});
        const s = { setName: (n) => { name = n; } };

        // ---- friends
        s.friends = async (u) => keys(await get('friends/' + (u || uid)));
        s.isFriend = async (u) => (await get('friends/' + uid + '/' + u)) === true;
        s.incomingRequests = async function () { const v = await get('requests/' + uid); return keys(v).map((k) => ({ uid: k, name: v[k].name, ts: v[k].ts })).sort((a, b) => b.ts - a.ts); };
        s.hasRequestTo = async (u) => !!(await get('requests/' + u + '/' + uid));
        s.sendRequest = async function (to) {
            if (!to || to === uid) throw new Error('You cannot add yourself.');
            if (await s.isFriend(to)) throw new Error('You are already friends.');
            if (await get('requests/' + uid + '/' + to)) return s.accept(to);              // they already asked me: just accept
            await ref('requests/' + to + '/' + uid).set({ name, ts: TS }); return 'sent';
        };
        s.accept = async function (from) { await ref().update({ ['friends/' + uid + '/' + from]: true, ['friends/' + from + '/' + uid]: true, ['requests/' + uid + '/' + from]: null }); return 'friends'; };
        s.decline = (from) => ref('requests/' + uid + '/' + from).remove();
        s.cancelRequest = (to) => ref('requests/' + to + '/' + uid).remove();
        s.removeFriend = (f) => ref().update({ ['friends/' + uid + '/' + f]: null, ['friends/' + f + '/' + uid]: null });

        // ---- followers
        s.follow = (t) => ref().update({ ['following/' + uid + '/' + t]: true, ['followers/' + t + '/' + uid]: true });
        s.unfollow = (t) => ref().update({ ['following/' + uid + '/' + t]: null, ['followers/' + t + '/' + uid]: null });
        s.following = async (u) => keys(await get('following/' + (u || uid)));
        s.followers = async (u) => keys(await get('followers/' + (u || uid)));
        s.isFollowing = async (t) => (await get('following/' + uid + '/' + t)) === true;

        // ---- rivals (private list; the head-to-head numbers come from your own battle records)
        s.rivals = async function () { const v = await get('rivals/' + uid); return keys(v).map((k) => ({ uid: k, name: v[k].name, ts: v[k].ts })); };
        s.addRival = (u, nm) => ref('rivals/' + uid + '/' + u).set({ name: String(nm || 'Rival').slice(0, 20), ts: TS });
        s.removeRival = (u) => ref('rivals/' + uid + '/' + u).remove();

        // ---- presence
        let presenceRef = null;
        s.goOnline = async function (visibility) {
            if (visibility === 'private') { await s.goOffline(); return false; }
            presenceRef = ref('presence/' + uid); await presenceRef.onDisconnect().set({ on: false, t: TS }); await presenceRef.set({ on: true, t: TS }); return true;
        };
        s.goOffline = async function () { if (presenceRef || true) { try { await ref('presence/' + uid).set({ on: false, t: TS }); } catch (e) { /* ignore */ } } };
        /** Calls back with [{uid, on, t}] whenever any listed friend changes. Friends who hide their status simply never appear online. */
        s.watchPresence = function (uids, cb) {
            const state = {}; const offs = [];
            uids.forEach((u) => {
                const r = ref('presence/' + u); const fn = (snap) => { const v = snap.val(); state[u] = v && v.on ? { uid: u, on: true, t: v.t } : { uid: u, on: false, t: v ? v.t : 0 }; cb(Object.keys(state).map((k) => state[k])); };
                const onErr = () => { state[u] = { uid: u, on: false, t: 0 }; };
                fn.onError = onErr; r.on('value', fn); offs.push(() => r.off('value', fn));
            });
            return () => offs.forEach((f) => f());
        };

        // ---- direct challenges (a private room code delivered to a friend)
        s.sendChallenge = function (to, code, note, tera) {
            const v = { name, code: String(code).toUpperCase(), ts: TS }; if (note) v.note = String(note).slice(0, 80); if (tera) v.tera = true;
            return ref('challenges/' + to + '/' + uid).set(v);
        };
        s.cancelChallenge = (to) => ref('challenges/' + to + '/' + uid).remove();
        s.declineChallenge = (from) => ref('challenges/' + uid + '/' + from).remove();
        s.challenges = async function () {
            const v = await get('challenges/' + uid); const t = now();
            return keys(v).map((k) => Object.assign({ from: k }, v[k])).filter((c) => t - c.ts < CHALLENGE_TTL).sort((a, b) => b.ts - a.ts);
        };
        s.watchChallenges = function (cb) {
            const r = ref('challenges/' + uid); const fn = (snap) => { const v = snap.val(); const t = now(); cb(keys(v).map((k) => Object.assign({ from: k }, v[k])).filter((c) => t - c.ts < CHALLENGE_TTL)); };
            r.on('value', fn); return () => r.off('value', fn);
        };

        // ---- live matches
        s.publishLive = (mid, m) => ref('live/' + mid).set({ mode: m.mode, n0: m.n0, n1: m.n1, r0: m.r0 || 0, r1: m.r1 || 0, ts: TS, p0: m.p0, p1: m.p1 });
        s.setSpectate = (mid, on) => ref('spectate/' + mid + '/' + uid).set(on ? true : null);
        s.endLive = (mid) => ref().update({ ['live/' + mid]: null, ['spectate/' + mid + '/' + uid]: null });
        s.listLive = async function () {
            const snap = await ref('live').orderByChild('ts').limitToLast(30).once('value'); const out = []; const t = now();
            snap.forEach((c) => { const v = c.val(); if (v && t - v.ts < LIVE_TTL) out.push(Object.assign({ mid: c.key }, v)); });
            return out.sort((a, b) => b.ts - a.ts);
        };
        return s;
    }
    return { create, CHALLENGE_TTL, LIVE_TTL };
});
