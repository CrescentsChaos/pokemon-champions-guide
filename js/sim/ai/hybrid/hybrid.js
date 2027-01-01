(function (g) {
  const S = g.Sim, src = document.currentScript.src, norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const trackers = new WeakMap(), pending = new Map(); let worker, priors, pool = null, usage = null, net = null, seq = 0;
  const FL = () => S.HeuristicAI.flags; // ablation switches (heuristic.js): weather, support, counterLead, usage
  fetch(new URL('weights.json', src)).then((r) => r.json()).then((n) => (net = n)).catch(() => {});
  fetch(new URL('priors.json', src)).then((r) => r.json()).then((p) => (priors = p)).catch(() => {});
  // optional real ladder usage (scripts/build-usage.js -> usage.json); without it the belief tracker keeps the base-stat priors
  fetch(new URL('usage.json', src)).then((r) => r.json()).then((u) => { if (S.UsageModel && u && u.species) { usage = new S.UsageModel(u); if (S.HeuristicAI.setUsageModel) S.HeuristicAI.setUsageModel(usage); } }).catch(() => {});
  fetch(new URL('pool-priors.json', src)).then((r) => r.json()).then((p) => { if (p && p.format === 'Doubles' && p.species) pool = p; }).catch(() => {});
  try { worker = new Worker(new URL('searchWorker.js', src)); worker.onmessage = (e) => { const f = pending.get(e.data.id); if (f) f(e.data.result); }; worker.onerror = () => (worker = null); } catch (e) { worker = null; }
  const stats = { searched: 0, fallback: 0 }; // move turns decided by the search / handed to the heuristic
  const SPREAD = /All (adjacent )?(foes|opponents|other|pokemon)/i, ALLMON = /All (other )?Pokemon/i; // ALLMON: the move also hits the user's partner (Earthquake, Surf, Discharge, Explosion ...)
  const AK = () => S.HeuristicAI.Archetype; // weather / utility knowledge shared with the heuristic (heuristic.js)
  const frac = (x) => (Array.isArray(x) ? x[0] / x[1] : typeof x === 'number' ? x : 0);
  const dmg = (bt, a, d, rec) => { try { const r = rec.damage_class !== 'Status' && bt.bridge.damage(bt, a, d, rec, {}); return r && r.rolls ? r.rolls.reduce((x, y) => x + y, 0) / r.rolls.length / d.maxHp : 0; } catch (e) { return 0; } };
  const firstTurnOnly = (bt, r) => { const i = bt.moveInfo(r); return !!((i.hand && i.hand.firstTurnOnly) || (i.eff && i.eff.protection && i.eff.protection.firstTurnOnly)); };
  const HEAL_KEYS = { lifedew: ['team', 0.25], healpulse: ['ally', 0.5], junglehealing: ['team', 0.25] };
  const BURN_IMMUNE = /^(guts|magicguard|waterveil|waterbubble|flareboost)$/;
  function entryDamage(bt, m) {
    const ab = bt.abilityKey(m), item = bt.itemKey(m), c = bt.sides[m.side].cond, types = bt.typesOf(m);
    if (ab === 'magicguard' || item === 'heavydutyboots') return 0;
    return (c.stealthRock ? bt.env.BC.getTypeModifier('Rock', types) / 8 : 0) +
      (c.spikes && bt.isGrounded(m) ? [0, 1 / 8, 1 / 6, 1 / 4][Math.min(3, c.spikes)] : 0);
  }
  /** What the abstract search needs to know about one move: damage type/category, weather effects, and every support effect it models. */
  function moveFlags(bt, m, r) {
    let i; try { i = bt.moveInfo(r); } catch (e) { i = {}; }
    const e = i.eff || {}, h = i.hand || {}, k = norm(r.name), status = r.damage_class === 'Status';
    let ty = r.type; try { ty = bt.moveTypeOf(m, r) || r.type; } catch (x) { ty = r.type; }
    const aw = h.accWeather || e.accWeather, accw = aw ? Object.fromEntries(Object.keys(aw).map((w) => [w, aw[w] === 'always' ? 1 : aw[w] / 100])) : null;
    const pivot = e.forceSwitch && e.forceSwitch.target === 'user';
    const dropsAttack = (e.statChanges || []).some((c) => c.target === 'target' && c.stages < 0 && (c.stat === 'atk' || c.stat === 'spa'));
    let heal = null;
    if (status) { const hk = HEAL_KEYS[k]; if (hk) heal = { who: hk[0], f: hk[1] }; else if (e.heal && (e.heal.target === 'user' || e.heal.target === 'user_and_allies') && !e.status) heal = { who: e.heal.target === 'user' ? 'self' : 'team', f: frac(e.heal.fraction) || 0.5 }; }
    const scr = status ? ({ reflect: 'P', lightScreen: 'S', auroraVeil: 'B' })[h.side] || null : null;
    const hpMode = /^(dragonenergy|eruption|waterspout|spout)$/.test(k) ? 'user' : /^(hardpress|crushgrip|wringout)$/.test(k) ? 'target' : /^(flail|reversal)$/.test(k) ? 'low' : null;
    const out = { ty, hpMode, basePower: r.power || (k === 'hardpress' ? 100 : 120), cat: status ? 'X' : r.damage_class === 'Physical' ? 'P' : 'S', sup: status, accw, chg: e.charge ? (e.charge.skipWeather || 'x') : null, // charge: weather that skips the charge turn
      wx: status && h.weather ? h.weather : null, all: !status && (r.tags || []).some((t) => ALLMON.test(t)), sd: !!h.selfDestruct, fo: k === 'fakeout', first: firstTurnOnly(bt, r), scr, req: h.requires || null, heal,
      taunt: h.volatile === 'taunt', enc: h.volatile === 'encore', quash: k === 'quash', brn: status && (e.status || []).some((c) => c.status === 'brn' && c.target !== 'user') ? 1 : 0,
      pivot: pivot ? (status ? 'ps' : 'u') : null, dm: status && pivot && dropsAttack ? 2 / 3 : 0 };
    const F = FL(); // ablation: a switched-off model simply does not see these effects
    if (!F.weather) { out.accw = null; out.chg = null; out.wx = null; }
    if (!F.support) { out.fo = false; out.first = false; out.scr = null; out.heal = null; out.taunt = false; out.enc = false; out.quash = false; out.brn = 0; out.pivot = null; out.dm = 0; }
    return out;
  }
  const unit = (bt, m, recs, last) => {
    const A = AK(), types = bt.typesOf(m), prof = A.profileOf(bt, A.formAbility(bt.data, m), types, recs), ab = norm(m.ability), wxNow = bt.effectiveWeather(), speNow = bt.effectiveSpeed(m);
    const moves = recs.map((r) => Object.assign({ key: norm(r.name), lr: norm(r.name) === 'lastresort', draw: norm(r.name) === 'followme' ? 'all' : norm(r.name) === 'ragepowder' ? 'powder' : null, protect: /^(protect|detect)$/.test(norm(r.name)), tail: norm(r.name) === 'tailwind', room: norm(r.name) === 'trickroom', slow: /^(icywind|electroweb|bulldoze)$/.test(norm(r.name)), para: /^(thunderwave|nuzzle|glare|stunspore)$/.test(norm(r.name)), pri: r.priority || 0, acc: Math.min(100, r.accuracy || 100) / 100, spread: (r.tags || []).some((t) => SPREAD.test(t)) }, moveFlags(bt, m, r)));
    const sp = m.speciesRec;
    const item = bt.itemKey(m);
    const res = { indirect: ab !== 'magicguard', sand: types.some((t) => ['Rock', 'Ground', 'Steel'].includes(t)) || ['sandforce', 'sandrush', 'sandveil', 'overcoat'].includes(ab) || item === 'safetygoggles',
      hail: types.includes('Ice') || ['icebody', 'snowcloak', 'slushrush', 'overcoat'].includes(ab) || item === 'safetygoggles',
      heal: item === 'leftovers' || (item === 'blacksludge' && types.includes('Poison')), sludge: item === 'blacksludge' && !types.includes('Poison'),
      poisonHeal: ab === 'poisonheal', heatproof: ab === 'heatproof', grounded: bt.isGrounded(m), entry: entryDamage(bt, m),
      salt: m.volatiles && m.volatiles.saltCure ? (types.some((t) => t === 'Water' || t === 'Steel') ? 0.25 : 0.125) : 0,
      curse: !!(m.volatiles && m.volatiles.cursed), seed: !!(m.volatiles && m.volatiles.leechSeed), toxic: m.toxicN || 1 };
    return { res, ignoreDraw: /^(stalwart|propellertail)$/.test(ab), noPowder: types.includes('Grass') || ab === 'overcoat' || norm(m.item) === 'safetygoggles', noPar: !!m.status || types.some((t) => t === 'Electric' || t === 'Ground'),
      // spe is the speed WITHOUT a weather doubling; the search re-applies it from the weather it is simulating (Swift Swim etc.)
      spe: prof.swim && prof.swim === wxNow ? speNow / 2 : speNow, swm: prof.swim, setter: FL().weather ? A.SETTER_ABILITY[ab] || null : null, prank: prof.prank, hosp: prof.hosp, // setter: sets weather when it switches in (a Mega-granted ability only counts for dependence, not for this)
      dark: types.includes('Dark'), noBrn: !!m.status || types.includes('Fire') || BURN_IMMUNE.test(ab), guts: ab === 'guts', phys: sp.Attack >= sp['Sp.Atk'] ? 1 : 0,
      dep: prof.deps, anti: prof.anti, util: prof.util, supN: moves.filter((v) => v.sup && (v.protect || v.tail || v.room || v.draw || v.scr || v.wx || v.heal || v.taunt || v.enc || v.quash || v.brn)).length,
      lastMove: last == null ? -1 : recs.findIndex((r) => norm(r.name) === norm(last)), boost: Object.values(m.boosts).reduce((a, b) => a + b, 0), switches: m.switchCount || 0, protects: m.protectCount || 0, moves };
  };
  function foeMoves(bt, m, seen, T) {
    const um = T && T.likelyMoves(m, 4); // revealed moves, then pool or ladder frequencies
    if (um && um.length) { const real = um.map((n) => bt.data.move(n)).filter(Boolean); if (real.length) return [...new Set(real)].slice(0, Math.max(4, seen.size)); }
    const sp = m.speciesRec, cat = sp.Attack >= sp['Sp.Atk'] ? 'Physical' : 'Special';
    const pool = (sp.Moves || []).map((n) => bt.data.move(n)).filter(Boolean);
    const guess = pool.filter((r) => r.damage_class === cat && r.power >= 60 && r.power <= 130).sort((a, b) => (sp.Type || m.types).includes(b.type) * 200 + b.power - ((sp.Type || m.types).includes(a.type) * 200 + a.power));
    const list = [...seen].map((n) => bt.data.move(n)).concat(guess, pool.filter((r) => norm(r.name) === 'protect')).filter(Boolean);
    return [...new Set(list)].slice(0, Math.max(4, seen.size));
  }
  /** Worth of a Pokemon to its side: damage it can deal PLUS what its utility is worth, so a 0-damage Sableye / Sinistcha is not treated as dead weight. */
  function rate(units, rows) { units.forEach((u, i) => { if (!u.moves || !u.moves.length) return; u.pow = Math.min(1, Math.max(0, ...rows[i].flat())); u.worth = 0.55 + 0.5 * u.pow + 0.9 * Math.min(0.8, u.util); }); }
  function build(bt, me, T, fast, random) {
    const mine = bt.sides[me].bring, foe = bt.sides[1 - me], shown = foe.active.filter((m) => m && !m.fainted).map((m) => T.view(bt, m, me));
    // Search the first eligible active Pokemon in its Mega forme, including
    // its new Speed and ability, just as the turn queue does before moves.
    const megaCandidate = mine.filter((m) => m.slot != null && !m.mega && !bt.sides[me].megaUsed && bt.itemActive(m) &&
      bt.data.megaFormeFor(m.baseRec.Name, m.item)).sort((a, b) => a.slot - b.slot)[0];
    const evalMine = mine.map((m) => {
      if (m !== megaCandidate) return m;
      const forme = bt.data.megaFormeFor(m.baseRec.Name, m.item);
      if (!forme) return m;
      const v = { ...m, stats: { ...m.stats }, speciesRec: forme, mega: true, abilitySuppressed: false,
        types: [forme.Type_1, forme.Type_2].filter((t) => t && t !== 'None'),
        ability: Array.isArray(forme.Ability) ? forme.Ability[0] : forme.Ability };
      bt._recalcStats(v, false);
      return v;
    });
    const decoys = mine.map((m) => {
      if (bt.abilityKey(m) !== 'illusion') return null;
      const last = bt.illusionDecoy(m, m.slot == null ? 0 : null);
      const sp = m.illusion ? bt.data.species(m.illusion.species) : last && last.baseRec;
      if (!sp) return null;
      const ab = Array.isArray(sp.Ability) ? sp.Ability[0] : sp.Ability;
      return bt._makeMon({ species: sp.Name, ability: ab || '', level: m.level, nature: 'Hardy', moves: [] }, me, m.teamIdx);
    });
    const theirs = shown.slice(), hidden = Math.max(0, bt.rules.bring - bt.faintedCount(1 - me) - shown.length);
    // unseen reserves count as healthy unknowns so the value function does not think the game is nearly won
    const slotOf = (side, list) => [0, 1].map((k) => { const active = bt.sides[side].active[k]; const i = active ? list.findIndex((m) => m.uid === active.uid) : -1; return i >= 0 && list[i].hp > 0 ? i : null; });
    const wxNow = bt.effectiveWeather(), cond = (side) => bt.sides[side].cond, scr = (c) => ({ P: !!(c.reflect || c.auroraVeil), S: !!(c.lightScreen || c.auroraVeil) });
    const state = { hp: [mine.map((m) => m.hp / m.maxHp), theirs.map((m) => m.hp / m.maxHp).concat(Array(hidden).fill(1))], on: [slotOf(me, mine), slotOf(1 - me, theirs)], tr: !!bt.field.trickRoom, tail: [false, false], mul: [{}, {}], par: [mine, theirs].map((l) => Object.fromEntries(l.map((m, i) => [i, m.status === 'par']))), ply: 0, guard: [mine, theirs].map((l) => Object.fromEntries(l.map((m, i) => [i, m.protectCount > 0]))),
      wx: FL().weather ? { w: wxNow, t: wxNow ? bt.field.weatherTurns || 1 : 0 } : { w: null, t: 0 }, brn: [{}, {}], scr: [{}, {}], taunt: [{}, {}], enc: [{}, {}], used: [{}, {}], dm: [{}, {}], last: [{}, {}],
      switches: [mine, theirs].map((l) => l.map((m) => m.switchCount || 0)), protects: [mine, theirs].map((l) => l.map((m) => m.protectActions || 0)),
      streak: [mine, theirs].map((l) => l.map((m) => m.protectCount || 0)),
      // read by the value features only (searchWorker.features): public status conditions and the turns left on Trick Room
      stat: [mine, theirs].map((l) => Object.fromEntries(l.map((m, i) => [i, m.status]).filter(([, v]) => v))), trT: Number(bt.field.trickRoom) || 0, trAt: null, twAt: [null, null],
      terr: bt.field.terrain ? { w: bt.field.terrain, t: bt.field.terrainTurns || 1 } : null,
      tera: { ready: [me, 1 - me].map((k) => !!bt.rules.tera && !bt.sides[k].teraUsed && bt.sides[k].bring.some((m) => m.teraType && !m.fainted)), on: [mine, theirs].map((l) => Object.fromEntries(l.map((m, i) => [i, !!m.terastallized]))) } };
    let x = 1 + (random ? random(2147483646) : bt.turn * 7919);
    for (const c of theirs.map((m) => m.speciesRec.Name).join('|')) x = (x * 31 + c.charCodeAt(0)) % 2147483647;
    const rand = () => ((x = (x * 48271) % 2147483647) / 2147483647);
    const lastTurn = bt.log.length ? bt.log[bt.log.length - 1].turn : bt.turn;
    state.switchLast = [me, 1 - me].map((side) => bt.log.filter((e) => e.kind === 'switch' && e.side === side && e.turn === lastTurn).length);
    state.switchStreak = [me, 1 - me].map((side) => {
      const turns = new Set(bt.log.filter((e) => e.kind === 'switch' && e.side === side).map((e) => e.turn));
      let n = 0; while (turns.has(lastTurn - n)) n++; return n;
    });
    const mr = mine.map((m) => m.moves.map((v) => v.rec));
    const worlds = Array.from({ length: fast ? 1 : 6 }, () => {
      const hypotheses = theirs.map((m) => T.sample(m, rand));
      const hs = theirs.map((m, i) => T.standIn(bt, m, hypotheses[i]));
      const fr = theirs.map((m, i) => {
        const seen = [...T.get(m).moves], hyp = hypotheses[i];
        const names = seen.concat(hyp && hyp.moves || [], foeMoves(bt, m, T.get(m).moves, T).map((r) => r.name));
        return names.filter((n, j) => names.findIndex((v) => norm(v) === norm(n)) === j)
          .slice(0, Math.max(4, seen.length)).map((n) => bt.data.move(n)).filter(Boolean);
      });
      const blank = { spe: 0, boost: 0, moves: [] };
      const mu = evalMine.map((m, i) => unit(bt, m, mr[i], m.lastMove)), tu = hs.map((s, i) => unit(bt, Object.assign(s, { moveActions: theirs[i].moveActions }), fr[i], T.get(theirs[i]).last));
      mine.forEach((m, i) => {
        if (bt.abilityKey(m) !== 'illusion') return;
        const decoy = bt.illusionDecoy(m, m.slot == null ? 0 : null);
        const sp = m.illusion ? bt.data.species(m.illusion.species) : decoy && decoy.baseRec;
        if (!sp) return;
        mu[i].mask = true;
        mu[i].moves.forEach((v, k) => { v.tell = !(sp.Moves || []).some((n) => norm(n) === norm(mr[i][k].name)); });
      });
      const d0 = evalMine.map((m, i) => mr[i].map((r) => hs.map((h) => dmg(bt, m, h, r)).concat(Array(hidden).fill(0)))), d1 = hs.map((h, i) => fr[i].map((r) => evalMine.map((m) => dmg(bt, h, m, r))));
      rate(mu, d0); rate(tu, d1);
      // damage to the user's own partner from moves that hit every Pokemon (Earthquake & co.): [side][attacker][move][partner]
      const allTbl = (units, recs, atk, tgt) => atk.map((a, i) => recs[i].map((r, k) => (units[i].moves[k] && units[i].moves[k].all ? tgt.map((o, j) => (j === i ? 0 : dmg(bt, a, o, r))) : null)));
      const dA0 = allTbl(mu, mr, evalMine, evalMine), dA1 = allTbl(tu, fr, hs, hs);
      const effOf = (atk, recs, tgt) => atk.map((a, i) => tgt.map((o) => { const v = recs[i].filter((r) => r.damage_class !== 'Status').map((r) => bt.env.BC.getTypeModifier(r.type, bt.typesOf(o))).filter((n) => n != null); return v.length ? Math.max(...v) : 1; }));
      const decoyDmg = hs.map((h, i) => fr[i].map((r) => decoys.map((d) => d ? dmg(bt, h, d, r) : 0)));
      return { decoyDmg, refHp: [mine.map((m) => m.hp / m.maxHp), hs.map((m) => m.hp / m.maxHp).concat(Array(hidden).fill(1))], eff: [effOf(mine, mr, hs), effOf(hs, fr, mine)], dmgA: [dA0, dA1], tw: [bt.sides[me].cond.tailwind || 0, foe.cond.tailwind || 0], wx0: FL().weather ? wxNow : null, scr0: [scr(cond(me)), scr(cond(1 - me))], scrT: [me, 1 - me].map((k) => ({ P: Math.max(Number(cond(k).reflect) || 0, Number(cond(k).auroraVeil) || 0), S: Math.max(Number(cond(k).lightScreen) || 0, Number(cond(k).auroraVeil) || 0) })), units: [mu, tu.concat(Array(hidden).fill(blank))], dmg: [d0, d1] };
    });
    // what each Pokemon used last (for Encore) as indices into its move list
    mine.forEach((m, i) => { const l = worlds[0].units[0][i].lastMove; if (l >= 0) state.last[0][i] = l; });
    theirs.forEach((m, i) => { const l = worlds[0].units[1][i].lastMove; if (l >= 0) state.last[1][i] = l; });
    state.used = [mine, theirs].map((list) => Object.fromEntries(list.map((m, i) => [i, m.moveActions > 0 || m.enteredTurn + 1 !== bt.turn])));
    state.disguised = [Object.fromEntries(mine.map((m, i) => [i, !!m.illusion])), {}];
    state.usedMoves = [
      Object.fromEntries(mine.map((m, i) => [i, m.moves.reduce((mask, v, k) => mask | (m.usedMoves && m.usedMoves.has(v.name) ? 1 << k : 0), 0)])),
      Object.fromEntries(theirs.map((m, i) => [i, state.last[1][i] == null ? 0 : 1 << state.last[1][i]]))
    ];
    return { worlds, state, mine };
  }
  function preview(bt, side, req, T, rand) {
    const me = bt.sides[side].team, foes = bt.sides[1 - side].team, A = AK(), nf = foes.length, k = req.bring, L = req.leads;
    const top3 = (f) => T.get(f).hyps.slice().sort((a, b) => b.w - a.w).slice(0, 3);
    const edge = me.map((m) => foes.map((f) => top3(f).reduce((t, h) => {
      const s = T.standIn(bt, f, h), out = Math.max(0, ...m.moves.map((v) => dmg(bt, m, s, v.rec))), back = Math.max(0, ...foeMoves(bt, f, new Set(), T).map((r) => dmg(bt, s, m, r)));
      return t + h.w * (Math.min(1, out) - Math.min(1, back) + (bt.effectiveSpeed(m) > bt.effectiveSpeed(s) ? 0.2 : -0.2));
    }, 0)));
    // archetype: who sets weather, who needs it (Mega forms count with their Mega ability), who is pure support (zero damage is not zero value)
    const prof = me.map((m) => A.profileOf(bt, A.formAbility(bt.data, m), bt.typesOf(m), m.moves.map((v) => v.rec)));
    const spe = me.map((m) => bt.effectiveSpeed(m));
    const react = me.map((m) => A.dropReactionOf(bt.data, m.ability)), phys = me.map((m) => A.offenseSplit(m)); // current ability: Intimidate fires before Mega Evolution
    // ---- the opponent's likely plans, from public species data only: which four they bring and which two open
    const U = T.usage, fi = foes.map((f) => { const s = T.standIn(bt, f, top3(f)[0]), st = s.stats, pr = A.speciesProfile(f.speciesRec, bt.data), off = Math.max(st.atk, st.spa), bulk = Math.sqrt(s.maxHp * (st.def + st.spd) / 2);
      return { score: 0.45 * off + 0.25 * bulk + 0.2 * st.spe + pr.role, prof: pr, off, spe: bt.effectiveSpeed(s), fo: pr.fo, tw: pr.tw || pr.tr, redirect: pr.redirect,
        pop: U ? U.popularity(f.speciesRec.Name) : 0, lead: U && U.leadRate(f.speciesRec.Name) != null ? U.leadRate(f.speciesRec.Name) : 0, // ladder usage: how common, how often it opens
        aff: U ? foes.map((o) => (o === f ? 0 : U.affinity(f.speciesRec.Name, o.speciesRec.Name))) : null }; }); // aff[j]: how often it is run with foe j
    const model = A.foePlans(fi, Math.min(k, nf), L), pB = model.bring, pSum = pB.reduce((a, b) => a + b, 0) || 1;
    const SYN = 110; // heuristic score points -> this scorer's scale (the softmax below has a 0.15 temperature, so this is a strong preference)
    const pairs = (l) => l.flatMap((a, i) => l.slice(i + 1).map((b) => [a, b])), ids = me.map((_, i) => i), opts = [];
    pairs(ids).forEach((lead) => pairs(ids.filter((i) => !lead.includes(i))).forEach((back) => {
      const all = lead.concat(back), P = (l) => l.map((i) => prof[i]);
      if (req.must && !req.must.every((i) => all.includes(i))) return; // best_teams.json "mustBring"
      // answers to the opposing Pokemon that are LIKELY to come, weighted by how likely
      const cover = (set) => foes.reduce((t, _, j) => t + pB[j] * Math.max(...set.map((i) => edge[i][j])), 0) / pSum;
      const synergy = (A.weatherSynergy(P(all)) + A.leadSynergy(P(lead), P(back))) / SYN;
      const utility = 0.3 * all.reduce((t, i) => t + prof[i].util, 0); // Prankster / Fake Out / screens / pivots / healing are part of what a Pokemon brings
      // counter-lead: against every opening they could plan, can my two answer both of theirs, and who is left for what they hold back?
      const ourW = lead.map((i) => prof[i]).find((p) => p.setter && p.setterStrength >= 1);
      let counter = 0;
      model.plans.forEach((pl) => {
        const war = A.weatherWar(lead.map((i) => ({ prof: prof[i], spe: spe[i] })), pl.leads.map((j) => ({ prof: fi[j].prof, spe: fi[j].spe })), !!bt.field.trickRoom);
        const hitTheirs = pl.leads.reduce((x, j) => x + Math.max(...lead.map((i) => edge[i][j])), 0), hitMine = lead.reduce((x, i) => x + Math.max(...pl.leads.map((j) => edge[i][j])), 0);
        const backs = pl.bring.filter((j) => !pl.leads.includes(j)), left = backs.reduce((x, j) => x + Math.max(...all.map((i) => edge[i][j])), 0) / Math.max(1, backs.length);
        let wx = 0; // a foe setter that outlasts mine takes the weather my dependents need (and may halve their moves)
        if (war.w && ourW && war.w !== ourW.setter) wx -= 0.45 * lead.reduce((x, i) => x + (prof[i].setter === ourW.setter ? 0 : prof[i].deps[ourW.setter]), 0);
        if (war.w && war.side === 1) wx -= 0.3 * lead.reduce((x, i) => x + (prof[i].anti[war.w] || 0), 0);
        const ent = A.entryOf(pl.leads.map((j) => fi[j].prof)); // Intimidate-style entry drop: reward leads that block / reflect / invert / profit from it, penalise physical leads that eat it
        const drop = ent ? ent.p * lead.reduce((x, i) => x + A.dropOutcome(react[i], phys[i], ent.map), 0) : 0;
        counter += pl.w * (0.6 * hitTheirs + 0.4 * hitMine + 0.4 * left + wx + 1.5 * drop);
      });
      opts.push({ o: all, v: cover(lead) + cover(all) + synergy + utility + 0.45 * counter });
    }));
    const top = Math.max(...opts.map((o) => o.v)), w = opts.map((o) => Math.exp((o.v - top) / 0.15));
    let r = rand(1e6) / 1e6 * w.reduce((a, b) => a + b, 0);
    return (opts.find((_, i) => (r -= w[i]) <= 0) || opts[0]).o;
  }
  /** Team preview = the heuristic's preview scorer (weather war, counter-lead, team balance) plus the ladder usage priors for what the opponent brings and leads. */
  function previewHU(bt, side, T, rand, temp, collect) {
    const U = T.usage;
    return S.HeuristicAI.previewWith(bt, side, rand, { temp, collect, infos: (infos, foes) => { if (!U) return;
      infos.forEach((o, j) => { const n = foes[j].real.speciesRec.Name, l = U.leadRate(n); o.pop = U.popularity(n); o.lead = l == null ? 0 : l; o.aff = foes.map((f, k) => (k === j ? 0 : U.affinity(n, f.real.speciesRec.Name))); }); } });
  }
  function toSlots(req, side, mine, pick, targetOf, megaOnce) {
    let megaDone = false;
    return req.active.map((a, k) => {
      if (!a) return { kind: 'pass' };
      const c = pick.a[k]; if (!c || c.none) return undefined;
      if (c.to !== undefined) return a.canSwitch ? { kind: 'switch', teamIdx: mine[c.to].teamIdx } : undefined;
      const mv = a.moves[c.mi]; if (!mv || mv.disabledReason) return undefined;
      const t = targetOf(a, k, c, mv);
      const canM = !!a.canMega && !megaDone && (megaOnce ? (megaDone = true) : true);
      if (canM) megaDone = true;
      return { kind: 'move', mega: canM, moveIndex: c.mi, target: t ? { side: t.side, slot: t.slot } : null };
    });
  }
  /** Internal decision solver returning either { decisions } or rich { best, candidates, winProb, topValue, engine }. */
  function solve(bt, side, rand, opts, wantAnalysis) {
    const mode = (opts && opts.mode) || g.HYBRID_MODE || 'search';
    const flags = Object.assign({}, FL());
    const heur = () => S.HeuristicAI.withFlags(flags, () => wantAnalysis && S.HeuristicAI.analyze ? S.HeuristicAI.analyze(bt, side, rand) : S.HeuristicAI.choose(bt, side, rand));
    const req = bt.getRequest(side);
    const fallback = () => {
      if (req && req.type === 'move' && !wantAnalysis) stats.fallback++;
      const r = heur();
      if (!wantAnalysis) return r;
      if (r && r.candidates) return Object.assign({}, r, { best: r.best });
      return { kind: req ? req.type : 'move', engine: 'heuristic', winProb: 0.5, topValue: 0, best: r, candidates: [] };
    };
    if (!req || !priors || bt.rules.leads !== 2) return fallback();
    let both = trackers.get(bt); if (!both) trackers.set(bt, (both = []));
    const T = both[side] || (both[side] = new S.BeliefTracker(priors, flags.usage ? usage : null, flags.usage ? (bt.rules.tera && pool && pool.tera || pool) : null)); T.bt = bt;
    try {
      if (req.type === 'preview') {
        if (req.team.length !== 6 || req.bring !== 4) return fallback();
        const collect = wantAnalysis ? [] : null;
        let pv = null; try { pv = previewHU(bt, side, T, rand, 6, collect); } catch (e) { pv = null; }
        const order = pv || preview(bt, side, req, T, rand);
        if (!wantAnalysis) return order;
        const sorted = (collect || []).sort((a, b) => b.v - a.v);
        const top = sorted.length ? sorted[0].v : 0;
        return {
          kind: 'preview', engine: 'hybrid', winProb: 0.5, topValue: top, best: order,
          candidates: sorted.map((c) => ({ order: c.order, v: c.v, winProb: 0.5, delta: Math.max(0, (top - c.v) / 250) }))
        };
      }
      T.update(bt, side);
      if (req.type !== 'move' || !worker || req.active.some((a) => a && (a.forced || a.struggle))) return fallback();
      const fast = mode === 'policy' && !!(net && net.policy), { worlds, state, mine } = build(bt, side, T, fast, rand), roll = rand(1e6) / 1e6;
      req.active.forEach((a, k) => { const i = state.on[0][k]; if (a && i != null) a.moves.forEach((v, mi) => { if (v.disabledReason) worlds.forEach((W) => (W.units[0][i].moves[mi].off = true)); }); });
      return new Promise((resolve) => {
        const id = ++seq, done = (c) => { clearTimeout(timer); pending.delete(id); resolve(c); }, timer = setTimeout(() => done(fallback()), 1500);
        const foeSlots = [0, 1];
        const targetOf = (a, k, c, mv) => (mv.needsTarget ? (c.ally ? mv.targets.find((t) => t.side === side && t.slot !== k) : mv.targets.find((t) => t.side !== side && t.slot === foeSlots[c.ts || 0]) || mv.targets.find((t) => t.side !== side)) || mv.targets[0] : null);
        pending.set(id, (res) => {
          const legal = res.mine.map((c) => !toSlots(req, side, mine, c, targetOf, true).includes(undefined));
          if (!legal.some(Boolean)) return done(fallback());
          if (legal.some((ok) => !ok)) {
            res.mine = res.mine.filter((_, i) => legal[i]);
            res.p = res.p.filter((_, i) => legal[i]);
            const sum = res.p.reduce((a, p) => a + p, 0) || 1;
            res.p = res.p.map((p) => p / sum);
            if (res.u) res.u = res.u.filter((_, i) => legal[i]);
          }
          let r = roll, pi = res.p.findIndex((p) => (r -= p) <= 0);
          const scores = res.mine.map((c, i) => {
            const rawU = res.u ? res.u[i] : 0;
            return { i, c, rawU, v: rawU, p: res.p[i] || 0 };
          });
          const pick = res.mine[pi] || res.mine[0];
          if (!wantAnalysis && g.HYBRID_RECORD) {
            const SW = g.HYBRID_SEARCH;
            if (SW && res.u) {
              const average = (vectors) => vectors[0].map((_, i) => vectors.reduce((n, v) => n + v[i], 0) / vectors.length);
              g.HYBRID_RECORD({ x: average(worlds.map((w) => SW.features(w, state))), acts: res.mine.map((c) => average(worlds.map((w) => SW.actionFeatures(w, state, c)))), pi: res.p.slice(), chosen: pi, mask: res.mine.map(() => 1) }); }
          }
          const slots = toSlots(req, side, mine, pick, targetOf, true);
          if (slots.includes(undefined)) return done(fallback());
          if (!wantAnalysis) { stats.searched++; return done({ decisions: slots }); }
          const toWp = (u) => Math.max(0.02, Math.min(0.98, 0.5 + 0.5 * Math.max(-0.96, Math.min(0.96, u || 0))));
          const ranked = scores.slice().sort((a, b) => b.v - a.v);
          const topU = ranked.length ? ranked[0].rawU : 0;
          const topV = ranked.length ? ranked[0].v : 0;
          const candidates = [];
          ranked.forEach((s) => {
            const ds = toSlots(req, side, mine, s.c, targetOf, false);
            if (ds.includes(undefined)) return;
            const wp = toWp(s.rawU);
            candidates.push({ decisions: ds, v: s.v, rawU: s.rawU, winProb: wp, delta: Math.max(0, toWp(topU) - wp, (topV - s.v) * 0.15) });
          });
          const topWp = candidates.length ? candidates[0].winProb : 0.5;
          return done({ kind: 'move', engine: fast ? 'fast' : 'hybrid', winProb: topWp, topValue: topV, best: slots, candidates });
        });
        worker.postMessage({ id, worlds, state, net, mode, ms: (opts && opts.ms) || g.HYBRID_MS || 200, nodes: g.HYBRID_NODES == null ? null : g.HYBRID_NODES });
      });
    } catch (e) { console.warn('Hybrid AI fell back:', e); return fallback(); }
  }
  /** Returns a choice, or a Promise of one for move turns. Anything it cannot handle goes to the old heuristic. */
  function choose(bt, side, rand, opts) { return solve(bt, side, rand, opts, false); }
  /** Structured candidate rankings and estimated win probability for Live Coach. */
  function analyze(bt, side, rand, opts) { return solve(bt, side, rand, opts, true); }
  S.HybridAI = { choose, analyze, name: 'Hybrid AI', isHybrid: true, stats, hasPolicy: () => !!(net && net.policy) };
})(globalThis);
