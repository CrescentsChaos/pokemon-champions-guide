/* Ladder usage model for the Hybrid AI's opponent model (Sim.UsageModel).
 *
 * Input is usage.json, written by scripts/build-usage.js from championsbattledata.com (GET /api/battle/:format/:name rows, GET /api/rankings):
 *   { format, season, fetchedAt, species: { <showdownId>: { name, rank, lead?, items: [[name, pct]], abilities: [[name, pct]], moves: [[name, pct]],
 *       natures: [[name, pct]], teammates: [[showdownId|name, pct]], spreads: [{ evs: {hp,atk,def,spa,spd,spe}, nature: 'Jolly'|null, p: pct }] } } }
 * Percentages are 0-100 as the API reports them. Every accessor returns null / [] for a species it has no data for, so callers fall back to base-stat guesses.
 * Also usable from Node (module.exports) so the build script and the tests share one parser.
 */
(function (g) {
  const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const STAT = { hp: 'hp', atk: 'atk', attack: 'atk', def: 'def', defense: 'def', spa: 'spa', spatk: 'spa', specialattack: 'spa', spd: 'spd', spdef: 'spd', specialdefense: 'spd', spe: 'spe', speed: 'spe', spc: 'spa' };
  const ORDER = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const NATURES = ['Hardy', 'Lonely', 'Brave', 'Adamant', 'Naughty', 'Bold', 'Docile', 'Relaxed', 'Impish', 'Lax', 'Timid', 'Hasty', 'Serious', 'Jolly', 'Naive', 'Modest', 'Mild', 'Quiet', 'Bashful', 'Rash', 'Calm', 'Gentle', 'Sassy', 'Careful', 'Quirky'];

  /** "32 HP / 0 Atk / ...", "HP 32 / Atk 0 ...", "Jolly 0/32/2/0/0/32" or "32/0/2/0/0/32" -> { evs, nature } or null. Order of a bare list: HP/Atk/Def/SpA/SpD/Spe. */
  function parseSpread(str) {
    const t = String(str == null ? '' : str); if (!t.trim()) return null;
    const evs = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }; let hit = 0;
    const lab = '(hp|atk|attack|def|defense|spa|sp\\.? ?atk|special attack|spd|sp\\.? ?def|special defense|spe|speed)';
    let m; const A = new RegExp('(\\d+)\\s*' + lab + '\\b', 'gi'), B = new RegExp('\\b' + lab + '\\s*[:=]?\\s*(\\d+)', 'gi');
    while ((m = A.exec(t))) { const k = STAT[norm(m[2])]; if (k) { evs[k] = +m[1]; hit++; } }
    if (!hit) while ((m = B.exec(t))) { const k = STAT[norm(m[1])]; if (k) { evs[k] = +m[2]; hit++; } }
    if (!hit) { const nums = t.match(/\d+/g); if (nums && nums.length === 6) { nums.forEach((n, i) => { evs[ORDER[i]] = +n; }); hit = 6; } }
    if (!hit) return null;
    const nat = NATURES.find((n) => new RegExp('\\b' + n + '\\b', 'i').test(t));
    return { evs, nature: nat || null };
  }
  const pct = (r) => { const v = r.percentage_value != null ? +r.percentage_value : parseFloat(String(r.percentage || '').replace('%', '')); return Number.isFinite(v) ? v : null; };
  /** Accepts { rows: [...] }, a bare row array or { move: [...], item: [...] } (ChampionsAPI.getUsage output) and returns one species entry (no rank). */
  function entryFromRows(res) {
    let rows = Array.isArray(res) ? res : res && Array.isArray(res.rows) ? res.rows : null;
    if (!rows && res && typeof res === 'object') rows = Object.keys(res).filter((k) => Array.isArray(res[k])).flatMap((k) => res[k].map((r) => Object.assign({ category: r.category || k }, r)));
    const E = { items: [], abilities: [], moves: [], natures: [], teammates: [], spreads: [], lead: null };
    (rows || []).forEach((r) => {
      const cat = String(r.category || '').toLowerCase().replace(/s$/, ''), p = pct(r), name = r.name == null ? '' : String(r.name);
      if (p == null || !name) return;
      if (cat === 'item') E.items.push([name, p]);
      else if (cat === 'ability') E.abilities.push([name, p]);
      else if (cat === 'move') E.moves.push([name, p]);
      else if (cat === 'nature') E.natures.push([name, p]);
      else if (cat === 'teammate') E.teammates.push([name, p]);
      else if (cat === 'spread') { const sp = parseSpread(name); if (sp) E.spreads.push({ evs: sp.evs, nature: sp.nature, p }); }
      else if (cat === 'lead' || cat === 'leadrate') E.lead = p;
    });
    ['items', 'abilities', 'moves', 'natures', 'teammates'].forEach((k) => E[k].sort((a, b) => b[1] - a[1]));
    E.spreads.sort((a, b) => b.p - a.p);
    return E;
  }

  class UsageModel {
    constructor(raw) {
      this.raw = raw || { species: {} }; this.species = new Map();
      Object.entries(this.raw.species || {}).forEach(([k, v]) => { this.species.set(norm(k), v); if (v && v.name) this.species.set(norm(v.name), v); });
      this.total = Math.max(1, new Set(this.species.values()).size);
    }
    get size() { return this.total; }
    entry(name) { return this.species.get(norm(name && name.Name ? name.Name : name)) || null; }
    has(name) { return !!this.entry(name); }
    /** [[name, fraction 0-1]] for category items | abilities | moves | natures | teammates, most used first. */
    list(name, cat, n) { const e = this.entry(name); const l = e && e[cat] ? e[cat].map(([a, p]) => [a, p / 100]) : []; return n ? l.slice(0, n) : l; }
    spreads(name, n) { const e = this.entry(name); const l = e && e.spreads ? e.spreads.map((s) => ({ evs: s.evs, nature: s.nature, p: s.p / 100 })) : []; return n ? l.slice(0, n) : l; }
    /** 0-1, from the ladder position (1 = top). */
    popularity(name) { const e = this.entry(name); return e && e.rank ? Math.max(0, 1 - (e.rank - 1) / Math.max(40, this.total * 0.35)) : 0; }
    /** Share of games the species opens with when brought (0-1), or null when the data has no lead figure. */
    leadRate(name) { const e = this.entry(name); return e && e.lead != null ? e.lead / 100 : null; }
    /** 0-1: how often a and b appear together (best of the two teammate lists, relative to the strongest teammate of that Pokemon). */
    affinity(a, b) {
      const one = (x, y) => { const e = this.entry(x); if (!e || !e.teammates || !e.teammates.length) return 0; const k = norm(y && y.Name ? y.Name : y), top = e.teammates[0][1] || 1; const hit = e.teammates.find((t) => norm(t[0]) === k); return hit ? Math.min(1, hit[1] / top) : 0; };
      return Math.max(one(a, b), one(b, a));
    }
  }
  UsageModel.parseSpread = parseSpread; UsageModel.entryFromRows = entryFromRows; UsageModel.NATURES = NATURES;
  if (typeof module === 'object' && module.exports) module.exports = UsageModel;
  g.Sim = g.Sim || {}; g.Sim.UsageModel = UsageModel;
})(globalThis);
