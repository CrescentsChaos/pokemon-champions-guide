/** Battle playback: per-type move effects, Protect, fainting and switching. Uses the Web Animations API. */
(function (root) {
'use strict';
// Each entry: [Physical, Special, Status] as "motion shape colour colour"
const FX = {
 normal:['dash star #fff #ddd','radiate ring #fff #eee','rise spark #fff #f4f4ff'],
 fire:['dash flame #ff5a1f #ffc23d','stream dot #ff4d1a #ffa126','swirl spark #ff8a1f #ffd25a'],
 water:['crash dot #2f8cff #e8f7ff','jet dot #22d3ee #a5f3fc','fall bubble #60a5fa #bfdbfe'],
 grass:['slash leaf #3fae3f #8ee36b','beam dot #10b981 #d9f99d','swirl leaf #4ade80 #a3e635'],
 electric:['dash bolt #ffe234 #fff7ae','sky bolt #ffc400 #fff27a','pop spark #ffe600 #fff'],
 ice:['slam shard #bae6fd #fff','beam shard #7dd3fc #e0f2fe','frost shard #c7ecff #fff'],
 fighting:['flurry star #ef4444 #fb923c','orb dot #dc2626 #ff7a7a','flare flame #ef4444 #b91c1c'],
 poison:['crash blob #9333ea #c084fc','wave blob #7e22ce #a855f7','rise bubble #a855f7 #d8b4fe'],
 ground:['erupt rock #8b5a2b #c08a4a','wave dot #d6b370 #b8894d','orbit puff #c9a875 #a98b63'],
 flying:['slash slash #fff #dbeafe','tornado ribbon #e2e8f0 #fff','orbit ribbon #f1f5f9 #bae6fd'],
 psychic:['shove ring #f472b6 #fbcfe8','wave ring #d946ef #f0abfc','radiate hex #c084fc #e879f9'],
 bug:['slash slash #a3e635 #65a30d','stream dot #7cfc00 #bef264','rise spark #bef264 #84cc16'],
 rock:['slam rock #8d7b5a #6b5b43','volley shard #a8977a #756448','orbit rock #b4b4ad #8b8b85'],
 ghost:['slash slash #7c3aed #1e1038','swirlin blob #6d28d9 #111','pop face #c4b5fd #8b7bbf'],
 dragon:['slash slash #4f46e5 #818cf8','beam flame #2563eb #8b5cf6','radiate ring #6366f1 #4338ca'],
 dark:['blackout slash #555 #999','radiate shard #050505 #333','converge blob #0a0a0a #2b2340'],
 steel:['dash star #e5e7eb #fff','beam shard #cbd5e1 #fff','glint ribbon #fff #cbd5e1'],
 fairy:['dash heart #f9a8d4 #fbcfe8','beam ribbon #f9a8d4 #fff0f8','fall star #fbbf24 #f9a8d4']};
const CLIP = {star:'polygon(50% 0,62% 36%,100% 50%,62% 64%,50% 100%,38% 64%,0 50%,38% 36%)',spark:'polygon(50% 0,60% 40%,100% 50%,60% 60%,50% 100%,40% 60%,0 50%,40% 40%)',
 flame:'polygon(50% 0,78% 40%,90% 72%,68% 100%,32% 100%,10% 72%,28% 46%,38% 58%)',bolt:'polygon(55% 0,15% 55%,42% 55%,30% 100%,85% 38%,55% 38%,78% 0)',
 shard:'polygon(50% 0,70% 45%,55% 100%,30% 55%)',rock:'polygon(25% 5%,75% 0,100% 45%,80% 95%,30% 100%,0 55%)',hex:'polygon(25% 7%,75% 7%,100% 50%,75% 93%,25% 93%,0 50%,25% 7%,32% 19%,14% 50%,32% 81%,68% 81%,86% 50%,68% 19%,32% 19%)',
 heart:'polygon(50% 100%,5% 52%,2% 25%,22% 8%,50% 25%,78% 8%,98% 25%,95% 52%)',leaf:'ellipse(50% 26% at 50% 50%)',slash:'polygon(0 50%,50% 41%,100% 50%,50% 59%)',ribbon:'polygon(0 55%,30% 38%,65% 52%,100% 35%,70% 62%,35% 50%)'};
const rnd = (n) => (Math.random() - .5) * 2 * n;

/* Hand-drawn pixel sprites: '#' main colour, '+' highlight. */
const ART = { fire: '...#...|..##...|..###.#|.##+##.|##+++##|##+++##|.##+##.', water: '...#...|...#...|..###..|.#+###.|##+####|#######|.#####.',
 grass: '.....##|...##+#|..##+##|.##+##.|##+##..|#+##...|##.....', rock: '..###..|.#++##.|#++####|#+#####|#####.#|.######|..###..', ice: '...#...|#..+..#|.#.+.#.|..+++..|.#.+.#.|#..+..#|...#...',
 electric: '....##.|...##..|..##...|.#++##.|...##..|..##...|.#.....', fighting: '.#.#.#.|#+#+#+#|#######|#+++###|######.|.####..|.####..', psychic: '..###..|.#...#.|#..+..#|#.+++.#|#..+..#|.#...#.|..###..',
 ghost: '..###..|.#####.|##+#+##|##+#+##|#######|#######|#.#.#.#', fairy: '...#...|...#...|..+#+..|###+###|..+#+..|.#...#.|#.....#', poison: '..###..|.#++##.|#+#####|#+#####|#######|.#####.|..###..',
 flying: '.....##|..####.|.##+...|##.....|.##++..|..####.|.......', dragon: '.##....|..###..|#..+##.|##..+##|.##.++#|..####.|.......', steel: '...+...|..+#+..|.+###+.|+#####+|.+###+.|..+#+..|...+...' };
const ALIAS = { ground: 'rock', bug: 'grass', dark: 'ghost', normal: 'steel' };
function pixelShow(ctx, type, ci, motion, U, targets, col, z) {
 const t0 = String(type).toLowerCase(), art = (ART[t0] || ART[ALIAS[t0]] || ART.steel).split('|');
 const scene = ctx.scene, box = scene.getBoundingClientRect(), cv = document.createElement('canvas');
 cv.width = Math.round(box.width); cv.height = Math.round(box.height); cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:5;pointer-events:none;image-rendering:pixelated'; scene.appendChild(cv);
 const g = cv.getContext && cv.getContext('2d'); if (!g) { cv.remove(); return Promise.resolve(); }
 const [c, c2] = col, unit = Math.max(2, Math.round(3 * z));
 let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); // same spread every frame
 const clamp = (v) => Math.max(0, Math.min(1, v)), lerp = (a, b, q) => a + (b - a) * q;
 const px = (x, y, w, h, color, a) => { g.globalAlpha = clamp(a == null ? 1 : a); g.fillStyle = color; g.fillRect(Math.round(x / unit) * unit, Math.round(y / unit) * unit, w, h); };
 const sprite = (x, y, s, a, flip) => { const u = Math.max(1, Math.round(unit * s)); art.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const ch = row[flip ? row.length - 1 - i : i]; if (ch !== '.') { g.globalAlpha = clamp(a); g.fillStyle = ch === '+' ? '#fff' : c; g.fillRect(Math.round(x + (i - 3.5) * u), Math.round(y + (j - 3.5) * u), u, u); } } }); };
 const line = (x1, y1, x2, y2, color, w, a, jag) => { const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / unit) || 1; let off = 0; for (let i = 0; i <= n; i++) { if (jag && i % 5 === 0) off = (rand() - .5) * jag; px(lerp(x1, x2, i / n) + off, lerp(y1, y2, i / n), w, w, color, a); } };
 const ring = (x, y, rx, ry, color, a) => { for (let i = 0; i < 48; i++) { const q = i / 48 * 6.283; px(x + Math.cos(q) * rx, y + Math.sin(q) * ry, unit, unit, color, a); } };
 const total = ci === 0 ? 900 : ci === 1 ? 1500 : 1400, hitAt = ci === 0 ? .15 : ci === 1 ? .55 : .5;
 const beamy = ['beam', 'jet', 'stream', 'swirlin', 'wave'].includes(motion), lobbed = ['rock', 'ground', 'poison'].includes(t0);
 let struck = false;
 const frame = (p, tick) => {
  seed = 11 + Math.floor(tick / 3); g.clearRect(0, 0, cv.width, cv.height);
  targets.forEach((T, ti) => {
   const dx = T.x - U.x, dy = T.y - U.y, feet = T.y + 42 * z;
   if (ci === 1 && p < .3) { const q = p / .3; for (let i = 0; i < 14; i++) { const a = i * 2.4 + q * 3, r = (1 - q) * 80 * z + 12; sprite(U.x + Math.cos(a) * r, U.y + Math.sin(a) * r * .7, .6, q); } ring(U.x, U.y + 40 * z, 55 * z * q, 14 * z * q, c2, q); }
   if (ci === 1 && p >= .25 && p < .7) { const q = clamp((p - .25) / .3), fade = 1 - clamp((p - .55) / .15);
    if (t0 === 'electric') { for (let i = 0; i < 3; i++) line(T.x + (i - 1) * 24 * z, 0, T.x, T.y, i === 1 ? '#fff' : c, unit * (i === 1 ? 3 : 1), fade * q, 40 * z); }
    else if (beamy) { const ex = U.x + dx * q, ey = U.y + dy * q; line(U.x, U.y, ex, ey, c, unit * 6, fade * .55); line(U.x, U.y, ex, ey, c2, unit * 3, fade); line(U.x, U.y, ex, ey, '#fff', unit, fade); }
    for (let i = 0; i < 16; i++) { const w = clamp(q * 1.6 - i * .04); if (w <= 0 || w >= 1) continue; const wave = Math.sin(w * 12 + i) * (10 + i) * z; sprite(U.x + dx * w + wave * .4, U.y + dy * w + wave - (lobbed ? Math.sin(w * Math.PI) * 120 * z : 0), .7 + (i % 3) * .3, 1, dx < 0); } }
   if (ci === 2) { const fade = Math.sin(p * Math.PI); ring(T.x, feet, (30 + 40 * p) * z, (8 + 10 * p) * z, c, fade); ring(T.x, feet, 70 * z * (1 - p), 18 * z * (1 - p), c2, fade);
    for (let i = 0; i < 12; i++) { const q = (p * 1.4 + i / 12) % 1, a = i * .52 + p * 7; sprite(T.x + Math.cos(a) * 50 * z, feet - q * 110 * z + Math.sin(a) * 8, .55 + .25 * (i % 2), fade * (1 - q * .5)); }
    for (let i = 0; i < 6; i++) line(T.x + (i - 2.5) * 18 * z, feet, T.x + (i - 2.5) * 18 * z, feet - 90 * z * fade, c2, unit, fade * .35); }
   const h = clamp((p - hitAt - ti * .03) / (1 - hitAt)); if (ci === 2 || h <= 0 || h >= 1) return;
   const out = 1 - Math.pow(1 - h, 3), fade = 1 - h * h;
   if (h < .15) sprite(T.x, T.y, 5 + h * 12, 1 - h * 5);
   if (motion === 'slash') for (let i = -1; i <= 1; i++) { const q = clamp(h * 4 - (i + 1) * .35), x = T.x + i * 22 * z + 45 * z, y = T.y - 55 * z; if (q > 0) { line(x, y, x - 90 * z * q, y + 110 * z * q, c, unit * 3, fade); line(x, y, x - 90 * z * q, y + 110 * z * q, '#fff', unit, fade); } }
   ring(T.x, T.y, 110 * z * out, 80 * z * out, '#fff', fade); ring(T.x, T.y, 75 * z * out, 55 * z * out, c2, fade);
   for (let i = 0; i < 26; i++) { const a = rand2(i) * 6.283, v = (50 + rand2(i + 40) * 90) * z, x = T.x + Math.cos(a) * v * out, y = T.y + Math.sin(a) * v * out * .8 + 130 * z * h * h; if (i % 3) px(x, y, unit * 2, unit * 2, i % 2 ? c : c2, fade); else sprite(x, y, .7, fade, i % 2); }
   for (let i = 0; i < 9; i++) { const x = T.x + (i - 4) * 17 * z * (.4 + out); if (t0 === 'fire' || t0 === 'ice' || t0 === 'ground' || t0 === 'rock') { const hgt = (30 + rand2(i + 9) * 60) * z * Math.sin(h * Math.PI); for (let k = 0; k < hgt; k += unit) px(x, feet - k, Math.max(unit, unit * 4 * (1 - k / hgt)), unit, k > hgt * .6 ? c2 : c, fade); } else px(x, feet, unit * 3, unit, c2, fade); }
  });
 };
 function rand2(i) { const v = Math.sin(i * 127.1) * 43758.5453; return v - Math.floor(v); }
 return new Promise((resolve) => {
  let p = 0, tick = 0, last = Date.now();
  const done = () => { cv.remove(); resolve(); };
  const step = () => {
   if (!scene.isConnected) return done();
   const now = Date.now(); p += (now - last) / (total * Math.max(.05, ctx.k())); last = now; tick++;
   if (!struck && p >= hitAt) { struck = true; if (ctx.onImpact) { ctx.onImpact(); ctx.onImpact = null; } if (ci !== 2 && scene.animate) scene.animate([0, -9, 8, -6, 4, -2, 0].map((x, i) => ({ translate: x * z + 'px ' + (i % 2 ? 3 : 0) * z + 'px' })), { duration: 330 * ctx.k() }); }
   try { frame(Math.min(1, p), tick); } catch (err) { return done(); }
   if (p >= 1) done(); else setTimeout(step, 30);
  };
  step();
 });
}

function make(ctx) {
 const { scene, k } = ctx;
 const layer = document.createElement('div'); layer.style.cssText = 'position:absolute;inset:0;z-index:4;pointer-events:none;overflow:hidden'; scene.appendChild(layer);
 const wait = (ms) => new Promise((r) => setTimeout(r, ms * ctx.k()));
 const anim = (el, frames, dur, delay, o) => el.animate(frames, Object.assign({ duration: dur * k(), delay: (delay || 0) * k(), fill: 'both', easing: 'cubic-bezier(.25,.7,.3,1)' }, o));
 function part(shape, c, c2, x, y, size) {
  const e = document.createElement('i'); const s = e.style; s.cssText = `position:absolute;left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px;opacity:0`;
  if (shape === 'ring') s.cssText += `;border:3px solid ${c};border-radius:50%;box-shadow:0 0 10px ${c2}`;
  else if (shape === 'bubble') s.cssText += `;border:2px solid ${c2};border-radius:50%;background:${c}66`;
  else if (shape === 'face') { e.textContent = '\u2E1A\u25E1\u2E1A'; s.cssText += `;color:${c};font:700 ${size * .5}px serif;white-space:nowrap;text-shadow:0 0 8px ${c2}`; }
  else { s.background = `radial-gradient(circle,${c2},${c})`; if (CLIP[shape]) s.clipPath = CLIP[shape]; else s.borderRadius = shape === 'blob' ? '50% 45% 55% 40%' : '50%'; if (shape === 'puff') s.filter = 'blur(4px)'; else s.filter = `drop-shadow(0 0 4px ${c}) drop-shadow(0 0 12px ${c2})`; }
  layer.appendChild(e); return e;
 }
 const at = (dx, dy, sc, rot, op) => ({ transform: `translate(${dx}px,${dy}px) rotate(${rot || 0}deg) scale(${sc == null ? 1 : sc})`, opacity: op == null ? 1 : op });
 /* fading afterimages that follow a flying particle */
 const trail = (el, frames, dur, delay, o) => { for (let i = 1; i <= 3; i++) { const t = el.cloneNode(true); layer.insertBefore(t, el); anim(t, frames.map((f) => Object.assign({}, f, { opacity: (f.opacity == null ? 1 : f.opacity) * (.5 - i * .12) })), dur, delay + i * 32, o); } return anim(el, frames, dur, delay, o); };
 /* inline SVG at a spot: strokes marked data-d are drawn on (stroke-dashoffset), then the whole drawing fades out */
 const svg = (x, y, w, h, inner) => { const e = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); e.setAttribute('width', w); e.setAttribute('height', h); e.setAttribute('viewBox', `0 0 ${w} ${h}`); e.style.cssText = `position:absolute;left:${x}px;top:${y}px;overflow:visible;opacity:0;pointer-events:none`; e.innerHTML = inner; layer.appendChild(e); return e; };
 const stroke = (d, col, w) => `<path data-d d="${d}" pathLength="1" stroke-dasharray="1" stroke-dashoffset="1" fill="none" stroke="${col}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
 const draw = (e, dur, delay) => { Array.from(e.querySelectorAll('[data-d]')).forEach((q, i) => anim(q, [{ strokeDashoffset: 1 }, { strokeDashoffset: 0, offset: .4 }, { strokeDashoffset: 0 }], dur, (delay || 0) + i * 45, { easing: 'ease-out' })); return anim(e, [{ opacity: 0 }, { opacity: 1, offset: .06 }, { opacity: 1, offset: .65 }, { opacity: 0 }], dur, delay || 0, { easing: 'linear' }); };
 const zig = (x1, y1, x2, y2, n, j) => { let d = `M${x1} ${y1}`; for (let i = 1; i < n; i++) { const q = i / n; d += ` L${x1 + (x2 - x1) * q + rnd(j)} ${y1 + (y2 - y1) * q + rnd(j)}`; } return d + ` L${x2} ${y2}`; };
 const rays = (n, r1, r2, col, w, jit) => { let o = ''; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2 + rnd(.2), r = r2 + rnd(jit || 0); o += stroke(`M${Math.cos(a) * r1} ${Math.sin(a) * r1} L${Math.cos(a) * r} ${Math.sin(a) * r}`, col, w); } return o; };
 return { layer, wait, anim, part, at, trail, svg, stroke, draw, zig, rays };
}


/**
 * Pokemon-style detail layered on top of the basic motion: what each type looks like when it lands (embers and flame pillars, splashes and ripples,
 * a jagged lightning bolt, growing ice crystals, ground cracks, claw marks ...). T = target centre, z = scene scale, pw = 1.35 super effective / .7 not very effective.
 */
function signature(F, ctx, type, ci, T, z, pw, c, c2) {
 const { part, anim, at, svg, draw, stroke, zig, rays } = F; const many = (n, fn) => { for (let i = 0; i < n; i++) fn(i, i / n * Math.PI * 2); };
 const base = T.y + 30 * z; const S = (n) => Math.max(2, Math.round(n * pw));
 const rise = (shape, a, b, n, size, h, spread, dur, gap, d0) => many(n, (i) => anim(part(shape, a, b, T.x + rnd(spread * z), base, size * z), [at(0, 0, .3, 0, 0), at(rnd(12 * z), -h * .5 * z, 1, rnd(40)), at(rnd(24 * z), -h * z, .4, rnd(90), 0)], dur, (d0 || 0) + i * gap));
 const fling = (shape, a, b, n, size, vx, up, down, dur, delay) => many(n, (i) => { const x = rnd(vx * z); anim(part(shape, a, b, T.x, T.y, size * z), [at(0, 0, .6), at(x * .55, -up * (.6 + Math.random() * .6) * z, 1, rnd(120)), at(x, down * z, .5, rnd(240), 0)], dur, delay + i * 12, { easing: 'cubic-bezier(.2,.6,.4,1)' }); });
 const flash = (col, op, dur) => { const f = part('flat', col, col, 0, 0, 1); f.style.cssText = `position:absolute;inset:0;background:${col};opacity:0`; anim(f, [{ opacity: 0 }, { opacity: op, offset: .2 }, { opacity: 0 }], dur); };
 const ripple = (col, n, size, delay) => many(n, (i) => anim(part('ring', col, col, T.x, base, size * z), [{ transform: 'scale(.2,.07)', opacity: .9 }, { transform: 'scale(2.6,.7)', opacity: 0 }], 650, delay + i * 120));
 const ray = (n, r1, r2, col, w, delay, jit) => { const R = r2 * 1.35 * z; draw(svg(T.x - R, T.y - R, 2 * R, 2 * R, `<g transform="translate(${R} ${R})">${rays(n, r1 * z, r2 * z, col, w * z, (jit || 0) * z)}</g>`), 420, delay || 0); };
 const claws = (col, col2, delay, deg) => { const L = 110 * z; let o = ''; for (let i = -1; i <= 1; i++) { const d = i * 24 * z; o += stroke(`M${L - 70 * z + d} ${L - 80 * z - d * .2} Q${L + 10 * z + d} ${L - 10 * z} ${L + 60 * z + d} ${L + 85 * z}`, col, 9 * z) + stroke(`M${L - 66 * z + d} ${L - 76 * z - d * .2} Q${L + 12 * z + d} ${L - 8 * z} ${L + 56 * z + d} ${L + 80 * z}`, col2, 3 * z); } const e = svg(T.x - L, T.y - L, 2 * L, 2 * L, o); e.style.rotate = deg + 'deg'; draw(e, 520, delay); };
 // -- by category
 if (ci === 0) { ray(9, 18, 58 * pw, '#fff', 3.2); ray(12, 26, 80 * pw, c, 4.5, 50, 12); if (ctx.motion === 'slash') claws(c, c2, 0, rnd(25)); }
 else if (ci === 1) { const o = part('dot', c2, c, T.x, T.y, 120 * z * pw); anim(o, [at(0, 0, .2, 0, 1), at(0, 0, 1.4, 0, .9), at(0, 0, 2.2, 0, 0)], 460); ray(14, 30, 90 * pw, c2, 3, 40, 16); }
 else many(3, (i) => anim(part('ring', c, c2, T.x, T.y + 36 * z, 70 * z), [{ transform: 'translateY(0) scale(1,.35)', opacity: 0 }, { transform: `translateY(${-30 * z}px) scale(1.05,.35)`, opacity: .9, offset: .25 }, { transform: `translateY(${-85 * z}px) scale(1,.35)`, opacity: 0 }], 850, i * 220));
 // -- by type
 switch (String(type).toLowerCase()) {
  case 'fire':
   rise('dot', '#ff7a1f', '#ffd25a', S(16), 9, 95, 55, 900, 35);
   many(S(4), (i) => { const f = part('flame', c, c2, T.x + (i - 1.5) * 22 * z, base, 56 * z); f.style.transformOrigin = '50% 100%'; anim(f, [{ transform: 'scale(.2)', opacity: 0 }, { transform: 'scale(1.1,1.5)', opacity: 1, offset: .35 }, { transform: 'scale(.6,1.9)', opacity: 0 }], 650, i * 70); });
   ripple('#ff8a1f', 2, 70, 0); flash('#ff6a1a', .26, 380); break;
  case 'water':
   fling('dot', '#60a5fa', '#e0f2fe', S(18), 11, 70, 55, 50, 750, 0);
   many(8, (i) => { const a = -Math.PI * (.15 + .7 * i / 7), dg = a * 57 + 90; anim(part('shard', '#bfe7ff', '#fff', T.x, base, 30 * z), [at(0, 0, .3, dg), at(Math.cos(a) * 50 * z, Math.sin(a) * 50 * z, 1.1, dg, .9), at(Math.cos(a) * 60 * z, Math.sin(a) * 60 * z + 40 * z, .4, dg, 0)], 650, i * 20); });
   ripple('#a5d8ff', 3, 60, 100); break;
  case 'grass': {
   many(S(14), (i, a) => { const f = []; for (let k = 0; k <= 8; k++) { const q = k / 8, t = a + q * 6; f.push(at(Math.cos(t) * (50 - q * 38) * z, Math.sin(t) * 18 * z - q * 55 * z, 1, t * 57 + 40, k && k < 8 ? 1 : 0)); } anim(part('leaf', i % 2 ? c : c2, c2, T.x, T.y + 10 * z, 24 * z), f, 900, i * 30, { easing: 'linear' }); });
   const L = 70 * z; [1, -1].forEach((m, i) => { const x = (v) => L + m * (v - L); draw(svg(T.x - L, base - 2 * L + 10 * z, 2 * L, 2 * L, stroke(`M${x(L * .3)} ${2 * L} C${x(L * .2)} ${L * 1.2} ${x(L * 1.1)} ${L * 1.3} ${x(L * .8)} ${L * .6}`, '#2f8f3a', 7 * z) + stroke(`M${x(L * .5)} ${2 * L} C${x(L * .4)} ${L * 1.4} ${x(L * .9)} ${L * 1.2} ${x(L * .7)} ${L * .9}`, '#86efac', 3 * z)), 800, i * 80); }); break; }
  case 'electric': {
   const W = 120 * z; const d = zig(W + rnd(30 * z), 0, W, T.y, 8, 20 * z), d2 = zig(W, T.y * .45, W + rnd(90 * z), T.y * .85, 4, 12 * z);
   const bolt = () => svg(T.x - W, 0, W * 2, T.y + 20 * z, stroke(d, c, 10 * z) + stroke(d, '#fff', 3.5 * z) + stroke(d2, c, 6 * z));
   draw(bolt(), 380, 0); draw(bolt(), 300, 200); flash('#fff7a0', .5, 260);
   many(7, (i, a) => { const x1 = T.x + Math.cos(a) * 30 * z, y1 = T.y + Math.sin(a) * 24 * z; const e = svg(x1 - 20 * z, y1 - 20 * z, 40 * z, 40 * z, stroke(zig(5 * z, 20 * z, 35 * z, 20 * z + rnd(14 * z), 4, 7 * z), c2, 2.5 * z)); e.style.rotate = a * 57 + 'deg'; draw(e, 320, 80 + i * 40); }); break; }
  case 'ice':
   many(S(5), (i) => { const sh = part('shard', '#bfeaff', '#fff', T.x + (i - 2) * 22 * z, base, 70 * z); sh.style.transformOrigin = '50% 100%'; const r1 = `rotate(${(i - 2) * 8}deg)`; anim(sh, [{ transform: 'scale(.1,0)', opacity: 1 }, { transform: 'scale(1,1.25) ' + r1, opacity: 1, offset: .35 }, { transform: 'scale(1,1.25) ' + r1, opacity: 1, offset: .7 }, { transform: `scale(1.2,1.5) rotate(${(i - 2) * 14}deg)`, opacity: 0 }], 900, i * 50); });
   fling('shard', '#e0f7ff', '#fff', S(12), 18, 90, 40, 50, 600, 650); rise('puff', '#d6f1ff', '#fff', 6, 34, 45, 50, 900, 60);
   many(4, (i) => anim(part('spark', '#fff', '#bae6fd', T.x + rnd(40 * z), T.y + rnd(35 * z), 20 * z), [at(0, 0, 0), at(0, 0, 1.3, 45), at(0, 0, 0, 90, 0)], 450, 200 + i * 110)); break;
  case 'fighting':
   many(3, (i) => anim(part('star', '#ff6a3d', '#fff', T.x + rnd(24 * z), T.y + rnd(20 * z), 70 * z * pw), [at(0, 0, .2), at(0, 0, 1.1, rnd(30)), at(0, 0, 1.5, rnd(60), 0)], 320, i * 120));
   ripple(c, 2, 90, 0); fling('rock', '#a8977a', '#756448', S(8), 14, 80, 35, 55, 550, 0); break;
  case 'poison':
   rise('bubble', '#a855f7', '#e9d5ff', S(10), 16, 70, 45, 800, 55);
   many(S(5), (i) => anim(part('blob', c, c2, T.x + rnd(30 * z), T.y + rnd(25 * z), 46 * z), [at(0, 0, .2, 0, 0), at(0, 0, 1.2, rnd(30), .95), at(rnd(6), 36 * z, 1, 0, 0)], 800, i * 70)); break;
  case 'ground': {
   const L = 110 * z; let o = ''; for (let i = 0; i < 6; i++) { const sx = i % 2 ? 1 : -1, ex = L + sx * (50 + Math.random() * 60) * z; o += stroke(zig(L, 25 * z, ex, 25 * z + rnd(16 * z), 5, 8 * z), '#3b2410', 4.5 * z); }
   draw(svg(T.x - L, base - 25 * z, 2 * L, 50 * z, o), 700, 0);
   many(3, (i) => anim(part('rock', c, c2, T.x + (i - 1) * 30 * z, base, 50 * z), [at(0, 10 * z, .3, 0, 0), at(0, -50 * z, 1.2, rnd(20)), at(0, -30 * z, 1, rnd(30), 0)], 700, 100 + i * 70));
   rise('puff', '#d6b370', '#fff', 8, 32, 40, 70, 800, 40); break; }
  case 'flying':
   [0, 1, 2].forEach((i) => { const L = 90 * z; const e = svg(T.x - L, T.y - L * .6, 2 * L, L * 1.2, stroke(`M${L * .1} ${L * (.2 + i * .35)} Q${L} ${L * (.1 + i * .35) - 12 * z} ${L * 1.9} ${L * (.5 + i * .35)}`, '#fff', 4 * z)); draw(e, 450, i * 90); });
   many(8, () => anim(part('ribbon', '#f1f5f9', '#bae6fd', T.x + rnd(50 * z), T.y - 60 * z, 26 * z), [at(0, 0, .5, 0, 0), at(rnd(24 * z), 35 * z, 1, rnd(60)), at(rnd(40 * z), 80 * z, .8, rnd(120), 0)], 900, Math.random() * 300)); break;
  case 'psychic':
   many(3, (i) => anim(part('ring', i % 2 ? c : c2, c, T.x, T.y, 60 * z), [at(0, 0, .2, 0, 1), at(0, 0, 2.8 * pw, 0, 0)], 700, i * 150));
   anim(part('dot', c, c2, T.x, T.y, 140 * z), [at(0, 0, .5, 0, 0), at(0, 0, 1, 0, .55), at(0, 0, .8, 0, .25), at(0, 0, 1.1, 0, .55), at(0, 0, 1.5, 0, 0)], 900);
   rise('spark', '#f0abfc', '#fff', 8, 16, 70, 50, 800, 60); break;
  case 'bug':
   many(S(7), (i) => anim(part('shard', c, c2, T.x + rnd(40 * z), T.y - 90 * z, 40 * z), [at(0, 0, 1, 180, 1), at(rnd(10), 90 * z, 1, 180, 1), at(rnd(10), 90 * z, .8, 180, 0)], 340, i * 70, { easing: 'ease-in' }));
   fling('dot', c2, c, 10, 7, 70, 30, 40, 600, 200); break;
  case 'rock':
   many(3, (i) => anim(part('rock', '#8d7b5a', '#6b5b43', T.x + (i - 1) * 30 * z, T.y - 140 * z, 48 * z), [at(0, 0, 1, 0, 1), at(0, 130 * z, 1.1, rnd(60), 1), at(rnd(10), 145 * z, .9, rnd(90), 0)], 480, i * 110, { easing: 'ease-in' }));
   rise('puff', '#cfc7b2', '#fff', 8, 34, 40, 60, 700, 40, 330); ripple('#cfc7b2', 2, 80, 330); break;
  case 'ghost':
   many(6, (i, a) => anim(part('blob', '#6d28d9', '#1e1038', T.x, T.y, 34 * z), [at(Math.cos(a) * 70 * z, Math.sin(a) * 50 * z, .6, 0, 0), at(Math.cos(a + 1.5) * 40 * z, Math.sin(a + 1.5) * 30 * z, 1, 0, 1), at(0, 0, .2, 0, 0)], 700, i * 60));
   rise('flame', '#7c3aed', '#c4b5fd', S(6), 30, 80, 40, 900, 70); break;
  case 'dragon':
   many(2, (i) => anim(part('ring', i ? c2 : c, c, T.x, T.y, 70 * z), [at(0, 0, .3, i ? 180 : 0, 1), at(0, 0, 2.2 * pw, i ? -90 : 90, 0)], 650, i * 130));
   ray(12, 25, 80 * pw, '#818cf8', 4, 100, 12); ripple(c, 2, 90, 150); flash('#4338ca', .25, 400); break;
  case 'dark': {
   const v = part('flat', '#000', '#000', 0, 0, 1); v.style.cssText = `position:absolute;inset:0;background:radial-gradient(circle at ${T.x}px ${T.y}px,#00000000 8%,#000000b0 75%);opacity:0`; anim(v, [{ opacity: 0 }, { opacity: 1, offset: .25 }, { opacity: 1, offset: .65 }, { opacity: 0 }], 800);
   many(4, (i) => { const L = 60 * z, x = L + rnd(30 * z); draw(svg(T.x - L + (i - 1.5) * 24 * z, base - 2 * L + 20 * z, 2 * L, 2 * L, stroke(`M${x} ${2 * L} C${x - 30 * z} ${L * 1.4} ${x + 30 * z} ${L} ${x} ${L * .3}`, '#2b1a4a', 6 * z) + stroke(`M${x} ${2 * L} C${x - 30 * z} ${L * 1.4} ${x + 30 * z} ${L} ${x} ${L * .3}`, '#c084fc', 1.8 * z)), 700, i * 70); });
   rise('blob', '#0a0a0a', '#2b2340', 6, 26, 60, 40, 800, 70); break; }
  case 'steel':
   fling('dot', '#ffd27a', '#fff', S(16), 6, 90, 60, 60, 600, 0); ray(8, 16, 70, '#fff', 3, 0, 10); ripple('#e5e7eb', 2, 80, 0);
   anim(part('star', '#fff', '#cbd5e1', T.x, T.y, 90 * z), [at(0, 0, .1), at(0, 0, 1.1, 20), at(0, 0, 1.4, 40, 0)], 300); break;
  case 'fairy':
   rise('heart', '#f9a8d4', '#fff0f8', 6, 24, 80, 50, 1000, 80); fling('spark', '#fde68a', '#fff', S(14), 16, 80, 50, 10, 700, 0);
   many(2, (i) => anim(part('ring', '#f9a8d4', '#fff', T.x, T.y, 80 * z), [at(0, 0, .3, 0, 1), at(0, 0, 2.2, 0, 0)], 700, i * 160)); flash('#fbcfe8', .25, 500); break;
  default: ripple('#fff', 2, 70, 0); fling('star', '#fff', '#ddd', S(8), 14, 70, 40, 40, 500, 0);
 }
}

/* Multi-tone pixel bitmaps used by custom animations via stamp(art, x, y, scale, palette, alpha, flip). */
const PX_SPRITES = {
 palmLeft:  '..##....|..#+#...|###+##..|#+++#+..|######+.|######+.|.#####..|..###...',
 palmRight: '....##..|...#+#..|..##+###|..+#+++#|.+######|.+######|..#####.|...###..',
 fist:      '.######.|#++#++##|########|#+++++##|########|.######.|..####..',
 star4:     '...+....|...+....|..+#+...|++###++.|..+#+...|...+....|...+....',
 crystal:   '...+....|..+#+...|.+###+..|+#####+.|+###-#+.|.+###-..|..#-#...|...-... ',
 leaf:      '.....##.|...##+#.|..##+##.|.##+##-.|##+##-..|#+##-...|##-.....',
 feather:   '......+.|....+##.|..+##+#.|+##+##-.|#++##-..|.+##-...|..--....',
 shroom:    '..####..|.#+##+#.|########|#++##++#|..####..|..+##-..|..+##-..|..----..',
 note1:     '....###.|....#+#.|....###.|....#...|..###...|.#++#...|.#++#...|..##....',
 note2:     '..######|..#+++#.|..#...#.|..#...#.|###..###|#+#..#+#|###..###',
 rock:      '..####..|.#+##+#.|##++####|#+####-#|#####--#|.#---##.|..----..',
 flame:     '...+....|..+#+...|..###.#.|.##+##-.|##+++##-|##+##--.|.##--...|..--....',
 flake:     '...+....|#..#..#.|.#+#+##.|+##+++#+|.#+#+##.|#..#..#.|...+....',
 skull:     '..####..|.#+##+#.|#.####.#|########|.#-#-#-.|..####..',
 bang:      '.##.|.##.|.##.|.##.|....|.##.|.##.',
 moon:      '..#####..|.#+++#++#|#++#++#++|#++###++#|####--###|#--###--#|.#--###-.|..-----..'
};

function customKey(name) { return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

/**
 * Pixel-art canvas runner for custom move choreography.
 * Snaps geometry to an integer `u` pixel grid and provides multi-tone bitmap stamping, lines, rings, hexes, and stars.
 */
function runPixelFX(ctx, opts, drawFn) {
 const scene = ctx.scene;
 if (!scene || !scene.getBoundingClientRect) return Promise.resolve();
 const box = scene.getBoundingClientRect();
 const W = Math.max(160, Math.round(box.width)), H = Math.max(100, Math.round(box.height));
 const z = W / 640, u = Math.max(2, Math.round(2.5 * z));
 const cv = document.createElement('canvas');
 cv.width = W; cv.height = H;
 cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:5;pointer-events:none;image-rendering:pixelated';
 scene.appendChild(cv);
 const g = cv.getContext && cv.getContext('2d');
 if (!g) { cv.remove(); return Promise.resolve(); }
 g.imageSmoothingEnabled = false;

 const clamp = (v) => Math.max(0, Math.min(1, v));
 const lerp = (a, b, t) => a + (b - a) * t;
 const snap = (v) => Math.round(v / u) * u;
 const rand2 = (i, k) => { const v = Math.sin(i * 127.1 + (k || 0) * 311.7) * 43758.5453; return v - Math.floor(v); };

 const px = (x, y, w, h, col, a) => {
  if (a != null && a <= 0) return;
  g.globalAlpha = a == null ? 1 : clamp(a);
  g.fillStyle = col;
  g.fillRect(snap(x), snap(y), Math.max(u, snap(w || u)), Math.max(u, snap(h || u)));
 };
 const disk = (cx, cy, r, col, a) => {
  const ir = Math.max(u, snap(r));
  g.globalAlpha = a == null ? 1 : clamp(a); g.fillStyle = col;
  for (let dy = -ir; dy <= ir; dy += u) {
   const hw = snap(Math.sqrt(Math.max(0, ir * ir - dy * dy)));
   if (hw > 0) g.fillRect(snap(cx - hw), snap(cy + dy), hw * 2, u);
  }
 };
 const ring = (cx, cy, rx, ry, col, thick, a) => {
  const steps = Math.max(24, Math.ceil((rx + ry) * 2 / u));
  const w = Math.max(u, snap(thick || u));
  for (let i = 0; i < steps; i++) {
   const q = (i / steps) * Math.PI * 2;
   px(cx + Math.cos(q) * rx - w * .5, cy + Math.sin(q) * ry - w * .5, w, w, col, a);
  }
 };
 const line = (x1, y1, x2, y2, col, w, a, jag, seed) => {
  const dist = Math.hypot(x2 - x1, y2 - y1) || 1;
  const n = Math.ceil(dist / u), nx = -(y2 - y1) / dist, ny = (x2 - x1) / dist;
  const s = Math.max(u, snap(w || u));
  let off = 0;
  for (let i = 0; i <= n; i++) {
   const t = i / n;
   if (jag && i > 0 && i < n && i % 3 === 0) off = (rand2(i, seed || 1) - .5) * jag;
   px(lerp(x1, x2, t) + nx * off - s * .5, lerp(y1, y2, t) + ny * off - s * .5, s, s, col, a);
  }
 };
 const hex = (cx, cy, r, col, w, a, rot) => {
  const th = rot || 0;
  for (let i = 0; i < 6; i++) {
   const a1 = th + i * Math.PI / 3, a2 = th + (i + 1) * Math.PI / 3;
   line(cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, cx + Math.cos(a2) * r, cy + Math.sin(a2) * r, col, w || u, a);
  }
 };
 const hexFill = (cx, cy, r, col, a) => {
  const ir = snap(r);
  g.globalAlpha = a == null ? 1 : clamp(a); g.fillStyle = col;
  for (let dy = -ir; dy <= ir; dy += u) {
   const ny = Math.abs(dy) / (ir || 1);
   const hw = snap(ir * Math.min(1, 1.15 - ny * .55));
   if (hw > 0) g.fillRect(snap(cx - hw), snap(cy + dy), hw * 2, u);
  }
 };
 const stamp = (key, cx, cy, sc, pal, a, flip) => {
  const rows = (PX_SPRITES[key] || PX_SPRITES.star4).split('|');
  const pu = Math.max(1, Math.round(u * (sc || 1)));
  const h = rows.length, w = rows[0].length;
  const x0 = snap(cx - (w * pu) / 2), y0 = snap(cy - (h * pu) / 2);
  g.globalAlpha = a == null ? 1 : clamp(a);
  rows.forEach((row, ry) => {
   for (let rx = 0; rx < row.length; rx++) {
    const ch = row[flip ? w - 1 - rx : rx].trim();
    if (!ch || ch === '.') continue;
    g.fillStyle = pal[ch] || pal['#'] || '#fff';
    g.fillRect(x0 + rx * pu, y0 + ry * pu, pu, pu);
   }
  });
 };
 const diamond = (cx, cy, r, col, a) => {
  const ir = Math.max(u, snap(r));
  g.globalAlpha = a == null ? 1 : clamp(a); g.fillStyle = col;
  for (let dy = -ir; dy <= ir; dy += u) {
   const hw = snap(ir - Math.abs(dy));
   if (hw > 0) g.fillRect(snap(cx - hw), snap(cy + dy), hw * 2, u);
  }
 };
 const tintScreen = (col, a) => { g.globalAlpha = clamp(a); g.fillStyle = col; g.fillRect(0, 0, W, H); };

 const midOf = (el) => {
  const r = (el.querySelector && el.querySelector('.bx-sprite') || el).getBoundingClientRect();
  return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top, w: r.width, h: r.height, own: el.classList && el.classList.contains('own') };
 };
 const allMons = (selector) => Array.from(scene.querySelectorAll(selector)).map(midOf);

 let tag = null;
 if (opts.label) {
  tag = document.createElement('b');
  tag.textContent = String(opts.label).toUpperCase();
  tag.style.cssText = `position:absolute;left:50%;top:7%;translate:-50% 0;z-index:6;color:#fff;background:#0b1120e6;border:2px solid ${opts.col || '#38bdf8'};box-shadow:0 0 12px ${opts.col || '#38bdf8'};border-radius:6px;padding:3px 14px;font:800 12px ui-monospace,Menlo,Consolas,monospace;letter-spacing:1.2px;white-space:nowrap;pointer-events:none`;
  scene.appendChild(tag);
 }

 const total = opts.dur || 1350, hitAt = opts.hitAt == null ? .55 : opts.hitAt;
 const helpers = { W, H, z, u, clamp, lerp, snap, rand2, px, disk, ring, line, hex, hexFill, stamp, diamond, tintScreen, midOf, allMons, g };
 let struck = false;

 return new Promise((resolve) => {
  let p = 0, tick = 0, last = Date.now();
  const done = () => { if (tag) tag.remove(); cv.remove(); resolve(); };
  const step = () => {
   if (!scene.isConnected) return done();
   const now = Date.now();
   p += (now - last) / (total * Math.max(.05, ctx.k()));
   last = now; tick++;
   if (!struck && p >= hitAt) {
    struck = true;
    if (ctx.onImpact) { ctx.onImpact(); ctx.onImpact = null; }
    if (opts.shake && scene.animate) {
     const mag = opts.shake;
     scene.animate([0, -mag, mag, -mag * .7, mag * .6, -mag * .3, 0].map((v, idx) => ({ translate: `${v * z}px ${(idx % 2 ? 3 : -1) * z}px` })), { duration: 360 * ctx.k() });
    }
   }
   g.clearRect(0, 0, W, H);
   try { drawFn(helpers, Math.min(1, p), tick); } catch (err) { return done(); }
   g.globalAlpha = 1;
   if (p >= 1) done(); else setTimeout(step, 28);
  };
  step();
 });
}

function fxMoveAnim(ctx, el, frames, dur, delay) {
 const img = el && el.querySelector && el.querySelector('.bx-sprite');
 if (img && img.animate) img.animate(frames, { duration: dur * ctx.k(), delay: (delay || 0) * ctx.k(), easing: 'cubic-bezier(.25,.7,.3,1)', fill: 'none' });
}

function fxHitSprite(ctx, el, col, dur) {
 const img = el && el.querySelector && el.querySelector('.bx-sprite');
 if (img && img.animate) img.animate([
  { translate: '0 0', scale: '1', filter: 'none' },
  { translate: '-8px 0', scale: '1.16 .84', filter: `brightness(1.85) drop-shadow(0 0 12px ${col})` },
  { translate: '7px 0', scale: '.92 1.08' },
  { translate: '-3px 0', scale: '1.03 .97' },
  { translate: '0 0', scale: '1', filter: 'none' }
 ], { duration: (dur || 420) * ctx.k(), fill: 'none' });
}

function customProtect(ctx, userEl, opts) {
 opts = opts || {};
 return runPixelFX(ctx, { label: opts.noBanner ? '' : (ctx.name || 'Protect'), col: '#38bdf8', dur: opts.dur || 1050, hitAt: .45 }, (D, p, tick) => {
  const M = D.midOf(userEl), R = 64 * D.z, env = Math.sin(p * Math.PI);
  const rise = D.clamp(p / .32);
  D.ring(M.x, M.y + 34 * D.z, R * 1.15 * rise, 18 * D.z * rise, '#38bdf8', D.u * 1.5, env);
  D.ring(M.x, M.y + 34 * D.z, R * .8 * rise, 12 * D.z * rise, '#e0f2fe', D.u, env);
  // Multi-cell interlocking hexagonal barrier
  const hexes = [[0, 0], [-.75, -.42], [.75, -.42], [-.75, .42], [.75, .42], [0, -.84], [0, .84]];
  hexes.forEach(([hx, hy], idx) => {
   const delay = idx * .045, hp = D.clamp((p - delay) / .35) * (1 - D.clamp((p - .72) / .28));
   if (hp <= 0) return;
   const cx = M.x + hx * R * .56, cy = M.y + hy * R * .52, cr = 22 * D.z * (0.4 + 0.6 * hp);
   D.hexFill(cx, cy, cr, idx % 2 ? '#22d3ee' : '#34d399', hp * .22);
   D.hex(cx, cy, cr, '#67e8f9', D.u, hp * .85, Math.PI / 6);
   D.hex(cx, cy, cr * .75, '#ffffff', D.u * .6, hp * .45, Math.PI / 6);
  });
  // Sweep highlight glint & orbiting shield nodes
  const scanY = M.y + (1 - (p * 2.2) % 1) * R * 1.4 - R * .7;
  D.line(M.x - R * .9, scanY, M.x + R * .9, scanY, '#ffffff', D.u, env * .7);
  for (let i = 0; i < 6; i++) {
   const a = p * 5.2 + (i * Math.PI) / 3;
   const sx = M.x + Math.cos(a) * R * 1.05, sy = M.y + Math.sin(a) * R * .75;
   D.stamp('crystal', sx, sy, .55, { '+': '#fff', '#': '#67e8f9', '-': '#0284c7' }, env);
  }
 });
}

const CUSTOM_MOVES = {
 protect: (ctx, u, targets) => customProtect(ctx, u),

 fakeout(ctx, u, targets) {
  const T0 = targets[0] || u;
  fxMoveAnim(ctx, u, [{ translate: '0 0' }, { translate: `${(T0.getBoundingClientRect().left - u.getBoundingClientRect().left) * .55}px ${(T0.getBoundingClientRect().top - u.getBoundingClientRect().top) * .55}px`, scale: '1.12 .92', offset: .28 }, { translate: '0 0', scale: '1' }], 650, 0);
  return runPixelFX(ctx, { label: 'Fake Out', col: '#fbbf24', dur: 1100, hitAt: .34, shake: 8 }, (D, p) => {
   targets.forEach((el) => {
    const T = D.midOf(el);
    // Twin converging pixel open palms
    if (p < .44) {
     const q = D.clamp(p / .34), gap = (1 - q) * 85 * D.z;
     D.stamp('palmRight', T.x - gap, T.y - 6 * D.z, 2.2, { '#': '#fef3c7', '+': '#fff' }, D.clamp(q * 2));
     D.stamp('palmLeft',  T.x + gap, T.y - 6 * D.z, 2.2, { '#': '#fef3c7', '+': '#fff' }, D.clamp(q * 2));
     if (p < .25) D.line(D.midOf(u).x, D.midOf(u).y, T.x, T.y, '#ffffff', D.u * 1.5, .45 * (1 - p / .25));
    }
    // High-contrast SLAP burst + expanding sonic wave
    if (p >= .32) {
     const h = D.clamp((p - .32) / .68), fade = 1 - h;
     if (h < .22) D.tintScreen('#fffbeb', .32 * (1 - h / .22));
     D.disk(T.x, T.y, 44 * D.z * (1 - h) * .9, '#ffffff', fade * .75);
     D.ring(T.x, T.y, (18 + 95 * h) * D.z, (12 + 65 * h) * D.z, '#fbbf24', D.u * 2, fade);
     D.ring(T.x, T.y, (12 + 65 * h) * D.z, (8 + 46 * h) * D.z, '#ffffff', D.u * 1.2, fade);
     for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2, r = (14 + 78 * h) * D.z;
      D.px(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .75, D.u * 2, D.u * 2, i % 2 ? '#fde047' : '#fff', fade);
     }
     // Dizzy flinch stars orbiting overhead
     for (let s = 0; s < 4; s++) {
      const sa = h * 7 + (s * Math.PI) / 2;
      D.stamp('star4', T.x + Math.cos(sa) * 34 * D.z, T.y - 42 * D.z + Math.sin(sa) * 9 * D.z, .75, { '+': '#fff', '#': s % 2 ? '#facc15' : '#fb923c' }, fade);
     }
    }
   });
  });
 },

 tailwind(ctx, u) {
  return runPixelFX(ctx, { label: 'Tailwind', col: '#38bdf8', dur: 1350, hitAt: .45 }, (D, p) => {
   const isOwn = u.classList.contains('own');
   const allies = D.allMons(isOwn ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   const dir = isOwn ? 1 : -1, fade = Math.sin(p * Math.PI);
   D.tintScreen('#0ea5e9', .12 * fade);
   // Sweeping multi-tone wind ribbons + pixel feathers across allied side
   for (let i = 0; i < 14; i++) {
    const prog = (p * 1.45 + D.rand2(i, 3)) % 1;
    const baseY = (isOwn ? D.H * (.5 + D.rand2(i, 4) * .45) : D.H * (.08 + D.rand2(i, 4) * .4));
    const headX = isOwn ? D.lerp(-40 * D.z, D.W * .75, prog) : D.lerp(D.W + 40 * D.z, D.W * .25, prog);
    const len = (55 + (i % 3) * 28) * D.z;
    for (let s = 0; s < 8; s++) {
     const q = s / 8, x = headX - dir * q * len, y = baseY + Math.sin(q * 6 + p * 12 + i) * 10 * D.z;
     D.px(x, y, D.u * (s < 3 ? 2 : 1.2), D.u * 1.2, s % 2 ? '#e0f2fe' : '#38bdf8', fade * (1 - q * .5));
    }
    if (i % 3 === 0) D.stamp('feather', headX + dir * 10 * D.z, baseY, .85, { '+': '#fff', '#': '#bae6fd', '-': '#38bdf8' }, fade, dir < 0);
   }
   // Speed boost chevrons + cyclone vortex behind every ally
   allies.forEach((A) => {
    for (let k = 0; k < 4; k++) {
     const kp = (p * 1.8 + k * .25) % 1, cy = A.y + 30 * D.z - kp * 95 * D.z;
     const rx = (28 - kp * 14) * D.z;
     D.ring(A.x, cy, rx, rx * .3, k % 2 ? '#7dd3fc' : '#fff', D.u, fade * (1 - kp));
    }
    for (let c = 0; c < 3; c++) {
     const cp = (p * 2 + c * .33) % 1, cy = A.y + 20 * D.z - cp * 75 * D.z;
     D.line(A.x - 16 * D.z, cy + 8 * D.z, A.x, cy, '#4ade80', D.u * 1.4, fade * (1 - cp));
     D.line(A.x + 16 * D.z, cy + 8 * D.z, A.x, cy, '#4ade80', D.u * 1.4, fade * (1 - cp));
    }
   });
  });
 },

 trickroom(ctx) {
  return runPixelFX(ctx, { label: 'Trick Room', col: '#ec4899', dur: 1550, hitAt: .5, shake: 5 }, (D, p) => {
   const cx = D.W / 2, cy = D.H / 2, env = Math.sin(p * Math.PI);
   D.tintScreen('#3b0764', .34 * env);
   // Inverted perspective wireframe cube shrinking & twisting
   const padX = D.lerp(12, 130, p) * D.z, padY = D.lerp(10, 82, p) * D.z;
   D.line(0, 0, padX, padY, '#f472b6', D.u * 1.3, env);
   D.line(D.W, 0, D.W - padX, padY, '#22d3ee', D.u * 1.3, env);
   D.line(0, D.H, padX, D.H - padY, '#22d3ee', D.u * 1.3, env);
   D.line(D.W, D.H, D.W - padX, D.H - padY, '#f472b6', D.u * 1.3, env);
   for (let k = 0; k < 5; k++) {
    const q = 1 - ((p * 1.4 + k / 5) % 1), x1 = 90 * D.z * q, y1 = 62 * D.z * q, w = D.W - 2 * x1, h = D.H - 2 * y1;
    const col = k % 2 ? '#e879f9' : '#38bdf8';
    D.line(x1, y1, x1 + w, y1, col, D.u, env * (1 - q * .4));
    D.line(x1 + w, y1, x1 + w, y1 + h, col, D.u, env * (1 - q * .4));
    D.line(x1 + w, y1 + h, x1, y1 + h, col, D.u, env * (1 - q * .4));
    D.line(x1, y1 + h, x1, y1, col, D.u, env * (1 - q * .4));
   }
   // Flipping checkered dimension tiles across arena
   for (let i = 0; i < 18; i++) {
    const tx = D.rand2(i, 11) * D.W, ty = D.rand2(i, 12) * D.H;
    const sz = Math.abs(Math.sin(p * 8 + i)) * 18 * D.z;
    D.diamond(tx, ty, sz, i % 2 ? '#f472b6' : '#67e8f9', env * .75);
   }
   // Backwards-spinning clock face in center
   const cr = 54 * D.z;
   D.disk(cx, cy, cr, '#1e1b4b', env * .45);
   D.ring(cx, cy, cr, cr, '#f0abfc', D.u * 1.6, env);
   const minA = -p * Math.PI * 6, hrA = -p * Math.PI * 1.5;
   D.line(cx, cy, cx + Math.cos(minA) * cr * .78, cy + Math.sin(minA) * cr * .78, '#67e8f9', D.u * 1.5, env);
   D.line(cx, cy, cx + Math.cos(hrA) * cr * .52, cy + Math.sin(hrA) * cr * .52, '#ffffff', D.u * 1.8, env);
  });
 },

 followme(ctx, u) {
  return runPixelFX(ctx, { label: 'Follow Me', col: '#f472b6', dur: 1350, hitAt: .45 }, (D, p) => {
   const M = D.midOf(u), fade = Math.sin(p * Math.PI);
   const foes = D.allMons(u.classList.contains('own') ? '.bx-mon.foe:not(.ko)' : '.bx-mon.own:not(.ko)');
   D.tintScreen('#090d1a', .35 * fade);
   // Dramatic vertical stage spotlight cone onto user
   for (let dy = 0; dy < M.y + 42 * D.z; dy += D.u) {
    const t = dy / Math.max(1, M.y + 42 * D.z), hw = D.lerp(18 * D.z, 76 * D.z, t);
    D.px(M.x - hw, dy, hw * 2, D.u, '#fbcfe8', .22 * fade * (1 - t * .3));
   }
   // Glowing bullseye target reticle + pulsing pink waves
   for (let k = 0; k < 3; k++) {
    const kp = (p * 1.7 + k / 3) % 1;
    D.ring(M.x, M.y + 30 * D.z, (20 + 68 * kp) * D.z, (8 + 24 * kp) * D.z, k % 2 ? '#f472b6' : '#fde047', D.u * 1.3, fade * (1 - kp));
   }
   const rr = (42 + Math.sin(p * 16) * 5) * D.z;
   D.ring(M.x, M.y, rr, rr, '#f472b6', D.u * 1.4, fade);
   D.line(M.x - rr * 1.2, M.y, M.x - rr * .6, M.y, '#fff', D.u * 1.3, fade);
   D.line(M.x + rr * .6, M.y, M.x + rr * 1.2, M.y, '#fff', D.u * 1.3, fade);
   D.line(M.x, M.y - rr * 1.2, M.x, M.y - rr * .6, '#fff', D.u * 1.3, fade);
   D.line(M.x, M.y + rr * .6, M.x, M.y + rr * 1.2, '#fff', D.u * 1.3, fade);
   // Foe gaze lines pulling inward + jumping '!' icon
   foes.forEach((F) => {
    const qp = (p * 2) % 1;
    D.px(D.lerp(F.x, M.x, qp), D.lerp(F.y, M.y, qp), D.u * 2.2, D.u * 2.2, '#fde047', fade);
   });
   D.stamp('bang', M.x, M.y - (52 + Math.abs(Math.sin(p * 14)) * 14) * D.z, 1.5, { '#': '#f43f5e', '+': '#fff' }, fade);
  });
 },

 ragepowder(ctx, u) {
  return runPixelFX(ctx, { label: 'Rage Powder', col: '#ef4444', dur: 1450, hitAt: .45 }, (D, p) => {
   const M = D.midOf(u), fade = Math.sin(p * Math.PI);
   const foes = D.allMons(u.classList.contains('own') ? '.bx-mon.foe:not(.ko)' : '.bx-mon.own:not(.ko)');
   D.tintScreen('#450a0a', .22 * fade);
   // Dense crimson-orange powder cloud swirling from user to foes
   for (let i = 0; i < 34; i++) {
    const q = D.clamp(p * 1.5 - D.rand2(i, 1) * .4), tg = foes[i % Math.max(1, foes.length)] || M;
    const x = D.lerp(M.x, tg.x, q) + Math.sin(q * 10 + i) * 32 * D.z;
    const y = D.lerp(M.y, tg.y, q) - Math.sin(q * Math.PI) * 44 * D.z + Math.cos(q * 8 + i) * 18 * D.z;
    D.disk(x, y, (8 + (i % 4) * 4) * D.z, i % 3 === 0 ? '#fb923c' : i % 2 ? '#ef4444' : '#fca5a5', fade * .72);
    D.px(x + 4 * D.z, y - 4 * D.z, D.u, D.u, '#fef08a', fade);
   }
   // Angry ember cross sparks popping around user & foes
   foes.concat([M]).forEach((T, ti) => {
    for (let s = 0; s < 3; s++) {
     const sp = (p * 2.4 + s * .33 + ti * .15) % 1;
     const bx = T.x + (s - 1) * 28 * D.z, by = T.y - 36 * D.z - sp * 14 * D.z;
     D.line(bx - 6 * D.z, by - 6 * D.z, bx + 6 * D.z, by + 6 * D.z, '#ffedd5', D.u, fade * (1 - sp));
     D.line(bx + 6 * D.z, by - 6 * D.z, bx - 6 * D.z, by + 6 * D.z, '#ef4444', D.u, fade * (1 - sp));
    }
   });
  });
 },

 spore(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Spore', col: '#a3e635', dur: 1450, hitAt: .62 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .35) {
    const q = p / .35;
    D.stamp('shroom', M.x, M.y - 44 * D.z, 1.8 * Math.sin(q * Math.PI), { '#': '#f97316', '+': '#fef08a', '-': '#a16207' }, 1);
   }
   // Drifting glowing pollen spores along sine curves
   for (let i = 0; i < 24; i++) {
    const start = D.rand2(i, 2) * .35, q = D.clamp((p - start) / .55);
    if (q <= 0 || q >= 1) continue;
    const x = D.lerp(M.x, T.x, q) + Math.sin(q * 11 + i) * 28 * D.z;
    const y = D.lerp(M.y - 24 * D.z, T.y - 12 * D.z, q) - Math.sin(q * Math.PI) * 58 * D.z;
    D.disk(x, y, 5.5 * D.z, i % 2 ? '#a3e635' : '#fef08a', Math.sin(q * Math.PI));
    D.px(x - D.u, y - D.u, D.u, D.u, '#fff', Math.sin(q * Math.PI));
   }
   // Pop + dreamy lavender/indigo sleep mist & Z pixels on target
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.ring(T.x, T.y, (16 + 75 * h) * D.z, (10 + 48 * h) * D.z, '#bef264', D.u * 1.4, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2 + h * 3, r = (18 + 32 * h) * D.z;
     D.disk(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .6 - h * 26 * D.z, 5 * D.z, '#c084fc', fade);
    }
    D.stamp('star4', T.x - 24 * D.z, T.y - 38 * D.z - h * 30 * D.z, .8, { '+': '#e0e7ff', '#': '#818cf8' }, fade);
    D.stamp('star4', T.x + 22 * D.z, T.y - 22 * D.z - h * 38 * D.z, 1.0, { '+': '#fff', '#': '#a5b4fc' }, fade);
   }
  });
 },

 helpinghand(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Helping Hand', col: '#f472b6', dur: 1200, hitAt: .45 }, (D, p) => {
   const M = D.midOf(u), A = D.midOf(targets[0] || u);
   const mx = (M.x + A.x) / 2, my = Math.min(M.y, A.y) - 42 * D.z;
   // Clapping pixel hands above user & ally
   if (p < .5) {
    const clap = Math.abs(Math.sin(p * Math.PI * 4)), gap = (1 - clap) * 32 * D.z;
    D.stamp('palmRight', mx - gap - 10 * D.z, my, 1.7, { '#': '#f9a8d4', '+': '#fff' }, 1);
    D.stamp('palmLeft',  mx + gap + 10 * D.z, my, 1.7, { '#': '#f9a8d4', '+': '#fff' }, 1);
    if (clap > .8) D.ring(mx, my, 38 * D.z, 38 * D.z, '#fde047', D.u * 1.5, .9);
   }
   // Empowering golden beam + cheerful pixel hearts/stars showering onto the ally
   if (p >= .35) {
    const h = D.clamp((p - .35) / .65), fade = Math.sin(h * Math.PI);
    D.px(A.x - 28 * D.z * fade, 0, 56 * D.z * fade, A.y + 32 * D.z, '#fde68a', .22 * fade);
    D.ring(A.x, A.y + 32 * D.z, (24 + 44 * h) * D.z, (9 + 15 * h) * D.z, '#fbbf24', D.u * 1.5, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2 + p * 4;
     D.stamp('star4', A.x + Math.cos(a) * 36 * D.z, A.y + 20 * D.z - h * 75 * D.z + Math.sin(a) * 10 * D.z, .8, { '+': '#fff', '#': i % 2 ? '#f472b6' : '#facc15' }, fade);
    }
   }
  });
 },

 partingshot(ctx, u, targets) {
  const dir = u.classList && u.classList.contains('own') ? -1 : 1;
  fxMoveAnim(ctx, u, [{ translate: '0 0' }, { translate: `${dir * 26}px 0`, opacity: .55, offset: .5 }, { translate: '0 0', opacity: 1 }], 700, 350);
  return runPixelFX(ctx, { label: 'Parting Shot', col: '#a855f7', dur: 1250, hitAt: .48, shake: 6 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#1e1b4b', .25 * Math.sin(p * Math.PI));
   // Dark tactical crosshair + crimson-violet parting sonic crescents
   const q = D.clamp(p / .55);
   if (p < .65) {
    D.ring(T.x, T.y, 46 * D.z * (1.4 - q * .4), 46 * D.z * (1.4 - q * .4), '#c084fc', D.u, 1 - D.clamp((p - .5) / .15));
    for (let w = 0; w < 3; w++) {
     const wp = D.clamp((p - w * .1) / .38);
     if (wp <= 0 || wp >= 1) continue;
     const wx = D.lerp(M.x, T.x, wp), wy = D.lerp(M.y, T.y, wp);
     D.diamond(wx, wy, 20 * D.z, w % 2 ? '#e879f9' : '#111827', 1);
     D.line(wx - 12 * D.z, wy - 16 * D.z, wx + 16 * D.z, wy, '#f43f5e', D.u * 1.5, 1);
     D.line(wx + 16 * D.z, wy, wx - 12 * D.z, wy + 16 * D.z, '#f43f5e', D.u * 1.5, 1);
    }
   }
   // Downward stat-drop chevrons + ninja smoke bomb puff at user
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    for (let c = 0; c < 4; c++) {
     const cx = T.x + (c - 1.5) * 16 * D.z, cy = T.y - 36 * D.z + h * 65 * D.z;
     D.line(cx - 8 * D.z, cy - 6 * D.z, cx, cy + 4 * D.z, '#60a5fa', D.u * 1.3, fade);
     D.line(cx + 8 * D.z, cy - 6 * D.z, cx, cy + 4 * D.z, '#60a5fa', D.u * 1.3, fade);
    }
    for (let s = 0; s < 8; s++) {
     const sa = (s / 8) * Math.PI * 2;
     D.disk(M.x + Math.cos(sa) * 32 * D.z * h, M.y + Math.sin(sa) * 20 * D.z * h, (16 - h * 8) * D.z, s % 2 ? '#475569' : '#1e293b', fade * .85);
    }
   }
  });
 },

 encore(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Encore', col: '#eab308', dur: 1350, hitAt: .45 }, (D, p) => {
   const T = D.midOf(targets[0] || u), fade = Math.sin(p * Math.PI);
   // Twin spotlights pinning the target
   for (let dy = 0; dy < T.y + 38 * D.z; dy += D.u) {
    const t = dy / Math.max(1, T.y + 38 * D.z), hw = D.lerp(10 * D.z, 54 * D.z, t);
    D.px(T.x - hw, dy, hw * 2, D.u, '#fef08a', .22 * fade);
   }
   // Clapping pixel hands & golden loop rings + orbiting musical notes
   for (let k = 0; k < 2; k++) {
    const kp = (p * 2 + k * .5) % 1;
    D.ring(T.x, T.y + 30 * D.z, (28 + 36 * kp) * D.z, (10 + 14 * kp) * D.z, '#facc15', D.u * 1.4, fade * (1 - kp));
   }
   const clap = Math.abs(Math.sin(p * Math.PI * 5));
   D.stamp('palmRight', T.x - (16 + (1 - clap) * 18) * D.z, T.y + 40 * D.z, 1.3, { '#': '#fde047', '+': '#fff' }, fade);
   D.stamp('palmLeft',  T.x + (16 + (1 - clap) * 18) * D.z, T.y + 40 * D.z, 1.3, { '#': '#fde047', '+': '#fff' }, fade);
   for (let n = 0; n < 6; n++) {
    const a = p * 6 + (n * Math.PI) / 3, ny = T.y - 10 * D.z - ((p * 1.6 + n / 6) % 1) * 58 * D.z;
    D.stamp(n % 2 ? 'note2' : 'note1', T.x + Math.cos(a) * 48 * D.z, ny, 1.1, { '#': n % 2 ? '#f472b6' : '#facc15', '+': '#fff' }, fade);
   }
  });
 },

 icywind(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Icy Wind', col: '#7dd3fc', dur: 1400, hitAt: .55, shake: 5 }, (D, p) => {
   const M = D.midOf(u), fade = Math.sin(p * Math.PI);
   D.tintScreen('#0284c7', .16 * fade);
   targets.forEach((el, ti) => {
    const T = D.midOf(el);
    // Arctic wind gusts & pixel snowflakes streaming from user across every foe
    for (let i = 0; i < 12; i++) {
     const q = D.clamp(p * 1.5 - i * .035);
     if (q <= 0 || q >= 1) continue;
     const x = D.lerp(M.x, T.x, q) + Math.sin(q * 9 + i) * 16 * D.z;
     const y = D.lerp(M.y, T.y, q) + Math.cos(q * 7 + i + ti) * 20 * D.z;
     D.line(x - 16 * D.z, y + 8 * D.z, x, y, '#bae6fd', D.u * 1.4, fade);
     if (i % 2 === 0) D.stamp('flake', x, y, .8, { '+': '#fff', '#': '#7dd3fc' }, fade);
    }
    if (p >= .48) {
     const h = D.clamp((p - .48) / .52), hf = 1 - h;
     D.ring(T.x, T.y + 28 * D.z, (18 + 62 * h) * D.z, (8 + 22 * h) * D.z, '#e0f2fe', D.u * 1.5, hf);
     for (let k = -2; k <= 2; k++) {
      D.stamp('crystal', T.x + k * 18 * D.z, T.y + 18 * D.z - Math.abs(k) * 5 * D.z, 1.3 * Math.sin(h * Math.PI), { '+': '#fff', '#': '#7dd3fc', '-': '#0284c7' }, hf);
     }
    }
   });
  });
 },

 electroweb(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Electroweb', col: '#facc15', dur: 1400, hitAt: .52, shake: 6 }, (D, p) => {
   const M = D.midOf(u), ts = targets.map((e) => D.midOf(e));
   const cx = ts.reduce((s, t) => s + t.x, 0) / Math.max(1, ts.length);
   const cy = ts.reduce((s, t) => s + t.y, 0) / Math.max(1, ts.length);
   const shoot = D.clamp(p / .38), fade = 1 - D.clamp((p - .75) / .25);
   // Twin lightning strands flying to anchor points
   if (p < .42) {
    D.line(M.x, M.y, D.lerp(M.x, cx - 75 * D.z, shoot), D.lerp(M.y, cy - 35 * D.z, shoot), '#fde047', D.u * 1.8, 1, 18 * D.z, 1);
    D.line(M.x, M.y, D.lerp(M.x, cx + 75 * D.z, shoot), D.lerp(M.y, cy + 35 * D.z, shoot), '#fff', D.u * 1.2, 1, 18 * D.z, 2);
   }
   // Woven electric spider-web cinching tight over target area
   if (p >= .28) {
    const w = D.clamp((p - .28) / .26), clinch = p > .52 ? 1 - D.clamp((p - .52) / .48) * .28 : 1;
    const R = 112 * D.z * w * clinch;
    for (let r = 0; r < 8; r++) {
     const a = (r / 8) * Math.PI * 2;
     D.line(cx, cy, cx + Math.cos(a) * R, cy + Math.sin(a) * R * .72, '#facc15', D.u * 1.2, fade, 5 * D.z, r + 5);
    }
    [0.35, 0.65, 0.95].forEach((scale, ri) => {
     const sr = R * scale;
     for (let s = 0; s < 8; s++) {
      const a1 = (s / 8) * Math.PI * 2, a2 = ((s + 1) / 8) * Math.PI * 2;
      D.line(cx + Math.cos(a1) * sr, cy + Math.sin(a1) * sr * .72, cx + Math.cos(a2) * sr, cy + Math.sin(a2) * sr * .72, ri % 2 ? '#fff' : '#fde047', D.u, fade);
     }
    });
    ts.forEach((T, idx) => {
     const sp = (p * 4 + idx) % 1;
     D.line(T.x - 24 * D.z, T.y - 20 * D.z, T.x + 24 * D.z, T.y + 20 * D.z, '#fef08a', D.u, fade, 16 * D.z, Math.floor(sp * 10) + 1);
    });
   }
  });
 },

 rockslide(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Rock Slide', col: '#a8977a', dur: 1450, hitAt: .45, shake: 11 }, (D, p) => {
   targets.forEach((el, ti) => {
    const T = D.midOf(el);
    // Staggered waves of heavy pixel boulders crashing from top sky onto targets
    for (let r = 0; r < 6; r++) {
     const start = r * .075 + ti * .04, q = D.clamp((p - start) / .38);
     const rx = T.x + (r - 2.5) * 20 * D.z;
     if (q > 0 && q < 1) {
      const ry = D.lerp(-40 * D.z, T.y + 20 * D.z, q * q);
      D.stamp('rock', rx, ry, 2.0 + (r % 2) * .5, { '#': '#78716c', '+': '#e7e5e4', '-': '#44403c' }, 1, r % 2);
     }
     if (q >= .85) {
      const sh = D.clamp((p - start - .32) / .45), fade = 1 - sh;
      if (fade > 0) {
       D.ring(T.x, T.y + 30 * D.z, (20 + 68 * sh) * D.z, (8 + 24 * sh) * D.z, '#d6d3d1', D.u * 1.4, fade);
       D.disk(rx + (r - 2.5) * 18 * D.z * sh, T.y + 28 * D.z - sh * 18 * D.z, 12 * D.z * (1 - sh * .4), '#a8a29e', fade * .7);
       D.px(rx + Math.cos(r * 2) * 38 * D.z * sh, T.y + Math.sin(r * 2) * 24 * D.z * sh, D.u * 2, D.u * 2, '#57534e', fade);
      }
     }
    }
   });
  });
 },

 heatwave(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Heat Wave', col: '#ff5a1f', dur: 1450, hitAt: .52, shake: 7 }, (D, p) => {
   const M = D.midOf(u), fade = Math.sin(p * Math.PI);
   D.tintScreen('#ef4444', .22 * fade);
   // Sweeping serrated fire wall + glowing ember wave across all targets
   targets.forEach((el, ti) => {
    const T = D.midOf(el);
    for (let i = 0; i < 12; i++) {
     const q = D.clamp(p * 1.35 - i * .035), fx = D.lerp(M.x, T.x, q) + Math.sin(q * 10 + i) * 18 * D.z;
     const fy = D.lerp(M.y, T.y, q) + Math.cos(q * 8 + i) * 12 * D.z;
     D.stamp('flame', fx, fy, 1.3 + (i % 3) * .35, { '+': '#fef08a', '#': '#ef4444', '-': '#991b1b' }, fade, i % 2);
    }
    if (p >= .4) {
     const h = D.clamp((p - .4) / .6), hf = 1 - h;
     for (let f = -3; f <= 3; f++) {
      const rx = T.x + f * 18 * D.z, ry = T.y + 32 * D.z - Math.sin(h * Math.PI) * (35 + (f % 2) * 22) * D.z;
      D.stamp('flame', rx, ry, 1.9, { '+': '#fef9c3', '#': '#f97316', '-': '#b91c1c' }, hf, (f + ti) % 2);
     }
     D.ring(T.x, T.y + 30 * D.z, (25 + 75 * h) * D.z, (10 + 28 * h) * D.z, '#fb923c', D.u * 1.6, hf);
    }
   });
  });
 },

 earthpower(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Earth Power', col: '#d97706', dur: 1450, hitAt: .48, shake: 12 }, (D, p) => {
   const M = D.midOf(u);
   if (p < .35) {
    const q = p / .35;
    D.ring(M.x, M.y + 32 * D.z, 68 * D.z * q, 22 * D.z * q, '#f59e0b', D.u * 1.8, 1 - q * .3);
   }
   targets.forEach((el) => {
    const T = D.midOf(el), groundY = T.y + 34 * D.z;
    // Glowing golden magma cracks splitting open beneath target
    const cr = D.clamp((p - .18) / .3), fade = 1 - D.clamp((p - .78) / .22);
    if (cr > 0) {
     for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2, ex = T.x + Math.cos(a) * 85 * D.z * cr, ey = groundY + Math.sin(a) * 26 * D.z * cr;
      D.line(T.x, groundY, ex, ey, '#f59e0b', D.u * 2, fade, 10 * D.z, k + 3);
      D.line(T.x, groundY, ex, ey, '#fef08a', D.u, fade, 10 * D.z, k + 3);
     }
    }
    // Towering volcanic lava pillar eruption + flying magma boulders
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), hf = 1 - h, colH = Math.sin(h * Math.PI) * 145 * D.z;
     D.px(T.x - 26 * D.z, groundY - colH, 52 * D.z, colH, '#b45309', hf * .85);
     D.px(T.x - 16 * D.z, groundY - colH * .95, 32 * D.z, colH * .95, '#f59e0b', hf);
     D.px(T.x - 7 * D.z, groundY - colH * .9, 14 * D.z, colH * .9, '#fef08a', hf);
     D.ring(T.x, groundY, (24 + 85 * h) * D.z, (9 + 30 * h) * D.z, '#f97316', D.u * 1.8, hf);
     for (let b = 0; b < 8; b++) {
      const bx = T.x + (b - 3.5) * 24 * D.z * h, by = groundY - Math.sin(h * Math.PI) * (90 + (b % 3) * 35) * D.z;
      D.stamp('rock', bx, by, 1.1, { '+': '#fef08a', '#': '#ea580c', '-': '#451a03' }, hf, b % 2);
     }
    }
   });
  });
 },

 closecombat(ctx, u, targets) {
  const T0 = targets[0] || u, M0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [{ translate: '0 0' }, { translate: `${(R0.left - M0.left) * .72}px ${(R0.top - M0.top) * .72}px`, scale: '1.15 .9', offset: .18 }, { translate: `${(R0.left - M0.left) * .68}px ${(R0.top - M0.top) * .68}px`, offset: .76 }, { translate: '0 0', scale: '1' }], 1250, 0);
  return runPixelFX(ctx, { label: 'Close Combat', col: '#ef4444', dur: 1350, hitAt: .72, shake: 12 }, (D, p) => {
   targets.forEach((el) => {
    const T = D.midOf(el);
    // 10-hit blistering punch barrage followed by huge final impact burst
    for (let b = 0; b < 10; b++) {
     const t0 = .12 + b * .058, bp = D.clamp((p - t0) / .14);
     if (bp <= 0 || bp >= 1) continue;
     const ang = D.rand2(b, 21) * Math.PI * 2, ox = Math.cos(ang) * 36 * D.z, oy = Math.sin(ang) * 28 * D.z;
     D.stamp('fist', T.x + ox * (1 - bp), T.y + oy * (1 - bp), 1.65, { '#': '#ef4444', '+': '#fff', '-': '#7f1d1d' }, 1 - bp * .5, b % 2);
     D.diamond(T.x + ox * .4, T.y + oy * .4, 24 * D.z * Math.sin(bp * Math.PI), b % 2 ? '#fde047' : '#fff', 1);
     D.line(T.x + ox * 1.3, T.y + oy * 1.3, T.x, T.y, '#fb923c', D.u * 1.5, 1 - bp);
    }
    if (p >= .68) {
     const h = D.clamp((p - .68) / .32), fade = 1 - h;
     if (h < .25) D.tintScreen('#fff', .28 * (1 - h / .25));
     D.ring(T.x, T.y, (22 + 108 * h) * D.z, (16 + 82 * h) * D.z, '#ef4444', D.u * 2.4, fade);
     D.ring(T.x, T.y, (16 + 74 * h) * D.z, (12 + 56 * h) * D.z, '#ffffff', D.u * 1.4, fade);
     for (let s = 0; s < 12; s++) {
      const a = (s / 12) * Math.PI * 2, r = (24 + 84 * h) * D.z;
      D.px(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .8, D.u * 2.2, D.u * 2.2, s % 2 ? '#facc15' : '#ef4444', fade);
     }
    }
   });
  });
 },

 grassyglide(ctx, u, targets) {
  const T0 = targets[0] || u, M0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [{ translate: '0 0' }, { translate: `${(R0.left - M0.left) * .7}px ${(R0.top - M0.top) * .7}px`, scale: '1.16 .88', filter: 'drop-shadow(0 0 12px #4ade80)', offset: .45 }, { translate: '0 0', scale: '1', filter: 'none' }], 1050, 0);
  return runPixelFX(ctx, { label: 'Grassy Glide', col: '#22c55e', dur: 1200, hitAt: .46, shake: 8 }, (D, p) => {
   const M = D.midOf(u);
   targets.forEach((el) => {
    const T = D.midOf(el), trail = D.clamp(p / .5);
    // Lush emerald grass stream erupting along glide path
    for (let i = 0; i < 16; i++) {
     const q = i / 15;
     if (q > trail) continue;
     const x = D.lerp(M.x, T.x, q), y = D.lerp(M.y + 24 * D.z, T.y + 24 * D.z, q) + Math.sin(q * Math.PI) * 16 * D.z;
     D.line(x - 10 * D.z, y + 6 * D.z, x + 12 * D.z, y - 18 * D.z, i % 2 ? '#4ade80' : '#22c55e', D.u * 1.5, 1 - D.clamp((p - .75) / .25));
     D.stamp('leaf', x, y - 12 * D.z, .95, { '#': '#22c55e', '+': '#d9f99d', '-': '#15803d' }, 1 - D.clamp((p - .75) / .25), i % 2);
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     D.line(T.x - 62 * D.z, T.y + 38 * D.z, T.x + 62 * D.z, T.y - 44 * D.z, '#4ade80', D.u * 2.8, fade);
     D.line(T.x - 56 * D.z, T.y + 32 * D.z, T.x + 56 * D.z, T.y - 38 * D.z, '#ffffff', D.u * 1.2, fade);
     D.ring(T.x, T.y, (18 + 86 * h) * D.z, (12 + 58 * h) * D.z, '#86efac', D.u * 1.5, fade);
     for (let l = 0; l < 10; l++) {
      const a = (l / 10) * Math.PI * 2 + h * 3, r = (20 + 68 * h) * D.z;
      D.stamp('leaf', T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .75, 1.0, { '#': '#4ade80', '+': '#ecfccb', '-': '#16a34a' }, fade, l % 2);
     }
    }
   });
  });
 },

 moonblast(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Moonblast', col: '#f472b6', dur: 1650, hitAt: .62, shake: 9 }, (D, p) => {
   const T = D.midOf(targets[0] || u), moonX = D.W * .5, moonY = 58 * D.z, fade = Math.sin(p * Math.PI);
   D.tintScreen('#09051a', .55 * fade);
   // Luminous pixel full Moon in upper sky
   const mr = 3.6 * D.clamp(p / .25);
   D.disk(moonX, moonY, 36 * D.z * D.clamp(p / .25), '#fde68a', .22 * fade);
   D.stamp('moon', moonX, moonY, Math.max(.5, mr), { '+': '#fffbeb', '#': '#fef08a', '-': '#cbd5e1' }, fade);
   // Moonlight energy threads converging then blasting target
   if (p >= .22 && p < .68) {
    const q = D.clamp((p - .22) / .4);
    const bx = D.lerp(moonX, T.x, q), by = D.lerp(moonY, T.y, q);
    D.line(moonX, moonY, bx, by, '#f472b6', D.u * 4.5, 1);
    D.line(moonX, moonY, bx, by, '#ffffff', D.u * 1.8, 1);
    D.disk(bx, by, 18 * D.z, '#fbcfe8', 1);
   }
   if (p >= .58) {
    const h = D.clamp((p - .58) / .42), hf = 1 - h;
    if (h < .2) D.tintScreen('#fbcfe8', .35 * (1 - h / .2));
    D.disk(T.x, T.y, 65 * D.z * (1 - h), '#fbcfe8', hf * .65);
    D.ring(T.x, T.y, (22 + 105 * h) * D.z, (14 + 72 * h) * D.z, '#f472b6', D.u * 2, hf);
    for (let s = 0; s < 10; s++) {
     const a = (s / 10) * Math.PI * 2 + h * 2, r = (18 + 86 * h) * D.z;
     D.stamp('star4', T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .78, 1.15, { '+': '#fff', '#': s % 2 ? '#f472b6' : '#fde047' }, hf);
    }
   }
  });
 },

 dracometeor(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Draco Meteor', col: '#6366f1', dur: 1700, hitAt: .55, shake: 12 }, (D, p) => {
   const M = D.midOf(u), fade = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .52 * fade);
   // Dragon skyward launch orb at user
   if (p < .34) {
    const q = p / .34;
    D.disk(M.x, D.lerp(M.y, -20 * D.z, q), 14 * D.z, '#818cf8', 1);
    D.line(M.x, M.y, M.x, D.lerp(M.y, -20 * D.z, q), '#c084fc', D.u * 2.5, 1);
   }
   // Blazing crimson-violet pixel meteors raining diagonally across targets
   targets.forEach((el, ti) => {
    const T = D.midOf(el);
    for (let m = 0; m < 5; m++) {
     const t0 = .22 + m * .09 + ti * .05, q = D.clamp((p - t0) / .35);
     const sx = T.x + (m - 2) * 32 * D.z - 90 * D.z, sy = -40 * D.z;
     const ex = T.x + (m - 2) * 16 * D.z, ey = T.y + (m % 2 - .5) * 16 * D.z;
     if (q > 0 && q < 1) {
      const mx = D.lerp(sx, ex, q), my = D.lerp(sy, ey, q);
      D.line(mx - 36 * D.z, my - 46 * D.z, mx, my, '#f97316', D.u * 3.5, .85);
      D.line(mx - 22 * D.z, my - 28 * D.z, mx, my, '#fef08a', D.u * 1.5, 1);
      D.disk(mx, my, 16 * D.z, '#6366f1', 1);
      D.disk(mx - D.u, my - D.u, 9 * D.z, '#f43f5e', 1);
      D.px(mx - D.u * 2, my - D.u * 2, D.u * 2, D.u * 2, '#fff', 1);
     }
     if (q >= .88) {
      const sh = D.clamp((p - t0 - .3) / .38), hf = 1 - sh;
      if (hf > 0) {
       D.ring(ex, ey, (18 + 84 * sh) * D.z, (12 + 56 * sh) * D.z, m % 2 ? '#818cf8' : '#f97316', D.u * 2, hf);
       D.stamp('flame', ex + Math.cos(m * 2) * 24 * D.z * sh, ey + Math.sin(m * 2) * 18 * D.z * sh, 1.5, { '+': '#fef08a', '#': '#a855f7', '-': '#4338ca' }, hf);
      }
     }
    }
   });
  });
 },

 hypervoice(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Hyper Voice', col: '#e2e8f0', dur: 1400, hitAt: .45, shake: 9 }, (D, p) => {
   const M = D.midOf(u), ts = targets.map((e) => D.midOf(e));
   const tx = ts.reduce((s, t) => s + t.x, 0) / Math.max(1, ts.length);
   const ty = ts.reduce((s, t) => s + t.y, 0) / Math.max(1, ts.length);
   const baseA = Math.atan2(ty - M.y, tx - M.x);
   // 5 cascading jagged pixel sonic arcs blasting toward foe formation
   for (let w = 0; w < 5; w++) {
    const wp = D.clamp((p - w * .11) / .52);
    if (wp <= 0 || wp >= 1) continue;
    const dist = wp * Math.hypot(tx - M.x, ty - M.y) * 1.18, spread = .58, fade = 1 - wp * .7;
    const col = w % 2 ? '#38bdf8' : '#ffffff';
    for (let s = -4; s < 4; s++) {
     const a1 = baseA + (s / 4) * spread, a2 = baseA + ((s + 1) / 4) * spread;
     const j1 = (s % 2 ? 1 : -1) * 7 * D.z, j2 = (s % 2 ? -1 : 1) * 7 * D.z;
     D.line(M.x + Math.cos(a1) * (dist + j1), M.y + Math.sin(a1) * (dist + j1), M.x + Math.cos(a2) * (dist + j2), M.y + Math.sin(a2) * (dist + j2), col, D.u * 2, fade);
    }
    D.stamp('note1', M.x + Math.cos(baseA + (w % 2 ? .32 : -.32)) * dist, M.y + Math.sin(baseA + (w % 2 ? .32 : -.32)) * dist, 1.0, { '#': '#7dd3fc', '+': '#fff' }, fade);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), hf = 1 - h;
    ts.forEach((T) => {
     D.ring(T.x, T.y, (16 + 78 * h) * D.z, (12 + 56 * h) * D.z, '#bae6fd', D.u * 1.6, hf);
     D.ring(T.x, T.y, (10 + 48 * h) * D.z, (8 + 36 * h) * D.z, '#ffffff', D.u, hf);
    });
   }
  });
 },

 shadowball(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Shadow Ball', col: '#7c3aed', dur: 1450, hitAt: .6, shake: 8 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#0f0720', .26 * Math.sin(p * Math.PI));
   // Charge phase: dark wisps spiralling into a 4-tone dithered void orb
   if (p < .34) {
    const q = p / .34, r = 24 * D.z * q;
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2 + q * 5, dist = (1 - q) * 70 * D.z + r;
     D.disk(M.x + Math.cos(a) * dist, M.y + Math.sin(a) * dist * .75, 5 * D.z, i % 2 ? '#a855f7' : '#1e1038', q);
    }
    D.disk(M.x, M.y, r, '#4c1d95', 1); D.disk(M.x, M.y, r * .6, '#090514', 1); D.ring(M.x, M.y, r, r, '#c084fc', D.u, 1);
   }
   // Launch phase with ghostly ring trail
   if (p >= .3 && p < .64) {
    const q = D.clamp((p - .3) / .32);
    const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q) + Math.sin(q * Math.PI * 3) * 14 * D.z;
    for (let t = 1; t <= 4; t++) {
     const tq = Math.max(0, q - t * .06);
     D.ring(D.lerp(M.x, T.x, tq), D.lerp(M.y, T.y, tq) + Math.sin(tq * Math.PI * 3) * 14 * D.z, (24 - t * 3) * D.z, (24 - t * 3) * D.z, '#7c3aed', D.u, .7 - t * .15);
    }
    D.disk(bx, by, 26 * D.z, '#6d28d9', 1);
    D.disk(bx, by, 17 * D.z, '#090514', 1);
    D.ring(bx, by, 26 * D.z, 26 * D.z, '#e9d5ff', D.u, 1);
   }
   // Detonation burst
   if (p >= .58) {
    const h = D.clamp((p - .58) / .42), hf = 1 - h;
    D.disk(T.x, T.y, 44 * D.z * (1 - h), '#1e1038', hf * .9);
    D.ring(T.x, T.y, (18 + 98 * h) * D.z, (14 + 74 * h) * D.z, '#a855f7', D.u * 2, hf);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + h * 2;
     D.stamp('flame', T.x + Math.cos(a) * 65 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h, 1.35, { '+': '#e9d5ff', '#': '#7c3aed', '-': '#090514' }, hf, i % 2);
    }
   }
  });
 },

 uturn(ctx, u, targets) {
  const T0 = targets[0] || u, M0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  const dx = R0.left - M0.left, dy = R0.top - M0.top;
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: `${dx * .45}px ${dy * .45 - 22}px`, scale: '1.12 .9', filter: 'drop-shadow(0 0 12px #84cc16)', offset: .24 },
   { translate: `${dx * .82}px ${dy * .82}px`, scale: '1.16 .88', offset: .45 },
   { translate: `${dx * .4}px ${dy * .4 + 26}px`, scale: '.95 1.05', offset: .74 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1150, 0);
  return runPixelFX(ctx, { label: 'U-turn', col: '#84cc16', dur: 1200, hitAt: .45, shake: 7 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0), mx = (M.x + T.x) / 2, my = (M.y + T.y) / 2;
   // Outbound curve then return boomerang curve
   const bez = (p0, p1, p2, t) => ({ x: (1 - t) * (1 - t) * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x, y: (1 - t) * (1 - t) * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y });
   const pt = p < .5 ? bez(M, { x: mx - 45 * D.z, y: my - 55 * D.z }, T, p / .5) : bez(T, { x: mx + 55 * D.z, y: my + 55 * D.z }, M, (p - .5) / .5);
   for (let k = 0; k < 6; k++) {
    const q = Math.max(0, p - k * .035);
    const tpt = q < .5 ? bez(M, { x: mx - 45 * D.z, y: my - 55 * D.z }, T, q / .5) : bez(T, { x: mx + 55 * D.z, y: my + 55 * D.z }, M, (q - .5) / .5);
    D.disk(tpt.x, tpt.y, (14 - k * 2) * D.z, k % 2 ? '#bef264' : '#65a30d', 1 - k * .15);
   }
   D.disk(pt.x, pt.y, 16 * D.z, '#ecfccb', 1);
   if (p >= .42 && p <= .88) {
    const h = D.clamp((p - .42) / .46), fade = 1 - h;
    D.line(T.x - 44 * D.z, T.y - 36 * D.z, T.x + 44 * D.z, T.y + 36 * D.z, '#a3e635', D.u * 2.5, fade);
    D.line(T.x + 44 * D.z, T.y - 36 * D.z, T.x - 44 * D.z, T.y + 36 * D.z, '#ffffff', D.u * 1.5, fade);
    D.ring(T.x, T.y, (18 + 72 * h) * D.z, (14 + 54 * h) * D.z, '#bef264', D.u * 1.4, fade);
   }
  });
 }
};

async function move(ctx, userEl, targetEls, type, cat) {
 const ck = customKey(ctx.name);
 if (CUSTOM_MOVES[ck]) {
  const hits = targetEls && targetEls.length ? targetEls : [userEl];
  const origImpact = ctx.onImpact;
  ctx.onImpact = () => {
   if (origImpact) origImpact();
   if (!/^(protect|tailwind|trickroom|followme|helpinghand|ragepowder|spore|encore)$/i.test(ck)) {
    hits.forEach((el) => fxHitSprite(ctx, el, '#fff', 400));
   }
  };
  await CUSTOM_MOVES[ck](ctx, userEl, hits);
  if (ctx.onImpact) { ctx.onImpact(); ctx.onImpact = null; }
  return;
 }
 const set = FX[String(type).toLowerCase()] || FX.normal; const ci = /^phys/i.test(cat) ? 0 : /^spec/i.test(cat) ? 1 : 2;
 const [motion, shape, c, c2] = set[ci].split(' ');
 ctx.type = type; ctx.motion = motion; const F = make(ctx); const { part, anim, at, trail } = F; const box = ctx.scene.getBoundingClientRect(); const z = box.width / 640;
 const mid = (el) => { const r = (el.querySelector('.bx-sprite') || el).getBoundingClientRect(); return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top }; };
 const U = mid(userEl);
 const hits = targetEls;
 await windUp(ctx, F, userEl, U, type, c, c2, z);
 if (ci === 0 && userEl !== targetEls[0]) { const T = mid(targetEls[0]); const img = userEl.querySelector('.bx-sprite');
  if (img) { const lunge = `${(T.x - U.x) * .65}px ${(T.y - U.y) * .65}px`; anim(img, [{ translate: '0 0' }, { translate: lunge, offset: .5 }, { translate: '0 0' }], 520, 0, { fill: 'none' });
   /* three fading afterimages trail the lunge, and speed streaks fly along it */
   const r = img.getBoundingClientRect(), cs = root.getComputedStyle ? root.getComputedStyle(img) : null;
   for (let i = 1; i <= 3; i++) { const g = img.cloneNode(); g.className = ''; g.removeAttribute('id'); g.style.cssText = `position:absolute;left:${r.left - box.left}px;top:${r.top - box.top}px;width:${r.width}px;height:${r.height}px;opacity:0;pointer-events:none;image-rendering:${cs ? cs.imageRendering : 'auto'};filter:brightness(1.6) drop-shadow(0 0 6px ${c})`; if (cs && cs.transform && cs.transform !== 'none') g.style.transform = cs.transform; F.layer.appendChild(g);
    anim(g, [{ translate: '0 0', opacity: 0 }, { translate: lunge, opacity: .38 - i * .07, offset: .5 }, { translate: '0 0', opacity: 0 }], 520, i * 55); }
   const a0 = Math.atan2(T.y - U.y, T.x - U.x) * 180 / Math.PI, dist = Math.hypot(T.x - U.x, T.y - U.y) || 1, nx = -(T.y - U.y) / dist, ny = (T.x - U.x) / dist;
   for (let i = 0; i < 6; i++) { const o = (i - 2.5) * 11 * z; const st = part('flat', c2, c2, U.x + nx * o, U.y + ny * o, 1); st.style.cssText = `position:absolute;left:${U.x + nx * o - 35 * z}px;top:${U.y + ny * o - z}px;width:${70 * z}px;height:${2.5 * z}px;border-radius:2px;background:linear-gradient(90deg,transparent,${c2});opacity:0`; anim(st, [at(0, 0, .6, a0, 0), at((T.x - U.x) * .4, (T.y - U.y) * .4, 1, a0, .85), at((T.x - U.x) * .7, (T.y - U.y) * .7, .5, a0, 0)], 300, 60 + i * 25); }
  }
  if (motion === 'dash') for (let i = 0; i < 8; i++) anim(part(shape, c, c2, U.x, U.y, 24 * z), [at(0, 0, .4), at((T.x - U.x) * .8, (T.y - U.y) * .8, 1, rnd(60), 0)], 300, i * 30);
  await F.wait(220); }
 if (motion === 'blackout') { const d = part('flat', '#000', '#000', 0, 0, 1); d.style.cssText = 'position:absolute;inset:0;background:#000'; anim(d, [{ opacity: 0 }, { opacity: .92, offset: .3 }, { opacity: 0 }], 600); await F.wait(200); }
 await pixelShow(ctx, type, ci, motion, U, hits.map(mid), [c, c2], z);
 await F.wait(ci === 2 ? 900 : 620);
 impact(ctx, F, targetEls, mid, c, c2, z, ci);
 if (ctx.onImpact) { ctx.onImpact(); ctx.onImpact = null; }
 await F.wait(ci === 2 ? 450 : 620); F.layer.remove();
}

/** The field takes on the type's colour, the move is named, and the user gathers energy. */
async function windUp(ctx, F, userEl, U, type, c, c2, z) {
 const { part, anim, at } = F;
 const wash = part('flat', c, c2, 0, 0, 1); wash.style.cssText = `position:absolute;inset:0;background:radial-gradient(circle at ${U.x}px ${U.y}px,${c}55,#0b102088 75%);opacity:0`;
 anim(wash, [{ opacity: 0 }, { opacity: 1, offset: .15 }, { opacity: 1, offset: .75 }, { opacity: 0 }], 1900);
 const tag = document.createElement('b'); tag.textContent = (ctx.name || type).toUpperCase(); tag.style.cssText = `position:absolute;left:50%;top:8%;translate:-50% 0;color:#fff;background:#0f172acc;border:2px solid ${c};box-shadow:0 0 14px ${c};border-radius:20px;padding:3px 16px;font-size:13px;letter-spacing:1px;white-space:nowrap;opacity:0`; F.layer.appendChild(tag);
 anim(tag, [{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none', offset: .15 }, { opacity: 1, offset: .85 }, { opacity: 0 }], 1600);
 for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; anim(part('dot', c, '#fff', U.x, U.y, 9 * z), [at(Math.cos(a) * 62 * z, Math.sin(a) * 48 * z, .3, 0, 0), at(Math.cos(a + .8) * 32 * z, Math.sin(a + .8) * 25 * z, 1.2), at(0, 0, .2, 0, 0)], 420, i * 12, { easing: 'ease-in' }); }
 for (let i = 0; i < 2; i++) anim(part('ring', c, c2, U.x, U.y + 34 * z, 110 * z), [{ transform: 'scale(1.6,.5)', opacity: 0 }, { transform: 'scale(1.2,.4)', opacity: .9, offset: .4 }, { transform: 'scale(.35,.12)', opacity: 0 }], 460, i * 150); // charge ring closing in on the feet
 for (let i = 0; i < 8; i++) anim(part('spark', c2, c, U.x + rnd(26 * z), U.y + 30 * z, 12 * z), [at(0, 0, .3, 0, 0), at(rnd(8 * z), -38 * z, 1, rnd(60)), at(rnd(14 * z), -75 * z, .2, rnd(120), 0)], 520, i * 45); // motes rising off the user
 const img = userEl.querySelector('.bx-sprite'); if (img) anim(img, [{ scale: '1', filter: 'none' }, { scale: '1.12 .9', filter: `drop-shadow(0 0 14px ${c}) brightness(1.25)`, offset: .65 }, { scale: '1', filter: 'none' }], 520, 0, { fill: 'none' });
 await F.wait(440);
}

/** Every target reacts: shockwave, sparks, squash and a coloured flash. Attacks also punch the camera in. */
function impact(ctx, F, targetEls, mid, c, c2, z, ci) {
 const { part, anim, at } = F; const pw = !ctx.mult || ctx.mult === 1 ? 1 : ctx.mult > 1 ? 1.35 : .7; // bigger burst and camera punch for a super effective hit, smaller for a resisted one
 targetEls.forEach((el) => {
  const T = mid(el); const img = el.querySelector('.bx-sprite');
  try { signature(F, ctx, ctx.type, ci, T, z, pw, c, c2); } catch (err) { /* the extra detail is decoration: never let it break the turn */ }
  anim(part('ring', c, c2, T.x, T.y, 46 * z), [at(0, 0, .3), at(0, 0, 2.8, 0, 0)], 500);
  if (ci < 2) for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + rnd(.3); anim(part('spark', c2, '#fff', T.x, T.y, 16 * z), [at(0, 0, 1), at(Math.cos(a) * 55 * z, Math.sin(a) * 42 * z, .8, 90), at(Math.cos(a) * 70 * z, Math.sin(a) * 55 * z + 20 * z, .1, 180, 0)], 550); }
  if (!img) return;
  if (ci < 2) anim(img, [{ translate: '0', scale: '1', filter: 'none' }, { translate: '-9px', scale: '1.18 .82', filter: `brightness(1.8) drop-shadow(0 0 16px ${c})` }, { translate: '8px', scale: '.92 1.08' }, { translate: '-4px', scale: '1.04 .97' }, { translate: '0', scale: '1', filter: 'none' }], 420, 0, { fill: 'none' });
  else anim(img, [{ filter: 'none', scale: '1' }, { filter: `drop-shadow(0 0 18px ${c}) brightness(1.3)`, scale: '1.07' }, { filter: 'none', scale: '1' }], 650, 0, { fill: 'none' });
 });
 if (ci < 2) { const T = mid(targetEls[0]); ctx.scene.style.transformOrigin = `${T.x}px ${T.y}px`; ctx.scene.animate([{ scale: '1' }, { scale: String(1 + .06 * pw), offset: .25 }, { scale: '1' }], { duration: 380 * ctx.k(), easing: 'ease-out' });
  if (pw > 1) ctx.scene.animate([0, -7, 7, -5, 5, -2, 0].map((x) => ({ translate: x + 'px 0' })), { duration: 380 * ctx.k() }); }
}

async function protect(ctx, el) {
 if (ctx.scene) return customProtect(ctx, el, { dur: 920, noBanner: !ctx.name });
 const F = make(ctx); const b = ctx.scene.getBoundingClientRect(), r = (el.querySelector('.bx-sprite') || el).getBoundingClientRect(); const x = r.left + r.width / 2 - b.left, y = r.top + r.height / 2 - b.top, s = b.width / 640 * 120;
 const d = F.part('ring', '#7ee8ff', '#38bdf8', x, y, s); d.style.background = 'radial-gradient(circle,#ffffff22 40%,#38bdf899)';
 F.anim(d, [F.at(0, 0, .2, 0, 0), F.at(0, 0, 1.15), F.at(0, 0, 1), F.at(0, 0, 1.08), F.at(0, 0, 1.3, 0, 0)], 900);
 F.anim(F.part('hex', '#e0faff', '#7dd3fc', x, y, s * .9), [F.at(0, 0, .3, 0, 0), F.at(0, 0, 1, 30, .9), F.at(0, 0, 1.2, 60, 0)], 900);
 await F.wait(900); F.layer.remove();
}

/** Stat change: orange arrows rise for a boost, blue arrows sink for a drop (more arrows for bigger changes). */
async function stat(ctx, el, key, delta) {
 const F = make(ctx); const b = ctx.scene.getBoundingClientRect(), r = (el.querySelector('.bx-sprite') || el).getBoundingClientRect(); const x = r.left + r.width / 2 - b.left, y = r.top + r.height / 2 - b.top, z = b.width / 640;
 const up = delta > 0, d = up ? -1 : 1, c = up ? '#ff9f1c' : '#3b82f6';
 for (let i = 0; i < 5 + 3 * Math.min(3, Math.abs(delta)); i++) {
  const a = F.part('flat', c, c, x + rnd(40 * z), y - d * 30 * z + rnd(14 * z), 20 * z); a.style.background = c; a.style.clipPath = up ? 'polygon(50% 0,100% 55%,68% 55%,68% 100%,32% 100%,32% 55%,0 55%)' : 'polygon(32% 0,68% 0,68% 45%,100% 45%,50% 100%,0 45%,32% 45%)';
  F.anim(a, [F.at(0, 0, .5, 0, 0), F.at(0, d * 30 * z, 1), F.at(0, d * 65 * z, .8, 0, 0)], 600, i * 45);
 }
 const t = document.createElement('b'); t.textContent = String(key).toUpperCase() + (up ? ' +' : ' \u2212') + Math.abs(delta); t.style.cssText = `position:absolute;left:${x}px;top:${y - 45 * z}px;translate:-50% 0;color:#fff;background:${c};border-radius:6px;padding:1px 6px;font-size:12px;white-space:nowrap;opacity:0`; F.layer.appendChild(t);
 F.anim(t, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none', offset: .25 }, { opacity: 1, offset: .8 }, { opacity: 0, transform: 'translateY(-6px)' }], 950);
 const img = el.querySelector('.bx-sprite'); if (img) F.anim(img, [{ filter: 'none' }, { filter: `drop-shadow(0 0 10px ${c}) brightness(1.3)` }, { filter: 'none' }], 700, 0, { fill: 'none' });
 await F.wait(1000); F.layer.remove();
}

function spot(ctx, el) {
 const b = ctx.scene.getBoundingClientRect(), r = (el.querySelector('.bx-sprite') || el).getBoundingClientRect();
 return { x: r.left + r.width / 2 - b.left, y: r.top + r.height / 2 - b.top, z: b.width / 640, w: b.width, h: b.height, own: el.classList.contains('own') };
}
function label(F, p, text, color) {
 const t = document.createElement('b'); t.textContent = text; t.style.cssText = `position:absolute;left:${p.x}px;top:${p.y - 48 * p.z}px;translate:-50% 0;color:#fff;background:${color};border-radius:6px;padding:1px 6px;font-size:12px;white-space:nowrap;opacity:0`; F.layer.appendChild(t);
 F.anim(t, [{ opacity: 0, transform: 'scale(.5)' }, { opacity: 1, transform: 'scale(1.2)', offset: .2 }, { opacity: 1, transform: 'none', offset: .8 }, { opacity: 0, transform: 'translateY(-10px)' }], 800);
}
const tint = (ctx, el, filters, dur, shift) => { const img = el.querySelector('.bx-sprite') || el; img.animate(filters.map((f, i) => ({ filter: f, translate: shift ? shift[i] : '0 0' })), { duration: dur * ctx.k(), easing: 'ease-out' }); };

/** Red flash plus a knock away from the attacker. */
async function hit(ctx, el) {
 const F = make(ctx); const d = el.classList.contains('own') ? -1 : 1; const off = 'brightness(1)';
 const red = 'brightness(.75) sepia(1) saturate(10) hue-rotate(-50deg) drop-shadow(0 0 8px #ef4444)';
 tint(ctx, el, [off, red, off, red, off], 420, ['0 0', `${d * 16}px ${-d * 6}px`, `${d * 9}px 0`, `${-d * 3}px 0`, '0 0']);
 await F.wait(430); F.layer.remove();
}
async function crit(ctx, el) {
 const F = make(ctx), p = spot(ctx, el);
 F.anim(F.part('star', '#ffb300', '#fff', p.x, p.y, 130 * p.z), [F.at(0, 0, .1), F.at(0, 0, 1.3, 25), F.at(0, 0, 1.7, 45, 0)], 500);
 F.anim(ctx.scene, [0, -9, 9, -6, 6, 0].map((x) => ({ translate: x + 'px 0' })), 360, 0, { fill: 'none' });
 label(F, p, 'CRITICAL HIT!', '#e11d48'); await F.wait(800); F.layer.remove();
}
async function miss(ctx, el) {
 const F = make(ctx), p = spot(ctx, el); const img = el.querySelector('.bx-sprite') || el; const d = p.own ? -1 : 1;
 F.anim(img, [{ translate: '0 0', opacity: 1 }, { translate: `${d * 38}px 0`, opacity: .35, offset: .3 }, { translate: `${d * 38}px 0`, opacity: .35, offset: .65 }, { translate: '0 0', opacity: 1 }], 600, 0, { fill: 'none' });
 label(F, p, 'MISS', '#64748b'); await F.wait(800); F.layer.remove();
}

// kind: [shape, colour, highlight, label, path, sprite tint]
const AIL = {
 heal: ['plus', '#22c55e', '#bbf7d0', '+HP', 'rise', 'brightness(1.4) drop-shadow(0 0 10px #22c55e)'],
 brn: ['flame', '#ef4444', '#fbbf24', 'BURN', 'rise', 'sepia(1) saturate(5) hue-rotate(-30deg)'],
 psn: ['bubble', '#9333ea', '#d8b4fe', 'POISON', 'rise', 'sepia(1) saturate(3) hue-rotate(220deg)'],
 tox: ['bubble', '#581c87', '#a855f7', 'BADLY POISONED', 'rise', 'sepia(1) saturate(5) hue-rotate(230deg) brightness(.7)'],
 par: ['bolt', '#facc15', '#fff', 'PARALYSIS', 'jitter', 'sepia(1) saturate(4) brightness(1.2)'],
 slp: ['z', '#c7d2fe', '#4338ca', 'SLEEP', 'drift', 'brightness(.65)'],
 frz: ['hex', '#7dd3fc', '#e0f2fe', 'FREEZE', 'encase', 'sepia(1) saturate(3) hue-rotate(160deg) brightness(1.3)'],
 cnf: ['star', '#fde047', '#fff', 'CONFUSION', 'orbit', 'hue-rotate(25deg)'] };

async function ailment(ctx, el, kind) {
 const [shape, c, c2, text, path, filter] = AIL[kind]; const F = make(ctx), p = spot(ctx, el), z = p.z;
 tint(ctx, el, ['none', filter, filter, 'none'], 1000, path === 'jitter' ? ['0 0', '-5px 0', '5px 0', '0 0'] : null);
 if (path === 'encase') F.anim(F.part(shape, c, c2, p.x, p.y, 115 * z), [F.at(0, 0, .3, 0, 0), F.at(0, 0, 1, 0, .8), F.at(0, 0, 1, 0, .8), F.at(0, 0, 1.35, 10, 0)], 1000);
 for (let i = 0; i < (path === 'drift' ? 3 : 10); i++) {
  const a = i / 10 * Math.PI * 2; const e = F.part(shape === 'z' || shape === 'plus' ? 'flat' : shape, c, c2, p.x + (path === 'orbit' || path === 'drift' ? 0 : rnd(38 * z)), p.y + (path === 'orbit' ? -35 * z : rnd(20 * z)), (path === 'encase' ? 14 : 24) * z);
  if (shape === 'z' || shape === 'plus') { e.style.background = 'none'; e.style.filter = 'none'; e.textContent = shape === 'z' ? 'Z' : '+'; e.style.font = `900 ${24 * z}px sans-serif`; e.style.color = c; e.style.textShadow = `0 0 4px ${c2}`; }
  let f;
  if (path === 'orbit') f = Array.from({ length: 9 }, (_, s) => { const t = a + s * .9; return F.at(Math.cos(t) * 38 * z, Math.sin(t) * 10 * z, 1, s * 60, s && s < 8 ? 1 : 0); });
  else if (path === 'drift') f = [F.at(0, -15 * z, .4, 0, 0), F.at(18 * z, -40 * z, 1, 12), F.at(36 * z, -68 * z, 1.4, -8, 0)];
  else if (path === 'jitter') f = [F.at(0, 0, .3, 0, 0), F.at(rnd(14), rnd(14), 1.2, rnd(40)), F.at(rnd(14), rnd(14), .4, rnd(40), 0), F.at(rnd(14), rnd(14), 1, rnd(40)), F.at(0, 0, .3, 0, 0)];
  else f = [F.at(0, 20 * z, .3, 0, 0), F.at(rnd(10), -5 * z, 1), F.at(rnd(16), -45 * z, .6, rnd(40), 0)];
  F.anim(e, f, path === 'drift' ? 700 : 650, i * (path === 'drift' ? 220 : 35));
 }
 label(F, p, text, c === '#c7d2fe' ? '#4338ca' : c === '#fde047' || c === '#facc15' ? '#a16207' : c);
 await F.wait(1100); F.layer.remove();
}

/** Shockwave ring plus dust puffs at the Pokemon's feet. */
function dust(F, p, color, delay) {
 const z = p.z, y = p.y + 34 * z;
 const ring = F.part('ring', color, color, p.x, y, 60 * z);
 F.anim(ring, [{ transform: 'scale(.2,.08)', opacity: 1 }, { transform: 'scale(2.2,.6)', opacity: 0 }], 500, delay);
 for (let i = 0; i < 10; i++) { const d = i % 2 ? 1 : -1; F.anim(F.part('puff', '#cbd5e1', '#fff', p.x, y, 22 * z), [F.at(0, 0, .3, 0, 0), F.at(d * (15 + i * 5) * z, -6 * z, 1, 0, .8), F.at(d * (30 + i * 6) * z, -20 * z, 1.5, 0, 0)], 600, delay); }
}

async function faint(ctx, el) {
 const img = el.querySelector('.bx-sprite') || el; const F = make(ctx), p = spot(ctx, el), z = p.z;
 const red = 'brightness(.8) sepia(1) saturate(9) hue-rotate(-50deg)';
 // stagger
 img.animate([0, -7, 7, -6, 6, -3, 0].map((x, i) => ({ translate: x + 'px 0', filter: i % 2 ? red : 'none' })), { duration: 600 * ctx.k() });
 await F.wait(650);
 label(F, p, 'FAINTED', '#991b1b');
 for (let i = 0; i < 14; i++) F.anim(F.part('dot', '#f87171', '#fff', p.x + rnd(32 * z), p.y + rnd(25 * z), 11 * z), [F.at(0, 0, .3, 0, 0), F.at(rnd(12), -35 * z, 1), F.at(rnd(24), -90 * z, .2, 0, 0)], 800, i * 40);
 dust(F, p, '#94a3b8', 500);
 const shadow = el.querySelector('.bx-shadow'); if (shadow) F.anim(shadow, [{ opacity: 1 }, { opacity: 0 }], 700);
 await img.animate([{ translate: '0 0', scale: '1', opacity: 1, filter: 'none' }, { translate: '0 -8px', scale: '.95 1.08', filter: 'grayscale(1)', offset: .25 }, { translate: '0 48px', scale: '1.15 .08', opacity: 0, filter: 'grayscale(1) brightness(.4)' }], { duration: 750 * ctx.k(), easing: 'ease-in', fill: 'forwards' }).finished;
 await F.wait(350); F.layer.remove();
}

/** Send-out: ball arcs in with a trail, opens in a pillar of light, the Pokemon lands. Recall: red beam, then the ball flies home. */
async function swap(ctx, el, entering) {
 const img = el.querySelector('.bx-sprite') || el; const F = make(ctx), p = spot(ctx, el), z = p.z;
 const hx = p.own ? 20 * z : p.w - 20 * z, hy = p.own ? p.h - 20 * z : p.y + 30 * z; const dx = p.x - hx, dy = p.y - hy;
 /* The ball: this Pokemon's own ball (random, stable for the battle). Art comes from assets/props/<ball>.png (see js/sim/props.js); with no image it is drawn in CSS in that ball's colours. */
 const PR = root.Sim && root.Sim.Props; const bname = ctx.ball ? ctx.ball(el.getAttribute('data-uid') || el.getAttribute('data-side') + ':' + el.getAttribute('data-slot')) : 'pokeball';
 const hide = entering ? img.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: 'forwards' }) : null; // keep the Pokemon hidden while the ball art loads
 const burl = PR && PR.loadBall ? await PR.loadBall(bname) : null;
 const ball = F.part('flat', '#fff', '#fff', hx, hy, 24 * z);
 ball.style.cssText += burl ? `;background:url("${String(burl).replace(/"/g, '%22')}") center/contain no-repeat;border:0;border-radius:0;filter:drop-shadow(0 2px 2px #0008)`
  : `;background:${PR && PR.ballCss ? PR.ballCss(bname) : 'linear-gradient(#ef4444 44%,#111 44% 56%,#fff 56%)'};border:2px solid #111;border-radius:50%`;
 const arc = [F.at(0, 0, 1), F.at(dx * .25, dy * .25 - 75 * z, 1.1, 270), F.at(dx * .5, dy * .5 - 100 * z, 1.15, 540), F.at(dx * .75, dy * .75 - 75 * z, 1.1, 810), F.at(dx, dy, 1, 1080)];
 if (entering) {
  for (let i = 3; i > 0; i--) F.anim(F.part('dot', '#fca5a5', '#fff', hx, hy, (18 - i * 3) * z), arc.map((f, n) => ({ transform: f.transform, opacity: n === 4 ? 0 : .6 })), 500, i * 35, { easing: 'linear' });
  F.anim(ball, arc, 500, 0, { easing: 'linear' });
  await F.wait(500);
  F.anim(ball, [F.at(dx, dy, 1), F.at(dx, dy - 18 * z, 1.5), F.at(dx, dy - 18 * z, 2.2, 0, 0)], 250);
  const col = F.part('flat', '#fff', '#fff', p.x, p.y, 1); col.style.cssText = `position:absolute;left:${p.x - 30 * z}px;top:0;width:${60 * z}px;height:${p.y + 36 * z}px;background:linear-gradient(90deg,transparent,#fff,transparent);opacity:0`;
  F.anim(col, [{ opacity: 0, transform: 'scaleX(.2)' }, { opacity: .95, transform: 'scaleX(1)' }, { opacity: 0, transform: 'scaleX(.05)' }], 450);
  for (let i = 0; i < 10; i++) { const a = i / 10 * Math.PI * 2; F.anim(F.part('spark', '#fde68a', '#fff', p.x, p.y, 20 * z), [F.at(0, 0, .3), F.at(Math.cos(a) * 65 * z, Math.sin(a) * 50 * z, 1, 120, 0)], 500, 100); }
  hide.cancel();
  dust(F, p, '#fff', 330);
  img.animate([{ scale: '.05', translate: '0 -25px', filter: 'brightness(9)' }, { scale: '1.15', translate: '0 -18px', filter: 'brightness(4)', offset: .45 }, { scale: '1.18 .85', translate: '0 4px', filter: 'none', offset: .75 }, { scale: '1', translate: '0 0', filter: 'none' }], { duration: 650 * ctx.k() });
  await F.wait(850);
 } else {
  const home = F.at(dx, dy, 1.4); F.anim(ball, [F.at(0, 0, 0), F.at(dx, dy, 1.6), home], 280); await F.wait(280);
  const bx = hx + dx, by = hy + dy;
  const beam = F.part('flat', '#f00', '#f00', p.x, p.y, 2); const sx = p.own ? p.x - 110 * z : p.x + 110 * z, sy = p.y + 25 * z;
  F.anim(ball, [home, F.at(sx - hx, sy - hy, 1.4)], 120);
  beam.style.cssText = `position:absolute;left:${sx}px;top:${sy - 6 * z}px;width:${Math.hypot(bx - sx, by - sy)}px;height:${12 * z}px;background:linear-gradient(#ef4444,#fecaca,#ef4444);box-shadow:0 0 16px #ef4444;border-radius:8px;transform-origin:0 50%;opacity:0`;
  const rot = `rotate(${Math.atan2(by - sy, bx - sx)}rad)`;
  F.anim(beam, [{ transform: rot + ' scaleX(0)', opacity: 1 }, { transform: rot + ' scaleX(1)', opacity: 1, offset: .25 }, { transform: rot + ' scaleX(1)', opacity: 1, offset: .75 }, { transform: rot + ' scaleX(0)', opacity: 0 }], 800);
  await F.wait(220);
  for (let i = 0; i < 12; i++) F.anim(F.part('dot', '#ef4444', '#fecaca', p.x + rnd(35 * z), p.y + rnd(30 * z), 10 * z), [F.at(0, 0, 1), F.at(sx - p.x, sy - p.y, .2, 0, 0)], 350, i * 25);
  await img.animate([{ translate: '0 0', scale: '1', opacity: 1, filter: 'none' }, { scale: '1.08', filter: 'sepia(1) saturate(9) hue-rotate(-50deg) brightness(1.3)', offset: .3 }, { translate: `${sx - p.x}px ${sy - p.y}px`, scale: '.04', opacity: 0, filter: 'sepia(1) saturate(9) hue-rotate(-50deg)' }], { duration: 550 * ctx.k(), easing: 'ease-in', fill: 'forwards' }).finished;
  F.anim(ball, [F.at(sx - hx, sy - hy, 1.4), F.at(sx - hx, sy - hy, 1.2, -25), F.at(sx - hx, sy - hy, 1.2, 25), F.at(sx - hx, sy - hy, 1.1), F.at(0, 0, .7, -720)], 520);
  await F.wait(540);
 }
 F.layer.remove();
}

/** Mega Evolution: energy spirals in, the Pokemon is sealed in a prism sphere that bursts to reveal the new form. change() swaps the sprite. */
async function mega(ctx, el, change) {
 let img = el.querySelector('.bx-sprite') || el; const F = make(ctx), p = spot(ctx, el), z = p.z;
 const hues = ['#f472b6', '#facc15', '#34d399', '#38bdf8', '#a78bfa'];
 const dim = F.part('flat', '#000', '#000', 0, 0, 1); dim.style.cssText = 'position:absolute;inset:0;background:#0b0620;opacity:0';
 F.anim(dim, [{ opacity: 0 }, { opacity: .65, offset: .15 }, { opacity: .65, offset: .85 }, { opacity: 0 }], 2300);
 for (let i = 0; i < 28; i++) { const a = i / 28 * Math.PI * 4, c = hues[i % 5]; F.anim(F.part('dot', c, '#fff', p.x, p.y, 14 * z), [F.at(Math.cos(a) * 130 * z, Math.sin(a) * 95 * z, .4, 0, 0), F.at(Math.cos(a + 2) * 65 * z, Math.sin(a + 2) * 50 * z, 1.2), F.at(0, 0, .3, 0, 0)], 800, i * 18); }
 img.animate([{ filter: 'none' }, { filter: 'brightness(8) drop-shadow(0 0 14px #fff)' }], { duration: 900 * ctx.k(), fill: 'forwards' });
 await F.wait(700);
 const orb = F.part('dot', '#a78bfa', '#fff', p.x, p.y, 125 * z); orb.style.background = 'conic-gradient(#f472b6,#facc15,#34d399,#38bdf8,#a78bfa,#f472b6)';
 F.anim(orb, [F.at(0, 0, .1, 0, 0), F.at(0, 0, 1, 180), F.at(0, 0, 1.08, 360), F.at(0, 0, 1.9, 480, 0)], 1000);
 await F.wait(600);
 img.getAnimations().forEach((a) => a.cancel());
 img = change() || img;
 for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; F.anim(F.part('shard', hues[i % 5], '#fff', p.x, p.y, 34 * z), [F.at(0, 0, .3, a * 57 + 90), F.at(Math.cos(a) * 120 * z, Math.sin(a) * 90 * z, 1.2, a * 57 + 90, 0)], 600, 100); }
 F.anim(ctx.scene, [0, -7, 7, -4, 4, 0].map((x) => ({ translate: x + 'px 0' })), 400, 100, { fill: 'none' });
 img.animate([{ filter: 'brightness(8)', scale: '.8' }, { filter: 'brightness(1.6) drop-shadow(0 0 18px #c4b5fd)', scale: '1.25', offset: .45 }, { filter: 'none', scale: '1' }], { duration: 800 * ctx.k() });
 label(F, p, 'MEGA EVOLUTION!', '#7c3aed');
 await F.wait(1000); F.layer.remove();
}

/** Result screen. kind: 'win' (confetti, fireworks, hopping team), 'loss' (dusk, rain, slumped team) or 'tie' (slow drifting lights). */
function ending(scene, kind, own) {
 const layer = document.createElement('div'); layer.style.cssText = 'position:absolute;inset:0;z-index:4;pointer-events:none;overflow:hidden;container-type:size'; scene.appendChild(layer);
 const add = (css) => { const e = document.createElement('i'); e.style.cssText = 'position:absolute;opacity:0;' + css; layer.appendChild(e); return e; };
 const loop = (e, frames, duration, delay) => e.animate(frames, { duration, delay: delay || 0, iterations: Infinity, fill: 'backwards' });
 const R = Math.random;
 const shade = add('inset:0');
 shade.style.background = kind === 'win' ? 'radial-gradient(circle at 50% 40%,#fde04766,transparent 70%)' : kind === 'loss' ? 'linear-gradient(#020617cc,#1e1b4b99 60%,#450a0acc)' : 'linear-gradient(#64748b55,#33415555)';
 shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 900, fill: 'forwards' });
 if (kind === 'win') {
  const c = ['#f43f5e', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];
  for (let i = 0; i < 70; i++) loop(add(`left:${R() * 100}%;top:-4%;width:7px;height:12px;background:${c[i % 5]}`), [{ translate: '0 0', rotate: '0deg', opacity: 1 }, { translate: `${rnd(60)}px 110cqh`, rotate: `${rnd(900)}deg`, opacity: 1 }], 2200 + R() * 1600, R() * 1800);
  for (let b = 0; b < 4; b++) for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; loop(add(`left:${15 + b * 23}%;top:${18 + (b % 2) * 16}%;width:6px;height:6px;border-radius:50%;background:${c[b]};box-shadow:0 0 8px ${c[b]}`), [{ translate: '0 0', opacity: 0 }, { translate: '0 0', opacity: 1, offset: .05 }, { translate: `${Math.cos(a) * 60}px ${Math.sin(a) * 60}px`, opacity: 0, offset: .6 }, { opacity: 0 }], 1800, b * 450); }
 } else if (kind === 'loss') {
  for (let i = 0; i < 80; i++) loop(add(`left:${R() * 110}%;top:-8%;width:2px;height:16px;rotate:12deg;background:linear-gradient(transparent,#93c5fd)`), [{ translate: '0 0', opacity: .7 }, { translate: '-45px 115cqh', opacity: .5 }], 650 + R() * 400, R() * 900);
 } else {
  for (let i = 0; i < 24; i++) loop(add(`left:${R() * 100}%;top:${20 + R() * 70}%;width:8px;height:8px;border-radius:50%;background:#e2e8f0;box-shadow:0 0 10px #fff`), [{ translate: '0 0', opacity: 0 }, { opacity: .8 }, { translate: `${rnd(30)}px -50px`, opacity: 0 }], 2600, R() * 2000);
 }
 scene.querySelectorAll('.bx-mon:not(.ko)').forEach((m, i) => {
  const img = m.querySelector('.bx-sprite'); if (!img || kind === 'tie') return;
  const won = m.classList.contains('own') === (kind === 'win');
  if (won) loop(img, [{ translate: '0 0' }, { translate: '0 -22px', offset: .25 }, { translate: '0 0', offset: .5 }, { translate: '0 0' }], 1100, i * 180);
  else img.animate([{ translate: '0 0', filter: 'none' }, { translate: '0 12px', filter: 'grayscale(1) brightness(.55)' }], { duration: 900, fill: 'forwards' });
 });
 const end = scene.querySelector('.bx-end'); if (!end) return;
 end.style.zIndex = 5; const title = end.querySelector('h2'); if (!title) return;
 if (kind === 'win') { title.style.textShadow = '0 0 18px #facc15'; title.animate([{ scale: '0', rotate: '-12deg' }, { scale: '1.35', rotate: '4deg', offset: .7 }, { scale: '1', rotate: '0deg' }], { duration: 700, easing: 'ease-out' }); }
 else if (kind === 'loss') title.animate([{ translate: '0 -90px', opacity: 0 }, { translate: '0 6px', opacity: 1, offset: .75 }, { translate: '0 0', opacity: 1 }], { duration: 1400, easing: 'ease-in' });
 else title.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 });
}

root.MoveFX = { FX, CUSTOM_MOVES, move, protect, stat, faint, swap, ending, mega, hit, crit, miss, ailment, AIL };
})(typeof window !== 'undefined' ? window : globalThis);
