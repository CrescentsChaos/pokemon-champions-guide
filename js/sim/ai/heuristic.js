/**
 * Heuristic AI (stage 3). Answers every request type the engine can ask (team preview, move, forced switch) and never
 * returns an illegal choice. Pure logic, deterministic for a given battle + rand stream. UMD: Node + window.Sim.HeuristicAI.
 *
 * Public API: Sim.HeuristicAI = { choose(battle, side, rand) }   (rand(n) -> integer in [0,n); same contract as RandomBot)
 *
 * HIDDEN INFORMATION. The AI plays like a player at the table: for its OWN side it reads everything (it knows its own sets);
 * for the OPPONENT it reads only what a player can see:
 *   species, typing, health-bar ratio (hp/maxHp, never an absolute number), status, stat stages, Mega/Tera state, side conditions,
 *   field state, and moves / abilities / items that were revealed in the battle log.
 * It never reads the opponent's team array, moves, stats, EVs/IVs, nature, unrevealed ability or item. Everything else is PREDICTED:
 * every opposing Pokemon is modelled as a stand-in built from its species' base stats with a typical spread, and its likely
 * attacks are guessed from its typing (STAB), its revealed moves and its species' public move pool. Damage always goes through
 * the same BattleCalc bridge the engine uses (battle.bridge.damage), against those stand-ins. tests/sim/heuristic.test.js
 * proves the rule by running the AI while every hidden opponent field throws on access.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else { root.Sim = root.Sim || {}; root.Sim.HeuristicAI = factory(); }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const KEEP = 110, DANGER = 0.35; // weights for preserving my own Pokemon and for targeting cleaners
    const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]/g, '');
    const STATE = new WeakMap(); // battle -> knowledge gathered from the public log
    const GENERIC = new WeakMap(); // data -> generic attack lookup
    const ALL_TYPES = ['Normal', 'Fire', 'Water', 'Electric', 'Grass', 'Ice', 'Fighting', 'Poison', 'Ground', 'Flying', 'Psychic', 'Bug', 'Rock', 'Ghost', 'Dragon', 'Dark', 'Steel', 'Fairy'];
    const NATURE_FOR = { atk: 'Adamant', spa: 'Modest' };
    const IMMUNITY_ABILITIES = { Ground: ['levitate', 'eartheater'], Fire: ['flashfire', 'wellbakedbody'], Water: ['waterabsorb', 'stormdrain', 'dryskin'], Electric: ['voltabsorb', 'lightningrod', 'motordrive'], Grass: ['sapsipper'] };
    const WEATHER_SETTERS = new Set(['drought', 'drizzle', 'sandstream', 'snowwarning', 'orichalcumpulse', 'desolateland', 'primordialsea']);

    // ================================================================== archetype knowledge: weather + utility (shared with the Hybrid AI)
    // profileOf() turns an ability + typing + move list into a small profile the preview scorer, the in-battle scorer and the Hybrid
    // AI's search model all read, so "who sets the weather and who needs it" and "what is a support Pokemon worth" are defined once.
    const WX_NAMES = ['rain', 'sun', 'sand', 'snow'];
    /**
     * Ablation switches for the evaluation harness (scripts/eval-ai.js). All true = shipped behaviour.
     *   weather     setters, weather dependents, weather war, weather in matchups / search (profileOf, speciesProfile, weatherGain, setterGain; Hybrid: weather model)
     *   support     Fake Out flinch, Taunt / Encore / Quash, Will-O-Wisp, screens, pivots, healing and the utility term in worth() / matchup() / preview
     *   counterLead foePlans (which four / which two the opponent plans) and the counter-lead + Intimidate-drop terms; off = every foe equally likely, no counter term
     *   targeting   which foe slot to aim at: Lightning Rod / Storm Drain / Rage Powder redirection and the bonus for KOing a foe before it moves; off = the older per-foe damage scoring only
     *   usage       real ladder usage data (Hybrid belief priors, likely foe moves, teammate / lead priors); off = base-stat guesses. No effect when usage.json is absent.
     * Flags are read while a decision is being made, so use withFlags() to give each agent its own set.
     */
    const FLAG_DEFAULTS = { weather: true, support: true, counterLead: true, usage: true, targeting: true };
    const FLAGS = Object.assign({}, FLAG_DEFAULTS);
    function withFlags(o, fn) { const old = Object.assign({}, FLAGS); Object.assign(FLAGS, FLAG_DEFAULTS, o || {}); try { return fn(); } finally { Object.assign(FLAGS, old); } }
    function setFlags(o) { Object.assign(FLAGS, o || {}); return FLAGS; }
    const SETTER_ABILITY = { drizzle: 'rain', primordialsea: 'rain', drought: 'sun', desolateland: 'sun', orichalcumpulse: 'sun', sandstream: 'sand', snowwarning: 'snow' };
    const SETTER_MOVE = { raindance: 'rain', sunnyday: 'sun', sandstorm: 'sand', snowscape: 'snow', hail: 'snow' };
    const SWIM = { swiftswim: 'rain', chlorophyll: 'sun', sandrush: 'sand', slushrush: 'snow' }; // abilities that double Speed in a weather
    const WX_ABILITY = {
        swiftswim: { rain: 1 }, chlorophyll: { sun: 1 }, sandrush: { sand: 1 }, slushrush: { snow: 1 }, solarpower: { sun: 0.5 }, protosynthesis: { sun: 0.4 },
        sandforce: { sand: 0.4 }, raindish: { rain: 0.2 }, dryskin: { rain: 0.2 }, hydration: { rain: 0.15 }, icebody: { snow: 0.2 }, snowcloak: { snow: 0.15 },
        sandveil: { sand: 0.15 }, leafguard: { sun: 0.3 }, harvest: { sun: 0.3 }, flowergift: { sun: 0.25 }
    };
    // utility value of a move for a Pokemon that may deal no damage at all [value, already counted by analyseOwn's role table]
    const UTIL_MOVE = {
        fakeout: [0.22, 1], tailwind: [0.26, 1], trickroom: [0.24, 1], followme: [0.26, 1], ragepowder: [0.26, 1], helpinghand: [0.1, 1], reflect: [0.15, 1], lightscreen: [0.15, 1], auroraveil: [0.2, 1],
        quash: [0.12, 0], encore: [0.12, 0], taunt: [0.14, 0], willowisp: [0.22, 0], thunderwave: [0.16, 0], glare: [0.16, 0], spore: [0.22, 0], sleeppowder: [0.2, 0], yawn: [0.08, 0],
        partingshot: [0.2, 0], uturn: [0.08, 0], voltswitch: [0.08, 0], flipturn: [0.08, 0], teleport: [0.05, 0],
        lifedew: [0.16, 0], healpulse: [0.14, 0], wish: [0.12, 0], recover: [0.07, 0], roost: [0.07, 0], slackoff: [0.07, 0], softboiled: [0.07, 0], milkdrink: [0.07, 0], moonlight: [0.07, 0], morningsun: [0.07, 0], synthesis: [0.07, 0], shoreup: [0.07, 0],
        wideguard: [0.08, 0], icywind: [0.1, 0], electroweb: [0.1, 0], snarl: [0.1, 0], haze: [0.04, 0]
    };
    const UTIL_ABILITY = { intimidate: [0.18, 1], hospitality: [0.15, 0], regenerator: [0.08, 0], friendguard: [0.06, 0], screencleaner: [0.04, 0], prankster: [0, 0] };
    const wxKey = (w) => (w === 'hail' ? 'snow' : w);
    function profileOf(b, ability, types, recs) {
        const ab = norm(ability); const P = { setter: null, setterStrength: 0, deps: { rain: 0, sun: 0, sand: 0, snow: 0 }, anti: { rain: 0, sun: 0, sand: 0, snow: 0 }, util: 0, utilExtra: 0, swim: SWIM[ab] || null, prank: ab === 'prankster', hosp: ab === 'hospitality' };
        if (SETTER_ABILITY[ab]) { P.setter = SETTER_ABILITY[ab]; P.setterStrength = 1; }
        const ad = WX_ABILITY[ab]; if (ad) Object.keys(ad).forEach((w) => { P.deps[w] += ad[w]; });
        let water = 0, fire = 0, util = 0, extra = 0; const seenAcc = new Set();
        const ua = UTIL_ABILITY[ab]; if (ua) { util += ua[0]; if (!ua[1]) extra += ua[0]; }
        (recs || []).forEach((r) => {
            if (!r) return; const k = norm(r.name); let inf = null; try { inf = b.moveInfo(r); } catch (e) { inf = null; }
            const e = (inf && inf.eff) || {}, h = (inf && inf.hand) || {}; const status = r.damage_class === 'Status' || r.power == null;
            if (SETTER_MOVE[k] && !P.setter) { P.setter = SETTER_MOVE[k]; P.setterStrength = 0.55; }
            const aw = h.accWeather || e.accWeather;
            if (aw) Object.keys(aw).forEach((w) => { const x = wxKey(w); if (aw[w] === 'always' && !seenAcc.has(x)) { seenAcc.add(x); P.deps[x] += 0.35; } }); // Hurricane / Thunder / Blizzard never miss in their weather
            if (e.charge && e.charge.skipWeather) P.deps[wxKey(e.charge.skipWeather)] += 0.6; // Electro Shot / Solar Beam: one turn instead of two
            if (!status && (r.power || 0) >= 60) { if (r.type === 'Water') water++; if (r.type === 'Fire') fire++; }
            const u = UTIL_MOVE[k]; if (u) { const v = u[0] * (P.prank && status ? 1.3 : 1); util += v; if (!u[1]) extra += v; }
        });
        P.deps.rain += Math.min(0.55, 0.22 * water); P.deps.sun += Math.min(0.55, 0.22 * fire); // the 1.5x boost
        P.anti.sun += Math.min(0.4, 0.15 * water); P.anti.rain += Math.min(0.4, 0.15 * fire);
        P.util = Math.min(1, util); P.utilExtra = Math.min(1, extra);
        if (!FLAGS.weather) { P.setter = null; P.setterStrength = 0; P.swim = null; WX_NAMES.forEach((w) => { P.deps[w] = 0; P.anti[w] = 0; }); }
        if (!FLAGS.support) { P.util = 0; P.utilExtra = 0; P.prank = false; P.hosp = false; }
        return P;
    }
    /** Team Preview bonus (score points) for bringing a weather setter together with the teammates that need that weather. */
    function weatherSynergy(profs, only) {
        let s = 0;
        WX_NAMES.forEach((w) => {
            if (only && w !== only) return;
            const best = profs.reduce((x, p) => (p.setter === w ? Math.max(x, p.setterStrength) : x), 0);
            const others = Math.min(3, profs.reduce((x, p) => (p.setter === w ? x : x + p.deps[w]), 0));
            if (best > 0 && others >= 0.4) s += best * (60 + 55 * others); // setter + dependents: the whole point of the archetype
            else if (!best && others >= 1) s -= 14 * others; // dependents with nobody to start the weather
        });
        return s;
    }
    /** Lead bonus: the setter opens (or at least is in the back to switch in) when dependents lead. */
    function leadSynergy(leads, back) {
        let s = 0;
        WX_NAMES.forEach((w) => {
            const dep = (l) => Math.min(2, l.reduce((x, p) => (p.setter === w ? x : x + p.deps[w]), 0));
            const dl = dep(leads), db = dep(back);
            const inLead = leads.reduce((x, p) => (p.setter === w ? Math.max(x, p.setterStrength) : x), 0), inBack = back.some((p) => p.setter === w);
            if (inLead > 0 && dl + db >= 0.4) s += inLead * (42 + 30 * dl + 10 * db);
            else if (!inLead && dl >= 0.4) s -= (inBack ? 22 : 34) * dl; // dependents opening with no weather
        });
        return s;
    }
    // ---- entry stat drops (Intimidate-style) and how an ability reacts to being hit by one. Described by BEHAVIOUR, never by species: any Pokemon with
    // such an ability is covered, and abilities missing from these two small tables are classified from the ability's own text in your data.
    const ENTRY_DROP = { intimidate: { atk: -1 } };
    const DROP_REACT = {
        defiant: { gain: { atk: 2 } }, competitive: { gain: { spa: 2 } }, contrary: { invert: true }, guarddog: { entryGain: { atk: 1 } }, mirrorarmor: { reflect: true },
        clearbody: { block: 'all' }, whitesmoke: { block: 'all' }, fullmetalbody: { block: 'all' }, hypercutter: { block: ['atk'] },
        innerfocus: { blockEntry: true }, oblivious: { blockEntry: true }, owntempo: { blockEntry: true }, scrappy: { blockEntry: true }
    };
    const STAT_WORDS = [[/sp\.?\s*atk|special attack/i, 'spa'], [/sp\.?\s*def|special defense/i, 'spd'], [/attack/i, 'atk'], [/defense/i, 'def'], [/speed/i, 'spe']];
    const textOf = (rec) => (rec ? Object.keys(rec).filter((k) => !/^name$/i.test(k)).map((k) => (typeof rec[k] === 'string' ? rec[k] : '')).join(' ') : '');
    const statIn = (t) => { for (const [re, st] of STAT_WORDS) if (re.test(t)) return st; return null; };
    const TEXTCLASS = new Map();
    function classifyText(data, ability) {
        const k = norm(ability); if (TEXTCLASS.has(k)) return TEXTCLASS.get(k);
        const rec = data && data.ability ? data.ability(ability) : null; const t = textOf(rec); let out = { entry: null, react: null };
        if (t) {
            if (/(lower|reduce|drop)s?\b[^.]*\b(opposing|foes?|opponents?|adjacent)/i.test(t) && /(enter|switch|sent out|appear|comes? in|battle begins)/i.test(t)) { const st = statIn(t); if (st) out.entry = { [st]: -1 }; }
            const stat = statIn(t) || 'all';
            if (/(not affected by|immune to|prevents?)[^.]*intimidate/i.test(t)) out.react = { blockEntry: true };
            else if (/(prevent|protect)[^.]*(stat|attack|defense|speed)[^.]*(lower|drop|reduc)/i.test(t)) out.react = { block: stat === 'all' ? 'all' : [stat] };
            else if (/(reflect|bounce)[^.]*(stat)/i.test(t)) out.react = { reflect: true };
            else if (/(revers|invert|opposite)[^.]*(stat)/i.test(t)) out.react = { invert: true };
            else if (/(stat|attack)[^.]*(lowered|drops?|reduced)[^.]*(raise|boost|increase)/i.test(t)) { const m = /(sharply|two|2)/i.test(t) ? 2 : 1; const st = statIn(t.split(/lowered|drops?|reduced/i).slice(-1)[0]) || 'atk'; out.react = { gain: { [st]: m } }; }
        }
        TEXTCLASS.set(k, out); return out;
    }
    /** What an ability does to the foes when it comes in, e.g. { atk: -1 } for Intimidate; null when it does nothing of the kind. */
    function entryDropOf(data, ability) { const k = norm(ability); if (!k) return null; return ENTRY_DROP[k] || classifyText(data, ability).entry; }
    /** How an ability reacts to a stat drop (block / reflect / invert / boost in response); null when it does not. */
    function dropReactionOf(data, ability) { const k = norm(ability); if (!k) return null; return DROP_REACT[k] || classifyText(data, ability).react; }
    const stageMult = (n) => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));
    /** Share of a Pokemon's damage that is physical (0..1), from its moves and stats. */
    function offenseSplit(mon) {
        const best = (cat) => Math.max(0, ...mon.moves.map((m) => m.rec).filter((r) => r.power != null && r.damage_class === cat).map((r) => r.power || 0));
        const a = best('Physical') * mon.stats.atk, c = best('Special') * mon.stats.spa; return a + c > 0 ? a / (a + c) : 0.5;
    }
    /** Change in damage output (fraction, negative = worse) for a Pokemon with this reaction and physical share when `entry` hits it on switch-in. */
    function dropOutcome(R, phys, entry) {
        const share = { atk: phys, spa: 1 - phys, spe: 0.25, def: 0.1, spd: 0.1 }, net = Object.assign({}, entry); let bonus = 0;
        if (R) {
            Object.keys(net).forEach((st) => { if (net[st] < 0 && (R.blockEntry || R.block === 'all' || (Array.isArray(R.block) && R.block.includes(st)))) net[st] = 0; });
            if (R.reflect && Object.values(net).some((v) => v < 0)) { Object.keys(net).forEach((st) => { net[st] = 0; }); bonus += 0.25; } // the drop goes back at the user
            if (R.invert) Object.keys(net).forEach((st) => { net[st] = -net[st]; }); // Contrary: the drop is a boost
            if (R.entryGain && Object.keys(net).some((st) => net[st] < 0)) Object.keys(R.entryGain).forEach((st) => { net[st] = R.entryGain[st]; }); // Guard Dog: boosted instead of lowered
            else if (R.gain && Object.values(net).some((v) => v < 0)) Object.keys(R.gain).forEach((st) => { net[st] = (net[st] || 0) + R.gain[st]; }); // Defiant / Competitive: boosted because it was lowered
        }
        return bonus + Object.keys(share).reduce((x, st) => x + share[st] * (stageMult(net[st] || 0) - 1), 0);
    }
    /** The ability a Pokemon will actually fight with: a Mega Stone holder Mega Evolves on turn 1, so Mega Swampert counts as Swift Swim from Team Preview on. */
    function formAbility(data, mon) {
        if (!mon.mega && mon.item) { const f = data.megaFormeFor(mon.baseRec.Name, mon.item); const a = f && (Array.isArray(f.Ability) ? f.Ability[0] : f.Ability); if (a) return a; }
        return mon.ability;
    }
    /** Profile of an opposing species from PUBLIC data only: ability list (each equally likely) and move pool. Never reads its real ability or moves. */
    function speciesProfile(sp, data) {
        const list = (Array.isArray(sp.Ability) ? sp.Ability : [sp.Ability]).filter(Boolean), n = Math.max(1, list.length);
        const P = { setter: null, setterStrength: 0, deps: { rain: 0, sun: 0, sand: 0, snow: 0 }, anti: { rain: 0, sun: 0, sand: 0, snow: 0 }, util: 0, utilExtra: 0, swim: null, role: 0, fo: false, tw: false, tr: false, redirect: false };
        const w = {}; P.entry = null; P.entryP = 0; list.forEach((a) => { const k = norm(a); const ed = entryDropOf(data, a); if (ed) { P.entry = Object.assign(P.entry || {}, ed); P.entryP = 0.85; } /* a species with an Intimidate-style ability almost always runs it */ if (SETTER_ABILITY[k]) w[SETTER_ABILITY[k]] = (w[SETTER_ABILITY[k]] || 0) + 1 / n; const d = WX_ABILITY[k]; if (d) Object.keys(d).forEach((x) => { P.deps[x] += d[x] / n; }); if (k === 'intimidate') P.role += 9 / n; if (SWIM[k]) P.swim = SWIM[k]; });
        Object.keys(w).forEach((x) => { if (w[x] > P.setterStrength) { P.setter = x; P.setterStrength = Math.max(w[x], 0.85); } }); // likewise for a weather ability
        if (!FLAGS.weather) { P.setter = null; P.setterStrength = 0; P.swim = null; WX_NAMES.forEach((x) => { P.deps[x] = 0; }); }
        const pool = sp._poolKeys || (sp._poolKeys = new Set((sp.Moves || []).map(norm))), has = (k) => pool.has(k);
        P.fo = has('fakeout'); P.tw = has('tailwind'); P.tr = has('trickroom'); P.redirect = has('followme') || has('ragepowder');
        P.role += 0.55 * ((P.fo ? 14 : 0) + (P.tw ? 12 : 0) + (P.tr ? 8 : 0) + (P.redirect ? 11 : 0)) + 6 * P.setterStrength;
        P.role += 0.5 * (has('electroshot') ? 3 : 0); return P;
    }
    /** Entry drop a foe lead pair brings: { map: {stat: stages}, p: chance at least one of them runs it } or null. */
    function entryOf(profs) {
        let map = null, miss = 1; profs.forEach((pr) => { if (pr.entry) { map = Object.assign(map || {}, pr.entry); miss *= 1 - pr.entryP; } });
        return map ? { map, p: 1 - miss } : null;
    }
    function combos(arr, k) { const res = []; (function rec(i, cur) { if (cur.length === k) { res.push(cur.slice()); return; } if (i >= arr.length) return; cur.push(arr[i]); rec(i + 1, cur); cur.pop(); rec(i + 1, cur); })(0, []); return res; }
    // Usage priors (optional fields on foePlans infos, filled by the Hybrid preview from usage.json): pop = 0..1 how often the species is on a ladder team, lead = 0..1
    // how often it opens when brought, aff[j] = 0..1 teammate co-usage with Pokemon j. Zero when there is no usage data, so the shipped behaviour is unchanged.
    const USAGE_BRING = 30, USAGE_LEAD = 30;
    function pairAffinity(set, infos) { let t = 0, n = 0; set.forEach((a) => set.forEach((b) => { if (a < b && infos[a].aff) { t += infos[a].aff[b] || 0; n++; } })); return n ? (6 * t) / n : 0; }
    /**
     * The opponent's likely plans, as weighted (bring, leads) pairs, from public information. infos[j] = { score, prof, off, fo, tw, redirect }.
     * A player brings the strong, synergistic four and opens with the pair that works together (Fake Out + attacker, weather setter + dependents), so the
     * same scoring I use for myself, with a soft pick, is the best guess at theirs. Also yields how likely each Pokemon is to be brought at all.
     */
    function foePlans(infos, k, L) {
        if (!FLAGS.counterLead) { const kk = Math.min(k, infos.length); return { plans: [], bring: infos.map(() => (infos.length ? kk / infos.length : 0)) }; } // ablated: every foe equally likely, no plans to counter
        const idx = infos.map((_, i) => i), subsets = combos(idx, Math.min(k, idx.length)), plans = [];
        const pairBonus = (x, y) => { let v = 0; [[x, y], [y, x]].forEach(([p, q]) => { if (p.fo && q.off >= 105) v += 14; if ((p.tw || p.tr) && q.off >= 105) v += 10; if (p.redirect && q.off >= 105) v += 10; }); return v; };
        const bs = subsets.map((set) => set.reduce((x, j) => x + infos[j].score + USAGE_BRING * (infos[j].pop || 0), 0) + weatherSynergy(set.map((j) => infos[j].prof)) + USAGE_BRING * 0.5 * pairAffinity(set, infos));
        const bt = Math.max(...bs); const bw = bs.map((v) => Math.exp((v - bt) / 30)); const bsum = bw.reduce((a, b) => a + b, 0);
        subsets.forEach((set, si) => {
            const pairs = combos(set, Math.min(L, set.length)); const ls = pairs.map((pr) => 0.5 * pr.reduce((x, j) => x + infos[j].score, 0) + USAGE_LEAD * pr.reduce((x, j) => x + (infos[j].lead || 0), 0) + (pr.length > 1 ? pairBonus(infos[pr[0]], infos[pr[1]]) : 0)
                + leadSynergy(pr.map((j) => infos[j].prof), set.filter((j) => !pr.includes(j)).map((j) => infos[j].prof)));
            const lt = Math.max(...ls), lw = ls.map((v) => Math.exp((v - lt) / 16)), lsum = lw.reduce((a, b) => a + b, 0);
            pairs.forEach((pr, pi) => plans.push({ bring: set, leads: pr, w: (bw[si] / bsum) * (lw[pi] / lsum) }));
        });
        const bring = infos.map(() => 0); plans.forEach((pl) => pl.bring.forEach((j) => { bring[j] += pl.w; }));
        return { plans, bring };
    }
    /** Turn-1 weather war: every weather ability activates on switch-in in Speed order, so the SLOWEST setter (fastest in Trick Room) ends up with its weather. */
    function weatherWar(mine, theirs, trickRoom) {
        const cand = []; mine.forEach((x) => { if (x.prof.setter && x.prof.setterStrength >= 0.5) cand.push({ w: x.prof.setter, spe: x.spe, side: 0 }); });
        theirs.forEach((x) => { if (x.prof.setter && x.prof.setterStrength >= 0.5) cand.push({ w: x.prof.setter, spe: x.spe, side: 1 }); });
        if (!cand.length) return { w: null, side: null };
        cand.sort((p, q) => (trickRoom ? q.spe - p.spe : p.spe - q.spe)); return { w: cand[0].w, side: cand[0].side };
    }
    const ARCH = new WeakMap();
    function archOf(ctx, mon) {
        const ab = formAbility(ctx.battle.data, mon); let a = ARCH.get(mon);
        if (!a || a.ab !== ab) { a = profileOf(ctx.battle, ab, ctx.battle.typesOf(mon), mon.moves.map((m) => m.rec)); a.ab = ab; ARCH.set(mon, a); }
        return a;
    }
    function ownRoster(ctx) { const s = ctx.battle.sides[ctx.me]; return s.bring.filter((m) => !m.fainted).map((m) => ({ m, on: s.active.includes(m), p: archOf(ctx, m) })); }
    /** How much of my remaining team depends on weather w (field Pokemon count fully, the back 40%). */
    function depsFor(ctx, w, exclude, key) { const k = wxKey(w); return ownRoster(ctx).reduce((x, r) => (r.m === exclude ? x : x + (r.on ? 1 : 0.4) * (((key || 'deps') === 'deps' ? r.p.deps[k] : r.p.anti[k]) || 0)), 0); }
    function foeDeps(ctx, w) {
        return ctx.foes.reduce((x, f) => { const list = (Array.isArray(f.real.speciesRec.Ability) ? f.real.speciesRec.Ability : [f.real.speciesRec.Ability]).filter(Boolean); const ab = f.kn.ability ? [f.kn.ability] : list;
            return x + (ab.length ? ab.reduce((y, a) => y + ((WX_ABILITY[norm(a)] || {})[wxKey(w)] || 0), 0) / ab.length : 0); }, 0);
    }
    /** Value (score points) of weather w being up for my team and not theirs. */
    function weatherGain(ctx, w) {
        if (!FLAGS.weather) return 0;
        const F = ctx.battle.field; return 30 * depsFor(ctx, w, null) - 10 * depsFor(ctx, w, null, 'anti') - 16 * foeDeps(ctx, w) + (F.weather && F.weather !== w ? 6 : 0);
    }
    /** Switching a weather setter in (as a pivot, a forced switch-in or after the weather was overridden): what the new weather is worth. */
    function setterGain(ctx, bm, outMon) {
        if (!FLAGS.weather) return 0;
        const bp = archOf(ctx, bm); if (!bp.setter || bp.setterStrength < 1) return 0;
        const b = ctx.battle, F = b.field, cur = ctx.pb.effectiveWeather(); if (bp.setter === cur) return 0; // re-setting the same weather fails: no reset
        let g = 40 * depsFor(ctx, bp.setter, outMon) - 10 * depsFor(ctx, bp.setter, outMon, 'anti') - 16 * foeDeps(ctx, bp.setter);
        if (cur) { g += 10 - 26 * depsFor(ctx, cur, outMon) + 10 * depsFor(ctx, cur, outMon, 'anti') + 8 * foeDeps(ctx, cur); if (F.weatherTurns <= 1) g *= 0.5; }
        return Math.max(0, g);
    }
    function benchAlive(ctx) { const s = ctx.battle.sides[ctx.me]; return s.bring.filter((m) => !m.fainted && !s.active.includes(m)); }
    /** What a pivot move is worth: getting a threatened Pokemon out, a better matchup, or a setter in. */
    function pivotValue(ctx, mine, u) {
        const bench = benchAlive(ctx).filter((m) => m.hp / m.maxHp >= 0.3); if (!bench.length) return 0;
        let gain = 0; const cur = matchup(ctx, u.mon); bench.forEach((bm) => { gain = Math.max(gain, 8 * Math.max(0, matchup(ctx, bm) - cur) + 0.6 * setterGain(ctx, bm, u.mon)); });
        return 5 + 26 * Math.min(1, u.inc) + 30 * u.pKill + Math.min(30, gain);
    }
    function inWeather(ctx, w, fn) {
        const pb = ctx.pb, had = Object.prototype.hasOwnProperty.call(pb, 'field'), old = pb.field, oldTag = ctx.wx;
        pb.field = Object.assign({}, ctx.battle.field, { weather: w, weatherTurns: 5 }); ctx.wx = w;
        try { return fn(); } finally { if (had) pb.field = old; else delete pb.field; ctx.wx = oldTag; }
    }

    // ================================================================== knowledge from the public log
    function knowledge(battle, me) {
        let K = STATE.get(battle);
        if (!K) { K = { cursor: 0, names: new Map(), foes: new Map() }; STATE.set(battle, K); }
        const log = battle.log; const data = battle.data;
        for (; K.cursor < log.length; K.cursor++) {
            const e = log[K.cursor];
            if (e.kind === 'rng') continue;
            if (e.kind === 'switch' && e.mon) { const m = /(?:sent out|sent in) (.+?)! \(/.exec(e.text); if (m) K.names.set(e.mon, m[1]); continue; }
            if (e.kind === 'move' && e.mon && e.move) {
                if (String(e.mon).split(':')[0] !== String(me)) { const f = foeInfo(K, e.mon); f.moves.add(e.move); f.lastMove = e.move; f.lastTurn = e.turn; }
                continue;
            }
            if (e.kind === 'ability' || e.kind === 'item') {
                const hit = [...K.names].filter(([, n]) => e.text.includes(n));
                if (hit.length !== 1 || String(hit[0][0]).split(':')[0] === String(me)) continue;
                const list = e.kind === 'ability' ? data.abilities : data.items; let best = null;
                list.forEach((x) => { if (x.name && e.text.includes(x.name) && (!best || x.name.length > best.length)) best = x.name; });
                if (best) foeInfo(K, hit[0][0])[e.kind] = best;
            }
        }
        return K;
    }
    function foeInfo(K, uid) { let f = K.foes.get(uid); if (!f) { f = { moves: new Set(), lastMove: null, lastTurn: -1, ability: null, item: null }; K.foes.set(uid, f); } return f; }

    // ================================================================== context (public view + stand-ins)
    function genericAttack(data, type, cat) {
        let g = GENERIC.get(data); if (!g) { g = new Map(); GENERIC.set(data, g); }
        const key = type + '|' + cat; if (g.has(key)) return g.get(key);
        let best = null; const score = (m) => (m.accuracy == null ? 100 : m.accuracy) * 1000 + (m.power || 0);
        data.uniqueMoves.forEach((m) => {
            if (m.type !== type || m.damage_class !== cat || !(m.power >= 70 && m.power <= 100) || (m.tags || []).some((t) => /All /.test(t))) return;
            const plain = /^Inflicts regular damage with no additional effect\.?$/.test(m.short_descripton || '');
            const s = score(m) + (plain ? 1e6 : 0);
            if (!best || s > best.s) best = { s, m };
        });
        const r = best ? best.m : null; g.set(key, r); return r;
    }

    function makeCtx(battle, me, rand) {
        const K = knowledge(battle, me); const foeSide = 1 - me; const real = battle.sides[foeSide];
        const ctx = { battle, me, foeSide, rand, K, data: battle.data, BC: battle.bridge.BC, cache: new Map() };
        const fainted = battle.faintedCount(foeSide);
        const realFoes = real.active.filter((m) => m && !m.fainted);
        ctx.foes = realFoes.map((m) => ({ real: m, def: null, atk: null, uid: m.uid, slot: m.slot, kn: foeInfo(K, m.uid) }));
        const fake = { idx: foeSide, name: real.name, team: [], bring: Array.from({ length: fainted }, () => ({ fainted: true, slot: null })), active: [null, null], cond: real.cond, megaUsed: real.megaUsed, teraUsed: real.teraUsed };
        const pb = Object.create(battle);
        pb.sides = me === 0 ? [battle.sides[0], fake] : [fake, battle.sides[1]];
        ctx.pb = pb;
        ctx.foes.forEach((f) => { f.def = standIn(ctx, f, 'def'); f.atk = standIn(ctx, f, 'atk'); fake.active[f.slot] = f.atk; });
        ctx.reserve = Math.max(0, battle.rules.bring - fainted - realFoes.length);
        return ctx;
    }

    /** A stand-in for an opposing Pokemon built only from public information + typical-spread assumptions. */
    function standIn(ctx, f, variant) {
        const b = ctx.battle, m = f.real, sp = m.speciesRec; // species and form are visible on the field
        const offKey = sp.Attack >= sp['Sp.Atk'] ? 'atk' : 'spa';
        let evs, nature = 'Hardy';
        if (variant === 'def') evs = { hp: 22, def: 22, spd: 22 };
        else { const spe = sp.Speed >= 75 ? 32 : sp.Speed >= 50 ? 16 : 0; evs = { [offKey]: 32, spe, hp: 66 - 32 - spe }; nature = NATURE_FOR[offKey]; }
        const s = b._makeMon({ species: sp.Name, ability: '', item: '', level: m.level, nature, evs, moves: [] }, m.side, m.teamIdx);
        s.uid = m.uid; s.slot = m.slot; s.side = m.side; s.name = m.name; s.speciesRec = sp; s.mega = m.mega;
        s.ability = f.kn.ability || ''; s.baseAbility = s.ability; s.item = f.kn.item || '';
        s.types = b.typesOf(m).slice(); s.terastallized = m.terastallized; s.teraType = m.terastallized ? m.teraType : null;
        s.status = m.status; s.boosts = Object.assign({}, m.boosts); s.enteredTurn = m.enteredTurn; s.moveActions = m.moveActions; s.activeTurns = m.activeTurns;
        if (m.volatiles && m.volatiles.unburden) s.volatiles.unburden = true;
        s.hp = Math.max(1, Math.round(s.maxHp * (m.hp / m.maxHp))); // only the health-bar ratio is taken from the real Pokemon
        return s;
    }

    // ================================================================== small helpers
    const eff = (ctx, type, types) => { const v = ctx.BC.getTypeModifier(type, types); return v == null ? 1 : v; };
    const info = (ctx, rec) => ctx.battle.moveInfo(rec);
    /** Accuracy as a fraction, in the weather that is up (Hurricane / Thunder never miss in rain; Blizzard in snow). */
    const accOf = (ctx, rec) => {
        let a = rec.accuracy == null || rec.accuracy > 100 ? 1 : rec.accuracy / 100;
        const w = ctx.pb ? ctx.pb.effectiveWeather() : ctx.battle.effectiveWeather();
        if (w) { const inf = ctx.battle.moveInfo(rec); const aw = (inf.hand && inf.hand.accWeather) || (inf.eff && inf.eff.accWeather); if (aw && aw[w] !== undefined) a = aw[w] === 'always' ? 1 : aw[w] / 100; }
        return a;
    };
    const frac = (x) => (Array.isArray(x) ? x[0] / x[1] : typeof x === 'number' ? x : 0);
    const hpFrac = (m) => m.hp / m.maxHp;
    const isDamaging = (rec) => rec.damage_class !== 'Status' && rec.power != null;
    const priorityOf = (rec) => rec.priority || 0;
    const speedOf = (ctx, m) => ctx.pb.effectiveSpeed(m) * ((ctx.megaSpe && ctx.megaSpe.get(m)) || 1);
    /** Does speed a beat speed b (Trick Room reverses; ties count half)? */
    function outspeeds(ctx, sa, sb) { if (sa === sb) return 0.5; const tr = !!ctx.battle.field.trickRoom; return (tr ? sa < sb : sa > sb) ? 1 : 0; }
    const isPrank = (mon, rec) => norm(mon.ability) === 'prankster' && rec.damage_class === 'Status';
    function actsBefore(ctx, u, rec, foe) {
        const pu = prioOf(ctx, u, rec); if (pu > 0) return 1; if (pu < 0) return 0;
        return outspeeds(ctx, speedOf(ctx, u), speedOf(ctx, foe.atk));
    }
    // ================================================================== speed control
    // Turn order = priority bracket, then effective Speed (Trick Room reverses it). effectiveSpeed already covers Tailwind, paralysis,
    // stages, Choice Scarf / Iron Ball and weather / Unburden-style abilities. Since Gen 8 order is recalculated mid-turn ("Dynamic
    // Speed"), so a Tailwind or speed drop used first helps a partner that has not moved yet (see dynamicBonus).
    const SPEED_MOVES = ['tailwind', 'trickroom'];
    const TR_SLOW = 90; // a level-50 Speed this low wants Trick Room
    /** Move priority including abilities and items that change it (Prankster, Gale Wings, Stall...). */
    const prioOf = (ctx, mon, rec) => Math.round(ctx.pb._movePriority({ mon, rec }));
    /** 'hard' = the team is built around Trick Room, 'soft' = Trick Room is a second mode (TailRoom), null = none. Own team only. */
    function trMode(team) {
        if (!team.some((m) => m.moves.some((v) => norm(v.name) === 'trickroom'))) return null;
        return team.filter((m) => m.stats.spe <= TR_SLOW).length >= Math.ceil(team.length * 0.6) ? 'hard' : 'soft';
    }
    /** Share (0..1) of matchups in which my side moves first. Active Pokemon count fully, my back half as much. */
    function speedEdge(ctx, tr, myMult, foeMult) {
        const side = ctx.battle.sides[ctx.me]; let n = 0, total = 0;
        side.bring.filter((m) => !m.fainted).forEach((m) => {
            const w = side.active.includes(m) ? 1 : 0.5; const a = speedOf(ctx, m) * (myMult || 1);
            ctx.foes.forEach((f) => { const b = speedOf(ctx, f.atk) * (foeMult || 1); n += w * (a === b ? 0.5 : (tr ? a < b : a > b) ? 1 : 0); total += w; });
        });
        return total ? n / total : 0.5;
    }
    function tailwindValue(ctx) {
        const trLeft = Math.min(3, ctx.battle.field.trickRoom || 0); // turns of the next three in which Trick Room would turn Tailwind against me
        const gain = (tr) => speedEdge(ctx, tr, 2) - speedEdge(ctx, tr);
        return 60 * (gain(true) * trLeft + gain(false) * (3 - trLeft)) / 3;
    }
    /** Setting Trick Room, or reversing the one that is up. */
    function trickRoomValue(ctx) {
        const left = ctx.battle.field.trickRoom || 0; const d = speedEdge(ctx, !left) - speedEdge(ctx, !!left);
        if (left) return 55 * d * Math.min(1, (left - 1) / 2); // about to expire on its own: not worth a move
        return 55 * d * (ctx.trMode === 'hard' && d > 0 ? 1.35 : 1) + (ctx.trMode === 'hard' && d > 0 ? 8 : 0);
    }
    /** Net number of my active Pokemon that start (+) or stop (-) moving before foe f once its Speed is multiplied by mult. */
    function orderFlips(ctx, f, mult) {
        const b = ctx.battle, tr = !!b.field.trickRoom, fs = speedOf(ctx, f.atk);
        const first = (a, c) => (a === c ? 0.5 : (tr ? a < c : a > c) ? 1 : 0);
        return b.sides[ctx.me].active.filter((m) => m && !m.fainted).reduce((x, m) => x + first(speedOf(ctx, m), fs * mult) - first(speedOf(ctx, m), fs), 0);
    }
    /** How likely this foe is to set Tailwind / Trick Room that is not already up (revealed move, else its public move pool). */
    function speedSetterChance(ctx, f) {
        const open = SPEED_MOVES.filter((k) => !(k === 'tailwind' ? ctx.battle.sides[ctx.foeSide].cond.tailwind : ctx.battle.field.trickRoom));
        if (hasRevealed(f, open)) return 1;
        return f.kn.moves.size < 4 && poolHas(f.real.speciesRec, open) ? 0.4 : 0;
    }
    /** Extra value when c changes the turn order before partner p moves, letting p act ahead of a foe it would otherwise follow. */
    function dynamicBonus(ctx, c, p) {
        if (!c.speedFx || !p || p.tag !== 'attack' || p.prio !== 0) return 0;
        const tr = !!ctx.battle.field.trickRoom; const beats = (a, b) => (tr ? a < b : a > b);
        const mine = speedOf(ctx, p.u.mon), me = speedOf(ctx, c.u.mon);
        const cPrio = c.rec ? prioOf(ctx, c.u.mon, c.rec) : 0;
        if (!(cPrio > 0 || (cPrio === 0 && beats(me, mine)))) return 0; // c must resolve before p
        let bonus = 0;
        p.hits.forEach((h) => {
            if (!h.p) return; const fs = speedOf(ctx, h.f.atk);
            const after = beats(mine * (c.speedFx.mine || 1), fs * (c.speedFx.foe && c.speedFx.slots.includes(h.f.slot) ? c.speedFx.foe : 1));
            if (!beats(mine, fs) && after) bonus = Math.max(bonus, h.p * (8 + 35 * Math.min(1, h.ko))); // a KO before it acts denies its move
        });
        return bonus;
    }

    function poolHas(sp, keys) { const set = sp._poolKeys || (sp._poolKeys = new Set((sp.Moves || []).map(norm))); return keys.some((k) => set.has(k)); }

    function calc(ctx, att, def, rec, solo) {
        const key = att.uid + '|' + def.uid + '|' + rec.name + '|' + (solo ? 1 : 0) + '|' + att.hp + '|' + def.hp + '|' + (def.slot == null ? 'b' : 'a') + '|' + (ctx.wx || '');
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        let out = null;
        try {
            const r = ctx.pb.bridge.damage(ctx.pb, att, def, rec, { crit: false, soloTarget: !!solo });
            if (r && r.rolls && r.rolls.length && Math.max(...r.rolls) > 0) {
                const rolls = r.rolls; const hp = Math.max(1, def.hp);
                const mean = rolls.reduce((a, b) => a + b, 0) / rolls.length;
                out = { mean: mean / hp, min: Math.min(...rolls) / hp, max: Math.max(...rolls) / hp, ko: rolls.filter((x) => x >= hp).length / rolls.length };
            }
        } catch (e) { out = null; }
        ctx.cache.set(key, out); return out;
    }
    /** Chance an unrevealed ability of this foe species makes the move useless (Levitate vs Ground, Flash Fire vs Fire...). */
    function abilityImmunity(f, type) {
        if (f.kn.ability) return IMMUNITY_ABILITIES[type] && IMMUNITY_ABILITIES[type].includes(norm(f.kn.ability)) ? 1 : 0;
        const list = (Array.isArray(f.real.speciesRec.Ability) ? f.real.speciesRec.Ability : [f.real.speciesRec.Ability]).filter(Boolean);
        const bad = IMMUNITY_ABILITIES[type]; if (!bad || !list.length) return 0;
        return list.filter((a) => bad.includes(norm(a))).length / list.length;
    }
    function pProtect(ctx, f) {
        const k = f.kn; const prot = (n) => { const r = ctx.data.move(n); return !!r && !!info(ctx, r).eff.protection; };
        if (k.lastMove && prot(k.lastMove)) return 0.04;
        if ([...k.moves].some(prot)) return 0.3;
        return poolHas(f.real.speciesRec, ['protect', 'detect', 'kingsshield', 'spikyshield', 'banefulbunker']) ? 0.18 : 0;
    }
    const hasRevealed = (f, keys) => [...f.kn.moves].some((m) => keys.includes(norm(m)));

    /** Best predicted attack of foe f against my Pokemon d: { frac, ko } (fractions of d's current HP). */
    function threat(ctx, f, d) {
        const key = 'thr|' + f.uid + '|' + d.uid + '|' + d.hp + '|' + (ctx.wx || ''); if (ctx.cache.has(key)) return ctx.cache.get(key);
        const recs = []; [...f.kn.moves].forEach((n) => { const r = ctx.data.move(n); if (r && isDamaging(r)) recs.push({ r, w: 1 }); });
        const sp = f.real.speciesRec; const cat = sp.Attack >= sp['Sp.Atk'] ? 'Physical' : 'Special';
        const other = cat === 'Physical' ? 'Special' : 'Physical'; const close = Math.min(sp.Attack, sp['Sp.Atk']) >= 0.85 * Math.max(sp.Attack, sp['Sp.Atk']);
        if (recs.length < 4) ctx.battle.typesOf(f.real).forEach((t) => {
            [cat].concat(close ? [other] : []).forEach((c) => { const g = genericAttack(ctx.data, t, c); if (g) recs.push({ r: g, w: 0.9 }); });
        });
        let best = { frac: 0, ko: 0 };
        recs.forEach(({ r, w }) => {
            const c = calc(ctx, f.atk, d, r, false); if (!c) return;
            const imm = 1 - abilityImmunity(f, ctx.pb.moveTypeOf(f.atk, r));
            const v = c.mean * accOf(ctx, r) * w * imm; if (v > best.frac) best = { frac: v, ko: c.ko * accOf(ctx, r) * w * imm };
        });
        ctx.cache.set(key, best); return best;
    }

    // ================================================================== slot analysis
    function analyseMine(ctx, mine) {
        const n = mine.length;
        mine.forEach((u) => {
            u.inc = 0; u.pKill = 0; u.thr = {};
            let live = 1, liveAll = 1;
            ctx.foes.forEach((f) => {
                const t = threat(ctx, f, u.mon); u.thr[f.uid] = t;
                const aim = n > 1 ? 0.5 : 0.85; u.inc += aim * t.frac;
                liveAll *= 1 - aim * Math.min(1, t.ko) * 0.9;
                if (outspeeds(ctx, speedOf(ctx, f.atk), speedOf(ctx, u.mon)) >= 0.5) live *= 1 - aim * Math.min(1, t.ko) * 0.9;
            });
            u.pKill = 1 - live; u.pKillAll = 1 - liveAll; // pKillAll: for negative-priority moves such as Trick Room
            u.pFake = ctx.foes.reduce((s, f) => s + (f.real.moveActions === 0 && (hasRevealed(f, ['fakeout']) || (!f.kn.moves.size && poolHas(f.real.speciesRec, ['fakeout']))) ? 0.35 : 0), 0);
        });
    }
    const surv = (u, rec) => (rec && priorityOf(rec) > 3 ? 1 : (1 - u.pKill) * (1 - Math.min(0.6, u.pFake)));

    function foeShare(ctx, mine) {
        const tot = ctx.foes.map((f) => mine.reduce((s, u) => s + u.thr[f.uid].frac, 0)); const sum = tot.reduce((a, b) => a + b, 0) || 1;
        ctx.foes.forEach((f, i) => { f.share = tot[i] / sum; f.threatTotal = tot[i]; });
    }

    /** How much a Pokemon is still worth: the damage it can do to the foes now on the field (0.5 .. 1.5). */
    function worth(ctx, mon) {
        let sum = 0;
        ctx.foes.forEach((f) => { let off = 0; mon.moves.forEach((mv) => { if (!isDamaging(mv.rec)) return; const c = calc(ctx, mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec)); }); sum += Math.min(1, off); });
        return 0.5 + sum / Math.max(1, ctx.foes.length) + 0.55 * archOf(ctx, mon).util; // a 0-damage Sableye / Sinistcha is still worth protecting
    }
    /** A foe that can remove many of my remaining Pokemon (or has boosted) is a cleaner and should be dealt with first. */
    function dangerOf(ctx) {
        const alive = ctx.battle.sides[ctx.me].team.filter((m) => !m.fainted && ctx.battle.sides[ctx.me].bring.includes(m));
        ctx.foes.forEach((f) => {
            const hit = alive.filter((m) => threat(ctx, f, m).frac >= 0.6).length / Math.max(1, alive.length);
            const boosts = ['atk', 'spa', 'spe'].reduce((x, k) => x + Math.max(0, f.real.boosts[k] || 0), 0);
            f.danger = 1 + DANGER * hit + 0.12 * Math.min(4, boosts) + 0.2 * speedSetterChance(ctx, f);
        });
    }

    // ================================================================== candidate generation
    function moveCandidates(ctx, mine, u) {
        const a = u.req, out = []; const b = ctx.battle; const mon = u.mon; const ally = mine.find((x) => x !== u);
        const allyReal = ally ? ally.mon : null;
        const push = (c) => { c.u = u; out.push(c); };
        const moves = a.moves.filter((m) => !m.disabledReason);
        if (!moves.length && a.struggle) { push({ kind: 'move', moveIndex: -1, target: null, self: -20, hits: [], tag: 'struggle' }); }
        moves.forEach((mq) => {
            const mv = mon.moves[mq.index]; const rec = mv.rec; const inf = info(ctx, rec); const key = inf.key;
            if (inf.hand.noop) { push({ kind: 'move', moveIndex: mq.index, target: mq.needsTarget ? mq.targets[0] || null : null, self: -30, hits: [], tag: 'noop' }); return; }
            if ((inf.hand.firstTurnOnly || (inf.eff.protection && inf.eff.protection.firstTurnOnly)) && mon.moveActions > 0) return; // would fail
            if (!inf.described && inf.isStatus) return; // engine would log "unimplemented" and fail
            const targets = mq.needsTarget ? mq.targets : [null];
            if (isDamaging(rec) && !inf.eff.fixedDamage || (inf.eff.fixedDamage && !inf.isStatus)) {
                damagingCandidates(ctx, mine, u, mq, rec, inf, targets, allyReal, push);
            } else statusCandidates(ctx, mine, u, mq, rec, inf, targets, allyReal, push);
        });
        return out;
    }

    function damagingCandidates(ctx, mine, u, mq, rec, inf, targets, allyReal, push) {
        const mon = u.mon; const spread = inf.spread; const type = ctx.pb.moveTypeOf(mon, rec); const acc = accOf(ctx, rec);
        const prio = prioOf(ctx, mon, rec); const live = ctx.foes;
        const mults = (() => { let m = 1; const d = rec.short_descripton || '';
            if (/recharge|cannot move on the next turn|can't move on the next turn/i.test(d)) m *= 0.55;
            if (inf.eff.charge) m *= (inf.eff.charge.skipWeather && ctx.pb.effectiveWeather() === inf.eff.charge.skipWeather ? 1 : 0.6); // Electro Shot / Solar Beam skip the charge turn in their weather
            if (/rampage|for two to three turns|2-3 turns/i.test(d)) m *= 0.85; return m; })();
        let selfPart = 0;
        if (inf.hand.selfDestruct) selfPart -= hpFrac(mon) < 0.35 ? 5 : hpFrac(mon) * 70;
        const sec = (f, c, acc2) => { // secondary effects, in score points
            let s = 0; const e = inf.eff;
            if (inf.key === 'fakeout' && FLAGS.support) s += 8 + 70 * Math.min(1, f.threatTotal || 0.4) + 22 * speedSetterChance(ctx, f); // the flinch denies the target's whole turn
            (e.statChanges || []).forEach((g) => { const ch = (g.chance == null ? 100 : g.chance) / 100;
                if (g.target === 'target' && g.stages < 0) s += debuffValue(ctx, mon, f, g) * ch;
                if (g.target === 'user') s += (g.stages < 0 ? 2.5 : 3) * g.stages * ch; });
            (e.status || []).forEach((g) => { if (g.target !== 'user') s += statusValue(ctx, f, g.status, rec) * ((g.chance == null ? 100 : g.chance) / 100) * 0.6; });
            if (typeof e.flinch === 'number' && actsBefore(ctx, mon, rec, f) >= 1) s += 12 * e.flinch / 100;
            if (e.drain && c) s += c.mean * 100 * frac(e.drain) * 0.5;
            if (e.recoil && e.recoil.of !== 'max_hp' && c) s -= c.mean * 100 * frac(e.recoil.fraction || [1, 4]) * 0.6;
            return s * acc2;
        };
        const hitOn = (f, solo) => {
            const c = calc(ctx, mon, f.def, rec, solo); const im = 1 - abilityImmunity(f, type);
            if (!c || im <= 0) return { f, mean: 0, min: 0, max: 0, ko: 0, p: 0, sec: 0 };
            const p = acc * surv(u, rec) * (1 - pProtect(ctx, f)) * im * mults * redirectMod(ctx, f, spread, mon, type, inf);
            return { f, mean: c.mean, min: c.min * im, max: c.max * im, ko: c.ko, p, sec: sec(f, c, p), before: FLAGS.targeting ? actsBefore(ctx, mon, rec, f) : 0 };
        };
        const finish = (hits, target, extra) => {
            const exp = hits.reduce((s, h) => s + h.mean * h.p, 0);
            let selfP = selfPart + hits.reduce((s, h) => s + h.sec, 0) + (extra || 0);
            if (FLAGS.support && inf.eff.forceSwitch && inf.eff.forceSwitch.target === 'user') selfP += Math.min(45, pivotValue(ctx, mine, u)) * 0.5; // U-turn / Flip Turn / Volt Switch: damage now, then a free switch
            if (!hits.length || hits.every((h) => h.p === 0)) selfP -= 25; // blocked / immune everywhere
            const drop = (inf.eff.statChanges || []).find((g) => g.target === 'target' && g.stat === 'spe' && g.stages < 0 && (g.chance == null || g.chance >= 100));
            const slots = hits.filter((h) => h.p > 0.5).map((h) => h.f.slot);
            push({ kind: 'move', moveIndex: mq.index, target, self: selfP, hits, tag: 'attack', exp, prio, rec, speedFx: drop && slots.length ? { foe: stageMult(-1), slots } : null });
        };
        if (spread || inf.target === 'allAdjacent') {
            const solo = live.length < 2;
            const hits = live.map((f) => hitOn(f, solo)); let ff = 0;
            if (inf.target === 'allAdjacent' && allyReal && !allyReal.fainted) { // friendly fire: hurting my own partner costs at least what the same damage on a foe would be worth
                const immune = !allyReal.abilitySuppressed && (IMMUNITY_ABILITIES[type] || []).includes(norm(allyReal.ability || ''));
                const c = immune ? null : calc(ctx, mon, allyReal, rec, false);
                if (c && (c.ko > 0 || c.mean >= 0.45)) return; // never knock out or gut my own partner with a spread move: pick something else
                if (c) {
                    const avgDanger = live.length ? live.reduce((s, f) => s + (f.danger || 1), 0) / live.length : 1;
                    ff = -2.5 * Math.max(1, worth(ctx, allyReal)) * Math.max(1, avgDanger) * (100 * Math.min(1, c.mean) + 60 * c.ko);
                }
            }
            finish(hits, null, ff); return;
        }
        if (!targets.length || !mq.needsTarget) { finish(live.map((f) => hitOn(f, true)), null); return; }
        targets.filter((t) => t.side === ctx.foeSide).forEach((t) => {
            const f = live.find((x) => x.slot === t.slot); if (!f) return;
            finish([hitOn(f, true)], { side: t.side, slot: t.slot });
        });
    }
    /** Chance that a foe's unrevealed (or revealed) ability is the given one: 1 / 0 once revealed, else the share of the species' abilities. */
    function abilityChance(f, keys) {
        if (f.kn.ability) return keys.includes(norm(f.kn.ability)) ? 1 : 0;
        const list = (Array.isArray(f.real.speciesRec.Ability) ? f.real.speciesRec.Ability : [f.real.speciesRec.Ability]).filter(Boolean);
        return list.length ? list.filter((a) => keys.includes(norm(a))).length / list.length : 0;
    }
    /**
     * Share of a single-target attack that still lands on foe f. Another foe that used Follow Me / Rage Powder recently, or whose
     * Lightning Rod / Storm Drain matches the move's type, pulls the attack onto itself (engine _redirect). Spread moves, Stalwart and
     * Propeller Tail users, and Grass-type users against Rage Powder are not redirected.
     */
    function redirectMod(ctx, f, spread, mon, type, inf) {
        if (spread) return 1;
        if (FLAGS.targeting && mon && (['stalwart', 'propellertail'].includes(norm(mon.ability || '')) || (inf && inf.hand && inf.hand.noRedirect))) return 1;
        const others = ctx.foes.filter((g) => g !== f);
        const grass = !!mon && ctx.battle.typesOf(mon).includes('Grass');
        const pull = others.find((g) => g.kn.lastTurn >= ctx.battle.turn - 2 && (hasRevealed(g, ['followme']) || (hasRevealed(g, ['ragepowder']) && !(FLAGS.targeting && grass))));
        let keep = pull ? 0.45 : 1;
        if (FLAGS.targeting && type && (type === 'Electric' || type === 'Water')) {
            const keys = type === 'Electric' ? ['lightningrod'] : ['stormdrain'];
            const rod = others.reduce((m, g) => Math.max(m, abilityChance(g, keys)), 0);
            keep *= 1 - rod;
        }
        return keep;
    }

    function debuffValue(ctx, user, f, g) {
        const sp = f.real.speciesRec; const st = Math.abs(g.stages);
        if (g.stat === 'atk') return (sp.Attack >= sp['Sp.Atk'] ? 13 : 3) * st;
        if (g.stat === 'spa') return (sp['Sp.Atk'] > sp.Attack ? 13 : 3) * st;
        if (g.stat === 'spe') { // worth what it does to the turn order; under Trick Room it helps THEM
            const cur = f.real.boosts.spe || 0; const flips = orderFlips(ctx, f, stageMult(Math.max(-6, cur - st)) / stageMult(cur));
            return flips ? 14 * flips : ctx.battle.field.trickRoom ? -3 : 3 * st;
        }
        if (g.stat === 'def' || g.stat === 'spd') return 5 * st;
        return 3 * st;
    }
    function statusValue(ctx, f, status, rec) {
        const m = f.def; if (m.status) return 0; const t = m.types; const F = ctx.battle.field;
        const grounded = !t.includes('Flying');
        if (F.terrain === 'misty' && grounded) return 0; if (F.terrain === 'electric' && grounded && status === 'slp') return 0;
        const sp = f.real.speciesRec; const phys = sp.Attack >= sp['Sp.Atk'];
        if (status === 'slp') return 55; if (status === 'par') { if (t.includes('Electric') || (norm(rec.name) === 'thunderwave' && t.includes('Ground'))) return 0; return Math.max(4, 26 + 12 * orderFlips(ctx, f, 0.5)); }
        if (status === 'brn') { const ab = norm(f.kn.ability || ''); if (t.includes('Fire') || ['guts', 'magicguard', 'waterveil', 'waterbubble', 'flareboost'].includes(ab)) return 0; return phys ? 24 + 34 * Math.min(1, f.threatTotal == null ? 0.5 : f.threatTotal) : 9; } if (status === 'psn' || status === 'tox') return t.includes('Poison') || t.includes('Steel') ? 0 : 18;
        if (status === 'confusion') return 12; return 6;
    }

    function statusCandidates(ctx, mine, u, mq, rec, inf, targets, allyReal, push) {
        const mon = u.mon; const key = inf.key; const e = inf.eff; const h = inf.hand; const b = ctx.battle; const F = b.field;
        const base = { kind: 'move', moveIndex: mq.index, hits: [], rec };
        const add = (target, self, tag, extra) => push(Object.assign({}, base, { target, self, tag }, extra || {}));
        const s = surv(u, rec); const myCond = b.sides[ctx.me].cond;
        const firstTurn = mon.moveActions === 0;
        // ---- protection
        if (e.protection && e.protection.scope !== 'team' && e.protection.class !== 'survive') {
            if (mon.protectCount > 0) return; // never twice in a row
            const pAtk = ctx.foes.map((f) => (f.kn.lastMove && info(ctx, ctx.data.move(f.kn.lastMove) || rec).eff.protection ? 0.95 : 0.78));
            const risk = ctx.foes.reduce((sum, f, i) => sum + pAtk[i] * (u.thr[f.uid] ? u.thr[f.uid].frac : 0) * (ctx.foes.length > 1 && mine.length > 1 ? 0.5 : 0.85), 0);
            let v = 3 + 42 * Math.min(1, risk) * (0.8 + 0.4 * (1 - hpFrac(mon))) + 30 * u.pKill + (u.pFake > 0 ? 25 * u.pFake : 0); // protecting only delays damage, so it is worth well under the damage it avoids
            const foeTW = ctx.battle.sides[1 - ctx.me].cond.tailwind || 0; // stalling is worth most as their speed control runs out
            if (F.trickRoom && speedEdge(ctx, true) < speedEdge(ctx, false)) v += F.trickRoom <= 2 ? 20 : 10;
            if (foeTW) v += foeTW <= 2 ? 16 : 8;
            if (firstTurn && ctx.foes.some((f) => f.real.moveActions === 0 && hasRevealed(f, ['fakeout']))) v += 15;
            if (ctx.battle.sides[ctx.me].team.some((m) => m !== mon && !m.fainted)) v += 0.6 * KEEP * u.pKill * worth(ctx, mon);
            add(null, v, 'protect'); return;
        }
        if (e.protection) { add(null, 3, 'noop'); return; }
        // ---- Fake Out
        // (damaging; handled in damagingCandidates, special value added there via flinch)
        // ---- speed control
        if (key === 'tailwind') {
            if (myCond.tailwind) return; const v = tailwindValue(ctx);
            add(null, v * (1 - u.pKill * 0.7) + (b.turn <= 2 && v > 0 ? 6 : 0), 'speed', { speedFx: { mine: 2 } }); return;
        }
        if (key === 'trickroom') {
            add(null, Math.max(-20, trickRoomValue(ctx)) * (1 - u.pKillAll * 0.8) - (u.pFake > 0 ? 10 : 0), 'speed'); return;
        }
        // ---- doubles support
        if (key === 'helpinghand') { if (allyReal) add({ side: ctx.me, slot: allyReal.slot }, 0, 'hh'); return; }
        if (h.volatile === 'followMe' || h.volatile === 'ragePowder') {
            if (!allyReal) return;
            let v = 10 + 4 * Math.min(1, ctx.foes.reduce((x, f) => x + f.threatTotal, 0));
            v -= 40 * Math.max(0, u.inc - 0.45); add(null, v * (1 - u.pKill * 0.5), 'redirect'); return;
        }
        // ablated support model: disruption, screens, healing and pivots are scored as a plain do-nothing move
        if (!FLAGS.support && ((h.side && ['reflect', 'lightScreen', 'auroraVeil'].includes(h.side)) || h.volatile === 'taunt' || h.volatile === 'encore' || key === 'quash' || key === 'healpulse'
            || (e.heal && (e.heal.target === 'user' || e.heal.target === 'replacement' || e.heal.target === 'user_and_allies') && !e.status) || (e.forceSwitch && e.forceSwitch.target === 'user')
            || (e.status || []).some((g) => g.status === 'brn' && g.target !== 'user'))) { add(null, 2, 'misc'); return; }
        // ---- screens, weather, terrain, hazards
        if (h.side && ['reflect', 'lightScreen', 'auroraVeil'].includes(h.side)) {
            if (myCond[h.side]) return; if (h.requires && !['snow', 'hail'].includes(F.weather)) return;
            const phys = ctx.foes.reduce((x, f) => x + (f.real.speciesRec.Attack >= f.real.speciesRec['Sp.Atk'] ? 1 : 0), 0); const nf = ctx.foes.length || 1;
            const share = h.side === 'reflect' ? phys / nf : h.side === 'lightScreen' ? 1 - phys / nf : 1;
            add(null, ((8 + 26 * share) * (1 + 0.5 * Math.min(1, mine.reduce((x, w) => x + w.inc, 0))) + (isPrank(mon, rec) ? 4 : 0)) * (1 - u.pKill * 0.6), 'screen'); return;
        }
        if (h.weather || h.terrain) {
            const cur = h.weather ? F.weather : F.terrain; const want = h.weather || h.terrain; if (cur === want) return;
            let v = 7; const types = mine.map((x) => x.mon.moves.filter((m) => isDamaging(m.rec)).map((m) => m.rec.type));
            const boost = { sun: 'Fire', rain: 'Water', electric: 'Electric', grassy: 'Grass', psychic: 'Psychic' }[want];
            if (boost) mine.forEach((x, i) => { if (types[i].includes(boost)) v += 8; }); if (want === 'sand' || want === 'snow') v += 3;
            if (h.weather) v = 4 + Math.max(0, weatherGain(ctx, want)) + (isPrank(mon, rec) ? 2 : 0); // dependents (Swift Swim, Electro Shot, 100% Hurricane, the Water boost) are what make the weather worth a turn
            add(null, v * (1 - u.pKill * 0.6), 'field'); return;
        }
        if (h.hazard) { const have = h.hazard === 'spikes' ? myCond.spikes : 0; const fc = b.sides[1 - ctx.me].cond; if ((h.hazard !== 'spikes' && fc[h.hazard]) || (h.hazard === 'spikes' && (fc.spikes || 0) >= 3)) return; add(null, 5 + 5 * ctx.reserve, 'hazard'); return; }
        // ---- self buffs
        const sc = (e.statChanges || []).filter((g) => g.timing !== 'on_charge');
        if (sc.length && sc.every((g) => g.target === 'user')) {
            let v = 0; const bestPhys = bestPower(mon, 'Physical'), bestSpec = bestPower(mon, 'Special');
            sc.forEach((g) => {
                const cur = mon.boosts[g.stat] || 0; const room = g.stages > 0 ? (cur >= 4 ? 0 : cur >= 2 ? 0.5 : 1) : 1;
                if (g.stat === 'atk') v += g.stages * (bestPhys > 0 ? 18 : 1) * room; else if (g.stat === 'spa') v += g.stages * (bestSpec > 0 ? 18 : 1) * room;
                else if (g.stat === 'spe') v += g.stages * (F.trickRoom ? -4 : speedFlips(ctx, [u], 1) > 0 ? 17 : 6) * room;
                else if (g.stat === 'def' || g.stat === 'spd') v += g.stages * 8 * room; else v += g.stages * 3;
            });
            v *= s * (hpFrac(mon) >= 0.5 ? 1 : 0.6) * (u.inc >= 0.7 ? 0.4 : 1); add(null, v, 'setup'); return;
        }
        // ---- healing
        if (e.heal && (e.heal.target === 'user' || e.heal.target === 'replacement' || e.heal.target === 'user_and_allies') && !e.status) {
            const miss = 1 - hpFrac(mon); const f = frac(e.heal.fraction) || 0.5; const gain = Math.min(f, miss);
            const al = e.heal.target === 'user_and_allies' && allyReal ? Math.min(f, 1 - hpFrac(allyReal)) : 0; // Life Dew also heals the partner
            const own = gain * 100 * (u.inc > hpFrac(mon) + gain ? 0.5 : 1) * (miss > 0.12 ? 1 : 0), part = al > 0.1 ? al * 100 * worth(ctx, allyReal) * 0.9 : 0;
            add(null, own + part, 'heal'); return;
        }
        if (key === 'healpulse' && allyReal) { const m2 = 1 - hpFrac(allyReal); add({ side: ctx.me, slot: allyReal.slot }, m2 > 0.15 ? Math.min(0.5, m2) * 100 * worth(ctx, allyReal) * 0.9 : -5, 'heal'); return; }
        // ---- opponent-targeting status
        const foeTargets = targets.filter((t) => t && t.side === ctx.foeSide);
        const pr = isPrank(mon, rec); const open = (f) => (pr && f.def.types.includes('Dark') ? 0 : 1); // Prankster moves fail against Dark types
        const eachFoe = (fn) => (inf.spread || inf.target === 'allAdjacentFoes') ? add(null, ctx.foes.reduce((x, f) => x + fn(f) * open(f), 0) * accOf(ctx, rec) * s, 'status') : foeTargets.forEach((t) => { const f = ctx.foes.find((x) => x.slot === t.slot); if (f) add({ side: t.side, slot: t.slot }, fn(f) * open(f) * accOf(ctx, rec) * s * (1 - pProtect(ctx, f)), 'status'); });
        const piv = e.forceSwitch && e.forceSwitch.target === 'user' ? Math.min(45, pivotValue(ctx, mine, u)) * 0.5 : 0; // Parting Shot: weaken the target, then leave
        const inflicts = (e.status || []).filter((g) => g.target !== 'user'); const debuffs = sc.filter((g) => g.target === 'target' && g.stages < 0);
        if (inflicts.length || debuffs.length) {
            eachFoe((f) => inflicts.reduce((x, g) => x + statusValue(ctx, f, g.status, rec), 0) + debuffs.reduce((x, g) => x + debuffValue(ctx, mon, f, g), 0) + piv); return;
        }
        if (h.volatile === 'taunt') { eachFoe((f) => (hasRevealed(f, ['tailwind', 'trickroom', 'followme', 'ragepowder', 'fakeout', 'reflect', 'lightscreen', 'protect', 'detect', 'wideguard']) || poolHas(f.real.speciesRec, ['tailwind', 'trickroom']) ? 24 + 8 * (f.threatTotal > 0.5 ? 1 : 0) : 5) * (actsBefore(ctx, mon, rec, f) >= 1 ? 1 : 0.6)); return; }
        if (h.volatile === 'encore') { eachFoe((f) => { const l = f.kn.lastMove && ctx.data.move(f.kn.lastMove); if (!l) return 0; const k = norm(l.name); // locking a foe into Fake Out / Protect / a setup or support move wastes its turns
            if (k === 'fakeout' || k === 'firstimpression') return 60; if (info(ctx, l).eff.protection) return 36; return l.damage_class === 'Status' ? 30 : 3; }); return; }
        if (key === 'quash') { // the target moves last this turn: worth most when it outspeeds my partner, who then gets to act first
            eachFoe((f) => { if (!allyReal) return 4; const faster = outspeeds(ctx, speedOf(ctx, f.atk), speedOf(ctx, allyReal)) >= 0.5 ? 1 : 0; let off = 0;
                allyReal.moves.forEach((mv) => { if (!isDamaging(mv.rec)) return; const c = calc(ctx, allyReal, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec)); });
                return (6 + faster * 34 * Math.min(1, 0.5 + off) * Math.min(1, (f.threatTotal || 0.3) + 0.3)) * (actsBefore(ctx, mon, rec, f) >= 1 ? 1 : 0.3); }); return; }
        if (h.volatile === 'leechSeed') { eachFoe((f) => (f.def.types.includes('Grass') ? 0 : 16)); return; }
        if (h.volatile === 'yawn') { eachFoe((f) => (f.def.status ? 0 : 14)); return; }
        if (key === 'haze') { const th = ctx.foes.reduce((x, f) => x + Object.values(f.real.boosts).reduce((p, q) => p + Math.max(0, q), 0), 0); add(null, th >= 3 ? 14 * th : 0, 'misc'); return; }
        if (e.forceSwitch) { add(targets[0] || null, 6, 'misc'); return; }
        add(targets.length && targets[0] && targets[0].side === ctx.foeSide ? targets[0] : null, 2, 'misc');
    }
    const bestPower = (mon, cat) => Math.max(0, ...mon.moves.filter((m) => m.rec.damage_class === cat && isDamaging(m.rec)).map((m) => m.rec.power || 0));
    /** How many (my mon, foe) pairs flip from "foe first" to "me first" if my speed doubles (Tailwind) - weighted by my mons counted. */
    function speedFlips(ctx, group, mult) {
        let n = 0;
        group.forEach((u) => ctx.foes.forEach((f) => { const a = speedOf(ctx, u.mon), b = speedOf(ctx, f.atk); if (!(a > b) && a * 2 > b) n++; }));
        return n / Math.max(1, ctx.foes.length) * (mult === 2 ? Math.min(2, group.length) / Math.max(1, group.length) : 1) * 1.0;
    }

    // ================================================================== switching
    function matchup(ctx, mon, threatFn) {
        let sc = 0;
        ctx.foes.forEach((f) => {
            let off = 0;
            mon.moves.forEach((mv) => { if (!isDamaging(mv.rec)) return; const c = calc(ctx, mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec) * (1 - abilityImmunity(f, mv.rec.type))); });
            const t = threatFn ? threatFn(f) : threat(ctx, f, mon).frac;
            const first = outspeeds(ctx, speedOf(ctx, mon), speedOf(ctx, f.atk));
            sc += Math.min(1.2, off) - 0.9 * Math.min(1.2, t) + (first - 0.5) * 0.3;
        });
        return sc + 0.3 * archOf(ctx, mon).util; // disruption / support is a reason to be on the field even with no damage
    }
    function hazardFrac(ctx, mon) {
        const c = ctx.battle.sides[ctx.me].cond; let h = 0;
        if (c.stealthRock) h += eff(ctx, 'Rock', mon.types) / 8;
        if (c.spikes && !mon.types.includes('Flying') && ctx.battle.abilityKey(mon) !== 'levitate') h += [0, 1 / 8, 1 / 6, 1 / 4][Math.min(3, c.spikes)];
        return h;
    }
    function switchCandidates(ctx, mine, u, req, cands, force) {
        const a = u.req; if (!a.canSwitch) return;
        const stay = cands.reduce((m, c) => Math.max(m, c.self + c.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0)), 0);
        const myMatch = matchup(ctx, u.mon);
        const trouble = u.pKill >= 0.45 || u.inc >= 0.65 || myMatch < -0.5 || u.mon.status === 'slp' || u.mon.status === 'frz' || (u.mon.boosts.atk <= -2 && bestPower(u.mon, 'Physical') > bestPower(u.mon, 'Special')) || (u.mon.boosts.spa <= -2 && bestPower(u.mon, 'Special') > bestPower(u.mon, 'Physical')) || (stay < 18 && myMatch < 0);
        const wxBest = Math.max(0, ...req.bench.filter((b) => b.hp / b.maxHp >= 0.3).map((bq) => setterGain(ctx, ctx.battle.sides[ctx.me].team[bq.teamIdx], u.mon)));
        if (!trouble && !force && wxBest < 22) return; // bringing the weather setter back is reason enough to consider a switch
        const posBoost = Object.values(u.mon.boosts).reduce((s, v) => s + Math.max(0, v), 0);
        req.bench.filter((b) => b.hp / b.maxHp >= 0.3).forEach((bq) => {
            const bm = ctx.battle.sides[ctx.me].team[bq.teamIdx];
            const hz = hazardFrac(ctx, bm); const bInc = ctx.foes.reduce((s, f) => s + (mine.length > 1 ? 0.5 : 0.85) * threat(ctx, f, bm).frac, 0);
            const absorb = Math.max(0, u.inc - bInc) * 80;
            let v = absorb + 32 * (matchup(ctx, bm) - myMatch) + 30 * u.pKill - 100 * hz - 30 - 0.3 * stay - 12 * posBoost - (u.mon.activeTurns <= 0 ? 14 : 0);
            if (u.mon.moveActions === 0 && u.mon.activeTurns <= 0) v -= 6;
            v += KEEP * u.pKill * worth(ctx, u.mon); // saving a threatened Pokemon for later
            v += setterGain(ctx, bm, u.mon); // Pelipper / Torkoal / ... back in to (re)start the weather my teammates need
            v -= 35 * Math.max(0, Math.min(1, bInc * (mine.length > 1 ? 2 : 1.2)) - 0.7 * hpFrac(bm)); // do not pivot into something that just dies
            cands.push({ kind: 'switch', teamIdx: bq.teamIdx, u, self: v, hits: [], tag: 'switch' });
        });
    }

    // ================================================================== joint choice
    function pairScore(ctx, cs) {
        let total = 0; const real = cs.filter(Boolean);
        const hh = real.filter((c) => c.tag === 'hh');
        real.forEach((c) => { total += c.self; });
        // Helping Hand / redirection depend on what the partner does
        real.forEach((c) => {
            total += dynamicBonus(ctx, c, real.find((x) => x !== c));
            const p = real.find((x) => x !== c); const attack = p && p.tag === 'attack' ? p.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0) : 0;
            if (c.tag === 'hh') total += p && p.tag === 'attack' ? 0.5 * attack - 4 : -25;
            if (c.tag === 'redirect' && p) total += p.tag === 'attack' ? 0.2 * attack + 8 : p.tag === 'setup' || p.tag === 'speed' ? 18 : 0;
            if (c.tag === 'attack' && c.rec && norm(c.rec.name) === 'fakeout' && p && (p.tag === 'setup' || p.tag === 'speed')) total += 14;
        });
        if (real.length === 2) {
            const [x, y] = real;
            if (x.tag === 'protect' && y.tag === 'protect') total -= 55;
            if (x.tag === 'switch' && y.tag === 'switch') total -= 18;
            if (x.tag === 'speed' && y.tag === 'speed') total -= 45;
            if (x.kind === 'switch' && y.kind === 'switch' && x.teamIdx === y.teamIdx) return -1e9;
        }
        // damage on each foe, with diminishing returns once it is dead and a bonus for jointly securing the KO
        ctx.foes.forEach((f) => {
            const hs = []; real.forEach((c) => c.hits.forEach((h) => { if (h.f === f && h.p > 0) hs.push(h); }));
            if (!hs.length) return;
            const sumMean = hs.reduce((s, h) => s + h.mean * h.p, 0), sumMin = hs.reduce((s, h) => s + h.min, 0), sumMax = hs.reduce((s, h) => s + h.max, 0);
            let pKo = 1 - hs.reduce((s, h) => s * (1 - Math.min(1, h.ko) * h.p), 1);
            if (hs.length > 1 && sumMax > sumMin) { const joint = Math.max(0, Math.min(1, (sumMax - 1) / (sumMax - sumMin))) * hs.reduce((s, h) => s * Math.min(1, h.p + 0.15), 1); pKo = Math.max(pKo, joint); }
            const share = f.share == null ? 0.5 : f.share;
            total += (0.8 + 0.4 * share) * (f.danger || 1) * (100 * Math.min(1, sumMean) + 45 * pKo * (1 + share));
            if (FLAGS.targeting) { // a KO that lands before the foe moves also removes its attack this turn: worth more the more it threatens me
                const pKoFirst = 1 - hs.reduce((x, h) => x * (1 - Math.min(1, h.ko) * h.p * (h.before || 0)), 1);
                total += 38 * Math.min(1, f.threatTotal == null ? 0.4 : f.threatTotal) * (f.danger || 1) * pKoFirst;
            }
        });
        return total;
    }

    function chooseMove(ctx, req) {
        const mine = req.active.map((a, i) => (a ? { req: a, slot: i, mon: ctx.battle.sides[ctx.me].active[i] } : null)).filter(Boolean);
        ctx.megaSpe = new Map(); ctx.trMode = trMode(ctx.battle.sides[ctx.me].team);
        mine.forEach((u) => { // Mega Evolution changes Speed before anyone moves
            const f = u.req.canMega && u.req.megaForme && ctx.data.species(u.req.megaForme);
            if (f) ctx.megaSpe.set(u.mon, (+f.Speed + 36) / (+u.mon.speciesRec.Speed + 36));
        });
        analyseMine(ctx, mine); foeShare(ctx, mine); dangerOf(ctx);
        const slotsOut = [null, null]; const perSlot = [];
        mine.forEach((u) => {
            if (u.req.forced) { u.cands = [{ kind: 'forced', u, self: 0, hits: [], tag: 'forced' }]; return; }
            const cands = moveCandidates(ctx, mine, u);
            if (!cands.length && u.req.canSwitch) switchCandidates(ctx, mine, u, req, cands, true); // every move would fail (e.g. only Protect left after using it): leaving is the only useful play
            if (!cands.length) cands.push(u.req.struggle ? { kind: 'move', moveIndex: -1, target: null, self: -20, hits: [], tag: 'struggle', u } : { kind: 'move', moveIndex: (u.req.moves.find((m) => !m.disabledReason) || { index: 0 }).index, target: null, self: -50, hits: [], tag: 'noop', u });
            switchCandidates(ctx, mine, u, req, cands);
            const clean = cands.filter(Boolean);
            const solo = (c) => c.self + c.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0);
            clean.sort((p, q) => solo(q) - solo(p));
            const keep = clean.filter((c) => c.kind !== 'switch').slice(0, 9).concat(clean.filter((c) => c.kind === 'switch').slice(0, 2));
            // helpers (Helping Hand etc.) are cheap to keep and only valued jointly
            clean.filter((c) => (c.tag === 'hh' || c.tag === 'redirect' || c.tag === 'protect') && !keep.includes(c)).forEach((c) => keep.push(c));
            u.cands = keep;
        });
        let best = [], bestV = -Infinity;
        const A = mine[0] ? mine[0].cands : [null], B = mine[1] ? mine[1].cands : [null];
        (mine.length === 1 ? [[null]] : [[null]]).length; // (kept for clarity)
        const lists = mine.map((u) => u.cands);
        const combos = [];
        if (mine.length === 1) lists[0].forEach((c) => combos.push([c])); else lists[0].forEach((c0) => lists[1].forEach((c1) => combos.push([c0, c1])));
        combos.forEach((cs) => { const v = pairScore(ctx, cs); if (ctx.collect) ctx.collect.push({ v, cs: cs.map((c) => ({ slot: c.u.slot, kind: c.kind, moveIndex: c.moveIndex, teamIdx: c.teamIdx, target: c.target || null })) }); if (v > bestV + 2.5) { bestV = v; best = [cs]; } else if (v > bestV - 2.5) { if (v > bestV) bestV = v; best.push(cs); } });
        const pick = best.filter((cs) => pairScore(ctx, cs) >= bestV - 2.5);
        const chosen = pick[pick.length > 1 ? ctx.rand(pick.length) : 0];
        // Mega / Tera
        const decisions = [null, null]; let megaDone = false, teraDone = false;
        const order = mine.map((u, k) => ({ u, c: chosen[k] })).sort((p, q) => (q.u.req.canMega ? bestBst(ctx, q.u) : 0) - (p.u.req.canMega ? bestBst(ctx, p.u) : 0));
        order.forEach(({ u, c }) => {
            let d;
            if (c.kind === 'forced') d = { kind: 'forced' };
            else if (c.kind === 'switch') d = { kind: 'switch', teamIdx: c.teamIdx };
            else {
                d = { kind: 'move', moveIndex: c.moveIndex, target: c.target || null, mega: false, tera: false };
                if (u.req.canMega && !megaDone) { d.mega = true; megaDone = true; }
                else if (u.req.canTera && !teraDone && !d.mega && wantTera(ctx, u, c)) { d.tera = true; teraDone = true; }
            }
            decisions[u.slot] = d;
        });
        return decisions;
    }
    const bestBst = (ctx, u) => { const f = u.req.megaForme && ctx.data.species(u.req.megaForme); return f ? ['HP', 'Attack', 'Defense', 'Sp.Atk', 'Sp.Def', 'Speed'].reduce((s, k) => s + (+f[k] || 0), 0) : 0; };
    function wantTera(ctx, u, c) {
        const mon = u.mon; const tt = mon.teraType; if (!tt || !c.rec) return false;
        if (c.tag === 'attack' && c.rec.type === tt && (c.exp || 0) >= 0.3) return true;
        if (u.inc >= 0.9 && ctx.foes.some((f) => { const t = threat(ctx, f, mon); return t.frac >= 0.6 && eff(ctx, ctx.pb.moveTypeOf(f.atk, genericAttack(ctx.data, ctx.battle.typesOf(f.real)[0], 'Physical') || c.rec), [tt]) < 1; })) return true;
        return false;
    }

    // ================================================================== forced switch-in
    function chooseSwitch(ctx, req) {
        const out = req.slots.map(() => null); const used = new Set();
        const pool = req.bench.slice();
        for (let k = 0; k < req.count; k++) {
            let best = null, bv = -Infinity;
            pool.forEach((bq) => {
                if (used.has(bq.teamIdx)) return; const bm = ctx.battle.sides[ctx.me].team[bq.teamIdx];
                const v = ctx.foes.length ? matchup(ctx, bm) * 40 : 0;
                const val = v + 25 * (bq.hp / bq.maxHp) - 100 * hazardFrac(ctx, bm) - (bm.status ? 8 : 0) + setterGain(ctx, bm, null) + 0.001 * (100 - bq.teamIdx);
                if (val > bv) { bv = val; best = bq; }
            });
            used.add(best.teamIdx); out[k] = best.teamIdx;
        }
        return out;
    }

    // ================================================================== team preview
    function chooseSubset(arr, k) { const res = []; (function rec(i, cur) { if (cur.length === k) { res.push(cur.slice()); return; } if (i >= arr.length) return; cur.push(arr[i]); rec(i + 1, cur); cur.pop(); rec(i + 1, cur); })(0, []); return res; }
    function analyseOwn(ctx, mon) {
        const keys = new Set(mon.moves.map((m) => norm(m.name))); const dmg = mon.moves.filter((m) => isDamaging(m.rec));
        const types = new Set(); ALL_TYPES.forEach((t) => { if (dmg.some((m) => eff(ctx, m.rec.type, [t]) >= 2)) types.add(t); });
        const effs = mon.moves.map((m) => info(ctx, m.rec).eff);
        const ab = norm(mon.ability); const st = mon.stats;
        const o = { mon, off: Math.max(st.atk, st.spa), spe: st.spe, bulk: Math.sqrt(mon.maxHp * (st.def + st.spd) / 2), cover: types,
            has: (k) => keys.has(k), fakeout: keys.has('fakeout'), tailwind: keys.has('tailwind'), tr: keys.has('trickroom'), redirect: keys.has('followme') || keys.has('ragepowder'), hh: keys.has('helpingphand') || keys.has('helpinghand'),
            speedDrop: effs.some((e) => (e.statChanges || []).some((g) => g.target === 'target' && g.stat === 'spe' && g.stages < 0)) || keys.has('thunderwave'),
            setup: effs.some((e) => (e.statChanges || []).some((g) => g.target === 'user' && g.stages > 0 && (g.stat === 'atk' || g.stat === 'spa'))), protect: effs.some((e) => e.protection && e.protection.scope !== 'team'),
            intimidate: ab === 'intimidate', weather: WEATHER_SETTERS.has(ab), screens: keys.has('reflect') || keys.has('lightscreen') || keys.has('auroraveil'),
            arch: archOf(ctx, mon), react: dropReactionOf(ctx.data, mon.ability), phys: offenseSplit(mon),
            mega: !!ctx.data.megaFormeFor(mon.baseRec.Name, mon.item), prio: dmg.some((m) => (m.rec.priority || 0) > 0 && norm(m.name) !== 'fakeout') };
        o.base = 0.45 * o.off + 0.25 * o.bulk + 0.2 * o.spe;
        o.role = (o.fakeout ? 14 : 0) + (o.tailwind ? 12 : 0) + (o.tr ? 8 : 0) + (o.redirect ? 11 : 0) + (o.hh ? 4 : 0) + (o.speedDrop ? 7 : 0) + (o.intimidate ? 9 : 0) + (o.mega ? 8 : 0) + (o.setup ? 4 : 0) + (o.screens ? 5 : 0) + (o.weather ? 6 : 0) + 24 * o.arch.utilExtra + (o.protect ? 4 : 0) + (o.prio ? 3 : 0);
        return o;
    }
    function teamScore(ctx, set) {
        let s = set.reduce((x, o) => x + o.base + o.role, 0);
        const cov = new Set(); set.forEach((o) => o.cover.forEach((t) => cov.add(t))); s += cov.size * 2.2;
        ALL_TYPES.forEach((t) => {
            let weak = 0, res = 0; set.forEach((o) => { const m = eff(ctx, t, o.mon.types); if (m >= 2) weak += m >= 4 ? 1.5 : 1; else if (m < 1) res++; });
            if (weak >= 3) s -= 18 * (weak - 2); else if (weak >= 2 && res === 0) s -= 5; if (res >= 2) s += 2;
        });
        const trs = set.filter((o) => o.tr).length; const slow = set.filter((o) => o.spe <= 85 && o.off >= 100).length;
        if (ctx.trMode === 'hard') { // bring a setter and the Pokemon that want it; Speed is not a virtue here
            s += trs ? 8 + 8 * slow : -30;
            s += set.reduce((x, o) => x + (o.spe <= TR_SLOW ? 0.2 * Math.max(0, 140 - 2 * o.spe) : 0), 0);
        } else {
            if (trs) s += 6 * Math.min(2, slow); else s -= 2 * Math.max(0, slow - 2);
            if (trs > 1) s -= 8 * (trs - 1);
        } if (set.filter((o) => o.fakeout).length > 1) s -= 6; if (set.filter((o) => o.mega).length > 1) s -= 4;
        if (set.filter((o) => o.off >= 110).length < 2) s -= 10;
        return s;
    }
    function leadScore(ctx, set) {
        let s = set.reduce((x, o) => x + 0.5 * o.base + 0.5 * o.role, 0); const [p, q] = set;
        const attacker = (o) => o.off >= 105;
        if (p && q) {
            [[p, q], [q, p]].forEach(([x, y]) => {
                if (x.fakeout && attacker(y)) s += 14; if ((x.tailwind || x.tr) && attacker(y)) s += 10; if (x.redirect && (attacker(y) || y.setup)) s += 10; if (x.hh && attacker(y)) s += 4;
            });
            if ((p.tailwind || p.tr) && (q.tailwind || q.tr)) s -= 10; if (p.intimidate || q.intimidate) s += 5;
            if (ctx.trMode === 'hard' && (p.tr || q.tr)) s += 16 + (p.fakeout || q.fakeout || p.redirect || q.redirect ? 12 : 0);
            if (p.tr && q.tr) s -= 12; if (p.mega && !p.fakeout && !p.tailwind && q.mega) s -= 3;
        }
        return s;
    }
    /** How each of my Pokemon fares against each previewed species (optionally with weather w up). Only species are read from the opponent. */
    function matchTable(ctx, own, w) {
        const foes = ctx.battle.sides[ctx.foeSide].team.map((m) => {
            const f = { real: m, uid: m.uid, kn: foeInfo(ctx.K, m.uid) }; f.def = standIn(ctx, f, 'def'); f.atk = standIn(ctx, f, 'atk');
            if (w) { const list = (Array.isArray(m.speciesRec.Ability) ? m.speciesRec.Ability : [m.speciesRec.Ability]).filter(Boolean); const sw = list.find((a) => SWIM[norm(a)] === w); if (sw && list.length <= 2) f.atk.ability = sw; } // a Swift Swim species is twice as fast in rain
            return f;
        });
        const mySpe = (o) => speedOf(ctx, o.mon) * (w && o.arch.swim === w && SWIM[norm(o.mon.ability)] !== w ? 2 : 1); // Mega Swampert's Swift Swim counts before it has Mega Evolved
        const t = own.map((o) => foes.map((f) => {
            let off = 0;
            o.mon.moves.forEach((mv) => { if (!isDamaging(mv.rec)) return; const c = calc(ctx, o.mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec) * (1 - abilityImmunity(f, mv.rec.type))); });
            const first = outspeeds(ctx, mySpe(o), speedOf(ctx, f.atk));
            return Math.min(1, off) - 0.85 * Math.min(1, threat(ctx, f, o.mon).frac) + 0.3 * (first - 0.5);
        }));
        t.foes = foes; return t;
    }
    function choosePreview(ctx, req) {
        const team = ctx.battle.sides[ctx.me].team; ctx.trMode = trMode(team); const all = team.map((m) => analyseOwn(ctx, m));
        const k = Math.min(req.bring, all.length); const L = Math.min(req.leads, k);
        const table = matchTable(ctx, all); const idx = new Map(all.map((o, i) => [o, i])); const nf = table[0].length;
        // ---- what the opponent can show: public species data -> likely brings and openings (counter-lead model)
        const infos = table.foes.map((f) => {
            const st = f.atk.stats, prof = speciesProfile(f.real.speciesRec, ctx.data), off = Math.max(st.atk, st.spa), bulk = Math.sqrt(f.def.maxHp * (f.def.stats.def + f.def.stats.spd) / 2);
            return { score: 0.45 * off + 0.25 * bulk + 0.2 * st.spe + prof.role, prof, off, spe: speedOf(ctx, f.atk), fo: prof.fo, tw: prof.tw || prof.tr, redirect: prof.redirect };
        });
        if (ctx.opts && ctx.opts.infos) ctx.opts.infos(infos, table.foes); // optional (Hybrid AI): fill the usage priors pop / lead / aff on the foe infos
        const model = foePlans(infos, Math.min(req.bring, nf), L), pB = model.bring, pSum = pB.reduce((a, b) => a + b, 0) || 1;
        // matchups re-scored with a weather up: mine (any setter I can start) and whatever the turn-1 weather war can produce
        const tabs = {}; const tabFor = (w) => (w ? tabs[w] || (tabs[w] = inWeather(ctx, w, () => matchTable(ctx, all, w))) : table);
        const wxs = [...new Set(all.filter((o) => o.arch.setter && o.arch.setterStrength >= 1).map((o) => o.arch.setter))];
        const options = [], PW = Object.assign({ team: 0.45, cover: 260, syn: 1, lead: 0.7, counter: 110, lsyn: 1 }, ctx.opts && ctx.opts.w); // preview weights (defaults = the shipped heuristic)
        chooseSubset(all, k).forEach((set) => {
            const profs = set.map((o) => o.arch); let syn = 0, wset = null;
            wxs.forEach((w) => { const x = weatherSynergy(profs, w); if (x > syn) { syn = x; wset = w; } });
            syn = weatherSynergy(profs); const T = tabFor(wset);
            // every opposing Pokemon that is LIKELY to be brought should have a good answer (weighted by how likely it is), preferably a second one
            let cover = 0;
            for (let j = 0; j < nf; j++) { const v = set.map((o) => T[idx.get(o)][j]).sort((p, q) => q - p); cover += pB[j] * (v[0] + 0.4 * (v.length > 1 ? v[1] : v[0])); }
            const bring = PW.team * teamScore(ctx, set) + PW.cover * cover / pSum + PW.syn * syn; // syn: setter + the teammates that need its weather
            // soft Trick Room: the second mode is worth bringing against fast or Tailwind teams
            let room = 0;
            if (ctx.trMode === 'soft' && set.some((o) => o.tr) && set.some((o) => !o.tr && o.spe <= TR_SLOW)) {
                const mid = set.map((o) => o.spe).sort((p, q) => p - q)[set.length >> 1];
                room = 12 * infos.reduce((x, f, j) => x + pB[j] * (f.prof.tw || f.spe > mid ? 1 : 0), 0) / pSum;
            }
            chooseSubset(set, L).forEach((leads) => {
                const lp = leads.map((o) => o.arch), bp = set.filter((o) => !leads.includes(o)).map((o) => o.arch);
                const li = leads.map((o) => idx.get(o)), si = set.map((o) => idx.get(o));
                // counter-lead: against each opening they could plan, how do my two fare once the turn-1 weather war is settled?
                let counter = 0;
                model.plans.forEach((pl) => {
                    const war = weatherWar(leads.map((o) => ({ prof: o.arch, spe: o.spe })), pl.leads.map((j) => ({ prof: infos[j].prof, spe: infos[j].spe })), !!ctx.battle.field.trickRoom);
                    const Tw = tabFor(war.w);
                    const hitTheirs = pl.leads.reduce((x, j) => x + Math.max(...li.map((i) => Tw[i][j])), 0); // can I answer both of their leads?
                    const hitMine = li.reduce((x, i) => x + Math.max(...pl.leads.map((j) => Tw[i][j])), 0); // does each of mine have a good target?
                    const backs = pl.bring.filter((j) => !pl.leads.includes(j)); const back = backs.reduce((x, j) => x + Math.max(...si.map((i) => table[i][j])), 0) / Math.max(1, backs.length);
                    // Intimidate-style entry drops: if they are likely to open with one, leads that block / reflect / invert / profit from it gain and physical leads lose
                    const ent = entryOf(pl.leads.map((j) => infos[j].prof)); let drop = 0;
                    if (ent) drop = ent.p * leads.reduce((x, o) => x + dropOutcome(o.react, o.phys, ent.map), 0);
                    counter += pl.w * (0.6 * hitTheirs + 0.4 * hitMine + 0.4 * back + 1.5 * drop);
                });
                options.push({ set, leads, v: bring + room + PW.lead * leadScore(ctx, leads) + PW.counter * counter + PW.lsyn * leadSynergy(lp, bp) });
            });
        });
        // weighted pick among the near-best plans, so one matchup does not always open the same way
        const top = Math.max(...options.map((o) => o.v));
        const TEMP = (ctx.opts && ctx.opts.temp) || 16, near = options.filter((o) => o.v >= top - (ctx.opts && ctx.opts.temp ? 3 * TEMP : 45));
        const weights = near.map((o) => Math.exp((o.v - top) / TEMP)); let roll = ctx.rand(1000000) / 1000000 * weights.reduce((x, y) => x + y, 0);
        let pick = near[near.length - 1];
        for (let i = 0; i < near.length; i++) { roll -= weights[i]; if (roll < 0) { pick = near[i]; break; } }
        const byPower = (p, q) => (q.base + q.role) - (p.base + p.role);
        return pick.leads.slice().sort(byPower).concat(pick.set.filter((o) => !pick.leads.includes(o)).sort(byPower)).map((o) => o.mon.teamIdx);
    }

    // ================================================================== legality net
    /** Validates a choice against the request and repairs anything illegal, so the AI can never be rejected. */
    function sanitize(req, choice, ctx) {
        if (req.type === 'preview') {
            const ok = Array.isArray(choice) && choice.length === req.bring && new Set(choice).size === choice.length && choice.every((i) => req.team.some((t) => t.teamIdx === i));
            if (ok) return choice;
            const rest = req.team.map((t) => t.teamIdx); return (Array.isArray(choice) ? choice.filter((i, p) => rest.includes(i) && choice.indexOf(i) === p) : []).concat(rest).filter((i, p, a) => a.indexOf(i) === p).slice(0, req.bring);
        }
        if (req.type === 'switch') {
            const valid = new Set(req.bench.map((b) => b.teamIdx)); const out = req.slots.map(() => null); const used = new Set(); let n = 0;
            (Array.isArray(choice) ? choice : []).forEach((c, i) => { if (c != null && valid.has(c) && !used.has(c) && n < req.count && i < out.length) { out[i] = c; used.add(c); n++; } });
            req.bench.forEach((b) => { if (n >= req.count || used.has(b.teamIdx)) return; const i = out.findIndex((x, ix) => x == null && ix < req.slots.length); if (i >= 0) { out[i] = b.teamIdx; used.add(b.teamIdx); n++; } });
            return out;
        }
        const benchIds = new Set(req.bench.map((b) => b.teamIdx)); const used = new Set(); let megas = 0, teras = 0;
        return req.active.map((a, i) => {
            if (!a) return null; if (a.forced) return { kind: 'forced' };
            const d = Array.isArray(choice) ? choice[i] : null;
            if (d && d.kind === 'switch' && a.canSwitch && benchIds.has(d.teamIdx) && !used.has(d.teamIdx)) { used.add(d.teamIdx); return { kind: 'switch', teamIdx: d.teamIdx }; }
            let mq = d && d.kind === 'move' ? (d.moveIndex === -1 ? a.struggle : a.moves[d.moveIndex]) : null;
            if (!mq || mq.disabledReason) mq = a.moves.find((m) => !m.disabledReason) || a.struggle;
            const out = { kind: 'move', moveIndex: mq.index === undefined ? -1 : mq.index, target: null, mega: false, tera: false };
            if (mq.needsTarget && mq.targets.length) { const want = d && d.target; out.target = mq.targets.find((t) => want && t.side === want.side && t.slot === want.slot) || mq.targets.find((t) => t.side === 1 - req.side) || mq.targets[0]; }
            if (d && d.mega && a.canMega && megas < 1) { out.mega = true; megas++; } else if (d && d.tera && a.canTera && teras < 1) { out.tera = true; teras++; }
            return out;
        });
    }

    // ================================================================== entry point
    function choose(battle, side, rand) {
        const req = battle.getRequest(side); if (!req) return null;
        let choice = null;
        try {
            const ctx = makeCtx(battle, side, rand);
            if (req.type === 'preview') choice = choosePreview(ctx, req);
            else if (req.type === 'switch') choice = chooseSwitch(ctx, req);
            else choice = chooseMove(ctx, req);
            return sanitize(req, choice, ctx);
        } catch (err) {
            if (HeuristicAI.debug) throw err;
            return sanitize(req, null, null);
        }
    }
    /** Team preview with optional extras (used by the Hybrid AI): opts.infos(infos, foes) may add usage priors, opts.temp sets the softness of the final pick. */
    function previewWith(battle, side, rand, opts) {
        const req = battle.getRequest(side); if (!req || req.type !== 'preview') return null;
        const ctx = makeCtx(battle, side, rand); ctx.opts = opts || {};
        return sanitize(req, choosePreview(ctx, req), ctx);
    }
    /** Joint scores of every move / switch combination the heuristic considers (null if the request is not a move request). Used by the Hybrid AI as a prior. */
    function moveScores(battle, side, rand) {
        const req = battle.getRequest(side); if (!req || req.type !== 'move') return null;
        try { const ctx = makeCtx(battle, side, rand); ctx.collect = []; chooseMove(ctx, req); return ctx.collect; } catch (e) { return null; }
    }
    const HeuristicAI = { choose, previewWith, moveScores, name: 'Heuristic AI', debug: false, flags: FLAGS, FLAG_DEFAULTS, withFlags, setFlags, Archetype: { entryOf, entryDropOf, dropReactionOf, dropOutcome, offenseSplit, profileOf, speciesProfile, formAbility, foePlans, weatherWar, weatherSynergy, leadSynergy, WX_NAMES, SWIM, SETTER_ABILITY } };
    return HeuristicAI;
});
