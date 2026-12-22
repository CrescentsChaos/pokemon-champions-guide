/**
 * Accounts (Google, email + password, guest) and cloud ratings on Firebase. Loaded on demand by account-ui.js.
 * Exposes window.PCGAccount. Nothing here runs unless js/account/firebase-config.js holds a config.
 *
 * state: { status: 'loading' | 'out' | 'in', user: { uid, name, email, photo, anonymous, verified } | null }
 * Profiles live at profiles/<uid> = { name }, public ratings at ladder/pvp|ai/<uid> (see database.rules.json). No email is stored in the database.
 */
(function (root) {
    'use strict';
    var SDK_VERSION = '10.12.5';
    var SDK = ['firebase-app-compat.js', 'firebase-auth-compat.js', 'firebase-database-compat.js'];
    var NAME_RE = /^[A-Za-z0-9 _.\-]{3,20}$/;
    var Elo = root.PCGElo;
    var listeners = []; var state = { status: 'loading', user: null };
    var fb = null, auth = null, db = null, initPromise = null, ratingCache = { pvp: null, ai: null };

    function config() { return root.PCG_FIREBASE && root.PCG_FIREBASE.apiKey && root.PCG_FIREBASE.databaseURL ? root.PCG_FIREBASE : null; }
    function configured() { return !!config(); }

    function loadScript(src) {
        return new Promise(function (ok, bad) {
            var s = document.createElement('script'); s.src = src; s.async = false;
            s.onload = ok; s.onerror = function () { bad(new Error('Could not load ' + src + '. Check your connection or ad blocker.')); };
            document.head.appendChild(s);
        });
    }
    function loadSdk() {
        if (root.firebase && root.firebase.database && root.firebase.auth) return Promise.resolve();
        return SDK.reduce(function (p, f) { return p.then(function () { return loadScript('https://www.gstatic.com/firebasejs/' + SDK_VERSION + '/' + f); }); }, Promise.resolve());
    }

    function setState(next) { state = next; listeners.slice().forEach(function (fn) { try { fn(state); } catch (e) { console.error(e); } }); }
    function onChange(fn) { listeners.push(fn); fn(state); return function () { listeners = listeners.filter(function (x) { return x !== fn; }); }; }

    function cleanName(raw, fallback) {
        var s = String(raw || '').replace(/[^A-Za-z0-9 _.\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 20);
        return NAME_RE.test(s) ? s : (fallback || ('Trainer' + Math.floor(1000 + Math.random() * 9000)));
    }
    function describe(u) {
        if (!u) return null;
        return { uid: u.uid, name: u.displayName || '', email: u.email || '', photo: u.photoURL || '', anonymous: !!u.isAnonymous, verified: !!u.emailVerified };
    }

    /** Friendly text for the Firebase error codes people actually hit. */
    function friendly(e) {
        var c = e && e.code ? String(e.code) : '';
        var map = {
            'auth/invalid-email': 'That email address does not look right.',
            'auth/missing-password': 'Enter a password.',
            'auth/weak-password': 'Use a password with at least 6 characters.',
            'auth/email-already-in-use': 'An account with that email already exists. Try signing in instead.',
            'auth/user-not-found': 'No account with that email. Create one first.',
            'auth/wrong-password': 'Wrong password.',
            'auth/invalid-credential': 'Wrong email or password.',
            'auth/invalid-login-credentials': 'Wrong email or password.',
            'auth/too-many-requests': 'Too many attempts. Wait a minute and try again.',
            'auth/network-request-failed': 'Network problem. Check your connection and try again.',
            'auth/popup-closed-by-user': 'The Google window was closed before signing in.',
            'auth/cancelled-popup-request': 'Another sign-in window was already open.',
            'auth/account-exists-with-different-credential': 'That email is already registered with another sign-in method.',
            'auth/operation-not-allowed': 'This sign-in method is not switched on in the Firebase console yet.',
            'auth/unauthorized-domain': 'This website address is not on the Firebase "Authorized domains" list yet.',
            'auth/user-disabled': 'This account has been disabled.',
            'PERMISSION_DENIED': 'The database refused that. Check that database.rules.json is published.'
        };
        if (map[c]) return map[c];
        if (e && /permission_denied/i.test(String(e.message))) return map.PERMISSION_DENIED;
        return (e && e.message) ? String(e.message).replace(/^Firebase: /, '').replace(/\s*\(auth\/[^)]+\)\.?/, '.') : 'Something went wrong.';
    }

    function init() {
        if (initPromise) return initPromise;
        if (!configured()) { setState({ status: 'out', user: null }); return Promise.reject(new Error('Accounts are not set up on this site yet.')); }
        initPromise = loadSdk().then(function () {
            fb = root.firebase;
            if (!fb.apps.length) fb.initializeApp(config());
            auth = fb.auth(); db = fb.database();
            return new Promise(function (resolve) {
                var first = true;
                auth.onAuthStateChanged(function (u) {
                    if (u) { try { localStorage.setItem('pcg_acct_hint', u.isAnonymous ? 'guest' : '1'); } catch (e) { /* ignore */ } }
                    else { try { localStorage.removeItem('pcg_acct_hint'); } catch (e) { /* ignore */ } }
                    if (!u) { ratingCache = { pvp: null, ai: null }; setState({ status: 'out', user: null }); if (first) { first = false; resolve(); } return; }
                    ensureProfile(u).catch(function (e) { console.warn('profile', e); }).then(function () {
                        setState({ status: 'in', user: describeWithName(u) });
                        if (!u.isAnonymous) syncAi().catch(function (e) { console.warn('rating sync', e); });
                        if (first) { first = false; resolve(); }
                    });
                });
            });
        }).catch(function (e) { initPromise = null; throw e; });
        return initPromise;
    }
    var profileName = {};
    function describeWithName(u) { var d = describe(u); d.name = profileName[u.uid] || d.name || 'Trainer'; return d; }

    /** Makes sure profiles/<uid> exists and that the auth profile and database agree on the display name. */
    function ensureProfile(u) {
        var ref = db.ref('profiles/' + u.uid);
        return ref.once('value').then(function (snap) {
            var p = snap.val();
            if (p && p.name) { profileName[u.uid] = p.name; return null; }
            var name = cleanName(u.displayName, u.isAnonymous ? 'Guest' + Math.floor(1000 + Math.random() * 9000) : null);
            profileName[u.uid] = name;
            return ref.set({ name: name, created: fb.database.ServerValue.TIMESTAMP });
        });
    }

    function need() { if (!configured()) throw new Error('Accounts are not set up on this site yet.'); return init(); }
    function wrap(p) { return p.catch(function (e) { var err = new Error(friendly(e)); err.code = e && e.code; err.original = e; throw err; }); }

    function signInGoogle() {
        return wrap(need().then(function () {
            var prov = new fb.auth.GoogleAuthProvider();
            var cur = auth.currentUser;
            var p = cur && cur.isAnonymous ? cur.linkWithPopup(prov).catch(function (e) {
                if (e && e.code === 'auth/credential-already-in-use' && e.credential) return auth.signInWithCredential(e.credential);
                throw e;
            }) : auth.signInWithPopup(prov);
            return p.catch(function (e) {
                if (e && (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment')) return auth.signInWithRedirect(prov);
                throw e;
            });
        }));
    }
    function signUpEmail(o) {
        return wrap(need().then(function () {
            var name = String(o.name || '').trim();
            if (!NAME_RE.test(name)) throw new Error('Pick a display name of 3 to 20 letters, numbers, spaces, dot, dash or underscore.');
            var cur = auth.currentUser;
            var p = cur && cur.isAnonymous
                ? cur.linkWithCredential(fb.auth.EmailAuthProvider.credential(o.email, o.password)).then(function (r) { return r; })
                : auth.createUserWithEmailAndPassword(o.email, o.password);
            return p.then(function (cred) {
                var u = cred.user; profileName[u.uid] = name;
                return Promise.all([u.updateProfile({ displayName: name }), db.ref('profiles/' + u.uid).set({ name: name, created: fb.database.ServerValue.TIMESTAMP }), u.sendEmailVerification().catch(function () { /* optional */ })])
                    .then(function () { setState({ status: 'in', user: describeWithName(auth.currentUser) }); return cred; });
            });
        }));
    }
    function signInEmail(email, password) { return wrap(need().then(function () { return auth.signInWithEmailAndPassword(email, password); })); }
    function signInGuest() { return wrap(need().then(function () { return auth.currentUser ? auth.currentUser : auth.signInAnonymously(); })); }
    function resetPassword(email) { return wrap(need().then(function () { return auth.sendPasswordResetEmail(email); })); }
    function sendVerification() { return wrap(need().then(function () { if (!auth.currentUser) throw new Error('Sign in first.'); return auth.currentUser.sendEmailVerification(); })); }
    function signOut() { return wrap(need().then(function () { return auth.signOut(); })); }
    function setName(name) {
        return wrap(need().then(function () {
            var u = auth.currentUser; if (!u) throw new Error('Sign in first.');
            name = String(name || '').trim();
            if (!NAME_RE.test(name)) throw new Error('Pick a display name of 3 to 20 letters, numbers, spaces, dot, dash or underscore.');
            profileName[u.uid] = name;
            var up = {}; up['profiles/' + u.uid + '/name'] = name;
            ['pvp', 'ai'].forEach(function (k) { if (ratingCache[k]) up['ladder/' + k + '/' + u.uid + '/name'] = name; });
            // the player profile keeps a lower-case copy of the name for search; only touch it if the card exists
            return db.ref('trainer/' + u.uid + '/tid').once('value').then(function (t) {
                if (t.exists()) up['trainer/' + u.uid + '/lname'] = name.toLowerCase();
                return Promise.all([u.updateProfile({ displayName: name }), db.ref().update(up)]);
            }).then(function () { setState({ status: 'in', user: describeWithName(auth.currentUser) }); });
        }));
    }

    // ------------------------------------------------------------------ cloud ratings
    function userOrNull() { return auth && auth.currentUser && !auth.currentUser.isAnonymous ? auth.currentUser : null; }
    function loadRating(kind) {
        var u = userOrNull(); if (!u) return Promise.resolve(null);
        return db.ref('ladder/' + kind + '/' + u.uid).once('value').then(function (s) { var v = s.val(); ratingCache[kind] = v; return v; });
    }
    /** Merge this device's vs-AI rating with the cloud copy: the one with more games wins. */
    function syncAi() {
        var u = userOrNull(); if (!u || !Elo) return Promise.resolve();
        var store = Elo.LocalLadder.load(root.localStorage);
        return loadRating('ai').then(function (cloud) {
            if (cloud && cloud.games >= store.ai.games) { Elo.LocalLadder.setRecord(root.localStorage, 'ai', cloud); return; }
            if (store.ai.games > 0) return pushAi(store.ai);
        });
    }
    function pushAi(rec) {
        var u = userOrNull(); if (!u) return Promise.resolve();
        var out = { name: profileName[u.uid] || 'Trainer', rating: rec.rating, games: rec.games, wins: rec.wins, losses: rec.losses, ties: rec.ties, peak: rec.peak, updated: fb.database.ServerValue.TIMESTAMP };
        ratingCache.ai = out;
        return db.ref('ladder/ai/' + u.uid).set(out);
    }
    /** Called after a ranked game against an AI (the local record is already updated). Quietly does nothing when signed out. */
    function publishAi(rec) { return init().then(function () { return pushAi(rec); }).catch(function () { /* signed out or offline: the local rating still counts */ }); }
    /** Top players of a ladder, best first. */
    function leaderboard(kind, n) {
        return init().then(function () {
            return db.ref('ladder/' + kind).orderByChild('rating').limitToLast(n || 50).once('value').then(function (snap) {
                var out = []; snap.forEach(function (c) { var v = c.val() || {}; v.uid = c.key; out.push(v); });
                out.sort(function (a, b) { return b.rating - a.rating || b.games - a.games; });
                return out;
            });
        });
    }
    /** 1-based position of a rating on a ladder (players with a higher rating + 1). */
    function rankOf(kind, rating) {
        return init().then(function () { return db.ref('ladder/' + kind).orderByChild('rating').startAt(rating + 1).once('value').then(function (s) { return s.numChildren() + 1; }); });
    }
    function handle() { return init().then(function () { return { db: db, auth: auth, firebase: fb, serverTs: fb.database.ServerValue.TIMESTAMP }; }); }

    root.PCGAccount = {
        configured: configured, init: init, onChange: onChange, state: function () { return state; }, handle: handle,
        signInGoogle: signInGoogle, signUpEmail: signUpEmail, signInEmail: signInEmail, signInGuest: signInGuest, signOut: signOut,
        resetPassword: resetPassword, sendVerification: sendVerification, setName: setName,
        loadRating: loadRating, publishAi: publishAi, leaderboard: leaderboard, rankOf: rankOf, friendly: friendly, NAME_RE: NAME_RE,
        isMember: function () { return state.status === 'in' && !state.user.anonymous; }
    };
})(window);
