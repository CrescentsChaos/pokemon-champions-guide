/**
 * Read side of the ranked ladder for the browser. It never writes ratings: the server does.
 * window.PCGRanked.live() -> Promise<bool>; .create(db) -> data access.
 */
(function (root) {
    'use strict';
    var livePromise = null;
    function val(s) { return s.val(); }
    function rows(snap) { var out = []; snap.forEach(function (c) { var v = c.val(); if (v) { v.id = c.key; out.push(v); } }); return out; }

    function create(db) {
        var get = function (p) { return db.ref(p).once('value').then(val); };
        var opt = function (p) { return get(p).catch(function () { return null; }); };
        var top = function (path, n) {
            return db.ref(path).orderByChild('rp').limitToLast(n).once('value').then(function (s) {
                return rows(s).sort(function (a, b) { return b.rp - a.rp || b.peak - a.peak; });
            });
        };
        return {
            season: function () { return opt('ranked/config/season'); },
            /** Everything about one player in one format. history/notices are only readable for yourself. */
            player: function (format, uid, own) {
                return Promise.all([
                    own ? opt('ranked/players/' + format + '/' + uid) : opt('ranked/boards/' + format + '/' + uid),
                    opt('ranked/position/' + format + '/' + uid),
                    own ? db.ref('ranked/history/' + format + '/' + uid).orderByChild('ts').limitToLast(100).once('value').then(function (s) { return rows(s).sort(function (a, b) { return a.ts - b.ts; }); }) : Promise.resolve([]),
                    opt('ranked/seasonArchive/' + uid)
                ]).then(function (x) {
                    var p = x[0]; if (p && !own) { p.placed = true; p.peakRp = p.peak; }
                    return { player: p, position: x[1], history: x[2], archive: x[3] || {} };
                });
            },
            notices: function (uid) { return db.ref('ranked/notices/' + uid).limitToLast(20).once('value').then(function (s) { return rows(s).sort(function (a, b) { return b.ts - a.ts; }); }, function () { return []; }); },
            leaderboard: function (format, o) {
                o = o || {};
                var path = o.season ? 'ranked/seasonBoards/' + o.season + '/' + format : 'ranked/boards/' + format;
                if (o.region) return db.ref(path).orderByChild('region').equalTo(o.region).once('value').then(function (s) { return rows(s).sort(function (a, b) { return b.rp - a.rp || b.peak - a.peak; }).slice(0, 100); });
                if (o.legend) return db.ref(path).orderByChild('rp').startAt(2000).once('value').then(function (s) { return rows(s).sort(function (a, b) { return b.rp - a.rp || b.peak - a.peak; }).slice(0, 100); });
                return top(path, o.n || 100);
            },
            /** The server's verdict for a match; calls back once it exists. Returns an unsubscribe function. */
            watchResult: function (mid, cb) {
                var ref = db.ref('ranked/results/' + mid);
                var fn = function (s) { var v = s.val(); if (v) { ref.off('value', fn); cb(v); } };
                ref.on('value', fn);
                return function () { ref.off('value', fn); };
            }
        };
    }
    function api() { return root.PCGAccount.handle().then(function (h) { return create(h.db); }); }
    /** Is the server-run ladder switched on? False (old behaviour) without Firebase or before `node server/admin.js enable`. */
    function live() {
        var A = root.PCGAccount;
        var UI = root.PCGAccountUI;
        // the account core may still be loading: wait for it before deciding whether accounts exist
        if (!A && UI && UI.core) return UI.core().then(function () { return root.PCGAccount ? live() : false; }, function () { return false; });
        if (!A || !A.configured()) return Promise.resolve(false);
        if (!livePromise) livePromise = A.handle().then(function (h) { return h.db.ref('ranked/config/live').once('value'); }).then(function (s) { return s.val() === true; }, function () { livePromise = null; return false; });
        return livePromise;
    }
    root.PCGRanked = { create: create, api: api, live: live };
})(window);
