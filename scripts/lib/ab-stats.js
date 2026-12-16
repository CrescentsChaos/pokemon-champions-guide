/* Small statistics helpers for the AI evaluation harness (no dependencies, no assets). */
'use strict';
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const sd = (a) => { if (a.length < 2) return NaN; const m = mean(a); return Math.sqrt(a.reduce((s, v) => s + (v - m) * (v - m), 0) / (a.length - 1)); };
/** Two-sided 97.5% Student-t quantile (exact table up to 30 degrees of freedom, then the normal 1.96 corrected for df). */
const T975 = [NaN, 12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.160, 2.145, 2.131, 2.120, 2.110, 2.101, 2.093, 2.086, 2.080, 2.074, 2.069, 2.064, 2.060, 2.056, 2.052, 2.048, 2.045, 2.042];
const tCrit = (df) => (df < 1 ? NaN : df <= 30 ? T975[df] : 1.96 + 2.4 / df);
/** Standard normal CDF (Abramowitz-Stegun 26.2.17, error < 1e-7). */
function normCdf(z) { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2); const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; }
/** Mean of independent units (here: one number per block of paired games) with a 95% CI and a two-sided p-value against `null0`. */
function summarise(xs, null0) {
  const n = xs.length, m = mean(xs), s = sd(xs), se = n > 1 ? s / Math.sqrt(n) : NaN, h = tCrit(n - 1) * se;
  const z = null0 == null || !(se > 0) ? NaN : (m - null0) / se;
  return { n, mean: m, sd: s, se, lo: m - h, hi: m + h, p: Number.isFinite(z) ? 2 * (1 - normCdf(Math.abs(z))) : NaN };
}
/** Per-block difference between two configurations run on the SAME blocks (same teams, same seeds): the paired comparison. */
function pairedDiff(a, b) { if (a.length !== b.length) throw new Error('paired samples need equal length'); return summarise(a.map((x, i) => x - b[i]), 0); }
/** Wilson 95% interval for a win proportion. */
function wilson(w, n) { if (!n) return { p: NaN, lo: NaN, hi: NaN }; const z = 1.96, p = w / n, d = 1 + z * z / n, c = p + z * z / (2 * n), r = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)); return { p, lo: (c - r) / d, hi: (c + r) / d }; }
/** Score (win = 1, tie = 0.5) -> Elo difference. */
const elo = (s) => (s <= 0 ? -Infinity : s >= 1 ? Infinity : -400 * Math.log10(1 / s - 1) || 0);
/** Games needed per arm for a CI half-width of `half` given a block-score SD (blocks of `gamesPerBlock` games). */
const blocksFor = (sdBlock, half) => Math.ceil(Math.pow((1.96 * sdBlock) / half, 2));
/** Deterministic shuffle (Fisher-Yates driven by a seeded LCG) so every run and every child process sees the same block order. */
function shuffled(list, seed) { let x = 0; for (const c of String(seed)) x = (x * 31 + c.charCodeAt(0)) >>> 0; const a = list.slice(); for (let i = a.length - 1; i > 0; i--) { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; const j = x % (i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
module.exports = { mean, sd, tCrit, normCdf, summarise, pairedDiff, wilson, elo, blocksFor, shuffled };
