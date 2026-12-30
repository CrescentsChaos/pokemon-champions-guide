/**
 * Shared building blocks for the profile page: DOM helper, formatting, sprites and avatars, rank crest, SVG charts, loading/empty/error states, dialogs.
 * Exposes window.PCGPUI. No data access here.
 */
(function (root) {
    'use strict';
    var doc = root.document; var SVGNS = 'http://www.w3.org/2000/svg';
    var UI = {};

    // ------------------------------------------------------------------ DOM
    function h(tag, attrs, kids) {
        var e = doc.createElement(tag);
        if (attrs) Object.keys(attrs).forEach(function (k) {
            var v = attrs[k]; if (v === null || v === undefined || v === false) return;
            if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k === 'html') throw new Error('html is not allowed');
            else if (k === 'on') Object.keys(v).forEach(function (ev) { e.addEventListener(ev, v[ev]); });
            else if (k === 'style') e.setAttribute('style', v); else if (v === true) e.setAttribute(k, ''); else e.setAttribute(k, String(v));
        });
        add(e, kids); return e;
    }
    function add(e, kids) { if (kids === null || kids === undefined || kids === false) return; (Array.isArray(kids) ? kids : [kids]).forEach(function (k) { if (k === null || k === undefined || k === false) return; if (Array.isArray(k)) add(e, k); else e.appendChild(typeof k === 'object' ? k : doc.createTextNode(String(k))); }); }
    function svg(tag, attrs, kids) {
        var e = doc.createElementNS(SVGNS, tag); Object.keys(attrs || {}).forEach(function (k) { e.setAttribute(k, String(attrs[k])); });
        (kids || []).forEach(function (c) { if (c) e.appendChild(c); }); return e;
    }
    UI.h = h; UI.svg = svg; UI.clear = function (n) { while (n.firstChild) n.removeChild(n.firstChild); return n; };

    // ------------------------------------------------------------------ formatting
    UI.num = function (n) { return n === null || n === undefined || isNaN(n) ? '\u2013' : Number(n).toLocaleString(); };
    UI.pct = function (n, d) { return n === null || n === undefined || isNaN(n) ? '\u2013' : (Math.round(n * Math.pow(10, d == null ? 1 : d)) / Math.pow(10, d == null ? 1 : d)) + '%'; };
    UI.dur = function (s) { if (!s) return '\u2013'; var m = Math.floor(s / 60), x = s % 60; return m ? m + 'm ' + (x < 10 ? '0' : '') + x + 's' : x + 's'; };
    UI.date = function (ts, withTime) { if (!ts) return '\u2013'; try { return new Date(ts).toLocaleString(undefined, withTime ? { dateStyle: 'medium', timeStyle: 'short' } : { dateStyle: 'medium' }); } catch (e) { return ''; } };
    UI.ago = function (ts) {
        if (!ts) return 'never'; var s = Math.max(0, Math.round((Date.now() - ts) / 1000));
        if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s / 60) + ' min ago'; if (s < 86400) return Math.floor(s / 3600) + ' h ago'; if (s < 86400 * 30) return Math.floor(s / 86400) + ' d ago'; return UI.date(ts);
    };
    UI.signed = function (n) { return (n > 0 ? '+' : n < 0 ? '\u2212' : '\u00b1') + Math.abs(n); };
    UI.plural = function (n, w, p) { return n + ' ' + (n === 1 ? w : (p || w + 's')); };
    UI.formatName = function (id) { return { 'champions-doubles': 'Champions Doubles', 'anything-goes': 'Anything Goes', custom: 'Custom rules', singles: 'Singles 3v3', 'singles-6v6': 'Singles 6v6' }[id] || String(id || '').replace(/-/g, ' '); };
    UI.modeName = function (m) { return { ranked: 'Ranked online', casual: 'Casual online', private: 'Private room', 'ai-ranked': 'Ranked vs AI', practice: 'Practice vs AI' }[m] || m; };
    UI.resName = function (r) { return r === 'w' ? 'Win' : r === 'l' ? 'Loss' : 'Draw'; };
    UI.ARCH = (root.PCGAnalysis && root.PCGAnalysis.TAG_NAMES) || {};

    // ------------------------------------------------------------------ sprites, avatars
    UI.spriteUrl = function (name, opts) {
        var MS = root.MegaSprites; if (MS && MS.spriteUrl) { try { return MS.spriteUrl(name, opts || {}); } catch (e) { /* fall through */ } }
        return 'https://play.pokemonshowdown.com/sprites/gen5/' + String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '') + '.png';
    };
    UI.sprite = function (name, cls, opts) {
        var img = h('img', { src: UI.spriteUrl(name, opts), alt: '', class: cls || 'pf-spr', loading: 'lazy', decoding: 'async' });
        var MS = root.MegaSprites; img.addEventListener('error', function () { if (MS && MS.spriteError) MS.spriteError(img, name, opts || {}); else img.style.visibility = 'hidden'; });
        return img;
    };
    var AV_COLORS = ['#e5484d', '#3e63dd', '#30a46c', '#f76b15', '#8e4ec6', '#12a594', '#d6409f', '#978365'];
    UI.hash = function (s) { var x = 7; String(s || '').split('').forEach(function (c) { x = (Math.imul(x, 31) + c.charCodeAt(0)) >>> 0; }); return x; };
    /** avatar: { t: 'mon' | 'trainer' | 'initial', id } */
    UI.avatar = function (name, avatar, size, uid) {
        var box = h('span', { class: 'pf-av', style: 'width:' + (size || 48) + 'px;height:' + (size || 48) + 'px;--av:' + AV_COLORS[UI.hash(uid || name) % AV_COLORS.length], 'aria-hidden': 'true' });
        var letter = function () { UI.clear(box); box.appendChild(h('b', { text: String(name || '?').trim().slice(0, 1).toUpperCase() || '?' })); };
        if (avatar && avatar.t === 'mon' && avatar.id) { var im = UI.sprite(avatar.id, 'pf-av-img'); im.addEventListener('error', letter); box.appendChild(im); }
        else if (avatar && avatar.t === 'trainer' && avatar.id && /^[a-z0-9-]{1,30}$/.test(avatar.id)) { var t = h('img', { src: 'https://play.pokemonshowdown.com/sprites/trainers/' + avatar.id + '.png', alt: '', class: 'pf-av-img', loading: 'lazy' }); t.addEventListener('error', letter); box.appendChild(t); }
        else letter();
        return box;
    };
    UI.TRAINERS = ['red', 'blue', 'leaf', 'lance', 'steven', 'cynthia', 'n', 'iris', 'diantha', 'leon', 'blue-gen3', 'red-gen3'];

    // ------------------------------------------------------------------ rank
    UI.tier = function (rating) { var E = root.PCGElo; return E ? E.tierOf(rating) : { name: 'Youngster', color: '#9aa3b2', min: 0, next: null }; };
    UI.tierBadge = function (rating) { var t = UI.tier(rating); return h('span', { class: 'pf-tier', style: '--tier:' + t.color, text: t.name }); };
    UI.crest = function (rating, size) {
        var t = UI.tier(rating), s = size || 84;
        var shield = svg('svg', { viewBox: '0 0 100 112', width: s, height: s * 1.12, role: 'img', 'aria-label': t.name + ' rank' }, [
            svg('path', { d: 'M50 4 L92 18 V54 C92 82 72 100 50 108 C28 100 8 82 8 54 V18 Z', fill: t.color, opacity: '.18', stroke: t.color, 'stroke-width': '4' }),
            svg('path', { d: 'M50 16 L80 26 V54 C80 74 66 88 50 95 C34 88 20 74 20 54 V26 Z', fill: 'none', stroke: t.color, 'stroke-width': '2', opacity: '.7' }),
            (function () { var n = Math.max(0, root.PCGElo ? root.PCGElo.TIERS.indexOf(root.PCGElo.TIERS.filter(function (x) { return x.name === t.name; })[0]) : 0); var pts = []; for (var i = 0; i < n; i++) pts.push(svg('circle', { cx: 50 + (i - (n - 1) / 2) * 11, cy: 40, r: 3.6, fill: t.color })); return svg('g', {}, pts); })(),
            (function () { var e = svg('text', { x: 50, y: 70, 'text-anchor': 'middle', 'font-size': '15', 'font-weight': '800', fill: t.color }); e.textContent = t.name.toUpperCase(); return e; })()]);
        return h('span', { class: 'pf-crest' }, shield);
    };

    // ------------------------------------------------------------------ charts (SVG, no libraries)
    /** points: [{x: number|ts, y: number, label?}]; options: { w, h, fmtX, fmtY, color, area, label } */
    UI.lineChart = function (points, o) {
        o = o || {}; var W = o.w || 640, H = o.h || 200, padL = 40, padR = 12, padT = 12, padB = 24;
        if (points.length < 2) return null;
        var xs = points.map(function (p) { return p.x; }), ys = points.map(function (p) { return p.y; });
        var minX = Math.min.apply(null, xs), maxX = Math.max.apply(null, xs), minY = Math.min.apply(null, ys), maxY = Math.max.apply(null, ys);
        if (o.min !== undefined) minY = Math.min(minY, o.min); if (maxY === minY) { maxY += 5; minY -= 5; } var padY = (maxY - minY) * 0.1; minY -= padY; maxY += padY; if (maxX === minX) maxX += 1;
        var X = function (v) { return padL + (v - minX) / (maxX - minX) * (W - padL - padR); }, Y = function (v) { return padT + (1 - (v - minY) / (maxY - minY)) * (H - padT - padB); };
        var color = o.color || 'var(--primary-red, #e5484d)'; var kids = [];
        for (var g = 0; g <= 3; g++) { var gv = minY + (maxY - minY) * g / 3; kids.push(svg('line', { x1: padL, x2: W - padR, y1: Y(gv), y2: Y(gv), stroke: 'currentColor', 'stroke-opacity': '.12' })); var t = svg('text', { x: padL - 6, y: Y(gv) + 4, 'text-anchor': 'end', 'font-size': '10', fill: 'currentColor', 'fill-opacity': '.6' }); t.textContent = (o.fmtY || Math.round)(gv); kids.push(t); }
        var line = points.map(function (p, i) { return (i ? 'L' : 'M') + X(p.x).toFixed(1) + ' ' + Y(p.y).toFixed(1); }).join(' ');
        if (o.area !== false) kids.push(svg('path', { d: line + ' L' + X(maxX).toFixed(1) + ' ' + (H - padB) + ' L' + X(minX).toFixed(1) + ' ' + (H - padB) + ' Z', fill: color, opacity: '.12' }));
        kids.push(svg('path', { d: line, fill: 'none', stroke: color, 'stroke-width': '2.4', 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
        points.forEach(function (p) { var c = svg('circle', { cx: X(p.x), cy: Y(p.y), r: points.length > 60 ? 2 : 3.4, fill: color }); var tt = svg('title', {}); tt.textContent = (p.label || ((o.fmtY || Math.round)(p.y))) + (o.fmtX ? ' \u00b7 ' + o.fmtX(p.x) : ''); c.appendChild(tt); kids.push(c); });
        [minX, maxX].forEach(function (v, i) { var t = svg('text', { x: i ? W - padR : padL, y: H - 6, 'text-anchor': i ? 'end' : 'start', 'font-size': '10', fill: 'currentColor', 'fill-opacity': '.6' }); t.textContent = o.fmtX ? o.fmtX(v) : String(v); kids.push(t); });
        var s = svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'pf-chart', role: 'img', 'aria-label': o.label || 'Chart' }, kids); return s;
    };
    /** items: [{label, value, sub?, color?}] horizontal bars scaled to max (or o.max) */
    UI.bars = function (items, o) {
        o = o || {}; var max = o.max || Math.max.apply(null, items.map(function (i) { return i.value; }).concat([1]));
        return h('ul', { class: 'pf-bars' }, items.map(function (i) {
            return h('li', {}, [h('span', { class: 'pf-bar-l', text: i.label }), h('span', { class: 'pf-bar-t', role: 'img', 'aria-label': i.label + ' ' + (i.text || i.value) }, h('i', { style: 'width:' + Math.max(2, Math.round(i.value / max * 100)) + '%' + (i.color ? ';background:' + i.color : '') })), h('span', { class: 'pf-bar-v', text: i.text != null ? i.text : String(i.value) })]);
        }));
    };
    UI.donut = function (w, l, d, size) {
        size = size || 120; var n = w + l + d; var r = 44, c = 2 * Math.PI * r;
        var parts = n ? [[w, '#30a46c'], [l, '#e5484d'], [d, '#978365']] : []; var off = 0; var kids = [svg('circle', { cx: 60, cy: 60, r: r, fill: 'none', stroke: 'currentColor', 'stroke-opacity': '.12', 'stroke-width': 14 })];
        parts.forEach(function (p) { if (!p[0]) return; var len = p[0] / n * c; kids.push(svg('circle', { cx: 60, cy: 60, r: r, fill: 'none', stroke: p[1], 'stroke-width': 14, 'stroke-dasharray': len + ' ' + (c - len), 'stroke-dashoffset': -off, transform: 'rotate(-90 60 60)' })); off += len; });
        var t = svg('text', { x: 60, y: 66, 'text-anchor': 'middle', 'font-size': '20', 'font-weight': '800', fill: 'currentColor' }); t.textContent = n ? Math.round((w + 0.5 * d) / n * 100) + '%' : '\u2013'; kids.push(t);
        return svg('svg', { viewBox: '0 0 120 120', width: size, height: size, class: 'pf-donut', role: 'img', 'aria-label': w + ' wins, ' + l + ' losses, ' + d + ' draws' }, kids);
    };
    UI.spark = function (vals, color) {
        if (vals.length < 2) return null; var W = 120, H = 32, min = Math.min.apply(null, vals), max = Math.max.apply(null, vals); if (max === min) { max++; min--; }
        var d = vals.map(function (v, i) { return (i ? 'L' : 'M') + (i * (W - 4) / (vals.length - 1) + 2).toFixed(1) + ' ' + (H - 3 - (v - min) / (max - min) * (H - 6)).toFixed(1); }).join(' ');
        return svg('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'pf-spark', 'aria-hidden': 'true' }, [svg('path', { d: d, fill: 'none', stroke: color || 'currentColor', 'stroke-width': '2' })]);
    };

    // ------------------------------------------------------------------ states
    UI.skeleton = function (n) { var l = []; for (var i = 0; i < (n || 3); i++) l.push(h('div', { class: 'pf-skel', style: 'height:' + (i ? 70 : 110) + 'px' })); return h('div', { class: 'pf-skels', role: 'status', 'aria-label': 'Loading' }, l); };
    UI.empty = function (title, text, action) { return h('div', { class: 'pf-empty' }, [h('div', { class: 'pf-empty-ico', 'aria-hidden': 'true' }, svg('svg', { viewBox: '0 0 24 24', width: 32, height: 32, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [svg('path', { d: 'M3 13l3-8h12l3 8v6H3z' }), svg('path', { d: 'M3 13h5l1.5 3h5l1.5-3h5' })])), h('strong', { text: title }), text ? h('p', { text: text }) : null, action || null]); };
    UI.error = function (msg, retry) { return h('div', { class: 'pf-error', role: 'alert' }, [h('strong', { text: 'Something went wrong' }), h('p', { text: msg }), retry ? UI.btn('Try again', retry) : null]); };
    UI.btn = function (text, fn, cls, attrs) { return h('button', Object.assign({ type: 'button', class: 'pf-btn' + (cls ? ' ' + cls : ''), on: { click: fn } }, attrs || {}), text); };
    UI.link = function (text, href, cls) { return h('a', { class: 'pf-btn' + (cls ? ' ' + cls : ''), href: href }, text); };
    UI.card = function (title, body, opts) { opts = opts || {}; return h('section', { class: 'pf-card' + (opts.cls ? ' ' + opts.cls : '') }, [title || opts.actions ? h('header', { class: 'pf-card-h' }, [title ? h('h3', { text: title }) : null, opts.actions || null]) : null, body]); };
    UI.stat = function (label, value, sub, cls) { return h('div', { class: 'pf-stat' + (cls ? ' ' + cls : '') }, [h('span', { class: 'pf-stat-l', text: label }), h('strong', { text: value }), sub ? h('small', { text: sub }) : null]); };
    UI.toast = function (text, bad) {
        var A = root.PCGAccountUI; if (A && A.toast) { A.toast(text, bad); return; }
        var t = h('div', { class: 'pf-toast' + (bad ? ' bad' : ''), role: 'status', text: text }); doc.body.appendChild(t); setTimeout(function () { t.remove(); }, 4000);
    };
    UI.copy = function (text, ok) { var done = function () { UI.toast(ok || 'Copied.'); }; var n = root.navigator; if (n && n.clipboard && n.clipboard.writeText) n.clipboard.writeText(text).then(done, function () { root.prompt('Copy this:', text); }); else root.prompt('Copy this:', text); };
    UI.download = function (name, text, type) { var b = new root.Blob([text], { type: type || 'text/plain' }); var u = root.URL.createObjectURL(b); var a = h('a', { href: u, download: name }); doc.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { root.URL.revokeObjectURL(u); }, 500); };

    /** Modal dialog with Escape to close, focus return and a simple focus trap. Returns { close, body }. */
    UI.modal = function (title, body, actions, opts) {
        opts = opts || {}; var prev = doc.activeElement; var back = h('div', { class: 'pf-modal-back' }); var box = h('div', { class: 'pf-modal' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' });
        function close() { doc.removeEventListener('keydown', key, true); back.remove(); if (prev && prev.focus) prev.focus(); if (opts.onClose) opts.onClose(); }
        function key(e) {
            if (e.key === 'Escape') { e.stopPropagation(); close(); return; }
            if (e.key !== 'Tab') return; var f = box.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])'); if (!f.length) return;
            var first = f[0], last = f[f.length - 1]; if (e.shiftKey && doc.activeElement === first) { e.preventDefault(); last.focus(); } else if (!e.shiftKey && doc.activeElement === last) { e.preventDefault(); first.focus(); }
        }
        box.appendChild(h('header', {}, [h('h3', { text: title }), h('button', { type: 'button', class: 'pf-x', 'aria-label': 'Close', on: { click: close }, text: '\u00d7' })])); box.appendChild(h('div', { class: 'pf-modal-body' }, body));
        if (actions) box.appendChild(h('footer', {}, actions(close)));
        back.appendChild(box); back.addEventListener('mousedown', function (e) { if (e.target === back) close(); }); doc.body.appendChild(back); doc.addEventListener('keydown', key, true);
        var af = box.querySelector('[data-autofocus]') || box; setTimeout(function () { try { af.focus(); } catch (e) { /* ignore */ } }, 0);
        return { close: close, box: box };
    };
    UI.field = function (label, input, hint) { return h('label', { class: 'pf-field' }, [h('span', { text: label }), input, hint ? h('small', { text: hint }) : null]); };
    UI.select = function (options, value, onChange, attrs) { var s = h('select', Object.assign({ class: 'pf-input' }, attrs || {}), options.map(function (o) { return h('option', { value: o[0], selected: o[0] === value ? true : null, text: o[1] }); })); if (onChange) s.addEventListener('change', function () { onChange(s.value); }); return s; };
    root.PCGPUI = UI;
})(window);
