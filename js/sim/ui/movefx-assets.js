/**
 * 108+ Detailed HD Canvas 2D Move Animation Assets inspired by official Pokémon games.
 * Exposed as `Sim.MoveFXAssets` / `window.MoveFXAssets` and wired into `runPixelFX`'s `D` helper
 * as `D.asset(name, cx, cy, s, opts)` plus `D.ASSETS` lookup.
 */
(function (root) {
'use strict';

const TAU = Math.PI * 2;
const clamp = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

function prep(g, cx, cy, s, opts) {
    const o = opts || {};
    const al = o.a == null ? 1 : clamp(o.a);
    if (al <= 0 || !s || s <= 0 || !g || !g.beginPath) return null;
    g.save();
    g.translate(cx, cy);
    if (o.rot) g.rotate(o.rot);
    if (o.flip) g.scale(-1, 1);
    g.globalAlpha = al;
    return o;
}

function gradRad(g, x, y, r1, r2, stops) {
    const gr = g.createRadialGradient(x, y, r1, x, y, r2);
    stops.forEach(([t, c]) => gr.addColorStop(t, c));
    return gr;
}

function gradLin(g, x1, y1, x2, y2, stops) {
    const gr = g.createLinearGradient(x1, y1, x2, y2);
    stops.forEach(([t, c]) => gr.addColorStop(t, c));
    return gr;
}

const ASSETS = {
    // ==================== FIRE (6) ====================
    ember(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.1, s * 1.4, [[0, '#fef08a'], [0.45, '#f97316'], [1, 'rgba(185,28,28,0)']]);
        g.beginPath(); g.arc(0, 0, s * 1.4, 0, TAU); g.fill();
        g.fillStyle = gradLin(g, 0, -s, 0, s, [[0, '#fef9c3'], [0.5, '#f97316'], [1, '#991b1b']]);
        g.beginPath(); g.moveTo(0, s * 0.7); g.bezierCurveTo(s * 0.8, s * 0.2, s * 0.5, -s * 0.6, 0, -s * 1.05); g.bezierCurveTo(-s * 0.5, -s * 0.6, -s * 0.8, s * 0.2, 0, s * 0.7); g.fill();
        g.restore();
    },
    fireBlastKanji(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#dc2626'; g.lineWidth = s * 0.28; g.lineCap = 'round';
        g.beginPath(); g.moveTo(0, -s * 0.9); g.lineTo(0, s * 0.1); g.moveTo(-s * 0.9, -s * 0.2); g.lineTo(s * 0.9, -s * 0.2);
        g.moveTo(0, s * 0.05); g.lineTo(-s * 0.78, s * 0.92); g.moveTo(0, s * 0.05); g.lineTo(s * 0.78, s * 0.92); g.stroke();
        g.strokeStyle = '#fef08a'; g.lineWidth = s * 0.12; g.stroke();
        g.restore();
    },
    magmaChunk(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#292524';
        g.beginPath(); g.moveTo(-s * 0.8, -s * 0.2); g.lineTo(-s * 0.3, -s * 0.9); g.lineTo(s * 0.7, -s * 0.6); g.lineTo(s * 0.9, s * 0.3); g.lineTo(s * 0.2, s * 0.85); g.lineTo(-s * 0.7, s * 0.55); g.closePath(); g.fill();
        g.strokeStyle = '#f97316'; g.lineWidth = s * 0.11;
        g.beginPath(); g.moveTo(-s * 0.5, -s * 0.1); g.lineTo(0, s * 0.1); g.lineTo(s * 0.5, -s * 0.3); g.moveTo(0, s * 0.1); g.lineTo(s * 0.15, s * 0.65); g.stroke();
        g.strokeStyle = '#fef08a'; g.lineWidth = s * 0.05; g.stroke();
        g.restore();
    },
    blueFlame(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.1, s * 1.3, [[0, '#e0f2fe'], [0.4, '#38bdf8'], [0.8, '#1d4ed8'], [1, 'rgba(30,58,138,0)']]);
        g.beginPath(); g.arc(0, 0, s * 1.3, 0, TAU); g.fill();
        g.fillStyle = '#38bdf8';
        g.beginPath(); g.moveTo(0, s * 0.65); g.bezierCurveTo(s * 0.75, s * 0.2, s * 0.6, -s * 0.5, 0, -s * 1.15); g.bezierCurveTo(-s * 0.6, -s * 0.5, -s * 0.75, s * 0.2, 0, s * 0.65); g.fill();
        g.fillStyle = '#e0f2fe';
        g.beginPath(); g.moveTo(0, s * 0.4); g.bezierCurveTo(s * 0.35, s * 0.1, s * 0.28, -s * 0.3, 0, -s * 0.65); g.bezierCurveTo(-s * 0.28, -s * 0.3, -s * 0.35, s * 0.1, 0, s * 0.4); g.fill();
        g.restore();
    },
    smokePlume(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        [[-0.35, 0.15, 0.65], [0.35, 0.1, 0.62], [0, -0.25, 0.72]].forEach(([ox, oy, r]) => {
            g.fillStyle = gradRad(g, ox * s, oy * s, 0, r * s, [[0, '#e7e5e4'], [0.55, '#78716c'], [1, 'rgba(41,37,36,0)']]);
            g.beginPath(); g.arc(ox * s, oy * s, r * s, 0, TAU); g.fill();
        });
        g.restore();
    },
    willOWisp(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.08, s * 1.4, [[0, '#e0e7ff'], [0.45, '#818cf8'], [0.8, '#38bdf8'], [1, 'rgba(0,0,0,0)']]);
        g.beginPath(); g.arc(0, 0, s * 1.4, 0, TAU); g.fill();
        g.fillStyle = '#a5b4fc';
        g.beginPath(); g.moveTo(0, -s * 1.15); g.bezierCurveTo(s * 0.55, -s * 0.3, s * 0.65, s * 0.65, 0, s * 0.75); g.bezierCurveTo(-s * 0.65, s * 0.65, -s * 0.55, -s * 0.3, 0, -s * 1.15); g.fill();
        g.restore();
    },

    // ==================== WATER (6) ====================
    waterRing(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#0284c7'; g.lineWidth = s * 0.24; g.beginPath(); g.ellipse(0, 0, s * 1.2, s * 0.48, 0, 0, TAU); g.stroke();
        g.strokeStyle = '#e0f2fe'; g.lineWidth = s * 0.08; g.stroke();
        g.restore();
    },
    anchor(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#1e293b'; g.lineWidth = s * 0.22; g.lineCap = 'round';
        g.beginPath(); g.moveTo(0, -s * 0.85); g.lineTo(0, s * 0.72); g.moveTo(-s * 0.52, -s * 0.48); g.lineTo(s * 0.52, -s * 0.48);
        g.moveTo(-s * 0.72, s * 0.2); g.quadraticCurveTo(0, s * 1.05, s * 0.72, s * 0.2); g.stroke();
        g.strokeStyle = '#94a3b8'; g.lineWidth = s * 0.09; g.stroke();
        g.restore();
    },
    jetStream(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s * 1.2, 0, s * 1.2, 0, [[0, 'rgba(56,189,248,0)'], [0.4, '#0ea5e9'], [0.85, '#e0f2fe'], [1, '#ffffff']]);
        g.beginPath(); g.moveTo(-s * 1.2, -s * 0.12); g.lineTo(s * 1.1, -s * 0.34); g.quadraticCurveTo(s * 1.38, 0, s * 1.1, s * 0.34); g.lineTo(-s * 1.2, s * 0.12); g.closePath(); g.fill();
        g.restore();
    },
    whirlpool(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        for (let i = 0; i < 3; i++) {
            g.strokeStyle = i % 2 ? '#e0f2fe' : '#0284c7'; g.lineWidth = s * (0.16 - i * 0.03);
            g.beginPath(); g.ellipse(0, i * s * 0.22, s * (1.1 - i * 0.26), s * (0.38 - i * 0.08), 0, 0, Math.PI * 1.65); g.stroke();
        }
        g.restore();
    },
    shellBlade(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, -s, s, s, [[0, '#e0f2fe'], [0.5, '#38bdf8'], [1, '#0369a1']]);
        g.beginPath(); g.moveTo(-s * 0.8, s * 0.8); g.quadraticCurveTo(0, -s * 1.1, s * 0.9, -s * 0.4); g.quadraticCurveTo(s * 0.2, s * 0.2, -s * 0.8, s * 0.8); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.07; g.stroke();
        g.restore();
    },
    rainDropBurst(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        for (let i = 0; i < 5; i++) {
            const a = (i / 5) * TAU;
            g.fillStyle = i % 2 ? '#bae6fd' : '#38bdf8';
            g.beginPath(); g.ellipse(Math.cos(a) * s * 0.65, Math.sin(a) * s * 0.55, s * 0.16, s * 0.34, a + Math.PI / 2, 0, TAU); g.fill();
        }
        g.restore();
    },

    // ==================== GRASS (6) ====================
    vineWhip(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#14532d'; g.lineWidth = s * 0.28; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-s * 1.2, s * 0.4); g.bezierCurveTo(-s * 0.4, -s * 0.9, s * 0.4, s * 0.9, s * 1.2, -s * 0.4); g.stroke();
        g.strokeStyle = '#4ade80'; g.lineWidth = s * 0.12; g.stroke();
        g.restore();
    },
    thornBarb(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#15803d';
        g.beginPath(); g.moveTo(0, -s * 1.1); g.lineTo(s * 0.42, s * 0.5); g.lineTo(0, s * 0.28); g.lineTo(-s * 0.42, s * 0.5); g.closePath(); g.fill();
        g.strokeStyle = '#dcfce7'; g.lineWidth = s * 0.06; g.stroke();
        g.restore();
    },
    sporeCloud(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        [[-0.4, 0.1, 0.58], [0.42, -0.05, 0.52], [0, 0.22, 0.62]].forEach(([ox, oy, r], i) => {
            g.fillStyle = gradRad(g, ox * s, oy * s, 0, r * s, [[0, i % 2 ? '#fef08a' : '#86efac'], [0.6, '#22c55e'], [1, 'rgba(20,83,45,0)']]);
            g.beginPath(); g.arc(ox * s, oy * s, r * s, 0, TAU); g.fill();
        });
        g.restore();
    },
    pollenPuff(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, -s * 0.2, -s * 0.2, s * 0.1, s, [[0, '#fef9c3'], [0.55, '#fde047'], [1, '#ca8a04']]);
        g.beginPath(); g.arc(0, 0, s * 0.85, 0, TAU); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.06;
        for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.beginPath(); g.moveTo(Math.cos(a) * s * 0.8, Math.sin(a) * s * 0.8); g.lineTo(Math.cos(a) * s * 1.15, Math.sin(a) * s * 1.15); g.stroke(); }
        g.restore();
    },
    sunflowerBurst(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * TAU;
            g.fillStyle = i % 2 ? '#facc15' : '#fef08a';
            g.beginPath(); g.ellipse(Math.cos(a) * s * 0.68, Math.sin(a) * s * 0.68, s * 0.36, s * 0.18, a, 0, TAU); g.fill();
        }
        g.fillStyle = '#78350f'; g.beginPath(); g.arc(0, 0, s * 0.38, 0, TAU); g.fill();
        g.restore();
    },
    matchaCup(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#15803d'; g.beginPath(); g.ellipse(0, -s * 0.2, s * 0.72, s * 0.28, 0, 0, TAU); g.fill();
        g.fillStyle = '#86efac'; g.beginPath(); g.ellipse(0, -s * 0.2, s * 0.56, s * 0.18, 0, 0, TAU); g.fill();
        g.fillStyle = '#44403c'; g.beginPath(); g.roundRect(-s * 0.7, -s * 0.2, s * 1.4, s * 0.85, s * 0.25); g.fill();
        g.restore();
    },

    // ==================== ELECTRIC (6) ====================
    thunderboltFork(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#eab308'; g.lineWidth = s * 0.32; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(-s * 0.2, -s * 1.15); g.lineTo(s * 0.35, -s * 0.2); g.lineTo(-s * 0.12, -s * 0.15); g.lineTo(s * 0.2, s * 1.15); g.stroke();
        g.strokeStyle = '#fefce8'; g.lineWidth = s * 0.13; g.stroke();
        g.restore();
    },
    electricSphere(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.1, s * 1.25, [[0, '#ffffff'], [0.4, '#fef08a'], [0.78, '#eab308'], [1, 'rgba(234,179,8,0)']]);
        g.beginPath(); g.arc(0, 0, s * 1.25, 0, TAU); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.08;
        for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU; g.beginPath(); g.arc(0, 0, s * 0.92, a, a + 0.9); g.stroke(); }
        g.restore();
    },
    paralyzeWeb(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#facc15'; g.lineWidth = s * 0.08;
        for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * s, Math.sin(a) * s); g.stroke(); }
        g.beginPath(); g.arc(0, 0, s * 0.55, 0, TAU); g.stroke();
        g.restore();
    },
    magnetCoil(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#ef4444'; g.lineWidth = s * 0.24; g.beginPath(); g.arc(0, 0, s * 0.72, Math.PI, 0); g.stroke();
        g.strokeStyle = '#38bdf8'; g.beginPath(); g.arc(0, 0, s * 0.72, 0, Math.PI); g.stroke();
        g.restore();
    },
    plasmaArc(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#fde047'; g.lineWidth = s * 0.18; g.beginPath(); g.moveTo(-s, 0); g.quadraticCurveTo(-s * 0.4, -s * 0.7, 0, 0); g.quadraticCurveTo(s * 0.4, s * 0.7, s, 0); g.stroke();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.07; g.stroke();
        g.restore();
    },
    voltSpark(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#fef08a';
        g.beginPath();
        for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, r = i % 2 ? s * 0.28 : s * 1.1; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
        g.closePath(); g.fill();
        g.restore();
    },

    // ==================== ICE (6) ====================
    frostRing(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#67e8f9'; g.lineWidth = s * 0.18; g.beginPath(); g.ellipse(0, 0, s * 1.2, s * 0.42, 0, 0, TAU); g.stroke();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.06; g.stroke();
        g.restore();
    },
    glacierSlab(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, -s, s, s, [[0, '#e0f2fe'], [0.5, '#38bdf8'], [1, '#0369a1']]);
        g.beginPath(); g.moveTo(-s * 0.65, s * 0.85); g.lineTo(-s * 0.85, -s * 0.35); g.lineTo(-s * 0.1, -s * 0.95); g.lineTo(s * 0.8, -s * 0.4); g.lineTo(s * 0.65, s * 0.85); g.closePath(); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.08; g.stroke();
        g.restore();
    },
    blizzardSwirl(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#bae6fd'; g.lineWidth = s * 0.15; g.lineCap = 'round';
        g.beginPath(); g.arc(0, 0, s * 0.9, 0, Math.PI * 1.3); g.stroke();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.08;
        g.beginPath(); g.arc(0, 0, s * 0.56, Math.PI * 0.6, Math.PI * 1.9); g.stroke();
        g.restore();
    },
    iceMist(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.1, s * 1.3, [[0, 'rgba(224,242,254,0.85)'], [0.6, 'rgba(125,211,252,0.45)'], [1, 'rgba(2,132,199,0)']]);
        g.beginPath(); g.ellipse(0, 0, s * 1.3, s * 0.72, 0, 0, TAU); g.fill();
        g.restore();
    },
    snowDrift(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, 0, -s * 0.5, 0, s * 0.6, [[0, '#ffffff'], [1, '#bae6fd']]);
        g.beginPath(); g.moveTo(-s * 1.2, s * 0.4); g.quadraticCurveTo(-s * 0.4, -s * 0.75, s * 0.3, -s * 0.25); g.quadraticCurveTo(s * 0.8, -s * 0.6, s * 1.2, s * 0.4); g.closePath(); g.fill();
        g.restore();
    },
    auroraCurtain(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, 0, s, 0, [[0, 'rgba(103,232,249,0)'], [0.3, 'rgba(103,232,249,0.6)'], [0.65, 'rgba(167,139,250,0.6)'], [1, 'rgba(244,114,182,0)']]);
        g.beginPath(); g.roundRect(-s * 1.1, -s * 0.7, s * 2.2, s * 1.4, s * 0.3); g.fill();
        g.restore();
    },

    // ==================== FIGHTING (6) ====================
    focusRing(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#ef4444'; g.lineWidth = s * 0.16; g.beginPath(); g.arc(0, 0, s * 0.95, 0, TAU); g.stroke();
        g.strokeStyle = '#fef08a'; g.lineWidth = s * 0.08; g.beginPath(); g.arc(0, 0, s * 0.72, 0, TAU); g.stroke();
        g.restore();
    },
    karateChop(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, -s * 0.4, s, s * 0.4, [[0, '#fef08a'], [0.55, '#f97316'], [1, '#b91c1c']]);
        g.beginPath(); g.roundRect(-s, -s * 0.32, s * 2, s * 0.64, s * 0.28); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.07; g.stroke();
        g.restore();
    },
    machStreak(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s * 1.3, 0, s * 1.1, 0, [[0, 'rgba(239,68,68,0)'], [0.6, '#f97316'], [1, '#ffffff']]);
        g.beginPath(); g.moveTo(-s * 1.3, -s * 0.08); g.lineTo(s * 1.1, -s * 0.3); g.lineTo(s * 1.3, 0); g.lineTo(s * 1.1, s * 0.3); g.lineTo(-s * 1.3, s * 0.08); g.closePath(); g.fill();
        g.restore();
    },
    auraBlast(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.1, s * 1.3, [[0, '#ffffff'], [0.35, '#38bdf8'], [0.75, '#1d4ed8'], [1, 'rgba(29,78,216,0)']]);
        g.beginPath(); g.arc(0, 0, s * 1.3, 0, TAU); g.fill();
        g.strokeStyle = '#bae6fd'; g.lineWidth = s * 0.09; g.beginPath(); g.ellipse(0, 0, s * 1.15, s * 0.42, 0.5, 0, TAU); g.stroke();
        g.restore();
    },
    knuckleGuard(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, 0, s, 0, [[0, '#b91c1c'], [0.5, '#ef4444'], [1, '#fef08a']]);
        g.beginPath(); g.roundRect(-s * 0.85, -s * 0.45, s * 1.7, s * 0.9, s * 0.3); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = s * 0.08; g.stroke();
        g.restore();
    },
    uppercutArc(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#f97316'; g.lineWidth = s * 0.28; g.lineCap = 'round';
        g.beginPath(); g.arc(0, 0, s * 0.92, Math.PI * 0.75, -Math.PI * 0.45); g.stroke();
        g.strokeStyle = '#fef08a'; g.lineWidth = s * 0.11; g.stroke();
        g.restore();
    },

    // ==================== POISON (6) ====================
    acidDrop(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, -s * 0.18, s * 0.2, s * 0.08, s * 1.1, [[0, '#d9f99d'], [0.55, '#84cc16'], [1, '#3f6212']]);
        g.beginPath(); g.moveTo(0, -s * 1.05); g.bezierCurveTo(s * 0.7, -s * 0.1, s * 0.68, s * 0.75, 0, s * 0.9); g.bezierCurveTo(-s * 0.68, s * 0.75, -s * 0.7, -s * 0.1, 0, -s * 1.05); g.fill();
        g.restore();
    },
    poisonBubble(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, -s * 0.25, -s * 0.25, s * 0.1, s, [[0, '#f5d0fe'], [0.5, '#a855f7'], [1, '#4c1d95']]);
        g.beginPath(); g.arc(0, 0, s * 0.85, 0, TAU); g.fill();
        g.fillStyle = '#ffffff'; g.beginPath(); g.ellipse(-s * 0.3, -s * 0.3, s * 0.2, s * 0.1, -0.6, 0, TAU); g.fill();
        g.restore();
    },
    toxicSkull(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#d8b4fe'; g.beginPath(); g.arc(0, -s * 0.18, s * 0.66, 0, TAU); g.fill();
        g.fillRect(-s * 0.36, s * 0.22, s * 0.72, s * 0.42);
        g.fillStyle = '#3b0764';
        g.beginPath(); g.arc(-s * 0.24, -s * 0.18, s * 0.16, 0, TAU); g.arc(s * 0.24, -s * 0.18, s * 0.16, 0, TAU); g.fill();
        g.restore();
    },
    sludgeSplat(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#7e22ce';
        g.beginPath();
        for (let i = 0; i < 10; i++) { const a = (i / 10) * TAU, r = i % 2 ? s * 0.55 : s * 1.05; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
        g.closePath(); g.fill();
        g.fillStyle = '#c084fc'; g.beginPath(); g.arc(-s * 0.2, -s * 0.2, s * 0.28, 0, TAU); g.fill();
        g.restore();
    },
    venomFang(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, 0, -s, 0, s, [[0, '#f5d0fe'], [0.55, '#a855f7'], [1, '#4c1d95']]);
        g.beginPath(); g.moveTo(-s * 0.4, -s * 0.9); g.quadraticCurveTo(s * 0.2, 0, s * 0.35, s * 1.05); g.quadraticCurveTo(-s * 0.35, s * 0.2, -s * 0.4, -s * 0.9); g.fill();
        g.restore();
    },
    smogCloud(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        [[-0.35, 0, 0.65], [0.35, 0.1, 0.58], [0, -0.25, 0.68]].forEach(([ox, oy, r]) => {
            g.fillStyle = gradRad(g, ox * s, oy * s, 0, r * s, [[0, '#c084fc'], [0.6, '#581c87'], [1, 'rgba(24,24,27,0)']]);
            g.beginPath(); g.arc(ox * s, oy * s, r * s, 0, TAU); g.fill();
        });
        g.restore();
    },

    // ==================== GROUND (6) ====================
    fissureCrack(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#451a03'; g.lineWidth = s * 0.26;
        g.beginPath(); g.moveTo(-s * 1.2, 0); g.lineTo(-s * 0.5, -s * 0.25); g.lineTo(0, s * 0.2); g.lineTo(s * 0.55, -s * 0.15); g.lineTo(s * 1.2, s * 0.1); g.stroke();
        g.strokeStyle = '#facc15'; g.lineWidth = s * 0.08; g.stroke();
        g.restore();
    },
    sandVortex(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        for (let i = 0; i < 4; i++) {
            g.strokeStyle = i % 2 ? '#fde68a' : '#b45309'; g.lineWidth = s * 0.14;
            g.beginPath(); g.ellipse(0, (i - 1.5) * s * 0.34, s * (0.5 + i * 0.22), s * 0.2, 0, 0, TAU); g.stroke();
        }
        g.restore();
    },
    mudBlob(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, -s * 0.2, -s * 0.2, s * 0.1, s, [[0, '#b45309'], [0.65, '#78350f'], [1, '#451a03']]);
        g.beginPath(); g.ellipse(0, 0, s * 0.92, s * 0.72, 0.2, 0, TAU); g.fill();
        g.restore();
    },
    earthPillar(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s * 0.5, 0, s * 0.5, 0, [[0, '#fde68a'], [0.5, '#b45309'], [1, '#451a03']]);
        g.beginPath(); g.moveTo(-s * 0.55, s * 0.9); g.lineTo(-s * 0.36, -s * 0.95); g.lineTo(s * 0.36, -s * 0.85); g.lineTo(s * 0.55, s * 0.9); g.closePath(); g.fill();
        g.restore();
    },
    boneBoomerang(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#f5f5f4'; g.lineWidth = s * 0.26; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-s * 0.9, s * 0.15); g.lineTo(s * 0.9, -s * 0.15); g.stroke();
        g.fillStyle = '#f5f5f4';
        [[-0.9, 0], [-0.9, 0.3], [0.9, -0.3], [0.9, 0]].forEach(([bx, by]) => { g.beginPath(); g.arc(bx * s, by * s, s * 0.18, 0, TAU); g.fill(); });
        g.restore();
    },
    drillSpiral(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, 0, -s, 0, s, [[0, '#fde68a'], [0.5, '#d97706'], [1, '#78350f']]);
        g.beginPath(); g.moveTo(0, -s * 1.2); g.lineTo(s * 0.68, s * 0.9); g.lineTo(-s * 0.68, s * 0.9); g.closePath(); g.fill();
        g.strokeStyle = '#fef08a'; g.lineWidth = s * 0.08;
        for (let i = 0; i < 3; i++) { const yy = (-0.5 + i * 0.5) * s; g.beginPath(); g.moveTo(-s * 0.45, yy); g.lineTo(s * 0.45, yy - s * 0.18); g.stroke(); }
        g.restore();
    },

    // ==================== FLYING (6) ====================
    windRibbon(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#bae6fd'; g.lineWidth = s * 0.18; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-s * 1.3, s * 0.15); g.bezierCurveTo(-s * 0.4, -s * 0.6, s * 0.4, s * 0.6, s * 1.3, -s * 0.15); g.stroke();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.07; g.stroke();
        g.restore();
    },
    tornadoSlice(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#38bdf8'; g.lineWidth = s * 0.2;
        g.beginPath(); g.ellipse(0, 0, s * 1.1, s * 0.36, 0, 0, TAU); g.stroke();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.07; g.stroke();
        g.restore();
    },
    talonSlash(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        for (let k = -1; k <= 1; k++) {
            g.strokeStyle = '#e0f2fe'; g.lineWidth = s * 0.14; g.lineCap = 'round';
            g.beginPath(); g.moveTo(-s * 0.9, k * s * 0.35 - s * 0.3); g.quadraticCurveTo(0, k * s * 0.2, s * 0.9, k * s * 0.35 + s * 0.3); g.stroke();
        }
        g.restore();
    },
    hurricaneEye(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        for (let i = 0; i < 3; i++) {
            g.strokeStyle = i % 2 ? '#e0f2fe' : '#0ea5e9'; g.lineWidth = s * 0.16;
            g.beginPath(); g.arc(0, 0, s * (0.45 + i * 0.3), i * 1.2, i * 1.2 + Math.PI * 1.35); g.stroke();
        }
        g.restore();
    },
    airCutter(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, 0, s, 0, [[0, 'rgba(224,242,254,0)'], [0.5, '#bae6fd'], [1, '#ffffff']]);
        g.beginPath(); g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * 0.55, s, 0); g.quadraticCurveTo(0, s * 0.18, -s, 0); g.fill();
        g.restore();
    },
    skyDropTrail(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = 'rgba(224,242,254,0.85)'; g.lineWidth = s * 0.14;
        [-0.4, 0, 0.4].forEach((ox) => { g.beginPath(); g.moveTo(ox * s, -s * 1.2); g.lineTo(ox * s, s * 1.2); g.stroke(); });
        g.restore();
    },

    // ==================== PSYCHIC (6) ====================
    psiSpiral(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#e879f9'; g.lineWidth = s * 0.16; g.beginPath();
        for (let i = 0; i <= 24; i++) { const t = i / 24, a = t * TAU * 2, rr = t * s; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); }
        g.stroke(); g.restore();
    },
    zenRing(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#f472b6'; g.lineWidth = s * 0.16; g.beginPath(); g.arc(0, 0, s, 0, TAU); g.stroke();
        g.strokeStyle = '#fbcfe8'; g.lineWidth = s * 0.08; g.beginPath(); g.arc(0, 0, s * 0.7, 0, TAU); g.stroke();
        g.restore();
    },
    brainWave(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#c084fc'; g.lineWidth = s * 0.14; g.beginPath();
        for (let i = -10; i <= 10; i++) { const xx = (i / 10) * s * 1.2, yy = Math.sin(i * 0.9) * s * 0.42; g[i === -10 ? 'moveTo' : 'lineTo'](xx, yy); }
        g.stroke(); g.restore();
    },
    spoonBend(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#e2e8f0'; g.lineWidth = s * 0.18; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-s * 0.8, s * 0.7); g.quadraticCurveTo(0, -s * 0.5, s * 0.65, -s * 0.2); g.stroke();
        g.fillStyle = '#cbd5e1'; g.beginPath(); g.ellipse(s * 0.72, -s * 0.25, s * 0.34, s * 0.2, 0.3, 0, TAU); g.fill();
        g.restore();
    },
    astralRune(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#f9a8d4'; g.lineWidth = s * 0.12;
        g.beginPath(); g.moveTo(0, -s); g.lineTo(s * 0.85, s * 0.55); g.lineTo(-s * 0.85, s * 0.55); g.closePath(); g.stroke();
        g.beginPath(); g.arc(0, 0, s * 0.5, 0, TAU); g.stroke();
        g.restore();
    },
    telePortal(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.08, s, [[0, '#fdf2f8'], [0.45, '#d946ef'], [1, 'rgba(88,28,135,0)']]);
        g.beginPath(); g.ellipse(0, 0, s * 0.9, s * 1.15, 0, 0, TAU); g.fill();
        g.restore();
    },

    // ==================== BUG (6) ====================
    bugWing(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, 0, s, 0, [[0, 'rgba(217,249,157,0.85)'], [1, 'rgba(132,204,22,0.45)']]);
        g.beginPath(); g.ellipse(0, 0, s, s * 0.45, -0.35, 0, TAU); g.fill();
        g.strokeStyle = '#ecfccb'; g.lineWidth = s * 0.07; g.stroke();
        g.restore();
    },
    silkThread(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#f8fafc'; g.lineWidth = s * 0.1; g.beginPath(); g.moveTo(-s * 1.2, 0); g.quadraticCurveTo(0, -s * 0.45, s * 1.2, 0); g.stroke();
        g.restore();
    },
    honeyDrop(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, -s * 0.2, -s * 0.2, s * 0.1, s, [[0, '#fef08a'], [0.6, '#f59e0b'], [1, '#b45309']]);
        g.beginPath(); g.arc(0, 0, s * 0.78, 0, TAU); g.fill();
        g.restore();
    },
    pollenOrb(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.08, s, [[0, '#ecfccb'], [0.5, '#a3e635'], [1, 'rgba(77,124,15,0)']]);
        g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill();
        g.restore();
    },
    stingerLance(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, 0, -s, 0, s, [[0, '#fef08a'], [0.55, '#65a30d'], [1, '#1a2e05']]);
        g.beginPath(); g.moveTo(0, -s * 1.25); g.lineTo(s * 0.34, s * 0.9); g.lineTo(-s * 0.34, s * 0.9); g.closePath(); g.fill();
        g.restore();
    },
    hiveHex(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#facc15'; g.fillStyle = 'rgba(250,204,21,0.22)'; g.lineWidth = s * 0.1;
        g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * s, Math.sin(a) * s); } g.closePath(); g.fill(); g.stroke();
        g.restore();
    },

    // ==================== ROCK (6) ====================
    amberShard(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, -s, s, s, [[0, '#fef08a'], [0.55, '#f59e0b'], [1, '#92400e']]);
        g.beginPath(); g.moveTo(0, -s * 1.15); g.lineTo(s * 0.55, 0); g.lineTo(0, s * 1.1); g.lineTo(-s * 0.55, 0); g.closePath(); g.fill();
        g.strokeStyle = '#fffbeb'; g.lineWidth = s * 0.06; g.stroke();
        g.restore();
    },
    ancientGlyph(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#fde68a'; g.lineWidth = s * 0.12;
        g.beginPath(); g.arc(0, 0, s * 0.85, 0, TAU); g.moveTo(0, -s * 0.85); g.lineTo(0, s * 0.85); g.moveTo(-s * 0.85, 0); g.lineTo(s * 0.85, 0); g.stroke();
        g.restore();
    },
    meteorRock(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, -s * 0.25, -s * 0.25, s * 0.1, s, [[0, '#fde68a'], [0.45, '#b45309'], [1, '#292524']]);
        g.beginPath(); g.arc(0, 0, s * 0.9, 0, TAU); g.fill();
        g.restore();
    },
    saltCube(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#f8fafc'; g.fillRect(-s * 0.55, -s * 0.55, s * 1.1, s * 1.1);
        g.fillStyle = '#cbd5e1'; g.beginPath(); g.moveTo(s * 0.55, -s * 0.55); g.lineTo(s * 0.82, -s * 0.28); g.lineTo(s * 0.82, s * 0.82); g.lineTo(s * 0.55, s * 0.55); g.closePath(); g.fill();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.06; g.strokeRect(-s * 0.55, -s * 0.55, s * 1.1, s * 1.1);
        g.restore();
    },
    cliffSlab(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#78716c'; g.beginPath(); g.moveTo(-s, s * 0.7); g.lineTo(-s * 0.6, -s * 0.8); g.lineTo(s * 0.6, -s * 0.65); g.lineTo(s, s * 0.7); g.closePath(); g.fill();
        g.strokeStyle = '#d6d3d1'; g.lineWidth = s * 0.07; g.stroke();
        g.restore();
    },
    pebbleBurst(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        [[-0.6, -0.3], [0.5, -0.4], [-0.2, 0.5], [0.6, 0.35]].forEach(([px, py]) => {
            g.fillStyle = '#a8a29e'; g.beginPath(); g.arc(px * s, py * s, s * 0.24, 0, TAU); g.fill();
        });
        g.restore();
    },

    // ==================== GHOST (6) ====================
    wispFlame(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.08, s * 1.2, [[0, '#f3e8ff'], [0.5, '#7c3aed'], [1, 'rgba(30,27,75,0)']]);
        g.beginPath(); g.arc(0, 0, s * 1.2, 0, TAU); g.fill();
        g.restore();
    },
    shadowHand(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#3b0764'; g.beginPath(); g.arc(0, s * 0.2, s * 0.55, 0, TAU); g.fill();
        [-0.45, -0.15, 0.15, 0.45].forEach((fx) => {
            g.strokeStyle = '#6d28d9'; g.lineWidth = s * 0.18; g.lineCap = 'round';
            g.beginPath(); g.moveTo(fx * s, s * 0.1); g.lineTo(fx * s * 1.2, -s * 0.85); g.stroke();
        });
        g.restore();
    },
    curseNail(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#94a3b8'; g.beginPath(); g.moveTo(-s * 0.2, -s * 0.9); g.lineTo(s * 0.2, -s * 0.9); g.lineTo(0, s * 1.1); g.closePath(); g.fill();
        g.fillStyle = '#475569'; g.fillRect(-s * 0.45, -s * 1.05, s * 0.9, s * 0.22);
        g.restore();
    },
    hexSeal(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#c084fc'; g.lineWidth = s * 0.1; g.beginPath(); g.arc(0, 0, s, 0, TAU); g.stroke();
        g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * s * 0.8, Math.sin(a) * s * 0.8); } g.closePath(); g.stroke();
        g.restore();
    },
    phantomEye(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#e0e7ff'; g.beginPath(); g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * 0.72, s, 0); g.quadraticCurveTo(0, s * 0.72, -s, 0); g.fill();
        g.fillStyle = '#dc2626'; g.beginPath(); g.arc(0, 0, s * 0.34, 0, TAU); g.fill();
        g.fillStyle = '#09040f'; g.fillRect(-s * 0.08, -s * 0.28, s * 0.16, s * 0.56);
        g.restore();
    },
    soulOrb(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.1, s * 1.15, [[0, '#ffffff'], [0.4, '#818cf8'], [1, 'rgba(49,46,129,0)']]);
        g.beginPath(); g.arc(0, 0, s * 1.15, 0, TAU); g.fill();
        g.restore();
    },

    // ==================== DRAGON (6) ====================
    dragonScale(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, -s, s, s, [[0, '#c4b5fd'], [0.5, '#6366f1'], [1, '#1e1b4b']]);
        g.beginPath(); g.moveTo(0, -s); g.quadraticCurveTo(s * 0.9, 0, 0, s); g.quadraticCurveTo(-s * 0.9, 0, 0, -s); g.fill();
        g.strokeStyle = '#e0e7ff'; g.lineWidth = s * 0.06; g.stroke();
        g.restore();
    },
    dragonFang(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, 0, -s, 0, s, [[0, '#f5d0fe'], [0.5, '#818cf8'], [1, '#312e81']]);
        g.beginPath(); g.moveTo(-s * 0.45, -s * 0.9); g.lineTo(s * 0.45, -s * 0.9); g.lineTo(0, s * 1.15); g.closePath(); g.fill();
        g.restore();
    },
    dracoMeteor(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.1, s * 1.35, [[0, '#fef08a'], [0.45, '#f97316'], [0.8, '#7c3aed'], [1, 'rgba(0,0,0,0)']]);
        g.beginPath(); g.arc(0, 0, s * 1.35, 0, TAU); g.fill();
        g.fillStyle = '#4c1d95'; g.beginPath(); g.arc(0, 0, s * 0.65, 0, TAU); g.fill();
        g.restore();
    },
    outburstWave(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#818cf8'; g.lineWidth = s * 0.22; g.beginPath(); g.arc(0, 0, s, -0.9, 0.9); g.stroke();
        g.strokeStyle = '#f43f5e'; g.lineWidth = s * 0.1; g.beginPath(); g.arc(0, 0, s * 0.78, -0.8, 0.8); g.stroke();
        g.restore();
    },
    dragonClawMark(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        [-0.35, 0, 0.35].forEach((ox) => {
            g.strokeStyle = '#6366f1'; g.lineWidth = s * 0.18; g.lineCap = 'round';
            g.beginPath(); g.moveTo(-s * 0.8, ox * s - s * 0.45); g.lineTo(s * 0.8, ox * s + s * 0.45); g.stroke();
            g.strokeStyle = '#e0e7ff'; g.lineWidth = s * 0.06; g.stroke();
        });
        g.restore();
    },
    dragonHeadSilhouette(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s, 0, s, 0, [[0, '#312e81'], [0.6, '#6366f1'], [1, '#e0e7ff']]);
        g.beginPath(); g.moveTo(-s, s * 0.2); g.lineTo(-s * 0.4, -s * 0.75); g.lineTo(s * 0.95, -s * 0.15); g.lineTo(s * 0.2, s * 0.45); g.closePath(); g.fill();
        g.fillStyle = '#fef08a'; g.beginPath(); g.arc(s * 0.1, -s * 0.18, s * 0.14, 0, TAU); g.fill();
        g.restore();
    },

    // ==================== DARK (6) ====================
    darkVoid(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, s * 0.2, s * 1.25, [[0, '#020617'], [0.6, '#3b0764'], [1, 'rgba(0,0,0,0)']]);
        g.beginPath(); g.arc(0, 0, s * 1.25, 0, TAU); g.fill();
        g.strokeStyle = '#a855f7'; g.lineWidth = s * 0.1; g.beginPath(); g.arc(0, 0, s * 0.78, 0, TAU); g.stroke();
        g.restore();
    },
    shadowSpike(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#09040f'; g.beginPath(); g.moveTo(0, -s * 1.25); g.lineTo(s * 0.42, s * 0.85); g.lineTo(-s * 0.42, s * 0.85); g.closePath(); g.fill();
        g.strokeStyle = '#a855f7'; g.lineWidth = s * 0.08; g.stroke();
        g.restore();
    },
    biteJaw(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#f8fafc';
        for (let i = -2; i <= 2; i++) {
            g.beginPath(); g.moveTo(i * s * 0.32 - s * 0.12, -s * 0.4); g.lineTo(i * s * 0.32, s * 0.15); g.lineTo(i * s * 0.32 + s * 0.12, -s * 0.4); g.fill();
        }
        g.restore();
    },
    slashCross(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#c084fc'; g.lineWidth = s * 0.2; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-s, -s); g.lineTo(s, s); g.moveTo(s, -s); g.lineTo(-s, s); g.stroke();
        g.strokeStyle = '#ffffff'; g.lineWidth = s * 0.07; g.stroke();
        g.restore();
    },
    snarlWave(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#dc2626'; g.lineWidth = s * 0.18;
        g.beginPath(); g.arc(0, 0, s, -0.75, 0.75); g.stroke();
        g.restore();
    },
    evilEye(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#7e22ce'; g.beginPath(); g.ellipse(0, 0, s, s * 0.55, 0, 0, TAU); g.fill();
        g.fillStyle = '#f43f5e'; g.beginPath(); g.arc(0, 0, s * 0.32, 0, TAU); g.fill();
        g.restore();
    },

    // ==================== STEEL (6) ====================
    steelBlade(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, -s * 0.3, -s, s * 0.3, s, [[0, '#ffffff'], [0.5, '#cbd5e1'], [1, '#334155']]);
        g.beginPath(); g.moveTo(0, -s * 1.3); g.lineTo(s * 0.36, s * 0.7); g.lineTo(0, s * 1.0); g.lineTo(-s * 0.36, s * 0.7); g.closePath(); g.fill();
        g.restore();
    },
    anvilDrop(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, 0, -s, 0, s, [[0, '#94a3b8'], [1, '#1e293b']]);
        g.beginPath(); g.moveTo(-s * 0.9, -s * 0.5); g.lineTo(s * 0.9, -s * 0.5); g.lineTo(s * 0.5, s * 0.15); g.lineTo(s * 0.8, s * 0.75); g.lineTo(-s * 0.8, s * 0.75); g.lineTo(-s * 0.5, s * 0.15); g.closePath(); g.fill();
        g.restore();
    },
    bulletCasing(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradLin(g, 0, -s * 0.3, 0, s * 0.3, [[0, '#f8fafc'], [0.5, '#94a3b8'], [1, '#334155']]);
        g.beginPath(); g.moveTo(-s * 0.9, -s * 0.28); g.lineTo(s * 0.45, -s * 0.28); g.quadraticCurveTo(s * 1.15, 0, s * 0.45, s * 0.28); g.lineTo(-s * 0.9, s * 0.28); g.closePath(); g.fill();
        g.restore();
    },
    metalPlate(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#94a3b8'; g.fillRect(-s * 0.75, -s * 0.55, s * 1.5, s * 1.1);
        g.strokeStyle = '#f8fafc'; g.lineWidth = s * 0.08; g.strokeRect(-s * 0.75, -s * 0.55, s * 1.5, s * 1.1);
        g.restore();
    },
    ironRing(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#cbd5e1'; g.lineWidth = s * 0.22; g.beginPath(); g.arc(0, 0, s * 0.88, 0, TAU); g.stroke();
        g.strokeStyle = '#334155'; g.lineWidth = s * 0.06; g.stroke();
        g.restore();
    },
    chromeSpike(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#e2e8f0'; g.beginPath(); g.moveTo(0, -s * 1.25); g.lineTo(-s * 0.35, s * 0.8); g.lineTo(0, s * 0.8); g.closePath(); g.fill();
        g.fillStyle = '#475569'; g.beginPath(); g.moveTo(0, -s * 1.25); g.lineTo(s * 0.35, s * 0.8); g.lineTo(0, s * 0.8); g.closePath(); g.fill();
        g.restore();
    },

    // ==================== FAIRY (6) ====================
    fairyDust(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = gradRad(g, 0, 0, 0, s, [[0, '#ffffff'], [0.5, '#f9a8d4'], [1, 'rgba(236,72,153,0)']]);
        g.beginPath(); g.arc(0, 0, s, 0, TAU); g.fill();
        g.restore();
    },
    moonCrescent(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#fef08a'; g.beginPath(); g.arc(0, 0, s * 0.9, 0, TAU); g.fill();
        g.globalCompositeOperation = 'destination-out'; g.beginPath(); g.arc(s * 0.38, -s * 0.22, s * 0.78, 0, TAU); g.fill();
        g.restore();
    },
    ribbonCurl(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#f472b6'; g.lineWidth = s * 0.2; g.lineCap = 'round';
        g.beginPath(); g.moveTo(-s * 1.1, s * 0.2); g.bezierCurveTo(-s * 0.3, -s * 0.9, s * 0.3, s * 0.9, s * 1.1, -s * 0.2); g.stroke();
        g.strokeStyle = '#fdf2f8'; g.lineWidth = s * 0.07; g.stroke();
        g.restore();
    },
    charmHalo(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#fde047'; g.lineWidth = s * 0.16; g.beginPath(); g.ellipse(0, 0, s * 1.1, s * 0.38, 0, 0, TAU); g.stroke();
        g.restore();
    },
    sweetMacaron(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#f472b6'; g.beginPath(); g.ellipse(0, -s * 0.22, s * 0.8, s * 0.36, 0, 0, TAU); g.fill();
        g.fillStyle = '#fdf2f8'; g.fillRect(-s * 0.72, -s * 0.12, s * 1.44, s * 0.24);
        g.fillStyle = '#f472b6'; g.beginPath(); g.ellipse(0, s * 0.22, s * 0.8, s * 0.32, 0, 0, TAU); g.fill();
        g.restore();
    },
    prismSparkle(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#fdf2f8'; g.beginPath();
        for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU, r = i % 2 ? s * 0.24 : s * 1.05; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
        g.closePath(); g.fill();
        g.restore();
    },

    // ==================== NORMAL & STATUS (6) ====================
    soundWave(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        for (let i = 0; i < 3; i++) {
            g.strokeStyle = '#e2e8f0'; g.lineWidth = s * 0.12;
            g.beginPath(); g.arc(0, 0, s * (0.45 + i * 0.3), -0.8, 0.8); g.stroke();
        }
        g.restore();
    },
    musicNote(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = '#f472b6'; g.beginPath(); g.ellipse(-s * 0.22, s * 0.55, s * 0.36, s * 0.26, -0.35, 0, TAU); g.fill();
        g.strokeStyle = '#f472b6'; g.lineWidth = s * 0.16; g.beginPath(); g.moveTo(s * 0.08, s * 0.5); g.lineTo(s * 0.08, -s * 0.85); g.lineTo(s * 0.72, -s * 0.55); g.stroke();
        g.restore();
    },
    sleepZ(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.strokeStyle = '#a5b4fc'; g.lineWidth = s * 0.2; g.lineCap = 'round'; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(-s * 0.55, -s * 0.65); g.lineTo(s * 0.55, -s * 0.65); g.lineTo(-s * 0.55, s * 0.65); g.lineTo(s * 0.55, s * 0.65); g.stroke();
        g.restore();
    },
    statUpChevrons(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        [-0.35, 0.3].forEach((yy) => {
            g.strokeStyle = '#4ade80'; g.lineWidth = s * 0.18; g.lineCap = 'round';
            g.beginPath(); g.moveTo(-s * 0.65, yy * s + s * 0.3); g.lineTo(0, yy * s - s * 0.3); g.lineTo(s * 0.65, yy * s + s * 0.3); g.stroke();
        });
        g.restore();
    },
    statDownChevrons(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        [-0.3, 0.35].forEach((yy) => {
            g.strokeStyle = '#f87171'; g.lineWidth = s * 0.18; g.lineCap = 'round';
            g.beginPath(); g.moveTo(-s * 0.65, yy * s - s * 0.3); g.lineTo(0, yy * s + s * 0.3); g.lineTo(s * 0.65, yy * s - s * 0.3); g.stroke();
        });
        g.restore();
    },
    protectHexDome(g, x, y, s, o) {
        if (!prep(g, x, y, s, o)) return;
        g.fillStyle = 'rgba(56,189,248,0.22)'; g.strokeStyle = '#bae6fd'; g.lineWidth = s * 0.1;
        g.beginPath(); for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * s, Math.sin(a) * s); } g.closePath(); g.fill(); g.stroke();
        g.restore();
    }
};

const EXTS = ['png', 'webp', 'gif', 'svg', 'jpg', 'jpeg'];
let basePath = '../assets/props/';
const overrides = Object.create(null); // name -> { img, url, custom } | 'loading' | 'none'

function setBasePath(p) {
    if (typeof p === 'string' && p) basePath = /\/$/.test(p) ? p : p + '/';
}

function setOverride(name, imgOrUrl) {
    if (!name || !imgOrUrl) return false;
    if (typeof imgOrUrl === 'string') {
        if (typeof Image !== 'function') return false;
        const img = new Image();
        img.onload = () => { overrides[name] = { img, url: imgOrUrl, custom: true }; };
        img.onerror = () => { /* keep previous */ };
        img.src = imgOrUrl;
        overrides[name] = { img, url: imgOrUrl, custom: true };
        return true;
    }
    overrides[name] = { img: imgOrUrl, url: imgOrUrl.src || '', custom: true };
    return true;
}

function clearOverride(name) {
    if (!name) return;
    delete overrides[name];
}

function hasOverride(name) {
    const e = overrides[name];
    return !!(e && typeof e === 'object' && e.img);
}

function getOverrideUrl(name) {
    const e = overrides[name];
    return e && typeof e === 'object' ? (e.url || '') : '';
}

function probe(name, onLoad) {
    if (!name || typeof Image !== 'function') return;
    if (overrides[name]) {
        if (onLoad && typeof overrides[name] === 'object' && overrides[name].img) onLoad(name, overrides[name].url);
        return;
    }
    overrides[name] = 'loading';
    const tryExt = (i) => {
        if (i >= EXTS.length) {
            if (overrides[name] === 'loading') overrides[name] = 'none';
            return;
        }
        const url = basePath + 'fx-' + name + '.' + EXTS[i];
        const img = new Image();
        img.onload = () => {
            if (overrides[name] === 'loading') {
                overrides[name] = { img, url, custom: false };
                if (onLoad) onLoad(name, url);
            }
        };
        img.onerror = () => tryExt(i + 1);
        img.src = url;
    };
    tryExt(0);
}

function probeAll(onLoad) {
    Object.keys(ASSETS).forEach((name) => probe(name, onLoad));
}

function draw(name, g, x, y, s, o) {
    const entry = overrides[name];
    if (entry && typeof entry === 'object' && entry.img && entry.img.complete !== false && entry.img.naturalWidth !== 0) {
        if (!prep(g, x, y, s, o)) return;
        const iw = entry.img.naturalWidth || 1;
        const ih = entry.img.naturalHeight || 1;
        const maxD = s * 2.2;
        const scale = maxD / Math.max(iw, ih);
        const dw = iw * scale;
        const dh = ih * scale;
        g.drawImage(entry.img, -dw / 2, -dh / 2, dw, dh);
        g.restore();
        return;
    }
    if (!entry && typeof Image === 'function') probe(name);
    const fn = ASSETS[name];
    if (fn) fn(g, x, y, s, o);
}

const names = Object.keys(ASSETS);
const api = {
    ASSETS, draw, names, count: names.length, EXTS,
    setBasePath, setOverride, clearOverride, hasOverride, getOverrideUrl, probe, probeAll
};
if (typeof module === 'object' && module.exports) module.exports = api;
else { root.Sim = root.Sim || {}; root.Sim.MoveFXAssets = api; root.MoveFXAssets = api; }
})(typeof globalThis !== 'undefined' ? globalThis : this);
