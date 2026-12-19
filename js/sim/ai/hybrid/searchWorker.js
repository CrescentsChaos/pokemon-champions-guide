/* Abstract 2-ply simultaneous search. world = { units:[[...mine],[...theirs]], dmg[side][attacker][move][target], wx0, scr0 }
 *
 * Beyond raw damage the model tracks (all as small expected-value approximations):
 *   weather      s.wx = { w, t }: set by Drizzle-style switch-ins and Rain Dance, ticks down each turn. It doubles Swift Swim / Chlorophyll / Sand Rush /
 *                Slush Rush Speed, scales Water / Fire damage (1.5x / 0.5x), makes Hurricane / Thunder / Blizzard accurate and lets Electro Shot / Solar Beam
 *                skip their charge turn (without the weather a charge move delivers half its damage per turn).
 *   disruption   Fake Out (flinch), Quash (target moves last), Encore (locks the last move; Fake Out / Protect / status become useless), Taunt, Prankster (+1 on
 *                status moves, no effect on Dark types), Will-O-Wisp (burn halves physical damage, 1/16 chip), screens, Parting Shot (-1 Atk/SpA).
 *   pivots       U-turn / Flip Turn / Volt Switch / Parting Shot switch the user out after acting; switch-ins can set weather (Drizzle) or heal the ally (Hospitality).
 *   healing      Recover-style moves, Life Dew, Heal Pulse, valued by how much health they restore times how much the healed Pokemon is worth.
 */
let net = null; // { layers:[{w:[[..]],b:[..]}] } distilled value net over features(); null = heuristic only
const VALUE_SCALE = 2.5;
const alive = (s, side) => s.hp[side].filter((h) => h > 0).length;
const WXM = { rain: { Water: 1.5, Fire: 0.5 }, sun: { Fire: 1.5, Water: 0.5 } };
const wxm = (ty, w) => (w && WXM[w] && WXM[w][ty]) || 1;
const wxOf = (s) => (s.wx && s.wx.w) || null;
const depOf = (u, w) => (w && u && u.dep && u.dep[w]) || 0;
/** Weather dependence of a side's remaining Pokemon (field counts fully, bench 30%), optionally leaving one Pokemon out. */
function depTeam(W, s, side, w, exclude) {
  let t = 0; s.hp[side].forEach((h, i) => { if (!(h > 0) || i === exclude) return; t += (s.on[side].includes(i) ? 1 : 0.3) * depOf(W.units[side][i], w); }); return t;
}
function speed(W, s, side, i) {
  const u = W.units[side][i];
  let v = u.spe * ((s.mul && s.mul[side][i]) || 1);
  if (u.swm && wxOf(s) === u.swm) v *= 2; // Swift Swim & co: u.spe is the weather-free Speed
  const left = (W.tw && W.tw[side]) || 0;
  if (s.tail && s.tail[side] && !left) v *= 2; // set during this search
  if (left === 1 && s.ply > 0) v /= 2; // ran out after the first turn
  return v;
}
const quicker = (s, a, b) => (s.tr ? a < b : a > b);
/** Share of on-field matchups where side 0 moves first, from -1 to 1. */
function edge(W, s, normalOrder) { // normalOrder: ignore Trick Room (who is faster when it is not up)
  let e = 0; const q = normalOrder ? (a, b) => a > b : (a, b) => quicker(s, a, b);
  for (const i of s.on[0]) for (const t of s.on[1]) if (s.hp[0][i] > 0 && s.hp[1][t] > 0) { const a = speed(W, s, 0, i), b = speed(W, s, 1, t); e += q(a, b) ? 1 : q(b, a) ? -1 : 0; }
  return e / 4;
}
/** Turns of Tailwind left for a side in state s (a Tailwind set during the search has 3 left after its own turn). */
const twLeft = (W, s, side) => { const w0 = (W.tw && W.tw[side]) || 0; return s.tail && s.tail[side] && !w0 ? Math.max(0, 3 - (s.ply - (s.twAt && s.twAt[side] != null ? s.twAt[side] : s.ply))) : Math.max(0, w0 - (s.ply || 0)); };
/** Turns of Trick Room left in state s (0 when it is not up). Root value from the game (s.trT), 4 after a Trick Room set during the search. */
const trLeft = (s) => (!s.tr ? 0 : s.trAt != null ? Math.max(0, 4 - (s.ply - s.trAt)) : Math.max(0, (s.trT == null ? 3 : s.trT) - (s.ply || 0)));
/** Turns of a screen (c = 'P' Reflect-like, 'S' Light-Screen-like) left for a side. */
const scrLeft = (W, s, side, c) => (s.scr && s.scr[side][c] > 0 ? 4 : Math.max(0, ((W.scrT && W.scrT[side] && W.scrT[side][c]) || (W.scr0 && W.scr0[side][c] ? 3 : 0)) - (s.ply || 0)));
const STATUS_KEY = { par: 'par', brn: 'brn', slp: 'slp', frz: 'slp', psn: 'psn', tox: 'psn' };
/** How much of status k (par | brn | slp | psn) Pokemon i of a side has: the status it came with (s.stat, public), plus what the search inflicts (s.par, s.brn). */
function statusOf(s, side, i, k) {
  const st = s.stat && s.stat[side] && s.stat[side][i]; let v = st && STATUS_KEY[st] === k ? 1 : 0;
  if (k === 'par' && s.par && s.par[side][i]) v = 1;
  if (k === 'brn' && s.brn && s.brn[side][i]) v = Math.max(v, s.brn[side][i]);
  return v;
}
const WXI = { rain: 0, sun: 1, sand: 2, snow: 3, hail: 3 };
/** Feature order: the first five are the original ones (an old 5-input net still works on them), the rest are new. Everything is from side 0's point of view,
 *  except Trick Room / weather indicators, which are about the field. Only things both players can see (or the model's own bookkeeping) go in. */
const FEATURE_NAMES = ['hp', 'alive', 'speedEdge', 'boosts', 'bestDamage', 'tailwindLeft', 'trickRoomLeft', 'trickRoomXslow', 'par', 'brn', 'slpFrz', 'psn', 'screens', 'rain', 'sun', 'sand', 'snow', 'weatherDep', 'protectedLast',
  // appended (older, smaller nets read the leading features only, so never reorder)
  'twMine', 'twFoe', 'reflectMine', 'lightScreenMine', 'reflectFoe', 'lightScreenFoe', 'terrElectric', 'terrGrassy', 'terrMisty', 'terrPsychic',
  'parMine', 'brnMine', 'slpMine', 'parFoe', 'brnFoe', 'slpFoe', 'teraReadyMine', 'teraReadyFoe', 'teraActiveMine', 'teraActiveFoe',
  'fastestIsMine', 'spd00', 'spd01', 'spd10', 'spd11', 'superEffMine', 'superEffFoe', 'resistedMine', 'resistedFoe', 'koThreatMine', 'koThreatFoe',
  'spreadDamageMine', 'spreadDamageFoe', 'winConMine', 'winConFoe', 'switchHistoryMine', 'switchHistoryFoe', 'protectHistoryMine', 'protectHistoryFoe',
  ...Array.from({ length: 6 }, (_, i) => `hpMine${i + 1}`), ...Array.from({ length: 6 }, (_, i) => `hpFoe${i + 1}`),
  ...[0, 1].flatMap((side) => Array.from({ length: 6 }, (_, i) => {
    const perspective = side ? 'Foe' : 'Mine';
    return ['known', 'active', 'speed', 'power', 'worth', 'utility', 'physical', 'boost', 'weatherDep', 'spreadMoves', 'supportMoves', 'switches', 'protects']
      .map((name) => `${name}${perspective}${i + 1}`);
  }).flat()), 'protectStreakMine', 'protectStreakFoe', 'switchLastMine', 'switchLastFoe', 'hpPowerMine', 'hpPowerFoe', 'switchStreakMine', 'switchStreakFoe'];
const NFEAT = FEATURE_NAMES.length;
function features(W, s) {
  const sum = (side, f) => s.on[side].reduce((a, i) => a + (s.hp[side][i] > 0 ? f(W.units[side][i], i) : 0), 0);
  const hp = (side) => s.hp[side].reduce((a, b) => a + b, 0);
  const best = (side) => sum(side, (u, i) => Math.max(0, ...u.moves.map((m, k) => Math.max(0, ...s.on[1 - side].map((t) => (s.hp[1 - side][t] > 0 ? hitDmg(W, s, side, i, k, t) : 0))))));
  const x = [hp(0) - hp(1), alive(s, 0) - alive(s, 1), edge(W, s), sum(0, (u) => u.boost || 0) - sum(1, (u) => u.boost || 0), best(0) - best(1)];
  const tr = trLeft(s) / 5;
  x.push((twLeft(W, s, 0) - twLeft(W, s, 1)) / 4, tr, tr * edge(W, s, true)); // Trick Room x (side 0 is the faster side in normal order): negative weight = Trick Room helps the slower side
  const stat = (side, k) => s.hp[side].reduce((a, h, i) => (h > 0 ? a + statusOf(s, side, i, k) * (s.on[side].includes(i) ? 1 : 0.3) : a), 0); // field counts fully, bench 30%
  ['par', 'brn', 'slp', 'psn'].forEach((k) => x.push((stat(0, k) - stat(1, k)) / 2));
  const scr = (side) => ['P', 'S'].reduce((a, c) => a + Math.min(5, scrLeft(W, s, side, c)) / 5, 0);
  x.push((scr(0) - scr(1)) / 2);
  const w = wxOf(s), tf = w ? Math.min(1, Math.max(0, s.wx.t || 0) / 5) : 0, wi = w == null ? -1 : WXI[w] == null ? -1 : WXI[w];
  for (let k = 0; k < 4; k++) x.push(k === wi ? tf : 0);
  x.push(w ? Math.max(-2, Math.min(2, (depTeam(W, s, 0, w) - depTeam(W, s, 1, w)) * tf)) / 2 : 0); // who profits from the weather that is up, scaled by how long it lasts
  const prot = (side) => s.on[side].reduce((a, i) => a + (i != null && s.hp[side][i] > 0 && s.guard ? Number(s.guard[side][i] || 0) : 0), 0);
  x.push((prot(0) - prot(1)) / 2); // Protected last turn: it cannot be relied on again
  extraFeatures(W, s, x);
  return x;
}
const TERRAINS = ['electric', 'grassy', 'misty', 'psychic'];
function extraFeatures(W, s, x) {
  const live = (side, slot) => { const i = s.on[side][slot]; return i != null && s.hp[side][i] > 0 ? i : null; };
  x.push(twLeft(W, s, 0) / 4, twLeft(W, s, 1) / 4);
  [0, 1].forEach((side) => ['P', 'S'].forEach((c) => x.push(Math.min(5, scrLeft(W, s, side, c)) / 5)));
  const tl = s.terr ? Math.max(0, s.terr.t - (s.ply || 0)) / 5 : 0;
  TERRAINS.forEach((t) => x.push(s.terr && s.terr.w === t ? tl : 0));
  [0, 1].forEach((side) => ['par', 'brn', 'slp'].forEach((k) => x.push([0, 1].reduce((a, slot) => { const i = live(side, slot); return i == null ? a : a + statusOf(s, side, i, k); }, 0) / 2)));
  const T = s.tera;
  x.push(T && T.ready[0] ? 1 : 0, T && T.ready[1] ? 1 : 0);
  [0, 1].forEach((side) => x.push(T ? [0, 1].filter((slot) => { const i = live(side, slot); return i != null && T.on[side][i]; }).length : 0));
  const pairs = [], all = [[], []];
  for (const a of [0, 1]) for (const b of [0, 1]) {
    const i = live(0, a), t = live(1, b); if (i == null || t == null) { pairs.push(0); continue; }
    const u = speed(W, s, 0, i), v = speed(W, s, 1, t); pairs.push(quicker(s, u, v) ? 1 : quicker(s, v, u) ? -1 : 0);
  }
  [0, 1].forEach((side) => [0, 1].forEach((slot) => { const i = live(side, slot); if (i != null) all[side].push(speed(W, s, side, i)); }));
  const top = (side) => (s.tr ? Math.min(...all[side]) : Math.max(...all[side]));
  x.push(all[0].length && all[1].length ? (quicker(s, top(0), top(1)) ? 1 : quicker(s, top(1), top(0)) ? -1 : 0) : 0, ...pairs);
  const count = (side, test) => { let n = 0; for (const a of [0, 1]) for (const b of [0, 1]) { const i = live(side, a), t = live(1 - side, b); if (i != null && t != null && test(i, t)) n++; } return n / 4; };
  const eff = (side, i, t) => (W.eff && W.eff[side][i] && W.eff[side][i][t] != null ? W.eff[side][i][t] : 1);
  x.push(count(0, (i, t) => eff(0, i, t) > 1), count(1, (i, t) => eff(1, i, t) > 1), count(0, (i, t) => eff(0, i, t) < 1), count(1, (i, t) => eff(1, i, t) < 1));
  [0, 1].forEach((side) => x.push(count(side, (i, t) => W.units[side][i].moves.some((m, k) => hitDmg(W, s, side, i, k, t) >= s.hp[1 - side][t]))));
  const spreadThreat = (side) => s.on[side].reduce((total, i) => total + (s.hp[side][i] > 0
    ? Math.max(0, ...W.units[side][i].moves.filter((m) => m.spread).map((m) => s.on[1 - side].reduce((damage, t) => damage + (s.hp[1 - side][t] > 0 ? Math.min(s.hp[1 - side][t], hitDmg(W, s, side, i, W.units[side][i].moves.indexOf(m), t)) : 0), 0)))
    : 0), 0);
  x.push(Math.min(1, spreadThreat(0) / 2), Math.min(1, spreadThreat(1) / 2));
  const winCon = (side) => s.hp[side].reduce((best, hp, i) => hp > 0 ? Math.max(best, (W.units[side][i].pow || 0) * hp) : best, 0);
  x.push(winCon(0), winCon(1));
  [0, 1].forEach((side) => {
    const history = s.switches && s.switches[side] || [];
    x.push(Math.min(1, history.reduce((a, n) => a + n, 0) / 8));
  });
  [0, 1].forEach((side) => {
    const history = s.protects && s.protects[side] || [];
    x.push(Math.min(1, history.reduce((a, n) => a + n, 0) / 8));
  });
  [0, 1].forEach((side) => {
    for (let i = 0; i < 6; i++) x.push(Math.max(0, Math.min(1, s.hp[side][i] || 0)));
  });
  const weather = wxOf(s);
  [0, 1].forEach((side) => {
    for (let i = 0; i < 6; i++) {
      const u = W.units[side][i], known = !!(u && u.moves && u.moves.length);
      x.push(known ? 1 : 0, known && s.on[side].includes(i) ? 1 : 0,
        known ? Math.max(0, Math.min(1, speed(W, s, side, i) / 400)) : 0,
        known ? Math.max(0, Math.min(1, u.pow || 0)) : 0,
        known ? Math.max(0, Math.min(1, (u.worth || 0) / 2)) : 0,
        known ? Math.max(0, Math.min(1, (u.util || 0) / 2)) : 0,
        known ? Math.max(0, Math.min(1, u.phys || 0)) : 0,
        known ? Math.max(-1, Math.min(1, (u.boost || 0) / 6)) : 0,
        known ? Math.max(0, Math.min(1, depOf(u, weather) / 2)) : 0,
        known ? Math.min(1, u.moves.filter((m) => m.spread).length / 4) : 0,
        known ? Math.min(1, (u.supN || 0) / 4) : 0,
        known ? Math.min(1, (s.switches && s.switches[side][i] || 0) / 4) : 0,
        known ? Math.min(1, (s.protects && s.protects[side][i] || 0) / 4) : 0);
    }
  });
  [0, 1].forEach((side) => x.push(Math.min(1, s.on[side].reduce((n, i) => n + ((s.streak && s.streak[side][i]) || 0), 0) / 4)));
  [0, 1].forEach((side) => x.push(Math.min(1, (s.switchLast && s.switchLast[side] || 0) / 2)));
  [0, 1].forEach((side) => x.push(Math.min(1, s.on[side].reduce((n, i) => {
    if (i == null || !(s.hp[side][i] > 0)) return n;
    const u = W.units[side][i];
    return n + Math.max(0, ...u.moves.map((m, k) => m.hpMode ? Math.max(0, ...s.on[1 - side].map((t) => t == null ? 0 : hitDmg(W, s, side, i, k, t))) : 0));
  }, 0) / 2)));
  [0, 1].forEach((side) => x.push(Math.min(1, (s.switchStreak && s.switchStreak[side] || 0) / 4)));
}
const mlp = (layers, v) => layers.reduce((u, l, n) => l.w.map((row, i) => { let z = l.b[i]; for (let j = 0; j < row.length; j++) z += row[j] * u[j]; return n < layers.length - 1 ? Math.max(0, z) : z; }), v)[0];
/** What the policy net knows about one joint action of side 0: 15 numbers per slot. */
function actionFeatures(W, s, joint) {
  return [0, 1].flatMap((k) => {
    const a = joint.a[k], f = Array(15).fill(0);
    if (!a || a.none) { f[0] = 1; return f; }
    // Slot 13 is reserved for compatibility with older policy input sizes.
    // The generator's ranking is used only to prune candidates.
    if (a.to !== undefined) { f[2] = 1; f[14] = s.hp[0][a.to]; return f; }
    const m = W.units[0][a.i].moves[a.mi];
    if (a.protect) { f[1] = 1; return f; }
    f[3] = m.sup ? 1 : 0; f[4] = m.spread ? 1 : 0; f[5] = (m.pri || 0) / 5;
    const ts = (m.spread ? s.on[1] : [s.on[1][a.ts || 0]]).filter((t) => t != null && s.hp[1][t] > 0);
    if (!a.ally) ts.forEach((t) => { const d = m.sup ? 0 : hitDmg(W, s, 0, a.i, a.mi, t) * accIn(s, m); f[6] += Math.min(d, s.hp[1][t]); if (d >= s.hp[1][t]) f[7] += 0.5; f[8] += s.hp[1][t] / ts.length; });
    f[9] = m.fo ? 1 : 0; f[10] = m.tail || m.room || m.slow || m.para ? 1 : 0; f[11] = m.wx || m.scr || m.heal || m.draw ? 1 : 0; f[12] = m.pivot ? 1 : 0;
    return f;
  });
}
/** 0-ply: the policy net alone ranks the joint actions. No lookahead. */
function policyOnly(worlds, state) {
  const W = worlds[0], mine = actions(W, state, 0, 10), x = features(W, state);
  const z = mine.map((j) => mlp(net.policy.layers, policyInput(x, actionFeatures(W, state, j), net.policy.layers))), top = Math.max(...z), e = z.map((v) => Math.exp(v - top)), sum = e.reduce((a, b) => a + b, 0);
  return { mine, p: e.map((v) => v / sum), u: null };
}
async function policyOnlyBatched(worlds, state, scoreBatch) {
  const W = worlds[0], mine = actions(W, state, 0, 10), x = features(W, state);
  const z = await scoreBatch(net.policy.layers, mine.map((a) => policyInput(x, actionFeatures(W, state, a), net.policy.layers)));
  const top = Math.max(...z), e = z.map((v) => Math.exp(v - top)), sum = e.reduce((a, b) => a + b, 0);
  return { mine, p: e.map((v) => v / sum), u: null };
}
function policyInput(x, a, layers) {
  const n = layers[0].w[0].length, stateSize = Math.max(0, n - a.length);
  return networkInput(x.slice(0, stateSize).concat(Array(Math.max(0, stateSize - x.length)).fill(0), a), layers);
}
/** Damage of one attack in the state s: the world's table is for the weather that was up when it was built, so correct for the weather now,
 *  a burn on the attacker, Atk/SpA drops, screens put up during the search, and the charge turn of two-turn moves. */
function hitDmg(W, s, side, i, mi, t, ally) { // ally: the target is the user's own partner (table W.dmgA)
  const u = W.units[side][i], m = u.moves[mi], foe = ally ? side : 1 - side;
  let d = ally ? (W.dmgA && W.dmgA[side][i][mi] ? W.dmgA[side][i][mi][t] : 0) : W.dmg[side][i][mi][t]; if (!(d > 0)) return 0;
  if (m.hpMode && W.refHp) {
    const target = m.hpMode === 'target', pside = target ? foe : side, idx = target ? t : i;
    const ref = W.refHp[pside][idx];
    if (ref != null) d *= hpPower(m, s.hp[pside][idx]) / hpPower(m, ref);
  }
  if (!ally && m.spread && s.on[foe].filter((target) => target != null && s.hp[foe][target] > 0).length < 2) d *= 4 / 3;
  const w = wxOf(s);
  if (m.ty) d *= wxm(m.ty, w) / wxm(m.ty, W.wx0);
  if (s.brn && s.brn[side][i] && m.cat === 'P' && !u.guts) d *= 1 - 0.5 * s.brn[side][i];
  if (s.dm && s.dm[side][i]) d *= s.dm[side][i];
  const c = m.cat === 'P' ? 'P' : 'S';
  if (s.scr && s.scr[foe][c] > 0 && !(W.scr0 && W.scr0[foe][c])) d *= 2 / 3;
  if (m.chg && m.chg !== w) d *= 0.5; // charge turn not skipped: on average half the damage per turn
  return d;
}
const accIn = (s, m) => { const w = wxOf(s); return m.accw && w && m.accw[w] != null ? m.accw[w] : m.acc; };
/** Extra value (side 0 minus side 1) for what the plain features cannot see: weather, disruption, screens, and the worth of utility Pokemon. */
function leafExtra(W, s) {
  const w = wxOf(s), tf = w ? Math.min(1, Math.max(0, s.wx.t || 0) / 3) : 0; // a weather about to run out is worth less
  let e = 0;
  [0, 1].forEach((side) => {
    let v = 0;
    s.hp[side].forEach((h, i) => {
      const u = W.units[side][i]; if (!u || !(h > 0) || !u.moves) return;
      v += 0.5 * ((u.worth == null ? 1 : u.worth) - 1) * h; // health on a Pokemon that is worth more than its damage output counts for more
      if (s.on[side].includes(i)) {
        if (s.disguised && s.disguised[side][i]) v += 0.1;
        const d = depOf(u, w); if (d) v += 0.45 * d * (0.4 + 0.6 * tf); // Swift Swim sweeper / Electro Shot / Hurricane under its weather
        if (w && u.anti && u.anti[w]) v -= 0.3 * u.anti[w]; // moves the weather halves
        if (s.brn && s.brn[side][i]) v -= 0.35 * s.brn[side][i] * (u.phys || 0) * (u.guts ? 0 : 1);
        if (s.taunt && s.taunt[side][i]) v -= 0.1 * (u.supN || 0);
        if (s.enc && s.enc[side][i] != null) { const lm = u.moves[s.enc[side][i]]; v -= lm && lm.sup ? 0.3 : 0.05; }
        if (s.dm && s.dm[side][i]) v -= 0.4 * (1 - s.dm[side][i]);
      } else if (u.setter && u.setter !== w) v += 0.18 * Math.min(1.5, depTeam(W, s, side, u.setter, i)); // a setter in the back can restart the weather
    });
    ['P', 'S'].forEach((c) => { if ((s.scr && s.scr[side][c] > 0) || (W.scr0 && W.scr0[side][c])) v += 0.2; });
    e += (side ? -1 : 1) * v;
  });
  const bestAdj = (side) => s.on[side].reduce((a, i) => a + (s.hp[side][i] > 0 ? Math.max(0, ...W.units[side][i].moves.map((m, k) => Math.max(0, ...s.on[1 - side].map((t) => (s.hp[1 - side][t] > 0 ? hitDmg(W, s, side, i, k, t) * accIn(s, m) : 0))))) : 0), 0);
  const bestRaw = (side) => s.on[side].reduce((a, i) => a + (s.hp[side][i] > 0 ? Math.max(0, ...W.units[side][i].moves.map((m, k) => Math.max(0, ...s.on[1 - side].map((t) => (s.hp[1 - side][t] > 0 ? W.dmg[side][i][k][t] * m.acc : 0))))) : 0), 0);
  e += 0.35 * ((bestAdj(0) - bestAdj(1)) - (bestRaw(0) - bestRaw(1)));
  return Math.max(-2.5, Math.min(2.5, e));
}
function valueContext(W, s) {
  if (!alive(s, 1)) return alive(s, 0) ? 10 : 0; if (!alive(s, 0)) return -10;
  const x = features(W, s);
  if (net) return { x };
  const h = x[0] + 1.2 * x[1] + 0.8 * x[2] + 0.1 * x[3] + 0.35 * x[4]; // x[1] doubles as switch preservation
  return { x, h, x2: leafExtra(W, s) };
}
function networkInput(x, layers) {
  const nin = layers[0].w[0].length;
  return nin === x.length ? x : nin < x.length ? x.slice(0, nin) : x.concat(Array(nin - x.length).fill(0));
}
function value(W, s) {
  const c = valueContext(W, s);
  if (typeof c === 'number') return c;
  if (!net) return c.h + c.x2;
  const learned = Math.max(-1, Math.min(1, mlp(net.layers, networkInput(c.x, net.layers))));
  return VALUE_SCALE * learned;
}
async function valuesBatched(entries, scoreBatch) {
  const out = Array(entries.length), pending = [];
  entries.forEach(({ W, s }, i) => {
    const c = valueContext(W, s);
    if (typeof c === 'number') out[i] = c;
    else if (!net) out[i] = c.h + c.x2;
    else pending.push({ i, c });
  });
  if (pending.length) {
    const layers = net.layers, scores = await scoreBatch(layers, pending.map(({ c }) => networkInput(c.x, layers)));
    pending.forEach(({ i, c }, j) => { out[i] = VALUE_SCALE * Math.max(-1, Math.min(1, scores[j])); });
  }
  return out;
}
const allyOn = (s, side, i) => { const j = s.on[side].find((k) => k != null && k !== i && s.hp[side][k] > 0); return j == null ? null : j; };
function hpPower(m, hp) {
  const h = Math.max(0, Math.min(1, hp));
  if (m.hpMode === 'low') return h <= 0.0417 ? 200 : h <= 0.1042 ? 150 : h <= 0.2083 ? 100 : h <= 0.3542 ? 80 : h <= 0.6875 ? 40 : 20;
  if (m.hpMode === 'target') return m.basePower === 100 ? Math.max(1, Math.floor(100 * h)) : Math.max(1, Math.floor(120 * h) + 1);
  return Math.max(1, Math.floor((m.basePower || 150) * h));
}
function supP(W, s, side, i, m, foe, t) { // what a targeted support move is worth, on the same scale as damage dealt
  const tu = W.units[foe][t], u = W.units[side][i]; if (!tu || !tu.moves) return 0;
  if (u.prank && tu.dark) return 0; // Prankster moves fail against Dark types
  if (m.taunt) return s.taunt && s.taunt[foe][t] ? 0 : 0.1 + 0.16 * Math.min(2, tu.supN || 0);
  if (m.enc) { const l = s.last && s.last[foe][t]; if (l == null || (s.enc && s.enc[foe][t] != null)) return 0; const lm = tu.moves[l]; return !lm ? 0 : lm.fo || lm.first ? 0.85 : lm.sup ? 0.6 : 0.05; }
  if (m.quash) {
    const ally = allyOn(s, side, i); const slower = ally != null && quicker(s, speed(W, s, foe, t), speed(W, s, side, ally));
    const first = u.prank || quicker(s, speed(W, s, side, i), speed(W, s, foe, t));
    return (0.12 + (slower ? 0.5 * Math.min(1, tu.pow || 0.4) : 0)) * (first ? 1 : 0.1);
  }
  if (m.brn) return tu.noBrn || (s.brn && s.brn[foe][t]) ? 0 : (0.08 + 0.55 * (tu.phys || 0) * Math.min(1, tu.pow || 0.5)) * m.acc;
  if (m.dm) return 0.18 + 0.3 * Math.min(1, tu.pow || 0.4); // Parting Shot
  return 0;
}
function priorityRisk(W, s, side, target) {
  const hp = s.hp[side][target]; if (!(hp > 0)) return 0;
  return Math.max(0, ...s.on[1 - side].filter((i) => i != null && s.hp[1 - side][i] > 0).flatMap((i) =>
    W.units[1 - side][i].moves.map((m, k) => {
      if (m.sup || m.off || !(m.pri > 0) || (m.first && s.used && s.used[1 - side][i])) return 0;
      const ratio = hitDmg(W, s, 1 - side, i, k, target) / hp;
      return (m.acc == null ? 1 : m.acc) * (ratio >= 1 ? 1 : 0.45 * Math.max(0, Math.min(1, (ratio - 0.45) / 0.55)));
    })));
}
function pickBench(W, s, side) { // who a pivot move brings in
  let best = -1, bv = -Infinity;
  s.hp[side].forEach((h, b) => { if (!(h > 0) || s.on[side].includes(b)) return; const u = W.units[side][b]; if (!u || !u.moves || !u.moves.length) return;
    const v = 0.3 * h + (u.worth || 1) - 0.25 * priorityRisk(W, s, side, b) + (u.setter && u.setter !== wxOf(s) ? 0.5 * depTeam(W, s, side, u.setter, null) : 0); if (v > bv) { bv = v; best = b; } });
  return best;
}
function residualHP(W, s, side, i, hp, switching, weather) {
  if (!(hp > 0)) return 0;
  const r = W.units[side][i].res || {}, stat = s.stat && s.stat[side][i];
  const w = weather === undefined ? (s.wx && s.wx.t > 1 ? wxOf(s) : null) : weather;
  const hurt = (d) => { if (r.indirect !== false) hp = Math.max(0, hp - d); };
  const heal = (d) => { if (hp > 0) hp = Math.min(1, hp + d); };
  if (w === 'sand' && !r.sand || w === 'hail' && !r.hail) hurt(1 / 16);
  if (!hp) return 0;
  if (s.terr && s.terr.w === 'grassy' && s.terr.t > 1 && r.grounded) heal(1 / 16);
  if (r.heal) heal(1 / 16); else if (r.sludge) hurt(1 / 8);
  const volatile = !switching && !(s.gone && s.gone[side][i]);
  if (volatile && r.seed) hurt(1 / 8);
  if (volatile && r.curse) hurt(1 / 4);
  if (stat === 'psn' || stat === 'tox') {
    if (r.poisonHeal) heal(1 / 8);
    else hurt(stat === 'psn' ? 1 / 8 : (switching ? 1 : (s.toxic && s.toxic[side][i]) || r.toxic || 1) / 16);
  }
  if (stat === 'brn' || s.brn && s.brn[side][i]) hurt((r.heatproof ? 1 / 32 : 1 / 16) * (stat === 'brn' ? 1 : s.brn[side][i]));
  if (stat === 'frb') hurt(1 / 16);
  if (volatile && r.salt) hurt(r.salt);
  return hp;
}
function residualValue(W, s, side, i, hp, switching, weather) {
  if (!(hp > 0)) return 0;
  const end = residualHP(W, s, side, i, hp, switching, weather);
  return end - hp - (end <= 0 ? 0.65 : 0);
}
function weatherSwitchRisk(W, s, side, out, into, weather, payoff) {
  if (!W.eff) return 0;
  const foe = 1 - side, targets = s.on[side].map((i) => i === out ? into : i);
  const exposure = (st) => targets.reduce((sum, t) => {
    if (t == null || !(st.hp[side][t] > 0)) return sum;
    const danger = Math.max(0, ...st.on[foe].filter((i) => i != null && st.hp[foe][i] > 0 && W.eff[foe][i] && W.eff[foe][i][t] >= 2)
      .map((i) => Math.max(0, ...W.units[foe][i].moves.map((m, k) => m.sup ? 0 : hitDmg(W, st, foe, i, k, t) / Math.max(0.01, st.hp[side][t])))));
    return sum + Math.min(1, danger);
  }, 0);
  const before = exposure(s), after = exposure({ ...s, wx: { w: weather, t: 5 } });
  return Math.min(0.8, 0.24 * after / (1 + 3 * Math.max(0, payoff)) + 0.36 * Math.max(0, after - before));
}
function guardChance(W, s, side, i) {
  const u = W.units[side][i];
  if (!u || !u.moves.some((m) => m.protect)) return 0;
  return s.streak && s.streak[side][i] ? 0.03 : 0.35 + 0.15 * (1 - s.hp[side][i]);
}
function advantage(W, s, side) {
  const aliveDiff = alive(s, side) - alive(s, 1 - side);
  if (aliveDiff) return aliveDiff > 0 ? 1 : 0;
  const activeHp = (k) => s.on[k].reduce((n, i) => n + (i == null ? 0 : s.hp[k][i]), 0);
  return Math.max(0, Math.min(1, (activeHp(side) - activeHp(1 - side) - 0.1) / 0.6));
}
function targetGuardCost(W, s, side, i, mi, target) {
  const foe = 1 - side, u = W.units[side][i], m = u.moves[mi], guard = guardChance(W, s, foe, target);
  if (m.spread || guard < 0.3) return 0;
  const value = (k, t) => Math.min(1, hitDmg(W, s, side, i, k, t) / Math.max(0.01, s.hp[foe][t])) * (1 - guardChance(W, s, foe, t));
  const targets = s.on[foe].filter((t) => t != null && s.hp[foe][t] > 0);
  let alt = Math.max(0, ...targets.filter((t) => t !== target && guardChance(W, s, foe, t) < guard - 0.1).map((t) => value(mi, t)));
  u.moves.forEach((v, k) => { if (v.spread && !v.off && !(v.first && s.used && s.used[side][i]) && lastResortReady(u, k, s, side, i))
    alt = Math.max(alt, targets.reduce((n, t) => n + value(k, t), 0) - (v.all ? 0.3 : 0)); });
  return 0.18 * guard * Math.min(1, alt / Math.max(0.1, value(mi, target)));
}
function perceivedDamage(W, s, side, i, mi, target) {
  if (side !== 1 || !W.decoyDmg || !s.disguised || !s.disguised[0][target]) return hitDmg(W, s, side, i, mi, target);
  const d = W.decoyDmg[i] && W.decoyDmg[i][mi] && W.decoyDmg[i][mi][target] || 0, m = W.units[side][i].moves[mi];
  return m.ty ? d * wxm(m.ty, wxOf(s)) / wxm(m.ty, W.wx0) : d;
}
function actions(W, s, side, k) {
  const foe = 1 - side;
  const threats = new Map();
  const incoming = (target) => { if (threats.has(target)) return threats.get(target); const threat = s.on[foe].reduce((sum, i) => {
    if (i == null || !(s.hp[foe][i] > 0)) return sum;
    return sum + Math.max(0, ...W.units[foe][i].moves.map((m, k) => m.sup || m.off ? 0 : hitDmg(W, s, foe, i, k, target) * accIn(s, m)));
  }, 0); threats.set(target, threat); return threat; };
  const foePressure = (i) => Math.max(0, ...s.on[side].filter((t) => t != null && s.hp[side][t] > 0).map((t) =>
    Math.max(0, ...W.units[foe][i].moves.map((m, k) => m.sup || m.off ? 0 :
      Math.min(1, hitDmg(W, s, foe, i, k, t) / Math.max(0.01, s.hp[side][t])) * (m.pri > 0 ? 1.2 : 1)))));
  const per = s.on[side].map((i, slot) => {
    if (i == null || s.hp[side][i] <= 0) return [{ p: 0, none: true }];
    const out = [], u = W.units[side][i], taunted = s.taunt && s.taunt[side][i], enc = s.enc && s.enc[side][i];
    const ts = s.on[foe].map((t, ts) => ({ t, ts })).filter((x) => x.t != null && s.hp[foe][x.t] > 0);
    u.moves.forEach((m, mi) => {
      if (m.off || (m.first && s.used && s.used[side][i]) || !lastResortReady(u, mi, s, side, i)) return;
      if (enc != null && enc !== mi) return; // Encore: locked into one move
      if (taunted && m.sup) return; // Taunt: no status moves (Protect included)
      if (m.protect) { const streak = s.streak && s.streak[side][i] || 0, threat = incoming(i), hp = s.hp[side][i];
        const koRange = hp > 0 ? Math.min(1, threat / hp) : 1, twoHit = hp > 0 && threat * 2 >= hp ? 0.15 : 0;
        return out.push({ slot, i, mi, protect: true, p: (0.1 + 0.55 * koRange + twoHit) / Math.pow(3, Math.min(streak, 6)) - (streak ? 0.1 : 0) }); }
      if (m.draw) return out.push({ slot, i, mi, p: s.on[side].some((j, k) => k !== slot && j != null && s.hp[side][j] > 0) ? 0.9 : -1 });
      if (m.tail) return out.push({ slot, i, mi, p: (s.tail && s.tail[side]) || (W.tw && W.tw[side]) ? -1 : 1.2 });
      if (m.room) return out.push({ slot, i, mi, p: (side ? -1 : 1) * edge(W, s) < 0 ? 1.3 : -1 });
      if (m.wx) { // Rain Dance & co: only worth it when somebody on the team needs that weather
        if (wxOf(s) === m.wx) return;
        return out.push({ slot, i, mi, p: 0.12 + 0.3 * Math.min(2, depTeam(W, s, side, m.wx, i)) - 0.25 * Math.min(2, depTeam(W, s, foe, m.wx, null)) });
      }
      if (m.scr) { // Reflect / Light Screen / Aurora Veil
        const need = m.scr === 'B' ? ['P', 'S'] : [m.scr]; if (m.req === 'snow' && !/^(snow|hail)$/.test(wxOf(s) || '')) return;
        if (need.every((c) => (s.scr && s.scr[side][c] > 0) || (W.scr0 && W.scr0[side][c]))) return;
        const foes = s.on[foe].filter((t) => t != null && s.hp[foe][t] > 0).map((t) => W.units[foe][t]);
        const share = foes.length ? foes.reduce((a, f) => a + (m.scr === 'B' ? 1 : m.scr === 'P' ? f.phys || 0 : 1 - (f.phys || 0)), 0) / foes.length : 0.5;
        return out.push({ slot, i, mi, p: 0.18 + 0.3 * share + (u.prank ? 0.05 : 0) });
      }
      if (m.heal) { // Recover / Life Dew / Heal Pulse: health restored x worth of whoever gets it
        const al = allyOn(s, side, i); let gain = 0;
        if (m.heal.who === 'ally' && !liveThreat(W, s, side, al)) return;
        if (m.heal.who !== 'ally') gain += Math.min(m.heal.f, 1 - s.hp[side][i]) * (u.worth || 1);
        if (m.heal.who !== 'self' && al != null && liveThreat(W, s, side, al)) gain += Math.min(m.heal.f, 1 - s.hp[side][al]) * (W.units[side][al].worth || 1);
        return out.push({ slot, i, mi, ally: m.heal.who === 'ally', p: gain > 0.08 ? gain * 1.1 : -0.5 });
      }
      (m.spread ? ts.slice(0, 1) : ts).forEach((x) => {
        if (m.sup) return out.push({ slot, i, mi, ts: x.ts, p: supP(W, s, side, i, m, foe, x.t) + (m.para && !W.units[foe][x.t].noPar && !(s.par && s.par[foe][x.t]) ? 0.6 : 0) + (m.slow ? 0.4 : 0) });
        let d = perceivedDamage(W, s, side, i, mi, x.t) * accIn(s, m), ko = d >= s.hp[foe][x.t] ? 0.5 : 0;
        if (m.spread) { d = 0; ko = 0; ts.forEach((y) => { const e = hitDmg(W, s, side, i, mi, y.t) * accIn(s, m); d += e; if (e >= s.hp[foe][y.t]) ko += 0.5; }); } // a spread move is worth what it does to every foe
        if (m.all) { const al = allyOn(s, side, i); if (al != null) { const e = hitDmg(W, s, side, i, mi, al, true) * accIn(s, m), w = W.units[side][al].worth || 1; d -= 1.1 * Math.min(e, s.hp[side][al]) * w; if (e >= s.hp[side][al]) ko -= 0.7 * w; } } // ... minus what it does to the partner
        if (m.sd) d -= (u.worth || 1) * s.hp[side][i] * 0.9; // Explosion & co.: the user faints
        out.push({ slot, i, mi, ts: x.ts, p: d + ko - targetGuardCost(W, s, side, i, mi, x.t) - (m.tell && s.disguised && s.disguised[side][i] && ko === 0 ? 0.1 : 0) + (ko > 0 && !m.spread ? 0.2 * foePressure(x.t) : 0) + (m.slow ? 0.4 : 0) + (m.pivot ? 0.1 : 0) + (m.fo ? 0.15 : 0) + (m.para && !W.units[foe][x.t].noPar && !(s.par && s.par[foe][x.t]) ? 0.6 : 0) });
      });
    });
    s.hp[side].forEach((h, b) => {
      if (!(h > 0) || s.on[side].includes(b)) return; const bu = W.units[side][b]; let p = 0.1 + 0.5 * Math.max(-1, Math.min(1, incoming(i) - incoming(b))) - 0.08 * Math.min(3, s.switchStreak && s.switchStreak[side] || 0);
      const stayHp = Math.max(0, s.hp[side][i] - incoming(i)), entry = bu.res && bu.res.entry || 0;
      const switchHp = Math.max(0, h - entry - incoming(b));
      const wx = bu.setter && bu.setter !== wxOf(s) ? bu.setter : undefined;
      p += residualValue(W, s, side, b, switchHp, true, wx) - residualValue(W, s, side, i, stayHp, false) - entry;
      const uRisk = priorityRisk(W, s, side, i), bRisk = priorityRisk(W, s, side, b), u = W.units[side][i];
      const support = u.moves.some((m) => m.taunt || m.enc || m.brn || m.para || m.tail || m.room || m.draw);
      p += 0.22 * uRisk * Number(support) * Math.max(0, (u.worth || 1) - (bu.worth || 1)) - 0.12 * bRisk;
      if (bu && bu.setter && wxOf(s) !== bu.setter) {
        const payoff = depTeam(W, s, side, bu.setter, i);
        p += Math.min(0.9, 0.45 * payoff) + (wxOf(s) ? 0.12 : 0);
        p -= weatherSwitchRisk(W, s, side, i, b, bu.setter, payoff);
      }
      if (bu && bu.hosp) { const al = allyOn(s, side, i); if (al != null) p += 0.6 * Math.min(0.25, 1 - s.hp[side][al]) * (W.units[side][al].worth || 1); } // Hospitality heals the partner
      out.push({ slot, i, to: b, p });
    });
    return out.length ? out : [{ p: 0, none: true }];
  });
  const joint = [];
  const lead = advantage(W, s, side);
  for (const a of per[0]) for (const b of per[1] || [{ p: 0, none: true }]) if (a.to === undefined || a.to !== b.to) {
    let p = a.p + b.p;
    if (a.protect && b.protect) {
      const win = [a, b].some((x) => (W.units[side][x.i].worth || 1) > 1.35 && incoming(x.i) >= s.hp[side][x.i]);
      p -= lead * (win ? 0.08 : 0.2);
    }
    [a, b].forEach((x) => { if (x.mi !== undefined && !x.protect && !W.units[side][x.i].moves[x.mi].sup && x.ts != null) {
      const t = s.on[foe][x.ts]; if (t != null && guardChance(W, s, foe, t) < 0.5) p += 0.12 * lead * Math.min(1, hitDmg(W, s, side, x.i, x.mi, t));
    } });
    joint.push({ a: [a, b], p });
  }
  return joint.sort((x, y) => y.p - x.p).slice(0, k);
}
function setWx(s, w, turns) { if (s.wx.w === w) return false; s.wx = { w, t: turns }; return true; } // re-setting the same weather fails: no refresh
function lastResortReady(u, mi, s, side, i) {
  if (!u.moves[mi].lr) return true;
  const others = u.moves.map((_, k) => k).filter((k) => k !== mi), mask = s.usedMoves && s.usedMoves[side][i] || 0;
  return others.length > 0 && others.every((k) => (mask & (1 << k)) !== 0);
}
function liveThreat(W, s, side, i) {
  if (i == null || !(s.hp[side][i] > 0)) return false;
  const u = W.units[side][i];
  return u.moves.some((m, k) => !m.sup && !m.off && !(m.first && s.used && s.used[side][i]) &&
    lastResortReady(u, k, s, side, i) && s.on[1 - side].some((t) => t != null && s.hp[1 - side][t] > 0 && hitDmg(W, s, side, i, k, t) > 0));
}
function switchIn(W, s, side, slot, b) {
  const out = s.on[side][slot];
  if (out != null) { if (s.hp[side][out] > 0) { s.switches[side][out] = (s.switches[side][out] || 0) + 1; s.switchLast[side]++; } delete s.streak[side][out]; ['taunt', 'enc', 'dm', 'last'].forEach((k) => { delete s[k][side][out]; }); delete s.used[side][out]; } // volatile effects end when the Pokemon leaves
  if (s.usedMoves) { if (out != null) delete s.usedMoves[side][out]; delete s.usedMoves[side][b]; }
  if (s.gone && out != null) s.gone[side][out] = true;
  if (s.toxic) s.toxic[side][b] = 1;
  s.on[side][slot] = b; s.used[side][b] = false; const u = W.units[side][b]; if (!u) return;
  if (s.disguised) { if (out != null) delete s.disguised[side][out]; s.disguised[side][b] = !!u.mask; }
  s.hp[side][b] = Math.max(0, s.hp[side][b] - (u.res && u.res.entry || 0));
  if (s.hp[side][b] <= 0) return;
  if (u.setter) setWx(s, u.setter, 5); // Drizzle & co. on switch-in
  if (u.hosp) { const al = allyOn(s, side, b); if (al != null) s.hp[side][al] = Math.min(1, s.hp[side][al] + 0.25); }
}
function step(W, s0, mine, theirs) {
  const cp = (a) => [0, 1].map((k) => ({ ...(a && a[k]) }));
  const s = { hp: s0.hp.map((x) => x.slice()), on: s0.on.map((x) => x.slice()), usedMoves: cp(s0.usedMoves), disguised: cp(s0.disguised), gone: cp(s0.gone), toxic: cp(s0.toxic), guard: [{}, {}], streak: cp(s0.streak), switchLast: [0, 0], switches: (s0.switches || [[], []]).map((x) => x.slice()), protects: (s0.protects || [[], []]).map((x) => x.slice()), tr: !!s0.tr, tail: (s0.tail || [false, false]).slice(), mul: [0, 1].map((k) => ({ ...(s0.mul && s0.mul[k]) })), par: [0, 1].map((k) => ({ ...(s0.par && s0.par[k]) })), ply: (s0.ply || 0) + 1,
    terr: s0.terr, tera: s0.tera, wx: s0.wx ? { w: s0.wx.w || null, t: s0.wx.t || 0 } : { w: null, t: 0 }, stat: s0.stat, trT: s0.trT, trAt: s0.trAt == null ? null : s0.trAt, twAt: (s0.twAt || [null, null]).slice(), brn: cp(s0.brn), scr: cp(s0.scr), taunt: cp(s0.taunt), enc: cp(s0.enc), used: cp(s0.used), dm: cp(s0.dm), last: cp(s0.last), flinch: [{}, {}], q: {}, moved: {} };
  const all = [mine, theirs].flatMap((j, side) => j.a.filter((a) => !a.none).map((a) => ({ a, side })));
  const previousStreak = cp(s0.streak); s.streak = [{}, {}];
  all.forEach(({ a, side }) => {
    if (a.to !== undefined) switchIn(W, s, side, a.slot, a.to);
    if (a.protect) { const n = previousStreak[side][a.i] || 0; s.protects[side][a.i] = (s.protects[side][a.i] || 0) + 1; s.streak[side][a.i] = n + 1; s.guard[side][a.i] = Math.pow(1 / 3, Math.min(n, 6)); s.used[side][a.i] = true; s.last[side][a.i] = a.mi; s.usedMoves[side][a.i] = (s.usedMoves[side][a.i] || 0) | (1 << a.mi); }
  });
  const queue = all.filter((x) => x.a.mi !== undefined && !x.a.protect);
  const pri = ({ a, side }) => { if (s.q[side + ':' + a.i]) return -99; const u = W.units[side][a.i], m = u.moves[a.mi]; return m.pri + (m.key === 'grassyglide' && s.terr && s.terr.w === 'grassy' && s.terr.t > 0 ? 1 : 0) + (m.sup && u.prank ? 1 : 0); }; // Terrain and Prankster priority modifiers
  // re-pick the next mover each time, so speed drops and weather set earlier this turn apply to everyone after it
  const first = (x, y) => pri(x) > pri(y) || (pri(x) === pri(y) && quicker(s0, speed(W, s, x.side, x.a.i), speed(W, s, y.side, y.a.i)));
  const draw = [null, null]; // who is pulling single-target attacks this turn
  while (queue.length) {
    const next = queue.reduce((best, x) => (first(x, best) ? x : best));
    queue.splice(queue.indexOf(next), 1);
    let a = next.a; const side = next.side, foe = 1 - side, u = W.units[side][a.i];
    if (s.hp[side][a.i] <= 0 || s.flinch[side][a.i]) continue;
    if (s.enc[side][a.i] != null && s.enc[side][a.i] !== a.mi) a = Object.assign({}, a, { mi: s.enc[side][a.i] }); // Encore replaces the chosen move
    const m = u.moves[a.mi]; if (!m) continue;
    if (m.off || (m.first && s.used[side][a.i]) || !lastResortReady(u, a.mi, s, side, a.i)) continue;
    if (s.taunt[side][a.i] && m.sup) continue;
    s.moved[side + ':' + a.i] = true; s.used[side][a.i] = true; s.last[side][a.i] = a.mi;
    if (m.tell) delete s.disguised[side][a.i];
    s.usedMoves[side][a.i] = (s.usedMoves[side][a.i] || 0) | (1 << a.mi);
    const act = s0.par && s0.par[side][a.i] ? 0.875 : 1; // 12.5% full paralysis, as expected value
    if (m.draw) { draw[side] = { i: a.i, powder: m.draw === 'powder' }; continue; }
    if (m.tail) { s.tail[side] = true; s.twAt[side] = s.ply; continue; }
    if (m.room) { s.tr = !s0.tr; s.trAt = s.tr ? s.ply : null; continue; }
    if (m.wx) { setWx(s, m.wx, 5); continue; }
    if (m.scr) { (m.scr === 'B' ? ['P', 'S'] : [m.scr]).forEach((c) => { s.scr[side][c] = 5; }); continue; }
    if (m.heal) {
      const f = m.heal.f; if (m.heal.who !== 'ally') s.hp[side][a.i] = Math.min(1, s.hp[side][a.i] + f);
      const al = allyOn(s, side, a.i); if (m.heal.who !== 'self' && al != null) s.hp[side][al] = Math.min(1, s.hp[side][al] + f); continue;
    }
    let ts = m.spread ? s.on[foe] : [s.on[foe][a.ts]];
    if (!m.spread && !(s.hp[foe][ts[0]] > 0)) ts = [s.on[foe][1 - a.ts]]; // retarget, as the game does
    const d = draw[foe];
    if (d && !m.spread && !m.sup && s.hp[foe][d.i] > 0 && !u.ignoreDraw && !(d.powder && u.noPowder)) ts = [d.i];
    let landed = false;
    ts.forEach((t) => {
      if (t == null || !(s.hp[foe][t] > 0) || s.guard[foe][t] === 1) return;
      const tu = W.units[foe][t]; if (m.sup && u.prank && tu && tu.dark) return; // Prankster vs Dark: no effect
      landed = true;
      if (!m.sup) { const damage = hitDmg(W, s, side, a.i, a.mi, t) * accIn(s, m) * act * (1 - (s.guard[foe][t] || 0));
        s.hp[foe][t] = Math.max(0, s.hp[foe][t] - damage); if (damage > 0) delete s.disguised[foe][t]; }
      if (s.hp[foe][t] > 0) {
        if (m.slow) s.mul[foe][t] = (s.mul[foe][t] || 1) * (1 - m.acc / 3);
        if (m.para && !tu.noPar && !s.par[foe][t]) { s.par[foe][t] = true; s.mul[foe][t] = (s.mul[foe][t] || 1) / 2; }
        if (m.taunt) s.taunt[foe][t] = true;
        if (m.enc && s.last[foe][t] != null) s.enc[foe][t] = s.last[foe][t];
        if (m.quash && !s.moved[foe + ':' + t]) s.q[foe + ':' + t] = true;
        if (m.brn && tu && !tu.noBrn && !s.brn[foe][t]) s.brn[foe][t] = m.acc * act; // burn as a probability: it scales the target's physical damage and chips it
        if (m.dm) s.dm[foe][t] = (s.dm[foe][t] || 1) * m.dm;
        if (m.fo && !s.moved[foe + ':' + t]) s.flinch[foe][t] = true; // Fake Out: the target loses its move
      }
    });
    if (m.all && !m.sup) { const al = allyOn(s, side, a.i); if (al != null) s.hp[side][al] = Math.max(0, s.hp[side][al] - hitDmg(W, s, side, a.i, a.mi, al, true) * accIn(s, m) * act * (1 - (s.guard[side][al] || 0))); } // the partner is hit too
    if (m.sd) { s.hp[side][a.i] = 0; continue; } // Explosion & co.: the user faints
    if (m.pivot && landed && s.hp[side][a.i] > 0) { const slot = s.on[side].indexOf(a.i), b = pickBench(W, s, side); if (slot >= 0 && b >= 0) switchIn(W, s, side, slot, b); } // U-turn & co.
  }
  [0, 1].forEach((side) => s.on[side].forEach((i) => {
    if (i == null || !(s.hp[side][i] > 0)) return;
    s.hp[side][i] = residualHP(W, s, side, i, s.hp[side][i], false);
    if (s.stat && s.stat[side][i] === 'tox') s.toxic[side][i] = Math.min(15, (s.toxic[side][i] || W.units[side][i].res && W.units[side][i].res.toxic || 1) + 1);
  }));
  if (s.tr && trLeft(s) <= 0) { s.tr = false; s.trAt = null; } // Trick Room runs out at the end of its last turn
  if (s.wx.w) { s.wx.t--; if (s.wx.t <= 0) s.wx = { w: null, t: 0 }; } // weather counts down at the end of the turn
  s.on.forEach((on, side) => on.forEach((i, slot) => {
    while (on[slot] != null && s.hp[side][on[slot]] <= 0) {
      const b = s.hp[side].findIndex((h, j) => h > 0 && !on.includes(j));
      if (b < 0) break;
      switchIn(W, s, side, slot, b);
    }
  }));
  s.switchStreak = s.switchLast.map((n, side) => n ? ((s0.switchStreak && s0.switchStreak[side]) || 0) + 1 : 0);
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
  return { p, q, v: M.reduce((a, row, i) => a + p[i] * row.reduce((b, x, j) => b + x * q[j], 0), 0) };
}
function fin(mine, M) { const r = solve(M, 300); return { mine, p: r.p, u: M.map((row) => row.reduce((a, v, j) => a + v * r.q[j], 0)) }; } // u: value of each root action against the opponent's equilibrium mix
// A root column must represent the same action in every sampled world.
function commonActions(worlds, state, side, k) {
  const key = (a) => [a.slot, a.i, a.mi, a.ts, a.to, !!a.none].join(':');
  const merged = new Map();
  worlds.forEach((W) => actions(W, state, side, Infinity).forEach((joint) => {
    const id = joint.a.map(key).join('|'), entry = merged.get(id) || { a: joint.a, p: 0 };
    entry.p += joint.p / worlds.length; merged.set(id, entry);
  }));
  return [...merged.values()].sort((a, b) => b.p - a.p).slice(0, k);
}
function search(worlds, state, ms, nodes) { // nodes (optional): deepen at most this many cells instead of watching the clock, so a game is reproducible and both players get the same compute
  let cells = 0; const t0 = Date.now(), mine = commonActions(worlds, state, 0, 10);
  const theirs = commonActions(worlds, state, 1, 8);
  const M = mine.map((a) => theirs.map((b) => worlds.reduce((t, W) => t + value(W, step(W, state, a, b)), 0) / worlds.length));
  // deepen the most promising cells first until the budget is spent
  const first = solve(M, 100).p;
  const order = mine.map((_, i) => i).sort((a, b) => first[b] - first[a]);
  for (const i of order) for (let j = 0; j < M[i].length; j++) {
    if (nodes != null ? cells++ >= nodes : Date.now() - t0 > ms) return fin(mine, M);
    M[i][j] = worlds.reduce((t, W) => {
      const s = step(W, state, mine[i], theirs[j]);
      if (!alive(s, 0) || !alive(s, 1)) return t + value(W, s);
      const A = actions(W, s, 0, 4), B = actions(W, s, 1, 4);
      return t + solve(A.map((a) => B.map((b) => value(W, step(W, s, a, b)))), 40).v;
    }, 0) / worlds.length;
  }
  return fin(mine, M);
}
async function searchBatched(worlds, state, ms, nodes, scoreBatch) {
  let cells = 0; const t0 = Date.now(), mine = commonActions(worlds, state, 0, 10);
  const theirs = commonActions(worlds, state, 1, 8), M = mine.map(() => Array(theirs.length).fill(0));
  const rootEntries = [], rootSlots = [];
  mine.forEach((a, i) => theirs.forEach((b, j) => worlds.forEach((W) => {
    rootSlots.push([i, j]); rootEntries.push({ W, s: step(W, state, a, b) });
  })));
  const rootValues = await valuesBatched(rootEntries, scoreBatch);
  const rootSums = mine.map(() => Array(theirs.length).fill(0)), rootCounts = mine.map(() => Array(theirs.length).fill(0));
  rootValues.forEach((v, k) => { const [i, j] = rootSlots[k]; rootSums[i][j] += v; rootCounts[i][j]++; });
  mine.forEach((_, i) => theirs.forEach((__, j) => { M[i][j] = rootSums[i][j] / rootCounts[i][j]; }));

  const first = solve(M, 100).p, order = mine.map((_, i) => i).sort((a, b) => first[b] - first[a]), jobs = [], entries = [];
  searchCells: for (const i of order) for (let j = 0; j < M[i].length; j++) {
    if (nodes != null ? cells++ >= nodes : Date.now() - t0 > ms) break searchCells;
    const worldsPlan = [];
    worlds.forEach((W) => {
      const s = step(W, state, mine[i], theirs[j]);
      if (!alive(s, 0) || !alive(s, 1)) worldsPlan.push({ terminal: s, W });
      else {
        const A = actions(W, s, 0, 4), B = actions(W, s, 1, 4), indexes = [];
        A.forEach((a) => B.forEach((b) => {
          indexes.push(entries.length);
          entries.push({ W, s: step(W, s, a, b) });
        }));
        worldsPlan.push({ W, A, B, indexes });
      }
    });
    jobs.push({ i, j, worldsPlan });
  }
  const values = await valuesBatched(entries, scoreBatch);
  jobs.forEach(({ i, j, worldsPlan }) => {
    M[i][j] = worldsPlan.reduce((total, plan) => {
      if (plan.terminal) return total + value(plan.W, plan.terminal);
      let n = 0;
      const matrix = plan.A.map(() => plan.B.map(() => values[plan.indexes[n++]]));
      return total + solve(matrix, 40).v;
    }, 0) / worlds.length;
  });
  return fin(mine, M);
}

// Shared information-set tree. Each simulation samples a complete opponent set
// world. Nodes are keyed only by the simulated public state, so visits from
// different determinizations contribute to the same action statistics.
const jointKey = (j) => j.a.map((a) => [a.slot, a.i, a.mi, a.ts, a.to, !!a.none].join(':')).join('|');
function publicKey(s, depth) {
  return JSON.stringify([depth, s.hp, s.on, s.tr, s.tail, s.mul, s.par, s.brn, s.scr,
    s.wx, s.terr, s.tera, s.streak, s.taunt, s.enc, s.used, s.usedMoves, s.disguised, s.toxic, s.gone, s.last, s.dm]);
}
function sampledTree(worlds, state, nodes) {
  if (!worlds.length) throw new Error('search requires at least one sampled world');
  const mine = commonActions(worlds, state, 0, 10);
  const foeRoot = worlds.map((W) => actions(W, state, 1, 8));
  const rootP = (() => {
    if (!net || !net.policy) return mine.map(() => 1 / mine.length);
    const x = features(worlds[0], state), layers = net.policy.layers;
    const z = mine.map((a) => mlp(layers, policyInput(x, actionFeatures(worlds[0], state, a), layers)));
    const top = Math.max(...z), e = z.map((v) => Math.exp(Math.max(-20, v - top))), sum = e.reduce((a, b) => a + b, 0);
    return e.map((v) => v / sum);
  })();
  const root = { n: 0, arms: [new Map(), new Map()] }, tree = new Map();
  const arm = (node, side, action, p, worldId = '') => {
    const key = worldId + ':' + jointKey(action), map = node.arms[side];
    if (!map.has(key)) map.set(key, { action, p, n: 0, w: 0 });
    return map.get(key);
  };
  mine.forEach((a, i) => arm(root, 0, a, rootP[i]));
  const select = (node, side, options, worldId) => {
    let best = null, score = -Infinity;
    options.forEach((a) => {
      const t = arm(node, side, a, 1 / options.length, worldId);
      const q = t.n ? (side ? -1 : 1) * t.w / t.n : 0;
      const u = t.n ? q + 1.5 * t.p * Math.sqrt(node.n + 1) / (1 + t.n) : 1e6 + t.p;
      if (u > score) { score = u; best = t; }
    });
    return best;
  };
  // Stratified world selection avoids repeatedly drawing the same hypothesis
  // when the budget is smaller than the number of samples.
  let iteration = 0;
  const plan = () => {
    const worldId = iteration++ % worlds.length, W = worlds[worldId], path = [];
    let s = state, node = root;
    for (let depth = 0; depth < 3; depth++) {
      if (!alive(s, 0) || !alive(s, 1)) break;
      const A = depth ? actions(W, s, 0, 4) : mine, B = depth ? actions(W, s, 1, 4) : foeRoot[worldId];
      const a = select(node, 0, A), b = select(node, 1, B, worldId);
      if (!a || !b) break;
      node.n++; a.n++; b.n++; path.push([a, b]);
      s = step(W, s, a.action, b.action);
      if (!alive(s, 0) || !alive(s, 1) || depth === 2) break;
      const key = publicKey(s, depth + 1);
      if (!tree.has(key)) tree.set(key, { n: 0, arms: [new Map(), new Map()] });
      node = tree.get(key);
    }
    return { W, s, path };
  };
  const update = (job, v) => {
    const z = !alive(job.s, 1) ? (alive(job.s, 0) ? 1 : 0) : !alive(job.s, 0) ? -1
      : net ? Math.max(-1, Math.min(1, v / VALUE_SCALE)) : Math.tanh(v / VALUE_SCALE);
    job.path.forEach(([a, b]) => { a.w += z; b.w += z; });
  };
  const result = () => {
    const arms = mine.map((a) => root.arms[0].get(':' + jointKey(a))), total = arms.reduce((n, a) => n + a.n, 0);
    return { mine, p: arms.map((a) => total ? a.n / total : 1 / arms.length),
      u: arms.map((a) => a.n ? a.w / a.n : 0), visits: arms.map((a) => a.n) };
  };
  return { plan, update, result };
}
function sampledSearch(worlds, state, ms, nodes) {
  const t0 = Date.now(), tree = sampledTree(worlds, state, nodes);
  const limit = nodes == null ? 256 : Math.max(1, nodes);
  for (let i = 0; i < limit && (i === 0 || nodes != null || Date.now() - t0 < ms);) {
    const jobs = Array.from({ length: Math.min(8, limit - i) }, () => tree.plan());
    jobs.forEach((job) => tree.update(job, value(job.W, job.s))); i += jobs.length;
  }
  return tree.result();
}
async function sampledSearchBatched(worlds, state, ms, nodes, scoreBatch) {
  const t0 = Date.now(), tree = sampledTree(worlds, state, nodes);
  const limit = nodes == null ? 256 : Math.max(1, nodes);
  for (let i = 0; i < limit && (i === 0 || nodes != null || Date.now() - t0 < ms);) {
    const jobs = Array.from({ length: Math.min(8, limit - i) }, () => tree.plan());
    const values = await valuesBatched(jobs, scoreBatch);
    jobs.forEach((job, k) => tree.update(job, values[k])); i += jobs.length;
  }
  return tree.result();
}
if (typeof self !== 'undefined') self.onmessage = (e) => { const d = e.data; net = d.net || null; self.postMessage({ id: d.id, result: run(d) }); };
function run(d) { return d.mode === 'policy' && net && net.policy ? policyOnly(d.worlds, d.state) : d.mode === 'regret' ? search(d.worlds, d.state, d.ms, d.nodes) : sampledSearch(d.worlds, d.state, d.ms, d.nodes); }
async function runBatched(d, scoreBatch) {
  if (d.mode === 'policy' && net && net.policy) return policyOnlyBatched(d.worlds, d.state, scoreBatch);
  return d.mode === 'regret' ? searchBatched(d.worlds, d.state, d.ms, d.nodes, scoreBatch) : sampledSearchBatched(d.worlds, d.state, d.ms, d.nodes, scoreBatch);
}
if (typeof module !== 'undefined') module.exports = { run, runBatched, policyOnly, policyOnlyBatched, actionFeatures, search, searchBatched, sampledSearch, sampledSearchBatched, features, FEATURE_NAMES, NFEAT, leafExtra, step, actions, value, hitDmg, commonActions, setNet: (n) => (net = n) };
