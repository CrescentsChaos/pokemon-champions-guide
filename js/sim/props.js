/**
 * Battlefield props: the pictures and effects that sit on the battle scene (weather, terrain, rooms, side conditions).
 * No DOM here, so it is unit-tested in Node. UMD: Node (require) and browser (window.Sim.Props).
 *
 * HOW TO ADD YOUR OWN ART (see assets/props/README.md):
 *   1. Drop an image (png / webp / svg / gif) into assets/props/.
 *   2. Point a prop at it, either by naming the file in assets/props/props.json ("overrides") or by editing DEFAULTS below.
 *   3. Missing or broken images never break the battle: the scene shows a dashed, labelled placeholder box instead.
 *
 * A prop definition:
 *   key     unique id (also the default file name: assets/props/<key>.svg)
 *   file    file inside assets/props/ (optional; default tries <key>.png, .webp, .gif, .jpg, then the <key>.svg placeholder)
 *   layer   'sky' (behind hills) | 'back' (behind the platforms) | 'floor' (on the ground, behind Pokemon) | 'front' (in front of Pokemon, behind the HUD)
 *   x,y,w,h position and size as % of the battle scene (x/y = top-left corner). h defaults to w * hRatio.
 *   ar      the image's width / height (e.g. 1584 / 672). When set, h is computed from it so the art is never squashed or stretched (the scene is 8:5).
 *   anim    'none' | 'float' | 'pulse' | 'spin' | 'sway' | 'drift' | 'flash'
 *   when    when it shows (see matches()); omitted = always
 *   sides   true: one copy per side, placed with pos.own / pos.foe (foe copy is mirrored when flip is true)
 *   label   text on the placeholder box
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.Props = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const LAYERS = ['sky', 'back', 'floor', 'front'];
    const ANIMS = ['none', 'float', 'pulse', 'spin', 'sway', 'drift', 'flash'];
    const WEATHERS = ['sun', 'rain', 'sand', 'snow', 'hail', 'strongwinds'];
    const TERRAINS = ['electric', 'grassy', 'misty', 'psychic'];
    const ROOMS = ['trickRoom', 'gravity', 'wonderRoom', 'magicRoom'];
    const SIDE_CONDS = ['tailwind', 'reflect', 'lightScreen', 'auroraVeil', 'safeguard', 'stealthRock', 'spikes', 'toxicSpikes', 'stickyWeb'];

    const LAYERED = ['spikes', 'toxicSpikes']; // side conditions where the stored number is a layer count (the others store turns left)
    const SCENE_AR = 8 / 5; // .bx-scene { aspect-ratio: 8 / 5 }: 1% of the width is 1.6% of the height
    const ART_AR = 1584 / 672; // the supplied terrain / tailwind art
    const P = (key, def) => Object.assign({ key, layer: 'floor', anim: 'none', hRatio: 1, opacity: 1 }, def);
    /** Side props: pos.own is the bottom-right (your) platform, pos.foe the upper-left (opponent) platform. */
    const S = (key, cond, layer, own, foe, extra) => P(key, Object.assign({ layer, sides: true, flip: true, when: { cond }, pos: { own, foe }, label: key }, extra));

    const DEFAULTS = [
        // ---- weather (sky layer, sits behind the hills; one prop per weather)
        P('weather-sun', { layer: 'sky', x: 6, y: 4, w: 14, anim: 'pulse', when: { weather: 'sun' }, label: 'SUN' }),
        P('weather-rain', { layer: 'sky', x: 8, y: 0, w: 64, hRatio: 0.3, anim: 'drift', when: { weather: 'rain' }, label: 'RAIN CLOUD' }),
        P('weather-sand', { layer: 'sky', x: 0, y: 6, w: 70, hRatio: 0.3, anim: 'drift', when: { weather: 'sand' }, label: 'SAND CLOUD' }),
        P('weather-snow', { layer: 'sky', x: 10, y: 0, w: 60, hRatio: 0.3, anim: 'drift', when: { weather: 'snow' }, label: 'SNOW CLOUD' }),
        P('weather-hail', { layer: 'sky', x: 10, y: 0, w: 60, hRatio: 0.3, anim: 'drift', when: { weather: 'hail' }, label: 'HAIL CLOUD' }),
        P('weather-strongwinds', { layer: 'sky', x: 4, y: 8, w: 40, hRatio: 0.35, anim: 'sway', when: { weather: 'strongwinds' }, label: 'STRONG WIND' }),
        // ---- terrain (on the floor; covers both platforms)
        P('terrain-electric', { layer: 'floor', x: 40, y: 31, w: 50, ar: ART_AR, anim: 'none', when: { terrain: 'electric' }, label: 'ELECTRIC TERRAIN' }),
        P('terrain-grassy', { layer: 'floor', x: 36, y: 38, w: 56, hRatio: 0.2, when: { terrain: 'grassy' }, label: 'GRASSY TERRAIN', opacity: 0.9 }),
        P('terrain-misty', { layer: 'floor', x: 36, y: 38, w: 56, hRatio: 0.2, anim: 'drift', when: { terrain: 'misty' }, label: 'MISTY TERRAIN', opacity: 0.9 }),
        P('terrain-psychic', { layer: 'floor', x: 36, y: 38, w: 56, hRatio: 0.2, anim: 'pulse', when: { terrain: 'psychic' }, label: 'PSYCHIC TERRAIN', opacity: 0.9 }),
        P('terrain-electric-own', { layer: 'floor', x: -1, y: 70, w: 56, ar: ART_AR, anim: 'flash', when: { terrain: 'electric' }, label: 'ELECTRIC TERRAIN' }),
        P('terrain-grassy-own', { layer: 'floor', x: -4, y: 80, w: 62, hRatio: 0.2, when: { terrain: 'grassy' }, label: 'GRASSY TERRAIN', opacity: 0.9 }),
        P('terrain-misty-own', { layer: 'floor', x: -4, y: 80, w: 62, hRatio: 0.2, anim: 'drift', when: { terrain: 'misty' }, label: 'MISTY TERRAIN', opacity: 0.9 }),
        P('terrain-psychic-own', { layer: 'floor', x: -4, y: 80, w: 62, hRatio: 0.2, anim: 'pulse', when: { terrain: 'psychic' }, label: 'PSYCHIC TERRAIN', opacity: 0.9 }),
        // ---- rooms (in front of the Pokemon, behind the HUD; several can be active at once)
        P('room-trickRoom', { layer: 'front', x: 42, y: 2, w: 14, anim: 'spin', when: { room: 'trickRoom' }, label: 'TRICK ROOM' }),
        P('room-gravity', { layer: 'front', x: 58, y: 2, w: 12, anim: 'float', when: { room: 'gravity' }, label: 'GRAVITY' }),
        P('room-wonderRoom', { layer: 'front', x: 42, y: 20, w: 12, anim: 'spin', when: { room: 'wonderRoom' }, label: 'WONDER ROOM' }),
        P('room-magicRoom', { layer: 'front', x: 58, y: 20, w: 12, anim: 'pulse', when: { room: 'magicRoom' }, label: 'MAGIC ROOM' }),
        // ---- side conditions (one copy per side)
        S('side-tailwind', 'tailwind', 'floor', { x: 2, y: 52, w: 46, ar: ART_AR }, { x: 50, y: 18, w: 40, ar: ART_AR }, { anim: 'drift', opacity: 0.92 }),
        S('side-reflect', 'reflect', 'front', { x: 2, y: 54, w: 56, hRatio: 0.5 }, { x: 40, y: 18, w: 50, hRatio: 0.4 }, { anim: 'pulse', opacity: 0.8 }),
        S('side-lightScreen', 'lightScreen', 'front', { x: 2, y: 54, w: 56, hRatio: 0.5 }, { x: 40, y: 18, w: 50, hRatio: 0.4 }, { anim: 'pulse', opacity: 0.8 }),
        S('side-auroraVeil', 'auroraVeil', 'front', { x: 2, y: 54, w: 56, hRatio: 0.5 }, { x: 40, y: 18, w: 50, hRatio: 0.4 }, { anim: 'sway', opacity: 0.8 }),
        S('side-safeguard', 'safeguard', 'back', { x: 0, y: 70, w: 60, hRatio: 0.35 }, { x: 38, y: 32, w: 54, hRatio: 0.3 }, { anim: 'pulse', opacity: 0.7 }),
        S('side-stealthRock', 'stealthRock', 'floor', { x: 40, y: 86, w: 8 }, { x: 46, y: 47, w: 6 }),
        S('side-spikes', 'spikes', 'floor', { x: 28, y: 90, w: 8 }, { x: 62, y: 49, w: 6 }),
        S('side-toxicSpikes', 'toxicSpikes', 'floor', { x: 18, y: 90, w: 8 }, { x: 72, y: 49, w: 6 }),
        S('side-stickyWeb', 'stickyWeb', 'floor', { x: 6, y: 86, w: 12 }, { x: 80, y: 46, w: 9 })
    ];

    const state = { base: '../assets/props/', defs: [], disabled: new Set(), overrides: {}, extra: [], enabled: true };

    /** Merge a user config (assets/props/props.json or window.SIM_PROPS). Safe to call several times; later calls win. */
    function configure(cfg) {
        if (!cfg || typeof cfg !== 'object') return api;
        if (typeof cfg.base === 'string' && cfg.base) state.base = /\/$/.test(cfg.base) ? cfg.base : cfg.base + '/';
        if (typeof cfg.enabled === 'boolean') state.enabled = cfg.enabled;
        (Array.isArray(cfg.disable) ? cfg.disable : []).forEach((k) => state.disabled.add(String(k)));
        (Array.isArray(cfg.enable) ? cfg.enable : []).forEach((k) => state.disabled.delete(String(k)));
        if (cfg.overrides && typeof cfg.overrides === 'object') Object.keys(cfg.overrides).forEach((k) => { state.overrides[k] = Object.assign({}, state.overrides[k], cfg.overrides[k]); });
        (Array.isArray(cfg.props) ? cfg.props : []).forEach((d) => { if (d && typeof d.key === 'string') state.extra = state.extra.filter((x) => x.key !== d.key).concat([Object.assign({ layer: 'floor', anim: 'none', hRatio: 1, opacity: 1 }, d)]); });
        return api;
    }
    function reset() { failed.clear(); state.base = '../assets/props/'; state.disabled = new Set(); state.overrides = {}; state.extra = []; state.enabled = true; return api; }

    /** All prop definitions after overrides, with the extra (user-added) ones last. */
    function definitions() {
        const apply = (d) => { const o = state.overrides[d.key]; return o ? Object.assign({}, d, o, { pos: o.pos ? Object.assign({}, d.pos, o.pos) : d.pos }) : d; };
        return DEFAULTS.map((d) => { const x = state.extra.find((e) => e.key === d.key); return apply(x || d); }).concat(state.extra.filter((d) => !DEFAULTS.some((x) => x.key === d.key)).map(apply));
    }

    /**
     * Condition matcher. `when` forms (combine with all / any / not):
     *   { weather: 'rain' }  { terrain: 'grassy' }  { room: 'trickRoom' }  { cond: 'reflect' } (the prop's own side, see `sides`)
     *   { turnAtLeast: 3 }   { all: [...] }  { any: [...] }  { not: {...} }  omitted / { always: true } = always
     * ctx = { weather, terrain, rooms: [..], turn, conds: { name: value } }  (conds are for the side being tested)
     */
    function matches(when, ctx) {
        if (!when || when.always) return true;
        if (when.all) return when.all.every((w) => matches(w, ctx));
        if (when.any) return when.any.some((w) => matches(w, ctx));
        if (when.not) return !matches(when.not, ctx);
        if (when.weather !== undefined && ctx.weather !== when.weather) return false;
        if (when.terrain !== undefined && ctx.terrain !== when.terrain) return false;
        if (when.room !== undefined && !(ctx.rooms || []).includes(when.room)) return false;
        if (when.cond !== undefined && !(ctx.conds && ctx.conds[when.cond])) return false;
        if (when.turnAtLeast !== undefined && !(ctx.turn >= when.turnAtLeast)) return false;
        return true;
    }

    const EXTS = ['png', 'webp', 'gif', 'jpg', 'svg'];
    const failed = new Set(); // urls that already failed to load this session, so they are not requested again on every render
    /** Every file name to try, best first: the prop's own `file` (if set), then <key>.png / .webp / .gif / .jpg, and last the <key>.svg placeholder. */
    function candidates(d) {
        const out = []; const add = (f) => { const u = /^(https?:|data:|\/|\.\.?\/)/.test(f) ? f : state.base + f; if (!out.includes(u)) out.push(u); };
        if (d.file) add(d.file);
        EXTS.forEach((e) => add(d.key + '.' + e));
        return out.filter((u) => !failed.has(u));
    }
    const urlFor = (d) => candidates(d)[0] || '';
    function markFailed(url) { failed.add(url); return api; }

    /**
     * The props to draw for a battle view. view.field = { weather, terrain, rooms: [] }, view.sides[i].conds = { reflect: 1, spikes: 2, ... }.
     * own = index of the side shown at the bottom right. Returns plain objects (key, layer, url, x, y, w, h, anim, label, side, flip, count, opacity).
     */
    function resolve(view, own) {
        if (!state.enabled || !view || !view.field) return [];
        const f = view.field; const ownIdx = own == null ? 0 : own; const out = [];
        const base = { weather: f.weather || null, terrain: f.terrain || null, rooms: f.rooms || [], turn: view.turn || 0 };
        definitions().forEach((d) => {
            if (state.disabled.has(d.key)) return;
            const mk = (pos, side, count, flip) => {
                if (!pos) return;
                const w = pos.w !== undefined ? pos.w : d.w; const ar = pos.ar || d.ar || 0; const h = pos.h !== undefined ? pos.h : (d.h !== undefined ? d.h : (ar > 0 ? w * SCENE_AR / ar : w * (pos.hRatio !== undefined ? pos.hRatio : d.hRatio)));
                const urls = candidates(d); out.push({ key: d.key, layer: LAYERS.includes(d.layer) ? d.layer : 'floor', url: urls[0] || '', urls, x: pos.x !== undefined ? pos.x : d.x, y: pos.y !== undefined ? pos.y : d.y, w, h,
                    anim: ANIMS.includes(d.anim) ? d.anim : 'none', label: d.label || d.key, side: side || null, flip: !!flip, count: count || 0, opacity: d.opacity == null ? 1 : d.opacity });
            };
            if (d.sides) {
                [['own', ownIdx], ['foe', 1 - ownIdx]].forEach(([name, idx]) => {
                    const sd = view.sides && view.sides[idx]; const conds = (sd && sd.conds) || {};
                    if (!matches(d.when, Object.assign({}, base, { conds }))) return;
                    const cnd = d.when && d.when.cond; mk(d.pos && d.pos[name], name, LAYERED.includes(cnd) ? conds[cnd] : 0, name === 'foe' && d.flip);
                });
            } else if (matches(d.when, Object.assign({}, base, { conds: {} })) && d.x !== undefined) mk({}, null, 0, false);
        });
        return out;
    }

    const api = { DEFAULTS, LAYERS, ANIMS, WEATHERS, TERRAINS, ROOMS, SIDE_CONDS, configure, reset, markFailed, candidates, definitions, matches, resolve, get base() { return state.base; } };
    return api;
});
