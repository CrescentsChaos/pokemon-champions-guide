(function (g) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const off = (sp) => (sp.Attack >= sp['Sp.Atk'] ? 'atk' : 'spa');
  class BeliefTracker {
    constructor(priors) { this.priors = priors; this.mons = new Map(); this.cursor = 0; }
    get(m) {
      let b = this.mons.get(m.uid); if (b) return b;
      const sp = m.speciesRec, abil = [].concat(sp.Ability).filter(Boolean), hyps = [];
      for (const [item, iw] of Object.entries(this.priors.items)) for (const s of this.priors.spreads) for (const ability of abil)
        for (const tera of [].concat(m.types)) hyps.push({ item, ability, tera, spread: s, w: iw * s.w });
      b = { hyps, moves: new Set() }; this.mons.set(m.uid, b); this.normalise(b); return b;
    }
    normalise(b) { const t = b.hyps.reduce((a, h) => a + h.w, 0) || 1; b.hyps.forEach((h) => (h.w /= t)); }
    condition(b, like) {
      const next = b.hyps.map((h) => h.w * like(h));
      if (next.every((w) => w < 1e-12)) return; // evidence outside the priors: keep the old belief
      b.hyps.forEach((h, i) => (h.w = next[i])); this.normalise(b);
    }
    standIn(bt, m, h) {
      const o = off(m.speciesRec), evs = Object.assign({ [o]: h.spread.off }, h.spread.evs);
      const s = bt._makeMon({ species: m.speciesRec.Name, ability: h.ability, item: h.item, level: m.level, nature: 'Hardy', evs, moves: [] }, m.side, m.teamIdx);
      Object.assign(s, { uid: m.uid, slot: m.slot, speciesRec: m.speciesRec, types: bt.typesOf(m).slice(), status: m.status, boosts: Object.assign({}, m.boosts), terastallized: m.terastallized, teraType: m.terastallized ? m.teraType : null });
      s.hp = Math.max(1, Math.round(s.maxHp * m.hp / m.maxHp)); return s;
    }
    /** Reads only the public log and what is visible on the field. */
    update(bt, me) {
      const all = bt.sides.flatMap((s) => s.team), by = (id) => all.find((m) => m.uid === id);
      let last = null, order = [];
      for (; this.cursor < bt.log.length; this.cursor++) {
        const e = bt.log[this.cursor], m = e.mon && by(e.mon); if (!m) continue;
        const foe = m.side !== me;
        if (e.kind === 'move' && e.move) {
          last = { user: m, move: e.move };
          if (foe) { const b = this.get(m); b.moves.add(e.move); b.last = e.move; if (norm(e.move) === 'protect') this.condition(b, (h) => (/choice/i.test(h.item) ? 0.03 : 1)); }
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
          if (hit) this.condition(this.get(m), (h) => (h[e.kind] === hit ? 1 : 0.01));
        }
      }
    }
    sample(m, rand) { const b = this.get(m); let r = rand(); return b.hyps.find((h) => (r -= h.w) <= 0) || b.hyps[0]; }
  }
  g.Sim = g.Sim || {}; g.Sim.BeliefTracker = BeliefTracker;
})(globalThis);
