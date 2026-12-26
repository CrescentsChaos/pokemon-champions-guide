/**
 * Shared chrome for every page: header, navigation, footer, and the motion
 * choreography that ties them together. Theme state lives in theme-boot.js and
 * the Settings UI in settings.js (loaded on demand).
 */
/**
 * Scroll lock — one source of truth for "something is covering the page".
 *
 * Why this exists: `body { overflow: hidden }` does not stop the page behind a modal from scrolling
 * on iOS Safari / many Android browsers, and each page opened its modals differently. This module
 *  - pins the body in place (position: fixed) and restores the exact scroll position afterwards,
 *  - is driven explicitly (PCGScrollLock.acquire / release) by the nav menu and dex sheets,
 *  - and also auto-detects any other visible overlay (.modal, .overlay, .modal-overlay,
 *    [aria-modal="true"]) so calc / builds / compare / teambuilder / counter get it for free.
 */
(function () {
    'use strict';
    var html = document.documentElement;
    var holders = Object.create(null);
    var count = 0, locked = false, savedY = 0;

    function lock() {
        if (locked) return;
        locked = true;
        savedY = window.pageYOffset || html.scrollTop || 0;
        html.style.setProperty('--lock-top', (-savedY) + 'px');
        html.classList.add('is-scroll-locked');
    }
    function unlock() {
        if (!locked) return;
        locked = false;
        html.classList.remove('is-scroll-locked');
        html.style.removeProperty('--lock-top');
        var prev = html.style.scrollBehavior;
        html.style.scrollBehavior = 'auto';
        var y = savedY;
        window.scrollTo(0, y);
        /* Browsers can re-apply their own restoration after popstate; assert ours once more */
        requestAnimationFrame(function () { if (!locked && Math.abs((window.pageYOffset || 0) - y) > 1) window.scrollTo(0, y); html.style.scrollBehavior = prev; });
    }
    function acquire(key) {
        if (!holders[key]) { holders[key] = true; count++; }
        if (count > 0) lock();
    }
    function release(key) {
        if (holders[key]) { delete holders[key]; count--; }
        if (count <= 0) { count = 0; unlock(); }
    }
    window.PCGScrollLock = { acquire: acquire, release: release, isLocked: function () { return locked; } };

    /* Auto-detect overlays that manage their own visibility */
    var OVERLAY_SEL = '.modal, .modal-overlay, .overlay, .st-overlay, [aria-modal="true"]';
    function isCovering(el) {
        if (el.id === 'main-header' || el.hidden) return false;
        var cs = window.getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.position !== 'fixed') return false;
        if (parseFloat(cs.opacity) === 0) return false;
        var r = el.getBoundingClientRect();
        return r.width > window.innerWidth * 0.5 && r.height > window.innerHeight * 0.5;
    }
    var scheduled = false;
    function sync() {
        scheduled = false;
        var any = false, nodes = document.querySelectorAll(OVERLAY_SEL);
        for (var i = 0; i < nodes.length && !any; i++) any = isCovering(nodes[i]);
        if (any) acquire('__auto__'); else release('__auto__');
    }
    function schedule() { if (!scheduled) { scheduled = true; requestAnimationFrame(sync); } }
    function start() {
        if (!('MutationObserver' in window) || !document.body) return;
        new MutationObserver(schedule).observe(document.body, {
            subtree: true, childList: true, attributes: true,
            attributeFilter: ['class', 'style', 'hidden', 'aria-hidden', 'open']
        });
        /* Overlays that fade or slide out change visibility when the transition ends, with no further DOM mutation */
        document.addEventListener('transitionend', schedule, true);
        document.addEventListener('animationend', schedule, true);
        schedule();
    }
    if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();

(function () {
    'use strict';

    var SUB_DIRS = ['/guides/', '/pokemon/', '/pokedex/', '/abilitydex/', '/movedex/', '/itemdex/', '/teambuilder/', '/builds/', '/calc/', '/compare/', '/counter/', '/simulator/', '/ladder/', '/ranked/', '/profile/', '/settings/'];
    var path = window.location.pathname.toLowerCase();
    var prefix = window.PCG_ROOT || (SUB_DIRS.some(function (d) { return path.indexOf(d) !== -1; }) ? '../' : '');

    function prefersReducedMotion() {
        var root = document.documentElement;
        if (root.getAttribute('data-motion')) return root.getAttribute('data-motion') === 'off';
        return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    /* Shared stylesheets that must come after the page's own CSS */
    function addStylesheet(id, href) {
        if (document.getElementById(id)) return;
        var link = document.createElement('link');
        link.id = id; link.rel = 'stylesheet'; link.href = href;
        document.head.appendChild(link);
    }
    if (!document.querySelector('link[href*="css/theme.css"]')) addStylesheet('theme-css', prefix + 'css/theme.css?v=2');
    addStylesheet('mobile-css', prefix + 'css/mobile.css');
    addStylesheet('search-css', prefix + 'css/search.css?v=1');

    /* One place for the game version shown in the footer and the homepage data badge */
    window.PCG_PATCH = window.PCG_PATCH || 'Patch 10.0.1';

    /* Global search (Cmd/Ctrl+K): the module and its data load on first use, the shortcut is live immediately */
    var searchPromise = null;
    function ensureSearch() {
        if (window.PCGSearch) return Promise.resolve(window.PCGSearch);
        if (searchPromise) return searchPromise;
        searchPromise = new Promise(function (resolve, reject) {
            var s = document.createElement('script');
            s.src = prefix + 'js/global-search.js?v=1';
            s.onload = function () { window.PCGSearch.configure({ root: prefix }); resolve(window.PCGSearch); };
            s.onerror = function () { searchPromise = null; reject(new Error('Search failed to load')); };
            document.head.appendChild(s);
        });
        return searchPromise;
    }
    window.PCGOpenSearch = function (trigger, query) {
        return ensureSearch().then(function (api) { api.open(trigger, query); }).catch(function () {
            window.location.href = prefix + 'pokedex/' + (query ? '?q=' + encodeURIComponent(query) : '');
        });
    };
    function isTypingTarget(el) {
        if (!el || !el.tagName) return false;
        var tag = el.tagName;
        return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
    }
    document.addEventListener('keydown', function (e) {
        var key = (e.key || '').toLowerCase();
        if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && key === 'k') {
            e.preventDefault();
            window.PCGOpenSearch(document.activeElement);
        } else if (key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target) && !document.querySelector('[aria-modal="true"]:not([hidden])')) {
            e.preventDefault();
            window.PCGOpenSearch(document.activeElement);
        }
    });

    /* Settings module is loaded lazily the first time it is needed */
    var settingsPromise = null;
    function ensureSettings() {
        if (window.PCGSettings) return Promise.resolve(window.PCGSettings);
        if (settingsPromise) return settingsPromise;
        settingsPromise = new Promise(function (resolve, reject) {
            addStylesheet('settings-css', prefix + 'css/settings.css?v=1');
            var s = document.createElement('script');
            s.src = prefix + 'js/settings.js?v=1';
            s.onload = function () { resolve(window.PCGSettings); };
            s.onerror = function () { settingsPromise = null; reject(new Error('Settings failed to load')); };
            document.head.appendChild(s);
        });
        return settingsPromise;
    }
    window.PCGEnsureSettings = ensureSettings;
    window.PCGOpenSettings = function (trigger, tab) {
        return ensureSettings().then(function (api) { api.openDrawer(trigger, tab); });
    };

    var ICON_SUN = '<svg class="i-sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>';
    var ICON_MOON = '<svg class="i-moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
    var ICON_SEARCH = '<svg class="search-trigger__icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>';
    var ICON_SLIDERS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/></svg>';

    document.addEventListener('DOMContentLoaded', function () {
        var body = document.body;
        var reduce = prefersReducedMotion();

        /* Skip link */
        if (!document.getElementById('skip-to-content')) {
            var skip = document.createElement('a');
            skip.id = 'skip-to-content';
            skip.className = 'skip-link';
            skip.href = '#main-content';
            skip.textContent = 'Skip to main content';
            body.insertAdjacentElement('afterbegin', skip);
        }

        var caretSVG = '<svg class="nav-caret" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 4.5L6 7.5L9 4.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

        var headerHTML =
            '<header id="main-header">' +
            '  <div class="container nav-container">' +
            '    <a href="' + prefix + '" class="logo" aria-label="Pokémon Champions Guide home">' +
            '      <img src="' + prefix + 'assets/champions-logo.png" alt="" width="67" height="40">' +
            '      <span class="logo-text"><span class="logo-text__brand">Champions</span><span class="logo-text__accent">Guide</span></span>' +
            '    </a>' +
            '    <nav class="nav-links" id="primary-nav" aria-label="Primary">' +
            '      <a href="' + prefix + '" class="nav-top-link" data-page="home">Home</a>' +
            '      <div class="nav-group" data-group="pokedex">' +
            '        <a href="' + prefix + 'pokedex/" class="nav-top-link" data-page="pokedex">Pokédex' + caretSVG + '</a>' +
            '        <div class="nav-dropdown">' +
            '          <a href="' + prefix + 'pokedex/" data-sub="pokedex">Elite Pokédex</a>' +
            '          <a href="' + prefix + 'pokemon/" data-sub="pokemon">All Pokémon</a>' +
            '          <a href="' + prefix + 'movedex/" data-sub="movedex">Move Dex</a>' +
            '          <a href="' + prefix + 'abilitydex/" data-sub="abilitydex">Ability Dex</a>' +
            '          <a href="' + prefix + 'itemdex/" data-sub="itemdex">Item Dex</a>' +
            '        </div>' +
            '      </div>' +
            '      <div class="nav-group" data-group="builds">' +
            '        <a href="' + prefix + 'builds/" class="nav-top-link" data-page="builds">Builds' + caretSVG + '</a>' +
            '        <div class="nav-dropdown">' +
            '          <a href="' + prefix + 'builds/" data-sub="builds">Competitive Builds</a>' +
            '          <a href="' + prefix + 'teambuilder/" data-sub="teambuilder">Team Builder</a>' +
            '        </div>' +
            '      </div>' +
            '      <div class="nav-group" data-group="calc">' +
            '        <a href="' + prefix + 'calc/" class="nav-top-link" data-page="calc">Calc' + caretSVG + '</a>' +
            '        <div class="nav-dropdown">' +
            '          <a href="' + prefix + 'calc/" data-sub="calc">Damage Calculator</a>' +
            '          <a href="' + prefix + 'compare/" data-sub="compare">Compare Builds</a>' +
            '          <a href="' + prefix + 'counter/" data-sub="counter">Counter Tool</a>' +
            '        </div>' +
            '      </div>' +
            '      <a href="' + prefix + 'simulator/" class="nav-top-link" data-page="simulator">Simulator</a>' +
            '      <a href="' + prefix + 'ladder/" class="nav-top-link" data-page="ladder">Ladder</a>' +
            '      <a href="' + prefix + 'ranked/" class="nav-top-link" data-page="ranked">Ranked</a>' +
            '      <a href="' + prefix + 'profile/" class="nav-top-link" data-page="profile">Profile</a>' +
            '      <div class="nav-mobile-utils">' +
            '        <button type="button" id="mobile-theme-btn" aria-label="Switch theme">Theme</button>' +
            '        <a href="' + prefix + 'settings/">Settings</a>' +
            '      </div>' +
            '    </nav>' +
            '    <div class="header-actions">' +
            '      <button type="button" class="search-trigger" id="global-search-btn" aria-label="Search Pokémon, moves and builds" aria-haspopup="dialog" aria-keyshortcuts="Control+K Meta+K" title="Search (Ctrl K)">' + ICON_SEARCH +
            '        <span class="search-trigger__label">Search Pokémon, moves, builds</span><span class="search-trigger__label search-trigger__label--short">Search</span>' +
            '        <kbd class="search-trigger__kbd" id="search-kbd" aria-hidden="true">Ctrl K</kbd>' +
            '      </button>' +
            '      <button type="button" class="icon-btn theme-toggle" id="theme-toggle" aria-label="Switch theme" title="Switch light / dark">' + ICON_SUN + ICON_MOON + '</button>' +
            '      <button type="button" class="icon-btn" id="quick-settings" aria-label="Open quick settings" aria-haspopup="dialog" aria-expanded="false" aria-controls="settings-drawer" title="Quick settings">' + ICON_SLIDERS + '</button>' +
            '      <button id="menu-toggle" class="menu-btn" type="button" aria-label="Open menu" aria-expanded="false" aria-controls="primary-nav">' +
            '        <span class="bar" aria-hidden="true"></span><span class="bar" aria-hidden="true"></span><span class="bar" aria-hidden="true"></span>' +
            '      </button>' +
            '    </div>' +
            '  </div>' +
            '</header>';

        var footerHTML =
            '<footer class="site-footer" role="contentinfo">' +
            '  <div class="container site-footer__inner">' +
            '    <div class="site-footer__grid">' +
            '      <div class="site-footer__brand">' +
            '        <a href="' + prefix + '" class="logo" aria-label="Pokémon Champions Guide home">' +
            '          <img src="' + prefix + 'assets/champions-logo.png" alt="" width="74" height="44">' +
            '          <span class="logo-text"><span class="logo-text__brand">Champions</span><span class="logo-text__accent">Guide</span></span>' +
            '        </a>' +
            '        <p class="site-footer__blurb">Data, legal builds and battle tools for Pokémon Champions, with the 66/32 stat-point rules built in.</p>' +
            '      </div>' +
            '      <div>' +
            '        <h4 class="site-footer__heading">Database &amp; Builds</h4>' +
            '        <ul class="site-footer__list">' +
            '          <li><a href="' + prefix + 'pokedex/">Elite Pokédex</a></li>' +
            '          <li><a href="' + prefix + 'pokemon/">All Pokémon pages</a></li>' +
            '          <li><a href="' + prefix + 'builds/">Competitive builds</a></li>' +
            '          <li><a href="' + prefix + 'teambuilder/">Team builder</a></li>' +
            '        </ul>' +
            '      </div>' +
            '      <div>' +
            '        <h4 class="site-footer__heading">Battle Tools</h4>' +
            '        <ul class="site-footer__list">' +
            '          <li><a href="' + prefix + 'calc/">Damage calculator</a></li>' +
            '          <li><a href="' + prefix + 'compare/">Compare builds</a></li>' +
            '          <li><a href="' + prefix + 'counter/">Counter tool</a></li>' +
            '          <li><a href="' + prefix + 'simulator/">Battle simulator</a></li>' +
            '          <li><a href="' + prefix + 'ladder/">Ranked ladder</a></li>' +
            '          <li><a href="' + prefix + 'profile/">Player profile</a></li>' +
            '        </ul>' +
            '      </div>' +
            '      <div>' +
            '        <h4 class="site-footer__heading">Preferences</h4>' +
            '        <ul class="site-footer__list">' +
            '          <li><a href="#quick-settings" id="footer-settings-link">Quick settings</a></li>' +
            '          <li><a href="' + prefix + 'settings/">Settings &amp; accessibility</a></li>' +
            '          <li><a href="#main-content">Back to top</a></li>' +
            '        </ul>' +
            '      </div>' +
            '    </div>' +
            '    <div class="site-footer__bottom">' +
            '      <p class="site-footer__copy">&copy; 2026 Pokémon Champions Guide. For educational use. Not affiliated with Nintendo or The Pokémon Company.</p>' +
            '      <span class="mono site-footer__patch" aria-label="Game version">Champions · ' + window.PCG_PATCH + '</span>' +
            '    </div>' +
            '  </div>' +
            '</footer>';

        if (!document.getElementById('main-header')) {
            var skipEl = document.getElementById('skip-to-content');
            if (skipEl) skipEl.insertAdjacentHTML('afterend', headerHTML);
            else body.insertAdjacentHTML('afterbegin', headerHTML);
        }
        if (!document.querySelector('footer')) body.insertAdjacentHTML('beforeend', footerHTML);

        /* Optional accounts: a small script adds the Sign in button; the Firebase SDK itself loads only when someone signs in. */
        if (!window.PCGAccountUI && !document.querySelector('script[data-pcg-account]')) {
            var acct = document.createElement('script'); acct.src = prefix + 'js/account/account-ui.js?v=2'; acct.defer = true; acct.setAttribute('data-pcg-account', '1'); document.body.appendChild(acct);
        }

        /* Skip-link target */
        var main = document.getElementById('main-content') || document.querySelector('main');
        if (!main) main = document.querySelector('body > section, body > .container, body > div');
        if (main) {
            if (!main.id) main.id = 'main-content';
            if (!main.hasAttribute('tabindex')) main.setAttribute('tabindex', '-1');
        } else {
            var sentinel = document.createElement('div');
            sentinel.id = 'main-content';
            sentinel.setAttribute('tabindex', '-1');
            sentinel.setAttribute('aria-hidden', 'true');
            var hdr = document.getElementById('main-header');
            if (hdr && hdr.nextSibling) hdr.parentNode.insertBefore(sentinel, hdr.nextSibling);
            else body.insertAdjacentElement('afterbegin', sentinel);
        }

        /* Mobile menu */
        var menuToggle = document.getElementById('menu-toggle');
        var nav = document.getElementById('primary-nav');
        var navLinks = Array.prototype.slice.call(nav.querySelectorAll('a'));
        navLinks.forEach(function (a, i) { a.style.setProperty('--i', i); });

        function setMenuOpen(open) {
            menuToggle.classList.toggle('active', open);
            nav.classList.toggle('active', open);
            menuToggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            menuToggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
            if (window.PCGScrollLock) { if (open) window.PCGScrollLock.acquire('nav'); else window.PCGScrollLock.release('nav'); }
        }
        menuToggle.addEventListener('click', function () { setMenuOpen(!nav.classList.contains('active')); });
        navLinks.forEach(function (a) {
            a.addEventListener('click', function (e) {
                if (window.innerWidth <= 1040 && !nav.classList.contains('active')) {
                    e.preventDefault();
                    e.stopPropagation();
                    return;
                }
                setMenuOpen(false);
            });
        });
        document.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' && nav.classList.contains('active')) { setMenuOpen(false); menuToggle.focus(); }
        });
        window.matchMedia('(min-width: 1041px)').addEventListener('change', function (e) { if (e.matches) setMenuOpen(false); });

        /* Active page */
        var isDexAlias = /\/(movedex|itemdex|abilitydex)\//.test(path);
        var isSubPage = SUB_DIRS.some(function (d) { return path.indexOf(d) !== -1; });
        var topLinks = Array.prototype.slice.call(nav.querySelectorAll('.nav-top-link'));
        var current = null;
        topLinks.forEach(function (link) {
            var page = link.getAttribute('data-page');
            var match = false;
            if (page === 'home') match = !isSubPage;
            else if (page === 'pokedex') match = path.indexOf('/pokedex/') !== -1 || path.indexOf('/pokemon/') !== -1 || isDexAlias;
            else if (page === 'builds') match = path.indexOf('/builds/') !== -1 || path.indexOf('/teambuilder/') !== -1;
            else if (page === 'calc') match = path.indexOf('/calc/') !== -1 || path.indexOf('/compare/') !== -1 || path.indexOf('/counter/') !== -1;
            else match = path.indexOf('/' + page + '/') !== -1;
            if (match) {
                link.classList.add('is-active');
                link.setAttribute('aria-current', 'page');
                current = link;
            }
        });
        nav.querySelectorAll('.nav-dropdown a[data-sub]').forEach(function (subLink) {
            var sub = subLink.getAttribute('data-sub');
            if (path.indexOf('/' + sub + '/') !== -1) {
                subLink.classList.add('is-active');
                subLink.setAttribute('aria-current', 'page');
            }
        });

        /* Sliding indicator behind the active / hovered top-level link */
        var pill = document.createElement('span');
        pill.className = 'nav-pill';
        pill.setAttribute('aria-hidden', 'true');
        nav.appendChild(pill);

        function placePill(el, hover) {
            if (!el || window.innerWidth <= 1040) { pill.classList.remove('is-ready'); nav.classList.remove('has-pill'); return; }
            var navRect = nav.getBoundingClientRect();
            var elRect = el.getBoundingClientRect();
            nav.classList.add('has-pill');
            pill.style.width = elRect.width + 'px';
            pill.style.transform = 'translateX(' + (elRect.left - navRect.left) + 'px)';
            pill.classList.toggle('is-hover', !!hover && el !== current);
            pill.classList.add('is-ready');
        }
        function restorePill() { placePill(current, false); }
        topLinks.forEach(function (a) {
            var holder = a.closest('.nav-group') || a;
            holder.addEventListener('mouseenter', function () { placePill(a, true); });
            a.addEventListener('focus', function () { placePill(a, true); });
        });
        nav.addEventListener('mouseleave', restorePill);
        nav.addEventListener('focusout', function (e) { if (!nav.contains(e.relatedTarget)) restorePill(); });
        window.addEventListener('resize', restorePill);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(restorePill);
        // First placement should not slide in from the left edge
        pill.style.transition = 'none';
        restorePill();
        requestAnimationFrame(function () { requestAnimationFrame(function () { pill.style.transition = ''; }); });

        /* Header surface on scroll */
        var header = document.getElementById('main-header');
        function onScroll() { header.classList.toggle('scrolled', window.scrollY > 8); }
        window.addEventListener('scroll', onScroll, { passive: true });
        onScroll();

        /* Theme toggle + quick settings */
        var themeBtn = document.getElementById('theme-toggle');
        function syncThemeBtn() {
            var light = document.documentElement.getAttribute('data-theme') === 'light';
            themeBtn.setAttribute('aria-label', light ? 'Switch to a dark theme' : 'Switch to a light theme');
        }
        syncThemeBtn();
        themeBtn.addEventListener('click', function (e) {
            window.PCGTheme.toggleMode(e);
            setTimeout(syncThemeBtn, 80);
        });
        var mobileThemeBtn = document.getElementById('mobile-theme-btn');
        if (mobileThemeBtn) mobileThemeBtn.addEventListener('click', function (e) {
            window.PCGTheme.toggleMode(e);
            setTimeout(syncThemeBtn, 80);
        });
        if (window.PCGTheme) window.PCGTheme.onChange(syncThemeBtn);

        var quickBtn = document.getElementById('quick-settings');
        quickBtn.addEventListener('click', function () { window.PCGOpenSettings(quickBtn); });
        var searchBtn = document.getElementById('global-search-btn');
        var searchKbd = document.getElementById('search-kbd');
        if (searchKbd && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || '')) {
            searchKbd.textContent = '⌘ K';
            searchBtn.title = 'Search (⌘K)';
        }
        if (searchBtn) {
            searchBtn.addEventListener('click', function () { window.PCGOpenSearch(searchBtn); });
            /* Warm the module and data the moment someone shows intent */
            var warm = function () { ensureSearch().then(function (api) { api.preload(); }).catch(function () {}); };
            searchBtn.addEventListener('pointerenter', warm, { once: true });
            searchBtn.addEventListener('focus', warm, { once: true });
        }
        var footerLink = document.getElementById('footer-settings-link');
        if (footerLink) footerLink.addEventListener('click', function (e) { e.preventDefault(); window.PCGOpenSettings(footerLink); });
        var idle = window.requestIdleCallback || function (fn) { setTimeout(fn, 1200); };
        idle(function () { ensureSettings().catch(function () {}); });

        /* Scroll reveal: stagger siblings so grids arrive as a sequence */
        var faders = Array.prototype.slice.call(document.querySelectorAll('.fade-in'));
        var groups = new Map();
        faders.forEach(function (el) {
            var list = groups.get(el.parentElement) || [];
            list.push(el); groups.set(el.parentElement, list);
        });
        groups.forEach(function (list) {
            list.forEach(function (el, i) { el.style.setProperty('--d', Math.min(i, 8) * 70 + 'ms'); });
        });

        if (reduce) {
            faders.forEach(function (el) { el.classList.add('appear'); });
        } else {
            var io = new IntersectionObserver(function (entries, obs) {
                entries.forEach(function (entry) {
                    if (!entry.isIntersecting) return;
                    entry.target.classList.add('appear');
                    obs.unobserve(entry.target);
                });
            }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
            faders.forEach(function (el) {
                io.observe(el);
                var r = el.getBoundingClientRect();
                if (r.top < window.innerHeight * 0.95 && r.bottom > 0) el.classList.add('appear');
            });
        }

        /* Stagger stat bars as dynamic content renders */
        if (!reduce && 'MutationObserver' in window) {
            var BAR_SEL = '.stat-bar-fill, .stat-fill-mini, .modal-stat-bar, .stat-fill, .hp-fill, .bar-fill';
            var pending = new Set(), scheduled = false;
            var flush = function () {
                scheduled = false;
                pending.forEach(function (node) {
                    var bars = node.matches && node.matches(BAR_SEL) ? [node] : [];
                    if (node.querySelectorAll) bars = bars.concat(Array.prototype.slice.call(node.querySelectorAll(BAR_SEL)));
                    bars.forEach(function (bar) {
                        if (bar.dataset.barStaggered) return;
                        bar.dataset.barStaggered = '1';
                        var row = bar.closest('.stat-row, .modal-stat-row');
                        var idx = row && row.parentElement ? Array.prototype.indexOf.call(row.parentElement.children, row) : 0;
                        bar.style.setProperty('--bar-i', Math.min(idx, 10));
                    });
                });
                pending.clear();
            };
            new MutationObserver(function (muts) {
                muts.forEach(function (m) {
                    m.addedNodes.forEach(function (n) { if (n.nodeType === 1) pending.add(n); });
                });
                if (!scheduled && pending.size) { scheduled = true; requestAnimationFrame(flush); }
            }).observe(body, { childList: true, subtree: true });
        }
    });
})();

/* Tool cards: cursor-follow glow */
document.addEventListener('pointermove', function (e) {
    var card = e.target.closest && e.target.closest('.home-tool-card');
    if (!card) return;
    var r = card.getBoundingClientRect();
    card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
    card.style.setProperty('--my', (e.clientY - r.top) + 'px');
}, { passive: true });
