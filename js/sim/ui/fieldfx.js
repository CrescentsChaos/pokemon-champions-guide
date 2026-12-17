/** Code-drawn field effects. Stateless: every frame is a function of time, so re-renders never restart an animation. */
(function (root) {
'use strict';
const W = 700, H = 440, HZ = 192, TAU = Math.PI * 2;
const SIDE = { own: { x: 175, y: 385, d: 1 }, foe: { x: 470, y: 195, d: -1 } };
const r = (i, k) => { const v = Math.sin(i * 127.1 + (k || 0) * 311.7) * 43758.5453; return v - Math.floor(v); };
const loop = (v, m) => ((v % m) + m) % m;
function line(c, pts, col, w) { c.strokeStyle = col; c.lineWidth = w || 1; c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.stroke(); }
function poly(c, x, y, rad, n, rot, fill, stroke, sy) { c.beginPath(); for (let i = 0; i < n; i++) { const a = rot + i * TAU / n; c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rad, y + Math.sin(a) * rad * (sy || 1)); } c.closePath(); if (fill) { c.fillStyle = fill; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1.5; c.stroke(); } }
function oval(c, x, y, rx, ry, col, w) { c.strokeStyle = col; c.lineWidth = w || 1.5; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.stroke(); }
function glow(c, x, y, rad, rgb, a) { const g = c.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); c.fillStyle = g; c.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
function tint(c, col, y) { c.fillStyle = col; c.fillRect(0, y || 0, W, H - (y || 0)); }
const each = (n, f) => { for (let i = 0; i < n; i++) f(i); };
const floorY = (i) => HZ + 8 + r(i, 2) * (H - HZ - 10);

const TERRAIN = {
  electric(c, t) { tint(c, 'rgba(250,220,40,.13)', HZ); each(16, (i) => { const s = Math.floor(t * 9 + i * 3); if (r(s, i) > .55) return; const x = r(i, 1) * W, y = floorY(i), p = [];
    each(6, (k) => p.push([x + k * 13, y + (r(s + k, i) - .5) * 18])); line(c, p, 'rgba(255,230,60,.45)', 5); line(c, p, '#fffbe0', 1.5); });
    each(30, (i) => { const q = loop(t * .7 + r(i), 1); c.fillStyle = `rgba(255,240,120,${1 - q})`; c.fillRect(r(i, 1) * W, floorY(i) - q * 30, 2, 5); }); },
  grassy(c, t) { tint(c, 'rgba(60,200,80,.14)', HZ); each(150, (i) => { const x = r(i, 1) * W, y = floorY(i), h = 5 + (y - HZ) / 18, s = Math.sin(t * 2 + x / 60) * h * .35; line(c, [[x - 3, y], [x + s, y - h], [x + 3, y]], i % 3 ? '#6fd15a' : '#b6ee72', 1.6); });
    each(22, (i) => { const q = loop(t * .18 + r(i), 1), x = r(i, 1) * W + Math.sin(t + i) * 18, y = floorY(i) - q * 90; c.globalAlpha = Math.sin(q * Math.PI); c.fillStyle = '#c9f58a'; c.beginPath(); c.ellipse(x, y, 4, 2, t * 2 + i, 0, TAU); c.fill(); }); c.globalAlpha = 1; },
  misty(c, t) { tint(c, 'rgba(255,180,225,.12)', HZ); each(20, (i) => glow(c, loop(r(i) * W + t * (8 + r(i, 3) * 14), W + 200) - 100, floorY(i) + Math.sin(t * .6 + i) * 6, 55 + r(i, 4) * 45, '255,200,235', .3));
    each(24, (i) => { c.fillStyle = `rgba(255,255,255,${Math.max(0, Math.sin(t * 2 + i * 7))})`; poly(c, r(i, 1) * W, floorY(i) - 12, 3, 4, 0, c.fillStyle); }); },
  psychic(c, t) { tint(c, 'rgba(160,60,230,.16)', HZ); each(3, (s) => each(4, (i) => { const q = loop(t * .3 + i / 4 + s * .13, 1), x = [175, 470, 360][s], y = [385, 215, 300][s]; oval(c, x, y, q * 170, q * 48, `rgba(240,130,255,${(1 - q) * .8})`, 2); }));
    each(26, (i) => { const q = loop(t * .25 + r(i), 1); poly(c, r(i, 1) * W, floorY(i) - q * 70, 3, 4, t + i, `rgba(255,170,250,${1 - q})`); }); }
};
const WEATHER = {
  rain(c, t) { tint(c, 'rgba(30,60,130,.14)'); each(170, (i) => { const y = loop(r(i, 1) * H + t * (620 + r(i, 2) * 240), H), x = loop(r(i) * W - y * .22, W); line(c, [[x, y], [x - 4, y + 17]], 'rgba(160,205,255,.6)', 1.2); });
    each(28, (i) => { const q = loop(t * 1.8 + r(i), 1); oval(c, r(i, 1) * W, floorY(i), q * 12, q * 3.5, `rgba(190,225,255,${1 - q})`, 1); }); },
  sun(c, t) { tint(c, 'rgba(255,170,30,.10)'); glow(c, 560, 20, 260 + Math.sin(t * 1.5) * 15, '255,220,110', .75);
    each(11, (i) => { const a = i / 11 * TAU + t * .08; c.fillStyle = 'rgba(255,230,140,.11)'; c.beginPath(); c.moveTo(560, 20); c.lineTo(560 + Math.cos(a) * 800, 20 + Math.sin(a) * 800); c.lineTo(560 + Math.cos(a + .14) * 800, 20 + Math.sin(a + .14) * 800); c.fill(); });
    each(30, (i) => { const q = loop(t * .22 + r(i), 1); glow(c, r(i, 1) * W + Math.sin(t * 3 + i) * 5, H - q * 260, 5, '255,210,90', Math.sin(q * Math.PI)); }); },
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
function pane(c, t, s, rgb, off) { const x = s.x + s.d * (105 + off), y = s.y - 45; each(12, (i) => { const hx = x + (i % 3) * 24 - 24, hy = y + Math.floor(i / 3) * 28 - 42 + (i % 3 % 2) * 14, g = Math.max(0, Math.sin(t * 3 - (hx + hy) / 40)); poly(c, hx, hy, 15, 6, 0, `rgba(${rgb},${.08 + g * .28})`, `rgba(${rgb},.75)`); }); }
const HAZARD = {
  spikes(c, t, s, n) { each(n * 5, (i) => { const x = s.x + (r(i, 5) - .5) * 190, y = s.y + (r(i, 6) - .3) * 26; poly(c, x, y, 8, 3, -Math.PI / 2, '#c9ced8', '#4a5060'); }); },
  toxicSpikes(c, t, s, n) { each(n * 5, (i) => { const x = s.x + (r(i, 8) - .5) * 180, y = s.y + (r(i, 9) - .3) * 26, q = loop(t * .8 + r(i), 1); poly(c, x, y, 8, 3, -Math.PI / 2, '#a14fd0', '#3d1260'); oval(c, x, y - 8 - q * 22, 2 + q * 2, 2 + q * 2, `rgba(210,130,255,${1 - q})`); }); },
  stickyWeb(c, t, s) { const col = 'rgba(245,250,255,.7)'; each(10, (i) => { const a = i * TAU / 10; line(c, [[s.x, s.y], [s.x + Math.cos(a) * 105, s.y + Math.sin(a) * 30]], col); }); each(4, (i) => oval(c, s.x, s.y, 25 + i * 24, 7 + i * 7, col, 1));
    const q = loop(t * .4, 1); c.fillStyle = `rgba(255,255,255,${1 - q})`; c.beginPath(); c.arc(s.x + Math.cos(t) * 60 * q, s.y + Math.sin(t) * 17 * q, 3, 0, TAU); c.fill(); }
};
const AIR = {
  tailwind(c, t, s) { each(12, (i) => { const q = loop(t * .9 + r(i), 1), x = s.x + s.d * (q * 260 - 140), y = s.y - 120 + r(i, 1) * 125, p = []; each(10, (k) => p.push([x - s.d * k * 8, y + Math.sin(k / 2.5 + t * 6 + i) * 5])); c.globalAlpha = Math.sin(q * Math.PI); line(c, p, '#bdf3ff', 2.5); if (i % 3 === 0) { c.fillStyle = '#fff'; c.beginPath(); c.ellipse(x + s.d * 8, y, 7, 2.5, Math.sin(t * 5 + i), 0, TAU); c.fill(); } }); c.globalAlpha = 1; },
  reflect(c, t, s) { pane(c, t, s, '255,150,120', 0); },
  lightScreen(c, t, s) { pane(c, t, s, '255,235,110', 16); },
  auroraVeil(c, t, s) { each(34, (i) => { const x = s.x - 130 + i * 8, h = 105 + Math.sin(t * 1.6 + i / 4) * 24, y = s.y - 130 + Math.sin(t + i / 6) * 9, g = c.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, `hsla(${160 + Math.sin(t + i / 5) * 90},95%,70%,0)`); g.addColorStop(.45, `hsla(${160 + Math.sin(t + i / 5) * 90},95%,70%,.3)`); g.addColorStop(1, 'hsla(200,95%,70%,0)'); c.fillStyle = g; c.fillRect(x, y, 8, h); }); },
  safeguard(c, t, s) { c.strokeStyle = 'rgba(140,255,170,.7)'; c.lineWidth = 2; c.beginPath(); c.ellipse(s.x, s.y, 120, 125, 0, Math.PI, TAU); c.stroke(); each(10, (i) => { const a = Math.PI + loop(t * .15 + i / 10, 1) * Math.PI; poly(c, s.x + Math.cos(a) * 120, s.y + Math.sin(a) * 125, 4, 4, t * 2, '#d8ffe0'); }); },
  mist(c, t, s) { each(8, (i) => glow(c, s.x + Math.sin(t * .5 + i * 2) * 100, s.y - 30 - r(i) * 60, 55, '230,245,255', .35)); },
  stealthRock(c, t, s) { each(7, (i) => { const a = i / 7 * TAU + t * .25, x = s.x + Math.cos(a) * 115, y = s.y - 55 + Math.sin(a) * 26 + Math.sin(t * 2 + i) * 5; poly(c, x, y, 9 + r(i) * 5, 5, r(i, 1) * 6, '#a98f68', '#4d3d28', 1.35); }); }
};
const PADS = [
  { x: 399, y: 215, rx: 58, ry: 17, rgb: '232,39,47' },
  { x: 546, y: 215, rx: 58, ry: 17, rgb: '232,39,47' },
  { x: 119, y: 406, rx: 82, ry: 24, rgb: '47,123,255' },
  { x: 301, y: 406, rx: 82, ry: 24, rgb: '47,123,255' }
];
function stadiumGround(c, t) {
  // Subtle perspective court boundary & mid-court line
  c.save();
  line(c, [[155, HZ + 6], [545, HZ + 6], [684, H - 6], [16, H - 6], [155, HZ + 6]], 'rgba(255,255,255,.16)', 2);
  line(c, [[94, 294], [606, 294]], 'rgba(255,255,255,.14)', 1.5);
  // Center-court Pokeball emblem
  const cx = 350, cy = 294, rx = 86, ry = 26;
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, Math.PI, TAU); c.fillStyle = 'rgba(232,39,47,.12)'; c.fill();
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI); c.fillStyle = 'rgba(226,238,255,.10)'; c.fill();
  oval(c, cx, cy, rx, ry, 'rgba(255,255,255,.22)', 2);
  line(c, [[cx - rx, cy], [cx - 18, cy]], 'rgba(255,255,255,.24)', 2);
  line(c, [[cx + 18, cy], [cx + rx, cy]], 'rgba(255,255,255,.24)', 2);
  c.beginPath(); c.ellipse(cx, cy, 18, 6.5, 0, 0, TAU); c.fillStyle = 'rgba(255,255,255,.24)'; c.fill();
  oval(c, cx, cy, 18, 6.5, 'rgba(255,255,255,.35)', 1.5);
  // Championship spotlights & pulsing ring halos around all 4 battle pads
  const pulse = 0.5 + 0.5 * Math.sin(t * 2.2);
  PADS.forEach((p, idx) => {
    const q = loop(t * .4 + idx * .25, 1);
    glow(c, p.x, p.y, p.rx * 1.4, p.rgb, 0.14 + 0.05 * pulse);
    oval(c, p.x, p.y, p.rx * (0.94 + q * 0.16), p.ry * (0.94 + q * 0.16), `rgba(${p.rgb},${(1 - q) * 0.28})`, 1.5);
  });
  c.restore();
}
function stadiumAir(c, t, hasWeather) {
  c.save();
  // Soft volumetric stadium floodlight cones from upper truss towers
  const beams = hasWeather ? 0.035 : 0.065;
  [[65, 22, 119, 408], [135, 18, 301, 408], [565, 18, 399, 215], [635, 22, 546, 215]].forEach(([x0, y0, tx, ty], idx) => {
    const sway = Math.sin(t * 0.7 + idx * 1.7) * 14;
    const g = c.createLinearGradient(x0, y0, tx + sway, ty);
    g.addColorStop(0, `rgba(210,232,255,${beams * 1.4})`);
    g.addColorStop(0.6, `rgba(180,215,255,${beams * 0.6})`);
    g.addColorStop(1, 'rgba(180,215,255,0)');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(x0 - 8, y0); c.lineTo(x0 + 8, y0); c.lineTo(tx + sway + 78, ty); c.lineTo(tx + sway - 78, ty); c.closePath(); c.fill();
  });
  // Crowd camera flashes along grandstand tiers (y: 108..178)
  each(16, (i) => {
    const ph = loop(t * (0.65 + r(i, 4) * 0.9) + r(i, 7) * 5, 1);
    if (ph > 0.12) return;
    const a = Math.sin((ph / 0.12) * Math.PI);
    const fx = 28 + r(i, 2) * (W - 56), fy = 110 + r(i, 3) * 66;
    glow(c, fx, fy, 11 * a + 2, '255,250,230', 0.75 * a);
    c.fillStyle = `rgba(255,255,255,${a})`;
    c.fillRect(fx - 1, fy - 1, 2, 2);
  });
  c.restore();
}
function paint(cv, t) {
  const c = cv.getContext('2d'), s = cv.__fx; c.clearRect(0, 0, W, H);
  const sides = (set) => ['own', 'foe'].forEach((k) => Object.keys(s[k]).forEach((n) => set[n] && set[n](c, t, SIDE[k], Number(s[k][n]) || 1)));
  if (s.layer === 'ground') { stadiumGround(c, t); if (TERRAIN[s.terrain]) TERRAIN[s.terrain](c, t); sides(HAZARD); return; }
  stadiumAir(c, t, !!s.weather);
  if (WEATHER[s.weather]) WEATHER[s.weather](c, t);
  sides(AIR); s.rooms.forEach((n) => ROOM[n] && ROOM[n](c, t));
}
function mount(cv, state, still) {
  if (!cv.getContext || !cv.getContext('2d')) return;
  cv.width = W; cv.height = H; cv.__fx = state;
  if (still || !root.requestAnimationFrame) { paint(cv, 2); return; }
  paint(cv, Date.now() / 1000 % 3600);
  const tick = () => { if (cv.isConnected) { paint(cv, Date.now() / 1000 % 3600); root.requestAnimationFrame(tick); } };
  root.requestAnimationFrame(tick);
}
const api = { mount, TERRAIN, WEATHER, ROOM, AIR, HAZARD };
if (typeof module === 'object' && module.exports) module.exports = api; else { root.Sim = root.Sim || {}; root.Sim.FieldFX = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
