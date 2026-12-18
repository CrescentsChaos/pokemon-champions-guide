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
    const FAST_NATURE_FOR = { atk: 'Jolly', spa: 'Timid' };
    const IMMUNITY_ABILITIES = { Ground: ['levitate', 'eartheater', 'eelevate'], Fire: ['flashfire', 'wellbakedbody'], Water: ['waterabsorb', 'stormdrain', 'dryskin'], Electric: ['voltabsorb', 'lightningrod', 'motordrive'], Grass: ['sapsipper'] };
    const ABSORB_VALUE = { flashfire: 14, wellbakedbody: 24, stormdrain: 24, lightningrod: 24, waterabsorb: 18, voltabsorb: 18, dryskin: 18, eartheater: 18, motordrive: 18, sapsipper: 22 };
    const WEATHER_SETTERS = new Set(['drought', 'drizzle', 'sandstream', 'snowwarning', 'orichalcumpulse', 'desolateland', 'primordialsea']);
    const TERRAIN_SETTER_ABILITY = { electricsurge: 'electric', hadronengine: 'electric', grassysurge: 'grassy', psychicsurge: 'psychic', mistysurge: 'misty' };
    const PRIORITY_BLOCK_ABILITIES = ['armortail', 'queenlymajesty', 'dazzling'];
    const MOLD_BREAKER_ABILITIES = new Set(['moldbreaker', 'teravolt', 'turboblaze']);
    const FLINCH_IMMUNE_ABILITIES = ['innerfocus', 'shielddust'];
    const STATUS_IMMUNE_ALL = ['goodasgold', 'purifyingsalt', 'comatose'];
    const MULTI_HIT_KEYS = new Set(['dragondarts', 'twinbeam', 'doublehit', 'surgingstrikes', 'tripleaxel', 'populationbomb', 'watershuriken', 'bulletseed', 'iciclespear', 'rockblast', 'scaleshot', 'bonerang', 'doublekick', 'dualchop', 'geargrind', 'tailslap', 'pinmissile', 'armthrust', 'triplekick']);
    const ENTRY_LOG_ABILITIES = new Set(['intimidate', 'unnerve', 'asoneglastrier', 'asonespectrier', 'pressure', 'frisk', 'forewarn', 'anticipation', 'download', 'neutralizinggas', 'intrepidsword', 'dauntlessshield', 'embodyaspect', 'teraformzero', 'supersweetsyrup']);
    const ABILITY_REACT_ON_HIT = {
        justified: { types: ['Dark'], boost: { atk: 1 }, perHit: true },
        rattled: { types: ['Dark', 'Ghost', 'Bug'], boost: { spe: 1 }, perHit: true },
        steamengine: { types: ['Fire', 'Water'], boost: { spe: 6 }, perHit: false },
        watercompaction: { types: ['Water'], boost: { def: 2 }, perHit: true },
        stamina: { any: true, boost: { def: 1 }, perHit: true },
        thermalexchange: { types: ['Fire'], boost: { atk: 1 }, perHit: true },
        weakarmor: { cat: 'Physical', boost: { def: -1, spe: 2 }, perHit: true },
        angerpoint: { critOnly: true, boost: { atk: 6 }, perHit: false },
        lightningrod: { types: ['Electric'], immune: true, boost: { spa: 1 } },
        stormdrain: { types: ['Water'], immune: true, boost: { spa: 1 } },
        motordrive: { types: ['Electric'], immune: true, boost: { spe: 1 } },
        sapsipper: { types: ['Grass'], immune: true, boost: { atk: 1 } },
        wellbakedbody: { types: ['Fire'], immune: true, boost: { def: 2 } },
        flashfire: { types: ['Fire'], immune: true, flash: true },
        waterabsorb: { types: ['Water'], immune: true, heal: 0.25 },
        dryskin: { types: ['Water'], immune: true, heal: 0.25 },
        voltabsorb: { types: ['Electric'], immune: true, heal: 0.25 },
        eartheater: { types: ['Ground'], immune: true, heal: 0.25 },
        windrider: { tag: 'Wind', immune: true, boost: { atk: 1 } }
    };
    const ITEM_REACT_ON_HIT = {
        weaknesspolicy: { superEff: true, boost: { atk: 2, spa: 2 } },
        absorbbulb: { types: ['Water'], boost: { spa: 1 } },
        cellbattery: { types: ['Electric'], boost: { atk: 1 } },
        snowball: { types: ['Ice'], boost: { atk: 1 } },
        luminousmoss: { types: ['Water'], boost: { spd: 1 } }
    };
    const NO_SWAP_ABILITIES = new Set(['wonderguard', 'multitype', 'illusion', 'stancechange', 'schooling', 'comatose', 'shieldsdown', 'disguise', 'rkssystem', 'battlebond', 'powerconstruct', 'iceface', 'gulpmissile', 'embodyaspect', 'asoneglastrier', 'asonespectrier', 'terashift', 'terashell', 'teraformzero', 'protosynthesis', 'quarkdrive', 'poisonpuppeteer', 'neutralizinggas', 'hungerswitch', 'zenmode', 'zerotohero', 'commander', 'receiver', 'powerofalchemy', 'trace', 'forecast', 'flowergift', 'imposter']);
    const ABILITY_VALUE = {
        hugepower: 50, purepower: 50, goodasgold: 38, multiscale: 32, shadowshield: 32, furcoat: 32, icescales: 32,
        adaptability: 28, dragonsmaw: 28, transistor: 28, toughclaws: 24, sheerforce: 24, sharpness: 24, waterbubble: 30,
        magicguard: 26, magicbounce: 26, unaware: 25, armortail: 25, queenlymajesty: 25, dazzling: 25, friendguard: 24,
        regenerator: 22, speedboost: 26, stamina: 24, prankster: 22, defiant: 22, competitive: 22, contrary: 22, simple: 24,
        levitate: 20, eelevate: 20, flashfire: 18, wellbakedbody: 20, stormdrain: 22, lightningrod: 22, waterabsorb: 18, voltabsorb: 18, sapsipper: 18, eartheater: 18,
        technician: 20, tintedlens: 22, scrappy: 18, mindseye: 18, rockhead: 16, innerfocus: 16, thickfat: 16, filter: 16, solidrock: 16, prismarmor: 18,
        clearbody: 16, fullmetalbody: 16, serenegrace: 16, compoundeyes: 16, sturdy: 16, guts: 20, toxicboost: 20, flareboost: 18,
        swordofruin: 24, beadsofruin: 24, tabletsofruin: 24, vesselofruin: 24,
        drizzle: 12, drought: 12, snowwarning: 10, sandstream: 10, intimidate: 10, psychicsurge: 10, grassysurge: 10, electricsurge: 10,
        slowstart: -75, truant: -85, defeatist: -50
    };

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
        if (!K) {
            K = {
                cursor: 0, names: new Map(), foes: new Map(), takenItems: [new Set(), new Set()],
                seenUids: new Set(), teamWeatherSetters: new Set(), turnState: null,
                pendingEntry: [], curWx: null, curTrn: null, gasSeen: false
            };
            const foeTeam = battle.sides[1 - me] && battle.sides[1 - me].team;
            if (foeTeam) {
                foeTeam.forEach((m) => {
                    const sp = m.speciesRec; if (!sp) return;
                    const abs = Array.isArray(sp.Ability) ? sp.Ability : [sp.Ability];
                    abs.forEach((a) => { const w = SETTER_ABILITY[norm(a)]; if (w) K.teamWeatherSetters.add(w); });
                    if (sp.Moves) {
                        const pool = sp._poolKeys || (sp._poolKeys = new Set(sp.Moves.map(norm)));
                        Object.keys(SETTER_MOVE).forEach((mk) => { if (pool.has(mk)) K.teamWeatherSetters.add(SETTER_MOVE[mk]); });
                    }
                });
            }
            STATE.set(battle, K);
        }
        const log = battle.log; const data = battle.data;
        const foeSideStr = String(1 - me);
        const matchFoeUid = (e) => {
            if (e.mon && String(e.mon).split(':')[0] === foeSideStr) return e.mon;
            const hit = [...K.names].filter(([u, n]) => String(u).split(':')[0] === foeSideStr && e.text && e.text.includes(n));
            return hit.length === 1 ? hit[0][0] : null;
        };
        const recordItem = (uid, itemName, consumed) => {
            if (!uid || !itemName) return;
            const f = foeInfo(K, uid);
            f.item = itemName;
            if (consumed) f.itemConsumed = true;
            K.takenItems[1 - me].add(norm(itemName));
            if (/^Choice (Band|Specs|Scarf)$/i.test(itemName)) f.isChoice = true;
            else f.notChoice = true;
        };
        const flushEntryDeductions = () => {
            if (!K.pendingEntry.length) return;
            if (!K.gasSeen) {
                K.pendingEntry.forEach((pe) => {
                    const f = foeInfo(K, pe.uid);
                    if (f.ability) return;
                    ENTRY_LOG_ABILITIES.forEach((k) => f.ruledOutAbilities.add(k));
                    Object.keys(SETTER_ABILITY).forEach((k) => { if (SETTER_ABILITY[k] !== pe.wx) f.ruledOutAbilities.add(k); });
                    Object.keys(TERRAIN_SETTER_ABILITY).forEach((k) => { if (TERRAIN_SETTER_ABILITY[k] !== pe.trn) f.ruledOutAbilities.add(k); });
                });
            }
            K.pendingEntry.length = 0;
        };
        for (; K.cursor < log.length; K.cursor++) {
            const e = log[K.cursor];
            if (e.kind === 'rng') continue;
            if (e.kind === 'turn') {
                flushEntryDeductions();
                K.turnState = { turn: e.turn, movers: [], speedChanged: false };
                continue;
            }
            if (e.kind === 'switch' && e.mon) {
                const m = /(?:sent out|sent in) (.+?)! \(/.exec(e.text);
                if (m) K.names.set(e.mon, m[1]);
                if (String(e.mon).split(':')[0] === foeSideStr) {
                    const f = foeInfo(K, e.mon);
                    if (/was withdrawn/.test(e.text)) {
                        f.lastMove = null;
                    } else {
                        K.seenUids.add(e.mon);
                        f.sinceSwitchMoves.clear();
                        f.lastProtectedTurn = -1;
                        if (!f.ability) K.pendingEntry.push({ uid: e.mon, wx: K.curWx, trn: K.curTrn });
                    }
                }
                continue;
            }
            if (e.kind === 'mega' && e.mon && String(e.mon).split(':')[0] === foeSideStr) {
                const f = foeInfo(K, e.mon);
                const m = /'s (.+?) is reacting to the Mega Ring!/.exec(e.text);
                if (m) recordItem(e.mon, m[1], false);
                const m2 = /Mega Evolved into (.+?)!/.exec(e.text);
                if (m2) {
                    const sp = data.species(m2[1]);
                    if (sp && sp.Ability) f.ability = Array.isArray(sp.Ability) ? sp.Ability[0] : sp.Ability;
                }
                continue;
            }
            if (e.kind === 'protect' && e.mon && !e.blocked && String(e.mon).split(':')[0] === foeSideStr) {
                foeInfo(K, e.mon).lastProtectedTurn = e.turn;
                continue;
            }
            if (e.kind === 'field') {
                if (e.weather !== undefined) K.curWx = e.weather || null;
                if (e.terrain !== undefined) K.curTrn = e.terrain || null;
                if (K.turnState && /tailwind|trick room/i.test(e.text || '')) K.turnState.speedChanged = true;
                continue;
            }
            if (e.kind === 'boost' && K.turnState && /Speed/i.test(e.text || '')) { K.turnState.speedChanged = true; continue; }
            if (e.kind === 'move' && e.mon && e.move) {
                flushEntryDeductions();
                const isFoe = String(e.mon).split(':')[0] !== String(me);
                const rec = data.move(e.move);
                if (isFoe) {
                    const f = foeInfo(K, e.mon);
                    f.moves.add(e.move);
                    f.sinceSwitchMoves.add(norm(e.move));
                    f.lastMove = e.move;
                    f.lastTurn = e.turn;
                    if (f.sinceSwitchMoves.size >= 2) f.notChoice = true;
                    if (rec && rec.damage_class === 'Status') {
                        f.notAV = true;
                        if (!/^(trick|switcheroo)$/i.test(norm(e.move))) f.notChoice = true;
                    }
                }
                if (K.turnState && !K.turnState.speedChanged && rec) {
                    const pri = rec.priority || 0;
                    const sideIdx = +String(e.mon).split(':')[0];
                    const monObj = sideIdx === me && battle.sides[sideIdx] && battle.sides[sideIdx].team.find((x) => x.uid === e.mon);
                    const ab = monObj ? norm(monObj.ability) : '';
                    const isPrankMove = ab === 'prankster' && rec.damage_class === 'Status';
                    const it = monObj ? norm(monObj.item) : '';
                    const oddItem = ['quickclaw', 'custapberry', 'laggingtail', 'fullincense'].includes(it);
                    if (pri === 0 && !isPrankMove && !oddItem && !/^(quash|afteryou|instruct|stall)$/i.test(norm(e.move))) {
                        let mySpe = null;
                        if (sideIdx === me && monObj) {
                            mySpe = monObj.stats.spe * stageMult(monObj.boosts.spe || 0);
                            if (battle.sides[me].cond.tailwind) mySpe *= 2;
                            if (monObj.status === 'par') mySpe *= 0.5;
                            if (SWIM[norm(monObj.ability || '')] === battle.field.weather) mySpe *= 2;
                            if (norm(monObj.item || '') === 'choicescarf') mySpe = Math.floor(mySpe * 1.5);
                        }
                        K.turnState.movers.push({ side: sideIdx, uid: e.mon, mySpe, tr: !!battle.field.trickRoom });
                        if (sideIdx === me && mySpe != null) {
                            K.turnState.movers.slice(0, -1).forEach((prev) => {
                                if (prev.side !== me && prev.tr === !!battle.field.trickRoom) {
                                    const f = foeInfo(K, prev.uid);
                                    if (!prev.tr) f.minEffSpe = Math.max(f.minEffSpe || 0, mySpe);
                                    else f.maxEffSpe = Math.min(f.maxEffSpe || 1e9, mySpe);
                                }
                            });
                        } else if (isFoe) {
                            const f = foeInfo(K, e.mon);
                            K.turnState.movers.slice(0, -1).forEach((prev) => {
                                if (prev.side === me && prev.mySpe != null && prev.tr === !!battle.field.trickRoom) {
                                    if (!prev.tr) f.maxEffSpe = Math.min(f.maxEffSpe || 1e9, prev.mySpe);
                                    else f.minEffSpe = Math.max(f.minEffSpe || 0, prev.mySpe);
                                }
                            });
                        }
                    }
                }
                continue;
            }
            if (e.kind === 'ability' || e.kind === 'item' || e.kind === 'heal' || e.kind === 'damage') {
                if (e.kind === 'ability' && /neutralizing gas/i.test(e.text || '')) K.gasSeen = true;
                const uid = matchFoeUid(e);
                if (!uid) continue;
                const f = foeInfo(K, uid);
                if (e.kind === 'ability') {
                    let best = e.pop && e.pop.ability ? e.pop.ability : null;
                    if (!best) data.abilities.forEach((x) => { if (x.name && e.text.includes(x.name) && (!best || x.name.length > best.length)) best = x.name; });
                    if (best) {
                        f.ability = best;
                        K.pendingEntry = K.pendingEntry.filter((pe) => pe.uid !== uid);
                    }
                } else if (e.kind === 'item') {
                    let best = null;
                    data.items.forEach((x) => { if (x.name && e.text.includes(x.name) && (!best || x.name.length > best.length)) best = x.name; });
                    const consumed = /(was eaten|was used up|was popped|was flung|knocked off|stole|burnt up|corroded|hung on)/i.test(e.text || '');
                    if (best) recordItem(uid, best, consumed);
                    else if (consumed) f.itemConsumed = true;
                } else if (e.text) {
                    if (/Leftovers/i.test(e.text)) recordItem(uid, 'Leftovers', false);
                    else if (/Black Sludge/i.test(e.text)) recordItem(uid, 'Black Sludge', false);
                    else if (/Life Orb/i.test(e.text)) recordItem(uid, 'Life Orb', false);
                    else if (/Shell Bell/i.test(e.text)) recordItem(uid, 'Shell Bell', false);
                    else if (/Rocky Helmet/i.test(e.text)) recordItem(uid, 'Rocky Helmet', false);
                }
            }
        }
        if (battle.phase === 'move' || (battle.pending && battle.pending.type === 'move')) flushEntryDeductions();
        return K;
    }
    function foeInfo(K, uid) {
        let f = K.foes.get(uid);
        if (!f) {
            f = { moves: new Set(), sinceSwitchMoves: new Set(), lastMove: null, lastTurn: -1, lastProtectedTurn: -1, ability: null, ruledOutAbilities: new Set(), item: null, itemConsumed: false, notChoice: false, isChoice: false, notAV: false, minEffSpe: 0, maxEffSpe: 1e9 };
            K.foes.set(uid, f);
        }
        return f;
    }
    function choiceLockedMove(f) {
        const kn = f.kn;
        if (!kn || kn.notChoice || !kn.lastMove || kn.sinceSwitchMoves.size !== 1) return null;
        const it = kn.item && !kn.itemConsumed ? kn.item : '';
        const ab = kn.ability ? norm(kn.ability) : '';
        if (/^Choice (Band|Specs|Scarf)$/i.test(it) || ab === 'gorillatactics') return kn.lastMove;
        return null;
    }
    /** Candidate abilities for foe `f` from public info only (confirmed ability, else species list minus ruled-out entry abilities). */
    function possibleAbilities(f) {
        if (f.kn.ability) return [f.kn.ability];
        const sp = f.real.speciesRec;
        const raw = (Array.isArray(sp.Ability) ? sp.Ability : [sp.Ability]).filter(Boolean);
        if (f.real.mega && raw.length) return [raw[0]];
        if (!raw.length || !f.kn.ruledOutAbilities || !f.kn.ruledOutAbilities.size) return raw;
        const filtered = raw.filter((a) => !f.kn.ruledOutAbilities.has(norm(a)));
        return filtered.length ? filtered : raw;
    }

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
        // Track known unrevealed back Pokemon once 4 distinct foes have been seen
        ctx.knownBack = [];
        if (K.seenUids.size >= battle.rules.bring) {
            const activeUids = new Set(realFoes.map((m) => m.uid));
            ctx.knownBack = real.team.filter((m) => K.seenUids.has(m.uid) && !activeUids.has(m.uid) && !m.fainted);
        }
        return ctx;
    }

    /** A stand-in for an opposing Pokemon built only from public information + typical-spread assumptions. */
    function standIn(ctx, f, variant) {
        const b = ctx.battle, m = f.real, sp = m.speciesRec; // species and form are visible on the field
        const offKey = sp.Attack >= sp['Sp.Atk'] ? 'atk' : 'spa';
        let evs, nature = 'Hardy';
        if (variant === 'def') evs = { hp: 22, def: 22, spd: 22 };
        else {
            const fast = sp.Speed >= 95 || (f.kn.minEffSpe > 0 && sp.Speed >= 60);
            const spe = sp.Speed >= 75 ? 32 : sp.Speed >= 50 ? 16 : 0;
            evs = { [offKey]: 32, spe, hp: Math.max(0, 66 - 32 - spe) };
            nature = fast ? FAST_NATURE_FOR[offKey] : NATURE_FOR[offKey];
        }
        const s = b._makeMon({ species: sp.Name, ability: '', item: '', level: m.level, nature, evs, moves: [] }, m.side, m.teamIdx);
        s.uid = m.uid; s.slot = m.slot; s.side = m.side; s.name = m.name; s.speciesRec = sp; s.mega = m.mega;
        const poss = possibleAbilities(f);
        const ab = poss.length === 1 ? poss[0] : '';
        s.ability = ab; s.baseAbility = ab;
        let item = f.kn.item && !f.kn.itemConsumed ? f.kn.item : '';
        if (!item && variant === 'atk' && !f.kn.notChoice && f.kn.minEffSpe > 0 && !(ctx.K && ctx.K.takenItems[ctx.foeSide].has('choicescarf'))) {
            const maxNonScarf = Math.floor((Math.floor(((2 * sp.Speed + 31) * m.level) / 100) + 5 + 32) * 1.1) * (b.sides[m.side].cond.tailwind ? 2 : 1);
            if (f.kn.minEffSpe > maxNonScarf * 1.05) item = 'Choice Scarf';
        }
        s.item = item;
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
    const isDamaging = (rec) => rec.damage_class !== 'Status';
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
    /** Extra value when c changes the turn order or boosts partner p before p moves. */
    function dynamicBonus(ctx, c, p) {
        if (!p || p.tag !== 'attack') return 0;
        const tr = !!ctx.battle.field.trickRoom; const beats = (a, b) => (tr ? a < b : a > b);
        const mine = speedOf(ctx, p.u.mon), me = speedOf(ctx, c.u.mon);
        const cPrio = c.rec ? prioOf(ctx, c.u.mon, c.rec) : 0;
        const actsFirst = cPrio > p.prio || (cPrio === p.prio && beats(me, mine));
        let bonus = 0;
        if (c.speedFx && p.prio === 0 && (cPrio > 0 || (cPrio === 0 && beats(me, mine)))) {
            p.hits.forEach((h) => {
                if (!h.p) return; const fs = speedOf(ctx, h.f.atk);
                const after = beats(mine * (c.speedFx.mine || 1), fs * (c.speedFx.foe && c.speedFx.slots.includes(h.f.slot) ? c.speedFx.foe : 1));
                if (!beats(mine, fs) && after) bonus = Math.max(bonus, h.p * (8 + 35 * Math.min(1, h.ko)));
            });
        }
        if (c.allyBoost && actsFirst) {
            const pMon = p.u.evalMon || p.u.mon;
            const cat = p.rec && p.rec.damage_class;
            const st = cat === 'Physical' ? 'atk' : cat === 'Special' ? 'spa' : null;
            const gain = st && c.allyBoost[st] ? c.allyBoost[st] : 0;
            if (gain > 0) {
                const cur = pMon.boosts[st] || 0;
                const next = Math.min(6, cur + gain);
                const mult = stageMult(next) / stageMult(cur);
                if (mult > 1) {
                    p.hits.forEach((h) => {
                        if (!h.p || h.mean <= 0) return;
                        const newMean = h.mean * mult;
                        const newKo = h.min * mult >= 1 ? 1 : h.max * mult < 1 ? 0 : Math.min(1, (h.max * mult - 1) / Math.max(0.01, (h.max - h.min) * mult));
                        const extraDmg = Math.max(0, Math.min(1, newMean) - Math.min(1, h.mean)) * 95;
                        const extraKo = Math.max(0, newKo - h.ko) * 48;
                        bonus += (extraDmg + extraKo) * h.p * (h.f.danger || 1);
                    });
                }
            }
        }
        return bonus;
    }

    function poolHas(sp, keys) { const set = sp._poolKeys || (sp._poolKeys = new Set((sp.Moves || []).map(norm))); return keys.some((k) => set.has(k)); }

    function calc(ctx, att, def, rec, solo) {
        const key = att.uid + '|' + def.uid + '|' + rec.name + '|' + (solo ? 1 : 0) + '|' + att.hp + '|' + def.hp + '|' + (def.slot == null ? 'b' : 'a') + '|' + (ctx.wx || '') + '|' + (att.mega ? 'm' : '') + '|' + (att.ability || '') + '|' + (def.ability || '');
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        let out = null;
        try {
            const inf = info(ctx, rec);
            const fd = inf.eff && inf.eff.fixedDamage;
            if (fd) {
                if (ctx.BC.getTypeModifier(rec.type, ctx.pb.typesOf(def)) === 0 && norm(def.item || '') !== 'ringtarget') out = null;
                else if (fd.kind === 'target_current_hp') { const f = frac(fd.fraction) || 0.5; out = { mean: f, min: f, max: f, ko: 0 }; }
                else if (fd.kind === 'user_level') { const d = att.level / Math.max(1, def.hp); out = { mean: d, min: d, max: d, ko: att.level >= def.hp ? 1 : 0 }; }
                else if (fd.kind === 'user_current_hp') { const d = att.hp / Math.max(1, def.hp); out = { mean: d, min: d, max: d, ko: att.hp >= def.hp ? 1 : 0 }; }
                else if (fd.kind === 'match_user_hp') { const d = Math.max(0, def.hp - att.hp) / Math.max(1, def.hp); out = d > 0 ? { mean: d, min: d, max: d, ko: 0 } : null; }
            } else if (inf.key === 'beatup') {
                const party = ctx.battle.sides[att.side].bring ? ctx.battle.sides[att.side].bring.filter((m) => m === att || (!m.fainted && !m.status)) : [att];
                const n = Math.max(1, party.length);
                const avgBp = party.reduce((s, m) => s + 5 + Math.floor(((m.baseRec && m.baseRec.Attack) || 50) / 10), 0) / n;
                const r = ctx.pb.bridge.damage(ctx.pb, att, def, rec, { crit: false, soloTarget: true, basePower: Math.round(avgBp) });
                if (r && r.rolls && r.rolls.length && Math.max(...r.rolls) > 0) {
                    const rolls = r.rolls.map((x) => x * n); const hp = Math.max(1, def.hp);
                    const mean = rolls.reduce((a, b) => a + b, 0) / rolls.length;
                    out = { mean: mean / hp, min: Math.min(...rolls) / hp, max: Math.max(...rolls) / hp, ko: rolls.filter((x) => x >= hp).length / rolls.length, hits: n };
                }
            } else {
                const opts = { crit: false, soloTarget: !!solo };
                if (inf.key === 'brine' && def.hp <= def.maxHp / 2) opts.basePower = (rec.power || 65) * 2;
                const r = ctx.pb.bridge.damage(ctx.pb, att, def, rec, opts);
                if (r && r.rolls && r.rolls.length && Math.max(...r.rolls) > 0) {
                    const rolls = r.rolls; const hp = Math.max(1, def.hp);
                    const mean = rolls.reduce((a, b) => a + b, 0) / rolls.length;
                    out = { mean: mean / hp, min: Math.min(...rolls) / hp, max: Math.max(...rolls) / hp, ko: rolls.filter((x) => x >= hp).length / rolls.length };
                }
            }
        } catch (e) { out = null; }
        ctx.cache.set(key, out); return out;
    }
    /** Chance that a foe's unrevealed (or revealed) ability is the given one: 1 / 0 once revealed or narrowed down. */
    function abilityChance(f, keys) {
        const list = possibleAbilities(f);
        if (!list.length) return 0;
        return list.filter((a) => keys.includes(norm(a))).length / list.length;
    }
    /** Chance an unrevealed ability of this foe species makes the move useless (Levitate vs Ground, Flash Fire vs Fire...). */
    function abilityImmunity(f, type) {
        const bad = IMMUNITY_ABILITIES[type]; if (!bad) return 0;
        return abilityChance(f, bad);
    }
    /** Chance an attack with `prio > 0` aimed at foe `f` is blocked by Psychic Terrain or Armor Tail / Queenly Majesty / Dazzling. */
    function priorityBlockProb(ctx, user, f, prio) {
        if (prio <= 0) return 0;
        if (MOLD_BREAKER_ABILITIES.has(norm(user.ability || ''))) return 0;
        if (ctx.pb.field.terrain === 'psychic') {
            const ft = f.def.types;
            const floating = ft.includes('Flying') || abilityChance(f, ['levitate', 'eelevate']) >= 0.5 || (f.kn.item && norm(f.kn.item) === 'airballoon' && !f.kn.itemConsumed);
            if (!floating) return 1;
        }
        return ctx.foes.reduce((mx, g) => Math.max(mx, abilityChance(g, PRIORITY_BLOCK_ABILITIES)), 0);
    }
    /** Chance a foe is immune to flinching (Inner Focus, Shield Dust, Covert Cloak, Substitute). */
    function flinchBlockProb(ctx, user, f) {
        if (f.real.volatiles && f.real.volatiles.substitute && norm(user.ability || '') !== 'infiltrator') return 1;
        if (f.kn.item && !f.kn.itemConsumed && norm(f.kn.item) === 'covertcloak') return 1;
        if (MOLD_BREAKER_ABILITIES.has(norm(user.ability || ''))) return 0;
        return abilityChance(f, FLINCH_IMMUNE_ABILITIES);
    }
    /** Expected penalty when hitting a foe with an absorbing / boost-on-hit ability. */
    function absorbPenalty(ctx, user, f, type) {
        if (MOLD_BREAKER_ABILITIES.has(norm(user.ability || ''))) return 0;
        const abList = IMMUNITY_ABILITIES[type]; if (!abList) return 0;
        const list = possibleAbilities(f); if (!list.length) return 0;
        return list.reduce((x, a) => { const k = norm(a); return x + (abList.includes(k) ? (ABSORB_VALUE[k] || 15) / list.length : 0); }, 0);
    }
    function pProtect(ctx, f) {
        const k = f.kn; const prot = (n) => { const r = ctx.data.move(n); return !!r && !!info(ctx, r).eff.protection; };
        if (choiceLockedMove(f) && !prot(choiceLockedMove(f))) return 0;
        if (k.item && !k.itemConsumed && norm(k.item) === 'assaultvest') return 0;
        if (f.real.volatiles && f.real.volatiles.taunt) return 0;
        if (f.real.volatiles && f.real.volatiles.encore && !prot(f.real.volatiles.encore.move)) return 0;
        if ((k.lastMove && prot(k.lastMove)) || k.lastProtectedTurn === ctx.battle.turn - 1 || f.real.protectCount > 0) return 0.03;
        if ([...k.moves].some(prot)) return 0.3;
        if (k.moves.size >= 4) return 0;
        return poolHas(f.real.speciesRec, ['protect', 'detect', 'kingsshield', 'spikyshield', 'banefulbunker']) ? 0.18 : 0;
    }
    const hasRevealed = (f, keys) => [...f.kn.moves].some((m) => keys.includes(norm(m)));

    /** Best predicted attack of foe f against my Pokemon d: { frac, ko, spreadFrac, prioFrac, prioKo } (fractions of d's current HP). */
    function threat(ctx, f, d) {
        const key = 'thr|' + f.uid + '|' + d.uid + '|' + d.hp + '|' + (ctx.wx || '') + '|' + (d.terastallized ? d.teraType : '') + '|' + f.kn.moves.size;
        if (ctx.cache.has(key)) return ctx.cache.get(key);
        if (f.real.volatiles && f.real.volatiles.commanding) {
            const none = { frac: 0, ko: 0, spreadFrac: 0, prioFrac: 0, prioKo: 0 };
            ctx.cache.set(key, none); return none;
        }
        const locked = choiceLockedMove(f);
        const recs = [];
        if (locked) {
            const r = ctx.data.move(locked); if (r && isDamaging(r)) recs.push({ r, w: 1 });
        } else {
            [...f.kn.moves].forEach((n) => { const r = ctx.data.move(n); if (r && isDamaging(r)) recs.push({ r, w: 1 }); });
            if (f.kn.moves.size < 4) {
                const sp = f.real.speciesRec; const cat = sp.Attack >= sp['Sp.Atk'] ? 'Physical' : 'Special';
                const other = cat === 'Physical' ? 'Special' : 'Physical'; const close = Math.min(sp.Attack, sp['Sp.Atk']) >= 0.85 * Math.max(sp.Attack, sp['Sp.Atk']);
                ctx.battle.typesOf(f.real).forEach((t) => {
                    [cat].concat(close ? [other] : []).forEach((c) => { const g = genericAttack(ctx.data, t, c); if (g) recs.push({ r: g, w: 0.9 }); });
                });
            }
        }
        let best = { frac: 0, ko: 0, spreadFrac: 0, prioFrac: 0, prioKo: 0 };
        const dPrioBlocked = (ctx.pb.field.terrain === 'psychic' && ctx.pb.isGrounded(d)) ||
            ctx.battle.sides[ctx.me].active.some((m) => m && !m.fainted && PRIORITY_BLOCK_ABILITIES.includes(norm(m.ability || '')));
        recs.forEach(({ r, w }) => {
            const inf = info(ctx, r);
            if (inf.hand.noop) return;
            const effTarget = ctx.pb.targetTypeFor(f.atk, inf);
            const isSpread = effTarget === 'allAdjacentFoes' || effTarget === 'allAdjacent';
            const pri = prioOf(ctx, f.atk, r);
            if (pri > 0 && dPrioBlocked && !MOLD_BREAKER_ABILITIES.has(norm(f.atk.ability || ''))) return;
            const c = calc(ctx, f.atk, d, r, false); if (!c) return;
            const imm = 1 - abilityImmunity(f, ctx.pb.moveTypeOf(f.atk, r));
            const v = c.mean * accOf(ctx, r) * w * imm;
            const ko = c.ko * accOf(ctx, r) * w * imm;
            if (v > best.frac) { best.frac = v; best.ko = ko; }
            if (isSpread && v > best.spreadFrac) best.spreadFrac = v;
            if (pri > 0 && v > best.prioFrac) { best.prioFrac = v; best.prioKo = ko; }
        });
        ctx.cache.set(key, best); return best;
    }

    // ================================================================== slot analysis
    function isSashLikely(ctx, f) {
        if (f.real.hp < f.real.maxHp || f.kn.itemConsumed) return 0;
        if (f.kn.item) return norm(f.kn.item) === 'focussash' ? 1 : 0;
        if (ctx.K && ctx.K.takenItems[ctx.foeSide].has('focussash')) return 0;
        const sp = f.real.speciesRec;
        const bulk = sp.HP * (sp.Defense + sp['Sp.Def']) / 2;
        return bulk <= 12500 ? 0.35 : 0.1;
    }
    function analyseMine(ctx, mine) {
        const n = mine.length;
        const myPrioBlock = ctx.pb.field.terrain === 'psychic' ? 'terrain' :
            mine.some((w) => PRIORITY_BLOCK_ABILITIES.includes(norm((w.evalMon || w.mon).ability || ''))) ? 'ability' : null;
        mine.forEach((u) => {
            u.inc = 0; u.spreadInc = 0; u.prioInc = 0; u.pKill = 0; u.thr = {};
            let live = 1, liveAll = 1, livePrio = 1;
            const mon = u.evalMon || u.mon;
            ctx.foes.forEach((f) => {
                const t = threat(ctx, f, mon); u.thr[f.uid] = t;
                const aim = n > 1 ? 0.5 : 0.85; u.inc += aim * t.frac;
                u.spreadInc += t.spreadFrac || 0;
                u.prioInc += t.prioFrac || 0;
                liveAll *= 1 - aim * Math.min(1, t.ko) * 0.9;
                livePrio *= 1 - aim * Math.min(1, t.prioKo || 0) * 0.9;
                if (outspeeds(ctx, speedOf(ctx, f.atk), speedOf(ctx, mon)) >= 0.5 || t.prioKo > 0.3) live *= 1 - aim * Math.min(1, Math.max(t.ko, t.prioKo || 0)) * 0.9;
            });
            u.pKill = 1 - live; u.pKillAll = 1 - liveAll; u.pKillPrio = 1 - livePrio;
            const fakeImmune = (ctx.battle.typesOf(mon).includes('Ghost') && !ctx.foes.some((f) => abilityChance(f, ['scrappy', 'mindseye']) > 0)) ||
                ['innerfocus', 'shielddust'].includes(norm(mon.ability || '')) ||
                norm(mon.item || '') === 'covertcloak' ||
                (mon.volatiles && mon.volatiles.substitute) ||
                myPrioBlock === 'ability' || (myPrioBlock === 'terrain' && ctx.pb.isGrounded(mon));
            u.pFake = fakeImmune ? 0 : ctx.foes.reduce((s, f) => s + (f.real.moveActions === 0 && !choiceLockedMove(f) && (hasRevealed(f, ['fakeout']) || (f.kn.moves.size < 4 && !f.kn.moves.size && poolHas(f.real.speciesRec, ['fakeout']))) ? 0.35 : 0), 0);
        });
    }
    const surv = (u, rec) => {
        const pr = rec ? priorityOf(rec) : 0;
        if (pr > 3) return 1;
        const pk = pr > 0 ? u.pKillPrio : pr < 0 ? u.pKillAll : u.pKill;
        return (1 - pk) * (1 - Math.min(0.6, u.pFake));
    };

    function foeShare(ctx, mine) {
        const tot = ctx.foes.map((f) => mine.reduce((s, u) => s + u.thr[f.uid].frac, 0)); const sum = tot.reduce((a, b) => a + b, 0) || 1;
        ctx.foes.forEach((f, i) => { f.share = tot[i] / sum; f.threatTotal = tot[i]; });
    }

    /** How much a Pokemon is still worth: the damage it can do to the foes now on the field (0.5 .. 1.5). */
    function worth(ctx, mon) {
        let sum = 0;
        ctx.foes.forEach((f) => { let off = 0; mon.moves.forEach((mv) => { if (!isDamaging(mv.rec) || info(ctx, mv.rec).hand.noop) return; const c = calc(ctx, mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec)); }); sum += Math.min(1, off); });
        return 0.5 + sum / Math.max(1, ctx.foes.length) + 0.55 * archOf(ctx, mon).util; // a 0-damage Sableye / Sinistcha is still worth protecting
    }
    /** A foe that can remove many of my remaining Pokemon (or has boosted) is a cleaner and should be dealt with first. */
    function dangerOf(ctx) {
        const alive = ctx.battle.sides[ctx.me].team.filter((m) => !m.fainted && ctx.battle.sides[ctx.me].bring.includes(m));
        ctx.foes.forEach((f) => {
            const threats = alive.map((m) => threat(ctx, f, m));
            const hit = threats.filter((t) => t.frac >= 0.6).length / Math.max(1, alive.length);
            const immediateKo = Math.max(0, ...threats.map((t) => t.ko));
            const boosts = ['atk', 'spa', 'spe'].reduce((x, k) => x + Math.max(0, f.real.boosts[k] || 0), 0);
            f.danger = 1 + DANGER * hit + 0.12 * Math.min(4, boosts) + 0.2 * speedSetterChance(ctx, f) + 0.4 * immediateKo;
        });
    }

    // ================================================================== candidate generation
    function moveCandidates(ctx, mine, u) {
        const a = u.req, out = []; const mon = u.evalMon || u.mon; const ally = mine.find((x) => x !== u);
        const allyReal = ally ? (ally.evalMon || ally.mon) : null;
        const push = (c) => { c.u = u; out.push(c); };
        const moves = a.moves.filter((m) => !m.disabledReason);
        if (!moves.length && a.struggle) { push({ kind: 'move', moveIndex: -1, target: null, self: -20, hits: [], tag: 'struggle' }); }
        moves.forEach((mq) => {
            const mv = mon.moves[mq.index]; const rec = mv.rec; const inf = info(ctx, rec);
            if (inf.hand.noop) { push({ kind: 'move', moveIndex: mq.index, target: mq.needsTarget ? mq.targets[0] || null : null, self: -30, hits: [], tag: 'noop' }); return; }
            if ((inf.hand.firstTurnOnly || (inf.eff.protection && inf.eff.protection.firstTurnOnly) || ['fakeout', 'firstimpression'].includes(inf.key)) && u.mon.moveActions > 0) return; // would fail
            if (!inf.described && inf.isStatus) return; // engine would log "unimplemented" and fail
            const targets = mq.needsTarget ? mq.targets : [null];
            if (isDamaging(rec)) {
                damagingCandidates(ctx, mine, u, mon, mq, rec, inf, targets, ally, allyReal, push);
            } else statusCandidates(ctx, mine, u, mon, mq, rec, inf, targets, ally, allyReal, push);
        });
        return out;
    }

    /** Utility score of an ability on `holder` (for Skill Swap / Entrainment / etc., no species hardcoding). */
    function abilityUtility(ctx, abName, holder) {
        const k = norm(abName || ''); if (!k) return 0;
        let v = ABILITY_VALUE[k] || 0;
        const phys = offenseSplit(holder);
        if (k === 'slowstart') v = -30 - 55 * phys - (holder.stats.spe >= 75 ? 20 : 0);
        else if (k === 'truant') v = -90;
        else if (k === 'defeatist') v = -55;
        else if (k === 'hugepower' || k === 'purepower' || k === 'gorillatactics') v = 50 * phys;
        else if (k === 'guts' || k === 'toxicboost') v = 26 * phys;
        else if (k === 'flareboost') v = 24 * (1 - phys);
        else if (k === 'prankster') v = holder.moves.some((m) => m.rec.damage_class === 'Status') ? 26 : 0;
        return v;
    }

    /** Evaluate targeting our own ally with a damaging move (heal like Pollen Puff, or beneficial ability/item proc like Beat Up + Justified). */
    function allyTriggerCandidate(ctx, mine, u, mon, mq, rec, inf, tAlly, ally, allyReal, type, prio, push) {
        const acc = accOf(ctx, rec);
        const s = surv(u, rec);
        // 1) Ally-healing damaging move (e.g. Pollen Puff)
        if (inf.eff.heal && inf.eff.heal.target === 'ally') {
            const miss = 1 - hpFrac(allyReal);
            if (miss > 0.15) {
                const hv = Math.min(frac(inf.eff.heal.fraction) || 0.5, miss) * 100 * worth(ctx, allyReal) * 0.95 * s;
                push({ kind: 'move', moveIndex: mq.index, target: { side: tAlly.side, slot: tAlly.slot }, self: hv, hits: [], tag: 'heal', prio, rec });
            }
            return;
        }
        // 2) Ability / item trigger on ally
        const allyAb = allyReal.abilitySuppressed ? '' : norm(allyReal.ability || '');
        const allyIt = allyReal.item && !allyReal.itemConsumed ? norm(allyReal.item) : '';
        const abRule = ABILITY_REACT_ON_HIT[allyAb];
        const itRule = ITEM_REACT_ON_HIT[allyIt];
        const mold = MOLD_BREAKER_ABILITIES.has(norm(mon.ability || ''));
        let abMatch = false, itMatch = false;
        if (abRule && !mold) {
            if (abRule.any) abMatch = true;
            else if (abRule.types && abRule.types.includes(type)) abMatch = true;
            else if (abRule.cat && rec.damage_class === abRule.cat) abMatch = true;
            else if (abRule.tag && inf.tags && inf.tags.includes(abRule.tag)) abMatch = true;
            else if (abRule.critOnly && (inf.alwaysCrit || info(ctx, rec).alwaysCrit)) abMatch = true;
        }
        if (itRule) {
            if (itRule.types && itRule.types.includes(type)) itMatch = true;
            else if (itRule.superEff && eff(ctx, type, ctx.battle.typesOf(allyReal)) > 1) itMatch = true;
        }
        if (!abMatch && !itMatch) return;

        const immune = !mold && ((abRule && abRule.immune && abMatch) || (IMMUNITY_ABILITIES[type] || []).includes(allyAb));
        const c = immune ? { mean: 0, min: 0, max: 0, ko: 0 } : calc(ctx, mon, allyReal, rec, true);
        if (!immune && (!c || c.ko > 0 || c.max >= Math.min(0.35, hpFrac(allyReal) * 0.55))) return;

        let nHits = 1;
        if (inf.key === 'beatup') nHits = (c && c.hits) || ctx.battle.sides[ctx.me].bring.filter((m) => m === mon || (!m.fainted && !m.status)).length;
        else if (rec.battle && rec.battle.multiHit) nHits = norm(mon.ability || '') === 'skilllink' || norm(mon.item || '') === 'loadeddice' ? rec.battle.multiHit.max : Math.round((rec.battle.multiHit.min + rec.battle.multiHit.max) / 2);

        const boosts = {};
        if (abMatch && abRule.boost) {
            const mult = abRule.perHit ? nHits : 1;
            Object.keys(abRule.boost).forEach((st) => { boosts[st] = (boosts[st] || 0) + abRule.boost[st] * mult; });
        }
        if (itMatch && itRule.boost) {
            Object.keys(itRule.boost).forEach((st) => { boosts[st] = (boosts[st] || 0) + itRule.boost[st]; });
        }
        const phys = offenseSplit(allyReal);
        let gain = 0;
        const appliedBoost = {};
        Object.keys(boosts).forEach((st) => {
            const cur = allyReal.boosts[st] || 0;
            const d = boosts[st] > 0 ? Math.min(6 - cur, boosts[st]) : Math.max(-6 - cur, boosts[st]);
            if (!d) return;
            appliedBoost[st] = d;
            if (st === 'atk') gain += d * (10 + 22 * phys) * worth(ctx, allyReal);
            else if (st === 'spa') gain += d * (10 + 22 * (1 - phys)) * worth(ctx, allyReal);
            else if (st === 'spe') gain += d * (ctx.battle.field.trickRoom ? -6 : 12);
            else if (st === 'def' || st === 'spd') gain += d * 9;
        });
        if (abMatch && abRule.heal) gain += Math.min(abRule.heal, 1 - hpFrac(allyReal)) * 100 * worth(ctx, allyReal);
        if (abMatch && abRule.flash && !(allyReal.volatiles && allyReal.volatiles.abilityActive)) gain += 22;
        if (gain <= 8) return;

        // Tactical check: hold off if foe threatens immediate Burn/Intimidate or KO on ally before it can use the boost
        let caution = 1;
        const canBeBurned = !allyReal.status && !ctx.battle.typesOf(allyReal).includes('Fire') && !['guts', 'waterveil', 'waterbubble', 'purifyingsalt', 'thermalexchange', 'comatose'].includes(allyAb);
        if ((appliedBoost.atk || 0) > 0 && canBeBurned && ctx.foes.some((f) => hasRevealed(f, ['willowisp']) && outspeeds(ctx, speedOf(ctx, f.atk) * (abilityChance(f, ['prankster']) >= 0.5 ? 10 : 1), speedOf(ctx, allyReal)) >= 0.5)) {
            caution *= 0.35;
        }
        const dmgPen = immune ? 0 : c.mean * 80 * worth(ctx, allyReal);
        const val = gain * acc * s * caution - dmgPen;
        if (val > 5) {
            push({ kind: 'move', moveIndex: mq.index, target: { side: tAlly.side, slot: tAlly.slot }, self: val, hits: [], tag: 'allyTrigger', allyBoost: appliedBoost, allyDmg: immune ? 0 : c.mean, prio, rec });
        }
    }

    function damagingCandidates(ctx, mine, u, mon, mq, rec, inf, targets, ally, allyReal, push) {
        const effTarget = ctx.pb.targetTypeFor(mon, inf);
        const spread = effTarget === 'allAdjacentFoes' || effTarget === 'allAdjacent';
        const type = ctx.pb.moveTypeOf(mon, rec); const acc = accOf(ctx, rec);
        const prio = prioOf(ctx, mon, rec); const live = ctx.foes;
        const bypassProt = !!(inf.bypassProtect || (norm(mon.ability || '') === 'unseenfist' && inf.contact));
        const multiHit = MULTI_HIT_KEYS.has(inf.key) || !!(rec.battle && rec.battle.multiHit);
        const sucker = inf.key === 'suckerpunch' || inf.key === 'thunderclap';
        const suckMod = sucker ? Math.max(0.25, 0.8 - 0.6 * (ctx.foes.reduce((x, f) => x + pProtect(ctx, f), 0) / Math.max(1, ctx.foes.length))) : 1;
        const mults = (() => { let m = 1; const d = rec.short_descripton || '';
            if (/recharge|cannot move on the next turn|can't move on the next turn/i.test(d)) m *= 0.55;
            if (inf.eff.charge) m *= (inf.eff.charge.skipWeather && ctx.pb.effectiveWeather() === inf.eff.charge.skipWeather ? 1 : norm(mon.item || '') === 'powerherb' ? 0.95 : 0.6);
            if (/rampage|for two to three turns|2-3 turns/i.test(d)) m *= 0.85; return m; })();
        let selfPart = 0;
        if (inf.hand.selfDestruct) {
            if (ctx.foes.some((f) => abilityChance(f, ['damp']) >= 0.5)) selfPart -= 60;
            selfPart -= hpFrac(mon) < 0.35 ? 5 : hpFrac(mon) * 70;
        }
        if (inf.eff.fixedDamage && inf.eff.fixedDamage.kind === 'user_current_hp') {
            selfPart -= hpFrac(mon) * 65 * worth(ctx, mon);
        }
        // Check ally targeting first (e.g. Beat Up -> Justified, Pollen Puff heal, Weakness Policy / Steam Engine proc)
        if (!spread && allyReal && targets.some((t) => t && t.side === ctx.me && t.slot === allyReal.slot)) {
            const tAlly = targets.find((t) => t && t.side === ctx.me && t.slot === allyReal.slot);
            allyTriggerCandidate(ctx, mine, u, mon, mq, rec, inf, tAlly, ally, allyReal, type, prio, push);
        }
        const sec = (f, c, acc2, rawIm) => { // secondary effects, in score points
            let s = 0; const e = inf.eff;
            const fb = flinchBlockProb(ctx, mon, f);
            if (inf.key === 'fakeout' && FLAGS.support) s += (8 + 70 * Math.min(1, f.threatTotal || 0.4) + 22 * speedSetterChance(ctx, f)) * (1 - fb) - 18 * fb;
            if (inf.key === 'knockoff' && !f.kn.itemConsumed && !f.real.mega) s += f.kn.item ? (ctx.data.megaStones.has(norm(f.kn.item)) ? 0 : 22) : 13;
            if (['brickbreak', 'psychicfangs', 'ragingbull'].includes(inf.key)) {
                const fc = ctx.battle.sides[ctx.foeSide].cond;
                s += 34 * ((fc.reflect ? 1 : 0) + (fc.lightScreen ? 1 : 0) + (fc.auroraVeil ? 1.5 : 0));
            }
            if (inf.key === 'feint') s += 38 * pProtect(ctx, f);
            (e.statChanges || []).forEach((g) => { const ch = (g.chance == null ? 100 : g.chance) / 100;
                if (g.target === 'target' && g.stages < 0) s += debuffValue(ctx, mon, f, g) * ch;
                if (g.target === 'user') s += (g.stages < 0 ? 2.5 : 3) * g.stages * ch; });
            (e.status || []).forEach((g) => { if (g.target !== 'user') s += statusValue(ctx, f, g.status, rec) * ((g.chance == null ? 100 : g.chance) / 100) * 0.6; });
            if (typeof e.flinch === 'number' && actsBefore(ctx, mon, rec, f) >= 1) s += (12 * e.flinch / 100) * (1 - fb);
            if (e.drain && c) s += c.mean * 100 * frac(e.drain) * 0.5;
            if (e.recoil && e.recoil.of !== 'max_hp' && c && norm(mon.ability || '') !== 'rockhead') s -= c.mean * 100 * frac(e.recoil.fraction || [1, 4]) * 0.6;
            const abPen = absorbPenalty(ctx, mon, f, type);
            return s * acc2 - abPen * (1 - pProtect(ctx, f)) * surv(u, rec) * (rawIm > 0 ? 1 : 0);
        };
        const hitOn = (f, solo) => {
            const priBlk = priorityBlockProb(ctx, mon, f, prio);
            if (priBlk >= 0.99) return { f, mean: 0, min: 0, max: 0, ko: 0, p: 0, sec: -12, prioBlocked: true };
            const c = calc(ctx, mon, f.def, rec, solo);
            const mold = MOLD_BREAKER_ABILITIES.has(norm(mon.ability || ''));
            const im = mold ? 1 : 1 - abilityImmunity(f, type);
            if (!c || im <= 0) return { f, mean: 0, min: 0, max: 0, ko: 0, p: 0, sec: -absorbPenalty(ctx, mon, f, type) };
            const typeMod = ctx.BC.getTypeModifier(type, f.def.types);
            const wonderGuard = !mold && type !== 'None' && typeMod <= 1 ? abilityChance(f, ['wonderguard']) : 0;
            const protMod = bypassProt ? 1 : 1 - pProtect(ctx, f);
            let p = acc * surv(u, rec) * protMod * suckMod * (1 - priBlk) * im * (1 - wonderGuard) * mults * redirectMod(ctx, f, spread, mon, type, inf);
            let mean = c.mean, min = c.min * im, max = c.max * im, ko = c.ko;
            let commanderUid = null, commanderP = 0;
            if (f.real.volatiles && f.real.volatiles.invulnerable === 'commander' && f.real.volatiles.commanding) {
                commanderUid = f.real.volatiles.commanding; commanderP = p; p = 0;
            }
            if (f.real.hp === f.real.maxHp && !multiHit) {
                const disg = !mold && !(f.real.once && f.real.once.disguiseBusted) ? abilityChance(f, ['disguise']) : 0;
                if (disg > 0) { mean = mean * (1 - disg) + 0.125 * disg; min *= (1 - disg); max = max * (1 - disg) + 0.125 * disg; ko *= (1 - disg); }
                const sturdyP = !mold ? abilityChance(f, ['sturdy']) : 0;
                const sashP = Math.max(sturdyP, isSashLikely(ctx, f));
                if (sashP > 0 && max >= 1) { ko *= (1 - sashP); mean = mean * (1 - sashP) + Math.min(mean, 0.99) * sashP; min *= (1 - sashP); }
            }
            return { f, mean, min, max, ko, p, commanderUid, commanderP, sec: sec(f, c, p, im), before: FLAGS.targeting ? actsBefore(ctx, mon, rec, f) : 0, breaksProtect: inf.key === 'feint', acc, multiHit };
        };
        const finish = (hits, target, extra, allyHit) => {
            const exp = hits.reduce((s, h) => s + h.mean * h.p, 0);
            let selfP = selfPart + hits.reduce((s, h) => s + h.sec, 0) + (extra || 0);
            if (FLAGS.support && inf.eff.forceSwitch && inf.eff.forceSwitch.target === 'user') selfP += Math.min(45, pivotValue(ctx, mine, u)) * 0.5;
            if (!hits.length || hits.every((h) => h.p === 0)) selfP -= 25;
            const drop = (inf.eff.statChanges || []).find((g) => g.target === 'target' && g.stat === 'spe' && g.stages < 0 && (g.chance == null || g.chance >= 100));
            const slots = hits.filter((h) => h.p > 0.5).map((h) => h.f.slot);
            push({ kind: 'move', moveIndex: mq.index, target, self: selfP, hits, tag: 'attack', exp, prio, rec, type, spread, allyHit: allyHit || null, speedFx: drop && slots.length ? { foe: stageMult(-1), slots } : null });
        };
        if (spread || effTarget === 'allAdjacent') {
            const solo = live.length < 2;
            const hits = live.map((f) => hitOn(f, solo));
            let allyHit = null;
            if (effTarget === 'allAdjacent' && allyReal && !allyReal.fainted) {
                const immune = !allyReal.abilitySuppressed && ((IMMUNITY_ABILITIES[type] || []).includes(norm(allyReal.ability || '')) || norm(allyReal.ability || '') === 'telepathy');
                const c = immune ? null : calc(ctx, mon, allyReal, rec, false);
                if (c) allyHit = { type, rec, mean: c.mean, ko: c.ko, mon: allyReal };
            }
            finish(hits, null, 0, allyHit); return;
        }
        if (!targets.length || !mq.needsTarget) { finish(live.map((f) => hitOn(f, true)), null); return; }
        targets.filter((t) => t && t.side === ctx.foeSide).forEach((t) => {
            const f = live.find((x) => x.slot === t.slot); if (!f) return;
            finish([hitOn(f, true)], { side: t.side, slot: t.slot });
        });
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
        const noPowder = grass || (mon && (norm(mon.ability || '') === 'overcoat' || norm(mon.item || '') === 'safetygoggles'));
        const pull = others.find((g) => g.kn.lastTurn >= ctx.battle.turn - 2 && (hasRevealed(g, ['followme']) || (hasRevealed(g, ['ragepowder']) && !(FLAGS.targeting && noPowder))));
        let keep = pull ? 0.45 : 1;
        if (FLAGS.targeting && type && (type === 'Electric' || type === 'Water')) {
            const keys = type === 'Electric' ? ['lightningrod'] : ['stormdrain'];
            const rod = others.reduce((m, g) => Math.max(m, abilityChance(g, keys)), 0);
            keep *= 1 - rod;
        }
        return keep;
    }

    function debuffValue(ctx, user, f, g) {
        if (f.kn.item && !f.kn.itemConsumed && norm(f.kn.item) === 'clearamulet') return 0;
        if (f.real.volatiles && f.real.volatiles.substitute && norm(user.ability || '') !== 'infiltrator') return 0;
        const sp = f.real.speciesRec; const st = Math.abs(g.stages);
        const list = possibleAbilities(f); const phys = sp.Attack >= sp['Sp.Atk'];
        let base = 3 * st;
        if (g.stat === 'atk') base = (phys ? 13 : 3) * st;
        else if (g.stat === 'spa') base = (sp['Sp.Atk'] > sp.Attack ? 13 : 3) * st;
        else if (g.stat === 'spe') {
            const cur = f.real.boosts.spe || 0; const flips = orderFlips(ctx, f, stageMult(Math.max(-6, cur - st)) / stageMult(cur));
            base = flips ? 14 * flips : ctx.battle.field.trickRoom ? -3 : 3 * st;
        } else if (g.stat === 'def' || g.stat === 'spd') base = 5 * st;
        if (!MOLD_BREAKER_ABILITIES.has(norm(user.ability || '')) && list.length) {
            let mult = 0;
            list.forEach((ab) => {
                const R = dropReactionOf(ctx.data, ab);
                if (!R) { mult += 1 / list.length; return; }
                if (R.block === 'all' || (Array.isArray(R.block) && R.block.includes(g.stat))) return;
                if (R.invert) mult -= 1.5 / list.length;
                else if (R.reflect) mult -= 1.2 / list.length;
                else if (R.gain) {
                    const gainStat = Object.keys(R.gain)[0];
                    const threatW = (gainStat === 'atk' && phys) || (gainStat === 'spa' && !phys) ? 3.5 : 1.5;
                    mult -= threatW / list.length;
                } else mult += 1 / list.length;
            });
            return base * mult;
        }
        return base;
    }
    function statusValue(ctx, f, status, rec) {
        const m = f.def; if (m.status) return 0; const t = m.types; const F = ctx.battle.field;
        const grounded = !t.includes('Flying') && abilityChance(f, ['levitate', 'eelevate']) < 0.5;
        if (F.terrain === 'misty' && grounded) return 0; if (F.terrain === 'electric' && grounded && status === 'slp') return 0;
        if (abilityChance(f, STATUS_IMMUNE_ALL) >= 0.99) return 0;
        const sp = f.real.speciesRec; const phys = sp.Attack >= sp['Sp.Atk'];
        const immuneMult = 1 - abilityChance(f, STATUS_IMMUNE_ALL);
        if (status === 'slp') return (abilityChance(f, ['insomnia', 'vitalspirit', 'sweetveil']) >= 0.5 ? 0 : 55) * immuneMult;
        if (status === 'par') { if (t.includes('Electric') || (norm(rec.name) === 'thunderwave' && t.includes('Ground'))) return 0; return Math.max(4, 26 + 12 * orderFlips(ctx, f, 0.5)) * (1 - abilityChance(f, ['limber'])) * immuneMult; }
        if (status === 'brn') { if (t.includes('Fire')) return 0; const imm = abilityChance(f, ['guts', 'magicguard', 'waterveil', 'waterbubble', 'flareboost', 'thermalexchange']); return (phys ? 24 + 34 * Math.min(1, f.threatTotal == null ? 0.5 : f.threatTotal) : 9) * (1 - imm) * immuneMult; }
        if (status === 'psn' || status === 'tox') return (t.includes('Poison') || t.includes('Steel') ? 0 : 18) * (1 - abilityChance(f, ['immunity', 'pastelveil', 'poisonheal'])) * immuneMult;
        if (status === 'confusion') return 12 * (1 - abilityChance(f, ['owntempo'])); return 6;
    }
    function statusBlockPenalty(ctx, user, f, rec, inf) {
        const uk = norm(user.ability || '');
        const mold = MOLD_BREAKER_ABILITIES.has(uk) || uk === 'myceliummight';
        if (f.real.volatiles && f.real.volatiles.substitute && !inf.sound && !inf.hand.bypassSub && uk !== 'infiltrator') return { block: 1, pen: 0 };
        if (inf.tags && inf.tags.includes('Powder') && (f.def.types.includes('Grass') || (f.kn.item && norm(f.kn.item) === 'safetygoggles') || (!mold && abilityChance(f, ['overcoat']) >= 0.5))) return { block: 1, pen: 0 };
        if (inf.sound && !mold && abilityChance(f, ['soundproof']) >= 0.5) return { block: 1, pen: 0 };
        if (!mold) {
            const gag = abilityChance(f, ['goodasgold']);
            const bounce = abilityChance(f, ['magicbounce']);
            if (gag >= 0.99) return { block: 1, pen: 0 };
            if (bounce > 0) return { block: Math.min(1, gag + bounce), pen: -35 * bounce };
            if (gag > 0) return { block: gag, pen: 0 };
        }
        return { block: 0, pen: 0 };
    }

    function statusCandidates(ctx, mine, u, mon, mq, rec, inf, targets, ally, allyReal, push) {
        const key = inf.key; const e = inf.eff; const h = inf.hand; const b = ctx.battle; const F = b.field;
        const effTarget = ctx.pb.targetTypeFor(mon, inf);
        const base = { kind: 'move', moveIndex: mq.index, hits: [], rec };
        const add = (target, self, tag, extra) => push(Object.assign({}, base, { target, self, tag }, extra || {}));
        const s = surv(u, rec); const myCond = b.sides[ctx.me].cond;
        const firstTurn = mon.moveActions === 0;
        const prio = prioOf(ctx, mon, rec);
        // ---- protection
        if (e.protection && e.protection.scope !== 'team' && e.protection.class !== 'survive') {
            if (mon.protectCount > 0) return; // never twice in a row
            const pAtk = ctx.foes.map((f) => (f.kn.lastMove && info(ctx, ctx.data.move(f.kn.lastMove) || rec).eff.protection ? 0.95 : 0.78));
            const risk = ctx.foes.reduce((sum, f, i) => sum + pAtk[i] * (u.thr[f.uid] ? u.thr[f.uid].frac : 0) * (ctx.foes.length > 1 && mine.length > 1 ? 0.5 : 0.85), 0);
            let v = 3 + 42 * Math.min(1, risk) * (0.8 + 0.4 * (1 - hpFrac(mon))) + 30 * u.pKill + (u.pFake > 0 ? 25 * u.pFake : 0);
            const foeTW = ctx.battle.sides[1 - ctx.me].cond.tailwind || 0;
            if (F.trickRoom && speedEdge(ctx, true) < speedEdge(ctx, false)) v += F.trickRoom <= 2 ? 20 : 10;
            if (foeTW) v += foeTW <= 2 ? 16 : 8;
            if (firstTurn && ctx.foes.some((f) => f.real.moveActions === 0 && hasRevealed(f, ['fakeout']))) v += 15;
            if (mon.volatiles && (mon.volatiles.leechSeed || mon.volatiles.yawn)) v -= 15;
            if (ctx.battle.sides[ctx.me].team.some((m) => m !== mon && !m.fainted)) v += 0.6 * KEEP * u.pKill * worth(ctx, mon);
            add(null, v, 'protect'); return;
        }
        if (e.protection && e.protection.scope === 'team') {
            if (mon.protectCount > 0) return;
            if (e.protection.class === 'multi_target_only') {
                const spreadThreat = mine.reduce((sum, w) => sum + w.spreadInc, 0);
                add(null, spreadThreat > 0.25 ? 6 + 65 * Math.min(1.6, spreadThreat) : -5, 'wideguard'); return;
            }
            if (e.protection.class === 'priority_only') {
                const prioThreat = mine.reduce((sum, w) => sum + w.prioInc + (w.pFake > 0 ? 0.4 : 0), 0);
                add(null, prioThreat > 0.2 ? 6 + 60 * Math.min(1.6, prioThreat) : -5, 'quickguard'); return;
            }
        }
        if (e.protection) { add(null, 3, 'noop'); return; }
        // ---- speed control
        if (key === 'tailwind') {
            if (myCond.tailwind) return; const v = tailwindValue(ctx);
            add(null, v * (1 - u.pKill * 0.7) + (b.turn <= 2 && v > 0 ? 6 : 0), 'speed', { speedFx: { mine: 2 } }); return;
        }
        if (key === 'trickroom') {
            add(null, Math.max(-20, trickRoomValue(ctx)) * (1 - u.pKillAll * 0.8) - (u.pFake > 0 ? 10 : 0), 'speed'); return;
        }
        // ---- doubles support & ally-interaction status moves
        if (key === 'helpinghand') { if (allyReal) add({ side: ctx.me, slot: allyReal.slot }, 0, 'hh'); return; }
        if (key === 'coaching' && allyReal) {
            const boostVal = (18 * offenseSplit(allyReal) + 8) * worth(ctx, allyReal) * s;
            add(null, boostVal, 'support', { allyBoost: { atk: 1, def: 1 } }); return;
        }
        if (key === 'skillswap') {
            const myAb = norm(mon.ability || '');
            if (NO_SWAP_ABILITIES.has(myAb)) { add(null, -20, 'noop'); return; }
            if (allyReal) {
                const alAb = norm(allyReal.ability || '');
                if (!NO_SWAP_ABILITIES.has(alAb) && norm(allyReal.item || '') !== 'abilityshield') {
                    const dv = (abilityUtility(ctx, allyReal.ability, mon) - abilityUtility(ctx, mon.ability, mon)) +
                               (abilityUtility(ctx, mon.ability, allyReal) - abilityUtility(ctx, allyReal.ability, allyReal));
                    add({ side: ctx.me, slot: allyReal.slot }, dv * s, dv > 15 ? 'support' : 'misc');
                }
            }
            targets.filter((t) => t && t.side === ctx.foeSide).forEach((t) => {
                const f = ctx.foes.find((x) => x.slot === t.slot); if (!f) return;
                if (f.kn.item && norm(f.kn.item) === 'abilityshield') { add(t, -15, 'misc'); return; }
                const list = possibleAbilities(f);
                const dv = list.reduce((sum, fab) => {
                    if (NO_SWAP_ABILITIES.has(norm(fab))) return sum - 15 / list.length;
                    const mineGain = abilityUtility(ctx, fab, mon) - abilityUtility(ctx, mon.ability, mon);
                    const foeLoss = abilityUtility(ctx, fab, f.atk) - abilityUtility(ctx, mon.ability, f.atk);
                    return sum + (mineGain + foeLoss) / list.length;
                }, 0);
                add({ side: t.side, slot: t.slot }, dv * s * (1 - pProtect(ctx, f)), dv > 15 ? 'status' : 'misc');
            });
            return;
        }
        if (key === 'speedswap') {
            const tr = !!F.trickRoom;
            const mySpe = speedOf(ctx, mon);
            if (allyReal) {
                const alSpe = speedOf(ctx, allyReal);
                const myFlipsBefore = ctx.foes.reduce((x, f) => x + outspeeds(ctx, mySpe, speedOf(ctx, f.atk)), 0);
                const alFlipsBefore = ctx.foes.reduce((x, f) => x + outspeeds(ctx, alSpe, speedOf(ctx, f.atk)), 0);
                const myFlipsAfter = ctx.foes.reduce((x, f) => x + outspeeds(ctx, alSpe, speedOf(ctx, f.atk)), 0);
                const alFlipsAfter = ctx.foes.reduce((x, f) => x + outspeeds(ctx, mySpe, speedOf(ctx, f.atk)), 0);
                const net = (alFlipsAfter - alFlipsBefore) * worth(ctx, allyReal) + (myFlipsAfter - myFlipsBefore) * worth(ctx, mon) * 0.5;
                add({ side: ctx.me, slot: allyReal.slot }, net * 24 * s, net > 0.3 ? 'speed' : 'misc');
            }
            targets.filter((t) => t && t.side === ctx.foeSide).forEach((t) => {
                const f = ctx.foes.find((x) => x.slot === t.slot); if (!f) return;
                const fSpe = speedOf(ctx, f.atk);
                const gain = (tr ? fSpe < mySpe : fSpe > mySpe) ? 28 : -10;
                add({ side: t.side, slot: t.slot }, gain * s * (1 - pProtect(ctx, f)), gain > 0 ? 'status' : 'misc');
            });
            return;
        }
        if ((key === 'trick' || key === 'switcheroo') && targets.some((t) => t && t.side === ctx.foeSide)) {
            const myIt = norm(mon.item || '');
            const badGive = ['choiceband', 'choicespecs', 'choicescarf', 'flameorb', 'toxicorb', 'ironball', 'laggingtail', 'fullincense', 'stickybarb'].includes(myIt) && !mon.itemConsumed;
            targets.filter((t) => t && t.side === ctx.foeSide).forEach((t) => {
                const f = ctx.foes.find((x) => x.slot === t.slot); if (!f) return;
                const blocked = f.real.mega || (f.kn.item && ctx.data.megaStones.has(norm(f.kn.item))) || abilityChance(f, ['stickyhold']) >= 0.5;
                if (blocked) { add({ side: t.side, slot: t.slot }, -20, 'misc'); return; }
                let v = badGive ? 38 : -15;
                if (/^choice/.test(myIt) && f.kn.item && /^choice/.test(norm(f.kn.item))) v -= 25;
                add({ side: t.side, slot: t.slot }, v * s * (1 - pProtect(ctx, f)), v > 15 ? 'status' : 'misc');
            });
            return;
        }
        if (h.volatile === 'followMe' || h.volatile === 'ragePowder') {
            if (!allyReal) return;
            const spreadShare = mine.reduce((x, w) => x + w.spreadInc, 0) / Math.max(0.2, mine.reduce((x, w) => x + w.inc, 0));
            const powderBypass = h.volatile === 'ragePowder' ? ctx.foes.filter((f) => f.def.types.includes('Grass') || abilityChance(f, ['overcoat']) >= 0.5 || (f.kn.item && norm(f.kn.item) === 'safetygoggles')).length / Math.max(1, ctx.foes.length) : 0;
            const stalwart = ctx.foes.some((f) => abilityChance(f, ['stalwart', 'propellertail']) >= 0.5) ? 0.5 : 0;
            const effRedir = Math.max(0, 1 - 0.65 * Math.min(1, spreadShare) - powderBypass - stalwart);
            let v = (10 + 10 * Math.min(1, ctx.foes.reduce((x, f) => x + f.threatTotal, 0))) * effRedir;
            v -= 40 * Math.max(0, u.inc - 0.5); add(null, v * (1 - u.pKill * 0.5), 'redirect', { effRedir }); return;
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
            if (h.weather) v = 4 + Math.max(0, weatherGain(ctx, want)) + (isPrank(mon, rec) ? 2 : 0);
            add(null, v * (1 - u.pKill * 0.6), 'field'); return;
        }
        if (h.hazard) { const fc = b.sides[1 - ctx.me].cond; if ((h.hazard !== 'spikes' && fc[h.hazard]) || (h.hazard === 'spikes' && (fc.spikes || 0) >= 3)) return; add(null, 5 + 5 * ctx.reserve, 'hazard'); return; }
        if (key === 'perishsong') {
            const myAlive = b.sides[ctx.me].bring.filter((m) => !m.fainted).length;
            const foeAlive = ctx.foes.length + ctx.reserve;
            if (!ctx.foes.some((f) => !(f.real.volatiles && f.real.volatiles.perish))) { add(null, -20, 'misc'); return; }
            const trap = mine.some((w) => norm((w.evalMon || w.mon).ability || '') === 'shadowtag') ? 30 : 0;
            const v = myAlive > foeAlive ? 28 * (myAlive - foeAlive) + trap : myAlive === foeAlive && trap ? 22 : -25;
            add(null, v * s, 'misc'); return;
        }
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
            const al = e.heal.target === 'user_and_allies' && allyReal ? Math.min(f, 1 - hpFrac(allyReal)) : 0;
            const own = gain * 100 * (u.inc > hpFrac(mon) + gain ? 0.5 : 1) * (miss > 0.12 ? 1 : 0), part = al > 0.1 ? al * 100 * worth(ctx, allyReal) * 0.9 : 0;
            add(null, own + part, 'heal'); return;
        }
        if (key === 'healpulse' && allyReal) { const m2 = 1 - hpFrac(allyReal); add({ side: ctx.me, slot: allyReal.slot }, m2 > 0.15 ? Math.min(0.5, m2) * 100 * worth(ctx, allyReal) * 0.9 : -5, 'heal'); return; }
        if (key === 'haze') {
            const foePos = ctx.foes.reduce((x, f) => x + Object.values(f.real.boosts).reduce((p, q) => p + Math.max(0, q), 0), 0);
            const myNet = mine.reduce((x, w) => x + Object.values((w.evalMon || w.mon).boosts).reduce((p, q) => p + q, 0), 0);
            const swing = foePos - myNet;
            add(null, swing >= 2 ? 14 * swing : -10, 'misc'); return;
        }
        // ---- target stat changes that include positive boosts (e.g. Spicy Extract, Swagger, Flatter)
        const buffs = sc.filter((g) => g.target === 'target' && g.stages > 0);
        if (buffs.length && allyReal && targets.some((t) => t.side === ctx.me && t.slot === allyReal.slot)) {
            const alAb = norm(allyReal.ability || ''), alIt = allyReal.item && !allyReal.itemConsumed ? norm(allyReal.item) : '';
            const blocksNeg = ['clearbody', 'fullmetalbody', 'whitesmoke'].includes(alAb) || alIt === 'clearamulet' || alIt === 'whiteherb';
            const blocksConf = alAb === 'owntempo' || alIt === 'lumberry' || alIt === 'persimberry';
            const hasNeg = sc.some((g) => g.stages < 0), hasConf = (e.status || []).some((g) => g.status === 'confusion');
            if ((!hasNeg || blocksNeg) && (!hasConf || blocksConf)) {
                const physAl = offenseSplit(allyReal);
                const atkGain = sc.filter((g) => g.stat === 'atk').reduce((x, g) => x + g.stages, 0);
                const spaGain = sc.filter((g) => g.stat === 'spa').reduce((x, g) => x + g.stages, 0);
                const bv = (atkGain * 20 * physAl + spaGain * 20 * (1 - physAl)) * worth(ctx, allyReal) * s;
                if (bv > 8) add({ side: ctx.me, slot: allyReal.slot }, bv, 'support', { allyBoost: { atk: Math.max(0, atkGain), spa: Math.max(0, spaGain) } });
            }
        }
        // ---- opponent-targeting status
        const foeTargets = targets.filter((t) => t && t.side === ctx.foeSide);
        const pr = isPrank(mon, rec);
        const open = (f) => {
            if (pr && f.def.types.includes('Dark')) return 0;
            return 1 - priorityBlockProb(ctx, mon, f, prio);
        };
        const eachFoe = (fn) => {
            if (inf.spread || effTarget === 'allAdjacentFoes') {
                const v = ctx.foes.reduce((x, f) => { const bp = statusBlockPenalty(ctx, mon, f, rec, inf); return x + (fn(f) * (1 - bp.block) + bp.pen) * open(f); }, 0);
                add(null, v * accOf(ctx, rec) * s, 'status');
            } else {
                foeTargets.forEach((t) => {
                    const f = ctx.foes.find((x) => x.slot === t.slot); if (!f) return;
                    const bp = statusBlockPenalty(ctx, mon, f, rec, inf);
                    const sc2 = (fn(f) * (1 - bp.block) + bp.pen) * open(f) * accOf(ctx, rec) * s * (1 - pProtect(ctx, f));
                    add({ side: t.side, slot: t.slot }, sc2, 'status');
                });
            }
        };
        const piv = e.forceSwitch && e.forceSwitch.target === 'user' ? Math.min(45, pivotValue(ctx, mine, u)) * 0.5 : 0;
        const inflicts = (e.status || []).filter((g) => g.target !== 'user'); const debuffs = sc.filter((g) => g.target === 'target' && g.stages < 0);
        if (inflicts.length || debuffs.length) {
            if (buffs.length) {
                eachFoe((f) => {
                    const sp = f.real.speciesRec; const physF = sp.Attack >= sp['Sp.Atk'];
                    const buffPen = buffs.reduce((x, g) => x + ((g.stat === 'atk' && physF) || (g.stat === 'spa' && !physF) ? 24 * g.stages : 4 * g.stages), 0);
                    return inflicts.reduce((x, g) => x + statusValue(ctx, f, g.status, rec), 0) + debuffs.reduce((x, g) => x + debuffValue(ctx, mon, f, g), 0) - buffPen + piv;
                });
            } else {
                eachFoe((f) => inflicts.reduce((x, g) => x + statusValue(ctx, f, g.status, rec), 0) + debuffs.reduce((x, g) => x + debuffValue(ctx, mon, f, g), 0) + piv);
            }
            return;
        }
        if (h.volatile === 'taunt') {
            eachFoe((f) => {
                if ((f.real.volatiles && f.real.volatiles.taunt) || (f.kn.item && norm(f.kn.item) === 'assaultvest') || abilityChance(f, ['oblivious', 'aromaveil']) >= 0.5) return 0;
                return (hasRevealed(f, ['tailwind', 'trickroom', 'followme', 'ragepowder', 'fakeout', 'reflect', 'lightscreen', 'protect', 'detect', 'wideguard']) || (f.kn.moves.size < 4 && poolHas(f.real.speciesRec, ['tailwind', 'trickroom', 'followme', 'ragepowder'])) ? 24 + 8 * (f.threatTotal > 0.5 ? 1 : 0) : 5) * (actsBefore(ctx, mon, rec, f) >= 1 ? 1 : 0.6);
            }); return;
        }
        if (h.volatile === 'encore') {
            eachFoe((f) => {
                if ((f.real.volatiles && f.real.volatiles.encore) || abilityChance(f, ['aromaveil']) >= 0.5) return 0;
                const l = f.kn.lastMove && ctx.data.move(f.kn.lastMove); if (!l) return 0; const k = norm(l.name);
                if (k === 'fakeout' || k === 'firstimpression') return 60; if (info(ctx, l).eff.protection) return 36; return l.damage_class === 'Status' ? 30 : 3;
            }); return;
        }
        if (key === 'quash') {
            eachFoe((f) => {
                if (!allyReal) return 4;
                const faster = outspeeds(ctx, speedOf(ctx, f.atk), speedOf(ctx, allyReal)) >= 0.5 ? 1 : 0; let off = 0;
                allyReal.moves.forEach((mv) => { if (!isDamaging(mv.rec)) return; const c = calc(ctx, allyReal, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec)); });
                return (6 + faster * 34 * Math.min(1, 0.5 + off) * Math.min(1, (f.threatTotal || 0.3) + 0.3)) * (actsBefore(ctx, mon, rec, f) >= 1 ? 1 : 0.3);
            }); return;
        }
        if (h.volatile === 'leechSeed') { eachFoe((f) => (f.def.types.includes('Grass') || (f.real.volatiles && f.real.volatiles.leechSeed) ? 0 : 16)); return; }
        if (h.volatile === 'yawn') { eachFoe((f) => (f.def.status || (f.real.volatiles && f.real.volatiles.yawn) || statusValue(ctx, f, 'slp', rec) === 0 ? 0 : 14)); return; }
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
            mon.moves.forEach((mv) => { if (!isDamaging(mv.rec) || info(ctx, mv.rec).hand.noop) return; const c = calc(ctx, mon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec) * (1 - abilityImmunity(f, mv.rec.type))); });
            const t = threatFn ? threatFn(f) : threat(ctx, f, mon).frac;
            const first = outspeeds(ctx, speedOf(ctx, mon), speedOf(ctx, f.atk));
            sc += Math.min(1.2, off) - 0.9 * Math.min(1.2, t) + (first - 0.5) * 0.3;
        });
        return sc + 0.3 * archOf(ctx, mon).util; // disruption / support is a reason to be on the field even with no damage
    }
    function hazardFrac(ctx, mon) {
        if (norm(mon.item || '') === 'heavydutyboots') return 0;
        const c = ctx.battle.sides[ctx.me].cond; let h = 0;
        if (c.stealthRock) h += eff(ctx, 'Rock', mon.types) / 8;
        if (c.spikes && !mon.types.includes('Flying') && ctx.battle.abilityKey(mon) !== 'levitate') h += [0, 1 / 8, 1 / 6, 1 / 4][Math.min(3, c.spikes)];
        return h;
    }
    /** Entry-effect value when switching `bm` in (replacing `outMon`, alongside `allyMon`). */
    function entrySwitchValue(ctx, bm, outMon, allyMon) {
        let v = setterGain(ctx, bm, outMon);
        const ab = norm(bm.ability || '');
        if (ab === 'intimidate' && FLAGS.counterLead) {
            ctx.foes.forEach((f) => {
                if (f.real.volatiles && f.real.volatiles.substitute) return;
                const sp = f.real.speciesRec; const phys = sp.Attack >= sp['Sp.Atk'] ? 1 : 0.25;
                const list = possibleAbilities(f);
                let mult = 0;
                list.forEach((a) => { mult += -dropOutcome(dropReactionOf(ctx.data, a), phys, { atk: -1 }) / list.length; });
                v += 30 * mult;
            });
        }
        if (ab === 'hospitality' && allyMon && !allyMon.fainted && FLAGS.support) {
            const miss = 1 - hpFrac(allyMon);
            if (miss > 0.08) v += Math.min(0.25, miss) * 100 * worth(ctx, allyMon);
        }
        if (ab === 'commander' && allyMon && !allyMon.fainted && /^Dondozo/.test(allyMon.baseRec.Name) && !(allyMon.volatiles && allyMon.volatiles.commanded)) {
            v += 130;
        }
        const terr = TERRAIN_SETTER_ABILITY[ab];
        if (terr && ctx.pb.field.terrain !== terr) {
            v += 12;
            if (ctx.pb.field.terrain) v += 5;
            if (terr === 'psychic' && ctx.foes.some((f) => poolHas(f.real.speciesRec, ['fakeout', 'suckerpunch', 'extremespeed']))) v += 12;
        }
        if (outMon) {
            const outAb = norm(outMon.ability || '');
            if (outAb === 'regenerator') v += 28 * (1 - hpFrac(outMon));
            if (outAb === 'naturalcure' && outMon.status) v += 18;
        }
        return v;
    }
    function switchCandidates(ctx, mine, u, req, cands, force) {
        const a = u.req; if (!a.canSwitch) return;
        const mon = u.evalMon || u.mon;
        const ally = mine.find((x) => x !== u);
        const allyMon = ally ? (ally.evalMon || ally.mon) : null;
        const stay = cands.reduce((m, c) => Math.max(m, c.self + c.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0)), 0);
        const myMatch = matchup(ctx, mon);
        const perishUrgent = !!(mon.volatiles && mon.volatiles.perish && mon.volatiles.perish.turns <= 1);
        const yawnUrgent = !!(mon.volatiles && mon.volatiles.yawn && mon.volatiles.yawn.turns <= 1 && !mon.status);
        const encoreBad = !!(mon.volatiles && mon.volatiles.encore && ['fakeout', 'firstimpression', 'protect', 'detect'].includes(norm(mon.volatiles.encore.move)));
        const lockedImmune = stay <= -15;
        const trouble = perishUrgent || yawnUrgent || encoreBad || lockedImmune || u.pKill >= 0.45 || u.inc >= 0.65 || myMatch < -0.5 || mon.status === 'slp' || mon.status === 'frz' || (mon.boosts.atk <= -2 && bestPower(mon, 'Physical') > bestPower(mon, 'Special')) || (mon.boosts.spa <= -2 && bestPower(mon, 'Special') > bestPower(mon, 'Physical')) || (stay < 18 && myMatch < 0);
        const minHp = (force || perishUrgent || lockedImmune) ? 0 : 0.3;
        const wxBest = Math.max(0, ...req.bench.filter((b) => b.hp / b.maxHp >= minHp).map((bq) => entrySwitchValue(ctx, ctx.battle.sides[ctx.me].team[bq.teamIdx], mon, allyMon)));
        if (!trouble && !force && wxBest < 22) return;
        const posBoost = Object.values(mon.boosts).reduce((s, v) => s + Math.max(0, v), 0);
        req.bench.filter((b) => b.hp / b.maxHp >= minHp).forEach((bq) => {
            const bm = ctx.battle.sides[ctx.me].team[bq.teamIdx];
            const hz = hazardFrac(ctx, bm); const bInc = ctx.foes.reduce((s, f) => s + (mine.length > 1 ? 0.5 : 0.85) * threat(ctx, f, bm).frac, 0);
            const bKo = 1 - ctx.foes.reduce((p, f) => p * (1 - (mine.length > 1 ? 0.65 : 0.9) * threat(ctx, f, bm).ko), 1);
            const absorb = Math.max(0, u.inc - bInc) * 80;
            let v = absorb + 32 * (matchup(ctx, bm) - myMatch) + 30 * u.pKill - 100 * hz - 30 - 0.3 * stay - 12 * posBoost - (mon.activeTurns <= 0 ? 14 : 0);
            if (mon.moveActions === 0 && mon.activeTurns <= 0) v -= 6;
            if (perishUrgent) v += 220;
            if (yawnUrgent) v += 45;
            if (encoreBad) v += 80;
            if (lockedImmune) v += 65;
            v += KEEP * u.pKill * worth(ctx, mon);
            v += entrySwitchValue(ctx, bm, mon, allyMon);
            v -= 70 * bKo;
            v -= 35 * Math.max(0, Math.min(1, bInc * (mine.length > 1 ? 2 : 1.2)) - 0.7 * hpFrac(bm));
            cands.push({ kind: 'switch', teamIdx: bq.teamIdx, u, self: v, hits: [], tag: 'switch', bm });
        });
    }

    // ================================================================== joint choice
    function actsBeforeAlly(ctx, a, b) {
        const ap = prioOf(ctx, a.u.evalMon || a.u.mon, a.rec), bp = prioOf(ctx, b.u.evalMon || b.u.mon, b.rec);
        if (ap !== bp) return ap > bp;
        return speedOf(ctx, a.u.evalMon || a.u.mon) > speedOf(ctx, b.u.evalMon || b.u.mon);
    }
    function commanderCanBeHit(ctx, candidate, partner, hit) {
        if (!partner || partner.tag !== 'attack' || !partner.rec || !actsBeforeAlly(ctx, partner, candidate)) return false;
        const dondozo = ctx.battle.sides[ctx.foeSide].active.find((m) => m && m.uid === hit.commanderUid);
        if (!dondozo || dondozo.fainted || !/^Dondozo/.test(dondozo.baseRec.Name)) return false;
        return partner.hits.some((h) => h.f.uid === dondozo.uid && h.p >= 0.9 && h.acc >= 0.95 && h.min >= 1);
    }
    function pairScore(ctx, cs) {
        let total = 0; const choices = cs.filter(Boolean);
        const real = choices.map((c) => {
            const partner = choices.find((x) => x !== c);
            const hits = c.hits.map((h) => h.commanderUid && commanderCanBeHit(ctx, c, partner, h) ? Object.assign({}, h, { p: h.commanderP }) : h);
            return Object.assign({}, c, { hits });
        });
        real.forEach((c) => { total += c.self; });
        const hasWG = real.some((c) => c.tag === 'wideguard');
        const hasQG = real.some((c) => c.tag === 'quickguard');
        const redir = real.find((c) => c.tag === 'redirect');
        const hhBoost = new Map();
        const protectBroken = new Set();
        real.forEach((c) => {
            const p = real.find((x) => x !== c);
            total += dynamicBonus(ctx, c, p);
            const attack = p && p.tag === 'attack' ? p.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0) : 0;
            if (c.tag === 'hh') {
                if (p && p.tag === 'attack') { hhBoost.set(p, 1.5); total -= 2; }
                else total -= 35;
            }
            if (c.tag === 'allyTrigger' && p && ['protect', 'switch', 'noop'].includes(p.tag)) total -= 120;
            if (c.tag === 'redirect' && p) {
                const effR = c.effRedir == null ? 1 : c.effRedir;
                const savePartner = p.u.pKill * worth(ctx, p.u.evalMon || p.u.mon) * 40 * effR;
                total += savePartner + (p.tag === 'attack' ? 0.2 * attack + 8 : p.tag === 'setup' || p.tag === 'speed' ? 20 : p.tag === 'protect' ? -30 : 0);
            }
            if (c.tag === 'attack' && c.rec && norm(c.rec.name) === 'fakeout' && p && (p.tag === 'setup' || p.tag === 'speed')) total += 16;
            if (c.hits) c.hits.forEach((h) => { if (h.breaksProtect && h.p > 0.3) protectBroken.add(h.f.uid); });
            if (c.allyHit && p) {
                if (p.tag === 'protect') { /* partner Protects: 0 friendly fire */ }
                else if (p.kind === 'switch' && p.bm) {
                    const immune = !p.bm.abilitySuppressed && ((IMMUNITY_ABILITIES[c.allyHit.type] || []).includes(norm(p.bm.ability || '')) || norm(p.bm.ability || '') === 'telepathy');
                    const sc = immune ? null : calc(ctx, c.u.evalMon || c.u.mon, p.bm, c.allyHit.rec, false);
                    if (sc) {
                        if (sc.ko > 0 || sc.mean >= 0.45) total -= 180 + 100 * sc.ko;
                        else total -= 2.2 * Math.max(1, worth(ctx, p.bm)) * (100 * sc.mean + 60 * sc.ko);
                    }
                } else {
                    const ah = c.allyHit;
                    if (ah.ko > 0 || ah.mean >= 0.45) total -= 180 + 100 * ah.ko;
                    else {
                        const avgDanger = ctx.foes.length ? ctx.foes.reduce((s, f) => s + (f.danger || 1), 0) / ctx.foes.length : 1;
                        total -= 2.4 * Math.max(1, worth(ctx, ah.mon)) * Math.max(1, avgDanger) * (100 * Math.min(1, ah.mean) + 60 * ah.ko);
                    }
                }
            }
        });
        if (real.length === 2) {
            const [x, y] = real;
            if (x.tag === 'protect' && y.tag === 'protect') total -= 65;
            if ((x.tag === 'wideguard' && y.tag === 'wideguard') || (x.tag === 'quickguard' && y.tag === 'quickguard')) total -= 85;
            if (x.tag === 'switch' && y.tag === 'switch') total -= 18;
            if (x.tag === 'speed' && y.tag === 'speed') total -= 55;
            if (x.tag === 'attack' && y.tag === 'attack' && x.rec && y.rec && norm(x.rec.name) === 'fakeout' && norm(y.rec.name) === 'fakeout' && x.target && y.target && x.target.slot === y.target.slot) total -= 55;
            if (x.kind === 'switch' && y.kind === 'switch' && x.teamIdx === y.teamIdx) return -1e9;
        }
        const foeDenied = new Map();
        ctx.foes.forEach((f) => {
            const hs = [];
            real.forEach((c) => {
                const hh = hhBoost.get(c) || 1;
                c.hits.forEach((h) => { if (h.f === f && h.p > 0) hs.push({ h, hh, c }); });
            });
            if (!hs.length) { foeDenied.set(f.uid, 0); return; }
            let sumMean = 0, sumMin = 0, sumMax = 0, missKo = 1, missFirst = 1, pProbProd = 1, relBonus = 0;
            hs.forEach(({ h, hh }) => {
                const protBoost = (!h.breaksProtect && protectBroken.has(f.uid)) ? 1 / Math.max(0.25, 1 - pProtect(ctx, f)) : 1;
                const p = Math.min(1, h.p * protBoost);
                const mean = h.mean * hh, min = h.min * hh, max = h.max * hh;
                const ko = hh > 1 ? (min >= 1 ? 1 : max < 1 ? 0 : Math.min(1, Math.max(h.ko, (max - 1) / Math.max(0.01, max - min)))) : h.ko;
                sumMean += mean * p; sumMin += min; sumMax += max;
                missKo *= 1 - Math.min(1, ko) * p;
                missFirst *= 1 - Math.min(1, ko) * p * (h.before || 0);
                pProbProd *= Math.min(1, p + 0.15);
                if (ko >= 0.99 && (h.acc || 1) >= 0.99 && pProtect(ctx, f) < 0.15) relBonus = Math.max(relBonus, 8);
                if (h.breaksProtect && hs.length > 1) total += 34 * pProtect(ctx, f);
            });
            let pKo = 1 - missKo;
            if (hs.length > 1 && sumMax > sumMin) {
                const joint = Math.max(0, Math.min(1, (sumMax - 1) / (sumMax - sumMin))) * pProbProd;
                pKo = Math.max(pKo, joint);
            }
            const pKoFirst = 1 - missFirst;
            const share = f.share == null ? 0.5 : f.share;
            total += (0.8 + 0.4 * share) * (f.danger || 1) * (100 * Math.min(1, sumMean) + 45 * pKo * (1 + share)) + relBonus;
            if (FLAGS.targeting) {
                total += 38 * Math.min(1, f.threatTotal == null ? 0.4 : f.threatTotal) * (f.danger || 1) * pKoFirst;
            }
            if (hs.length === 2 && hs.every(({ c }) => !c.spread) && pProtect(ctx, f) < 0.15) {
                const fastKill = hs.some(({ h, hh }) => (h.before || 0) >= 1 && h.min * hh >= 1 && (h.acc || 1) >= 0.95);
                if (fastKill && f.real.hp < f.real.maxHp) total -= 14;
            }
            const fakeDenial = hs.reduce((d, { h, c }) => Math.max(d, c.rec && norm(c.rec.name) === 'fakeout' ? h.p * (1 - flinchBlockProb(ctx, c.u.evalMon || c.u.mon, f)) : 0), 0);
            foeDenied.set(f.uid, 1 - (1 - pKoFirst) * (1 - fakeDenial));
        });
        real.forEach((c) => {
            if (c.tag !== 'protect') return;
            const partner = real.find((x) => x !== c);
            if (!partner || partner.tag !== 'attack') return;
            ctx.foes.forEach((f) => {
                const incoming = c.u.thr[f.uid];
                if (!incoming || incoming.frac <= 0.2) return;
                total += 24 * Math.min(1, incoming.frac) * (foeDenied.get(f.uid) || 0);
            });
        });
        // Dynamic survival credit: if partner removes/blocks the threat that made u.pKill high, reward u for acting
        real.forEach((c) => {
            if (c.tag === 'protect' || c.tag === 'switch') return;
            const u = c.u; if (u.pKill < 0.25) return;
            let cleared = 0;
            ctx.foes.forEach((f) => {
                const t = u.thr[f.uid]; if (!t || t.ko < 0.2) return;
                const d = foeDenied.get(f.uid) || 0;
                const wgSave = hasWG && t.spreadFrac >= t.frac * 0.8 ? 0.85 : 0;
                const qgSave = hasQG && t.prioFrac >= t.frac * 0.8 ? 0.85 : 0;
                const redSave = redir && redir.u !== u && t.spreadFrac < t.frac * 0.7 ? 0.65 * (redir.effRedir || 1) : 0;
                cleared = Math.max(cleared, Math.min(1, d + wgSave + qgSave + redSave));
            });
            if (cleared > 0.25 && (c.tag === 'attack' || c.tag === 'setup' || c.tag === 'speed')) {
                total += 28 * u.pKill * cleared;
            }
        });
        return total;
    }

    function makeMegaPreview(ctx, mon, formeName) {
        const sp = ctx.data.species(formeName); if (!sp) return mon;
        const ab = Array.isArray(sp.Ability) ? sp.Ability[0] : sp.Ability;
        const c = ctx.battle._makeMon({
            species: sp.Name, ability: ab || mon.ability, item: mon.item, level: mon.level,
            nature: mon.nature, evs: mon.evs, ivs: mon.ivs, moves: mon.moves.map((m) => m.name)
        }, mon.side, mon.teamIdx);
        c.uid = mon.uid; c.slot = mon.slot; c.side = mon.side; c.name = mon.name;
        c.hp = mon.hp; c.maxHp = mon.maxHp; c.mega = true;
        c.status = mon.status; c.boosts = Object.assign({}, mon.boosts);
        c.moveActions = mon.moveActions; c.activeTurns = mon.activeTurns; c.protectCount = mon.protectCount;
        c.volatiles = Object.assign({}, mon.volatiles);
        c.terastallized = mon.terastallized; c.teraType = mon.teraType;
        return c;
    }

    function chooseMove(ctx, req) {
        const mine = req.active.map((a, i) => (a ? { req: a, slot: i, mon: ctx.battle.sides[ctx.me].active[i] } : null)).filter(Boolean);
        ctx.megaSpe = new Map(); ctx.trMode = trMode(ctx.battle.sides[ctx.me].team);
        let primaryMegaSlot = -1, bestMegaBst = -1;
        mine.forEach((u) => {
            if (u.req.canMega && u.req.megaForme) {
                const b = bestBst(ctx, u);
                if (b > bestMegaBst) { bestMegaBst = b; primaryMegaSlot = u.slot; }
            }
        });
        mine.forEach((u) => {
            u.evalMon = (u.slot === primaryMegaSlot && u.req.megaForme) ? makeMegaPreview(ctx, u.mon, u.req.megaForme) : u.mon;
        });
        const megaMon = mine.find((u) => u.slot === primaryMegaSlot && u.evalMon !== u.mon);
        const megaWx = megaMon ? SETTER_ABILITY[norm(megaMon.evalMon.ability || '')] : null;
        const evalFn = () => {
            analyseMine(ctx, mine); foeShare(ctx, mine); dangerOf(ctx);
            mine.forEach((u) => {
                if (u.req.forced) { u.cands = [{ kind: 'forced', u, self: 0, hits: [], tag: 'forced' }]; return; }
                const cands = moveCandidates(ctx, mine, u);
                if (!cands.length && u.req.canSwitch) switchCandidates(ctx, mine, u, req, cands, true);
                if (!cands.length) cands.push(u.req.struggle ? { kind: 'move', moveIndex: -1, target: null, self: -20, hits: [], tag: 'struggle', u } : { kind: 'move', moveIndex: (u.req.moves.find((m) => !m.disabledReason) || { index: 0 }).index, target: null, self: -50, hits: [], tag: 'noop', u });
                switchCandidates(ctx, mine, u, req, cands);
                const clean = cands.filter(Boolean);
                const solo = (c) => c.self + c.hits.reduce((s, h) => s + 100 * Math.min(1, h.mean * h.p), 0);
                clean.sort((p, q) => solo(q) - solo(p));
                const keep = clean.filter((c) => c.kind !== 'switch').slice(0, 10).concat(clean.filter((c) => c.kind === 'switch').slice(0, 2));
                clean.filter((c) => (c.tag === 'hh' || c.tag === 'redirect' || c.tag === 'protect' || c.tag === 'wideguard' || c.tag === 'quickguard' || c.tag === 'allyTrigger' || c.hits.some((h) => h.commanderUid)) && !keep.includes(c)).forEach((c) => keep.push(c));
                u.cands = keep;
            });
            let best = [], bestV = -Infinity;
            const lists = mine.map((u) => u.cands);
            const combos = [];
            if (mine.length === 1) lists[0].forEach((c) => combos.push([c])); else lists[0].forEach((c0) => lists[1].forEach((c1) => combos.push([c0, c1])));
            combos.forEach((cs) => {
                const v = pairScore(ctx, cs);
                if (ctx.collect) ctx.collect.push({ v, cs: cs.map((c) => ({ slot: c.u.slot, kind: c.kind, moveIndex: c.moveIndex, teamIdx: c.teamIdx, target: c.target || null })) });
                if (v > bestV + 0.8) { bestV = v; best = [cs]; }
                else if (v > bestV - 0.8) { if (v > bestV) bestV = v; best.push(cs); }
            });
            const pick = best.filter((cs) => pairScore(ctx, cs) >= bestV - 0.8);
            return pick[pick.length > 1 ? ctx.rand(pick.length) : 0];
        };
        const chosen = megaWx && megaWx !== ctx.pb.effectiveWeather() && !ctx.battle.field.primal ? inWeather(ctx, megaWx, evalFn) : evalFn();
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
        const mon = u.evalMon || u.mon; const tt = mon.teraType; if (!tt || !c.rec) return false;
        if (['protect', 'wideguard', 'quickguard', 'noop', 'struggle', 'allyTrigger'].includes(c.tag)) return false;
        if (c.tag === 'attack' && c.rec.type === tt) {
            const stabBoost = ctx.battle.typesOf(mon).includes(tt) ? 2 / 1.5 : 1.5;
            if (c.hits.some((h) => h.p > 0.35 && h.ko < 0.9 && h.mean * stabBoost >= 1.0)) return true;
            if ((c.exp || 0) >= 0.45 && hpFrac(mon) >= 0.4) return true;
        }
        if (u.pKill >= 0.45 || u.inc >= 0.8) {
            const orig = mon.types, origTera = mon.terastallized, origTT = mon.teraType;
            mon.types = [tt]; mon.terastallized = true; mon.teraType = tt;
            const afterInc = ctx.foes.reduce((s, f) => s + (ctx.foes.length > 1 ? 0.5 : 0.85) * threat(ctx, f, mon).frac, 0);
            mon.types = orig; mon.terastallized = origTera; mon.teraType = origTT;
            if (afterInc <= u.inc * 0.6 && afterInc < 0.65) return true;
        }
        return false;
    }

    // ================================================================== forced switch-in
    function chooseSwitch(ctx, req) {
        const out = req.slots.map(() => null); const used = new Set();
        const pool = req.bench.slice();
        const activeAllies = ctx.battle.sides[ctx.me].active.filter((m) => m && !m.fainted);
        for (let k = 0; k < req.count; k++) {
            let best = null, bv = -Infinity;
            pool.forEach((bq) => {
                if (used.has(bq.teamIdx)) return; const bm = ctx.battle.sides[ctx.me].team[bq.teamIdx];
                const v = ctx.foes.length ? matchup(ctx, bm) * 42 : 0;
                const val = v + 25 * (bq.hp / bq.maxHp) - 100 * hazardFrac(ctx, bm) - (bm.status ? 8 : 0) + entrySwitchValue(ctx, bm, null, activeAllies[0] || null) + 0.001 * (100 - bq.teamIdx);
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
        const ab = norm(mon.ability);
        const mf = mon.item ? ctx.data.megaFormeFor(mon.baseRec.Name, mon.item) : null;
        const evalMon = mf ? makeMegaPreview(ctx, mon, mf.Name) : mon;
        const st = evalMon.stats; const it = norm(mon.item || '');
        const o = { mon, evalMon, off: Math.max(st.atk, st.spa), spe: st.spe, bulk: Math.sqrt(evalMon.maxHp * (st.def + st.spd) / 2), cover: types,
            has: (k) => keys.has(k), fakeout: keys.has('fakeout'), tailwind: keys.has('tailwind'), tr: keys.has('trickroom'), redirect: keys.has('followme') || keys.has('ragepowder'), hh: keys.has('helpingphand') || keys.has('helpinghand'),
            speedDrop: effs.some((e) => (e.statChanges || []).some((g) => g.target === 'target' && g.stat === 'spe' && g.stages < 0)) || keys.has('thunderwave'),
            setup: effs.some((e) => (e.statChanges || []).some((g) => g.target === 'user' && g.stages > 0 && (g.stat === 'atk' || g.stat === 'spa'))), protect: effs.some((e) => e.protection && e.protection.scope !== 'team'),
            intimidate: ab === 'intimidate', weather: WEATHER_SETTERS.has(ab) || WEATHER_SETTERS.has(norm(evalMon.ability || '')), screens: keys.has('reflect') || keys.has('lightscreen') || keys.has('auroraveil'),
            auroraVeil: keys.has('auroraveil'), terrain: TERRAIN_SETTER_ABILITY[ab] || null,
            seed: { electricseed: 'electric', grassyseed: 'grassy', mistyseed: 'misty', psychicseed: 'psychic' }[it] || null,
            expForce: keys.has('expandingforce'), grassyGlide: keys.has('grassyglide'), risingVolt: keys.has('risingvoltage'),
            commander: ab === 'commander', dondozo: /^Dondozo/.test(mon.baseRec.Name),
            abKey: ab, dmgTypes: new Set(dmg.map((m) => m.rec.type)),
            arch: archOf(ctx, mon), react: dropReactionOf(ctx.data, mon.ability), phys: offenseSplit(evalMon),
            mega: !!mf, prio: dmg.some((m) => (m.rec.priority || 0) > 0 && norm(m.name) !== 'fakeout') };
        o.base = 0.45 * o.off + 0.25 * o.bulk + 0.2 * o.spe;
        o.role = (o.fakeout ? 14 : 0) + (o.tailwind ? 12 : 0) + (o.tr ? 8 : 0) + (o.redirect ? 11 : 0) + (o.hh ? 4 : 0) + (o.speedDrop ? 7 : 0) + (o.intimidate ? 9 : 0) + (o.mega ? 8 : 0) + (o.setup ? 4 : 0) + (o.screens ? 5 : 0) + (o.weather ? 6 : 0) + 24 * o.arch.utilExtra + (o.protect ? 4 : 0) + (o.prio ? 3 : 0);
        return o;
    }
    function teamScore(ctx, set) {
        let s = set.reduce((x, o) => x + o.base + o.role, 0);
        const cov = new Set(); set.forEach((o) => o.cover.forEach((t) => cov.add(t))); s += cov.size * 2.2;
        ALL_TYPES.forEach((t) => {
            let weak = 0, res = 0; set.forEach((o) => { const m = eff(ctx, t, o.evalMon.types); if (m >= 2) weak += m >= 4 ? 1.5 : 1; else if (m < 1) res++; });
            if (weak >= 3) s -= 18 * (weak - 2); else if (weak >= 2 && res === 0) s -= 5; if (res >= 2) s += 2;
        });
        const trs = set.filter((o) => o.tr).length; const slow = set.filter((o) => o.spe <= 85 && o.off >= 100).length;
        if (ctx.trMode === 'hard') {
            s += trs ? 8 + 8 * slow : -30;
            s += set.reduce((x, o) => x + (o.spe <= TR_SLOW ? 0.2 * Math.max(0, 140 - 2 * o.spe) : 0), 0);
        } else {
            if (trs) s += 6 * Math.min(2, slow); else s -= 2 * Math.max(0, slow - 2);
            if (trs > 1) s -= 8 * (trs - 1);
        }
        if (set.filter((o) => o.fakeout).length > 1) s -= 6; if (set.filter((o) => o.mega).length > 1) s -= 4;
        if (set.filter((o) => o.off >= 110).length < 2) s -= 10;
        const hasDozo = set.some((o) => o.dondozo), hasCmd = set.some((o) => o.commander);
        if (hasDozo && hasCmd) s += 45; else if (hasDozo || hasCmd) s -= 25;
        const terrains = new Set(set.map((o) => o.terrain).filter(Boolean));
        set.forEach((o) => {
            if (o.seed) s += terrains.has(o.seed) ? 16 : -14;
            if (o.expForce && terrains.has('psychic')) s += 16;
            if (o.grassyGlide && terrains.has('grassy')) s += 8;
            if (o.risingVolt && terrains.has('electric')) s += 14;
        });
        if (set.some((o) => o.auroraVeil) && set.some((o) => o.arch.setter === 'snow')) s += 16;
        // General ally-trigger & Skill Swap combos in Team Preview
        set.forEach((x) => set.forEach((y) => {
            if (x === y) return;
            const react = ABILITY_REACT_ON_HIT[y.abKey];
            if (react && react.perHit && react.types && react.types.some((t) => x.dmgTypes.has(t)) && x.has('beatup')) s += 26;
            if (x.has('skillswap') && ['slowstart', 'truant', 'defeatist'].includes(y.abKey)) s += 24;
        }));
        return s;
    }
    function leadScore(ctx, set) {
        let s = set.reduce((x, o) => x + 0.5 * o.base + 0.5 * o.role, 0); const [p, q] = set;
        const attacker = (o) => o.off >= 105;
        if (p && q) {
            [[p, q], [q, p]].forEach(([x, y]) => {
                if (x.fakeout && attacker(y)) s += 14;
                if ((x.tailwind || x.tr) && attacker(y)) s += 10;
                if (x.redirect && (attacker(y) || y.setup)) s += 10;
                if (x.hh && attacker(y)) s += 4;
                if (x.terrain === 'psychic' && y.expForce) s += 14;
                if (x.terrain && y.seed === x.terrain) s += 12;
                if (x.arch.setter === 'snow' && y.auroraVeil) s += 12;
                const react = ABILITY_REACT_ON_HIT[y.abKey];
                if (react && react.perHit && react.types && react.types.some((t) => x.dmgTypes.has(t)) && x.has('beatup')) s += 28;
                if (x.has('skillswap') && ['slowstart', 'truant', 'defeatist'].includes(y.abKey)) s += 24;
            });
            if ((p.tailwind || p.tr) && (q.tailwind || q.tr)) s -= 10; if (p.intimidate || q.intimidate) s += 5;
            if (p.auroraVeil && p.arch.setter === 'snow') s += 10;
            if (q.auroraVeil && q.arch.setter === 'snow') s += 10;
            if (ctx.trMode === 'hard' && (p.tr || q.tr)) s += 16 + (p.fakeout || q.fakeout || p.redirect || q.redirect ? 12 : 0);
            if (p.tr && q.tr) s -= 12; if (p.mega && !p.fakeout && !p.tailwind && q.mega) s -= 3;
            if (p.has('lastrespects')) s -= 10; if (q.has('lastrespects')) s -= 10;
        }
        return s;
    }
    /** How each of my Pokemon fares against each previewed species (optionally with weather w up). Only species are read from the opponent. */
    function matchTable(ctx, own, w) {
        const foes = ctx.battle.sides[ctx.foeSide].team.map((m) => {
            const f = { real: m, uid: m.uid, kn: foeInfo(ctx.K, m.uid) }; f.def = standIn(ctx, f, 'def'); f.atk = standIn(ctx, f, 'atk');
            if (w) { const list = (Array.isArray(m.speciesRec.Ability) ? m.speciesRec.Ability : [m.speciesRec.Ability]).filter(Boolean); const sw = list.find((a) => SWIM[norm(a)] === w); if (sw && list.length <= 2) f.atk.ability = sw; }
            return f;
        });
        const mySpe = (o) => speedOf(ctx, o.evalMon) * (w && o.arch.swim === w && SWIM[norm(o.evalMon.ability)] !== w ? 2 : 1);
        const t = own.map((o) => foes.map((f) => {
            let off = 0;
            o.evalMon.moves.forEach((mv) => { if (!isDamaging(mv.rec) || info(ctx, mv.rec).hand.noop) return; const c = calc(ctx, o.evalMon, f.def, mv.rec, true); if (c) off = Math.max(off, c.mean * accOf(ctx, mv.rec) * (1 - abilityImmunity(f, mv.rec.type))); });
            const first = outspeeds(ctx, mySpe(o), speedOf(ctx, f.atk));
            return Math.min(1, off) - 0.85 * Math.min(1, threat(ctx, f, o.evalMon).frac) + 0.3 * (first - 0.5);
        }));
        t.foes = foes; return t;
    }
    function choosePreview(ctx, req) {
        const team = ctx.battle.sides[ctx.me].team; ctx.trMode = trMode(team); const all = team.map((m) => analyseOwn(ctx, m));
        const k = Math.min(req.bring, all.length); const L = Math.min(req.leads, k);
        const table = matchTable(ctx, all); const idx = new Map(all.map((o, i) => [o, i])); const nf = table[0].length;
        const infos = table.foes.map((f) => {
            const st = f.atk.stats, prof = speciesProfile(f.real.speciesRec, ctx.data), off = Math.max(st.atk, st.spa), bulk = Math.sqrt(f.def.maxHp * (f.def.stats.def + f.def.stats.spd) / 2);
            return { score: 0.45 * off + 0.25 * bulk + 0.2 * st.spe + prof.role, prof, off, spe: speedOf(ctx, f.atk), fo: prof.fo, tw: prof.tw || prof.tr, redirect: prof.redirect };
        });
        if (ctx.opts && ctx.opts.infos) ctx.opts.infos(infos, table.foes);
        const model = foePlans(infos, Math.min(req.bring, nf), L), pB = model.bring, pSum = pB.reduce((a, b) => a + b, 0) || 1;
        const tabs = {}; const tabFor = (w) => (w ? tabs[w] || (tabs[w] = inWeather(ctx, w, () => matchTable(ctx, all, w))) : table);
        const wxs = [...new Set(all.filter((o) => o.arch.setter && o.arch.setterStrength >= 1).map((o) => o.arch.setter))];
        const options = [], PW = Object.assign({ team: 0.45, cover: 260, syn: 1, lead: 0.7, counter: 110, lsyn: 1 }, ctx.opts && ctx.opts.w);
        chooseSubset(all, k).forEach((set) => {
            const profs = set.map((o) => o.arch); let syn = 0, wset = null;
            wxs.forEach((w) => { const x = weatherSynergy(profs, w); if (x > syn) { syn = x; wset = w; } });
            syn = weatherSynergy(profs); const T = tabFor(wset);
            let cover = 0;
            for (let j = 0; j < nf; j++) { const v = set.map((o) => T[idx.get(o)][j]).sort((p, q) => q - p); cover += pB[j] * (v[0] + 0.4 * (v.length > 1 ? v[1] : v[0])); }
            const bring = PW.team * teamScore(ctx, set) + PW.cover * cover / pSum + PW.syn * syn;
            let room = 0;
            if (ctx.trMode === 'soft' && set.some((o) => o.tr) && set.some((o) => !o.tr && o.spe <= TR_SLOW)) {
                const mid = set.map((o) => o.spe).sort((p, q) => p - q)[set.length >> 1];
                room = 12 * infos.reduce((x, f, j) => x + pB[j] * (f.prof.tw || f.spe > mid ? 1 : 0), 0) / pSum;
            }
            chooseSubset(set, L).forEach((leads) => {
                const lp = leads.map((o) => o.arch), bp = set.filter((o) => !leads.includes(o)).map((o) => o.arch);
                const li = leads.map((o) => idx.get(o)), si = set.map((o) => idx.get(o));
                let counter = 0;
                model.plans.forEach((pl) => {
                    const war = weatherWar(leads.map((o) => ({ prof: o.arch, spe: o.spe })), pl.leads.map((j) => ({ prof: infos[j].prof, spe: infos[j].spe })), !!ctx.battle.field.trickRoom);
                    const Tw = tabFor(war.w);
                    const hitTheirs = pl.leads.reduce((x, j) => x + Math.max(...li.map((i) => Tw[i][j])), 0);
                    const hitMine = li.reduce((x, i) => x + Math.max(...pl.leads.map((j) => Tw[i][j])), 0);
                    const backs = pl.bring.filter((j) => !pl.leads.includes(j)); const back = backs.reduce((x, j) => x + Math.max(...si.map((i) => table[i][j])), 0) / Math.max(1, backs.length);
                    const ent = entryOf(pl.leads.map((j) => infos[j].prof)); let drop = 0;
                    if (ent) drop = ent.p * leads.reduce((x, o) => x + dropOutcome(o.react, o.phys, ent.map), 0);
                    counter += pl.w * (0.6 * hitTheirs + 0.4 * hitMine + 0.4 * back + 1.5 * drop);
                });
                options.push({ set, leads, v: bring + room + PW.lead * leadScore(ctx, leads) + PW.counter * counter + PW.lsyn * leadSynergy(lp, bp) });
            });
        });
        options.sort((a, b) => b.v - a.v);
        const top = options[0].v;
        const TEMP = (ctx.opts && ctx.opts.temp) || 6, near = options.filter((o) => o.v >= top - (ctx.opts && ctx.opts.temp ? 3 * TEMP : 18));
        const weights = near.map((o) => Math.exp((o.v - top) / TEMP)); let roll = ctx.rand(1000000) / 1000000 * weights.reduce((x, y) => x + y, 0);
        let pick = near[0];
        for (let i = 0; i < near.length; i++) { roll -= weights[i]; if (roll < 0) { pick = near[i]; break; } }
        const byPower = (p, q) => (q.base + q.role) - (p.base + p.role);
        const toOrder = (o) => o.leads.slice().sort(byPower).concat(o.set.filter((x) => !o.leads.includes(x)).sort(byPower)).map((x) => x.mon.teamIdx);
        if (ctx.opts && Array.isArray(ctx.opts.collect)) {
            options.slice(0, 12).forEach((o) => ctx.opts.collect.push({ order: toOrder(o), v: o.v, leads: o.leads.map((x) => x.mon.teamIdx) }));
        }
        return toOrder(pick);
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
    /** Structured analysis of the current request for Live Coach (never mutates battle state permanently or leaks unrevealed foe info). */
    function analyze(battle, side, rand, opts) {
        const req = battle.getRequest(side); if (!req) return null;
        try {
            if (req.type === 'preview') {
                const collect = [];
                const pick = previewWith(battle, side, rand, Object.assign({ collect }, opts || {}));
                const sorted = collect.sort((a, b) => b.v - a.v);
                const top = sorted.length ? sorted[0].v : 0;
                return {
                    kind: 'preview', engine: 'heuristic', winProb: 0.5, topValue: top, best: pick,
                    candidates: sorted.map((c) => ({ order: c.order, v: c.v, winProb: 0.5, delta: Math.max(0, (top - c.v) / 250) }))
                };
            }
            if (req.type === 'switch') {
                const ctx = makeCtx(battle, side, rand);
                const activeAllies = battle.sides[side].active.filter((m) => m && !m.fainted);
                const scored = req.bench.map((bq) => {
                    const bm = battle.sides[side].team[bq.teamIdx];
                    const v = (ctx.foes.length ? matchup(ctx, bm) * 42 : 0) + 25 * (bq.hp / bq.maxHp) - 100 * hazardFrac(ctx, bm) - (bm.status ? 8 : 0) + entrySwitchValue(ctx, bm, null, activeAllies[0] || null);
                    return { teamIdx: bq.teamIdx, v };
                }).sort((a, b) => b.v - a.v);
                const best = sanitize(req, chooseSwitch(ctx, req), ctx);
                const top = scored.length ? scored[0].v : 0;
                const baseWp = boardWinProb(battle, side);
                return {
                    kind: 'switch', engine: 'heuristic', winProb: baseWp, topValue: top, best,
                    candidates: scored.map((c) => ({ decisions: req.slots.map((_, k) => (k === 0 ? c.teamIdx : best[k])), v: c.v, winProb: Math.max(0.02, Math.min(0.98, baseWp - (top - c.v) / 250)), delta: Math.max(0, (top - c.v) / 250) }))
                };
            }
            const ctx = makeCtx(battle, side, rand); ctx.collect = [];
            const rawBest = chooseMove(ctx, req);
            const best = sanitize(req, rawBest, ctx);
            const byKey = new Map();
            const keyOf = (cs) => req.active.map((a, slot) => {
                if (!a) return null;
                const c = Array.isArray(cs) ? cs.find((x) => (x.slot != null ? x.slot : slot) === slot) || cs[slot] : null;
                if (!c || c.kind === 'forced') return 'F';
                if (c.kind === 'switch') return 's' + c.teamIdx;
                return 'm' + c.moveIndex + ':' + (c.target ? c.target.side + '.' + c.target.slot : '-');
            }).filter((x) => x !== null).join('|');
            (ctx.collect || []).forEach((item) => {
                const k = keyOf(item.cs);
                const prev = byKey.get(k);
                if (!prev || item.v > prev.v) {
                    const dec = req.active.map((a, slot) => {
                        if (!a) return null;
                        if (a.forced) return { kind: 'forced' };
                        const c = item.cs.find((x) => x.slot === slot);
                        if (!c) return best[slot];
                        if (c.kind === 'switch') return { kind: 'switch', teamIdx: c.teamIdx };
                        const bSlot = best[slot] || {};
                        return { kind: 'move', moveIndex: c.moveIndex, target: c.target || null, mega: !!(bSlot.kind === 'move' && bSlot.moveIndex === c.moveIndex && bSlot.mega), tera: !!(bSlot.kind === 'move' && bSlot.moveIndex === c.moveIndex && bSlot.tera) };
                    });
                    byKey.set(k, { key: k, v: item.v, decisions: sanitize(req, dec, ctx) });
                }
            });
            const list = Array.from(byKey.values()).sort((a, b) => b.v - a.v);
            const top = list.length ? list[0].v : 0;
            const baseWp = boardWinProb(battle, side);
            const mapWp = (v) => Math.max(0.02, Math.min(0.98, baseWp - Math.max(0, (top - v) / 300)));
            return {
                kind: 'move', engine: 'heuristic', winProb: baseWp, topValue: top, best,
                candidates: list.map((c) => ({ decisions: c.decisions, key: c.key, v: c.v, winProb: mapWp(c.v), delta: Math.max(0, (top - c.v) / 300) }))
            };
        } catch (err) {
            return { kind: req.type, engine: 'heuristic', winProb: boardWinProb(battle, side), topValue: 0, best: sanitize(req, null, null), candidates: [] };
        }
    }
    function boardWinProb(bt, side) {
        const hpSum = (sd) => {
            const team = (bt.sides[sd].bring && bt.sides[sd].bring.length) ? bt.sides[sd].bring : bt.sides[sd].team;
            return team.reduce((s, m) => s + (m.fainted ? 0 : (m.maxHp ? m.hp / m.maxHp : 0)), 0) / Math.max(1, team.length);
        };
        const diff = hpSum(side) - hpSum(1 - side);
        return Math.max(0.04, Math.min(0.96, 1 / (1 + Math.exp(-3.4 * diff))));
    }
    const HeuristicAI = { choose, previewWith, moveScores, analyze, name: 'Heuristic AI', debug: false, flags: FLAGS, FLAG_DEFAULTS, withFlags, setFlags, Archetype: { entryOf, entryDropOf, dropReactionOf, dropOutcome, offenseSplit, profileOf, speciesProfile, formAbility, foePlans, weatherWar, weatherSynergy, leadSynergy, WX_NAMES, SWIM, SETTER_ABILITY } };
    return HeuristicAI;
});
