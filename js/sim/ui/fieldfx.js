/**
 * Authentic Pokémon-style battlefield terrain, room, screen, side-condition, and weather overlays.
 * Stateless & seamlessly looping (6s exact period): every frame is a pure function of phase `u = loop(t / PERIOD, 1)`
 * so frame 0 and frame PERIOD match pixel-for-pixel with zero visible seam.
 */
(function (root) {
'use strict';

const W = 700, H = 394, HZ = 166, TAU = Math.PI * 2, PERIOD = 6.0;
const SIDE = {
  own: { x: 280, y: 344, d: 1, sx: 28, ex: 540 },
  foe: { x: 468, y: 204, d: -1, sx: 340, ex: 660 }
};

// Deterministic pseudo-random helper in [0, 1)
const r = (i, k) => {
  const v = Math.sin(i * 127.1 + (k || 0) * 311.7) * 43758.5453;
  return v - Math.floor(v);
};
const loop = (v, m) => ((v % m) + m) % m;
const phase = (t) => loop(t / PERIOD, 1);
const each = (n, f) => { for (let i = 0; i < n; i++) f(i); };
const floorY = (i) => HZ + 10 + r(i, 2) * (H - HZ - 14);

function line(c, pts, col, w) {
  c.strokeStyle = col; c.lineWidth = w || 1; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); pts.forEach((p, i) => (i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1]))); c.stroke();
}
function poly(c, x, y, rad, n, rot, fill, stroke, sy, lw) {
  c.beginPath();
  for (let i = 0; i < n; i++) {
    const a = rot + (i * TAU) / n;
    c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rad, y + Math.sin(a) * rad * (sy || 1));
  }
  c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = lw || 1.5; c.stroke(); }
}
function oval(c, x, y, rx, ry, col, w, rot) {
  c.strokeStyle = col; c.lineWidth = w || 1.5;
  c.beginPath(); c.ellipse(x, y, Math.max(0.1, rx), Math.max(0.1, ry), rot || 0, 0, TAU); c.stroke();
}
function glow(c, x, y, rad, rgb, a) {
  if (a <= 0 || rad <= 0) return;
  const g = c.createRadialGradient(x, y, 0, x, y, rad);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(0.55, `rgba(${rgb},${a * 0.38})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g;
  c.fillRect(x - rad, y - rad, rad * 2, rad * 2);
}
function tint(c, col, y) { c.fillStyle = col; c.fillRect(0, y || 0, W, H - (y || 0)); }
function star(c, x, y, ro, ri, pts, rot, fill, stroke) {
  c.beginPath();
  for (let i = 0; i < pts * 2; i++) {
    const a = rot + (i * Math.PI) / pts;
    const rad = i % 2 === 0 ? ro : ri;
    c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rad, y + Math.sin(a) * rad);
  }
  c.closePath();
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); }
}

// Court perspective trapezoid helper (preserves exact stadium battle ground plane)
function courtPath(c) {
  c.beginPath();
  c.moveTo(356, 174);
  c.lineTo(662, 178);
  c.lineTo(564, 418);
  c.lineTo(14, 434);
  c.closePath();
}

// ==================== 1. ELEMENTAL TERRAINS (4) ====================
const TERRAIN = {
  grassy(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    // Subtle lush emerald ground wash over lower arena
    const gg = c.createLinearGradient(0, HZ, 0, H);
    gg.addColorStop(0, 'rgba(34,197,94,0.06)');
    gg.addColorStop(0.35, 'rgba(34,197,94,0.18)');
    gg.addColorStop(1, 'rgba(21,128,61,0.24)');
    c.fillStyle = gg; c.fillRect(0, HZ, W, H - HZ);

    // Subtle organic green energy pulses spreading across the meadow floor
    each(4, (k) => {
      const q = loop(u * 2 + k / 4, 1);
      oval(c, 350, 300, 48 + q * 280, 14 + q * 82, `rgba(134,239,172,${Math.sin(q * Math.PI) * 0.28})`, 2.0);
    });

    // Sun-dappled meadow aura pulsing softly
    glow(c, 350, 300, 260, '110,235,120', 0.14 + 0.05 * Math.sin(ang * 2));

    // Lush multi-tone swaying grass blades scaled by perspective depth
    each(195, (i) => {
      const x = r(i, 1) * W, y = floorY(i);
      const depth = (y - HZ) / (H - HZ);
      const h = 7 + depth * 16;
      const sway = Math.sin(ang * 2 + x * 0.025 + y * 0.02) * h * 0.36;
      const col = i % 3 === 0 ? '#86efac' : i % 3 === 1 ? '#4ade80' : '#16a34a';
      c.strokeStyle = col; c.lineWidth = 1.3 + depth * 0.8;
      c.beginPath();
      c.moveTo(x - 2.5, y);
      c.quadraticCurveTo(x - 1 + sway * 0.4, y - h * 0.6, x + sway, y - h);
      c.moveTo(x + 2.5, y);
      c.quadraticCurveTo(x + 1 + sway * 0.4, y - h * 0.5, x + sway * 0.7 + 2, y - h * 0.82);
      c.stroke();
    });

    // Blooming tiny wildflowers (white, pink, yellow)
    each(28, (i) => {
      const x = r(i, 4) * W, y = floorY(i);
      const sway = Math.sin(ang * 2 + i) * 2.5;
      const col = i % 3 === 0 ? '#fef08a' : i % 3 === 1 ? '#fbcfe8' : '#e0f2fe';
      c.fillStyle = col;
      c.beginPath(); c.arc(x + sway, y - 6, 3.2, 0, TAU); c.fill();
      c.fillStyle = '#facc15';
      c.beginPath(); c.arc(x + sway, y - 6, 1.3, 0, TAU); c.fill();
    });

    // Drifting leaves & floating golden pollen motes (exact periodic wrap)
    each(24, (i) => {
      const q = loop(u + r(i, 7), 1);
      const x = loop(r(i, 1) * W + Math.sin(ang * 2 + i * 1.4) * 26, W);
      const y = floorY(i) - q * 110;
      c.globalAlpha = Math.sin(q * Math.PI) * 0.9;
      if (i % 3 === 0) {
        c.fillStyle = '#fef08a';
        c.beginPath(); c.arc(x, y, 2.1, 0, TAU); c.fill();
      } else {
        c.fillStyle = i % 2 ? '#86efac' : '#4ade80';
        c.beginPath(); c.ellipse(x, y, 5, 2.3, ang * 2 + i, 0, TAU); c.fill();
      }
    });
    c.globalAlpha = 1;
    c.restore();
  },

  electric(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    // Glowing golden-yellow electric ground wash
    const eg = c.createLinearGradient(0, HZ, 0, H);
    eg.addColorStop(0, 'rgba(250,204,21,0.06)');
    eg.addColorStop(0.5, 'rgba(250,204,21,0.16)');
    eg.addColorStop(1, 'rgba(234,179,8,0.22)');
    c.fillStyle = eg; c.fillRect(0, HZ, W, H - HZ);

    // Organic pulsing golden energy rings across the floor (no rigid grid lines)
    each(4, (k) => {
      const q = loop(u * 2 + k / 4, 1);
      oval(c, 350, 300, 52 + q * 285, 16 + q * 84, `rgba(253,224,71,${Math.sin(q * Math.PI) * 0.34})`, 2.0);
    });
    glow(c, 350, 300, 240, '250,204,21', 0.12 + 0.05 * Math.sin(ang * 3));

    // Occasional crackling surface lightning arcs jumping between floor nodes
    each(14, (i) => {
      const slot = Math.floor(loop(u * 6 + r(i, 5), 1) * 12);
      if (slot > 2) return;
      const alpha = Math.sin((slot + 0.5) / 3 * Math.PI);
      const x = 45 + r(i, 1) * (W - 90), y = floorY(i), pts = [];
      each(6, (k) => pts.push([x + k * 14, y + (r(i * 11 + k, 3) - 0.5) * 18]));
      line(c, pts, `rgba(250,204,21,${0.55 * alpha})`, 4.8);
      line(c, pts, `rgba(255,254,230,${0.95 * alpha})`, 1.6);
    });

    // Pulsing golden hexagon circuit nodes
    each(11, (i) => {
      const x = 60 + r(i, 3) * (W - 120), y = floorY(i);
      const a = 0.5 + 0.5 * Math.sin(ang * 3 + i * 1.3);
      poly(c, x, y, 10 + a * 6, 6, 0, `rgba(254,240,138,${a * 0.2})`, `rgba(254,249,195,${a * 0.65})`, 0.42, 1.4);
    });

    // Rising golden electric sparks
    each(32, (i) => {
      const q = loop(u * 2 + r(i, 9), 1);
      const x = r(i, 1) * W, y = floorY(i) - q * 44;
      c.globalAlpha = Math.sin(q * Math.PI);
      c.fillStyle = i % 2 ? '#fef08a' : '#ffffff';
      c.fillRect(x, y, 2.5, 6);
    });
    c.globalAlpha = 1;
    c.restore();
  },

  psychic(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    // Mystical pink-purple floor wash
    const pg = c.createLinearGradient(0, HZ, 0, H);
    pg.addColorStop(0, 'rgba(168,85,247,0.08)');
    pg.addColorStop(0.5, 'rgba(232,121,249,0.18)');
    pg.addColorStop(1, 'rgba(126,34,206,0.24)');
    c.fillStyle = pg; c.fillRect(0, HZ, W, H - HZ);

    // Periodically expanding circular psionic energy ripples across field
    each(3, (s) => each(4, (i) => {
      const q = loop(u * 2 + i / 4 + s * 0.16, 1);
      const cx = [210, 488, 350][s], cy = [372, 212, 294][s];
      oval(c, cx, cy, q * 180, q * 50, `rgba(244,114,182,${(1 - q) * 0.82})`, 2.2);
      oval(c, cx, cy, q * 150, q * 41, `rgba(216,180,254,${(1 - q) * 0.5})`, 1.2);
    }));

    // Rotating translucent sacred geometry at center court
    poly(c, 350, 294, 104, 6, ang, null, 'rgba(232,121,249,0.48)', 0.34, 1.8);
    poly(c, 350, 294, 76, 6, -ang, null, 'rgba(192,132,252,0.58)', 0.34, 1.6);
    each(8, (i) => {
      const a = (i / 8) * TAU + ang;
      poly(c, 350 + Math.cos(a) * 116, 294 + Math.sin(a) * 35, 6.5, 4, -ang * 2, 'rgba(249,168,212,0.65)', '#ffffff', 1, 1);
    });

    // Subtle levitating geometric energy fragments & sparkles
    each(30, (i) => {
      const q = loop(u + r(i, 6), 1);
      const x = r(i, 1) * W + Math.sin(ang * 2 + i) * 10;
      const y = floorY(i) - q * 92;
      const a = Math.sin(q * Math.PI);
      poly(c, x, y, 3.8 + (i % 2) * 1.5, i % 3 === 0 ? 3 : 4, ang * 2 + i, `rgba(244,114,182,${a * 0.85})`, `rgba(255,255,255,${a * 0.7})`, 1, 0.8);
    });
    c.restore();
  },

  misty(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    // Soft pastel pink-purple ground veil
    const mg = c.createLinearGradient(0, HZ, 0, H);
    mg.addColorStop(0, 'rgba(249,168,212,0.08)');
    mg.addColorStop(0.5, 'rgba(245,208,254,0.2)');
    mg.addColorStop(1, 'rgba(232,121,249,0.2)');
    c.fillStyle = mg; c.fillRect(0, HZ, W, H - HZ);

    // Gentle undulating pastel silk fog bands flowing smoothly across field
    each(5, (band) => {
      const baseY = HZ + 24 + band * 44;
      c.beginPath(); c.moveTo(0, baseY + 34);
      for (let x = 0; x <= W; x += 28) {
        const yOff = Math.sin(x * 0.018 + ang * (band % 2 ? 1 : -1) + band * 1.1) * 11;
        c.lineTo(x, baseY + yOff);
      }
      c.lineTo(W, baseY + 46); c.lineTo(0, baseY + 46); c.closePath();
      c.fillStyle = band % 2 ? 'rgba(255,215,245,0.2)' : 'rgba(230,190,255,0.18)';
      c.fill();
    });

    // Soft rolling magical mist puffs
    each(18, (i) => {
      const q = loop(u + r(i, 3), 1);
      const x = q * (W + 220) - 110;
      const y = floorY(i) + Math.sin(ang * 2 + i) * 8;
      glow(c, x, y, 56 + r(i, 4) * 38, i % 2 ? '255,210,245' : '225,185,255', 0.28);
    });

    // Tiny sparkling pastel star motes
    each(32, (i) => {
      const a = 0.5 + 0.5 * Math.sin(ang * 3 + i * 2.1);
      star(c, r(i, 1) * W, floorY(i) - 16 - r(i, 5) * 40, 3.8 + a * 2.2, 1.3, 4, ang + i, `rgba(255,255,255,${a * 0.92})`, `rgba(249,168,212,${a * 0.7})`);
    });
    c.restore();
  }
};

// ==================== 2. WEATHER EFFECTS (8) ====================
const WEATHER = {
  sun(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    tint(c, 'rgba(255,180,50,0.10)');
    glow(c, 560, 18, 260 + Math.sin(ang) * 18, '255,220,110', 0.72);
    // Warm sunlit rays slowly rotating
    each(12, (i) => {
      const a = (i / 12) * TAU + ang * 0.5;
      c.fillStyle = 'rgba(255,235,150,0.11)';
      c.beginPath(); c.moveTo(560, 18);
      c.lineTo(560 + Math.cos(a) * 850, 18 + Math.sin(a) * 850);
      c.lineTo(560 + Math.cos(a + 0.14) * 850, 18 + Math.sin(a + 0.14) * 850);
      c.closePath(); c.fill();
    });
    // Rising warm shimmer motes
    each(28, (i) => {
      const q = loop(u + r(i, 2), 1);
      glow(c, r(i, 1) * W + Math.sin(ang * 2 + i) * 10, H - q * 290, 5, '255,215,95', Math.sin(q * Math.PI) * 0.8);
    });
    c.restore();
  },

  harshsun(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    tint(c, 'rgba(235,70,15,0.20)');
    glow(c, 540, 14, 340 + Math.sin(ang * 2) * 26, '255,120,40', 0.9);
    glow(c, 540, 14, 190 + Math.sin(ang * 3) * 16, '255,245,180', 0.95);
    each(16, (i) => {
      const a = (i / 16) * TAU + ang;
      c.fillStyle = i % 2 ? 'rgba(255,160,60,0.16)' : 'rgba(255,235,140,0.14)';
      c.beginPath(); c.moveTo(540, 14);
      c.lineTo(540 + Math.cos(a) * 900, 14 + Math.sin(a) * 900);
      c.lineTo(540 + Math.cos(a + 0.11) * 900, 14 + Math.sin(a + 0.11) * 900);
      c.closePath(); c.fill();
    });
    // Subtle shimmering heat distortion bands rising near ground
    each(5, (b) => {
      const q = loop(u * 2 + b / 5, 1);
      const y = H - 16 - q * 160;
      c.strokeStyle = `rgba(255,215,140,${Math.sin(q * Math.PI) * 0.18})`;
      c.lineWidth = 4;
      c.beginPath();
      for (let x = 0; x <= W; x += 40) {
        const dy = Math.sin(x * 0.03 + ang * 3 + b) * 4;
        if (x === 0) c.moveTo(x, y + dy); else c.lineTo(x, y + dy);
      }
      c.stroke();
    });
    each(44, (i) => {
      const q = loop(u * 2 + r(i, 3), 1);
      glow(c, r(i, 1) * W + Math.sin(ang * 3 + i) * 14, H - q * 350, 5.5 + r(i, 2) * 3, i % 2 ? '255,110,40' : '255,220,90', Math.sin(q * Math.PI) * 0.85);
    });
    c.restore();
  },

  rain(c, t) {
    const u = phase(t);
    c.save();
    tint(c, 'rgba(28,58,128,0.14)');
    each(165, (i) => {
      const speed = 3 + (i % 3); // integer loops per PERIOD for exact seam match
      const y = loop(r(i, 1) * H + u * H * speed, H);
      const x = loop(r(i, 2) * W - y * 0.22, W);
      line(c, [[x, y], [x - 4.5, y + 18]], 'rgba(170,215,255,0.62)', 1.2);
    });
    // Ground ripple splashes
    each(28, (i) => {
      const q = loop(u * 3 + r(i, 4), 1);
      oval(c, r(i, 1) * W, floorY(i), q * 13, q * 3.8, `rgba(195,230,255,${(1 - q) * 0.85})`, 1.1);
    });
    c.restore();
  },

  heavyrain(c, t) {
    const u = phase(t);
    c.save();
    tint(c, 'rgba(10,26,68,0.30)');
    // Occasional distant sheet-lightning pulse (deterministic inside cycle)
    const flash = (u > 0.28 && u < 0.305) || (u > 0.72 && u < 0.745);
    if (flash) tint(c, 'rgba(210,235,255,0.28)');
    each(260, (i) => {
      const speed = 4 + (i % 3);
      const y = loop(r(i, 1) * H + u * H * speed, H);
      const x = loop(r(i, 2) * W - y * 0.3, W);
      line(c, [[x, y], [x - 7.5, y + 26]], i % 3 ? 'rgba(145,200,255,0.78)' : 'rgba(225,242,255,0.9)', i % 4 ? 1.7 : 2.3);
    });
    each(44, (i) => {
      const q = loop(u * 4 + r(i, 5), 1);
      oval(c, r(i, 1) * W, floorY(i), q * 18, q * 5.2, `rgba(195,230,255,${(1 - q) * 0.9})`, 1.4);
    });
    c.restore();
  },

  sand(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    tint(c, 'rgba(195,148,72,0.22)');
    // Swirling translucent sand fog banks
    each(12, (i) => {
      const q = loop(u * 2 + r(i, 2), 1);
      const x = q * (W + 300) - 150;
      const y = 120 + r(i, 1) * 260 + Math.sin(ang * 2 + i) * 14;
      glow(c, x, y, 108, '215,172,100', 0.24);
    });
    // Whipping sand streaks
    each(240, (i) => {
      const speed = 3 + (i % 3);
      const x = loop(r(i, 2) * W + u * W * speed, W);
      const y = r(i, 1) * H + Math.sin(x * 0.025 + i) * 10;
      line(c, [[x, y], [x + 5 + r(i, 3) * 10, y + 1.2]], i % 4 ? 'rgba(235,200,130,0.76)' : 'rgba(130,92,46,0.78)', 1.4);
    });
    c.restore();
  },

  snow(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    tint(c, 'rgba(185,220,255,0.11)');
    each(130, (i) => {
      const s = 1.2 + r(i, 2) * 2.5;
      const y = loop(r(i, 1) * H + u * H * (1 + (i % 2)), H);
      const x = loop(r(i, 3) * W + Math.sin(ang * 2 + i) * 22, W);
      if (i % 8) {
        c.fillStyle = 'rgba(255,255,255,0.88)';
        c.beginPath(); c.arc(x, y, s, 0, TAU); c.fill();
      } else {
        // Delicate crystalline snowflake
        each(3, (k) => {
          const a = (k * TAU) / 6 + ang;
          line(c, [[x - Math.cos(a) * 6, y - Math.sin(a) * 6], [x + Math.cos(a) * 6, y + Math.sin(a) * 6]], '#ffffff', 1.1);
        });
      }
    });
    c.restore();
  },

  hail(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    tint(c, 'rgba(120,165,215,0.15)');
    each(58, (i) => {
      const q = loop(u * 3 + r(i, 1), 1);
      const gy = floorY(i), x = r(i, 2) * W;
      const y = q < 0.72 ? (q / 0.72) * gy : gy - Math.sin(((q - 0.72) / 0.28) * Math.PI) * 18;
      poly(c, x - q * 24, y, 3.2 + r(i, 4) * 3, 6, ang * 3 + i, '#dff2ff', '#7fb4e0', 1, 1.1);
    });
    c.restore();
  },

  strongwinds(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    tint(c, 'rgba(45,195,180,0.09)');
    each(22, (i) => {
      const q = loop(u * 2 + r(i, 2), 1);
      const x = q * (W + 280) - 140;
      const y = 24 + r(i, 1) * (H - 48);
      const pts = [];
      each(14, (k) => pts.push([x + k * 9, y + Math.sin(k * 0.35 + ang * 3 + i) * 9]));
      line(c, pts, i % 2 ? 'rgba(170,255,235,0.58)' : 'rgba(224,242,254,0.48)', 2.1);
    });
    c.restore();
  }
};

// ==================== 3. ROOM EFFECTS (3 + GRAVITY) ====================
const ROOM = {
  trickRoom(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    const a = 0.28 + Math.sin(ang * 2) * 0.08;
    const pink = `rgba(244,114,182,${a + 0.14})`;
    const X = 94, Y = 66;
    // Subtle purple-pink spatial distortion wash
    tint(c, `rgba(147,51,234,${0.08 + 0.03 * Math.sin(ang)})`);
    // Inverted perspective corner convergence struts
    [[0, 0], [W, 0], [W, H], [0, H]].forEach((p) => {
      line(c, [p, [p[0] ? W - X : X, p[1] ? H - Y : Y]], pink, 2);
    });
    // Expanding/inverted dimensional frames looping seamlessly
    each(5, (i) => {
      const q = 1 - loop(u + i / 5, 1);
      c.strokeStyle = `rgba(90,230,255,${0.56 * (1 - q * 0.5)})`;
      c.lineWidth = 2;
      c.strokeRect(X * q, Y * q, W - 2 * X * q, H - 2 * Y * q);
    });
    // Floating rotating diamonds rising upward (reversed spatial feel)
    each(14, (i) => {
      const q = loop(u + r(i, 3), 1);
      const x = r(i, 1) * W, y = H - q * H;
      poly(c, x, y, 8.5, 4, -ang * 2 - i, 'rgba(244,114,182,0.14)', pink, 1, 1.4);
    });
    c.restore();
  },

  wonderRoom(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    tint(c, 'rgba(67,56,202,0.12)');
    // Shifting reflective blue-purple diamond lattice
    each(40, (i) => {
      const x = (i % 8) * 100 + (Math.floor(i / 8) % 2) * 50;
      const y = Math.floor(i / 8) * 98 + 22;
      const s = Math.sin(ang * 2 - (x + y) / 140);
      const flip = (i + Math.floor(u * 4)) % 2;
      poly(c, x, y, 16 + s * 9, 4, 0, null, flip ? 'rgba(56,189,248,0.44)' : 'rgba(192,132,252,0.44)', 1, 1.6);
    });
    // Rotating spatial rings suggesting swapped defenses
    oval(c, W * 0.5, H * 0.52, 165, 58, 'rgba(96,165,250,0.4)', 2, Math.sin(ang) * 0.14);
    oval(c, W * 0.5, H * 0.52, 128, 44, 'rgba(192,132,252,0.4)', 1.6, -Math.sin(ang) * 0.18);
    c.restore();
  },

  magicRoom(c, t) {
    const u = phase(t), ang = u * TAU;
    c.save();
    tint(c, 'rgba(107,33,168,0.11)');
    // Twin glowing circular rune barriers around both sides
    [[190, 344, 130], [492, 186, 92]].forEach(([x, y, R], n) => {
      const dir = n ? -1 : 1;
      each(3, (i) => {
        oval(c, x, y, R - i * 16, (R - i * 16) * 0.34, `rgba(216,180,254,${0.55 - i * 0.1})`, 1.8);
      });
      // Floating magical runes orbiting the rings
      each(10, (i) => {
        const a = (i / 10) * TAU + ang * dir;
        poly(c, x + Math.cos(a) * (R - 8), y + Math.sin(a) * (R - 8) * 0.34, 6.2, 3 + (i % 3), a, 'rgba(192,132,252,0.28)', '#f3e8ff', 1, 1.2);
      });
    });
    // Rising purple magical rune sparkles
    each(22, (i) => {
      const q = loop(u + r(i, 4), 1);
      const a = Math.sin(q * Math.PI);
      star(c, r(i, 1) * W, H - q * H, 4.8, 1.8, 4, ang * 2 + i, `rgba(233,213,255,${a * 0.9})`, `rgba(168,85,247,${a * 0.6})`);
    });
    c.restore();
  },

  gravity(c, t) {
    const u = phase(t);
    c.save();
    tint(c, 'rgba(42,12,72,0.20)');
    // Downward-moving purple energy streaks compressing atmosphere
    each(48, (i) => {
      const q = loop(u * 2 + r(i, 2), 1);
      const y = q * q * H;
      const x = r(i, 1) * W;
      line(c, [[x, y - 14 - q * 44], [x, y]], `rgba(192,132,252,${q * 0.72})`, 2.0);
    });
    // Compressing concentric floor gravity waves
    each(4, (i) => {
      const q = 1 - loop(u * 2 + i / 4, 1);
      oval(c, W / 2, 326, q * 390, q * 102, `rgba(168,85,247,${(1 - q) * 0.78})`, 2.8);
    });
    c.restore();
  }
};

// ==================== 4. SCREENS & SIDE CONDITIONS ====================
function drawScreen(c, t, s, rgb, offY, style) {
  const u = phase(t), ang = u * TAU;
  // Span full width across both allied Pokemon just like Aurora Veil
  const x = s.x;
  const y = s.y - (s.d > 0 ? 64 : 40) + (offY || 0);
  const wSpan = s.d > 0 ? 310 : 255;
  const hSpan = s.d > 0 ? 114 : 90;
  const left = x - wSpan * 0.5, right = x + wSpan * 0.5;
  const top = y - hSpan * 0.5, bot = y + hSpan * 0.5;
  c.save();
  // Translucent beveled shield curtain spanning both Pokemon
  const gP = c.createLinearGradient(0, top, 0, bot);
  gP.addColorStop(0, `rgba(${rgb},0.02)`);
  gP.addColorStop(0.28, `rgba(${rgb},${0.16 + 0.06 * Math.sin(ang * 2)})`);
  gP.addColorStop(0.68, `rgba(${rgb},${0.24 + 0.06 * Math.sin(ang * 2 + 1)})`);
  gP.addColorStop(1, `rgba(${rgb},0.04)`);
  c.fillStyle = gP;
  c.beginPath();
  c.moveTo(left, bot);
  c.lineTo(left + 12, top);
  c.lineTo(right - 12, top);
  c.lineTo(right, bot);
  c.closePath();
  c.fill();

  // Glowing side frame anchors & top energy rail
  line(c, [[left, bot], [left + 12, top]], `rgba(${rgb},0.92)`, 2.8);
  line(c, [[right, bot], [right - 12, top]], `rgba(${rgb},0.92)`, 2.8);
  line(c, [[left + 12, top], [right - 12, top]], `rgba(${rgb},0.65)`, 1.8);
  line(c, [[left, bot], [right, bot]], `rgba(${rgb},0.72)`, 2.2);

  // Diagonal shimmer sweep traveling smoothly across full barrier
  const sweep = loop(u * 2, 1);
  if (style === 'reflect') {
    // Rich interlocking hexagonal crystal honeycomb across both allies
    const cols = 10, rows = 4;
    const cellW = (wSpan - 32) / cols, cellH = (hSpan - 18) / rows;
    each(cols * rows, (i) => {
      const col = i % cols, row = Math.floor(i / cols);
      const cx = left + 16 + (col + 0.5) * cellW + (row % 2 ? cellW * 0.45 : 0);
      if (cx > right - 14) return;
      const cy = top + 12 + (row + 0.5) * cellH;
      const wave = 0.5 + 0.5 * Math.sin(ang * 2 - (cx + cy) / 42);
      const sheen = Math.max(0, 1 - Math.abs(((cx - left) / wSpan) - sweep) * 4.5);
      poly(c, cx, cy, Math.min(cellW, cellH) * 0.56, 6, 0,
        `rgba(${rgb},${0.08 + wave * 0.18 + sheen * 0.3})`,
        sheen > 0.35 ? '#fffef0' : `rgba(${rgb},${0.68 + wave * 0.25})`, 1, 1.25);
    });
    // Rising crystalline sparkles
    each(12, (k) => {
      const q = loop(u * 2 + k / 12, 1);
      star(c, left + 18 + (k / 11) * (wSpan - 36), bot - q * hSpan, 4.2, 1.4, 4, ang * 2 + k, '#fef9c3', `rgba(${rgb},0.85)`);
    });
  } else {
    // Shimmering undulating horizontal light waves spanning both allies
    each(7, (k) => {
      const wy = top + 10 + (k / 6) * (hSpan - 20);
      const pts = [];
      const pad = 12 - (k / 6) * 10;
      each(18, (j) => {
        const px = left + pad + (j / 17) * (wSpan - pad * 2);
        pts.push([px, wy + Math.sin(ang * 3 + j * 0.55 + k * 0.9) * 3.8]);
      });
      const pulse = 0.42 + 0.38 * (0.5 + 0.5 * Math.sin(ang * 2 + k * 0.7));
      line(c, pts, `rgba(${rgb},${pulse})`, k % 2 ? 1.8 : 2.5);
    });
    // Translucent vertical light sheen sweep
    const sx = left + sweep * wSpan;
    const sg = c.createLinearGradient(sx - 26, 0, sx + 26, 0);
    sg.addColorStop(0, `rgba(${rgb},0)`);
    sg.addColorStop(0.5, 'rgba(224,242,254,0.34)');
    sg.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = sg; c.fillRect(Math.max(left, sx - 26), top, Math.min(52, right - Math.max(left, sx - 26)), hSpan);
    // Glowing rising protective star motes
    each(14, (k) => {
      const q = loop(u * 2 + k / 14, 1);
      const px = left + 20 + ((k * 37) % Math.max(1, Math.round(wSpan - 40)));
      star(c, px, bot - q * hSpan, 4.4, 1.5, 4, ang * 2 + k, '#e0f2fe', `rgba(${rgb},0.88)`);
    });
  }
  c.restore();
}

const AIR = {
  // Golden Reflect barrier spanning both allies (physical defense)
  reflect(c, t, s) { drawScreen(c, t, s, '250,204,21', 0, 'reflect'); },
  // Pale blue Light Screen barrier spanning both allies (special defense)
  lightScreen(c, t, s) { drawScreen(c, t, s, '125,211,252', -6, 'light'); },
  // Aurora Veil: blue/cyan/purple/pink translucent curtain
  auroraVeil(c, t, s) {
    const u = phase(t), ang = u * TAU;
    c.save();
    each(38, (i) => {
      const x = s.x - 140 + i * 7.5;
      const h = 114 + Math.sin(ang * 2 + i / 3.4) * 24;
      const y = s.y - 128 + Math.sin(ang + i / 4.8) * 10;
      const g = c.createLinearGradient(0, y, 0, y + h);
      const hue = 195 + Math.sin(ang * 2 + i / 4.2) * 85; // blue/cyan/purple/pink palette
      g.addColorStop(0, `hsla(${hue},95%,74%,0)`);
      g.addColorStop(0.42, `hsla(${hue},95%,74%,0.38)`);
      g.addColorStop(0.78, `hsla(${hue + 40},90%,78%,0.24)`);
      g.addColorStop(1, 'hsla(210,95%,72%,0)');
      c.fillStyle = g; c.fillRect(x, y, 8.2, h);
    });
    each(12, (i) => {
      const q = loop(u * 2 + i / 12, 1);
      star(c, s.x + (i - 5.5) * 24, s.y - 18 - q * 92, 4.8, 1.6, 4, ang * 2 + i, `rgba(224,242,254,${Math.sin(q * Math.PI) * 0.92})`, '#a78bfa');
    });
    c.restore();
  },
  // Safeguard: full-width golden protective dome & shimmering ward aura spanning both allies
  safeguard(c, t, s) {
    const u = phase(t), ang = u * TAU;
    const rx = s.d > 0 ? 168 : 138;
    const ry = s.d > 0 ? 132 : 104;
    c.save();
    // Translucent soft golden protective veil fill
    const dg = c.createRadialGradient(s.x, s.y - ry * 0.25, rx * 0.15, s.x, s.y, rx);
    dg.addColorStop(0, `rgba(254,249,195,${0.04 + 0.02 * Math.sin(ang * 2)})`);
    dg.addColorStop(0.7, `rgba(253,224,71,${0.12 + 0.04 * Math.sin(ang * 2)})`);
    dg.addColorStop(1, 'rgba(245,158,11,0.0)');
    c.fillStyle = dg;
    c.beginPath(); c.ellipse(s.x, s.y, rx, ry, 0, Math.PI, TAU); c.closePath(); c.fill();
    // Outer & inner luminous golden ward arches
    c.strokeStyle = `rgba(253,224,71,${0.66 + 0.16 * Math.sin(ang * 2)})`;
    c.lineWidth = 2.6;
    c.beginPath(); c.ellipse(s.x, s.y, rx, ry, 0, Math.PI, TAU); c.stroke();
    c.strokeStyle = `rgba(254,249,195,${0.44 + 0.14 * Math.sin(ang * 2 + 1)})`;
    c.lineWidth = 1.4;
    c.beginPath(); c.ellipse(s.x, s.y, rx * 0.9, ry * 0.88, 0, Math.PI, TAU); c.stroke();
    // Ground rim pulse spanning both allies
    oval(c, s.x, s.y - 2, rx * 0.98, 22, `rgba(253,224,71,${0.32 + 0.14 * Math.sin(ang * 2)})`, 1.8);
    // Flowing golden ward sparkles orbiting the full arch
    each(16, (i) => {
      const a = Math.PI + loop(u + i / 16, 1) * Math.PI;
      star(c, s.x + Math.cos(a) * rx, s.y + Math.sin(a) * ry, 5.2, 1.8, 4, ang * 2 + i, '#fef9c3', '#f59e0b');
    });
    // Gentle rising protective motes inside the dome
    each(10, (i) => {
      const q = loop(u * 2 + i / 10, 1);
      const px = s.x + Math.sin(i * 1.9) * (rx * 0.72);
      const py = s.y - 8 - q * (ry * 0.82);
      star(c, px, py, 3.6, 1.2, 4, ang * 2 + i, `rgba(254,249,195,${Math.sin(q * Math.PI) * 0.85})`, '#eab308');
    });
    c.restore();
  },
  // Mist: thin white-blue fog undulating around protected side
  mist(c, t, s) {
    const u = phase(t), ang = u * TAU;
    c.save();
    each(10, (i) => {
      const ox = Math.sin(ang + i * 1.3) * 102;
      const oy = -26 - r(i, 2) * 64 + Math.cos(ang * 2 + i) * 6;
      glow(c, s.x + ox, s.y + oy, 54 + r(i, 3) * 18, i % 2 ? '224,242,254' : '241,245,249', 0.32);
    });
    c.restore();
  },
  // Tailwind: continuous directional wind currents + swirling leaves
  tailwind(c, t, s) {
    const u = phase(t), ang = u * TAU;
    c.save();
    each(14, (i) => {
      const q = loop(u * 3 + r(i, 1), 1);
      const x = s.x + s.d * (q * 280 - 140);
      const y = s.y - 115 + r(i, 2) * 122;
      const pts = [];
      each(10, (k) => pts.push([x - s.d * k * 8, y + Math.sin(k * 0.42 + ang * 3 + i) * 5]));
      c.globalAlpha = Math.sin(q * Math.PI);
      line(c, pts, '#bae6fd', 2.4);
      if (i % 3 === 0) {
        c.fillStyle = i % 2 ? '#86efac' : '#f0fdf4';
        c.beginPath(); c.ellipse(x + s.d * 8, y, 6.5, 2.8, Math.sin(ang * 3 + i), 0, TAU); c.fill();
      }
    });
    c.globalAlpha = 1;
    c.restore();
  },
  // Lucky Chant: small golden stars and sparkling lucky symbols on protected side
  luckyChant(c, t, s) {
    const u = phase(t), ang = u * TAU;
    c.save();
    each(14, (i) => {
      const q = loop(u + r(i, 2), 1);
      const a = (i / 14) * TAU + ang;
      const x = s.x + Math.cos(a) * 108;
      const y = s.y - 36 - q * 74 + Math.sin(a) * 20;
      const al = Math.sin(q * Math.PI);
      star(c, x, y, 6.2, 2.2, 5, ang * 2 + i, `rgba(254,240,138,${al})`, `rgba(245,158,11,${al * 0.85})`);
    });
    oval(c, s.x, s.y - 8, 114, 34, `rgba(253,224,71,${0.32 + 0.14 * Math.sin(ang * 2)})`, 1.8);
    c.restore();
  },
  // Stealth Rock: orbiting 3D faceted floating boulders with ground shadows & glowing edges
  stealthRock(c, t, s) {
    const u = phase(t), ang = u * TAU;
    c.save();
    const rx = s.d > 0 ? 150 : 124, ry = s.d > 0 ? 34 : 26;
    each(7, (i) => {
      const a = (i / 7) * TAU + ang;
      const depth = 0.78 + 0.28 * Math.sin(a);
      const x = s.x + Math.cos(a) * rx;
      const y = s.y - 46 + Math.sin(a) * ry + Math.sin(ang * 2 + i) * 5.5;
      const sz = (10 + r(i, 1) * 5.5) * depth;
      // Soft ground contact shadow below each floating stone
      c.fillStyle = 'rgba(0,0,0,0.28)';
      c.beginPath(); c.ellipse(x, s.y + Math.sin(a) * 14, sz * 0.85, sz * 0.26, 0, 0, TAU); c.fill();
      c.save(); c.translate(x, y); c.rotate(Math.sin(ang + i * 1.4) * 0.28);
      const pts = [[0, -sz * 1.25], [sz * 0.78, -sz * 0.3], [sz * 0.62, sz * 0.85], [0, sz * 1.1], [-sz * 0.68, sz * 0.72], [-sz * 0.8, -sz * 0.35]];
      // Lit left facet
      c.fillStyle = '#d6b685';
      c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); c.lineTo(0, 0); c.lineTo(pts[4][0], pts[4][1]); c.lineTo(pts[5][0], pts[5][1]); c.closePath(); c.fill();
      // Mid bottom facet
      c.fillStyle = '#92724b';
      c.beginPath(); c.moveTo(0, 0); c.lineTo(pts[2][0], pts[2][1]); c.lineTo(pts[3][0], pts[3][1]); c.lineTo(pts[4][0], pts[4][1]); c.closePath(); c.fill();
      // Shaded right facet
      c.fillStyle = '#57422c';
      c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); c.lineTo(pts[1][0], pts[1][1]); c.lineTo(pts[2][0], pts[2][1]); c.lineTo(0, 0); c.closePath(); c.fill();
      // Subtle amber rim highlight
      c.strokeStyle = 'rgba(254,240,138,0.62)'; c.lineWidth = 1.1;
      c.beginPath(); pts.forEach(([px, py], k) => (k ? c.lineTo(px, py) : c.moveTo(px, py))); c.closePath(); c.stroke();
      c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); c.lineTo(0, 0); c.lineTo(pts[3][0], pts[3][1]); c.stroke();
      c.restore();
    });
    c.restore();
  }
};

// ==================== 5. ENTRY HAZARDS ====================
function draw3DSpike(c, x, y, h, w, lightCol, midCol, darkCol, rimCol) {
  // Ground shadow
  c.fillStyle = 'rgba(0,0,0,0.34)';
  c.beginPath(); c.ellipse(x + 2, y + 2, w * 1.15, w * 0.36, 0, 0, TAU); c.fill();
  // Lit left facet
  c.fillStyle = lightCol;
  c.beginPath(); c.moveTo(x, y - h); c.lineTo(x - w, y + 1); c.lineTo(x, y + 3); c.closePath(); c.fill();
  // Shaded right facet
  c.fillStyle = darkCol;
  c.beginPath(); c.moveTo(x, y - h); c.lineTo(x + w, y + 1); c.lineTo(x, y + 3); c.closePath(); c.fill();
  // Crisp center bevel ridge
  c.strokeStyle = rimCol || '#ffffff'; c.lineWidth = 1.15;
  c.beginPath(); c.moveTo(x, y - h); c.lineTo(x, y + 3); c.stroke();
  // Subtle lower rim highlight
  if (midCol) {
    c.strokeStyle = midCol; c.lineWidth = 0.85;
    c.beginPath(); c.moveTo(x - w, y + 1); c.lineTo(x, y - h); c.lineTo(x + w, y + 1); c.stroke();
  }
}

const HAZARD = {
  // 3D beveled metallic caltrops (scales with 1-3 layers)
  spikes(c, t, s, n) {
    const u = phase(t), ang = u * TAU;
    const count = Math.min(18, Math.max(5, n * 6));
    const spread = s.d > 0 ? 250 : 210;
    c.save();
    each(count, (i) => {
      const x = s.x + (r(i, 5) - 0.5) * spread;
      const y = s.y + (r(i, 6) - 0.35) * 32;
      const h = (15 + r(i, 7) * 9) * (s.d > 0 ? 1.08 : 0.92);
      const w = h * 0.42;
      draw3DSpike(c, x, y, h, w, '#e2e8f0', '#94a3b8', '#334155', '#f8fafc');
      // Subtle metallic glint traveling across tips
      if (Math.sin(ang * 2 + i * 1.4) > 0.72) {
        star(c, x, y - h, 3.8, 1.1, 4, ang * 2 + i, '#ffffff', '#cbd5e1');
      }
    });
    c.restore();
  },
  // 3D obsidian-violet poison barbs with bubbling toxic puddles & fumes
  toxicSpikes(c, t, s, n) {
    const u = phase(t), ang = u * TAU;
    const count = Math.min(14, Math.max(5, n * 6));
    const spread = s.d > 0 ? 245 : 205;
    c.save();
    each(count, (i) => {
      const x = s.x + (r(i, 8) - 0.5) * spread;
      const y = s.y + (r(i, 9) - 0.35) * 30;
      const h = (14 + r(i, 11) * 9) * (s.d > 0 ? 1.08 : 0.92);
      const w = h * 0.44;
      // Glowing toxic puddle at base
      const pulse = 0.75 + 0.25 * Math.sin(ang * 2 + i);
      c.fillStyle = `rgba(147,51,234,${0.36 * pulse})`;
      c.beginPath(); c.ellipse(x, y + 2, w * 1.8, w * 0.55, 0, 0, TAU); c.fill();
      c.fillStyle = `rgba(163,230,53,${0.28 * pulse})`;
      c.beginPath(); c.ellipse(x + 2, y + 1, w * 0.9, w * 0.28, 0, 0, TAU); c.fill();
      draw3DSpike(c, x, y, h, w, '#d8b4fe', '#a855f7', '#3b0764', '#f5d0fe');
      // Rising translucent poison bubbles
      const q = loop(u * 2 + r(i, 2), 1);
      const by = y - h * 0.7 - q * 24;
      const bx = x + Math.sin(ang * 2 + i) * 5;
      c.strokeStyle = `rgba(216,180,254,${1 - q})`; c.lineWidth = 1.2;
      c.fillStyle = `rgba(168,85,247,${(1 - q) * 0.42})`;
      c.beginPath(); c.arc(bx, by, 2.2 + q * 2.8, 0, TAU); c.fill(); c.stroke();
    });
    c.restore();
  },
  // Rich perspective silk spider web with catenary strands, dewdrop beads & shimmer
  stickyWeb(c, t, s) {
    const u = phase(t), ang = u * TAU;
    const rx = s.d > 0 ? 148 : 122, ry = s.d > 0 ? 38 : 30;
    const spokes = 12, rings = 5;
    c.save();
    // Subtle translucent silk mat tint
    const wg = c.createRadialGradient(s.x, s.y, 4, s.x, s.y, rx);
    wg.addColorStop(0, 'rgba(241,245,249,0.22)');
    wg.addColorStop(0.7, 'rgba(224,242,254,0.12)');
    wg.addColorStop(1, 'rgba(224,242,254,0)');
    c.fillStyle = wg;
    c.beginPath(); c.ellipse(s.x, s.y, rx, ry, 0, 0, TAU); c.fill();
    // Radial anchor spokes
    each(spokes, (i) => {
      const a = (i / spokes) * TAU;
      line(c, [[s.x, s.y], [s.x + Math.cos(a) * rx, s.y + Math.sin(a) * ry]], 'rgba(248,250,252,0.72)', 1.25);
    });
    // Drooping scalloped catenary concentric silk threads
    each(rings, (rg) => {
      const fr = (rg + 1) / rings;
      c.strokeStyle = `rgba(248,250,252,${0.48 + fr * 0.3})`;
      c.lineWidth = 1.15;
      c.beginPath();
      each(spokes + 1, (i) => {
        const a0 = (i / spokes) * TAU, a1 = ((i + 1) / spokes) * TAU;
        const x0 = s.x + Math.cos(a0) * rx * fr, y0 = s.y + Math.sin(a0) * ry * fr;
        const x1 = s.x + Math.cos(a1) * rx * fr, y1 = s.y + Math.sin(a1) * ry * fr;
        const mx = (x0 + x1) * 0.5, my = (y0 + y1) * 0.5;
        const cx = s.x + (mx - s.x) * 0.86, cy = s.y + (my - s.y) * 0.86;
        if (i === 0) c.moveTo(x0, y0);
        if (i < spokes) c.quadraticCurveTo(cx, cy, x1, y1);
      });
      c.stroke();
    });
    // Glistening dewdrop beads pulsing along the web
    each(14, (i) => {
      const a = (i / 14) * TAU;
      const fr = 0.35 + (i % 3) * 0.28;
      const dx = s.x + Math.cos(a) * rx * fr, dy = s.y + Math.sin(a) * ry * fr;
      const pulse = 0.55 + 0.45 * Math.sin(ang * 2 + i * 1.1);
      c.fillStyle = `rgba(224,242,254,${pulse})`;
      c.beginPath(); c.arc(dx, dy, 2.2, 0, TAU); c.fill();
    });
    c.restore();
  },
  // G-Max Steelsurge sharp towering steel blades embedded in the ground
  steelsurge(c, t, s) {
    const u = phase(t), ang = u * TAU;
    const spread = s.d > 0 ? 255 : 215;
    c.save();
    each(9, (i) => {
      const x = s.x + ((i / 8) - 0.5) * spread + (r(i, 12) - 0.5) * 16;
      const y = s.y + (r(i, 13) - 0.35) * 28;
      const h = (26 + r(i, 14) * 14) * (s.d > 0 ? 1.1 : 0.92);
      const w = h * 0.3;
      draw3DSpike(c, x, y, h, w, '#f8fafc', '#93c5fd', '#334155', '#e0f2fe');
      if (Math.sin(ang * 2 + i * 1.7) > 0.6) {
        star(c, x, y - h, 4.6, 1.3, 4, ang * 2 + i, '#ffffff', '#38bdf8');
      }
    });
    c.restore();
  },
  sharpSteel(c, t, s) { HAZARD.steelsurge(c, t, s); }
};

// ==================== STADIUM BACKDROP HELPERS ====================
const PADS = [
  { x: 385, y: 216, rx: 64, ry: 18, rgb: '232,39,47' },
  { x: 553, y: 216, rx: 64, ry: 18, rgb: '232,39,47' },
  { x: 168, y: 408, rx: 84, ry: 22, rgb: '47,123,255' },
  { x: 392, y: 408, rx: 84, ry: 22, rgb: '47,123,255' }
];
function stadiumGround(c, t) {
  c.save();
  const turfRows = 8;
  for (let i = 0; i < turfRows; i++) {
    const y0 = HZ + (H - HZ) * (i / turfRows);
    const y1 = HZ + (H - HZ) * ((i + 1) / turfRows);
    c.fillStyle = i % 2 ? 'rgba(15, 58, 46, 0.22)' : 'rgba(22, 74, 58, 0.16)';
    c.fillRect(0, y0, W, y1 - y0);
  }
  const fL = [366, 178], fR = [650, 180], oR = [538, 414], oL = [26, 434];
  const mT = 0.42;
  const mL = [fL[0] + (oL[0] - fL[0]) * mT, fL[1] + (oL[1] - fL[1]) * mT];
  const mR = [fR[0] + (oR[0] - fR[0]) * mT, fR[1] + (oR[1] - fR[1]) * mT];
  c.beginPath(); c.moveTo(fL[0], fL[1]); c.lineTo(fR[0], fR[1]); c.lineTo(oR[0], oR[1]); c.lineTo(oL[0], oL[1]); c.closePath();
  const cg = c.createLinearGradient(0, fL[1], 0, oL[1]);
  cg.addColorStop(0, 'rgba(14, 52, 42, 0.34)'); cg.addColorStop(0.5, 'rgba(18, 66, 52, 0.26)'); cg.addColorStop(1, 'rgba(12, 44, 36, 0.38)');
  c.fillStyle = cg; c.fill();
  line(c, [fL, fR], 'rgba(226, 232, 240, .68)', 4);
  line(c, [fR, oR], 'rgba(226, 232, 240, .68)', 4);
  line(c, [oR, oL], 'rgba(226, 232, 240, .68)', 4);
  line(c, [oL, fL], 'rgba(226, 232, 240, .68)', 4);
  line(c, [fL, fR], 'rgba(220, 62, 62, .72)', 2.4);
  line(c, [fL, mL], 'rgba(220, 62, 62, .72)', 2.4);
  line(c, [fR, mR], 'rgba(220, 62, 62, .72)', 2.4);
  line(c, [mL, mR], 'rgba(220, 62, 62, .72)', 2.6);
  line(c, [oL, oR], 'rgba(59, 130, 246, .88)', 3.2);
  const cx = (mL[0] + mR[0]) * 0.5, cy = (mL[1] + mR[1]) * 0.5, rx = 74, ry = 32;
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, Math.PI, TAU); c.fillStyle = 'rgba(185, 58, 52, .86)'; c.fill();
  c.beginPath(); c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI); c.fillStyle = 'rgba(180, 198, 192, .78)'; c.fill();
  oval(c, cx, cy, rx, ry, 'rgba(235, 242, 245, .92)', 3.2);
  line(c, [[cx - rx, cy], [cx - 17, cy]], 'rgba(235, 242, 245, .85)', 1.4);
  line(c, [[cx + 17, cy], [cx + rx, cy]], 'rgba(235, 242, 245, .85)', 1.4);
  c.beginPath(); c.ellipse(cx, cy, 17, 8, 0, 0, TAU); c.fillStyle = 'rgba(165, 185, 182, .88)'; c.fill();
  oval(c, cx, cy, 17, 8, 'rgba(241, 245, 249, .95)', 2.4);
  const pulse = 0.5 + 0.5 * Math.sin(phase(t) * TAU * 2);
  PADS.forEach((p) => glow(c, p.x, p.y, p.rx * 1.05, p.rgb, 0.08 + 0.04 * pulse));
  [[fL[0], fL[1], '248,113,113'], [fR[0], fR[1], '248,113,113'], [oL[0], oL[1], '96,165,250'], [oR[0], oR[1], '96,165,250']].forEach(([px, py, rgb], i) => {
    glow(c, px, py, 16, rgb, 0.58 + 0.2 * Math.sin(phase(t) * TAU * 3 + i));
    c.fillStyle = '#fff'; c.fillRect(px - 2, py - 2, 4, 4);
  });
  c.restore();
}
function stadiumAir(c, t, hasWeather) {
  c.save();
  const beams = hasWeather ? 0.04 : 0.075;
  const ang = phase(t) * TAU;
  [[65, 16, 168, 408], [135, 14, 392, 408], [565, 14, 385, 216], [635, 16, 553, 216]].forEach(([x0, y0, tx, ty], idx) => {
    const sway = Math.sin(ang + idx * 1.7) * 18;
    const g = c.createLinearGradient(x0, y0, tx + sway, ty);
    g.addColorStop(0, `rgba(215,236,255,${beams * 1.45})`);
    g.addColorStop(0.6, `rgba(180,215,255,${beams * 0.6})`);
    g.addColorStop(1, 'rgba(180,215,255,0)');
    c.fillStyle = g;
    c.beginPath(); c.moveTo(x0 - 8, y0); c.lineTo(x0 + 8, y0); c.lineTo(tx + sway + 76, ty); c.lineTo(tx + sway - 76, ty); c.closePath(); c.fill();
  });
  each(22, (i) => {
    const ph = loop(phase(t) * 2 + r(i, 7), 1);
    if (ph > 0.14) return;
    const a = Math.sin((ph / 0.14) * Math.PI);
    const fx = 24 + r(i, 2) * (W - 48), fy = 90 + r(i, 3) * 62;
    glow(c, fx, fy, 11 * a + 2, i % 3 === 0 ? '255,250,230' : i % 3 === 1 ? '147,197,253' : '252,165,165', 0.8 * a);
    c.fillStyle = `rgba(255,255,255,${a})`; c.fillRect(fx - 1, fy - 1, 2, 2);
  });
  c.restore();
}

function paint(cv, t) {
  const c = cv.getContext('2d'), s = cv.__fx;
  c.clearRect(0, 0, W, H);
  const hasCustomBg = !!(cv.parentNode && cv.parentNode.classList && cv.parentNode.classList.contains('has-custom-bg'));
  const sides = (set) => ['own', 'foe'].forEach((k) => {
    if (!s[k]) return;
    Object.keys(s[k]).forEach((n) => set[n] && set[n](c, t, SIDE[k], Number(s[k][n]) || 1));
  });
  if (s.layer === 'ground') {
    if (!hasCustomBg) stadiumGround(c, t);
    if (TERRAIN[s.terrain]) TERRAIN[s.terrain](c, t);
    sides(HAZARD);
    return;
  }
  if (!hasCustomBg) stadiumAir(c, t, !!s.weather);
  if (WEATHER[s.weather]) WEATHER[s.weather](c, t);
  sides(AIR);
  (s.rooms || []).forEach((n) => ROOM[n] && ROOM[n](c, t));
}

function mount(cv, state, still) {
  cv.__fx = state;
  if (!cv.getContext || !cv.getContext('2d')) return;
  if (cv.width !== W) cv.width = W;
  if (cv.height !== H) cv.height = H;
  const nowSec = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now()) / 1000 % 3600;
  if (still || !root.requestAnimationFrame) { paint(cv, 2); return; }
  if (cv.__fxRunning) return;
  cv.__fxRunning = true;
  paint(cv, nowSec());
  const tick = () => {
    if (!cv.isConnected) { cv.__fxRunning = false; return; }
    paint(cv, nowSec());
    root.requestAnimationFrame(tick);
  };
  root.requestAnimationFrame(tick);
}

const api = { mount, TERRAIN, WEATHER, ROOM, AIR, HAZARD, PERIOD, W, H, courtPath };
if (typeof module === 'object' && module.exports) module.exports = api;
else { root.Sim = root.Sim || {}; root.Sim.FieldFX = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
