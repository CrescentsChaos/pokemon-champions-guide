'use strict';
/**
 * Writes one placeholder SVG per battlefield prop into assets/props/ (skips files that already exist, so your real art is never overwritten).
 * Usage: node scripts/gen-prop-placeholders.js [--force]
 * Replace any placeholder by saving your own image over it (same name) or by pointing the prop at another file in assets/props/props.json.
 */
const fs = require('fs'); const path = require('path');
const Props = require('../js/sim/props.js');
const dir = path.join(__dirname, '..', 'assets', 'props'); const force = process.argv.includes('--force');
fs.mkdirSync(dir, { recursive: true });
const COLORS = { weather: '#4aa3ff', terrain: '#59d36b', room: '#c86bff', side: '#ffb02e', decor: '#9aa7b8' };
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
let made = 0, kept = 0;
Props.definitions().forEach((d) => {
    const file = d.file || d.key + '.svg'; if (/^(https?:|data:|\/|\.\.?\/)/.test(file) || !/\.svg$/i.test(file)) return;
    const out = path.join(dir, file); if (fs.existsSync(out) && !force) { kept++; return; }
    const p = d.sides ? d.pos.own : d; const w = p.w !== undefined ? p.w : d.w; const h = p.h !== undefined ? p.h : (d.h !== undefined ? d.h : w * (p.hRatio !== undefined ? p.hRatio : d.hRatio));
    const W = 200, H = Math.max(40, Math.round(W * h / w)); const c = COLORS[d.key.split('-')[0]] || COLORS.decor;
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '">\n' +
        '  <rect x="3" y="3" width="' + (W - 6) + '" height="' + (H - 6) + '" rx="8" fill="' + c + '" fill-opacity="0.28" stroke="' + c + '" stroke-width="3" stroke-dasharray="10 6"/>\n' +
        '  <text x="50%" y="' + (H / 2 - 4) + '" text-anchor="middle" font-family="monospace" font-weight="700" font-size="15" fill="#fff" stroke="#000" stroke-width="3" paint-order="stroke">' + esc(d.label || d.key) + '</text>\n' +
        '  <text x="50%" y="' + (H / 2 + 14) + '" text-anchor="middle" font-family="monospace" font-size="10" fill="#fff" stroke="#000" stroke-width="2" paint-order="stroke">PLACEHOLDER ' + esc(file) + '</text>\n</svg>\n';
    fs.writeFileSync(out, svg); made++;
});
console.log('placeholders written: ' + made + ', already present (kept): ' + kept + ' in ' + dir);
