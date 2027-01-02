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
function pixelShow(ctx, type, ci, motion, U, targets, col, z, targetEls, animFn) {
 const t0 = String(type).toLowerCase(), art = (ART[t0] || ART[ALIAS[t0]] || ART.steel).split('|');
 const scene = ctx.scene, box = scene.getBoundingClientRect(), cv = document.createElement('canvas');
 cv.width = Math.round(box.width); cv.height = Math.round(box.height); cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;image-rendering:pixelated'; scene.appendChild(cv);
 const g = cv.getContext && cv.getContext('2d'); if (!g) { cv.remove(); return Promise.resolve(); }
 const [c, c2] = col, unit = Math.max(2, Math.round(3 * z));
 const pw = !ctx.mult || ctx.mult === 1 ? 1 : ctx.mult > 1 ? 1.35 : .7;
 let seed = 7; const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); // same spread every frame
 const clamp = (v) => Math.max(0, Math.min(1, v)), lerp = (a, b, q) => a + (b - a) * q;
 const px = (x, y, w, h, color, a) => { g.globalAlpha = clamp(a == null ? 1 : a); g.fillStyle = color; g.fillRect(Math.round(x / unit) * unit, Math.round(y / unit) * unit, w, h); };
 const sprite = (x, y, s, a, flip) => { const u = Math.max(1, Math.round(unit * s)); art.forEach((row, j) => { for (let i = 0; i < row.length; i++) { const ch = row[flip ? row.length - 1 - i : i]; if (ch !== '.') { g.globalAlpha = clamp(a); g.fillStyle = ch === '+' ? '#fff' : c; g.fillRect(Math.round(x + (i - 3.5) * u), Math.round(y + (j - 3.5) * u), u, u); } } }); };
 const line = (x1, y1, x2, y2, color, w, a, jag) => { const n = Math.ceil(Math.hypot(x2 - x1, y2 - y1) / unit) || 1; let off = 0; for (let i = 0; i <= n; i++) { if (jag && i % 5 === 0) off = (rand() - .5) * jag; px(lerp(x1, x2, i / n) + off, lerp(y1, y2, i / n), w, w, color, a); } };
 const ring = (x, y, rx, ry, color, a) => { for (let i = 0; i < 48; i++) { const q = i / 48 * 6.283; px(x + Math.cos(q) * rx, y + Math.sin(q) * ry, unit, unit, color, a); } };
 const total = ci === 0 ? 850 : ci === 1 ? 1250 : 1100, hitAt = ci === 0 ? .2 : ci === 1 ? .52 : .45;
 const beamy = ['beam', 'jet', 'stream', 'swirlin', 'wave'].includes(motion), lobbed = ['rock', 'ground', 'poison'].includes(t0);
 let struck = false;
 const frame = (p, tick) => {
  seed = 11 + Math.floor(tick / 3); g.clearRect(0, 0, cv.width, cv.height);
  // Subtle user wind-up charge on early frames
  if (p < .32) {
   const q = p / .32, uFeet = U.y + 34 * z;
   ring(U.x, uFeet, 62 * z * (1 - q * .5), 16 * z * (1 - q * .5), c2, q * .8);
   for (let i = 0; i < 12; i++) { const a = i * 2.4 + q * 3, r = (1 - q) * 76 * z + 12; sprite(U.x + Math.cos(a) * r, U.y + Math.sin(a) * r * .7, .65, q); }
  }
  targets.forEach((T, ti) => {
   const dx = T.x - U.x, dy = T.y - U.y, feet = T.y + 42 * z;
   if (ci === 1 && p >= .2 && p < .74) {
    const q = clamp((p - .2) / .3), fade = 1 - clamp((p - .56) / .18);
    if (t0 === 'electric' && g.beginPath) {
     g.save(); g.strokeStyle = c; g.lineWidth = unit * 3; g.lineJoin = 'round';
     for (let i = -1; i <= 1; i++) {
      g.globalAlpha = fade * (i === 0 ? 1 : .65);
      g.strokeStyle = i === 0 ? '#ffffff' : c;
      g.beginPath(); g.moveTo(T.x + i * 28 * z, 0);
      for (let s = 1; s <= 7; s++) { const frac = s / 7; g.lineTo(lerp(T.x + i * 28 * z, T.x, frac) + (s < 7 ? (rand() - .5) * 38 * z : 0), T.y * frac); }
      g.stroke();
     }
     g.restore();
    } else if (beamy && g.beginPath) {
     const ex = U.x + dx * q, ey = U.y + dy * q;
     g.save(); g.lineCap = 'round';
     g.globalAlpha = fade * .28; g.strokeStyle = c; g.lineWidth = unit * 11; g.beginPath(); g.moveTo(U.x, U.y); g.lineTo(ex, ey); g.stroke();
     g.globalAlpha = fade * .9; g.strokeStyle = c; g.lineWidth = unit * 5.5; g.beginPath(); g.moveTo(U.x, U.y); g.lineTo(ex, ey); g.stroke();
     g.globalAlpha = fade; g.strokeStyle = c2; g.lineWidth = unit * 3; g.beginPath(); g.moveTo(U.x, U.y); g.lineTo(ex, ey); g.stroke();
     g.globalAlpha = fade; g.strokeStyle = '#ffffff'; g.lineWidth = unit * 1.4; g.beginPath(); g.moveTo(U.x, U.y); g.lineTo(ex, ey); g.stroke();
     g.restore();
    } else if (t0 === 'flying' && g.beginPath) {
     g.save(); g.strokeStyle = c2; g.lineWidth = unit * 2; g.globalAlpha = fade * .8;
     for (let lv = 0; lv < 5; lv++) { g.beginPath(); g.ellipse(T.x, feet - lv * 22 * z, (22 + lv * 11) * z, 9 * z, Math.sin(p * 12 + lv) * .15, 0, Math.PI * 2); g.stroke(); }
     g.restore();
    }
    for (let i = 0; i < 14; i++) { const w = clamp(q * 1.6 - i * .045); if (w <= 0 || w >= 1) continue; const wave = Math.sin(w * 12 + i) * (10 + i) * z; sprite(U.x + dx * w + wave * .4, U.y + dy * w + wave - (lobbed ? Math.sin(w * Math.PI) * 120 * z : 0), .7 + (i % 3) * .3, 1, dx < 0); }
   }
   if (ci === 2) {
    const fade = Math.sin(p * Math.PI);
    if (g.createRadialGradient) {
     const gr = g.createRadialGradient(T.x, T.y, 0, T.x, T.y, 78 * z);
     gr.addColorStop(0, c2); gr.addColorStop(1, 'rgba(0,0,0,0)');
     g.globalAlpha = fade * .32; g.fillStyle = gr; g.beginPath(); g.arc(T.x, T.y, 78 * z, 0, Math.PI * 2); g.fill();
    }
    ring(T.x, feet, (30 + 44 * p) * z * pw, (8 + 12 * p) * z * pw, c, fade);
    ring(T.x, feet, 72 * z * (1 - p), 19 * z * (1 - p), c2, fade);
    for (let i = 0; i < 12; i++) { const q = (p * 1.4 + i / 12) % 1, a = i * .52 + p * 7; sprite(T.x + Math.cos(a) * 52 * z, feet - q * 114 * z + Math.sin(a) * 8, .55 + .25 * (i % 2), fade * (1 - q * .5)); }
   }
   const h = clamp((p - hitAt - ti * .03) / (1 - hitAt)); if (ci === 2 || h <= 0 || h >= 1) return;
   const out = 1 - Math.pow(1 - h, 3), fade = 1 - h * h;
   if (g.createRadialGradient) {
    const gr = g.createRadialGradient(T.x, T.y, 0, T.x, T.y, (36 + 78 * out) * z * pw);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(.32, c); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = fade * .68; g.fillStyle = gr; g.beginPath(); g.arc(T.x, T.y, (36 + 78 * out) * z * pw, 0, Math.PI * 2); g.fill();
   }
   if (motion === 'slash' && g.beginPath) {
    g.save(); g.lineCap = 'round';
    for (let i = -1; i <= 1; i++) {
     const ang = -0.6 + i * 0.45;
     g.globalAlpha = fade; g.strokeStyle = c; g.lineWidth = unit * 4.5;
     g.beginPath(); g.arc(T.x, T.y, (42 + i * 10 + 18 * out) * z, ang - .7, ang + .7); g.stroke();
     g.strokeStyle = '#ffffff'; g.lineWidth = unit * 1.6;
     g.beginPath(); g.arc(T.x, T.y, (42 + i * 10 + 18 * out) * z, ang - .58, ang + .58); g.stroke();
    }
    g.restore();
   }
   if (g.beginPath) {
    // Anime radial impact lines
    g.save(); g.strokeStyle = '#ffffff'; g.lineWidth = unit * .7;
    for (let s = 0; s < 14; s++) {
     const sa = (s / 14) * Math.PI * 2 + .2, r0 = (24 + 14 * out) * z, r1 = (54 + 85 * out) * z * pw;
     g.globalAlpha = fade * .52; g.beginPath(); g.moveTo(T.x + Math.cos(sa) * r0, T.y + Math.sin(sa) * r0); g.lineTo(T.x + Math.cos(sa) * r1, T.y + Math.sin(sa) * r1); g.stroke();
    }
    g.restore();
   }
   ring(T.x, T.y, 118 * z * out * pw, 84 * z * out * pw, '#fff', fade);
   ring(T.x, T.y, 78 * z * out * pw, 56 * z * out * pw, c2, fade);
   for (let i = 0; i < 20; i++) { const a = rand2(i) * 6.283, v = (48 + rand2(i + 40) * 92) * z * pw, x = T.x + Math.cos(a) * v * out, y = T.y + Math.sin(a) * v * out * .8 + 115 * z * h * h; if (i % 3) px(x, y, unit * 2, unit * 2, i % 2 ? c : c2, fade); else sprite(x, y, .72, fade, i % 2); }
   if (t0 === 'ground' || t0 === 'rock' || t0 === 'fighting') {
    if (g.beginPath) {
     g.save(); g.strokeStyle = t0 === 'fighting' ? c2 : '#291507'; g.lineWidth = unit * 1.1; g.globalAlpha = fade * .75;
     for (let k = 0; k < 6; k++) { const ka = (k / 6) * Math.PI * 2; g.beginPath(); g.moveTo(T.x, feet); g.lineTo(T.x + Math.cos(ka) * 70 * z * out, feet + Math.sin(ka) * 24 * z * out); g.stroke(); }
     g.restore();
    }
   }
  });
 };
 function rand2(i) { const v = Math.sin(i * 127.1) * 43758.5453; return v - Math.floor(v); }
 return new Promise((resolve) => {
  const nowFn = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  const raf = typeof root.requestAnimationFrame === 'function' ? root.requestAnimationFrame.bind(root) : (fn) => setTimeout(fn, 16);
  let p = 0, tick = 0, last = nowFn();
  const done = () => { cv.remove(); resolve(); };
  const step = () => {
   if (!scene.isConnected) return done();
   const now = nowFn(); p += Math.min(50, Math.max(0, now - last)) / (total * Math.max(.05, ctx.k())); last = now; tick++;
   if (!struck && p >= hitAt) {
    struck = true;
    if (ctx.onImpact) { ctx.onImpact(); ctx.onImpact = null; }
    if (targetEls && animFn) {
     targetEls.forEach((el) => {
      const img = el.querySelector('.bx-sprite'); if (!img) return;
      const isDmax = !!(el && el.classList && el.classList.contains('is-dynamax'));
      if (ci < 2) animFn(img, isDmax
        ? [{ translate: '0', filter: 'none' }, { translate: '-9px', filter: `brightness(1.8) drop-shadow(0 0 16px ${c})` }, { translate: '8px' }, { translate: '-4px' }, { translate: '0', filter: 'none' }]
        : [{ translate: '0', scale: '1', filter: 'none' }, { translate: '-9px', scale: '1.18 .82', filter: `brightness(1.8) drop-shadow(0 0 16px ${c})` }, { translate: '8px', scale: '.92 1.08' }, { translate: '-4px', scale: '1.04 .97' }, { translate: '0', scale: '1', filter: 'none' }], 420, 0, { fill: 'none' });
      else animFn(img, isDmax
        ? [{ filter: 'none' }, { filter: `drop-shadow(0 0 18px ${c}) brightness(1.3)` }, { filter: 'none' }]
        : [{ filter: 'none', scale: '1' }, { filter: `drop-shadow(0 0 18px ${c}) brightness(1.3)`, scale: '1.07' }, { filter: 'none', scale: '1' }], 650, 0, { fill: 'none' });
     });
    }
    if (ci < 2 && targets[0] && scene.animate) {
     scene.style.transformOrigin = `${targets[0].x}px ${targets[0].y}px`;
     scene.animate([{ scale: '1' }, { scale: String(1 + .06 * pw), offset: .25 }, { scale: '1' }], { duration: 380 * ctx.k(), easing: 'ease-out' });
     if (pw > 1) scene.animate([0, -7, 7, -5, 5, -2, 0].map((x) => ({ translate: x * z + 'px 0' })), { duration: 380 * ctx.k() });
    }
   }
   try { frame(Math.min(1, p), tick); } catch (err) { return done(); }
   if (p >= 1) done(); else raf(step);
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
 const trail = (el, frames, dur, delay, o) => { for (let i = 1; i <= 3; i++) { const t = el.cloneNode(true); layer.insertBefore(t, el); anim(t, frames.map((f) => Object.assign({}, f, { opacity: (f.opacity == null ? 1 : f.opacity) * (.5 - i * .12) })), dur, delay + i * 32, o); } return anim(el, frames, dur, delay, o); };
 return { layer, wait, anim, part, at, trail };
}

/* Multi-tone pixel bitmaps used by custom animations via stamp(art, x, y, scale, palette, alpha, flip). */
const PX_SPRITES = {
 palmLeft:  '..........###...........|.........#+++#..........|....###..#+++#..###.....|...#+++#.#+++#.#+++#....|...#+++#.#+++#.#+++#.###|...#++#-.#+++#.#++#-#++#|...####-.#++#-.####-#++#|.##.####.#####.###..#++#|#++######+++++####.#+++#|#++#+++++#####+++++#++#-|#++#+++++++#+++++++###-.|.#++#+++++++++++++##---.|..#++#+++++++++++##--...|..#+++#+++++++++##---...|...##++#+++++++##---....|....##++++++++##---.....|.....#+++++++##---......|.....##-----##---.......|......##---##---........|.......-------..........',
 palmRight: '...........###..........|..........#+++#.........|.....###..#+++#..###....|....#+++#.#+++#.#+++#...|###.#+++#.#+++#.#+++#...|#++#-#++#.#+++#.-#++#...|#++#-####.-#++#-.####...|#++#..###.#####.####.##.|#+++#.####+++++######++#|-#++#+++++#####+++++#++#|.-###+++++++#+++++++##++|.---##+++++++++++++#++#.|...--##+++++++++++##++#.|...---##+++++++++#+++##.|....---##+++++++##++##..|.....---##++++++++##....|......---##+++++++##....|.......---##-----##.....|........---##---##......|..........-------.......',
 fist:      '....####..####..####..####..|...#++++##++++##++++##++++#.|..#+++++##+++++#+++++#++++#-|..#+++###++++###++++###++##-|..#+++###++++###++++###++##-|..#++++##++++##++++##++++##-|..#----##----##----##----##-|..####----###----###----###-|.#++++####++++####++++####-.|#+++++++++##+++++##+++++##-.|#+++++####+++++++++####++#-.|#++###----########----###--.|.##--######++++++#####---#-.|..#---#++++++++++++++#---#-.|..#---##++++++++++++##---#-.|...#---###++++++++###---#...|...#----############---#....|....##---##########---##....|.....###------------###.....|.......--------------.......',
 star4:     '...........++...........|...........++...........|..........+##+..........|.........++##++.........|........++####++........|.......++######++.......|......++###++###++......|....+++####++####+++....|..++++#####++#####++++..|++++++#####++#####++++++|++++++#####++#####++++++|..++++#####++#####++++..|....+++####++####+++....|......++###++###++......|.......++######++.......|........++####++........|.........++##++.........|..........+##+..........|...........++...........|...........++...........',
 crystal:   '...........++...........|..........+##+..........|.........+#++#+.........|........+#+##+#+........|.......+#++##++#+.......|......+#++####++#+......|.....+#++######++#+.....|....+#++########++#+....|...+#++##########++#+...|..+#++############++#+..|..+##+++++####+++++##+..|...######--##--######...|....#####--##--#####....|.....####--##--####.....|......###------###......|.......##------##.......|........#------#........|.........------.........|..........----..........|...........--...........',
 leaf:      '..........##..|........##++#.|......##+++##.|.....##+++###.|....##++++##-.|...##+++###-..|..##++####-...|.##++####-....|.#++###--.....|.#####--......|.##--.........|.#-...........',
 feather:   '..........++..|........++##..|......++##+#..|.....+##+##+#.|....+##+##+#-.|...+##+##+#-..|..+##+##+#-...|.##+##+##-....|.#++##+-......|.####--.......|.##--.........|.--...........',
 shroom:    '....######....|..##++##++##..|.#+++####+++#.|#++++####++++#|##############|.#+++####+++#.|..##########..|....+##++#-...|....+##++#-...|....+####--...|....-------...',
 note1:     '......######..|......#++++#..|......######..|......#....#..|......#....#..|...####....#..|..#++++#...#..|..#++++#......|..######......|...----.......',
 note2:     '..##########..|..#++++++++#..|..#........#..|..#........#..|####......####|#++#......#++#|#++#......#++#|####......####',
 rock:      '........########........|......##++++++++##......|....##++++++++++++##....|...#++++++####++++++#...|..#++++++######++++++#..|.#++++++########++++++#.|#++++++##########++--++#|#++++++##########----++#|#++++++#########------+#|##+++++########-------##|.##+++########-------##.|..###++######-------##..|...###+#####-------##...|....#######-------##....|.....#####-------##.....|......####------##......|.......###-----##.......|........--------........',
 flame:     '...........++...........|..........+##+..........|.........+####+.........|........+###+##+........|.......+##++###+...#....|......+##++++##+..+#+...|.....+##++++++##.+#++#..|....+##++++++++##++##-..|...+##++++++++++###+#-..|..+##+++++##+++++####-..|..##+++++####+++++###-..|.##+++++##++##+++++###-.|.##++++##++++##++++##--.|.##++++##++++##++++##--.|..##+++###++###+++##---.|..###+++######+++###---.|...###+++####+++###---..|....####++++++####---...|.....####----####---....|.......----------.......',
 flake:     '......++......|.#....##....#.|..#..####..#..|...#+#++#+#...|..++######++..|++++##++##++++|..++######++..|...#+#++#+#...|..#..####..#..|.#....##....#.|......++......',
 skull:     '......############......|....##++++++++++++##....|...#++++++++++++++++#...|..#++++++######++++++#..|.#+++++++######+++++++#.|.#++++++########++++++#.|#+++++##++####++##+++++#|#++++###--####--###++++#|#++++###--####--###++++#|#+++++##++####++##+++++#|.#+++++++######+++++++#.|..#+++++++####+++++++#..|...####+++####+++####...|....##-###----###-##....|....##-#-#-##-#-#-##....|.....#-#-#-##-#-#-#.....|.....##############.....|......##--####--##......|.......----------.......|........--------........',
 bang:      '.###.|.###.|.###.|.###.|.###.|.###.|.....|.###.|.###.',
 moon:      '....######....|..##+++++++#..|.#++++#####...|#++++##.......|#++++##.......|#+++++##......|.#+++++####...|..##++++++++..|....######....',
 log:       '.##########.|#++######--#|#++######--#|############|#++#--##++##|############|#--######++#|.-########-.',
 hoof:      '......############......|.....#++++++++++++#.....|....#+++++####+++++#....|...#+++++#++++#+++++#...|...#++++#++##++#++++#...|..#+++++#++##++#+++++#..|..#++++#++#--#++#++++#..|..#++++#++#--#++#++++#..|..#++++#++#--#++#++++#..|..#++++#++#--#++#++++#..|.#+++++#++#--#++#+++++#.|.#++++#++#----#++#++++#.|.#++++#++#----#++#++++#.|.#####--##----##--#####.|.#------##----##------#.|.#------##----##------#.|..#-----##----##-----#..|...#----########----#...|....###----------###....|......------------......',
 fin:       '........###...|......######..|.....##+++##..|....##+##+##..|...##+####+#..|..##+######-..|.###-------...|###--------...',
 spirit:    '....####....|...#++++#...|..#++#++#...|.#++#++#++#.|.#++++++++#.|.#++++++++#.|..########..|...##--##...|..#--..--#..|...--..--...',
 dish:      '...++++++...|..#++##++#..|.#++++++++#.|############|.#--------#.|..--------..',
 coin:      '...######...|..#++++++#..|.#++####++#.|#++#++++#++#|#++#++++#++#|#++#++++#++#|.#++####++#.|..#++++++#..|...######...',
 fang:      '..###..............###..|.#####............#####.|##+++##..........##+++##|#++++###........###++++#|.#++++###......###++++#.|..#++++###....###++++#..|...#++++########++++#...|....#++++######++++#....|.....#++++####++++#.....|......##+++##+++##......|.......##++++++##.......|........###++###........|.........######.........|..........----..........',
 sword:     '..................+++##.|.................+##+##.|................+##+##-.|...............+##+##-..|..............+##+##-...|.............+##+##-....|............+##+##-.....|...........+##+##-......|..........+##+##-.......|.........+##+##-........|........+##+##-.........|...##..+##+##-..........|..#++###+##--...........|...#++++##--............|..##---##--.............|.##----#--..............|#-----#--...............|.-----..................',
 thorn:     '....+....|...+#+...|..+###+..|.+#####+.|.#+#-#+#.|###---###',
 doll:      '..########..|.#++++++++#.|#++#++++#++#|.#--####--#.|.#--####--#.|..########..|..-#.##.#-..|..--.--.--..',
 kick:      '...............#######....|..............#+++++++#...|.............#++++++++#...|............#++++#++++#...|...........#++++#+++++#...|..........#++++#+++++#-...|.........#++++#+++++#--...|...#####.#++++#++++#---...|..#+++++##+++##++++#---...|.#++++++++++##++++##---...|#+++++++++++#++++##---#...|#+++++######+++++#----#...|#++++#------++++#----#....|.#+++##-----###+#####.....|..###--#####---#----#.....|...#--------###----#......|....###----------##.......|......------------........',
 zzz:       '########.|......##.|.....##..|....##...|...##....|..##.....|########.',
 bug:       '.#......#..|..#....#...|..######...|.##++++##..|#++####++#.|#--#--#--#.|..------...',
 shell:     '...######...|..#++##++#..|.#++####++#.|#++##--##++#|.#---##---#.|..--------..',
 bolt:      '............########....|...........#+++++++#....|..........#+++++++#.....|.........#+++++++#......|........#+++++++#+......|.......#+++++++#++......|......#+++++++#+++......|....##++++++++++++##....|..##++++++++++++++++##..|..######++++++++######..|........#+++++++##......|.......#+++++++#-.......|......#+++++++#-........|.....#+++++++#-.........|....#+++++++#-..........|...#+++++++#-...........|..#+++++++#-............|.#+++++++#-.............|.##----##-..............|..------................',
 lance:     '..........+++.|........++###.|.......++##+#.|......+##+#-..|.....+##+#-...|....+##+#-....|...+##-#-.....|..##--#-......|.##--#-.......|#---..........',
 heart:     '..######......######..|.########....########.|#++++++++#..#++++++++#|#+++++++++##+++++++++#|#++++++++++++++++++++#|#++++++++++++++++++++#|#++++++++++++++++++++#|.#++++++++++++++++++#-|..#++++++++++++++++#-.|...#++++++++++++++#---|....#++++++++++++#---.|.....#++++++++++#---..|......#++++++++#---...|.......#++++++#---....|........#++++#---.....|.........#++#---......|..........##---.......|...........---........',
 padlock:   '...######...|..#......#..|..#......#..|############|#++#++++#++#|#++#----#++#|#++#----#++#|############',
 tear:      '......+.......|.....+#+......|....#####.....|...##+++##....|..##+++++##...|.##++###++##..|.#+++###+++#-.|.#++#####++#-.|..###---###...|...-------....',
 shield:    '..####################..|.#++++++++++++++++++++#.|#+++################+++#|#++#++++++++++++++++#++#|#++#++++++####++++++#++#|#++#+++++#++++#+++++#++#|#++#+++++#++++#+++++#++#|#++#++++#++++++#++++#++#|#++#++++#++++++#++++#++#|.#++#++++#++++#++++#++#.|..#++#++++####++++#++#..|...#++#++++++++++#++#...|....#++#++++++++#++#....|.....#++########++#.....|......##++++++++##......|.......##------##.......|........##----##........|.........######.........',
 cudgel:    '.....####++..|....#######+.|...###+#+##+.|..####+##--..|...###+##....|..###+##-....|.###+##-.....|#--#--.......|--...........',
 anger:     '.##....##.|..##..##..|...####...|#####.####|...####...|..##..##..|.##....##.'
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
 cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;z-index:4;pointer-events:none;image-rendering:pixelated';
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
  const al = a == null ? 1 : clamp(a);
  if (al <= 0) return;
  if (g.beginPath && g.arc && g.fill) {
   g.globalAlpha = al * .24;
   g.fillStyle = col;
   g.beginPath(); g.arc(cx, cy, Math.max(u, ir * 1.28), 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = al; g.fillStyle = col;
  for (let dy = -ir; dy <= ir; dy += u) {
   const hw = snap(Math.sqrt(Math.max(0, ir * ir - dy * dy)));
   if (hw > 0) g.fillRect(snap(cx - hw), snap(cy + dy), hw * 2, u);
  }
 };
 const ring = (cx, cy, rx, ry, col, thick, a) => {
  const al = a == null ? 1 : clamp(a);
  if (al <= 0) return;
  const w = Math.max(u, snap(thick || u));
  if (g.ellipse && g.stroke) {
   g.globalAlpha = al * .28;
   g.strokeStyle = col;
   g.lineWidth = w * 2.1;
   g.beginPath(); g.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2); g.stroke();
  }
  const steps = Math.max(24, Math.ceil((rx + ry) * 2 / u));
  for (let i = 0; i < steps; i++) {
   const q = (i / steps) * Math.PI * 2;
   px(cx + Math.cos(q) * rx - w * .5, cy + Math.sin(q) * ry - w * .5, w, w, col, al);
  }
 };
 const line = (x1, y1, x2, y2, col, w, a, jag, seed) => {
  const al = a == null ? 1 : clamp(a);
  if (al <= 0) return;
  const dist = Math.hypot(x2 - x1, y2 - y1) || 1;
  const n = Math.ceil(dist / u), nx = -(y2 - y1) / dist, ny = (x2 - x1) / dist;
  const s = Math.max(u, snap(w || u));
  if (!jag && g.beginPath && g.moveTo && g.lineTo && g.stroke) {
   g.globalAlpha = al * .28;
   g.strokeStyle = col;
   g.lineWidth = s * 2.2;
   g.lineCap = 'round';
   g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  }
  let off = 0;
  for (let i = 0; i <= n; i++) {
   const t = i / n;
   if (jag && i > 0 && i < n && i % 3 === 0) off = (rand2(i, seed || 1) - .5) * jag;
   px(lerp(x1, x2, t) + nx * off - s * .5, lerp(y1, y2, t) + ny * off - s * .5, s, s, col, al);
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
  const h = rows.length, w = rows[0].length;
  const hdScale = Math.max(w, h) > 14 ? 14 / Math.max(w, h) : 1;
  const pu = Math.max(1, Math.round(u * (sc || 1) * hdScale * 2) / 2);
  const x0 = snap(cx - (w * pu) / 2), y0 = snap(cy - (h * pu) / 2);
  g.globalAlpha = a == null ? 1 : clamp(a);
  const PR = root.Sim && root.Sim.Props;
  if (PR && PR.fxSpriteLoaded && PR.loadFxSprite) {
   const custom = PR.fxSpriteLoaded(key);
   if (custom === undefined) PR.loadFxSprite(key);
   else if (custom && g.drawImage) {
    const dw = Math.max(pu, snap(w * pu)), dh = Math.max(pu, snap(h * pu));
    if (flip && g.save && g.translate && g.scale && g.restore) {
     g.save();
     g.translate(snap(cx), snap(cy));
     g.scale(-1, 1);
     g.drawImage(custom, -dw / 2, -dh / 2, dw, dh);
     g.restore();
    } else {
     g.drawImage(custom, x0, y0, dw, dh);
    }
    return;
   }
  }
  // High-FPS crisp pixel stamp with subtle outer glow halo (no slow shadowBlur)
  const al = a == null ? 1 : clamp(a);
  if (al <= 0) return;
  if (g.beginPath && g.arc && g.fill) {
   g.globalAlpha = al * .2;
   g.fillStyle = pal['#'] || pal['+'] || '#fff';
   g.beginPath(); g.arc(cx, cy, Math.max(w, h) * pu * .58, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = al;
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
  const al = a == null ? 1 : clamp(a);
  if (al <= 0) return;
  if (g.beginPath && g.arc && g.fill) {
   g.globalAlpha = al * .22; g.fillStyle = col;
   g.beginPath(); g.arc(cx, cy, ir * 1.2, 0, Math.PI * 2); g.fill();
  }
  g.globalAlpha = al; g.fillStyle = col;
  for (let dy = -ir; dy <= ir; dy += u) {
   const hw = snap(ir - Math.abs(dy));
   if (hw > 0) g.fillRect(snap(cx - hw), snap(cy + dy), hw * 2, u);
  }
 };
 const tintScreen = (col, a) => {
  const al = clamp(a);
  if (al <= 0) return;
  if (g.createRadialGradient) {
   const gr = g.createRadialGradient(W * .5, H * .48, Math.min(W, H) * .12, W * .5, H * .5, Math.max(W, H) * .72);
   gr.addColorStop(0, 'rgba(0,0,0,0)');
   gr.addColorStop(1, col);
   g.globalAlpha = al * .65; g.fillStyle = col; g.fillRect(0, 0, W, H);
   g.globalAlpha = al * .7; g.fillStyle = gr; g.fillRect(0, 0, W, H);
  } else {
   g.globalAlpha = al; g.fillStyle = col; g.fillRect(0, 0, W, H);
  }
 };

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

 const speedlines = (cx, cy, count, col, r0, r1, w, a, rot) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.beginPath) return;
  const n = count || 18, th = rot || 0;
  g.save(); g.strokeStyle = col; g.lineWidth = Math.max(1, w || u); g.lineCap = 'round';
  for (let i = 0; i < n; i++) {
   const ang = th + (i / n) * Math.PI * 2 + (rand2(i, 19) - .5) * .12;
   const lenMod = .65 + rand2(i, 23) * .6;
   const a0 = r0 + (r1 - r0) * .08 * rand2(i, 31), a1 = r0 + (r1 - r0) * lenMod;
   g.globalAlpha = al * (.45 + rand2(i, 29) * .55);
   g.beginPath(); g.moveTo(cx + Math.cos(ang) * a0, cy + Math.sin(ang) * a0); g.lineTo(cx + Math.cos(ang) * a1, cy + Math.sin(ang) * a1); g.stroke();
  }
  g.restore();
 };
 const crescent = (cx, cy, r, ang, spread, col, core, w, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.beginPath) return;
  const sp = spread || 1.65, lw = w || u * 5;
  const steps = 18, a0 = ang - sp * .5, a1 = ang + sp * .5;
  const drawBlade = (thick, color, alpha) => {
   g.globalAlpha = alpha; g.fillStyle = color; g.beginPath();
   for (let i = 0; i <= steps; i++) {
    const f = i / steps, th = lerp(a0, a1, f);
    const rr = r + Math.sin(f * Math.PI) * thick * .7;
    const x = cx + Math.cos(th) * rr, y = cy + Math.sin(th) * rr;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
   }
   for (let i = steps; i >= 0; i--) {
    const f = i / steps, th = lerp(a0, a1, f);
    const rr = r - Math.sin(f * Math.PI) * thick * .55;
    g.lineTo(cx + Math.cos(th) * rr, cy + Math.sin(th) * rr);
   }
   g.closePath(); g.fill();
  };
  g.save();
  drawBlade(lw * 2.1, col, al * .26);
  drawBlade(lw * 1.15, col, al * .95);
  if (core) drawBlade(lw * .52, core, al);
  // Crisp trailing spark flecks peeled off the leading edge
  for (let i = 0; i < 4; i++) {
   const f = .2 + i * .2, th = lerp(a0, a1, f);
   const rr = r + lw * (.8 + (i % 2) * .6);
   g.globalAlpha = al * .8; g.fillStyle = core || '#ffffff';
   g.beginPath(); g.arc(cx + Math.cos(th) * rr, cy + Math.sin(th) * rr, Math.max(1.2, u * .75), 0, Math.PI * 2); g.fill();
  }
  g.restore();
 };
 const flash = (cx, cy, r, col, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.createRadialGradient) return;
  g.save();
  const gr = g.createRadialGradient(cx, cy, 0, cx, cy, Math.max(2, r));
  gr.addColorStop(0, '#ffffff');
  gr.addColorStop(.28, col);
  gr.addColorStop(.68, col + '44');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.arc(cx, cy, Math.max(2, r), 0, Math.PI * 2); g.fill();
  g.restore();
 };
 const beam = (x1, y1, x2, y2, w, outerCol, midCol, coreCol, phase, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.beginPath) return;
  const dist = Math.hypot(x2 - x1, y2 - y1) || 1;
  const ux = (x2 - x1) / dist, uy = (y2 - y1) / dist, nx = -uy, ny = ux;
  const ph = phase || 0, segs = Math.max(12, Math.floor(dist / (16 * z)));
  g.save(); g.lineCap = 'round'; g.lineJoin = 'round';
  // Glowing muzzle flare at origin and corona at beam head
  if (g.createRadialGradient) {
   [[x1, y1, w * 1.45], [x2, y2, w * 1.8]].forEach(([gx, gy, gr]) => {
    const rad = g.createRadialGradient(gx, gy, 0, gx, gy, Math.max(2, gr));
    rad.addColorStop(0, coreCol || '#ffffff');
    rad.addColorStop(.38, midCol);
    rad.addColorStop(.75, outerCol + '66');
    rad.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = al * .85; g.fillStyle = rad;
    g.beginPath(); g.arc(gx, gy, Math.max(2, gr), 0, Math.PI * 2); g.fill();
   });
  }
  // Undulating tapered plasma sheath polygon (not a flat rectangle!)
  const drawSheath = (scaleW, color, alpha, amp) => {
   g.globalAlpha = alpha; g.fillStyle = color; g.beginPath();
   for (let i = 0; i <= segs; i++) {
    const t = i / segs, taper = Math.sin(Math.min(1, t * 4) * Math.PI * .5) * (.85 + .22 * Math.sin(t * 22 - ph * 26));
    const hw = w * scaleW * .5 * taper + Math.sin(t * 14 + ph * 20) * amp;
    const x = lerp(x1, x2, t) + nx * hw, y = lerp(y1, y2, t) + ny * hw;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
   }
   for (let i = segs; i >= 0; i--) {
    const t = i / segs, taper = Math.sin(Math.min(1, t * 4) * Math.PI * .5) * (.85 + .22 * Math.sin(t * 22 - ph * 26));
    const hw = w * scaleW * .5 * taper + Math.cos(t * 14 + ph * 20) * amp;
    g.lineTo(lerp(x1, x2, t) - nx * hw, lerp(y1, y2, t) - ny * hw);
   }
   g.closePath(); g.fill();
  };
  drawSheath(1.85, outerCol, al * .28, w * .12);
  drawSheath(1.08, outerCol, al * .88, w * .08);
  drawSheath(.62, midCol, al * .96, w * .05);
  drawSheath(.28, coreCol || '#ffffff', al, w * .02);
  // Dual counter-rotating double-helix energy filaments spiraling along the beam
  [1, -1].forEach((dir, idx) => {
   g.globalAlpha = al * .9; g.strokeStyle = idx ? (coreCol || '#ffffff') : midCol;
   g.lineWidth = Math.max(1.6, w * (idx ? .12 : .16));
   g.beginPath();
   for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const env = Math.sin(Math.min(1, t * 3.5) * Math.PI * .5);
    const off = Math.sin(t * Math.PI * 5 - ph * 22) * w * .52 * env * dir;
    const x = lerp(x1, x2, t) + nx * off, y = lerp(y1, y2, t) + ny * off;
    if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
   }
   g.stroke();
  });
  // Traveling elliptical shockwave rings racing along the beam axis
  const rings = Math.max(2, Math.floor(dist / (44 * z)));
  for (let i = 0; i < rings; i++) {
   const t = ((i / rings) + ph * 1.9) % 1;
   const rx = lerp(x1, x2, t), ry = lerp(y1, y2, t);
   g.globalAlpha = al * Math.sin(t * Math.PI) * .9;
   g.strokeStyle = coreCol || '#ffffff'; g.lineWidth = Math.max(1.5, w * .15);
   g.beginPath(); g.ellipse(rx, ry, w * .3, w * .76, Math.atan2(uy, ux), 0, Math.PI * 2); g.stroke();
  }
  g.restore();
 };
 const cracks = (cx, cy, r, count, col, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.beginPath) return;
  const n = count || 7;
  g.save(); g.strokeStyle = col || '#1c1917'; g.lineCap = 'round'; g.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
   const ang = (i / n) * Math.PI * 2 + (rand2(i, 41) - .5) * .35;
   const len = r * (.62 + rand2(i, 43) * .55);
   g.globalAlpha = al; g.lineWidth = Math.max(1.5, (2.6 - (i % 2) * .8) * z);
   g.beginPath(); g.moveTo(cx, cy);
   for (let s = 1; s <= 4; s++) {
    const q = s / 4, jg = (rand2(i * 7 + s, 47) - .5) * 16 * z;
    g.lineTo(cx + Math.cos(ang) * len * q - Math.sin(ang) * jg, cy + Math.sin(ang) * len * q * .42 + Math.cos(ang) * jg * .42);
   }
   g.stroke();
  }
  g.restore();
 };
 const vortex = (cx, cy, rx, ry, turns, col, w, a, rot) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.beginPath) return;
  g.save(); g.strokeStyle = col; g.lineWidth = Math.max(1.5, w || u * 1.8); g.lineCap = 'round'; g.globalAlpha = al;
  const steps = 42, th = rot || 0, tr = turns || 2.5;
  g.beginPath();
  for (let i = 0; i <= steps; i++) {
   const q = i / steps, ang = th + q * Math.PI * 2 * tr;
   const px_ = cx + Math.cos(ang) * rx * q, py_ = cy + Math.sin(ang) * ry * q;
   if (i === 0) g.moveTo(px_, py_); else g.lineTo(px_, py_);
  }
  g.stroke();
  g.restore();
 };
 const starburst = (cx, cy, rIn, rOut, pts, col, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.beginPath) return;
  const n = pts || 10, th = rot || 0;
  g.save(); g.globalAlpha = al; g.fillStyle = col; g.beginPath();
  for (let i = 0; i < n * 2; i++) {
   const ang = th + (i / (n * 2)) * Math.PI * 2;
   const r = i % 2 === 0 ? rOut * (.8 + rand2(i, 53) * .35) : rIn;
   const x = cx + Math.cos(ang) * r, y = cy + Math.sin(ang) * r;
   if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
  }
  g.closePath(); g.fill(); g.restore();
 };
 const bolt = (x1, y1, x2, y2, col, core, w, jag, seed, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.beginPath) return;
  const segs = 10, dist = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / dist, ny = (x2 - x1) / dist;
  const pts = [];
  for (let i = 0; i <= segs; i++) {
   const t = i / segs;
   const j = (i === 0 || i === segs) ? 0 : (rand2(i * 11 + (seed || 1), 61) - .5) * (jag || 36 * z);
   pts.push([lerp(x1, x2, t) + nx * j, lerp(y1, y2, t) + ny * j]);
  }
  const strokePts = (color, lw, alpha) => {
   g.globalAlpha = alpha; g.strokeStyle = color; g.lineWidth = lw; g.lineJoin = 'round'; g.lineCap = 'round';
   g.beginPath(); pts.forEach(([x, y], i) => { if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }); g.stroke();
  };
  g.save();
  strokePts(col, (w || u * 3) * 2.4, al * .32);
  strokePts(col, w || u * 3, al);
  strokePts(core || '#ffffff', Math.max(1.5, (w || u * 3) * .42), al);
  g.restore();
 };
 const pillar = (cx, bottomY, w, h, outerCol, innerCol, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.createLinearGradient) return;
  g.save();
  const gr = g.createLinearGradient(cx - w, 0, cx + w, 0);
  gr.addColorStop(0, outerCol + '00');
  gr.addColorStop(.2, outerCol);
  gr.addColorStop(.5, innerCol || '#ffffff');
  gr.addColorStop(.8, outerCol);
  gr.addColorStop(1, outerCol + '00');
  g.globalAlpha = al; g.fillStyle = gr;
  g.fillRect(cx - w, bottomY - h, w * 2, h);
  g.restore();
 };

 // ==================== HD VOLUMETRIC CANVAS PRIMITIVES ====================
 const hdOrb = (cx, cy, r, core, mid, outer, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.createRadialGradient) return;
  g.save();
  // Outer bloom halo
  const halo = g.createRadialGradient(cx, cy, r * .25, cx, cy, r * 1.9);
  halo.addColorStop(0, mid || '#fff'); halo.addColorStop(.55, (outer || mid || '#fff') + '66'); halo.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = al * .72; g.fillStyle = halo;
  g.beginPath(); g.arc(cx, cy, r * 1.9, 0, Math.PI * 2); g.fill();
  // Saturated spherical body
  const body = g.createRadialGradient(cx - r * .28, cy - r * .28, r * .05, cx, cy, r);
  body.addColorStop(0, core || '#ffffff'); body.addColorStop(.45, mid || '#38bdf8'); body.addColorStop(.88, outer || '#0369a1'); body.addColorStop(1, (outer || '#0369a1') + 'cc');
  g.globalAlpha = al; g.fillStyle = body;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  // Glossy specular crescent
  g.globalAlpha = al * .68; g.fillStyle = '#ffffff';
  g.beginPath(); g.ellipse(cx - r * .28, cy - r * .32, r * .28, r * .16, -Math.PI / 5, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdRing = (cx, cy, rx, ry, col, lw, a, rot) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || rx <= 0 || ry <= 0 || !g.ellipse) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  g.globalAlpha = al * .34; g.strokeStyle = col; g.lineWidth = (lw || u * 2.4) * 2.8; g.stroke();
  g.globalAlpha = al; g.strokeStyle = col; g.lineWidth = lw || u * 2.4; g.stroke();
  g.globalAlpha = al * .82; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1, (lw || u * 2.4) * .36); g.stroke();
  g.restore();
 };

 const hdPillar = (cx, bottomY, w, h, dark, mid, core, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || w <= 0 || h <= 0 || !g.createLinearGradient) return;
  g.save();
  const gr = g.createLinearGradient(cx - w, 0, cx + w, 0);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(.16, dark); gr.addColorStop(.38, mid);
  gr.addColorStop(.5, core || '#ffffff'); gr.addColorStop(.62, mid); gr.addColorStop(.84, dark); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(cx - w, bottomY); g.quadraticCurveTo(cx - w * .82, bottomY - h * .5, cx - w * 1.15, bottomY - h);
  g.lineTo(cx + w * 1.15, bottomY - h); g.quadraticCurveTo(cx + w * .82, bottomY - h * .5, cx + w, bottomY); g.closePath(); g.fill();
  // Vertical energy streaks
  for (let i = -2; i <= 2; i++) {
   const sx = cx + i * w * .28;
   g.globalAlpha = al * (i === 0 ? .7 : .38); g.strokeStyle = i === 0 ? '#ffffff' : (core || '#fff');
   g.lineWidth = Math.max(1.5, w * (i === 0 ? .1 : .05));
   g.beginPath(); g.moveTo(sx, bottomY); g.lineTo(sx + Math.sin(i * 1.7) * w * .08, bottomY - h * .95); g.stroke();
  }
  // Base flare glow
  const bg = g.createRadialGradient(cx, bottomY, 0, cx, bottomY, w * 1.5);
  bg.addColorStop(0, core || '#ffffff'); bg.addColorStop(.45, mid); bg.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = al * .78; g.fillStyle = bg;
  g.beginPath(); g.ellipse(cx, bottomY, w * 1.5, w * .45, 0, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdCrystal = (cx, cy, r, light, mid, dark, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  // 6-point elongated shard silhouette
  const pts = [[0, -r * 1.45], [r * .62, -r * .45], [r * .52, r * .75], [0, r * 1.15], [-r * .52, r * .75], [-r * .62, -r * .45]];
  // Left lit facet
  g.globalAlpha = al * .9; g.fillStyle = light;
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(0, 0); g.lineTo(pts[4][0], pts[4][1]); g.lineTo(pts[5][0], pts[5][1]); g.closePath(); g.fill();
  // Right shaded facet
  g.globalAlpha = al * .92; g.fillStyle = dark;
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[1][0], pts[1][1]); g.lineTo(pts[2][0], pts[2][1]); g.lineTo(0, 0); g.closePath(); g.fill();
  // Bottom facet
  g.globalAlpha = al * .88; g.fillStyle = mid;
  g.beginPath(); g.moveTo(0, 0); g.lineTo(pts[2][0], pts[2][1]); g.lineTo(pts[3][0], pts[3][1]); g.lineTo(pts[4][0], pts[4][1]); g.closePath(); g.fill();
  // Crisp highlight outline
  g.globalAlpha = al; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1, r * .07);
  g.beginPath(); pts.forEach(([x, y], i) => { if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }); g.closePath(); g.stroke();
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(0, 0); g.lineTo(pts[3][0], pts[3][1]); g.stroke();
  g.restore();
 };

 const hdBoulder = (cx, cy, r, crackCol, a, rot) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const sides = 8, pts = [];
  for (let i = 0; i < sides; i++) {
   const ang = (i / sides) * Math.PI * 2;
   const rr = r * (.78 + rand2(i * 3, 71) * .32);
   pts.push([Math.cos(ang) * rr, Math.sin(ang) * rr]);
  }
  const gr = g.createLinearGradient(-r, -r, r, r);
  gr.addColorStop(0, '#a16207'); gr.addColorStop(.45, '#57534e'); gr.addColorStop(1, '#1c1917');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); pts.forEach(([x, y], i) => { if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }); g.closePath(); g.fill();
  // Lit upper facet
  g.globalAlpha = al * .55; g.fillStyle = '#fde68a';
  g.beginPath(); g.moveTo(pts[5][0], pts[5][1]); g.lineTo(pts[6][0], pts[6][1]); g.lineTo(pts[7][0], pts[7][1]); g.lineTo(0, -r * .15); g.closePath(); g.fill();
  // Glowing magma cracks
  g.globalAlpha = al * .95; g.strokeStyle = crackCol || '#f97316'; g.lineWidth = Math.max(1.5, r * .1); g.lineCap = 'round';
  g.beginPath(); g.moveTo(-r * .45, -r * .2); g.lineTo(-r * .05, r * .05); g.lineTo(r * .38, -r * .3); g.stroke();
  g.beginPath(); g.moveTo(-r * .05, r * .05); g.lineTo(r * .18, r * .5); g.stroke();
  g.strokeStyle = '#fef08a'; g.lineWidth = Math.max(.8, r * .045); g.stroke();
  g.restore();
 };

 const hdSpike = (x1, y1, x2, y2, w, light, mid, dark, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.beginPath) return;
  const dx = x2 - x1, dy = y2 - y1, len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len, ny = dx / len;
  const lx = x1 + nx * w, ly = y1 + ny * w, rx = x1 - nx * w, ry = y1 - ny * w;
  g.save();
  // Lit side
  g.globalAlpha = al; g.fillStyle = light || '#f1f5f9';
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(lx, ly); g.lineTo(x2, y2); g.closePath(); g.fill();
  // Shaded side
  g.globalAlpha = al; g.fillStyle = dark || '#334155';
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(rx, ry); g.lineTo(x2, y2); g.closePath(); g.fill();
  // Specular ridge
  g.globalAlpha = al * .95; g.strokeStyle = mid || '#ffffff'; g.lineWidth = Math.max(1, w * .22);
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  g.restore();
 };

 const hdFlame = (cx, cy, s, core, mid, outer, a, rot) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.bezierCurveTo) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  // Outer flame
  g.globalAlpha = al * .9; g.fillStyle = outer || '#b91c1c';
  g.beginPath(); g.moveTo(0, s * .65);
  g.bezierCurveTo(s * .85, s * .35, s * .75, -s * .45, 0, -s * 1.15);
  g.bezierCurveTo(-s * .75, -s * .45, -s * .85, s * .35, 0, s * .65); g.fill();
  // Mid flame
  g.globalAlpha = al * .95; g.fillStyle = mid || '#f97316';
  g.beginPath(); g.moveTo(0, s * .5);
  g.bezierCurveTo(s * .55, s * .25, s * .5, -s * .32, 0, -s * .82);
  g.bezierCurveTo(-s * .5, -s * .32, -s * .55, s * .25, 0, s * .5); g.fill();
  // White-hot inner core
  g.globalAlpha = al; g.fillStyle = core || '#fef9c3';
  g.beginPath(); g.moveTo(0, s * .35);
  g.bezierCurveTo(s * .28, s * .15, s * .24, -s * .2, 0, -s * .48);
  g.bezierCurveTo(-s * .24, -s * .2, -s * .28, s * .15, 0, s * .35); g.fill();
  g.restore();
 };

 const hdCoin = (cx, cy, r, spin, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  const sx = Math.max(.22, Math.abs(Math.cos(spin || 0)));
  g.save(); g.translate(cx, cy); g.scale(sx, 1);
  // Edge thickness
  g.globalAlpha = al; g.fillStyle = '#854d0e';
  g.beginPath(); g.roundRect(-r * .62 + 3, -r, r * 1.24, r * 2, r * .55); g.fill();
  // Gold face gradient
  const gr = g.createLinearGradient(-r * .6, -r, r * .6, r);
  gr.addColorStop(0, '#fef08a'); gr.addColorStop(.5, '#eab308'); gr.addColorStop(1, '#a16207');
  g.fillStyle = gr;
  g.beginPath(); g.roundRect(-r * .62, -r, r * 1.24, r * 2, r * .55); g.fill();
  // Embossed rim & center bar
  g.strokeStyle = '#fef9c3'; g.lineWidth = Math.max(1.2, r * .12);
  g.beginPath(); g.roundRect(-r * .46, -r * .82, r * .92, r * 1.64, r * .4); g.stroke();
  g.fillStyle = '#a16207'; g.fillRect(-r * .1, -r * .48, r * .2, r * .96);
  g.restore();
 };

 const hdHeart = (cx, cy, r, light, mid, dark, a, rot) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.bezierCurveTo) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const gr = g.createRadialGradient(-r * .25, -r * .25, r * .1, 0, 0, r * 1.3);
  gr.addColorStop(0, light || '#fff1f2'); gr.addColorStop(.5, mid || '#f472b6'); gr.addColorStop(1, dark || '#be123c');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(0, r * .95);
  g.bezierCurveTo(r * 1.45, r * .2, r * 1.35, -r * 1.05, 0, -r * .28);
  g.bezierCurveTo(-r * 1.35, -r * 1.05, -r * 1.45, r * .2, 0, r * .95); g.fill();
  g.globalAlpha = al * .72; g.fillStyle = '#ffffff';
  g.beginPath(); g.ellipse(-r * .38, -r * .28, r * .22, r * .12, -Math.PI / 4, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdStar = (cx, cy, r, innerR, pts, light, mid, a, rot) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  const n = pts || 4, ir = innerR || r * .32;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const halo = g.createRadialGradient(0, 0, ir * .4, 0, 0, r * 1.5);
  halo.addColorStop(0, mid || '#fde047'); halo.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = al * .6; g.fillStyle = halo; g.beginPath(); g.arc(0, 0, r * 1.5, 0, Math.PI * 2); g.fill();
  g.globalAlpha = al; g.fillStyle = mid || '#fde047';
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
   const ang = (i / (n * 2)) * Math.PI * 2, rr = i % 2 === 0 ? r : ir;
   if (i === 0) g.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr); else g.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
  }
  g.closePath(); g.fill();
  g.fillStyle = light || '#ffffff';
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
   const ang = (i / (n * 2)) * Math.PI * 2, rr = (i % 2 === 0 ? r : ir) * .56;
   if (i === 0) g.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr); else g.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
  }
  g.closePath(); g.fill();
  g.restore();
 };

 const hdArrow = (cx, cy, s, dir, col, core, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.beginPath) return;
  const d = dir || -1; // -1 = up, 1 = down
  g.save(); g.translate(cx, cy);
  g.globalAlpha = al * .35; g.strokeStyle = col; g.lineWidth = s * .55; g.lineCap = 'round'; g.lineJoin = 'round';
  g.beginPath(); g.moveTo(0, -d * s * .85); g.lineTo(0, d * s * .6);
  g.moveTo(-s * .68, -d * s * .02); g.lineTo(0, d * s * .72); g.lineTo(s * .68, -d * s * .02); g.stroke();
  g.globalAlpha = al; g.strokeStyle = col; g.lineWidth = s * .28; g.stroke();
  g.globalAlpha = al * .95; g.strokeStyle = core || '#ffffff'; g.lineWidth = Math.max(1, s * .11); g.stroke();
  g.restore();
 };

 const hdApple = (cx, cy, r, light, mid, dark, a, rot) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.bezierCurveTo) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const gr = g.createRadialGradient(-r * .3, -r * .25, r * .1, 0, 0, r * 1.15);
  gr.addColorStop(0, light || '#ecfccb'); gr.addColorStop(.5, mid || '#84cc16'); gr.addColorStop(1, dark || '#365314');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(0, r * .88);
  g.bezierCurveTo(r * 1.15, r * .78, r * 1.15, -r * .65, r * .32, -r * .65);
  g.bezierCurveTo(r * .1, -r * .65, 0, -r * .45, 0, -r * .45);
  g.bezierCurveTo(0, -r * .45, -r * .1, -r * .65, -r * .32, -r * .65);
  g.bezierCurveTo(-r * 1.15, -r * .65, -r * 1.15, r * .78, 0, r * .88); g.fill();
  // Stem & leaf
  g.strokeStyle = '#78350f'; g.lineWidth = Math.max(1.5, r * .14);
  g.beginPath(); g.moveTo(0, -r * .45); g.quadraticCurveTo(r * .12, -r * .95, r * .28, -r * 1.05); g.stroke();
  g.fillStyle = '#4ade80'; g.beginPath(); g.ellipse(r * .38, -r * .78, r * .32, r * .16, -Math.PI / 5, 0, Math.PI * 2); g.fill();
  g.globalAlpha = al * .7; g.fillStyle = '#ffffff';
  g.beginPath(); g.ellipse(-r * .35, -r * .18, r * .2, r * .32, Math.PI / 7, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdGhostFace = (cx, cy, r, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy);
  const gr = g.createRadialGradient(0, 0, r * .1, 0, 0, r * 1.3);
  gr.addColorStop(0, '#c084fc'); gr.addColorStop(.55, '#4c1d95'); gr.addColorStop(1, 'rgba(30,27,75,0)');
  g.globalAlpha = al * .9; g.fillStyle = gr; g.beginPath(); g.arc(0, 0, r * 1.3, 0, Math.PI * 2); g.fill();
  // Menacing glowing eyes
  g.globalAlpha = al; g.fillStyle = '#f43f5e';
  g.beginPath(); g.moveTo(-r * .58, -r * .25); g.lineTo(-r * .12, -r * .05); g.lineTo(-r * .52, r * .12); g.closePath(); g.fill();
  g.beginPath(); g.moveTo(r * .58, -r * .25); g.lineTo(r * .12, -r * .05); g.lineTo(r * .52, r * .12); g.closePath(); g.fill();
  // Jagged grin
  g.fillStyle = '#fde047';
  g.beginPath(); g.moveTo(-r * .55, r * .32); g.quadraticCurveTo(0, r * .72, r * .55, r * .32); g.quadraticCurveTo(0, r * .46, -r * .55, r * .32); g.fill();
  g.restore();
 };

 const hdBarrierPanel = (cx, cy, r, light, mid, dark, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  g.beginPath();
  for (let i = 0; i < 6; i++) {
   const ang = (i / 6) * Math.PI * 2;
   if (i === 0) g.moveTo(Math.cos(ang) * r, Math.sin(ang) * r); else g.lineTo(Math.cos(ang) * r, Math.sin(ang) * r);
  }
  g.closePath();
  const gr = g.createLinearGradient(-r, -r, r, r);
  gr.addColorStop(0, light || '#fef08a'); gr.addColorStop(.5, mid || '#fb7185'); gr.addColorStop(1, dark || '#be123c');
  g.globalAlpha = al * .28; g.fillStyle = gr; g.fill();
  g.globalAlpha = al; g.strokeStyle = light || '#fef08a'; g.lineWidth = Math.max(1.5, r * .07); g.stroke();
  g.globalAlpha = al * .65; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1, r * .03);
  g.beginPath();
  for (let i = 0; i < 6; i++) {
   const ang = (i / 6) * Math.PI * 2;
   if (i === 0) g.moveTo(Math.cos(ang) * r * .78, Math.sin(ang) * r * .78); else g.lineTo(Math.cos(ang) * r * .78, Math.sin(ang) * r * .78);
  }
  g.closePath(); g.stroke();
  g.restore();
 };

 const hdLeaf = (cx, cy, s, light, mid, dark, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.bezierCurveTo) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const gr = g.createLinearGradient(-s, 0, s, 0);
  gr.addColorStop(0, light || '#dcfce7'); gr.addColorStop(.5, mid || '#22c55e'); gr.addColorStop(1, dark || '#14532d');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * .72, s, 0); g.quadraticCurveTo(0, s * .72, -s, 0); g.fill();
  g.globalAlpha = al * .85; g.strokeStyle = light || '#dcfce7'; g.lineWidth = Math.max(1, s * .08);
  g.beginPath(); g.moveTo(-s * .85, 0); g.lineTo(s * .85, 0); g.stroke();
  g.restore();
 };

 const hdSmoke = (cx, cy, r, col, dark, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.createRadialGradient) return;
  g.save();
  const gr = g.createRadialGradient(cx - r * .2, cy - r * .2, r * .1, cx, cy, r);
  gr.addColorStop(0, col || '#e9d5ff'); gr.addColorStop(.6, dark || '#6b21a8'); gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = al; g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdButterfly = (cx, cy, s, col1, col2, flap, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.beginPath) return;
  const wf = .45 + .55 * Math.abs(Math.cos(flap || 0));
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  g.globalAlpha = al;
  for (let side = -1; side <= 1; side += 2) {
   g.fillStyle = col1 || '#a3e635';
   g.beginPath(); g.ellipse(side * s * .6 * wf, -s * .28, s * .65 * wf, s * .42, side * -.35, 0, Math.PI * 2); g.fill();
   g.fillStyle = col2 || '#c084fc';
   g.beginPath(); g.ellipse(side * s * .46 * wf, s * .32, s * .46 * wf, s * .32, side * .4, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(0, 0, s * .14, s * .46, 0, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdCake = (cx, cy, s, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy);
  const tiers = [[s * 1.15, s * .42, s * .48, '#f9a8d4'], [s * .85, s * .38, s * .08, '#fdf2f8'], [s * .55, s * .34, -s * .28, '#f472b6']];
  tiers.forEach(([w, h, y, col]) => {
   g.globalAlpha = al; g.fillStyle = col;
   g.beginPath(); g.roundRect(-w, y - h * .5, w * 2, h, h * .35); g.fill();
   g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1.2, s * .06); g.stroke();
  });
  // Golden crown/strawberry topper
  g.fillStyle = '#ef4444'; g.beginPath(); g.arc(0, -s * .58, s * .18, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#fef08a'; g.beginPath(); g.arc(-s * .35, -s * .45, s * .09, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(s * .35, -s * .45, s * .09, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 // ==================== NEW HD WATER ASSETS ====================
 const hdBubble = (cx, cy, r, tintCol, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.createRadialGradient) return;
  g.save();
  const gr = g.createRadialGradient(cx - r * .28, cy - r * .28, r * .08, cx, cy, r);
  gr.addColorStop(0, 'rgba(255,255,255,.55)');
  gr.addColorStop(.68, (tintCol || '#38bdf8') + '33');
  gr.addColorStop(.92, (tintCol || '#7dd3fc') + 'bb');
  gr.addColorStop(1, 'rgba(255,255,255,.9)');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
  g.strokeStyle = 'rgba(255,255,255,.78)'; g.lineWidth = Math.max(1, r * .08); g.stroke();
  // Glossy dual specular reflections
  g.fillStyle = '#ffffff';
  g.beginPath(); g.ellipse(cx - r * .34, cy - r * .34, r * .24, r * .13, -Math.PI / 4, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.arc(cx + r * .28, cy + r * .28, r * .09, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdDroplet = (cx, cy, s, rot, light, dark, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.bezierCurveTo) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const gr = g.createRadialGradient(-s * .18, s * .25, s * .08, 0, 0, s * 1.15);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(.45, light || '#7dd3fc'); gr.addColorStop(1, dark || '#0369a1');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(0, -s * 1.15);
  g.bezierCurveTo(s * .68, -s * .25, s * .72, s * .68, 0, s * .88);
  g.bezierCurveTo(-s * .72, s * .68, -s * .68, -s * .25, 0, -s * 1.15); g.fill();
  g.globalAlpha = al * .75; g.fillStyle = '#ffffff';
  g.beginPath(); g.ellipse(-s * .18, s * .18, s * .12, s * .28, Math.PI / 10, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdSplash = (cx, cy, r, p, col, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  const q = clamp(p == null ? .5 : p);
  g.save();
  // Expanding water crown arcs & foam spray
  for (let i = 0; i < 8; i++) {
   const ang = -Math.PI + (i / 7) * Math.PI;
   const len = r * (.45 + q * .85) * (i % 2 ? .82 : 1.08);
   const dx = Math.cos(ang) * len, dy = Math.sin(ang) * len * .72;
   g.globalAlpha = al * (1 - q * .55); g.strokeStyle = i % 2 ? '#e0f2fe' : (col || '#38bdf8');
   g.lineWidth = Math.max(1.5, r * .12 * (1 - q * .45)); g.lineCap = 'round';
   g.beginPath(); g.moveTo(cx + dx * .22, cy); g.quadraticCurveTo(cx + dx * .55, cy + dy * 1.18, cx + dx, cy + dy * .3 + q * r * .35); g.stroke();
   hdDroplet(cx + dx, cy + dy * .3 + q * r * .35, Math.max(3, r * .13 * (1 - q * .3)), ang + Math.PI / 2, '#bae6fd', col || '#0284c7', al * (1 - q * .5));
  }
  hdRing(cx, cy + 4 * z, r * (.38 + q * .82), r * (.14 + q * .28), '#e0f2fe', u * 2.2, al * (1 - q * .65));
  g.restore();
 };

 const hdWave = (cx, cy, w, h, dark, mid, foam, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || w <= 0 || h <= 0 || !g.bezierCurveTo) return;
  g.save();
  const gr = g.createLinearGradient(0, cy - h, 0, cy + h * .35);
  gr.addColorStop(0, foam || '#e0f2fe'); gr.addColorStop(.32, mid || '#38bdf8'); gr.addColorStop(1, dark || '#0369a1');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(cx - w, cy + h * .25);
  g.quadraticCurveTo(cx - w * .65, cy - h * 1.12, cx - w * .1, cy - h);
  g.bezierCurveTo(cx + w * .38, cy - h * .95, cx + w * .45, cy - h * .35, cx + w, cy + h * .25);
  g.closePath(); g.fill();
  // Foaming curl crest highlight
  g.strokeStyle = foam || '#f0f9ff'; g.lineWidth = Math.max(2, h * .14); g.lineCap = 'round';
  g.beginPath(); g.moveTo(cx - w * .62, cy - h * .55); g.quadraticCurveTo(cx - w * .18, cy - h * 1.06, cx + w * .28, cy - h * .52); g.stroke();
  g.restore();
 };

 // ==================== NEW HD ROCK & STEEL ASSETS ====================
 const hdGemRock = (cx, cy, r, light, mid, dark, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const pts = [[0, -r * 1.3], [r * .82, -r * .4], [r * .68, r * .72], [0, r * 1.1], [-r * .68, r * .72], [-r * .82, -r * .4]];
  g.globalAlpha = al; g.fillStyle = light || '#fef08a';
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(0, 0); g.lineTo(pts[4][0], pts[4][1]); g.lineTo(pts[5][0], pts[5][1]); g.closePath(); g.fill();
  g.fillStyle = dark || '#78350f';
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(pts[1][0], pts[1][1]); g.lineTo(pts[2][0], pts[2][1]); g.lineTo(0, 0); g.closePath(); g.fill();
  g.fillStyle = mid || '#d97706';
  g.beginPath(); g.moveTo(0, 0); g.lineTo(pts[2][0], pts[2][1]); g.lineTo(pts[3][0], pts[3][1]); g.lineTo(pts[4][0], pts[4][1]); g.closePath(); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1, r * .07);
  g.beginPath(); pts.forEach(([x, y], i) => { if (i === 0) g.moveTo(x, y); else g.lineTo(x, y); }); g.closePath(); g.stroke();
  g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); g.lineTo(0, 0); g.lineTo(pts[3][0], pts[3][1]); g.stroke();
  g.restore();
 };

 const hdGear = (cx, cy, r, teeth, rot, light, dark, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  const n = teeth || 8;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const gr = g.createLinearGradient(-r, -r, r, r);
  gr.addColorStop(0, light || '#f1f5f9'); gr.addColorStop(.5, '#94a3b8'); gr.addColorStop(1, dark || '#334155');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
   const ang = (i / (n * 2)) * Math.PI * 2;
   const rr = i % 2 === 0 ? r * 1.18 : r * .84;
   if (i === 0) g.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr); else g.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
  }
  g.closePath(); g.fill();
  g.strokeStyle = '#e2e8f0'; g.lineWidth = Math.max(1.2, r * .07); g.stroke();
  g.globalCompositeOperation = 'destination-out';
  g.beginPath(); g.arc(0, 0, r * .36, 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdShieldPlate = (cx, cy, r, rot, light, mid, dark, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const gr = g.createLinearGradient(-r, -r, r, r);
  gr.addColorStop(0, light || '#ffffff'); gr.addColorStop(.5, mid || '#cbd5e1'); gr.addColorStop(1, dark || '#334155');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(0, -r * 1.1); g.lineTo(r * .88, -r * .58); g.lineTo(r * .64, r * .55); g.lineTo(0, r * 1.1); g.lineTo(-r * .64, r * .55); g.lineTo(-r * .88, -r * .58); g.closePath(); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1.4, r * .09); g.stroke();
  g.beginPath(); g.moveTo(0, -r * .95); g.lineTo(0, r * .95); g.stroke();
  g.restore();
 };

 const hdSpark = (x1, y1, x2, y2, w, col, core, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || !g.beginPath) return;
  g.save(); g.lineCap = 'round';
  g.globalAlpha = al * .5; g.strokeStyle = col || '#facc15'; g.lineWidth = (w || 4) * 2;
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  g.globalAlpha = al; g.strokeStyle = core || '#ffffff'; g.lineWidth = w || 2;
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
  g.restore();
 };

 // ==================== NEW HD FLYING & ANIME ASSETS ====================
 const hdFeather = (cx, cy, s, rot, light, mid, dark, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.bezierCurveTo) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  // Soft layered feather vane gradient
  const gr = g.createLinearGradient(-s, -s * .3, s, s * .3);
  gr.addColorStop(0, light || '#ffffff'); gr.addColorStop(.52, mid || '#7dd3fc'); gr.addColorStop(1, dark || '#0369a1');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(-s * 1.15, 0);
  g.bezierCurveTo(-s * .55, -s * .52, s * .55, -s * .48, s * 1.15, 0);
  g.bezierCurveTo(s * .55, s * .42, -s * .45, s * .48, -s * 1.15, 0); g.fill();
  // Delicate notch detail along vane edge
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = Math.max(.8, s * .06);
  g.beginPath(); g.moveTo(-s * .15, -s * .28); g.lineTo(-s * .04, -s * .06);
  g.moveTo(s * .28, -s * .24); g.lineTo(s * .36, -s * .04);
  g.moveTo(-s * .2, s * .24); g.lineTo(-s * .08, s * .05); g.stroke();
  // Central glowing rachis quill shaft
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1.1, s * .09); g.lineCap = 'round';
  g.beginPath(); g.moveTo(-s * 1.25, 0); g.quadraticCurveTo(0, -s * .06, s * 1.08, 0); g.stroke();
  g.restore();
 };

 const hdWingGust = (cx, cy, r, rot, col, core, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.bezierCurveTo) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  g.globalAlpha = al * .45; g.strokeStyle = col || '#38bdf8'; g.lineWidth = Math.max(4, r * .22); g.lineCap = 'round';
  g.beginPath(); g.arc(0, 0, r, -Math.PI * .58, Math.PI * .58); g.stroke();
  g.globalAlpha = al; g.strokeStyle = core || '#e0f2fe'; g.lineWidth = Math.max(2, r * .09);
  g.beginPath(); g.arc(0, 0, r, -Math.PI * .54, Math.PI * .54); g.stroke();
  // Trailing wispy air streaks
  g.globalAlpha = al * .72; g.lineWidth = Math.max(1.2, r * .05);
  g.beginPath(); g.arc(0, 0, r * .82, -Math.PI * .42, Math.PI * .42); g.stroke();
  g.restore();
 };

 const hdSonicRing = (cx, cy, rx, ry, rot, col, core, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || rx <= 0 || !g.ellipse) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  g.globalAlpha = al * .35; g.strokeStyle = col || '#38bdf8'; g.lineWidth = Math.max(5, rx * .18);
  g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.stroke();
  g.globalAlpha = al; g.strokeStyle = core || '#ffffff'; g.lineWidth = Math.max(2, rx * .06);
  g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.stroke();
  g.restore();
 };

 // ==================== NEW HD GRASS & WOOD ASSETS ====================
 const hdLog = (cx, cy, s, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  // Heavy bark cylinder with wood-grain shading
  const bg = g.createLinearGradient(0, -s * .48, 0, s * .48);
  bg.addColorStop(0, '#a16207'); bg.addColorStop(.32, '#78350f'); bg.addColorStop(.78, '#451a03'); bg.addColorStop(1, '#291003');
  g.globalAlpha = al; g.fillStyle = bg;
  g.beginPath(); g.roundRect(-s * 1.1, -s * .42, s * 2.2, s * .84, s * .18); g.fill();
  // Bark grain grooves
  g.strokeStyle = 'rgba(28,12,4,.55)'; g.lineWidth = Math.max(1.2, s * .06);
  g.beginPath(); g.moveTo(-s * .7, -s * .14); g.lineTo(s * .6, -s * .14);
  g.moveTo(-s * .4, s * .16); g.lineTo(s * .75, s * .16); g.stroke();
  // Glowing emerald moss band wrapping the log
  g.fillStyle = '#22c55e';
  g.beginPath(); g.roundRect(-s * .28, -s * .45, s * .56, s * .9, s * .12); g.fill();
  g.fillStyle = '#86efac';
  g.beginPath(); g.roundRect(-s * .22, -s * .42, s * .44, s * .24, s * .08); g.fill();
  // Cut end-grain face with concentric tree rings
  g.fillStyle = '#fde68a';
  g.beginPath(); g.ellipse(s * 1.02, 0, s * .26, s * .4, 0, 0, Math.PI * 2); g.fill();
  g.strokeStyle = '#92400e'; g.lineWidth = Math.max(1, s * .05); g.stroke();
  g.beginPath(); g.ellipse(s * 1.02, 0, s * .13, s * .2, 0, 0, Math.PI * 2); g.stroke();
  g.restore();
 };

 const hdWoodSplinter = (cx, cy, s, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  g.globalAlpha = al; g.fillStyle = '#78350f';
  g.beginPath(); g.moveTo(-s, 0); g.lineTo(-s * .2, -s * .22); g.lineTo(s, -s * .05); g.lineTo(s * .25, s * .2); g.closePath(); g.fill();
  g.fillStyle = '#d97706';
  g.beginPath(); g.moveTo(-s * .9, -s * .02); g.lineTo(-s * .2, -s * .2); g.lineTo(s * .85, -s * .05); g.closePath(); g.fill();
  g.restore();
 };

 const hdPetal = (cx, cy, s, rot, light, mid, dark, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.bezierCurveTo) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const gr = g.createLinearGradient(-s, 0, s, 0);
  gr.addColorStop(0, light || '#fdf2f8'); gr.addColorStop(.55, mid || '#f472b6'); gr.addColorStop(1, dark || '#be185d');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(-s * .9, 0);
  g.bezierCurveTo(-s * .35, -s * .68, s * .65, -s * .55, s * .95, 0);
  g.bezierCurveTo(s * .65, s * .55, -s * .35, s * .68, -s * .9, 0); g.fill();
  g.restore();
 };

 const hdSeed = (cx, cy, s, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.bezierCurveTo) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  const gr = g.createRadialGradient(-s * .2, -s * .2, s * .08, 0, 0, s);
  gr.addColorStop(0, '#ecfccb'); gr.addColorStop(.5, '#65a30d'); gr.addColorStop(1, '#365314');
  g.globalAlpha = al; g.fillStyle = gr;
  g.beginPath(); g.moveTo(0, -s * 1.05);
  g.bezierCurveTo(s * .72, -s * .2, s * .62, s * .75, 0, s * .95);
  g.bezierCurveTo(-s * .62, s * .75, -s * .72, -s * .2, 0, -s * 1.05); g.fill();
  g.strokeStyle = '#dcfce7'; g.lineWidth = Math.max(1, s * .08);
  g.beginPath(); g.moveTo(0, -s * .85); g.lineTo(0, s * .75); g.stroke();
  g.restore();
 };

 // ==================== NEW HD ICE ASSETS ====================
 const hdIcicle = (cx, cy, s, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  // Outer translucent ice aura
  const aura = g.createRadialGradient(0, 0, s * .1, 0, 0, s * 1.4);
  aura.addColorStop(0, 'rgba(186,230,253,.45)'); aura.addColorStop(1, 'rgba(0,0,0,0)');
  g.globalAlpha = al * .7; g.fillStyle = aura; g.beginPath(); g.arc(0, 0, s * 1.4, 0, Math.PI * 2); g.fill();
  // Faceted spear body (lit left, shaded right)
  g.globalAlpha = al; g.fillStyle = '#e0f2fe';
  g.beginPath(); g.moveTo(0, s * 1.35); g.lineTo(-s * .38, -s * .55); g.lineTo(0, -s * 1.15); g.closePath(); g.fill();
  g.fillStyle = '#0284c7';
  g.beginPath(); g.moveTo(0, s * 1.35); g.lineTo(s * .38, -s * .55); g.lineTo(0, -s * 1.15); g.closePath(); g.fill();
  // Inner crisp cyan facet
  g.fillStyle = 'rgba(103,232,249,.72)';
  g.beginPath(); g.moveTo(0, s * .95); g.lineTo(-s * .16, -s * .35); g.lineTo(s * .16, -s * .35); g.closePath(); g.fill();
  // White specular ridge
  g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1.2, s * .08);
  g.beginPath(); g.moveTo(0, -s * 1.15); g.lineTo(0, s * 1.35); g.stroke();
  g.beginPath(); g.moveTo(-s * .38, -s * .55); g.lineTo(0, s * 1.35); g.lineTo(s * .38, -s * .55); g.stroke();
  g.restore();
 };

 const hdSnowflake = (cx, cy, r, rot, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || r <= 0 || !g.beginPath) return;
  g.save(); g.translate(cx, cy); if (rot) g.rotate(rot);
  g.globalAlpha = al; g.strokeStyle = '#e0f2fe'; g.lineWidth = Math.max(1.4, r * .12); g.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
   const ang = (i / 6) * Math.PI * 2;
   g.save(); g.rotate(ang);
   g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r);
   g.moveTo(0, -r * .58); g.lineTo(-r * .26, -r * .78);
   g.moveTo(0, -r * .58); g.lineTo(r * .26, -r * .78);
   g.stroke();
   g.restore();
  }
  g.fillStyle = '#ffffff'; g.beginPath(); g.arc(0, 0, Math.max(1.5, r * .18), 0, Math.PI * 2); g.fill();
  g.restore();
 };

 const hdIceCluster = (cx, cy, s, a) => {
  const al = a == null ? 1 : clamp(a); if (al <= 0 || s <= 0 || !g.beginPath) return;
  g.save();
  hdCrystal(cx - s * .42, cy - s * .1, s * .62, '#e0f2fe', '#38bdf8', '#0369a1', -0.45, al);
  hdCrystal(cx + s * .42, cy - s * .08, s * .58, '#e0f2fe', '#67e8f9', '#0284c7', 0.48, al);
  hdCrystal(cx, cy - s * .22, s * .82, '#ffffff', '#7dd3fc', '#0369a1', 0, al);
  g.restore();
 };

 const _assetLib = (root.Sim && root.Sim.MoveFXAssets) || root.MoveFXAssets || null;
 const asset = (name, cx, cy, s, o) => { if (_assetLib && _assetLib.draw) _assetLib.draw(name, g, cx, cy, s, o); };
 const ASSETS = _assetLib ? _assetLib.ASSETS : {};
 const total = opts.dur || 1350, hitAt = opts.hitAt == null ? .55 : opts.hitAt;
 const helpers = { W, H, z, u, clamp, lerp, snap, rand2, px, rect: px, disk, ring, line, hex, hexFill, stamp, diamond, tintScreen, midOf, allMons, g, speedlines, crescent, flash, beam, cracks, vortex, starburst, bolt, pillar, hdOrb, hdRing, hdPillar, hdCrystal, hdBoulder, hdSpike, hdFlame, hdCoin, hdHeart, hdStar, hdArrow, hdApple, hdGhostFace, hdBarrierPanel, hdLeaf, hdSmoke, hdButterfly, hdCake, hdBubble, hdDroplet, hdSplash, hdWave, hdGemRock, hdGear, hdShieldPlate, hdSpark, hdFeather, hdWingGust, hdSonicRing, hdLog, hdWoodSplinter, hdPetal, hdSeed, hdIcicle, hdSnowflake, hdIceCluster, asset, ASSETS };
 let struck = false, hitstopLeft = 0;

 return new Promise((resolve) => {
  const nowFn = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());
  let p = 0, tick = 0, last = nowFn();
  const done = () => { if (tag) tag.remove(); cv.remove(); resolve(); };
  const raf = typeof root.requestAnimationFrame === 'function' ? root.requestAnimationFrame.bind(root) : (fn) => setTimeout(fn, 16);
  const step = () => {
   if (!scene.isConnected) return done();
   const now = nowFn();
   const dt = Math.min(50, Math.max(0, now - last));
   last = now; tick++;
   if (hitstopLeft > 0) { hitstopLeft -= dt; raf(step); return; }
   p += dt / (total * Math.max(.05, ctx.k()));
   if (!struck && p >= hitAt) {
    struck = true;
    if (ctx.onImpact) { ctx.onImpact(); ctx.onImpact = null; }
    if (opts.hitstop) hitstopLeft = opts.hitstop;
    if (opts.shake && scene.animate) {
     const mag = opts.shake;
     scene.animate([0, -mag, mag, -mag * .7, mag * .6, -mag * .3, 0].map((v, idx) => ({ translate: `${v * z}px ${(idx % 2 ? 3 : -1) * z}px` })), { duration: 360 * ctx.k() });
    }
   }
   g.clearRect(0, 0, W, H);
   try { drawFn(helpers, Math.min(1, p), tick); } catch (err) { return done(); }
   g.globalAlpha = 1;
   if (p >= 1) done(); else raf(step);
  };
  step();
 });
}

function fxMoveAnim(ctx, el, frames, dur, delay) {
 const img = el && el.querySelector && el.querySelector('.bx-sprite');
 if (!img || !img.animate) return;
 const isDmax = !!(el && el.classList && el.classList.contains('is-dynamax'));
 const safeFrames = isDmax ? frames.map((f) => { const c = Object.assign({}, f); delete c.scale; delete c.transform; return c; }) : frames;
 img.animate(safeFrames, { duration: dur * ctx.k(), delay: (delay || 0) * ctx.k(), easing: 'cubic-bezier(.25,.7,.3,1)', fill: 'none' });
}

function fxHitSprite(ctx, el, col, dur) {
 const img = el && el.querySelector && el.querySelector('.bx-sprite');
 if (!img || !img.animate) return;
 const isDmax = !!(el && el.classList && el.classList.contains('is-dynamax'));
 img.animate(isDmax ? [
  { translate: '0 0', filter: 'none' },
  { translate: '-8px 0', filter: `brightness(1.85) drop-shadow(0 0 12px ${col})` },
  { translate: '7px 0' },
  { translate: '-3px 0' },
  { translate: '0 0', filter: 'none' }
 ] : [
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
     if (i % 2 === 0) D.hdSnowflake(x, y, 9.5 * D.z, p * 6 + i, fade);
    }
    if (p >= .48) {
     const h = D.clamp((p - .48) / .52), hf = 1 - h;
     D.hdRing(T.x, T.y + 28 * D.z, (18 + 72 * h) * D.z, (8 + 26 * h) * D.z, '#e0f2fe', D.u * 1.8, hf);
     D.hdIceCluster(T.x, T.y + 18 * D.z, 32 * D.z * Math.sin(h * Math.PI), hf);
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
  return runPixelFX(ctx, { label: 'Rock Slide', col: '#a8977a', dur: 1520, hitAt: .45, shake: 16, hitstop: 42 }, (D, p) => {
   D.tintScreen('#451a03', .26 * Math.sin(p * Math.PI));
   targets.forEach((el, ti) => {
    const T = D.midOf(el);
    for (let r = 0; r < 6; r++) {
     const start = r * .075 + ti * .04, q = D.clamp((p - start) / .38);
     const rx = T.x + (r - 2.5) * 24 * D.z;
     if (q > 0 && q < 1) {
      const ry = D.lerp(-45 * D.z, T.y + 20 * D.z, q * q);
      if (r % 2 === 0) D.hdBoulder(rx, ry, (22 + (r % 3) * 4) * D.z, '#f59e0b', 1, p * 4 + r);
      else D.hdGemRock(rx, ry, 20 * D.z, '#fde68a', '#a8a29e', '#44403c', p * 3 + r, 1);
     }
     if (q >= .84) {
      const sh = D.clamp((p - start - .32) / .45), fade = 1 - sh;
      if (fade > 0) {
       D.hdRing(T.x, T.y + 28 * D.z, (22 + 86 * sh) * D.z, (8 + 28 * sh) * D.z, '#fcd34d', D.u * 2.2, fade);
       D.hdSmoke(rx + (r - 2.5) * 18 * D.z * sh, T.y + 24 * D.z - sh * 18 * D.z, (18 + sh * 12) * D.z, '#d6d3d1', '#78716c', fade * .72);
       D.hdSpark(rx, T.y + 18 * D.z, rx + Math.cos(r * 2) * 46 * D.z * sh, T.y + 18 * D.z - 22 * D.z * sh, 2.2 * D.z, '#fbbf24', '#fffbeb', fade);
      }
     }
    }
   });
  });
 },

 heatwave(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Heat Wave', col: '#fb923c', dur: 1480, hitAt: .48, shake: 9 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf), env = Math.sin(p * Math.PI);
   const tx = ts.reduce((s, t) => s + t.x, 0) / ts.length;
   const ty = ts.reduce((s, t) => s + t.y, 0) / ts.length;
   const dx = tx - M.x, dy = ty - M.y, dist = Math.hypot(dx, dy) || 1;
   const ux = dx / dist, uy = dy / dist, px_ = -uy, py_ = ux;
   // Warm golden-amber shimmering thermal haze (no flames!)
   D.tintScreen('#f97316', .24 * env);
   const g = D.g;
   if (g && g.beginPath) {
    g.save();
    g.lineCap = 'round';
    // 7 undulating ribbons of scorching hot wind sweeping from user across the foes
    for (let i = 0; i < 7; i++) {
     const st = i * .055, q = D.clamp((p - st) / .68);
     if (q <= 0 || q >= 1) continue;
     const ribFade = Math.sin(q * Math.PI);
     const lat = (i - 3) * 26 * D.z;
     const cx0 = D.lerp(M.x - ux * 30 * D.z, tx + ux * 115 * D.z, q) + px_ * lat;
     const cy0 = D.lerp(M.y - uy * 30 * D.z, ty + uy * 115 * D.z, q) + py_ * lat;
     const col = i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? '#fdba74' : '#fb923c';
     // Soft wide heat shimmer band
     g.globalAlpha = ribFade * .28;
     g.strokeStyle = col;
     g.lineWidth = (22 + (i % 2) * 8) * D.z;
     g.beginPath();
     for (let s = 0; s <= 12; s++) {
      const f = s / 12;
      const sx = cx0 - ux * f * 135 * D.z + px_ * Math.sin(f * Math.PI * 3 + p * 12 + i) * 14 * D.z;
      const sy = cy0 - uy * f * 135 * D.z + py_ * Math.sin(f * Math.PI * 3 + p * 12 + i) * 14 * D.z;
      if (s === 0) g.moveTo(sx, sy); else g.lineTo(sx, sy);
     }
     g.stroke();
     // Crisp inner hot-air streamline
     g.globalAlpha = ribFade * .85;
     g.strokeStyle = i % 2 ? '#fff7ed' : '#fde047';
     g.lineWidth = (3.5 - (i % 2) * 1) * D.z;
     g.stroke();
    }
    g.restore();
   }
   // Shimmering heat-wave wash rings over each target
   if (p >= .38) {
    const h = D.clamp((p - .38) / .62), hf = 1 - h;
    ts.forEach((T) => {
     D.flash(T.x, T.y, (32 + 64 * h) * D.z, '#fdba74', hf * .42);
     D.ring(T.x, T.y + 10 * D.z, (26 + 96 * h) * D.z, (12 + 34 * h) * D.z, '#fed7aa', D.u * 2.1, hf);
     D.ring(T.x, T.y - 12 * D.z, (18 + 72 * h) * D.z, (8 + 26 * h) * D.z, '#fb923c', D.u * 1.5, hf);
    });
   }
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
    // Dramatic anime rush speedlines + 10-hit blistering punch barrage + manga starburst finisher
    if (p < .72) D.speedlines(T.x, T.y, 18, '#fde047', 48 * D.z, 170 * D.z, D.u * .9, .32 * Math.sin(p / .72 * Math.PI), p * 4);
    for (let b = 0; b < 10; b++) {
     const t0 = .12 + b * .058, bp = D.clamp((p - t0) / .14);
     if (bp <= 0 || bp >= 1) continue;
     const ang = D.rand2(b, 21) * Math.PI * 2, ox = Math.cos(ang) * 44 * D.z, oy = Math.sin(ang) * 32 * D.z;
     D.crescent(T.x, T.y, 38 * D.z, ang + Math.PI, 1.35, b % 2 ? '#ef4444' : '#fb923c', '#ffffff', D.u * 3.5, 1 - bp);
     D.stamp('fist', T.x + ox * (1 - bp), T.y + oy * (1 - bp), 1.8, { '#': '#ef4444', '+': '#fff', '-': '#7f1d1d' }, 1 - bp * .45, b % 2);
     D.starburst(T.x + ox * .3, T.y + oy * .3, 6 * D.z, 26 * D.z * Math.sin(bp * Math.PI), 6, b % 2 ? '#fde047' : '#fff', ang, 1 - bp * .3);
    }
    if (p >= .68) {
     const h = D.clamp((p - .68) / .32), fade = 1 - h;
     D.flash(T.x, T.y, (38 + 115 * h) * D.z, '#ef4444', fade * .85);
     D.speedlines(T.x, T.y, 26, '#ffffff', 32 * D.z, (90 + 185 * h) * D.z, D.u * 1.4, fade * .85, .3);
     D.starburst(T.x, T.y, 18 * D.z, (64 + 66 * h) * D.z, 10, '#fef08a', h * .5, fade * .9);
     D.ring(T.x, T.y, (22 + 124 * h) * D.z, (16 + 92 * h) * D.z, '#ef4444', D.u * 2.8, fade);
     D.cracks(T.x, T.y + 34 * D.z, 92 * D.z * Math.min(1, h * 2.2), 7, '#450a0a', fade * .8);
    }
   });
  });
 },

 grassyglide(ctx, u, targets) {
  const T0 = targets[0] || u, M0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [{ translate: '0 0' }, { translate: `${(R0.left - M0.left) * .72}px ${(R0.top - M0.top) * .72}px`, scale: '1.18 .86', filter: 'drop-shadow(0 0 18px #4ade80)', offset: .45 }, { translate: '0 0', scale: '1', filter: 'none' }], 1080, 0);
  return runPixelFX(ctx, { label: 'Grassy Glide', col: '#22c55e', dur: 1260, hitAt: .46, shake: 13, hitstop: 36 }, (D, p) => {
   const M = D.midOf(u);
   targets.forEach((el) => {
    const T = D.midOf(el), trail = D.clamp(p / .48);
    for (let i = 0; i < 14; i++) {
     const q = i / 13;
     if (q > trail) continue;
     const x = D.lerp(M.x, T.x, q), y = D.lerp(M.y + 24 * D.z, T.y + 24 * D.z, q) + Math.sin(q * Math.PI) * 14 * D.z;
     D.hdLeaf(x, y - 10 * D.z, 15 * D.z, '#dcfce7', i % 2 ? '#4ade80' : '#22c55e', '#14532d', q * 4 + p * 6, 1 - D.clamp((p - .74) / .26));
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     D.crescent(T.x, T.y, 62 * D.z, -0.55, 1.9, '#16a34a', '#ecfccb', D.u * 5.2, fade);
     D.flash(T.x, T.y, (30 + 96 * h) * D.z, '#86efac', fade * .82);
     D.hdRing(T.x, T.y, (20 + 104 * h) * D.z, (12 + 64 * h) * D.z, '#4ade80', D.u * 2.6, fade);
     for (let l = 0; l < 12; l++) {
      const a = (l / 12) * Math.PI * 2 + h * 3, r = (22 + 86 * h) * D.z;
      D.hdLeaf(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .72, 14 * D.z, '#dcfce7', '#4ade80', '#166534', a + h * 4, fade);
     }
    }
   });
  });
 },

 moonblast(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Moonblast', col: '#f472b6', dur: 1680, hitAt: .6, shake: 16, hitstop: 50 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), fade = Math.sin(p * Math.PI);
   const g = D.g;
   D.tintScreen('#09051a', .54 * fade);
   // Helper to paint a radiant, cratered FULL MOON (not a crescent!)
   const drawFullMoon = (cx, cy, r, a) => {
    if (a <= 0 || !g || !g.createRadialGradient) return;
    g.save();
    // Soft outer pink-silver moonlight corona
    const halo = g.createRadialGradient(cx, cy, r * .7, cx, cy, r * 2.1);
    halo.addColorStop(0, 'rgba(254,249,195,.7)');
    halo.addColorStop(.45, 'rgba(244,114,182,.32)');
    halo.addColorStop(1, 'rgba(244,114,182,0)');
    g.globalAlpha = a; g.fillStyle = halo;
    g.beginPath(); g.arc(cx, cy, r * 2.1, 0, Math.PI * 2); g.fill();
    // Full glowing spherical moon body
    const body = g.createRadialGradient(cx - r * .28, cy - r * .28, r * .1, cx, cy, r);
    body.addColorStop(0, '#ffffff');
    body.addColorStop(.55, '#fef9c3');
    body.addColorStop(.88, '#e2e8f0');
    body.addColorStop(1, '#cbd5e1');
    g.fillStyle = body;
    g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    // Subtle full-moon maria craters
    g.fillStyle = 'rgba(148,163,184,.36)';
    [[-.32, -.16, .22], [.26, .18, .26], [-.1, .34, .16], [.34, -.28, .13], [.02, -.14, .12]].forEach(([ox, oy, cr]) => {
     g.beginPath(); g.arc(cx + ox * r, cy + oy * r, cr * r, 0, Math.PI * 2); g.fill();
    });
    g.restore();
   };
   if (p < .26) {
    // Full moon materializes above the user
    const q = p / .26;
    D.speedlines(M.x, M.y - 34 * D.z, 14, '#fef08a', 18 * D.z, 92 * D.z * (1 - q * .3), D.u * .9, q * .45, p * 3);
    drawFullMoon(M.x, M.y - 34 * D.z, Math.max(4, 34 * D.z * q), q);
   } else if (p < .64) {
    // Full moon hurls cleanly from user to target in a sweeping arc
    const q = D.clamp((p - .26) / .38);
    const arcY = -Math.sin(q * Math.PI) * 82 * D.z;
    const mx = D.lerp(M.x, T.x, q), my = D.lerp(M.y - 34 * D.z, T.y, q) + arcY;
    for (let i = 1; i <= 6; i++) {
     const bq = Math.max(0, q - i * .055);
     const tx = D.lerp(M.x, T.x, bq), ty = D.lerp(M.y - 34 * D.z, T.y, bq) - Math.sin(bq * Math.PI) * 82 * D.z;
     D.disk(tx, ty, (26 - i * 3.4) * D.z, i % 2 ? '#f472b6' : '#fef08a', .44 - i * .065);
    }
    drawFullMoon(mx, my, (34 + 6 * Math.sin(q * Math.PI)) * D.z, 1);
   }
   if (p >= .58) {
    const h = D.clamp((p - .58) / .42), hf = 1 - h;
    D.flash(T.x, T.y, (42 + 125 * h) * D.z, '#f472b6', hf * .88);
    D.starburst(T.x, T.y, 16 * D.z, (58 + 78 * h) * D.z, 12, '#fef08a', h * 1.1, hf * .82);
    D.speedlines(T.x, T.y, 20, '#fbcfe8', 28 * D.z, (78 + 145 * h) * D.z, D.u * 1.2, hf * .7, .4);
    D.ring(T.x, T.y, (22 + 132 * h) * D.z, (14 + 86 * h) * D.z, '#f472b6', D.u * 2.8, hf);
    for (let s = 0; s < 10; s++) {
     const a = (s / 10) * Math.PI * 2 + h * 2, r = (18 + 94 * h) * D.z;
     D.stamp('star4', T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .78, 1.3, { '+': '#fff', '#': s % 2 ? '#f472b6' : '#fde047' }, hf);
    }
   }
  });
 },

 dracometeor(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Draco Meteor', col: '#6366f1', dur: 1780, hitAt: .54, shake: 24, hitstop: 58 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .58 * env);
   if (p < .34) {
    const q = p / .34;
    D.pillar(M.x, M.y, 26 * D.z * (1 - q * .3), M.y * q + 40 * D.z, '#818cf8', '#e0e7ff', .65 * (1 - q * .3));
    D.flash(M.x, D.lerp(M.y, -10 * D.z, q), 34 * D.z, '#c084fc', .95);
   }
   targets.forEach((el, ti) => {
    const T = D.midOf(el);
    for (let m = 0; m < 5; m++) {
     const t0 = .2 + m * .085 + ti * .05, q = D.clamp((p - t0) / .34);
     const sx = T.x + (m - 2) * 34 * D.z - 95 * D.z, sy = -42 * D.z;
     const ex = T.x + (m - 2) * 18 * D.z, ey = T.y + (m % 2 - .5) * 18 * D.z;
     if (q > 0 && q < 1) {
      const mx = D.lerp(sx, ex, q), my = D.lerp(sy, ey, q);
      // Smoky fiery meteor tail (NOT a beam!)
      for (let t = 1; t <= 5; t++) {
       const tx = mx - t * 11 * D.z, ty = my - t * 14 * D.z;
       D.disk(tx + Math.sin(p * 18 + t) * 4 * D.z, ty, (13 - t * 1.9) * D.z, t === 1 ? '#fef08a' : t < 4 ? '#f97316' : '#4c1d95', .86 - t * .13);
      }
      D.stamp('rock', mx, my, 1.65, { '+': '#f43f5e', '#': '#6366f1', '-': '#1e1b4b' }, 1);
     }
     if (q >= .86) {
      const sh = D.clamp((p - t0 - .29) / .38), hf = 1 - sh;
      if (hf > 0) {
       D.flash(ex, ey, (28 + 86 * sh) * D.z, m % 2 ? '#818cf8' : '#f97316', hf * .84);
       D.starburst(ex, ey, 12 * D.z, (38 + 56 * sh) * D.z, 9, '#fef08a', sh * .8, hf * .8);
       D.cracks(ex, ey + 28 * D.z, 76 * D.z * Math.min(1, sh * 2.4), 6, '#312e81', hf * .85);
       D.ring(ex, ey, (18 + 98 * sh) * D.z, (12 + 60 * sh) * D.z, m % 2 ? '#818cf8' : '#f97316', D.u * 2.6, hf);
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
 },

 woodhammer(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: `${(R0.left - U0.left) * .45}px ${(R0.top - U0.top) * .45 - 66}px`, scale: '1.16 .88', rotate: '-22deg', filter: 'brightness(1.25) drop-shadow(0 0 22px #22c55e)', offset: .42 },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.28 .78', rotate: '18deg', filter: 'brightness(1.6) drop-shadow(0 0 28px #4ade80)', offset: .56 },
   { translate: '0 0', scale: '1', rotate: '0deg', filter: 'none' }
  ], 1220, 0);
  return runPixelFX(ctx, { label: 'Wood Hammer', col: '#22c55e', dur: 1520, hitAt: .52, shake: 24, hitstop: 60 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#052e16', .34 * Math.sin(p * Math.PI));
   // Phase 1: Massive moss-wrapped timber log arcs high & slams straight down
   if (p < .58) {
    const q = D.clamp(p / .52);
    const arc = Math.sin(q * Math.PI) * 98 * D.z;
    const hx = D.lerp(M.x, T.x, q), hy = D.lerp(M.y, T.y - 16 * D.z, q) - arc;
    const rot = D.lerp(-1.25, 0.42, q);
    D.hdOrb(hx, hy, 42 * D.z, '#dcfce7', '#22c55e', '#14532d', .42);
    D.hdLog(hx, hy, (38 + 14 * q) * D.z, rot, 1);
    for (let i = 0; i < 6; i++) {
     D.hdLeaf(hx + Math.cos(p * 12 + i) * 38 * D.z, hy + Math.sin(p * 10 + i) * 28 * D.z, 14 * D.z, '#dcfce7', '#4ade80', '#14532d', p * 6 + i, .9);
    }
   }
   // Phase 2: Heavy timber slam shockwave, splinters, ground dust & leaf explosion
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.flash(T.x, T.y, (48 + 145 * h) * D.z, '#86efac', fade * .88);
    D.starburst(T.x, T.y, 12, (30 + 125 * h) * D.z, (14 + 48 * h) * D.z, '#fef08a', fade * .82, h * 1.4);
    D.hdRing(T.x, T.y + 28 * D.z, (28 + 158 * h) * D.z, (12 + 52 * h) * D.z, '#4ade80', D.u * 3.4, fade);
    D.hdRing(T.x, T.y + 28 * D.z, (18 + 110 * h) * D.z, (8 + 36 * h) * D.z, '#fde68a', D.u * 2.4, fade);
    D.hdSmoke(T.x, T.y + 22 * D.z, (28 + 64 * h) * D.z, '#d6d3d1', '#57534e', fade * .52);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2 + h * 1.2;
     const dist = (24 + h * 128) * D.z;
     D.hdWoodSplinter(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dist * .62 - Math.sin(h * Math.PI) * 32 * D.z, 18 * D.z, a + h * 5, fade);
    }
    for (let i = 0; i < 14; i++) {
     const a = (i / 14) * Math.PI * 2 + h * 1.8;
     const dist = (30 + h * 142) * D.z;
     D.hdLeaf(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dist * .68, 16 * D.z, '#dcfce7', i % 2 ? '#4ade80' : '#84cc16', '#14532d', a + h * 4, fade);
    }
   }
  });
 },

 highhorsepower(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.18 .86', filter: 'drop-shadow(0 0 12px #d97706)', offset: .45 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1100, 0);
  return runPixelFX(ctx, { label: 'High Horsepower', col: '#d97706', dur: 1300, hitAt: .48, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .5) {
    const q = p / .5;
    for (let i = 0; i < 5; i++) {
     const dq = D.clamp(q - i * .08);
     D.disk(D.lerp(M.x, T.x, dq), D.lerp(M.y, T.y, dq) + 26 * D.z, (12 - i * 1.5) * D.z, '#d6b370', .55 * (1 - dq * .5));
    }
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.stamp('hoof', T.x, T.y - 6 * D.z, 2.8 - h * .4, { '+': '#fef3c7', '#': '#b45309', '-': '#451a03' }, fade);
    D.ring(T.x, T.y + 30 * D.z, (20 + 105 * h) * D.z, (8 + 38 * h) * D.z, '#f59e0b', D.u * 2, fade);
    for (let i = 0; i < 9; i++) {
     const a = (i / 9) * Math.PI * 2;
     D.stamp('rock', T.x + Math.cos(a) * 78 * D.z * h, T.y + 18 * D.z + Math.sin(a) * 32 * D.z * h - Math.sin(h * Math.PI) * 30 * D.z, 1.0, { '+': '#fde68a', '#': '#92400e', '-': '#451a03' }, fade);
    }
   }
  });
 },

 flashcannon(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Flash Cannon', col: '#94a3b8', dur: 1440, hitAt: .52, shake: 14, hitstop: 42 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#0f172a', .28 * Math.sin(p * Math.PI));
   if (p < .34) {
    const q = p / .34;
    D.hdGear(M.x, M.y, (38 - q * 12) * D.z, 8, p * 6, '#f8fafc', '#334155', q);
    D.hdOrb(M.x, M.y, 22 * D.z * q, '#ffffff', '#bae6fd', '#64748b', 1);
   }
   if (p >= .28 && p < .78) {
    const q = D.clamp((p - .28) / .24), fade = 1 - D.clamp((p - .58) / .2);
    D.beam(M.x, M.y, D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), 18 * D.z, '#475569', '#bae6fd', '#ffffff', p * 2, fade);
    D.hdRing(M.x + (T.x - M.x) * .24, M.y + (T.y - M.y) * .24, 26 * D.z, 26 * D.z, '#e2e8f0', D.u * 2.2, fade);
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.flash(T.x, T.y, (36 + 114 * h) * D.z, '#e2e8f0', fade * .86);
    D.hdRing(T.x, T.y, (22 + 118 * h) * D.z, (14 + 78 * h) * D.z, '#bae6fd', D.u * 2.8, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + .2;
     D.hdSpark(T.x, T.y, T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 62 * D.z * h, 2.4 * D.z, '#93c5fd', '#ffffff', fade);
    }
   }
  });
 },

 wavecrash(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .72}px ${(R0.top - U0.top) * .72}px`, scale: '1.18 .86', filter: 'drop-shadow(0 0 22px #0284c7)', offset: .52 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1320, 0);
  return runPixelFX(ctx, { label: 'Wave Crash', col: '#0ea5e9', dur: 1520, hitAt: .54, shake: 18, hitstop: 52 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#082f49', .3 * Math.sin(p * Math.PI));
   if (p < .62) {
    const q = D.clamp(p / .54), wx = D.lerp(M.x, T.x, q), wy = D.lerp(M.y, T.y, q);
    D.hdWave(wx, wy + 18 * D.z, 68 * D.z, 54 * D.z, '#0369a1', '#0284c7', '#e0f2fe', .94);
    D.hdWave(wx - 20 * D.z, wy + 22 * D.z, 54 * D.z, 38 * D.z, '#075985', '#38bdf8', '#f0f9ff', .82);
    for (let i = 0; i < 6; i++) {
     D.hdDroplet(wx - (i - 2.5) * 18 * D.z, wy - 18 * D.z + Math.sin(p * 14 + i) * 12 * D.z, 9 * D.z, Math.PI * .25, '#bae6fd', '#0284c7', .9);
    }
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.flash(T.x, T.y, (38 + 118 * h) * D.z, '#7dd3fc', fade * .78);
    D.hdSplash(T.x, T.y + 20 * D.z, 108 * D.z, h, '#0284c7', fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     D.hdBubble(T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 52 * D.z * h - Math.sin(h * Math.PI) * 32 * D.z, (6 + (i % 3) * 3) * D.z, '#7dd3fc', fade);
    }
   }
  });
 },

 direclaw(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.2 .84', filter: 'drop-shadow(0 0 18px #a855f7)', offset: .36 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Dire Claw', col: '#a855f7', dur: 1320, hitAt: .4, shake: 14, hitstop: 40 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#2e1065', .38 * Math.sin(p * Math.PI));
   if (p < .4) {
    const q = p / .4;
    D.vortex(M.x, M.y, 44 * D.z * (1 - q * .45), 32 * D.z * (1 - q * .45), 2, '#c084fc', D.u * 2.2, q, p * 9);
   }
   if (p >= .32) {
    const h = D.clamp((p - .32) / .68), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 96 * h) * D.z, '#a855f7', fade * .8);
    // Triple razor-tapered toxic claw crescents slashing diagonally
    for (let k = -1; k <= 1; k++) {
     D.crescent(T.x + k * 18 * D.z, T.y + k * 10 * D.z, (34 + 28 * h) * D.z, -0.65, 1.9, k === 0 ? '#a3e635' : '#9333ea', '#f5d0fe', D.u * 4.5, fade);
    }
    D.speedlines(T.x, T.y, 16, '#e9d5ff', 22 * D.z, (78 + 128 * h) * D.z, D.u * 1.1, fade * .68, -.5);
    D.starburst(T.x, T.y, 12 * D.z, (42 + 62 * h) * D.z, 8, '#a3e635', h * .7, fade * .75);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2 + h * 1.8;
     const dist = (18 + 80 * h) * D.z;
     D.disk(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dist * .68 + h * h * 26 * D.z, (6 + (i % 2) * 3) * D.z, i % 3 === 0 ? '#a3e635' : '#c084fc', fade);
    }
   }
  });
 },

 flareblitz(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', filter: 'none' },
   { translate: '0 -10px', scale: '1.12 .9', filter: 'brightness(1.4) drop-shadow(0 0 18px #f97316)', offset: .24 },
   { translate: `${(R0.left - U0.left) * .78}px ${(R0.top - U0.top) * .78}px`, scale: '1.24 .82', filter: 'brightness(1.6) drop-shadow(0 0 22px #ef4444)', offset: .52 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1300, 0);
  return runPixelFX(ctx, { label: 'Flare Blitz', col: '#ef4444', dur: 1450, hitAt: .52, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#450a0a', .25 * Math.sin(p * Math.PI));
   if (p < .56) {
    const q = D.clamp(p / .52), fx = p < .22 ? M.x : D.lerp(M.x, T.x, (p - .22) / .3), fy = p < .22 ? M.y : D.lerp(M.y, T.y, (p - .22) / .3);
    D.disk(fx, fy, 34 * D.z, '#ef4444', .85); D.disk(fx, fy, 20 * D.z, '#fef08a', .95);
    for (let i = 0; i < 6; i++) {
     D.stamp('flame', fx - (T.x - M.x) * .04 * i + Math.sin(p * 20 + i) * 10 * D.z, fy - (T.y - M.y) * .04 * i - i * 4 * D.z, 1.5, { '+': '#fef9c3', '#': '#f97316', '-': '#991b1b' }, 1 - i * .12, i % 2);
    }
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.ring(T.x, T.y, (20 + 110 * h) * D.z, (16 + 82 * h) * D.z, '#fb923c', D.u * 2.2, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2 + h * 1.4;
     D.stamp('flame', T.x + Math.cos(a) * 84 * D.z * h, T.y + Math.sin(a) * 62 * D.z * h - h * 26 * D.z, 1.4, { '+': '#fff', '#': '#ef4444', '-': '#7f1d1d' }, fade, i % 2);
    }
   }
  });
 },

 aquajet(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 6px', scale: '1.14 .86', filter: 'drop-shadow(0 0 12px #38bdf8)', offset: .16 },
   { translate: `${(R0.left - U0.left) * .82}px ${(R0.top - U0.top) * .82}px`, scale: '1.28 .78', filter: 'drop-shadow(0 0 22px #7dd3fc) brightness(1.3)', offset: .36 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 920, 0);
  return runPixelFX(ctx, { label: 'Aqua Jet', col: '#38bdf8', dur: 1080, hitAt: .36, shake: 13, hitstop: 30 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#0c4a6e', .28 * Math.sin(p * Math.PI));
   if (p < .18) {
    const q = p / .18;
    D.ring(M.x, M.y + 16 * D.z, (52 - 26 * q) * D.z, (18 - 8 * q) * D.z, '#7dd3fc', D.u * 2.2, q);
   }
   if (p >= .12 && p < .46) {
    const q = D.clamp((p - .12) / .24);
    const fx = D.lerp(M.x, T.x, q), fy = D.lerp(M.y, T.y, q);
    D.speedlines(T.x, T.y, 16, '#e0f2fe', 26 * D.z, 155 * D.z, D.u, .58 * (1 - q * .2), Math.atan2(T.y - M.y, T.x - M.x));
    // Streamlined water droplet slipstream trailing behind attacker
    for (let i = 0; i < 8; i++) {
     const bq = Math.max(0, q - i * .085);
     const ox = Math.sin(i * 2.1 + p * 20) * (10 + i) * D.z;
     D.disk(D.lerp(M.x, T.x, bq) + ox, D.lerp(M.y, T.y, bq) + Math.cos(i * 1.9) * 8 * D.z, (11 - i * 1.0) * D.z, i % 2 ? '#e0f2fe' : '#38bdf8', .85 - i * .09);
    }
    D.stamp('fin', fx, fy, 2.0, { '+': '#fff', '#': '#38bdf8', '-': '#0369a1' }, 1, T.x < M.x);
   }
   if (p >= .34) {
    const h = D.clamp((p - .34) / .66), fade = 1 - h;
    D.flash(T.x, T.y, (30 + 96 * h) * D.z, '#38bdf8', fade * .84);
    D.starburst(T.x, T.y, 12 * D.z, (42 + 64 * h) * D.z, 9, '#e0f2fe', h * .8, fade * .8);
    D.ring(T.x, T.y, (16 + 112 * h) * D.z, (10 + 68 * h) * D.z, '#7dd3fc', D.u * 2.6, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 84 * D.z * h, T.y + Math.sin(a) * 56 * D.z * h, 5.5 * D.z, i % 2 ? '#fff' : '#38bdf8', fade);
    }
   }
  });
 },

 blizzard(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Blizzard', col: '#7dd3fc', dur: 1640, hitAt: .52, shake: 14, hitstop: 40 }, (D, p) => {
   const ts = targets.map((e) => D.midOf(e)), env = Math.sin(p * Math.PI);
   D.tintScreen('#0c4a6e', .46 * env);
   const g = D.g;
   // Thick howling white-blue snowstorm wind ribbons sweeping diagonally across the opposing side
   if (g && g.beginPath) {
    g.save(); g.lineCap = 'round';
    for (let i = 0; i < 8; i++) {
     const q = ((p * 1.8 + i * .13) % 1);
     const wy = (i / 8) * D.H * .85 + 24 * D.z;
     const wx = D.W + 90 * D.z - q * (D.W + 220 * D.z);
     g.globalAlpha = env * .35; g.strokeStyle = i % 2 ? '#e0f2fe' : '#38bdf8'; g.lineWidth = (10 + (i % 3) * 5) * D.z;
     g.beginPath(); g.moveTo(wx, wy + 22 * D.z); g.quadraticCurveTo(wx + 90 * D.z, wy - 18 * D.z, wx + 180 * D.z, wy - 28 * D.z); g.stroke();
    }
    g.restore();
   }
   for (let i = 0; i < 24; i++) {
    const q = (p * 1.8 + D.rand2(i, 4)) % 1;
    const bx = D.W - q * (D.W + 140 * D.z), by = (D.rand2(i, 9) * .88) * D.H + Math.sin(q * 11 + i) * 18 * D.z;
    D.line(bx, by, bx + 48 * D.z, by - 14 * D.z, i % 2 ? '#e0f2fe' : '#38bdf8', D.u * 1.4, env * .78);
    if (i % 4 === 0) D.hdCrystal(bx, by, 14 * D.z, '#ffffff', '#7dd3fc', '#0284c7', p * 4 + i, env);
    else D.hdSnowflake(bx, by, 10 * D.z, p * 6 + i, env);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    ts.forEach((T) => {
     D.flash(T.x, T.y, (32 + 102 * h) * D.z, '#7dd3fc', fade * .78);
     D.vortex(T.x, T.y, (30 + 60 * h) * D.z, (12 + 26 * h) * D.z, 2.5, '#e0f2fe', D.u * 2.2, fade, p * 10);
     D.hdRing(T.x, T.y + 28 * D.z, (20 + 118 * h) * D.z, (10 + 44 * h) * D.z, '#bae6fd', D.u * 2.6, fade);
     D.hdIceCluster(T.x, T.y + 18 * D.z - Math.sin(h * Math.PI) * 18 * D.z, 38 * D.z, fade);
    });
   }
  });
 },

 lastrespects(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Last Respects', col: '#6366f1', dur: 1550, hitAt: .6, shake: 10 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#09051a', .42 * Math.sin(p * Math.PI));
   // Spectral souls rise from the user's bench and rush onto target
   for (let i = 0; i < 6; i++) {
    const t0 = i * .06, q = D.clamp((p - t0) / .55);
    if (q <= 0) continue;
    const ox = M.x + (i - 2.5) * 24 * D.z, oy = M.y + 30 * D.z - Math.sin(q * Math.PI) * 65 * D.z;
    const sx = q < .45 ? ox : D.lerp(ox, T.x, (q - .45) / .55), sy = q < .45 ? oy : D.lerp(oy, T.y, (q - .45) / .55);
    D.stamp('spirit', sx, sy, 1.25, { '+': '#c7d2fe', '#': '#818cf8', '-': '#312e81' }, 1 - D.clamp((q - .85) / .15));
   }
   if (p >= .56) {
    const h = D.clamp((p - .56) / .44), fade = 1 - h;
    D.ring(T.x, T.y, (20 + 96 * h) * D.z, (14 + 68 * h) * D.z, '#a5b4fc', D.u * 2, fade);
    D.stamp('skull', T.x, T.y - 24 * D.z * h, 2.0, { '#': '#c084fc', '+': '#f3e8ff', '-': '#312e81' }, fade);
   }
  });
 },

 dragonpulse(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Dragon Pulse', col: '#6366f1', dur: 1460, hitAt: .52, shake: 13, hitstop: 38 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#1e1b4b', .32 * Math.sin(p * Math.PI));
   if (p < .3) {
    const q = p / .3;
    D.vortex(M.x, M.y, 44 * D.z * (1 - q * .4), 28 * D.z * (1 - q * .4), 2, '#818cf8', D.u * 2, q, p * 9);
    D.flash(M.x, M.y, 40 * D.z * q, '#a855f7', .9);
   } else if (p < .6) {
    const q = D.clamp((p - .3) / .24);
    const rx = D.lerp(M.x, T.x, q), ry = D.lerp(M.y, T.y, q);
    for (let k = 0; k < 4; k++) {
     const kq = Math.max(0, q - k * .09);
     D.ring(D.lerp(M.x, T.x, kq), D.lerp(M.y, T.y, kq), (16 + k * 8) * D.z, (24 + k * 6) * D.z, k % 2 ? '#34d399' : '#c084fc', D.u * 2.4, 1 - k * .2);
    }
    D.flash(rx, ry, 28 * D.z, '#818cf8', .95);
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 104 * h) * D.z, '#6366f1', fade * .86);
    D.starburst(T.x, T.y, 14 * D.z, (46 + 68 * h) * D.z, 10, '#a5f3fc', h * .9, fade * .82);
    D.ring(T.x, T.y, (18 + 114 * h) * D.z, (14 + 80 * h) * D.z, '#a855f7', D.u * 2.6, fade);
    D.ring(T.x, T.y, (12 + 78 * h) * D.z, (9 + 54 * h) * D.z, '#34d399', D.u * 1.8, fade);
   }
  });
 },

 weatherball(ctx, u, targets) {
  const wx = (ctx.scene && ctx.scene.getAttribute && ctx.scene.getAttribute('data-weather')) || '';
  const pal = wx === 'sun' ? ['#f97316', '#fef08a', 'flame'] : wx === 'rain' ? ['#0ea5e9', '#bae6fd', 'fin'] : (wx === 'snow' || wx === 'hail') ? ['#38bdf8', '#f0f9ff', 'flake'] : wx === 'sand' ? ['#d97706', '#fde68a', 'rock'] : ['#cbd5e1', '#ffffff', 'star4'];
  return runPixelFX(ctx, { label: 'Weather Ball', col: pal[0], dur: 1320, hitAt: .58, shake: 8 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .32) {
    const q = p / .32;
    D.disk(M.x, M.y - 24 * D.z * q, 20 * D.z * q, pal[0], 1); D.disk(M.x, M.y - 24 * D.z * q, 11 * D.z * q, pal[1], 1);
   }
   if (p >= .28 && p < .62) {
    const q = D.clamp((p - .28) / .32), bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y - 24 * D.z, T.y, q) - Math.sin(q * Math.PI) * 52 * D.z;
    D.disk(bx, by, 22 * D.z, pal[0], 1); D.disk(bx, by, 12 * D.z, pal[1], 1);
    D.ring(bx, by, 24 * D.z, 24 * D.z, pal[1], D.u, .9);
   }
   if (p >= .55) {
    const h = D.clamp((p - .55) / .45), fade = 1 - h;
    D.ring(T.x, T.y, (16 + 88 * h) * D.z, (12 + 66 * h) * D.z, pal[0], D.u * 2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + h * 1.6;
     D.stamp(pal[2], T.x + Math.cos(a) * 68 * D.z * h, T.y + Math.sin(a) * 50 * D.z * h, 1.25, { '+': '#fff', '#': pal[0], '-': pal[1] }, fade);
    }
   }
  });
 },

 thunderbolt(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Thunderbolt', col: '#facc15', dur: 1280, hitAt: .46, shake: 10 }, (D, p, tick) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .34) {
    const q = p / .34;
    D.ring(M.x, M.y, 48 * D.z * q, 22 * D.z * q, '#fde047', D.u * 1.5, 1 - q * .3);
   }
   if (p >= .24 && p < .78) {
    const fade = 1 - D.clamp((p - .6) / .18);
    D.tintScreen('#fef08a', .18 * Math.max(0, Math.sin(p * 24)));
    for (let b = 0; b < 3; b++) {
     const sx = b === 0 ? T.x : T.x + (b === 1 ? -28 : 28) * D.z;
     D.line(sx, 0, T.x, T.y, '#facc15', D.u * (b === 0 ? 4.5 : 2), fade, 24 * D.z, tick + b * 7);
     if (b === 0) D.line(sx, 0, T.x, T.y, '#ffffff', D.u * 1.8, fade, 24 * D.z, tick + b * 7);
    }
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.ring(T.x, T.y + 30 * D.z, (20 + 86 * h) * D.z, (8 + 28 * h) * D.z, '#fde047', D.u * 1.8, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + h * 3;
     D.stamp('star4', T.x + Math.cos(a) * 56 * D.z * h, T.y + Math.sin(a) * 38 * D.z * h, 1.15, { '+': '#fff', '#': '#facc15' }, fade);
    }
   }
  });
 },

 auroraveil(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Aurora Veil', col: '#67e8f9', dur: 1520, hitAt: .5 }, (D, p) => {
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own' : '.bx-mon.foe');
   const env = Math.sin(p * Math.PI), g = D.g;
   D.tintScreen('#0f172a', .34 * env);
   // Shimmering overhead aurora borealis curtains across the sky
   if (g && g.createLinearGradient) {
    g.save();
    for (let i = 0; i < 28; i++) {
     const x = (i / 28) * D.W;
     const h = (118 + Math.sin(p * 8 + i * .55) * 34) * D.z;
     const y = (12 + Math.cos(p * 5 + i * .4) * 14) * D.z;
     const hue = 165 + Math.sin(p * 4 + i * .35) * 85;
     const gr = g.createLinearGradient(0, y, 0, y + h);
     gr.addColorStop(0, `hsla(${hue},95%,75%,0)`);
     gr.addColorStop(.45, `hsla(${hue},95%,72%,${.38 * env})`);
     gr.addColorStop(1, `hsla(${hue + 45},90%,78%,0)`);
     g.fillStyle = gr; g.fillRect(x, y, D.W / 24, h);
    }
    g.restore();
   }
   // Drifting crystalline snow flecks
   for (let i = 0; i < 16; i++) {
    const fy = ((p * .9 + D.rand2(i, 12)) % 1) * D.H;
    const fx = D.rand2(i, 7) * D.W + Math.sin(p * 6 + i) * 14 * D.z;
    D.stamp('flake', fx, fy, .65 + (i % 2) * .2, { '+': '#fff', '#': '#a5f3fc' }, env * .8);
   }
   // Translucent crystalline protective membrane wrapping both allies
   allies.forEach((A) => {
    D.flash(A.x, A.y, 68 * D.z * env, '#67e8f9', .3 * env);
    D.hexFill(A.x, A.y, 52 * D.z, '#67e8f9', env * .16);
    D.hex(A.x, A.y, 52 * D.z, '#e0f2fe', D.u * 1.8, env * .85, p * 1.4);
    for (let i = 0; i < 4; i++) {
     const a = p * 4.5 + (i * Math.PI) / 2;
     D.stamp('crystal', A.x + Math.cos(a) * 52 * D.z, A.y + Math.sin(a) * 30 * D.z, .9, { '+': '#fff', '#': '#67e8f9', '-': '#0891b2' }, env);
    }
   });
  });
 },

 calmmind(ctx, u, targets) {
  fxMoveAnim(ctx, u, [{ scale: '1', filter: 'none' }, { scale: '1.06 .95', filter: 'brightness(1.25) drop-shadow(0 0 22px #c084fc)', offset: .52 }, { scale: '1', filter: 'none' }], 1280, 0);
  return runPixelFX(ctx, { label: 'Calm Mind', col: '#c084fc', dur: 1340, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#2e1065', .26 * env);
   D.flash(M.x, M.y, 66 * D.z * env, '#c084fc', .42 * env);
   D.vortex(M.x, M.y - 4 * D.z, 54 * D.z * (1 - p * .3), 24 * D.z * (1 - p * .3), 2.2, '#e879f9', D.u * 1.8, env, p * 5);
   for (let k = 0; k < 2; k++) {
    const r = (60 - k * 20) * D.z * (0.45 + 0.55 * Math.sin(p * Math.PI * .75));
    D.ring(M.x, M.y - k * 14 * D.z, r, r * .4, k ? '#38bdf8' : '#e879f9', D.u * 1.9, env);
   }
   for (let i = 0; i < 6; i++) {
    const a = p * 5 + (i * Math.PI) / 3, rad = 54 * D.z * (1 - p * .55);
    D.stamp('crystal', M.x + Math.cos(a) * rad, M.y - 12 * D.z + Math.sin(a) * rad * .5, .95, { '+': '#fff', '#': '#e879f9', '-': '#7e22ce' }, env);
   }
  });
 },

 dragonenergy(ctx, u, targets) {
  const sc = Math.max(.45, Math.min(1, ctx.hpFrac != null ? ctx.hpFrac : 1));
  return runPixelFX(ctx, { label: 'Dragon Energy', col: '#7c3aed', dur: 1620, hitAt: .5, shake: Math.round(22 * sc), hitstop: Math.round(54 * sc) }, (D, p) => {
   const M = D.midOf(u), ts = targets.map((e) => D.midOf(e)), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .46 * sc * env);
   if (p < .34) {
    const q = p / .34;
    D.vortex(M.x, M.y, 64 * D.z * sc * (1 - q * .35), 40 * D.z * sc * (1 - q * .35), 2.5, '#f43f5e', D.u * 2.4, q, p * 10);
    D.flash(M.x, M.y, 52 * D.z * sc * q, '#818cf8', .9);
   }
   ts.forEach((T) => {
    if (p >= .26 && p < .84) {
     const q = D.clamp((p - .26) / .24), fade = 1 - D.clamp((p - .64) / .2);
     D.beam(M.x, M.y, D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), 26 * D.z * sc, '#4c1d95', '#818cf8', '#fecdd3', p * 2.4, fade);
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54), fade = 1 - h;
     D.flash(T.x, T.y, (36 + 128 * h) * D.z * sc, '#7c3aed', fade * .88);
     D.starburst(T.x, T.y, 16 * D.z * sc, (54 + 86 * h) * D.z * sc, 12, '#fecdd3', h * .9, fade * .82);
     D.ring(T.x, T.y, (22 + 128 * h) * D.z * sc, (16 + 80 * h) * D.z * sc, '#8b5cf6', D.u * 2.8, fade);
    }
   });
  });
 },

 ironhead(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', filter: 'none' },
   { scale: '1.12', filter: 'brightness(1.7) drop-shadow(0 0 18px #e2e8f0)', offset: .22 },
   { translate: `${(R0.left - U0.left) * .78}px ${(R0.top - U0.top) * .78}px`, scale: '1.2 .84', filter: 'brightness(1.6)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Iron Head', col: '#cbd5e1', dur: 1260, hitAt: .46, shake: 15, hitstop: 44 }, (D, p) => {
   const T = D.midOf(T0);
   if (p < .44) {
    const M = D.midOf(u);
    D.hdShieldPlate(M.x, M.y, 32 * D.z, Math.sin(p * 12) * .2, '#f8fafc', '#cbd5e1', '#334155', Math.sin((p / .44) * Math.PI));
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 104 * h) * D.z, '#e2e8f0', fade * .84);
    D.hdRing(T.x, T.y, (20 + 108 * h) * D.z, (12 + 72 * h) * D.z, '#f1f5f9', D.u * 2.8, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     D.hdSpark(T.x, T.y, T.x + Math.cos(a) * 84 * D.z * h, T.y + Math.sin(a) * 58 * D.z * h, 2.5 * D.z, '#fde68a', '#ffffff', fade);
    }
   }
  });
 },

 psychic(ctx, u, targets) {
  const T0 = targets[0] || u;
  fxMoveAnim(ctx, T0, [
   { translate: '0 0', filter: 'none' },
   { translate: '0 -26px', filter: 'hue-rotate(30deg) drop-shadow(0 0 14px #d946ef)', offset: .48 },
   { translate: '0 4px', filter: 'brightness(1.6)', offset: .74 },
   { translate: '0 0', filter: 'none' }
  ], 1300, 0);
  return runPixelFX(ctx, { label: 'Psychic', col: '#d946ef', dur: 1420, hitAt: .68, shake: 9 }, (D, p) => {
   const T = D.midOf(T0), env = Math.sin(p * Math.PI);
   D.tintScreen('#4a044e', .28 * env);
   if (p < .72) {
    const lift = Math.sin(D.clamp(p / .72) * Math.PI) * 26 * D.z;
    for (let i = 0; i < 3; i++) {
     D.ring(T.x, T.y - lift + (i - 1) * 14 * D.z, (46 - i * 6) * D.z, 14 * D.z, i % 2 ? '#38bdf8' : '#f0abfc', D.u * 1.5, env);
    }
   }
   if (p >= .64) {
    const h = D.clamp((p - .64) / .36), fade = 1 - h;
    D.ring(T.x, T.y + 28 * D.z, (20 + 96 * h) * D.z, (8 + 34 * h) * D.z, '#e879f9', D.u * 2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('crystal', T.x + Math.cos(a) * 68 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h, 1.0, { '+': '#fff', '#': '#e879f9', '-': '#86198f' }, fade);
    }
   }
  });
 },

 knockoff(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  const hasItem = !!ctx.knockedItem, itemImg = ctx.knockedItemImg;
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .68}px ${(R0.top - U0.top) * .68}px`, scale: '1.15 .9', offset: .4 },
   { translate: '0 0', scale: '1' }
  ], 1050, 0);
  return runPixelFX(ctx, { label: 'Knock Off', col: '#52525b', dur: 1220, hitAt: .42, shake: 9 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .38) {
    const h = D.clamp((p - .38) / .62), fade = 1 - h;
    const sq = D.clamp(h * 2.5);
    D.line(T.x - 52 * D.z, T.y - 36 * D.z, D.lerp(T.x - 52 * D.z, T.x + 56 * D.z, sq), D.lerp(T.y - 36 * D.z, T.y + 42 * D.z, sq), '#3f3f46', D.u * 3.5, fade);
    D.line(T.x - 52 * D.z, T.y - 36 * D.z, D.lerp(T.x - 52 * D.z, T.x + 56 * D.z, sq), D.lerp(T.y - 36 * D.z, T.y + 42 * D.z, sq), '#fca5a5', D.u * 1.4, fade);
    D.ring(T.x, T.y, (16 + 68 * h) * D.z, (12 + 50 * h) * D.z, '#71717a', D.u * 1.6, fade);
    // Only show an item arcing off when an item was actually knocked off!
    if (hasItem) {
     const ix = T.x + h * 135 * D.z * (T.own ? -1 : 1);
     const iy = T.y - Math.sin(h * Math.PI) * 105 * D.z + h * 48 * D.z;
     if (itemImg && itemImg.complete && itemImg.naturalWidth > 0 && D.g && D.g.drawImage) {
      const sz = Math.round(42 * D.z);
      D.g.save();
      D.g.globalAlpha = Math.max(0, 1 - h * 0.85);
      D.g.translate(ix, iy);
      D.g.rotate(h * Math.PI * 3.2 * (T.own ? -1 : 1));
      D.hdOrb(0, 0, sz * 0.56, '#fef9c3', '#fde047', '#f59e0b', (1 - h) * 0.35);
      D.g.imageSmoothingEnabled = false;
      D.g.drawImage(itemImg, -sz / 2, -sz / 2, sz, sz);
      D.g.restore();
     } else if (D.g && D.g.beginPath) {
      // Offline / slow-load fallback: crisp item capsule orb instead of a star
      D.g.save();
      D.g.globalAlpha = Math.max(0, 1 - h * 0.85);
      D.g.translate(ix, iy);
      D.g.rotate(h * Math.PI * 3.2 * (T.own ? -1 : 1));
      D.hdOrb(0, 0, 14 * D.z, '#fef9c3', '#fb923c', '#b45309', 1);
      D.g.strokeStyle = '#ffffff'; D.g.lineWidth = Math.max(1.5, 2 * D.z);
      D.g.beginPath(); D.g.moveTo(-12 * D.z, 0); D.g.lineTo(12 * D.z, 0); D.g.stroke();
      D.g.restore();
     }
    }
   }
  });
 },

 orderup(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Order Up', col: '#fb923c', dur: 1380, hitAt: .55, shake: 9 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .6) {
    const q = D.clamp(p / .55), sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 62 * D.z;
    D.stamp('dish', sx, sy, 2.1, { '+': '#fffbeb', '#': '#fb923c', '-': '#dc2626' }, 1);
    D.ring(sx, sy, 28 * D.z, 12 * D.z, '#fde047', D.u, .8);
   }
   if (p >= .52) {
    const h = D.clamp((p - .52) / .48), fade = 1 - h;
    D.ring(T.x, T.y, (18 + 90 * h) * D.z, (14 + 66 * h) * D.z, '#fb923c', D.u * 2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + h * 2;
     D.stamp(i % 2 ? 'star4' : 'flame', T.x + Math.cos(a) * 70 * D.z * h, T.y + Math.sin(a) * 50 * D.z * h, 1.2, { '+': '#fef9c3', '#': '#fb7185', '-': '#7c2d12' }, fade);
    }
   }
  });
 },

 stompingtantrum(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: '0 -14px', offset: .16 },
   { translate: '0 2px', offset: .28 },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.16 .84', offset: .54 },
   { translate: '0 0', scale: '1' }
  ], 1320, 0);
  return runPixelFX(ctx, { label: 'Stomping Tantrum', col: '#b45309', dur: 1420, hitAt: .54, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .34) {
    D.stamp('bang', M.x - 18 * D.z, M.y - 36 * D.z, 1.3, { '#': '#ef4444' }, Math.sin((p / .34) * Math.PI));
    D.stamp('bang', M.x + 18 * D.z, M.y - 32 * D.z, 1.3, { '#': '#f59e0b' }, Math.sin((p / .34) * Math.PI));
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.ring(T.x, T.y + 30 * D.z, (20 + 104 * h) * D.z, (8 + 38 * h) * D.z, '#d97706', D.u * 2.2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('rock', T.x + Math.cos(a) * 82 * D.z * h, T.y + 22 * D.z + Math.sin(a) * 28 * D.z * h - Math.sin(h * Math.PI) * 32 * D.z, 1.15, { '+': '#fde68a', '#': '#b45309', '-': '#451a03' }, fade);
    }
   }
  });
 },

 kowtowcleave(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: '0 14px', scale: '1.1 .86', filter: 'brightness(.7) drop-shadow(0 0 18px #6366f1)', offset: .22 },
   { translate: `${(R0.left - U0.left) * .72}px ${(R0.top - U0.top) * .72}px`, scale: '1.2 .88', filter: 'brightness(1.3) drop-shadow(0 0 24px #a855f7)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Kowtow Cleave', col: '#6366f1', dur: 1380, hitAt: .46, shake: 16, hitstop: 48 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#05050f', .42 * Math.sin(p * Math.PI));
   if (p >= .38) {
    const h = D.clamp((p - .38) / .62), fade = 1 - h;
    D.crescent(T.x, T.y, 68 * D.z, -Math.PI * .78 + h * .55, 1.9, '#312e81', '#e0e7ff', D.u * 5.8, fade);
    D.hdSpike(T.x, T.y - 84 * D.z, T.x, T.y + 58 * D.z, 10 * D.z, '#e0e7ff', '#7c3aed', '#090418', fade);
    D.flash(T.x, T.y, (32 + 110 * h) * D.z, '#a855f7', fade * .85);
    D.starburst(T.x, T.y, 12, (24 + 92 * h) * D.z, (12 + 38 * h) * D.z, '#c4b5fd', fade * .8, h * 1.4);
    D.hdRing(T.x, T.y + 12 * D.z, (22 + 108 * h) * D.z, (12 + 48 * h) * D.z, '#818cf8', D.u * 2.6, fade);
    for (let i = 0; i < 6; i++) {
     const side = i % 2 ? 1 : -1;
     D.hdStar(T.x + side * (22 + h * 64) * D.z, T.y - 24 * D.z + i * 11 * D.z, 12 * D.z, 4 * D.z, 4, '#ffffff', '#c084fc', fade, p * 4 + i);
    }
   }
  });
 },

 suckerpunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .84}px ${(R0.top - U0.top) * .84}px`, scale: '1.24 .82', filter: 'brightness(.45) drop-shadow(0 0 18px #a855f7)', offset: .28 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 880, 0);
  return runPixelFX(ctx, { label: 'Sucker Punch', col: '#a855f7', dur: 1080, hitAt: .3, shake: 15, hitstop: 42 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#090414', .34 * Math.sin(p * Math.PI));
   if (p < .36) {
    const q = D.clamp(p / .3);
    for (let k = 1; k <= 4; k++) {
     const tk = Math.max(0, q - k * .11);
     D.hdOrb(D.lerp(M.x, T.x, tk), D.lerp(M.y, T.y, tk), (18 - k * 2.5) * D.z, '#e879f9', '#6d28d9', '#090414', .7 - k * .12);
    }
   }
   if (p >= .26) {
    const h = D.clamp((p - .26) / .74), fade = 1 - h;
    D.flash(T.x, T.y, (30 + 96 * h) * D.z, '#e879f9', fade * .88);
    D.starburst(T.x, T.y, 12, (22 + 88 * h) * D.z, (12 + 34 * h) * D.z, '#f5d0fe', fade * .85, h * 1.6);
    D.hdOrb(T.x, T.y, (28 + 18 * h) * D.z, '#f5d0fe', '#4c1d95', '#090414', fade * .82);
    D.hdRing(T.x, T.y, (20 + 106 * h) * D.z, (12 + 64 * h) * D.z, '#a855f7', D.u * 2.8, fade);
    D.speedlines(T.x, T.y, 14, '#e879f9', 16 * D.z, (42 + 88 * h) * D.z, D.u * 1.6, fade * .85, 0);
    D.stamp('fist', T.x, T.y, 2.5, { '+': '#f5d0fe', '#': '#4c1d95', '-': '#090514' }, fade);
   }
  });
 },

 darkestlariat(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', rotate: '0deg' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, rotate: '540deg', scale: '1.22', filter: 'drop-shadow(0 0 26px #dc2626)', offset: .5 },
   { translate: '0 0', rotate: '720deg', scale: '1', filter: 'none' }
  ], 1280, 0);
  return runPixelFX(ctx, { label: 'Darkest Lariat', col: '#ef4444', dur: 1480, hitAt: .48, shake: 20, hitstop: 52 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#09050f', .48 * Math.sin(p * Math.PI));
   const q = D.clamp(p / .48), cx = p < .52 ? D.lerp(M.x, T.x, q) : T.x, cy = p < .52 ? D.lerp(M.y, T.y, q) : T.y;
   if (p < .86) {
    const fade = 1 - D.clamp((p - .56) / .3);
    D.vortex(cx, cy, 62 * D.z, 24 * D.z, 2.8, '#dc2626', D.u * 3.4, fade, p * 18);
    D.crescent(cx, cy, 58 * D.z, p * 18, 2.3, '#581c87', '#fecaca', D.u * 5.6, fade);
    for (let i = 0; i < 6; i++) {
     const a = p * 18 + (i * Math.PI) / 3;
     D.hdFlame(cx + Math.cos(a) * 62 * D.z, cy + Math.sin(a) * 24 * D.z, 24 * D.z, '#fecaca', '#dc2626', '#18181b', fade, a * .1);
    }
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.flash(T.x, T.y, (40 + 128 * h) * D.z, '#dc2626', fade * .88);
    D.starburst(T.x, T.y, 12, (32 + 116 * h) * D.z, (14 + 48 * h) * D.z, '#fecaca', fade * .84, h * 1.4);
    D.hdRing(T.x, T.y, (24 + 142 * h) * D.z, (14 + 78 * h) * D.z, '#ef4444', D.u * 3.2, fade);
    D.hdSmoke(T.x, T.y, (30 + 68 * h) * D.z, '#7c3aed', '#09040f', fade * .48);
   }
  });
 },

 electroshot(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Electro Shot', col: '#38bdf8', dur: 1450, hitAt: .56, shake: 10 }, (D, p, tick) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .38) {
    const q = p / .38;
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + q * 5, r = (1 - q) * 70 * D.z + 12 * D.z;
     D.line(M.x + Math.cos(a) * r, M.y + Math.sin(a) * r * .7, M.x, M.y, '#38bdf8', D.u * 1.4, q, 8 * D.z, tick + i);
    }
    D.disk(M.x, M.y, 18 * D.z * q, '#facc15', 1); D.disk(M.x, M.y, 10 * D.z * q, '#fff', 1);
   }
   if (p >= .34 && p < .78) {
    const q = D.clamp((p - .34) / .24), fade = 1 - D.clamp((p - .6) / .18);
    const ex = D.lerp(M.x, T.x, q), ey = D.lerp(M.y, T.y, q);
    D.line(M.x, M.y, ex, ey, '#0284c7', D.u * 6, fade * .7, 10 * D.z, tick);
    D.line(M.x, M.y, ex, ey, '#facc15', D.u * 3.2, fade, 12 * D.z, tick + 2);
    D.line(M.x, M.y, ex, ey, '#ffffff', D.u * 1.4, fade);
   }
   if (p >= .54) {
    const h = D.clamp((p - .54) / .46), fade = 1 - h;
    D.ring(T.x, T.y, (16 + 96 * h) * D.z, (12 + 72 * h) * D.z, '#facc15', D.u * 2, fade);
    for (let i = 0; i < 6; i++) D.stamp('star4', T.x + Math.cos(i) * 62 * D.z * h, T.y + Math.sin(i) * 44 * D.z * h, 1.2, { '+': '#fff', '#': '#38bdf8' }, fade);
   }
  });
 },

 snarl(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { scale: '1', filter: 'none' },
   { scale: '1.16 .88', filter: 'brightness(.8) drop-shadow(0 0 18px #7c3aed)', offset: .28 },
   { scale: '1.1 .94', filter: 'brightness(1.25) drop-shadow(0 0 24px #ef4444)', offset: .52 },
   { scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Snarl', col: '#7c3aed', dur: 1420, hitAt: .46, shake: 12, hitstop: 36 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#0f0518', .36 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    const ang = Math.atan2(T.y - M.y, T.x - M.x), dist = Math.hypot(T.x - M.x, T.y - M.y);
    for (let w = 0; w < 4; w++) {
     const wp = D.clamp((p - w * .11) / .52);
     if (wp <= 0 || wp >= 1) continue;
     D.crescent(M.x + Math.cos(ang) * dist * wp, M.y + Math.sin(ang) * dist * wp, (26 + wp * 44) * D.z, ang, 1.35, w % 2 ? '#a855f7' : '#dc2626', '#f5d0fe', D.u * 3.8, 1 - wp * .75);
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     D.hdOrb(T.x, T.y, (22 + 34 * h) * D.z, '#e9d5ff', '#7c3aed', '#1e1b4b', fade * .5);
     D.hdRing(T.x, T.y, (18 + 82 * h) * D.z, (12 + 52 * h) * D.z, '#a855f7', D.u * 2.4, fade);
     if (h > .22) D.hdArrow(T.x, T.y - 34 * D.z + h * 24 * D.z, 18 * D.z, 1, '#c084fc', '#f5d0fe', fade);
    }
   });
  });
 },

 dazzlinggleam(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Dazzling Gleam', col: '#f9a8d4', dur: 1520, hitAt: .46, shake: 12, hitstop: 36 }, (D, p) => {
   const M = D.midOf(u), ts = targets.map((e) => D.midOf(e)), env = Math.sin(p * Math.PI);
   D.tintScreen('#fdf2f8', .48 * env);
   D.flash(M.x, M.y, (48 + 260 * D.clamp(p / .55)) * D.z, '#f9a8d4', env * .65);
   D.speedlines(M.x, M.y, 24, '#fef08a', 26 * D.z, (90 + 280 * D.clamp(p / .55)) * D.z, D.u * 1.4, env * .78, p * 1.5);
   if (p >= .36) {
    const h = D.clamp((p - .36) / .64), fade = 1 - h;
    ts.forEach((T) => {
     D.flash(T.x, T.y, (32 + 104 * h) * D.z, '#f472b6', fade * .88);
     D.starburst(T.x, T.y, 16 * D.z, (52 + 80 * h) * D.z, 12, '#fef08a', h * .9, fade * .84);
     D.ring(T.x, T.y, (18 + 118 * h) * D.z, (12 + 76 * h) * D.z, '#f9a8d4', D.u * 2.6, fade);
     for (let k = 0; k < 6; k++) D.stamp('star4', T.x + Math.cos(k + p * 4) * 68 * D.z * h, T.y + Math.sin(k + p * 4) * 48 * D.z * h, 1.4, { '+': '#fff', '#': k % 2 ? '#f472b6' : '#fde047' }, fade);
    });
   }
  });
 },

 dragonclaw(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .74}px ${(R0.top - U0.top) * .74}px`, scale: '1.22 .84', filter: 'drop-shadow(0 0 20px #34d399)', offset: .42 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Dragon Claw', col: '#10b981', dur: 1280, hitAt: .42, shake: 14, hitstop: 40 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#052e16', .3 * Math.sin(p * Math.PI));
   if (p >= .3) {
    const h = D.clamp((p - .3) / .7), fade = 1 - h;
    // Crossing dragon-energy X-slash crescents
    D.crescent(T.x, T.y, (38 + 30 * h) * D.z, -0.65, 2.0, '#6366f1', '#a5f3fc', D.u * 6, fade);
    D.crescent(T.x, T.y, (38 + 30 * h) * D.z, Math.PI + 0.65, 2.0, '#10b981', '#fef08a', D.u * 6, fade);
    D.flash(T.x, T.y, (30 + 96 * h) * D.z, '#34d399', fade * .84);
    D.starburst(T.x, T.y, 12 * D.z, (46 + 68 * h) * D.z, 8, '#a5f3fc', h * .7, fade * .8);
    D.ring(T.x, T.y, (18 + 104 * h) * D.z, (12 + 64 * h) * D.z, '#34d399', D.u * 2.4, fade);
   }
  });
 },

 earthquake(ctx, u, targets) {
  const T0 = targets[0] || u;
  fxMoveAnim(ctx, u, [
   { translate: '0 0' }, { translate: '0 -24px', offset: .22 }, { translate: '0 6px', scale: '1.14 .84', offset: .4 }, { translate: '0 0', scale: '1' }
  ], 1050, 0);
  return runPixelFX(ctx, { label: 'Earthquake', col: '#d97706', dur: 1520, hitAt: .42, shake: 18, hitstop: 55 }, (D, p) => {
   const ts = targets.map((e) => D.midOf(e));
   D.tintScreen('#451a03', .28 * Math.sin(p * Math.PI));
   if (p >= .35) {
    const h = D.clamp((p - .35) / .65), fade = 1 - h;
    // Arena-wide tectonic shockwaves, glowing fault fissures & launching boulders
    D.cracks(D.W * .5, D.H * .66, 260 * D.z * Math.min(1, h * 2), 10, '#291507', fade * .9);
    D.cracks(D.W * .5, D.H * .66, 195 * D.z * Math.min(1, h * 2), 6, '#f59e0b', fade * .55);
    for (let w = 0; w < 3; w++) {
     const wq = D.clamp((p - .35 - w * .12) / .45);
     if (wq > 0 && wq < 1) D.ring(D.W * .5, D.H * .66, wq * 380 * D.z, wq * 128 * D.z, w % 2 ? '#fde68a' : '#d97706', D.u * 2.8, 1 - wq);
    }
    ts.forEach((T, ti) => {
     D.cracks(T.x, T.y + 34 * D.z, 84 * D.z * Math.min(1, h * 2.5), 7, '#1c1917', fade);
     D.flash(T.x, T.y + 24 * D.z, 68 * D.z * Math.sin(h * Math.PI), '#d97706', fade * .5);
     for (let i = 0; i < 6; i++) {
      D.stamp('rock', T.x + (i - 2.5) * 28 * D.z, T.y + 22 * D.z - Math.sin(h * Math.PI) * (34 + (i % 3) * 18) * D.z, 1.4, { '+': '#fde68a', '#': '#b45309', '-': '#451a03' }, fade);
     }
    });
   }
  });
 },

 solarbeam(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Solar Beam', col: '#84cc16', dur: 1560, hitAt: .52, shake: 14, hitstop: 50 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#1a2e05', .26 * Math.sin(p * Math.PI));
   if (p < .38) {
    const q = p / .38;
    D.speedlines(M.x, M.y, 16, '#bef264', 24 * D.z, 115 * D.z * (1 - q * .35), D.u * .9, q * .55, -p * 3);
    D.flash(M.x, M.y, 52 * D.z * q, '#a3e635', .9);
   }
   if (p >= .32 && p < .84) {
    const q = D.clamp((p - .32) / .18), fade = 1 - D.clamp((p - .66) / .18);
    D.beam(M.x, M.y, D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), 22 * D.z, '#65a30d', '#bef264', '#ffffff', p, fade);
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.flash(T.x, T.y, (34 + 128 * h) * D.z, '#bef264', fade * .85);
    D.starburst(T.x, T.y, 16 * D.z, (52 + 84 * h) * D.z, 12, '#fef08a', h * 1.4, fade * .8);
    D.speedlines(T.x, T.y, 20, '#ffffff', 36 * D.z, (88 + 150 * h) * D.z, D.u * 1.2, fade * .7, .4);
    D.ring(T.x, T.y, (20 + 120 * h) * D.z, (14 + 86 * h) * D.z, '#bef264', D.u * 2.5, fade);
   }
  });
 },

 hurricane(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Hurricane', col: '#38bdf8', dur: 1620, hitAt: .5, shake: 18, hitstop: 48 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#0f172a', .38 * env);
   // Towering spinning anime cyclone funnel with layered rings & storm haze
   for (let layer = 0; layer < 9; layer++) {
    const q = layer / 8, ly = T.y + 38 * D.z - q * 168 * D.z;
    const rx = (24 + q * 64) * D.z, ry = (8 + q * 18) * D.z;
    const sway = Math.sin(p * 16 + layer) * 12 * D.z;
    D.hdRing(T.x + sway, ly, rx, ry, layer % 2 ? '#e0f2fe' : '#38bdf8', D.u * 2.4, env * .88);
    if (layer % 2 === 0) D.hdSmoke(T.x + sway, ly, (20 + q * 24) * D.z, '#bae6fd', '#0c4a6e', env * .26);
   }
   // Swirling detailed feathers & leaves trapped in the vortex
   for (let i = 0; i < 16; i++) {
    const a = p * 12 + (i / 16) * Math.PI * 2;
    const y = T.y + 28 * D.z - ((p * 1.4 + i * .08) % 1) * 155 * D.z;
    const x = T.x + Math.cos(a) * (34 + ((i % 3) * 18)) * D.z;
    if (i % 3 === 0) D.hdLeaf(x, y, 13 * D.z, '#dcfce7', '#4ade80', '#166534', a, env);
    else D.hdFeather(x, y, 15 * D.z, a + Math.PI / 4, '#ffffff', '#7dd3fc', '#0369a1', env);
   }
   D.hdSonicRing(T.x, T.y + 24 * D.z, (36 + 110 * p) * D.z, (12 + 34 * p) * D.z, 0, '#38bdf8', '#e0f2fe', env * .7);
  });
 },

 wideguard(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Wide Guard', col: '#38bdf8', dur: 1180, hitAt: .45 }, (D, p) => {
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own' : '.bx-mon.foe');
   const env = Math.sin(p * Math.PI);
   if (allies.length) {
    const minX = Math.min(...allies.map((a) => a.x)) - 42 * D.z, maxX = Math.max(...allies.map((a) => a.x)) + 42 * D.z;
    const midY = allies.reduce((s, a) => s + a.y, 0) / allies.length;
    for (let c = 0; c <= 6; c++) {
     const hx = D.lerp(minX, maxX, c / 6), hy = midY - 10 * D.z + (c % 2 ? -14 : 14) * D.z;
     D.hexFill(hx, hy, 26 * D.z, '#0ea5e9', env * .24);
     D.hex(hx, hy, 26 * D.z, '#bae6fd', D.u * 1.2, env * .88, 0);
    }
    D.line(minX, midY - 56 * D.z, maxX, midY - 56 * D.z, '#ffffff', D.u * 1.4, env * .75);
   }
  });
 },

 makeitrain(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Make It Rain', col: '#facc15', dur: 1500, hitAt: .54, shake: 9 }, (D, p) => {
   const ts = targets.map((e) => D.midOf(e)), env = Math.sin(p * Math.PI);
   D.tintScreen('#422006', .22 * env);
   for (let i = 0; i < 28; i++) {
    const q = (p * 1.4 + D.rand2(i, 3)) % 1;
    const cx = 60 * D.z + D.rand2(i, 5) * (D.W - 120 * D.z), cy = q * (D.H * .88);
    D.stamp('coin', cx, cy, 1.1, { '+': '#fef9c3', '#': '#facc15', '-': '#a16207' }, env);
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    ts.forEach((T) => {
     D.ring(T.x, T.y, (18 + 86 * h) * D.z, (12 + 60 * h) * D.z, '#fde047', D.u * 2, fade);
     D.stamp('star4', T.x, T.y - 26 * D.z * h, 1.4, { '+': '#fff', '#': '#facc15' }, fade);
    });
   }
  });
 },

 nastyplot(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Nasty Plot', col: '#a855f7', dur: 1180, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .25 * env);
   D.disk(M.x, M.y - 60 * D.z, 22 * D.z, '#312e81', env * .7);
   D.ring(M.x, M.y - 60 * D.z, 24 * D.z, 24 * D.z, '#e879f9', D.u * 1.4, env);
   D.stamp('bang', M.x - 16 * D.z, M.y - 60 * D.z, 1.2, { '#': '#fef08a' }, env);
   D.stamp('star4', M.x + 14 * D.z, M.y - 60 * D.z, 1.1, { '+': '#fff', '#': '#f43f5e' }, env);
  });
 },

 bravebird(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', filter: 'none' },
   { translate: '0 -54px', scale: '1.14 .9', filter: 'brightness(1.3) drop-shadow(0 0 24px #38bdf8)', offset: .26 },
   { translate: `${(R0.left - U0.left) * .84}px ${(R0.top - U0.top) * .84}px`, scale: '1.28 .8', filter: 'brightness(1.75) drop-shadow(0 0 30px #f97316)', offset: .54 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1380, 0);
  return runPixelFX(ctx, { label: 'Brave Bird', col: '#38bdf8', dur: 1580, hitAt: .52, shake: 22, hitstop: 58 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   const ang = Math.atan2(T.y - (M.y - 42 * D.z), T.x - M.x);
   D.tintScreen('#082f49', .38 * Math.sin(p * Math.PI));
   // Phase 1: Blazing azure dive cloak + sonic boom rings + trailing feathers thrown back
   if (p < .58) {
    const q = D.clamp((p - .18) / .34);
    const fx = p < .18 ? M.x : D.lerp(M.x, T.x, q), fy = p < .18 ? M.y - 42 * D.z : D.lerp(M.y - 42 * D.z, T.y, q);
    D.hdOrb(fx, fy, 36 * D.z, '#ffffff', '#38bdf8', '#0284c7', .65);
    D.hdWingGust(fx, fy, 46 * D.z, ang, '#f97316', '#ffffff', .92);
    // Sonic boom rings trailing behind the high-speed dive
    for (let r = 0; r < 3; r++) {
     const rq = Math.max(0, q - r * .15);
     if (rq > 0) D.hdSonicRing(D.lerp(M.x, T.x, rq), D.lerp(M.y - 42 * D.z, T.y, rq), (22 + r * 14) * D.z, (36 + r * 18) * D.z, ang, '#38bdf8', '#e0f2fe', .82 - r * .2);
    }
    // Streaming feathers tossed outward during the charge
    for (let i = 0; i < 12; i++) {
     const fq = Math.max(0, q - i * .06);
     const ox = Math.sin(p * 18 + i * 2) * 30 * D.z, oy = Math.cos(p * 14 + i * 2) * 20 * D.z;
     D.hdFeather(D.lerp(M.x, T.x, fq) + ox, D.lerp(M.y - 42 * D.z, T.y, fq) + oy, 16 * D.z, ang + Math.sin(p * 10 + i) * .8, '#ffffff', i % 3 === 0 ? '#fb923c' : '#38bdf8', i % 3 === 0 ? '#9a3412' : '#0369a1', .94);
    }
   }
   // Phase 2: Anime impact burst — giant blue-white flash, shockwave & HUGE feather shower!
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.flash(T.x, T.y, (48 + 150 * h) * D.z, '#7dd3fc', fade * .9);
    D.starburst(T.x, T.y, 14, (32 + 135 * h) * D.z, (14 + 52 * h) * D.z, '#fef08a', fade * .84, h * 1.6);
    D.hdRing(T.x, T.y, (26 + 155 * h) * D.z, (16 + 90 * h) * D.z, '#38bdf8', D.u * 3.4, fade);
    D.hdRing(T.x, T.y, (18 + 110 * h) * D.z, (12 + 64 * h) * D.z, '#fb923c', D.u * 2.4, fade);
    D.speedlines(T.x, T.y, 20, '#e0f2fe', 22 * D.z, (52 + 130 * h) * D.z, D.u * 1.8, fade * .85, 0);
    // 22 gorgeous spinning feathers bursting outward & gently fluttering down
    for (let i = 0; i < 22; i++) {
     const a = (i / 22) * Math.PI * 2 + (D.rand2(i, 7) - .5) * .4;
     const dist = (28 + h * (115 + D.rand2(i, 3) * 55)) * D.z;
     const fx = T.x + Math.cos(a) * dist + Math.sin(h * 10 + i) * 14 * D.z;
     const fy = T.y + Math.sin(a) * dist * .68 + h * h * 46 * D.z;
     D.hdFeather(fx, fy, (15 + (i % 3) * 4) * D.z, a + h * 4 * (i % 2 ? 1 : -1), '#ffffff', i % 3 === 0 ? '#fb923c' : i % 2 ? '#7dd3fc' : '#bae6fd', i % 3 === 0 ? '#c2410c' : '#0369a1', fade);
    }
   }
  });
 },

 extremespeed(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .88}px ${(R0.top - U0.top) * .88}px`, scale: '1.28 .78', filter: 'brightness(1.8) drop-shadow(0 0 12px #fff)', offset: .28 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 760, 0);
  return runPixelFX(ctx, { label: 'Extreme Speed', col: '#ffffff', dur: 900, hitAt: .3, shake: 9 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .38) {
    for (let s = -2; s <= 2; s++) {
     D.line(M.x, M.y + s * 8 * D.z, T.x, T.y + s * 8 * D.z, s === 0 ? '#ffffff' : '#bae6fd', D.u * (s === 0 ? 3 : 1.2), 1 - p * 2);
    }
   }
   if (p >= .26) {
    const h = D.clamp((p - .26) / .74), fade = 1 - h;
    D.ring(T.x, T.y, (18 + 96 * h) * D.z, (12 + 68 * h) * D.z, '#ffffff', D.u * 2, fade);
    D.stamp('star4', T.x, T.y, 2.2 - h * .8, { '+': '#fff', '#': '#bae6fd' }, fade);
   }
  });
 },

 leechlife(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Leech Life', col: '#84cc16', dur: 1420, hitAt: .42, shake: 8 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p >= .24 && p < .6) {
    const q = Math.sin(D.clamp((p - .24) / .36) * Math.PI);
    D.stamp('fang', T.x, T.y - (1 - q) * 18 * D.z, 2.4, { '+': '#fff', '#': '#e2e8f0', '-': '#64748b' }, q);
   }
   if (p >= .44) {
    const q = D.clamp((p - .44) / .54), fade = Math.sin(q * Math.PI);
    for (let i = 0; i < 10; i++) {
     const iq = D.clamp(q * 1.4 - i * .05);
     D.disk(D.lerp(T.x, M.x, iq) + Math.sin(iq * 8 + i) * 10 * D.z, D.lerp(T.y, M.y, iq), 6 * D.z, i % 2 ? '#84cc16' : '#4ade80', fade);
    }
    D.ring(M.x, M.y, 44 * D.z * q, 20 * D.z * q, '#86efac', D.u * 1.5, fade);
   }
  });
 },

 muddywater(ctx, u, targets) {
  return CUSTOM_MOVES.surf(ctx, u, targets, {
   label: 'Muddy Water', col: '#92400e', tint: '#451a03',
   band: ['#e7d3b3', '#b45309', '#92400e', '#78350f', '#451a03'],
   foam: ['#f5e6cf', '#d6b384'], ring: '#b45309', drop: '#d6b384'
  });
 },

 icebeam(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Ice Beam', col: '#67e8f9', dur: 1480, hitAt: .48, shake: 13, hitstop: 42 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#082f49', .34 * Math.sin(p * Math.PI));
   if (p < .8) {
    const q = D.clamp(p / .28), fade = 1 - D.clamp((p - .6) / .2);
    D.beam(M.x, M.y, D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), 16 * D.z, '#0284c7', '#7dd3fc', '#ffffff', p * 1.4, fade);
    for (let k = 0; k < 8; k++) {
     const bq = ((p * 2.5 + k / 8) % 1) * q;
     D.hdSnowflake(D.lerp(M.x, T.x, bq), D.lerp(M.y, T.y, bq) + Math.sin(p * 18 + k) * 18 * D.z, 10 * D.z, p * 6 + k, fade);
    }
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 104 * h) * D.z, '#67e8f9', fade * .8);
    D.starburst(T.x, T.y, 12, (26 + 88 * h) * D.z, (12 + 34 * h) * D.z, '#e0f2fe', fade * .78, h * 1.2);
    D.hdIceCluster(T.x, T.y + 12 * D.z, 44 * D.z, fade);
    D.hdRing(T.x, T.y, (18 + 112 * h) * D.z, (12 + 72 * h) * D.z, '#bae6fd', D.u * 2.6, fade);
   }
  });
 },

 scald(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Scald', col: '#38bdf8', dur: 1420, hitAt: .46, shake: 12, hitstop: 36 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#0c4a6e', .24 * Math.sin(p * Math.PI));
   if (p < .62) {
    const q = D.clamp(p / .48);
    for (let i = 0; i < 14; i++) {
     const t = D.clamp(q * 1.4 - i * .06);
     if (t <= 0 || t >= 1) continue;
     const sx = D.lerp(M.x, T.x, t) + Math.sin(t * 14 + i) * 10 * D.z;
     const sy = D.lerp(M.y, T.y, t) + Math.cos(t * 10 + i) * 8 * D.z;
     if (i % 3 === 0) D.hdSmoke(sx, sy - 6 * D.z, 18 * D.z, '#f1f5f9', '#94a3b8', .65 * (1 - t * .3));
     else D.hdDroplet(sx, sy, 9.5 * D.z, Math.atan2(T.y - M.y, T.x - M.x) + Math.PI / 2, '#e0f2fe', '#0284c7', .95);
    }
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.hdSplash(T.x, T.y + 14 * D.z, 86 * D.z, h, '#0ea5e9', fade);
    for (let i = 0; i < 8; i++) {
     const sx = T.x + (i - 3.5) * 16 * D.z, sy = T.y - h * 64 * D.z - (i % 2) * 12 * D.z;
     if (i % 3 === 0) D.hdFlame(sx, sy + 12 * D.z, 14 * D.z, '#fef08a', '#fb923c', '#dc2626', fade * .72, 0);
     else D.hdSmoke(sx, sy, (14 + h * 12) * D.z, '#f8fafc', '#94a3b8', fade * .68);
    }
   }
  });
 },

 quickattack(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .84}px ${(R0.top - U0.top) * .84}px`, scale: '1.2 .82', filter: 'brightness(1.4)', offset: .32 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 760, 0);
  return runPixelFX(ctx, { label: 'Quick Attack', col: '#e2e8f0', dur: 880, hitAt: .34, shake: 7 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .4) {
    for (let k = -1; k <= 1; k++) D.line(M.x, M.y + k * 7 * D.z, T.x, T.y + k * 7 * D.z, '#ffffff', D.u * (k === 0 ? 2.4 : 1), 1 - p * 2.2);
   }
   if (p >= .3) {
    const h = D.clamp((p - .3) / .7), fade = 1 - h;
    D.ring(T.x, T.y, (14 + 74 * h) * D.z, (10 + 52 * h) * D.z, '#ffffff', D.u * 1.8, fade);
    D.stamp('star4', T.x, T.y, 1.7, { '+': '#fff', '#': '#cbd5e1' }, fade);
   }
  });
 },

 powergem(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Power Gem', col: '#eab308', dur: 1380, hitAt: .55, shake: 9 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .36) {
    const q = p / .36;
    D.stamp('crystal', M.x, M.y - 38 * D.z * q, 1.6, { '+': '#fef9c3', '#': '#f59e0b', '-': '#b45309' }, q);
   }
   if (p >= .28 && p < .68) {
    const q = D.clamp((p - .28) / .38);
    for (let k = 0; k < 7; k++) {
     const kq = D.clamp(q * 1.3 - k * .06), arc = Math.sin(kq * Math.PI) * (k - 3) * 14 * D.z;
     D.line(D.lerp(M.x, T.x, kq), D.lerp(M.y - 24 * D.z, T.y, kq) + arc, T.x, T.y, '#fef08a', D.u * 1.4, .75);
     D.stamp('crystal', D.lerp(M.x, T.x, kq), D.lerp(M.y - 24 * D.z, T.y, kq) + arc, 1.0, { '+': '#fff', '#': k % 2 ? '#fb7185' : '#38bdf8', '-': '#a855f7' }, 1);
    }
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.ring(T.x, T.y, (16 + 88 * h) * D.z, (12 + 64 * h) * D.z, '#fef08a', D.u * 2, fade);
    for (let i = 0; i < 8; i++) D.stamp('crystal', T.x + Math.cos(i) * 66 * D.z * h, T.y + Math.sin(i) * 48 * D.z * h, 1.0, { '+': '#fff', '#': '#f59e0b', '-': '#be185d' }, fade);
   }
  });
 },

 sludgebomb(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Sludge Bomb', col: '#9333ea', dur: 1480, hitAt: .54, shake: 13, hitstop: 38 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), g = D.g;
   D.tintScreen('#2e1065', .3 * Math.sin(p * Math.PI));
   if (p < .58) {
    const q = D.clamp(p / .54), bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 102 * D.z;
    for (let i = 1; i <= 6; i++) {
     const bq = Math.max(0, q - i * .055);
     const tx = D.lerp(M.x, T.x, bq), ty = D.lerp(M.y, T.y, bq) - Math.sin(bq * Math.PI) * 102 * D.z;
     D.disk(tx + Math.sin(p * 18 + i) * 6 * D.z, ty + 4 * D.z, (12 - i * 1.4) * D.z, i % 2 ? '#7e22ce' : '#a3e635', .78 - i * .1);
    }
    if (g && g.createRadialGradient) {
     const gr = g.createRadialGradient(bx - 6 * D.z, by - 6 * D.z, 3 * D.z, bx, by, 28 * D.z);
     gr.addColorStop(0, '#f5d0fe'); gr.addColorStop(.4, '#9333ea'); gr.addColorStop(.82, '#581c87'); gr.addColorStop(1, '#2e1065');
     g.save(); g.globalAlpha = 1; g.fillStyle = gr;
     g.beginPath(); g.arc(bx, by, 28 * D.z, 0, Math.PI * 2); g.fill();
     g.fillStyle = '#a3e635'; g.beginPath(); g.arc(bx + 8 * D.z, by - 7 * D.z, 5.5 * D.z, 0, Math.PI * 2); g.fill();
     g.restore();
    } else {
     D.disk(bx, by, 24 * D.z, '#7e22ce', 1);
    }
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.flash(T.x, T.y, (34 + 92 * h) * D.z, '#9333ea', fade * .76);
    D.ring(T.x, T.y + 24 * D.z, (20 + 112 * h) * D.z, (8 + 38 * h) * D.z, '#a855f7', D.u * 2.8, fade);
    D.ring(T.x, T.y + 24 * D.z, (12 + 78 * h) * D.z, (5 + 26 * h) * D.z, '#a3e635', D.u * 1.8, fade);
    for (let i = 0; i < 14; i++) {
     const a = (i / 14) * Math.PI * 2;
     const dist = (18 + 86 * h) * D.z;
     D.disk(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dist * .52 - Math.sin(h * Math.PI) * 34 * D.z + h * h * 28 * D.z, (8 - i % 3) * D.z, i % 3 === 0 ? '#a3e635' : i % 2 ? '#c084fc' : '#6b21a8', fade);
    }
    D.stamp('skull', T.x, T.y - 18 * D.z - h * 28 * D.z, 1.35, { '+': '#f5d0fe', '#': '#9333ea', '-': '#3b0764' }, fade * .9);
   }
  });
 },

 spikyshield(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Spiky Shield', col: '#22c55e', dur: 1120, hitAt: .45 }, (D, p) => {
   const M = D.midOf(u), R = 64 * D.z, env = Math.sin(p * Math.PI);
   D.hexFill(M.x, M.y, R * .9, '#16a34a', env * .22);
   D.hex(M.x, M.y, R * .9, '#4ade80', D.u * 1.6, env * .9, p * 1.5);
   for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + p * 2.2;
    D.stamp('thorn', M.x + Math.cos(a) * R * 1.05, M.y + Math.sin(a) * R * .85, 1.15, { '+': '#fef08a', '#': '#22c55e', '-': '#14532d' }, env);
   }
  });
 },

 lightscreen(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Light Screen', col: '#fde047', dur: 1280, hitAt: .48 }, (D, p) => {
   const isOwn = u.classList && u.classList.contains('own');
   const slots = isOwn
    ? [{ x: D.W * .19, y: D.H * .76 }, { x: D.W * .42, y: D.H * .76 }]
    : [{ x: D.W * .58, y: D.H * .38 }, { x: D.W * .81, y: D.H * .38 }];
   const env = Math.sin(p * Math.PI);
   const cx = (slots[0].x + slots[1].x) / 2, cy = (slots[0].y + slots[1].y) / 2;
   // Full team barrier wall spanning both Doubles slots
   const spanW = (slots[1].x - slots[0].x) + 120 * D.z, wallH = 88 * D.z;
   D.g.save();
   D.g.globalAlpha = env * .22;
   D.g.fillStyle = '#fde047';
   D.g.fillRect(cx - spanW / 2, cy - wallH / 2, spanW, wallH);
   D.g.restore();
   D.line(cx - spanW / 2, cy - wallH / 2, cx + spanW / 2, cy - wallH / 2, '#fef08a', D.u * 2.2, env * .92);
   D.line(cx - spanW / 2, cy + wallH / 2, cx + spanW / 2, cy + wallH / 2, '#facc15', D.u * 2.2, env * .92);
   for (let k = -3; k <= 3; k++) {
    const hx = cx + k * (spanW / 7), hy = cy + (k % 2 ? 12 : -12) * D.z;
    D.hexFill(hx, hy, 24 * D.z, '#facc15', env * .24);
    D.hex(hx, hy, 24 * D.z, '#fef08a', D.u * 1.1, env * .9, 0);
   }
   D.line(cx - spanW / 2, cy + (p * wallH - wallH / 2), cx + spanW / 2, cy + (p * wallH - wallH / 2), '#ffffff', D.u * 1.6, env * .8);
  });
 },

 reflect(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Reflect', col: '#fb923c', dur: 1280, hitAt: .48 }, (D, p) => {
   const isOwn = u.classList && u.classList.contains('own');
   const slots = isOwn
    ? [{ x: D.W * .19, y: D.H * .76 }, { x: D.W * .42, y: D.H * .76 }]
    : [{ x: D.W * .58, y: D.H * .38 }, { x: D.W * .81, y: D.H * .38 }];
   const env = Math.sin(p * Math.PI);
   const cx = (slots[0].x + slots[1].x) / 2, cy = (slots[0].y + slots[1].y) / 2;
   // Full team barrier wall spanning both Doubles slots
   const spanW = (slots[1].x - slots[0].x) + 120 * D.z, wallH = 88 * D.z;
   D.g.save();
   D.g.globalAlpha = env * .24;
   D.g.fillStyle = '#fb923c';
   D.g.fillRect(cx - spanW / 2, cy - wallH / 2, spanW, wallH);
   D.g.restore();
   D.line(cx - spanW / 2, cy - wallH / 2, cx + spanW / 2, cy - wallH / 2, '#fed7aa', D.u * 2.2, env * .92);
   D.line(cx - spanW / 2, cy + wallH / 2, cx + spanW / 2, cy + wallH / 2, '#f97316', D.u * 2.2, env * .92);
   for (let k = -3; k <= 3; k++) {
    const hx = cx + k * (spanW / 7), hy = cy + (k % 2 ? 12 : -12) * D.z;
    D.hexFill(hx, hy, 24 * D.z, '#f97316', env * .25);
    D.hex(hx, hy, 24 * D.z, '#fed7aa', D.u * 1.2, env * .92, Math.PI / 6);
   }
   D.ring(cx, cy, spanW * .46, wallH * .44, '#fb923c', D.u * 1.5, env * .78);
  });
 },

 spiritbreak(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .7}px ${(R0.top - U0.top) * .7}px`, scale: '1.16 .88', filter: 'drop-shadow(0 0 12px #f472b6)', offset: .42 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'Spirit Break', col: '#f472b6', dur: 1220, hitAt: .44, shake: 9 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .4) {
    const h = D.clamp((p - .4) / .6), fade = 1 - h;
    D.ring(T.x, T.y, (18 + 86 * h) * D.z, (12 + 60 * h) * D.z, '#f472b6', D.u * 2, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + .3;
     D.stamp('crystal', T.x + Math.cos(a) * 66 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h, 1.1, { '+': '#fff', '#': '#f472b6', '-': '#9d174d' }, fade);
    }
    D.stamp('bang', T.x, T.y - 36 * D.z * h, 1.4, { '#': '#fbcfe8' }, fade);
   }
  });
 },

 freezedry(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Freeze-Dry', col: '#67e8f9', dur: 1380, hitAt: .52, shake: 9 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .56) {
    const q = D.clamp(p / .52);
    for (let i = 0; i < 8; i++) {
     const iq = D.clamp(q * 1.4 - i * .06);
     D.stamp('flake', D.lerp(M.x, T.x, iq), D.lerp(M.y, T.y, iq) + Math.sin(iq * 10 + i) * 18 * D.z, 1.0, { '+': '#fff', '#': '#7dd3fc' }, 1);
    }
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.tintScreen('#083344', .26 * Math.sin(h * Math.PI));
    D.hex(T.x, T.y, (32 + 44 * h) * D.z, '#a5f3fc', D.u * 1.6, fade, h);
    for (let s = -1; s <= 1; s++) D.stamp('crystal', T.x + s * 24 * D.z, T.y + 12 * D.z, 1.9, { '+': '#fff', '#': '#22d3ee', '-': '#0369a1' }, fade);
   }
  });
 },

 overheat(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Overheat', col: '#dc2626', dur: 1520, hitAt: .54, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#450a0a', .38 * Math.sin(p * Math.PI));
   if (p < .34) {
    const q = p / .34;
    D.disk(M.x, M.y, 44 * D.z * q, '#dc2626', .8); D.disk(M.x, M.y, 26 * D.z * q, '#fef08a', .95);
   }
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), fade = 1 - D.clamp((p - .75) / .25);
    D.line(M.x, M.y, D.lerp(M.x, T.x, D.clamp(h * 2.2)), D.lerp(M.y, T.y, D.clamp(h * 2.2)), '#ef4444', D.u * 7, fade * .8);
    D.line(M.x, M.y, D.lerp(M.x, T.x, D.clamp(h * 2.2)), D.lerp(M.y, T.y, D.clamp(h * 2.2)), '#fef08a', D.u * 3, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2 + h * 3;
     D.stamp('flame', T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 64 * D.z * h, 1.6, { '+': '#fff', '#': '#ef4444', '-': '#7f1d1d' }, fade, i % 2);
    }
   }
  });
 },

 gigadrain(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Giga Drain', col: '#22c55e', dur: 1450, hitAt: .46, shake: 7 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .55) {
    const q = D.clamp(p / .5), fade = 1 - D.clamp((p - .4) / .15);
    D.ring(T.x, T.y, 48 * D.z * (1 - q * .5), 24 * D.z * (1 - q * .5), '#4ade80', D.u * 1.8, fade);
   }
   if (p >= .28) {
    const q = D.clamp((p - .28) / .68), fade = Math.sin(q * Math.PI);
    for (let i = 0; i < 14; i++) {
     const iq = D.clamp(q * 1.35 - i * .04);
     D.disk(D.lerp(T.x, M.x, iq) + Math.sin(iq * 10 + i) * 14 * D.z, D.lerp(T.y, M.y, iq), 7 * D.z, i % 2 ? '#86efac' : '#22c55e', fade);
    }
    D.stamp('leaf', M.x + Math.cos(p * 12) * 32 * D.z, M.y - q * 36 * D.z, 1.1, { '+': '#dcfce7', '#': '#22c55e', '-': '#14532d' }, fade);
   }
  });
 },

 matchagotcha(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Matcha Gotcha', col: '#16a34a', dur: 1450, hitAt: .54, shake: 8 }, (D, p) => {
   const M = D.midOf(u), ts = targets.map((e) => D.midOf(e));
   if (p < .62) {
    const q = D.clamp(p / .54);
    ts.forEach((T) => {
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 34 * D.z;
     D.line(M.x, M.y, bx, by, '#22c55e', D.u * 5, .75);
     D.line(M.x, M.y, bx, by, '#bbf7d0', D.u * 2, .95);
    });
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    ts.forEach((T) => {
     D.ring(T.x, T.y + 24 * D.z, (16 + 82 * h) * D.z, (8 + 28 * h) * D.z, '#4ade80', D.u * 1.8, fade);
     D.stamp('leaf', T.x, T.y - h * 46 * D.z, 1.25, { '+': '#fef08a', '#': '#16a34a', '-': '#14532d' }, fade);
    });
    // Healing droplets returning to user
    D.ring(M.x, M.y, 40 * D.z * h, 16 * D.z * h, '#86efac', D.u * 1.4, fade);
   }
  });
 },

 expandingforce(ctx, u, targets) {
  const psy = (ctx.scene && ctx.scene.getAttribute && ctx.scene.getAttribute('data-terrain')) === 'psychic';
  return runPixelFX(ctx, { label: 'Expanding Force', col: '#d946ef', dur: 1450, hitAt: .52, shake: psy ? 12 : 8 }, (D, p) => {
   const M = D.midOf(u), ts = targets.map((e) => D.midOf(e)), env = Math.sin(p * Math.PI);
   D.tintScreen('#3b0764', (psy ? .38 : .22) * env);
   for (let w = 0; w < 4; w++) {
    const wq = D.clamp((p - w * .12) / .6);
    if (wq > 0 && wq < 1) {
     D.ring(M.x, M.y, wq * 340 * D.z, wq * 190 * D.z, w % 2 ? '#f472b6' : '#a855f7', D.u * 2.2, 1 - wq);
    }
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    ts.forEach((T) => {
     D.hex(T.x, T.y, (16 + 52 * h) * D.z, '#e879f9', D.u * 1.8, fade, h * 2);
     D.stamp('crystal', T.x, T.y - 20 * D.z * h, 1.35, { '+': '#fff', '#': '#d946ef', '-': '#701a75' }, fade);
    });
   }
  });
 },

 voltswitch(ctx, u, targets) {
  const T0 = targets[0] || u;
  fxMoveAnim(ctx, u, [
   { translate: '0 0' }, { scale: '.8 1.2', filter: 'brightness(2) drop-shadow(0 0 14px #facc15)', offset: .3 }, { scale: '1', filter: 'none' }
  ], 1050, 0);
  return runPixelFX(ctx, { label: 'Volt Switch', col: '#facc15', dur: 1220, hitAt: .46, shake: 8 }, (D, p, tick) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .56) {
    const q = D.clamp(p / .44), bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q);
    D.line(M.x, M.y, bx, by, '#facc15', D.u * 4, 1, 20 * D.z, tick);
    D.line(M.x, M.y, bx, by, '#ffffff', D.u * 1.5, 1, 20 * D.z, tick);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.ring(T.x, T.y, (16 + 76 * h) * D.z, (12 + 56 * h) * D.z, '#fde047', D.u * 1.8, fade);
    D.line(T.x, T.y, D.lerp(T.x, M.x, h), D.lerp(T.y, M.y, h), '#38bdf8', D.u * 2, fade, 14 * D.z, tick + 3);
   }
  });
 },

 detect(ctx, u, targets) {
  fxMoveAnim(ctx, u, [{ scale: '1' }, { scale: '1.08 .92', filter: 'drop-shadow(0 0 18px #fef08a)', offset: .45 }, { scale: '1', filter: 'none' }], 880, 0);
  return runPixelFX(ctx, { label: 'Detect', col: '#fef08a', dur: 1040, hitAt: .4 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.flash(M.x, M.y, 64 * D.z * env, '#fef08a', .42 * env);
   // Fast-moving circular scanner rings + crisp red-orange defensive barrier
   D.ring(M.x, M.y, (34 + 34 * Math.sin(p * Math.PI * 2)) * D.z, (22 + 18 * Math.sin(p * Math.PI * 2)) * D.z, '#fb923c', D.u * 2, env);
   D.hex(M.x, M.y, 48 * D.z, '#fef08a', D.u * 1.6, env * .85, p * 4);
   D.ring(M.x, M.y - 36 * D.z, 26 * D.z, 12 * D.z, '#fef08a', D.u * 1.8, env);
   D.disk(M.x, M.y - 36 * D.z, 8 * D.z, '#38bdf8', env);
   D.disk(M.x, M.y - 36 * D.z, 4 * D.z, '#ffffff', env);
   for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + p * 4;
    D.line(M.x + Math.cos(a) * 28 * D.z, M.y + Math.sin(a) * 18 * D.z, M.x + Math.cos(a) * 60 * D.z, M.y + Math.sin(a) * 40 * D.z, '#fef08a', D.u * 1.5, env * .85);
   }
  });
 },

 yawn(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Yawn', col: '#93c5fd', dur: 1380, hitAt: .6 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .65) {
    const q = D.clamp(p / .6), bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 58 * D.z;
    D.disk(bx, by, 18 * D.z, '#bfdbfe', .65); D.ring(bx, by, 18 * D.z, 18 * D.z, '#ffffff', D.u, .9);
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.stamp('zzz', T.x + 18 * D.z, T.y - 26 * D.z - h * 36 * D.z, 1.4, { '#': '#60a5fa' }, fade);
    D.stamp('zzz', T.x - 16 * D.z, T.y - 42 * D.z - h * 44 * D.z, 1.0, { '#': '#e0f2fe' }, fade);
   }
  });
 },

 swordsdance(ctx, u, targets) {
  fxMoveAnim(ctx, u, [{ rotate: '0deg' }, { translate: '0 -12px', scale: '1.08', offset: .5 }, { translate: '0 0', scale: '1' }], 1000, 0);
  return runPixelFX(ctx, { label: 'Swords Dance', col: '#f97316', dur: 1220, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.ring(M.x, M.y + 30 * D.z, 62 * D.z, 20 * D.z, '#fb923c', D.u * 1.5, env);
   for (let i = 0; i < 4; i++) {
    const a = p * 8 + (i * Math.PI) / 2, r = 56 * D.z * (1 - p * .35);
    D.stamp('sword', M.x + Math.cos(a) * r, M.y - 8 * D.z + Math.sin(a) * r * .48, 1.45, { '+': '#fff', '#': '#cbd5e1', '-': '#f97316' }, env);
   }
  });
 },

 bodypress(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .6}px ${(R0.top - U0.top) * .6 - 78}px`, scale: '1.16 .9', offset: .36 },
   { translate: `${(R0.left - U0.left) * .85}px ${(R0.top - U0.top) * .85 + 10}px`, scale: '1.34 .72', offset: .52 },
   { translate: '0 0', scale: '1' }
  ], 1240, 0);
  return runPixelFX(ctx, { label: 'Body Press', col: '#ef4444', dur: 1420, hitAt: .52, shake: 20, hitstop: 55 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#450a0a', .32 * Math.sin(p * Math.PI));
   if (p < .54) {
    const q = D.clamp(p / .52);
    D.speedlines(T.x, T.y, 14, '#fecaca', 32 * D.z, 130 * D.z, D.u, q * .4, Math.PI / 2);
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.flash(T.x, T.y + 18 * D.z, (36 + 118 * h) * D.z, '#ef4444', fade * .8);
    D.cracks(T.x, T.y + 32 * D.z, 128 * D.z * Math.min(1, h * 2.4), 9, '#1c1917', fade);
    D.cracks(T.x, T.y + 32 * D.z, 92 * D.z * Math.min(1, h * 2.4), 5, '#fb923c', fade * .65);
    D.starburst(T.x, T.y + 14 * D.z, 16 * D.z, (52 + 76 * h) * D.z, 10, '#fef08a', h * .4, fade * .85);
    D.ring(T.x, T.y + 28 * D.z, (26 + 148 * h) * D.z, (10 + 48 * h) * D.z, '#ef4444', D.u * 3, fade);
    D.ring(T.x, T.y + 28 * D.z, (16 + 104 * h) * D.z, (7 + 34 * h) * D.z, '#fde047', D.u * 2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('rock', T.x + Math.cos(a) * 102 * D.z * h, T.y + 20 * D.z + Math.sin(a) * 28 * D.z * h - Math.sin(h * Math.PI) * 52 * D.z, 1.35, { '+': '#fecaca', '#': '#b45309', '-': '#451a03' }, fade);
    }
   }
  });
 },

 liquidation(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .72}px ${(R0.top - U0.top) * .72}px`, scale: '1.16 .88', filter: 'drop-shadow(0 0 12px #0ea5e9)', offset: .44 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'Liquidation', col: '#0ea5e9', dur: 1220, hitAt: .46, shake: 10 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h, sq = D.clamp(h * 2.6);
    D.line(T.x - 52 * D.z, T.y - 46 * D.z, D.lerp(T.x - 52 * D.z, T.x + 54 * D.z, sq), D.lerp(T.y - 46 * D.z, T.y + 46 * D.z, sq), '#0284c7', D.u * 4.5, fade);
    D.line(T.x - 52 * D.z, T.y - 46 * D.z, D.lerp(T.x - 52 * D.z, T.x + 54 * D.z, sq), D.lerp(T.y - 46 * D.z, T.y + 46 * D.z, sq), '#e0f2fe', D.u * 1.5, fade);
    for (let i = 0; i < 10; i++) D.disk(T.x + Math.cos(i) * 72 * D.z * h, T.y + Math.sin(i) * 52 * D.z * h, 5 * D.z, '#38bdf8', fade);
   }
  });
 },

 substitute(ctx, u, targets) {
  fxMoveAnim(ctx, u, [{ translate: '0 0' }, { translate: '0 -10px', opacity: .5, offset: .45 }, { translate: '0 0', opacity: 1 }], 950, 0);
  return runPixelFX(ctx, { label: 'Substitute', col: '#86efac', dur: 1180, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.ring(M.x, M.y + 30 * D.z, 54 * D.z * (1 - p * .4), 16 * D.z, '#86efac', D.u * 1.5, env);
   const scale = 1.6 + Math.sin(p * Math.PI * 2) * .35;
   D.stamp('doll', M.x + (M.own ? 22 : -22) * D.z, M.y + 6 * D.z, scale, { '+': '#bbf7d0', '#': '#22c55e', '-': '#166534' }, env);
  });
 },

 willowisp(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Will-O-Wisp', col: '#a855f7', dur: 1420, hitAt: .6, shake: 6 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   for (let i = 0; i < 4; i++) {
    const t0 = i * .08, q = D.clamp((p - t0) / .52);
    if (q <= 0 || q >= 1) continue;
    const bx = D.lerp(M.x, T.x, q) + Math.sin(q * Math.PI * 4 + i * 1.5) * 26 * D.z, by = D.lerp(M.y, T.y, q) + Math.cos(q * Math.PI * 3 + i) * 16 * D.z;
    D.stamp('flame', bx, by, 1.3, { '+': '#e0f2fe', '#': '#60a5fa', '-': '#3b82f6' }, 1);
   }
   if (p >= .56) {
    const h = D.clamp((p - .56) / .44), fade = 1 - h;
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + h * 4;
     D.stamp('flame', T.x + Math.cos(a) * 44 * D.z, T.y + Math.sin(a) * 22 * D.z - h * 24 * D.z, 1.15, { '+': '#fff', '#': '#60a5fa', '-': '#6d28d9' }, fade);
    }
   }
  });
 },

 lowkick(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.18 .84', offset: .38 },
   { translate: '0 0', scale: '1' }
  ], 1020, 0);
  return runPixelFX(ctx, { label: 'Low Kick', col: '#f97316', dur: 1200, hitAt: .4, shake: 13, hitstop: 35 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#431407', .24 * Math.sin(p * Math.PI));
   if (p >= .32) {
    const h = D.clamp((p - .32) / .68), fade = 1 - h;
    // Sweeping anime roundhouse crescent kick trail along floor
    D.crescent(T.x, T.y + 22 * D.z, (36 + 34 * h) * D.z, 0.2, 2.2, '#ea580c', '#fef08a', D.u * 5.2, fade);
    D.stamp('kick', T.x - 24 * D.z + h * 54 * D.z, T.y + 20 * D.z, 2.2, { '+': '#fed7aa', '#': '#ea580c', '-': '#7c2d12' }, fade, T.own);
    D.flash(T.x, T.y + 18 * D.z, (26 + 76 * h) * D.z, '#fb923c', fade * .72);
    D.starburst(T.x + 8 * D.z, T.y + 18 * D.z, 10 * D.z, (34 + 54 * h) * D.z, 8, '#fef08a', h * .9, fade * .85);
    D.cracks(T.x, T.y + 32 * D.z, 84 * D.z * Math.min(1, h * 2.5), 6, '#431407', fade * .8);
    D.ring(T.x, T.y + 28 * D.z, (18 + 98 * h) * D.z, (8 + 32 * h) * D.z, '#fb923c', D.u * 2.4, fade);
   }
  });
 },

 feint(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .25}px ${(R0.top - U0.top) * .25}px`, opacity: .35, offset: .22 },
   { translate: `${(R0.left - U0.left) * .85}px ${(R0.top - U0.top) * .85}px`, scale: '1.18 .86', opacity: 1, offset: .52 },
   { translate: '0 0', scale: '1', opacity: 1 }
  ], 920, 0);
  return runPixelFX(ctx, { label: 'Feint', col: '#f8fafc', dur: 1080, hitAt: .5, shake: 8 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .2 && p < .6) D.hex(T.x, T.y, 44 * D.z, '#4ade80', D.u * 1.4, (1 - Math.abs(p - .4) * 4) * .85, 0);
   if (p >= .45) {
    const h = D.clamp((p - .45) / .55), fade = 1 - h;
    D.line(T.x - 48 * D.z, T.y - 36 * D.z, T.x + 48 * D.z, T.y + 36 * D.z, '#ffffff', D.u * 2.2, fade);
    D.line(T.x + 48 * D.z, T.y - 36 * D.z, T.x - 48 * D.z, T.y + 36 * D.z, '#cbd5e1', D.u * 2.2, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.stamp('crystal', T.x + Math.cos(a) * 58 * D.z * h, T.y + Math.sin(a) * 44 * D.z * h, 1.0, { '+': '#fff', '#': '#4ade80', '-': '#166534' }, fade);
    }
    D.stamp('bang', T.x, T.y - 26 * D.z * h, 1.35, { '#': '#f8fafc' }, fade);
   }
  });
 },

 headsmash(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(U0.left - R0.left) * .18}px ${(U0.top - R0.top) * .18}px`, scale: '.9 1.1', offset: .22 },
   { translate: `${(R0.left - U0.left) * .88}px ${(R0.top - U0.top) * .88}px`, scale: '1.3 .8', filter: 'drop-shadow(0 0 18px #f59e0b)', offset: .52 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1220, 0);
  return runPixelFX(ctx, { label: 'Head Smash', col: '#d97706', dur: 1420, hitAt: .52, shake: 14 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .56) {
    const q = D.clamp(p / .52);
    const sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q);
    D.ring(sx, sy, 38 * D.z, 24 * D.z, '#f59e0b', D.u * 2, .85);
    D.stamp('flame', sx, sy, 1.7, { '+': '#fef08a', '#': '#f97316', '-': '#b91c1c' }, .9);
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.tintScreen('#451a03', .32 * Math.sin(h * Math.PI));
    D.ring(T.x, T.y + 18 * D.z, (24 + 120 * h) * D.z, (12 + 54 * h) * D.z, '#fbbf24', D.u * 2.4, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     D.stamp('rock', T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 58 * D.z * h - Math.sin(h * Math.PI) * 32 * D.z, 1.35, { '+': '#fde68a', '#': '#a8a29e', '-': '#44403c' }, fade);
    }
    D.stamp('star4', T.x, T.y, 2.2 * (1 - h * .4), { '+': '#fff', '#': '#fbbf24' }, fade);
   }
  });
 },

 leafstorm(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Leaf Storm', col: '#22c55e', dur: 1580, hitAt: .52, shake: 16, hitstop: 46 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf);
   D.tintScreen('#052e16', .34 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    for (let i = 0; i < 18; i++) {
     const q = D.clamp(p * 1.35 - i * .025);
     const a = q * Math.PI * 5 + i * .75;
     const rx = (30 + 72 * Math.sin(q * Math.PI)) * D.z;
     const lx = D.lerp(M.x, T.x, D.clamp(p / .52)) + Math.cos(a) * rx;
     const ly = D.lerp(M.y, T.y, D.clamp(p / .52)) + Math.sin(a) * rx * .45 - q * 54 * D.z + 24 * D.z;
     const fade = 1 - Math.max(0, (p - .75) / .25);
     if (i % 4 === 0) D.hdPetal(lx, ly, 15 * D.z, a, '#fef08a', '#f472b6', '#be185d', fade);
     else D.hdLeaf(lx, ly, 18 * D.z, '#dcfce7', i % 2 ? '#22c55e' : '#84cc16', '#14532d', a, fade);
    }
    if (p >= .45) {
     const h = D.clamp((p - .45) / .55), fade = 1 - h;
     D.hdRing(T.x, T.y, (30 + 112 * h) * D.z, (16 + 56 * h) * D.z, '#4ade80', D.u * 2.8, fade);
     D.hdSonicRing(T.x, T.y + 16 * D.z, (36 + 96 * h) * D.z, (12 + 32 * h) * D.z, 0, '#86efac', '#ffffff', fade * .72);
    }
   });
  });
 },

 sleeppowder(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Sleep Powder', col: '#a78bfa', dur: 1380, hitAt: .6 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf);
   ts.forEach((T) => {
    for (let i = 0; i < 18; i++) {
     const q = D.clamp(p * 1.3 - i * .025);
     const px = D.lerp(M.x, T.x, Math.min(1, q * 1.3)) + Math.sin(q * 9 + i * 1.4) * 34 * D.z;
     const py = D.lerp(M.y - 24 * D.z, T.y + 12 * D.z, q) + Math.cos(q * 7 + i) * 14 * D.z;
     D.disk(px, py, (4 + (i % 3) * 1.5) * D.z, i % 3 === 0 ? '#67e8f9' : i % 2 ? '#c084fc' : '#e879f9', 1 - Math.max(0, (p - .75) / .25));
    }
    if (p >= .55) {
     const h = D.clamp((p - .55) / .45), fade = 1 - h;
     D.stamp('zzz', T.x + 22 * D.z, T.y - 28 * D.z - h * 26 * D.z, 1.25, { '#': '#e9d5ff' }, fade);
     D.stamp('zzz', T.x - 16 * D.z, T.y - 16 * D.z - h * 20 * D.z, .95, { '#': '#67e8f9' }, fade * .85);
    }
   });
  });
 },

 focusblast(ctx, u, targets) {
  fxMoveAnim(ctx, u, [{ scale: '1' }, { scale: '1.14 .88', filter: 'drop-shadow(0 0 14px #f97316)', offset: .3 }, { scale: '1', filter: 'none' }], 1150, 0);
  return runPixelFX(ctx, { label: 'Focus Blast', col: '#f97316', dur: 1480, hitAt: .62, shake: 13 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .34) {
    const q = p / .34;
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + q * 4;
     D.disk(M.x + Math.cos(a) * 44 * D.z * (1 - q), M.y + Math.sin(a) * 44 * D.z * (1 - q), 5 * D.z, '#fdba74', .9);
    }
    D.disk(M.x, M.y, 26 * D.z * q, '#ea580c', .9); D.disk(M.x, M.y, 15 * D.z * q, '#fef08a', 1);
   } else if (p < .65) {
    const q = D.clamp((p - .34) / .3);
    const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q);
    D.ring(bx, by, 32 * D.z, 22 * D.z, '#fbbf24', D.u * 1.8, .9);
    D.disk(bx, by, 24 * D.z, '#ea580c', .95);
    D.disk(bx, by, 14 * D.z, '#fef08a', 1);
   }
   if (p >= .6) {
    const h = D.clamp((p - .6) / .4), fade = 1 - h;
    D.tintScreen('#431407', .3 * Math.sin(h * Math.PI));
    D.disk(T.x, T.y, (18 + 68 * h) * D.z, '#ea580c', fade * .75);
    D.ring(T.x, T.y, (20 + 108 * h) * D.z, (14 + 78 * h) * D.z, '#fde047', D.u * 2.2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('star4', T.x + Math.cos(a) * 76 * D.z * h, T.y + Math.sin(a) * 58 * D.z * h, 1.3, { '+': '#fff', '#': '#fb923c' }, fade);
    }
   }
  });
 },

 strugglebug(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Struggle Bug', col: '#84cc16', dur: 1320, hitAt: .55, shake: 6 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf);
   ts.forEach((T) => {
    for (let i = 0; i < 6; i++) {
     const a = p * 9 + (i / 6) * Math.PI * 2;
     const q = D.clamp(p * 1.4);
     const bx = D.lerp(M.x, T.x, q) + Math.cos(a) * 40 * D.z;
     const by = D.lerp(M.y, T.y, q) + Math.sin(a * 1.4) * 24 * D.z;
     D.stamp('bug', bx, by, 1.2, { '+': '#ecfccb', '#': '#84cc16', '-': '#3f6212' }, 1 - Math.max(0, (p - .8) / .2));
    }
    if (p >= .48) {
     const h = D.clamp((p - .48) / .52), fade = 1 - h;
     D.ring(T.x, T.y, (18 + 64 * h) * D.z, (12 + 44 * h) * D.z, '#a3e635', D.u * 1.5, fade);
    }
   });
  });
 },

 perishsong(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Perish Song', col: '#a855f7', dur: 1620, hitAt: .58 }, (D, p) => {
   const ts = list.map(D.midOf);
   D.tintScreen('#1e1b4b', .34 * Math.sin(p * Math.PI));
   ts.forEach((T, idx) => {
    const ph = D.clamp(p * 1.15 - idx * .06), fade = 1 - Math.max(0, (ph - .72) / .28);
    D.ring(T.x, T.y, (18 + 74 * Math.sin(ph * Math.PI)) * D.z, (10 + 38 * Math.sin(ph * Math.PI)) * D.z, '#c084fc', D.u * 1.8, fade);
    for (let i = 0; i < 4; i++) {
     const a = ph * 5 + (i / 4) * Math.PI * 2;
     D.stamp(i % 2 ? 'note1' : 'note2', T.x + Math.cos(a) * 48 * D.z, T.y - 16 * D.z + Math.sin(a) * 24 * D.z, 1.3, { '+': '#fbcfe8', '#': '#a855f7' }, fade);
    }
    if (ph >= .45) D.stamp('skull', T.x, T.y - 34 * D.z * ((ph - .45) / .55), 1.35, { '+': '#f8fafc', '#': '#a855f7', '-': '#4c1d95' }, (1 - (ph - .45) / .55) * .9);
   });
  });
 },

 stoneedge(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Stone Edge', col: '#a8a29e', dur: 1400, hitAt: .46, shake: 16, hitstop: 46 }, (D, p) => {
   const T = D.midOf(targets[0] || u);
   D.tintScreen('#292524', .28 * Math.sin(p * Math.PI));
   const pts = [-42, -21, 0, 21, 42];
   const rise = D.clamp(p / .44), fade = p < .7 ? 1 : D.clamp((1 - p) / .3);
   pts.forEach((dx, i) => {
    const h = (52 + (2 - Math.abs(i - 2)) * 22) * D.z * Math.sin(Math.min(1, rise * 1.25 - i * .06) * Math.PI * .5);
    if (h <= 0) return;
    const x = T.x + dx * D.z, yBase = T.y + 34 * D.z;
    D.hdSpike(x, yBase, x, yBase - h, 14 * D.z, '#fef3c7', '#a8a29e', '#44403c', fade);
    D.hdGemRock(x, yBase - h * .95, 11 * D.z, '#fef08a', '#d6d3d1', '#57534e', i * .6, fade);
   });
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), f = 1 - h;
    D.flash(T.x, T.y, (32 + 104 * h) * D.z, '#fef08a', f * .82);
    D.hdRing(T.x, T.y, (20 + 112 * h) * D.z, (12 + 64 * h) * D.z, '#fef08a', D.u * 2.8, f);
    D.hdStar(T.x, T.y - 12 * D.z, 26 * D.z, 9 * D.z, 4, '#ffffff', '#fde047', f, p * 4);
   }
  });
 },

 icepunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.22 .84', filter: 'drop-shadow(0 0 18px #38bdf8)', offset: .42 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'Ice Punch', col: '#38bdf8', dur: 1280, hitAt: .42, shake: 14, hitstop: 40 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#082f49', .34 * Math.sin(p * Math.PI));
   if (p < .44) {
    const q = D.clamp(p / .4);
    D.speedlines(M.x, M.y, 12, '#bae6fd', 18 * D.z, 84 * D.z, D.u, q * .45, p * 4);
    D.vortex(D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), 32 * D.z, 22 * D.z, 2, '#7dd3fc', D.u * 2, q * .9, p * 9);
   }
   if (p >= .36) {
    const h = D.clamp((p - .36) / .64), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 96 * h) * D.z, '#38bdf8', fade * .85);
    D.crescent(T.x, T.y, (32 + 30 * h) * D.z, -0.5, 1.8, '#0284c7', '#e0f2fe', D.u * 4.5, fade);
    D.starburst(T.x, T.y, 14 * D.z, (46 + 68 * h) * D.z, 6, '#e0f2fe', h * .8, fade * .85);
    D.stamp('fist', T.x, T.y, 2.55, { '+': '#ffffff', '#': '#38bdf8', '-': '#0369a1' }, fade, T.own);
    D.speedlines(T.x, T.y, 16, '#e0f2fe', 24 * D.z, (74 + 125 * h) * D.z, D.u * 1.1, fade * .72, .2);
    D.ring(T.x, T.y, (18 + 104 * h) * D.z, (12 + 72 * h) * D.z, '#bae6fd', D.u * 2.4, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp(i % 2 ? 'crystal' : 'flake', T.x + Math.cos(a) * 82 * D.z * h, T.y + Math.sin(a) * 58 * D.z * h, 1.35, { '+': '#fff', '#': '#7dd3fc', '-': '#0284c7' }, fade);
    }
   }
  });
 },

 phantomforce(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { opacity: 1, translate: '0 0' },
   { opacity: 0, scale: '.7', translate: '0 10px', offset: .22 },
   { opacity: 0, translate: `${(R0.left - U0.left) * .8}px ${(R0.top - U0.top) * .8}px`, offset: .5 },
   { opacity: 1, scale: '1.22 .84', filter: 'drop-shadow(0 0 16px #a855f7)', translate: `${(R0.left - U0.left) * .72}px ${(R0.top - U0.top) * .72}px`, offset: .64 },
   { opacity: 1, scale: '1', filter: 'none', translate: '0 0' }
  ], 1280, 0);
  return runPixelFX(ctx, { label: 'Phantom Force', col: '#7c3aed', dur: 1400, hitAt: .6, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .35) {
    const q = D.clamp(p / .35);
    D.disk(M.x, M.y + 18 * D.z, 44 * D.z * (1 - q * .5), '#1e1b4b', (1 - q) * .85);
    D.ring(M.x, M.y + 18 * D.z, 54 * D.z * (1 - q), 22 * D.z * (1 - q), '#a855f7', D.u * 1.6, 1 - q);
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.tintScreen('#1e1038', .32 * Math.sin(h * Math.PI));
    D.disk(T.x, T.y, 46 * D.z * (1 - h * .3), '#1e1b4b', fade * .75);
    D.line(T.x - 52 * D.z, T.y - 42 * D.z, T.x + 52 * D.z, T.y + 42 * D.z, '#c084fc', D.u * 2.4, fade);
    D.stamp('spirit', T.x, T.y - 24 * D.z * h, 1.8, { '+': '#f5d0fe', '#': '#7c3aed', '-': '#1e1b4b' }, fade);
   }
  });
 },

 bitterblade(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.22 .84', filter: 'drop-shadow(0 0 22px #e11d48)', offset: .4 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1180, 0);
  return runPixelFX(ctx, { label: 'Bitter Blade', col: '#e11d48', dur: 1520, hitAt: .42, shake: 15, hitstop: 42 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#4c0519', .36 * Math.sin(p * Math.PI));
   if (p < .34) {
    const q = p / .34;
    D.flash(M.x, M.y, 42 * D.z * q, '#e11d48', .7 * q);
    D.stamp('sword', M.x + (M.own ? 18 : -18) * D.z, M.y - 10 * D.z, 1.4 + q * .8, { '+': '#fecdd3', '#': '#e11d48', '-': '#4c0519' }, q);
   }
   if (p >= .32 && p < .78) {
    const h = D.clamp((p - .32) / .46), fade = 1 - h;
    // Sweeping blazing crimson sword crescent slash leaving embers in the air
    D.crescent(T.x, T.y, (46 + 26 * h) * D.z, -0.55, 2.2, '#e11d48', '#fef08a', D.u * 6.5, fade);
    D.flash(T.x, T.y, (32 + 86 * h) * D.z, '#e11d48', fade * .84);
    D.starburst(T.x, T.y, 12 * D.z, (46 + 62 * h) * D.z, 8, '#fecdd3', h * .5, fade * .8);
    D.stamp('sword', T.x + (h - .5) * 44 * D.z, T.y - 10 * D.z, 2.5, { '+': '#fecdd3', '#': '#be123c', '-': '#4c0519' }, fade);
   }
   if (p >= .5) {
    // Distinct crimson-orange vitality particles drifting back to heal the user
    const q = D.clamp((p - .5) / .5);
    for (let i = 0; i < 10; i++) {
     const iq = D.clamp(q * 1.45 - i * .06);
     if (iq <= 0 || iq >= 1) continue;
     D.stamp('flame', D.lerp(T.x, M.x, iq) + Math.sin(iq * 8 + i) * 18 * D.z, D.lerp(T.y, M.y, iq) - Math.sin(iq * Math.PI) * 34 * D.z, 1.15, { '+': '#fef08a', '#': '#e11d48', '-': '#581c87' }, 1);
    }
    if (q > .6) D.flash(M.x, M.y, 50 * D.z * Math.sin(((q - .6) / .4) * Math.PI), '#fda4af', .72);
   }
  });
 },

 shadowsneak(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Shadow Sneak', col: '#6d28d9', dur: 1050, hitAt: .55, shake: 8 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   const q = D.clamp(p / .55), sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y + 26 * D.z, T.y + 24 * D.z, q);
   const fade = p < .65 ? 1 : D.clamp((1 - p) / .35);
   D.line(M.x, M.y + 26 * D.z, sx, sy, '#1e1038', D.u * 5, fade * .9);
   D.line(M.x, M.y + 26 * D.z, sx, sy, '#7c3aed', D.u * 1.8, fade * .8);
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), f = 1 - h;
    D.stamp('spirit', T.x, T.y - 16 * D.z * h, 1.9, { '+': '#ddd6fe', '#': '#5b21b6', '-': '#0f0720' }, f);
    D.ring(T.x, T.y, (16 + 70 * h) * D.z, (10 + 46 * h) * D.z, '#a855f7', D.u * 1.8, f);
   }
  });
 },

 dualwingbeat(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .7}px ${(R0.top - U0.top) * .7}px`, scale: '1.18 .86', offset: .32 },
   { translate: `${(R0.left - U0.left) * .46}px ${(R0.top - U0.top) * .46}px`, scale: '.96 1.06', offset: .5 },
   { translate: `${(R0.left - U0.left) * .74}px ${(R0.top - U0.top) * .74}px`, scale: '1.22 .82', offset: .68 },
   { translate: '0 0', scale: '1' }
  ], 1240, 0);
  return runPixelFX(ctx, { label: 'Dual Wingbeat', col: '#7dd3fc', dur: 1400, hitAt: .34, shake: 14, hitstop: 36 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .24 && p < .62) {
    const h = (p - .24) / .38, fade = 1 - h;
    D.hdWingGust(T.x, T.y, (42 + 34 * h) * D.z, -0.55, '#38bdf8', '#ffffff', fade);
    D.flash(T.x, T.y, (28 + 76 * h) * D.z, '#bae6fd', fade * .76);
    for (let i = 0; i < 6; i++) D.hdFeather(T.x + (i - 2.5) * 22 * D.z, T.y - 32 * D.z * h + Math.sin(i * 2) * 14 * D.z, 15 * D.z, -.4 + h * 2.4, '#ffffff', '#7dd3fc', '#0284c7', fade);
   }
   if (p >= .56) {
    const h = D.clamp((p - .56) / .44), fade = 1 - h;
    D.hdWingGust(T.x, T.y, (46 + 40 * h) * D.z, Math.PI + 0.55, '#0284c7', '#e0f2fe', fade);
    D.flash(T.x, T.y, (34 + 98 * h) * D.z, '#38bdf8', fade * .86);
    D.starburst(T.x, T.y, 12, (30 + 82 * h) * D.z, (12 + 32 * h) * D.z, '#e0f2fe', fade * .8, h * 1.4);
    for (let i = 0; i < 8; i++) D.hdFeather(T.x + (i - 3.5) * 22 * D.z, T.y + 26 * D.z * h - Math.sin(h * Math.PI) * 18 * D.z, 16 * D.z, .5 - h * 2.8, '#ffffff', '#38bdf8', '#0369a1', fade);
   }
  });
 },

 psychicfangs(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .74}px ${(R0.top - U0.top) * .74}px`, scale: '1.2 .86', filter: 'drop-shadow(0 0 18px #e879f9)', offset: .4 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'Psychic Fangs', col: '#e879f9', dur: 1280, hitAt: .44, shake: 14, hitstop: 42 }, (D, p) => {
   const T = D.midOf(T0), g = D.g;
   D.tintScreen('#4a044e', .38 * Math.sin(p * Math.PI));
   if (p >= .24) {
    const h = D.clamp((p - .24) / .76), snap = Math.min(1, h * 3.1), fade = 1 - Math.max(0, (h - .48) / .52);
    const gap = (1 - snap * snap) * 46 * D.z;
    if (g && g.beginPath) {
     // Curved glowing anime jaw of 5 razor energy fangs snapping shut top & bottom
     g.save(); g.globalAlpha = fade;
     [-1, 1].forEach((dir) => {
      const yBase = T.y + dir * (16 * D.z + gap);
      for (let i = -2; i <= 2; i++) {
       const fx = T.x + i * 22 * D.z;
       const fh = (i === 0 ? 44 : Math.abs(i) === 1 ? 38 : 26) * D.z;
       g.fillStyle = '#a21caf';
       g.beginPath(); g.moveTo(fx - 10 * D.z, yBase); g.lineTo(fx, yBase - dir * fh); g.lineTo(fx + 10 * D.z, yBase); g.closePath(); g.fill();
       g.fillStyle = '#fdf4ff';
       g.beginPath(); g.moveTo(fx - 5 * D.z, yBase); g.lineTo(fx, yBase - dir * (fh * .82)); g.lineTo(fx + 5 * D.z, yBase); g.closePath(); g.fill();
      }
     });
     g.restore();
    }
    if (h >= .3) {
     const ih = D.clamp((h - .3) / .7), ifd = 1 - ih;
     D.flash(T.x, T.y, (30 + 92 * ih) * D.z, '#e879f9', ifd * .82);
     D.starburst(T.x, T.y, 12 * D.z, (46 + 64 * ih) * D.z, 10, '#fdf4ff', ih * .6, ifd * .8);
     D.speedlines(T.x, T.y, 18, '#f0abfc', 26 * D.z, (78 + 132 * ih) * D.z, D.u * 1.1, ifd * .7, .3);
     D.ring(T.x, T.y, (20 + 104 * ih) * D.z, (12 + 64 * ih) * D.z, '#f0abfc', D.u * 2.4, ifd);
    }
   }
  });
 },

 clangingscales(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Clanging Scales', col: '#eab308', dur: 1620, hitAt: .52, shake: 16, hitstop: 46 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .36 * env);
   if (p < .34) {
    const q = p / .34;
    D.vortex(M.x, M.y, 58 * D.z, 34 * D.z, 2.5, '#facc15', D.u * 2.2, q, p * 11);
   }
   ts.forEach((T) => {
    for (let i = 0; i < 10; i++) {
     const q = D.clamp(p * 1.45 - i * .05), a = (i / 10) * Math.PI * 2 + p * 6;
     const sx = D.lerp(M.x, T.x, q) + Math.cos(a) * (62 * (1 - q * .5)) * D.z;
     const sy = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 52 * D.z + Math.sin(a) * 24 * D.z;
     D.stamp('crystal', sx, sy, 1.35, { '+': '#fef9c3', '#': i % 3 === 0 ? '#facc15' : i % 2 ? '#38bdf8' : '#a855f7', '-': '#4338ca' }, 1 - Math.max(0, (p - .78) / .22));
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54), fade = 1 - h;
     D.flash(T.x, T.y, (36 + 114 * h) * D.z, '#facc15', fade * .84);
     D.starburst(T.x, T.y, 16 * D.z, (52 + 78 * h) * D.z, 12, '#e0f2fe', h * 1.1, fade * .82);
     D.ring(T.x, T.y, (22 + 122 * h) * D.z, (14 + 74 * h) * D.z, '#fde047', D.u * 2.8, fade);
    }
   });
  });
 },

 aurasphere(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Aura Sphere', col: '#38bdf8', dur: 1460, hitAt: .54, shake: 15, hitstop: 42 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), g = D.g;
   D.tintScreen('#0c4a6e', .34 * Math.sin(p * Math.PI));
   if (p < .32) {
    const q = p / .32;
    D.speedlines(M.x, M.y, 14, '#7dd3fc', 20 * D.z, 92 * D.z * (1 - q * .35), D.u, q * .55, p * 4);
    D.flash(M.x, M.y, 44 * D.z * q, '#38bdf8', .85);
    D.ring(M.x, M.y, (32 * q + 8) * D.z, (12 * q + 4) * D.z, '#e0f2fe', D.u * 1.8, q);
   } else if (p < .6) {
    const q = D.clamp((p - .32) / .24);
    const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q);
    // Trailing aura spark wisps behind the traveling sphere
    for (let i = 1; i <= 4; i++) {
     const bq = Math.max(0, q - i * .08);
     D.disk(D.lerp(M.x, T.x, bq), D.lerp(M.y, T.y, bq), (14 - i * 2.5) * D.z, '#7dd3fc', .55 - i * .1);
    }
    D.ring(bx, by, 34 * D.z, 18 * D.z, '#bae6fd', D.u * 2, .9);
    D.ring(bx, by, 18 * D.z, 34 * D.z, '#38bdf8', D.u * 1.8, .9);
    if (g && g.createRadialGradient) {
     const gr = g.createRadialGradient(bx, by, 2 * D.z, bx, by, 26 * D.z);
     gr.addColorStop(0, '#ffffff'); gr.addColorStop(.45, '#7dd3fc'); gr.addColorStop(.8, '#2563eb'); gr.addColorStop(1, 'rgba(37,99,235,0)');
     g.save(); g.fillStyle = gr; g.beginPath(); g.arc(bx, by, 26 * D.z, 0, Math.PI * 2); g.fill(); g.restore();
    }
   }
   if (p >= .52) {
    const h = D.clamp((p - .52) / .48), fade = 1 - h;
    D.flash(T.x, T.y, (34 + 114 * h) * D.z, '#38bdf8', fade * .88);
    D.starburst(T.x, T.y, 14 * D.z, (48 + 72 * h) * D.z, 10, '#e0f2fe', h * .9, fade * .85);
    D.ring(T.x, T.y, (18 + 118 * h) * D.z, (12 + 78 * h) * D.z, '#60a5fa', D.u * 2.6, fade);
    D.ring(T.x, T.y, (12 + 80 * h) * D.z, (8 + 54 * h) * D.z, '#ffffff', D.u * 1.8, fade);
   }
  });
 },

 clangoroussoul(ctx, u, targets) {
  fxMoveAnim(ctx, u, [{ scale: '1' }, { scale: '1.2 .88', filter: 'drop-shadow(0 0 24px #f59e0b) brightness(1.25)', offset: .5 }, { scale: '1', filter: 'none' }], 1380, 0);
  return runPixelFX(ctx, { label: 'Clangorous Soul', col: '#f59e0b', dur: 1520, hitAt: .52 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#451a03', .32 * env);
   D.flash(M.x, M.y, 76 * D.z * env, '#f59e0b', .52 * env);
   D.pillar(M.x, M.y + 32 * D.z, 40 * D.z * env, 200 * D.z * Math.min(1, p * 2.2), '#a855f7', '#fef08a', .38 * env);
   for (let k = 0; k < 3; k++) {
    const r = ((p * 2 + k * .33) % 1) * 108 * D.z;
    D.ring(M.x, M.y + 10 * D.z, r, r * .46, k === 0 ? '#a855f7' : k === 1 ? '#38bdf8' : '#f43f5e', D.u * 2.4, (1 - (r / (108 * D.z))) * env);
   }
   for (let i = 0; i < 8; i++) {
    const a = p * 5.5 + (i / 8) * Math.PI * 2;
    D.stamp(i % 2 ? 'note2' : 'star4', M.x + Math.cos(a) * 58 * D.z, M.y - p * 54 * D.z + Math.sin(a) * 22 * D.z, 1.35, { '+': '#fff', '#': i % 2 ? '#facc15' : '#38bdf8' }, env);
   }
  });
 },

 shellsmash(ctx, u, targets) {
  fxMoveAnim(ctx, u, [{ scale: '1' }, { scale: '.9 .9', rotate: '-8deg', offset: .28 }, { scale: '1.22 .84', filter: 'drop-shadow(0 0 16px #ef4444)', offset: .55 }, { scale: '1', rotate: '0deg', filter: 'none' }], 1220, 0);
  return runPixelFX(ctx, { label: 'Shell Smash', col: '#f43f5e', dur: 1360, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u);
   if (p < .46) {
    const q = p / .46;
    D.stamp('shell', M.x, M.y, 2.2, { '+': '#fff', '#': '#f87171', '-': '#7f1d1d' }, .9);
    D.line(M.x - 20 * D.z * q, M.y - 24 * D.z * q, M.x + 20 * D.z * q, M.y + 24 * D.z * q, '#fef08a', D.u * 1.5, q);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.stamp('shell', M.x + Math.cos(a) * 76 * D.z * h, M.y + Math.sin(a) * 54 * D.z * h, 1.15, { '+': '#fff', '#': '#fb7185', '-': '#9f1239' }, fade);
    }
    D.ring(M.x, M.y, (18 + 86 * h) * D.z, (12 + 54 * h) * D.z, '#ef4444', D.u * 2, fade);
    D.stamp('flame', M.x, M.y - 42 * D.z * h, 1.7, { '+': '#fef08a', '#': '#ef4444', '-': '#b91c1c' }, fade);
   }
  });
 },

 waterspout(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Water Spout', col: '#0284c7', dur: 1520, hitAt: .56, shake: 12 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf);
   if (p < .5) {
    const q = Math.sin((p / .5) * Math.PI);
    D.line(M.x, M.y + 18 * D.z, M.x, M.y - 160 * D.z * q, '#0ea5e9', D.u * 7, .85);
    D.line(M.x, M.y + 18 * D.z, M.x, M.y - 150 * D.z * q, '#e0f2fe', D.u * 3, .95);
   }
   ts.forEach((T) => {
    for (let i = 0; i < 8; i++) {
     const q = D.clamp((p - .22) / .65 - i * .04);
     if (q <= 0 || q >= 1) continue;
     const dx = ((i % 4) - 1.5) * 20 * D.z;
     D.disk(T.x + dx, D.lerp(-20, T.y + 16 * D.z, q), 9 * D.z, i % 2 ? '#38bdf8' : '#0284c7', 1);
    }
    if (p >= .5) {
     const h = D.clamp((p - .5) / .5), fade = 1 - h;
     D.ring(T.x, T.y + 22 * D.z, (20 + 96 * h) * D.z, (10 + 42 * h) * D.z, '#7dd3fc', D.u * 2, fade);
    }
   });
  });
 },

 playrough(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.15 .88', offset: .32 },
   { translate: `${(R0.left - U0.left) * .76 + 16}px ${(R0.top - U0.top) * .76 - 12}px`, rotate: '12deg', offset: .52 },
   { translate: `${(R0.left - U0.left) * .76 - 14}px ${(R0.top - U0.top) * .76 + 8}px`, rotate: '-10deg', offset: .7 },
   { translate: '0 0', scale: '1', rotate: '0deg' }
  ], 1220, 0);
  return runPixelFX(ctx, { label: 'Play Rough', col: '#f472b6', dur: 1360, hitAt: .55, shake: 10 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), env = Math.sin(h * Math.PI);
    for (let i = 0; i < 6; i++) {
     const a = h * 11 + i * 1.1;
     D.disk(T.x + Math.cos(a) * 32 * D.z, T.y + Math.sin(a * 1.3) * 24 * D.z, 18 * D.z, i % 2 ? '#e2e8f0' : '#cbd5e1', env * .65);
    }
    for (let j = 0; j < 4; j++) {
     const a = h * 8 + (j / 4) * Math.PI * 2;
     D.stamp(j % 2 ? 'heart' : 'star4', T.x + Math.cos(a) * 44 * D.z, T.y + Math.sin(a) * 34 * D.z, 1.3, { '+': '#fff', '#': '#f472b6' }, env);
    }
    D.stamp('bang', T.x + Math.sin(h * 16) * 22 * D.z, T.y - 20 * D.z, 1.4, { '#': '#fde047' }, env);
   }
  });
 },

 thunderclap(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Thunderclap', col: '#facc15', dur: 1260, hitAt: .46, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .38) {
    const q = p / .38;
    D.ring(M.x, M.y, 44 * D.z * (1 - q * .4), 18 * D.z * (1 - q * .4), '#fde047', D.u * 1.8, q);
   }
   if (p >= .34) {
    const h = D.clamp((p - .34) / .66), fade = 1 - h;
    D.tintScreen('#422006', .28 * Math.sin(h * Math.PI));
    D.line(T.x, 0, T.x, T.y, '#fef08a', D.u * 3.8, fade, 14 * D.z, 7);
    D.stamp('bolt', T.x, T.y - 16 * D.z, 2.2, { '+': '#fff', '#': '#facc15' }, fade);
    D.ring(T.x, T.y, (20 + 92 * h) * D.z, (12 + 56 * h) * D.z, '#facc15', D.u * 2.2, fade);
   }
  });
 },

 tachyoncutter(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Tachyon Cutter', col: '#38bdf8', dur: 1280, hitAt: .38, shake: 9 }, (D, p) => {
   const T = D.midOf(targets[0] || u);
   if (p >= .2 && p < .6) {
    const h = (p - .2) / .4, fade = 1 - h;
    D.line(T.x - 64 * D.z, T.y - 46 * D.z, T.x + 64 * D.z, T.y + 46 * D.z, '#38bdf8', D.u * 3, fade);
    D.line(T.x - 64 * D.z, T.y - 46 * D.z, T.x + 64 * D.z, T.y + 46 * D.z, '#ffffff', D.u * 1.2, fade);
   }
   if (p >= .56) {
    const h = D.clamp((p - .56) / .44), fade = 1 - h;
    D.line(T.x + 64 * D.z, T.y - 46 * D.z, T.x - 64 * D.z, T.y + 46 * D.z, '#818cf8', D.u * 3, fade);
    D.line(T.x + 64 * D.z, T.y - 46 * D.z, T.x - 64 * D.z, T.y + 46 * D.z, '#ffffff', D.u * 1.2, fade);
    D.ring(T.x, T.y, (18 + 78 * h) * D.z, (12 + 52 * h) * D.z, '#7dd3fc', D.u * 1.8, fade);
   }
  });
 },

 bloodmoon(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Blood Moon', col: '#dc2626', dur: 1740, hitAt: .56, shake: 22, hitstop: 60 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf), env = Math.sin(p * Math.PI), g = D.g;
   D.tintScreen('#2b0404', .58 * env);
   // Gigantic crimson full moon rising behind the attacker
   const mr = 58 * D.z * Math.min(1, p * 2.8);
   const mx = M.x, my = M.y - 76 * D.z;
   if (g && g.createRadialGradient && mr > 2) {
    g.save();
    const halo = g.createRadialGradient(mx, my, mr * .6, mx, my, mr * 2.1);
    halo.addColorStop(0, 'rgba(239,68,68,.75)'); halo.addColorStop(.5, 'rgba(127,29,29,.35)'); halo.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = env; g.fillStyle = halo; g.beginPath(); g.arc(mx, my, mr * 2.1, 0, Math.PI * 2); g.fill();
    const body = g.createRadialGradient(mx - mr * .25, my - mr * .25, mr * .1, mx, my, mr);
    body.addColorStop(0, '#fecaca'); body.addColorStop(.45, '#dc2626'); body.addColorStop(.85, '#7f1d1d'); body.addColorStop(1, '#450a0a');
    g.fillStyle = body; g.beginPath(); g.arc(mx, my, mr, 0, Math.PI * 2); g.fill();
    g.restore();
   }
   if (p < .38) {
    const q = p / .38;
    D.vortex(M.x, M.y - 24 * D.z, 54 * D.z * (1 - q * .5), 34 * D.z * (1 - q * .5), 2.5, '#ef4444', D.u * 2.2, q, p * 9);
    D.flash(M.x, M.y - 24 * D.z, 46 * D.z * q, '#dc2626', .9);
   }
   ts.forEach((T) => {
    if (p >= .36 && p < .9) {
     const q = D.clamp((p - .36) / .2), fade = 1 - Math.max(0, (p - .7) / .2);
     D.beam(M.x, M.y - 24 * D.z, D.lerp(M.x, T.x, q), D.lerp(M.y - 24 * D.z, T.y, q), 26 * D.z, '#7f1d1d', '#dc2626', '#fecaca', p * 2, fade);
    }
    if (p >= .52) {
     const h = D.clamp((p - .52) / .48), f = 1 - h;
     D.flash(T.x, T.y, (42 + 148 * h) * D.z, '#dc2626', f * .9);
     D.starburst(T.x, T.y, 18 * D.z, (60 + 92 * h) * D.z, 12, '#fecaca', h * .9, f * .85);
     D.speedlines(T.x, T.y, 24, '#fca5a5', 34 * D.z, (88 + 185 * h) * D.z, D.u * 1.3, f * .78, .2);
     D.ring(T.x, T.y, (22 + 138 * h) * D.z, (14 + 86 * h) * D.z, '#f87171', D.u * 3, f);
    }
   });
  });
 },

 surgingstrikes(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .72}px ${(R0.top - U0.top) * .72}px`, scale: '1.16 .88', offset: .24 },
   { translate: `${(R0.left - U0.left) * .5}px ${(R0.top - U0.top) * .5}px`, offset: .42 },
   { translate: `${(R0.left - U0.left) * .74}px ${(R0.top - U0.top) * .74}px`, scale: '1.18 .86', offset: .58 },
   { translate: `${(R0.left - U0.left) * .55}px ${(R0.top - U0.top) * .55}px`, offset: .72 },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.22 .84', offset: .86 },
   { translate: '0 0', scale: '1' }
  ], 1320, 0);
  return runPixelFX(ctx, { label: 'Surging Strikes', col: '#0ea5e9', dur: 1420, hitAt: .25, shake: 10 }, (D, p) => {
   const T = D.midOf(T0);
   [.22, .52, .78].forEach((t0, idx) => {
    if (p < t0 || p > t0 + .28) return;
    const h = (p - t0) / .28, f = 1 - h;
    D.ring(T.x, T.y, (18 + 78 * h) * D.z, (10 + 44 * h) * D.z, idx === 2 ? '#fef08a' : '#38bdf8', D.u * 2.2, f);
    D.stamp('fist', T.x + (idx - 1) * 16 * D.z, T.y, 2.0, { '+': '#e0f2fe', '#': '#0284c7' }, f, T.own);
   });
  });
 },

 wickedblow(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .78}px ${(R0.top - U0.top) * .78}px`, scale: '1.26 .8', filter: 'brightness(.6) drop-shadow(0 0 26px #dc2626)', offset: .45 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1180, 0);
  return runPixelFX(ctx, { label: 'Wicked Blow', col: '#7f1d1d', dur: 1420, hitAt: .46, shake: 22, hitstop: 60 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#09040a', .56 * Math.sin(p * Math.PI));
   if (p >= .38) {
    const h = D.clamp((p - .38) / .62), fade = 1 - h;
    D.hdOrb(T.x, T.y, (30 + 44 * h) * D.z, '#dc2626', '#18181b', '#000000', fade * .86);
    D.flash(T.x, T.y, (42 + 132 * h) * D.z, '#ef4444', fade * .9);
    D.starburst(T.x, T.y, 12, (28 + 118 * h) * D.z, (12 + 44 * h) * D.z, '#fecaca', fade * .86, h * 1.5);
    D.hdRing(T.x, T.y, (20 + 138 * h) * D.z, (14 + 84 * h) * D.z, '#ef4444', D.u * 3.4, fade);
    D.hdSpike(T.x - 86 * D.z, T.y, T.x + 86 * D.z, T.y, 9 * D.z, '#fecaca', '#dc2626', '#09040a', fade);
    D.speedlines(T.x, T.y, 16, '#fca5a5', 18 * D.z, (52 + 112 * h) * D.z, D.u * 1.8, fade, 0);
    D.stamp('fist', T.x, T.y, 2.9, { '+': '#fecaca', '#': '#991b1b', '-': '#09040a' }, fade, T.own);
   }
  });
 },

 astralbarrage(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Astral Barrage', col: '#6366f1', dur: 1680, hitAt: .56, shake: 18, hitstop: 52 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf), env = Math.sin(p * Math.PI);
   D.tintScreen('#0a0624', .56 * env);
   if (p < .34) {
    const q = p / .34;
    D.vortex(M.x, M.y, 72 * D.z * (1 - q * .35), 42 * D.z * (1 - q * .35), 2.8, '#818cf8', D.u * 2.4, q, p * 9);
    D.flash(M.x, M.y, 48 * D.z * q, '#6366f1', .82);
   }
   ts.forEach((T, ti) => {
    // 8 supernatural spectral spheres sweeping in intersecting curved arcs
    for (let i = 0; i < 8; i++) {
     const q = D.clamp((p - i * .045) / .52);
     if (q <= 0 || q >= 1) continue;
     const sx = D.lerp(M.x, T.x, q) + Math.sin(q * Math.PI * 2.6 + i + ti) * 44 * D.z;
     const sy = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * (62 + (i % 3) * 18) * D.z;
     D.disk(sx, sy, 14 * D.z, '#312e81', .6);
     D.stamp('spirit', sx, sy, 1.45, { '+': '#e0e7ff', '#': i % 2 ? '#818cf8' : '#a855f7', '-': '#1e1b4b' }, 1);
    }
    if (p >= .5) {
     const h = D.clamp((p - .5) / .5), fade = 1 - h;
     D.flash(T.x, T.y, (36 + 114 * h) * D.z, '#818cf8', fade * .88);
     D.starburst(T.x, T.y, 16 * D.z, (52 + 78 * h) * D.z, 12, '#e0e7ff', h * 1.1, fade * .84);
     D.ring(T.x, T.y, (20 + 124 * h) * D.z, (12 + 74 * h) * D.z, '#a5b4fc', D.u * 2.8, fade);
     D.ring(T.x, T.y, (14 + 86 * h) * D.z, (9 + 52 * h) * D.z, '#c084fc', D.u * 1.8, fade);
    }
   });
  });
 },

 glaciallance(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Glacial Lance', col: '#7dd3fc', dur: 1480, hitAt: .52, shake: 13 }, (D, p) => {
   const ts = list.map(D.midOf);
   D.tintScreen('#082f49', .32 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .56) {
     const q = D.clamp(p / .5);
     const lx = D.lerp(T.x + 80 * D.z, T.x, q), ly = D.lerp(T.y - 120 * D.z, T.y, q);
     D.stamp('lance', lx, ly, 2.7, { '+': '#ffffff', '#': '#38bdf8', '-': '#0369a1' }, 1);
    }
    if (p >= .48) {
     const h = D.clamp((p - .48) / .52), fade = 1 - h;
     D.ring(T.x, T.y, (22 + 106 * h) * D.z, (14 + 62 * h) * D.z, '#bae6fd', D.u * 2.4, fade);
     for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      D.stamp(i % 2 ? 'crystal' : 'flake', T.x + Math.cos(a) * 76 * D.z * h, T.y + Math.sin(a) * 52 * D.z * h, 1.35, { '+': '#fff', '#': '#38bdf8', '-': '#0369a1' }, fade);
     }
    }
   });
  });
 },

 collisioncourse(ctx, u, targets) {
  const se = (ctx.mult || 1) > 1;
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: '0 -58px', scale: '1.12 .9', offset: .24 },
   { translate: `${(R0.left - U0.left) * .86}px ${(R0.top - U0.top) * .86}px`, scale: se ? '1.36 .74' : '1.28 .8', filter: 'drop-shadow(0 0 24px #f97316)', offset: .5 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1240, 0);
  return runPixelFX(ctx, { label: 'Collision Course', col: '#ef4444', dur: 1500, hitAt: .5, shake: se ? 26 : 18, hitstop: se ? 64 : 46 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#450a0a', (se ? .46 : .32) * Math.sin(p * Math.PI));
   if (p >= .16 && p < .52) {
    const q = D.clamp((p - .16) / .34);
    D.ring(D.lerp(M.x, T.x, Math.max(0, q - .18)), D.lerp(M.y - 28 * D.z, T.y, Math.max(0, q - .18)), 34 * D.z, 18 * D.z, '#fb923c', D.u * 2.6, 1 - q * .5);
    D.stamp('flame', D.lerp(M.x, T.x, q), D.lerp(M.y - 28 * D.z, T.y, q), 1.65, { '+': '#fef08a', '#': '#ef4444', '-': '#991b1b' }, .9);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.flash(T.x, T.y, (38 + (se ? 158 : 114) * h) * D.z, '#f97316', fade * .9);
    D.starburst(T.x, T.y, 18 * D.z, (58 + (se ? 105 : 72) * h) * D.z, 12, '#fef08a', h * .9, fade * .86);
    D.cracks(T.x, T.y + 30 * D.z, (se ? 142 : 98) * D.z * Math.min(1, h * 2.4), 9, '#450a0a', fade);
    D.ring(T.x, T.y + 18 * D.z, (24 + (se ? 168 : 128) * h) * D.z, (12 + 64 * h) * D.z, '#ef4444', D.u * 3.4, fade);
    if (se) D.ring(T.x, T.y + 18 * D.z, (16 + 128 * h) * D.z, (8 + 48 * h) * D.z, '#fef08a', D.u * 2.8, fade);
    D.stamp('flame', T.x - 28 * D.z * h, T.y, 1.8, { '+': '#fef08a', '#': '#ef4444', '-': '#991b1b' }, fade);
    D.stamp('flame', T.x + 28 * D.z * h, T.y, 1.8, { '+': '#fef08a', '#': '#f97316', '-': '#991b1b' }, fade);
   }
  });
 },

 electrodrift(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .8}px ${(R0.top - U0.top) * .8}px`, scale: '1.2 .85', filter: 'drop-shadow(0 0 18px #c084fc)', offset: .5 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Electro Drift', col: '#eab308', dur: 1360, hitAt: .5, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .55) {
    const q = D.clamp(p / .5), sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q);
    D.line(M.x, M.y, sx, sy, '#a855f7', D.u * 3.2, .85, 14 * D.z, 9);
    D.line(M.x, M.y, sx, sy, '#fde047', D.u * 1.4, 1, 14 * D.z, 9);
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.ring(T.x, T.y, (20 + 102 * h) * D.z, (12 + 64 * h) * D.z, '#c084fc', D.u * 2.2, fade);
    D.stamp('bolt', T.x, T.y - 12 * D.z, 2.0, { '+': '#fff', '#': '#facc15' }, fade);
   }
  });
 },

 armorcannon(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Armor Cannon', col: '#f97316', dur: 1620, hitAt: .56, shake: 20, hitstop: 55 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#431407', .46 * env);
   // 6 glowing detached armor plates orbiting & separating before blasting forward
   for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + p * 5;
    if (p < .34) {
     const q = p / .34;
     const px_ = M.x + Math.cos(a) * (16 + 34 * q) * D.z, py_ = M.y + Math.sin(a) * (12 + 24 * q) * D.z;
     D.rect(px_ - 9 * D.z, py_ - 7 * D.z, 18 * D.z, 14 * D.z, '#7c2d12', q);
     D.rect(px_ - 6 * D.z, py_ - 4 * D.z, 12 * D.z, 8 * D.z, '#fb923c', q);
    } else if (p < .62) {
     const q = D.clamp((p - .34 - i * .02) / .24);
     if (q <= 0) continue;
     const px_ = D.lerp(M.x + Math.cos(a) * 44 * D.z, T.x, q), py_ = D.lerp(M.y + Math.sin(a) * 28 * D.z, T.y, q);
     D.line(M.x + Math.cos(a) * 44 * D.z, M.y + Math.sin(a) * 28 * D.z, px_, py_, '#f97316', D.u * 3.5, .75);
     D.rect(px_ - 10 * D.z, py_ - 8 * D.z, 20 * D.z, 16 * D.z, '#fef08a', 1);
     D.rect(px_ - 7 * D.z, py_ - 5 * D.z, 14 * D.z, 10 * D.z, '#ea580c', 1);
    }
   }
   if (p < .36) D.flash(M.x, M.y, 46 * D.z * (p / .36), '#fb923c', .85);
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.flash(T.x, T.y, (44 + 148 * h) * D.z, '#f97316', fade * .92);
    D.starburst(T.x, T.y, 20 * D.z, (64 + 92 * h) * D.z, 12, '#fef08a', h * .9, fade * .86);
    D.ring(T.x, T.y, (22 + 138 * h) * D.z, (14 + 86 * h) * D.z, '#fbbf24', D.u * 3.2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('flame', T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 56 * D.z * h, 1.5, { '+': '#fef08a', '#': '#ea580c', '-': '#7f1d1d' }, fade);
    }
   }
  });
 },

 hydrosteam(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Hydro Steam', col: '#22d3ee', dur: 1380, hitAt: .52, shake: 9 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   const q = D.clamp(p / .5), bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q);
   const fade = p < .68 ? 1 : D.clamp((1 - p) / .32);
   D.line(M.x, M.y, bx, by, '#06b6d4', D.u * 5, fade * .85);
   D.line(M.x, M.y, bx, by, '#ecfeff', D.u * 2, fade);
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), f = 1 - h;
    for (let i = 0; i < 7; i++) {
     const a = (i / 7) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 48 * D.z * h, T.y + Math.sin(a) * 28 * D.z * h - h * 34 * D.z, 10 * D.z, i % 2 ? '#e0f2fe' : '#bae6fd', f * .8);
    }
    D.ring(T.x, T.y, (18 + 86 * h) * D.z, (12 + 52 * h) * D.z, '#67e8f9', D.u * 2, f);
   }
  });
 },

 bleakwindstorm(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Bleakwind Storm', col: '#38bdf8', dur: 1620, hitAt: .5, shake: 14, hitstop: 40 }, (D, p, tick) => {
   const M = D.midOf(u), ts = list.map(D.midOf), env = Math.sin(p * Math.PI);
   D.tintScreen('#0f172a', .44 * env);
   ts.forEach((T, ti) => {
    // Broad turbulent cyclone funnel sweeping onto each opponent
    const q = D.clamp(p / .52);
    const cx = D.lerp(M.x, T.x, q), cy = D.lerp(M.y, T.y, q);
    for (let lv = 0; lv < 7; lv++) {
     const ly = cy + 32 * D.z - lv * 22 * D.z;
     const rx = (22 + lv * 10) * D.z, ry = (7 + lv * 2.5) * D.z;
     D.ring(cx + Math.sin(p * 14 + lv + ti) * 8 * D.z, ly, rx, ry, lv % 3 === 0 ? '#e0f2fe' : lv % 2 ? '#818cf8' : '#38bdf8', D.u * 2.2, env * .9);
    }
    if (p >= .42 && p < .82 && (tick % 6 < 2)) {
     D.bolt(T.x + (ti ? 24 : -24) * D.z, 0, T.x, T.y, '#a5f3fc', '#ffffff', D.u * 1.8, 22 * D.z, tick + ti, env * .8);
    }
    for (let i = 0; i < 6; i++) {
     const a = p * 10 + (i / 6) * Math.PI * 2;
     D.stamp(i % 2 ? 'feather' : 'flake', T.x + Math.cos(a) * 56 * D.z, T.y + Math.sin(a) * 28 * D.z - Math.sin(p * Math.PI) * 18 * D.z, 1.1, { '+': '#fff', '#': '#7dd3fc', '-': '#334155' }, env);
    }
   });
  });
 },

 sandsearstorm(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Sandsear Storm', col: '#d97706', dur: 1480, hitAt: .54, shake: 11 }, (D, p) => {
   const ts = list.map(D.midOf), env = Math.sin(p * Math.PI);
   D.tintScreen('#451a03', .3 * env);
   ts.forEach((T) => {
    for (let k = 0; k < 4; k++) {
     const r = (24 + k * 14) * D.z;
     D.ring(T.x, T.y + (2 - k) * 12 * D.z, r, r * .4, k % 2 ? '#f59e0b' : '#b45309', D.u * 2, env);
    }
    for (let i = 0; i < 7; i++) {
     const a = p * 10 + (i / 7) * Math.PI * 2;
     D.stamp('flame', T.x + Math.cos(a) * 44 * D.z, T.y + Math.sin(a) * 22 * D.z - p * 22 * D.z, 1.1, { '+': '#fef08a', '#': '#f97316', '-': '#92400e' }, env);
    }
   });
  });
 },

 wildboltstorm(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Wildbolt Storm', col: '#facc15', dur: 1480, hitAt: .52, shake: 12 }, (D, p) => {
   const ts = list.map(D.midOf), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .28 * env);
   ts.forEach((T, idx) => {
    for (let k = 0; k < 3; k++) {
     const r = (26 + k * 16) * D.z;
     D.ring(T.x, T.y + (1 - k) * 12 * D.z, r, r * .42, '#fde047', D.u * 1.6, env);
    }
    if (p >= .35) {
     const f = 1 - Math.max(0, (p - .68) / .32);
     D.line(T.x + (idx ? 16 : -16) * D.z, 0, T.x, T.y, '#fef08a', D.u * 3, f, 12 * D.z, idx + 3);
     D.stamp('bolt', T.x, T.y - 12 * D.z, 1.7, { '+': '#fff', '#': '#facc15' }, f);
    }
   });
  });
 },

 springtidestorm(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Springtide Storm', col: '#f472b6', dur: 1480, hitAt: .54, shake: 9 }, (D, p) => {
   const ts = list.map(D.midOf), env = Math.sin(p * Math.PI);
   D.tintScreen('#500724', .22 * env);
   ts.forEach((T) => {
    for (let k = 0; k < 3; k++) {
     const r = (28 + k * 15) * D.z;
     D.ring(T.x, T.y + (1 - k) * 12 * D.z, r, r * .44, k % 2 ? '#f9a8d4' : '#f472b6', D.u * 1.8, env);
    }
    for (let i = 0; i < 8; i++) {
     const a = p * 8 + (i / 8) * Math.PI * 2;
     D.stamp('heart', T.x + Math.cos(a) * 50 * D.z, T.y + Math.sin(a) * 28 * D.z - Math.sin(p * Math.PI) * 14 * D.z, 1.15, { '+': '#fff', '#': '#f472b6' }, env);
    }
   });
  });
 },

 allyswitch(ctx, u, targets) {
  const a0 = (targets && targets[0] && targets[0] !== u) ? targets[0] : (ctx.scene.querySelectorAll && Array.from(ctx.scene.querySelectorAll(u.classList && u.classList.contains('own') ? '.bx-mon.own' : '.bx-mon.foe')).find((m) => m !== u)) || u;
  fxMoveAnim(ctx, u, [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '.4 1.5', filter: 'drop-shadow(0 0 22px #e879f9)', offset: .46 }, { opacity: 1, scale: '1', filter: 'none' }], 1060, 0);
  if (a0 !== u) fxMoveAnim(ctx, a0, [{ opacity: 1, scale: '1' }, { opacity: 0, scale: '.4 1.5', filter: 'drop-shadow(0 0 22px #c084fc)', offset: .46 }, { opacity: 1, scale: '1', filter: 'none' }], 1060, 0);
  return runPixelFX(ctx, { label: 'Ally Switch', col: '#e879f9', dur: 1180, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), A = D.midOf(a0), env = Math.sin(p * Math.PI);
   D.tintScreen('#2e1065', .28 * env);
   [M, A].forEach((P) => {
    D.vortex(P.x, P.y + 22 * D.z, 50 * D.z, 16 * D.z, 2.4, '#e879f9', D.u * 2.2, env, p * 9);
    D.ring(P.x, P.y + 22 * D.z, (26 + 34 * env) * D.z, (10 + 12 * env) * D.z, '#f0abfc', D.u * 2.2, env);
    D.flash(P.x, P.y, 44 * D.z * env, '#c084fc', .6 * env);
   });
   // Synchronized crossing violet teleportation particle streaks
   if (M !== A && p >= .2 && p < .8) {
    const q = D.clamp((p - .2) / .6);
    for (let i = 0; i < 6; i++) {
     const fq = Math.max(0, q - i * .06);
     const a1 = Math.sin(fq * Math.PI) * 32 * D.z;
     D.disk(D.lerp(M.x, A.x, fq), D.lerp(M.y, A.y, fq) - a1, (10 - i * 1.3) * D.z, i % 2 ? '#f5d0fe' : '#a855f7', Math.sin(q * Math.PI) * (.9 - i * .12));
     D.disk(D.lerp(A.x, M.x, fq), D.lerp(A.y, M.y, fq) + a1, (10 - i * 1.3) * D.z, i % 2 ? '#ffffff' : '#c084fc', Math.sin(q * Math.PI) * (.9 - i * .12));
    }
   }
  });
 },

 quash(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Quash', col: '#64748b', dur: 1120, hitAt: .52 }, (D, p) => {
   const T = D.midOf(targets[0] || u), q = D.clamp(p / .55), fade = p < .7 ? 1 : D.clamp((1 - p) / .3);
   D.ring(T.x, T.y + 22 * D.z, 54 * D.z * (1 - q * .25), 20 * D.z * (1 - q * .25), '#a855f7', D.u * 1.8, fade);
   D.line(T.x, T.y - 68 * D.z * (1 - q), T.x, T.y + 20 * D.z, '#94a3b8', D.u * 3, fade);
   D.stamp('padlock', T.x, T.y - 36 * D.z * (1 - q), 1.6, { '+': '#e2e8f0', '#': '#475569' }, fade);
  });
 },

 afteryou(ctx, u, targets) {
  const A0 = targets[0] || u;
  fxMoveAnim(ctx, u, [{ translate: '0 0' }, { translate: '0 -10px', scale: '1.08 .94', offset: .4 }, { translate: '0 0', scale: '1' }], 760, 0);
  if (A0 !== u) fxMoveAnim(ctx, A0, [{ scale: '1' }, { scale: '1.1 .94', filter: 'brightness(1.35) drop-shadow(0 0 18px #fde047)', offset: .55 }, { scale: '1', filter: 'none' }], 760, 120);
  return runPixelFX(ctx, { label: 'After You', col: '#fde047', dur: 940, hitAt: .48 }, (D, p) => {
   const M = D.midOf(u), A = D.midOf(A0), env = Math.sin(p * Math.PI);
   D.flash(A.x, A.y, 58 * D.z * env, '#fde047', .55 * env);
   D.ring(A.x, A.y + 24 * D.z, (28 + 38 * p) * D.z, (12 + 14 * p) * D.z, '#fde047', D.u * 2.4, env);
   for (let i = 0; i < 6; i++) {
    const a = p * 5 + (i / 6) * Math.PI * 2;
    D.stamp('star4', A.x + Math.cos(a) * 44 * D.z, A.y + Math.sin(a) * 20 * D.z - p * 36 * D.z, 1.25, { '+': '#fff', '#': '#facc15' }, env);
   }
  });
 },

 imprison(ctx, u, targets) {
  const foes = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Imprison', col: '#8b5cf6', dur: 1320, hitAt: .52 }, (D, p) => {
   const M = D.midOf(u), ts = foes.map(D.midOf), env = Math.sin(p * Math.PI);
   D.ring(M.x, M.y, 48 * D.z * env, 24 * D.z * env, '#a78bfa', D.u * 1.8, env);
   ts.forEach((T) => {
    D.line(T.x - 36 * D.z, T.y - 36 * D.z, T.x + 36 * D.z, T.y + 36 * D.z, '#c084fc', D.u * 2, env);
    D.line(T.x + 36 * D.z, T.y - 36 * D.z, T.x - 36 * D.z, T.y + 36 * D.z, '#c084fc', D.u * 2, env);
    D.stamp('padlock', T.x, T.y, 1.7, { '+': '#ede9fe', '#': '#7c3aed' }, env);
   });
  });
 },

 thunderwave(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Thunder Wave', col: '#facc15', dur: 1180, hitAt: .5, shake: 6 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .5) {
    const q = p / .5, rx = D.lerp(M.x, T.x, q), ry = D.lerp(M.y, T.y, q);
    D.ring(rx, ry, 28 * D.z, 18 * D.z, '#fde047', D.u * 1.8, .9);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.ring(T.x, T.y, 48 * D.z * (.7 + h * .4), 26 * D.z * (.7 + h * .4), '#fde047', D.u * 2, fade);
    for (let i = 0; i < 4; i++) {
     const a = (i / 4) * Math.PI * 2 + h * 3;
     D.stamp('bolt', T.x + Math.cos(a) * 34 * D.z, T.y + Math.sin(a) * 24 * D.z, 1.1, { '+': '#fff', '#': '#facc15' }, fade);
    }
   }
  });
 },

 taunt(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -10px', scale: '1.1 .94', filter: 'drop-shadow(0 0 12px #ef4444)', offset: .32 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 950, 0);
  return runPixelFX(ctx, { label: 'Taunt', col: '#ef4444', dur: 1180, hitAt: .52 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   if (p < .48) {
    const q = p / .48;
    const M = D.midOf(u);
    D.line(M.x, M.y - 12 * D.z, D.lerp(M.x, T.x, q), D.lerp(M.y - 12 * D.z, T.y - 18 * D.z, q), '#f87171', D.u * 1.8, env);
   }
   for (let i = 0; i < 3; i++) {
    const t0 = .25 + i * .12, q = D.clamp((p - t0) / .55);
    if (q <= 0 || q >= 1) continue;
    const ox = (i - 1) * 28 * D.z, oy = -26 * D.z - Math.sin(q * Math.PI) * 18 * D.z;
    D.stamp('anger', T.x + ox, T.y + oy, 1.35 + (i === 1 ? .4 : 0), { '#': i === 1 ? '#ef4444' : '#fb7185' }, Math.sin(q * Math.PI));
   }
   D.ring(T.x, T.y, (28 + 42 * p) * D.z, (14 + 22 * p) * D.z, '#ef4444', D.u * 1.6, env * .7);
  });
 },

 icespinner(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', rotate: '0deg' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, rotate: '360deg', scale: '1.16 .88', filter: 'drop-shadow(0 0 14px #38bdf8)', offset: .46 },
   { translate: '0 0', rotate: '720deg', scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Ice Spinner', col: '#38bdf8', dur: 1320, hitAt: .46, shake: 11 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .5) {
    const q = D.clamp(p / .46), sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q);
    D.ring(sx, sy + 16 * D.z, 46 * D.z, 18 * D.z, '#bae6fd', D.u * 2, .9);
    for (let i = 0; i < 4; i++) {
     const a = p * 18 + (i * Math.PI) / 2;
     D.stamp('flake', sx + Math.cos(a) * 38 * D.z, sy + Math.sin(a) * 16 * D.z, 1.1, { '+': '#fff', '#': '#7dd3fc' }, .95);
    }
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.tintScreen('#082f49', .24 * Math.sin(h * Math.PI));
    D.ring(T.x, T.y + 18 * D.z, (20 + 104 * h) * D.z, (10 + 44 * h) * D.z, '#7dd3fc', D.u * 2.2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + h * 5;
     D.stamp(i % 2 ? 'crystal' : 'flake', T.x + Math.cos(a) * 74 * D.z * h, T.y + Math.sin(a) * 46 * D.z * h, 1.25, { '+': '#fff', '#': '#38bdf8', '-': '#0369a1' }, fade);
    }
   }
  });
 },

 ivycudgel(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .7}px ${(R0.top - U0.top) * .7}px`, scale: '1.2 .84', filter: 'drop-shadow(0 0 14px #22c55e)', offset: .44 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1080, 0);
  return runPixelFX(ctx, { label: 'Ivy Cudgel', col: '#22c55e', dur: 1260, hitAt: .46, shake: 12 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .24 && p < .68) {
    const q = D.clamp((p - .24) / .22), fade = p < .54 ? 1 : D.clamp((.68 - p) / .14);
    const ox = D.lerp(-28, 16, q) * D.z, oy = D.lerp(-42, 6, q) * D.z;
    D.stamp('cudgel', T.x + ox, T.y + oy, 2.5, { '+': '#86efac', '#': '#22c55e', '-': '#78350f' }, fade, T.own);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.ring(T.x, T.y, (18 + 86 * h) * D.z, (12 + 52 * h) * D.z, '#4ade80', D.u * 2.2, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.stamp(i % 2 ? 'leaf' : 'thorn', T.x + Math.cos(a) * 64 * D.z * h, T.y + Math.sin(a) * 44 * D.z * h, 1.2, { '+': '#bbf7d0', '#': '#22c55e', '-': '#14532d' }, fade);
    }
    D.stamp('bang', T.x, T.y - 18 * D.z * h, 1.4, { '#': '#fef08a' }, fade);
   }
  });
 },

 faketears(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: '0 5px', scale: '1.08 .92', offset: .2 },
   { translate: '0 -4px', scale: '.96 1.06', offset: .4 },
   { translate: '0 5px', scale: '1.06 .94', offset: .6 },
   { translate: '0 0', scale: '1' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'Fake Tears', col: '#60a5fa', dur: 1220, hitAt: .55 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   for (let i = 0; i < 6; i++) {
    const t0 = i * .07, q = D.clamp((p - t0) / .45);
    if (q <= 0 || q >= 1) continue;
    const s = i % 2 ? 1 : -1;
    D.stamp('tear', M.x + s * (16 + q * 44) * D.z, M.y - 10 * D.z - Math.sin(q * Math.PI) * 28 * D.z + q * 24 * D.z, 1.0, { '+': '#e0f2fe', '#': '#38bdf8', '-': '#1d4ed8' }, 1 - q);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.ring(T.x, T.y + 14 * D.z, 52 * D.z * (1 - h * .3), 20 * D.z * (1 - h * .3), '#60a5fa', D.u * 1.8, fade * .9);
    for (let k = -1; k <= 1; k++) {
     D.line(T.x + k * 24 * D.z, T.y - 26 * D.z + h * 34 * D.z, T.x + k * 24 * D.z, T.y + h * 34 * D.z, '#93c5fd', D.u * 1.5, fade);
    }
   }
  });
 },

 bulkup(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { scale: '1', filter: 'none' },
   { scale: '1.26 .8', filter: 'drop-shadow(0 0 18px #f97316)', offset: .36 },
   { scale: '1.18 1.15', filter: 'drop-shadow(0 0 26px #ef4444) brightness(1.25)', offset: .68 },
   { scale: '1', filter: 'none' }
  ], 1240, 0);
  return runPixelFX(ctx, { label: 'Bulk Up', col: '#f97316', dur: 1360, hitAt: .52 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#450a0a', .24 * env);
   D.flash(M.x, M.y, 72 * D.z * env, '#f97316', .45 * env);
   D.pillar(M.x, M.y + 32 * D.z, 38 * D.z * env, 175 * D.z * Math.min(1, p * 2.2), '#ea580c', '#fef08a', .34 * env);
   for (let r = 0; r < 2; r++) {
    const q = (p * 1.8 + r * .5) % 1;
    D.ring(M.x, M.y + 24 * D.z, (26 + 64 * q) * D.z, (11 + 26 * q) * D.z, r ? '#fde047' : '#ef4444', D.u * 2.4, (1 - q) * env);
   }
   for (let i = 0; i < 8; i++) {
    const a = p * 5 + (i / 8) * Math.PI * 2;
    const ry = M.y + 24 * D.z - ((p * 1.5 + i * .14) % 1) * 86 * D.z;
    D.line(M.x + Math.cos(a) * 38 * D.z, ry, M.x + Math.cos(a) * 38 * D.z, ry - 18 * D.z, i % 2 ? '#fde047' : '#ef4444', D.u * 2.2, env);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), f = 1 - h;
    D.stamp('fist', M.x - 34 * D.z, M.y - 16 * D.z - h * 26 * D.z, 1.5, { '+': '#fed7aa', '#': '#ea580c', '-': '#7f1d1d' }, f);
    D.stamp('fist', M.x + 34 * D.z, M.y - 16 * D.z - h * 26 * D.z, 1.5, { '+': '#fed7aa', '#': '#ea580c', '-': '#7f1d1d' }, f, true);
   }
  });
 },

 irondefense(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { scale: '1', filter: 'none' },
   { scale: '1.08 .94', filter: 'brightness(1.5) drop-shadow(0 0 16px #cbd5e1)', offset: .5 },
   { scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Iron Defense', col: '#94a3b8', dur: 1220, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.hexFill(M.x, M.y, 50 * D.z, '#64748b', env * .22);
   D.hex(M.x, M.y, 50 * D.z, '#e2e8f0', D.u * 1.8, env * .92, Math.PI / 6);
   for (let i = 0; i < 4; i++) {
    const a = p * 5 + (i * Math.PI) / 2;
    D.stamp('shield', M.x + Math.cos(a) * 52 * D.z, M.y + Math.sin(a) * 26 * D.z, 1.25, { '+': '#f8fafc', '#': '#94a3b8', '-': '#334155' }, env);
   }
   D.line(M.x - 40 * D.z, M.y + (p * 84 - 42) * D.z, M.x + 40 * D.z, M.y + (p * 84 - 42) * D.z, '#ffffff', D.u * 1.6, env * .85);
  });
 },

 pollenpuff(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Pollen Puff', col: '#facc15', dur: 1320, hitAt: .56, shake: 8 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .58) {
    const q = D.clamp(p / .54);
    const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 56 * D.z;
    D.disk(bx, by, 18 * D.z, '#eab308', .95);
    D.disk(bx, by, 11 * D.z, '#fef9c3', 1);
    D.stamp('star4', bx, by, 1.2, { '+': '#fff', '#': '#facc15' }, .9);
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.ring(T.x, T.y, (18 + 86 * h) * D.z, (12 + 54 * h) * D.z, '#fde047', D.u * 2, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 68 * D.z * h, T.y + Math.sin(a) * 46 * D.z * h, (6 + (i % 3) * 1.5) * D.z, i % 2 ? '#fde047' : '#fef9c3', fade);
    }
   }
  });
 },

 drainpunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.22 .84', filter: 'drop-shadow(0 0 18px #4ade80)', offset: .38 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Drain Punch', col: '#4ade80', dur: 1420, hitAt: .4, shake: 12, hitstop: 35 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#052e16', .28 * Math.sin(p * Math.PI));
   if (p >= .3 && p < .74) {
    const h = D.clamp((p - .3) / .44), fade = 1 - h;
    D.flash(T.x, T.y, (28 + 86 * h) * D.z, '#4ade80', fade * .8);
    D.crescent(T.x, T.y, 32 * D.z, -0.4, 1.8, '#16a34a', '#fef08a', D.u * 4, fade);
    D.stamp('fist', T.x, T.y, 2.45, { '+': '#dcfce7', '#': '#22c55e', '-': '#14532d' }, fade, T.own);
    D.ring(T.x, T.y, (18 + 94 * h) * D.z, (12 + 62 * h) * D.z, '#86efac', D.u * 2.4, fade);
   }
   if (p >= .42) {
    const q = D.clamp((p - .42) / .58);
    for (let i = 0; i < 10; i++) {
     const iq = D.clamp(q * 1.4 - i * .06);
     if (iq <= 0 || iq >= 1) continue;
     D.disk(D.lerp(T.x, M.x, iq) + Math.sin(iq * Math.PI * 3 + i) * 20 * D.z, D.lerp(T.y, M.y, iq) - Math.sin(iq * Math.PI) * 32 * D.z, 6.5 * D.z, i % 2 ? '#4ade80' : '#fef08a', 1);
    }
    if (q > .65) D.flash(M.x, M.y, 46 * D.z * Math.sin(((q - .65) / .35) * Math.PI), '#86efac', .65);
   }
  });
 },

 sacredsword(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .72}px ${(R0.top - U0.top) * .72}px`, scale: '1.16 .88', filter: 'drop-shadow(0 0 16px #38bdf8)', offset: .42 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'Sacred Sword', col: '#38bdf8', dur: 1240, hitAt: .46, shake: 11 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .28 && p < .78) {
    const h = D.clamp((p - .28) / .5), fade = 1 - h;
    D.line(T.x - 56 * D.z, T.y - 42 * D.z, T.x + 56 * D.z, T.y + 42 * D.z, '#38bdf8', D.u * 2.8, fade);
    D.line(T.x - 56 * D.z, T.y - 42 * D.z, T.x + 56 * D.z, T.y + 42 * D.z, '#ffffff', D.u * 1.1, fade);
    D.line(T.x + 56 * D.z, T.y - 42 * D.z, T.x - 56 * D.z, T.y + 42 * D.z, '#fde047', D.u * 2.4, fade);
    D.stamp('sword', T.x, T.y - 6 * D.z, 2.3, { '+': '#e0f2fe', '#': '#38bdf8', '-': '#1e3a8a' }, fade);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.ring(T.x, T.y, (18 + 88 * h) * D.z, (12 + 54 * h) * D.z, '#bae6fd', D.u * 2, fade);
    D.stamp('star4', T.x, T.y, 1.9, { '+': '#fff', '#': '#fde047' }, fade);
   }
  });
 },

 bodyslam(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .35}px ${(R0.top - U0.top) * .35 - 66}px`, scale: '.9 1.14', offset: .26 },
   { translate: `${(R0.left - U0.left) * .84}px ${(R0.top - U0.top) * .84 + 6}px`, scale: '1.36 .7', offset: .5 },
   { translate: '0 0', scale: '1' }
  ], 1180, 0);
  return runPixelFX(ctx, { label: 'Body Slam', col: '#e2e8f0', dur: 1340, hitAt: .5, shake: 18, hitstop: 48 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.flash(T.x, T.y + 16 * D.z, (32 + 104 * h) * D.z, '#e2e8f0', fade * .76);
    D.cracks(T.x, T.y + 30 * D.z, 114 * D.z * Math.min(1, h * 2.4), 8, '#334155', fade * .9);
    D.speedlines(T.x, T.y + 14 * D.z, 18, '#ffffff', 22 * D.z, (78 + 132 * h) * D.z, D.u * 1.1, fade * .7, .2);
    D.ring(T.x, T.y + 24 * D.z, (24 + 138 * h) * D.z, (10 + 48 * h) * D.z, '#f8fafc', D.u * 2.8, fade);
    D.ring(T.x, T.y + 24 * D.z, (14 + 92 * h) * D.z, (7 + 32 * h) * D.z, '#94a3b8', D.u * 1.8, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 76 * D.z * h, T.y + 20 * D.z + Math.sin(a) * 24 * D.z * h, 11 * D.z, '#cbd5e1', fade * .78);
    }
   }
  });
 },

 hyperbeam(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { scale: '1', filter: 'none' },
   { scale: '1.16 .88', filter: 'brightness(1.4) drop-shadow(0 0 18px #f59e0b)', offset: .28 },
   { translate: '-8px 4px', scale: '1.08 .92', filter: 'brightness(1.8) drop-shadow(0 0 22px #fef08a)', offset: .68 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1480, 0);
  return runPixelFX(ctx, { label: 'Hyper Beam', col: '#f59e0b', dur: 1680, hitAt: .44, shake: 20, hitstop: 65 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#451a03', .44 * Math.sin(p * Math.PI));
   if (p < .34) {
    const q = p / .34;
    D.speedlines(M.x, M.y, 20, '#fef08a', 26 * D.z, 140 * D.z * (1 - q * .4), D.u, q * .7, p * 4);
    D.flash(M.x, M.y, 58 * D.z * q, '#f59e0b', .95);
   }
   if (p >= .28 && p < .9) {
    const q = D.clamp((p - .28) / .16), fade = p < .72 ? 1 : D.clamp((.9 - p) / .18);
    D.beam(M.x, M.y, D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), 28 * D.z, '#dc2626', '#facc15', '#ffffff', p * 1.6, fade);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.flash(T.x, T.y, (42 + 150 * h) * D.z, '#f97316', fade * .9);
    D.starburst(T.x, T.y, 22 * D.z, (70 + 100 * h) * D.z, 14, '#fef08a', h * .8, fade * .85);
    D.speedlines(T.x, T.y, 28, '#ffffff', 42 * D.z, (96 + 210 * h) * D.z, D.u * 1.4, fade * .8, .2);
    D.ring(T.x, T.y, (22 + 146 * h) * D.z, (14 + 92 * h) * D.z, '#facc15', D.u * 3, fade);
   }
  });
 },

 flamethrower(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Flamethrower', col: '#f97316', dur: 1480, hitAt: .46, shake: 11 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#431407', .32 * Math.sin(p * Math.PI));
   // Billowing roaring flame jet stream (pure fire tongues & embers, NO beam!)
   for (let i = 0; i < 24; i++) {
    const t0 = i * .022, q = D.clamp((p - t0) / .5);
    if (q <= 0 || q >= 1) continue;
    const spread = (1 + q * 1.4);
    const fx = D.lerp(M.x, T.x, q) + Math.sin(q * Math.PI * 5 + i * 1.2) * 16 * D.z * spread;
    const fy = D.lerp(M.y, T.y, q) + Math.cos(q * Math.PI * 4 + i * .9) * 14 * D.z * spread;
    D.stamp('flame', fx, fy, 0.9 + q * 1.45, { '+': '#fef9c3', '#': i % 3 === 0 ? '#facc15' : i % 2 ? '#f97316' : '#ef4444', '-': '#991b1b' }, 1 - q * .22);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.flash(T.x, T.y, (28 + 86 * h) * D.z, '#f97316', fade * .75);
    D.vortex(T.x, T.y + 18 * D.z, 54 * D.z * h + 16 * D.z, 18 * D.z * h + 8 * D.z, 2.2, '#fde047', D.u * 2.2, fade, p * 8);
    D.ring(T.x, T.y, (18 + 86 * h) * D.z, (12 + 48 * h) * D.z, '#fb923c', D.u * 2.2, fade);
   }
  });
 },

 hydropump(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: '-6px 3px', scale: '1.14 .88', filter: 'drop-shadow(0 0 18px #38bdf8)', offset: .3 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1220, 0);
  return runPixelFX(ctx, { label: 'Hydro Pump', col: '#0284c7', dur: 1540, hitAt: .42, shake: 18, hitstop: 48 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#0c4a6e', .34 * Math.sin(p * Math.PI));
   if (p < .84) {
    const q = D.clamp(p / .28), fade = p < .64 ? 1 : D.clamp((.84 - p) / .2);
    D.beam(M.x, M.y, D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), 22 * D.z, '#0369a1', '#38bdf8', '#e0f2fe', p * 2.2, fade);
    for (let i = 0; i < 12; i++) {
     const t = ((p * 2.8 + i * .08) % 1) * q;
     const off = Math.sin(t * Math.PI * 6 + i) * 20 * D.z;
     if (i % 2) D.hdBubble(D.lerp(M.x, T.x, t) + off, D.lerp(M.y, T.y, t) - off * .6, 8 * D.z, '#7dd3fc', fade * .92);
     else D.hdDroplet(D.lerp(M.x, T.x, t) + off, D.lerp(M.y, T.y, t) - off * .6, 9 * D.z, Math.atan2(T.y - M.y, T.x - M.x) + Math.PI / 2, '#e0f2fe', '#0284c7', fade);
    }
   }
   if (p >= .38) {
    const h = D.clamp((p - .38) / .62), fade = 1 - h;
    D.flash(T.x, T.y, (36 + 114 * h) * D.z, '#38bdf8', fade * .8);
    D.hdSplash(T.x, T.y + 18 * D.z, 104 * D.z, h, '#0284c7', fade);
    D.speedlines(T.x, T.y, 18, '#e0f2fe', 28 * D.z, (84 + 140 * h) * D.z, D.u * 1.1, fade * .72, .25);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     D.hdBubble(T.x + Math.cos(a) * 78 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h - Math.sin(h * Math.PI) * 28 * D.z, (7 + (i % 3) * 3) * D.z, '#38bdf8', fade);
    }
   }
  });
 },

 surf(ctx, u, targets, palette) {
  const list = targets.length ? targets : [u];
  const pal = palette || {
   label: 'Surf', col: '#0ea5e9', tint: '#0c4a6e',
   band: ['#e0f2fe', '#7dd3fc', '#38bdf8', '#0284c7', '#0369a1'],
   foam: ['#ffffff', '#bae6fd'], ring: '#7dd3fc', drop: '#e0f2fe'
  };
  return runPixelFX(ctx, { label: pal.label, col: pal.col, dur: 1620, hitAt: .48, shake: 14 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf), env = Math.sin(p * Math.PI);
   D.tintScreen(pal.tint, .34 * env);
   const tx = ts.reduce((s, t) => s + t.x, 0) / ts.length;
   const ty = ts.reduce((s, t) => s + t.y, 0) / ts.length;
   const dx = tx - M.x, dy = ty - M.y, dist = Math.hypot(dx, dy) || 1;
   const ux = dx / dist, uy = dy / dist, px_ = -uy, py_ = ux;
   // Wave surges smoothly over targets, washes past, and gradually fades out
   const q = D.clamp(p / .84);
   const fade = p < .56 ? D.clamp(p / .14) : D.clamp((1 - p) / .44);
   const headX = D.lerp(M.x - ux * 75 * D.z, tx + ux * 115 * D.z, q);
   const headY = D.lerp(M.y - uy * 75 * D.z, ty + uy * 115 * D.z, q);
   const halfSpan = (155 + 85 * q) * D.z;
   const g = D.g;
   if (g && g.beginPath && g.createLinearGradient) {
    g.save();
    g.lineCap = 'round'; g.lineJoin = 'round';
    // Filled translucent gradient wave sheet washing smoothly from user toward foes
    const tailX = headX - ux * 135 * D.z, tailY = headY - uy * 135 * D.z;
    const wg = g.createLinearGradient(headX, headY, tailX, tailY);
    wg.addColorStop(0, pal.band[0]);
    wg.addColorStop(.16, pal.band[1]);
    wg.addColorStop(.45, pal.band[2]);
    wg.addColorStop(.78, pal.band[3]);
    wg.addColorStop(1, pal.band[4] + '00');
    g.globalAlpha = fade * .88;
    g.fillStyle = wg;
    g.beginPath();
    for (let s = 0; s <= 18; s++) {
     const f = (s / 18) * 2 - 1;
     const arch = Math.cos(f * Math.PI * .5) * 22 * D.z;
     const curl = Math.sin(f * Math.PI * 3 + p * 10) * 8 * D.z + arch;
     const wx = headX + px_ * f * halfSpan + ux * curl;
     const wy = headY + py_ * f * halfSpan + uy * curl;
     if (s === 0) g.moveTo(wx, wy); else g.lineTo(wx, wy);
    }
    for (let s = 18; s >= 0; s--) {
     const f = (s / 18) * 2 - 1;
     const wx = tailX + px_ * f * (halfSpan * 1.18);
     const wy = tailY + py_ * f * (halfSpan * 1.18);
     g.lineTo(wx, wy);
    }
    g.closePath(); g.fill();
    // Swirling internal current streaks & translucent foam ribbons
    for (let k = 0; k < 5; k++) {
     const off = (k * 22 + 12) * D.z;
     const bx = headX - ux * off, by = headY - uy * off;
     g.globalAlpha = fade * (.72 - k * .12);
     g.strokeStyle = k === 0 ? pal.foam[0] : pal.band[Math.min(3, k)];
     g.lineWidth = (k === 0 ? 6 : 3.5) * D.z;
     g.beginPath();
     for (let s = 0; s <= 16; s++) {
      const f = (s / 16) * 2 - 1;
      const arch = Math.cos(f * Math.PI * .5) * 18 * D.z;
      const curl = Math.sin(f * Math.PI * 4 + p * 11 + k * 1.3) * 7 * D.z + arch;
      const wx = bx + px_ * f * halfSpan * (.98 - k * .04) + ux * curl;
      const wy = by + py_ * f * halfSpan * (.98 - k * .04) + uy * curl;
      if (s === 0) g.moveTo(wx, wy); else g.lineTo(wx, wy);
     }
     g.stroke();
    }
    g.restore();
   }
   // Rolling foam crest that gently dissipates as the wave washes out
   for (let i = -6; i <= 6; i++) {
    const t = i / 6;
    const fx = headX + px_ * t * halfSpan * .95;
    const fy = headY + py_ * t * halfSpan * .95 + Math.sin(p * 16 + i) * 7 * D.z;
    D.disk(fx, fy, (12 + (Math.abs(i) % 2) * 4) * D.z, i % 2 ? pal.foam[0] : pal.foam[1], fade * .9);
   }
   // Impact wash rings & receding droplets on each target
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), f = 1 - h;
    ts.forEach((T) => {
     D.ring(T.x, T.y + 18 * D.z, (22 + 112 * h) * D.z, (11 + 48 * h) * D.z, pal.ring, D.u * 2.5, f);
     for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + p * 2;
      D.disk(T.x + Math.cos(a) * 62 * D.z * h, T.y + Math.sin(a) * 30 * D.z * h - Math.sin(h * Math.PI) * 26 * D.z, 5.5 * D.z, pal.drop, f);
     }
    });
   }
  });
 },

 thunder(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Thunder', col: '#facc15', dur: 1480, hitAt: .44, shake: 20, hitstop: 55 }, (D, p) => {
   const T = D.midOf(targets[0] || u);
   D.tintScreen('#0f172a', .52 * Math.sin(p * Math.PI));
   if (p >= .24 && p < .8) {
    const fade = p < .58 ? 1 : D.clamp((.8 - p) / .22);
    const seed = 3 + Math.floor(p * 14);
    D.pillar(T.x, T.y + 24 * D.z, 34 * D.z, T.y + 40 * D.z, '#facc15', '#ffffff', fade * .32);
    D.bolt(T.x, 0, T.x, T.y + 20 * D.z, '#facc15', '#ffffff', D.u * 4.5, 42 * D.z, seed, fade);
    D.bolt(T.x - 42 * D.z, 0, T.x, T.y, '#fde047', '#fefce8', D.u * 2.2, 28 * D.z, seed + 5, fade * .85);
    D.bolt(T.x + 42 * D.z, 0, T.x, T.y, '#fde047', '#fefce8', D.u * 2.2, 28 * D.z, seed + 9, fade * .85);
   }
   if (p >= .4) {
    const h = D.clamp((p - .4) / .6), fade = 1 - h;
    D.flash(T.x, T.y, (38 + 135 * h) * D.z, '#facc15', fade * .9);
    D.starburst(T.x, T.y, 18 * D.z, (60 + 82 * h) * D.z, 8, '#fef08a', h * 1.1, fade * .8);
    D.cracks(T.x, T.y + 34 * D.z, 92 * D.z * Math.min(1, h * 2.2), 7, '#fef08a', fade * .7);
    D.ring(T.x, T.y + 12 * D.z, (24 + 128 * h) * D.z, (12 + 62 * h) * D.z, '#fde047', D.u * 2.8, fade);
   }
  });
 },

 fireblast(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Fire Blast', col: '#dc2626', dur: 1520, hitAt: .54, shake: 14 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#450a0a', .34 * Math.sin(p * Math.PI));
   if (p < .54) {
    const q = D.clamp(p / .5);
    const fx = D.lerp(M.x, T.x, q), fy = D.lerp(M.y, T.y, q);
    D.disk(fx, fy, 20 * D.z, '#dc2626', .95);
    D.disk(fx, fy, 12 * D.z, '#fef08a', 1);
    D.stamp('flame', fx, fy, 1.8, { '+': '#fef9c3', '#': '#f97316', '-': '#991b1b' }, .95);
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h, r = (24 + 46 * Math.min(1, h * 1.5)) * D.z;
    // Fiery star/kanji blast shape
    const rays = [[0, -r * 1.2, 0, r * .2], [-r, -r * .25, r, -r * .25], [0, -r * .15, -r * .9, r * .95], [0, -r * .15, r * .9, r * .95]];
    rays.forEach(([x1, y1, x2, y2]) => {
     D.line(T.x + x1, T.y + y1, T.x + x2, T.y + y2, '#dc2626', D.u * 4.8, fade * .9);
     D.line(T.x + x1, T.y + y1, T.x + x2, T.y + y2, '#fef08a', D.u * 2.0, fade);
    });
    D.ring(T.x, T.y, (20 + 104 * h) * D.z, (12 + 64 * h) * D.z, '#f97316', D.u * 2.2, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.stamp('flame', T.x + Math.cos(a) * 66 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h, 1.4, { '+': '#fef08a', '#': '#ef4444', '-': '#7f1d1d' }, fade);
    }
   }
  });
 },

 crunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.22 .84', filter: 'drop-shadow(0 0 18px #6b21a8)', offset: .42 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1100, 0);
  return runPixelFX(ctx, { label: 'Crunch', col: '#6b21a8', dur: 1320, hitAt: .45, shake: 18, hitstop: 52 }, (D, p) => {
   const T = D.midOf(T0), g = D.g;
   D.tintScreen('#09040a', .52 * Math.sin(p * Math.PI));
   if (p >= .22) {
    const h = D.clamp((p - .22) / .78), snap = Math.min(1, h * 3.1), fade = 1 - Math.max(0, (h - .46) / .54);
    const gap = (1 - snap * snap) * 52 * D.z;
    if (g && g.beginPath) {
     // Massive menacing shadowed jaws slamming shut
     g.save(); g.globalAlpha = fade;
     [-1, 1].forEach((dir) => {
      const yBase = T.y + dir * (18 * D.z + gap);
      for (let i = -2; i <= 2; i++) {
       const fx = T.x + i * 25 * D.z;
       const fh = (Math.abs(i) === 1 ? 52 : i === 0 ? 38 : 32) * D.z;
       g.fillStyle = '#09040a';
       g.beginPath(); g.moveTo(fx - 12 * D.z, yBase); g.lineTo(fx, yBase - dir * fh); g.lineTo(fx + 12 * D.z, yBase); g.closePath(); g.fill();
       g.fillStyle = '#e2e8f0';
       g.beginPath(); g.moveTo(fx - 6 * D.z, yBase); g.lineTo(fx, yBase - dir * (fh * .84)); g.lineTo(fx + 6 * D.z, yBase); g.closePath(); g.fill();
      }
     });
     g.restore();
    }
    if (h >= .28) {
     const ih = D.clamp((h - .28) / .72), ifd = 1 - ih;
     D.flash(T.x, T.y, (34 + 104 * ih) * D.z, '#9333ea', ifd * .86);
     D.starburst(T.x, T.y, 16 * D.z, (52 + 72 * ih) * D.z, 10, '#fef08a', ih * .7, ifd * .85);
     D.speedlines(T.x, T.y, 20, '#c084fc', 24 * D.z, (84 + 148 * ih) * D.z, D.u * 1.2, ifd * .75, .2);
     D.ring(T.x, T.y, (20 + 114 * ih) * D.z, (14 + 72 * ih) * D.z, '#a855f7', D.u * 2.8, ifd);
    }
   }
  });
 },

 throatchop(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .74}px ${(R0.top - U0.top) * .74}px`, scale: '1.2 .85', filter: 'drop-shadow(0 0 22px #7e22ce)', offset: .42 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'Throat Chop', col: '#9333ea', dur: 1260, hitAt: .44, shake: 14, hitstop: 42 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#09040f', .34 * Math.sin(p * Math.PI));
   if (p >= .32) {
    const h = D.clamp((p - .32) / .68), fade = 1 - h;
    D.crescent(T.x, T.y - 6 * D.z, 62 * D.z, -.25 + h * .5, 1.8, '#4c1d95', '#e9d5ff', D.u * 5.2, fade);
    D.hdSpike(T.x - 68 * D.z, T.y - 6 * D.z, T.x + 68 * D.z, T.y - 6 * D.z, 8 * D.z, '#e9d5ff', '#9333ea', '#09040a', fade);
    D.flash(T.x, T.y - 6 * D.z, (28 + 86 * h) * D.z, '#a855f7', fade * .8);
    D.hdRing(T.x, T.y - 4 * D.z, (22 + 96 * h) * D.z, (12 + 48 * h) * D.z, '#a855f7', D.u * 2.4, fade);
    D.hdSmoke(T.x, T.y - 12 * D.z, (24 + 54 * h) * D.z, '#7e22ce', '#09040a', fade * .46);
    D.stamp('palmRight', T.x - 16 * D.z + h * 34 * D.z, T.y - 8 * D.z, 2.0, { '+': '#e9d5ff', '#': '#581c87', '-': '#09040a' }, fade, T.own);
   }
  });
 },

 bulletpunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .84}px ${(R0.top - U0.top) * .84}px`, scale: '1.26 .8', filter: 'drop-shadow(0 0 18px #e2e8f0)', offset: .34 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 920, 0);
  return runPixelFX(ctx, { label: 'Bullet Punch', col: '#cbd5e1', dur: 1120, hitAt: .34, shake: 14, hitstop: 30 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .44) {
    const q = D.clamp(p / .32);
    D.speedlines(T.x, T.y, 16, '#f8fafc', 28 * D.z, 155 * D.z, D.u, (1 - q * .3) * .55, Math.atan2(T.y - M.y, T.x - M.x));
    D.line(D.lerp(M.x, T.x, Math.max(0, q - .3)), D.lerp(M.y, T.y, Math.max(0, q - .3)), D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), '#e2e8f0', D.u * 2.5, 1 - q * .4);
   }
   [.28, .44, .58].forEach((t0, idx) => {
    if (p < t0 || p > t0 + .34) return;
    const h = (p - t0) / .34, f = 1 - h;
    const ox = (idx - 1) * 22 * D.z, oy = (idx === 1 ? -12 : 10) * D.z;
    D.flash(T.x + ox, T.y + oy, (22 + 64 * h) * D.z, '#e2e8f0', f * .8);
    D.crescent(T.x + ox, T.y + oy, 28 * D.z, idx * 1.6, 1.5, '#94a3b8', '#ffffff', D.u * 3.8, f);
    D.starburst(T.x + ox, T.y + oy, 8 * D.z, (28 + 38 * h) * D.z, 7, '#ffffff', idx + h, f * .85);
    D.stamp('fist', T.x + ox, T.y + oy, 2.2, { '+': '#ffffff', '#': '#94a3b8', '-': '#334155' }, f, T.own);
    D.ring(T.x + ox, T.y + oy, (14 + 78 * h) * D.z, (10 + 50 * h) * D.z, '#f8fafc', D.u * 2, f);
   });
  });
 },

 jetpunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .84}px ${(R0.top - U0.top) * .84}px`, scale: '1.26 .8', filter: 'drop-shadow(0 0 20px #38bdf8)', offset: .34 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 980, 0);
  return runPixelFX(ctx, { label: 'Jet Punch', col: '#0ea5e9', dur: 1220, hitAt: .34, shake: 16, hitstop: 38 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#0c4a6e', .3 * Math.sin(p * Math.PI));
   if (p < .48) {
    const q = D.clamp(p / .34), fade = 1 - q * .35;
    for (let i = 0; i < 6; i++) {
     const bq = Math.max(0, q - i * .08);
     D.disk(D.lerp(M.x, T.x, bq), D.lerp(M.y, T.y, bq) + Math.sin(i * 2 + p * 18) * 10 * D.z, (11 - i * 1.3) * D.z, i % 2 ? '#e0f2fe' : '#38bdf8', fade * (.9 - i * .12));
    }
    D.speedlines(T.x, T.y, 14, '#bae6fd', 26 * D.z, 138 * D.z, D.u, fade * .5, .1);
   }
   if (p >= .3) {
    const h = D.clamp((p - .3) / .7), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 104 * h) * D.z, '#38bdf8', fade * .86);
    D.starburst(T.x, T.y, 14 * D.z, (46 + 70 * h) * D.z, 10, '#e0f2fe', h * .9, fade * .82);
    D.stamp('fist', T.x, T.y, 2.6, { '+': '#ffffff', '#': '#0284c7', '-': '#0c4a6e' }, fade, T.own);
    D.ring(T.x, T.y, (18 + 114 * h) * D.z, (12 + 68 * h) * D.z, '#38bdf8', D.u * 2.8, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 82 * D.z * h, T.y + Math.sin(a) * 52 * D.z * h, 7.5 * D.z, i % 2 ? '#e0f2fe' : '#38bdf8', fade);
    }
   }
  });
 },

 acrobatics(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  const boosted = !!ctx.noItem;
  fxMoveAnim(ctx, u, [
   { translate: '0 0', rotate: '0deg', scale: '1' },
   { translate: `${(R0.left - U0.left) * .35}px ${(R0.top - U0.top) * .35 - 70}px`, rotate: '180deg', scale: '1.1 .9', offset: .26 },
   { translate: `${(R0.left - U0.left) * .82}px ${(R0.top - U0.top) * .82}px`, rotate: '360deg', scale: boosted ? '1.3 .78' : '1.2 .84', filter: boosted ? 'drop-shadow(0 0 26px #38bdf8) brightness(1.4)' : 'drop-shadow(0 0 14px #38bdf8)', offset: .5 },
   { translate: '0 0', rotate: '360deg', scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Acrobatics', col: boosted ? '#38bdf8' : '#7dd3fc', dur: 1280, hitAt: .48, shake: boosted ? 18 : 12, hitstop: boosted ? 44 : 28 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#082f49', (boosted ? .36 : .2) * Math.sin(p * Math.PI));
   // High-speed aerial somersault wind trail + translucent afterimage bursts
   if (p < .54) {
    const q = D.clamp(p / .5);
    for (let i = 1; i <= 3; i++) {
     const bq = Math.max(0, q - i * .12);
     const ax = D.lerp(M.x, T.x, bq), ay = D.lerp(M.y, T.y, bq) - Math.sin(bq * Math.PI) * 68 * D.z;
     D.ring(ax, ay, (18 + i * 6) * D.z, (18 + i * 6) * D.z, boosted ? '#e0f2fe' : '#7dd3fc', D.u * 1.8, (.58 - i * .15));
    }
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.flash(T.x, T.y, (32 + (boosted ? 120 : 88) * h) * D.z, boosted ? '#38bdf8' : '#bae6fd', fade * .86);
    D.crescent(T.x, T.y, (34 + 34 * h) * D.z, -0.5, 2.1, boosted ? '#0284c7' : '#38bdf8', '#ffffff', D.u * (boosted ? 6 : 4.2), fade);
    D.speedlines(T.x, T.y, boosted ? 22 : 14, '#e0f2fe', 22 * D.z, (78 + 135 * h) * D.z, D.u * 1.1, fade * .76, -.3);
    D.ring(T.x, T.y, (18 + (boosted ? 124 : 92) * h) * D.z, (12 + (boosted ? 76 : 56) * h) * D.z, '#bae6fd', D.u * 2.4, fade);
    for (let i = 0; i < (boosted ? 12 : 8); i++) {
     const a = (i / (boosted ? 12 : 8)) * Math.PI * 2;
     D.hdFeather(T.x + Math.cos(a) * 84 * D.z * h, T.y + Math.sin(a) * 58 * D.z * h, (boosted ? 16 : 14) * D.z, a + h * 3, '#ffffff', '#7dd3fc', '#0284c7', fade);
    }
   }
  });
 },

 heavyslam(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .4}px ${(R0.top - U0.top) * .4 - 92}px`, scale: '.9 1.15', offset: .28 },
   { translate: `${(R0.left - U0.left) * .84}px ${(R0.top - U0.top) * .84}px`, scale: '1.38 .68', filter: 'drop-shadow(0 0 16px #94a3b8)', offset: .52 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1220, 0);
  return runPixelFX(ctx, { label: 'Heavy Slam', col: '#94a3b8', dur: 1380, hitAt: .52, shake: 15 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.tintScreen('#0f172a', .22 * Math.sin(h * Math.PI));
    D.ring(T.x, T.y + 24 * D.z, (26 + 132 * h) * D.z, (12 + 48 * h) * D.z, '#e2e8f0', D.u * 2.8, fade);
    D.ring(T.x, T.y + 24 * D.z, (16 + 90 * h) * D.z, (8 + 32 * h) * D.z, '#64748b', D.u * 2.0, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('rock', T.x + Math.cos(a) * 78 * D.z * h, T.y + 14 * D.z + Math.sin(a) * 28 * D.z * h - Math.sin(h * Math.PI) * 26 * D.z, 1.2, { '+': '#e2e8f0', '#': '#64748b', '-': '#334155' }, fade);
    }
   }
  });
 },

 scaleshot(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Scale Shot', col: '#6366f1', dur: 1380, hitAt: .46, shake: 9 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   for (let i = 0; i < 5; i++) {
    const t0 = i * .09, q = D.clamp((p - t0) / .38);
    if (q <= 0 || q >= 1) continue;
    const sx = D.lerp(M.x, T.x, q) + Math.sin(q * Math.PI * 2 + i) * 18 * D.z;
    const sy = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 26 * D.z;
    D.stamp('crystal', sx, sy, 1.4, { '+': '#e0e7ff', '#': i % 2 ? '#6366f1' : '#38bdf8', '-': '#312e81' }, 1);
   }
   [.36, .48, .6, .72].forEach((t0) => {
    if (p < t0 || p > t0 + .28) return;
    const h = (p - t0) / .28, f = 1 - h;
    D.ring(T.x, T.y, (14 + 62 * h) * D.z, (10 + 42 * h) * D.z, '#818cf8', D.u * 1.6, f);
   });
  });
 },

 dragondance(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1', filter: 'none' },
   { translate: '-14px -14px', scale: '1.12 .9', filter: 'drop-shadow(0 0 18px #f97316)', offset: .28 },
   { translate: '14px -22px', scale: '1.16 .88', filter: 'drop-shadow(0 0 24px #6366f1) brightness(1.25)', offset: .58 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1320, 0);
  return runPixelFX(ctx, { label: 'Dragon Dance', col: '#6366f1', dur: 1440, hitAt: .52 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .3 * env);
   D.flash(M.x, M.y, 70 * D.z * env, '#6366f1', .48 * env);
   D.vortex(M.x, M.y + 26 * D.z, 58 * D.z, 20 * D.z, 2.8, '#818cf8', D.u * 2.6, env, p * 10);
   D.vortex(M.x, M.y + 20 * D.z, 46 * D.z, 16 * D.z, 2.4, '#f97316', D.u * 2, env, -p * 10);
   for (let i = 0; i < 8; i++) {
    const a = p * 9 + (i / 8) * Math.PI * 2;
    const dy = 26 * D.z - ((p * 1.4 + i * .12) % 1) * 92 * D.z;
    D.stamp(i % 2 ? 'flame' : 'star4', M.x + Math.cos(a) * 48 * D.z, M.y + dy, 1.35, { '+': '#fef08a', '#': i % 2 ? '#ef4444' : '#6366f1', '-': '#312e81' }, env);
   }
  });
 },

 roost(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: '0 8px', scale: '1.08 .92', filter: 'drop-shadow(0 0 14px #4ade80)', offset: .45 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Roost', col: '#4ade80', dur: 1260, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   for (let k = 0; k < 2; k++) {
    const r = ((p * 1.8 + k * .5) % 1) * 68 * D.z;
    D.ring(M.x, M.y + 22 * D.z, r, r * .4, k ? '#fef08a' : '#4ade80', D.u * 1.8, (1 - r / (68 * D.z)) * env);
   }
   for (let i = 0; i < 5; i++) {
    const ox = (i - 2) * 18 * D.z;
    D.stamp('feather', M.x + ox, M.y - 36 * D.z + p * 54 * D.z + Math.sin(p * 8 + i) * 8 * D.z, 1.15, { '+': '#fff', '#': '#bbf7d0', '-': '#16a34a' }, env);
   }
  });
 },

 strengthsap(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Strength Sap', col: '#4ade80', dur: 1380, hitAt: .55 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.ring(T.x, T.y, 48 * D.z * (1 - p * .35), 24 * D.z * (1 - p * .35), '#f472b6', D.u * 1.8, env);
   for (let i = 0; i < 8; i++) {
    const t0 = i * .06, q = D.clamp((p - t0) / .58);
    if (q <= 0 || q >= 1) continue;
    const ox = Math.sin(q * Math.PI * 3 + i) * 20 * D.z, oy = -Math.sin(q * Math.PI) * 32 * D.z;
    D.disk(D.lerp(T.x, M.x, q) + ox, D.lerp(T.y, M.y, q) + oy, 7 * D.z, i % 2 ? '#4ade80' : '#f472b6', 1);
   }
   if (p >= .58) {
    const h = D.clamp((p - .58) / .42), f = 1 - h;
    D.ring(M.x, M.y, (16 + 68 * h) * D.z, (10 + 38 * h) * D.z, '#86efac', D.u * 1.8, f);
   }
  });
 },

 haze(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Haze', col: '#94a3b8', dur: 1360, hitAt: .5 }, (D, p) => {
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#cbd5e1', .26 * env);
   for (let k = 0; k < 6; k++) {
    const dir = k % 2 ? -1 : 1;
    const y = (k + .8) * (D.H / 7);
    const x0 = dir > 0 ? D.lerp(-D.W * .4, D.W * .6, p) : D.lerp(D.W * 1.4, D.W * .4, p);
    D.line(x0 - 160 * D.z, y, x0 + 160 * D.z, y, k % 2 ? '#e2e8f0' : '#94a3b8', D.u * 5.5, env * .45);
   }
  });
 },

 psyshock(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Psyshock', col: '#e879f9', dur: 1360, hitAt: .54, shake: 11 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .5) {
    const q = p / .5;
    D.ring(D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), (16 + 24 * q) * D.z, (24 + 14 * q) * D.z, '#f0abfc', D.u * 1.8, .9);
   }
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), fade = 1 - Math.max(0, (h - .55) / .45);
    for (let i = 0; i < 6; i++) {
     const iq = D.clamp(h * 1.6 - i * .08);
     const ox = ((i % 3) - 1) * 26 * D.z, oy = (i < 3 ? -18 : 6) * D.z;
     D.stamp('crystal', T.x + ox, D.lerp(T.y - 72 * D.z, T.y + oy, Math.min(1, iq)), 1.35, { '+': '#fdf4ff', '#': '#e879f9', '-': '#86198f' }, fade);
    }
    if (p >= .5) {
     const ih = D.clamp((p - .5) / .5), f = 1 - ih;
     D.ring(T.x, T.y, (18 + 90 * ih) * D.z, (12 + 54 * ih) * D.z, '#e879f9', D.u * 2.2, f);
     D.stamp('bang', T.x, T.y, 1.5, { '#': '#fef08a' }, f);
    }
   }
  });
 },

 energyball(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Energy Ball', col: '#22c55e', dur: 1460, hitAt: .58, shake: 14, hitstop: 42 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#052e16', .24 * Math.sin(p * Math.PI));
   if (p < .34) {
    const q = p / .34;
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + q * 4;
     D.hdLeaf(M.x + Math.cos(a) * 48 * D.z * (1 - q), M.y + Math.sin(a) * 38 * D.z * (1 - q), 14 * D.z, '#dcfce7', '#22c55e', '#14532d', a, .95);
    }
    D.hdOrb(M.x, M.y, 26 * D.z * q, '#fef9c3', '#4ade80', '#15803d', 1);
   } else if (p < .64) {
    const q = D.clamp((p - .34) / .28);
    const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q);
    D.hdRing(bx, by, 34 * D.z, 22 * D.z, '#86efac', D.u * 2.2, .9);
    D.hdOrb(bx, by, 26 * D.z, '#fef9c3', '#22c55e', '#14532d', 1);
   }
   if (p >= .56) {
    const h = D.clamp((p - .56) / .44), fade = 1 - h;
    D.flash(T.x, T.y, (36 + 114 * h) * D.z, '#86efac', fade * .86);
    D.hdRing(T.x, T.y, (22 + 122 * h) * D.z, (12 + 72 * h) * D.z, '#4ade80', D.u * 2.8, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     if (i % 2) D.hdLeaf(T.x + Math.cos(a) * 82 * D.z * h, T.y + Math.sin(a) * 54 * D.z * h, 16 * D.z, '#dcfce7', '#4ade80', '#14532d', a + h * 4, fade);
     else D.hdStar(T.x + Math.cos(a) * 82 * D.z * h, T.y + Math.sin(a) * 54 * D.z * h, 14 * D.z, 4.8 * D.z, 4, '#fef9c3', '#4ade80', fade, p * 5 + i);
    }
   }
  });
 },

 lifedew(ctx, u, targets) {
  const found = (ctx.scene.querySelectorAll && Array.from(ctx.scene.querySelectorAll(u.classList && u.classList.contains('own') ? '.bx-mon.own' : '.bx-mon.foe'))) || [];
  const list = found.length ? found : [u];
  return runPixelFX(ctx, { label: 'Life Dew', col: '#38bdf8', dur: 1280, hitAt: .52 }, (D, p) => {
   const env = Math.sin(p * Math.PI);
   list.map(D.midOf).forEach((A) => {
    for (let i = 0; i < 6; i++) {
     const q = D.clamp(p * 1.35 - i * .07);
     if (q <= 0 || q >= 1) continue;
     const dx = ((i % 3) - 1) * 22 * D.z;
     D.disk(A.x + dx, D.lerp(A.y - 68 * D.z, A.y + 18 * D.z, q), 6 * D.z, i % 2 ? '#67e8f9' : '#86efac', Math.sin(q * Math.PI));
    }
    D.ring(A.x, A.y + 20 * D.z, (24 + 42 * p) * D.z, (12 + 18 * p) * D.z, '#4ade80', D.u * 1.8, env);
    D.stamp('star4', A.x, A.y - 24 * D.z * p, 1.35, { '+': '#fff', '#': '#67e8f9' }, env);
   });
  });
 },

 breakingswipe(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  const T0 = list[0], U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .55}px ${(R0.top - U0.top) * .55}px`, scale: '1.2 .84', rotate: '-20deg', filter: 'drop-shadow(0 0 18px #7c3aed)', offset: .36 },
   { translate: `${(R0.left - U0.left) * .62}px ${(R0.top - U0.top) * .62}px`, scale: '1.14 .9', rotate: '24deg', offset: .56 },
   { translate: '0 0', scale: '1', rotate: '0deg', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Breaking Swipe', col: '#7c3aed', dur: 1340, hitAt: .46, shake: 15, hitstop: 40 }, (D, p) => {
   const ts = list.map(D.midOf), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .34 * env);
   if (p >= .26 && p < .8) {
    const h = D.clamp((p - .26) / .54), fade = 1 - h;
    const minX = Math.min(...ts.map((t) => t.x)) - 68 * D.z, maxX = Math.max(...ts.map((t) => t.x)) + 68 * D.z;
    const cx = D.lerp(minX, maxX, h), cy = ts.reduce((s, t) => s + t.y, 0) / ts.length;
    D.crescent(cx, cy, 74 * D.z, 0.15, 2.3, '#6366f1', '#f472b6', D.u * 6.5, fade);
    D.crescent(cx - 14 * D.z, cy, 62 * D.z, 0.15, 2.0, '#38bdf8', '#ffffff', D.u * 3.5, fade * .8);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    ts.forEach((T) => {
     D.flash(T.x, T.y, (28 + 84 * h) * D.z, '#8b5cf6', fade * .8);
     D.starburst(T.x, T.y, 12 * D.z, (42 + 60 * h) * D.z, 8, '#f0abfc', h * .8, fade * .78);
     D.ring(T.x, T.y, (18 + 94 * h) * D.z, (12 + 54 * h) * D.z, '#a78bfa', D.u * 2.4, fade);
    });
   }
  });
 },

 clearsmog(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Clear Smog', col: '#c084fc', dur: 1420, hitAt: .52, shake: 8 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#3b0764', .26 * Math.sin(p * Math.PI));
   if (p < .6) {
    const q = D.clamp(p / .52);
    for (let i = 0; i < 16; i++) {
     const iq = D.clamp(q * 1.4 - i * .045);
     if (iq <= 0 || iq >= 1) continue;
     D.disk(D.lerp(M.x, T.x, iq) + Math.sin(iq * 9 + i) * 20 * D.z, D.lerp(M.y, T.y, iq) + Math.cos(iq * 7 + i) * 14 * D.z, (12 + (i % 3) * 6) * D.z, i % 2 ? '#e2e8f0' : '#a855f7', .62);
    }
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.vortex(T.x, T.y, (28 + 68 * h) * D.z, (18 + 38 * h) * D.z, 2.5, '#e2e8f0', D.u * 2.6, fade, p * 8);
    D.ring(T.x, T.y, (18 + 104 * h) * D.z, (12 + 64 * h) * D.z, '#c084fc', D.u * 2.2, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2 + h * 1.5;
     D.disk(T.x + Math.cos(a) * 74 * D.z * h, T.y + Math.sin(a) * 42 * D.z * h - h * 28 * D.z, 14 * D.z, i % 2 ? '#f1f5f9' : '#c084fc', fade * .62);
    }
   }
  });
 },

 foulplay(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .3}px ${(R0.top - U0.top) * .3 - 22}px`, opacity: .4, offset: .24 },
   { translate: `${(R0.left - U0.left) * .78}px ${(R0.top - U0.top) * .78}px`, scale: '1.24 .82', opacity: 1, filter: 'drop-shadow(0 0 24px #a855f7)', offset: .5 },
   { translate: '0 0', scale: '1', opacity: 1, filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Foul Play', col: '#7e22ce', dur: 1360, hitAt: .48, shake: 16, hitstop: 46 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#09040f', .38 * Math.sin(p * Math.PI));
   if (p >= .16 && p < .62) {
    const q = D.clamp((p - .16) / .46);
    D.vortex(T.x, T.y, 68 * D.z * (1 - q * .35), 26 * D.z * (1 - q * .35), 2.4, '#a855f7', D.u * 2.4, Math.sin(q * Math.PI), p * 10);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.crescent(T.x, T.y, 62 * D.z, Math.PI * .22, 1.8, '#581c87', '#e9d5ff', D.u * 5.2, fade);
    D.crescent(T.x, T.y, 62 * D.z, -Math.PI * .78, 1.8, '#7e22ce', '#f5d0fe', D.u * 5.2, fade);
    D.flash(T.x, T.y, (34 + 106 * h) * D.z, '#a855f7', fade * .82);
    D.hdGhostFace(T.x, T.y - 22 * D.z * h, (26 + 10 * h) * D.z, fade * .9);
    D.hdRing(T.x, T.y, (22 + 114 * h) * D.z, (12 + 62 * h) * D.z, '#c084fc', D.u * 2.8, fade);
    D.hdSmoke(T.x, T.y, (28 + 56 * h) * D.z, '#6b21a8', '#09040f', fade * .48);
   }
  });
 },

 facade(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', filter: 'none' },
   { scale: '1.15 .9', filter: 'brightness(1.5) drop-shadow(0 0 18px #f97316)', offset: .24 },
   { translate: `${(R0.left - U0.left) * .8}px ${(R0.top - U0.top) * .8}px`, scale: '1.26 .82', filter: 'brightness(1.8) drop-shadow(0 0 22px #ef4444)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Facade', col: '#fb923c', dur: 1280, hitAt: .48, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .46) {
    const q = p / .46;
    for (let i = 0; i < 6; i++) {
     const a = q * 10 + (i / 6) * Math.PI * 2;
     D.stamp('flame', M.x + Math.cos(a) * 44 * D.z, M.y + Math.sin(a) * 26 * D.z, 1.15, { '+': '#fef08a', '#': '#f97316', '-': '#b91c1c' }, Math.sin(q * Math.PI));
    }
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.ring(T.x, T.y, (20 + 102 * h) * D.z, (12 + 60 * h) * D.z, '#fdba74', D.u * 2.4, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp(i % 2 ? 'star4' : 'bang', T.x + Math.cos(a) * 72 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h, 1.35, { '+': '#fff', '#': '#fb923c' }, fade);
    }
   }
  });
 },

 beatup(ctx, u, targets) {
  const T0 = targets[0] || u;
  const hits = Math.max(1, Math.min(4, ctx.hitTotal || 4));
  return runPixelFX(ctx, { label: 'Beat Up', col: '#94a3b8', dur: 1480, hitAt: .24, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#09040f', .38 * Math.sin(p * Math.PI));
   // Distinct shadowy silhouettes striking rapidly from different angles before final strike
   const slots = [];
   for (let i = 0; i < hits; i++) slots.push((i / hits) * .72 + .08);
   slots.forEach((t0, idx) => {
    const dur = .24;
    if (p < t0 || p > t0 + dur) return;
    const h = (p - t0) / dur, fade = 1 - h;
    const ang = (idx / Math.max(1, hits)) * Math.PI * 2 + .5;
    const ox = Math.cos(ang) * 34 * D.z * (1 - h * .6), oy = Math.sin(ang) * 24 * D.z * (1 - h * .6);
    // Dark silhouette afterimage streak
    D.crescent(T.x, T.y, (34 + 26 * h) * D.z, ang + Math.PI, 1.6, idx === hits - 1 ? '#7c3aed' : '#312e81', '#e2e8f0', D.u * 4.4, fade);
    D.flash(T.x + ox * .5, T.y + oy * .5, (28 + 64 * h) * D.z, idx === hits - 1 ? '#a855f7' : '#64748b', fade * .78);
    D.hdSmoke(T.x + ox * .4, T.y + oy * .4, (22 + 34 * h) * D.z, '#581c87', '#09040f', fade * .45);
    D.stamp('fist', T.x + ox, T.y + oy, idx === hits - 1 ? 2.6 : 2.0, { '+': '#e2e8f0', '#': idx === hits - 1 ? '#7c3aed' : '#475569', '-': '#09040f' }, fade, idx % 2 === 1);
    D.starburst(T.x, T.y, 12, (26 + 44 * h) * D.z, (10 + 18 * h) * D.z, '#f8fafc', fade * .82, ang + h);
   });
   // Subtle shadow aura connecting attacker bench
   D.hdRing(M.x, M.y + 22 * D.z, (26 + 32 * Math.sin(p * Math.PI)) * D.z, (10 + 12 * Math.sin(p * Math.PI)) * D.z, '#7c3aed', D.u * 2.2, Math.sin(p * Math.PI) * .78);
  });
 },

 superfang(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .72}px ${(R0.top - U0.top) * .72}px`, scale: '1.2 .84', filter: 'drop-shadow(0 0 14px #f8fafc)', offset: .42 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1020, 0);
  return runPixelFX(ctx, { label: 'Super Fang', col: '#f8fafc', dur: 1180, hitAt: .46, shake: 12 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), snap = Math.min(1, h * 3.0), fade = 1 - Math.max(0, (h - .45) / .55);
    const gap = (1 - snap) * 44 * D.z;
    D.stamp('fang', T.x, T.y - 24 * D.z - gap, 2.7, { '+': '#ffffff', '#': '#cbd5e1', '-': '#475569' }, fade);
    D.stamp('fang', T.x, T.y + 24 * D.z + gap, 2.7, { '+': '#ffffff', '#': '#94a3b8', '-': '#334155' }, fade, true);
    if (h > .3) {
     D.line(T.x - 56 * D.z, T.y, T.x + 56 * D.z, T.y, '#ef4444', D.u * 2.2, fade);
     D.ring(T.x, T.y, (18 + 86 * h) * D.z, (12 + 52 * h) * D.z, '#f8fafc', D.u * 2.2, fade);
    }
   }
  });
 },

 recover(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { scale: '1', filter: 'none' },
   { scale: '1.08 .94', filter: 'brightness(1.4) drop-shadow(0 0 16px #4ade80)', offset: .5 },
   { scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Recover', col: '#4ade80', dur: 1260, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   for (let k = 0; k < 3; k++) {
    const r = ((p * 2 + k * .33) % 1) * 76 * D.z;
    D.ring(M.x, M.y + 22 * D.z, r, r * .4, k === 1 ? '#fef9c3' : '#4ade80', D.u * 1.8, (1 - r / (76 * D.z)) * env);
   }
   for (let i = 0; i < 6; i++) {
    const a = p * 4 + (i / 6) * Math.PI * 2;
    const ry = M.y + 24 * D.z - ((p * 1.3 + i * .16) % 1) * 74 * D.z;
    D.stamp('star4', M.x + Math.cos(a) * 38 * D.z, ry, 1.2, { '+': '#fff', '#': i % 2 ? '#86efac' : '#fde047' }, env);
   }
  });
 },

 bellydrum(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { scale: '1' },
   { scale: '1.22 .8', translate: '0 6px', offset: .18 },
   { scale: '.92 1.12', translate: '0 -8px', offset: .34 },
   { scale: '1.26 .78', translate: '0 6px', filter: 'drop-shadow(0 0 24px #ef4444)', offset: .52 },
   { scale: '1.14 1.12', translate: '0 -4px', filter: 'drop-shadow(0 0 28px #f97316) brightness(1.3)', offset: .76 },
   { scale: '1', translate: '0 0', filter: 'none' }
  ], 1320, 0);
  return runPixelFX(ctx, { label: 'Belly Drum', col: '#ef4444', dur: 1480, hitAt: .5, shake: 13 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#450a0a', .3 * env);
   [.16, .38, .6].forEach((t0, idx) => {
    if (p < t0 || p > t0 + .34) return;
    const h = (p - t0) / .34, f = 1 - h;
    D.flash(M.x, M.y + 8 * D.z, (28 + (idx * 18) + 44 * h) * D.z, idx === 2 ? '#fde047' : '#ef4444', f * .7);
    D.ring(M.x, M.y + 8 * D.z, (20 + (100 + idx * 24) * h) * D.z, (12 + (58 + idx * 14) * h) * D.z, idx === 2 ? '#fef08a' : '#ef4444', D.u * (2.2 + idx * .5), f);
    D.stamp(idx % 2 ? 'palmRight' : 'palmLeft', M.x + (idx % 2 ? 16 : -16) * D.z, M.y + 6 * D.z, 1.9, { '+': '#fecaca', '#': '#ef4444', '-': '#7f1d1d' }, f);
   });
   if (p >= .54) {
    const h = D.clamp((p - .54) / .46), f = 1 - h;
    D.pillar(M.x, M.y + 32 * D.z, 44 * D.z * f, 200 * D.z * Math.min(1, h * 2.4), '#ef4444', '#fef08a', .48 * f);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + h * 3;
     D.stamp('flame', M.x + Math.cos(a) * 62 * D.z * h, M.y - 32 * D.z * h, 1.45, { '+': '#fef08a', '#': '#ef4444', '-': '#991b1b' }, f);
    }
   }
  });
 },

 skillswap(ctx, u, targets) {
  const T0 = targets[0] || u;
  return runPixelFX(ctx, { label: 'Skill Swap', col: '#c084fc', dur: 1380, hitAt: .52 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0), env = Math.sin(p * Math.PI);
   for (let i = 0; i < 6; i++) {
    const t0 = i * .06, q = D.clamp((p - t0) / .58);
    if (q <= 0 || q >= 1) continue;
    const arc = Math.sin(q * Math.PI) * 48 * D.z;
    D.disk(D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q) - arc, 7 * D.z, '#e879f9', 1);
    D.disk(D.lerp(T.x, M.x, q), D.lerp(T.y, M.y, q) + arc, 7 * D.z, '#38bdf8', 1);
   }
   D.ring(M.x, M.y, 44 * D.z * env, 20 * D.z * env, '#38bdf8', D.u * 1.8, env);
   D.ring(T.x, T.y, 44 * D.z * env, 20 * D.z * env, '#e879f9', D.u * 1.8, env);
  });
 },

 trick(ctx, u, targets) {
  const T0 = targets[0] || u;
  return runPixelFX(ctx, { label: 'Trick', col: '#e879f9', dur: 1320, hitAt: .54 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0), env = Math.sin(p * Math.PI);
   const q = D.clamp(p / .78);
   const arc = Math.sin(q * Math.PI) * 62 * D.z;
   D.stamp('coin', D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q) - arc, 1.5, { '+': '#fef9c3', '#': '#facc15', '-': '#a16207' }, env);
   D.stamp('crystal', D.lerp(T.x, M.x, q), D.lerp(T.y, M.y, q) + arc, 1.4, { '+': '#fdf4ff', '#': '#e879f9', '-': '#7e22ce' }, env);
   if (p >= .45) {
    const h = D.clamp((p - .45) / .55), f = 1 - h;
    D.stamp('star4', M.x, M.y - 24 * D.z * h, 1.4, { '+': '#fff', '#': '#e879f9' }, f);
    D.stamp('star4', T.x, T.y - 24 * D.z * h, 1.4, { '+': '#fff', '#': '#facc15' }, f);
   }
  });
 },

 machpunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .86}px ${(R0.top - U0.top) * .86}px`, scale: '1.28 .78', filter: 'drop-shadow(0 0 20px #ef4444)', offset: .3 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 860, 0);
  return runPixelFX(ctx, { label: 'Mach Punch', col: '#ef4444', dur: 1080, hitAt: .32, shake: 15, hitstop: 36 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#450a0a', .26 * Math.sin(p * Math.PI));
   if (p < .42) {
    const q = D.clamp(p / .3);
    D.speedlines(T.x, T.y, 18, '#fef08a', 24 * D.z, 165 * D.z, D.u, (1 - q * .25) * .65, Math.atan2(T.y - M.y, T.x - M.x));
    D.line(D.lerp(M.x, T.x, Math.max(0, q - .35)), D.lerp(M.y, T.y, Math.max(0, q - .35)), D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), '#fef08a', D.u * 3.5, 1 - q * .3);
   }
   if (p >= .26) {
    const h = D.clamp((p - .26) / .74), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 98 * h) * D.z, '#ef4444', fade * .86);
    D.starburst(T.x, T.y, 16 * D.z, (46 + 70 * h) * D.z, 10, '#fef08a', h * .7, fade * .85);
    D.stamp('fist', T.x, T.y, 2.6, { '+': '#fef08a', '#': '#ef4444', '-': '#7f1d1d' }, fade, T.own);
    D.ring(T.x, T.y, (18 + 114 * h) * D.z, (12 + 66 * h) * D.z, '#fb923c', D.u * 2.6, fade);
    D.ring(T.x, T.y, (14 + 78 * h) * D.z, (9 + 46 * h) * D.z, '#ffffff', D.u * 1.6, fade);
   }
  });
 },

 quiverdance(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-10px -8px', scale: '1.08 .94', filter: 'drop-shadow(0 0 14px #f472b6)', offset: .28 },
   { translate: '10px -16px', scale: '1.12 .92', filter: 'drop-shadow(0 0 18px #4ade80)', offset: .6 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1240, 0);
  return runPixelFX(ctx, { label: 'Quiver Dance', col: '#4ade80', dur: 1360, hitAt: .52 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   for (let k = 0; k < 3; k++) {
    const r = ((p * 1.9 + k * .33) % 1) * 76 * D.z;
    D.ring(M.x, M.y + 20 * D.z, r, r * .42, k === 0 ? '#4ade80' : k === 1 ? '#f472b6' : '#fde047', D.u * 1.6, (1 - r / (76 * D.z)) * env);
   }
   for (let i = 0; i < 8; i++) {
    const a = p * 7 + (i / 8) * Math.PI * 2;
    const ry = M.y + 20 * D.z - ((p * 1.2 + i * .12) % 1) * 84 * D.z;
    D.stamp(i % 3 === 0 ? 'heart' : i % 3 === 1 ? 'star4' : 'feather', M.x + Math.cos(a) * 46 * D.z, ry, 1.15, { '+': '#fff', '#': i % 2 ? '#f472b6' : '#86efac' }, env);
   }
  });
 },

 iceshard(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Ice Shard', col: '#67e8f9', dur: 1020, hitAt: .44, shake: 11, hitstop: 28 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   const ang = Math.atan2(T.y - M.y, T.x - M.x) - Math.PI / 2;
   if (p < .5) {
    const q = D.clamp(p / .44);
    for (let i = 0; i < 3; i++) {
     const iq = D.clamp(q * 1.25 - i * .12);
     if (iq <= 0) continue;
     const ox = (i - 1) * 16 * D.z, oy = (i === 1 ? -12 : 10) * D.z;
     D.hdIcicle(D.lerp(M.x, T.x, iq) + ox, D.lerp(M.y, T.y, iq) + oy, 22 * D.z, ang, 1);
    }
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.flash(T.x, T.y, (24 + 72 * h) * D.z, '#7dd3fc', fade * .76);
    D.hdRing(T.x, T.y, (18 + 86 * h) * D.z, (10 + 48 * h) * D.z, '#bae6fd', D.u * 2.4, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.hdSnowflake(T.x + Math.cos(a) * 64 * D.z * h, T.y + Math.sin(a) * 42 * D.z * h, 10 * D.z, p * 6 + i, fade);
    }
   }
  });
 },

 nightslash(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.2 .84', filter: 'brightness(.7) drop-shadow(0 0 22px #a855f7)', offset: .4 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'Night Slash', col: '#7c3aed', dur: 1280, hitAt: .44, shake: 15, hitstop: 44 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), fade = 1 - h;
    D.tintScreen('#09040a', .42 * Math.sin(h * Math.PI));
    D.crescent(T.x, T.y, 68 * D.z, Math.PI * .22, 1.9, '#3b0764', '#f5d0fe', D.u * 5.6, fade);
    D.crescent(T.x, T.y, 64 * D.z, -Math.PI * .78, 1.9, '#7e22ce', '#e879f9', D.u * 4.8, fade);
    D.flash(T.x, T.y, (32 + 104 * h) * D.z, '#a855f7', fade * .84);
    D.starburst(T.x, T.y, 12, (24 + 92 * h) * D.z, (12 + 36 * h) * D.z, '#e9d5ff', fade * .82, h * 1.6);
    D.hdRing(T.x, T.y, (22 + 114 * h) * D.z, (12 + 64 * h) * D.z, '#c084fc', D.u * 2.8, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + h * 1.2;
     D.hdStar(T.x + Math.cos(a) * (24 + h * 72) * D.z, T.y + Math.sin(a) * (16 + h * 46) * D.z, 11 * D.z, 3.8 * D.z, 4, '#ffffff', '#e879f9', fade, p * 5 + i);
    }
   }
  });
 },

 mysticalfire(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Mystical Fire', col: '#ec4899', dur: 1380, hitAt: .56, shake: 9 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .58) {
    const q = D.clamp(p / .52);
    for (let i = 0; i < 6; i++) {
     const iq = D.clamp(q * 1.3 - i * .07);
     if (iq <= 0) continue;
     const a = iq * Math.PI * 3 + i * 1.1;
     D.stamp('flame', D.lerp(M.x, T.x, iq) + Math.cos(a) * 20 * D.z, D.lerp(M.y, T.y, iq) + Math.sin(a) * 14 * D.z, 1.35, { '+': '#fce7f3', '#': i % 2 ? '#ec4899' : '#f97316', '-': '#7e22ce' }, 1);
    }
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.ring(T.x, T.y, (18 + 88 * h) * D.z, (12 + 52 * h) * D.z, '#f472b6', D.u * 2, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + h * 4;
     D.stamp('flame', T.x + Math.cos(a) * 54 * D.z * h, T.y + Math.sin(a) * 32 * D.z * h - h * 20 * D.z, 1.25, { '+': '#fdf2f8', '#': '#ec4899', '-': '#701a75' }, fade);
    }
   }
  });
 },

 magmastorm(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Magma Storm', col: '#dc2626', dur: 1580, hitAt: .54, shake: 13 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#450a0a', .34 * env);
   for (let k = 0; k < 4; k++) {
    const r = (28 + k * 14) * D.z;
    D.ring(T.x, T.y + (1 - k) * 14 * D.z + Math.sin(p * 10 + k) * 6 * D.z, r, r * .4, k % 2 ? '#f97316' : '#dc2626', D.u * 2.4, env);
   }
   for (let i = 0; i < 10; i++) {
    const a = p * 9 + (i / 10) * Math.PI * 2;
    const fy = T.y + 24 * D.z - ((p * 1.4 + i * .1) % 1) * 92 * D.z;
    D.stamp('flame', T.x + Math.cos(a) * 48 * D.z, fy, 1.35, { '+': '#fef08a', '#': '#ea580c', '-': '#7f1d1d' }, env);
   }
  });
 },

 rocktomb(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Rock Tomb', col: '#a8a29e', dur: 1320, hitAt: .52, shake: 12 }, (D, p) => {
   const T = D.midOf(targets[0] || u);
   const offsets = [[-36, 12], [36, 12], [-18, -12], [18, -12], [0, 18]];
   const fade = p < .74 ? 1 : D.clamp((1 - p) / .26);
   offsets.forEach(([ox, oy], i) => {
    const t0 = i * .06, q = D.clamp((p - t0) / .38);
    if (q <= 0) return;
    const ry = D.lerp(T.y - 110 * D.z, T.y + oy * D.z, Math.min(1, q));
    D.stamp('rock', T.x + ox * D.z, ry, 1.65, { '+': '#e7e5e4', '#': '#78716c', '-': '#292524' }, fade);
   });
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), f = 1 - h;
    D.ring(T.x, T.y + 20 * D.z, (20 + 92 * h) * D.z, (10 + 38 * h) * D.z, '#d6d3d1', D.u * 2, f);
   }
  });
 },

 firepunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.22 .84', filter: 'drop-shadow(0 0 20px #f97316)', offset: .4 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'Fire Punch', col: '#f97316', dur: 1280, hitAt: .42, shake: 15, hitstop: 42 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#431407', .36 * Math.sin(p * Math.PI));
   if (p < .44) {
    const q = D.clamp(p / .4);
    D.vortex(D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), 34 * D.z, 22 * D.z, 2.2, '#f97316', D.u * 2.4, q * .9, p * 10);
   }
   if (p >= .34) {
    const h = D.clamp((p - .34) / .66), fade = 1 - h;
    D.flash(T.x, T.y, (34 + 104 * h) * D.z, '#f97316', fade * .86);
    D.crescent(T.x, T.y, (30 + 32 * h) * D.z, -0.45, 1.9, '#dc2626', '#fef08a', D.u * 4.8, fade);
    D.starburst(T.x, T.y, 14 * D.z, (46 + 72 * h) * D.z, 10, '#fef08a', h * .8, fade * .85);
    D.stamp('fist', T.x, T.y, 2.55, { '+': '#fef08a', '#': '#ea580c', '-': '#7f1d1d' }, fade, T.own);
    D.speedlines(T.x, T.y, 16, '#fdba74', 24 * D.z, (78 + 132 * h) * D.z, D.u * 1.1, fade * .72, .3);
    D.ring(T.x, T.y, (18 + 108 * h) * D.z, (12 + 66 * h) * D.z, '#fb923c', D.u * 2.6, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + h * 1.4;
     D.stamp('flame', T.x + Math.cos(a) * 78 * D.z * h, T.y + Math.sin(a) * 52 * D.z * h, 1.35, { '+': '#fef08a', '#': '#ef4444', '-': '#7f1d1d' }, fade);
    }
   }
  });
 },

 ragefist(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { scale: '1', filter: 'none' },
   { scale: '1.12 .92', filter: 'brightness(1.3) drop-shadow(0 0 16px #9333ea)', offset: .24 },
   { translate: `${(R0.left - U0.left) * .78}px ${(R0.top - U0.top) * .78}px`, scale: '1.26 .82', filter: 'drop-shadow(0 0 22px #ef4444)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Rage Fist', col: '#9333ea', dur: 1320, hitAt: .48, shake: 14 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .4) {
    const h = D.clamp((p - .4) / .6), fade = 1 - h;
    D.tintScreen('#1e1038', .36 * Math.sin(h * Math.PI));
    D.stamp('fist', T.x, T.y, 2.8, { '+': '#fca5a5', '#': '#7e22ce' }, fade, T.own);
    D.ring(T.x, T.y, (20 + 114 * h) * D.z, (14 + 70 * h) * D.z, '#ef4444', D.u * 2.5, fade);
    D.stamp('anger', T.x + 26 * D.z * h, T.y - 26 * D.z * h, 1.5, { '#': '#f87171' }, fade);
    D.stamp('spirit', T.x - 28 * D.z * h, T.y - 16 * D.z * h, 1.4, { '+': '#f5d0fe', '#': '#9333ea', '-': '#1e1038' }, fade);
   }
  });
 },

 finalgambit(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { scale: '1.16 .88', filter: 'brightness(1.8) drop-shadow(0 0 22px #ef4444)', offset: .26 },
   { translate: `${(R0.left - U0.left) * .88}px ${(R0.top - U0.top) * .88}px`, scale: '1.35 .76', filter: 'brightness(2.4) drop-shadow(0 0 26px #fef08a)', offset: .52 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1320, 0);
  return runPixelFX(ctx, { label: 'Final Gambit', col: '#ef4444', dur: 1480, hitAt: .52, shake: 16 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.tintScreen('#7f1d1d', .42 * Math.sin(h * Math.PI));
    D.disk(T.x, T.y, (22 + 88 * h) * D.z, '#ef4444', fade * .8);
    D.ring(T.x, T.y, (22 + 132 * h) * D.z, (14 + 84 * h) * D.z, '#fef08a', D.u * 2.8, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('star4', T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 60 * D.z * h, 1.5, { '+': '#fff', '#': '#ef4444' }, fade);
    }
   }
  });
 },

 curse(ctx, u, targets) {
  const ghost = !!ctx.isGhost;
  fxMoveAnim(ctx, u, ghost
   ? [{ scale: '1', filter: 'none' }, { scale: '1.08 .92', filter: 'brightness(.65) drop-shadow(0 0 22px #7c3aed)', offset: .48 }, { scale: '1', filter: 'none' }]
   : [{ scale: '1', filter: 'none' }, { scale: '1.22 .82', translate: '0 6px', filter: 'drop-shadow(0 0 20px #b45309)', offset: .5 }, { scale: '1', translate: '0 0', filter: 'none' }], 1220, 0);
  return runPixelFX(ctx, { label: 'Curse', col: ghost ? '#7c3aed' : '#b45309', dur: 1400, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   if (ghost) {
    D.tintScreen('#1e1038', .46 * env);
    D.vortex(M.x, M.y + 18 * D.z, 48 * D.z, 18 * D.z, 2.2, '#7c3aed', D.u * 2.2, env, p * 7);
    const q = D.clamp((p - .18) / .42);
    if (q > 0 && q < 1) D.stamp('skull', D.lerp(M.x, T.x, q), D.lerp(M.y - 20 * D.z, T.y, q) - Math.sin(q * Math.PI) * 44 * D.z, 1.5, { '+': '#e9d5ff', '#': '#7c3aed', '-': '#1e1038' }, 1);
    if (p >= .5) {
     const h = D.clamp((p - .5) / .5), f = 1 - h;
     D.ring(T.x, T.y + 24 * D.z, (24 + 68 * h) * D.z, (10 + 26 * h) * D.z, '#a855f7', D.u * 2.6, f);
     D.stamp('spirit', T.x, T.y - 14 * D.z - h * 26 * D.z, 1.55, { '+': '#e9d5ff', '#': '#6d28d9', '-': '#1e1038' }, f);
    }
   } else {
    // Non-Ghost grounded heavy stance (Atk/Def up, Spe down)
    D.tintScreen('#451a03', .28 * env);
    D.flash(M.x, M.y, 62 * D.z * env, '#b45309', .44 * env);
    for (let k = 0; k < 3; k++) {
     const r = ((p * 1.8 + k * .33) % 1) * 78 * D.z;
     D.ring(M.x, M.y + 24 * D.z, r, r * .36, k === 2 ? '#78716c' : '#d97706', D.u * 2.4, (1 - r / (78 * D.z)) * env);
    }
    D.stamp('shield', M.x, M.y - 18 * D.z * env, 1.5, { '+': '#fde68a', '#': '#b45309', '-': '#451a03' }, env * .85);
   }
  });
 },

 wildcharge(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .84}px ${(R0.top - U0.top) * .84}px`, scale: '1.26 .82', filter: 'drop-shadow(0 0 20px #facc15)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Wild Charge', col: '#facc15', dur: 1280, hitAt: .48, shake: 13 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .54) {
    const q = D.clamp(p / .48), sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q);
    D.line(M.x, M.y, sx, sy, '#facc15', D.u * 3.5, .9, 12 * D.z, 4);
    D.stamp('bolt', sx, sy, 1.8, { '+': '#fff', '#': '#fde047' }, .95);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.ring(T.x, T.y, (20 + 106 * h) * D.z, (12 + 64 * h) * D.z, '#fde047', D.u * 2.4, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.stamp('bolt', T.x + Math.cos(a) * 64 * D.z * h, T.y + Math.sin(a) * 44 * D.z * h, 1.35, { '+': '#fff', '#': '#facc15' }, fade);
    }
   }
  });
 },

 megahorn(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(U0.left - R0.left) * .16}px ${(U0.top - R0.top) * .16}px`, scale: '.92 1.08', offset: .2 },
   { translate: `${(R0.left - U0.left) * .82}px ${(R0.top - U0.top) * .82}px`, scale: '1.28 .8', filter: 'drop-shadow(0 0 18px #84cc16)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Megahorn', col: '#84cc16', dur: 1280, hitAt: .48, shake: 13 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .3) {
    const h = D.clamp((p - .3) / .7), fade = 1 - h;
    D.stamp('lance', T.x - 16 * D.z + h * 34 * D.z, T.y + 8 * D.z - h * 20 * D.z, 2.7, { '+': '#ecfccb', '#': '#84cc16', '-': '#3f6212' }, fade, T.own);
    D.ring(T.x, T.y, (18 + 98 * h) * D.z, (12 + 58 * h) * D.z, '#a3e635', D.u * 2.4, fade);
    D.stamp('bang', T.x + 18 * D.z, T.y - 16 * D.z * h, 1.5, { '#': '#fef08a' }, fade);
   }
  });
 },

 gigaimpact(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { scale: '1.16 .88', filter: 'brightness(1.5) drop-shadow(0 0 18px #f59e0b)', offset: .24 },
   { translate: `${(R0.left - U0.left) * .88}px ${(R0.top - U0.top) * .88}px`, scale: '1.36 .74', filter: 'brightness(2.0) drop-shadow(0 0 24px #a855f7)', offset: .52 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1360, 0);
  return runPixelFX(ctx, { label: 'Giga Impact', col: '#f59e0b', dur: 1520, hitAt: .52, shake: 16 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   if (p < .54) {
    const q = D.clamp(p / .5), sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q);
    D.line(M.x, M.y, sx, sy, '#a855f7', D.u * 6, .75);
    D.line(M.x, M.y, sx, sy, '#fde047', D.u * 3, .95);
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.tintScreen('#451a03', .36 * Math.sin(h * Math.PI));
    D.ring(T.x, T.y, (26 + 134 * h) * D.z, (16 + 78 * h) * D.z, '#f59e0b', D.u * 2.8, fade);
    D.ring(T.x, T.y, (16 + 96 * h) * D.z, (10 + 54 * h) * D.z, '#c084fc', D.u * 2.0, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('star4', T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 60 * D.z * h, 1.5, { '+': '#fff', '#': i % 2 ? '#fbbf24' : '#e879f9' }, fade);
    }
   }
  });
 },

 icehammer(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .5}px ${(R0.top - U0.top) * .5 - 64}px`, scale: '.92 1.14', offset: .26 },
   { translate: `${(R0.left - U0.left) * .8}px ${(R0.top - U0.top) * .8}px`, scale: '1.3 .76', filter: 'drop-shadow(0 0 18px #38bdf8)', offset: .5 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1180, 0);
  return runPixelFX(ctx, { label: 'Ice Hammer', col: '#38bdf8', dur: 1360, hitAt: .5, shake: 14 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .28 && p < .68) {
    const q = D.clamp((p - .28) / .22), fade = p < .54 ? 1 : D.clamp((.68 - p) / .14);
    D.stamp('cudgel', T.x, D.lerp(T.y - 72 * D.z, T.y + 6 * D.z, q), 2.7, { '+': '#e0f2fe', '#': '#38bdf8', '-': '#0369a1' }, fade, T.own);
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.tintScreen('#082f49', .28 * Math.sin(h * Math.PI));
    D.ring(T.x, T.y + 20 * D.z, (24 + 120 * h) * D.z, (12 + 48 * h) * D.z, '#bae6fd', D.u * 2.5, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp(i % 2 ? 'crystal' : 'flake', T.x + Math.cos(a) * 76 * D.z * h, T.y + Math.sin(a) * 46 * D.z * h, 1.35, { '+': '#fff', '#': '#38bdf8', '-': '#0369a1' }, fade);
    }
   }
  });
 },

 hammerarm(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .5}px ${(R0.top - U0.top) * .5 - 56}px`, scale: '.92 1.12', offset: .26 },
   { translate: `${(R0.left - U0.left) * .8}px ${(R0.top - U0.top) * .8}px`, scale: '1.3 .76', filter: 'drop-shadow(0 0 16px #f97316)', offset: .5 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Hammer Arm', col: '#ea580c', dur: 1320, hitAt: .5, shake: 14 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .28 && p < .68) {
    const q = D.clamp((p - .28) / .22), fade = p < .54 ? 1 : D.clamp((.68 - p) / .14);
    D.stamp('fist', T.x, D.lerp(T.y - 68 * D.z, T.y + 8 * D.z, q), 2.8, { '+': '#fed7aa', '#': '#ea580c' }, fade, T.own);
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.ring(T.x, T.y + 22 * D.z, (24 + 122 * h) * D.z, (12 + 48 * h) * D.z, '#fb923c', D.u * 2.6, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.stamp('rock', T.x + Math.cos(a) * 72 * D.z * h, T.y + 16 * D.z + Math.sin(a) * 28 * D.z * h - Math.sin(h * Math.PI) * 24 * D.z, 1.25, { '+': '#fde68a', '#': '#78716c', '-': '#292524' }, fade);
    }
    D.stamp('bang', T.x, T.y - 16 * D.z * h, 1.5, { '#': '#fef08a' }, fade);
   }
  });
 },

 upperhand(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76 + 10}px`, scale: '1.16 .88', filter: 'drop-shadow(0 0 14px #facc15)', offset: .36 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 940, 0);
  return runPixelFX(ctx, { label: 'Upper Hand', col: '#facc15', dur: 1120, hitAt: .42, shake: 10 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), fade = 1 - h;
    D.stamp('palmRight', T.x, T.y + 28 * D.z - h * 58 * D.z, 2.3, { '+': '#fef9c3', '#': '#f97316', '-': '#9a3412' }, fade, T.own);
    D.line(T.x, T.y + 34 * D.z, T.x, T.y - 52 * D.z * h, '#fef08a', D.u * 2.4, fade);
    D.ring(T.x, T.y - 12 * D.z, (16 + 84 * h) * D.z, (10 + 46 * h) * D.z, '#fde047', D.u * 2, fade);
    D.stamp('bang', T.x, T.y - 34 * D.z * h, 1.45, { '#': '#fef08a' }, fade);
   }
  });
 },

 poisonjab(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .8}px ${(R0.top - U0.top) * .8}px`, scale: '1.24 .82', filter: 'drop-shadow(0 0 20px #a855f7)', offset: .36 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1040, 0);
  return runPixelFX(ctx, { label: 'Poison Jab', col: '#a855f7', dur: 1260, hitAt: .4, shake: 14, hitstop: 40 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#2e1065', .34 * Math.sin(p * Math.PI));
   if (p < .4) {
    const q = D.clamp(p / .36);
    D.vortex(D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), 32 * D.z, 20 * D.z, 2.2, '#a855f7', D.u * 2.2, q, p * 10);
   }
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 96 * h) * D.z, '#a855f7', fade * .84);
    D.crescent(T.x, T.y, (30 + 30 * h) * D.z, -0.4, 1.9, '#9333ea', '#a3e635', D.u * 4.5, fade);
    D.starburst(T.x, T.y, 12 * D.z, (44 + 66 * h) * D.z, 9, '#f5d0fe', h * .8, fade * .8);
    D.stamp('fist', T.x, T.y, 2.5, { '+': '#f5d0fe', '#': '#9333ea', '-': '#3b0764' }, fade, T.own);
    D.speedlines(T.x, T.y, 16, '#d8b4fe', 22 * D.z, (78 + 132 * h) * D.z, D.u * 1.1, fade * .72, .25);
    D.ring(T.x, T.y, (16 + 104 * h) * D.z, (12 + 64 * h) * D.z, '#c084fc', D.u * 2.6, fade);
    for (let i = 0; i < 9; i++) {
     const a = (i / 9) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 76 * D.z * h, T.y + Math.sin(a) * 52 * D.z * h + h * h * 22 * D.z, (6 + (i % 2) * 3) * D.z, i % 3 === 0 ? '#a3e635' : '#d8b4fe', fade);
    }
   }
  });
 },

 slackoff(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: '0 8px', scale: '1.12 .88', filter: 'drop-shadow(0 0 14px #4ade80)', offset: .45 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Slack Off', col: '#4ade80', dur: 1260, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   for (let k = 0; k < 2; k++) {
    const r = ((p * 1.8 + k * .5) % 1) * 68 * D.z;
    D.ring(M.x, M.y + 22 * D.z, r, r * .4, k ? '#fef08a' : '#4ade80', D.u * 1.8, (1 - r / (68 * D.z)) * env);
   }
   for (let i = 0; i < 3; i++) {
    const q = D.clamp((p - i * .16) / .65);
    if (q <= 0 || q >= 1) continue;
    D.stamp('zzz', M.x + (14 + i * 12) * D.z, M.y - 18 * D.z - q * 48 * D.z, .9 + i * .2, { '#': i % 2 ? '#bbf7d0' : '#fef9c3' }, Math.sin(q * Math.PI));
   }
  });
 },

 drillrun(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', rotate: '0deg' },
   { translate: `${(R0.left - U0.left) * .84}px ${(R0.top - U0.top) * .84}px`, rotate: '720deg', scale: '1.3 .8', filter: 'drop-shadow(0 0 20px #d97706)', offset: .46 },
   { translate: '0 0', rotate: '720deg', scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Drill Run', col: '#d97706', dur: 1360, hitAt: .46, shake: 18, hitstop: 48 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#451a03', .28 * Math.sin(p * Math.PI));
   if (p < .54) {
    const q = D.clamp(p / .46), sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q);
    D.vortex(sx, sy, 34 * D.z, 46 * D.z, 3.2, '#f59e0b', D.u * 2.8, .92, p * 18);
    D.stamp('lance', sx, sy, 2.35, { '+': '#fef3c7', '#': '#b45309', '-': '#451a03' }, 1, T.own);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.flash(T.x, T.y, (34 + 104 * h) * D.z, '#f59e0b', fade * .84);
    D.cracks(T.x, T.y + 30 * D.z, 114 * D.z * Math.min(1, h * 2.4), 8, '#291507', fade);
    D.ring(T.x, T.y, (18 + 118 * h) * D.z, (12 + 64 * h) * D.z, '#fbbf24', D.u * 2.8, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('rock', T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 52 * D.z * h, 1.35, { '+': '#fde68a', '#': '#78716c', '-': '#292524' }, fade);
    }
   }
  });
 },

 toxic(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Toxic', col: '#9333ea', dur: 1460, hitAt: .52 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#2e1065', .38 * Math.sin(p * Math.PI));
   if (p < .56) {
    const q = D.clamp(p / .5);
    for (let i = 0; i < 5; i++) {
     const iq = D.clamp(q * 1.35 - i * .07);
     if (iq <= 0 || iq >= 1) continue;
     const bx = D.lerp(M.x, T.x, iq), by = D.lerp(M.y, T.y, iq) - Math.sin(iq * Math.PI) * (54 + (i % 2) * 18) * D.z;
     D.disk(bx, by, (12 + (i % 2) * 3) * D.z, i % 3 === 0 ? '#a3e635' : i % 2 ? '#c084fc' : '#6b21a8', .95);
     D.disk(bx - 3 * D.z, by - 3 * D.z, 4 * D.z, '#f5d0fe', .9);
    }
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.flash(T.x, T.y, (28 + 78 * h) * D.z, '#9333ea', fade * .72);
    D.vortex(T.x, T.y + 18 * D.z, (24 + 52 * h) * D.z, (10 + 18 * h) * D.z, 2.2, '#a3e635', D.u * 2.2, fade, p * 7);
    D.ring(T.x, T.y + 20 * D.z, (22 + 98 * h) * D.z, (10 + 38 * h) * D.z, '#a855f7', D.u * 2.6, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + h * 1.2;
     D.disk(T.x + Math.cos(a) * 56 * D.z * h, T.y + Math.sin(a) * 30 * D.z * h - h * 42 * D.z, (7 + (i % 2) * 3) * D.z, i % 3 === 0 ? '#a3e635' : '#e879f9', fade);
    }
    D.stamp('skull', T.x, T.y - 16 * D.z - h * 40 * D.z, 1.85, { '+': '#f5d0fe', '#': '#9333ea', '-': '#3b0764' }, fade);
   }
  });
 },

 shadowclaw(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.18 .86', filter: 'drop-shadow(0 0 14px #7c3aed)', offset: .4 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1020, 0);
  return runPixelFX(ctx, { label: 'Shadow Claw', col: '#7c3aed', dur: 1180, hitAt: .44, shake: 11 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), fade = 1 - h;
    D.tintScreen('#1e1038', .24 * Math.sin(h * Math.PI));
    [-16, 0, 16].forEach((off, i) => {
     const q = D.clamp(h * 1.8 - i * .12);
     if (q <= 0) return;
     D.line(T.x - 42 * D.z + off * D.z, T.y - 44 * D.z + off * D.z, D.lerp(T.x - 42 * D.z + off * D.z, T.x + 42 * D.z + off * D.z, q), D.lerp(T.y - 44 * D.z + off * D.z, T.y + 44 * D.z + off * D.z, q), '#09040a', D.u * 4, fade);
     D.line(T.x - 42 * D.z + off * D.z, T.y - 44 * D.z + off * D.z, D.lerp(T.x - 42 * D.z + off * D.z, T.x + 42 * D.z + off * D.z, q), D.lerp(T.y - 44 * D.z + off * D.z, T.y + 44 * D.z + off * D.z, q), '#a855f7', D.u * 1.8, fade);
    });
    D.ring(T.x, T.y, (16 + 82 * h) * D.z, (10 + 50 * h) * D.z, '#c084fc', D.u * 1.8, fade);
   }
  });
 },

 leafblade(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.2 .84', filter: 'drop-shadow(0 0 22px #22c55e)', offset: .4 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1080, 0);
  return runPixelFX(ctx, { label: 'Leaf Blade', col: '#22c55e', dur: 1280, hitAt: .44, shake: 15, hitstop: 44 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .26) {
    const h = D.clamp((p - .26) / .74), fade = 1 - h;
    D.crescent(T.x, T.y, 68 * D.z, -0.68, 2.0, '#15803d', '#fef9c3', D.u * 5.8, fade);
    D.flash(T.x, T.y, (32 + 104 * h) * D.z, '#86efac', fade * .84);
    D.starburst(T.x, T.y, 12, (24 + 92 * h) * D.z, (10 + 38 * h) * D.z, '#fef9c3', fade * .8, h * 1.4);
    D.hdRing(T.x, T.y, (20 + 106 * h) * D.z, (12 + 60 * h) * D.z, '#4ade80', D.u * 2.6, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.hdLeaf(T.x + Math.cos(a) * 78 * D.z * h, T.y + Math.sin(a) * 52 * D.z * h, 16 * D.z, '#dcfce7', '#4ade80', '#14532d', a + h * 4, fade);
    }
   }
  });
 },

 dragondarts(ctx, u, targets) {
  const list = targets.length ? targets : [u];
  return runPixelFX(ctx, { label: 'Dragon Darts', col: '#6366f1', dur: 1380, hitAt: .4, shake: 13, hitstop: 28 }, (D, p) => {
   const M = D.midOf(u), ts = list.map(D.midOf);
   D.tintScreen('#1e1b4b', .32 * Math.sin(p * Math.PI));
   [0, .26].forEach((t0, idx) => {
    const T = ts[idx % ts.length];
    if (p < t0) return;
    const q = D.clamp((p - t0) / .38);
    const ox = idx ? 16 * D.z : -16 * D.z;
    if (q < 1) {
     const dx_ = D.lerp(M.x, T.x, q) + ox, dy_ = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 38 * D.z;
     for (let t = 1; t <= 4; t++) {
      const tq = Math.max(0, q - t * .07);
      D.disk(D.lerp(M.x, T.x, tq) + ox, D.lerp(M.y, T.y, tq) - Math.sin(tq * Math.PI) * 38 * D.z, (9 - t * 1.6) * D.z, t % 2 ? '#a5f3fc' : '#6366f1', .75 - t * .15);
     }
     D.stamp('lance', dx_, dy_, 2.2, { '+': '#a5f3fc', '#': '#6366f1', '-': '#312e81' }, 1, T.own);
    }
    if (p >= t0 + .3 && p <= t0 + .7) {
     const h = (p - (t0 + .3)) / .4, f = 1 - h;
     D.flash(T.x, T.y, (26 + 78 * h) * D.z, '#818cf8', f * .8);
     D.starburst(T.x, T.y, 12 * D.z, (36 + 52 * h) * D.z, 8, '#a5f3fc', idx + h, f * .8);
     D.ring(T.x, T.y, (16 + 96 * h) * D.z, (10 + 56 * h) * D.z, '#818cf8', D.u * 2.4, f);
    }
   });
  });
 },

 storedpower(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Stored Power', col: '#e879f9', dur: 1460, hitAt: .58, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .38) {
    const q = p / .38;
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + q * 6;
     D.disk(M.x + Math.cos(a) * 54 * D.z * (1 - q), M.y + Math.sin(a) * 44 * D.z * (1 - q), 5 * D.z, i % 2 ? '#f0abfc' : '#38bdf8', .95);
    }
    D.disk(M.x, M.y, 24 * D.z * q, '#a855f7', .95);
    D.disk(M.x, M.y, 12 * D.z * q, '#ffffff', 1);
   } else if (p < .64) {
    const q = D.clamp((p - .38) / .24);
    D.line(M.x, M.y, D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), '#a855f7', D.u * 6, .88);
    D.line(M.x, M.y, D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), '#fef9c3', D.u * 2.5, 1);
   }
   if (p >= .54) {
    const h = D.clamp((p - .54) / .46), fade = 1 - h;
    D.tintScreen('#3b0764', .3 * Math.sin(h * Math.PI));
    D.ring(T.x, T.y, (20 + 108 * h) * D.z, (12 + 64 * h) * D.z, '#e879f9', D.u * 2.4, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('star4', T.x + Math.cos(a) * 74 * D.z * h, T.y + Math.sin(a) * 52 * D.z * h, 1.35, { '+': '#fff', '#': i % 2 ? '#f0abfc' : '#fde047' }, fade);
    }
   }
  });
 },

 doubleedge(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Double-Edge', col: '#f8fafc', dur: 1220, hitAt: .46, shake: 16 }, (D, p, tick) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   const dx = T.x - M.x, dy = T.y - M.y;
   if (p < .32) {
    const q = p / .32;
    D.ring(M.x, M.y, (18 + 38 * (1 - q)) * D.z, (12 + 24 * (1 - q)) * D.z, '#fde047', D.u * 2, .75);
    D.disk(M.x, M.y, 18 * D.z * q, '#ffffff', .8 * q);
   } else if (p < .56) {
    const q = D.clamp((p - .32) / .16);
    const px = D.lerp(M.x, T.x, q), py = D.lerp(M.y, T.y, q);
    for (let i = 0; i < 5; i++) {
     const back = q - i * .07; if (back < 0) continue;
     const tx = D.lerp(M.x, T.x, back), ty = D.lerp(M.y, T.y, back);
     D.line(tx - dx * .06, ty - dy * .06, tx, ty, i % 2 ? '#fb923c' : '#f8fafc', D.u * (5 - i * .7), 1 - i * .16);
    }
    D.disk(px, py, 22 * D.z, '#fef08a', .9);
    D.disk(px, py, 12 * D.z, '#ffffff', 1);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.tintScreen('#fff7ed', .35 * (1 - Math.min(1, h * 2.5)));
    D.ring(T.x, T.y, (20 + 110 * h) * D.z, (14 + 68 * h) * D.z, '#f8fafc', D.u * 3, fade);
    D.ring(T.x, T.y, (12 + 78 * h) * D.z, (8 + 50 * h) * D.z, '#fb923c', D.u * 2, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2 + .2, r = (18 + 86 * h) * D.z;
     D.stamp('star4', T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .72, 1.4, { '+': '#fff', '#': i % 2 ? '#fde047' : '#fb923c' }, fade);
    }
    // Recoil flash back at the user
    if (h > .22 && h < .7) {
     const rq = (h - .22) / .48, rf = Math.sin(rq * Math.PI);
     D.ring(M.x, M.y, (14 + 34 * rq) * D.z, (10 + 22 * rq) * D.z, '#f87171', D.u * 1.8, rf * .9);
     D.stamp('star4', M.x + ((tick % 3) - 1) * 14 * D.z, M.y - 8 * D.z, 1.1, { '+': '#fff', '#': '#ef4444' }, rf);
    }
   }
  });
 },

 gunkshot(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Gunk Shot', col: '#a855f7', dur: 1520, hitAt: .54, shake: 18, hitstop: 52 }, (D, p, tick) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), g = D.g;
   D.tintScreen('#2e1065', .34 * Math.sin(p * Math.PI));
   if (p < .58) {
    const q = D.clamp(p / .54);
    const arcY = -Math.sin(q * Math.PI) * 124 * D.z;
    const gx = D.lerp(M.x, T.x, q), gy = D.lerp(M.y, T.y, q) + arcY;
    for (let i = 1; i <= 7; i++) {
     const bq = Math.max(0, q - i * .05);
     const bx = D.lerp(M.x, T.x, bq), by = D.lerp(M.y, T.y, bq) - Math.sin(bq * Math.PI) * 124 * D.z;
     D.disk(bx + Math.sin(p * 20 + i) * 7 * D.z, by + (i % 2 ? 7 : -5) * D.z, (12 - i * 1.2) * D.z, i % 3 === 0 ? '#a3e635' : '#7e22ce', .82);
    }
    if (g && g.createRadialGradient) {
     const gr = g.createRadialGradient(bxOff(gx, -7 * D.z), bxOff(gy, -7 * D.z), 4 * D.z, gx, gy, 34 * D.z);
     gr.addColorStop(0, '#f5d0fe'); gr.addColorStop(.35, '#9333ea'); gr.addColorStop(.78, '#581c87'); gr.addColorStop(1, '#1e1b4b');
     g.save(); g.globalAlpha = 1; g.fillStyle = gr;
     g.beginPath(); g.arc(gx, gy, 34 * D.z, 0, Math.PI * 2); g.fill();
     g.fillStyle = '#a3e635'; g.beginPath(); g.arc(gx + 10 * D.z, gy - 8 * D.z, 7.5 * D.z, 0, Math.PI * 2); g.fill();
     g.fillStyle = '#4d7c0f'; g.beginPath(); g.arc(gx - 9 * D.z, gy + 10 * D.z, 6 * D.z, 0, Math.PI * 2); g.fill();
     g.restore();
    } else {
     D.disk(gx, gy, 28 * D.z, '#581c87', 1);
    }
   }
   function bxOff(v, o) { return v + o; }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.flash(T.x, T.y, (38 + 114 * h) * D.z, '#a855f7', fade * .84);
    D.starburst(T.x, T.y, 16 * D.z, (52 + 76 * h) * D.z, 10, '#a3e635', h * .7, fade * .76);
    D.cracks(T.x, T.y + 32 * D.z, 104 * D.z * Math.min(1, h * 2.2), 7, '#3b0764', fade * .85);
    D.ring(T.x, T.y + 18 * D.z, (24 + 128 * h) * D.z, (12 + 56 * h) * D.z, '#a3e635', D.u * 3, fade);
    for (let i = 0; i < 16; i++) {
     const a = (i / 16) * Math.PI * 2 + (tick % 2) * .04;
     const dist = (18 + 94 * h) * D.z;
     const dy = dist * .52 + h * h * 42 * D.z;
     D.disk(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dy, (6 + (i % 3) * 3) * D.z, i % 3 === 0 ? '#a3e635' : '#c084fc', fade);
    }
    D.stamp('skull', T.x, T.y - 24 * D.z * h, 1.35, { '+': '#e9d5ff', '#': '#7e22ce' }, fade * .95);
   }
  });
 },

 lightofruin(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Light of Ruin', col: '#f9a8d4', dur: 1580, hitAt: .56, shake: 18 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .34) {
    const q = p / .34;
    D.tintScreen('#4c0519', .22 * q);
    D.ring(M.x, M.y, (86 - 58 * q) * D.z, (58 - 38 * q) * D.z, '#f472b6', D.u * 2.2, q);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + q * 5, r = (1 - q) * 80 * D.z;
     D.stamp('star4', M.x + Math.cos(a) * r, M.y + Math.sin(a) * r * .7, 1.2, { '+': '#fff', '#': '#f472b6' }, q);
    }
    D.disk(M.x, M.y, 26 * D.z * q, '#f9a8d4', 1);
    D.disk(M.x, M.y, 13 * D.z * q, '#ffffff', 1);
   } else if (p < .78) {
    const q = D.clamp((p - .34) / .22), fade = 1 - D.clamp((p - .62) / .16);
    const ex = D.lerp(M.x, T.x, q), ey = D.lerp(M.y, T.y, q);
    D.tintScreen('#fdf2f8', .32 * fade);
    D.line(M.x, M.y, ex, ey, '#be185d', D.u * 9, fade * .6);
    D.line(M.x, M.y, ex, ey, '#f472b6', D.u * 5.2, fade * .9);
    D.line(M.x, M.y, ex, ey, '#ffffff', D.u * 2.2, fade);
   }
   if (p >= .54) {
    const h = D.clamp((p - .54) / .46), fade = 1 - h;
    D.ring(T.x, T.y, (22 + 135 * h) * D.z, (14 + 88 * h) * D.z, '#f472b6', D.u * 3, fade);
    D.ring(T.x, T.y, (12 + 92 * h) * D.z, (8 + 60 * h) * D.z, '#ffffff', D.u * 2, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2;
     D.stamp('star4', T.x + Math.cos(a) * 102 * D.z * h, T.y + Math.sin(a) * 70 * D.z * h, 1.5, { '+': '#fff', '#': i % 2 ? '#f472b6' : '#fde047' }, fade);
    }
    if (h > .28 && h < .78) {
     const rq = (h - .28) / .5, rf = Math.sin(rq * Math.PI);
     D.ring(M.x, M.y, (16 + 38 * rq) * D.z, (10 + 24 * rq) * D.z, '#fb7185', D.u * 2, rf * .85);
    }
   }
  });
 },

 originpulse(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Origin Pulse', col: '#38bdf8', dur: 1580, hitAt: .54, shake: 16 }, (D, p) => {
   const M = D.midOf(u), ts = targets.length ? targets.map((t) => D.midOf(t)) : [M];
   D.tintScreen('#0c4a6e', .34 * Math.sin(p * Math.PI));
   if (p < .34) {
    const q = p / .34;
    D.disk(M.x, M.y, (16 + 26 * q) * D.z, '#0284c7', .85 * q);
    D.ring(M.x, M.y, (20 + 60 * q) * D.z, (10 + 28 * q) * D.z, '#7dd3fc', D.u * 2.4, q);
   }
   ts.forEach((T, ti) => {
    const st = .2 + ti * .08;
    if (p >= st && p < .88) {
     const q = D.clamp((p - st) / .34), fade = 1 - D.clamp((p - st - .34) / .32);
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q);
     D.line(M.x, M.y, bx, by, '#0369a1', D.u * 8, fade * .65);
     D.line(M.x, M.y, bx, by, '#38bdf8', D.u * 4.2, fade * .95);
     D.line(M.x, M.y, bx, by, '#e0f2fe', D.u * 1.8, fade);
     D.disk(bx, by, 18 * D.z * fade, '#7dd3fc', fade);
     D.disk(bx, by, 9 * D.z * fade, '#ffffff', fade);
    }
    if (p >= st + .28) {
     const h = D.clamp((p - st - .28) / .44), fade = 1 - h;
     D.ring(T.x, T.y, (16 + 104 * h) * D.z, (10 + 54 * h) * D.z, '#38bdf8', D.u * 2.6, fade);
     D.ring(T.x, T.y, (10 + 70 * h) * D.z, (6 + 34 * h) * D.z, '#e0f2fe', D.u * 1.8, fade);
     for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      D.disk(T.x + Math.cos(a) * 66 * D.z * h, T.y + Math.sin(a) * 40 * D.z * h, (6 + (i % 2) * 3) * D.z, i % 2 ? '#e0f2fe' : '#0ea5e9', fade);
     }
    }
   });
  });
 },

 eruption(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Eruption', col: '#f97316', dur: 1620, hitAt: .56, shake: 18 }, (D, p, tick) => {
   const M = D.midOf(u), ts = targets.length ? targets.map((t) => D.midOf(t)) : [M];
   D.tintScreen('#431407', .38 * Math.sin(p * Math.PI));
   if (p < .38) {
    const q = p / .38;
    const h = 150 * D.z * q;
    D.rect(M.x - 24 * D.z, M.y - h, 48 * D.z, h + 16 * D.z, '#dc2626', .88);
    D.rect(M.x - 14 * D.z, M.y - h, 28 * D.z, h + 12 * D.z, '#f97316', .95);
    D.rect(M.x - 6 * D.z, M.y - h, 12 * D.z, h + 8 * D.z, '#fef08a', 1);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + q * 2;
     D.disk(M.x + Math.cos(a) * 32 * D.z * q, M.y - h - 18 * D.z * q, 7 * D.z, i % 2 ? '#f97316' : '#fef08a', .95);
    }
   }
   if (p >= .28) {
    const q = D.clamp((p - .28) / .38);
    ts.forEach((T, ti) => {
     for (let i = 0; i < 5; i++) {
      const lq = D.clamp((q - i * .08 - ti * .06) / .52);
      if (lq <= 0 || lq >= 1) continue;
      const sx = M.x + (i - 2) * 18 * D.z;
      const px = D.lerp(sx, T.x + (i - 2) * 14 * D.z, lq);
      const py = D.lerp(M.y - 95 * D.z, T.y, lq) - Math.sin(lq * Math.PI) * (58 + i * 10) * D.z;
      D.disk(px, py, (11 + (i % 2) * 3) * D.z, '#7c2d12', 1);
      D.disk(px, py, (8 + (i % 2) * 2) * D.z, '#f97316', 1);
      D.disk(px - 2 * D.z, py - 2 * D.z, 4 * D.z, '#fef08a', 1);
     }
    });
   }
   if (p >= .52) {
    const h = D.clamp((p - .52) / .48), fade = 1 - h;
    ts.forEach((T) => {
     D.ring(T.x, T.y, (18 + 96 * h) * D.z, (12 + 58 * h) * D.z, '#f97316', D.u * 2.6, fade);
     D.stamp('flame', T.x + ((tick % 3) - 1) * 10 * D.z, T.y - 24 * D.z * h, 1.8, { '+': '#fef08a', '#': '#ea580c' }, fade);
     for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      D.disk(T.x + Math.cos(a) * 62 * D.z * h, T.y + Math.sin(a) * 38 * D.z * h, 6 * D.z, i % 2 ? '#ef4444' : '#fde047', fade);
     }
    });
   }
  });
 },

 mistball(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Mist Ball', col: '#e2e8f0', dur: 1380, hitAt: .56, shake: 10 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .34) {
    const q = p / .34;
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + q * 4;
     D.disk(M.x + Math.cos(a) * 44 * D.z * (1 - q), M.y + Math.sin(a) * 32 * D.z * (1 - q), 9 * D.z, '#f1f5f9', q * .75);
    }
    D.disk(M.x, M.y, 18 * D.z * q, '#f5d0fe', .9);
    D.disk(M.x, M.y, 11 * D.z * q, '#ffffff', 1);
   } else if (p < .62) {
    const q = D.clamp((p - .34) / .24);
    const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 24 * D.z;
    for (let i = 1; i <= 4; i++) {
     const bq = Math.max(0, q - i * .07);
     D.disk(D.lerp(M.x, T.x, bq), D.lerp(M.y, T.y, bq) - Math.sin(bq * Math.PI) * 24 * D.z, (14 - i * 2) * D.z, i % 2 ? '#e9d5ff' : '#f8fafc', .55);
    }
    D.disk(bx, by, 20 * D.z, '#f0abfc', .9);
    D.disk(bx, by, 13 * D.z, '#ffffff', 1);
   }
   if (p >= .54) {
    const h = D.clamp((p - .54) / .46), fade = 1 - h;
    D.tintScreen('#f8fafc', .24 * Math.sin(h * Math.PI));
    D.disk(T.x, T.y, (18 + 68 * h) * D.z, '#f1f5f9', fade * .72);
    D.ring(T.x, T.y, (18 + 92 * h) * D.z, (12 + 60 * h) * D.z, '#e879f9', D.u * 2, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 68 * D.z * h, T.y + Math.sin(a) * 44 * D.z * h, (8 + (i % 3) * 3) * D.z, i % 2 ? '#e2e8f0' : '#f5d0fe', fade * .85);
    }
   }
  });
 },

 lusterpurge(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Luster Purge', col: '#fde047', dur: 1460, hitAt: .54, shake: 13 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .32) {
    const q = p / .32;
    D.tintScreen('#fef9c3', .2 * q);
    D.disk(M.x, M.y, 24 * D.z * q, '#fde047', .9);
    D.disk(M.x, M.y, 12 * D.z * q, '#ffffff', 1);
    D.stamp('star4', M.x, M.y, 1.5 * q, { '+': '#fff', '#': '#facc15' }, q);
   } else if (p < .76) {
    const q = D.clamp((p - .32) / .22), fade = 1 - D.clamp((p - .58) / .18);
    const ex = D.lerp(M.x, T.x, q), ey = D.lerp(M.y, T.y, q);
    D.line(M.x, M.y, ex, ey, '#38bdf8', D.u * 7.5, fade * .55);
    D.line(M.x, M.y, ex, ey, '#fde047', D.u * 4.4, fade * .9);
    D.line(M.x, M.y, ex, ey, '#ffffff', D.u * 2, fade);
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.tintScreen('#ffffff', .34 * (1 - Math.min(1, h * 2.2)));
    D.ring(T.x, T.y, (18 + 118 * h) * D.z, (12 + 74 * h) * D.z, '#fde047', D.u * 2.6, fade);
    D.ring(T.x, T.y, (10 + 82 * h) * D.z, (7 + 52 * h) * D.z, '#7dd3fc', D.u * 2, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     D.stamp('star4', T.x + Math.cos(a) * 88 * D.z * h, T.y + Math.sin(a) * 60 * D.z * h, 1.4, { '+': '#fff', '#': i % 2 ? '#fde047' : '#38bdf8' }, fade);
    }
   }
  });
 },

 watershuriken(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Water Shuriken', col: '#38bdf8', dur: 1240, hitAt: .42, shake: 11, hitstop: 32 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   for (let i = 0; i < 3; i++) {
    const st = i * .16, q = D.clamp((p - st) / .38);
    if (q <= 0 || q >= 1) continue;
    const sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q) + (i - 1) * 16 * D.z * Math.sin(q * Math.PI);
    D.hdDroplet(sx - (T.x - M.x) * .08, sy - (T.y - M.y) * .08, 8 * D.z, Math.atan2(T.y - M.y, T.x - M.x) + Math.PI / 2, '#e0f2fe', '#0284c7', .72);
    D.hdStar(sx, sy, 22 * D.z, 8 * D.z, 4, '#e0f2fe', '#0ea5e9', 1, p * 28 + i * 2);
    if (q > .76) {
     const h = (q - .76) / .24, f = 1 - h;
     D.hdSplash(T.x + (i - 1) * 12 * D.z, T.y + 8 * D.z, 64 * D.z, h, '#38bdf8', f);
     D.hdBubble(T.x + (i - 1) * 20 * D.z, T.y - h * 26 * D.z, 8 * D.z, '#7dd3fc', f);
    }
   }
  });
 },

 brickbreak(ctx, u, targets) {
  const broke = !!ctx.screensBroken;
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.22 .82', filter: 'drop-shadow(0 0 18px #fb923c)', offset: .42 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1080, 0);
  return runPixelFX(ctx, { label: 'Brick Break', col: '#fb923c', dur: broke ? 1420 : 1220, hitAt: .44, shake: broke ? 20 : 15, hitstop: broke ? 52 : 36 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#431407', .26 * Math.sin(p * Math.PI));
   if (p < .44) {
    const q = p / .44;
    const fy = D.lerp(T.y - 118 * D.z, T.y - 8 * D.z, q * q);
    D.line(T.x, T.y - 124 * D.z, T.x, fy, '#fde047', D.u * 3, .72 * q);
    D.stamp('palmRight', T.x, fy, 2.35, { '+': '#fff', '#': '#fb923c', '-': '#9a3412' }, 1);
   }
   if (p >= .4) {
    const h = D.clamp((p - .4) / .6), fade = 1 - h;
    D.flash(T.x, T.y, (34 + 104 * h) * D.z, '#fb923c', fade * .86);
    D.starburst(T.x, T.y, 14 * D.z, (46 + 68 * h) * D.z, 10, '#fef08a', h * .7, fade * .85);
    D.cracks(T.x, T.y + 30 * D.z, 92 * D.z * Math.min(1, h * 2.2), 7, '#431407', fade * .85);
    D.ring(T.x, T.y, (18 + 108 * h) * D.z, (12 + 64 * h) * D.z, '#f97316', D.u * 2.8, fade);
    // Stone-like fragments from the physical karate chop
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + .2;
     D.stamp('rock', T.x + Math.cos(a) * 82 * D.z * h, T.y + Math.sin(a) * 44 * D.z * h + h * h * 36 * D.z, 1.1, { '+': '#fed7aa', '#': '#9a3412', '-': '#431407' }, fade);
    }
    // Translucent glass barrier shards ONLY when a screen was actually shattered!
    if (broke) {
     for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + .3;
      const dist = (22 + 128 * h) * D.z;
      D.hexFill(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dist * .68 + h * h * 46 * D.z, 10 * D.z, i % 2 ? '#fde047' : '#7dd3fc', fade * .9);
     }
    }
   }
  });
 },

 coil(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Coil', col: '#c084fc', dur: 1380, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#2e1065', .26 * env);
   D.flash(M.x, M.y, 64 * D.z * env, '#a855f7', .38 * env);
   D.vortex(M.x, M.y + 30 * D.z, 54 * D.z, 18 * D.z, 3.2, '#c084fc', D.u * 2.8, env, p * 9);
   for (let turn = 0; turn < 3; turn++) {
    const phase = p * 9 + turn * 2.1;
    const ry = M.y + 38 * D.z - turn * 24 * D.z - p * 22 * D.z;
    const rx = (50 - turn * 6) * D.z;
    D.ring(M.x, ry, rx, 14 * D.z, turn === 1 ? '#f5d0fe' : turn % 2 ? '#c084fc' : '#9333ea', D.u * 2.8, env * .92);
    const gx = M.x + Math.cos(phase) * rx, gy = ry + Math.sin(phase) * 14 * D.z;
    D.flash(gx, gy, 18 * D.z, '#fde047', env * .9);
   }
   for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + p * 5;
    D.stamp('star4', M.x + Math.cos(a) * 44 * D.z, M.y - 44 * D.z * p, 1.25, { '+': '#fff', '#': '#d8b4fe' }, env);
   }
  });
 },

 volttackle(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Volt Tackle', col: '#facc15', dur: 1380, hitAt: .5, shake: 18 }, (D, p, tick) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   const dx = T.x - M.x, dy = T.y - M.y;
   if (p < .28) {
    const q = p / .28;
    D.tintScreen('#422006', .24 * q);
    D.ring(M.x, M.y, (18 + 38 * (1 - q)) * D.z, (12 + 24 * (1 - q)) * D.z, '#facc15', D.u * 2.4, q);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + q * 8;
     D.line(M.x + Math.cos(a) * 44 * D.z, M.y + Math.sin(a) * 32 * D.z, M.x, M.y, i % 2 ? '#fef08a' : '#38bdf8', D.u * 1.6, q, 7 * D.z, tick + i);
    }
   } else if (p < .56) {
    const q = D.clamp((p - .28) / .22);
    const px = D.lerp(M.x, T.x, q), py = D.lerp(M.y, T.y, q);
    D.tintScreen('#fef08a', .22 * Math.sin(q * Math.PI));
    for (let i = 0; i < 5; i++) {
     const back = Math.max(0, q - i * .08);
     const bx = D.lerp(M.x, T.x, back), by = D.lerp(M.y, T.y, back);
     D.line(bx - dx * .07, by - dy * .07, bx, by, i % 2 ? '#38bdf8' : '#facc15', D.u * (5.5 - i * .7), 1 - i * .16, 8 * D.z, tick + i);
    }
    D.disk(px, py, 26 * D.z, '#facc15', .95);
    D.disk(px, py, 14 * D.z, '#ffffff', 1);
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.tintScreen('#fef9c3', .36 * (1 - Math.min(1, h * 2.6)));
    D.ring(T.x, T.y, (20 + 124 * h) * D.z, (14 + 78 * h) * D.z, '#facc15', D.u * 3, fade);
    D.ring(T.x, T.y, (12 + 88 * h) * D.z, (8 + 56 * h) * D.z, '#38bdf8', D.u * 2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + .2;
     D.line(T.x, T.y, T.x + Math.cos(a) * 105 * D.z * h, T.y + Math.sin(a) * 70 * D.z * h, i % 2 ? '#ffffff' : '#facc15', D.u * 2, fade, 10 * D.z, tick + i);
    }
    if (h > .22 && h < .72) {
     const rq = (h - .22) / .5, rf = Math.sin(rq * Math.PI);
     D.ring(M.x, M.y, (14 + 36 * rq) * D.z, (10 + 22 * rq) * D.z, '#fbbf24', D.u * 1.8, rf * .9);
    }
   }
  });
 },

 headlongrush(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Headlong Rush', col: '#d97706', dur: 1320, hitAt: .48, shake: 20 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .48) {
    const q = D.clamp(p / .46);
    const px = D.lerp(M.x, T.x, q), py = D.lerp(M.y, T.y, q);
    D.tintScreen('#451a03', .24 * q);
    // Heavy dust plumes & earth shock streaks trailing user
    for (let i = 1; i <= 6; i++) {
     const bq = Math.max(0, q - i * .07);
     D.disk(D.lerp(M.x, T.x, bq), D.lerp(M.y, T.y, bq) + 18 * D.z, (16 - i * 1.5) * D.z, i % 2 ? '#92400e' : '#d6d3d1', .75);
    }
    D.disk(px, py, 26 * D.z, '#b45309', .85);
    D.stamp('fist', px, py, 2.1, { '+': '#fef3c7', '#': '#d97706', '-': '#78350f' }, 1);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.tintScreen('#fef3c7', .26 * (1 - Math.min(1, h * 3)));
    D.ring(T.x, T.y + 18 * D.z, (24 + 132 * h) * D.z, (10 + 44 * h) * D.z, '#d97706', D.u * 3.2, fade);
    D.ring(T.x, T.y, (18 + 98 * h) * D.z, (12 + 64 * h) * D.z, '#ef4444', D.u * 2.2, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2 + .4;
     const dist = (16 + 88 * h) * D.z;
     D.rect(T.x + Math.cos(a) * dist - 6 * D.z, T.y + Math.sin(a) * dist * .6 + h * h * 34 * D.z, 12 * D.z, 10 * D.z, i % 2 ? '#78350f' : '#a8a29e', fade);
    }
    D.stamp('star4', T.x, T.y, 1.9, { '+': '#fff', '#': '#f59e0b' }, fade);
   }
  });
 },

 roaroftime(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Roar of Time', col: '#38bdf8', dur: 1780, hitAt: .56, shake: 20 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#0f172a', .62 * env);
   // Giant spinning temporal clock ring centered on user
   const cR = (30 + 68 * Math.min(1, p * 2.2)) * D.z;
   D.ring(M.x, M.y, cR, cR * .72, '#38bdf8', D.u * 2.4, env * .9);
   D.ring(M.x, M.y, cR * .72, cR * .5, '#c084fc', D.u * 1.8, env * .85);
   for (let h = 0; h < 12; h++) {
    const a = (h / 12) * Math.PI * 2 + p * 3.5;
    D.line(M.x + Math.cos(a) * cR * .84, M.y + Math.sin(a) * cR * .6, M.x + Math.cos(a) * cR, M.y + Math.sin(a) * cR * .72, '#e0f2fe', D.u * 1.8, env);
   }
   // Roaring time-distortion wave beam
   if (p >= .28 && p < .82) {
    const q = D.clamp((p - .28) / .28), fade = 1 - D.clamp((p - .64) / .18);
    const ex = D.lerp(M.x, T.x, q), ey = D.lerp(M.y, T.y, q);
    D.line(M.x, M.y, ex, ey, '#6d28d9', D.u * 10, fade * .6);
    D.line(M.x, M.y, ex, ey, '#38bdf8', D.u * 5.8, fade * .95);
    D.line(M.x, M.y, ex, ey, '#ffffff', D.u * 2.4, fade);
    for (let r = 0; r < 4; r++) {
     const rq = D.clamp(q - r * .18);
     D.ring(D.lerp(M.x, T.x, rq), D.lerp(M.y, T.y, rq), 22 * D.z, 44 * D.z, r % 2 ? '#e0f2fe' : '#a855f7', D.u * 2, fade * .8);
    }
   }
   if (p >= .54) {
    const h = D.clamp((p - .54) / .46), fade = 1 - h;
    D.ring(T.x, T.y, (22 + 148 * h) * D.z, (14 + 94 * h) * D.z, '#38bdf8', D.u * 3.2, fade);
    D.ring(T.x, T.y, (14 + 104 * h) * D.z, (10 + 66 * h) * D.z, '#e879f9', D.u * 2.4, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2 + h * 1.5;
     D.stamp('star4', T.x + Math.cos(a) * 108 * D.z * h, T.y + Math.sin(a) * 74 * D.z * h, 1.5, { '+': '#fff', '#': i % 2 ? '#38bdf8' : '#c084fc' }, fade);
    }
   }
  });
 },

 spacialrend(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Spacial Rend', col: '#e879f9', dur: 1580, hitAt: .52, shake: 18 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .64 * env);
   // Background dimensional stars
   for (let i = 0; i < 12; i++) {
    const sx = ((i * 97 + 41) % 100) * D.W / 100, sy = ((i * 53 + 17) % 100) * D.H / 100;
    D.stamp('star4', sx, sy, .85, { '+': '#fff', '#': '#a5b4fc' }, env * .7);
   }
   // Giant diagonal space-tearing rift slashes
   if (p >= .18) {
    const q = D.clamp((p - .18) / .3), fade = 1 - D.clamp((p - .62) / .38);
    const len = 155 * D.z * q;
    D.line(T.x - len, T.y + len * .62, T.x + len, T.y - len * .62, '#000000', D.u * 9, fade * .85);
    D.line(T.x - len, T.y + len * .62, T.x + len, T.y - len * .62, '#e879f9', D.u * 5.2, fade);
    D.line(T.x - len, T.y + len * .62, T.x + len, T.y - len * .62, '#ffffff', D.u * 2, fade);
   }
   if (p >= .34) {
    const q = D.clamp((p - .34) / .24), fade = 1 - D.clamp((p - .68) / .32);
    const len = 135 * D.z * q;
    D.line(T.x - len, T.y - len * .52, T.x + len, T.y + len * .52, '#38bdf8', D.u * 4.5, fade);
    D.line(T.x - len, T.y - len * .52, T.x + len, T.y + len * .52, '#ffffff', D.u * 1.8, fade);
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.ring(T.x, T.y, (18 + 132 * h) * D.z, (12 + 82 * h) * D.z, '#e879f9', D.u * 2.8, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     D.stamp('crystal', T.x + Math.cos(a) * 96 * D.z * h, T.y + Math.sin(a) * 66 * D.z * h, 1.35, { '+': '#fff', '#': i % 2 ? '#e879f9' : '#38bdf8', '-': '#4c1d95' }, fade);
    }
   }
  });
 },

 shadowforce(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Shadow Force', col: '#7c3aed', dur: 1520, hitAt: .54, shake: 18 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#090514', .76 * env);
   // Expanding dark void portal beneath target
   const pr = 90 * D.z * Math.min(1, p * 2.2);
   D.disk(T.x, T.y + 22 * D.z, pr * .7, '#1e1b4b', env * .9);
   D.ring(T.x, T.y + 22 * D.z, pr, pr * .36, '#a855f7', D.u * 2.6, env);
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    // Twin phantom slashes erupting from the shadows
    const sl = 118 * D.z * Math.min(1, h * 2.8);
    D.line(T.x - 32 * D.z - sl * .5, T.y + sl * .6, T.x - 10 * D.z + sl * .5, T.y - sl * .6, '#6d28d9', D.u * 6, fade);
    D.line(T.x + 10 * D.z - sl * .5, T.y - sl * .6, T.x + 32 * D.z + sl * .5, T.y + sl * .6, '#c084fc', D.u * 5.2, fade);
    D.line(T.x - sl * .55, T.y, T.x + sl * .55, T.y, '#ffffff', D.u * 2.2, fade);
    D.ring(T.x, T.y, (18 + 124 * h) * D.z, (12 + 78 * h) * D.z, '#7c3aed', D.u * 3, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 60 * D.z * h, (8 + (i % 2) * 3) * D.z, i % 2 ? '#581c87' : '#d8b4fe', fade);
    }
   }
  });
 },

 judgment(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Judgment', col: '#fde047', dur: 1720, hitAt: .56, shake: 18 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .5 * env);
   // Luminous orbs descending from the heavens
   for (let i = 0; i < 7; i++) {
    const st = i * .06, q = D.clamp((p - st) / .48);
    if (q <= 0 || q >= 1) continue;
    const ox = T.x + (i - 3) * 38 * D.z;
    const px = D.lerp(ox, T.x, q * q);
    const py = D.lerp(-20 * D.z, T.y, q * q);
    D.line(ox, -20 * D.z, px, py, '#fef08a', D.u * 2.8, .75 * q);
    D.disk(px, py, 14 * D.z, '#facc15', .95);
    D.disk(px, py, 7 * D.z, '#ffffff', 1);
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.tintScreen('#fef9c3', .44 * (1 - Math.min(1, h * 2.3)));
    D.ring(T.x, T.y, (24 + 148 * h) * D.z, (16 + 96 * h) * D.z, '#fde047', D.u * 3.4, fade);
    D.ring(T.x, T.y, (14 + 106 * h) * D.z, (10 + 68 * h) * D.z, '#ffffff', D.u * 2.2, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2;
     D.stamp('star4', T.x + Math.cos(a) * 112 * D.z * h, T.y + Math.sin(a) * 76 * D.z * h, 1.6, { '+': '#fff', '#': '#facc15' }, fade);
    }
   }
  });
 },

 technoblast(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Techno Blast', col: '#22d3ee', dur: 1520, hitAt: .54, shake: 14 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   // Neon digital targeting reticle locking onto target
   if (p < .62) {
    const q = Math.min(1, p / .28);
    const rr = (68 - 30 * q) * D.z;
    D.ring(T.x, T.y, rr, rr, '#22d3ee', D.u * 1.8, q);
    D.line(T.x - rr * 1.25, T.y, T.x + rr * 1.25, T.y, '#67e8f9', D.u * 1.2, q * .8);
    D.line(T.x, T.y - rr * 1.25, T.x, T.y + rr * 1.25, '#67e8f9', D.u * 1.2, q * .8);
   }
   if (p >= .28 && p < .78) {
    const q = D.clamp((p - .28) / .24), fade = 1 - D.clamp((p - .62) / .16);
    const ex = D.lerp(M.x, T.x, q), ey = D.lerp(M.y, T.y, q);
    D.line(M.x, M.y, ex, ey, '#0891b2', D.u * 8, fade * .7);
    D.line(M.x, M.y, ex, ey, '#22d3ee', D.u * 4.4, fade * .95);
    D.line(M.x, M.y, ex, ey, '#ffffff', D.u * 1.8, fade);
    for (let i = 0; i < 4; i++) {
     const dq = D.clamp(q - i * .16);
     D.hex(D.lerp(M.x, T.x, dq), D.lerp(M.y, T.y, dq), 22 * D.z, '#67e8f9', D.u * 1.6, fade, p * 6);
    }
   }
   if (p >= .52) {
    const h = D.clamp((p - .52) / .48), fade = 1 - h;
    D.tintScreen('#083344', .34 * Math.sin(h * Math.PI));
    D.ring(T.x, T.y, (18 + 114 * h) * D.z, (12 + 72 * h) * D.z, '#22d3ee', D.u * 2.8, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.rect(T.x + Math.cos(a) * 82 * D.z * h - 4 * D.z, T.y + Math.sin(a) * 58 * D.z * h - 4 * D.z, 8 * D.z, 8 * D.z, i % 2 ? '#67e8f9' : '#f0abfc', fade);
    }
   }
  });
 },

 multiattack(ctx, u, targets) {
  const hues = ['#ef4444', '#f59e0b', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];
  return runPixelFX(ctx, { label: 'Multi-Attack', col: '#38bdf8', dur: 1440, hitAt: .54, shake: 16 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .34) {
    const q = p / .34;
    for (let i = 0; i < hues.length; i++) {
     const a = (i / hues.length) * Math.PI * 2 + q * 7;
     D.disk(M.x + Math.cos(a) * 52 * D.z * (1 - q * .3), M.y + Math.sin(a) * 34 * D.z * (1 - q * .3), 7 * D.z, hues[i], q);
    }
   } else if (p < .62) {
    const q = D.clamp((p - .34) / .2);
    const px = D.lerp(M.x, T.x, q), py = D.lerp(M.y, T.y, q);
    hues.forEach((col, i) => {
     const off = (i - 2.5) * 6 * D.z;
     D.line(M.x, M.y + off, px, py + off, col, D.u * 2.2, .9);
    });
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.line(T.x - 84 * D.z, T.y - 62 * D.z, T.x + 84 * D.z, T.y + 62 * D.z, '#facc15', D.u * 3.8, fade);
    D.line(T.x + 84 * D.z, T.y - 62 * D.z, T.x - 84 * D.z, T.y + 62 * D.z, '#38bdf8', D.u * 3.8, fade);
    D.ring(T.x, T.y, (20 + 116 * h) * D.z, (14 + 74 * h) * D.z, hues[Math.floor(h * 12) % hues.length], D.u * 2.8, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2;
     D.stamp('star4', T.x + Math.cos(a) * 90 * D.z * h, T.y + Math.sin(a) * 62 * D.z * h, 1.4, { '+': '#fff', '#': hues[i % hues.length] }, fade);
    }
   }
  });
 },

 poltergeist(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Poltergeist', col: '#a855f7', dur: 1520, hitAt: .58, shake: 14 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1033', .48 * env);
   for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + p * 7;
    const rad = p < .56 ? D.lerp(76, 16, p / .56) : D.lerp(16, 102, (p - .56) / .44);
    const ox = T.x + Math.cos(a) * rad * D.z, oy = T.y + Math.sin(a) * rad * .58 * D.z;
    D.rect(ox - 7 * D.z, oy - 7 * D.z, 14 * D.z, 14 * D.z, i % 2 ? '#c084fc' : '#6d28d9', p < .56 ? 1 : 1 - (p - .56) / .44);
    D.disk(ox, oy, 4 * D.z, '#fef08a', env);
   }
   if (p >= .52) {
    const h = D.clamp((p - .52) / .48), fade = 1 - h;
    D.ring(T.x, T.y, (18 + 110 * h) * D.z, (12 + 68 * h) * D.z, '#a855f7', D.u * 2.8, fade);
    D.stamp('skull', T.x, T.y - 18 * D.z * h, 1.8, { '+': '#f5d0fe', '#': '#7e22ce' }, fade);
   }
  });
 },

 crushgrip(ctx, u, targets) {
  const sc = Math.max(.55, Math.min(1.25, .45 + (ctx.targetHpFrac != null ? ctx.targetHpFrac : 1) * .8));
  return runPixelFX(ctx, { label: 'Crush Grip', col: '#d4d4d8', dur: 1460, hitAt: .5, shake: Math.round(18 * sc), hitstop: Math.round(48 * sc) }, (D, p) => {
   const T = D.midOf(targets[0] || u);
   const squeeze = p < .5 ? D.clamp(p / .48) : 1 - D.clamp((p - .65) / .35);
   const gap = D.lerp(96, 16, squeeze) * D.z;
   D.tintScreen('#27272a', .32 * squeeze);
   D.ring(T.x, T.y, gap * 1.15, gap * .58, '#e4e4e7', D.u * 2.4, squeeze * .8);
   D.stamp('fist', T.x - gap, T.y, 2.15 * sc, { '+': '#fff', '#': '#a1a1aa', '-': '#3f3f46' }, squeeze);
   D.stamp('fist', T.x + gap, T.y, 2.15 * sc, { '+': '#fff', '#': '#a1a1aa', '-': '#3f3f46' }, squeeze, true);
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 104 * h) * D.z * sc, '#fde047', fade * .86);
    D.starburst(T.x, T.y, 14 * D.z * sc, (48 + 72 * h) * D.z * sc, 10, '#ffffff', h * .7, fade * .82);
    D.ring(T.x, T.y, (18 + 124 * h) * D.z * sc, (12 + 72 * h) * D.z * sc, '#fde047', D.u * 3, fade);
   }
  });
 },

 outrage(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Outrage', col: '#ef4444', dur: 1520, hitAt: .5, shake: 20 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#450a0a', .46 * env);
   for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + p * 6;
    D.stamp('flame', M.x + Math.cos(a) * 44 * D.z, M.y + Math.sin(a) * 28 * D.z - 12 * D.z, 1.3, { '+': '#fef08a', '#': '#dc2626' }, env);
   }
   if (p >= .24) {
    for (let s = 0; s < 3; s++) {
     const sq = D.clamp((p - .24 - s * .14) / .28);
     if (sq <= 0 || sq >= 1) continue;
     const fade = 1 - sq;
     const sx = (s - 1) * 22 * D.z;
     D.line(T.x - 64 * D.z + sx, T.y - 52 * D.z, T.x + 64 * D.z + sx, T.y + 52 * D.z, '#ef4444', D.u * 4.5, fade);
     D.line(T.x - 64 * D.z + sx, T.y - 52 * D.z, T.x + 64 * D.z + sx, T.y + 52 * D.z, '#fde047', D.u * 2, fade);
     D.ring(T.x + sx, T.y, (16 + 90 * sq) * D.z, (10 + 56 * sq) * D.z, '#a855f7', D.u * 2.4, fade);
    }
   }
  });
 },

 hydrocannon(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Hydro Cannon', col: '#0284c7', dur: 1680, hitAt: .54, shake: 18 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#0c4a6e', .34 * Math.sin(p * Math.PI));
   if (p < .32) {
    const q = p / .32;
    D.disk(M.x, M.y, 26 * D.z * q, '#0284c7', .9);
    D.disk(M.x, M.y, 13 * D.z * q, '#e0f2fe', 1);
    D.ring(M.x, M.y, (64 - 40 * q) * D.z, (42 - 26 * q) * D.z, '#38bdf8', D.u * 2.4, q);
   } else if (p < .82) {
    const q = D.clamp((p - .32) / .2), fade = 1 - D.clamp((p - .64) / .18);
    const ex = D.lerp(M.x, T.x, q), ey = D.lerp(M.y, T.y, q);
    D.line(M.x, M.y, ex, ey, '#0369a1', D.u * 12, fade * .75);
    D.line(M.x, M.y, ex, ey, '#38bdf8', D.u * 7.2, fade * .95);
    D.line(M.x, M.y, ex, ey, '#e0f2fe', D.u * 3.2, fade);
    for (let r = 0; r < 4; r++) {
     const rq = D.clamp(q - r * .2);
     D.ring(D.lerp(M.x, T.x, rq), D.lerp(M.y, T.y, rq), 20 * D.z, 42 * D.z, '#7dd3fc', D.u * 2.2, fade * .85);
    }
   }
   if (p >= .5) {
    const h = D.clamp((p - .5) / .5), fade = 1 - h;
    D.ring(T.x, T.y, (22 + 138 * h) * D.z, (14 + 84 * h) * D.z, '#38bdf8', D.u * 3.2, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 92 * D.z * h, T.y + Math.sin(a) * 58 * D.z * h, 7 * D.z, i % 2 ? '#e0f2fe' : '#0ea5e9', fade);
    }
   }
  });
 },

 frenzyplant(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Frenzy Plant', col: '#16a34a', dur: 1680, hitAt: .52, shake: 18 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#052e16', .34 * Math.sin(p * Math.PI));
   for (let r = 0; r < 6; r++) {
    const rq = D.clamp((p - r * .07) / .45);
    if (rq <= 0) continue;
    const rx = D.lerp(M.x, T.x, (r + 1) / 6), ry = D.lerp(M.y, T.y, (r + 1) / 6);
    const h = (r === 5 ? 115 : 68 + (r % 2) * 24) * D.z * Math.min(1, rq * 2);
    const fade = r === 5 ? 1 - D.clamp((p - .65) / .35) : 1 - D.clamp((p - .55 - r * .04) / .3);
    D.line(rx - 10 * D.z, ry + 18 * D.z, rx + 4 * D.z, ry + 18 * D.z - h, '#14532d', D.u * 7, fade);
    D.line(rx - 10 * D.z, ry + 18 * D.z, rx + 4 * D.z, ry + 18 * D.z - h, '#22c55e', D.u * 3.8, fade);
    D.stamp('leaf', rx + 8 * D.z, ry + 18 * D.z - h, 1.3, { '+': '#bbf7d0', '#': '#22c55e', '-': '#14532d' }, fade);
   }
   if (p >= .48) {
    const h = D.clamp((p - .48) / .52), fade = 1 - h;
    D.ring(T.x, T.y, (20 + 120 * h) * D.z, (12 + 72 * h) * D.z, '#4ade80', D.u * 3, fade);
   }
  });
 },

 blastburn(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Blast Burn', col: '#ea580c', dur: 1800, hitAt: .5, shake: 28, hitstop: 68 }, (D, p, tick) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#431407', .56 * env);
   if (p < .32) {
    const q = p / .32;
    D.vortex(M.x, M.y, 76 * D.z * (1 - q * .3), 48 * D.z * (1 - q * .3), 2.8, '#f97316', D.u * 2.8, q, p * 10);
    D.flash(M.x, M.y, 58 * D.z * q, '#fef08a', .9);
   } else if (p < .54) {
    const q = D.clamp((p - .32) / .2);
    const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q);
    for (let i = 1; i <= 5; i++) {
     const bq = Math.max(0, q - i * .07);
     D.stamp('flame', D.lerp(M.x, T.x, bq), D.lerp(M.y, T.y, bq), 1.6 - i * .16, { '+': '#fef08a', '#': '#f97316', '-': '#991b1b' }, .85 - i * .12);
    }
    D.flash(bx, by, (32 + 44 * q) * D.z, '#fef08a', 1);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.pillar(T.x, T.y + 34 * D.z, 68 * D.z * fade, 310 * D.z * Math.min(1, h * 2.6), '#ea580c', '#fef9c3', .7 * fade);
    D.flash(T.x, T.y, (54 + 195 * h) * D.z, '#f97316', fade * .95);
    D.starburst(T.x, T.y, 26 * D.z, (78 + 135 * h) * D.z, 14, '#fef08a', h * .7, fade * .88);
    D.speedlines(T.x, T.y, 28, '#fef9c3', 42 * D.z, (110 + 230 * h) * D.z, D.u * 1.6, fade * .8, .3);
    D.ring(T.x, T.y + 20 * D.z, (26 + 195 * h) * D.z, (12 + 78 * h) * D.z, '#dc2626', D.u * 4, fade);
    D.ring(T.x, T.y + 20 * D.z, (18 + 138 * h) * D.z, (9 + 54 * h) * D.z, '#fef08a', D.u * 2.8, fade);
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2 + tick * .04;
     D.stamp('flame', T.x + Math.cos(a) * 124 * D.z * h, T.y + Math.sin(a) * 68 * D.z * h - h * 42 * D.z, 1.8, { '+': '#fef08a', '#': '#ea580c', '-': '#7f1d1d' }, fade);
    }
   }
  });
 },

 avalanche(ctx, u, targets) {
  const boosted = !!ctx.avalancheBoosted;
  const count = boosted ? 16 : 10, scale = boosted ? 1.38 : 1;
  return runPixelFX(ctx, { label: 'Avalanche', col: '#67e8f9', dur: 1560, hitAt: .52, shake: boosted ? 24 : 16, hitstop: boosted ? 54 : 38 }, (D, p) => {
   const T = D.midOf(targets[0] || u);
   D.tintScreen('#082f49', (boosted ? .48 : .34) * Math.sin(p * Math.PI));
   for (let i = 0; i < count; i++) {
    const st = i * (boosted ? .028 : .042), q = D.clamp((p - st) / .48);
    if (q <= 0 || q >= 1) continue;
    const bx = T.x + ((i % 5) - 2) * 28 * D.z * (boosted ? 1.2 : 1);
    const by = D.lerp(-28 * D.z, T.y + 18 * D.z, q * q);
    D.disk(bx, by, (11 + (i % 3) * 5) * D.z * scale, i % 2 ? '#e0f2fe' : '#bae6fd', 1);
    D.disk(bx - 3 * D.z, by - 3 * D.z, 5.5 * D.z * scale, '#ffffff', 1);
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.flash(T.x, T.y + 10 * D.z, (36 + 118 * h) * D.z * scale, '#7dd3fc', fade * .86);
    D.starburst(T.x, T.y + 10 * D.z, 14 * D.z, (52 + 78 * h) * D.z * scale, 10, '#e0f2fe', h * .6, fade * .82);
    D.ring(T.x, T.y + 18 * D.z, (22 + 138 * h) * D.z * scale, (12 + 58 * h) * D.z * scale, '#7dd3fc', D.u * 3.2, fade);
    for (let i = 0; i < (boosted ? 12 : 8); i++) {
     const a = (i / (boosted ? 12 : 8)) * Math.PI * 2;
     D.stamp('crystal', T.x + Math.cos(a) * 92 * D.z * h * scale, T.y + Math.sin(a) * 52 * D.z * h * scale, 1.45 * scale, { '+': '#fff', '#': '#67e8f9', '-': '#0284c7' }, fade);
    }
   }
  });
 },

 assurance(ctx, u, targets) {
  const boosted = !!ctx.assuranceBoosted;
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .8}px ${(R0.top - U0.top) * .8}px`, scale: boosted ? '1.3 .78' : '1.2 .84', filter: boosted ? 'drop-shadow(0 0 26px #a855f7)' : 'drop-shadow(0 0 14px #7c3aed)', offset: .44 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1080, 0);
  return runPixelFX(ctx, { label: 'Assurance', col: '#7c3aed', dur: boosted ? 1420 : 1260, hitAt: .44, shake: boosted ? 24 : 14, hitstop: boosted ? 58 : 38 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#09040f', (boosted ? .56 : .38) * Math.sin(p * Math.PI));
   const q = Math.min(1, p / .44);
   D.vortex(T.x, T.y, (86 - 68 * q) * D.z, (58 - 44 * q) * D.z, 2.2, '#6d28d9', D.u * 2.6, q, p * 9);
   if (p >= .4) {
    const h = D.clamp((p - .4) / .6), fade = 1 - h;
    D.flash(T.x, T.y, (34 + (boosted ? 155 : 98) * h) * D.z, boosted ? '#9333ea' : '#7c3aed', fade * .88);
    D.crescent(T.x, T.y, (34 + 34 * h) * D.z, -0.4, 2.1, '#4c1d95', '#e9d5ff', D.u * (boosted ? 6.5 : 4.5), fade);
    D.starburst(T.x, T.y, 16 * D.z, (52 + (boosted ? 98 : 62) * h) * D.z, 12, '#e9d5ff', h * .9, fade * .86);
    D.ring(T.x, T.y, (18 + (boosted ? 168 : 108) * h) * D.z, (12 + (boosted ? 104 : 68) * h) * D.z, '#a855f7', D.u * (boosted ? 3.6 : 2.6), fade);
    if (boosted) {
     D.ring(T.x, T.y, (14 + 122 * h) * D.z, (9 + 76 * h) * D.z, '#09040f', D.u * 3.8, fade);
     D.speedlines(T.x, T.y, 24, '#e9d5ff', 32 * D.z, (88 + 185 * h) * D.z, D.u * 1.4, fade * .8, .3);
    }
    D.stamp('fist', T.x, T.y, boosted ? 2.85 : 2.3, { '+': '#e9d5ff', '#': '#6d28d9', '-': '#09040f' }, fade);
   }
  });
 },

 electroball(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Electro Ball', col: '#facc15', dur: 1320, hitAt: .54, shake: 14 }, (D, p, tick) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   if (p < .56) {
    const q = D.clamp(p / .54);
    const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 38 * D.z;
    D.disk(bx, by, (14 + 18 * Math.min(1, q * 2)) * D.z, '#eab308', .95);
    D.disk(bx, by, (9 + 11 * Math.min(1, q * 2)) * D.z, '#fef08a', 1);
    D.disk(bx, by, 6 * D.z, '#ffffff', 1);
    for (let i = 0; i < 4; i++) {
     const a = p * 18 + (i * Math.PI) / 2;
     D.line(bx, by, bx + Math.cos(a) * 34 * D.z, by + Math.sin(a) * 28 * D.z, '#38bdf8', D.u * 1.8, .9, 7 * D.z, tick + i);
    }
   }
   if (p >= .52) {
    const h = D.clamp((p - .52) / .48), fade = 1 - h;
    D.tintScreen('#fef9c3', .3 * (1 - Math.min(1, h * 2.5)));
    D.ring(T.x, T.y, (18 + 112 * h) * D.z, (12 + 72 * h) * D.z, '#facc15', D.u * 3, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.line(T.x, T.y, T.x + Math.cos(a) * 90 * D.z * h, T.y + Math.sin(a) * 62 * D.z * h, '#fef08a', D.u * 2, fade, 9 * D.z, tick + i);
    }
   }
  });
 },

 hyperfang(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Hyper Fang', col: '#f8fafc', dur: 1120, hitAt: .46, shake: 14 }, (D, p) => {
   const T = D.midOf(targets[0] || u), gap = p < .46 ? D.lerp(56, 8, p / .46) : D.lerp(8, 22, (p - .46) / .54);
   const fade = p < .78 ? 1 : 1 - (p - .78) / .22;
   D.stamp('fang', T.x, T.y - gap * D.z, 2.35, { '+': '#fff', '#': '#e2e8f0', '-': '#94a3b8' }, fade);
   D.stamp('fang', T.x, T.y + gap * D.z, 2.35, { '+': '#fff', '#': '#e2e8f0', '-': '#94a3b8' }, fade, false, true);
   if (p >= .44) { const h = (p - .44) / .56; D.ring(T.x, T.y, (16 + 88 * h) * D.z, (10 + 54 * h) * D.z, '#f8fafc', D.u * 2.4, 1 - h); }
  });
 },

 poisonfang(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Poison Fang', col: '#a855f7', dur: 1280, hitAt: .44, shake: 15, hitstop: 42 }, (D, p) => {
   const T = D.midOf(targets[0] || u), g = D.g;
   D.tintScreen('#2e1065', .42 * Math.sin(p * Math.PI));
   if (p >= .2) {
    const h = D.clamp((p - .2) / .8), snap = Math.min(1, h * 3.1), fade = 1 - Math.max(0, (h - .46) / .54);
    const gap = (1 - snap * snap) * 48 * D.z;
    if (g && g.beginPath) {
     g.save(); g.globalAlpha = fade;
     [-1, 1].forEach((dir) => {
      const yBase = T.y + dir * (16 * D.z + gap);
      for (let i = -2; i <= 2; i++) {
       const fx = T.x + i * 22 * D.z;
       const fh = (Math.abs(i) === 1 ? 48 : i === 0 ? 36 : 28) * D.z;
       g.fillStyle = '#581c87';
       g.beginPath(); g.moveTo(fx - 11 * D.z, yBase); g.lineTo(fx, yBase - dir * fh); g.lineTo(fx + 11 * D.z, yBase); g.closePath(); g.fill();
       g.fillStyle = Math.abs(i) === 1 ? '#a3e635' : '#f5d0fe';
       g.beginPath(); g.moveTo(fx - 5.5 * D.z, yBase); g.lineTo(fx, yBase - dir * (fh * .84)); g.lineTo(fx + 5.5 * D.z, yBase); g.closePath(); g.fill();
      }
     });
     g.restore();
    }
    if (h >= .28) {
     const ih = D.clamp((h - .28) / .72), ifd = 1 - ih;
     D.flash(T.x, T.y, (32 + 96 * ih) * D.z, '#a855f7', ifd * .84);
     D.starburst(T.x, T.y, 12 * D.z, (46 + 66 * ih) * D.z, 9, '#a3e635', ih * .7, ifd * .8);
     D.speedlines(T.x, T.y, 16, '#e9d5ff', 24 * D.z, (80 + 132 * ih) * D.z, D.u * 1.1, ifd * .7, .25);
     D.ring(T.x, T.y, (18 + 104 * ih) * D.z, (12 + 64 * ih) * D.z, '#a3e635', D.u * 2.6, ifd);
     for (let i = 0; i < 8; i++) D.disk(T.x + (i - 3.5) * 18 * D.z, T.y + ih * ih * 48 * D.z, 5.5 * D.z, i % 2 ? '#a3e635' : '#c084fc', ifd);
    }
   }
  });
 },

 thunderfang(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Thunder Fang', col: '#facc15', dur: 1160, hitAt: .46, shake: 14 }, (D, p, tick) => {
   const T = D.midOf(targets[0] || u), gap = p < .46 ? D.lerp(52, 8, p / .46) : D.lerp(8, 20, (p - .46) / .54);
   const fade = p < .8 ? 1 : 1 - (p - .8) / .2;
   D.stamp('fang', T.x, T.y - gap * D.z, 2.15, { '+': '#fef9c3', '#': '#facc15', '-': '#a16207' }, fade);
   D.stamp('fang', T.x, T.y + gap * D.z, 2.15, { '+': '#fef9c3', '#': '#facc15', '-': '#a16207' }, fade, false, true);
   if (p >= .42) {
    const h = (p - .42) / .58;
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.line(T.x, T.y, T.x + Math.cos(a) * 76 * D.z * h, T.y + Math.sin(a) * 52 * D.z * h, i % 2 ? '#fff' : '#facc15', D.u * 2, 1 - h, 8 * D.z, tick + i);
    }
   }
  });
 },

 icefang(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Ice Fang', col: '#67e8f9', dur: 1160, hitAt: .46, shake: 12 }, (D, p) => {
   const T = D.midOf(targets[0] || u), gap = p < .46 ? D.lerp(52, 8, p / .46) : D.lerp(8, 20, (p - .46) / .54);
   const fade = p < .8 ? 1 : 1 - (p - .8) / .2;
   D.stamp('fang', T.x, T.y - gap * D.z, 2.15, { '+': '#fff', '#': '#67e8f9', '-': '#0284c7' }, fade);
   D.stamp('fang', T.x, T.y + gap * D.z, 2.15, { '+': '#fff', '#': '#67e8f9', '-': '#0284c7' }, fade, false, true);
   if (p >= .44) {
    const h = (p - .44) / .56;
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.stamp('crystal', T.x + Math.cos(a) * 66 * D.z * h, T.y + Math.sin(a) * 44 * D.z * h, 1.15, { '+': '#fff', '#': '#67e8f9', '-': '#0284c7' }, 1 - h);
    }
   }
  });
 },

 firefang(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Fire Fang', col: '#f97316', dur: 1160, hitAt: .46, shake: 13 }, (D, p) => {
   const T = D.midOf(targets[0] || u), gap = p < .46 ? D.lerp(52, 8, p / .46) : D.lerp(8, 20, (p - .46) / .54);
   const fade = p < .8 ? 1 : 1 - (p - .8) / .2;
   D.stamp('fang', T.x, T.y - gap * D.z, 2.15, { '+': '#fef08a', '#': '#f97316', '-': '#991b1b' }, fade);
   D.stamp('fang', T.x, T.y + gap * D.z, 2.15, { '+': '#fef08a', '#': '#f97316', '-': '#991b1b' }, fade, false, true);
   if (p >= .44) {
    const h = (p - .44) / .56;
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.stamp('flame', T.x + Math.cos(a) * 64 * D.z * h, T.y + Math.sin(a) * 42 * D.z * h, 1.25, { '+': '#fef08a', '#': '#ea580c' }, 1 - h);
    }
   }
  });
 },

 cometpunch(ctx, u, targets) {
  const hits = Math.max(1, Math.min(5, ctx.hitTotal || 4));
  return runPixelFX(ctx, { label: 'Comet Punch', col: '#f8fafc', dur: 1260, hitAt: .28, shake: 14, hitstop: 24 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   for (let i = 0; i < hits; i++) {
    const t0 = (i / Math.max(1, hits)) * .66 + .06;
    const q = D.clamp((p - t0) / .28); if (q <= 0 || q >= 1) continue;
    const ox = ((i % 2) ? 26 : -26) * D.z, oy = (i % 3 - 1) * 14 * D.z;
    D.line(D.lerp(M.x, T.x, .65), D.lerp(M.y, T.y, .65), T.x + ox, T.y + oy, '#fef08a', D.u * 2.4, (1 - q) * .7);
    D.crescent(T.x + ox, T.y + oy, 26 * D.z, i * 1.4, 1.5, '#facc15', '#ffffff', D.u * 3.4, 1 - q);
    D.stamp('fist', T.x + ox, T.y + oy, i === hits - 1 ? 2.3 : 1.9, { '+': '#fff', '#': '#e2e8f0', '-': '#64748b' }, 1 - q * .45, i % 2 === 1);
    D.starburst(T.x + ox, T.y + oy, 8 * D.z, (28 + 34 * q) * D.z, 7, '#fef08a', i + q, 1 - q);
   }
  });
 },

 megapunch(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Mega Punch', col: '#f97316', dur: 1240, hitAt: .46, shake: 18 }, (D, p) => {
   const T = D.midOf(targets[0] || u);
   const sc = p < .46 ? D.lerp(1.2, 2.75, p / .46) : D.lerp(2.75, 2.1, (p - .46) / .54);
   D.stamp('fist', T.x, T.y, sc, { '+': '#fef9c3', '#': '#f97316', '-': '#9a3412' }, p < .8 ? 1 : 1 - (p - .8) / .2);
   if (p >= .44) {
    const h = (p - .44) / .56;
    D.ring(T.x, T.y, (18 + 114 * h) * D.z, (12 + 72 * h) * D.z, '#facc15', D.u * 3.2, 1 - h);
    D.stamp('star4', T.x, T.y, 1.85, { '+': '#fff', '#': '#fb923c' }, 1 - h);
   }
  });
 },

 thunderpunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.22 .84', filter: 'drop-shadow(0 0 20px #facc15)', offset: .4 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1080, 0);
  return runPixelFX(ctx, { label: 'Thunder Punch', col: '#facc15', dur: 1280, hitAt: .42, shake: 18, hitstop: 46 }, (D, p, tick) => {
   const M = D.midOf(u), T = D.midOf(T0);
   D.tintScreen('#0f172a', .44 * Math.sin(p * Math.PI));
   if (p < .44) {
    const q = D.clamp(p / .4);
    D.bolt(M.x, M.y, D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q), '#facc15', '#ffffff', D.u * 2.8, 22 * D.z, tick, q);
   }
   if (p >= .34) {
    const h = D.clamp((p - .34) / .66), fade = 1 - h;
    D.flash(T.x, T.y, (34 + 108 * h) * D.z, '#facc15', fade * .88);
    D.starburst(T.x, T.y, 14 * D.z, (48 + 74 * h) * D.z, 8, '#fef08a', h * .9, fade * .85);
    D.stamp('fist', T.x, T.y, 2.55, { '+': '#fef9c3', '#': '#facc15', '-': '#a16207' }, fade, T.own);
    D.ring(T.x, T.y, (18 + 114 * h) * D.z, (12 + 72 * h) * D.z, '#38bdf8', D.u * 2.6, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.bolt(T.x, T.y, T.x + Math.cos(a) * 96 * D.z * h, T.y + Math.sin(a) * 66 * D.z * h, i % 2 ? '#38bdf8' : '#facc15', '#ffffff', D.u * 2, 18 * D.z, tick + i, fade);
    }
   }
  });
 },

 dizzypunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [{ translate: '0 0' }, { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.22 .84', filter: 'drop-shadow(0 0 18px #f472b6)', offset: .42 }, { translate: '0 0', scale: '1', filter: 'none' }], 1060, 0);
  return runPixelFX(ctx, { label: 'Dizzy Punch', col: '#f472b6', dur: 1320, hitAt: .42, shake: 15, hitstop: 38 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .32) {
    const h = D.clamp((p - .32) / .68), fade = 1 - h;
    D.flash(T.x, T.y, (30 + 92 * h) * D.z, '#f472b6', fade * .8);
    D.crescent(T.x, T.y, 32 * D.z, -0.4, 1.9, '#ec4899', '#fef08a', D.u * 4.4, fade);
    D.stamp('fist', T.x, T.y, 2.35, { '+': '#fff', '#': '#f472b6', '-': '#9d174d' }, fade);
    D.ring(T.x, T.y, (18 + 102 * h) * D.z, (12 + 64 * h) * D.z, '#fde047', D.u * 2.4, fade);
    for (let i = 0; i < 5; i++) {
     const a = h * 9 + (i / 5) * Math.PI * 2;
     D.stamp('star4', T.x + Math.cos(a) * 46 * D.z, T.y - 36 * D.z + Math.sin(a) * 14 * D.z, 1.25, { '+': '#fff', '#': i % 2 ? '#facc15' : '#f472b6' }, fade);
    }
   }
  });
 },

 dynamicpunch(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [{ translate: '0 0' }, { translate: `${(R0.left - U0.left) * .78}px ${(R0.top - U0.top) * .78}px`, scale: '1.28 .78', filter: 'drop-shadow(0 0 24px #ef4444)', offset: .44 }, { translate: '0 0', scale: '1', filter: 'none' }], 1180, 0);
  return runPixelFX(ctx, { label: 'Dynamic Punch', col: '#ef4444', dur: 1460, hitAt: .44, shake: 24, hitstop: 58 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#450a0a', .42 * Math.sin(p * Math.PI));
   if (p < .44) D.vortex(T.x, T.y, 48 * D.z, 32 * D.z, 2.2, '#f97316', D.u * 2.2, p / .44, p * 12);
   if (p >= .38) {
    const h = D.clamp((p - .38) / .62), fade = 1 - h;
    D.flash(T.x, T.y, (40 + 138 * h) * D.z, '#ef4444', fade * .9);
    D.starburst(T.x, T.y, 18 * D.z, (58 + 88 * h) * D.z, 12, '#fef08a', h * .9, fade * .86);
    D.cracks(T.x, T.y + 30 * D.z, 124 * D.z * Math.min(1, h * 2.4), 8, '#450a0a', fade);
    D.speedlines(T.x, T.y, 20, '#fef08a', 26 * D.z, (84 + 165 * h) * D.z, D.u * 1.3, fade * .78, .2);
    D.stamp('fist', T.x, T.y, 2.75, { '+': '#fef08a', '#': '#ef4444', '-': '#7f1d1d' }, fade);
    D.ring(T.x, T.y, (18 + 148 * h) * D.z, (12 + 88 * h) * D.z, '#ef4444', D.u * 3.4, fade);
    D.ring(T.x, T.y, (12 + 102 * h) * D.z, (8 + 62 * h) * D.z, '#fde047', D.u * 2.4, fade);
   }
  });
 },

 focuspunch(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Focus Punch', col: '#f59e0b', dur: 1580, hitAt: .58, shake: 26, hitstop: 65 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#451a03', .42 * Math.sin(p * Math.PI));
   if (p < .44) {
    const q = p / .44;
    D.speedlines(M.x, M.y, 20, '#fef08a', 26 * D.z, 138 * D.z * (1 - q * .4), D.u, q * .68, p * 4);
    D.vortex(M.x, M.y, 64 * D.z * (1 - q * .5), 44 * D.z * (1 - q * .5), 2.4, '#f59e0b', D.u * 2.4, q, p * 8);
    D.flash(M.x, M.y, 48 * D.z * q, '#facc15', .9);
   }
   if (p >= .42) {
    const h = (p - .42) / .58;
    const rush = Math.min(1, h * 3.2);
    D.speedlines(T.x, T.y, 18, '#fef08a', 24 * D.z, 155 * D.z, D.u * 1.2, (1 - D.clamp((h - .4) / .45)) * .65, Math.atan2(T.y - M.y, T.x - M.x));
    D.stamp('fist', D.lerp(M.x, T.x, rush), D.lerp(M.y, T.y, rush), 2.9, { '+': '#fff', '#': '#f59e0b', '-': '#92400e' }, 1 - D.clamp((h - .5) / .5));
    if (p >= .56) {
     const ih = (p - .56) / .44, ifd = 1 - ih;
     D.flash(T.x, T.y, (42 + 150 * ih) * D.z, '#f97316', ifd * .9);
     D.starburst(T.x, T.y, 20 * D.z, (66 + 98 * ih) * D.z, 14, '#fef08a', ih * .8, ifd * .88);
     D.speedlines(T.x, T.y, 26, '#ffffff', 38 * D.z, (92 + 195 * ih) * D.z, D.u * 1.4, ifd * .8, .25);
     D.cracks(T.x, T.y + 32 * D.z, 138 * D.z * Math.min(1, ih * 2.4), 9, '#1c1917', ifd);
     D.ring(T.x, T.y, (22 + 158 * ih) * D.z, (14 + 98 * ih) * D.z, '#f97316', D.u * 3.6, ifd);
    }
   }
  });
 },

 shadowpunch(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Shadow Punch', col: '#7c3aed', dur: 1180, hitAt: .46, shake: 13 }, (D, p) => {
   const T = D.midOf(targets[0] || u);
   D.tintScreen('#0f0722', .44 * Math.sin(p * Math.PI));
   D.disk(T.x, T.y, 44 * D.z * Math.sin(p * Math.PI), '#3b0764', .6);
   D.stamp('fist', T.x, T.y, 2.3, { '+': '#e9d5ff', '#': '#7c3aed', '-': '#1e1b4b' }, p < .78 ? 1 : 1 - (p - .78) / .22);
   if (p >= .44) {
    const h = (p - .44) / .56;
    D.ring(T.x, T.y, (16 + 92 * h) * D.z, (10 + 58 * h) * D.z, '#c084fc', D.u * 2.6, 1 - h);
   }
  });
 },

 poweruppunch(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Power-Up Punch', col: '#fb923c', dur: 1220, hitAt: .46, shake: 13 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.stamp('fist', T.x, T.y, 2.15, { '+': '#fef08a', '#': '#fb923c', '-': '#9a3412' }, p < .74 ? 1 : 1 - (p - .74) / .26);
   if (p >= .44) {
    const h = (p - .44) / .56;
    D.ring(T.x, T.y, (16 + 86 * h) * D.z, (10 + 54 * h) * D.z, '#fb923c', D.u * 2.6, 1 - h);
    // Rising Attack boost aura around user
    D.ring(M.x, M.y + 18 * D.z - 52 * D.z * h, 36 * D.z, 12 * D.z, '#facc15', D.u * 2.2, 1 - h);
   }
  });
 },

 // ===================== DYNAMAX MAX MOVES (19) =====================
 // Shared helper: draw a crisp pixel-styled up/down stat indicator arrow
 maxguard(ctx, u) {
  fxMoveAnim(ctx, u, [
   { scale: '1', filter: 'none' },
   { scale: '1.08 .92', filter: 'brightness(1.35) drop-shadow(0 0 18px #f43f5e)', offset: .28 },
   { scale: '1.04 .98', filter: 'brightness(1.18) drop-shadow(0 0 14px #f59e0b)', offset: .72 },
   { scale: '1', filter: 'none' }
  ], 1320, 0);
  return runPixelFX(ctx, { label: 'Max Guard', col: '#fb7185', dur: 1420, hitAt: .45, shake: 6, hitstop: 28 }, (D, p) => {
   const M = D.midOf(u), g = D.g;
   const env = p < .8 ? D.clamp(p / .18) : D.clamp((1 - p) / .2);
   D.tintScreen('#2b0618', .34 * Math.sin(p * Math.PI));
   const r = (60 + 10 * Math.sin(p * Math.PI * 2)) * D.z;
   // Translucent red-gold protective dome
   D.hdOrb(M.x, M.y - 6 * D.z, r * 1.06, '#ffffff', '#e11d48', '#e11d48', .22 * env);
   D.hdRing(M.x, M.y + 30 * D.z, r * 1.24, 18 * D.z, '#f59e0b', D.u * 2.4, .9 * env);
   D.hdRing(M.x, M.y + 30 * D.z, r * 1.08, 12 * D.z, '#fda4af', D.u * 1.6, .8 * env);
   // Locking geometric hexagonal panels forming a complete sphere
   const lockIn = D.clamp(p / .32);
   for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + p * .45;
    const spread = (1 - lockIn) * 34 * D.z + (p > .8 ? ((p - .8) / .2) * 32 * D.z : 0);
    const px_ = M.x + Math.cos(a) * (r * .58 + spread);
    const py_ = M.y - 6 * D.z + Math.sin(a) * (r * .44 + spread * .65);
    D.hdBarrierPanel(px_, py_, r * .44, '#ffffff', i % 2 ? '#e11d48' : '#f59e0b', i % 2 ? '#e11d48' : '#f59e0b', p * 1.4, .24 * env);
    D.hdBarrierPanel(px_, py_, r * .44, i % 2 ? '#fda4af' : '#fde68a', i % 2 ? '#fda4af' : '#fde68a', i % 2 ? '#fda4af' : '#fde68a', a, .92 * env);
   }
   D.hdBarrierPanel(M.x, M.y - 6 * D.z, r * .98, '#fef08a', '#fef08a', '#fef08a', p * .2, .92 * env);
   D.hdBarrierPanel(M.x, M.y - 6 * D.z, r * .68, '#ffffff', '#ffffff', '#ffffff', -p * .3, .78 * env);
   // Rippling energy deflection wave
   if (p >= .38 && p < .78) {
    const q = (p - .38) / .4;
    D.hdRing(M.x, M.y - 6 * D.z, r * (.4 + q * .85), r * (.28 + q * .62), '#fef08a', D.u * 2.6, 1 - q);
   }
   if (g && g.beginPath) {
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + p * 1.6;
     D.hdStar(M.x + Math.cos(a) * r, M.y - 6 * D.z + Math.sin(a) * r * .72, 16 * (1.05) * D.z, 5.5 * (1.05) * D.z, 4, '#ffffff', '#fde047', env, p * 3);
    }
   }
  });
 },

 maxflare(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 6px', scale: '1.14 .88', filter: 'brightness(1.4) drop-shadow(0 0 22px #f97316)', offset: .28 },
   { translate: '16px -8px', scale: '1.08 .96', filter: 'brightness(1.75) drop-shadow(0 0 28px #fef08a)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'Max Flare', col: '#f97316', dur: 1850, hitAt: .5, shake: 24, hitstop: 68 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e)), g = D.g;
   const env = Math.sin(p * Math.PI);
   // Stadium sky shifts to blazing golden sunlight after impact
   D.tintScreen(p < .5 ? '#7c2d12' : '#d97706', (p < .5 ? .34 : .28) * env);
   if (p >= .5) {
    const sunQ = D.clamp((p - .5) / .5);
    D.tintScreen('#fef08a', .22 * (1 - sunQ * .6));
    // Rising heat distortion ribbons across ground
    for (let i = 0; i < 6; i++) {
     const hy = D.H * (.62 + i * .06);
     const ox = Math.sin(p * 14 + i * 1.3) * 32 * D.z;
     D.line(ox, hy, D.W + ox, hy - 4 * D.z, '#fed7aa', D.u * 1.6, .22 * (1 - sunQ * .5), 8 * D.z, i);
    }
   }
   ts.forEach((T) => {
    if (p < .54) {
     // Massive blazing projectile gathers in front of giant user and launches
     const q = D.clamp((p - .2) / .3);
     const bx = p < .2 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .2 ? M.y - 46 * D.z : D.lerp(M.y - 46 * D.z, T.y - 8 * D.z, q * q);
     const r = (p < .2 ? D.lerp(18, 46, p / .2) : D.lerp(46, 56, q)) * D.z;
     D.hdOrb(bx, by, r * 1.15, '#ffffff', '#c2410c', '#c2410c', .55);
     D.hdOrb(bx, by, r, '#ffffff', '#ea580c', '#ea580c', .85);
     D.hdOrb(bx, by, r * .68, '#ffffff', '#facc15', '#facc15', .95);
     D.hdOrb(bx, by, r * .38, '#ffffff', '#fff7ed', '#fff7ed', 1);
     D.hdRing(bx, by, r * 1.35, r * .45, '#fdba74', D.u * 2.4, .88);
     D.hdRing(bx, by, r * 1.2, r * .65, '#f97316', D.u * 2, .75);
     for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + p * 8;
      D.hdFlame(bx + Math.cos(a) * r * 1.05, by + Math.sin(a) * r * .75, 22 * (1.1) * D.z, '#fef08a', '#f97316', '#b91c1c', .85, Math.sin(p * 12) * .16);
     }
    }
    if (p >= .46) {
     // Gigantic pillar of fire explosion illuminating stadium
     const h = D.clamp((p - .46) / .54), fade = 1 - h;
     D.hdPillar(T.x, T.y + 38 * D.z, (64 + 34 * Math.sin(h * Math.PI)) * D.z * fade, (D.H * .95) * Math.min(1, h * 3), '#ea580c', '#ea580c', '#fff7ed', .82 * fade);
     D.flash(T.x, T.y, (56 + 170 * h) * D.z, '#facc15', fade * .92);
     D.hdRing(T.x, T.y + 24 * D.z, (36 + 190 * h) * D.z, (14 + 62 * h) * D.z, '#fdba74', D.u * 3.4, fade);
     for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + h * 1.6;
      const dist = (28 + h * 140) * D.z;
      D.hdFlame(T.x + Math.cos(a) * dist, T.y - h * 60 * D.z + Math.sin(a) * dist * .45, 22 * (1.35 - h * .4) * D.z, '#fef08a', '#f97316', '#b91c1c', fade, Math.sin(p * 12) * .16);
     }
     if (g && g.createRadialGradient) {
      const sunR = (42 + 65 * Math.sin(h * Math.PI)) * D.z;
      g.save(); g.globalAlpha = fade * .48;
      const gr = g.createRadialGradient(D.W * .5, D.H * .14, 0, D.W * .5, D.H * .14, sunR * 2.2);
      gr.addColorStop(0, '#fffbeb'); gr.addColorStop(.4, '#fde047'); gr.addColorStop(1, 'rgba(251,146,60,0)');
      g.fillStyle = gr; g.beginPath(); g.arc(D.W * .5, D.H * .14, sunR * 2.2, 0, Math.PI * 2); g.fill();
      g.restore();
     }
    }
   });
  });
 },

 maxgeyser(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 5px', scale: '1.12 .9', filter: 'brightness(1.3) drop-shadow(0 0 22px #0284c7)', offset: .26 },
   { translate: '14px -6px', scale: '1.08 .96', filter: 'brightness(1.6) drop-shadow(0 0 26px #38bdf8)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'Max Geyser', col: '#0ea5e9', dur: 1850, hitAt: .48, shake: 24, hitstop: 64 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#0c4a6e', (p < .48 ? .3 : .44) * Math.sin(p * Math.PI));
   // Heavy rain clouds & streaks after impact
   if (p >= .48) {
    const rq = D.clamp((p - .48) / .52);
    for (let i = 0; i < 32; i++) {
     const rx = (D.rand2(i, 7) * D.W + p * 90 * D.z) % D.W;
     const ry = (D.rand2(i, 13) * D.H + p * 460 * D.z) % D.H;
     D.line(rx, ry, rx - 8 * D.z, ry + 26 * D.z, i % 2 ? '#bae6fd' : '#38bdf8', D.u * 1.1, .55 * (1 - rq * .4));
    }
   }
   ts.forEach((T) => {
    if (p < .5) {
     // Enormous rotating deep blue water sphere with floating rings
     const q = D.clamp((p - .18) / .3);
     const bx = p < .18 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .18 ? M.y - 54 * D.z : D.lerp(M.y - 54 * D.z, T.y, q * q);
     const r = (p < .18 ? D.lerp(18, 48, p / .18) : D.lerp(48, 56, q)) * D.z;
     D.hdOrb(bx, by, r, '#ffffff', '#0369a1', '#0369a1', .82);
     D.hdOrb(bx - r * .16, by - r * .16, r * .72, '#ffffff', '#0284c7', '#0284c7', .9);
     D.hdOrb(bx - r * .25, by - r * .25, r * .36, '#ffffff', '#bae6fd', '#bae6fd', .92);
     D.hdRing(bx, by, r * 1.32, r * .42, '#7dd3fc', D.u * 2.2, .85);
     D.hdRing(bx, by, r * 1.18, r * .72, '#e0f2fe', D.u * 1.6, .75);
    }
    if (p >= .45) {
     // Towering water pillar & tidal wave splash explosion
     const h = D.clamp((p - .45) / .55), fade = 1 - h;
     const colH = Math.min(1, h * 3.2) * (D.H * .9);
     D.hdPillar(T.x, T.y + 38 * D.z, (58 + 30 * Math.sin(h * Math.PI)) * D.z * fade, colH, '#0284c7', '#0284c7', '#e0f2fe', .82 * fade);
     D.hdRing(T.x, T.y + 28 * D.z, (36 + 185 * h) * D.z, (14 + 58 * h) * D.z, '#bae6fd', D.u * 3.2, fade);
     D.hdRing(T.x, T.y + 28 * D.z, (24 + 135 * h) * D.z, (10 + 42 * h) * D.z, '#38bdf8', D.u * 2.4, fade);
     for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const sp = (20 + h * 130) * D.z;
      D.hdOrb(T.x + Math.cos(a) * sp, T.y + 22 * D.z - Math.abs(Math.sin(a * 2)) * 78 * D.z * (1 - h * .5), (6 + (i % 3) * 3.5) * D.z, '#ffffff', i % 2 ? '#e0f2fe' : '#38bdf8', i % 2 ? '#e0f2fe' : '#38bdf8', fade * env);
     }
    }
   });
  });
 },

 maxovergrowth(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 4px', scale: '1.12 .9', filter: 'brightness(1.3) drop-shadow(0 0 22px #22c55e)', offset: .26 },
   { translate: '12px -6px', scale: '1.08 .95', filter: 'brightness(1.55) drop-shadow(0 0 26px #86efac)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'Max Overgrowth', col: '#22c55e', dur: 1850, hitAt: .48, shake: 20, hitstop: 58 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#052e16', .42 * Math.sin(p * Math.PI));
   // Lush Grassy Terrain floor pulse across arena after impact
   if (p >= .48) {
    const tq = D.clamp((p - .48) / .52);
    D.px(0, D.H * .6, D.W, D.H * .4, '#16a34a', .18 * (1 - tq * .45));
    D.hdRing(D.W * .5, D.H * .76, (60 + tq * D.W * .55), (18 + tq * D.H * .18), '#86efac', D.u * 2.4, .65 * (1 - tq));
    for (let i = 0; i < 12; i++) {
     const fx = D.rand2(i, 19) * D.W, fy = D.H * (.64 + D.rand2(i, 23) * .28);
     D.stamp(i % 2 ? 'leaf' : 'star4', fx, fy - tq * 18 * D.z, 1.0, { '+': '#fef08a', '#': i % 2 ? '#4ade80' : '#f472b6', '-': '#15803d' }, (1 - tq * .45) * .85);
    }
   }
   ts.forEach((T) => {
    if (p < .5) {
     const q = D.clamp((p - .18) / .3);
     const bx = p < .18 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .18 ? M.y - 44 * D.z : D.lerp(M.y - 44 * D.z, T.y, q);
     const r = (p < .18 ? D.lerp(18, 44, p / .18) : D.lerp(44, 52, q)) * D.z;
     D.hdOrb(bx, by, r, '#ffffff', '#16a34a', '#16a34a', .82);
     D.hdOrb(bx, by, r * .6, '#ffffff', '#86efac', '#86efac', .92);
     for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + p * 7;
      D.hdLeaf(bx + Math.cos(a) * r * 1.2, by + Math.sin(a) * r * .9, 18 * (1.15) * D.z, '#dcfce7', '#22c55e', '#14532d', p * 4, .9);
     }
    }
    if (p >= .45) {
     const h = D.clamp((p - .45) / .55), fade = 1 - h;
     // Thick vines erupting from ground around each target
     for (let i = -3; i <= 3; i++) {
      const vh = (85 + (3 - Math.abs(i)) * 34) * Math.min(1, h * 2.4) * D.z;
      const bx = T.x + i * 22 * D.z;
      const sway = Math.sin(p * 8 + i) * 14 * D.z;
      D.line(bx, T.y + 34 * D.z, bx + sway, T.y + 34 * D.z - vh, i === 0 ? '#14532d' : '#15803d', D.u * (i === 0 ? 6 : 4), fade * env, 10 * D.z, i + 7);
      D.line(bx, T.y + 34 * D.z, bx + sway, T.y + 34 * D.z - vh, '#86efac', D.u * 1.6, .8 * fade, 6 * D.z, i + 7);
     }
     D.hdRing(T.x, T.y + 28 * D.z, (32 + 165 * h) * D.z, (12 + 54 * h) * D.z, '#4ade80', D.u * 3, fade);
     for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + h * 2.2;
      const r = (24 + h * 118) * D.z;
      D.stamp(i % 2 ? 'leaf' : 'star4', T.x + Math.cos(a) * r, T.y - 8 * D.z + Math.sin(a) * r * .55, 1.2, { '+': '#dcfce7', '#': '#4ade80', '-': '#166534' }, fade);
     }
    }
   });
  });
 },

 maxlightning(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -10px', scale: '1.1 .94', filter: 'brightness(1.45) drop-shadow(0 0 24px #facc15)', offset: .28 },
   { translate: '10px 4px', scale: '1.08 .92', filter: 'brightness(1.85) drop-shadow(0 0 30px #fef08a)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'Max Lightning', col: '#facc15', dur: 1800, hitAt: .46, shake: 24, hitstop: 66 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#1e1b4b', .52 * Math.sin(p * Math.PI));
   // Electric Terrain floor pattern after impact
   if (p >= .46) {
    const tq = D.clamp((p - .46) / .54);
    D.px(0, D.H * .6, D.W, D.H * .4, '#facc15', .16 * (1 - tq * .5));
    for (let i = 0; i < 6; i++) {
     const gx = D.rand2(i, 31) * D.W * .85;
     const gy = D.H * (.64 + D.rand2(i, 37) * .26);
     D.bolt(gx, gy, gx + 120 * D.z, gy + (i % 2 ? 12 : -12) * D.z, '#facc15', '#fefce8', D.u * 1.8, 12 * D.z, i + Math.floor(p * 18), (1 - tq * .5) * .85);
    }
   }
   if (p < .44) {
    // Gathering central electrical sphere above giant user's head
    const q = p / .44;
    const cx = M.x, cy = M.y - 68 * D.z;
    D.hdOrb(cx, cy, (22 + 30 * q) * D.z, '#ffffff', '#facc15', '#facc15', .78);
    D.hdOrb(cx, cy, (14 + 18 * q) * D.z, '#ffffff', '#fefce8', '#fefce8', .95);
    for (let i = 0; i < 5; i++) {
     const a = (i / 5) * Math.PI * 2 + p * 9;
     D.bolt(cx, cy, cx + Math.cos(a) * 68 * D.z, cy + Math.sin(a) * 44 * D.z, '#facc15', '#fefce8', D.u * 2, 16 * D.z, i + Math.floor(p * 15), q);
    }
   }
   ts.forEach((T) => {
    if (p >= .28 && p < .88) {
     const strike = D.clamp((p - .28) / .6), a = strike < .7 ? 1 : D.clamp((1 - strike) / .3);
     // Enormous branching lightning bolts striking down
     for (let b = -2; b <= 2; b++) {
      D.bolt(T.x + b * 34 * D.z, -10, T.x + b * 12 * D.z, T.y + 22 * D.z, '#facc15', '#fefce8', D.u * (b === 0 ? 5.2 : 2.6), 26 * D.z, b + 5 + Math.floor(p * 16), a);
     }
     D.flash(T.x, T.y, (46 + 145 * strike) * D.z, '#fef08a', a * .9);
     D.hdRing(T.x, T.y + 28 * D.z, (32 + 180 * strike) * D.z, (12 + 56 * strike) * D.z, '#fde047', D.u * 3.2, 1 - strike);
    }
   });
  });
 },

 maxhailstorm(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 4px', scale: '1.12 .9', filter: 'brightness(1.3) drop-shadow(0 0 22px #38bdf8)', offset: .26 },
   { translate: '10px -4px', scale: '1.08 .95', filter: 'brightness(1.6) drop-shadow(0 0 26px #e0f2fe)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'Max Hailstorm', col: '#67e8f9', dur: 1840, hitAt: .5, shake: 22, hitstop: 58 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#082f49', .48 * Math.sin(p * Math.PI));
   // Falling hail particles sweeping entire arena after impact
   if (p >= .46) {
    const hq = D.clamp((p - .46) / .54);
    for (let i = 0; i < 28; i++) {
     const hx = (D.rand2(i, 3) * D.W + p * 140 * D.z) % D.W;
     const hy = (D.rand2(i, 9) * D.H + p * 340 * D.z) % D.H;
     D.diamond(hx, hy, (4 + (i % 3) * 2) * D.z, i % 2 ? '#ffffff' : '#a5f3fc', .85 * (1 - hq * .35));
    }
   }
   ts.forEach((T) => {
    if (p < .5) {
     const q = D.clamp((p - .18) / .3);
     const bx = p < .18 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .18 ? M.y - 52 * D.z : D.lerp(M.y - 52 * D.z, T.y, q * q);
     const r = (p < .18 ? D.lerp(18, 46, p / .18) : D.lerp(46, 54, q)) * D.z;
     D.hdBarrierPanel(bx, by, r, '#ffffff', '#06b6d4', '#06b6d4', p * 1.4, .85);
     D.hdBarrierPanel(bx, by, r, '#e0f2fe', '#e0f2fe', '#e0f2fe', p * 4, .95);
     for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + p * 7;
      D.hdCrystal(bx + Math.cos(a) * r * 1.15, by + Math.sin(a) * r * .85, 18 * (1.1) * D.z, '#e0f2fe', '#38bdf8', '#0369a1', p * 2.5, .9);
     }
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54), fade = 1 - h;
     for (let i = 0; i < 5; i++) {
      const tp = D.clamp((h - i * .06) / .45);
      const ix = T.x + (i - 2) * 34 * D.z;
      const iy = D.lerp(-50 * D.z, T.y + 16 * D.z, tp * tp);
      const sz = (i === 2 ? 2.5 : 1.7) * D.z;
      D.hdBarrierPanel(ix, iy, 16 * sz, '#ffffff', '#06b6d4', '#06b6d4', p * 1.4, .82 * fade * env);
      D.hdBarrierPanel(ix, iy, 16 * sz, '#e0f2fe', '#e0f2fe', '#e0f2fe', .4 + i, fade * env);
     }
     D.flash(T.x, T.y, (42 + 135 * h) * D.z, '#cffafe', fade * .8);
     D.hdRing(T.x, T.y + 24 * D.z, (32 + 170 * h) * D.z, (12 + 54 * h) * D.z, '#cffafe', D.u * 3, fade);
    }
   });
  });
 },

 maxrockfall(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 6px', scale: '1.14 .88', filter: 'brightness(1.25) drop-shadow(0 0 22px #d97706)', offset: .28 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.45) drop-shadow(0 0 24px #fbbf24)', offset: .5 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'Max Rockfall', col: '#d97706', dur: 1850, hitAt: .5, shake: 26, hitstop: 66 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#451a03', (p < .5 ? .34 : .48) * Math.sin(p * Math.PI));
   // Swirling sandstorm particles after impact
   if (p >= .48) {
    const sq = D.clamp((p - .48) / .52);
    for (let i = 0; i < 32; i++) {
     const sx = (D.rand2(i, 41) * D.W + p * 380 * D.z) % D.W;
     const sy = (D.rand2(i, 43) * D.H + Math.sin(p * 6 + i) * 32 * D.z) % D.H;
     D.px(sx, sy, D.u * 2.2, D.u * 1.4, i % 2 ? '#fcd34d' : '#b45309', .58 * (1 - sq * .3));
    }
   }
   ts.forEach((T) => {
    if (p < .5) {
     // Rotating cluster of glowing-cracked boulders launching from giant user
     const q = D.clamp((p - .18) / .3);
     const cx = p < .18 ? M.x : D.lerp(M.x, T.x, q);
     const cy = p < .18 ? M.y - 54 * D.z : D.lerp(M.y - 54 * D.z, T.y, q * q);
     for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + p * 7;
      const rx = cx + Math.cos(a) * 28 * D.z, ry = cy + Math.sin(a) * 20 * D.z;
      D.hdBoulder(rx, ry, 18 * (i === 0 ? 1.8 : 1.35) * D.z, '#f97316', env, p * 3);
     }
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54), fade = 1 - h;
     for (let i = 0; i < 4; i++) {
      const tp = D.clamp((h - i * .06) / .45);
      const rx = T.x + (i - 1.5) * 36 * D.z;
      const ry = D.lerp(-50 * D.z, T.y + 12 * D.z, tp * tp);
      const rad = (i === 1 ? 30 : 22) * D.z;
      D.hdOrb(rx, ry, rad, '#ffffff', '#78350f', '#78350f', fade * env);
      D.hdOrb(rx - rad * .18, ry - rad * .18, rad * .72, '#ffffff', '#b45309', '#b45309', fade * env);
      D.hdOrb(rx - rad * .3, ry - rad * .3, rad * .32, '#ffffff', '#fde68a', '#fde68a', .88 * fade * env);
     }
     D.hdRing(T.x, T.y + 28 * D.z, (34 + 175 * h) * D.z, (12 + 58 * h) * D.z, '#fcd34d', D.u * 3.4, fade);
     for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      D.px(T.x + Math.cos(a) * h * 135 * D.z, T.y + 20 * D.z + Math.sin(a) * h * 46 * D.z - h * 34 * D.z, D.u * 2.8, D.u * 2.8, i % 2 ? '#fcd34d' : '#d97706', fade);
     }
    }
   });
  });
 },

 maxstrike(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 4px', scale: '1.14 .88', filter: 'brightness(1.35) drop-shadow(0 0 22px #f8fafc)', offset: .26 },
   { translate: '16px -6px', scale: '1.08 .96', filter: 'brightness(1.75) drop-shadow(0 0 28px #fef08a)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1520, 0);
  return runPixelFX(ctx, { label: 'Max Strike', col: '#e2e8f0', dur: 1720, hitAt: .46, shake: 24, hitstop: 64 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#1e293b', .38 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .5) {
     // Enormous white & golden sphere with rotating rings traveling as compressed shockwave
     const q = D.clamp((p - .16) / .3);
     const bx = p < .16 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .16 ? M.y - 12 * D.z : D.lerp(M.y - 12 * D.z, T.y, q);
     const r = (p < .16 ? D.lerp(18, 44, p / .16) : D.lerp(44, 52, q)) * D.z;
     D.hdOrb(bx, by, r, '#ffffff', '#fef08a', '#fef08a', .62);
     D.hdOrb(bx, by, r * .72, '#ffffff', '#ffffff', '#ffffff', .95);
     D.hdRing(bx, by, r * 1.38, r * .46, '#fef08a', D.u * 2.4, .88);
     D.hdRing(bx, by, r * 1.24, r * .76, '#ffffff', D.u * 1.8, .85);
     if (p >= .16) {
      for (let t = 1; t <= 3; t++) {
       const tq = Math.max(0, q - t * .16);
       D.hdRing(D.lerp(M.x, T.x, tq), D.lerp(M.y - 12 * D.z, T.y, tq), (24 + t * 14) * D.z, (14 + t * 8) * D.z, '#f8fafc', D.u * 2, .7 - t * .15);
      }
     }
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56), fade = 1 - h;
     D.flash(T.x, T.y, (48 + 165 * h) * D.z, '#fef08a', fade * .88);
     for (let r = 0; r < 3; r++) {
      const rh = D.clamp(h * 1.25 - r * .18);
      D.hdRing(T.x, T.y, (28 + 175 * rh) * D.z, (14 + 100 * rh) * D.z, r % 2 ? '#fdba74' : '#ffffff', D.u * 3.2, (1 - rh) * fade);
     }
     D.speedlines(T.x, T.y, 16, '#f8fafc', 20 * D.z, (52 + 125 * h) * D.z, D.u * 1.8, fade * .85, 0);
     // Downward Speed drop indicator (blue-white current flowing down)
     if (h > .22) {
      const dh = (h - .22) / .78;
      D.hdRing(T.x, T.y - 34 * D.z + dh * 72 * D.z, 44 * D.z, 14 * D.z, '#7dd3fc', D.u * 2.4, 1 - dh);
      const ay = T.y - 46 * D.z + dh * 26 * D.z;
      D.line(T.x, ay - 14 * D.z, T.x, ay + 6 * D.z, '#7dd3fc', D.u * 2.8, 1 - dh);
      D.line(T.x - 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#e0f2fe', D.u * 2.4, 1 - dh);
      D.line(T.x + 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#e0f2fe', D.u * 2.4, 1 - dh);
     }
    }
   });
  });
 },

 maxknuckle(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-12px 4px', scale: '1.14 .88', filter: 'brightness(1.35) drop-shadow(0 0 22px #ef4444)', offset: .28 },
   { translate: '22px -6px', scale: '1.1 .94', filter: 'brightness(1.75) drop-shadow(0 0 28px #f97316)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1550, 0);
  return runPixelFX(ctx, { label: 'Max Knuckle', col: '#ef4444', dur: 1750, hitAt: .46, shake: 26, hitstop: 68 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   D.tintScreen('#450a0a', .44 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .54) {
     // Massive red-orange energy fist launching with concentric shockwaves
     const q = D.clamp((p - .14) / .32);
     const fx = D.lerp(M.x, T.x, q), fy = D.lerp(M.y - 14 * D.z, T.y, q);
     for (let r = 0; r < 2; r++) {
      const rq = Math.max(0, q - r * .16);
      D.hdRing(D.lerp(M.x, T.x, rq), D.lerp(M.y - 14 * D.z, T.y, rq), (26 + r * 14) * D.z, (18 + r * 10) * D.z, '#fdba74', D.u * 2.4, .82 - r * .2);
     }
     D.stamp('fist', fx, fy, 3.3, { '+': '#fef08a', '#': '#ef4444', '-': '#7f1d1d' }, 1);
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     D.flash(T.x, T.y, (50 + 160 * h) * D.z, '#ef4444', fade * .88);
     D.hdRing(T.x, T.y + 12 * D.z, (30 + 170 * h) * D.z, (16 + 88 * h) * D.z, '#fca5a5', D.u * 3.6, fade);
     D.speedlines(T.x, T.y, 16, '#fed7aa', 22 * D.z, (52 + 125 * h) * D.z, D.u * 1.9, fade, 0);
    }
   });
   // Powerful red energy rings & upward Attack boost indicator on user & ally
   if (p >= .54) {
    const bh = D.clamp((p - .54) / .46);
    allies.forEach((aEl) => {
     const A = D.midOf(aEl);
     D.hdRing(A.x, A.y + 24 * D.z - bh * 74 * D.z, 46 * D.z, 16 * D.z, '#f97316', D.u * 2.8, 1 - bh);
     D.hdOrb(A.x, A.y, 44 * D.z * (1 - bh * .3), '#ffffff', '#ef4444', '#ef4444', .22 * (1 - bh));
     const ay = A.y - 26 * D.z - bh * 26 * D.z;
     D.line(A.x, ay + 14 * D.z, A.x, ay - 6 * D.z, '#ef4444', D.u * 2.8, 1 - bh);
     D.line(A.x - 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#fef08a', D.u * 2.4, 1 - bh);
     D.line(A.x + 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#fef08a', D.u * 2.4, 1 - bh);
    });
   }
  });
 },

 maxooze(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 5px', scale: '1.12 .9', filter: 'brightness(1.3) drop-shadow(0 0 22px #a855f7)', offset: .26 },
   { translate: '14px -5px', scale: '1.08 .95', filter: 'brightness(1.6) drop-shadow(0 0 26px #c084fc)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'Max Ooze', col: '#a855f7', dur: 1820, hitAt: .46, shake: 22, hitstop: 60 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   D.tintScreen('#2e1065', .48 * Math.sin(p * Math.PI));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   ts.forEach((T) => {
    if (p < .48) {
     // Bubbling purple toxic sphere with orbiting droplets
     const q = D.clamp((p - .16) / .3);
     const bx = p < .16 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .16 ? M.y - 48 * D.z : D.lerp(M.y - 48 * D.z, T.y, q * q);
     const r = (p < .16 ? D.lerp(18, 46, p / .16) : D.lerp(46, 54, q)) * D.z;
     D.hdOrb(bx, by, r, '#ffffff', '#7e22ce', '#7e22ce', .88);
     D.hdOrb(bx - r * .16, by - r * .16, r * .68, '#ffffff', '#a855f7', '#a855f7', .92);
     D.hdOrb(bx - r * .28, by - r * .28, r * .28, '#ffffff', '#e9d5ff', '#e9d5ff', .9);
     for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + p * 8;
      D.hdOrb(bx + Math.cos(a) * r * 1.25, by + Math.sin(a) * r * .9, (5 + (i % 2) * 3) * D.z, '#ffffff', i % 3 === 0 ? '#a3e635' : '#c084fc', i % 3 === 0 ? '#a3e635' : '#c084fc', .9);
     }
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     D.hdPillar(T.x, T.y + 34 * D.z, 46 * D.z * fade, 240 * D.z * Math.min(1, h * 2.5), '#9333ea', '#9333ea', '#e9d5ff', .62 * fade);
     D.flash(T.x, T.y, (42 + 135 * h) * D.z, '#a855f7', fade * .85);
     D.hdRing(T.x, T.y + 28 * D.z, (30 + 150 * h) * D.z, (12 + 52 * h) * D.z, '#a3e635', D.u * 2.8, fade);
     for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const bx = T.x + Math.cos(a) * (20 + h * 112) * D.z;
      const by = T.y + 22 * D.z - Math.sin(h * Math.PI) * 92 * D.z + Math.sin(a * 2) * 20 * D.z;
      D.hdOrb(bx, by, (7 + (i % 3) * 4) * D.z, '#ffffff', i % 3 === 0 ? '#a3e635' : i % 2 ? '#c084fc' : '#7e22ce', i % 3 === 0 ? '#a3e635' : i % 2 ? '#c084fc' : '#7e22ce', fade * env);
     }
    }
   });
   // Purple energy pulse & upward SpA indicator on user's allies
   if (p >= .56) {
    const bh = D.clamp((p - .56) / .44);
    allies.forEach((aEl) => {
     const A = D.midOf(aEl);
     D.vortex(A.x, A.y + 22 * D.z - bh * 70 * D.z, 46 * D.z, 15 * D.z, 2.2, '#d8b4fe', D.u * 2.4, 1 - bh, p * 8);
     const ay = A.y - 26 * D.z - bh * 26 * D.z;
     D.line(A.x, ay + 14 * D.z, A.x, ay - 6 * D.z, '#c084fc', D.u * 2.8, 1 - bh);
     D.line(A.x - 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#e9d5ff', D.u * 2.4, 1 - bh);
     D.line(A.x + 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#e9d5ff', D.u * 2.4, 1 - bh);
    });
   }
  });
 },

 maxquake(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -12px', scale: '1.08 .94', filter: 'brightness(1.25) drop-shadow(0 0 18px #ca8a04)', offset: .26 },
   { translate: '0 10px', scale: '1.16 .84', filter: 'brightness(1.55) drop-shadow(0 0 28px #facc15)', offset: .46 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'Max Quake', col: '#ca8a04', dur: 1800, hitAt: .46, shake: 28, hitstop: 68 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   D.tintScreen('#422006', .44 * Math.sin(p * Math.PI));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   ts.forEach((T) => {
    // Glowing ground cracks racing from giant user's stomp toward target
    const cq = D.clamp(p / .48);
    D.line(M.x, M.y + 32 * D.z, D.lerp(M.x, T.x, cq), D.lerp(M.y + 32 * D.z, T.y + 28 * D.z, cq), '#facc15', D.u * 3.2, .9 * env, 14 * D.z, 3);
    D.line(M.x, M.y + 32 * D.z, D.lerp(M.x, T.x, cq), D.lerp(M.y + 32 * D.z, T.y + 28 * D.z, cq), '#78350f', D.u * 6, .72 * env, 14 * D.z, 3);
    if (p >= .4) {
     const h = D.clamp((p - .4) / .6), fade = 1 - h;
     // Massive rock & earth pillars erupting beneath opponents
     for (let i = -2; i <= 2; i++) {
      const ph = D.clamp((h - Math.abs(i) * .06) / .38);
      const eh = (54 + (2 - Math.abs(i)) * 38) * ph * D.z;
      D.px(T.x + i * 28 * D.z - 12 * D.z, T.y + 32 * D.z - eh, 24 * D.z, eh, i % 2 ? '#92400e' : '#ca8a04', fade * env);
      D.px(T.x + i * 28 * D.z - 7 * D.z, T.y + 32 * D.z - eh, 14 * D.z, 10 * D.z, '#fde047', .82 * fade * env);
     }
     D.hdRing(T.x, T.y + 28 * D.z, (34 + 180 * h) * D.z, (12 + 56 * h) * D.z, '#facc15', D.u * 3.4, fade);
     for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      D.hdBoulder(T.x + Math.cos(a) * h * 115 * D.z, T.y + 20 * D.z - Math.sin(h * Math.PI) * 76 * D.z, 18 * (1.15 - h * .3) * D.z, '#f97316', fade, p * 3);
     }
    }
   });
   // Brown-golden protective SpD boost waves on user's allies
   if (p >= .54) {
    const bh = D.clamp((p - .54) / .46);
    allies.forEach((aEl) => {
     const A = D.midOf(aEl);
     D.hdRing(A.x, A.y + 22 * D.z - bh * 62 * D.z, 46 * D.z, 15 * D.z, '#fde047', D.u * 2.6, 1 - bh);
     D.hdOrb(A.x, A.y, 44 * D.z * (1 - bh * .3), '#ffffff', '#ca8a04', '#ca8a04', .2 * (1 - bh));
     const ay = A.y - 26 * D.z - bh * 26 * D.z;
     D.line(A.x, ay + 14 * D.z, A.x, ay - 6 * D.z, '#facc15', D.u * 2.8, 1 - bh);
     D.line(A.x - 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#fef08a', D.u * 2.4, 1 - bh);
     D.line(A.x + 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#fef08a', D.u * 2.4, 1 - bh);
    });
   }
  });
 },

 maxairstream(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px -6px', scale: '1.12 .92', filter: 'brightness(1.3) drop-shadow(0 0 22px #38bdf8)', offset: .26 },
   { translate: '14px -10px', scale: '1.08 .96', filter: 'brightness(1.6) drop-shadow(0 0 26px #bae6fd)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'Max Airstream', col: '#38bdf8', dur: 1780, hitAt: .46, shake: 20, hitstop: 54 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   D.tintScreen('#0f172a', .34 * Math.sin(p * Math.PI));
   const env = Math.sin(p * Math.PI);
   ts.forEach((T) => {
    // Traveling tornado vortex from giant user -> target
    const tq = D.clamp(p / .5);
    const tx = D.lerp(M.x, T.x, tq), ty = D.lerp(M.y, T.y, tq);
    for (let r = 0; r < 9; r++) {
     const ry = ty + 34 * D.z - r * 17 * D.z;
     const rx = (22 + r * 11 + Math.sin(p * 16 + r) * 9) * D.z;
     const ox = Math.sin(p * 14 + r * .7) * 16 * D.z;
     D.hdRing(tx + ox, ry, rx, rx * .32, r % 2 ? '#e0f2fe' : '#7dd3fc', D.u * 2.5, .9 * env);
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56);
     D.hdRing(T.x, T.y, (28 + 165 * h) * D.z, (16 + 90 * h) * D.z, '#bae6fd', D.u * 3, 1 - h);
     D.speedlines(T.x, T.y, 14, '#e0f2fe', 20 * D.z, (46 + 115 * h) * D.z, D.u * 1.6, 1 - h, p * 4);
    }
   });
   // Upward airflow & Speed boost indicators on user's team
   if (p >= .54) {
    const bh = D.clamp((p - .54) / .46);
    allies.forEach((aEl) => {
     const A = D.midOf(aEl);
     for (let i = 0; i < 3; i++) {
      const sy = A.y + 28 * D.z - ((bh * 1.4 + i * .33) % 1) * 78 * D.z;
      D.line(A.x - 32 * D.z, sy, A.x + 32 * D.z, sy - 14 * D.z, '#bae6fd', D.u * 1.8, (1 - bh) * .85, 6 * D.z, i);
     }
     const ay = A.y - 26 * D.z - bh * 26 * D.z;
     D.line(A.x, ay + 14 * D.z, A.x, ay - 6 * D.z, '#38bdf8', D.u * 2.8, 1 - bh);
     D.line(A.x - 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#e0f2fe', D.u * 2.4, 1 - bh);
     D.line(A.x + 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#e0f2fe', D.u * 2.4, 1 - bh);
    });
   }
  });
 },

 maxmindstorm(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -8px', scale: '1.1 .92', filter: 'brightness(1.35) drop-shadow(0 0 22px #ec4899)', offset: .28 },
   { translate: '10px -4px', scale: '1.08 .95', filter: 'brightness(1.65) drop-shadow(0 0 26px #c084fc)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'Max Mindstorm', col: '#ec4899', dur: 1800, hitAt: .48, shake: 20, hitstop: 56 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#500724', .46 * Math.sin(p * Math.PI));
   const env = Math.sin(p * Math.PI);
   // Psychic Terrain floor rings after impact
   if (p >= .48) {
    const tq = D.clamp((p - .48) / .52);
    D.px(0, D.H * .6, D.W, D.H * .4, '#ec4899', .16 * (1 - tq * .45));
    D.hdRing(D.W * .5, D.H * .76, (50 + tq * D.W * .5), (16 + tq * D.H * .16), '#f472b6', D.u * 2.4, .75 * (1 - tq));
   }
   ts.forEach((T) => {
    if (p < .5) {
     // Floating psychic sphere with rotating geometric rings & symbols
     const q = D.clamp((p - .18) / .3);
     const bx = p < .18 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .18 ? M.y - 54 * D.z : D.lerp(M.y - 54 * D.z, T.y, q);
     const r = (p < .18 ? D.lerp(18, 44, p / .18) : D.lerp(44, 52, q)) * D.z;
     D.hdOrb(bx, by, r, '#ffffff', '#c084fc', '#c084fc', .75);
     D.hdOrb(bx, by, r * .55, '#ffffff', '#fbcfe8', '#fbcfe8', .95);
     D.hdBarrierPanel(bx, by, r * 1.25, '#f472b6', '#f472b6', '#f472b6', p * 4, .92);
     D.hdBarrierPanel(bx, by, r * 1.05, '#e9d5ff', '#e9d5ff', '#e9d5ff', -p * 3, .85);
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56);
     D.flash(T.x, T.y, (44 + 145 * h) * D.z, '#f472b6', (1 - h) * .85);
     for (let r = 0; r < 4; r++) {
      const rh = (h * 1.35 + r * .22) % 1;
      D.hdRing(T.x, T.y, (26 + 165 * rh) * D.z, (14 + 72 * rh) * D.z, r % 2 ? '#f472b6' : '#c084fc', D.u * 2.8, (1 - rh) * env);
     }
     D.hdBarrierPanel(T.x, T.y - 8 * D.z, (56 + 48 * h) * D.z, '#f9a8d4', '#f9a8d4', '#f9a8d4', p * 3, (1 - h) * .9);
    }
   });
  });
 },

 maxflutterby(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px -4px', scale: '1.12 .92', filter: 'brightness(1.3) drop-shadow(0 0 22px #84cc16)', offset: .26 },
   { translate: '12px -4px', scale: '1.08 .95', filter: 'brightness(1.55) drop-shadow(0 0 24px #bef264)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'Max Flutterby', col: '#84cc16', dur: 1760, hitAt: .48, shake: 18, hitstop: 48 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#1a2e05', .38 * Math.sin(p * Math.PI));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   ts.forEach((T) => {
    // Rotating swarm of luminous insects engulfing target
    for (let i = 0; i < 20; i++) {
     const t = D.clamp((p - i * .02) / .58);
     const ox = Math.sin(t * 14 + i * 1.1) * (32 + (i % 3) * 14) * D.z;
     const oy = Math.cos(t * 11 + i * .9) * (36 + (i % 2) * 12) * D.z;
     const px_ = D.lerp(M.x, T.x, t) + ox;
     const py_ = D.lerp(M.y, T.y, t) + oy;
     D.stamp(i % 2 ? 'bug' : 'star4', px_, py_, 1.05 + (i % 2) * .35, { '+': '#ecfccb', '#': i % 2 ? '#a3e635' : '#65a30d', '-': '#365314' }, env);
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54);
     D.hdRing(T.x, T.y, (24 + 140 * h) * D.z, (14 + 82 * h) * D.z, '#bef264', D.u * 2.8, 1 - h);
     // Downward SpA drop indicator (violet-green energy current)
     if (h > .2) {
      const dh = (h - .2) / .8;
      D.hdRing(T.x, T.y - 32 * D.z + dh * 68 * D.z, 44 * D.z, 14 * D.z, '#a78bfa', D.u * 2.4, 1 - dh);
      const ay = T.y - 46 * D.z + dh * 26 * D.z;
      D.line(T.x, ay - 14 * D.z, T.x, ay + 6 * D.z, '#bef264', D.u * 2.8, 1 - dh);
      D.line(T.x - 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#ecfccb', D.u * 2.4, 1 - dh);
      D.line(T.x + 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#ecfccb', D.u * 2.4, 1 - dh);
     }
    }
   });
  });
 },

 maxphantasm(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px -4px', scale: '1.1 .94', filter: 'brightness(1.25) drop-shadow(0 0 24px #6366f1)', offset: .28 },
   { translate: '10px -4px', scale: '1.08 .95', filter: 'brightness(1.55) drop-shadow(0 0 28px #a855f7)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'Max Phantasm', col: '#6366f1', dur: 1780, hitAt: .48, shake: 22, hitstop: 58 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#0f0722', .62 * Math.sin(p * Math.PI));
   const env = Math.sin(p * Math.PI);
   ts.forEach((T) => {
    if (p < .52) {
     // Spectral sphere containing ghostly faces traveling with dark smoke trail
     const q = D.clamp((p - .16) / .32);
     const bx = p < .16 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .16 ? M.y - 24 * D.z : D.lerp(M.y - 24 * D.z, T.y, q);
     const r = (p < .16 ? D.lerp(18, 46, p / .16) : D.lerp(46, 54, q)) * D.z;
     D.hdOrb(bx, by, r, '#ffffff', '#1e1b4b', '#1e1b4b', .9);
     D.hdRing(bx, by, r * 1.24, r * .65, '#818cf8', D.u * 2.4, .88);
     D.hdGhostFace(bx, by, 20 * (2.0) * D.z, .95);
     if (p >= .16) {
      for (let t = 1; t <= 4; t++) {
       const tq = Math.max(0, q - t * .12);
       D.hdOrb(D.lerp(M.x, T.x, tq), D.lerp(M.y - 24 * D.z, T.y, tq), (18 - t * 2) * D.z, '#ffffff', '#4338ca', '#4338ca', .42 * (1 - t * .18));
      }
     }
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54), fade = 1 - h;
     D.hdOrb(T.x, T.y, (32 + 54 * h) * D.z, '#ffffff', '#1e1b4b', '#1e1b4b', .72 * fade);
     for (let r = 0; r < 3; r++) {
      D.hdRing(T.x, T.y, (32 + r * 30 + h * 72) * D.z, (20 + r * 16 + h * 42) * D.z, r % 2 ? '#a855f7' : '#6366f1', D.u * 2.8, fade * env);
     }
     for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + p * 3.4;
      D.hdGhostFace(T.x + Math.cos(a) * (24 + h * 88) * D.z, T.y + Math.sin(a) * (18 + h * 52) * D.z, 20 * (1.35) * D.z, fade);
     }
     // Downward Defense drop indicator
     if (h > .22) {
      const dh = (h - .22) / .78;
      const ay = T.y - 46 * D.z + dh * 26 * D.z;
      D.line(T.x, ay - 14 * D.z, T.x, ay + 6 * D.z, '#a855f7', D.u * 2.8, 1 - dh);
      D.line(T.x - 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#e9d5ff', D.u * 2.4, 1 - dh);
      D.line(T.x + 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#e9d5ff', D.u * 2.4, 1 - dh);
     }
    }
   });
  });
 },

 maxwyrmwind(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px -8px', scale: '1.14 .9', filter: 'brightness(1.35) drop-shadow(0 0 24px #6366f1)', offset: .28 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.7) drop-shadow(0 0 28px #38bdf8)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'Max Wyrmwind', col: '#6366f1', dur: 1800, hitAt: .48, shake: 24, hitstop: 62 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#1e1b4b', .5 * Math.sin(p * Math.PI));
   const env = Math.sin(p * Math.PI);
   ts.forEach((T) => {
    // Twisting twin draconic energy streams forming serpentine dragon silhouette
    for (let s = 0; s < 2; s++) {
     for (let i = 0; i < 20; i++) {
      const t = D.clamp((p * 1.18 - i * .028));
      const x = D.lerp(M.x, T.x, t) + Math.sin(t * 15 + s * Math.PI) * 38 * D.z;
      const y = D.lerp(M.y, T.y, t) + Math.cos(t * 15 + s * Math.PI) * 28 * D.z;
      D.hdOrb(x, y, (7 + (1 - t) * 8) * D.z, '#ffffff', s ? '#818cf8' : '#38bdf8', s ? '#818cf8' : '#38bdf8', env * (1 - i * .025));
     }
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56);
     D.flash(T.x, T.y, (46 + 150 * h) * D.z, '#818cf8', (1 - h) * .85);
     D.hdRing(T.x, T.y, (28 + 165 * h) * D.z, (18 + 90 * h) * D.z, '#a5b4fc', D.u * 3.2, 1 - h);
     // Downward Attack drop indicator
     if (h > .2) {
      const dh = (h - .2) / .8;
      D.hdRing(T.x, T.y - 32 * D.z + dh * 68 * D.z, 44 * D.z, 14 * D.z, '#818cf8', D.u * 2.4, 1 - dh);
      const ay = T.y - 46 * D.z + dh * 26 * D.z;
      D.line(T.x, ay - 14 * D.z, T.x, ay + 6 * D.z, '#a5b4fc', D.u * 2.8, 1 - dh);
      D.line(T.x - 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#e0e7ff', D.u * 2.4, 1 - dh);
      D.line(T.x + 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#e0e7ff', D.u * 2.4, 1 - dh);
     }
    }
   });
  });
 },

 maxdarkness(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 4px', scale: '1.12 .9', filter: 'brightness(.85) drop-shadow(0 0 24px #7e22ce)', offset: .28 },
   { translate: '12px -4px', scale: '1.08 .95', filter: 'brightness(1.3) drop-shadow(0 0 28px #a855f7)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'Max Darkness', col: '#334155', dur: 1780, hitAt: .48, shake: 24, hitstop: 62 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#020617', .72 * Math.sin(p * Math.PI));
   const env = Math.sin(p * Math.PI);
   ts.forEach((T) => {
    if (p < .5) {
     // Black-purple sphere with rotating shadow rings expanding as it travels
     const q = D.clamp((p - .16) / .3);
     const bx = p < .16 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .16 ? M.y - 24 * D.z : D.lerp(M.y - 24 * D.z, T.y, q);
     const r = (p < .16 ? D.lerp(18, 42, p / .16) : D.lerp(42, 62, q)) * D.z;
     D.hdOrb(bx, by, r, '#ffffff', '#020617', '#020617', .95);
     D.hdRing(bx, by, r * 1.24, r * .65, '#a855f7', D.u * 2.6, .9);
     D.hdRing(bx, by, r * 1.5, r * .92, '#475569', D.u * 2, .75);
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54), fade = 1 - h;
     const r = (36 + 80 * Math.sin(h * Math.PI)) * D.z;
     D.hdOrb(T.x, T.y, r, '#ffffff', '#020617', '#020617', .92 * fade);
     D.hdRing(T.x, T.y, r * 1.25, r * .76, '#a855f7', D.u * 3.2, fade);
     // Shadow tendrils emerging outward
     for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + h * 1.8;
      const d = (45 + 115 * h) * D.z;
      D.line(T.x, T.y, T.x + Math.cos(a) * d, T.y + Math.sin(a) * d * .65, i % 2 ? '#7e22ce' : '#1e293b', D.u * 2.8, fade * env, 12 * D.z, i);
     }
     // Downward SpD drop ripple
     if (h > .2) {
      const dh = (h - .2) / .8;
      D.hdRing(T.x, T.y - 32 * D.z + dh * 68 * D.z, 44 * D.z, 14 * D.z, '#a855f7', D.u * 2.4, 1 - dh);
      const ay = T.y - 46 * D.z + dh * 26 * D.z;
      D.line(T.x, ay - 14 * D.z, T.x, ay + 6 * D.z, '#c084fc', D.u * 2.8, 1 - dh);
      D.line(T.x - 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#e9d5ff', D.u * 2.4, 1 - dh);
      D.line(T.x + 10 * D.z, ay - 2 * D.z, T.x, ay + 8 * D.z, '#e9d5ff', D.u * 2.4, 1 - dh);
     }
    }
   });
  });
 },

 maxsteelspike(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 4px', scale: '1.12 .9', filter: 'brightness(1.35) drop-shadow(0 0 22px #cbd5e1)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.7) drop-shadow(0 0 26px #f8fafc)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'Max Steelspike', col: '#94a3b8', dur: 1780, hitAt: .46, shake: 24, hitstop: 60 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   D.tintScreen('#0f172a', .4 * Math.sin(p * Math.PI));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   ts.forEach((T) => {
    // Silver steel spikes materialize above giant user and slam into targets in sequence
    for (let i = -2; i <= 2; i++) {
     const ph = D.clamp((p - .12 - (i + 2) * .06) / .34);
     if (ph <= 0) continue;
     const sx = D.lerp(M.x + i * 26 * D.z, T.x + i * 22 * D.z, ph * ph);
     const sy = D.lerp(M.y - 68 * D.z, T.y + 18 * D.z, ph * ph);
     D.hdSpike(sx, (sy) - 28 * (1.55) * D.z, sx, (sy) + 18 * (1.55) * D.z, 9 * (1.55) * D.z, '#f8fafc', '#cbd5e1', '#334155', env);
     if (ph >= .9) {
      D.flash(T.x + i * 22 * D.z, T.y + 14 * D.z, 36 * D.z, '#e2e8f0', (1 - (p - .46) * 2) * .85);
     }
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56);
     D.hdRing(T.x, T.y + 24 * D.z, (30 + 165 * h) * D.z, (12 + 54 * h) * D.z, '#e2e8f0', D.u * 3, 1 - h);
    }
   });
   // Silver metallic protective Defense aura & upward indicator on user's allies
   if (p >= .54) {
    const bh = D.clamp((p - .54) / .46);
    allies.forEach((aEl) => {
     const A = D.midOf(aEl);
     D.hdRing(A.x, A.y + 20 * D.z - bh * 60 * D.z, 46 * D.z, 15 * D.z, '#cbd5e1', D.u * 2.8, 1 - bh);
     D.hdOrb(A.x, A.y, 44 * D.z * (1 - bh * .3), '#ffffff', '#94a3b8', '#94a3b8', .2 * (1 - bh));
     const ay = A.y - 26 * D.z - bh * 26 * D.z;
     D.line(A.x, ay + 14 * D.z, A.x, ay - 6 * D.z, '#cbd5e1', D.u * 2.8, 1 - bh);
     D.line(A.x - 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#f8fafc', D.u * 2.4, 1 - bh);
     D.line(A.x + 10 * D.z, ay + 2 * D.z, A.x, ay - 8 * D.z, '#f8fafc', D.u * 2.4, 1 - bh);
    });
   }
  });
 },

 maxstarfall(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -8px', scale: '1.1 .92', filter: 'brightness(1.35) drop-shadow(0 0 22px #f472b6)', offset: .28 },
   { translate: '10px -4px', scale: '1.08 .95', filter: 'brightness(1.65) drop-shadow(0 0 26px #fde68a)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'Max Starfall', col: '#f472b6', dur: 1840, hitAt: .48, shake: 20, hitstop: 56 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#4a044e', .4 * Math.sin(p * Math.PI));
   // Misty Terrain soft pink-white magical floor glow & descending stars after impact
   if (p >= .48) {
    const tq = D.clamp((p - .48) / .52);
    D.px(0, D.H * .6, D.W, D.H * .4, '#f9a8d4', .18 * (1 - tq * .45));
    for (let i = 0; i < 14; i++) {
     const sx = D.rand2(i, 51) * D.W;
     const sy = (D.rand2(i, 57) * D.H * .65 + tq * 110 * D.z);
     D.hdStar(sx, sy, 16 * (.95) * D.z, 5.5 * (.95) * D.z, 4, '#ffffff', '#fde047', (1 - tq * .4) * .9, p * 3);
    }
   }
   ts.forEach((T) => {
    if (p < .5) {
     // Radiant pink, white & golden sphere with orbiting stars launching to target
     const q = D.clamp((p - .18) / .3);
     const bx = p < .18 ? M.x : D.lerp(M.x, T.x, q);
     const by = p < .18 ? M.y - 52 * D.z : D.lerp(M.y - 52 * D.z, T.y, q);
     const r = (p < .18 ? D.lerp(18, 44, p / .18) : D.lerp(44, 52, q)) * D.z;
     D.hdOrb(bx, by, r, '#ffffff', '#f472b6', '#f472b6', .78);
     D.hdOrb(bx, by, r * .6, '#ffffff', '#fdf2f8', '#fdf2f8', .95);
     for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + p * 8;
      D.hdStar(bx + Math.cos(a) * r * 1.25, by + Math.sin(a) * r * .95, 16 * (1.15) * D.z, 5.5 * (1.15) * D.z, 4, '#ffffff', '#fde047', .95, p * 3);
     }
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56), fade = 1 - h;
     D.flash(T.x, T.y, (46 + 150 * h) * D.z, '#f9a8d4', fade * .88);
     D.starburst(T.x, T.y, 12, (32 + 155 * h) * D.z, (18 + 62 * h) * D.z, '#fdf2f8', fade * .75, h * 2);
     D.hdRing(T.x, T.y + 26 * D.z, (32 + 170 * h) * D.z, (12 + 54 * h) * D.z, '#f5d0fe', D.u * 3, fade);
     for (let i = 0; i < 9; i++) {
      const tp = D.clamp((h - i * .05) / .48);
      const sx = T.x + (i - 4) * 26 * D.z + Math.sin(i * 2) * 14 * D.z;
      const sy = D.lerp(-40 * D.z, T.y + 14 * D.z, tp * tp);
      D.hdStar(sx, sy, 16 * (i % 3 === 0 ? 2.0 : 1.3) * D.z, 5.5 * (i % 3 === 0 ? 2.0 : 1.3) * D.z, 4, '#ffffff', '#fde047', fade * env, p * 3);
     }
    }
   });
  });
 },

 // ===================== GIGANTAMAX G-MAX MOVES (33) =====================
 gmaxvinelash(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 4px', scale: '1.14 .88', filter: 'brightness(1.3) drop-shadow(0 0 24px #16a34a)', offset: .26 },
   { translate: '14px -6px', scale: '1.08 .96', filter: 'brightness(1.55) drop-shadow(0 0 28px #4ade80)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'G-Max Vine Lash', col: '#16a34a', dur: 1860, hitAt: .48, shake: 24, hitstop: 60 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#052e16', .46 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .5) {
     // Giant green energy sphere with rotating leaves & thorny vines above flower
     const q = D.clamp((p - .16) / .3);
     const bx = p < .16 ? M.x : D.lerp(M.x, T.x, q), by = p < .16 ? M.y - 54 * D.z : D.lerp(M.y - 54 * D.z, T.y, q);
     const r = (p < .16 ? D.lerp(18, 46, p / .16) : D.lerp(46, 54, q)) * D.z;
     D.hdOrb(bx, by, r, '#ffffff', '#15803d', '#15803d', .86);
     D.hdOrb(bx, by, r * .6, '#ffffff', '#86efac', '#86efac', .94);
     for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + p * 8;
      D.stamp(i % 2 ? 'leaf' : 'thorn', bx + Math.cos(a) * r * 1.25, by + Math.sin(a) * r * .9, 1.15, { '+': '#dcfce7', '#': '#22c55e', '-': '#14532d' }, .9);
     }
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     for (let i = -3; i <= 3; i++) {
      const sx = T.x + i * 26 * D.z, sy = D.lerp(D.H + 20 * D.z, T.y - 54 * D.z, Math.min(1, h * 2.2));
      D.line(sx, D.H + 10 * D.z, sx + Math.sin(p * 10 + i) * 20 * D.z, sy, i % 2 ? '#15803d' : '#16a34a', D.u * 5.2, fade * env, 10 * D.z, i + 3);
      D.line(sx, D.H + 10 * D.z, sx + Math.sin(p * 10 + i) * 20 * D.z, sy, '#86efac', D.u * 1.6, .8 * fade, 6 * D.z, i + 3);
     }
     // Persistent wrapping vine residual ring
     D.hdRing(T.x, T.y + 18 * D.z, (32 + 165 * h) * D.z, (12 + 54 * h) * D.z, '#4ade80', D.u * 3.2, fade);
     D.hdRing(T.x, T.y + 22 * D.z, 54 * D.z, 18 * D.z, '#16a34a', D.u * 2.6, .8 * env);
    }
   });
  });
 },

 gmaxwildfire(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 6px', scale: '1.14 .88', filter: 'brightness(1.4) drop-shadow(0 0 26px #ef4444)', offset: .26 },
   { translate: '16px -8px', scale: '1.1 .96', filter: 'brightness(1.8) drop-shadow(0 0 32px #facc15)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1660, 0);
  return runPixelFX(ctx, { label: 'G-Max Wildfire', col: '#ef4444', dur: 1900, hitAt: .5, shake: 26, hitstop: 68 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#7f1d1d', .56 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .54) {
     // Blazing sphere -> winged flaming vortex sweeping across
     const f = D.clamp((p - .16) / .36);
     const bx = p < .16 ? M.x : D.lerp(M.x, T.x, f);
     const by = p < .16 ? M.y - 54 * D.z : D.lerp(M.y - 54 * D.z, T.y, f) - Math.sin(f * Math.PI) * 34 * D.z;
     const span = (48 + 30 * Math.sin(p * 14)) * D.z;
     D.line(bx - span, by - 14 * D.z, bx, by, '#f97316', D.u * 5.6, env, 8 * D.z, 2);
     D.line(bx + span, by - 14 * D.z, bx, by, '#f97316', D.u * 5.6, env, 8 * D.z, 3);
     D.hdOrb(bx, by, (34 + 14 * Math.sin(p * 16)) * D.z, '#ffffff', '#dc2626', '#dc2626', .9 * env);
     D.hdOrb(bx, by, 18 * D.z, '#ffffff', '#fef08a', '#fef08a', .98 * env);
     D.hdRing(bx, by, 54 * D.z, 22 * D.z, '#fb923c', D.u * 2.4, .85 * env);
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54), fade = 1 - h;
     D.hdPillar(T.x, T.y + 38 * D.z, (62 + 30 * Math.sin(h * Math.PI)) * D.z * fade, D.H * .92 * Math.min(1, h * 3), '#dc2626', '#dc2626', '#fff7ed', .84 * fade);
     D.flash(T.x, T.y, (52 + 165 * h) * D.z, '#facc15', fade * .9);
     // Persistent ring of fire around opposing side
     D.hdRing(T.x, T.y + 24 * D.z, 62 * D.z, 20 * D.z, '#ef4444', D.u * 3, .85 * env);
     for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + p * 4;
      D.hdFlame(T.x + Math.cos(a) * 58 * D.z, T.y + 20 * D.z + Math.sin(a) * 18 * D.z - h * 18 * D.z, 22 * (1.15) * D.z, '#fef08a', '#f97316', '#b91c1c', fade, Math.sin(p * 12) * .16);
     }
    }
   });
  });
 },

 gmaxcannonade(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 4px', scale: '1.14 .88', filter: 'brightness(1.3) drop-shadow(0 0 24px #0284c7)', offset: .28 },
   { translate: '14px -4px', scale: '1.08 .96', filter: 'brightness(1.65) drop-shadow(0 0 28px #38bdf8)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'G-Max Cannonade', col: '#0284c7', dur: 1840, hitAt: .46, shake: 24, hitstop: 62 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#0c4a6e', .48 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    // Coordinated barrage of water projectiles converging into tidal wave
    for (let s = -2; s <= 2; s++) {
     const q = D.clamp((p - Math.abs(s) * .04) / .42);
     const ox = M.x + s * 22 * D.z, oy = M.y - 24 * D.z;
     if (q < 1) {
      const px_ = D.lerp(ox, T.x, q), py_ = D.lerp(oy, T.y, q);
      D.hdOrb(px_, py_, (12 + (2 - Math.abs(s)) * 3) * D.z, '#ffffff', '#0284c7', '#0284c7', .9 * env);
      D.hdOrb(px_ - 2 * D.z, py_ - 2 * D.z, 6 * D.z, '#ffffff', '#e0f2fe', '#e0f2fe', .95 * env);
     }
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     D.hdPillar(T.x, T.y + 36 * D.z, 54 * D.z * fade, 250 * D.z * Math.min(1, h * 2.8), '#0284c7', '#0284c7', '#e0f2fe', .76 * fade);
     D.hdRing(T.x, T.y + 24 * D.z, (34 + 175 * h) * D.z, (14 + 58 * h) * D.z, '#e0f2fe', D.u * 3.2, fade);
     for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + p * 3;
      D.hdOrb(T.x + Math.cos(a) * (32 + h * 92) * D.z, T.y + 20 * D.z - Math.abs(Math.sin(a * 2)) * 68 * D.z * (1 - h * .5), 7 * D.z, '#ffffff', i % 2 ? '#e0f2fe' : '#38bdf8', i % 2 ? '#e0f2fe' : '#38bdf8', fade * env);
     }
    }
   });
  });
 },

 gmaxbefuddle(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px -6px', scale: '1.12 .92', filter: 'brightness(1.3) drop-shadow(0 0 22px #a3e635)', offset: .26 },
   { translate: '10px -6px', scale: '1.08 .95', filter: 'brightness(1.55) drop-shadow(0 0 26px #c084fc)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'G-Max Befuddle', col: '#a3e635', dur: 1780, hitAt: .48, shake: 16, hitstop: 46 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#1a2e05', .42 * env);
   const cols = ['#a855f7', '#facc15', '#38bdf8'];
   ts.forEach((T) => {
    for (let i = 0; i < 24; i++) {
     const t = D.clamp((p - i * .018) / .65);
     const x = D.lerp(M.x, T.x, t) + Math.sin(t * 14 + i) * 42 * D.z;
     const y = D.lerp(M.y, T.y, t) + Math.cos(t * 10 + i * .7) * 34 * D.z;
     D.hdOrb(x, y, (6 + (i % 3) * 3.5) * D.z, '#ffffff', cols[i % 3], cols[i % 3], env);
    }
    D.hdRing(T.x, T.y, (26 + 135 * p) * D.z, (14 + 78 * p) * D.z, '#d9f99d', D.u * 2.6, 1 - p);
   });
  });
 },

 gmaxvoltcrash(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -8px', scale: '1.12 .92', filter: 'brightness(1.45) drop-shadow(0 0 26px #facc15)', offset: .26 },
   { translate: '10px 4px', scale: '1.08 .94', filter: 'brightness(1.85) drop-shadow(0 0 32px #fef08a)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'G-Max Volt Crash', col: '#facc15', dur: 1820, hitAt: .46, shake: 26, hitstop: 66 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .58 * env);
   if (p < .34) {
    D.hdOrb(M.x, M.y - 36 * D.z, (26 + 24 * (p / .34)) * D.z, '#ffffff', '#facc15', '#facc15', .82);
    D.hdOrb(M.x, M.y - 36 * D.z, (14 + 14 * (p / .34)) * D.z, '#ffffff', '#fefce8', '#fefce8', .96);
   }
   ts.forEach((T) => {
    if (p >= .24 && p <= .88) {
     const h = (p - .24) / .64;
     for (let b = -2; b <= 2; b++) {
      D.bolt(T.x + b * 32 * D.z, -10, T.x + b * 10 * D.z, T.y + 20 * D.z, '#fde047', '#ffffff', D.u * (b === 0 ? 5.6 : 2.6), 26 * D.z, b + 8 + Math.floor(p * 16), env);
     }
     D.flash(T.x, T.y, (46 + 150 * h) * D.z, '#fef08a', env * .9);
     D.hdRing(T.x, T.y + 22 * D.z, (32 + 170 * h) * D.z, (12 + 54 * h) * D.z, '#facc15', D.u * 3.2, 1 - h);
    }
   });
  });
 },

 gmaxgoldrush(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px -8px', scale: '1.12 .92', filter: 'brightness(1.35) drop-shadow(0 0 24px #facc15)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.65) drop-shadow(0 0 28px #fde047)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'G-Max Gold Rush', col: '#facc15', dur: 1800, hitAt: .48, shake: 22, hitstop: 58 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#422006', .42 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .5) {
     // Giant spinning golden coin launching from above Meowth
     const q = D.clamp((p - .16) / .32);
     const bx = p < .16 ? M.x : D.lerp(M.x, T.x, q), by = p < .16 ? M.y - 54 * D.z : D.lerp(M.y - 54 * D.z, T.y, q);
     D.hdCoin(bx, by, 18 * (2.8) * D.z, p * 12, env);
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     D.flash(T.x, T.y, (42 + 135 * h) * D.z, '#fde047', fade * .85);
     for (let i = 0; i < 20; i++) {
      const tp = D.clamp((h - i * .02) / .65);
      const cx = T.x + (D.rand2(i, 4) - .5) * 165 * D.z;
      const cy = D.lerp(T.y - 30 * D.z, T.y + 34 * D.z, tp * tp);
      D.hdCoin(cx, cy, 18 * (1.0) * D.z, p * 12, fade);
     }
     D.hdRing(T.x, T.y + 22 * D.z, (28 + 150 * h) * D.z, (12 + 48 * h) * D.z, '#fde047', D.u * 2.8, fade);
    }
   });
  });
 },

 gmaxchistrike(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-10px 4px', scale: '1.14 .88', filter: 'brightness(1.35) drop-shadow(0 0 24px #ef4444)', offset: .24 },
   { translate: '18px -4px', scale: '1.12 .92', filter: 'brightness(1.7) drop-shadow(0 0 28px #facc15)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'G-Max Chi Strike', col: '#ef4444', dur: 1820, hitAt: .48, shake: 26, hitstop: 66 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#450a0a', .46 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    for (let i = 0; i < 4; i++) {
     const q = D.clamp((p - i * .07) / .38);
     const ox = (i - 1.5) * 28 * D.z, oy = (i % 2 ? -18 : 16) * D.z;
     D.stamp('fist', D.lerp(M.x, T.x + ox, q), D.lerp(M.y, T.y + oy, q), i === 3 ? 3.0 : 2.1, { '+': '#fef08a', '#': '#ef4444', '-': '#7f1d1d' }, env);
     if (q >= .9) D.hdRing(T.x + ox, T.y + oy, 42 * D.z, 26 * D.z, '#fca5a5', D.u * 2.2, 1 - q * .5);
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54);
     D.flash(T.x, T.y, (46 + 150 * h) * D.z, '#ef4444', (1 - h) * .85);
    }
   });
   // Red-gold critical-hit aura & orbiting stars on Machamp & ally
   if (p >= .52) {
    const bh = D.clamp((p - .52) / .48);
    allies.forEach((aEl) => {
     const A = D.midOf(aEl);
     D.hdRing(A.x, A.y + 18 * D.z - bh * 64 * D.z, 48 * D.z, 16 * D.z, '#facc15', D.u * 2.8, 1 - bh);
     for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + p * 8;
      D.hdStar(A.x + Math.cos(a) * 38 * D.z, A.y + Math.sin(a) * 24 * D.z, 16 * (1.0) * D.z, 5.5 * (1.0) * D.z, 4, '#ffffff', '#fde047', 1 - bh, p * 3);
     }
    });
   }
  });
 },

 gmaxterror(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-4px -4px', scale: '1.12 .94', filter: 'brightness(.9) drop-shadow(0 0 28px #7c3aed)', offset: .3 },
   { translate: '10px 0', scale: '1.08 .96', filter: 'brightness(1.25) drop-shadow(0 0 32px #c084fc)', offset: .52 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'G-Max Terror', col: '#7c3aed', dur: 1820, hitAt: .48, shake: 22, hitstop: 58 }, (D, p) => {
   const ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#0f0722', .68 * env);
   ts.forEach((T) => {
    D.hdOrb(T.x, T.y, (42 + 48 * env) * D.z, '#ffffff', '#1e1b4b', '#1e1b4b', .92 * env);
    for (let r = 0; r < 4; r++) D.hdRing(T.x, T.y, (38 + r * 26) * D.z, (22 + r * 14) * D.z, r % 2 ? '#c084fc' : '#6d28d9', D.u * 2.8, .88 * env);
    D.px(T.x - 24 * D.z, T.y - 16 * D.z, 13 * D.z, 7 * D.z, '#f43f5e', env);
    D.px(T.x + 11 * D.z, T.y - 16 * D.z, 13 * D.z, 7 * D.z, '#f43f5e', env);
    // Trapping shadow bands after impact
    if (p >= .5) {
     const h = D.clamp((p - .5) / .5);
     D.hdRing(T.x, T.y + 8 * D.z, 54 * D.z, 16 * D.z, '#7c3aed', D.u * 3, .85 * (1 - h * .3));
     D.hdRing(T.x, T.y - 14 * D.z, 46 * D.z, 14 * D.z, '#c084fc', D.u * 2.2, .75 * (1 - h * .3));
    }
   });
  });
 },

 gmaxfoamburst(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 4px', scale: '1.14 .88', filter: 'brightness(1.3) drop-shadow(0 0 22px #38bdf8)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.6) drop-shadow(0 0 26px #e0f2fe)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'G-Max Foam Burst', col: '#38bdf8', dur: 1780, hitAt: .48, shake: 20, hitstop: 52 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#082f49', .4 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .5) {
     const q = D.clamp((p - .14) / .32);
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y - 24 * D.z, T.y, q);
     D.hdOrb(bx, by, (22 + 28 * q) * D.z, '#ffffff', '#e0f2fe', '#e0f2fe', .88);
     D.hdRing(bx, by, (30 + 28 * q) * D.z, (16 + 14 * q) * D.z, '#38bdf8', D.u * 2.4, .85);
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     for (let i = 0; i < 22; i++) {
      const a = (i / 22) * Math.PI * 2;
      const r = (22 + h * 130) * D.z;
      D.hdOrb(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .55, (10 + (i % 4) * 5) * D.z, '#ffffff', i % 2 ? '#f0f9ff' : '#bae6fd', i % 2 ? '#f0f9ff' : '#bae6fd', .9 * fade * env);
     }
     // Double downward Speed drop pulses
     if (h > .18) {
      for (let d = 0; d < 2; d++) {
       const dh = D.clamp((h - .18 - d * .22) / .55);
       if (dh <= 0 || dh >= 1) continue;
       const ay = T.y - 44 * D.z + dh * 30 * D.z;
       D.line(T.x + (d ? 10 : -10) * D.z, ay - 12 * D.z, T.x + (d ? 10 : -10) * D.z, ay + 6 * D.z, '#7dd3fc', D.u * 2.4, 1 - dh);
      }
     }
    }
   });
  });
 },

 gmaxresonance(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -8px', scale: '1.1 .94', filter: 'brightness(1.35) drop-shadow(0 0 24px #67e8f9)', offset: .28 },
   { translate: '8px -4px', scale: '1.08 .96', filter: 'brightness(1.6) drop-shadow(0 0 28px #a78bfa)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'G-Max Resonance', col: '#67e8f9', dur: 1840, hitAt: .48, shake: 18, hitstop: 52 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#0c4a6e', .46 * env);
   for (let i = 0; i < 16; i++) {
    const sx = (i / 15) * D.W;
    const sy = 44 * D.z + Math.sin(p * 6 + i * .5) * 30 * D.z;
    D.px(sx, sy, 24 * D.z, 76 * D.z, ['#67e8f9', '#a78bfa', '#5eead4'][i % 3], .3 * env);
   }
   D.hdBarrierPanel(M.x, M.y, (60 + 20 * p) * D.z, '#e0f2fe', '#e0f2fe', '#e0f2fe', p * .8, .92 * env);
   ts.forEach((T) => {
    D.hdRing(T.x, T.y, (26 + 150 * p) * D.z, (12 + 56 * p) * D.z, '#a5f3fc', D.u * 3, 1 - p);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + p * 5;
     D.hdCrystal(T.x + Math.cos(a) * (30 + p * 74) * D.z, T.y + Math.sin(a) * (18 + p * 44) * D.z, 18 * (1.0) * D.z, '#e0f2fe', '#38bdf8', '#0369a1', p * 2.5, env);
    }
   });
  });
 },

 gmaxcuddle(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -8px', scale: '1.1 .92', filter: 'brightness(1.3) drop-shadow(0 0 22px #f472b6)', offset: .26 },
   { translate: '8px -2px', scale: '1.08 .96', filter: 'brightness(1.55) drop-shadow(0 0 26px #fbcfe8)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1550, 0);
  return runPixelFX(ctx, { label: 'G-Max Cuddle', col: '#f472b6', dur: 1760, hitAt: .48, shake: 16, hitstop: 46 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#500724', .38 * env);
   if (p < .38) D.hdHeart(M.x, M.y - 54 * D.z, 16 * (2.5) * D.z, '#fff1f2', '#f472b6', '#be123c', env, Math.sin(p * 6) * .15);
   ts.forEach((T) => {
    for (let i = 0; i < 12; i++) {
     const a = (i / 12) * Math.PI * 2 + p * 3;
     const r = (22 + p * 102) * D.z;
     D.hdHeart(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .6, 16 * (1.25) * D.z, '#fff1f2', '#f472b6', '#be123c', env, Math.sin(p * 6) * .15);
    }
    D.hdRing(T.x, T.y, (24 + 135 * p) * D.z, (12 + 68 * p) * D.z, '#fbcfe8', D.u * 2.8, 1 - p);
   });
  });
 },

 gmaxreplenish(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -6px', scale: '1.12 .9', filter: 'brightness(1.3) drop-shadow(0 0 22px #4ade80)', offset: .26 },
   { translate: '0 6px', scale: '1.1 .94', filter: 'brightness(1.5) drop-shadow(0 0 26px #fde047)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1560, 0);
  return runPixelFX(ctx, { label: 'G-Max Replenish', col: '#4ade80', dur: 1760, hitAt: .48, shake: 22, hitstop: 56 }, (D, p) => {
   const ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#052e16', .34 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    for (let i = 0; i < 10; i++) {
     const q = D.clamp((p - i * .04) / .45);
     D.hdOrb(T.x + (i - 4.5) * 24 * D.z, D.lerp(-24 * D.z, T.y + 18 * D.z, q * q), 9.5 * D.z, '#ffffff', ['#ef4444', '#facc15', '#22c55e', '#38bdf8'][i % 4], ['#ef4444', '#facc15', '#22c55e', '#38bdf8'][i % 4], env);
    }
    D.hdRing(T.x, T.y + 20 * D.z, (26 + 140 * p) * D.z, (12 + 48 * p) * D.z, '#86efac', D.u * 2.8, 1 - p);
   });
   if (p >= .5) {
    const bh = D.clamp((p - .5) / .5);
    allies.forEach((aEl) => {
     const A = D.midOf(aEl);
     D.hdRing(A.x, A.y + 18 * D.z - bh * 52 * D.z, 44 * D.z, 14 * D.z, '#86efac', D.u * 2.6, 1 - bh);
    });
   }
  });
 },

 gmaxmalodor(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 4px', scale: '1.12 .9', filter: 'brightness(1.25) drop-shadow(0 0 24px #9333ea)', offset: .26 },
   { translate: '10px -4px', scale: '1.08 .95', filter: 'brightness(1.5) drop-shadow(0 0 26px #a855f7)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1560, 0);
  return runPixelFX(ctx, { label: 'G-Max Malodor', col: '#9333ea', dur: 1760, hitAt: .48, shake: 18, hitstop: 50 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#2e1065', .5 * env);
   ts.forEach((T) => {
    for (let i = 0; i < 18; i++) {
     const t = D.clamp((p - i * .02) / .6);
     const a = (i / 18) * Math.PI * 2 + p * 4;
     const x = D.lerp(M.x, T.x, t) + Math.cos(a) * (18 + t * 82) * D.z;
     const y = D.lerp(M.y, T.y, t) + Math.sin(a) * (12 + t * 42) * D.z - t * 28 * D.z;
     D.hdOrb(x, y, (11 + (i % 3) * 6) * D.z, '#ffffff', i % 3 === 0 ? '#a3e635' : i % 2 ? '#7e22ce' : '#a855f7', i % 3 === 0 ? '#a3e635' : i % 2 ? '#7e22ce' : '#a855f7', .72 * env);
    }
    D.hdRing(T.x, T.y + 18 * D.z, (26 + 140 * p) * D.z, (12 + 52 * p) * D.z, '#a855f7', D.u * 2.8, 1 - p);
   });
  });
 },

 gmaxmeltdown(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 4px', scale: '1.14 .88', filter: 'brightness(1.3) drop-shadow(0 0 24px #94a3b8)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.65) drop-shadow(0 0 28px #f97316)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'G-Max Meltdown', col: '#94a3b8', dur: 1820, hitAt: .48, shake: 24, hitstop: 62 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#0f172a', .48 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .5) {
     const q = D.clamp((p - .16) / .32);
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y - 24 * D.z, T.y, q);
     D.hdOrb(bx, by, (24 + 26 * q) * D.z, '#ffffff', '#64748b', '#64748b', .9);
     D.hdOrb(bx, by, (14 + 14 * q) * D.z, '#ffffff', '#f97316', '#f97316', .85);
     D.hdOrb(bx - 4 * D.z, by - 4 * D.z, 10 * D.z, '#ffffff', '#e2e8f0', '#e2e8f0', .95);
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56);
     D.hdBarrierPanel(T.x, T.y, (32 + 38 * Math.sin(h * Math.PI)) * D.z, '#ffffff', '#94a3b8', '#94a3b8', p * 1.4, .78 * env);
     D.hdRing(T.x, T.y + 18 * D.z, (30 + 160 * h) * D.z, (12 + 52 * h) * D.z, '#cbd5e1', D.u * 3.2, 1 - h);
     D.hdRing(T.x, T.y, 48 * D.z, 18 * D.z, '#fb923c', D.u * 2.4, .8 * (1 - h));
    }
   });
  });
 },

 gmaxdrumsolo(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 6px', scale: '1.14 .86', filter: 'brightness(1.3) drop-shadow(0 0 22px #22c55e)', offset: .22 },
   { translate: '0 -6px', scale: '1.1 .94', filter: 'brightness(1.55) drop-shadow(0 0 26px #86efac)', offset: .36 },
   { translate: '10px 4px', scale: '1.12 .9', filter: 'brightness(1.75) drop-shadow(0 0 30px #4ade80)', offset: .52 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'G-Max Drum Solo', col: '#22c55e', dur: 1840, hitAt: .48, shake: 26, hitstop: 64 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#052e16', .46 * Math.sin(p * Math.PI));
   // Rhythmic green drum soundwave rings expanding from Rillaboom
   for (let r = 0; r < 3; r++) {
    const rq = D.clamp((p - r * .12) / .4);
    if (rq > 0 && rq < 1) D.hdRing(M.x, M.y + 18 * D.z, (24 + rq * 120) * D.z, (10 + rq * 42) * D.z, '#86efac', D.u * 2.6, 1 - rq);
   }
   ts.forEach((T) => {
    for (let i = -2; i <= 2; i++) {
     const ph = D.clamp((p - .2 - Math.abs(i) * .05) / .4);
     const h = (96 + (2 - Math.abs(i)) * 36) * ph * D.z;
     D.line(T.x + i * 26 * D.z, T.y + 30 * D.z, T.x + i * 22 * D.z, T.y + 30 * D.z - h, '#15803d', D.u * 5.2, env);
     D.line(T.x + i * 26 * D.z, T.y + 30 * D.z, T.x + i * 22 * D.z, T.y + 30 * D.z - h, '#86efac', D.u * 1.8, .9 * env);
    }
    D.hdRing(T.x, T.y + 20 * D.z, (30 + 165 * p) * D.z, (12 + 56 * p) * D.z, '#4ade80', D.u * 3.2, 1 - p);
   });
  });
 },

 gmaxfireball(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 6px', scale: '1.14 .88', filter: 'brightness(1.4) drop-shadow(0 0 24px #f97316)', offset: .26 },
   { translate: '18px -8px', scale: '1.1 .96', filter: 'brightness(1.85) drop-shadow(0 0 32px #facc15)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'G-Max Fireball', col: '#f97316', dur: 1840, hitAt: .5, shake: 26, hitstop: 68 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#7c2d12', .52 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    const f = D.clamp(p / .52);
    const bx = D.lerp(M.x, T.x, f), by = D.lerp(M.y - 24 * D.z, T.y, f);
    const r = D.lerp(24, 66, f) * D.z;
    D.hdOrb(bx, by, r, '#ffffff', '#ea580c', '#ea580c', .9 * env);
    D.hdOrb(bx, by, r * .68, '#ffffff', '#facc15', '#facc15', .95 * env);
    D.hdOrb(bx, by, r * .36, '#ffffff', '#fff7ed', '#fff7ed', env);
    D.hdRing(bx, by, r * 1.25, r * .48, '#fdba74', D.u * 2.4, .85 * env);
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54), fade = 1 - h;
     D.flash(T.x, T.y, (52 + 165 * h) * D.z, '#facc15', fade * .9);
     D.hdRing(T.x, T.y + 18 * D.z, (34 + 180 * h) * D.z, (14 + 62 * h) * D.z, '#fdba74', D.u * 3.6, fade);
     for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + h * 2;
      D.hdFlame(T.x + Math.cos(a) * (30 + h * 115) * D.z, T.y + Math.sin(a) * (18 + h * 58) * D.z, 22 * (1.2) * D.z, '#fef08a', '#f97316', '#b91c1c', fade, Math.sin(p * 12) * .16);
     }
    }
   });
  });
 },

 gmaxhydrosnipe(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 0', scale: '1.08 .96', filter: 'brightness(1.35) drop-shadow(0 0 22px #38bdf8)', offset: .26 },
   { translate: '8px 0', scale: '1.04 .98', filter: 'brightness(1.75) drop-shadow(0 0 28px #e0f2fe)', offset: .46 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1520, 0);
  return runPixelFX(ctx, { label: 'G-Max Hydrosnipe', col: '#0ea5e9', dur: 1720, hitAt: .46, shake: 24, hitstop: 60 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#0c4a6e', .46 * env);
   ts.forEach((T) => {
    // Targeting rings at Inteleon's fingertip + ultra-fast narrow water beam
    if (p < .44) {
     D.hdRing(M.x, M.y - 12 * D.z, (26 - 12 * (p / .44)) * D.z, (26 - 12 * (p / .44)) * D.z, '#bae6fd', D.u * 2, .9);
    }
    if (p >= .28 && p < .82) {
     const q = D.clamp((p - .28) / .18), fade = p < .64 ? 1 : D.clamp((.82 - p) / .18);
     D.beam(M.x, M.y - 12 * D.z, D.lerp(M.x, T.x, q), D.lerp(M.y - 12 * D.z, T.y, q), 10 * D.z, '#0284c7', '#38bdf8', '#e0f2fe', p * 2.4, fade);
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58);
     D.hdRing(T.x, T.y, (22 + 160 * h) * D.z, (12 + 86 * h) * D.z, '#7dd3fc', D.u * 3.2, 1 - h);
     D.hdStar(T.x, T.y, 16 * (2.2) * D.z, 5.5 * (2.2) * D.z, 4, '#ffffff', '#fde047', 1 - h, p * 3);
    }
   });
  });
 },

 gmaxwindrage(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px -8px', scale: '1.12 .92', filter: 'brightness(1.3) drop-shadow(0 0 24px #7dd3fc)', offset: .26 },
   { translate: '14px -6px', scale: '1.08 .95', filter: 'brightness(1.6) drop-shadow(0 0 28px #e0f2fe)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1560, 0);
  return runPixelFX(ctx, { label: 'G-Max Wind Rage', col: '#7dd3fc', dur: 1800, hitAt: .48, shake: 22, hitstop: 54 }, (D, p) => {
   const ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#0f172a', .38 * env);
   // Sweeping steel-blue wind gusts across entire battlefield
   for (let i = 0; i < 6; i++) {
    const wy = D.H * (.22 + i * .12);
    const ox = Math.sin(p * 12 + i) * 44 * D.z;
    D.line(ox - 20 * D.z, wy, D.W + ox, wy - 18 * D.z, i % 2 ? '#e0f2fe' : '#38bdf8', D.u * 2, .52 * env, 8 * D.z, i);
   }
   ts.forEach((T) => {
    for (let r = 0; r < 10; r++) {
     const ry = T.y + 34 * D.z - r * 15 * D.z;
     const rx = (22 + r * 12) * D.z;
     D.hdRing(T.x + Math.sin(p * 14 + r) * 16 * D.z, ry, rx, rx * .3, r % 2 ? '#e0f2fe' : '#38bdf8', D.u * 2.5, .9 * env);
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54);
     D.hdRing(T.x, T.y, (30 + 165 * h) * D.z, (14 + 54 * h) * D.z, '#bae6fd', D.u * 3, 1 - h);
    }
   });
  });
 },

 gmaxgravitas(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -8px', scale: '1.1 .94', filter: 'brightness(1.3) drop-shadow(0 0 24px #a855f7)', offset: .28 },
   { translate: '8px -2px', scale: '1.08 .96', filter: 'brightness(1.6) drop-shadow(0 0 28px #f472b6)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'G-Max Gravitas', col: '#a855f7', dur: 1800, hitAt: .48, shake: 22, hitstop: 56 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#2e1065', .52 * env);
   D.hdBarrierPanel(M.x, M.y - 36 * D.z, 44 * D.z, '#c084fc', '#c084fc', '#c084fc', p * 4, .85 * env);
   ts.forEach((T) => {
    for (let r = 0; r < 4; r++) {
     D.hdRing(T.x, T.y + 20 * D.z - (1 - p) * 52 * D.z, (42 + r * 28) * D.z, (14 + r * 8) * D.z, r % 2 ? '#f472b6' : '#c084fc', D.u * 2.6, env);
    }
    // Gravity particles pulled downward
    for (let i = 0; i < 10; i++) {
     const px_ = T.x + (i - 4.5) * 20 * D.z;
     const py_ = T.y - 60 * D.z + ((p * 1.8 + i * .1) % 1) * 90 * D.z;
     D.line(px_, py_, px_, py_ + 14 * D.z, '#e9d5ff', D.u * 1.4, .8 * env);
    }
   });
  });
 },

 gmaxstonesurge(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 4px', scale: '1.14 .88', filter: 'brightness(1.3) drop-shadow(0 0 22px #0284c7)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.6) drop-shadow(0 0 26px #38bdf8)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'G-Max Stonesurge', col: '#0284c7', dur: 1820, hitAt: .48, shake: 24, hitstop: 60 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#0c4a6e', .44 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .48) {
     const q = D.clamp((p - .14) / .32);
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y - 24 * D.z, T.y, q);
     D.hdOrb(bx, by, (24 + 26 * q) * D.z, '#ffffff', '#0284c7', '#0284c7', .88);
     D.hdOrb(bx - 4 * D.z, by - 4 * D.z, 12 * D.z, '#ffffff', '#e0f2fe', '#e0f2fe', .94);
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     for (let i = -2; i <= 2; i++) {
      const sh = (76 + (2 - Math.abs(i)) * 28) * Math.min(1, h * 2.4) * D.z;
      const sx = T.x + i * 30 * D.z;
      D.line(sx, T.y + 30 * D.z, sx, T.y + 30 * D.z - sh, '#38bdf8', D.u * 5.2, fade * env);
      D.hdBoulder(sx, T.y + 30 * D.z - sh, 18 * (1.35) * D.z, '#f97316', env, p * 3);
     }
     D.hdRing(T.x, T.y + 24 * D.z, (30 + 165 * h) * D.z, (12 + 54 * h) * D.z, '#bae6fd', D.u * 3, fade);
    }
   });
  });
 },

 gmaxvolcalith(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 6px', scale: '1.14 .88', filter: 'brightness(1.35) drop-shadow(0 0 24px #ea580c)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.7) drop-shadow(0 0 28px #facc15)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'G-Max Volcalith', col: '#ea580c', dur: 1840, hitAt: .48, shake: 26, hitstop: 66 }, (D, p) => {
   const ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#451a03', .52 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    for (let i = 0; i < 6; i++) {
     const q = D.clamp((p - i * .06) / .44);
     const rx = T.x + (i - 2.5) * 30 * D.z, ry = D.lerp(-50 * D.z, T.y + 14 * D.z, q * q);
     D.hdOrb(rx, ry, 22 * D.z, '#ffffff', '#78350f', '#78350f', env);
     D.hdOrb(rx - 3 * D.z, ry - 3 * D.z, 12 * D.z, '#ffffff', '#f97316', '#f97316', env);
     D.hdOrb(rx - 4 * D.z, ry - 4 * D.z, 6 * D.z, '#ffffff', '#fef08a', '#fef08a', .9 * env);
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54);
     D.hdRing(T.x, T.y + 22 * D.z, (32 + 170 * h) * D.z, (12 + 56 * h) * D.z, '#fb923c', D.u * 3.4, 1 - h);
    }
   });
  });
 },

 gmaxtartness(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 4px', scale: '1.12 .9', filter: 'brightness(1.3) drop-shadow(0 0 22px #84cc16)', offset: .26 },
   { translate: '12px -4px', scale: '1.08 .95', filter: 'brightness(1.55) drop-shadow(0 0 26px #bef264)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1520, 0);
  return runPixelFX(ctx, { label: 'G-Max Tartness', col: '#84cc16', dur: 1740, hitAt: .48, shake: 18, hitstop: 48 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#1a2e05', .38 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    if (p < .48) {
     const q = D.clamp((p - .14) / .32);
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y - 24 * D.z, T.y, q);
     D.hdApple(bx, by, (26 + 22 * q) * D.z, '#ecfccb', '#84cc16', '#365314', .96, p * 8);
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58);
     for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const r = (20 + h * 112) * D.z;
      D.hdOrb(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r * .55, (7 + (i % 3) * 3) * D.z, '#ffffff', i % 2 ? '#bef264' : '#65a30d', i % 2 ? '#bef264' : '#65a30d', (1 - h) * env);
     }
     // Downward Evasion drop indicator
     if (h > .22) {
      const dh = (h - .22) / .78;
      D.hdArrow(T.x, T.y - 42 * D.z + dh * 26 * D.z, 20 * D.z, 1, '#bef264', '#ecfccb', 1 - dh);
     }
    }
   });
  });
 },

 gmaxsweetness(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -10px', scale: '1.14 .88', filter: 'brightness(1.38) drop-shadow(0 0 26px #4ade80)', offset: .26 },
   { translate: '14px -4px', scale: '1.1 .94', filter: 'brightness(1.75) drop-shadow(0 0 32px #fde047)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1720, 0);
  return runPixelFX(ctx, { label: 'G-Max Sweetness', col: '#4ade80', dur: 1920, hitAt: .48, shake: 20, hitstop: 54 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   const env = p < .85 ? D.clamp(p / .14) : D.clamp((1 - p) / .15);
   D.tintScreen('#052e16', .38 * Math.sin(p * Math.PI));
   // Phase 1: Orbiting golden-pink apples gather above Appletun
   if (p < .44) {
    const q = p / .44;
    D.hdOrb(M.x, M.y - 54 * D.z, (22 + 24 * q) * D.z, '#fef9c3', '#fde047', '#22c55e', .45 * env);
    for (let i = 0; i < 5; i++) {
     const a = (i / 5) * Math.PI * 2 + p * 7;
     const rx = (54 - q * 16) * D.z, ry = (24 - q * 6) * D.z;
     D.hdApple(M.x + Math.cos(a) * rx, M.y - 56 * D.z + Math.sin(a) * ry, (18 + 6 * q) * D.z, '#fef08a', i % 2 ? '#f472b6' : '#84cc16', i % 2 ? '#be123c' : '#365314', env, Math.sin(p * 8 + i) * .25);
    }
   }
   // Phase 2: Giant nectar apple projectile & botanical explosion on each target
   ts.forEach((T) => {
    if (p >= .22 && p < .52) {
     const q = D.clamp((p - .22) / .26);
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y - 56 * D.z, T.y, q) - Math.sin(q * Math.PI) * 34 * D.z;
     D.hdOrb(bx, by, 34 * D.z, '#fffbeb', '#86efac', '#16a34a', .48);
     D.hdApple(bx, by, (32 + 12 * q) * D.z, '#fef9c3', '#f472b6', '#be123c', 1, q * Math.PI * 3);
     for (let t = 1; t <= 4; t++) {
      const tq = Math.max(0, q - t * .09);
      D.hdStar(D.lerp(M.x, T.x, tq), D.lerp(M.y - 56 * D.z, T.y, tq) - Math.sin(tq * Math.PI) * 34 * D.z, (12 - t * 1.6) * D.z, 4 * D.z, 4, '#ffffff', '#fde047', .85 - t * .15, p * 6 + t);
     }
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56), fade = 1 - h;
     D.flash(T.x, T.y, (52 + 165 * h) * D.z, '#fef08a', fade * .88);
     D.starburst(T.x, T.y, 12, (28 + 150 * h) * D.z, (14 + 54 * h) * D.z, '#86efac', fade * .78, h * 1.8);
     D.hdRing(T.x, T.y + 18 * D.z, (30 + 175 * h) * D.z, (12 + 56 * h) * D.z, '#4ade80', D.u * 3.4, fade);
     D.hdRing(T.x, T.y + 18 * D.z, (20 + 125 * h) * D.z, (8 + 38 * h) * D.z, '#fde047', D.u * 2.4, fade);
     for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2 + h * 1.6;
      const dist = (22 + h * 128) * D.z;
      if (i % 2 === 0) D.hdLeaf(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dist * .58, 16 * D.z, '#dcfce7', '#4ade80', '#166534', a + h * 4, fade);
      else D.hdStar(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dist * .58, 14 * D.z, 4.8 * D.z, 4, '#ffffff', '#fde047', fade, p * 4 + i);
     }
    }
   });
   // Phase 3: Golden-green curing energy wave & purification aura across user's team
   if (p >= .46) {
    const bh = D.clamp((p - .46) / .54), bf = 1 - bh;
    allies.forEach((aEl) => {
     const A = D.midOf(aEl);
     // Glowing stream arcing from user to ally
     for (let s = 0; s < 5; s++) {
      const sq = D.clamp(bh * 1.5 - s * .1);
      D.hdOrb(D.lerp(M.x, A.x, sq), D.lerp(M.y - 30 * D.z, A.y, sq) - Math.sin(sq * Math.PI) * 32 * D.z, (11 - s) * D.z, '#ffffff', '#fde047', '#4ade80', bf * .9);
     }
     D.hdOrb(A.x, A.y, 48 * D.z * (1 - bh * .25), '#ffffff', '#86efac', '#16a34a', .22 * bf);
     D.hdRing(A.x, A.y + 24 * D.z - bh * 74 * D.z, 48 * D.z, 16 * D.z, '#fde047', D.u * 2.8, bf);
     D.hdRing(A.x, A.y + 18 * D.z - bh * 52 * D.z, 42 * D.z, 14 * D.z, '#4ade80', D.u * 2.4, bf);
     for (let k = 0; k < 6; k++) {
      const ka = (k / 6) * Math.PI * 2 + p * 6;
      D.hdStar(A.x + Math.cos(ka) * 38 * D.z, A.y + 12 * D.z - bh * 62 * D.z + Math.sin(ka) * 14 * D.z, 11 * D.z, 3.8 * D.z, 4, '#ffffff', '#fde047', bf, p * 5 + k);
     }
    });
   }
  });
 },

 gmaxsandblast(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 4px', scale: '1.12 .9', filter: 'brightness(1.3) drop-shadow(0 0 22px #ca8a04)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.6) drop-shadow(0 0 26px #fde68a)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'G-Max Sandblast', col: '#ca8a04', dur: 1800, hitAt: .48, shake: 24, hitstop: 58 }, (D, p) => {
   const ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#422006', .44 * env);
   ts.forEach((T) => {
    for (let r = 0; r < 10; r++) {
     const ry = T.y + 34 * D.z - r * 14 * D.z;
     D.hdRing(T.x + Math.sin(p * 14 + r) * 16 * D.z, ry, (26 + r * 11) * D.z, (8 + r * 3.6) * D.z, r % 2 ? '#fde68a' : '#b45309', D.u * 2.8, .9 * env);
    }
    for (let i = 0; i < 16; i++) {
     const a = (i / 16) * Math.PI * 2 + p * 8;
     D.px(T.x + Math.cos(a) * (24 + p * 54) * D.z, T.y + Math.sin(a) * 26 * D.z, D.u * 2, D.u * 2, '#fcd34d', env);
    }
   });
  });
 },

 gmaxstunshock(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-6px 4px', scale: '1.14 .88', filter: 'brightness(1.35) drop-shadow(0 0 24px #a855f7)', offset: .26 },
   { translate: '10px -4px', scale: '1.1 .94', filter: 'brightness(1.7) drop-shadow(0 0 28px #facc15)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1560, 0);
  return runPixelFX(ctx, { label: 'G-Max Stun Shock', col: '#a855f7', dur: 1780, hitAt: .46, shake: 24, hitstop: 58 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .52 * env);
   ts.forEach((T) => {
    for (let i = -1; i <= 1; i++) {
     D.bolt(M.x, M.y - 12 * D.z, T.x, T.y + i * 16 * D.z, i === 0 ? '#facc15' : '#a855f7', '#ffffff', D.u * 3.8, 22 * D.z, i + 4 + Math.floor(p * 14), env);
    }
    D.hdRing(T.x, T.y, (26 + 150 * p) * D.z, (12 + 58 * p) * D.z, '#e9d5ff', D.u * 3, 1 - p);
   });
  });
 },

 gmaxcentiferno(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 4px', scale: '1.14 .88', filter: 'brightness(1.35) drop-shadow(0 0 24px #ef4444)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.7) drop-shadow(0 0 28px #fde047)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'G-Max Centiferno', col: '#ef4444', dur: 1820, hitAt: .48, shake: 24, hitstop: 60 }, (D, p) => {
   const ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#7f1d1d', .52 * env);
   ts.forEach((T) => {
    for (let r = 0; r < 9; r++) {
     const ry = T.y + 34 * D.z - r * 14 * D.z;
     D.hdRing(T.x, ry, (28 + r * 10) * D.z, (10 + r * 3.6) * D.z, r % 2 ? '#fde047' : '#dc2626', D.u * 2.8, .92 * env);
    }
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + p * 6;
     D.hdFlame(T.x + Math.cos(a) * 52 * D.z, T.y + Math.sin(a) * 18 * D.z, 22 * (1.15) * D.z, '#fef08a', '#f97316', '#b91c1c', env, Math.sin(p * 12) * .16);
    }
   });
  });
 },

 gmaxsmite(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -8px', scale: '1.1 .92', filter: 'brightness(1.35) drop-shadow(0 0 24px #f472b6)', offset: .26 },
   { translate: '10px -4px', scale: '1.08 .95', filter: 'brightness(1.65) drop-shadow(0 0 28px #fdf2f8)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'G-Max Smite', col: '#f472b6', dur: 1780, hitAt: .46, shake: 22, hitstop: 56 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#4a044e', .46 * env);
   ts.forEach((T) => {
    if (p < .48) {
     const q = D.clamp((p - .14) / .32);
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y - 38 * D.z, T.y, q);
     D.hdOrb(bx, by, (22 + 24 * q) * D.z, '#ffffff', '#f472b6', '#f472b6', .88);
     D.hdOrb(bx, by, 14 * D.z, '#ffffff', '#fdf2f8', '#fdf2f8', .96);
    }
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58);
     D.flash(T.x, T.y, (46 + 145 * h) * D.z, '#f9a8d4', (1 - h) * .88);
     D.starburst(T.x, T.y, 12, (28 + 145 * h) * D.z, (16 + 56 * h) * D.z, '#fdf2f8', (1 - h) * .78, h * 2);
     D.hdRing(T.x, T.y + 18 * D.z, (30 + 155 * h) * D.z, (12 + 54 * h) * D.z, '#f9a8d4', D.u * 3, 1 - h);
    }
   });
  });
 },

 gmaxsnooze(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-4px -6px', scale: '1.12 .92', filter: 'brightness(.88) drop-shadow(0 0 24px #6366f1)', offset: .28 },
   { translate: '10px -2px', scale: '1.08 .95', filter: 'brightness(1.2) drop-shadow(0 0 28px #a5b4fc)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1580, 0);
  return runPixelFX(ctx, { label: 'G-Max Snooze', col: '#6366f1', dur: 1780, hitAt: .48, shake: 18, hitstop: 50 }, (D, p) => {
   const ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#0f172a', .58 * env);
   ts.forEach((T) => {
    for (let i = 0; i < 6; i++) {
     const q = D.clamp((p - i * .07) / .5);
     D.hdRing(T.x, T.y + 14 * D.z - q * 54 * D.z, (20 + q * 92) * D.z, (10 + q * 44 * D.z), i % 2 ? '#a5b4fc' : '#475569', D.u * 2.4, (1 - q) * env);
    }
    D.stamp('zzz', T.x + 28 * D.z, T.y - 28 * D.z - p * 22 * D.z, 1.35, { '+': '#e0e7ff', '#': '#818cf8' }, env);
   });
  });
 },

 gmaxfinale(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '0 -10px', scale: '1.14 .88', filter: 'brightness(1.4) drop-shadow(0 0 28px #f472b6)', offset: .28 },
   { translate: '14px -6px', scale: '1.1 .94', filter: 'brightness(1.85) drop-shadow(0 0 34px #fde047)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1740, 0);
  return runPixelFX(ctx, { label: 'G-Max Finale', col: '#f9a8d4', dur: 1960, hitAt: .48, shake: 22, hitstop: 58 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const allies = D.allMons(u.classList && u.classList.contains('own') ? '.bx-mon.own:not(.ko)' : '.bx-mon.foe:not(.ko)');
   const env = p < .85 ? D.clamp(p / .14) : D.clamp((1 - p) / .15);
   D.tintScreen('#4a044e', .42 * Math.sin(p * Math.PI));
   // Phase 1: Giant floating Alcremie cake crowned by orbiting cream orbs & hearts
   if (p < .56) {
    const q = D.clamp(p / .38);
    const cakeY = M.y - (52 + 12 * Math.sin(p * Math.PI)) * D.z;
    D.hdOrb(M.x, cakeY, (32 + 20 * q) * D.z, '#fdf2f8', '#f9a8d4', '#ec4899', .45 * env);
    D.hdCake(M.x, cakeY, (30 + 22 * q) * D.z, p < .44 ? env : D.clamp((.56 - p) / .12));
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + p * 6;
     const ox = M.x + Math.cos(a) * (54 + 12 * q) * D.z, oy = cakeY + Math.sin(a) * 26 * D.z;
     if (i % 2 === 0) D.hdOrb(ox, oy, 10 * D.z, '#ffffff', '#fdf2f8', '#f472b6', .9 * env);
     else D.hdStar(ox, oy, 13 * D.z, 4.5 * D.z, 4, '#fffbeb', '#fde047', .95 * env, p * 5 + i);
    }
   }
   // Phase 2: Dazzling pink-gold magic burst launched onto each target
   ts.forEach((T) => {
    if (p >= .26 && p < .52) {
     const q = D.clamp((p - .26) / .24);
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y - 56 * D.z, T.y, q);
     D.hdOrb(bx, by, (24 + 26 * q) * D.z, '#ffffff', '#f9a8d4', '#ec4899', .92);
     D.hdStar(bx, by, 26 * D.z, 9 * D.z, 6, '#fffbeb', '#fde047', .95, p * 8);
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56), fade = 1 - h;
     D.flash(T.x, T.y, (56 + 175 * h) * D.z, '#fbcfe8', fade * .92);
     D.starburst(T.x, T.y, 14, (32 + 165 * h) * D.z, (16 + 60 * h) * D.z, '#fde047', fade * .82, h * 2.2);
     D.hdRing(T.x, T.y + 18 * D.z, (34 + 185 * h) * D.z, (14 + 62 * h) * D.z, '#f472b6', D.u * 3.6, fade);
     D.hdRing(T.x, T.y + 18 * D.z, (22 + 135 * h) * D.z, (9 + 42 * h) * D.z, '#fef08a', D.u * 2.4, fade);
     for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + h * 1.8;
      const dist = (24 + h * 138) * D.z;
      const px_ = T.x + Math.cos(a) * dist, py_ = T.y + Math.sin(a) * dist * .6;
      if (i % 3 === 0) D.hdHeart(px_, py_, 13 * D.z, '#fff1f2', '#f472b6', '#be123c', fade, Math.sin(p * 8 + i) * .25);
      else D.hdStar(px_, py_, 14 * D.z, 4.8 * D.z, 4, '#ffffff', i % 2 ? '#fde047' : '#f9a8d4', fade, p * 4 + i);
     }
    }
   });
   // Phase 3: Pink & gold healing energy streams + heart aura on every ally
   if (p >= .48) {
    const bh = D.clamp((p - .48) / .52), bf = 1 - bh;
    allies.forEach((aEl) => {
     const A = D.midOf(aEl);
     for (let s = 0; s < 6; s++) {
      const sq = D.clamp(bh * 1.6 - s * .09);
      const sx = D.lerp(M.x, A.x, sq), sy = D.lerp(M.y - 44 * D.z, A.y, sq) - Math.sin(sq * Math.PI) * 38 * D.z;
      D.hdOrb(sx, sy, (11 - s) * D.z, '#ffffff', s % 2 ? '#fde047' : '#f472b6', '#ec4899', bf * .92);
     }
     D.hdOrb(A.x, A.y, 50 * D.z * (1 - bh * .25), '#fff1f2', '#f9a8d4', '#86efac', .24 * bf);
     D.hdRing(A.x, A.y + 24 * D.z - bh * 76 * D.z, 48 * D.z, 16 * D.z, '#86efac', D.u * 2.8, bf);
     D.hdRing(A.x, A.y + 16 * D.z - bh * 50 * D.z, 44 * D.z, 14 * D.z, '#f472b6', D.u * 2.4, bf);
     D.hdHeart(A.x, A.y - 24 * D.z - bh * 34 * D.z, (18 + 6 * Math.sin(bh * Math.PI)) * D.z, '#fff1f2', '#f472b6', '#be123c', bf, Math.sin(p * 7) * .16);
     for (let k = 0; k < 6; k++) {
      const ka = (k / 6) * Math.PI * 2 + p * 6;
      D.hdStar(A.x + Math.cos(ka) * 40 * D.z, A.y + 10 * D.z - bh * 62 * D.z + Math.sin(ka) * 14 * D.z, 11 * D.z, 3.8 * D.z, 4, '#ffffff', '#fde047', bf, p * 5 + k);
     }
    });
   }
  });
 },

 gmaxsteelsurge(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 4px', scale: '1.14 .88', filter: 'brightness(1.3) drop-shadow(0 0 22px #94a3b8)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.65) drop-shadow(0 0 26px #f1f5f9)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'G-Max Steelsurge', col: '#94a3b8', dur: 1820, hitAt: .48, shake: 24, hitstop: 60 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#0f172a', .44 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    for (let i = -3; i <= 3; i++) {
     const ph = D.clamp((p - .08 - (i + 3) * .04) / .38);
     if (ph <= 0) continue;
     const sx = D.lerp(M.x + i * 20 * D.z, T.x + i * 24 * D.z, ph * ph);
     const sy = D.lerp(M.y - 68 * D.z, T.y + 22 * D.z, ph * ph);
     D.hdSpike(sx, (sy) - 28 * (1.4) * D.z, sx, (sy) + 18 * (1.4) * D.z, 9 * (1.4) * D.z, '#f8fafc', '#cbd5e1', '#334155', env);
    }
    if (p >= .46) {
     const h = D.clamp((p - .46) / .54);
     D.hdRing(T.x, T.y + 24 * D.z, (30 + 165 * h) * D.z, (12 + 54 * h) * D.z, '#cbd5e1', D.u * 3, 1 - h);
    }
   });
  });
 },

 gmaxdepletion(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-8px 4px', scale: '1.14 .88', filter: 'brightness(1.3) drop-shadow(0 0 24px #6366f1)', offset: .26 },
   { translate: '14px -4px', scale: '1.08 .95', filter: 'brightness(1.7) drop-shadow(0 0 28px #a5b4fc)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1600, 0);
  return runPixelFX(ctx, { label: 'G-Max Depletion', col: '#6366f1', dur: 1800, hitAt: .48, shake: 24, hitstop: 60 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .52 * env);
   ts.forEach((T) => {
    const q = D.clamp(p / .5);
    D.line(M.x, M.y - 12 * D.z, D.lerp(M.x, T.x, q), D.lerp(M.y - 12 * D.z, T.y, q), '#4f46e5', D.u * 7, env, 8 * D.z, 2);
    D.line(M.x, M.y - 12 * D.z, D.lerp(M.x, T.x, q), D.lerp(M.y - 12 * D.z, T.y, q), '#e0e7ff', D.u * 2.6, env, 4 * D.z, 3);
    D.hdRing(T.x, T.y, (28 + 150 * p) * D.z, (12 + 58 * p) * D.z, '#818cf8', D.u * 3, 1 - p);
   });
  });
 },

 gmaxoneblow(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-14px 4px', scale: '1.16 .86', filter: 'brightness(.8) drop-shadow(0 0 28px #dc2626)', offset: .26 },
   { translate: '28px -4px', scale: '1.12 .92', filter: 'brightness(1.5) drop-shadow(0 0 34px #ef4444)', offset: .46 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'G-Max One Blow', col: '#dc2626', dur: 1840, hitAt: .46, shake: 30, hitstop: 74 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#020617', .7 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    const f = D.clamp(p / .44);
    D.stamp('fist', D.lerp(M.x, T.x, f * f), D.lerp(M.y - 40 * D.z, T.y, f * f), 3.6, { '+': '#fecaca', '#': '#991b1b', '-': '#020617' }, env);
    if (p >= .42) {
     const h = D.clamp((p - .42) / .58), fade = 1 - h;
     D.hdOrb(T.x, T.y, (32 + 56 * h) * D.z, '#ffffff', '#020617', '#020617', .88 * fade);
     D.hdRing(T.x, T.y, (30 + 185 * h) * D.z, (16 + 100 * h) * D.z, '#ef4444', D.u * 4, fade);
     D.speedlines(T.x, T.y, 16, '#fca5a5', 22 * D.z, (52 + 135 * h) * D.z, D.u * 2, fade, 0);
    }
   });
  });
 },

 gmaxrapidflow(ctx, u, targets) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', scale: '1' },
   { translate: '-10px 4px', scale: '1.14 .88', filter: 'brightness(1.3) drop-shadow(0 0 24px #0ea5e9)', offset: .2 },
   { translate: '18px -4px', scale: '1.1 .94', filter: 'brightness(1.6) drop-shadow(0 0 28px #38bdf8)', offset: .36 },
   { translate: '22px -6px', scale: '1.12 .92', filter: 'brightness(1.8) drop-shadow(0 0 32px #e0f2fe)', offset: .56 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1620, 0);
  return runPixelFX(ctx, { label: 'G-Max Rapid Flow', col: '#0ea5e9', dur: 1840, hitAt: .48, shake: 26, hitstop: 66 }, (D, p) => {
   const ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#082f49', .5 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    for (let k = 0; k < 3; k++) {
     const ph = D.clamp((p - k * .14) / .38);
     if (ph > 0 && ph < 1) {
      const ox = (k - 1) * 26 * D.z, oy = (k - 1) * -10 * D.z;
      D.hdRing(T.x + ox, T.y + oy, (22 + 118 * ph) * D.z, (12 + 68 * ph) * D.z, k % 2 ? '#e0f2fe' : '#38bdf8', D.u * 3.2, 1 - ph);
      D.stamp('fist', T.x + ox, T.y + oy, 2.4, { '+': '#e0f2fe', '#': '#0284c7', '-': '#0c4a6e' }, 1 - ph * .6);
     }
    }
    if (p >= .48) {
     const h = D.clamp((p - .48) / .52);
     D.hdRing(T.x, T.y + 18 * D.z, (30 + 165 * h) * D.z, (14 + 58 * h) * D.z, '#bae6fd', D.u * 3.2, 1 - h);
    }
    D.hdOrb(T.x, T.y, 20 * D.z, '#ffffff', '#bae6fd', '#bae6fd', .4 * env);
   });
  });
 },

 // ===================== REQUESTED MOVES =====================
 superpower(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Superpower', col: '#dc2626', dur: 1380, hitAt: .48, shake: 22 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = p < .82 ? 1 : 1 - (p - .82) / .18;
   D.tintScreen('#450a0a', .44 * Math.sin(p * Math.PI));
   const q = D.clamp(p / .45);
   const fx = D.lerp(M.x, T.x, q * q), fy = D.lerp(M.y, T.y, q * q);
   D.ring(M.x, M.y, (18 + 64 * (1 - q)) * D.z, (10 + 34 * (1 - q)) * D.z, '#ef4444', D.u * 2.6, 1 - q);
   D.stamp('fist', fx, fy, 2.8, { '+': '#fef08a', '#': '#dc2626', '-': '#7f1d1d' }, env);
   if (p >= .45) {
    const h = (p - .45) / .55;
    D.ring(T.x, T.y, (22 + 140 * h) * D.z, (14 + 78 * h) * D.z, '#fca5a5', D.u * 3.4, 1 - h);
   }
  });
 },

 sunnyday(ctx) {
  return runPixelFX(ctx, { label: 'Sunny Day', col: '#f59e0b', dur: 1420, hitAt: .5, shake: 4 }, (D, p) => {
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#f97316', .34 * env);
   const sx = D.W * .5, sy = 44 * D.z;
   D.disk(sx, sy, (32 + 16 * Math.sin(p * Math.PI)) * D.z, '#fde047', .9 * env);
   D.disk(sx, sy, 22 * D.z, '#fffbeb', env);
   for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + p * 1.4;
    D.line(sx + Math.cos(a) * 34 * D.z, sy + Math.sin(a) * 34 * D.z, sx + Math.cos(a) * 96 * D.z, sy + Math.sin(a) * 72 * D.z, i % 2 ? '#fde047' : '#fb923c', D.u * 2.2, .78 * env);
   }
  });
 },

 raindance(ctx) {
  return runPixelFX(ctx, { label: 'Rain Dance', col: '#38bdf8', dur: 1420, hitAt: .5, shake: 4 }, (D, p) => {
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#0c4a6e', .42 * env);
   for (let i = 0; i < 36; i++) {
    const rx = (D.rand2(i, 2) * D.W + p * 60 * D.z) % D.W;
    const ry = (D.rand2(i, 5) * D.H + p * 260 * D.z) % D.H;
    D.line(rx, ry, rx - 8 * D.z, ry + 22 * D.z, i % 2 ? '#e0f2fe' : '#38bdf8', D.u * 1.4, .85 * env);
   }
  });
 },

 sandstorm(ctx) {
  return runPixelFX(ctx, { label: 'Sandstorm', col: '#d97706', dur: 1440, hitAt: .5, shake: 8 }, (D, p) => {
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#78350f', .38 * env);
   for (let i = 0; i < 32; i++) {
    const rx = (D.rand2(i, 7) * D.W + p * 320 * D.z) % D.W;
    const ry = D.rand2(i, 11) * D.H + Math.sin(p * 12 + i) * 14 * D.z;
    D.px(rx, ry, (4 + (i % 3) * 4) * D.z, D.u * 1.8, i % 2 ? '#fde68a' : '#d97706', .8 * env);
   }
  });
 },

 snowscape(ctx) {
  return runPixelFX(ctx, { label: 'Snowscape', col: '#67e8f9', dur: 1440, hitAt: .5, shake: 3 }, (D, p) => {
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#082f49', .34 * env);
   for (let i = 0; i < 30; i++) {
    const sx = (D.rand2(i, 13) * D.W + Math.sin(p * 6 + i) * 28 * D.z + D.W) % D.W;
    const sy = (D.rand2(i, 17) * D.H + p * 160 * D.z) % D.H;
    D.disk(sx, sy, (3 + (i % 3) * 2) * D.z, i % 2 ? '#ffffff' : '#bae6fd', .9 * env);
   }
  });
 },

 hail(ctx) {
  return runPixelFX(ctx, { label: 'Hail', col: '#38bdf8', dur: 1440, hitAt: .5, shake: 8 }, (D, p) => {
   const env = Math.sin(p * Math.PI);
   D.tintScreen('#082f49', .4 * env);
   for (let i = 0; i < 20; i++) {
    const sx = (D.rand2(i, 19) * D.W + p * 110 * D.z) % D.W;
    const sy = (D.rand2(i, 23) * D.H + p * 280 * D.z) % D.H;
    D.hexFill(sx, sy, 6 * D.z, i % 2 ? '#e0f2fe' : '#38bdf8', .88 * env);
   }
  });
 },

 ragingbull(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Raging Bull', col: '#ef4444', dur: 1420, hitAt: .48, shake: 20 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = p < .82 ? 1 : 1 - (p - .82) / .18;
   D.tintScreen('#450a0a', .38 * Math.sin(p * Math.PI));
   const q = D.clamp(p / .48);
   const cx = D.lerp(M.x, T.x, q), cy = D.lerp(M.y, T.y, q);
   for (let i = -1; i <= 1; i++) D.line(cx - 24 * D.z, cy + i * 12 * D.z, cx + 22 * D.z, cy + i * 12 * D.z, i === 0 ? '#fef08a' : '#f97316', D.u * 3.2, env);
   if (p >= .45) {
    const h = (p - .45) / .55;
    D.ring(T.x, T.y, (22 + 130 * h) * D.z, (12 + 64 * h) * D.z, '#ef4444', D.u * 3.2, 1 - h);
   }
  });
 },

 glaiverush(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Glaive Rush', col: '#6366f1', dur: 1480, hitAt: .5, shake: 22 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = p < .82 ? 1 : 1 - (p - .82) / .18;
   D.tintScreen('#1e1b4b', .52 * Math.sin(p * Math.PI));
   const q = D.clamp(p / .5);
   const gx = D.lerp(M.x, T.x, q), gy = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 58 * D.z;
   D.line(gx - 38 * D.z, gy - 26 * D.z, gx + 38 * D.z, gy + 26 * D.z, '#818cf8', D.u * 5.2, env);
   D.line(gx - 38 * D.z, gy - 26 * D.z, gx + 38 * D.z, gy + 26 * D.z, '#e0e7ff', D.u * 2.2, env);
   if (p >= .46) {
    const h = (p - .46) / .54;
    D.ring(T.x, T.y, (24 + 145 * h) * D.z, (14 + 78 * h) * D.z, '#a5b4fc', D.u * 3.4, 1 - h);
   }
  });
 },

 steelroller(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Steel Roller', col: '#94a3b8', dur: 1460, hitAt: .48, shake: 22 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = p < .82 ? 1 : 1 - (p - .82) / .18;
   D.tintScreen('#0f172a', .44 * Math.sin(p * Math.PI));
   const q = D.clamp(p / .5);
   const rx = D.lerp(M.x, T.x, q), ry = D.lerp(M.y, T.y, q);
   D.disk(rx, ry, 28 * D.z, '#475569', env);
   D.ring(rx, ry, 28 * D.z, 28 * D.z, '#e2e8f0', D.u * 3, env);
   D.hex(rx, ry, 18 * D.z, '#cbd5e1', D.u * 2, env, p * 12);
   if (p >= .45) {
    const h = (p - .45) / .55;
    D.ring(T.x, T.y + 18 * D.z, (26 + 150 * h) * D.z, (12 + 48 * h) * D.z, '#f1f5f9', D.u * 3.2, 1 - h);
   }
  });
 },

 iciclecrash(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Icicle Crash', col: '#67e8f9', dur: 1580, hitAt: .48, shake: 22, hitstop: 58 }, (D, p) => {
   const ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   const env = p < .84 ? 1 : D.clamp((1 - p) / .16);
   D.tintScreen('#082f49', .46 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    // Staggered barrage of giant faceted icicles plunging from sky with glacial trails
    for (let i = -2; i <= 2; i++) {
     const delay = Math.abs(i) * .055;
     const q = D.clamp((p - delay) / .4);
     const ix = T.x + i * 28 * D.z;
     if (q > 0 && q < 1) {
      const iy = D.lerp(-58 * D.z, T.y + 12 * D.z, q * q);
      D.hdIcicle(ix, iy, (i === 0 ? 40 : 30) * D.z, (i * 0.08), env);
      D.hdSnowflake(ix, iy - 32 * D.z, 10 * D.z, p * 6 + i, env * .72);
     }
     if (q >= .86) {
      const sh = D.clamp((p - delay - .34) / .44), sf = 1 - sh;
      if (sf > 0) {
       D.hdIceCluster(ix, T.y + 16 * D.z, (i === 0 ? 34 : 24) * D.z * (1 - sh * .3), sf);
       D.hdRing(ix, T.y + 24 * D.z, (16 + 64 * sh) * D.z, (8 + 24 * sh) * D.z, '#bae6fd', D.u * 2, sf);
      }
     }
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56), fade = 1 - h;
     D.flash(T.x, T.y, (42 + 135 * h) * D.z, '#7dd3fc', fade * .86);
     D.hdRing(T.x, T.y + 22 * D.z, (28 + 158 * h) * D.z, (12 + 54 * h) * D.z, '#a5f3fc', D.u * 3.2, fade);
     for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 + h * 1.4;
      D.hdSnowflake(T.x + Math.cos(a) * 108 * D.z * h, T.y + Math.sin(a) * 62 * D.z * h, 11 * D.z, p * 8 + k, fade);
     }
    }
   });
  });
 },

 drainingkiss(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Draining Kiss', col: '#f472b6', dur: 1520, hitAt: .46, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#500724', .34 * env);
   for (let i = 0; i < 6; i++) {
    const q = D.clamp((p - i * .045) / .42);
    if (q <= 0 || q >= 1) continue;
    D.stamp('heart', D.lerp(M.x, T.x, q), D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * (36 + (i % 2) * 20) * D.z, 1.35, { '+': '#fff1f2', '#': '#f472b6', '-': '#9d174d' }, 1);
   }
   if (p >= .38) {
    const h = D.clamp((p - .38) / .62), fade = 1 - h;
    D.flash(T.x, T.y, (28 + 78 * h) * D.z, '#f472b6', fade * .76);
    D.stamp('heart', T.x, T.y, 2.3, { '+': '#fff1f2', '#': '#f472b6', '-': '#9d174d' }, fade);
    // Vitality heart particles returning from target to heal the user
    for (let i = 0; i < 10; i++) {
     const iq = D.clamp(h * 1.4 - i * .06);
     if (iq <= 0 || iq >= 1) continue;
     D.disk(D.lerp(T.x, M.x, iq) + Math.sin(iq * 8 + i) * 14 * D.z, D.lerp(T.y, M.y, iq) - Math.sin(iq * Math.PI) * 26 * D.z, 6.5 * D.z, i % 2 ? '#f9a8d4' : '#86efac', 1 - iq * .25);
    }
    if (h > .55) D.flash(M.x, M.y, 48 * D.z * Math.sin(((h - .55) / .45) * Math.PI), '#86efac', .72);
   }
  });
 },

 ancientpower(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Ancient Power', col: '#d97706', dur: 1580, hitAt: .5, shake: 18, hitstop: 48 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = p < .82 ? 1 : 1 - (p - .82) / .18;
   D.tintScreen('#451a03', .38 * Math.sin(p * Math.PI));
   for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + p * 6.5;
    if (p < .36) {
     // Ancient glowing boulders materialize and accelerate in orbit around user
     const q = p / .36;
     const rx = (28 + 30 * q) * D.z, ry = (14 + 14 * q) * D.z;
     D.stamp('rock', M.x + Math.cos(a) * rx, M.y + Math.sin(a) * ry, 1.1 + q * .45, { '+': '#fef08a', '#': '#a8a29e', '-': '#451a03' }, q);
    } else {
     // Launch in staggered sequence with golden-orange trails
     const q = D.clamp((p - .36 - i * .035) / .28);
     if (q <= 0 || q >= 1) continue;
     const ox = M.x + Math.cos(a) * 44 * D.z, oy = M.y + Math.sin(a) * 20 * D.z;
     const bx = D.lerp(ox, T.x, q), by = D.lerp(oy, T.y, q) - Math.sin(q * Math.PI) * (32 + (i % 2) * 18) * D.z;
     D.line(ox, oy, bx, by, '#fbbf24', D.u * 2.2, .72);
     D.stamp('rock', bx, by, 1.55, { '+': '#fde68a', '#': '#b45309', '-': '#451a03' }, 1);
    }
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.flash(T.x, T.y, (36 + 114 * h) * D.z, '#f59e0b', fade * .86);
    D.starburst(T.x, T.y, 16 * D.z, (52 + 78 * h) * D.z, 10, '#fef08a', h * .7, fade * .82);
    D.cracks(T.x, T.y + 30 * D.z, 104 * D.z * Math.min(1, h * 2.4), 7, '#451a03', fade * .85);
    D.ring(T.x, T.y, (20 + 128 * h) * D.z, (12 + 64 * h) * D.z, '#fcd34d', D.u * 3, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2;
     D.stamp('rock', T.x + Math.cos(a) * 86 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h, 1.25, { '+': '#fde68a', '#': '#78350f', '-': '#291507' }, fade);
    }
   }
  });
 },

 terastarstorm(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Tera Starstorm', col: '#a855f7', dur: 1660, hitAt: .52, shake: 22 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   const cols = ['#f472b6', '#facc15', '#34d399', '#38bdf8', '#a78bfa', '#fb923c'];
   D.tintScreen('#1e1b4b', .56 * env);
   for (let i = 0; i < 18; i++) {
    const q = D.clamp((p - i * .02) / .52);
    const sx = T.x + (D.rand2(i, 31) - .5) * 190 * D.z;
    const sy = D.lerp(-40 * D.z, T.y + 18 * D.z, q * q);
    D.stamp('star4', sx, sy, 1.4 + (i % 3) * .45, { '+': '#fff', '#': cols[i % cols.length] }, env);
   }
   if (p >= .46) {
    const h = (p - .46) / .54;
    for (let r = 0; r < 3; r++) D.ring(T.x, T.y, (24 + (140 + r * 28) * h) * D.z, (14 + (68 + r * 14) * h) * D.z, cols[(r * 2) % cols.length], D.u * 3, 1 - h);
   }
  });
 },

 tripleaxel(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Triple Axel', col: '#67e8f9', dur: 1580, hitAt: .34, shake: 18 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#082f49', .44 * env);
   // 3 escalating spinning ice-kick arcs
   const spinIdx = p < .33 ? 0 : p < .66 ? 1 : 2;
   const local = (p - spinIdx * .33) / .33;
   const rad = (34 + spinIdx * 18) * D.z;
   const a = local * Math.PI * 2 + spinIdx * 1.1;
   D.ring(T.x, T.y + 6 * D.z - spinIdx * 6 * D.z, rad * 1.25, rad * .42, spinIdx === 2 ? '#e0f2fe' : '#38bdf8', D.u * (2.2 + spinIdx * .8), 1 - local * .3);
   D.stamp('kick', T.x + Math.cos(a) * rad, T.y + Math.sin(a) * rad * .38, 1.65 + spinIdx * .35, { '+': '#ffffff', '#': '#38bdf8', '-': '#0284c7' }, 1);
   // Crystal burst shards intensifying on each spin
   const shards = 4 + spinIdx * 4;
   for (let i = 0; i < shards; i++) {
    const sa = (i / shards) * Math.PI * 2 + local * 2.2;
    D.stamp('flake', T.x + Math.cos(sa) * rad * (.6 + local * .9), T.y + Math.sin(sa) * rad * .55, .9 + spinIdx * .25, { '+': '#fff', '#': '#67e8f9' }, 1 - local * .5);
   }
  });
 },

 struggle(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Struggle', col: '#94a3b8', dur: 1380, hitAt: .46, shake: 18 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#1e293b', .32 * Math.sin(p * Math.PI));
   // Frantic flailing multi-angle strikes on target
   for (let i = 0; i < 4; i++) {
    const q = D.clamp((p - i * .09) / .34);
    if (q <= 0 || q >= 1) continue;
    const ox = (i % 2 ? -1 : 1) * (18 + i * 6) * D.z;
    const oy = (i < 2 ? -14 : 12) * D.z;
    D.stamp(i % 2 ? 'fist' : 'kick', T.x + ox * (1 - q * .5), T.y + oy, 1.55, { '+': '#f8fafc', '#': '#94a3b8', '-': '#475569' }, 1 - q * .6);
    D.ring(T.x + ox * .4, T.y + oy * .4, (12 + 48 * q) * D.z, (8 + 28 * q) * D.z, '#e2e8f0', D.u * 2, 1 - q);
   }
   // Recoil jolt radiating back on the exhausted user
   if (p >= .58) {
    const r = (p - .58) / .42;
    D.ring(M.x, M.y, (14 + 58 * r) * D.z, (10 + 36 * r) * D.z, '#f87171', D.u * 2.4, 1 - r);
    D.stamp('anger', M.x + 22 * D.z, M.y - 26 * D.z, 1.25, { '#': '#ef4444' }, 1 - r * .5);
   }
  });
 },

 zapcannon(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Zap Cannon', col: '#facc15', dur: 1580, hitAt: .56, shake: 22 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = p < .84 ? 1 : 1 - (p - .84) / .16;
   D.tintScreen('#1e1b4b', .52 * Math.sin(p * Math.PI));
   if (p < .32) {
    const q = p / .32;
    D.disk(M.x, M.y, (12 + 28 * q) * D.z, '#facc15', .8 * q);
    D.disk(M.x, M.y, (6 + 14 * q) * D.z, '#ffffff', q);
   } else if (p < .62) {
    const q = (p - .32) / .3;
    const x = D.lerp(M.x, T.x, q), y = D.lerp(M.y, T.y, q);
    D.disk(x, y, 36 * D.z, '#eab308', .85);
    D.disk(x, y, 22 * D.z, '#fef08a', .95);
    D.disk(x, y, 10 * D.z, '#ffffff', 1);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + p * 18;
     D.line(x, y, x + Math.cos(a) * 52 * D.z, y + Math.sin(a) * 44 * D.z, '#fde047', D.u * 2.4, .95, 14 * D.z, i + Math.floor(p * 20));
    }
   }
   if (p >= .54) {
    const h = (p - .54) / .46;
    D.ring(T.x, T.y, (24 + 150 * h) * D.z, (14 + 86 * h) * D.z, '#fde047', D.u * 3.4, 1 - h);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2;
     D.stamp('bolt', T.x + Math.cos(a) * 72 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h, 1.3, { '+': '#fff', '#': '#facc15' }, env * (1 - h));
    }
   }
  });
 },

 psychicnoise(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Psychic Noise', col: '#ec4899', dur: 1480, hitAt: .5, shake: 14 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#500724', .42 * env);
   // Pulsing sonic magenta brainwave arcs sweeping from user to target
   for (let i = 0; i < 6; i++) {
    const q = D.clamp((p - i * .07) / .52);
    if (q <= 0 || q >= 1) continue;
    const x = D.lerp(M.x, T.x, q), y = D.lerp(M.y, T.y, q);
    const r = (18 + q * 46) * D.z;
    D.ring(x, y, r, r * .65, i % 2 ? '#f472b6' : '#c084fc', D.u * 2.8, (1 - q) * env);
   }
   if (p >= .46) {
    const h = (p - .46) / .54;
    D.hex(T.x, T.y, (28 + 64 * h) * D.z, '#fbcfe8', D.u * 2.2, 1 - h, h * 2.5);
   }
  });
 },

 meteorbeam(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Meteor Beam', col: '#a855f7', dur: 1680, hitAt: .56, shake: 24 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#1e1b4b', .58 * env);
   if (p < .44) {
    const q = p / .44;
    for (let i = 0; i < 16; i++) {
     const a = (i / 16) * Math.PI * 2 + q * 3;
     const dist = (130 * (1 - q)) * D.z;
     D.stamp('star4', M.x + Math.cos(a) * dist, M.y + Math.sin(a) * dist * .7, 1.3, { '+': '#fff', '#': i % 2 ? '#facc15' : '#c084fc' }, q);
    }
    D.disk(M.x, M.y, (16 + 26 * q) * D.z, '#fde68a', q * .9);
   } else {
    const h = (p - .44) / .56;
    const f = 1 - Math.max(0, (h - .68) / .32);
    D.line(M.x, M.y, T.x, T.y, '#9333ea', D.u * 9, f * .88, 6 * D.z, 2);
    D.line(M.x, M.y, T.x, T.y, '#facc15', D.u * 4.5, f, 4 * D.z, 3);
    D.line(M.x, M.y, T.x, T.y, '#ffffff', D.u * 2, f);
    D.ring(T.x, T.y, (28 + 150 * h) * D.z, (16 + 86 * h) * D.z, '#fde047', D.u * 3.4, 1 - h);
   }
  });
 },

 behemothblade(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Behemoth Blade', col: '#38bdf8', dur: 1680, hitAt: .46, shake: 28, hitstop: 68 }, (D, p) => {
   const T = D.midOf(targets[0] || u), env = p < .84 ? 1 : 1 - (p - .84) / .16;
   D.tintScreen('#082f49', .62 * Math.sin(p * Math.PI));
   const q = D.clamp(p / .46);
   if (q > 0 && q < 1) {
    D.speedlines(T.x, T.y, 20, '#bae6fd', 32 * D.z, 195 * D.z, D.u * 1.2, env * .6, -.65);
    D.crescent(T.x, T.y, (58 + 42 * q) * D.z, -0.65, 2.5, '#0284c7', '#fef08a', D.u * 9, env);
    D.crescent(T.x, T.y, (48 + 38 * q) * D.z, -0.65, 2.2, '#38bdf8', '#ffffff', D.u * 4.5, env);
    D.stamp('sword', D.lerp(T.x - 110 * D.z, T.x + 80 * D.z, q), D.lerp(T.y - 95 * D.z, T.y + 65 * D.z, q), 3.1, { '+': '#fff', '#': '#38bdf8', '-': '#1e3a8a' }, env);
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.flash(T.x, T.y, (48 + 168 * h) * D.z, '#38bdf8', fade * .95);
    D.starburst(T.x, T.y, 22 * D.z, (72 + 115 * h) * D.z, 14, '#fef08a', h * .7, fade * .88);
    D.speedlines(T.x, T.y, 26, '#ffffff', 40 * D.z, (104 + 215 * h) * D.z, D.u * 1.5, fade * .82, -.6);
    D.ring(T.x, T.y, (30 + 185 * h) * D.z, (18 + 98 * h) * D.z, '#7dd3fc', D.u * 4, fade);
    D.line(T.x - 135 * D.z, T.y - 105 * D.z, T.x + 135 * D.z, T.y + 105 * D.z, '#fef08a', D.u * 4.5 * fade, fade);
   }
  });
 },

 behemothbash(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Behemoth Bash', col: '#eab308', dur: 1680, hitAt: .46, shake: 30, hitstop: 68 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = p < .84 ? 1 : 1 - (p - .84) / .16;
   D.tintScreen('#422006', .56 * Math.sin(p * Math.PI));
   const q = D.clamp(p / .44);
   const bx = D.lerp(M.x, T.x, q * q), by = D.lerp(M.y, T.y, q * q);
   if (q < 1) D.speedlines(T.x, T.y, 16, '#fef08a', 26 * D.z, 165 * D.z, D.u * 1.2, .65 * env, Math.atan2(T.y - M.y, T.x - M.x));
   D.flash(bx, by, (32 + 34 * q) * D.z, '#38bdf8', .65 * env);
   D.stamp('shield', bx, by, 3.2, { '+': '#fef08a', '#': '#ca8a04', '-': '#334155' }, env);
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.flash(T.x, T.y, (48 + 168 * h) * D.z, '#facc15', fade * .95);
    D.starburst(T.x, T.y, 24 * D.z, (72 + 118 * h) * D.z, 12, '#e0f2fe', h * .8, fade * .86);
    D.cracks(T.x, T.y + 32 * D.z, 150 * D.z * Math.min(1, h * 2.4), 10, '#1e3a8a', fade);
    D.ring(T.x, T.y, (32 + 190 * h) * D.z, (18 + 104 * h) * D.z, '#facc15', D.u * 4, fade);
    D.hex(T.x, T.y, (36 + 104 * h) * D.z, '#fef9c3', D.u * 2.8, fade, h * 1.2);
   }
  });
 },

 bulletseed(ctx, u, targets) {
  const hits = Math.max(1, Math.min(5, ctx.hitTotal || 3));
  return runPixelFX(ctx, { label: 'Bullet Seed', col: '#4ade80', dur: 1460, hitAt: .32, shake: 14, hitstop: 28 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#052e16', .24 * Math.sin(p * Math.PI));
   for (let i = 0; i < hits; i++) {
    const st = (i / Math.max(1, hits)) * .56, q = D.clamp((p - st) / .34);
    if (q <= 0) continue;
    const spread = (i - (hits - 1) / 2) * 11 * D.z;
    if (q < 1) {
     const sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 18 * D.z + spread * (1 - q * .5);
     D.hdSeed(sx, sy, (i === hits - 1 ? 14 : 11.5) * D.z, Math.atan2(T.y - M.y, T.x - M.x) + Math.PI / 2, 1);
    } else {
     const h = D.clamp((p - st - .34) / .24);
     if (h < 1) {
      D.flash(T.x + spread * .4, T.y, (20 + 42 * h) * D.z, '#4ade80', (1 - h) * .76);
      D.hdRing(T.x + spread * .4, T.y, (12 + (i === hits - 1 ? 62 : 44) * h) * D.z, (8 + 28 * h) * D.z, '#86efac', D.u * 2.2, 1 - h);
      D.hdLeaf(T.x + Math.cos(i * 1.9 + h * 4) * 46 * D.z * h, T.y + Math.sin(i * 1.9 + h * 4) * 30 * D.z * h, 14 * D.z, '#dcfce7', '#4ade80', '#14532d', h * 5 + i, 1 - h);
     }
    }
   }
  });
 },

 zenheadbutt(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', filter: 'none' },
   { translate: '0 -12px', filter: 'drop-shadow(0 0 18px #f472b6)', offset: .22 },
   { translate: `${(R0.left - U0.left) * .82}px ${(R0.top - U0.top) * .82}px`, scale: '1.18 .86', filter: 'drop-shadow(0 0 26px #e879f9)', offset: .5 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1160, 0);
  return runPixelFX(ctx, { label: 'Zen Headbutt', col: '#e879f9', dur: 1320, hitAt: .48, shake: 15 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0), env = Math.sin(p * Math.PI);
   D.tintScreen('#4a044e', .36 * env);
   if (p < .52) {
    const q = D.clamp(p / .48);
    const x = D.lerp(M.x, T.x, q * q), y = D.lerp(M.y, T.y, q * q) - Math.sin(q * Math.PI) * 26 * D.z;
    D.disk(x, y, 26 * D.z, '#f472b6', .45 * env);
    D.ring(x, y, 32 * D.z, 22 * D.z, '#c084fc', D.u * 2.4, .85);
    D.hex(x, y, 22 * D.z, '#fdf4ff', D.u * 1.4, .75, q * 4);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    for (let r = 0; r < 2; r++) {
     D.ring(T.x, T.y, (18 + (108 + r * 32) * h) * D.z, (12 + (72 + r * 18) * h) * D.z, r ? '#c084fc' : '#f472b6', D.u * 2.6, fade);
    }
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + h * 1.8;
     D.stamp('star4', T.x + Math.cos(a) * 68 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h, 1.25, { '+': '#fff', '#': i % 2 ? '#f472b6' : '#a855f7' }, fade);
    }
   }
  });
 },

 gigatonhammer(ctx, u, targets) {
  const T0 = targets[0] || u;
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: '0 -24px', scale: '1.12 .92', filter: 'drop-shadow(0 0 22px #f472b6)', offset: .24 },
   { translate: '0 6px', scale: '1.26 .78', filter: 'drop-shadow(0 0 28px #f472b6)', offset: .52 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1380, 0);
  return runPixelFX(ctx, { label: 'Gigaton Hammer', col: '#ec4899', dur: 1520, hitAt: .48, shake: 24, hitstop: 60 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#500724', .34 * Math.sin(p * Math.PI));
   if (p < .54) {
    const q = D.clamp(p / .48);
    const hy = D.lerp(-52 * D.z, T.y, q * q);
    D.hdShieldPlate(T.x, hy, 44 * D.z, D.lerp(-0.4, 0.15, q), '#fbcfe8', '#ec4899', '#831843', 1);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.flash(T.x, T.y, (46 + 150 * h) * D.z, '#f9a8d4', fade * .9);
    D.hdRing(T.x, T.y + 22 * D.z, (28 + 165 * h) * D.z, (12 + 56 * h) * D.z, '#ec4899', D.u * 3.4, fade);
    for (let i = 0; i < 10; i++) {
     const a = (i / 10) * Math.PI * 2;
     D.hdSpark(T.x, T.y, T.x + Math.cos(a) * 96 * D.z * h, T.y + Math.sin(a) * 62 * D.z * h, 2.5 * D.z, '#f472b6', '#ffffff', fade);
    }
   }
  });
 },

 spiritshackle(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Spirit Shackle', col: '#6366f1', dur: 1460, hitAt: .48, shake: 16, hitstop: 46 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#1e1b4b', .42 * Math.sin(p * Math.PI));
   if (p < .52) {
    const q = D.clamp(p / .46);
    const sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q);
    D.hdSpike(D.lerp(M.x, T.x, Math.max(0, q - .18)), D.lerp(M.y, T.y, Math.max(0, q - .18)), sx, sy, 8 * D.z, '#e0e7ff', '#6366f1', '#1e1b4b', 1);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.flash(T.x, T.y, (32 + 104 * h) * D.z, '#818cf8', fade * .84);
    D.hdRing(T.x, T.y + 18 * D.z, (22 + 114 * h) * D.z, (12 + 44 * h) * D.z, '#6366f1', D.u * 2.8, fade);
    D.hdGhostFace(T.x, T.y + 8 * D.z, (24 + 10 * h) * D.z, fade * .85);
   }
  });
 },

 explosion(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Explosion', col: '#f97316', dur: 1580, hitAt: .42, shake: 30, hitstop: 72 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#450a03', .68 * Math.sin(p * Math.PI));
   if (p < .38) {
    const q = p / .38;
    D.hdOrb(M.x, M.y, (18 + 56 * q) * D.z, '#ffffff', '#facc15', '#dc2626', .95);
   }
   if (p >= .34) {
    const h = D.clamp((p - .34) / .66), fade = 1 - h;
    D.flash(M.x, M.y, (64 + 260 * h) * D.z, '#fef08a', fade * .95);
    D.hdRing(M.x, M.y, (40 + 280 * h) * D.z, (24 + 160 * h) * D.z, '#fb923c', D.u * 4, fade);
    D.hdSmoke(M.x, M.y, (54 + 150 * h) * D.z, '#fde68a', '#7c2d12', fade * .72);
    ts.forEach((T) => {
     D.hdOrb(T.x, T.y, (28 + 72 * h) * D.z, '#fff7ed', '#f97316', '#7f1d1d', fade * .85);
     for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + h * 1.4;
      D.hdFlame(T.x + Math.cos(a) * 96 * D.z * h, T.y + Math.sin(a) * 62 * D.z * h, 24 * D.z, '#fef08a', '#f97316', '#7f1d1d', fade, 0);
     }
    });
   }
  });
 },

 selfdestruct(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Self-Destruct', col: '#fb923c', dur: 1480, hitAt: .42, shake: 26, hitstop: 62 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#431407', .58 * Math.sin(p * Math.PI));
   if (p >= .32) {
    const h = D.clamp((p - .32) / .68), fade = 1 - h;
    D.flash(M.x, M.y, (52 + 210 * h) * D.z, '#fed7aa', fade * .9);
    D.hdRing(M.x, M.y, (32 + 220 * h) * D.z, (20 + 128 * h) * D.z, '#f97316', D.u * 3.4, fade);
    D.hdSmoke(M.x, M.y, (44 + 120 * h) * D.z, '#fdba74', '#57534e', fade * .66);
    ts.forEach((T) => D.hdOrb(T.x, T.y, (24 + 54 * h) * D.z, '#fff7ed', '#fb923c', '#9a3412', fade * .8));
   }
  });
 },

 saltcure(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Salt Cure', col: '#f8fafc', dur: 1460, hitAt: .48, shake: 14, hitstop: 42 }, (D, p) => {
   const M = D.midOf(u), ts = (targets && targets.length ? targets : [u]).map((e) => D.midOf(e));
   D.tintScreen('#334155', .26 * Math.sin(p * Math.PI));
   ts.forEach((T) => {
    for (let i = 0; i < 8; i++) {
     const q = D.clamp(p * 1.4 - i * .06);
     const sx = D.lerp(M.x, T.x, q) + Math.sin(q * 12 + i) * 18 * D.z;
     const sy = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 24 * D.z;
     D.hdCrystal(sx, sy, 12 * D.z, '#ffffff', '#e2e8f0', '#94a3b8', q * 5 + i, 1 - Math.max(0, (p - .78) / .22));
    }
    if (p >= .44) {
     const h = D.clamp((p - .44) / .56), fade = 1 - h;
     D.hdRing(T.x, T.y + 18 * D.z, (20 + 96 * h) * D.z, (10 + 38 * h) * D.z, '#f1f5f9', D.u * 2.4, fade);
    }
   });
  });
 },

 xscissor(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, scale: '1.2 .84', filter: 'drop-shadow(0 0 18px #a3e635)', offset: .4 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1060, 0);
  return runPixelFX(ctx, { label: 'X-Scissor', col: '#a3e635', dur: 1260, hitAt: .42, shake: 15, hitstop: 42 }, (D, p) => {
   const T = D.midOf(T0);
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), fade = 1 - h;
    D.crescent(T.x, T.y, 64 * D.z, Math.PI * .25, 1.9, '#3f6212', '#fefce8', D.u * 5.2, fade);
    D.crescent(T.x, T.y, 64 * D.z, -Math.PI * .75, 1.9, '#4d7c0f', '#bef264', D.u * 5.2, fade);
    D.flash(T.x, T.y, (30 + 96 * h) * D.z, '#bef264', fade * .84);
    D.hdRing(T.x, T.y, (20 + 102 * h) * D.z, (12 + 56 * h) * D.z, '#a3e635', D.u * 2.6, fade);
   }
  });
 },

 glare(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Glare', col: '#fde047', dur: 1280, hitAt: .48, shake: 8 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#18181b', .52 * env);
   // Menacing golden slit-eyes flaring above the user
   if (p < .65) {
    const a = D.clamp(p / .2) * (1 - D.clamp((p - .48) / .17));
    [-18, 18].forEach((ox) => {
     D.disk(M.x + ox * D.z, M.y - 26 * D.z, 13 * D.z, '#fef08a', a * .92);
     D.px(M.x + ox * D.z - 2 * D.z, M.y - 34 * D.z, 4 * D.z, 16 * D.z, '#18181b', a);
     D.line(M.x + ox * D.z, M.y - 26 * D.z, T.x, T.y, '#facc15', D.u * 1.5, a * .42);
    });
   }
   if (p >= .42) {
    const h = D.clamp((p - .42) / .58), fade = 1 - h;
    D.ring(T.x, T.y, (20 + 74 * h) * D.z, (14 + 50 * h) * D.z, '#facc15', D.u * 2.4, fade);
    for (let i = 0; i < 4; i++) {
     const a = (i / 4) * Math.PI * 2 + h * 1.5;
     D.stamp('bolt', T.x + Math.cos(a) * 44 * D.z, T.y + Math.sin(a) * 30 * D.z, 1.15, { '+': '#fff', '#': '#facc15' }, fade);
    }
   }
  });
 },

 rest(ctx, u) {
  fxMoveAnim(ctx, u, [
   { translate: '0 0', filter: 'none' },
   { translate: '0 6px', scale: '1.08 .92', filter: 'drop-shadow(0 0 18px #67e8f9)', offset: .45 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1320, 0);
  return runPixelFX(ctx, { label: 'Rest', col: '#67e8f9', dur: 1460, hitAt: .5 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#0c4a6e', .3 * env);
   // Floating healing aura rings + rising Zzz stamps
   for (let r = 0; r < 2; r++) {
    const q = (p + r * .45) % 1;
    D.ring(M.x, M.y + 18 * D.z - q * 54 * D.z, (26 + q * 32) * D.z, (10 + q * 12) * D.z, r ? '#86efac' : '#7dd3fc', D.u * 2.2, Math.sin(q * Math.PI));
   }
   for (let i = 0; i < 3; i++) {
    const q = D.clamp((p - i * .2) / .6);
    if (q <= 0) continue;
    D.stamp('zzz', M.x + (18 + q * 28 + i * 8) * D.z, M.y - (18 + q * 58) * D.z, 1.05 + i * .22, { '+': '#ffffff', '#': '#bae6fd', '-': '#0284c7' }, Math.sin(q * Math.PI));
   }
  });
 },

 meteormash(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .78}px ${(R0.top - U0.top) * .78}px`, scale: '1.2 .84', filter: 'drop-shadow(0 0 22px #38bdf8)', offset: .48 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1240, 0);
  return runPixelFX(ctx, { label: 'Meteor Mash', col: '#60a5fa', dur: 1480, hitAt: .48, shake: 20 }, (D, p) => {
   const T = D.midOf(T0), env = Math.sin(p * Math.PI);
   D.tintScreen('#0f172a', .48 * env);
   // Fiery cosmic meteor streaking down into a chrome fist impact
   if (p < .5) {
    const q = D.clamp(p / .48);
    const sx = T.x - 135 * D.z, sy = T.y - 165 * D.z;
    const mx = D.lerp(sx, T.x, q * q), my = D.lerp(sy, T.y, q * q);
    D.line(sx, sy, mx, my, '#1d4ed8', D.u * 8, .75);
    D.line(sx, sy, mx, my, '#bae6fd', D.u * 3.5, 1);
    D.stamp('fist', mx, my, 2.2, { '+': '#ffffff', '#': '#60a5fa', '-': '#1e3a8a' }, 1);
   }
   if (p >= .44) {
    const h = D.clamp((p - .44) / .56), fade = 1 - h;
    D.disk(T.x, T.y, (22 + 76 * h) * D.z, '#e0f2fe', fade * .55);
    D.ring(T.x, T.y, (24 + 138 * h) * D.z, (14 + 80 * h) * D.z, '#60a5fa', D.u * 3.2, fade);
    for (let i = 0; i < 8; i++) {
     const a = (i / 8) * Math.PI * 2 + h * 1.6;
     D.stamp('star4', T.x + Math.cos(a) * 94 * D.z * h, T.y + Math.sin(a) * 64 * D.z * h, 1.35, { '+': '#fff', '#': i % 2 ? '#fde047' : '#38bdf8' }, fade);
    }
   }
  });
 },

 triplearrows(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Triple Arrows', col: '#fb923c', dur: 1520, hitAt: .36, shake: 18 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#431407', .34 * env);
   // 3 blazing high-velocity crimson-gold feather arrows launching in rapid sequence
   for (let i = 0; i < 3; i++) {
    const st = i * .16, q = D.clamp((p - st) / .34);
    if (q <= 0) continue;
    const oy = (i - 1) * 18 * D.z;
    if (q < 1) {
     const ax = D.lerp(M.x, T.x, q), ay = D.lerp(M.y + oy, T.y + oy * .4, q);
     D.line(D.lerp(M.x, T.x, Math.max(0, q - .28)), D.lerp(M.y + oy, T.y + oy * .4, Math.max(0, q - .28)), ax, ay, '#ea580c', D.u * 4.5, .85);
     D.line(D.lerp(M.x, T.x, Math.max(0, q - .2)), D.lerp(M.y + oy, T.y + oy * .4, Math.max(0, q - .2)), ax, ay, '#fef08a', D.u * 2, 1);
     D.stamp('lance', ax, ay, 1.65, { '+': '#fff', '#': '#fb923c', '-': '#9a3412' }, 1, !T.own);
    } else {
     const h = D.clamp((p - st - .34) / .32), fade = 1 - h;
     if (h < 1) {
      D.ring(T.x, T.y + oy * .4, (16 + 76 * h) * D.z, (10 + 48 * h) * D.z, i === 1 ? '#fde047' : '#f97316', D.u * 2.4, fade);
      D.stamp('kick', T.x + (i - 1) * 16 * D.z, T.y + oy * .4, 1.35 + i * .15, { '+': '#fff', '#': '#ef4444', '-': '#7f1d1d' }, fade);
     }
    }
   }
  });
 },

 razorshell(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .74}px ${(R0.top - U0.top) * .74}px`, scale: '1.15 .88', filter: 'drop-shadow(0 0 18px #38bdf8)', offset: .44 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1120, 0);
  return runPixelFX(ctx, { label: 'Razor Shell', col: '#38bdf8', dur: 1300, hitAt: .44, shake: 14 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#0c4a6e', .3 * Math.sin(p * Math.PI));
   if (p >= .28) {
    const h = D.clamp((p - .28) / .72), fade = 1 - h;
    const sq = D.clamp(h * 3);
    const sz = 66 * D.z;
    D.line(T.x - sz, T.y - sz * .8, D.lerp(T.x - sz, T.x + sz, sq), D.lerp(T.y - sz * .8, T.y + sz * .8, sq), '#0369a1', D.u * 7.5, fade * .85);
    D.line(T.x - sz, T.y - sz * .8, D.lerp(T.x - sz, T.x + sz, sq), D.lerp(T.y - sz * .8, T.y + sz * .8, sq), '#7dd3fc', D.u * 3.5, fade);
    D.line(T.x - sz, T.y - sz * .8, D.lerp(T.x - sz, T.x + sz, sq), D.lerp(T.y - sz * .8, T.y + sz * .8, sq), '#ffffff', D.u * 1.4, fade);
    D.stamp('shell', D.lerp(T.x - sz, T.x + sz * .5, sq), D.lerp(T.y - sz * .8, T.y + sz * .4, sq), 1.6, { '+': '#e0f2fe', '#': '#0284c7', '-': '#0f172a' }, fade);
    D.ring(T.x, T.y, (18 + 86 * h) * D.z, (12 + 52 * h) * D.z, '#bae6fd', D.u * 2.2, fade);
   }
  });
 },

 flowertrick(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Flower Trick', col: '#f472b6', dur: 1580, hitAt: .5, shake: 18, hitstop: 48 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#500724', .34 * env);
   if (p < .54) {
    const q = D.clamp(p / .5);
    const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 34 * D.z;
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + q * 6;
     D.hdPetal(bx + Math.cos(a) * 20 * D.z, by + Math.sin(a) * 16 * D.z, 15 * D.z, a, '#fce7f3', i % 2 ? '#ec4899' : '#4ade80', '#831843', 1);
    }
    D.hdOrb(bx, by, 14 * D.z, '#fffbeb', '#fde047', '#ec4899', .95);
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.flash(T.x, T.y, (42 + 132 * h) * D.z, '#f9a8d4', fade * .86);
    D.starburst(T.x, T.y, 12, (26 + 118 * h) * D.z, (12 + 46 * h) * D.z, '#fde047', fade * .8, h * 1.8);
    D.hdRing(T.x, T.y, (24 + 142 * h) * D.z, (14 + 88 * h) * D.z, '#ec4899', D.u * 3.2, fade);
    for (let i = 0; i < 14; i++) {
     const a = (i / 14) * Math.PI * 2 + h * 1.6;
     const dist = (22 + h * 116) * D.z;
     if (i % 2) D.hdPetal(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dist * .68, 17 * D.z, a + h * 4, '#fdf2f8', '#f472b6', '#9d174d', fade);
     else D.hdLeaf(T.x + Math.cos(a) * dist, T.y + Math.sin(a) * dist * .68, 15 * D.z, '#dcfce7', '#4ade80', '#14532d', a + h * 4, fade);
    }
   }
  });
 },

 healingwish(ctx, u) {
  fxMoveAnim(ctx, u, [
   { opacity: 1, filter: 'none' },
   { translate: '0 -18px', filter: 'brightness(2) drop-shadow(0 0 28px #fbcfe8)', opacity: .85, offset: .55 },
   { translate: '0 0', opacity: 1, filter: 'none' }
  ], 1500, 0);
  return runPixelFX(ctx, { label: 'Healing Wish', col: '#fbcfe8', dur: 1620, hitAt: .52 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#831843', .36 * env);
   D.rect(M.x - 42 * D.z * env, 0, 84 * D.z * env, M.y + 30 * D.z, '#fce7f3', .28 * env);
   for (let r = 0; r < 3; r++) {
    const q = (p + r * .33) % 1;
    D.ring(M.x, M.y + 20 * D.z - q * 110 * D.z, (24 + 46 * q) * D.z, (10 + 18 * q) * D.z, r % 2 ? '#f9a8d4' : '#fef08a', D.u * 2.2, Math.sin(q * Math.PI));
   }
   for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + p * 3.5;
    D.stamp(i % 2 ? 'heart' : 'star4', M.x + Math.cos(a) * 58 * D.z, M.y - p * 84 * D.z + Math.sin(a) * 20 * D.z, 1.2, { '+': '#fff', '#': i % 2 ? '#f472b6' : '#fef08a' }, env);
   }
  });
 },

 rockblast(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Rock Blast', col: '#a8a29e', dur: 1460, hitAt: .34, shake: 15 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#292524', .26 * Math.sin(p * Math.PI));
   for (let i = 0; i < 5; i++) {
    const st = i * .12, q = D.clamp((p - st) / .34);
    if (q <= 0) continue;
    const oy = (i - 2) * 9 * D.z;
    if (q < 1) {
     const rx = D.lerp(M.x, T.x, q), ry = D.lerp(M.y, T.y, q) - Math.sin(q * Math.PI) * 28 * D.z + oy * (1 - q * .5);
     D.stamp('rock', rx, ry, 1.45, { '+': '#e7e5e4', '#': '#a8a29e', '-': '#44403c' }, 1);
    } else {
     const h = D.clamp((p - st - .34) / .24);
     if (h < 1) {
      D.ring(T.x, T.y + oy * .4, (14 + 48 * h) * D.z, (9 + 30 * h) * D.z, '#d6d3d1', D.u * 2, 1 - h);
     }
    }
   }
  });
 },

 torchsong(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Torch Song', col: '#f97316', dur: 1560, hitAt: .5, shake: 14 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u), env = Math.sin(p * Math.PI);
   D.tintScreen('#431407', .4 * env);
   for (let i = 0; i < 6; i++) {
    const q = D.clamp((p - i * .08) / .48);
    if (q <= 0 || q >= 1) continue;
    const sx = D.lerp(M.x, T.x, q), sy = D.lerp(M.y, T.y, q) + Math.sin(q * Math.PI * 3 + i) * 22 * D.z;
    D.disk(sx, sy, 14 * D.z, '#ea580c', .5 * (1 - q * .3));
    D.stamp(i % 2 ? 'note1' : 'note2', sx, sy, 1.35, { '+': '#fef08a', '#': '#fb923c', '-': '#9a3412' }, 1);
   }
   if (p >= .46) {
    const h = D.clamp((p - .46) / .54), fade = 1 - h;
    D.ring(T.x, T.y, (22 + 110 * h) * D.z, (14 + 68 * h) * D.z, '#fb923c', D.u * 3, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + h * 1.5;
     D.stamp('flame', T.x + Math.cos(a) * 62 * D.z * h, T.y + Math.sin(a) * 44 * D.z * h, 1.35, { '+': '#fefce8', '#': '#f97316', '-': '#7c2d12' }, fade);
    }
   }
  });
 },

 aquastep(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0', rotate: '0deg' },
   { translate: '-14px -4px', rotate: '-10deg', offset: .16 },
   { translate: '14px -8px', rotate: '12deg', offset: .32 },
   { translate: `${(R0.left - U0.left) * .76}px ${(R0.top - U0.top) * .76}px`, rotate: '360deg', scale: '1.18 .86', filter: 'drop-shadow(0 0 20px #38bdf8)', offset: .5 },
   { translate: '0 0', rotate: '360deg', scale: '1', filter: 'none' }
  ], 1240, 0);
  return runPixelFX(ctx, { label: 'Aqua Step', col: '#0ea5e9', dur: 1460, hitAt: .48, shake: 14, hitstop: 38 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(T0), env = Math.sin(p * Math.PI);
   D.tintScreen('#0c4a6e', .32 * env);
   if (p < .44) {
    // Rhythmic dance splash ripples under the user's feet
    for (let r = 0; r < 2; r++) {
     const q = ((p * 2.4 + r * .5) % 1);
     D.ring(M.x, M.y + 26 * D.z, (18 + 44 * q) * D.z, (8 + 16 * q) * D.z, r ? '#e0f2fe' : '#38bdf8', D.u * 2, (1 - q) * env);
    }
   }
   if (p >= .38) {
    const h = D.clamp((p - .38) / .62), fade = 1 - h;
    // Crescent water kick splash arc on target
    D.crescent(T.x, T.y, (38 + 34 * h) * D.z, 0.15, 2.3, '#0284c7', '#e0f2fe', D.u * 5.8, fade);
    D.stamp('kick', T.x - 16 * D.z + h * 34 * D.z, T.y + 8 * D.z, 2.1, { '+': '#e0f2fe', '#': '#38bdf8', '-': '#0369a1' }, fade, T.own);
    D.flash(T.x, T.y, (30 + 92 * h) * D.z, '#38bdf8', fade * .8);
    D.vortex(T.x, T.y + 18 * D.z, (24 + 58 * h) * D.z, (10 + 22 * h) * D.z, 2.4, '#7dd3fc', D.u * 2.4, fade, p * 9);
    for (let i = 0; i < 8; i++) {
     const a = p * 7 + (i / 8) * Math.PI * 2;
     D.disk(T.x + Math.cos(a) * 62 * D.z * h, T.y + Math.sin(a) * 32 * D.z * h, 5.5 * D.z, i % 2 ? '#bae6fd' : '#0284c7', fade);
    }
   }
  });
 },

 stoneaxe(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .74}px ${(R0.top - U0.top) * .74}px`, scale: '1.18 .86', offset: .46 },
   { translate: '0 0', scale: '1' }
  ], 1200, 0);
  return runPixelFX(ctx, { label: 'Stone Axe', col: '#d6d3d1', dur: 1460, hitAt: .46, shake: 20 }, (D, p) => {
   const T = D.midOf(T0), env = Math.sin(p * Math.PI);
   D.tintScreen('#292524', .38 * env);
   if (p >= .3) {
    const h = D.clamp((p - .3) / .7), fade = 1 - h;
    const sq = D.clamp(h * 2.8);
    D.line(T.x - 72 * D.z, T.y - 68 * D.z, D.lerp(T.x - 72 * D.z, T.x + 76 * D.z, sq), D.lerp(T.y - 68 * D.z, T.y + 64 * D.z, sq), '#57534e', D.u * 8, fade * .9);
    D.line(T.x - 72 * D.z, T.y - 68 * D.z, D.lerp(T.x - 72 * D.z, T.x + 76 * D.z, sq), D.lerp(T.y - 68 * D.z, T.y + 64 * D.z, sq), '#f5f5f4', D.u * 3, fade);
    D.ring(T.x, T.y, (20 + 108 * h) * D.z, (12 + 64 * h) * D.z, '#a8a29e', D.u * 2.8, fade);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + .4;
     D.stamp('rock', T.x + Math.cos(a) * 96 * D.z * h, T.y + Math.sin(a) * 48 * D.z * h - Math.sin(h * Math.PI) * 46 * D.z, 1.25, { '+': '#e7e5e4', '#': '#78716c', '-': '#292524' }, fade);
    }
   }
  });
 },

 toxicspikes(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Toxic Spikes', col: '#a855f7', dur: 1460, hitAt: .54 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#2e1065', .32 * Math.sin(p * Math.PI));
   for (let i = 0; i < 7; i++) {
    const st = i * .055, q = D.clamp((p - st) / .48);
    if (q <= 0) continue;
    const tx = T.x + (i - 3) * 30 * D.z, ty = T.y + 24 * D.z + (i % 2 ? -10 : 10) * D.z;
    const x = D.lerp(M.x, tx, q), y = D.lerp(M.y, ty, q) - Math.sin(q * Math.PI) * (82 + (i % 3) * 18) * D.z;
    if (q < 1) {
     const bq = Math.max(0, q - .1);
     const bx = D.lerp(M.x, tx, bq), by = D.lerp(M.y, ty, bq) - Math.sin(bq * Math.PI) * (82 + (i % 3) * 18) * D.z;
     D.line(bx, by, x, y, '#c084fc', D.u * 2.2, .7);
    } else {
     const h = D.clamp((p - st - .48) / .46);
     D.ring(tx, ty, (8 + 26 * h) * D.z, (4 + 10 * h) * D.z, '#a3e635', D.u * 1.6, 1 - h);
     D.disk(tx, ty - h * 26 * D.z, 4 * D.z, '#d8b4fe', 1 - h);
    }
    D.stamp('thorn', x, y, 1.35, { '+': '#f3e8ff', '#': '#a855f7', '-': '#4c1d95' }, q < 1 ? 1 : 1 - D.clamp((p - st - .48) / .46));
   }
  });
 },

 stealthrock(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Stealth Rock', col: '#b45309', dur: 1420, hitAt: .56 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#292524', .26 * Math.sin(p * Math.PI));
   for (let i = 0; i < 7; i++) {
    const st = i * .05, q = D.clamp((p - st) / .5);
    if (q <= 0) continue;
    const a = (i / 7) * Math.PI * 2 + p * 3.5;
    const tx = T.x + Math.cos(a) * 86 * D.z, ty = T.y - 16 * D.z + Math.sin(a) * 24 * D.z;
    const x = D.lerp(M.x, tx, q), y = D.lerp(M.y, ty, q) - Math.sin(q * Math.PI) * 64 * D.z;
    D.stamp('rock', x, y, 1.25, { '+': '#fef3c7', '#': '#a8a29e', '-': '#57534e' }, p > .82 ? 1 - (p - .82) / .18 : 1);
   }
  });
 },

 psychocut(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Psycho Cut', col: '#ec4899', dur: 1280, hitAt: .46, shake: 12 }, (D, p) => {
   const M = D.midOf(u), T = D.midOf(targets[0] || u);
   D.tintScreen('#4a044e', .3 * Math.sin(p * Math.PI));
   for (let i = 0; i < 2; i++) {
    const st = i * .12, q = D.clamp((p - st) / .42);
    if (q <= 0) continue;
    if (q < 1) {
     const bx = D.lerp(M.x, T.x, q), by = D.lerp(M.y, T.y, q) + (i ? 14 : -14) * D.z;
     D.line(bx - 22 * D.z, by - 36 * D.z, bx + 22 * D.z, by + 36 * D.z, '#be185d', D.u * 6, .75);
     D.line(bx - 22 * D.z, by - 36 * D.z, bx + 22 * D.z, by + 36 * D.z, '#f9a8d4', D.u * 2.8, 1);
     D.line(bx - 18 * D.z, by - 30 * D.z, bx + 18 * D.z, by + 30 * D.z, '#ffffff', D.u * 1.2, 1);
    } else {
     const h = D.clamp((p - st - .42) / .38), fade = 1 - h;
     if (h < 1) {
      D.ring(T.x, T.y, (16 + 86 * h) * D.z, (10 + 52 * h) * D.z, i ? '#c084fc' : '#f472b6', D.u * 2.4, fade);
     }
    }
   }
  });
 },

 ceaselessedge(ctx, u, targets) {
  const T0 = targets[0] || u, U0 = u.getBoundingClientRect(), R0 = T0.getBoundingClientRect();
  fxMoveAnim(ctx, u, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * .78}px ${(R0.top - U0.top) * .78}px`, scale: '1.2 .84', filter: 'drop-shadow(0 0 22px #7c3aed)', offset: .42 },
   { translate: '0 0', scale: '1', filter: 'none' }
  ], 1240, 0);
  return runPixelFX(ctx, { label: 'Ceaseless Edge', col: '#6366f1', dur: 1520, hitAt: .42, shake: 20, hitstop: 50 }, (D, p) => {
   const T = D.midOf(T0);
   D.tintScreen('#0f172a', .48 * Math.sin(p * Math.PI));
   if (p >= .24) {
    const h = D.clamp((p - .24) / .76), fade = 1 - h;
    D.flash(T.x, T.y, (34 + 104 * h) * D.z, '#6366f1', fade * .84);
    for (let i = 0; i < 3; i++) {
     D.crescent(T.x, T.y + (i - 1) * 16 * D.z, (38 + 30 * h) * D.z, -0.55 + i * .35, 2.0, i === 1 ? '#7c3aed' : '#312e81', '#e2e8f0', D.u * 5.2, fade);
    }
    D.starburst(T.x, T.y, 14 * D.z, (46 + 68 * h) * D.z, 10, '#e2e8f0', h * .7, fade * .82);
    for (let i = 0; i < 6; i++) {
     const a = (i / 6) * Math.PI * 2 + .6;
     D.stamp('thorn', T.x + Math.cos(a) * 92 * D.z * h, T.y + 22 * D.z + Math.sin(a) * 30 * D.z * h, 1.35, { '+': '#e2e8f0', '#': '#64748b', '-': '#1e1b4b' }, fade);
    }
   }
  });
 },

 lavaplume(ctx, u, targets) {
  return runPixelFX(ctx, { label: 'Lava Plume', col: '#ef4444', dur: 1580, hitAt: .46, shake: 20 }, (D, p) => {
   const M = D.midOf(u), env = Math.sin(p * Math.PI);
   D.tintScreen('#450a0a', .48 * env);
   D.disk(M.x, M.y + 12 * D.z, (28 + 260 * p) * D.z, '#dc2626', (1 - p) * .42);
   for (let r = 0; r < 3; r++) {
    const q = D.clamp((p - r * .12) / .7);
    if (q <= 0) continue;
    D.ring(M.x, M.y + 14 * D.z, (24 + (245 + r * 40) * q) * D.z, (12 + (110 + r * 20) * q) * D.z, r === 0 ? '#fef08a' : r === 1 ? '#f97316' : '#dc2626', D.u * 3.8, 1 - q);
   }
   targets.forEach((el) => {
    const T = D.midOf(el);
    if (p >= .32) {
     const h = D.clamp((p - .32) / .68), fade = 1 - h;
     D.rect(T.x - 16 * D.z, T.y - 98 * D.z * Math.sin(h * Math.PI), 32 * D.z, 118 * D.z * Math.sin(h * Math.PI), '#ea580c', fade * .75);
     D.stamp('flame', T.x, T.y - 18 * D.z * h, 1.85, { '+': '#fefce8', '#': '#f97316', '-': '#7f1d1d' }, fade);
    }
   });
  });
 }
};

async function playAssetMoveFX(ctx, userEl, hits, asset) {
 const F = make(ctx), cfg = asset.cfg || {}, box = ctx.scene.getBoundingClientRect(), z = box.width / 640;
 const mid = (el) => { const r = (el.querySelector && el.querySelector('.bx-sprite') || el).getBoundingClientRect(); return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top }; };
 const mode = cfg.target || 'target';
 const pts = mode === 'center' ? [{ x: box.width / 2, y: box.height / 2 }] : mode === 'user' ? [mid(userEl)] : hits.map(mid);
 const size = (Number(cfg.size) || 140) * z, dur = Number(cfg.dur) || 1100;
 pts.forEach((pt) => {
  const im = document.createElement('img');
  im.src = asset.url;
  im.style.cssText = `position:absolute;left:${pt.x - size / 2}px;top:${pt.y - size / 2}px;width:${size}px;height:${size}px;object-fit:contain;image-rendering:pixelated;pointer-events:none;opacity:${cfg.opacity == null ? 1 : cfg.opacity}`;
  F.layer.appendChild(im);
  if (im.animate) im.animate([{ opacity: 0, scale: '.7' }, { opacity: 1, scale: '1', offset: .18 }, { opacity: 1, scale: '1', offset: .82 }, { opacity: 0, scale: '1.1' }], { duration: dur * ctx.k(), fill: 'forwards' });
 });
 await F.wait(dur * (cfg.hitAt == null ? .5 : cfg.hitAt));
 if (ctx.onImpact) { ctx.onImpact(); ctx.onImpact = null; }
 await F.wait(dur * (1 - (cfg.hitAt == null ? .5 : cfg.hitAt)));
 F.layer.remove();
}

async function move(ctx, userEl, targetEls, type, cat) {
 const ck = customKey(ctx.name);
 const hits = targetEls && targetEls.length ? targetEls : [userEl];
 const PR = root.Sim && root.Sim.Props;
 if (PR && PR.loadFxMove && PR.fxMoveLoaded && ck) {
  const cached = PR.fxMoveLoaded(ck);
  const customAsset = cached !== undefined ? cached : (PR.fxMoveConfig && PR.fxMoveConfig(ck) ? await PR.loadFxMove(ck) : null);
  if (customAsset && customAsset.url) {
   await playAssetMoveFX(ctx, userEl, hits, customAsset);
   return;
  }
 }
 if (CUSTOM_MOVES[ck]) {
  const origImpact = ctx.onImpact;
  ctx.onImpact = () => {
   if (origImpact) origImpact();
   if (!/^(protect|maxguard|tailwind|trickroom|followme|helpinghand|ragepowder|spore|encore|auroraveil|calmmind|wideguard|nastyplot|spikyshield|lightscreen|reflect|detect|swordsdance|substitute|sleeppowder|perishsong|clangoroussoul|shellsmash|allyswitch|quash|afteryou|imprison|thunderwave|taunt|faketears|bulkup|irondefense|dragondance|roost|strengthsap|haze|lifedew|recover|bellydrum|skillswap|trick|quiverdance|curse|slackoff|toxic|coil)$/i.test(ck)) {
    hits.forEach((el) => fxHitSprite(ctx, el, '#fff', 400));
   }
  };
  await CUSTOM_MOVES[ck](ctx, userEl, hits);
  if (ctx.onImpact) { ctx.onImpact(); ctx.onImpact = null; }
  return;
 }
 const set = FX[String(type).toLowerCase()] || FX.normal; const ci = /^phys/i.test(cat) ? 0 : /^spec/i.test(cat) ? 1 : 2;
 const [motion, shape, c, c2] = set[ci].split(' ');
 ctx.type = type; ctx.motion = motion; const F = make(ctx); const { anim } = F; const box = ctx.scene.getBoundingClientRect(); const z = box.width / 640;
 const mid = (el) => { const r = (el.querySelector('.bx-sprite') || el).getBoundingClientRect(); return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top }; };
 const U = mid(userEl);
 const tag = document.createElement('b'); tag.textContent = (ctx.name || type).toUpperCase();
 tag.style.cssText = `position:absolute;left:50%;top:8%;translate:-50% 0;color:#fff;background:#0f172acc;border:2px solid ${c};box-shadow:0 0 14px ${c};border-radius:20px;padding:3px 16px;font-size:13px;letter-spacing:1px;white-space:nowrap;opacity:0`;
 F.layer.appendChild(tag);
 anim(tag, [{ opacity: 0, transform: 'translateY(-14px)' }, { opacity: 1, transform: 'none', offset: .15 }, { opacity: 1, offset: .85 }, { opacity: 0 }], 1200);
 const img = userEl.querySelector('.bx-sprite');
 if (ci === 0 && userEl !== hits[0] && img) {
  const T = mid(hits[0]);
  anim(img, [{ translate: '0 0', scale: '1' }, { translate: `${(T.x - U.x) * .55}px ${(T.y - U.y) * .55}px`, scale: '1.12 .9', offset: .4 }, { translate: '0 0', scale: '1' }], 560, 0, { fill: 'none' });
 } else if (img) {
  anim(img, [{ scale: '1', filter: 'none' }, { scale: '1.1 .92', filter: `drop-shadow(0 0 12px ${c}) brightness(1.2)`, offset: .45 }, { scale: '1', filter: 'none' }], 480, 0, { fill: 'none' });
 }
 await pixelShow(ctx, type, ci, motion, U, hits.map(mid), [c, c2], z, hits, anim);
 if (ctx.onImpact) { ctx.onImpact(); ctx.onImpact = null; }
 F.layer.remove();
}

async function protect(ctx, el) {
 const ck = customKey(ctx.name);
 if (/^(protect|spikyshield|detect|wideguard|maxguard)$/.test(ck) && CUSTOM_MOVES[ck]) return CUSTOM_MOVES[ck](ctx, el, [el]);
 if (ctx.scene) return customProtect(ctx, el, { dur: 920, noBanner: !ctx.name });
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

/** A berry pops up prominently with a glowing ring, hops to the sprite's mouth in three big bites, and bursts into sparkles + label. */
async function berry(ctx, el, name) {
 const sprites = root.BerrySprites || {}, key = customKey(name);
 const src = sprites[key] || sprites.oranberry;
 if (!el) return;
 const F = make(ctx), p = spot(ctx, el), z = p.z;
 const dir = p.own ? 1 : -1, size = 88 * z;
 // Berry sprite (with fallback orb if sprite missing) — created first so it sits cleanly on top
 const img = src ? document.createElement('img') : F.part('dot', '#a3e635', '#fef08a', p.x + dir * 40 * z, p.y - 6 * z, size * .7);
 if (src) {
  img.src = src; img.alt = ''; img.setAttribute('aria-hidden', 'true');
  img.style.cssText = `position:absolute;z-index:2;left:${p.x + dir * 40 * z - size / 2}px;top:${p.y - 6 * z - size / 2}px;width:${size}px;height:${size}px;image-rendering:pixelated;filter:drop-shadow(0 0 10px #fde047) drop-shadow(0 4px 4px #000b);opacity:0`;
  F.layer.appendChild(img);
 }
 // Glowing aura behind the berry so it stands out immediately
 const aura = F.part('dot', '#fde047', '#fef08a', p.x + dir * 40 * z, p.y - 6 * z, 96 * z);
 aura.style.background = 'radial-gradient(circle, rgba(254,240,138,.85) 0%, rgba(163,230,53,.45) 45%, transparent 72%)';
 aura.style.zIndex = '0';
 F.anim(aura, [
  { transform: 'scale(.2)', opacity: 0, offset: 0 },
  { transform: 'scale(1.15)', opacity: .95, offset: .22 },
  { transform: 'scale(.9)', opacity: .8, offset: .6 },
  { transform: 'scale(1.55)', opacity: 0, offset: 1 }
 ], 1050);
 // Expanding ring cue
 const ring = document.createElement('div');
 ring.style.cssText = `position:absolute;z-index:1;left:${p.x + dir * 40 * z - 44 * z}px;top:${p.y - 6 * z - 44 * z}px;width:${88 * z}px;height:${88 * z}px;border-radius:50%;border:${Math.max(2, 3 * z)}px solid #fef08a;box-shadow:0 0 12px #facc15;pointer-events:none;opacity:0`;
 F.layer.appendChild(ring);
 F.anim(ring, [
  { transform: 'scale(.35)', opacity: 0, offset: 0 },
  { transform: 'scale(.95)', opacity: 1, offset: .2 },
  { transform: 'scale(1.6)', opacity: 0, offset: .85 },
  { opacity: 0, offset: 1 }
 ], 900);
 const tr = (x, y, s, r, opacity, clipPath) => ({ transform: `translate(${dir * x * z}px,${y * z}px) rotate(${dir * r}deg) scale(${s})`, opacity, clipPath: clipPath || 'inset(0)' });
 const bite1 = 'polygon(0 0,100% 0,100% 35%,78% 35%,70% 46%,82% 58%,100% 60%,100% 100%,0 100%)';
 const bite2 = 'polygon(0 0,72% 0,62% 24%,72% 42%,57% 58%,72% 76%,60% 100%,0 100%)';
 F.anim(img, [
  { ...tr(0, 14, .35, -24, 0), offset: 0 },
  { ...tr(0, -18, 1.28, 14, 1), offset: .2 },
  { ...tr(0, -10, 1.12, 0, 1), offset: .36 },
  { ...tr(-14, -12, .98, -14, 1, bite1), offset: .52 },
  { ...tr(-22, -14, .82, 12, 1, bite1), offset: .64 },
  { ...tr(-28, -15, .64, -14, 1, bite2), offset: .76 },
  { ...tr(-34, -16, .36, 10, 1, bite2), offset: .87 },
  { ...tr(-38, -16, .08, 0, 0, bite2), offset: 1 }
 ], 1020);
 [.46, .7, .85].forEach((at, n) => {
  for (let j = 0; j < 6; j++) {
   const a = (j / 6) * Math.PI * 2 + n * .7, crumb = F.part('dot', j % 2 ? '#fde047' : '#a3e635', '#fff7c2',
    p.x + dir * (36 - n * 10) * z, p.y - (8 - n * 2) * z, (6 + j % 2 * 3) * z);
   F.anim(crumb, [F.at(0, 0, .5, 0, 0), F.at(0, 0, 1.15), F.at(Math.cos(a) * 32 * z, (Math.sin(a) * 24 + 12) * z, .2, 90, 0)], 340, at * 1020);
  }
 });
 // Floating label showing which berry was eaten
 if (name) {
  const txt = document.createElement('div');
  txt.textContent = name;
  txt.style.cssText = `position:absolute;left:${p.x}px;top:${p.y - 54 * z}px;transform:translate(-50%,0);font:800 ${Math.max(10, Math.round(11 * z))}px ui-monospace,Menlo,monospace;color:#fef9c3;background:rgba(20,30,18,.9);border:1px solid #a3e635;border-radius:999px;padding:2px 8px;white-space:nowrap;box-shadow:0 0 10px rgba(163,230,53,.45);pointer-events:none;opacity:0`;
  F.layer.appendChild(txt);
  F.anim(txt, [
   { transform: 'translate(-50%,8px) scale(.85)', opacity: 0, offset: 0 },
   { transform: 'translate(-50%,-4px) scale(1.05)', opacity: 1, offset: .2 },
   { transform: 'translate(-50%,-18px) scale(1)', opacity: 1, offset: .72 },
   { transform: 'translate(-50%,-30px) scale(.92)', opacity: 0, offset: 1 }
  ], 1050);
 }
 // Clear chewing squash & heal flash on the sprite
 const body = el.querySelector('.bx-sprite');
 if (body && body.animate) body.animate([
  { scale: '1', filter: 'none', offset: 0 },
  { scale: '1', filter: 'brightness(1.15)', offset: .32 },
  { scale: '1.08 .92', filter: 'brightness(1.25) drop-shadow(0 0 10px #a3e635)', offset: .48 },
  { scale: '1', filter: 'brightness(1.1)', offset: .58 },
  { scale: '1.08 .92', filter: 'brightness(1.25) drop-shadow(0 0 10px #fde047)', offset: .72 },
  { scale: '1', filter: 'none', offset: .84 },
  { scale: '1.04 .96', filter: 'none', offset: .92 },
  { scale: '1', filter: 'none', offset: 1 }
 ], { duration: 1020 * ctx.k(), easing: 'ease-in-out' });
 await F.wait(1100); F.layer.remove();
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
 const shadow = el.querySelector('.bx-shadow');
 const hideShadow = entering && shadow ? shadow.animate([{ opacity: 0, transform: 'translateX(-50%) scale(.2)' }, { opacity: 0, transform: 'translateX(-50%) scale(.2)' }], { duration: 1, fill: 'forwards' }) : null;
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
  if (hideShadow) hideShadow.cancel();
  if (shadow) shadow.animate([{ opacity: 0, transform: 'translateX(-50%) scale(.2)' }, { opacity: 1, transform: 'translateX(-50%) scale(1)' }], { duration: 420 * ctx.k(), easing: 'ease-out', fill: 'forwards' });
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
  if (shadow) F.anim(shadow, [{ opacity: 1, transform: 'translateX(-50%) scale(1)' }, { opacity: 0, transform: 'translateX(-50%) scale(.15)' }], 500);
  await img.animate([{ translate: '0 0', scale: '1', opacity: 1, filter: 'none' }, { scale: '1.08', filter: 'sepia(1) saturate(9) hue-rotate(-50deg) brightness(1.3)', offset: .3 }, { translate: `${sx - p.x}px ${sy - p.y}px`, scale: '.04', opacity: 0, filter: 'sepia(1) saturate(9) hue-rotate(-50deg)' }], { duration: 550 * ctx.k(), easing: 'ease-in', fill: 'forwards' }).finished;
  F.anim(ball, [F.at(sx - hx, sy - hy, 1.4), F.at(sx - hx, sy - hy, 1.2, -25), F.at(sx - hx, sy - hy, 1.2, 25), F.at(sx - hx, sy - hy, 1.1), F.at(0, 0, .7, -720)], 520);
  await F.wait(540);
 }
 F.layer.remove();
}

/** Helper: draw a distinct authentic Scarlet/Violet Tera Jewel crown on Canvas 2D for every Tera Type. */
function drawTeraCrown(g, cx, cy, r, tk, t) {
 if (!g || !g.beginPath) return;
 const [c1, c2] = TERA_PAL[tk] || TERA_PAL.normal;
 const pulse = 1 + Math.sin((t || 0) * 5) * 0.05;
 g.save();
 g.translate(cx, cy);
 g.scale(pulse, pulse);
 // Outer gemstone halo
 const hg = g.createRadialGradient(0, -r * 0.2, r * 0.1, 0, -r * 0.2, r * 1.65);
 hg.addColorStop(0, '#ffffffcc');
 hg.addColorStop(0.45, c1 + '99');
 hg.addColorStop(1, 'rgba(0,0,0,0)');
 g.fillStyle = hg;
 g.beginPath(); g.arc(0, -r * 0.2, r * 1.65, 0, Math.PI * 2); g.fill();
 // Shared crystalline tiara base
 const bg = g.createLinearGradient(-r, 0, r, 0);
 bg.addColorStop(0, c2); bg.addColorStop(0.5, '#ffffff'); bg.addColorStop(1, c2);
 g.fillStyle = bg; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1.2, r * 0.08);
 g.beginPath();
 g.moveTo(-r * 0.92, r * 0.22);
 g.lineTo(-r * 0.65, -r * 0.18);
 g.lineTo(0, -r * 0.05);
 g.lineTo(r * 0.65, -r * 0.18);
 g.lineTo(r * 0.92, r * 0.22);
 g.closePath(); g.fill(); g.stroke();
 // Type-specific centerpiece jewel motif
 g.fillStyle = c1; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1.2, r * 0.075);
 if (tk === 'fire') {
  g.beginPath(); g.moveTo(0, r * 0.12); g.bezierCurveTo(r * 0.72, -r * 0.22, r * 0.55, -r * 1.0, 0, -r * 1.52); g.bezierCurveTo(-r * 0.55, -r * 1.0, -r * 0.72, -r * 0.22, 0, r * 0.12); g.fill(); g.stroke();
  g.fillStyle = '#fef08a'; g.beginPath(); g.moveTo(0, r * 0.02); g.bezierCurveTo(r * 0.34, -r * 0.2, r * 0.26, -r * 0.65, 0, -r * 0.96); g.bezierCurveTo(-r * 0.26, -r * 0.65, -r * 0.34, -r * 0.2, 0, r * 0.02); g.fill();
 } else if (tk === 'water') {
  for (let s = -1; s <= 1; s++) {
   g.beginPath(); g.moveTo(0, r * 0.05); g.quadraticCurveTo(s * r * 0.55, -r * 1.15, s * r * 0.82, -r * 0.52); g.quadraticCurveTo(s * r * 0.42, -r * 0.68, 0, -r * 0.12); g.fill(); g.stroke();
  }
  g.beginPath(); g.moveTo(0, -r * 1.38); g.quadraticCurveTo(r * 0.34, -r * 0.7, 0, -r * 0.38); g.quadraticCurveTo(-r * 0.34, -r * 0.7, 0, -r * 1.38); g.fill(); g.stroke();
 } else if (tk === 'grass') {
  for (let i = 0; i < 5; i++) {
   const a = (i / 5) * Math.PI * 2 - Math.PI / 2;
   g.beginPath(); g.ellipse(Math.cos(a) * r * 0.36, -r * 0.76 + Math.sin(a) * r * 0.36, r * 0.28, r * 0.18, a, 0, Math.PI * 2); g.fill(); g.stroke();
  }
  g.fillStyle = '#fef08a'; g.beginPath(); g.arc(0, -r * 0.76, r * 0.2, 0, Math.PI * 2); g.fill();
 } else if (tk === 'electric') {
  g.fillStyle = '#fef08a'; g.beginPath(); g.arc(0, -r * 0.82, r * 0.5, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#94a3b8'; g.fillRect(-r * 0.22, -r * 0.36, r * 0.44, r * 0.28);
 } else if (tk === 'psychic') {
  g.fillStyle = '#fdf2f8'; g.beginPath(); g.moveTo(-r * 0.78, -r * 0.72); g.quadraticCurveTo(0, -r * 1.32, r * 0.78, -r * 0.72); g.quadraticCurveTo(0, -r * 0.12, -r * 0.78, -r * 0.72); g.fill(); g.stroke();
  g.fillStyle = '#be185d'; g.beginPath(); g.arc(0, -r * 0.72, r * 0.28, 0, Math.PI * 2); g.fill();
  g.fillStyle = '#1e1b4b'; g.beginPath(); g.arc(0, -r * 0.72, r * 0.12, 0, Math.PI * 2); g.fill();
 } else if (tk === 'fairy') {
  g.beginPath(); g.moveTo(0, -r * 0.18); g.bezierCurveTo(r * 0.92, -r * 0.62, r * 0.82, -r * 1.45, 0, -r * 0.92); g.bezierCurveTo(-r * 0.82, -r * 1.45, -r * 0.92, -r * 0.62, 0, -r * 0.18); g.fill(); g.stroke();
 } else if (tk === 'dragon') {
  g.beginPath(); g.moveTo(-r * 0.78, -r * 0.35); g.lineTo(-r * 1.05, -r * 1.25); g.lineTo(-r * 0.28, -r * 0.72); g.lineTo(0, -r * 1.42); g.lineTo(r * 0.28, -r * 0.72); g.lineTo(r * 1.05, -r * 1.25); g.lineTo(r * 0.78, -r * 0.35); g.closePath(); g.fill(); g.stroke();
 } else if (tk === 'dark') {
  g.fillStyle = '#18181b'; g.beginPath(); g.arc(0, -r * 0.76, r * 0.56, 0, Math.PI * 2); g.fill(); g.stroke();
  g.fillStyle = '#94a3b8'; g.beginPath(); g.arc(r * 0.18, -r * 0.82, r * 0.42, 0, Math.PI * 2); g.fill();
 } else if (tk === 'ghost') {
  g.beginPath(); g.moveTo(0, -r * 0.12); g.bezierCurveTo(r * 0.66, -r * 0.35, r * 0.58, -r * 1.12, 0, -r * 1.56); g.bezierCurveTo(-r * 0.58, -r * 1.12, -r * 0.66, -r * 0.35, 0, -r * 0.12); g.fill(); g.stroke();
  g.fillStyle = '#e0e7ff'; g.beginPath(); g.arc(-r * 0.18, -r * 0.68, r * 0.1, 0, Math.PI * 2); g.arc(r * 0.18, -r * 0.68, r * 0.1, 0, Math.PI * 2); g.fill();
 } else if (tk === 'ice') {
  for (let s = -1; s <= 1; s++) {
   const h = s === 0 ? -r * 1.48 : -r * 1.06;
   g.beginPath(); g.moveTo(s * r * 0.44 - r * 0.18, -r * 0.15); g.lineTo(s * r * 0.44, h); g.lineTo(s * r * 0.44 + r * 0.18, -r * 0.15); g.closePath(); g.fill(); g.stroke();
  }
 } else if (tk === 'rock') {
  [[-0.42, -0.78, 0.34], [0.42, -0.72, 0.3], [0, -1.02, 0.4]].forEach(([ox, oy, sr]) => {
   g.beginPath(); g.moveTo(ox * r, (oy - sr) * r); g.lineTo((ox + sr) * r, oy * r); g.lineTo(ox * r, (oy + sr) * r); g.lineTo((ox - sr) * r, oy * r); g.closePath(); g.fill(); g.stroke();
  });
 } else if (tk === 'ground') {
  g.beginPath(); g.moveTo(-r * 0.8, -r * 0.18); g.lineTo(-r * 0.48, -r * 0.96); g.lineTo(r * 0.48, -r * 0.96); g.lineTo(r * 0.8, -r * 0.18); g.closePath(); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(-r * 0.38, -r * 0.96); g.lineTo(0, -r * 1.38); g.lineTo(r * 0.38, -r * 0.96); g.closePath(); g.fill(); g.stroke();
 } else if (tk === 'flying') {
  [[-0.46, -0.92, 0.3], [0.46, -0.92, 0.3], [0, -1.16, 0.38]].forEach(([ox, oy, sr]) => {
   g.beginPath(); g.moveTo(0, -r * 0.12); g.lineTo(ox * r, (oy + sr) * r); g.stroke();
   g.beginPath(); g.arc(ox * r, oy * r, sr * r, 0, Math.PI * 2); g.fill(); g.stroke();
  });
 } else if (tk === 'bug') {
  g.beginPath(); g.ellipse(-r * 0.42, -r * 0.86, r * 0.44, r * 0.24, -0.45, 0, Math.PI * 2); g.fill(); g.stroke();
  g.beginPath(); g.ellipse(r * 0.42, -r * 0.86, r * 0.44, r * 0.24, 0.45, 0, Math.PI * 2); g.fill(); g.stroke();
  g.beginPath(); g.ellipse(0, -r * 0.78, r * 0.2, r * 0.44, 0, 0, Math.PI * 2); g.fill(); g.stroke();
 } else if (tk === 'steel') {
  // Twin battle-axe blade crest
  g.beginPath(); g.moveTo(-r * 0.16, -r * 0.12); g.lineTo(-r * 0.16, -r * 1.25); g.lineTo(r * 0.16, -r * 1.25); g.lineTo(r * 0.16, -r * 0.12); g.closePath(); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(-r * 0.16, -r * 0.55); g.quadraticCurveTo(-r * 0.96, -r * 0.88, -r * 0.16, -r * 1.18); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(r * 0.16, -r * 0.55); g.quadraticCurveTo(r * 0.96, -r * 0.88, r * 0.16, -r * 1.18); g.fill(); g.stroke();
 } else if (tk === 'fighting') {
  g.beginPath(); g.roundRect(-r * 0.48, -r * 1.16, r * 0.96, r * 0.78, r * 0.18); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(-r * 0.48, -r * 0.82); g.lineTo(r * 0.48, -r * 0.82); g.stroke();
 } else if (tk === 'stellar') {
  const hues = ['#f472b6', '#facc15', '#34d399', '#38bdf8', '#a78bfa', '#fb923c'];
  for (let i = 0; i < 6; i++) {
   const a = (i / 6) * Math.PI * 2 + (t || 0) * 1.4;
   g.fillStyle = hues[i];
   g.beginPath(); g.moveTo(0, -r * 0.78); g.lineTo(Math.cos(a) * r * 0.72, -r * 0.78 + Math.sin(a) * r * 0.72); g.lineTo(Math.cos(a + 0.35) * r * 0.4, -r * 0.78 + Math.sin(a + 0.35) * r * 0.4); g.closePath(); g.fill(); g.stroke();
  }
 } else {
  // Normal: radiant crystalline star crown
  g.beginPath();
  for (let i = 0; i < 8; i++) {
   const a = (i / 8) * Math.PI * 2 - Math.PI / 2;
   const rr = i % 2 === 0 ? r * 0.74 : r * 0.28;
   if (i === 0) g.moveTo(Math.cos(a) * rr, -r * 0.82 + Math.sin(a) * rr);
   else g.lineTo(Math.cos(a) * rr, -r * 0.82 + Math.sin(a) * rr);
  }
  g.closePath(); g.fill(); g.stroke();
 }
 g.restore();
}

/** Mega Evolution: multicolored Mega Stone flash, accelerating crystalline rings, silhouette transition, final light-ray explosion, and persistent .is-mega aura. */
async function mega(ctx, el, change) {
 let img = el.querySelector('.bx-sprite') || el;
 const F = make(ctx), p = spot(ctx, el), z = p.z;
 const hues = ['#38bdf8', '#22d3ee', '#ffffff', '#f472b6', '#a78bfa', '#facc15'];
 const dim = F.part('flat', '#000', '#000', 0, 0, 1);
 dim.style.cssText = 'position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,#0f172a,#020617);opacity:0';
 F.anim(dim, [{ opacity: 0 }, { opacity: .66, offset: .16 }, { opacity: .62, offset: .82 }, { opacity: 0 }], 2350);
 // Mega Stone initial multicolored flash
 const flashStone = F.part('dot', '#ffffff', '#38bdf8', p.x, p.y, 92 * z);
 flashStone.style.background = 'conic-gradient(#f472b6,#facc15,#34d399,#38bdf8,#a78bfa,#f472b6)';
 F.anim(flashStone, [F.at(0, 0, .1, 0, 0), F.at(0, 0, 1.3, 180, .95), F.at(0, 0, .4, 360, 0)], 680);
 // Gathering blue/cyan/white/rainbow crystalline particles
 for (let i = 0; i < 32; i++) {
  const a = (i / 32) * Math.PI * 4, c = hues[i % hues.length];
  F.anim(F.part(i % 2 ? 'shard' : 'dot', c, '#fff', p.x, p.y, (12 + (i % 3) * 5) * z), [
   F.at(Math.cos(a) * 145 * z, Math.sin(a) * 105 * z, .35, a * 57, 0),
   F.at(Math.cos(a + 2.2) * 68 * z, Math.sin(a + 2.2) * 48 * z, 1.25, a * 57 + 120, 1),
   F.at(0, 0, .25, a * 57 + 240, 0)
  ], 860, i * 16);
 }
 // 3 tilted luminous accelerating energy rings
 for (let r = 0; r < 3; r++) {
  const ring = document.createElement('div');
  const sz = (128 + r * 30) * z;
  ring.style.cssText = `position:absolute;left:${p.x - sz / 2}px;top:${p.y - sz * 0.28}px;width:${sz}px;height:${sz * 0.56}px;border-radius:50%;border:${Math.max(2, 3 * z)}px solid ${r === 1 ? '#ffffff' : hues[r]};box-shadow:0 0 18px ${hues[r]},inset 0 0 10px ${hues[r]};pointer-events:none;opacity:0`;
  F.layer.appendChild(ring);
  F.anim(ring, [
   { transform: `rotate(${(r - 1) * 32}deg) rotateX(45deg) scale(.35)`, opacity: 0 },
   { transform: `rotate(${(r - 1) * 32 + 180}deg) rotateX(55deg) scale(1.1)`, opacity: .95, offset: .5 },
   { transform: `rotate(${(r - 1) * 32 + 540}deg) rotateX(65deg) scale(1.5)`, opacity: 0 }
  ], 1300, r * 120);
 }
 // Pokemon becomes a glowing silhouette
 img.animate([{ filter: 'none' }, { filter: 'brightness(10) saturate(0) drop-shadow(0 0 22px #38bdf8)' }], { duration: 920 * ctx.k(), fill: 'forwards' });
 await F.wait(760);
 const orb = F.part('dot', '#38bdf8', '#fff', p.x, p.y, 134 * z);
 orb.style.background = 'conic-gradient(#38bdf8,#ffffff,#f472b6,#facc15,#34d399,#a78bfa,#38bdf8)';
 F.anim(orb, [F.at(0, 0, .15, 0, 0), F.at(0, 0, 1.05, 220, .95), F.at(0, 0, 2.2, 520, 0)], 920);
 await F.wait(560);
 img.getAnimations().forEach((a) => a.cancel());
 img = change() || img;
 el.classList.add('is-mega');
 // Final radial light-ray explosion & crystalline shards
 for (let i = 0; i < 18; i++) {
  const a = (i / 18) * Math.PI * 2;
  F.anim(F.part('shard', hues[i % hues.length], '#fff', p.x, p.y, 38 * z), [
   F.at(0, 0, .35, a * 57 + 90, 1),
   F.at(Math.cos(a) * 140 * z, Math.sin(a) * 102 * z, 1.25, a * 57 + 90, 0)
  ], 680, 60);
 }
 F.anim(ctx.scene, [0, -7, 7, -4, 4, 0].map((x) => ({ translate: x + 'px 0' })), 380, 60, { fill: 'none' });
 img.animate([
  { filter: 'brightness(8) drop-shadow(0 0 26px #e0f2fe)', scale: '.84' },
  { filter: 'brightness(1.65) drop-shadow(0 0 22px #38bdf8)', scale: '1.22', offset: .45 },
  { filter: 'none', scale: '1' }
 ], { duration: 820 * ctx.k() });
 await F.wait(980);
 F.layer.remove();
}

const TERA_PAL = {
 normal: ['#e2e8f0', '#94a3b8'], fire: ['#fb923c', '#dc2626'], water: ['#38bdf8', '#1d4ed8'],
 electric: ['#fde047', '#eab308'], grass: ['#4ade80', '#15803d'], ice: ['#67e8f9', '#0284c7'],
 fighting: ['#f87171', '#991b1b'], poison: ['#c084fc', '#6b21a8'], ground: ['#facc15', '#a16207'],
 flying: ['#a5b4fc', '#4f46e5'], psychic: ['#f472b6', '#be185d'], bug: ['#a3e635', '#4d7c0f'],
 rock: ['#fde68a', '#92400e'], ghost: ['#a78bfa', '#4c1d95'], dragon: ['#818cf8', '#4338ca'],
 dark: ['#a1a1aa', '#27272a'], steel: ['#cbd5e1', '#475569'], fairy: ['#f9a8d4', '#db2777'],
 stellar: ['#38bdf8', '#f472b6']
};

/** Terastallization: floor crystal light, sweeping gemstone coating, rainbow burst, distinct type-specific Tera Jewel crown, and persistent .is-tera aura. */
async function tera(ctx, el, typeName, change) {
 let img = el.querySelector('.bx-sprite') || el;
 const F = make(ctx), p = spot(ctx, el), z = p.z;
 const tk = customKey(typeName || 'Normal') || 'normal';
 const [c1, c2] = TERA_PAL[tk] || TERA_PAL.normal;
 const stellar = tk === 'stellar';
 const hues = ['#f472b6', '#facc15', '#34d399', '#38bdf8', '#a78bfa', '#fb923c'];
 // Canvas overlay for the sharp faceted Tera Jewel crown & prism rays
 const cv = document.createElement('canvas');
 cv.width = Math.max(1, ctx.scene.clientWidth || 700);
 cv.height = Math.max(1, ctx.scene.clientHeight || 394);
 cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none';
 F.layer.appendChild(cv);
 const cg = cv.getContext && cv.getContext('2d');
 const dim = F.part('flat', '#000', '#000', 0, 0, 1);
 dim.style.cssText = `position:absolute;inset:0;background:${stellar ? 'radial-gradient(circle at 50% 45%,#1e1b4b,#020617)' : '#050914'};opacity:0`;
 F.layer.insertBefore(dim, cv);
 F.anim(dim, [{ opacity: 0 }, { opacity: .64, offset: .18 }, { opacity: .58, offset: .82 }, { opacity: 0 }], 2200);
 // Rising crystal light from beneath the Pokemon
 for (let i = 0; i < 24; i++) {
  const a = (i / 24) * Math.PI * 2, c = stellar ? hues[i % hues.length] : (i % 2 ? c1 : c2);
  F.anim(F.part('shard', c, '#fff', p.x, p.y + 34 * z, 18 * z), [
   F.at(Math.cos(a) * 124 * z, Math.sin(a) * 32 * z, .35, a * 57, 0),
   F.at(Math.cos(a + 1.1) * 58 * z, -44 * z + Math.sin(a + 1.1) * 28 * z, 1.15, a * 57 + 90, 1),
   F.at(0, -48 * z, .25, a * 57 + 180, 0)
  ], 820, i * 16);
 }
 img.animate([{ filter: 'none' }, { filter: `brightness(6) contrast(1.4) drop-shadow(0 0 20px ${c1})` }], { duration: 780 * ctx.k(), fill: 'forwards' });
 await F.wait(640);
 // Rainbow crystal shell ring burst
 const shell = document.createElement('div');
 shell.style.cssText = `position:absolute;left:${p.x - 68 * z}px;top:${p.y - 68 * z}px;width:${136 * z}px;height:${136 * z}px;border-radius:50%;border:${Math.max(2, 4 * z)}px solid ${c1};background:${stellar ? 'conic-gradient(#f472b688,#facc1588,#34d39988,#38bdf888,#a78bfa88,#f472b688)' : `radial-gradient(circle, ${c1}bb, ${c2}66 60%, transparent)`};box-shadow:0 0 32px ${c1};pointer-events:none`;
 F.layer.insertBefore(shell, cv);
 F.anim(shell, [
  { transform: 'scale(.15) rotate(0deg)', opacity: 0 },
  { transform: 'scale(1.1) rotate(120deg)', opacity: 1, offset: .45 },
  { transform: 'scale(2.2) rotate(240deg)', opacity: 0 }
 ], 880);
 await F.wait(360);
 img.getAnimations().forEach((a) => a.cancel());
 if (typeof change === 'function') img = change() || img;
 // Type-specific elemental crystal burst
 for (let i = 0; i < 18; i++) {
  const a = (i / 18) * Math.PI * 2;
  const col = stellar ? hues[i % hues.length] : (i % 2 ? c1 : c2);
  const dist = (84 + (i % 3) * 28) * z;
  F.anim(F.part('shard', col, '#fff', p.x, p.y, (14 + (i % 3) * 6) * z), [
   F.at(0, 0, .35, a * 57, 1),
   F.at(Math.cos(a) * dist, Math.sin(a) * dist * .72, 1.15, a * 57 + 140, 0)
  ], 780, i * 16);
 }
 // Animate distinct Tera Jewel crown descending & locking above Pokemon's head
 if (cg) {
  const start = performance.now(), dur = 940 * ctx.k();
  const drawStep = () => {
   const q = Math.min(1, (performance.now() - start) / dur);
   cg.clearRect(0, 0, cv.width, cv.height);
   const crownY = p.y - (78 + (1 - Math.pow(1 - q, 3)) * 54) * z;
   cg.globalAlpha = Math.min(1, q * 2.4) * (q < 0.85 ? 1 : (1 - q) / 0.15);
   drawTeraCrown(cg, p.x, crownY, 26 * z, tk, q * 3);
   if (q < 1 && cv.isConnected) requestAnimationFrame(drawStep);
  };
  requestAnimationFrame(drawStep);
 }
 F.anim(ctx.scene, [0, -6, 6, -3, 3, 0].map((x) => ({ translate: x + 'px 0' })), 340, 0, { fill: 'none' });
 img.animate([
  { filter: `brightness(5) drop-shadow(0 0 24px ${c1})`, scale: '.88' },
  { filter: `brightness(1.7) drop-shadow(0 0 20px ${c1})`, scale: '1.18', offset: .45 },
  { filter: 'none', scale: '1' }
 ], { duration: 760 * ctx.k() });
 await F.wait(1020);
 F.layer.remove();
}

/** Dynamax / Gigantamax: concentrated red-magenta energy sphere, crimson waves, swirling volumetric clouds, lightning streaks, continuous scaling, optional G-Max swap, and persistent .is-dynamax aura. */
async function dynamax(ctx, el, change, isGmax) {
 let img = el.querySelector('.bx-sprite') || el;
 const F = make(ctx), p = spot(ctx, el), z = p.z;
 const dim = F.part('flat', '#000', '#000', 0, 0, 1);
 dim.style.cssText = 'position:absolute;inset:0;background:radial-gradient(circle at 50% 45%,#3b0a22,#09040b);opacity:0';
 F.anim(dim, [{ opacity: 0 }, { opacity: .72, offset: .2 }, { opacity: .58, offset: .8 }, { opacity: 0 }], 2050);
 // Concentrated red-magenta energy sphere forming around the Pokemon
 const sphere = document.createElement('div');
 sphere.style.cssText = `position:absolute;left:${p.x - 68 * z}px;top:${p.y - 68 * z}px;width:${136 * z}px;height:${136 * z}px;border-radius:50%;background:radial-gradient(circle, rgba(255,241,242,.95), rgba(244,63,94,.78) 48%, rgba(190,18,60,.45) 72%, transparent);box-shadow:0 0 36px #e11d48;pointer-events:none;opacity:0`;
 F.layer.appendChild(sphere);
 F.anim(sphere, [
  { transform: 'scale(.25)', opacity: 0 },
  { transform: 'scale(1.15)', opacity: .95, offset: .32 },
  { transform: 'scale(2.35)', opacity: 0 }
 ], 1250);
 // Rising crimson energy pillar
 const beam = document.createElement('div');
 beam.style.cssText = `position:absolute;left:${p.x - 56 * z}px;top:0;width:${112 * z}px;height:${p.y + 44 * z}px;background:linear-gradient(90deg,transparent,#e11d4899,#fb7185cc,#ffffffaa,#fb7185cc,#e11d4899,transparent);filter:blur(${2 * z}px);pointer-events:none;opacity:0`;
 F.layer.appendChild(beam);
 F.anim(beam, [
  { opacity: 0, transform: 'scaleX(.25)' },
  { opacity: .95, transform: 'scaleX(1.2)', offset: .28 },
  { opacity: .78, transform: 'scaleX(.9)', offset: .72 },
  { opacity: 0, transform: 'scaleX(1.9)' }
 ], 1320);
 // Expanding crimson energy rings
 for (let r = 0; r < 4; r++) {
  const ring = document.createElement('div');
  ring.style.cssText = `position:absolute;left:${p.x - 74 * z}px;top:${p.y - 26 * z}px;width:${148 * z}px;height:${52 * z}px;border-radius:50%;border:${Math.max(2, 4 * z)}px solid ${r % 2 ? '#fda4af' : '#f43f5e'};box-shadow:0 0 24px #e11d48;pointer-events:none;opacity:0`;
  F.layer.appendChild(ring);
  F.anim(ring, [
   { transform: 'scale(.3)', opacity: 0 },
   { transform: 'scale(1.2)', opacity: .95, offset: .35 },
   { transform: 'scale(2.55)', opacity: 0 }
  ], 900, r * 150);
 }
 // Swirling multi-layer volumetric Dynamax cloud vortex
 for (let i = 0; i < 24; i++) {
  const layer = i % 3;
  const a = (i / 24) * Math.PI * 2;
  const puff = document.createElement('div');
  const w = (40 + (i % 4) * 16 + layer * 8) * z;
  const h = w * (0.48 + (i % 2) * 0.14);
  const bg = layer === 0
   ? 'radial-gradient(ellipse at 50% 60%, rgba(136,19,55,.88) 0%, rgba(76,5,25,.65) 55%, transparent 82%)'
   : layer === 1
   ? 'radial-gradient(ellipse at 50% 45%, rgba(244,63,94,.78) 0%, rgba(190,18,60,.52) 56%, transparent 82%)'
   : 'radial-gradient(ellipse at 45% 38%, rgba(255,241,242,.92) 0%, rgba(253,164,175,.68) 48%, transparent 80%)';
  puff.style.cssText = `position:absolute;left:${p.x - w / 2}px;top:${p.y - (32 + layer * 16) * z - h / 2}px;width:${w}px;height:${h}px;border-radius:50%;background:${bg};filter:blur(${(layer === 2 ? 2.5 : 4) * z}px);pointer-events:none;opacity:0`;
  F.layer.appendChild(puff);
  F.anim(puff, [
   F.at(Math.cos(a) * 26 * z, Math.sin(a) * 8 * z + 10 * z, .55, 0, 0),
   F.at(Math.cos(a + 1.3) * (80 + layer * 18) * z, Math.sin(a + 1.3) * 24 * z - (28 + layer * 16) * z, 1.35, 0, .92),
   F.at(Math.cos(a + 2.6) * (115 + layer * 24) * z, Math.sin(a + 2.6) * 28 * z - (60 + layer * 18) * z, 1.05, 0, 0)
  ], 1340, i * 26);
 }
 // Subtle crimson lightning-like energy streaks
 for (let l = 0; l < 6; l++) {
  const a = (l / 6) * Math.PI * 2;
  F.anim(F.part('shard', l % 2 ? '#fda4af' : '#f43f5e', '#fff', p.x, p.y - 16 * z, 28 * z), [
   F.at(Math.cos(a) * 42 * z, Math.sin(a) * 28 * z, .4, a * 57, 0),
   F.at(Math.cos(a) * 112 * z, Math.sin(a) * 76 * z, 1.25, a * 57, 1),
   F.at(Math.cos(a) * 145 * z, Math.sin(a) * 98 * z, .3, a * 57, 0)
  ], 540, 260 + l * 45);
 }
 // Continuous scaling animation preserving exact silhouette (+ optional Gigantamax form swap)
 img.animate([
  { transform: 'scale(1)', transformOrigin: 'center bottom', filter: 'none' },
  { transform: 'scale(1.18)', transformOrigin: 'center bottom', filter: 'brightness(3.0) drop-shadow(0 0 24px #f43f5e)', offset: .28 },
  { transform: 'scale(2.26)', transformOrigin: 'center bottom', filter: 'brightness(2.0) drop-shadow(0 0 32px #e11d48)', offset: .68 },
  { transform: 'scale(2)', transformOrigin: 'center bottom', filter: 'drop-shadow(0 0 12px #f43f5e) drop-shadow(0 0 24px #be123c)' }
 ], { duration: 1320 * ctx.k() });
 F.anim(ctx.scene, [0, -8, 8, -6, 6, -3, 3, 0].map((x) => ({ translate: x + 'px 0' })), 540, 180, { fill: 'none' });
 if (typeof change === 'function') {
  await F.wait(460);
  img = change() || img;
  if (isGmax) el.classList.add('is-gmax');
  await F.wait(960);
 } else {
  await F.wait(1420);
 }
 F.layer.remove();
}

/** Result screen. kind: 'win' (confetti, fireworks, your team hops), 'loss' (cold rain, your team slumps, no celebration) or 'tie'. */
function ending(scene, kind, own) {
 const layer = document.createElement('div'); layer.style.cssText = 'position:absolute;inset:0;z-index:4;pointer-events:none;overflow:hidden;container-type:size'; scene.appendChild(layer);
 const add = (css) => { const e = document.createElement('i'); e.style.cssText = 'position:absolute;opacity:0;' + css; layer.appendChild(e); return e; };
 const loop = (e, frames, duration, delay) => e.animate(frames, { duration, delay: delay || 0, iterations: Infinity, fill: 'backwards' });
 const R = Math.random;
 const shade = add('inset:0');
 shade.style.background = kind === 'win' ? 'radial-gradient(circle at 50% 30%,#fde04788,transparent 62%)' : kind === 'loss' ? 'linear-gradient(#020617e6,#0f172acc 45%,#450a0ae0)' : 'linear-gradient(#64748b55,#33415555)';
 shade.animate([{ opacity: 0 }, { opacity: 1 }], { duration: kind === 'loss' ? 1400 : 700, fill: 'forwards' });
 if (kind === 'win') {
  const c = ['#f43f5e', '#facc15', '#22c55e', '#38bdf8', '#a855f7'];
  for (let i = 0; i < 70; i++) loop(add(`left:${R() * 100}%;top:-4%;width:7px;height:12px;background:${c[i % 5]}`), [{ translate: '0 0', rotate: '0deg', opacity: 1 }, { translate: `${rnd(60)}px 110cqh`, rotate: `${rnd(900)}deg`, opacity: 1 }], 2200 + R() * 1600, R() * 1800);
  for (let b = 0; b < 4; b++) for (let i = 0; i < 14; i++) { const a = i / 14 * Math.PI * 2; loop(add(`left:${15 + b * 23}%;top:${18 + (b % 2) * 16}%;width:6px;height:6px;border-radius:50%;background:${c[b]};box-shadow:0 0 8px ${c[b]}`), [{ translate: '0 0', opacity: 0 }, { translate: '0 0', opacity: 1, offset: .05 }, { translate: `${Math.cos(a) * 60}px ${Math.sin(a) * 60}px`, opacity: 0, offset: .6 }, { opacity: 0 }], 1800, b * 450); }
  for (let i = 0; i < 5; i++) loop(add(`left:${12 + i * 18}%;bottom:0;width:18%;height:70%;background:linear-gradient(transparent,#fde04755);clip-path:polygon(40% 100%,60% 100%,80% 0,20% 0)`), [{ opacity: 0 }, { opacity: .85, offset: .4 }, { opacity: .2 }], 1600, i * 180);
 } else if (kind === 'loss') {
  for (let i = 0; i < 90; i++) loop(add(`left:${R() * 110}%;top:-8%;width:2px;height:${14 + (i % 5) * 4}px;rotate:18deg;background:linear-gradient(transparent,#64748b)`), [{ translate: '0 0', opacity: .55 }, { translate: '-70px 120cqh', opacity: .25 }], 900 + R() * 700, R() * 1200);
  for (let i = 0; i < 18; i++) loop(add(`left:${R() * 100}%;top:${R() * 80}%;width:3px;height:3px;border-radius:50%;background:#94a3b8`), [{ translate: '0 0', opacity: 0 }, { opacity: .5 }, { translate: `${rnd(20)}px 40px`, opacity: 0 }], 3200, R() * 2000);
  shade.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(.72)', offset: .08 }, { filter: 'brightness(1)' }], { duration: 420, easing: 'ease-out' });
 } else {
  for (let i = 0; i < 24; i++) loop(add(`left:${R() * 100}%;top:${20 + R() * 70}%;width:8px;height:8px;border-radius:50%;background:#e2e8f0;box-shadow:0 0 10px #fff`), [{ translate: '0 0', opacity: 0 }, { opacity: .8 }, { translate: `${rnd(30)}px -50px`, opacity: 0 }], 2600, R() * 2000);
 }
 scene.querySelectorAll('.bx-mon:not(.ko)').forEach((m, i) => {
  const img = m.querySelector('.bx-sprite'); if (!img || kind === 'tie') return;
  const mine = m.classList.contains('own');
  if (kind === 'win' && mine) loop(img, [{ translate: '0 0' }, { translate: '0 -22px', offset: .25 }, { translate: '0 0', offset: .5 }, { translate: '0 0' }], 1100, i * 180);
  else if (kind === 'win') img.animate([{ translate: '0 0', filter: 'none' }, { translate: '0 10px', filter: 'grayscale(.85) brightness(.6)' }], { duration: 900, fill: 'forwards' });
  else if (mine) img.animate([{ translate: '0 0', filter: 'none' }, { translate: '0 16px', filter: 'grayscale(1) brightness(.45)' }], { duration: 1100, easing: 'ease-in', fill: 'forwards' });
 });
 const end = scene.querySelector('.bx-end'); if (!end) return;
 end.style.zIndex = 20; const title = end.querySelector('h2'); if (!title) return;
 if (kind === 'win') { title.style.color = '#fef9c3'; title.style.textShadow = '0 0 18px #facc15'; title.animate([{ scale: '0', rotate: '-8deg' }, { scale: '1.2', rotate: '3deg', offset: .7 }, { scale: '1', rotate: '0deg' }], { duration: 700, easing: 'ease-out' }); }
 else if (kind === 'loss') { title.style.color = '#fecdd3'; title.style.textShadow = '0 8px 18px #7f1d1d'; title.animate([{ translate: '0 -36px', opacity: 0 }, { translate: '0 4px', opacity: 1, offset: .8 }, { translate: '0 0', opacity: 1 }], { duration: 900, easing: 'cubic-bezier(.2,.7,.2,1)' }); }
 else title.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 1000 });
}

async function multiHitStrike(ctx, userEl, targetEl, type, cat, hitNum, totalHits) {
 if (!ctx || !ctx.scene || !targetEl) return;
 const set = FX[String(type).toLowerCase()] || FX.normal;
 const ci = /^phys/i.test(cat) ? 0 : /^spec/i.test(cat) ? 1 : 2;
 const [, , c, c2] = set[ci].split(' ');
 const scalePow = 0.88 + Math.min(4, Math.max(0, (hitNum || 2) - 1)) * 0.14;
 const angBase = ((hitNum || 2) * 1.17) % (Math.PI * 2);
 // Snappy attacker follow-up lunge
 if (userEl && userEl !== targetEl && userEl.getBoundingClientRect) {
  const U0 = userEl.getBoundingClientRect(), R0 = targetEl.getBoundingClientRect();
  fxMoveAnim(ctx, userEl, [
   { translate: '0 0' },
   { translate: `${(R0.left - U0.left) * 0.36}px ${(R0.top - U0.top) * 0.36}px`, scale: '1.1 .92', offset: .35 },
   { translate: '0 0', scale: '1' }
  ], 240, 0);
 }
 // Floating hit counter badge above target (e.g. HIT 2!, HIT 3!)
 const F = make(ctx);
 const b = ctx.scene.getBoundingClientRect();
 const r = (targetEl.querySelector && targetEl.querySelector('.bx-sprite') || targetEl).getBoundingClientRect();
 const z = b.width / 640;
 const tx = r.left + r.width / 2 - b.left, ty = r.top + r.height / 2 - b.top;
 const badge = document.createElement('b');
 badge.textContent = `HIT ${hitNum}!`;
 badge.style.cssText = `position:absolute;left:${tx + ((hitNum % 2 ? -1 : 1) * 18 * z)}px;top:${ty - (38 + Math.min(20, hitNum * 4)) * z}px;translate:-50% 0;color:#fff;background:${c};border:2px solid #fff;box-shadow:0 0 12px ${c};border-radius:10px;padding:1px 8px;font-size:${Math.round(11 + Math.min(4, hitNum))}px;font-weight:900;letter-spacing:.8px;white-space:nowrap;pointer-events:none;z-index:12`;
 F.layer.appendChild(badge);
 F.anim(badge, [{ opacity: 0, scale: '.5', translate: '0 8px' }, { opacity: 1, scale: '1.18', translate: '0 -4px', offset: .28 }, { opacity: 1, scale: '1', translate: '0 -8px', offset: .72 }, { opacity: 0, scale: '.9', translate: '0 -18px' }], 420);
 const elemStamp = { fire: 'flame', water: 'fin', grass: 'leaf', ice: 'flake', electric: 'bolt', fighting: 'fist', rock: 'rock', ground: 'rock', ghost: 'spirit', fairy: 'star4', bug: 'bug', poison: 'skull', flying: 'feather' }[String(type).toLowerCase()] || 'star4';
 await runPixelFX(ctx, { label: '', col: c, dur: 290, hitAt: .18, shake: Math.round(7 * scalePow), hitstop: 18 }, (D, p) => {
  const T = D.midOf(targetEl), fade = 1 - p;
  D.flash(T.x, T.y, (28 + 64 * p) * D.z * scalePow, c, fade * .85);
  D.starburst(T.x, T.y, 8 * D.z * scalePow, (34 + 42 * p) * D.z * scalePow, 8, c2 || '#fef08a', angBase + p * .6, fade * .85);
  D.crescent(T.x, T.y, (26 + 32 * p) * D.z * scalePow, angBase, 1.5, c, '#ffffff', D.u * 3.6, fade);
  D.speedlines(T.x, T.y, 12, '#ffffff', 16 * D.z, (46 + 68 * p) * D.z * scalePow, D.u * 1.1, fade * .72, angBase);
  D.ring(T.x, T.y, (16 + 76 * p) * D.z * scalePow, (11 + 52 * p) * D.z * scalePow, c2 || '#fff', D.u * 2.2, fade);
  for (let i = 0; i < 4; i++) {
   const a = angBase + (i / 4) * Math.PI * 2;
   D.stamp(elemStamp, T.x + Math.cos(a) * (18 + 44 * p) * D.z * scalePow, T.y + Math.sin(a) * (14 + 32 * p) * D.z * scalePow, 0.95 * scalePow, { '+': '#fff', '#': c, '-': c2 || c }, fade);
  }
 });
 fxHitSprite(ctx, targetEl, c, 240);
 setTimeout(() => F.layer.remove(), 460 * ctx.k());
}

root.MoveFX = { FX, PX_SPRITES, CUSTOM_MOVES, move, protect, stat, faint, swap, ending, mega, tera, dynamax, hit, crit, miss, ailment, berry, multiHitStrike, AIL };
})(typeof window !== 'undefined' ? window : globalThis);
