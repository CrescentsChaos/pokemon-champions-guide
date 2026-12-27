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
 *
 * POKEBALLS (send-out / recall animation and the little ball rows under the name plates):
 *   Drop <name>.png (or .webp / .gif / .jpg / .svg) into assets/props/, e.g. pokeball.png, greatball.png, ultraball.png, premierball.png,
 *   luxuryball.png, timerball.png, duskball.png, quickball.png, repeatball.png, nestball.png, netball.png, diveball.png, healball.png.
 *   Each Pokemon gets one ball for the whole battle, picked at random (seeded by the battle seed, so replays look the same).
 *   Names with no image on disk are drawn with CSS in that ball's colours, so nothing has to be supplied.
 *   props.json:  "balls": ["pokeball", "mycoolball.png"]  (the pool to pick from; a name with an extension is used as that exact file)
 *                "ball": "pokeball"                        (always use this one ball)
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

    const BALLS = ['pokeball', 'great-ball', 'master-ball', 'premier-ball', 'luxury-ball', 'dusk-ball', 'quick-ball', 'repeat-ball', 'nest-ball', 'net-ball', 'dive-ball', 'heal-ball', 'beast-ball', 'cherish-ball', 'dream-ball', 'fast-ball', 'friend-ball', 'heavy-ball', 'level-ball', 'love-ball', 'lure-ball', 'moon-ball', 'park-ball', 'safari-ball', 'sport-ball'];
    /** CSS fallback colours per ball: [top, bottom, band]. Used when no image for that ball exists in assets/props/. */
    const BALL_LOOK = {
        pokeball: ['#e8453c', '#f3f3f3', '#111'], greatball: ['#2f6fe0', '#f3f3f3', '#111'], ultraball: ['#2b2b33', '#f3f3f3', '#f2c230'], masterball: ['#8b3fc7', '#f3f3f3', '#e83e8c'],
        premierball: ['#f6f6f6', '#f6f6f6', '#d63a32'], luxuryball: ['#1c1c22', '#1c1c22', '#c9a227'], timerball: ['#f6f6f6', '#d63a32', '#111'], duskball: ['#2f9a4a', '#2a2a30', '#d63a32'],
        quickball: ['#2f9bde', '#f2c230', '#111'], repeatball: ['#f2c230', '#e8453c', '#111'], nestball: ['#9bd04a', '#c98a3c', '#111'], netball: ['#3aa6a0', '#1c1c22', '#111'],
        diveball: ['#2f6fe0', '#18348f', '#111'], healball: ['#f08fb4', '#f6f6f6', '#111'], beastball: ['#1d4ed8', '#0f172a', '#facc15'], cherishball: ['#dc2626', '#dc2626', '#111'],
        dreamball: ['#ec4899', '#f3f3f3', '#7e22ce'], fastball: ['#f97316', '#f3f3f3', '#facc15'], friendball: ['#16a34a', '#f3f3f3', '#ef4444'], heavyball: ['#64748b', '#f3f3f3', '#2563eb'],
        levelball: ['#eab308', '#f3f3f3', '#1c1917'], loveball: ['#f472b6', '#f3f3f3', '#be185d'], lureball: ['#0284c7', '#f3f3f3', '#ef4444'], moonball: ['#334155', '#f3f3f3', '#fde047'],
        parkball: ['#eab308', '#f3f3f3', '#1d4ed8'], safariball: ['#65a30d', '#f3f3f3', '#78350f'], sportball: ['#ef4444', '#f3f3f3', '#ffffff']
    };
    const BALL_EXT = ['png', 'webp', 'gif', 'jpg', 'svg'];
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

    const state = { base: '../assets/props/', defs: [], disabled: new Set(), overrides: {}, extra: [], enabled: true, balls: BALLS.slice(), ball: null, fxSprites: {}, fxMoves: {}, stadium: null };

    /** Merge a user config (assets/props/props.json or window.SIM_PROPS). Safe to call several times; later calls win. */
    function configure(cfg) {
        if (!cfg || typeof cfg !== 'object') return api;
        if (typeof cfg.base === 'string' && cfg.base) state.base = /\/$/.test(cfg.base) ? cfg.base : cfg.base + '/';
        if (typeof cfg.enabled === 'boolean') state.enabled = cfg.enabled;
        if (Array.isArray(cfg.balls)) { const l = cfg.balls.map(String).filter(Boolean); if (l.length) state.balls = l; }
        if (typeof cfg.ball === 'string') state.ball = cfg.ball || null;
        if (cfg.fxSprites && typeof cfg.fxSprites === 'object') Object.keys(cfg.fxSprites).forEach((k) => { state.fxSprites[k] = cfg.fxSprites[k]; });
        if (cfg.fxMoves && typeof cfg.fxMoves === 'object') Object.keys(cfg.fxMoves).forEach((k) => {
            const key = String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
            if (key) state.fxMoves[key] = cfg.fxMoves[k];
        });
        if (typeof cfg.stadium === 'string' && cfg.stadium) state.stadium = cfg.stadium;
        else if (cfg.stadium && typeof cfg.stadium === 'object') state.stadium = Object.assign({}, (typeof state.stadium === 'object' && state.stadium) || {}, cfg.stadium);
        (Array.isArray(cfg.disable) ? cfg.disable : []).forEach((k) => state.disabled.add(String(k)));
        (Array.isArray(cfg.enable) ? cfg.enable : []).forEach((k) => state.disabled.delete(String(k)));
        if (cfg.overrides && typeof cfg.overrides === 'object') Object.keys(cfg.overrides).forEach((k) => { state.overrides[k] = Object.assign({}, state.overrides[k], cfg.overrides[k]); });
        (Array.isArray(cfg.props) ? cfg.props : []).forEach((d) => { if (d && typeof d.key === 'string') state.extra = state.extra.filter((x) => x.key !== d.key).concat([Object.assign({ layer: 'floor', anim: 'none', hRatio: 1, opacity: 1 }, d)]); });
        return api;
    }
    function reset() { failed.clear(); state.base = '../assets/props/'; state.disabled = new Set(); state.overrides = {}; state.extra = []; state.enabled = true; state.balls = BALLS.slice(); state.ball = null; state.fxSprites = {}; state.fxMoves = {}; state.stadium = null; ballCache.clear(); ballPending.clear(); fxSpriteCache.clear(); fxSpritePending.clear(); fxMoveCache.clear(); fxMovePending.clear(); stadiumCache.clear(); stadiumPending.clear(); return api; }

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
                const urls = candidates(d); out.push({
                    key: d.key, layer: LAYERS.includes(d.layer) ? d.layer : 'floor', url: urls[0] || '', urls, x: pos.x !== undefined ? pos.x : d.x, y: pos.y !== undefined ? pos.y : d.y, w, h,
                    anim: ANIMS.includes(d.anim) ? d.anim : 'none', label: d.label || d.key, side: side || null, flip: !!flip, count: count || 0, opacity: d.opacity == null ? 1 : d.opacity
                });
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


    // ---- pokeballs
    const ballCache = new Map(); // ball name -> loaded image url, or null when no image exists (so the CSS ball is used)
    const ballPending = new Map(); // in-flight loadBall promises so repeated renders share one probe
    const hashStr = (str) => { let h = 2166136261; for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
    /** The ball a Pokemon uses this battle: the forced one (props.json "ball"), else a random pick from the pool, stable for the same uid + salt (use the battle seed as salt). */
    function ballName(uid, salt) {
        if (state.ball) return state.ball;
        const list = state.balls.length ? state.balls : BALLS; return list[hashStr(String(salt == null ? '' : salt) + '|' + String(uid)) % list.length];
    }
    /** Every file to try for a ball, best first. A name that already ends in an image extension is one exact file; also checks hyphenated/unhyphenated *-ball variants. */
    function ballCandidates(name) {
        const n = String(name); const add = (f) => (/^(https?:|data:|\/|\.\.?\/)/.test(f) ? f : state.base + f);
        if (/\.(png|webp|gif|jpe?g|svg)$/i.test(n)) return [add(n)];
        const names = [n];
        const dash = n.replace(/-ball$/i, 'ball');
        const nodash = /^poke-?ball$/i.test(n) ? 'pokeball' : n.replace(/ball$/i, '-ball');
        if (dash && !names.includes(dash)) names.push(dash);
        if (nodash && !names.includes(nodash)) names.push(nodash);
        const out = [];
        names.forEach((base) => BALL_EXT.forEach((e) => out.push(add(base + '.' + e))));
        return out;
    }
    /** CSS background for the drawn fallback ball (also the look of the little ball rows until/unless art loads). */
    function ballCss(name) {
        const k = String(name).replace(/\.[a-z]+$/i, '').toLowerCase().replace(/-/g, ''); const [top, bot, band] = BALL_LOOK[k] || BALL_LOOK.pokeball;
        return 'linear-gradient(180deg,' + top + ' 0 43%,' + band + ' 43% 57%,' + bot + ' 57%)';
    }
    /** Cached result: the image url, null (known to have no image) or undefined (not tried yet). */
    function ballLoaded(name) { return ballCache.get(String(name)); }
    /** Finds the first ball image that loads (tried once per name per session). Resolves with its url, or null when there is none. Never rejects. */
    function loadBall(name) {
        const key = String(name);
        if (ballCache.has(key)) return Promise.resolve(ballCache.get(key));
        if (ballPending.has(key)) return ballPending.get(key);
        const Img = typeof Image === 'function' ? Image : null; if (!Img) { ballCache.set(key, null); return Promise.resolve(null); }
        const list = ballCandidates(key);
        const next = (i) => (i >= list.length ? Promise.resolve(null) : new Promise((res) => {
            const im = new Img(); let done = false; const fin = (ok) => { if (!done) { done = true; res(ok ? list[i] : false); } };
            im.onload = () => fin(true); im.onerror = () => fin(false); setTimeout(() => fin(false), 2500); im.src = list[i];
        }).then((r) => (r === false ? next(i + 1) : r)));
        const p = next(0).then((u) => { ballPending.delete(key); ballCache.set(key, u); return u; }, () => { ballPending.delete(key); ballCache.set(key, null); return null; });
        ballPending.set(key, p);
        return p;
    }

    // ---- custom FX sprites & move FX assets (assets/props/fx-<key>.png or props.json "fxSprites" / "fxMoves")
    const fxSpriteCache = new Map();
    const fxSpritePending = new Map();
    const fxMoveCache = new Map();
    const fxMovePending = new Map();
    const resolveAssetUrl = (f) => (/^(https?:|data:|\/|\.\.?\/)/.test(f) ? f : state.base + f);
    function fxSpriteCandidates(key) {
        const k = String(key); const out = [];
        const add = (f) => { const u = resolveAssetUrl(f); if (!out.includes(u)) out.push(u); };
        const ov = state.fxSprites[k];
        if (typeof ov === 'string' && ov) add(ov);
        BALL_EXT.forEach((e) => add('fx-' + k + '.' + e));
        return out;
    }
    function fxSpriteLoaded(key) { return fxSpriteCache.get(String(key)); }
    function loadFxSprite(key) {
        const k = String(key);
        if (fxSpriteCache.has(k)) return Promise.resolve(fxSpriteCache.get(k));
        if (fxSpritePending.has(k)) return fxSpritePending.get(k);
        const Img = typeof Image === 'function' ? Image : null; if (!Img) { fxSpriteCache.set(k, null); return Promise.resolve(null); }
        const list = fxSpriteCandidates(k);
        const next = (i) => (i >= list.length ? Promise.resolve(null) : new Promise((res) => {
            const im = new Img(); let done = false; const fin = (ok) => { if (!done) { done = true; res(ok ? im : false); } };
            im.onload = () => fin(true); im.onerror = () => fin(false); setTimeout(() => fin(false), 2000); im.src = list[i];
        }).then((r) => (r === false ? next(i + 1) : r)));
        const p = next(0).then((im) => { fxSpritePending.delete(k); fxSpriteCache.set(k, im); return im; }, () => { fxSpritePending.delete(k); fxSpriteCache.set(k, null); return null; });
        fxSpritePending.set(k, p);
        return p;
    }
    function fxMoveConfig(key) {
        const k = String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const raw = state.fxMoves[k];
        if (!raw) return null;
        return typeof raw === 'string' ? { file: raw } : (typeof raw === 'object' ? raw : null);
    }
    function fxMoveCandidates(key) {
        const k = String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const cfg = fxMoveConfig(k); const out = [];
        const add = (f) => { const u = resolveAssetUrl(f); if (!out.includes(u)) out.push(u); };
        if (cfg && cfg.file) add(cfg.file);
        ['gif', 'webp', 'png', 'svg', 'jpg'].forEach((e) => add('fx-move-' + k + '.' + e));
        return out;
    }
    function fxMoveLoaded(key) { return fxMoveCache.get(String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '')); }
    function loadFxMove(key) {
        const k = String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (fxMoveCache.has(k)) return Promise.resolve(fxMoveCache.get(k));
        if (fxMovePending.has(k)) return fxMovePending.get(k);
        const Img = typeof Image === 'function' ? Image : null; if (!Img) { fxMoveCache.set(k, null); return Promise.resolve(null); }
        const cfg = fxMoveConfig(k) || {};
        const list = fxMoveCandidates(k);
        const next = (i) => (i >= list.length ? Promise.resolve(null) : new Promise((res) => {
            const im = new Img(); let done = false; const fin = (ok) => { if (!done) { done = true; res(ok ? { url: list[i], cfg } : false); } };
            im.onload = () => fin(true); im.onerror = () => fin(false); setTimeout(() => fin(false), 2000); im.src = list[i];
        }).then((r) => (r === false ? next(i + 1) : r)));
        const p = next(0).then((res) => { fxMovePending.delete(k); fxMoveCache.set(k, res); return res; }, () => { fxMovePending.delete(k); fxMoveCache.set(k, null); return null; });
        fxMovePending.set(k, p);
        return p;
    }

    // ---- custom stadium background override (assets/props/stadium.png or stadium-<scene>.png or props.json "stadium")
    const stadiumCache = new Map();
    const stadiumPending = new Map();
    const STADIUM_EXT = ['png', 'webp', 'jpg', 'jpeg', 'gif', 'svg'];
    let fallbackStadiumUrl; // cached result for shared stadium.<ext> so we don't re-probe 404s
    function stadiumCandidates(sceneName) {
        const s = String(sceneName || 'meadow').toLowerCase().replace(/[^a-z0-9-]/g, '');
        const out = [];
        const add = (f) => { const u = resolveAssetUrl(f); if (!out.includes(u)) out.push(u); };
        if (typeof state.stadium === 'string' && state.stadium) add(state.stadium);
        else if (state.stadium && typeof state.stadium === 'object') {
            if (state.stadium[s]) add(state.stadium[s]);
            if (state.stadium.default) add(state.stadium.default);
        }
        if (fallbackStadiumUrl) add(fallbackStadiumUrl);
        STADIUM_EXT.forEach((e) => add('stadium.' + e));
        STADIUM_EXT.forEach((e) => add('stadium-' + s + '.' + e));
        return out;
    }
    function stadiumLoaded(sceneName) {
        const s = String(sceneName || 'meadow').toLowerCase();
        if (stadiumCache.has(s)) return stadiumCache.get(s);
        return fallbackStadiumUrl || undefined;
    }
    function loadStadium(sceneName) {
        const s = String(sceneName || 'meadow').toLowerCase();
        if (stadiumCache.has(s)) return Promise.resolve(stadiumCache.get(s));
        if (stadiumPending.has(s)) return stadiumPending.get(s);
        const Img = typeof Image === 'function' ? Image : null; if (!Img) { stadiumCache.set(s, null); return Promise.resolve(null); }
        const list = stadiumCandidates(s);
        const next = (i) => (i >= list.length ? Promise.resolve(null) : new Promise((res) => {
            const im = new Img(); let done = false; const fin = (ok) => { if (!done) { done = true; res(ok ? list[i] : false); } };
            im.onload = () => fin(true); im.onerror = () => fin(false); setTimeout(() => fin(false), 2000); im.src = list[i];
        }).then((r) => (r === false ? next(i + 1) : r)));
        const p = next(0).then((u) => {
            stadiumPending.delete(s);
            stadiumCache.set(s, u);
            if (u && /\/stadium\.[a-z]+(\?.*)?$/i.test(u)) fallbackStadiumUrl = u;
            return u;
        }, () => { stadiumPending.delete(s); stadiumCache.set(s, null); return null; });
        stadiumPending.set(s, p);
        return p;
    }

    const api = {
        DEFAULTS, BALLS, BALL_LOOK, ballName, ballCandidates, ballCss, ballLoaded, loadBall,
        fxSpriteCandidates, fxSpriteLoaded, loadFxSprite, fxMoveConfig, fxMoveCandidates, fxMoveLoaded, loadFxMove,
        stadiumCandidates, stadiumLoaded, loadStadium,
        LAYERS, ANIMS, WEATHERS, TERRAINS, ROOMS, SIDE_CONDS, configure, reset, markFailed, candidates, definitions, matches, resolve, get base() { return state.base; }
    };
    return api;
});
