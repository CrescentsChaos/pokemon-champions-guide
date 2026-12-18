/* CPU fit of the Hybrid AI value net: rows = [[features], target] -> { layers:[{w,b},{w,b}] } in the format js/sim/ai/hybrid/searchWorker.js reads.
 * The input size is taken from the rows (so it follows searchWorker.features), the features are standardised for the fit and the standardisation is folded back
 * into the first layer, so the shipped net reads the raw features. 10% of the rows are held out to pick the best epoch. scripts/train_gpu.py does the same on a GPU. */
'use strict';
function rng32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

function forward(net, x) { return net.layers.reduce((v, l, n) => l.w.map((row, i) => { const z = row.reduce((a, w, j) => a + w * v[j], l.b[i]); return n < net.layers.length - 1 ? Math.max(0, z) : z; }), x)[0]; }

function fitNet(rows, o) {
  o = o || {}; if (!rows.length) throw new Error('no rows'); const nIn = rows[0][0].length, H = o.hidden || 16, epochs = o.epochs || 80, lr0 = o.lr || 0.01, r = rng32(o.seed || 1);
  const mean = Array(nIn).fill(0), sd = Array(nIn).fill(0); rows.forEach(([x]) => x.forEach((v, j) => { mean[j] += v / rows.length; })); rows.forEach(([x]) => x.forEach((v, j) => { sd[j] += (v - mean[j]) ** 2 / rows.length; }));
  const std = sd.map((v) => (Math.sqrt(v) > 1e-6 ? Math.sqrt(v) : 1)); // a feature that never varies is passed through unscaled
  const idx = rows.map((_, i) => i); for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  const X = rows.map(([x]) => x.map((v, j) => (v - mean[j]) / std[j])), Y = rows.map(([, y]) => y), cut = Math.max(1, Math.floor(rows.length * 0.9)), tr = idx.slice(0, cut), held = idx.slice(cut);
  let W1 = Array.from({ length: H }, () => Array.from({ length: nIn }, () => gauss(r) * Math.sqrt(2 / nIn))), b1 = Array(H).fill(0), W2 = Array.from({ length: H }, () => gauss(r) * Math.sqrt(1 / H)), b2 = 0;
  const mse = (ids) => ids.length ? ids.reduce((s, i) => { const z = W1.map((row, k) => row.reduce((a, w, j) => a + w * X[i][j], b1[k])), out = W2.reduce((a, w, k) => a + w * Math.max(0, z[k]), b2); return s + (out - Y[i]) ** 2; }, 0) / ids.length : NaN;
  const mu = Y.reduce((a, b) => a + b, 0) / Y.length, base = held.length ? held.reduce((s, i) => s + (Y[i] - mu) ** 2, 0) / held.length : NaN; // what predicting the average outcome scores
  let best = { err: Infinity }; const snap = () => ({ W1: W1.map((x) => x.slice()), b1: b1.slice(), W2: W2.slice(), b2 });
  for (let ep = 0; ep < epochs; ep++) {
    const lr = lr0 * (1 - 0.9 * ep / epochs); for (let i = tr.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [tr[i], tr[j]] = [tr[j], tr[i]]; }
    for (const i of tr) {
      const x = X[i], z = W1.map((row, k) => row.reduce((a, w, j) => a + w * x[j], b1[k])), h = z.map((v) => Math.max(0, v));
      const e = Math.max(-5, Math.min(5, W2.reduce((a, w, k) => a + w * h[k], b2) - Y[i]));
      for (let k = 0; k < H; k++) { const back = z[k] > 0 ? e * W2[k] : 0; W2[k] -= lr * e * h[k]; if (back) { const row = W1[k]; for (let j = 0; j < nIn; j++) row[j] -= lr * back * x[j]; b1[k] -= lr * back; } }
      b2 -= lr * e;
    }
    const err = held.length ? mse(held) : mse(tr); if (err < best.err) best = { err, at: ep, w: snap() };
  }
  ({ W1, b1, W2, b2 } = best.w);
  const layers = [{ w: W1.map((row) => row.map((w, j) => w / std[j])), b: W1.map((row, k) => b1[k] - row.reduce((a, w, j) => a + (w * mean[j]) / std[j], 0)) }, { w: [W2], b: [b2] }];
  const net = { layers }, metrics = held.map((i) => ({ prediction: forward(net, rows[i][0]), target: Y[i], outcome: rows[i][6] == null ? Y[i] : rows[i][6] }));
  const scored = metrics.filter((x) => x.outcome !== 0), heldMae = metrics.reduce((s, x) => s + Math.abs(x.prediction - x.target), 0) / Math.max(1, metrics.length);
  const winAccuracy = scored.length ? scored.filter((x) => (x.prediction >= 0) === (x.outcome > 0)).length / scored.length : NaN;
  return { net, heldMse: best.err, baselineMse: base, heldMae, winAccuracy, bestEpoch: best.at, n: rows.length, nIn };
}
module.exports = { fitNet, forward, rng32 };
