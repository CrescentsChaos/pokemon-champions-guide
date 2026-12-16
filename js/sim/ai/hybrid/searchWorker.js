/* Abstract 2-ply simultaneous search. world = { units:[[...mine],[...theirs]], dmg[side][attacker][move][target] } */
let net = null; // { layers:[{w:[[..]],b:[..]}] } distilled value net over features(); null = heuristic only
const alive = (s, side) => s.hp[side].filter((h) => h > 0).length;
function speed(W, s, side, i) {
  let v = W.units[side][i].spe * ((s.mul && s.mul[side][i]) || 1);
  const left = (W.tw && W.tw[side]) || 0;
  if (s.tail && s.tail[side] && !left) v *= 2; // set during this search
  if (left === 1 && s.ply > 0) v /= 2; // ran out after the first turn
  return v;
}
const quicker = (s, a, b) => (s.tr ? a < b : a > b);
/** Share of on-field matchups where side 0 moves first, from -1 to 1. */
function edge(W, s) {
  let e = 0;
  for (const i of s.on[0]) for (const t of s.on[1]) if (s.hp[0][i] > 0 && s.hp[1][t] > 0) { const a = speed(W, s, 0, i), b = speed(W, s, 1, t); e += quicker(s, a, b) ? 1 : quicker(s, b, a) ? -1 : 0; }
  return e / 4;
}
function features(W, s) {
  const sum = (side, f) => s.on[side].reduce((a, i) => a + (s.hp[side][i] > 0 ? f(W.units[side][i], i) : 0), 0);
  const hp = (side) => s.hp[side].reduce((a, b) => a + b, 0);
  const best = (side) => sum(side, (u, i) => Math.max(0, ...u.moves.map((m, k) => Math.max(0, ...s.on[1 - side].map((t) => (s.hp[1 - side][t] > 0 ? W.dmg[side][i][k][t] : 0))))));
  return [hp(0) - hp(1), alive(s, 0) - alive(s, 1), edge(W, s), sum(0, (u) => u.boost) - sum(1, (u) => u.boost), best(0) - best(1)];
}
function value(W, s) {
  if (!alive(s, 1)) return alive(s, 0) ? 10 : 0; if (!alive(s, 0)) return -10;
  const x = features(W, s);
  const h = x[0] + 1.2 * x[1] + 0.8 * x[2] + 0.1 * x[3] + 0.35 * x[4]; // x[1] doubles as switch preservation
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
      if (m.off) return;
      if (m.protect) return out.push({ slot, i, mi, protect: true, p: s.guard[side][i] ? -1 : 0.25 });
      if (m.draw) return out.push({ slot, i, mi, p: s.on[side].some((j, k) => k !== slot && j != null && s.hp[side][j] > 0) ? 0.9 : -1 });
      if (m.tail) return out.push({ slot, i, mi, p: (s.tail && s.tail[side]) || (W.tw && W.tw[side]) ? -1 : 1.2 });
      if (m.room) return out.push({ slot, i, mi, p: (side ? -1 : 1) * edge(W, s) < 0 ? 1.3 : -1 });
      const ts = s.on[foe].map((t, ts) => ({ t, ts })).filter((x) => x.t != null && s.hp[foe][x.t] > 0);
      (m.spread ? ts.slice(0, 1) : ts).forEach((x) => { const d = W.dmg[side][i][mi][x.t]; out.push({ slot, i, mi, ts: x.ts, p: d + (d >= s.hp[foe][x.t] ? 0.5 : 0) + (m.slow ? 0.4 : 0) + (m.para && !W.units[foe][x.t].noPar && !(s.par && s.par[foe][x.t]) ? 0.6 : 0) }); });
    });
    s.hp[side].forEach((h, b) => { if (h > 0 && !s.on[side].includes(b)) out.push({ slot, i, to: b, p: 0.1 }); });
    return out.length ? out : [{ p: 0, none: true }];
  });
  const joint = [];
  for (const a of per[0]) for (const b of per[1] || [{ p: 0, none: true }]) if (a.to === undefined || a.to !== b.to) joint.push({ a: [a, b], p: a.p + b.p });
  return joint.sort((x, y) => y.p - x.p).slice(0, k);
}
function step(W, s0, mine, theirs) {
  const s = { hp: s0.hp.map((x) => x.slice()), on: s0.on.map((x) => x.slice()), guard: [{}, {}], tr: !!s0.tr, tail: (s0.tail || [false, false]).slice(), mul: [0, 1].map((k) => ({ ...(s0.mul && s0.mul[k]) })), par: [0, 1].map((k) => ({ ...(s0.par && s0.par[k]) })), ply: (s0.ply || 0) + 1 };
  const all = [mine, theirs].flatMap((j, side) => j.a.filter((a) => !a.none).map((a) => ({ a, side })));
  all.forEach(({ a, side }) => { if (a.to !== undefined) s.on[side][a.slot] = a.to; if (a.protect && !s0.guard[side][a.i]) s.guard[side][a.i] = true; });
  const queue = all.filter((x) => x.a.mi !== undefined && !x.a.protect);
  const pri = ({ a, side }) => W.units[side][a.i].moves[a.mi].pri;
  // re-pick the next mover each time, so speed drops apply within the same turn
  const first = (x, y) => pri(x) > pri(y) || (pri(x) === pri(y) && quicker(s0, speed(W, s, x.side, x.a.i), speed(W, s, y.side, y.a.i)));
  const draw = [null, null]; // who is pulling single-target attacks this turn
  while (queue.length) {
    const next = queue.reduce((best, x) => (first(x, best) ? x : best));
    queue.splice(queue.indexOf(next), 1);
    const { a, side } = next;
    const foe = 1 - side, m = W.units[side][a.i].moves[a.mi]; if (s.hp[side][a.i] <= 0) continue;
    const act = s0.par && s0.par[side][a.i] ? 0.75 : 1; // full paralysis, as expected value
    if (m.draw) { draw[side] = { i: a.i, powder: m.draw === 'powder' }; continue; }
    if (m.tail) { s.tail[side] = true; continue; }
    if (m.room) { s.tr = !s0.tr; continue; }
    let ts = m.spread ? s.on[foe] : [s.on[foe][a.ts]];
    if (!m.spread && !(s.hp[foe][ts[0]] > 0)) ts = [s.on[foe][1 - a.ts]]; // retarget, as the game does
    const d = draw[foe];
    if (d && !m.spread && s.hp[foe][d.i] > 0 && !W.units[side][a.i].ignoreDraw && !(d.powder && W.units[side][a.i].noPowder)) ts = [d.i];
    ts.forEach((t) => { if (s.hp[foe][t] > 0 && !s.guard[foe][t]) s.hp[foe][t] = Math.max(0, s.hp[foe][t] - W.dmg[side][a.i][a.mi][t] * m.acc * act);
      if (s.hp[foe][t] > 0 && !s.guard[foe][t]) {
        if (m.slow) s.mul[foe][t] = (s.mul[foe][t] || 1) * (1 - m.acc / 3);
        if (m.para && !W.units[foe][t].noPar && !s.par[foe][t]) { s.par[foe][t] = true; s.mul[foe][t] = (s.mul[foe][t] || 1) / 2; }
      }
    });
  }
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
