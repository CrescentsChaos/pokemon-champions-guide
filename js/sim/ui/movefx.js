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

function make(ctx) {
 const { scene, k } = ctx;
 const layer = document.createElement('div'); layer.style.cssText = 'position:absolute;inset:0;z-index:4;pointer-events:none;overflow:hidden'; scene.appendChild(layer);
 const wait = (ms) => new Promise((r) => setTimeout(r, ms * ctx.k()));
 const anim = (el, frames, dur, delay, o) => el.animate(frames, Object.assign({ duration: dur * k(), delay: (delay || 0) * k(), fill: 'both', easing: 'ease-out' }, o));
 function part(shape, c, c2, x, y, size) {
  const e = document.createElement('i'); const s = e.style; s.cssText = `position:absolute;left:${x - size / 2}px;top:${y - size / 2}px;width:${size}px;height:${size}px;opacity:0`;
  if (shape === 'ring') s.cssText += `;border:3px solid ${c};border-radius:50%;box-shadow:0 0 10px ${c2}`;
  else if (shape === 'bubble') s.cssText += `;border:2px solid ${c2};border-radius:50%;background:${c}66`;
  else if (shape === 'face') { e.textContent = '\u2E1A\u25E1\u2E1A'; s.cssText += `;color:${c};font:700 ${size * .5}px serif;white-space:nowrap;text-shadow:0 0 8px ${c2}`; }
  else { s.background = `radial-gradient(circle,${c2},${c})`; if (CLIP[shape]) s.clipPath = CLIP[shape]; else s.borderRadius = shape === 'blob' ? '50% 45% 55% 40%' : '50%'; if (shape === 'puff') s.filter = 'blur(4px)'; else s.filter = `drop-shadow(0 0 4px ${c})`; }
  layer.appendChild(e); return e;
 }
 const at = (dx, dy, sc, rot, op) => ({ transform: `translate(${dx}px,${dy}px) rotate(${rot || 0}deg) scale(${sc == null ? 1 : sc})`, opacity: op == null ? 1 : op });
 return { layer, wait, anim, part, at };
}

async function move(ctx, userEl, targetEls, type, cat) {
 const set = FX[String(type).toLowerCase()] || FX.normal; const ci = /^phys/i.test(cat) ? 0 : /^spec/i.test(cat) ? 1 : 2;
 const [motion, shape, c, c2] = set[ci].split(' ');
 const F = make(ctx); const { part, anim, at } = F; const box = ctx.scene.getBoundingClientRect(); const z = box.width / 640;
 const mid = (el) => { const r = (el.querySelector('.bx-sprite') || el).getBoundingClientRect(); return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top }; };
 const U = mid(userEl);
 const hits = ci === 2 ? [userEl] : targetEls;
 if (ci === 0 && userEl !== targetEls[0]) { const T = mid(targetEls[0]); const img = userEl.querySelector('.bx-sprite');
  if (img) anim(img, [{ translate: '0 0' }, { translate: `${(T.x - U.x) * .65}px ${(T.y - U.y) * .65}px`, offset: .5 }, { translate: '0 0' }], 520, 0, { fill: 'none' });
  if (motion === 'dash') for (let i = 0; i < 8; i++) anim(part(shape, c, c2, U.x, U.y, 24 * z), [at(0, 0, .4), at((T.x - U.x) * .8, (T.y - U.y) * .8, 1, rnd(60), 0)], 300, i * 30);
  await F.wait(220); }
 if (motion === 'blackout') { const d = part('flat', '#000', '#000', 0, 0, 1); d.style.cssText = 'position:absolute;inset:0;background:#000'; anim(d, [{ opacity: 0 }, { opacity: .92, offset: .3 }, { opacity: 0 }], 600); await F.wait(200); }
 hits.forEach((el) => {
  const T = mid(el); const dx = T.x - U.x, dy = T.y - U.y; const ang = Math.atan2(dy, dx) * 180 / Math.PI;
  const P = (x, y, s) => part(shape, Math.random() < .5 ? c : c2, c2, x, y, s * z);
  const many = (n, fn) => { for (let i = 0; i < n; i++) fn(i, i / n * Math.PI * 2); };
  const R = 55 * z;
  switch (motion) {
   case 'dash': case 'blackout': case 'crash': case 'flurry': case 'shove':
    if (motion === 'flurry') many(7, (i) => { const x = T.x + rnd(32 * z), y = T.y + rnd(32 * z); anim(P(x, y, 42), [at(0, 0, .2), at(0, 0, 1.2, rnd(40)), at(0, 0, 1.5, 0, 0)], 220, i * 75); anim(part('ring', c2, c, x, y, 30 * z), [at(0, 0, .3), at(0, 0, 2, 0, 0)], 260, i * 75); });
    else if (motion === 'shove') many(4, (i) => anim(P(T.x, T.y, 50), [at(-dx * .12, -dy * .12, .4), at(dx * .1, dy * .1, 2.2, 0, 0)], 500, i * 90));
    else { if (motion === 'blackout') many(2, (i) => anim(P(T.x, T.y + (i ? 14 : -14) * z, 100), [at(-30, 0, .3, i ? -30 : 30), at(10, 0, 1.3, i ? -30 : 30), at(30, 0, 1, 0, 0)], 350, i * 60));
     else { anim(part('star', c, '#fff', T.x, T.y, 80 * z), [at(0, 0, .2), at(0, 0, 1.2, 25), at(0, 0, 1.4, 45, 0)], 380);
      many(14, (i, a) => anim(P(T.x, T.y, 18), [at(0, 0), at(Math.cos(a) * R, Math.sin(a) * R + (motion === 'crash' ? 25 : 0), .5, rnd(180), 0)], 480, i * 8)); } }
    break;
   case 'slash': many(3, (i) => { const r = i % 2 ? 45 : -45; const s = P(T.x + (i - 1) * 18 * z, T.y, 130); anim(s, [at(-25, r > 0 ? -25 : 25, .1, r), at(0, 0, 1.2, r), at(20, r > 0 ? 20 : -20, 1, r, 0)], 320, i * 130); });
    anim(part('ring', c, c2, T.x, T.y, 50 * z), [at(0, 0, .2), at(0, 0, 2.4, 0, 0)], 450, 280); break;
   case 'slam': many(9, (i) => anim(P(T.x + rnd(40 * z), T.y, 34), [at(0, -160 * z, 1, 0, 0), at(0, 10 * z, 1.2, rnd(90)), at(rnd(20), 25 * z, .8, rnd(120), 0)], 500, i * 45, { easing: 'ease-in' }));
    many(6, (i) => anim(part('puff', '#cde', '#fff', T.x + rnd(40 * z), T.y + 25 * z, 30 * z), [at(0, 0, .3, 0, .7), at(rnd(30), -8, 1.8, 0, 0)], 600, 300 + i * 40)); break;
   case 'erupt': many(5, (i) => anim(part('slash', '#2a1608', '#5a3418', T.x + rnd(30 * z), T.y + 30 * z, 60 * z), [at(0, 0, 0, rnd(20)), at(0, 0, 1.3, rnd(20)), at(0, 0, 1.3, 0, 0)], 800, i * 30));
    many(14, (i) => anim(P(T.x + rnd(30 * z), T.y + 30 * z, 24), [at(0, 0, .4), at(rnd(30), -rnd(40) - 60 * z, 1.2, rnd(180)), at(rnd(50), 10, .8, rnd(200), 0)], 650, 120 + i * 20)); break;
   case 'stream': case 'jet': case 'volley': case 'tornado': case 'swirlin':
    many(motion === 'volley' ? 9 : 26, (i) => { const n = 26, w = motion === 'jet' || motion === 'swirlin' ? 18 * z : motion === 'tornado' ? 34 * z : 0; const f = [];
     for (let s = 0; s <= 6; s++) { const q = s / 6, a = q * 9 + i * .9; f.push(at(dx * q + Math.cos(a) * w * (motion === 'swirlin' ? 2 * (1 - q) : 1), dy * q + Math.sin(a) * w + (w ? 0 : rnd(10 * z)), .6 + q * .6, motion === 'volley' ? q * 720 : q * 200, s === 6 ? 0 : 1)); }
     anim(P(U.x, U.y, motion === 'volley' ? 30 : motion === 'tornado' ? 34 : 18), f, 450, i * (motion === 'volley' ? 55 : 18), { easing: 'linear' }); }); break;
   case 'beam': { const len = Math.hypot(dx, dy); const b = part('flat', c, c2, U.x, U.y, 2); b.style.cssText = `position:absolute;left:${U.x}px;top:${U.y - 11 * z}px;width:${len}px;height:${22 * z}px;transform-origin:0 50%;border-radius:20px;background:linear-gradient(${c},#fff,${c});box-shadow:0 0 18px ${c2};opacity:0`;
    anim(b, [{ transform: `rotate(${ang}deg) scale(0,.3)`, opacity: 1 }, { transform: `rotate(${ang}deg) scale(1,1)`, opacity: 1, offset: .3 }, { transform: `rotate(${ang}deg) scale(1,1.3)`, opacity: 1, offset: .7 }, { transform: `rotate(${ang}deg) scale(1,0)`, opacity: 0 }], 750);
    many(16, (i) => { const q = i / 16; anim(P(U.x + dx * q, U.y + dy * q, 18), [at(0, 0, .3), at(rnd(20), rnd(24), 1, rnd(180)), at(rnd(30), rnd(30), .2, 0, 0)], 450, 120 + i * 20); }); break; }
   case 'orb': { const o = P(U.x, U.y, 56); anim(o, [at(0, 0, .1), at(0, 0, 1.1, 0), at(dx, dy, 1, 360), at(dx, dy, 2.2, 360, 0)], 750, 0, { easing: 'ease-in' }); break; }
   case 'wave': many(12, (i) => { const o = (i % 4 - 1.5) * 22 * z; anim(P(U.x, U.y, 38), [at(0, o, .4), at(dx / 2 - dy * .05, dy / 2 + o - 35 * z, 1.2), at(dx, dy + o, 1.5, 0, 0)], 600, Math.floor(i / 4) * 140); });
    if (type === 'Psychic') anim(ctx.scene, [{ filter: 'none' }, { filter: 'hue-rotate(40deg) blur(1.5px)' }, { filter: 'none' }], 700, 0, { fill: 'none' }); break;
   case 'sky': many(5, (i) => { const x = T.x + rnd(30 * z), s = P(x, T.y - 70 * z, 150); anim(s, [at(0, 0, 1, rnd(12), 0), at(0, 0, 1, rnd(12)), at(0, 0, 1, rnd(12), 0)], 200, i * 110); }); break;
   case 'radiate': many(shape === 'shard' ? 16 : 5, (i, a) => shape === 'shard' ? anim(P(T.x, T.y, 36), [at(0, 0, .3, a * 57 + 90), at(Math.cos(a) * R * 1.6, Math.sin(a) * R * 1.6, 1.3, a * 57 + 90, 0)], 550, (i % 2) * 120) : anim(P(T.x, T.y, 46), [at(0, 0, .2), at(0, 0, 1.5, 30), at(0, 0, 2.6, 60, 0)], 800, i * 140)); break;
   case 'rise': case 'fall': { const d = motion === 'rise' ? -1 : 1; many(18, (i) => anim(P(T.x + rnd(45 * z), T.y - d * 40 * z + rnd(12), 16), [at(0, 0, .3, 0, 0), at(rnd(14), d * 35 * z, 1), at(rnd(20), d * 75 * z, .7, rnd(90), 0)], 750, i * 35)); break; }
   case 'swirl': case 'orbit': many(motion === 'orbit' ? 9 : 20, (i, a) => { const f = []; for (let s = 0; s <= 10; s++) { const q = s / 10, t = a + q * 7; f.push(at(Math.cos(t) * R, Math.sin(t) * R * .35 + (motion === 'swirl' ? (35 - q * 80) * z : (i % 3 - 1) * 6), 1, t * 57, s && s < 10 ? 1 : 0)); }
     anim(P(T.x, T.y, shape === 'ribbon' ? 46 : shape === 'puff' ? 32 : 20), f, 900, motion === 'swirl' ? i * 20 : 0, { easing: 'linear' }); }); break;
   case 'converge': many(12, (i, a) => anim(P(T.x, T.y, 40), [at(Math.cos(a) * R * 2, Math.sin(a) * R * 1.4, 1.4, 0, 0), at(Math.cos(a + 1) * R, Math.sin(a + 1) * R * .7, 1), at(0, 0, .2, 0, 0)], 850, i * 25)); break;
   case 'pop': many(shape === 'face' ? 6 : 14, (i) => anim(P(T.x + rnd(50 * z), T.y + rnd(40 * z), shape === 'face' ? 40 : 22), [at(0, 0, .5, 0, 0), at(0, -6, 1.1, rnd(30)), at(0, -12, .8, 0, 0)], shape === 'face' ? 520 : 200, i * (shape === 'face' ? 110 : 60))); break;
   case 'flare': many(14, (i) => { const s = P(T.x + rnd(36 * z), T.y + 30 * z, 44); anim(s, [at(0, 10, .2, 0, 0), at(0, -25 * z, 1.3), at(0, -70 * z, .4, 0, 0)], 500, i * 35); }); break;
   case 'frost': { const g = part('hex', c, c2, T.x, T.y, 120 * z); anim(g, [at(0, 0, .6, 0, 0), at(0, 0, 1, 0, .75), at(0, 0, 1, 0, .75), at(0, 0, 1.4, 8, 0)], 1000); many(10, (i, a) => anim(P(T.x, T.y, 28), [at(0, 0, .2, 0, 0), at(Math.cos(a) * R * 1.3, Math.sin(a) * R * 1.3, 1, a * 57 + 90, 0)], 400, 700)); break; }
   case 'glint': { const g = part('flat', c, c2, T.x, T.y, 1); g.style.cssText = `position:absolute;left:${T.x - 10 * z}px;top:${T.y - 75 * z}px;width:${20 * z}px;height:${150 * z}px;background:linear-gradient(90deg,transparent,#fff,transparent);opacity:0`; anim(g, [at(-70 * z, 0, 1, 35, 0), at(0, 0, 1, 35), at(70 * z, 0, 1, 35, 0)], 600, 0, { iterations: 2 }); anim(part('spark', c2, c, T.x + 25 * z, T.y - 25 * z, 34 * z), [at(0, 0, 0), at(0, 0, 1.4, 90), at(0, 0, 0, 180, 0)], 500, 500); break; }
  }
 });
 await F.wait(ci === 2 ? 1100 : 750);
 if (ci < 2) targetEls.forEach((el) => anim(el, [{ translate: '0' }, { translate: '-7px' }, { translate: '7px' }, { translate: '-4px' }, { translate: '0' }], 260, 0, { fill: 'none' }));
 await F.wait(280); F.layer.remove();
}

async function protect(ctx, el) {
 const F = make(ctx); const b = ctx.scene.getBoundingClientRect(), r = (el.querySelector('.bx-sprite') || el).getBoundingClientRect(); const x = r.left + r.width / 2 - b.left, y = r.top + r.height / 2 - b.top, s = b.width / 640 * 120;
 const d = F.part('ring', '#7ee8ff', '#38bdf8', x, y, s); d.style.background = 'radial-gradient(circle,#ffffff22 40%,#38bdf899)';
 F.anim(d, [F.at(0, 0, .2, 0, 0), F.at(0, 0, 1.15), F.at(0, 0, 1), F.at(0, 0, 1.08), F.at(0, 0, 1.3, 0, 0)], 900);
 F.anim(F.part('hex', '#e0faff', '#7dd3fc', x, y, s * .9), [F.at(0, 0, .3, 0, 0), F.at(0, 0, 1, 30, .9), F.at(0, 0, 1.2, 60, 0)], 900);
 await F.wait(900); F.layer.remove();
}

async function faint(ctx, el) {
 const img = el.querySelector('.bx-sprite') || el;
 img.animate([{ filter: 'brightness(1)' }, { filter: 'brightness(4)' }, { filter: 'brightness(1)' }], { duration: 160 * ctx.k(), iterations: 3 });
 await new Promise((r) => setTimeout(r, 480 * ctx.k()));
 await img.animate([{ translate: '0 0', scale: '1', opacity: 1 }, { translate: '0 45px', scale: '1 .15', opacity: 0, filter: 'grayscale(1)' }], { duration: 650 * ctx.k(), easing: 'ease-in', fill: 'forwards' }).finished;
}

/** out: shrink into red light. in: burst out of white light. */
async function swap(ctx, el, entering) {
 const img = el.querySelector('.bx-sprite') || el;
 const frames = [{ scale: '1', opacity: 1, filter: 'none' }, { scale: '.05', opacity: 0, translate: '0 25px', filter: entering ? 'brightness(6)' : 'brightness(2) sepia(1) saturate(8) hue-rotate(-40deg)' }];
 await img.animate(entering ? frames.reverse() : frames, { duration: 480 * ctx.k(), easing: 'ease-in-out', fill: entering ? 'none' : 'forwards' }).finished;
}

root.MoveFX = { FX, move, protect, faint, swap };
})(typeof window !== 'undefined' ? window : globalThis);
