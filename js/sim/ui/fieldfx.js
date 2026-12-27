/** Code-drawn field effects. Stateless: every frame is a function of time, so re-renders never restart an animation. */
(function (root) {
'use strict';
const W = 700, H = 394, HZ = 166, TAU = Math.PI * 2;
const SIDE = { own: { x: 298, y: 344, d: 1 }, foe: { x: 462, y: 204, d: -1 } };
const r = (i, k) => { const v = Math.sin(i * 127.1 + (k || 0) * 311.7) * 43758.5453; return v - Math.floor(v); };
const loop = (v, m) => ((v % m) + m) % m;
function line(c, pts, col, w) { c.strokeStyle = col; c.lineWidth = w || 1; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.stroke(); }
function poly(c, x, y, rad, n, rot, fill, stroke, sy) { c.beginPath(); for (let i = 0; i < n; i++) { const a = rot + i * TAU / n; c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rad, y + Math.sin(a) * rad * (sy || 1)); } c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1.5; c.stroke(); } }
function oval(c, x, y, rx, ry, col, w) { c.strokeStyle = col; c.lineWidth = w || 1.5; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.stroke(); }
function glow(c, x, y, rad, rgb, a) { const g = c.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
function tint(c, col, y) { c.fillStyle = col; c.fillRect(0, y || 0, W, H - (y || 0)); }
const each = (n, f) => { for (let i = 0; i < n; i++) f(i); };
const floorY = (i) => HZ + 10 + r(i, 2) * (H - HZ - 14);

const TERRAIN = {
  electric(c, t) {
    tint(c, 'rgba(250,210,30,.12)', HZ);
    // Perspective circuit grid lines scrolling smoothly across the court
    each(9, (i) => {
      const xTop = 140 + i * 52, xBot = 20 + i * 82;
      const pulse = 0.14 + 0.1 * Math.sin(t * 3 + i);
      line(c, [[xTop, HZ + 6], [xBot, H - 4]], `rgba(255,235,80,${pulse})`, 1.4);
    });
    each(5, (i) => {
      const q = (i + 0.5) / 5, y = HZ + 12 + q * q * (H - HZ - 18);
      line(c, [[150 - q * 125, y], [550 + q * 125, y]], 'rgba(255,240,110,.2)', 1.2);
    });
    // Crackling lightning arcs jumping across floor nodes
    each(18, (i) => {
      const s = Math.floor(t * 10 + i * 3); if (r(s, i) > .58) return;
      const x = 40 + r(i, 1) * (W - 80), y = floorY(i), p = [];
      each(6, (k) => p.push([x + k * 14, y + (r(s + k, i) - .5) * 20]));
      line(c, p, 'rgba(255,220,40,.5)', 4.5); line(c, p, '#fffce0', 1.6);
    });
    // Pulsing voltage hexagons & rising sparks
    each(10, (i) => {
      const x = 60 + r(i, 3) * (W - 120), y = floorY(i);
      const a = Math.max(0, Math.sin(t * 3.5 + i * 1.3));
      poly(c, x, y, 10 + a * 6, 6, 0, `rgba(255,240,90,${a * .18})`, `rgba(255,250,150,${a * .6})`, .45);
    });
    each(34, (i) => { const q = loop(t * .75 + r(i), 1); c.fillStyle = `rgba(255,245,130,${1 - q})`; c.fillRect(r(i, 1) * W, floorY(i) - q * 34, 2.5, 6); });
  },
  grassy(c, t) {
    tint(c, 'rgba(48,185,78,.15)', HZ);
    // Sun-dappled lush meadow ground glow
    glow(c, 350, 290, 240, '110,235,120', .14 + .04 * Math.sin(t * 1.6));
    // Swaying multi-tone pixel grass blades across perspective rows
    each(185, (i) => {
      const x = r(i, 1) * W, y = floorY(i), h = 6 + (y - HZ) / 16;
      const s = Math.sin(t * 2.4 + x / 55 + y / 70) * h * .38;
      line(c, [[x - 3, y], [x + s, y - h], [x + 3, y]], i % 3 === 0 ? '#86efac' : i % 3 === 1 ? '#4ade80' : '#22c55e', 1.7);
    });
    // Blooming colorful pixel wildflowers
    each(26, (i) => {
      const x = r(i, 4) * W, y = floorY(i), sway = Math.sin(t * 2.2 + i) * 3;
      const col = i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? '#fbcfe8' : '#e0f2fe';
      c.fillStyle = col;
      c.fillRect(x + sway - 2, y - 6, 4, 4);
      c.fillStyle = '#facc15';
      c.fillRect(x + sway - 1, y - 5, 2, 2);
    });
    // Drifting sunlit petals & golden healing motes
    each(28, (i) => {
      const q = loop(t * .22 + r(i), 1), x = r(i, 1) * W + Math.sin(t * 1.4 + i) * 24, y = floorY(i) - q * 95;
      c.globalAlpha = Math.sin(q * Math.PI);
      c.fillStyle = i % 4 === 0 ? '#fef08a' : '#bef264';
      c.beginPath(); c.ellipse(x, y, 4.5, 2.2, t * 2.5 + i, 0, TAU); c.fill();
    });
    c.globalAlpha = 1;
  },
  misty(c, t) {
    tint(c, 'rgba(255,175,230,.14)', HZ);
    // Undulating pastel silk mist bands rolling across the floor
    each(5, (band) => {
      const baseY = HZ + 24 + band * 48;
      c.beginPath(); c.moveTo(0, baseY + 26);
      for (let x = 0; x <= W; x += 28) {
        const yOff = Math.sin(x * .018 + t * (1.1 + band * .2) + band) * 10;
        c.lineTo(x, baseY + yOff);
      }
      c.lineTo(W, baseY + 42); c.lineTo(0, baseY + 42); c.closePath();
      c.fillStyle = band % 2 ? 'rgba(255,210,245,.16)' : 'rgba(225,185,255,.16)';
      c.fill();
    });
    each(22, (i) => glow(c, loop(r(i) * W + t * (12 + r(i, 3) * 18), W + 220) - 110, floorY(i) + Math.sin(t * .7 + i) * 7, 56 + r(i, 4) * 44, '255,205,240', .32));
    // Sparkling prism four-point stars
    each(28, (i) => {
      const a = Math.max(0, Math.sin(t * 2.6 + i * 5));
      c.fillStyle = `rgba(255,255,255,${a})`;
      poly(c, r(i, 1) * W, floorY(i) - 14, 3.5 + a * 2, 4, t + i, c.fillStyle);
    });
  },
  psychic(c, t) {
    tint(c, 'rgba(155,55,235,.16)', HZ);
    // Expanding psionic wave ripples across center & both sides
    each(3, (s) => each(4, (i) => {
      const q = loop(t * .34 + i / 4 + s * .15, 1), x = [203, 486, 350][s], y = [388, 208, 294][s];
      oval(c, x, y, q * 180, q * 50, `rgba(240,130,255,${(1 - q) * .85})`, 2.2);
    }));
    // Rotating concentric arcane rune polygons at center court
    poly(c, 350, 294, 96, 6, t * .35, null, 'rgba(232,121,249,.45)', .34);
    poly(c, 350, 294, 72, 6, -t * .45, null, 'rgba(167,139,250,.5)', .34);
    each(8, (i) => {
      const a = i / 8 * TAU + t * .6;
      poly(c, 350 + Math.cos(a) * 112, 294 + Math.sin(a) * 34, 6, 4, -t * 1.4, 'rgba(245,165,255,.55)', '#fff');
    });
    // Rising psionic sparkles & crystals
    each(30, (i) => {
      const q = loop(t * .28 + r(i), 1);
      poly(c, r(i, 1) * W, floorY(i) - q * 82, 3.5, 4, t * 1.5 + i, `rgba(255,175,252,${1 - q})`);
    });
  }
};
const WEATHER = {
  rain(c, t) { tint(c, 'rgba(30,60,130,.14)'); each(170, (i) => { const y = loop(r(i, 1) * H + t * (620 + r(i, 2) * 240), H), x = loop(r(i) * W - y * .22, W); line(c, [[x, y], [x - 4, y + 17]], 'rgba(160,205,255,.6)', 1.2); });
    each(28, (i) => { const q = loop(t * 1.8 + r(i), 1); oval(c, r(i, 1) * W, floorY(i), q * 12, q * 3.5, `rgba(190,225,255,${1 - q})`, 1); }); },
  sun(c, t) { tint(c, 'rgba(255,170,30,.10)'); glow(c, 560, 20, 260 + Math.sin(t * 1.5) * 15, '255,220,110', .75);
    each(11, (i) => { const a = i / 11 * TAU + t * .08; c.fillStyle = 'rgba(255,230,140,.11)'; c.beginPath(); c.moveTo(560, 20); c.lineTo(560 + Math.cos(a) * 800, 20 + Math.sin(a) * 800); c.lineTo(560 + Math.cos(a + .14) * 800, 20 + Math.sin(a + .14) * 800); c.fill(); });
    each(30, (i) => { const q = loop(t * .22 + r(i), 1); glow(c, r(i, 1) * W + Math.sin(t * 3 + i) * 5, H - q * 260, 5, '255,210,90', Math.sin(q * Math.PI)); }); },
  harshsun(c, t) {
    tint(c, 'rgba(235,70,15,.22)');
    glow(c, 540, 12, 340 + Math.sin(t * 2.6) * 28, '255,120,40', .92);
    glow(c, 540, 12, 180 + Math.sin(t * 3.8) * 14, '255,245,180', .95);
    each(16, (i) => { const a = i / 16 * TAU + t * .14; c.fillStyle = i % 2 ? 'rgba(255,160,60,.16)' : 'rgba(255,235,140,.14)'; c.beginPath(); c.moveTo(540, 12); c.lineTo(540 + Math.cos(a) * 900, 12 + Math.sin(a) * 900); c.lineTo(540 + Math.cos(a + .11) * 900, 12 + Math.sin(a + .11) * 900); c.fill(); });
    each(55, (i) => { const q = loop(t * .42 + r(i), 1); glow(c, r(i, 1) * W + Math.sin(t * 5 + i) * 12, H - q * 340, 6 + r(i, 2) * 3, i % 2 ? '255,110,40' : '255,220,90', Math.sin(q * Math.PI)); });
  },
  heavyrain(c, t) {
    tint(c, 'rgba(12,28,72,.32)');
    if (Math.sin(t * 4.7) > .985 || Math.sin(t * 9.3 + 2) > .992) tint(c, 'rgba(210,235,255,.32)');
    each(280, (i) => { const y = loop(r(i, 1) * H + t * (920 + r(i, 2) * 340), H), x = loop(r(i) * W - y * .3, W); line(c, [[x, y], [x - 7, y + 26]], i % 3 ? 'rgba(140,195,255,.78)' : 'rgba(220,240,255,.88)', i % 4 ? 1.8 : 2.4); });
    each(48, (i) => { const q = loop(t * 2.6 + r(i), 1); oval(c, r(i, 1) * W, floorY(i), q * 18, q * 5.2, `rgba(190,230,255,${1 - q})`, 1.4); });
  },
  sand(c, t) { tint(c, 'rgba(195,150,75,.20)'); each(10, (i) => glow(c, loop(r(i) * W + t * 210, W + 300) - 150, 150 + r(i, 1) * 280, 110, '215,175,105', .22));
    each(260, (i) => { const x = loop(r(i) * W + t * (380 + r(i, 3) * 320), W), y = r(i, 1) * H + Math.sin(x / 45 + i) * 9; line(c, [[x, y], [x + 4 + r(i, 2) * 10, y + 1]], i % 4 ? 'rgba(235,200,130,.75)' : 'rgba(130,95,50,.8)', 1.4); }); },
  snow(c, t) { tint(c, 'rgba(190,220,255,.10)'); each(130, (i) => { const s = 1 + r(i, 2) * 2.6, y = loop(r(i, 1) * H + t * (22 + s * 16), H), x = loop(r(i) * W + Math.sin(t + i) * 22, W);
    if (i % 9) { c.fillStyle = 'rgba(255,255,255,.88)'; c.beginPath(); c.arc(x, y, s, 0, TAU); c.fill(); } else each(3, (k) => { const a = k * TAU / 6 + t * .7; line(c, [[x - Math.cos(a) * 6, y - Math.sin(a) * 6], [x + Math.cos(a) * 6, y + Math.sin(a) * 6]], '#fff', 1); }); }); },
  hail(c, t) { tint(c, 'rgba(130,170,215,.14)'); each(55, (i) => { const q = loop(t * (1 + r(i, 3) * .6) + r(i), 1), gy = floorY(i), x = r(i, 1) * W, y = q < .75 ? q / .75 * gy : gy - Math.sin((q - .75) * 4 * Math.PI) * 18; poly(c, x - q * 25, y, 3 + r(i, 4) * 3, 6, t * 5 + i, '#dff2ff', '#7fb4e0'); }); },
  strongwinds(c, t) { tint(c, 'rgba(60,200,180,.09)'); each(22, (i) => { const x = loop(r(i) * W + t * 430, W + 260) - 130, y = 20 + r(i, 1) * 390, p = []; each(14, (k) => p.push([x + k * 9, y + Math.sin(k / 3 + t * 4 + i) * 9])); line(c, p, 'rgba(170,255,235,.55)', 2); }); }
};
const ROOM = {
  trickRoom(c, t) { const a = .3 + Math.sin(t * 2) * .08, col = `rgba(255,90,210,${a})`, X = 90, Y = 66;
    [[0, 0], [W, 0], [W, H], [0, H]].forEach((p) => line(c, [p, [p[0] ? W - X : X, p[1] ? H - Y : Y]], col, 2));
    each(5, (i) => { const q = 1 - loop(t * .16 + i / 5, 1); c.strokeStyle = `rgba(90,230,255,${.55 * (1 - q * .5)})`; c.lineWidth = 2; c.strokeRect(X * q, Y * q, W - 2 * X * q, H - 2 * Y * q); });
    each(14, (i) => { const x = r(i) * W, y = loop(r(i, 1) * H - t * 30, H); poly(c, x, y, 9, 4, -t * 1.5 - i, null, col); }); },
  gravity(c, t) { tint(c, 'rgba(45,10,75,.22)'); each(46, (i) => { const q = loop(t * .9 + r(i), 1), y = q * q * H; line(c, [[r(i, 1) * W, y - 12 - q * 45], [r(i, 1) * W, y]], `rgba(190,150,255,${q * .7})`, 2); });
    each(4, (i) => { const q = 1 - loop(t * .5 + i / 4, 1); oval(c, W / 2, 330, q * 400, q * 105, `rgba(170,110,255,${(1 - q) * .8})`, 3); }); },
  wonderRoom(c, t) { const k = Math.floor(t / 1.5) % 2; each(40, (i) => { const x = (i % 8) * 100 + (Math.floor(i / 8) % 2) * 50, y = Math.floor(i / 8) * 100 + 20, s = Math.sin(t * 2 - (x + y) / 140); poly(c, x, y, 16 + s * 10, 4, 0, null, (i + k) % 2 ? 'rgba(80,255,220,.4)' : 'rgba(255,130,190,.4)'); }); },
  magicRoom(c, t) { [[175, 340, 130], [480, 170, 90]].forEach(([x, y, R], n) => { each(3, (i) => oval(c, x, y, R - i * 16, (R - i * 16) * .34, 'rgba(195,120,255,.6)', 2)); each(10, (i) => { const a = i / 10 * TAU + t * (n ? -.6 : .6); poly(c, x + Math.cos(a) * (R - 8), y + Math.sin(a) * (R - 8) * .34, 6, 3 + i % 3, a, null, '#e6c4ff'); }); });
    each(20, (i) => { const q = loop(t * .2 + r(i), 1); poly(c, r(i, 1) * W, H - q * H, 4, 4, t, `rgba(200,140,255,${Math.sin(q * Math.PI)})`); }); }
};
function pane(c, t, s, rgb, off, style) {
  const x = s.x + s.d * (72 + off), y = s.y - (s.d > 0 ? 58 : 34);
  const cols = 4, rows = 3;
  // Energy pillar anchors & outer shield bevel
  const wSpan = 68, hSpan = 88;
  const gP = c.createLinearGradient(x - wSpan * .5, y - hSpan * .5, x + wSpan * .5, y + hSpan * .5);
  gP.addColorStop(0, `rgba(${rgb},.04)`);
  gP.addColorStop(.5, `rgba(${rgb},${.2 + .07 * Math.sin(t * 3)})`);
  gP.addColorStop(1, `rgba(${rgb},.04)`);
  c.fillStyle = gP;
  c.fillRect(x - wSpan * .5, y - hSpan * .5, wSpan, hSpan);
  line(c, [[x - wSpan * .5, y - hSpan * .5], [x - wSpan * .5, y + hSpan * .5]], `rgba(${rgb},.9)`, 2.5);
  line(c, [[x + wSpan * .5, y - hSpan * .5], [x + wSpan * .5, y + hSpan * .5]], `rgba(${rgb},.9)`, 2.5);
  // Sweeping hexagonal prism lattice
  const sweep = loop(t * .9, 1);
  each(cols * rows, (i) => {
    const cx = x + (i % cols - 1.5) * 20, cy = y + (Math.floor(i / cols) - 1) * 28 + (i % 2 ? 12 : 0);
    const wave = Math.max(0, Math.sin(t * 3.4 - (cx + cy) / 36));
    const sheen = Math.max(0, 1 - Math.abs(((cx - (x - wSpan * .5)) / wSpan) - sweep) * 4);
    const fa = .10 + wave * .26 + sheen * .28;
    poly(c, cx, cy, 13, 6, 0, `rgba(${rgb},${fa})`, sheen > .3 ? '#ffffff' : `rgba(${rgb},.82)`);
  });
  // Top & bottom border scan beams
  if (style === 'light') {
    each(6, (k) => {
      const sy = y - hSpan * .5 + loop(t * .6 + k / 6, 1) * hSpan;
      poly(c, x + Math.sin(t * 3 + k) * 26, sy, 3.5, 4, t * 2, '#fffef0');
    });
  }
}
const HAZARD = {
  spikes(c, t, s, n) { each(n * 5, (i) => { const x = s.x + (r(i, 5) - .5) * 210, y = s.y + (r(i, 6) - .3) * 28; poly(c, x, y, 8, 3, -Math.PI / 2, '#c9ced8', '#4a5060'); }); },
  toxicSpikes(c, t, s, n) { each(n * 5, (i) => { const x = s.x + (r(i, 8) - .5) * 200, y = s.y + (r(i, 9) - .3) * 28, q = loop(t * .8 + r(i), 1); poly(c, x, y, 8, 3, -Math.PI / 2, '#a14fd0', '#3d1260'); oval(c, x, y - 8 - q * 22, 2 + q * 2, 2 + q * 2, `rgba(210,130,255,${1 - q})`); }); },
  stickyWeb(c, t, s) { const col = 'rgba(245,250,255,.72)'; each(10, (i) => { const a = i * TAU / 10; line(c, [[s.x, s.y], [s.x + Math.cos(a) * 115, s.y + Math.sin(a) * 32]], col); }); each(4, (i) => oval(c, s.x, s.y, 26 + i * 25, 7 + i * 7, col, 1));
    const q = loop(t * .4, 1); c.fillStyle = `rgba(255,255,255,${1 - q})`; c.beginPath(); c.arc(s.x + Math.cos(t) * 62 * q, s.y + Math.sin(t) * 18 * q, 3, 0, TAU); c.fill(); }
};
const AIR = {
  tailwind(c, t, s) { each(14, (i) => { const q = loop(t * .95 + r(i), 1), x = s.x + s.d * (q * 270 - 140), y = s.y - 115 + r(i, 1) * 120, p = []; each(10, (k) => p.push([x - s.d * k * 8, y + Math.sin(k / 2.5 + t * 6 + i) * 5])); c.globalAlpha = Math.sin(q * Math.PI); line(c, p, '#bdf3ff', 2.5); if (i % 3 === 0) { c.fillStyle = '#fff'; c.beginPath(); c.ellipse(x + s.d * 8, y, 7, 2.5, Math.sin(t * 5 + i), 0, TAU); c.fill(); } }); c.globalAlpha = 1; },
  reflect(c, t, s) { pane(c, t, s, '255,135,90', 0, 'reflect'); },
  lightScreen(c, t, s) { pane(c, t, s, '255,228,90', 18, 'light'); },
  auroraVeil(c, t, s) {
    // Undulating spectral curtain + ice diamond shimmer along side perimeter
    each(38, (i) => {
      const x = s.x - 138 + i * 7.5, h = 112 + Math.sin(t * 1.9 + i / 3.5) * 26, y = s.y - 128 + Math.sin(t * 1.2 + i / 5) * 10;
      const g = c.createLinearGradient(0, y, 0, y + h);
      const hue = 155 + Math.sin(t * 1.3 + i / 4.5) * 85;
      g.addColorStop(0, `hsla(${hue},95%,72%,0)`);
      g.addColorStop(.42, `hsla(${hue},95%,72%,.38)`);
      g.addColorStop(.78, `hsla(${hue + 35},90%,78%,.25)`);
      g.addColorStop(1, 'hsla(200,95%,70%,0)');
      c.fillStyle = g; c.fillRect(x, y, 8, h);
    });
    each(10, (i) => {
      const q = loop(t * .35 + i * .1, 1), ix = s.x + (i - 4.5) * 26, iy = s.y - 18 - q * 88;
      poly(c, ix, iy, 4.5, 4, t * 2 + i, `rgba(225,250,255,${Math.sin(q * Math.PI) * .9})`, '#7dd3fc');
    });
  },
  safeguard(c, t, s) { c.strokeStyle = 'rgba(140,255,170,.72)'; c.lineWidth = 2; c.beginPath(); c.ellipse(s.x, s.y, 125, 120, 0, Math.PI, TAU); c.stroke(); each(12, (i) => { const a = Math.PI + loop(t * .18 + i / 12, 1) * Math.PI; poly(c, s.x + Math.cos(a) * 125, s.y + Math.sin(a) * 120, 4, 4, t * 2, '#d8ffe0'); }); },
  mist(c, t, s) { each(8, (i) => glow(c, s.x + Math.sin(t * .5 + i * 2) * 100, s.y - 30 - r(i) * 60, 55, '230,245,255', .35)); },
  stealthRock(c, t, s) { each(7, (i) => { const a = i / 7 * TAU + t * .25, x = s.x + Math.cos(a) * 120, y = s.y - 52 + Math.sin(a) * 26 + Math.sin(t * 2 + i) * 5; poly(c, x, y, 9 + r(i) * 5, 5, r(i, 1) * 6, '#a98f68', '#4d3d28', 1.35); }); }
};
const PADS = [
  { x: 385, y: 216, rx: 64, ry: 18, rgb: '232,39,47' },
  { x: 553, y: 216, rx: 64, ry: 18, rgb: '232,39,47' },
  { x: 168, y: 408, rx: 84, ry: 22, rgb: '47,123,255' },
  { x: 392, y: 408, rx: 84, ry: 22, rgb: '47,123,255' }
];
function stadiumGround(c, t) {
  c.save();
  // Horizontal mowed turf stripes spanning the full stadium floor
  const turfRows = 8;
  for (let i = 0; i < turfRows; i++) {
    const y0 = HZ + (H - HZ) * (i / turfRows);
    const y1 = HZ + (H - HZ) * ((i + 1) / turfRows);
    c.fillStyle = i % 2 ? 'rgba(15, 58, 46, 0.22)' : 'rgba(22, 74, 58, 0.16)';
    c.fillRect(0, y0, W, y1 - y0);
  }
  // Exact oblique perspective battle court (far-right to near-left)
  const fL = [366, 178], fR = [650, 180], oR = [538, 414], oL = [26, 434];
  const mT = 0.42;
  const mL = [fL[0] + (oL[0] - fL[0]) * mT, fL[1] + (oL[1] - fL[1]) * mT];
  const mR = [fR[0] + (oR[0] - fR[0]) * mT, fR[1] + (oR[1] - fR[1]) * mT];

  // Court surface subtle shading
  c.beginPath();
  c.moveTo(fL[0], fL[1]); c.lineTo(fR[0], fR[1]); c.lineTo(oR[0], oR[1]); c.lineTo(oL[0], oL[1]);
  c.closePath();
  const cg = c.createLinearGradient(0, fL[1], 0, oL[1]);
  cg.addColorStop(0, 'rgba(14, 52, 42, 0.34)');
  cg.addColorStop(0.5, 'rgba(18, 66, 52, 0.26)');
  cg.addColorStop(1, 'rgba(12, 44, 36, 0.38)');
  c.fillStyle = cg; c.fill();

  // Outer crisp white court lines
  line(c, [fL, fR], 'rgba(226, 232, 240, .68)', 4);
  line(c, [fR, oR], 'rgba(226, 232, 240, .68)', 4);
  line(c, [oR, oL], 'rgba(226, 232, 240, .68)', 4);
  line(c, [oL, fL], 'rgba(226, 232, 240, .68)', 4);

  // Red inner border on opponent's half (top half + center line)
  line(c, [fL, fR], 'rgba(220, 62, 62, .72)', 2.4);
  line(c, [fL, mL], 'rgba(220, 62, 62, .72)', 2.4);
  line(c, [fR, mR], 'rgba(220, 62, 62, .72)', 2.4);
  line(c, [mL, mR], 'rgba(220, 62, 62, .72)', 2.6);

  // Blue baseline glow along player's bottom edge
  line(c, [oL, oR], 'rgba(59, 130, 246, .88)', 3.2);

  // Quarter-circle corner arcs at all 4 vertices
  const drawArc = (pt, a1, a2, rx, ry) => {
    c.beginPath();
    c.ellipse(pt[0], pt[1], rx, ry, 0, a1, a2);
    c.strokeStyle = 'rgba(226, 232, 240, .58)';
    c.lineWidth = 1.6;
    c.stroke();
  };
  drawArc(fL, 0.1, Math.PI * 0.72, 18, 9);
  drawArc(fR, Math.PI * 0.55, Math.PI, 18, 9);
  drawArc(oR, Math.PI * 1.05, Math.PI * 1.68, 22, 12);
  drawArc(oL, -Math.PI * 0.65, -0.05, 24, 12);

  // Level centered Pokeball emblem on the midline
  const cx = (mL[0] + mR[0]) * 0.5, cy = (mL[1] + mR[1]) * 0.5, rx = 74, ry = 32;
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, Math.PI, TAU); c.fillStyle = 'rgba(185, 58, 52, .86)'; c.fill();
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI); c.fillStyle = 'rgba(180, 198, 192, .78)'; c.fill();
  oval(c, cx, cy, rx, ry, 'rgba(235, 242, 245, .92)', 3.2);
  line(c, [[cx - rx, cy], [cx - 17, cy]], 'rgba(220, 62, 62, .72)', 3.2);
  line(c, [[cx + 17, cy], [cx + rx, cy]], 'rgba(220, 62, 62, .72)', 3.2);
  line(c, [[cx - rx, cy], [cx - 17, cy]], 'rgba(235, 242, 245, .85)', 1.4);
  line(c, [[cx + 17, cy], [cx + rx, cy]], 'rgba(235, 242, 245, .85)', 1.4);
  c.beginPath(); c.ellipse(cx, cy, 17, 8, 0, 0, TAU); c.fillStyle = 'rgba(165, 185, 182, .88)'; c.fill();
  oval(c, cx, cy, 17, 8, 'rgba(241, 245, 249, .95)', 2.4);

  // Soft ambient ground spotlights aligned to the 4 oblique slots
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
  PADS.forEach((p) => {
    glow(c, p.x, p.y, p.rx * 1.05, p.rgb, 0.08 + 0.04 * pulse);
  });

  // Glowing corner stadium pylons at all 4 vertices
  [[fL[0], fL[1], '248,113,113'], [fR[0], fR[1], '248,113,113'], [oL[0], oL[1], '96,165,250'], [oR[0], oR[1], '96,165,250']].forEach(([px, py, rgb], i) => {
    glow(c, px, py, 16, rgb, .58 + .2 * Math.sin(t * 3.5 + i));
    c.fillStyle = '#fff'; c.fillRect(px - 2, py - 2, 4, 4);
  });
  c.restore();
}
function stadiumAir(c, t, hasWeather) {
  c.save();
  // Soft overhead volumetric stadium floodlights (drawn behind Pokemon sprites at z-index 2!)
  const beams = hasWeather ? 0.04 : 0.075;
  // Sweeping stadium spotlights aimed at the 4 oblique court slots
  [[65, 16, 168, 408], [135, 14, 392, 408], [565, 14, 385, 216], [635, 16, 553, 216]].forEach(([x0, y0, tx, ty], idx) => {
    const sway = Math.sin(t * 0.75 + idx * 1.7) * 18;
    const g = c.createLinearGradient(x0, y0, tx + sway, ty);
    g.addColorStop(0, `rgba(215,236,255,${beams * 1.45})`);
    g.addColorStop(0.6, `rgba(180,215,255,${beams * 0.6})`);
    g.addColorStop(1, 'rgba(180,215,255,0)');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(x0 - 8, y0); c.lineTo(x0 + 8, y0); c.lineTo(tx + sway + 76, ty); c.lineTo(tx + sway - 76, ty); c.closePath(); c.fill();
  });
  // Crowd camera flashes & glowsticks along grandstand tiers (y: 88..154)
  each(22, (i) => {
    const ph = loop(t * (0.7 + r(i, 4) * 1.0) + r(i, 7) * 6, 1);
    if (ph > 0.14) return;
    const a = Math.sin((ph / 0.14) * Math.PI);
    const fx = 24 + r(i, 2) * (W - 48), fy = 90 + r(i, 3) * 62;
    glow(c, fx, fy, 11 * a + 2, i % 3 === 0 ? '255,250,230' : i % 3 === 1 ? '147,197,253' : '252,165,165', 0.8 * a);
    c.fillStyle = `rgba(255,255,255,${a})`;
    c.fillRect(fx - 1, fy - 1, 2, 2);
  });
  c.restore();
}
function paint(cv, t) {
  const c = cv.getContext('2d'), s = cv.__fx; c.clearRect(0, 0, W, H);
  const hasCustomBg = !!(cv.parentNode && cv.parentNode.classList && cv.parentNode.classList.contains('has-custom-bg'));
  const sides = (set) => ['own', 'foe'].forEach((k) => Object.keys(s[k]).forEach((n) => set[n] && set[n](c, t, SIDE[k], Number(s[k][n]) || 1)));
  if (s.layer === 'ground') { if (!hasCustomBg) stadiumGround(c, t); if (TERRAIN[s.terrain]) TERRAIN[s.terrain](c, t); sides(HAZARD); return; }
  if (!hasCustomBg) stadiumAir(c, t, !!s.weather);
  if (WEATHER[s.weather]) WEATHER[s.weather](c, t);
  sides(AIR); s.rooms.forEach((n) => ROOM[n] && ROOM[n](c, t));
}
function mount(cv, state, still) {
  cv.__fx = state;
  if (!cv.getContext || !cv.getContext('2d')) return;
  if (cv.width !== W) cv.width = W;
  if (cv.height !== H) cv.height = H;
  const nowSec = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) / 1000 % 3600;
  if (still || !root.requestAnimationFrame) { paint(cv, 2); return; }
  if (cv.__fxRunning) return; // Prevent duplicate stacked RAF loops when state updates mid-battle
  cv.__fxRunning = true;
  paint(cv, nowSec());
  const tick = () => {
    if (!cv.isConnected) { cv.__fxRunning = false; return; }
    paint(cv, nowSec());
    root.requestAnimationFrame(tick);
  };
  root.requestAnimationFrame(tick);
}
const api = { mount, TERRAIN, WEATHER, ROOM, AIR, HAZARD };
if (typeof module === 'object' && module.exports) module.exports = api; else { root.Sim = root.Sim || {}; root.Sim.FieldFX = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
