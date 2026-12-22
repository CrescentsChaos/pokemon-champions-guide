/**
 * Connects the signed-in account to the profile data layer. Browser only (window.PCGProfileRuntime).
 *   PCGProfileRuntime.get()  ->  Promise<{ uid, user, store, social, tour, trainer } | null>   (null for visitors and guests)
 * Loads nothing until someone who is signed in actually needs it, so pages stay light for everyone else.
 */
(function (root) {
    'use strict';
    var cache = null, subscribed = false;

    function member() { try { return root.localStorage.getItem('pcg_acct_hint') === '1'; } catch (e) { return false; } }
    function build(h, user) {
        var o = { db: h.db, uid: user.uid, name: user.name, serverTs: h.serverTs, analysis: root.PCGAnalysis };
        var rt = { uid: user.uid, user: user, store: root.PCGProfileStore.create(o), social: root.PCGSocial.create(o), tour: root.PCGTournaments.create(o), trainer: null, error: null };
        rt.ready = rt.store.ensureTrainer().then(function (t) {
            rt.trainer = t;
            if (t && t.vis) rt.social.goOnline(t.vis.online).catch(function () { /* presence is optional */ });
            return flush(rt);
        }).catch(function (e) { rt.error = e; console.warn('[profile]', e); });
        return rt;
    }
    function get() {
        var A = root.PCGAccount;
        if (!A || !A.configured() || !member()) return Promise.resolve(null);
        return A.init().then(function () {
            var st = A.state(); if (st.status !== 'in' || st.user.anonymous) return null;
            if (!subscribed) { subscribed = true; A.onChange(function (s) { if (!s.user || (cache && cache.uid !== s.user.uid)) cache = null; else if (cache && s.user) { cache.rt.store.setName(s.user.name); cache.rt.social.setName(s.user.name); cache.rt.tour.setName(s.user.name); } }); }
            if (cache && cache.uid === st.user.uid) return cache.p;
            var p = A.handle().then(function (h) { var rt = build(h, st.user); return rt.ready.then(function () { return rt; }); });
            cache = { uid: st.user.uid, p: p }; return p;
        }).catch(function (e) { console.warn('[profile]', e); return null; });
    }

    // ---- results that could not be saved (offline, rules not published yet) wait here and are retried on the next visit
    var KEY = 'pcg_profile_outbox', MAX_ITEMS = 12, MAX_BYTES = 600000;
    function readBox() { try { return JSON.parse(root.localStorage.getItem(KEY) || '[]'); } catch (e) { return []; } }
    function writeBox(list) { try { while (list.length > MAX_ITEMS || JSON.stringify(list).length > MAX_BYTES) list.shift(); root.localStorage.setItem(KEY, JSON.stringify(list)); } catch (e) { /* storage full or blocked */ } }
    function queue(uid, id, rec, replay) { var l = readBox().filter(function (x) { return x.id !== id; }); l.push({ uid: uid, id: id, rec: rec, replay: replay || null }); writeBox(l); }
    function flush(rt) {
        var l = readBox().filter(function (x) { return x.uid === rt.uid; }); if (!l.length) return Promise.resolve();
        return l.reduce(function (p, x) {
            return p.then(function () { return rt.store.recordBattle(x.id, x.rec, x.replay).then(function () { writeBox(readBox().filter(function (y) { return !(y.uid === x.uid && y.id === x.id); })); }, function () { /* keep for next time */ }); });
        }, Promise.resolve());
    }
    root.PCGProfileRuntime = { get: get, queue: queue, flush: flush };
})(window);
