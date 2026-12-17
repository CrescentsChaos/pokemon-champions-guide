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
 return { layer, wait, anim, part, at, trail };
}

async function move(ctx, userEl, targetEls, type, cat) {
 const set = FX[String(type).toLowerCase()] || FX.normal; const ci = /^phys/i.test(cat) ? 0 : /^spec/i.test(cat) ? 1 : 2;
 const [motion, shape, c, c2] = set[ci].split(' ');
 const F = make(ctx); const { part, anim, at, trail } = F; const box = ctx.scene.getBoundingClientRect(); const z = box.width / 640;
 const mid = (el) => { const r = (el.querySelector('.bx-sprite') || el).getBoundingClientRect(); return { x: r.left + r.width / 2 - box.left, y: r.top + r.height / 2 - box.top }; };
 const U = mid(userEl);
 const hits = targetEls;
 await windUp(ctx, F, userEl, U, type, c, c2, z);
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
     trail(P(U.x, U.y, motion === 'volley' ? 30 : motion === 'tornado' ? 34 : 20), f, 520, i * (motion === 'volley' ? 55 : 20), { easing: 'ease-in-out' }); }); break;
   case 'beam': { const len = Math.hypot(dx, dy); const b = part('flat', c, c2, U.x, U.y, 2); b.style.cssText = `position:absolute;left:${U.x}px;top:${U.y - 11 * z}px;width:${len}px;height:${22 * z}px;transform-origin:0 50%;border-radius:20px;background:linear-gradient(${c},#fff,${c});box-shadow:0 0 18px ${c2};opacity:0`;
    anim(b, [{ transform: `rotate(${ang}deg) scale(0,.3)`, opacity: 1 }, { transform: `rotate(${ang}deg) scale(1,1)`, opacity: 1, offset: .3 }, { transform: `rotate(${ang}deg) scale(1,1.3)`, opacity: 1, offset: .7 }, { transform: `rotate(${ang}deg) scale(1,0)`, opacity: 0 }], 750);
    many(16, (i) => { const q = i / 16; anim(P(U.x + dx * q, U.y + dy * q, 18), [at(0, 0, .3), at(rnd(20), rnd(24), 1, rnd(180)), at(rnd(30), rnd(30), .2, 0, 0)], 450, 120 + i * 20); }); break; }
   case 'orb': { const o = P(U.x, U.y, 56); trail(o, [at(0, 0, .1), at(0, 0, 1.3, 180), at(dx * .5, dy * .5 - 30 * z, 1.1, 360), at(dx, dy, 1.2, 540), at(dx, dy, 2.4, 600, 0)], 850, 0, { easing: 'ease-in-out' }); break; }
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
 const img = userEl.querySelector('.bx-sprite'); if (img) anim(img, [{ scale: '1', filter: 'none' }, { scale: '1.12 .9', filter: `drop-shadow(0 0 14px ${c}) brightness(1.25)`, offset: .65 }, { scale: '1', filter: 'none' }], 520, 0, { fill: 'none' });
 await F.wait(440);
}

/** Every target reacts: shockwave, sparks, squash and a coloured flash. Attacks also punch the camera in. */
function impact(ctx, F, targetEls, mid, c, c2, z, ci) {
 const { part, anim, at } = F;
 targetEls.forEach((el) => {
  const T = mid(el); const img = el.querySelector('.bx-sprite');
  anim(part('ring', c, c2, T.x, T.y, 46 * z), [at(0, 0, .3), at(0, 0, 2.8, 0, 0)], 500);
  if (ci < 2) for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + rnd(.3); anim(part('spark', c2, '#fff', T.x, T.y, 16 * z), [at(0, 0, 1), at(Math.cos(a) * 55 * z, Math.sin(a) * 42 * z, .8, 90), at(Math.cos(a) * 70 * z, Math.sin(a) * 55 * z + 20 * z, .1, 180, 0)], 550); }
  if (!img) return;
  if (ci < 2) anim(img, [{ translate: '0', scale: '1', filter: 'none' }, { translate: '-9px', scale: '1.18 .82', filter: `brightness(1.8) drop-shadow(0 0 16px ${c})` }, { translate: '8px', scale: '.92 1.08' }, { translate: '-4px', scale: '1.04 .97' }, { translate: '0', scale: '1', filter: 'none' }], 420, 0, { fill: 'none' });
  else anim(img, [{ filter: 'none', scale: '1' }, { filter: `drop-shadow(0 0 18px ${c}) brightness(1.3)`, scale: '1.07' }, { filter: 'none', scale: '1' }], 650, 0, { fill: 'none' });
 });
 if (ci < 2) { const T = mid(targetEls[0]); ctx.scene.animate([{ scale: '1' }, { scale: '1.06', offset: .25 }, { scale: '1' }], { duration: 380 * ctx.k(), easing: 'ease-out' }); ctx.scene.style.transformOrigin = `${T.x}px ${T.y}px`; }
}

async function protect(ctx, el) {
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
 const ball = F.part('flat', '#fff', '#fff', hx, hy, 24 * z); ball.style.cssText += ';background:linear-gradient(#ef4444 44%,#111 44% 56%,#fff 56%);border:2px solid #111;border-radius:50%';
 const arc = [F.at(0, 0, 1), F.at(dx * .25, dy * .25 - 75 * z, 1.1, 270), F.at(dx * .5, dy * .5 - 100 * z, 1.15, 540), F.at(dx * .75, dy * .75 - 75 * z, 1.1, 810), F.at(dx, dy, 1, 1080)];
 if (entering) {
  const hide = img.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: 'forwards' });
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

root.MoveFX = { FX, move, protect, stat, faint, swap, ending, mega, hit, crit, miss, ailment, AIL };
})(typeof window !== 'undefined' ? window : globalThis);
