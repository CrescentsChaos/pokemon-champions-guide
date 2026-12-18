(function (g) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const off = (sp) => (sp && sp.Attack >= sp['Sp.Atk'] ? 'atk' : 'spa');
  const MAX_HYPS = 96, CHOICE = /choice/i;
  const DEFAULT_SPREAD = { id: 'default', w: 1, evs: {}, off: null, nature: 'Hardy' };
  const AK = () => (g.Sim && g.Sim.HeuristicAI && g.Sim.HeuristicAI.Archetype) || {};
  /** Spreads from the API may be in 0-252 EVs; the sim uses Champions stat points (0-32 each). */
  const toPoints = (evs) => {
    if (!evs || typeof evs !== 'object') return {};
    const vals = Object.values(evs).filter((v) => typeof v === 'number' && Number.isFinite(v));
    if (!vals.length) return {};
    return Math.max(...vals) > 32
      ? Object.fromEntries(Object.entries(evs).map(([k, v]) => [k, typeof v === 'number' && Number.isFinite(v) ? Math.round((v * 32) / 252) : 0]))
      : evs;
  };
  /**
   * Belief over a foe's hidden item / ability / spread / nature. With `usage` (Sim.UsageModel, real ladder data) the prior is the species' real
   * item / ability / spread / nature distribution; without it, the old base-stat guess from priors.json. Evidence (speed order, damage rolls, revealed
   * items and abilities, Choice-lock, the item clause across their team) then reweights it exactly as before.
   */
  class BeliefTracker {
    constructor(priors, usage, pool) {
      this.priors = priors;
      this.usage = usage || null;
      this.pool = pool && pool.species || {};
      this.mons = new Map();
      this.appearances = new Map();
      this.inferred = new Map();
      this.revealedIllusions = new Set();
      this.cursor = 0;
      this.taken = [new Set(), new Set()];
      this.bt = null;
    }
    get(m) {
      let b = this.mons.get(m.uid);
      if (b && b.species === (m.speciesRec && m.speciesRec.Name)) return b;
      const prior = b && this.revealedIllusions.has(m.uid) ? b : null;
      const sp = m.speciesRec, abil = [].concat((sp && sp.Ability) || []).filter(Boolean);
      const hyps = this.fromPool(m) || this.fromUsage(m, abil) || this.fromPriors(m, abil);
      b = { hyps, species: sp && sp.Name, moves: new Set(), since: new Set() }; this.mons.set(m.uid, b);
      const taken = this.taken[m.side]; if (taken && taken.size) b.hyps.forEach((h) => { if (h.item && taken.has(norm(h.item))) h.w *= 0.02; }); // item clause: a teammate already showed it
      this.normalise(b);
      if (prior) {
        b.moves = new Set(prior.moves); b.since = new Set(prior.since); b.last = prior.last;
        b.moves.forEach((move) => this.condition(b, (h) => !h.moves || h.moves.some((v) => norm(v) === norm(move)) ? 1 : 0.02));
        this.revealedIllusions.delete(m.uid);
      }
      return b;
    }
    fromPool(m) {
      const entry = m.speciesRec && this.pool[norm(m.speciesRec.Name)];
      if (!entry || !entry.sets || !entry.sets.length) return null;
      return entry.sets.map((s) => ({ item: s.item || '', ability: s.ability || '', tera: (m.types || [])[0],
        spread: { evs: toPoints(s.evs), nature: s.nature }, nature: s.nature || 'Hardy', moves: s.moves || [], w: s.count || 1 }));
    }
    fromPriors(m, abil) {
      const hyps = [];
      const items = (this.priors && this.priors.items && Object.keys(this.priors.items).length)
        ? Object.entries(this.priors.items)
        : [['', 1]];
      const rawSpreads = (this.priors && Array.isArray(this.priors.spreads))
        ? this.priors.spreads.filter((s) => s && typeof s === 'object')
        : [];
      const spreads = rawSpreads.length ? rawSpreads : [DEFAULT_SPREAD];
      const abs = abil.length ? abil : [''];
      const types = [].concat(m.types || ['Normal']);
      for (const [item, iw] of items) {
        for (const s of spreads) {
          for (const ability of abs) {
            for (const tera of types) {
              hyps.push({ item, ability, tera, spread: s, nature: s.nature || 'Hardy', w: (iw || 0) * (s.w || 1) });
            }
          }
        }
      }
      return hyps;
    }
    /** Real sets: item x ability x spread x nature, weighted by ladder usage; null when this species has no usage data. */
    fromUsage(m, abil) {
      const U = this.usage; if (!U) return null; const sp = m.speciesRec; if (!sp || !U.has(sp.Name)) return null;
      let items = U.list(sp.Name, 'items', 5);
      if (!items.length && !['abilities', 'moves', 'spreads', 'natures'].some((k) => (U.entry(sp.Name)[k] || []).length)) return null;
      items = items.length ? items.concat([['', Math.max(0.03, 1 - items.reduce((a, [, p]) => a + p, 0))]]) : [['', 1]]; // unknown item
      let abs = U.list(sp.Name, 'abilities').filter(([a]) => abil.some((x) => norm(x) === norm(a)));
      if (!abs.length) abs = abil.length ? abil.map((a) => [a, 1]) : [['', 1]];
      abs = this.teamAbilityBias(m, abs);
      let sps = U.spreads(sp.Name, 4)
        .filter((s) => s && s.evs && typeof s.evs === 'object')
        .map((s) => ({ id: 'u', w: s.p || 1, evs: toPoints(s.evs), off: null, nature: s.nature || null }));
      if (!sps.length) {
        const fallbackSpreads = (this.priors && Array.isArray(this.priors.spreads))
          ? this.priors.spreads.filter((s) => s && typeof s === 'object')
          : [];
        sps = (fallbackSpreads.length ? fallbackSpreads : [DEFAULT_SPREAD]).map((s) => Object.assign({ nature: null }, s));
      }
      const nats = U.list(sp.Name, 'natures', 3).filter(([n]) => U.constructor.NATURES.some((x) => x.toLowerCase() === String(n).toLowerCase()));
      const types = [].concat(m.types || ['Normal']);
      const hyps = [];
      for (const [item, iw] of items) {
        for (const [ability, aw] of abs) {
          for (const s of sps) {
            const ns = s.nature ? [[s.nature, 1]] : nats.length ? nats : [['Hardy', 1]];
            for (const [nature, nw] of ns) {
              hyps.push({ item, ability, tera: types[0], spread: s, nature, w: (iw || 0) * (aw || 0) * (s.w || 1) * (nw || 1) });
            }
          }
        }
      }
      return hyps.sort((a, b) => b.w - a.w).slice(0, MAX_HYPS);
    }
    /** Teammate inference: a weather-speed ability is likelier when their team can set that weather, and less likely when it cannot. */
    teamAbilityBias(m, abs) {
      const A = AK(), SWIM = A.SWIM || {}, SET = A.SETTER_ABILITY || {}; if (!this.bt || abs.length < 2) return abs;
      const can = new Set();
      this.bt.sides[m.side].team.forEach((t) => {
        if (t === m) return;
        [].concat((t.speciesRec && t.speciesRec.Ability) || []).filter(Boolean).forEach((a) => { if (SET[norm(a)]) can.add(SET[norm(a)]); });
        const pool = ((t.speciesRec && t.speciesRec.Moves) || []).map(norm);
        if (pool.includes('raindance')) can.add('rain');
        if (pool.includes('sunnyday')) can.add('sun');
      });
      return abs.map(([a, w]) => { const wx = SWIM[norm(a)]; return [a, wx ? w * (can.has(wx) ? 1.8 : 0.7) : w]; });
    }
    normalise(b) { const t = b.hyps.reduce((a, h) => a + h.w, 0) || 1; b.hyps.forEach((h) => (h.w /= t)); }
    condition(b, like) {
      const next = b.hyps.map((h) => h.w * like(h));
      if (next.every((w) => w < 1e-12)) return; // evidence outside the priors: keep the old belief
      b.hyps.forEach((h, i) => (h.w = next[i])); this.normalise(b);
    }
    standIn(bt, m, h) {
      const hyp = h && typeof h === 'object' ? h : {};
      const spObj = hyp.spread && typeof hyp.spread === 'object' ? hyp.spread : DEFAULT_SPREAD;
      const o = off(m.speciesRec);
      const evs = Object.assign(spObj.off != null ? { [o]: spObj.off } : {}, spObj.evs && typeof spObj.evs === 'object' ? spObj.evs : {});
      const s = bt._makeMon({
        species: m.speciesRec.Name,
        ability: hyp.ability || '',
        item: hyp.item || '',
        level: m.level,
        nature: hyp.nature || spObj.nature || 'Hardy',
        evs,
        moves: []
      }, m.side, m.teamIdx);
      Object.assign(s, {
        uid: m.uid,
        slot: m.slot,
        speciesRec: m.speciesRec,
        types: bt.typesOf(m).slice(),
        status: m.status,
        boosts: Object.assign({}, m.boosts),
        terastallized: m.terastallized,
        teraType: m.terastallized ? m.teraType : null
      });
      s.hp = Math.max(1, Math.round(s.maxHp * m.hp / m.maxHp));
      return s;
    }
    /** Moves to expect from this foe: what it has shown, then the species' most used moves (null without usage data: the caller guesses from base stats). */
    likelyMoves(m, n) {
      const U = this.usage, b = this.get(m), seen = [...b.moves], scores = new Map();
      b.hyps.forEach((h) => (h.moves || []).forEach((move) => { const old = scores.get(norm(move)) || { move, w: 0 }; old.w += h.w; scores.set(norm(move), old); }));
      if (!scores.size && (!U || !m.speciesRec || !U.has(m.speciesRec.Name))) return null;
      const ranked = [...scores.values()].sort((a, b) => b.w - a.w).map((x) => x.move);
      const ladder = U && m.speciesRec ? U.list(m.speciesRec.Name, 'moves').map((x) => x[0]) : [];
      const rest = ranked.concat(ladder).filter((x, i, all) => !seen.some((s) => norm(s) === norm(x)) && all.findIndex((v) => norm(v) === norm(x)) === i);
      return seen.concat(rest).slice(0, Math.max(n || 4, seen.length));
    }
    /** Item clause: no two of their Pokemon hold the same item, so a revealed item removes it from every teammate's belief. */
    revealItem(m, item) {
      const key = norm(item); if (this.taken[m.side].has(key)) return;
      this.taken[m.side].add(key);
      this.mons.forEach((b, uid) => { if (uid !== m.uid && uid.split(':')[0] === String(m.side)) this.condition(b, (h) => (norm(h.item) === key ? 0.02 : 1)); });
    }
    /** Reads only the public log and what is visible on the field. */
    update(bt, me) {
      this.bt = bt;
      const all = bt.sides.flatMap((s) => s.team), by = (id) => all.find((m) => m.uid === id);
      let last = null, order = [];
      for (; this.cursor < bt.log.length; this.cursor++) {
        const e = bt.log[this.cursor], raw = (e.mon && by(e.mon)) || (e.pop && all.find((x) => x.side === e.pop.side && x.name === e.pop.name)); if (!raw) continue;
        if (raw.side !== me && e.kind === 'switch' && e.species) { this.appearances.set(raw.uid, { species: e.species, name: e.name }); this.inferred.delete(raw.uid); }
        if (raw.side !== me && e.illusionReveal) { this.appearances.set(raw.uid, { species: e.species, name: e.name }); this.inferred.delete(raw.uid); this.revealedIllusions.add(raw.uid); }
        const appearance = this.inferred.get(raw.uid) || this.appearances.get(raw.uid);
        const m = raw.side !== me && bt.visibleMon && (raw.illusion || appearance && appearance.species !== raw.speciesRec.Name)
          ? bt.visibleMon(raw, me, appearance) : raw;
        if (e.illusionReveal && raw.side !== me) this.get(m);
        const foe = m.side !== me;
        if (e.kind === 'switch' && foe) { this.get(m).since = new Set(); continue; }
        if (e.kind === 'move' && e.move) {
          last = { user: m, move: e.move };
          if (foe) {
            const b = this.get(m), fresh = !b.moves.has(e.move), was = b.since.size;
            b.moves.add(e.move); b.last = e.move;
            if (fresh) this.condition(b, (h) => !h.moves || h.moves.some((v) => norm(v) === norm(e.move)) ? 1 : 0.02);
            if (norm(e.move) === 'protect') this.condition(b, (h) => (CHOICE.test(h.item) ? 0.03 : 1));
            b.since.add(norm(e.move)); if (was < 2 && b.since.size >= 2) this.condition(b, (h) => (CHOICE.test(h.item) ? 0.03 : 1)); // two different moves without switching out
          }
          const rec = bt.data.move(e.move), prev = order[order.length - 1];
          if (rec && prev && prev.turn === e.turn && prev.pri === (rec.priority || 0) && prev.m.side !== m.side && !bt.field.trickRoom) {
            const them = foe ? m : prev.m, mine = foe ? prev.m : m, faster = !foe, mySpe = bt.effectiveSpeed(mine);
            this.condition(this.get(them), (h) => ((bt.effectiveSpeed(this.standIn(bt, them, h)) > mySpe) === faster ? 1 : 0.1));
          }
          if (rec) order.push({ turn: e.turn, pri: rec.priority || 0, m });
        } else if (e.kind === 'damage' && last && foe !== (last.user.side !== me) && e.amount) {
          const rec = bt.data.move(last.move), seen = e.amount / m.maxHp, them = foe ? m : last.user;
          if (rec && rec.power) this.condition(this.get(them), (h) => {
            const s = this.standIn(bt, them, h), a = foe ? last.user : s, d = foe ? s : m;
            const r = bt.bridge.damage(bt, a, d, rec, {}); if (!r || !r.rolls) return 1;
            const lo = Math.min(...r.rolls) / d.maxHp, hi = Math.max(...r.rolls) / d.maxHp;
            return seen >= lo * 0.92 && seen <= hi * 1.08 ? 1 : 0.2;
          });
        } else if ((e.kind === 'item' || e.kind === 'ability') && foe) {
          const b = this.get(m), key = e.kind;
          const rows = key === 'item' ? bt.data.items : bt.data.abilities;
          const hit = (key === 'ability' && e.pop && e.pop.ability) ||
            (rows || []).map((r) => r.name).filter((n) => n && String(e.text || '').includes(n)).sort((a, b) => b.length - a.length)[0] ||
            b.hyps.map((h) => h[key]).find((x) => x && String(e.text || '').includes(x));
          if (hit) {
            if (b.hyps.some((h) => norm(h[key]) === norm(hit))) this.condition(b, (h) => norm(h[key]) === norm(hit) ? 1 : 0.01);
            else b.hyps.forEach((h) => { h[key] = hit; }); // a revealed value outside the pool
            if (key === 'item') this.revealItem(m, hit);
          }
        }
      }
      (bt.visibleMon && bt.inferIllusion ? bt.sides[1 - me].active || [] : []).filter((m) => m && !m.fainted && !this.inferred.has(m.uid)).forEach((m) => {
        const view = bt.visibleMon(m, me), b = this.get(view);
        const guess = bt.inferIllusion(view, b.moves, 1 - me);
        if (guess) {
          this.inferred.set(m.uid, guess); this.revealedIllusions.add(m.uid);
          this.get(bt.visibleMon(m, me, guess));
        }
      });
    }
    sample(m, rand) { const b = this.get(m); let r = rand(); return b.hyps.find((h) => (r -= h.w) <= 0) || b.hyps[0]; }
    view(bt, m, me) { return bt.visibleMon(m, me, this.inferred.get(m.uid)); }
  }
  g.Sim = g.Sim || {}; g.Sim.BeliefTracker = BeliefTracker;
})(globalThis);
