/**
 * Header account button + sign-in / sign-up dialog. Loaded by js/main.js on every page; it is small on purpose.
 * The Firebase SDK (js/account/account.js) is only fetched when someone signs in, or on the next visit if they were signed in before.
 *
 * Public API (window.PCGAccountUI):
 *   open({ tab: 'in' | 'up', guest: bool, message: string }) -> Promise<user|null>   resolves when signed in, or null if closed
 *   ensure({ guest: bool, member: bool, message })          -> Promise<user|null>   resolves at once if already signed in as required
 */
(function (root) {
    'use strict';
    var doc = root.document; if (!doc) return;
    var script = doc.currentScript; var BASE = script && script.src ? script.src.replace(/js\/account\/account-ui\.js.*$/, '') : (root.PCG_ROOT || '');
    var A = null, state = { status: 'loading', user: null }, chip = null, menu = null, dialog = null, pending = null, ratingSnap = { ai: null, pvp: null };

    function el(tag, attrs, kids) {
        var e = doc.createElement(tag); attrs = attrs || {};
        Object.keys(attrs).forEach(function (k) {
            var v = attrs[k]; if (v === null || v === undefined || v === false) return;
            if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'on') Object.keys(v).forEach(function (ev) { e.addEventListener(ev, v[ev]); });
            else e.setAttribute(k, v === true ? '' : v);
        });
        (Array.isArray(kids) ? kids : kids == null ? [] : [kids]).forEach(function (c) { if (c !== null && c !== false && c !== undefined) e.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c); });
        return e;
    }
    function loadScript(src) {
        return new Promise(function (ok, bad) { var s = doc.createElement('script'); s.src = src; s.onload = ok; s.onerror = function () { bad(new Error('Could not load ' + src)); }; doc.head.appendChild(s); });
    }
    function loadCss() { if (!doc.getElementById('acct-css')) { var l = doc.createElement('link'); l.id = 'acct-css'; l.rel = 'stylesheet'; l.href = BASE + 'css/account.css?v=1'; doc.head.appendChild(l); } }
    /** Config, Elo and the Firebase wrapper are loaded in order, once. */
    var coreP = null;
    function core() {
        if (coreP) return coreP;
        loadCss();
        coreP = Promise.resolve()
            .then(function () { return root.PCG_FIREBASE !== undefined ? null : loadScript(BASE + 'js/account/firebase-config.js'); })
            .then(function () { return root.PCGElo ? null : loadScript(BASE + 'js/account/elo.js'); })
            .then(function () { return root.PCGAccount ? null : loadScript(BASE + 'js/account/account.js?v=1'); })
            .then(function () { A = root.PCGAccount; return A; });
        coreP.catch(function () { coreP = null; });
        return coreP;
    }
    function tierBadge(rating) {
        var E = root.PCGElo; if (!E) return null; var t = E.tierOf(rating);
        return el('span', { class: 'acct-tier', style: '--tier:' + t.color, text: t.name });
    }
    function initials(name) { return String(name || '?').trim().slice(0, 1).toUpperCase() || '?'; }

    // ------------------------------------------------------------------ header chip
    function mountChip() {
        var host = doc.querySelector('.header-actions'); if (!host || doc.getElementById('acct-chip')) return;
        chip = el('button', { type: 'button', id: 'acct-chip', class: 'acct-chip', 'aria-haspopup': 'menu', 'aria-expanded': 'false', on: { click: onChip } });
        host.insertBefore(chip, host.firstChild); paintChip();
    }
    function paintChip() {
        if (!chip) return; chip.textContent = '';
        if (state.status === 'in' && state.user) {
            var u = state.user;
            chip.className = 'acct-chip is-in'; chip.setAttribute('aria-label', 'Account menu for ' + u.name);
            chip.appendChild(el('span', { class: 'acct-avatar', 'aria-hidden': 'true' }, u.photo ? el('img', { src: u.photo, alt: '', referrerpolicy: 'no-referrer' }) : initials(u.name)));
            chip.appendChild(el('span', { class: 'acct-chip-name', text: u.name }));
        } else if (state.status === 'loading' && hasHint()) {
            chip.className = 'acct-chip'; chip.setAttribute('aria-label', 'Checking sign-in');
            chip.appendChild(el('span', { class: 'acct-chip-label', text: '\u2026' }));
        } else {
            chip.className = 'acct-chip'; chip.setAttribute('aria-label', 'Sign in or create an account');
            chip.appendChild(el('span', { class: 'acct-chip-label', text: 'Sign in' }));
        }
    }
    function hasHint() { try { return !!root.localStorage.getItem('pcg_acct_hint'); } catch (e) { return false; } }
    function onChip(e) {
        e.stopPropagation();
        if (state.status === 'in' && state.user) toggleMenu(); else open({ tab: 'in' });
    }
    function closeMenu() { if (menu) { menu.remove(); menu = null; } if (chip) chip.setAttribute('aria-expanded', 'false'); doc.removeEventListener('click', outside, true); doc.removeEventListener('keydown', menuKey, true); }
    function outside(e) { if (menu && !menu.contains(e.target) && e.target !== chip && !chip.contains(e.target)) closeMenu(); }
    function menuKey(e) { if (e.key === 'Escape') { closeMenu(); if (chip) chip.focus(); } }
    function toggleMenu() {
        if (menu) { closeMenu(); return; }
        var u = state.user; var E = root.PCGElo; var local = E ? E.LocalLadder.load(root.localStorage) : null;
        var rows = [];
        var rate = function (label, rec) { return el('div', { class: 'acct-menu-rate' }, [el('span', { text: label }), el('strong', { text: rec ? String(rec.rating) : '\u2014' }), rec ? tierBadge(rec.rating) : null]); };
        rows.push(el('div', { class: 'acct-menu-head' }, [el('strong', { text: u.name }), el('small', { text: u.anonymous ? 'Guest (casual play only)' : (u.email || 'Signed in') })]));
        if (local) { rows.push(rate('Ladder vs AI', local.ai.games ? local.ai : null)); }
        if (!u.anonymous) {
            rows.push(el('div', { class: 'acct-menu-rate', 'data-pvp': '1' }, [el('span', { text: 'Online ladder' }), el('strong', { text: '\u2026' })]));
            A.loadRating('pvp').then(function (rec) {
                var slot = menu && menu.querySelector('[data-pvp]'); if (!slot) return; slot.textContent = '';
                slot.appendChild(el('span', { text: 'Online ladder' })); slot.appendChild(el('strong', { text: rec ? String(rec.rating) : '\u2014' })); if (rec) slot.appendChild(tierBadge(rec.rating));
            }).catch(function () { /* offline */ });
        }
        var item = function (text, fn, extra) { return el('button', { type: 'button', role: 'menuitem', class: 'acct-menu-item' + (extra ? ' ' + extra : ''), on: { click: function () { closeMenu(); fn(); } } }, text); };
        if (!u.anonymous) rows.push(el('a', { role: 'menuitem', class: 'acct-menu-item', href: BASE + 'profile/' }, 'My profile'));
        rows.push(el('a', { role: 'menuitem', class: 'acct-menu-item', href: BASE + 'ladder/' }, 'Ladder & leaderboard'));
        if (u.anonymous) rows.push(item('Create an account / sign in', function () { open({ tab: 'up' }); }));
        else rows.push(item('Change display name', changeName));
        if (!u.anonymous && u.email && !u.verified) rows.push(item('Verify my email', function () { A.sendVerification().then(function () { toast('Verification email sent.'); }, function (e) { toast(e.message, true); }); }));
        rows.push(item('Sign out', function () { A.signOut().then(function () { toast('Signed out.'); }, function (e) { toast(e.message, true); }); }, 'is-danger'));
        menu = el('div', { class: 'acct-menu', role: 'menu', 'aria-label': 'Account' }, rows);
        (chip.parentNode || doc.body).appendChild(menu); chip.setAttribute('aria-expanded', 'true');
        var first = menu.querySelector('[role=menuitem]'); if (first) first.focus();
        setTimeout(function () { doc.addEventListener('click', outside, true); doc.addEventListener('keydown', menuKey, true); }, 0);
    }
    function changeName() {
        var name = root.prompt('New display name (3 to 20 letters, numbers, spaces, . - _)', state.user.name);
        if (name === null) return;
        A.setName(name).then(function () { toast('Name updated.'); }, function (e) { toast(e.message, true); });
    }
    function toast(text, bad) {
        var t = el('div', { class: 'acct-toast' + (bad ? ' is-bad' : ''), role: 'status', text: text }); doc.body.appendChild(t);
        setTimeout(function () { t.classList.add('is-out'); setTimeout(function () { t.remove(); }, 400); }, bad ? 5200 : 2600);
    }

    // ------------------------------------------------------------------ dialog
    function open(opts) {
        opts = opts || {};
        return core().then(function () {
            if (pending) return pending.promise;
            var resolveFn; var promise = new Promise(function (res) { resolveFn = res; });
            pending = { promise: promise, resolve: resolveFn };
            buildDialog(opts);
            if (A.configured()) A.init().catch(function () { /* surfaced in the form */ });
            return promise;
        });
    }
    function closeDialog(result) {
        if (dialog) { dialog.back.remove(); dialog = null; }
        doc.body.classList.remove('acct-lock');
        if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) { /* ignore */ } }
        if (pending) { var p = pending; pending = null; p.resolve(result || null); }
    }
    var lastFocus = null;
    function buildDialog(opts) {
        lastFocus = doc.activeElement; var tab = opts.tab === 'up' ? 'up' : 'in'; var busy = false;
        var msg = el('p', { class: 'acct-msg', role: 'status', 'aria-live': 'polite' });
        function say(text, bad) { msg.textContent = text || ''; msg.className = 'acct-msg' + (bad ? ' is-bad' : text ? ' is-ok' : ''); }
        var configured = A.configured();
        var body = el('div', { class: 'acct-body' });
        function setBusy(b) { busy = b; body.classList.toggle('is-busy', b); Array.prototype.forEach.call(body.querySelectorAll('button,input'), function (x) { x.disabled = b; }); }
        function run(promise, okText) {
            setBusy(true); say('');
            return promise.then(function () { setBusy(false); finish(); }, function (e) { setBusy(false); say(e.message, true); });
        }
        function finish() {
            var wait = A.state().status === 'in' ? Promise.resolve(A.state()) : new Promise(function (res) { var off = A.onChange(function (s) { if (s.status === 'in') { off(); res(s); } }); });
            wait.then(function (s) { closeDialog(s.user); });
        }
        function field(label, type, name, auto, extra) {
            var id = 'acct-' + name; var input = el('input', Object.assign({ id: id, name: name, type: type, autocomplete: auto, class: 'acct-input', required: true }, extra || {}));
            return { wrap: el('label', { class: 'acct-field', for: id }, [el('span', { text: label }), input]), input: input };
        }
        function render() {
            body.textContent = ''; say('');
            if (!configured) {
                body.appendChild(el('div', { class: 'acct-note' }, [el('strong', { text: 'Accounts are not switched on for this site yet.' }),
                    el('p', { text: 'You can still play everything offline, and your vs-AI ladder rating is saved on this device. The site owner can enable sign-in and online play by following docs/online-setup.md.' })]));
                return;
            }
            body.appendChild(el('button', { type: 'button', class: 'acct-google', on: { click: function () { run(A.signInGoogle()); } } }, [googleLogo(), el('span', { text: tab === 'up' ? 'Sign up with Google' : 'Continue with Google' })]));
            body.appendChild(el('div', { class: 'acct-or', 'aria-hidden': 'true' }, el('span', { text: 'or use email' })));
            var f = el('form', { class: 'acct-form', novalidate: true });
            var name = tab === 'up' ? field('Display name', 'text', 'name', 'nickname', { maxlength: '20', placeholder: 'Shown on the ladder' }) : null;
            var email = field('Email', 'email', 'email', 'email', { placeholder: 'you@example.com' });
            var pw = field('Password', 'password', 'password', tab === 'up' ? 'new-password' : 'current-password', { minlength: '6', placeholder: tab === 'up' ? 'At least 6 characters' : '' });
            [name, email, pw].forEach(function (x) { if (x) f.appendChild(x.wrap); });
            f.appendChild(el('button', { type: 'submit', class: 'acct-submit', 'data-autofocus': '1' }, tab === 'up' ? 'Create account' : 'Sign in'));
            f.addEventListener('submit', function (ev) {
                ev.preventDefault(); if (busy) return;
                if (!email.input.value.trim() || !pw.input.value) { say('Fill in every field.', true); return; }
                if (tab === 'up') run(A.signUpEmail({ name: name.input.value, email: email.input.value.trim(), password: pw.input.value }));
                else run(A.signInEmail(email.input.value.trim(), pw.input.value));
            });
            body.appendChild(f);
            if (tab === 'in') body.appendChild(el('button', { type: 'button', class: 'acct-link', on: { click: function () {
                var addr = email.input.value.trim(); if (!addr) { say('Type your email above first, then press Forgot password.', true); email.input.focus(); return; }
                setBusy(true); A.resetPassword(addr).then(function () { setBusy(false); say('Password reset email sent to ' + addr + '.'); }, function (e) { setBusy(false); say(e.message, true); });
            } } }, 'Forgot password?'));
            if (opts.guest) body.appendChild(el('div', { class: 'acct-guest' }, [el('p', { text: 'Just want to try online play?' }), el('button', { type: 'button', class: 'acct-ghost', on: { click: function () { run(A.signInGuest()); } } }, 'Continue as guest'), el('small', { text: 'Guests can play casual matches and private rooms. Ranked play and the leaderboard need an account.' })]));
            body.appendChild(el('p', { class: 'acct-fine', text: 'Optional. Everything else on the site works without an account. We store your display name and ladder ratings only.' }));
        }
        var tabs = el('div', { class: 'acct-tabs', role: 'tablist' }, [['in', 'Sign in'], ['up', 'Create account']].map(function (t) {
            return el('button', { type: 'button', role: 'tab', 'aria-selected': t[0] === tab ? 'true' : 'false', class: 'acct-tab' + (t[0] === tab ? ' is-on' : ''), on: { click: function () { if (busy) return; tab = t[0]; Array.prototype.forEach.call(tabs.children, function (b, i) { var on = (i === 0) === (tab === 'in'); b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on ? 'true' : 'false'); }); render(); } } }, t[1]);
        }));
        var card = el('div', { class: 'acct-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'acct-title' }, [
            el('button', { type: 'button', class: 'acct-close', 'aria-label': 'Close', on: { click: function () { closeDialog(null); } } }, '\u00d7'),
            el('h2', { id: 'acct-title', text: 'Your trainer account' }),
            opts.message ? el('p', { class: 'acct-why', text: opts.message }) : null,
            configured ? tabs : null, body, msg]);
        var back = el('div', { class: 'acct-back', on: { mousedown: function (e) { if (e.target === back) closeDialog(null); } } }, card);
        card.addEventListener('keydown', function (e) {
            if (e.key === 'Escape') { e.stopPropagation(); closeDialog(null); return; }
            if (e.key !== 'Tab') return;
            var f = Array.prototype.filter.call(card.querySelectorAll('button,input,a[href]'), function (x) { return !x.disabled && x.offsetParent !== null; }); if (!f.length) return;
            var first = f[0], last = f[f.length - 1];
            if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
        });
        dialog = { back: back }; doc.body.appendChild(back); doc.body.classList.add('acct-lock'); render();
        var af = card.querySelector('[data-autofocus]') || card.querySelector('input') || card.querySelector('.acct-close'); if (af) af.focus();
    }
    function googleLogo() {
        var s = doc.createElementNS('http://www.w3.org/2000/svg', 'svg'); s.setAttribute('viewBox', '0 0 48 48'); s.setAttribute('width', '18'); s.setAttribute('height', '18'); s.setAttribute('aria-hidden', 'true');
        s.innerHTML = '<path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.6 5.9c4.4-4.1 7-10.1 7-17.6z"/><path fill="#FBBC05" d="M10.5 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.9-6.1A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.8l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z"/>';
        return s;
    }

    /** Resolves with the signed-in user, opening the dialog if needed. member: a real account is required (not a guest). */
    function ensure(opts) {
        opts = opts || {};
        return core().then(function () {
            if (!A.configured()) return open(opts);
            return A.init().catch(function () { /* shown in dialog */ }).then(function () {
                var s = A.state();
                if (s.status === 'in' && (!opts.member || !s.user.anonymous)) return s.user;
                return open(Object.assign({ tab: 'in' }, opts));
            });
        });
    }

    // ------------------------------------------------------------------ boot
    function boot() {
        mountChip();
        var hint = null; try { hint = root.localStorage.getItem('pcg_acct_hint'); } catch (e) { /* ignore */ }
        if (hint) {
            core().then(function () { if (!A.configured()) return; A.onChange(function (s) { state = s; paintChip(); }); return A.init(); }).catch(function () { /* offline: stay signed out in the UI */ });
        } else {
            core().then(function () { A.onChange(function (s) { state = s; paintChip(); if (s.status !== 'in') closeMenu(); }); });
        }
    }
    root.PCGAccountUI = { open: open, ensure: ensure, toast: toast, core: core, state: function () { return state; } };
    if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', boot); else boot();
})(window);
