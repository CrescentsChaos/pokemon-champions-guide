(function (g) {
  const S = g.Sim, src = document.currentScript.src, norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const trackers = new WeakMap(), pending = new Map(); let worker, priors, net = null, seq = 0;
  fetch(new URL('weights.json', src)).then((r) => r.json()).then((n) => (net = n)).catch(() => {});
  fetch(new URL('priors.json', src)).then((r) => r.json()).then((p) => (priors = p)).catch(() => {});
  try { worker = new Worker(new URL('searchWorker.js', src)); worker.onmessage = (e) => { const f = pending.get(e.data.id); if (f) f(e.data.result); }; worker.onerror = () => (worker = null); } catch (e) { worker = null; }
  const SPREAD = /All (adjacent )?(foes|opponents|other)/i;
  const dmg = (bt, a, d, rec) => { try { const r = rec.power && bt.bridge.damage(bt, a, d, rec, {}); return r && r.rolls ? r.rolls.reduce((x, y) => x + y, 0) / r.rolls.length / d.maxHp : 0; } catch (e) { return 0; } };
  const unit = (bt, m, recs) => ({ ignoreDraw: /^(stalwart|propellertail)$/.test(norm(m.ability)), noPowder: bt.typesOf(m).includes('Grass') || norm(m.ability) === 'overcoat' || norm(m.item) === 'safetygoggles', noPar: !!m.status || bt.typesOf(m).some((t) => t === 'Electric' || t === 'Ground'), spe: bt.effectiveSpeed(m), boost: Object.values(m.boosts).reduce((a, b) => a + b, 0), moves: recs.map((r) => ({ off: m.moveActions > 0 && firstTurnOnly(bt, r), draw: norm(r.name) === 'followme' ? 'all' : norm(r.name) === 'ragepowder' ? 'powder' : null, protect: /^(protect|detect)$/.test(norm(r.name)), tail: norm(r.name) === 'tailwind', room: norm(r.name) === 'trickroom', slow: /^(icywind|electroweb|bulldoze)$/.test(norm(r.name)), para: /^(thunderwave|nuzzle|glare|stunspore)$/.test(norm(r.name)), pri: r.priority || 0, acc: Math.min(100, r.accuracy || 100) / 100, spread: (r.tags || []).some((t) => SPREAD.test(t)) })) });
  const firstTurnOnly = (bt, r) => { const i = bt.moveInfo(r); return !!((i.hand && i.hand.firstTurnOnly) || (i.eff && i.eff.protection && i.eff.protection.firstTurnOnly)); };
  function foeMoves(bt, m, seen) {
    const sp = m.speciesRec, cat = sp.Attack >= sp['Sp.Atk'] ? 'Physical' : 'Special';
    const pool = (sp.Moves || []).map((n) => bt.data.move(n)).filter(Boolean);
    const guess = pool.filter((r) => r.damage_class === cat && r.power >= 60 && r.power <= 130).sort((a, b) => (sp.Type || m.types).includes(b.type) * 200 + b.power - ((sp.Type || m.types).includes(a.type) * 200 + a.power));
    const list = [...seen].map((n) => bt.data.move(n)).concat(guess, pool.filter((r) => norm(r.name) === 'protect')).filter(Boolean);
    return [...new Set(list)].slice(0, Math.max(4, seen.size));
  }
  function build(bt, me, T) {
    const mine = bt.sides[me].bring, foe = bt.sides[1 - me], shown = foe.active.filter((m) => m && !m.fainted);
    const theirs = shown.slice(), hidden = Math.max(0, bt.rules.bring - bt.faintedCount(1 - me) - shown.length);
    // unseen reserves count as healthy unknowns so the value function does not think the game is nearly won
    const slotOf = (side, list) => [0, 1].map((k) => { const i = list.indexOf(bt.sides[side].active[k]); return i >= 0 && list[i].hp > 0 ? i : null; });
    const state = { hp: [mine.map((m) => m.hp / m.maxHp), theirs.map((m) => m.hp / m.maxHp).concat(Array(hidden).fill(1))], on: [slotOf(me, mine), slotOf(1 - me, theirs)], tr: !!bt.field.trickRoom, tail: [false, false], mul: [{}, {}], par: [mine, theirs].map((l) => Object.fromEntries(l.map((m, i) => [i, m.status === 'par']))), ply: 0, guard: [mine, theirs].map((l) => Object.fromEntries(l.map((m, i) => [i, m.protectCount > 0]))) };
    let x = 1 + bt.turn * 7919; const rand = () => ((x = (x * 48271) % 2147483647) / 2147483647);
    const worlds = Array.from({ length: 6 }, () => {
      const hs = theirs.map((m) => T.standIn(bt, m, T.sample(m, rand)));
      const mr = mine.map((m) => m.moves.map((v) => v.rec)), fr = theirs.map((m) => foeMoves(bt, m, T.get(m).moves));
      const blank = { spe: 0, boost: 0, moves: [] };
      return { tw: [bt.sides[me].cond.tailwind || 0, foe.cond.tailwind || 0], units: [mine.map((m, i) => unit(bt, m, mr[i])), hs.map((s, i) => unit(bt, Object.assign(s, { moveActions: theirs[i].moveActions }), fr[i])).concat(Array(hidden).fill(blank))],
        dmg: [mine.map((m, i) => mr[i].map((r) => hs.map((h) => dmg(bt, m, h, r)).concat(Array(hidden).fill(0)))), hs.map((h, i) => fr[i].map((r) => mine.map((m) => dmg(bt, h, m, r))))] };
    });
    return { worlds, state, mine };
  }
  function preview(bt, side, req, T, rand) {
    const me = bt.sides[side].team, foes = bt.sides[1 - side].team;
    const edge = me.map((m) => foes.map((f) => T.get(f).hyps.slice().sort((a, b) => b.w - a.w).slice(0, 3).reduce((t, h) => {
      const s = T.standIn(bt, f, h), out = Math.max(0, ...m.moves.map((v) => dmg(bt, m, s, v.rec))), back = Math.max(0, ...foeMoves(bt, f, new Set()).map((r) => dmg(bt, s, m, r)));
      return t + h.w * (Math.min(1, out) - Math.min(1, back) + (bt.effectiveSpeed(m) > bt.effectiveSpeed(s) ? 0.2 : -0.2));
    }, 0)));
    const pairs = (l) => l.flatMap((a, i) => l.slice(i + 1).map((b) => [a, b])), ids = me.map((_, i) => i), opts = [];
    pairs(ids).forEach((lead) => pairs(ids.filter((i) => !lead.includes(i))).forEach((back) => {
      const cover = (set) => foes.reduce((t, _, j) => t + Math.max(...set.map((i) => edge[i][j])), 0) / foes.length;
      opts.push({ o: lead.concat(back), v: cover(lead) + cover(lead.concat(back)) });
    }));
    const top = Math.max(...opts.map((o) => o.v)), w = opts.map((o) => Math.exp((o.v - top) / 0.15));
    let r = rand(1e6) / 1e6 * w.reduce((a, b) => a + b, 0);
    return (opts.find((_, i) => (r -= w[i]) <= 0) || opts[0]).o;
  }
  /** Returns a choice, or a Promise of one for move turns. Anything it cannot handle goes to the old heuristic. */
  function choose(bt, side, rand) {
    const fallback = () => S.HeuristicAI.choose(bt, side, rand), req = bt.getRequest(side);
    if (!req || !priors || bt.rules.leads !== 2) return fallback();
    let both = trackers.get(bt); if (!both) trackers.set(bt, (both = []));
    const T = both[side] || (both[side] = new S.BeliefTracker(priors));
    try {
      if (req.type === 'preview') return req.team.length === 6 && req.bring === 4 ? preview(bt, side, req, T, rand) : fallback();
      T.update(bt, side);
      if (req.type !== 'move' || !worker || req.active.some((a) => a && (a.forced || a.struggle ))) return fallback();
      const { worlds, state, mine } = build(bt, side, T), roll = rand(1e6) / 1e6;
      // never consider moves the game has disabled (Choice lock, no PP, Taunt)
      req.active.forEach((a, k) => { const i = state.on[0][k]; if (a && i != null) a.moves.forEach((v, mi) => { if (v.disabledReason) worlds.forEach((W) => (W.units[0][i].moves[mi].off = true)); }); });
      return new Promise((resolve) => {
        const id = ++seq, done = (c) => { clearTimeout(timer); pending.delete(id); resolve(c); }, timer = setTimeout(() => done(fallback()), 1500);
        pending.set(id, (res) => {
          let r = roll; const pick = res.mine[res.p.findIndex((p) => (r -= p) <= 0)] || res.mine[0], foeSlots = [0, 1];
          const slots = req.active.map((a, k) => {
            if (!a) return { kind: 'pass' }; const c = pick.a[k]; if (!c || c.none) return undefined;
            if (c.to !== undefined) return a.canSwitch ? { kind: 'switch', teamIdx: mine[c.to].teamIdx } : undefined;
            const mv = a.moves[c.mi]; if (!mv || mv.disabledReason) return undefined;
            const t = mv.needsTarget ? mv.targets.find((t) => t.side !== side && t.slot === foeSlots[c.ts || 0]) || mv.targets.find((t) => t.side !== side) || mv.targets[0] : null;
            return { kind: 'move', mega: !!a.canMega && !(k && res.megaDone) && (res.megaDone = true), moveIndex: c.mi, target: t ? { side: t.side, slot: t.slot } : null };
          });
          done(slots.includes(undefined) ? fallback() : { decisions: slots });
        });
        worker.postMessage({ id, worlds, state, net, ms: g.HYBRID_MS || 200 });
      });
    } catch (e) { console.warn('Hybrid AI fell back:', e); return fallback(); }
  }
  S.HybridAI = { choose, name: 'Hybrid AI' };
})(globalThis);
