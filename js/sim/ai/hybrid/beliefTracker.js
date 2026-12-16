(function (g) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const off = (sp) => (sp.Attack >= sp['Sp.Atk'] ? 'atk' : 'spa');
  const MAX_HYPS = 96, CHOICE = /choice/i;
  const AK = () => (g.Sim && g.Sim.HeuristicAI && g.Sim.HeuristicAI.Archetype) || {};
  /** Spreads from the API may be in 0-252 EVs; the sim uses Champions stat points (0-32 each). */
  const toPoints = (evs) => (Math.max(...Object.values(evs)) > 32 ? Object.fromEntries(Object.entries(evs).map(([k, v]) => [k, Math.round((v * 32) / 252)])) : evs);
  /**
   * Belief over a foe's hidden item / ability / spread / nature. With `usage` (Sim.UsageModel, real ladder data) the prior is the species' real
   * item / ability / spread / nature distribution; without it, the old base-stat guess from priors.json. Evidence (speed order, damage rolls, revealed
   * items and abilities, Choice-lock, the item clause across their team) then reweights it exactly as before.
   */
  class BeliefTracker {
    constructor(priors, usage) { this.priors = priors; this.usage = usage || null; this.mons = new Map(); this.cursor = 0; this.taken = [new Set(), new Set()]; this.bt = null; }
    get(m) {
      let b = this.mons.get(m.uid); if (b) return b;
      const sp = m.speciesRec, abil = [].concat(sp.Ability).filter(Boolean);
      const hyps = this.fromUsage(m, abil) || this.fromPriors(m, abil);
      b = { hyps, moves: new Set(), since: new Set() }; this.mons.set(m.uid, b);
      const taken = this.taken[m.side]; if (taken && taken.size) b.hyps.forEach((h) => { if (h.item && taken.has(h.item)) h.w *= 0.02; }); // item clause: a teammate already showed it
      this.normalise(b); return b;
    }
    fromPriors(m, abil) {
      const hyps = [];
      for (const [item, iw] of Object.entries(this.priors.items)) for (const s of this.priors.spreads) for (const ability of abil)
        for (const tera of [].concat(m.types)) hyps.push({ item, ability, tera, spread: s, nature: 'Hardy', w: iw * s.w });
      return hyps;
    }
    /** Real sets: item x ability x spread x nature, weighted by ladder usage; null when this species has no usage data. */
    fromUsage(m, abil) {
      const U = this.usage; if (!U) return null; const sp = m.speciesRec; if (!U.has(sp.Name)) return null;
      let items = U.list(sp.Name, 'items', 5); if (!items.length) return null;
      items = items.concat([['', Math.max(0.03, 1 - items.reduce((a, [, p]) => a + p, 0))]]); // everything outside the top five
      let abs = U.list(sp.Name, 'abilities').filter(([a]) => abil.some((x) => norm(x) === norm(a))); if (!abs.length) abs = abil.map((a) => [a, 1]);
      abs = this.teamAbilityBias(m, abs);
      let sps = U.spreads(sp.Name, 4).map((s) => ({ id: 'u', w: s.p, evs: toPoints(s.evs), off: null, nature: s.nature })); if (!sps.length) sps = this.priors.spreads.map((s) => Object.assign({ nature: null }, s));
      const nats = U.list(sp.Name, 'natures', 3).filter(([n]) => U.constructor.NATURES.some((x) => x.toLowerCase() === String(n).toLowerCase())), hyps = [];
      for (const [item, iw] of items) for (const [ability, aw] of abs) for (const s of sps) {
        const ns = s.nature ? [[s.nature, 1]] : nats.length ? nats : [['Hardy', 1]];
        for (const [nature, nw] of ns) hyps.push({ item, ability, tera: m.types[0], spread: s, nature, w: iw * aw * s.w * nw });
      }
      return hyps.sort((a, b) => b.w - a.w).slice(0, MAX_HYPS);
    }
    /** Teammate inference: a weather-speed ability is likelier when their team can set that weather, and less likely when it cannot. */
    teamAbilityBias(m, abs) {
      const A = AK(), SWIM = A.SWIM || {}, SET = A.SETTER_ABILITY || {}; if (!this.bt || abs.length < 2) return abs;
      const can = new Set();
      this.bt.sides[m.side].team.forEach((t) => {
        if (t === m) return;
        [].concat(t.speciesRec.Ability).filter(Boolean).forEach((a) => { if (SET[norm(a)]) can.add(SET[norm(a)]); });
        const pool = (t.speciesRec.Moves || []).map(norm); if (pool.includes('raindance')) can.add('rain'); if (pool.includes('sunnyday')) can.add('sun');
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
      const o = off(m.speciesRec), evs = Object.assign(h.spread.off != null ? { [o]: h.spread.off } : {}, h.spread.evs);
      const s = bt._makeMon({ species: m.speciesRec.Name, ability: h.ability, item: h.item, level: m.level, nature: h.nature || 'Hardy', evs, moves: [] }, m.side, m.teamIdx);
      Object.assign(s, { uid: m.uid, slot: m.slot, speciesRec: m.speciesRec, types: bt.typesOf(m).slice(), status: m.status, boosts: Object.assign({}, m.boosts), terastallized: m.terastallized, teraType: m.terastallized ? m.teraType : null });
      s.hp = Math.max(1, Math.round(s.maxHp * m.hp / m.maxHp)); return s;
    }
    /** Moves to expect from this foe: what it has shown, then the species' most used moves (null without usage data: the caller guesses from base stats). */
    likelyMoves(m, n) {
      const U = this.usage; if (!U || !U.has(m.speciesRec.Name)) return null; const seen = [...this.get(m).moves];
      const rest = U.list(m.speciesRec.Name, 'moves').map((x) => x[0]).filter((x) => !seen.some((s) => norm(s) === norm(x)));
      return seen.concat(rest).slice(0, Math.max(n || 4, seen.length));
    }
    /** Item clause: no two of their Pokemon hold the same item, so a revealed item removes it from every teammate's belief. */
    revealItem(m, item) {
      this.taken[m.side].add(item);
      this.mons.forEach((b, uid) => { if (uid !== m.uid && uid.split(':')[0] === String(m.side)) this.condition(b, (h) => (h.item === item ? 0.02 : 1)); });
    }
    /** Reads only the public log and what is visible on the field. */
    update(bt, me) {
      this.bt = bt;
      const all = bt.sides.flatMap((s) => s.team), by = (id) => all.find((m) => m.uid === id);
      let last = null, order = [];
      for (; this.cursor < bt.log.length; this.cursor++) {
        const e = bt.log[this.cursor], m = e.mon && by(e.mon); if (!m) continue;
        const foe = m.side !== me;
        if (e.kind === 'switch' && foe) { this.get(m).since = new Set(); continue; }
        if (e.kind === 'move' && e.move) {
          last = { user: m, move: e.move };
          if (foe) {
            const b = this.get(m); b.moves.add(e.move); b.last = e.move; if (norm(e.move) === 'protect') this.condition(b, (h) => (CHOICE.test(h.item) ? 0.03 : 1));
            b.since.add(norm(e.move)); if (this.usage && b.since.size >= 2) this.condition(b, (h) => (CHOICE.test(h.item) ? 0.03 : 1)); // two different moves without switching out: not Choice-locked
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
          const hit = this.get(m).hyps.map((h) => h[e.kind]).find((x) => x && e.text.includes(x));
          if (hit) { this.condition(this.get(m), (h) => (h[e.kind] === hit ? 1 : 0.01)); if (e.kind === 'item') this.revealItem(m, hit); }
        }
      }
    }
    sample(m, rand) { const b = this.get(m); let r = rand(); return b.hyps.find((h) => (r -= h.w) <= 0) || b.hyps[0]; }
  }
  g.Sim = g.Sim || {}; g.Sim.BeliefTracker = BeliefTracker;
})(globalThis);
