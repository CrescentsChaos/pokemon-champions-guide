/* Abstract 2-ply simultaneous search. world = { units:[[...mine],[...theirs]], dmg[side][attacker][move][target] } */
let net = null; // { layers:[{w:[[..]],b:[..]}] } distilled value net over features(); null = heuristic only
const alive = (s, side) => s.hp[side].filter((h) => h > 0).length;
function features(W, s) {
  const sum = (side, f) => s.on[side].reduce((a, i) => a + (s.hp[side][i] > 0 ? f(W.units[side][i], i) : 0), 0);
  const hp = (side) => s.hp[side].reduce((a, b) => a + b, 0);
  const best = (side) => sum(side, (u, i) => Math.max(0, ...u.moves.map((m, k) => Math.max(0, ...s.on[1 - side].map((t) => (s.hp[1 - side][t] > 0 ? W.dmg[side][i][k][t] : 0))))));
  const fast = sum(0, (u) => s.on[1].filter((t) => s.hp[1][t] > 0 && u.spe > W.units[1][t].spe).length) - sum(1, (u) => s.on[0].filter((t) => s.hp[0][t] > 0 && u.spe > W.units[0][t].spe).length);
  return [hp(0) - hp(1), alive(s, 0) - alive(s, 1), fast / 4, sum(0, (u) => u.boost) - sum(1, (u) => u.boost), best(0) - best(1)];
}
function value(W, s) {
  if (!alive(s, 1)) return alive(s, 0) ? 10 : 0; if (!alive(s, 0)) return -10;
  const x = features(W, s);
  const h = x[0] + 1.2 * x[1] + 0.25 * x[2] + 0.1 * x[3] + 0.35 * x[4]; // x[1] doubles as switch preservation
  if (!net) return h;
  const out = net.layers.reduce((v, l, n) => l.w.map((row, i) => { const z = row.reduce((a, w, j) => a + w * v[j], l.b[i]); return n < net.layers.length - 1 ? Math.max(0, z) : z; }), x);
  return 0.5 * h + 0.5 * out[0];
}
function actions(W, s, side, k) {
  const foe = 1 - side;
  const per = s.on[side].map((i, slot) => {
    if (i == null || s.hp[side][i] <= 0) return [{ p: 0, none: true }];
    const out = [];
    W.units[side][i].moves.forEach((m, mi) => {
      if (m.protect) return out.push({ slot, i, mi, protect: true, p: s.guard[side][i] ? -1 : 0.25 });
      const ts = s.on[foe].map((t, ts) => ({ t, ts })).filter((x) => x.t != null && s.hp[foe][x.t] > 0);
      (m.spread ? ts.slice(0, 1) : ts).forEach((x) => { const d = W.dmg[side][i][mi][x.t]; out.push({ slot, i, mi, ts: x.ts, p: d + (d >= s.hp[foe][x.t] ? 0.5 : 0) }); });
    });
    s.hp[side].forEach((h, b) => { if (h > 0 && !s.on[side].includes(b)) out.push({ slot, i, to: b, p: 0.1 }); });
    return out.length ? out : [{ p: 0, none: true }];
  });
  const joint = [];
  for (const a of per[0]) for (const b of per[1] || [{ p: 0, none: true }]) if (a.to === undefined || a.to !== b.to) joint.push({ a: [a, b], p: a.p + b.p });
  return joint.sort((x, y) => y.p - x.p).slice(0, k);
}
function step(W, s0, mine, theirs) {
  const s = { hp: s0.hp.map((x) => x.slice()), on: s0.on.map((x) => x.slice()), guard: [{}, {}] };
  const all = [mine, theirs].flatMap((j, side) => j.a.filter((a) => !a.none).map((a) => ({ a, side })));
  all.forEach(({ a, side }) => { if (a.to !== undefined) s.on[side][a.slot] = a.to; if (a.protect && !s0.guard[side][a.i]) s.guard[side][a.i] = true; });
  const rank = ({ a, side }) => W.units[side][a.i].moves[a.mi].pri * 1e4 + W.units[side][a.i].spe;
  all.filter((x) => x.a.mi !== undefined && !x.a.protect).sort((x, y) => rank(y) - rank(x)).forEach(({ a, side }) => {
    const foe = 1 - side, m = W.units[side][a.i].moves[a.mi]; if (s.hp[side][a.i] <= 0) return;
    let ts = m.spread ? s.on[foe] : [s.on[foe][a.ts]];
    if (!m.spread && !(s.hp[foe][ts[0]] > 0)) ts = [s.on[foe][1 - a.ts]]; // retarget, as the game does
    ts.forEach((t) => { if (s.hp[foe][t] > 0 && !s.guard[foe][t]) s.hp[foe][t] = Math.max(0, s.hp[foe][t] - W.dmg[side][a.i][a.mi][t] * m.acc); });
  });
  s.on.forEach((on, side) => on.forEach((i, slot) => { if (i != null && s.hp[side][i] <= 0) { const b = s.hp[side].findIndex((h, j) => h > 0 && !on.includes(j)); if (b >= 0) on[slot] = b; } }));
  return s;
}
function solve(M, iters) { // regret matching for a zero-sum matrix; returns average strategy and value
  const n = M.length, m = M[0].length, R = Array(n).fill(0), C = Array(m).fill(0), P = R.slice(), Q = C.slice();
  const strat = (r) => { const t = r.reduce((a, v) => a + Math.max(0, v), 0); return r.map((v) => (t ? Math.max(0, v) / t : 1 / r.length)); };
  for (let t = 0; t < iters; t++) {
    const p = strat(R), q = strat(C), u = M.map((row) => row.reduce((a, v, j) => a + v * q[j], 0)), w = q.map((_, j) => M.reduce((a, row, i) => a + row[j] * p[i], 0));
    const v = u.reduce((a, x, i) => a + x * p[i], 0);
    u.forEach((x, i) => { R[i] += x - v; P[i] += p[i]; }); w.forEach((x, j) => { C[j] += v - x; Q[j] += q[j]; });
  }
  const p = P.map((x) => x / iters), q = Q.map((x) => x / iters);
  return { p, v: M.reduce((a, row, i) => a + p[i] * row.reduce((b, x, j) => b + x * q[j], 0), 0) };
}
function search(worlds, state, ms) {
  const t0 = Date.now(), mine = actions(worlds[0], state, 0, 10);
  const theirs = worlds.map((W) => actions(W, state, 1, 8));
  const M = mine.map((a) => theirs[0].map((_, j) => worlds.reduce((t, W, w) => t + value(W, step(W, state, a, theirs[w][j] || theirs[w][0])), 0) / worlds.length));
  // deepen the most promising cells first until the budget is spent
  const first = solve(M, 100).p;
  const order = mine.map((_, i) => i).sort((a, b) => first[b] - first[a]);
  for (const i of order) for (let j = 0; j < M[i].length; j++) {
    if (Date.now() - t0 > ms) return { mine, p: solve(M, 300).p };
    M[i][j] = worlds.reduce((t, W, w) => {
      const s = step(W, state, mine[i], theirs[w][j] || theirs[w][0]);
      if (!alive(s, 0) || !alive(s, 1)) return t + value(W, s);
      const A = actions(W, s, 0, 4), B = actions(W, s, 1, 4);
      return t + solve(A.map((a) => B.map((b) => value(W, step(W, s, a, b)))), 40).v;
    }, 0) / worlds.length;
  }
  return { mine, p: solve(M, 300).p };
}
if (typeof self !== 'undefined') self.onmessage = (e) => { const d = e.data; net = d.net || null; self.postMessage({ id: d.id, result: search(d.worlds, d.state, d.ms) }); };
if (typeof module !== 'undefined') module.exports = { search, features, setNet: (n) => (net = n) };
